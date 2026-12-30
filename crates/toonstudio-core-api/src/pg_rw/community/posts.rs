#![forbid(unsafe_code)]
//! 게시글·좋아요·신고·댓글 트리 9개 라우트 PG17 직접 구현(`/api/community/posts*`).

use std::collections::{HashMap, HashSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::routes::me_validation::{is_valid_base64, is_valid_uuid};

use super::cafes::{
    assert_cafe_content_access_client, assert_cafe_content_access_tx,
    assert_cafe_posting_access_tx, insert_moderation_log_tx, load_cafe_by_slug_tx_for_update,
    load_viewer_state_tx,
};
use super::sql;
use super::{
    author_json, build_reply_tree_values, can_moderate_cafe, clean_inline, clean_multiline,
    count_reply_tree, decode_err, encode_json_text, escape_like_pattern, map_community_pg_error,
    normalize_multiline, normalize_tag_filter, optional_viewer_id, parse_json_string_array,
    parse_limit_usize, require_user_401, value_as_string, FlatReplyRow, ATTACHMENT_MAX_COUNT,
    LOGIN_REQUIRED_MSG, MAX_POST_TEXT_LENGTH, MAX_POST_TITLE_LENGTH, MAX_REPLY_DEPTH,
    MAX_REPLY_TEXT_LENGTH, POST_KINDS, POST_NOT_FOUND_MSG, POST_SCOPES,
};

const IMAGE_MAX_BYTES: usize = 2 * 1024 * 1024;
const IMAGE_MAX_COUNT: usize = 3;

#[derive(Debug, Clone, Default)]
pub struct ListPostsQuery<'a> {
    pub scope: Option<&'a str>, pub target_id: Option<&'a str>, pub kind: Option<&'a str>,
    pub sort: Option<&'a str>, pub query: Option<&'a str>, pub tag: Option<&'a str>,
    pub cursor: Option<&'a str>, pub limit: usize, pub mine_only: bool, pub viewer_id: Option<&'a str>,
}

struct PostRow {
    id: String, scope: String, target_id: String, target_label: String, kind: String,
    title: String, text: String, tags: Vec<String>, images: Vec<String>, created_at: String,
    author_id: String, author_name: Option<String>, author_avatar: Option<String>, reply_count: i64,
}

impl PostRow {
    fn from_row(r: &Row, with_reply_count: bool) -> Result<Self, PgRwError> {
        let tags_raw: String = r.try_get(7).map_err(decode_err)?;
        let images_raw: String = r.try_get(8).map_err(decode_err)?;
        Ok(Self {
            id: r.try_get(0).map_err(decode_err)?,
            scope: r.try_get(1).map_err(decode_err)?,
            target_id: r.try_get(2).map_err(decode_err)?,
            target_label: r.try_get(3).map_err(decode_err)?,
            kind: r.try_get(4).map_err(decode_err)?,
            title: r.try_get(5).map_err(decode_err)?,
            text: r.try_get(6).map_err(decode_err)?,
            tags: parse_json_string_array(&tags_raw),
            images: parse_json_string_array(&images_raw),
            created_at: r.try_get(9).map_err(decode_err)?,
            author_id: r.try_get(10).map_err(decode_err)?,
            author_name: r.try_get(11).map_err(decode_err)?,
            author_avatar: r.try_get(12).map_err(decode_err)?,
            reply_count: if with_reply_count { r.try_get(13).map_err(decode_err)? } else { 0 },
        })
    }

    fn to_summary_json(&self, attachments: Option<Vec<Value>>) -> Value {
        let mut obj = Map::new();
        obj.insert("id".into(), json!(self.id));
        obj.insert("scope".into(), json!(self.scope));
        obj.insert("targetId".into(), json!(self.target_id));
        obj.insert("targetLabel".into(), json!(self.target_label));
        obj.insert("kind".into(), json!(self.kind));
        obj.insert("title".into(), json!(self.title));
        obj.insert("text".into(), json!(self.text));
        obj.insert("tags".into(), json!(self.tags));
        obj.insert("images".into(), json!(self.images));
        obj.insert("author".into(), author_json(&self.author_id, self.author_name.as_deref(), self.author_avatar.as_deref()));
        obj.insert("createdAt".into(), json!(self.created_at));
        obj.insert("replyCount".into(), json!(self.reply_count));
        if self.scope == "cafe" {
            obj.insert("attachments".into(), Value::Array(attachments.unwrap_or_default()));
            obj.insert("attachmentsAvailable".into(), json!(true));
        }
        Value::Object(obj)
    }
}

struct PostCursor { created_at_iso: String, id: String, reply_count: Option<i64> }

fn parse_post_cursor(raw: Option<&str>) -> Option<PostCursor> {
    let mut parts = raw?.splitn(3, ':');
    let first = parts.next()?;
    let second = parts.next()?;
    match parts.next() {
        None => {
            let ms = first.parse::<u64>().ok()?;
            (!second.trim().is_empty()).then(|| PostCursor {
                created_at_iso: format_iso8601_utc(ms),
                id: second.to_string(),
                reply_count: None,
            })
        }
        Some(third) => {
            let rc = first.parse::<i64>().ok().filter(|&v| v >= 0)?;
            let ms = second.parse::<u64>().ok()?;
            (!third.trim().is_empty()).then(|| PostCursor {
                created_at_iso: format_iso8601_utc(ms),
                id: third.to_string(),
                reply_count: Some(rc),
            })
        }
    }
}

