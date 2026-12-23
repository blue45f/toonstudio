#![forbid(unsafe_code)]
//! 게시글·이미지·댓글·신고 입력 검증, 커서 인코딩 및 답글 트리 조립 유틸리티.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Map, Value};

use super::types::{
    ATTACHMENT_MAX_COUNT, MAX_POST_TEXT_LENGTH, MAX_POST_TITLE_LENGTH, MAX_REPLY_DEPTH,
    MAX_REPLY_TEXT_LENGTH, POST_KINDS, POST_SCOPES,
};
use super::{clean_inline, clean_multiline, normalize_multiline, value_as_string};
use crate::routes::domain_users::Profiles;
use crate::routes::me_validation::{is_valid_base64, is_valid_uuid};
use crate::security_middleware::ApiError;

const IMAGE_MAX_BYTES: usize = 2 * 1024 * 1024;
const IMAGE_MAX_COUNT: usize = 3;
const MAX_TAG_FILTER_LEN: usize = 30;

pub(super) struct ValidatedPostInput {
    pub scope: String,
    pub target_id: String,
    pub target_label: String,
    pub kind: String,
    pub title: String,
    pub text: String,
    pub tags: Vec<String>,
    pub images: Vec<String>,
    pub attachment_ids: Vec<String>,
}

pub(super) struct ValidatedReplyInput {
    pub text: String,
    pub parent_id: Option<String>,
    pub spoiler: bool,
}

#[derive(Debug, Clone)]
pub(super) struct PostCursor {
    pub created_at_ms: u64,
    pub id: String,
    pub reply_count: Option<usize>,
}

pub(super) struct FlatReplyRow {
    pub id: String,
    pub parent_id: Option<String>,
    pub base_json: Map<String, Value>,
    pub deleted: bool,
}

fn data_url_bytes(url: &str) -> usize {
    let b64 = url.split_once(',').map_or(url, |(_, rest)| rest);
    let pad = if b64.ends_with("==") {
        2
    } else if b64.ends_with('=') {
        1
    } else {
        0
    };
    ((b64.len() / 4) * 3).saturating_sub(pad)
}

fn is_allowed_image_data_url(raw: &str) -> bool {
    let Some((prefix, b64)) = raw.split_once(";base64,") else {
        return false;
    };
    matches!(
        prefix,
        "data:image/webp" | "data:image/jpeg" | "data:image/png"
    ) && is_valid_base64(b64)
}

fn validate_attachment_images(val: Option<&Value>) -> Result<Vec<String>, ApiError> {
    let Some(v) = val else {
        return Ok(Vec::new());
    };
    if v.is_null() {
        return Ok(Vec::new());
    }
    let arr = v
        .as_array()
        .ok_or_else(|| ApiError::bad_request("첨부 형식이 올바르지 않아요."))?;
    if arr.len() > IMAGE_MAX_COUNT {
        return Err(ApiError::bad_request(&format!(
            "이미지는 최대 {IMAGE_MAX_COUNT}장까지 첨부할 수 있어요."
        )));
    }
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(s) = item.as_str() else {
            return Err(ApiError::bad_request(
                "이미지는 webp/jpeg/png 데이터 URL만 첨부할 수 있어요.",
            ));
        };
        if !is_allowed_image_data_url(s) {
            return Err(ApiError::bad_request(
                "이미지는 webp/jpeg/png 데이터 URL만 첨부할 수 있어요.",
            ));
        }
        if data_url_bytes(s) > IMAGE_MAX_BYTES {
            return Err(ApiError::bad_request("이미지 한 장은 2MB 이하여야 해요."));
        }
        out.push(s.to_string());
    }
    Ok(out)
}

fn validate_attachment_ids(val: Option<&Value>) -> Result<Vec<String>, ApiError> {
    let Some(v) = val else {
        return Ok(Vec::new());
    };
    if v.is_null() {
        return Ok(Vec::new());
    }
    let arr = v
        .as_array()
        .ok_or_else(|| ApiError::bad_request("그룹 보드의 파일 첨부를 확인해 주세요."))?;
    if arr.len() > ATTACHMENT_MAX_COUNT {
        return Err(ApiError::bad_request("그룹 보드의 파일 첨부를 확인해 주세요."));
    }
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let s = item
            .as_str()
            .filter(|id| is_valid_uuid(id))
            .ok_or_else(|| ApiError::bad_request("그룹 보드의 파일 첨부를 확인해 주세요."))?;
        if !seen.insert(s) {
            return Err(ApiError::bad_request("그룹 보드의 파일 첨부를 확인해 주세요."));
        }
        out.push(s.to_string());
    }
    Ok(out)
}

