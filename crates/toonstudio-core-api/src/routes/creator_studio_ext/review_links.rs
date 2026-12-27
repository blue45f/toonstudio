#![forbid(unsafe_code)]
//! `StudioProductionController` 외부 검수 링크(3) 및 외부 검토 조회·피드백(2) 엔드포인트.
//! 검토 토큰은 SHA-256 해시로만 원장에 보관하며 평문 토큰은 발급 응답에 1회만 반환한다.

use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::ledger::{CreatorStudioExtLedger, StoredReviewFeedback, StoredReviewLink};
use super::{
    is_opaque_id, load_work_access, load_work_full_snapshot, parse_json_body,
    private_no_store_json, require_auth_forbidden,
};
use crate::crypto::{
    base64url_encode, format_iso8601_utc, random_bytes, random_uuid_v4, sha256_hex,
    unix_timestamp_ms,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

const MAX_ACTIVE_REVIEW_LINKS: usize = 50;
const MAX_REVIEW_FEEDBACK: usize = 1_000;

fn review_link_summary_json(link: &StoredReviewLink) -> Value {
    json!({
        "id": link.id,
        "workId": link.work_id,
        "role": link.role,
        "pageIds": link.page_ids,
        "watermark": link.watermark,
        "allowDownload": link.allow_download,
        "expiresAt": link.expires_at,
        "revokedAt": link.revoked_at,
        "createdAt": link.created_at,
    })
}

pub(super) fn project_work_pages(content: &Value) -> Vec<(String, usize, String)> {
    let Some(arr) = content
        .get("pages")
        .or_else(|| content.get("pagesList"))
        .and_then(Value::as_array)
    else {
        return Vec::new();
    };
    let mut used = HashSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for (idx, item) in arr.iter().enumerate() {
        let fallback = format!("page-{}", idx + 1);
        let raw_id = item.get("id").and_then(Value::as_str);
        let mut pid = raw_id
            .filter(|s| is_opaque_id(s, 160))
            .map(str::to_string)
            .unwrap_or_else(|| fallback.clone());
        if !used.insert(pid.clone()) {
            let mut suffix = 2usize;
            loop {
                let candidate = format!("{fallback}-{suffix}");
                if used.insert(candidate.clone()) {
                    pid = candidate;
                    break;
                }
                suffix += 1;
            }
        }
        let src = item
            .as_str()
            .or_else(|| item.get("source").and_then(Value::as_str))
            .or_else(|| item.get("url").and_then(Value::as_str))
            .unwrap_or("")
            .to_string();
        out.push((pid, idx, src));
    }
    out
}

pub(super) fn list_review_links(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.manage_members {
        return Err(ApiError::forbidden(
            "이 작품의 외부 검토 링크를 관리할 권한이 없어요.",
        ));
    }
    let val = run_ledger(state, ledger, true, |data| {
        let mut links: Vec<&StoredReviewLink> = data
            .review_links
            .values()
            .filter(|l| l.work_id == work_id)
            .collect();
        links.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        links.truncate(100);
        Ok(Value::Array(
            links.into_iter().map(review_link_summary_json).collect(),
        ))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn create_review_link(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let body = parse_json_body(req)?;
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("검토 링크 생성 요청을 확인해 주세요."))?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "role" | "pageIds" | "watermark" | "allowDownload" | "expiresInHours"
        )
    }) {
        return Err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    let role = obj
        .get("role")
        .and_then(Value::as_str)
        .filter(|r| matches!(*r, "viewer" | "commenter"))
        .ok_or_else(|| ApiError::bad_request("역할은 viewer 또는 commenter여야 해요."))?;
    let raw_pages = obj
        .get("pageIds")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 500)
        .ok_or_else(|| ApiError::bad_request("pageIds 배열이 필요해요."))?;
    let mut page_ids = Vec::with_capacity(raw_pages.len());
    let mut seen_pages = HashSet::with_capacity(raw_pages.len());
    for p in raw_pages {
        let pid = p
            .as_str()
            .filter(|s| is_opaque_id(s, 160))
            .ok_or_else(|| ApiError::bad_request("페이지 식별자를 확인해 주세요."))?;
        if !seen_pages.insert(pid) {
            return Err(ApiError::bad_request(
                "검토 페이지를 중복 지정할 수 없어요.",
            ));
        }
        page_ids.push(pid.to_string());
    }
    let watermark = obj
        .get("watermark")
        .and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("watermark 설정이 필요해요."))?;
    let allow_download = obj
        .get("allowDownload")
        .and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("allowDownload 설정이 필요해요."))?;
    let expires_in_hours = obj
        .get("expiresInHours")
        .and_then(Value::as_u64)
        .filter(|&h| (1..=720).contains(&h))
        .ok_or_else(|| ApiError::bad_request("만료 시간은 1..=720시간이어야 해요."))?;

    let work = load_work_full_snapshot(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.manage_members {
        return Err(ApiError::forbidden(
            "이 작품의 외부 검토 링크를 관리할 권한이 없어요.",
        ));
    }
    let available: HashSet<String> = project_work_pages(&work.content)
        .into_iter()
        .map(|(pid, _, _)| pid)
        .collect();
    if page_ids.iter().any(|pid| !available.contains(pid)) {
        return Err(ApiError::bad_request(
            "선택한 검토 페이지가 현재 작품에 없거나 더 이상 존재하지 않아요.",
        ));
    }
    let raw_token = random_bytes(32)
        .map(|b| base64url_encode(&b))
        .unwrap_or_else(|_| format!("{}{}", random_uuid_v4(), random_uuid_v4()).replace('-', ""));
    let token_hash = sha256_hex(raw_token.as_bytes());
    let now_ms = unix_timestamp_ms();
    let expires_at_ms = now_ms.saturating_add(expires_in_hours * 3_600_000);
    let created_at = format_iso8601_utc(now_ms);
    let expires_at = format_iso8601_utc(expires_at_ms);

    let val = run_ledger(state, ledger, false, |data| {
        let active_count = data
            .review_links
            .values()
            .filter(|l| l.work_id == work_id && l.revoked_at.is_none() && l.expires_at_ms > now_ms)
            .count();
        if active_count >= MAX_ACTIVE_REVIEW_LINKS {
            return Err(ApiError::new(
                413,
                json!({
                    "statusCode": 413,
                    "error": "Payload Too Large",
                    "message": "한 작품에 동시에 활성화할 수 있는 검토 링크 수를 초과했어요.",
                }),
            ));
        }
        let link = StoredReviewLink {
            id: random_uuid_v4(),
            work_id: work_id.to_string(),
            token_hash,
            role: role.to_string(),
            page_ids,
            watermark,
            allow_download,
            expires_at_ms,
            expires_at,
            revoked_at: None,
            created_by: actor.to_string(),
            created_at,
        };
        let mut summary = review_link_summary_json(&link);
        if let Some(m) = summary.as_object_mut() {
            m.insert("token".into(), Value::String(raw_token.clone()));
        }
        data.review_links.insert(link.id.clone(), link);
        Ok(summary)
    })?;
    Ok(private_no_store_json(201, &val))
}