fn encode_post_cursor(reply_count: Option<i64>, created_at_iso: &str, id: &str) -> Option<String> {
    let ms = u64::try_from(parse_iso8601_ms(created_at_iso)?).ok()?;
    Some(match reply_count {
        Some(rc) => format!("{rc}:{ms}:{id}"),
        None => format!("{ms}:{id}"),
    })
}

fn data_url_bytes(url: &str) -> usize {
    let b64 = url.split_once(',').map_or(url, |(_, rest)| rest);
    let pad = if b64.ends_with("==") { 2 } else if b64.ends_with('=') { 1 } else { 0 };
    ((b64.len() / 4) * 3).saturating_sub(pad)
}

fn is_allowed_image_data_url(raw: &str) -> bool {
    raw.split_once(";base64,").is_some_and(|(prefix, b64)| {
        matches!(prefix, "data:image/webp" | "data:image/jpeg" | "data:image/png") && is_valid_base64(b64)
    })
}

struct ValidatedPostInput {
    scope: String, target_id: String, target_label: String, kind: String, title: String,
    text: String, tags: Vec<String>, images: Vec<String>, attachment_ids: Vec<String>,
}

fn validate_post_input(body: &Map<String, Value>) -> Result<ValidatedPostInput, PgRwError> {
    let scope = value_as_string(body.get("scope"));
    if !POST_SCOPES.contains(&scope.as_str()) {
        return Err(PgRwError::BadRequest("팬카페 범위가 올바르지 않아요.".into()));
    }
    let target_id = clean_inline(&value_as_string(body.get("targetId")), 160);
    let target_label = clean_inline(&value_as_string(body.get("targetLabel")), 120);
    if target_id.is_empty() || target_label.is_empty() {
        return Err(PgRwError::BadRequest("팬카페 대상이 필요해요.".into()));
    }
    let kind_raw = value_as_string(body.get("kind"));
    let kind = if POST_KINDS.contains(&kind_raw.as_str()) { kind_raw } else { "talk".to_string() };
    let title_trimmed = value_as_string(body.get("title")).trim().to_string();
    if title_trimmed.chars().count() > MAX_POST_TITLE_LENGTH {
        return Err(PgRwError::BadRequest("제목은 80자 이하로 입력해 주세요.".into()));
    }
    let title = clean_inline(&title_trimmed, MAX_POST_TITLE_LENGTH);
    if title.chars().count() < 2 {
        return Err(PgRwError::BadRequest("제목은 2자 이상 입력해 주세요.".into()));
    }
    let text = normalize_multiline(&value_as_string(body.get("text")));
    if text.chars().count() > MAX_POST_TEXT_LENGTH {
        return Err(PgRwError::BadRequest("본문은 1200자 이하로 입력해 주세요.".into()));
    }
    if text.chars().count() < 2 {
        return Err(PgRwError::BadRequest("본문은 2자 이상 입력해 주세요.".into()));
    }
    let tags = match body.get("tags") {
        Some(Value::Array(arr)) => arr.iter().map(|v| clean_inline(&value_as_string(Some(v)), 20)).filter(|s| !s.is_empty()).take(5).collect(),
        _ => Vec::new(),
    };
    let images = match body.get("images") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(arr)) => {
            if arr.len() > IMAGE_MAX_COUNT {
                return Err(PgRwError::BadRequest(format!("이미지는 최대 {IMAGE_MAX_COUNT}장까지 첨부할 수 있어요.")));
            }
            let mut out = Vec::with_capacity(arr.len());
            for item in arr {
                let s = item.as_str().filter(|v| is_allowed_image_data_url(v))
                    .ok_or_else(|| PgRwError::BadRequest("이미지는 webp/jpeg/png 데이터 URL만 첨부할 수 있어요.".into()))?;
                if data_url_bytes(s) > IMAGE_MAX_BYTES {
                    return Err(PgRwError::BadRequest("이미지 한 장은 2MB 이하여야 해요.".into()));
                }
                out.push(s.to_string());
            }
            out
        }
        _ => return Err(PgRwError::BadRequest("첨부 형식이 올바르지 않아요.".into())),
    };
    let attachment_ids = match body.get("attachmentIds") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(arr)) => {
            if arr.len() > ATTACHMENT_MAX_COUNT {
                return Err(PgRwError::BadRequest("그룹 보드의 파일 첨부를 확인해 주세요.".into()));
            }
            let mut seen = HashSet::new();
            let mut out = Vec::with_capacity(arr.len());
            for item in arr {
                let id = item.as_str().filter(|s| is_valid_uuid(s))
                    .ok_or_else(|| PgRwError::BadRequest("그룹 보드의 파일 첨부를 확인해 주세요.".into()))?;
                if !seen.insert(id) {
                    return Err(PgRwError::BadRequest("그룹 보드의 파일 첨부를 확인해 주세요.".into()));
                }
                out.push(id.to_string());
            }
            out
        }
        _ => return Err(PgRwError::BadRequest("그룹 보드의 파일 첨부를 확인해 주세요.".into())),
    };
    if !attachment_ids.is_empty() && scope != "cafe" {
        return Err(PgRwError::BadRequest("그룹 보드의 파일 첨부를 확인해 주세요.".into()));
    }
    Ok(ValidatedPostInput { scope, target_id, target_label, kind, title, text, tags, images, attachment_ids })
}