pub(super) fn validate_post_input(body: &Map<String, Value>) -> Result<ValidatedPostInput, ApiError> {
    let scope_raw = value_as_string(body.get("scope"));
    if !POST_SCOPES.contains(&scope_raw.as_str()) {
        return Err(ApiError::bad_request("팬카페 범위가 올바르지 않아요."));
    }
    let target_id = clean_inline(&value_as_string(body.get("targetId")), 160);
    let target_label = clean_inline(&value_as_string(body.get("targetLabel")), 120);
    if target_id.is_empty() || target_label.is_empty() {
        return Err(ApiError::bad_request("팬카페 대상이 필요해요."));
    }
    let kind_raw = value_as_string(body.get("kind"));
    let kind = if POST_KINDS.contains(&kind_raw.as_str()) {
        kind_raw
    } else {
        "talk".to_string()
    };
    let title_raw = value_as_string(body.get("title"));
    let title_trimmed = title_raw.trim();
    if title_trimmed.chars().count() > MAX_POST_TITLE_LENGTH {
        return Err(ApiError::bad_request("제목은 80자 이하로 입력해 주세요."));
    }
    let title = clean_inline(title_trimmed, MAX_POST_TITLE_LENGTH);
    if title.chars().count() < 2 {
        return Err(ApiError::bad_request("제목은 2자 이상 입력해 주세요."));
    }
    let text_norm = normalize_multiline(&value_as_string(body.get("text")));
    if text_norm.chars().count() > MAX_POST_TEXT_LENGTH {
        return Err(ApiError::bad_request("본문은 1200자 이하로 입력해 주세요."));
    }
    if text_norm.chars().count() < 2 {
        return Err(ApiError::bad_request("본문은 2자 이상 입력해 주세요."));
    }
    let tags: Vec<String> = match body.get("tags") {
        Some(Value::Array(arr)) => arr
            .iter()
            .map(|v| clean_inline(&value_as_string(Some(v)), 20))
            .filter(|s| !s.is_empty())
            .take(5)
            .collect(),
        _ => Vec::new(),
    };
    let images = validate_attachment_images(body.get("images"))?;
    let attachment_ids = validate_attachment_ids(body.get("attachmentIds"))?;
    if !attachment_ids.is_empty() && scope_raw != "cafe" {
        return Err(ApiError::bad_request("그룹 보드의 파일 첨부를 확인해 주세요."));
    }
    Ok(ValidatedPostInput {
        scope: scope_raw,
        target_id,
        target_label,
        kind,
        title,
        text: text_norm,
        tags,
        images,
        attachment_ids,
    })
}

pub(super) fn validate_reply_payload(
    body: &Map<String, Value>,
) -> Result<ValidatedReplyInput, ApiError> {
    let text = clean_multiline(&value_as_string(body.get("text")), MAX_REPLY_TEXT_LENGTH);
    if text.is_empty() {
        return Err(ApiError::bad_request("답글 내용을 입력해 주세요."));
    }
    let parent_raw: String = value_as_string(body.get("parentId"))
        .trim()
        .chars()
        .take(80)
        .collect();
    let parent_id = (!parent_raw.is_empty()).then_some(parent_raw);
    let spoiler = match body.get("spoiler") {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64() == Some(1),
        Some(Value::String(s)) => {
            matches!(
                s.trim().to_ascii_lowercase().as_str(),
                "1" | "true" | "on" | "yes"
            )
        }
        _ => false,
    };
    Ok(ValidatedReplyInput {
        text,
        parent_id,
        spoiler,
    })
}

pub(super) fn validate_fan_post_report(body: &Value) -> Result<String, ApiError> {
    let err = || ApiError::bad_request("신고 사유는 10~1000자로 입력해 주세요.");
    let obj = body.as_object().ok_or_else(err)?;
    let raw = obj.get("reason").and_then(Value::as_str).ok_or_else(err)?;
    let reason = normalize_multiline(raw);
    let len = reason.chars().count();
    if !(10..=1_000).contains(&len) {
        return Err(err());
    }
    Ok(reason)
}

pub(super) fn parse_post_cursor(raw: Option<&str>) -> Option<PostCursor> {
    let s = raw?;
    let mut parts = s.splitn(3, ':');
    let first = parts.next()?;
    let second = parts.next()?;
    match parts.next() {
        None => {
            let created_at_ms = first.parse::<u64>().ok()?;
            if second.trim().is_empty() {
                return None;
            }
            Some(PostCursor {
                created_at_ms,
                id: second.to_string(),
                reply_count: None,
            })
        }
        Some(third) => {
            let reply_count = first.parse::<usize>().ok()?;
            let created_at_ms = second.parse::<u64>().ok()?;
            if third.trim().is_empty() {
                return None;
            }
            Some(PostCursor {
                created_at_ms,
                id: third.to_string(),
                reply_count: Some(reply_count),
            })
        }
    }
}

