//! `feedback` 모듈 핸들러 (`/api/feedback/posts*`).

use serde_json::{json, Value};

use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_domain_types::{
    FeedbackListFilter, FeedbackProgressUpdateInput, NewFeedbackPostInput, NewFeedbackReplyInput,
};
use crate::storage_types::StorageError;

const FEEDBACK_POSTS_PREFIX: &str = "/api/feedback/posts/";

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    let lower = req.normalized_lower_path.as_str();
    if lower == "/api/feedback/posts" {
        return match req.method {
            HttpMethod::Get | HttpMethod::Head => list_posts(req, ctx, storage).map(Some),
            HttpMethod::Post => create_post(req, ctx, storage).map(Some),
            _ => Ok(None),
        };
    }
    if !lower.starts_with(FEEDBACK_POSTS_PREFIX) {
        return Ok(None);
    }
    let Some(rest_orig) = req.path.get(FEEDBACK_POSTS_PREFIX.len()..) else {
        return Ok(None);
    };
    if rest_orig.is_empty() {
        return Ok(None);
    }
    if let Some((post_id, sub)) = rest_orig.split_once('/') {
        if post_id.is_empty() || sub.contains('/') {
            return Ok(None);
        }
        return match (&req.method, sub.to_ascii_lowercase().as_str()) {
            (HttpMethod::Get | HttpMethod::Head, "replies") => {
                list_replies(post_id, storage).map(Some)
            }
            (HttpMethod::Post, "replies") => create_reply(post_id, req, ctx, storage).map(Some),
            (HttpMethod::Post, "vote") => vote_post(post_id, req, ctx, storage).map(Some),
            (HttpMethod::Post, "progress") => change_progress(post_id, req, ctx, storage).map(Some),
            _ => Ok(None),
        };
    }
    if req.method == HttpMethod::Get || req.method == HttpMethod::Head {
        return get_post(rest_orig, ctx, storage).map(Some);
    }
    Ok(None)
}
fn no_store_private(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

fn no_store_public(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

fn require_uid(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

fn enforce_user_rate_limit(
    storage: &dyn CoreStorage,
    prefix: &str,
    uid: &str,
    limit: usize,
) -> Result<(), ApiError> {
    let key = format!("fb:{prefix}:{uid}");
    if !storage.check_rate_limit(&key, limit, 10 * 60_000, unix_timestamp_ms()) {
        return Err(ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요." }),
        ));
    }
    Ok(())
}

fn map_storage_error(err: StorageError) -> ApiError {
    match err {
        StorageError::NotFound(m) => ApiError::not_found(&m),
        StorageError::Forbidden(m) => ApiError::forbidden(&m),
        StorageError::BadRequest(m) => ApiError::bad_request(&m),
        StorageError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(&code, &message, details),
        StorageError::Unavailable(m) => ApiError::new(503, json!({ "error": m })),
        other => ApiError::new(500, json!({ "error": other.to_string() })),
    }
}

fn clean_text(raw: Option<&Value>) -> String {
    let Some(s) = raw.and_then(Value::as_str) else {
        return String::new();
    };
    let unified = s.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = unified.trim();
    let mut out = String::with_capacity(trimmed.len());
    let mut run = 0_u8;
    for ch in trimmed.chars() {
        if ch == '\n' {
            run += 1;
            if run <= 2 {
                out.push('\n');
            }
        } else {
            run = 0;
            out.push(ch);
        }
    }
    out
}

fn list_posts(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let mine = req.query_first("mine") == Some("true");
    let viewer_id = ctx.auth_user.as_ref().map(|u| u.user_id.clone());
    if mine && viewer_id.is_none() {
        return Err(ApiError::unauthorized(
            None,
            "내 제보를 보려면 로그인해 주세요.",
        ));
    }
    let category = match req.query_first("category") {
        Some(c @ ("bug" | "idea" | "request" | "question")) => c.to_string(),
        _ => "all".to_string(),
    };
    let status = match req.query_first("status") {
        Some(s @ ("open" | "answered")) => s.to_string(),
        _ => "all".to_string(),
    };
    let progress = match req.query_first("progress") {
        Some(
            p
            @ ("received" | "reviewing" | "planned" | "in_progress" | "completed" | "not_planned"),
        ) => p.to_string(),
        _ => "all".to_string(),
    };
    let limit = match req.query_first("limit") {
        Some(s) if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) => s
            .parse::<usize>()
            .map(|n| if n > 0 { n.clamp(1, 50) } else { 20 })
            .unwrap_or(20),
        _ => 20,
    };
    let (cursor_ms, cursor_id) = match req.query_first("cursor") {
        None => (None, None),
        Some(raw) => {
            let (ms, id) = parse_cursor(raw).ok_or_else(|| {
                ApiError::bad_request("페이지 정보가 만료되었어요. 목록을 새로고침해 주세요.")
            })?;
            (Some(ms), Some(id))
        }
    };
    let filter = FeedbackListFilter {
        category,
        status,
        progress,
        query: req
            .query_first("q")
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase()
            .chars()
            .take(200)
            .collect(),
        tag: req
            .query_first("tag")
            .unwrap_or("")
            .trim()
            .trim_start_matches('#')
            .to_ascii_lowercase()
            .chars()
            .take(20)
            .collect(),
        cursor_ms,
        cursor_id,
        limit,
        viewer_id,
        mine,
        id: None,
    };
    let page = storage
        .list_feedback_posts(filter)
        .map_err(map_storage_error)?;
    Ok(no_store_private(200, &page))
}
fn parse_cursor(raw: &str) -> Option<(u64, String)> {
    let (ts_raw, id) = raw.split_once(':')?;
    if ts_raw.is_empty() || ts_raw.len() > 16 || !ts_raw.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    if id.is_empty()
        || id.len() > 80
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
    {
        return None;
    }
    let ms = ts_raw.parse::<u64>().ok()?;
    if ms == 0 {
        return None;
    }
    Some((ms, id.to_string()))
}

fn get_post(
    post_id: &str,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let viewer_id = ctx.auth_user.as_ref().map(|u| u.user_id.as_str());
    let post = storage
        .get_feedback_post(post_id, viewer_id)
        .map_err(map_storage_error)?;
    Ok(no_store_private(200, &post))
}

fn create_post(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    enforce_user_rate_limit(storage, "post", uid, 8)?;
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("제보 내용을 확인해 주세요."))?;
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("제보 내용을 확인해 주세요."))?;
    let category = match obj.get("category") {
        None => "question",
        Some(Value::String(s)) if matches!(s.as_str(), "bug" | "idea" | "request" | "question") => {
            s.as_str()
        }
        _ => return Err(ApiError::bad_request("올바른 제보 유형을 선택해 주세요.")),
    };
    let Some(raw_title) = obj.get("title").and_then(Value::as_str) else {
        return Err(ApiError::bad_request("제목과 내용을 입력해 주세요."));
    };
    if obj.get("text").and_then(Value::as_str).is_none() {
        return Err(ApiError::bad_request("제목과 내용을 입력해 주세요."));
    }
    let title: String = raw_title.split_whitespace().collect::<Vec<_>>().join(" ");
    let text = clean_text(obj.get("text"));
    if raw_title.trim().chars().count() > 100 {
        return Err(ApiError::bad_request("제목은 100자 이하로 입력해 주세요."));
    }
    if text.chars().count() > 2000 {
        return Err(ApiError::bad_request("본문은 2000자 이하로 입력해 주세요."));
    }
    if title.chars().count() < 2 {
        return Err(ApiError::bad_request("제목은 2자 이상 입력해 주세요."));
    }
    if text.chars().count() < 5 {
        return Err(ApiError::bad_request("내용은 5자 이상 입력해 주세요."));
    }
    let metadata = parse_feedback_metadata(obj.get("metadata"))?;
    let tags = clean_feedback_tags(obj.get("tags"));
    let now_iso = crate::crypto::format_iso8601_utc(unix_timestamp_ms());
    let entry = storage
        .create_feedback_post(
            uid,
            NewFeedbackPostInput {
                category: category.to_string(),
                title,
                text,
                tags,
                metadata,
            },
            &now_iso,
        )
        .map_err(map_storage_error)?;
    Ok(no_store_public(201, &entry))
}