fn validate_reply_payload(body: &Map<String, Value>) -> Result<(String, Option<String>), PgRwError> {
    let text = clean_multiline(&value_as_string(body.get("text")), MAX_REPLY_TEXT_LENGTH);
    if text.is_empty() {
        return Err(PgRwError::BadRequest("답글 내용을 입력해 주세요.".into()));
    }
    let parent_raw: String = value_as_string(body.get("parentId")).trim().chars().take(80).collect();
    if parent_raw.contains('\0') {
        return Err(PgRwError::BadRequest("답글의 상위 항목이 유효하지 않아요.".into()));
    }
    Ok((text, (!parent_raw.is_empty()).then_some(parent_raw)))
}

fn validate_report_reason(body: &Value) -> Result<String, PgRwError> {
    let err = || PgRwError::BadRequest("신고 사유는 10~1000자로 입력해 주세요.".into());
    let raw = body.as_object().and_then(|m| m.get("reason")).and_then(Value::as_str).ok_or_else(err)?;
    let reason = normalize_multiline(raw);
    if !(10..=1_000).contains(&reason.chars().count()) {
        return Err(err());
    }
    Ok(reason)
}

fn attachment_row_to_json(post_id: &str, r: &Row) -> Result<Value, PgRwError> {
    let att_id: String = r.try_get(1).map_err(decode_err)?;
    Ok(json!({
        "id": att_id,
        "fileName": r.try_get::<_, String>(2).map_err(decode_err)?,
        "contentType": r.try_get::<_, String>(3).map_err(decode_err)?,
        "byteLength": r.try_get::<_, i32>(4).map_err(decode_err)?,
        "contentUrl": format!("/api/community/posts/{post_id}/attachments/{att_id}/content"),
    }))
}

async fn load_attachments_map_client(client: &PgRwClient<'_>, cafe_post_ids: &[String]) -> Result<HashMap<String, Vec<Value>>, PgRwError> {
    let mut map: HashMap<String, Vec<Value>> = HashMap::new();
    if cafe_post_ids.is_empty() { return Ok(map); }
    let ids = cafe_post_ids.to_vec();
    for r in client.query(sql::LIST_READY_ATTACHMENTS_FOR_POSTS_SQL, &[&ids]).await.map_err(map_community_pg_error)? {
        let post_id: String = r.try_get(0).map_err(decode_err)?;
        let item = attachment_row_to_json(&post_id, &r)?;
        map.entry(post_id).or_default().push(item);
    }
    Ok(map)
}

struct AttachCandidateRow {
    owner_id: Option<String>, cafe_id: Option<String>, cafe_key: String, target_slug: String,
    post_id: Option<String>, post_key: Option<String>, state: String, not_expired: bool, obj_ok: bool,
}

async fn bind_attachments_tx(tx: &Transaction<'_>, cafe_id: &str, slug: &str, user_id: &str, post_id: &str, ids: &[String]) -> Result<(), PgRwError> {
    if ids.is_empty() {
        return Ok(());
    }
    let ids_vec = ids.to_vec();
    let rows = tx.query(sql::SELECT_ATTACHMENTS_FOR_BIND_SQL, &[&ids_vec]).await.map_err(map_community_pg_error)?;
    let mut by_id: HashMap<String, AttachCandidateRow> = HashMap::with_capacity(rows.len());
    for r in rows {
        let id: String = r.try_get(0).map_err(decode_err)?;
        by_id.insert(id, AttachCandidateRow {
            owner_id: r.try_get(1).map_err(decode_err)?,
            cafe_id: r.try_get(2).map_err(decode_err)?,
            cafe_key: r.try_get(3).map_err(decode_err)?,
            target_slug: r.try_get(4).map_err(decode_err)?,
            post_id: r.try_get(5).map_err(decode_err)?,
            post_key: r.try_get(6).map_err(decode_err)?,
            state: r.try_get(7).map_err(decode_err)?,
            not_expired: r.try_get(8).map_err(decode_err)?,
            obj_ok: r.try_get(9).map_err(decode_err)?,
        });
    }
    for id in ids {
        let Some(att) = by_id.get(id) else {
            return Err(PgRwError::NotFound("community_attachment_not_found".into()));
        };
        if att.owner_id.as_deref() != Some(user_id) || att.cafe_id.as_deref() != Some(cafe_id) || att.cafe_key != cafe_id || att.target_slug != slug {
            return Err(PgRwError::NotFound("community_attachment_not_found".into()));
        }
        let bindable = att.state == "ready"
            && (att.post_id.is_none() || att.post_id.as_deref() == Some(post_id))
            && (att.post_key.is_none() || att.post_key.as_deref() == Some(post_id))
            && (att.post_id.is_some() || att.not_expired)
            && att.obj_ok;
        if !bindable {
            return Err(PgRwError::Conflict { code: Some("community_attachment_not_attachable".into()), message: "첨부할 수 없는 파일이에요.".into(), details: None });
        }
    }
    for (pos, id) in ids.iter().enumerate() {
        let pos_i32 = pos as i32;
        tx.execute(sql::BIND_ATTACHMENT_TO_POST_SQL, &[id, &post_id, &pos_i32]).await.map_err(map_community_pg_error)?;
    }
    Ok(())
}