pub(super) fn revoke_review_link(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    link_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    let work = load_work_access(state, work_id, Some(actor))?
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !work.access.manage_members {
        return Err(ApiError::forbidden(
            "이 작품의 외부 검토 링크를 관리할 권한이 없어요.",
        ));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let val = run_ledger(state, ledger, false, |data| {
        let link = data
            .review_links
            .get_mut(link_id)
            .filter(|l| l.work_id == work_id)
            .ok_or_else(|| ApiError::not_found("검토 링크를 찾을 수 없어요."))?;
        if link.revoked_at.is_none() {
            link.revoked_at = Some(now_iso);
        }
        Ok(review_link_summary_json(link))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn validate_review_token(token: &str) -> Result<String, ApiError> {
    if !(32..=128).contains(&token.len())
        || !token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
    {
        return Err(ApiError::bad_request(
            "검토 링크 토큰 형식이 올바르지 않아요.",
        ));
    }
    Ok(sha256_hex(token.as_bytes()))
}

fn gone_err(msg: &str) -> ApiError {
    ApiError::new(
        410,
        json!({ "statusCode": 410, "error": "Gone", "message": msg }),
    )
}

pub(super) fn get_external_review(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    token: &str,
) -> Result<HttpResponse, ApiError> {
    let token_hash = validate_review_token(token)?;
    let now_ms = unix_timestamp_ms();
    let link_val = run_ledger(state, ledger, true, |data| {
        let link = data
            .review_links
            .values()
            .find(|l| l.token_hash == token_hash)
            .ok_or_else(|| ApiError::not_found("검토 링크를 찾을 수 없어요."))?;
        if link.revoked_at.is_some() {
            return Err(gone_err("검토 링크가 폐기됐어요."));
        }
        if link.expires_at_ms <= now_ms {
            return Err(gone_err("검토 링크의 유효 기간이 끝났어요."));
        }
        Ok(serde_json::to_value(link).unwrap_or(Value::Null))
    })?;
    let link: StoredReviewLink = serde_json::from_value(link_val)
        .map_err(|_| ApiError::not_found("검토 링크를 찾을 수 없어요."))?;
    let work = load_work_full_snapshot(state, &link.work_id, None)?
        .ok_or_else(|| ApiError::not_found("검토 링크를 찾을 수 없어요."))?;
    let allowed: HashSet<&str> = link.page_ids.iter().map(String::as_str).collect();
    let pages: Vec<Value> = project_work_pages(&work.content)
        .into_iter()
        .filter(|(pid, _, _)| allowed.is_empty() || allowed.contains(pid.as_str()))
        .map(|(id, index, source)| json!({ "id": id, "index": index, "source": source }))
        .collect();
    let body = json!({
        "link": {
            "id": link.id,
            "role": link.role,
            "pageIds": link.page_ids,
            "watermark": link.watermark,
            "allowDownload": link.allow_download,
            "expiresAt": link.expires_at,
        },
        "work": {
            "id": link.work_id,
            "title": work.title,
            "description": work.synopsis,
            "cover": work.content.get("cover").and_then(Value::as_str).unwrap_or(""),
            "pages": pages,
        },
        "feedback": [],
    });
    Ok(private_no_store_json(200, &body))
}

pub(super) fn add_external_review_feedback(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    token: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let token_hash = validate_review_token(token)?;
    let parsed = parse_json_body(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| ApiError::bad_request("검토 의견 형식이 올바르지 않아요."))?;
    if obj
        .keys()
        .any(|k| !matches!(k.as_str(), "kind" | "reviewerName" | "anchor" | "body"))
    {
        return Err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    let kind = obj
        .get("kind")
        .and_then(Value::as_str)
        .filter(|k| matches!(*k, "comment" | "approve" | "reject"))
        .ok_or_else(|| ApiError::bad_request("검토 의견 종류를 확인해 주세요."))?;
    let reviewer_raw = obj
        .get("reviewerName")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 120)
        .ok_or_else(|| ApiError::bad_request("검토자 이름을 입력해 주세요."))?;
    let body_text = obj
        .get("body")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| s.chars().count() <= 4_000)
        .ok_or_else(|| ApiError::bad_request("검토 의견 내용을 확인해 주세요."))?;
    if kind != "approve" && body_text.is_empty() {
        return Err(ApiError::bad_request(
            "댓글 또는 반려 사유를 입력해 주세요.",
        ));
    }
    let anchor = parse_feedback_anchor(obj.get("anchor"))?;
    let reviewer_user_id = ctx.auth_user.as_ref().map(|s| s.user_id.clone());
    let now_ms = unix_timestamp_ms();
    let now_iso = format_iso8601_utc(now_ms);

    let link_meta = run_ledger(state, ledger, true, |data| {
        let link = data
            .review_links
            .values()
            .find(|l| l.token_hash == token_hash)
            .ok_or_else(|| ApiError::not_found("검토 링크를 찾을 수 없어요."))?;
        Ok(json!({ "workId": link.work_id }))
    })?;
    let work_id = link_meta["workId"].as_str().unwrap_or("").to_string();
    let work_page_ids: HashSet<String> = load_work_full_snapshot(state, &work_id, None)?
        .map(|w| {
            project_work_pages(&w.content)
                .into_iter()
                .map(|(p, _, _)| p)
                .collect()
        })
        .unwrap_or_default();

    let val = run_ledger(state, ledger, false, |data| {
        let link = data
            .review_links
            .values()
            .find(|l| l.token_hash == token_hash)
            .cloned()
            .ok_or_else(|| ApiError::not_found("검토 링크를 찾을 수 없어요."))?;
        if link.revoked_at.is_some() {
            return Err(gone_err("검토 링크가 폐기됐어요."));
        }
        if link.expires_at_ms <= now_ms {
            return Err(gone_err("검토 링크의 유효 기간이 끝났어요."));
        }
        if link.role != "commenter" {
            return Err(ApiError::forbidden(
                "이 링크에는 검토 의견 작성 권한이 없어요.",
            ));
        }
        if let Some(ref a) = anchor {
            let pid = a.get("pageId").and_then(Value::as_str).unwrap_or("");
            let allowed = link.page_ids.is_empty() || link.page_ids.iter().any(|p| p == pid);
            if !allowed || !work_page_ids.contains(pid) {
                return Err(ApiError::forbidden(
                    "이 링크에는 검토 의견 작성 권한이 없어요.",
                ));
            }
        }
        let list = data.review_feedback.entry(link.id.clone()).or_default();
        if list.len() >= MAX_REVIEW_FEEDBACK {
            return Err(ApiError::new(
                413,
                json!({
                    "statusCode": 413,
                    "error": "Payload Too Large",
                    "message": "이 검토 링크에 저장할 수 있는 의견 수를 초과했어요.",
                }),
            ));
        }
        let reviewer_name = if reviewer_user_id.is_some() {
            reviewer_raw.to_string()
        } else {
            format!("(미인증) {reviewer_raw}")
        };
        let rec = StoredReviewFeedback {
            id: random_uuid_v4(),
            review_link_id: link.id.clone(),
            kind: kind.to_string(),
            reviewer_name: reviewer_name.clone(),
            reviewer_user_id: reviewer_user_id.clone(),
            anchor: anchor.clone(),
            body: body_text.to_string(),
            created_at: now_iso.clone(),
        };
        list.push(rec.clone());
        Ok(json!({
            "id": rec.id,
            "kind": rec.kind,
            "reviewerName": rec.reviewer_name,
            "anchor": rec.anchor,
            "body": rec.body,
            "createdAt": rec.created_at,
        }))
    })?;
    Ok(private_no_store_json(201, &val))
}

pub(super) fn parse_feedback_anchor(val: Option<&Value>) -> Result<Option<Value>, ApiError> {
    match val {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Object(map)) => {
            if map
                .keys()
                .any(|k| !matches!(k.as_str(), "pageId" | "x" | "y"))
            {
                return Err(ApiError::bad_request("앵커 필드가 올바르지 않아요."));
            }
            let pid = map
                .get("pageId")
                .and_then(Value::as_str)
                .filter(|s| is_opaque_id(s, 160))
                .ok_or_else(|| ApiError::bad_request("앵커 pageId를 확인해 주세요."))?;
            let x = map.get("x");
            let y = map.get("y");
            if x.is_some() != y.is_some() {
                return Err(ApiError::bad_request("좌표는 x와 y를 함께 입력해야 해요."));
            }
            let mut out = Map::new();
            out.insert("pageId".into(), json!(pid));
            if let (Some(xv), Some(yv)) = (x, y) {
                let xf = xv
                    .as_f64()
                    .filter(|n| n.is_finite() && (0.0..=1.0).contains(n))
                    .ok_or_else(|| ApiError::bad_request("앵커 x 좌표를 확인해 주세요."))?;
                let yf = yv
                    .as_f64()
                    .filter(|n| n.is_finite() && (0.0..=1.0).contains(n))
                    .ok_or_else(|| ApiError::bad_request("앵커 y 좌표를 확인해 주세요."))?;
                out.insert("x".into(), json!(xf));
                out.insert("y".into(), json!(yf));
            }
            Ok(Some(Value::Object(out)))
        }
        _ => Err(ApiError::bad_request("앵커 형식이 올바르지 않아요.")),
    }
}