fn parse_feedback_metadata(raw: Option<&Value>) -> Result<Value, ApiError> {
    let Some(val) = raw else {
        return Ok(json!({}));
    };
    let map = val
        .as_object()
        .ok_or_else(|| ApiError::bad_request("추가 정보를 확인해 주세요."))?;
    let mut out = serde_json::Map::new();
    if let Some(area) = map.get("area") {
        let Some(a) = area.as_str().filter(|s| {
            matches!(
                *s,
                "studio" | "drawing" | "3d" | "assets" | "ai" | "account" | "other"
            )
        }) else {
            return Err(ApiError::bad_request("관련 기능을 선택해 주세요."));
        };
        out.insert("area".into(), Value::String(a.to_string()));
    }
    for key in ["steps", "expected", "actual"] {
        if let Some(v) = map.get(key) {
            if !v.is_string() {
                return Err(ApiError::bad_request("재현 정보를 텍스트로 입력해 주세요."));
            }
            let cleaned = clean_text(Some(v));
            if cleaned.chars().count() > 1200 {
                return Err(ApiError::bad_request(
                    "재현 정보는 항목당 1200자 이하로 입력해 주세요.",
                ));
            }
            if !cleaned.is_empty() {
                out.insert(key.into(), Value::String(cleaned));
            }
        }
    }
    if let Some(p) = map.get("path").and_then(Value::as_str) {
        if let Some(safe) = safe_feedback_path(p) {
            out.insert("path".into(), Value::String(safe));
        }
    }
    Ok(Value::Object(out))
}