async fn load_post_replies_tree_client(client: &PgRwClient<'_>, post_id: &str, viewer: &str) -> Result<Vec<Value>, PgRwError> {
    let rows = client.query(sql::LIST_POST_REPLIES_CLIENT_SQL, &[&post_id, &viewer]).await.map_err(map_community_pg_error)?;
    let mut flat = Vec::with_capacity(rows.len());
    for r in rows {
        let id: String = r.try_get(0).map_err(decode_err)?;
        let pid: String = r.try_get(1).map_err(decode_err)?;
        let parent_id: Option<String> = r.try_get(2).map_err(decode_err)?;
        let user_id: String = r.try_get(3).map_err(decode_err)?;
        let name: Option<String> = r.try_get(4).map_err(decode_err)?;
        let avatar: Option<String> = r.try_get(5).map_err(decode_err)?;
        let text: String = r.try_get(6).map_err(decode_err)?;
        let deleted: bool = r.try_get(7).map_err(decode_err)?;
        let created_at: String = r.try_get(8).map_err(decode_err)?;
        let mut base = Map::new();
        base.insert("id".into(), json!(id));
        base.insert("postId".into(), json!(pid));
        base.insert("parentId".into(), json!(parent_id));
        base.insert("author".into(), author_json(&user_id, name.as_deref(), avatar.as_deref()));
        base.insert("text".into(), json!(text));
        base.insert("createdAt".into(), json!(created_at));
        flat.push(FlatReplyRow { id, parent_id, base_json: base, deleted });
    }
    Ok(build_reply_tree_values(flat))
}

async fn check_reply_depth_tx(tx: &Transaction<'_>, post_id: &str, parent_id: Option<&str>, viewer_id: &str) -> Result<(), PgRwError> {
    let Some(start) = parent_id else {
        return Ok(());
    };
    let mut seen = HashSet::new();
    let mut current = Some(start.to_string());
    let mut depth = 0_usize;
    while let Some(cid) = current {
        if depth >= MAX_REPLY_DEPTH {
            return Err(PgRwError::BadRequest("답글은 최대 4단계까지만 작성할 수 있어요.".into()));
        }
        if !seen.insert(cid.clone()) {
            return Err(PgRwError::BadRequest("답글 관계에 순환이 감지되어 처리할 수 없어요.".into()));
        }
        let row = tx.query_opt(sql::SELECT_POST_REPLY_PARENT_SQL, &[&cid, &post_id, &viewer_id])
            .await.map_err(map_community_pg_error)?
            .ok_or_else(|| PgRwError::NotFound("답글의 상위 항목을 찾을 수 없어요.".into()))?;
        let next_parent: Option<String> = row.try_get(0).map_err(decode_err)?;
        let is_blocked: bool = row.try_get(1).map_err(decode_err)?;
        if depth == 0 && is_blocked {
            return Err(PgRwError::NotFound("답글의 상위 항목을 찾을 수 없어요.".into()));
        }
        if next_parent.as_deref().is_some_and(|np| seen.contains(np)) {
            return Err(PgRwError::BadRequest("답글 관계에 순환이 감지되어 처리할 수 없어요.".into()));
        }
        current = next_parent;
        depth += 1;
    }
    Ok(())
}