pub(super) fn encode_post_cursor(reply_count: Option<usize>, created_at_ms: u64, id: &str) -> String {
    match reply_count {
        Some(rc) => format!("{rc}:{created_at_ms}:{id}"),
        None => format!("{created_at_ms}:{id}"),
    }
}

pub(super) fn normalize_tag_filter(raw: &str) -> String {
    raw.trim()
        .trim_start_matches('#')
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_lowercase()
        .chars()
        .take(MAX_TAG_FILTER_LEN)
        .collect()
}

pub(super) fn author_json(user_id: &str, profiles: &Profiles) -> Value {
    let prof = profiles.get(user_id);
    json!({
        "id": user_id,
        "name": prof.and_then(|p| p.name.as_deref()).unwrap_or("익명"),
        "avatar": prof.and_then(|p| p.avatar.as_deref()).unwrap_or("#7c5cfc"),
    })
}

/// 플랫 댓글 목록을 트리로 조립한다. 부모가 보이지 않는(차단·누락) 노드는 루트로 승격하고,
/// 소프트 삭제 노드는 `{ deleted: true, text: "", author: { name: "삭제됨", avatar: "#5b5751" } }`로 마스킹한다.
pub(super) fn build_reply_tree_values(rows: Vec<FlatReplyRow>) -> Vec<Value> {
    let visible_ids: HashSet<String> = rows.iter().map(|r| r.id.clone()).collect();
    let mut children_map: HashMap<String, Vec<usize>> = HashMap::new();
    let mut root_indices: Vec<usize> = Vec::new();
    for (idx, row) in rows.iter().enumerate() {
        if let Some(ref pid) = row.parent_id {
            if visible_ids.contains(pid) && pid != &row.id {
                children_map.entry(pid.clone()).or_default().push(idx);
                continue;
            }
        }
        root_indices.push(idx);
    }

    fn materialize(
        idx: usize,
        rows: &[FlatReplyRow],
        children_map: &HashMap<String, Vec<usize>>,
        visited: &mut HashSet<usize>,
    ) -> Value {
        let row = &rows[idx];
        let mut obj = row.base_json.clone();
        if row.deleted {
            obj.insert("deleted".into(), json!(true));
            obj.insert("text".into(), json!(""));
            obj.insert("author".into(), json!({ "name": "삭제됨", "avatar": "#5b5751" }));
        } else {
            obj.insert("deleted".into(), json!(false));
        }
        let mut children = Vec::new();
        if let Some(child_indices) = children_map.get(&row.id) {
            for &c_idx in child_indices {
                if visited.insert(c_idx) {
                    children.push(materialize(c_idx, rows, children_map, visited));
                }
            }
        }
        obj.insert("children".into(), Value::Array(children));
        Value::Object(obj)
    }

    let mut visited = HashSet::new();
    let mut roots = Vec::with_capacity(root_indices.len());
    for r_idx in root_indices {
        if visited.insert(r_idx) {
            roots.push(materialize(r_idx, &rows, &children_map, &mut visited));
        }
    }
    roots
}

pub(super) fn count_reply_tree(items: &[Value]) -> usize {
    items
        .iter()
        .map(|node| {
            let sub = node
                .get("children")
                .and_then(Value::as_array)
                .map_or(0, |arr| count_reply_tree(arr));
            1 + sub
        })
        .sum()
}

pub(super) fn check_reply_depth<'a>(
    parent_id: Option<&'a str>,
    blocked_users: &HashSet<String>,
    lookup: impl Fn(&str) -> Option<(&'a str, Option<&'a str>)>,
) -> Result<(), ApiError> {
    let Some(start) = parent_id else {
        return Ok(());
    };
    let mut seen: HashSet<&str> = HashSet::new();
    let mut current: Option<&str> = Some(start);
    let mut depth = 0_usize;
    while let Some(cid) = current {
        if depth >= MAX_REPLY_DEPTH {
            return Err(ApiError::bad_request(
                "답글은 최대 4단계까지만 작성할 수 있어요.",
            ));
        }
        if !seen.insert(cid) {
            return Err(ApiError::bad_request(
                "답글 관계에 순환이 감지되어 처리할 수 없어요.",
            ));
        }
        let Some((author_id, next_parent)) = lookup(cid) else {
            return Err(ApiError::not_found("답글의 상위 항목을 찾을 수 없어요."));
        };
        if depth == 0 && blocked_users.contains(author_id) {
            return Err(ApiError::not_found("답글의 상위 항목을 찾을 수 없어요."));
        }
        if let Some(np) = next_parent {
            if seen.contains(np) {
                return Err(ApiError::bad_request(
                    "답글 관계에 순환이 감지되어 처리할 수 없어요.",
                ));
            }
        }
        current = next_parent;
        depth += 1;
    }
    Ok(())
}