fn safe_feedback_path(raw: &str) -> Option<String> {
    if raw.chars().count() > 1000
        || !raw.starts_with('/')
        || raw.starts_with("//")
        || raw.contains('\\')
    {
        return None;
    }
    let path = raw.split(['?', '#']).next().unwrap_or("");
    let trimmed = path.strip_suffix('/').unwrap_or(path);
    if matches!(
        trimmed,
        "" | "/studio"
            | "/studio/brushes"
            | "/studio/assets"
            | "/studio/templates"
            | "/studio/video"
            | "/studio/music"
            | "/brush-studio"
            | "/community"
            | "/feedback"
            | "/marketplace"
            | "/assets"
            | "/templates"
            | "/account"
            | "/login"
    ) {
        Some(path.to_string())
    } else {
        None
    }
}

fn clean_feedback_tags(raw: Option<&Value>) -> Vec<String> {
    let Some(arr) = raw.and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for item in arr {
        let Some(s) = item.as_str() else {
            continue;
        };
        let clean: String = s
            .trim()
            .trim_start_matches('#')
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(20)
            .collect();
        let key = clean.to_ascii_lowercase();
        if !clean.is_empty() && seen.insert(key) {
            out.push(clean);
            if out.len() == 5 {
                break;
            }
        }
    }
    out
}

fn list_replies(post_id: &str, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let tree = storage
        .list_feedback_replies(post_id)
        .map_err(map_storage_error)?;
    Ok(no_store_public(200, &Value::Array(tree)))
}

fn create_reply(
    post_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    enforce_user_rate_limit(storage, "reply", uid, 30)?;
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("답변 내용을 입력해 주세요."))?;
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("답변 내용을 입력해 주세요."))?;
    let text = clean_text(obj.get("text"));
    if text.is_empty() {
        return Err(ApiError::bad_request("답변 내용을 입력해 주세요."));
    }
    if text.chars().count() > 1500 {
        return Err(ApiError::bad_request("답변은 1500자 이하로 입력해 주세요."));
    }
    let parent_id = match obj.get("parentId") {
        None | Some(Value::Null) => None,
        Some(Value::String(s))
            if !s.is_empty()
                && s.len() <= 80
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-')) =>
        {
            Some(s.clone())
        }
        _ => return Err(ApiError::bad_request("상위 답변을 확인해 주세요.")),
    };
    let now_iso = crate::crypto::format_iso8601_utc(unix_timestamp_ms());
    let created = storage
        .create_feedback_reply(
            NewFeedbackReplyInput {
                post_id: post_id.to_string(),
                parent_id,
                user_id: uid.to_string(),
                text,
            },
            &now_iso,
        )
        .map_err(map_storage_error)?;
    Ok(no_store_public(201, &created))
}

fn vote_post(
    post_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    enforce_user_rate_limit(storage, "vote", uid, 100)?;
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("공감 여부를 확인해 주세요."))?;
    let Some(voted) = body.get("voted").and_then(Value::as_bool) else {
        return Err(ApiError::bad_request("공감 여부를 확인해 주세요."));
    };
    let (out_voted, vote_count) = storage
        .set_feedback_vote(post_id, uid, voted)
        .map_err(map_storage_error)?;
    Ok(no_store_public(
        201,
        &json!({ "voted": out_voted, "voteCount": vote_count }),
    ))
}

fn change_progress(
    post_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    enforce_user_rate_limit(storage, "progress", uid, 60)?;
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("처리 상태를 확인해 주세요."))?;
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("처리 상태를 확인해 주세요."))?;
    let Some(progress) = obj
        .get("progress")
        .and_then(Value::as_str)
        .filter(|p| is_valid_progress(p))
    else {
        return Err(ApiError::bad_request("처리 상태를 확인해 주세요."));
    };
    let Some(expected) = obj
        .get("expectedProgress")
        .and_then(Value::as_str)
        .filter(|p| is_valid_progress(p))
    else {
        return Err(ApiError::bad_request("처리 상태를 확인해 주세요."));
    };
    let note = clean_text(obj.get("note"));
    let note_len = note.chars().count();
    if !(2..=1000).contains(&note_len) {
        return Err(ApiError::bad_request(
            "처리 안내를 2~1000자로 입력해 주세요.",
        ));
    }
    let now_iso = crate::crypto::format_iso8601_utc(unix_timestamp_ms());
    let updated = storage
        .update_feedback_progress(
            FeedbackProgressUpdateInput {
                post_id: post_id.to_string(),
                user_id: uid.to_string(),
                progress: progress.to_string(),
                note,
                expected_progress: expected.to_string(),
            },
            &now_iso,
        )
        .map_err(map_storage_error)?;
    Ok(no_store_public(201, &updated))
}

fn is_valid_progress(p: &str) -> bool {
    matches!(
        p,
        "received" | "reviewing" | "planned" | "in_progress" | "completed" | "not_planned"
    )
}