/// 1. `GET /api/community/posts`
pub fn list_posts(pool: &PgRwPool, query: &ListPostsQuery<'_>) -> Result<Value, PgRwError> {
    let viewer_opt = optional_viewer_id(query.viewer_id);
    if query.mine_only && viewer_opt.is_none() {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()));
    }
    let scope = query.scope.filter(|s| matches!(*s, "title" | "author" | "pencafe" | "cafe" | "all")).unwrap_or("all").to_string();
    let target_id = query.target_id.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    if scope != "all" && target_id.is_none() {
        return Err(PgRwError::BadRequest("scope가 all이 아니면 targetId가 필요해요.".into()));
    }
    let target_param = target_id.clone().unwrap_or_default();
    let mine_user = if query.mine_only { viewer_opt.clone().unwrap_or_default() } else { String::new() };
    let kind = query.kind.filter(|k| POST_KINDS.contains(k)).unwrap_or("").to_string();
    let sort = if query.sort == Some("popular") { "popular" } else { "recent" };
    let search_like = query.query.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()).map(|s| format!("%{}%", escape_like_pattern(&s))).unwrap_or_default();
    let norm_tag = normalize_tag_filter(query.tag.unwrap_or(""));
    let (tag_quoted, tag_hash) = if norm_tag.is_empty() {
        (String::new(), String::new())
    } else {
        let esc = escape_like_pattern(&norm_tag);
        (format!("%\"{esc}\"%"), format!("%#{esc}%"))
    };
    let cursor = parse_post_cursor(query.cursor);
    let cursor_ts = cursor.as_ref().map(|c| c.created_at_iso.clone()).unwrap_or_default();
    let cursor_id = cursor.as_ref().map(|c| c.id.clone()).unwrap_or_default();
    let has_cursor_rc = cursor.as_ref().is_some_and(|c| c.reply_count.is_some());
    let cursor_rc = cursor.as_ref().and_then(|c| c.reply_count).unwrap_or(0);
    let safe_limit = parse_limit_usize(query.limit, 100);
    let limit_plus_one = (safe_limit + 1) as i64;
    let viewer = viewer_opt.unwrap_or_default();

    pool.with_query_client(|client| {
        Box::pin(async move {
            if scope == "cafe" && !target_param.is_empty() {
                let v = (!viewer.is_empty()).then_some(viewer.as_str());
                assert_cafe_content_access_client(&client, &target_param, v).await?;
            }
            let mut rows = if sort == "popular" {
                client.query(sql::LIST_POSTS_POPULAR_SQL, &[&viewer, &scope, &target_param, &mine_user, &kind, &tag_quoted, &tag_hash, &search_like, &cursor_ts, &cursor_id, &has_cursor_rc, &cursor_rc, &limit_plus_one])
                    .await.map_err(map_community_pg_error)?.iter().map(|r| PostRow::from_row(r, true)).collect::<Result<Vec<_>, _>>()?
            } else {
                client.query(sql::LIST_POSTS_RECENT_SQL, &[&viewer, &scope, &target_param, &mine_user, &kind, &tag_quoted, &tag_hash, &search_like, &cursor_ts, &cursor_id, &limit_plus_one])
                    .await.map_err(map_community_pg_error)?.iter().map(|r| PostRow::from_row(r, false)).collect::<Result<Vec<_>, _>>()?
            };
            let has_more = rows.len() > safe_limit;
            rows.truncate(safe_limit);
            if sort != "popular" && !rows.is_empty() {
                let ids: Vec<String> = rows.iter().map(|p| p.id.clone()).collect();
                let counts: HashMap<String, i64> = client.query(sql::COUNT_POST_REPLIES_SQL, &[&ids, &viewer]).await.map_err(map_community_pg_error)?
                    .iter().map(|r| Ok((r.try_get(0).map_err(decode_err)?, r.try_get(1).map_err(decode_err)?))).collect::<Result<_, PgRwError>>()?;
                for post in &mut rows {
                    post.reply_count = counts.get(&post.id).copied().unwrap_or(0);
                }
            }
            let cafe_ids: Vec<String> = rows.iter().filter(|p| p.scope == "cafe").map(|p| p.id.clone()).collect();
            let mut att_map = load_attachments_map_client(&client, &cafe_ids).await?;
            let next_cursor = if has_more {
                rows.last().and_then(|p| encode_post_cursor((sort == "popular").then_some(p.reply_count), &p.created_at, &p.id))
            } else {
                None
            };
            let items: Vec<Value> = rows.iter().map(|p| {
                let atts = (p.scope == "cafe").then(|| att_map.remove(&p.id).unwrap_or_default());
                p.to_summary_json(atts)
            }).collect();
            Ok(json!({ "items": items, "hasMore": has_more, "nextCursor": next_cursor }))
        })
    })
}

/// 2. `GET /api/community/posts/:id`
pub fn get_post(pool: &PgRwPool, post_id: &str, viewer_id: Option<&str>) -> Result<Value, PgRwError> {
    let pid = post_id.trim().to_string();
    if pid.is_empty() || pid.contains('\0') {
        return Err(PgRwError::BadRequest("postId 필요".into()));
    }
    let viewer = optional_viewer_id(viewer_id).unwrap_or_default();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client.query_opt(sql::SELECT_POST_BY_ID_CLIENT_SQL, &[&pid, &viewer])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(POST_NOT_FOUND_MSG.to_string()))?;
            let mut post = PostRow::from_row(&row, false)?;
            if post.scope == "cafe" {
                let v = (!viewer.is_empty()).then_some(viewer.as_str());
                assert_cafe_content_access_client(&client, &post.target_id, v).await?;
            }
            let replies = load_post_replies_tree_client(&client, &pid, &viewer).await?;
            post.reply_count = count_reply_tree(&replies) as i64;
            let like_count: i64 = client.query_opt(sql::COUNT_POST_LIKES_CLIENT_SQL, &[&pid, &viewer])
                .await.map_err(map_community_pg_error)?.map(|r| r.try_get(0).map_err(decode_err)).transpose()?.unwrap_or(0);
            let viewer_liked = if !viewer.is_empty() {
                client.query_opt(sql::CHECK_VIEWER_POST_LIKE_SQL, &[&pid, &viewer]).await.map_err(map_community_pg_error)?.is_some()
            } else {
                false
            };
            let atts = if post.scope == "cafe" {
                Some(load_attachments_map_client(&client, std::slice::from_ref(&pid)).await?.remove(&pid).unwrap_or_default())
            } else {
                None
            };
            let mut val = post.to_summary_json(atts);
            if let Some(obj) = val.as_object_mut() {
                obj.insert("replies".into(), Value::Array(replies));
                obj.insert("likeCount".into(), json!(like_count));
                obj.insert("viewerLiked".into(), json!(viewer_liked));
            }
            Ok(val)
        })
    })
}

/// 3. `POST /api/community/posts`
pub fn create_post(pool: &PgRwPool, user_id: &str, body: &Map<String, Value>) -> Result<Value, PgRwError> {
    let actor = require_user_401(user_id)?;
    let mut input = validate_post_input(body)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let cafe_opt = if input.scope == "cafe" {
                let cafe = assert_cafe_posting_access_tx(tx, &input.target_id, &actor).await?;
                input.target_label = cafe.name.clone();
                Some(cafe)
            } else {
                None
            };
            let post_id = random_uuid_v4();
            let tags_json = encode_json_text(&json!(input.tags));
            let images_json = encode_json_text(&json!(input.images));
            let ins_row = tx.query_opt(sql::INSERT_POST_SQL, &[&post_id, &input.scope, &input.target_id, &input.target_label, &actor, &input.kind, &input.title, &input.text, &tags_json, &images_json])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("게시글을 저장하지 못했어요.".into()))?;
            let created_at: String = ins_row.try_get(0).map_err(decode_err)?;
            let mut projected_atts = Vec::new();
            if !input.attachment_ids.is_empty() {
                let cafe = cafe_opt.as_ref().ok_or_else(|| PgRwError::BadRequest("파일은 그룹 보드에 첨부할 수 있어요.".into()))?;
                bind_attachments_tx(tx, &cafe.id, &cafe.slug, &actor, &post_id, &input.attachment_ids).await?;
                let pid_vec = vec![post_id.clone()];
                for r in tx.query(sql::LIST_READY_ATTACHMENTS_FOR_POSTS_SQL, &[&pid_vec]).await.map_err(map_community_pg_error)? {
                    projected_atts.push(attachment_row_to_json(&post_id, &r)?);
                }
            }
            let profile = tx.query_opt(sql::SELECT_USER_PROFILE_CLIENT_SQL, &[&actor]).await.map_err(map_community_pg_error)?;
            let author_name = profile.as_ref().and_then(|r| r.try_get::<_, Option<String>>(1).ok().flatten());
            let author_avatar = profile.as_ref().and_then(|r| r.try_get::<_, Option<String>>(2).ok().flatten());
            let post = PostRow {
                id: post_id, scope: input.scope, target_id: input.target_id, target_label: input.target_label,
                kind: input.kind, title: input.title, text: input.text, tags: input.tags, images: input.images,
                created_at, author_id: actor, author_name, author_avatar, reply_count: 0,
            };
            let is_cafe = post.scope == "cafe";
            Ok(post.to_summary_json(is_cafe.then_some(projected_atts)))
        })
    })
}

/// 4. `DELETE /api/community/posts/:id`
pub fn delete_post(pool: &PgRwPool, post_id: &str, user_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(user_id)?;
    let pid = post_id.trim().to_string();
    if pid.is_empty() || pid.contains('\0') {
        return Err(PgRwError::BadRequest("postId 필요".into()));
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let Some(row) = tx.query_opt(sql::SELECT_POST_FOR_DELETE_SQL, &[&pid]).await.map_err(map_community_pg_error)? else {
                return Ok(crate::http_types::json_deleted(false));
            };
            let scope: String = row.try_get(0).map_err(decode_err)?;
            let target_id: String = row.try_get(1).map_err(decode_err)?;
            let owner_id: String = row.try_get(2).map_err(decode_err)?;
            let mut staff_cafe_id: Option<String> = None;
            if scope == "cafe" {
                let cafe = match load_cafe_by_slug_tx_for_update(tx, &target_id).await {
                    Ok(c) => c,
                    Err(PgRwError::NotFound(_)) => return Ok(crate::http_types::json_deleted(false)),
                    Err(err) => return Err(err),
                };
                let st = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
                if cafe.visibility != "public" && st.effective_role().is_none() {
                    return Ok(crate::http_types::json_deleted(false));
                }
                if owner_id != actor {
                    if !can_moderate_cafe(st.effective_role()) {
                        return Err(PgRwError::Forbidden("작성자 또는 커뮤니티 운영진만 삭제할 수 있어요.".into()));
                    }
                    staff_cafe_id = Some(cafe.id);
                }
            } else if owner_id != actor {
                return Err(PgRwError::Forbidden("작성자만 삭제할 수 있어요.".into()));
            }
            tx.execute(sql::DETACH_POST_ATTACHMENTS_SQL, &[&pid]).await.map_err(map_community_pg_error)?;
            let deleted = tx.query_opt(sql::DELETE_POST_SQL, &[&pid]).await.map_err(map_community_pg_error)?.is_some();
            if deleted {
                if let Some(ref cafe_id) = staff_cafe_id {
                    insert_moderation_log_tx(tx, cafe_id, Some(&actor), "post-removed", Some(&owner_id), Some(&pid), &crate::http_types::json_empty_object()).await?;
                }
            }
            Ok(json!({ "deleted": deleted }))
        })
    })
}

/// 5. `POST /api/community/posts/:id/like`
pub fn toggle_post_like(pool: &PgRwPool, post_id: &str, user_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(user_id)?;
    let pid = post_id.trim().to_string();
    if pid.is_empty() || pid.contains('\0') {
        return Err(PgRwError::BadRequest("postId 필요".into()));
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let row = tx.query_opt(sql::SELECT_POST_ACCESS_FOR_UPDATE_SQL, &[&pid, &actor])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(POST_NOT_FOUND_MSG.to_string()))?;
            let scope: String = row.try_get(0).map_err(decode_err)?;
            let target_id: String = row.try_get(1).map_err(decode_err)?;
            if scope == "cafe" {
                assert_cafe_content_access_tx(tx, &target_id, Some(&actor)).await?;
            }
            let removed = tx.query_opt(sql::DELETE_POST_LIKE_SQL, &[&pid, &actor]).await.map_err(map_community_pg_error)?.is_some();
            let liked = if removed {
                false
            } else {
                tx.execute(sql::INSERT_POST_LIKE_SQL, &[&pid, &actor]).await.map_err(map_community_pg_error)?;
                true
            };
            let like_count: i64 = tx.query_opt(sql::COUNT_POST_LIKES_CLIENT_SQL, &[&pid, &actor])
                .await.map_err(map_community_pg_error)?.map(|r| r.try_get(0).map_err(decode_err)).transpose()?.unwrap_or(0);
            Ok(json!({ "liked": liked, "likeCount": like_count }))
        })
    })
}

/// 6. `POST /api/community/posts/:id/reports`
pub fn report_post(pool: &PgRwPool, post_id: &str, user_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_user_401(user_id)?;
    let pid = post_id.trim().to_string();
    if pid.is_empty() || pid.contains('\0') {
        return Err(PgRwError::BadRequest("postId 필요".into()));
    }
    let reason = validate_report_reason(body)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let row = tx.query_opt(sql::SELECT_POST_ACCESS_FOR_UPDATE_SQL, &[&pid, &actor])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(POST_NOT_FOUND_MSG.to_string()))?;
            let scope: String = row.try_get(0).map_err(decode_err)?;
            let target_id: String = row.try_get(1).map_err(decode_err)?;
            if scope == "cafe" {
                assert_cafe_content_access_tx(tx, &target_id, Some(&actor)).await?;
            }
            tx.execute(sql::INSERT_POST_REPORT_SQL, &[&pid, &actor, &reason]).await.map_err(map_community_pg_error)?;
            Ok(json!({ "reported": true }))
        })
    })
}

/// 7. `GET /api/community/posts/:id/replies`
pub fn list_post_replies(pool: &PgRwPool, post_id: &str, viewer_id: Option<&str>) -> Result<Value, PgRwError> {
    let pid = post_id.trim().to_string();
    if pid.is_empty() || pid.contains('\0') {
        return Err(PgRwError::BadRequest("postId 필요".into()));
    }
    let viewer = optional_viewer_id(viewer_id).unwrap_or_default();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client.query_opt(sql::SELECT_POST_ACCESS_CLIENT_SQL, &[&pid, &viewer])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(POST_NOT_FOUND_MSG.to_string()))?;
            let scope: String = row.try_get(0).map_err(decode_err)?;
            let target_id: String = row.try_get(1).map_err(decode_err)?;
            if scope == "cafe" {
                let v = (!viewer.is_empty()).then_some(viewer.as_str());
                assert_cafe_content_access_client(&client, &target_id, v).await?;
            }
            let tree = load_post_replies_tree_client(&client, &pid, &viewer).await?;
            Ok(Value::Array(tree))
        })
    })
}

/// 8. `POST /api/community/posts/:id/replies`
pub fn create_post_reply(pool: &PgRwPool, post_id: &str, user_id: &str, body: &Map<String, Value>) -> Result<Value, PgRwError> {
    let actor = require_user_401(user_id)?;
    let pid = post_id.trim().to_string();
    if pid.is_empty() || pid.contains('\0') {
        return Err(PgRwError::BadRequest("postId 필요".into()));
    }
    let (text, parent_id) = validate_reply_payload(body)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let row = tx.query_opt(sql::SELECT_POST_ACCESS_FOR_UPDATE_SQL, &[&pid, &actor])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(POST_NOT_FOUND_MSG.to_string()))?;
            let scope: String = row.try_get(0).map_err(decode_err)?;
            let target_id: String = row.try_get(1).map_err(decode_err)?;
            if scope == "cafe" {
                assert_cafe_posting_access_tx(tx, &target_id, &actor).await?;
            }
            check_reply_depth_tx(tx, &pid, parent_id.as_deref(), &actor).await?;
            let reply_id = random_uuid_v4();
            let ins_row = tx.query_opt(sql::INSERT_POST_REPLY_SQL, &[&reply_id, &pid, &parent_id, &actor, &text])
                .await.map_err(map_community_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("댓글을 저장하지 못했어요.".into()))?;
            let created_at: String = ins_row.try_get(0).map_err(decode_err)?;
            let profile = tx.query_opt(sql::SELECT_USER_PROFILE_CLIENT_SQL, &[&actor]).await.map_err(map_community_pg_error)?;
            let name = profile.as_ref().and_then(|r| r.try_get::<_, Option<String>>(1).ok().flatten());
            let avatar = profile.as_ref().and_then(|r| r.try_get::<_, Option<String>>(2).ok().flatten());
            Ok(json!({
                "id": reply_id, "postId": pid, "parentId": parent_id,
                "author": author_json(&actor, name.as_deref(), avatar.as_deref()),
                "text": text, "createdAt": created_at,
            }))
        })
    })
}

/// 9. `DELETE /api/community/posts/:id/replies/:replyId`
pub fn delete_post_reply(pool: &PgRwPool, post_id: &str, reply_id: &str, user_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_401(user_id)?;
    let pid = post_id.trim().to_string();
    let rid = reply_id.trim().to_string();
    if pid.is_empty() || rid.is_empty() || pid.contains('\0') || rid.contains('\0') {
        return Err(PgRwError::BadRequest("postId/replyId 필요".into()));
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let Some(row) = tx.query_opt(sql::SELECT_POST_REPLY_FOR_UPDATE_SQL, &[&rid, &pid]).await.map_err(map_community_pg_error)? else {
                return Ok(crate::http_types::json_deleted_soft_false());
            };
            let reply_owner: String = row.try_get(0).map_err(decode_err)?;
            let scope: String = row.try_get(1).map_err(decode_err)?;
            let target_id: String = row.try_get(2).map_err(decode_err)?;
            let mut staff_cafe_id: Option<String> = None;
            if scope == "cafe" {
                let cafe = match load_cafe_by_slug_tx_for_update(tx, &target_id).await {
                    Ok(c) => c,
                    Err(PgRwError::NotFound(_)) => return Ok(crate::http_types::json_deleted_soft_false()),
                    Err(err) => return Err(err),
                };
                let st = load_viewer_state_tx(tx, &cafe.id, Some(&actor)).await?;
                if cafe.visibility != "public" && st.effective_role().is_none() {
                    return Ok(crate::http_types::json_deleted_soft_false());
                }
                if reply_owner != actor {
                    if !can_moderate_cafe(st.effective_role()) {
                        return Err(PgRwError::Forbidden("작성자 또는 커뮤니티 운영진만 삭제할 수 있어요.".into()));
                    }
                    staff_cafe_id = Some(cafe.id);
                }
            } else if reply_owner != actor {
                return Err(PgRwError::Forbidden("작성자만 삭제할 수 있어요.".into()));
            }
            let has_child = tx.query_opt(sql::CHECK_POST_REPLY_HAS_CHILD_SQL, &[&rid]).await.map_err(map_community_pg_error)?.is_some();
            let deleted = if has_child {
                tx.query_opt(sql::SOFT_DELETE_POST_REPLY_SQL, &[&rid]).await.map_err(map_community_pg_error)?.is_some()
            } else {
                tx.query_opt(sql::HARD_DELETE_POST_REPLY_SQL, &[&rid]).await.map_err(map_community_pg_error)?.is_some()
            };
            if deleted {
                if let Some(ref cafe_id) = staff_cafe_id {
                    insert_moderation_log_tx(tx, cafe_id, Some(&actor), "reply-removed", Some(&reply_owner), Some(&pid), &json!({ "replyId": rid })).await?;
                }
            }
            Ok(json!({ "deleted": deleted, "soft": has_child }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cursor_and_post_validation_hold() {
        let cur_recent = parse_post_cursor(Some("1700000000123:post-1")).unwrap();
        assert_eq!(cur_recent.reply_count, None);
        assert_eq!(cur_recent.id, "post-1");
        assert_eq!(encode_post_cursor(None, &cur_recent.created_at_iso, &cur_recent.id).as_deref(), Some("1700000000123:post-1"));

        let cur_pop = parse_post_cursor(Some("12:1700000000123:post-2")).unwrap();
        assert_eq!(cur_pop.reply_count, Some(12));
        assert_eq!(encode_post_cursor(Some(12), &cur_pop.created_at_iso, &cur_pop.id).as_deref(), Some("12:1700000000123:post-2"));

        assert!(matches!(validate_report_reason(&json!({ "reason": "짧음" })), Err(PgRwError::BadRequest(_))));
        assert!(validate_report_reason(&json!({ "reason": "반복적인 스팸 게시물이라 신고합니다." })).is_ok());

        let mut bad = Map::new();
        bad.insert("scope".into(), json!("title"));
        bad.insert("targetId".into(), json!("w-1"));
        bad.insert("targetLabel".into(), json!("작품"));
        bad.insert("title".into(), json!("제목입니다"));
        bad.insert("text".into(), json!("본문입니다"));
        bad.insert("attachmentIds".into(), json!(["550e8400-e29b-41d4-a716-446655440000"]));
        assert!(matches!(validate_post_input(&bad), Err(PgRwError::BadRequest(_))));
    }
}
