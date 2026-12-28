#![forbid(unsafe_code)]
//! 고정 검수 공유(`/api/creator/works/:workId/pinned-review-shares*` · `/api/creator/pinned-review-shares*`, 10 라우트).

use std::collections::HashSet;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::crypto::{
    base64url_encode, format_iso8601_utc, parse_iso8601_ms, random_bytes, sha256_hex,
    unix_timestamp_ms,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger_guard::{
    evict_pinned_share_slot, prune_pinned_share_indexes, MAX_SHARE_INDEX, MAX_STORED_SHARES,
};
use super::pinned_share_guest::{
    guest_decision, guest_feedback, guest_page, guest_view, public_showcase,
};
use super::pinned_share_watermark::supports_pinned_share_watermark;
use super::{
    apply_private_share_headers, canonical_sha256, check_exact_keys,
    compute_work_manager_digest, err_code, is_uuid, parse_capture_subject, parse_json_object,
    require_bounded_str, require_entity_id, resolve_actor, resolve_live_review_approval,
    with_ledger, CaptureSubject, StudioProjectGraphCapturesLedger,
};

pub(super) const PINNED_SHARE_IMAGE_BYTES: usize = 32 * 1024 * 1024;
const PINNED_SHARE_TOTAL_BYTES: usize = 128 * 1024 * 1024;
const MAX_SHARES_PER_WORK_TOTAL: usize = 1_000;
const MAX_SHARES_PER_WORK_ACTIVE: usize = 50;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct PinnedShareFeedbackRecord {
    pub id: String,
    pub page_ordinal: usize,
    pub reviewer_name: String,
    pub body: String,
    pub request_hash: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct PinnedShareDecisionRecord {
    pub id: String,
    pub reviewer_name: String,
    pub decision: String,
    pub note: String,
    pub revision_fingerprint: String,
    pub request_hash: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct PinnedShareRecord {
    pub id: String,
    pub work_id: String,
    pub review_id: String,
    pub created_by: String,
    pub operation_id: String,
    pub request_hash: String,
    pub token_hash: String,
    pub input: Value,
    pub pages: Vec<Value>,
    pub manager_digest: String,
    pub approval_digest: Option<String>,
    pub created_at: String,
    pub expires_at: String,
    pub revoked_at: Option<String>,
    pub feedback: Vec<PinnedShareFeedbackRecord>,
    pub decisions: Vec<PinnedShareDecisionRecord>,
    #[serde(default)]
    pub seq: u64,
}

pub(super) fn validate_ledger(data: &StudioProjectGraphCapturesLedger) -> bool {
    data.pinned_shares.len() <= MAX_STORED_SHARES
        && data.pinned_share_op_index.len() <= MAX_SHARE_INDEX
        && data.pinned_share_token_index.len() <= MAX_SHARE_INDEX
        && data.pinned_shares.iter().all(|(k, v)| {
            k == &v.id
                && is_uuid(&v.id)
                && v.token_hash.len() == 64
                && !v.pages.is_empty()
                && v.feedback.len() <= 100
                && v.decisions.len() <= 100
        })
}

pub(super) fn share_err(code: &str) -> ApiError {
    let status = match code {
        "forbidden" => 403,
        "not-found" => 404,
        "expired" | "revoked" | "superseded" => 410,
        "conflict" => 409,
        "quota" => 429,
        "protected-preview-unsupported" | "invalid-source" => 400,
        _ => 503,
    };
    let msg = if code == "protected-preview-unsupported" {
        "보호 검수 링크의 선택 페이지를 워터마크 이미지로 만들 수 없어요. 크기 제한에 맞는 PNG·JPEG 원고로 다시 내보내 주세요."
    } else {
        "고정 공유본의 현재 권한·기한·원본을 확인할 수 없어요."
    };
    err_code(status, &format!("studio_pinned_share_{code}"), msg)
}

pub(super) fn private_json(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    apply_private_share_headers(&mut res);
    res
}

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<std::net::IpAddr>,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (HttpMethod::Post, ["works", _, "pinned-review-shares", "sources"]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            owner_sources(state, ledger, req, ctx, work_id).map(Some)
        }
        (HttpMethod::Post, ["works", _, "pinned-review-shares"]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            owner_create(state, ledger, req, ctx, work_id).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "pinned-review-shares"]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            owner_list(state, ledger, req, ctx, work_id).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "pinned-review-shares", _]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            let share_id = require_share_uuid(sub_o[3])?;
            owner_current(state, ledger, ctx, work_id, share_id).map(Some)
        }
        (HttpMethod::Post, ["works", _, "pinned-review-shares", _, "revoke"]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            let share_id = require_share_uuid(sub_o[3])?;
            owner_revoke(state, ledger, ctx, work_id, share_id).map(Some)
        }
        (HttpMethod::Post, ["pinned-review-shares", "view"]) => {
            guest_view(state, ledger, req, peer).map(Some)
        }
        (HttpMethod::Post, ["pinned-review-shares", "page"]) => {
            guest_page(state, ledger, req, peer).map(Some)
        }
        (HttpMethod::Post, ["pinned-review-shares", "feedback"]) => {
            guest_feedback(state, ledger, req, peer).map(Some)
        }
        (HttpMethod::Post, ["pinned-review-shares", "decision"]) => {
            guest_decision(state, ledger, req, peer).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["pinned-review-shares", "showcase"]) => {
            public_showcase(state, ledger, req, peer).map(Some)
        }
        _ => Ok(None),
    }
}

pub(super) fn require_share_uuid(raw: &str) -> Result<&str, ApiError> {
    if !is_uuid(raw) {
        return Err(ApiError::bad_request("shareId는 UUID 형식이어야 해요."));
    }
    Ok(raw)
}

pub(super) fn page_json_from_raster(p: &super::PageRasterRecord) -> Value {
    json!({
        "ordinal": p.ordinal,
        "sha256": p.sha256,
        "byteLength": p.byte_length,
        "mediaType": p.media_type,
        "width": p.width,
        "height": p.height,
    })
}

pub(super) fn approval_digest_for(
    subject: &CaptureSubject,
    decided_by: &str,
    decided_at: &str,
) -> String {
    canonical_sha256(&json!({
        "subject": subject.to_json(),
        "decidedBy": decided_by,
        "decidedAt": decided_at,
    }))
}

pub(super) fn feedback_json(f: &PinnedShareFeedbackRecord) -> Value {
    json!({
        "id": f.id,
        "pageOrdinal": f.page_ordinal,
        "reviewerName": f.reviewer_name,
        "body": f.body,
        "createdAt": f.created_at,
    })
}

pub(super) fn decision_json(d: &PinnedShareDecisionRecord, mask_reviewer: bool) -> Value {
    json!({
        "id": d.id,
        "reviewerName": if mask_reviewer { "외부 검수자" } else { d.reviewer_name.as_str() },
        "decision": d.decision,
        "note": d.note,
        "revisionFingerprint": d.revision_fingerprint,
        "createdAt": d.created_at,
    })
}

fn owner_view_json(rec: &PinnedShareRecord) -> Value {
    let mut input = rec.input.clone();
    if let Some(obj) = input.as_object_mut() {
        obj.remove("operationId");
    }
    json!({
        "id": rec.id,
        "input": input,
        "createdAt": rec.created_at,
        "expiresAt": rec.expires_at,
        "revokedAt": rec.revoked_at,
        "feedback": rec.feedback.iter().map(feedback_json).collect::<Vec<_>>(),
        "decisions": rec.decisions.iter().map(|d| decision_json(d, false)).collect::<Vec<_>>(),
    })
}

pub(super) fn is_download_blocked(input: &Value) -> bool {
    input.get("downloadPolicy").and_then(Value::as_str) == Some("blocked")
}

pub(super) fn is_guest_decision_enabled(input: &Value) -> bool {
    input.get("guestDecision").and_then(Value::as_str) == Some("approve-or-request-changes")
}

pub(super) fn is_latest_only(input: &Value) -> bool {
    input.get("versionPolicy").and_then(Value::as_str) == Some("latest-only")
}

fn owner_sources(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(&obj, &["subject", "offset"])?;
    let subject = parse_capture_subject(obj.get("subject"))?;
    let offset = obj
        .get("offset")
        .and_then(Value::as_u64)
        .filter(|&o| o <= 99_999)
        .ok_or_else(|| ApiError::bad_request("offset 범위가 올바르지 않아요."))? as usize;
    if subject.work_id != work_id {
        return Err(share_err("invalid-source"));
    }
    let _ = compute_work_manager_digest(state, &actor.id, work_id)
        .ok_or_else(|| share_err("forbidden"))?;

    let (pages, next_offset) = with_ledger(state, ledger, true, |data| {
        let cap = data
            .attested_captures
            .get(&subject.review_id)
            .filter(|c| c.subject == subject)
            .ok_or_else(|| share_err("invalid-source"))?;
        let slice = cap
            .page_rasters
            .get(offset..cap.page_rasters.len().min(offset + 32))
            .unwrap_or(&[]);
        let pages: Vec<Value> = slice.iter().map(page_json_from_raster).collect();
        let next = (offset + 32 < cap.page_rasters.len()).then_some(offset + 32);
        Ok((pages, next))
    })?;

    let live = resolve_live_review_approval(state, &subject, &actor.id)?;
    if live.as_ref().is_some_and(|r| r.status == "cancelled") {
        return Err(share_err("invalid-source"));
    }
    let approved = live
        .as_ref()
        .is_some_and(|r| r.status == "approved" && r.decided_by.is_some() && r.decided_at.is_some());

    if CaptureStorageBackend::from_env().is_none() {
        return Err(share_err("unavailable"));
    }

    let expires_at = format_iso8601_utc(unix_timestamp_ms().saturating_add(15_000));
    Ok(private_json(
        200,
        &json!({
            "subject": subject.to_json(),
            "pages": pages,
            "nextOffset": next_offset,
            "approved": approved,
            "expiresAt": expires_at,
        }),
    ))
}

fn parse_create_input(obj: &Map<String, Value>) -> Result<(CaptureSubject, Value, Vec<usize>), ApiError> {
    for k in obj.keys() {
        if !matches!(
            k.as_str(),
            "id"
                | "operationId"
                | "subject"
                | "title"
                | "instructions"
                | "purpose"
                | "role"
                | "pageOrdinals"
                | "expiresInHours"
                | "watermark"
                | "downloadPolicy"
                | "guestDecision"
                | "versionPolicy"
                | "rightsStatement"
                | "publicationConsent"
        ) {
            return Err(ApiError::bad_request("허용되지 않은 공유 필드가 포함됐어요."));
        }
    }
    let id = obj.get("id").and_then(Value::as_str).filter(|s| is_uuid(s))
        .ok_or_else(|| ApiError::bad_request("id는 UUID여야 해요."))?;
    let op_id = obj.get("operationId").and_then(Value::as_str).filter(|s| is_uuid(s))
        .ok_or_else(|| ApiError::bad_request("operationId는 UUID여야 해요."))?;
    let subject = parse_capture_subject(obj.get("subject"))?;
    let title = require_bounded_str(obj, "title", 1, 160)?;
    let instructions = obj.get("instructions").and_then(Value::as_str).map(str::trim)
        .filter(|s| s.chars().count() <= 2_000)
        .ok_or_else(|| ApiError::bad_request("instructions 형식이 올바르지 않아요."))?;
    let purpose = obj.get("purpose").and_then(Value::as_str)
        .filter(|s| matches!(*s, "external-review" | "mentoring" | "showcase"))
        .ok_or_else(|| ApiError::bad_request("purpose가 올바르지 않아요."))?;
    let role = obj.get("role").and_then(Value::as_str)
        .filter(|s| matches!(*s, "viewer" | "commenter"))
        .ok_or_else(|| ApiError::bad_request("role이 올바르지 않아요."))?;
    let ord_arr = obj.get("pageOrdinals").and_then(Value::as_array)
        .filter(|a| (1..=100).contains(&a.len()))
        .ok_or_else(|| ApiError::bad_request("pageOrdinals는 1~100개여야 해요."))?;
    let mut ordinals = Vec::with_capacity(ord_arr.len());
    let mut seen_ord = HashSet::new();
    for v in ord_arr {
        let o = v.as_u64().filter(|&n| n <= 99_999)
            .ok_or_else(|| ApiError::bad_request("pageOrdinals 항목이 올바르지 않아요."))? as usize;
        if !seen_ord.insert(o) {
            return Err(ApiError::bad_request("중복된 pageOrdinals가 있어요."));
        }
        ordinals.push(o);
    }
    let expires_in_hours = obj.get("expiresInHours").and_then(Value::as_u64)
        .filter(|&h| (1..=720).contains(&h))
        .ok_or_else(|| ApiError::bad_request("expiresInHours는 1~720 사이 정수여야 해요."))?;
    let watermark = obj.get("watermark").and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("watermark는 불리언이어야 해요."))?;
    let rights_statement = obj.get("rightsStatement").and_then(Value::as_str).map(str::trim)
        .filter(|s| s.chars().count() <= 2_000)
        .ok_or_else(|| ApiError::bad_request("rightsStatement 형식이 올바르지 않아요."))?;
    let publication_consent = obj.get("publicationConsent").and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("publicationConsent는 불리언이어야 해요."))?;
    let download_policy = match obj.get("downloadPolicy") {
        None => None,
        Some(v) => Some(
            v.as_str()
                .filter(|s| matches!(*s, "blocked" | "allowed"))
                .ok_or_else(|| ApiError::bad_request("downloadPolicy가 올바르지 않아요."))?,
        ),
    };
    let guest_decision = match obj.get("guestDecision") {
        None => None,
        Some(v) => Some(
            v.as_str()
                .filter(|s| matches!(*s, "none" | "approve-or-request-changes"))
                .ok_or_else(|| ApiError::bad_request("guestDecision이 올바르지 않아요."))?,
        ),
    };
    let version_policy = match obj.get("versionPolicy") {
        None => None,
        Some(v) => Some(
            v.as_str()
                .filter(|s| matches!(*s, "pinned" | "latest-only"))
                .ok_or_else(|| ApiError::bad_request("versionPolicy가 올바르지 않아요."))?,
        ),
    };

    if purpose == "showcase" && (!publication_consent || role != "viewer" || rights_statement.is_empty()) {
        return Err(ApiError::bad_request("쇼케이스는 공개 동의·권리 진술·읽기 전용 권한이 필요해요."));
    }
    if purpose != "showcase" && publication_consent {
        return Err(ApiError::bad_request("비공개 공유 링크에는 공개 동의를 켤 수 없어요."));
    }
    if guest_decision == Some("approve-or-request-changes") && (purpose != "external-review" || role != "commenter") {
        return Err(ApiError::bad_request("게스트 결정은 외부 검토 댓글 링크에서만 켤 수 있어요."));
    }
    if version_policy == Some("latest-only") && purpose == "showcase" {
        return Err(ApiError::bad_request("쇼케이스 공유본은 고정 버전 정책만 사용할 수 있어요."));
    }

    let mut clean = Map::new();
    clean.insert("id".into(), json!(id));
    clean.insert("operationId".into(), json!(op_id));
    clean.insert("subject".into(), subject.to_json());
    clean.insert("title".into(), json!(title));
    clean.insert("instructions".into(), json!(instructions));
    clean.insert("purpose".into(), json!(purpose));
    clean.insert("role".into(), json!(role));
    clean.insert("pageOrdinals".into(), json!(ordinals));
    clean.insert("expiresInHours".into(), json!(expires_in_hours));
    clean.insert("watermark".into(), json!(watermark));
    if let Some(dp) = download_policy {
        clean.insert("downloadPolicy".into(), json!(dp));
    }
    if let Some(gd) = guest_decision {
        clean.insert("guestDecision".into(), json!(gd));
    }
    if let Some(vp) = version_policy {
        clean.insert("versionPolicy".into(), json!(vp));
    }
    clean.insert("rightsStatement".into(), json!(rights_statement));
    clean.insert("publicationConsent".into(), json!(publication_consent));
    Ok((subject, Value::Object(clean), ordinals))
}

fn owner_create(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let obj = parse_json_object(req)?;
    let (subject, input, ordinals) = parse_create_input(&obj)?;
    if subject.work_id != work_id {
        return Err(share_err("invalid-source"));
    }
    let manager_digest = compute_work_manager_digest(state, &actor.id, work_id)
        .ok_or_else(|| share_err("forbidden"))?;
    if CaptureStorageBackend::from_env().is_none() {
        return Err(share_err("unavailable"));
    }

    let live = resolve_live_review_approval(state, &subject, &actor.id)?;
    if live.as_ref().is_some_and(|r| r.status == "cancelled") {
        return Err(share_err("invalid-source"));
    }
    let approval_digest = live.as_ref().and_then(|r| {
        if r.status == "approved" {
            Some(approval_digest_for(
                &subject,
                r.decided_by.as_deref()?,
                r.decided_at.as_deref()?,
            ))
        } else {
            None
        }
    });
    let purpose = input["purpose"].as_str().unwrap_or("");
    if purpose == "showcase" && approval_digest.is_none() {
        return Err(share_err("invalid-source"));
    }

    let req_hash = canonical_sha256(&input);
    let share_id = input["id"].as_str().unwrap_or("").to_string();
    let op_id = input["operationId"].as_str().unwrap_or("").to_string();
    let op_key = format!("{}\0{op_id}", actor.id);
    let watermark_required = input["watermark"].as_bool() == Some(true) || is_download_blocked(&input);

    let now_ms = unix_timestamp_ms();
    let expires_in_hours = input["expiresInHours"].as_u64().unwrap_or(24);
    let raw_token = base64url_encode(&random_bytes(32).map_err(|_| share_err("unavailable"))?);
    let tok_hash = sha256_hex(raw_token.as_bytes());

    let resp = with_ledger(state, ledger, false, |data| {
        if let Some(prev_id) = data.pinned_share_op_index.get(&op_key) {
            if let Some(prev) = data.pinned_shares.get(prev_id) {
                if prev.work_id != work_id || prev.request_hash != req_hash {
                    return Err(share_err("conflict"));
                }
                return Ok(json!({
                    "share": owner_view_json(prev),
                    "token": Value::Null,
                    "replayed": true,
                }));
            }
        }
        if data.pinned_shares.contains_key(&share_id) {
            return Err(share_err("conflict"));
        }
        let mut total_for_work = 0usize;
        let mut active_for_work = 0usize;
        for s in data.pinned_shares.values().filter(|s| s.work_id == work_id) {
            total_for_work += 1;
            if s.revoked_at.is_none()
                && parse_iso8601_ms(&s.expires_at).is_some_and(|e| e > now_ms as i64)
            {
                active_for_work += 1;
            }
        }
        if total_for_work >= MAX_SHARES_PER_WORK_TOTAL || active_for_work >= MAX_SHARES_PER_WORK_ACTIVE {
            return Err(share_err("quota"));
        }
        let cap = data
            .attested_captures
            .get(&subject.review_id)
            .filter(|c| c.subject == subject)
            .ok_or_else(|| share_err("invalid-source"))?;
        let mut pages = Vec::with_capacity(ordinals.len());
        let mut total_bytes = 0usize;
        for &ord in &ordinals {
            let p = cap
                .page_rasters
                .get(ord)
                .filter(|r| r.ordinal == ord)
                .ok_or_else(|| share_err("invalid-source"))?;
            if p.byte_length == 0 || p.byte_length > PINNED_SHARE_IMAGE_BYTES {
                return Err(share_err("invalid-source"));
            }
            if watermark_required
                && !supports_pinned_share_watermark(&p.media_type, p.byte_length, p.width, p.height)
            {
                return Err(share_err("protected-preview-unsupported"));
            }
            total_bytes = total_bytes.saturating_add(p.byte_length);
            pages.push(page_json_from_raster(p));
        }
        if total_bytes > PINNED_SHARE_TOTAL_BYTES {
            return Err(share_err("invalid-source"));
        }

        evict_pinned_share_slot(data, now_ms as i64)?;
        prune_pinned_share_indexes(data)?;
        let seq = data.alloc_seq();

        let created_at = format_iso8601_utc(now_ms);
        let expires_at = format_iso8601_utc(now_ms.saturating_add(expires_in_hours * 3_600_000));
        let rec = PinnedShareRecord {
            id: share_id.clone(),
            work_id: work_id.to_string(),
            review_id: subject.review_id.clone(),
            created_by: actor.id.clone(),
            operation_id: op_id,
            request_hash: req_hash,
            token_hash: tok_hash.clone(),
            input: input.clone(),
            pages,
            manager_digest,
            approval_digest: if purpose == "showcase" { approval_digest } else { None },
            created_at,
            expires_at,
            revoked_at: None,
            feedback: Vec::new(),
            decisions: Vec::new(),
            seq,
        };
        let out = json!({
            "share": owner_view_json(&rec),
            "token": if purpose == "showcase" { Value::Null } else { json!(raw_token) },
            "replayed": false,
        });
        data.pinned_shares.insert(share_id.clone(), rec);
        data.pinned_share_op_index.insert(op_key, share_id.clone());
        data.pinned_share_token_index.insert(tok_hash, share_id);
        data.revision = data.revision.saturating_add(1);
        Ok(out)
    })?;

    Ok(private_json(200, &resp))
}

fn owner_list(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    for k in req.query.keys() {
        if k != "cursor" {
            return Err(ApiError::bad_request("허용되지 않은 쿼리 파라미터예요."));
        }
    }
    let cursor = match req.query_first("cursor") {
        None => None,
        Some(c) if is_uuid(c) => Some(c.to_string()),
        _ => return Err(ApiError::bad_request("cursor는 UUID 형식이어야 해요.")),
    };
    let _ = compute_work_manager_digest(state, &actor.id, work_id)
        .ok_or_else(|| share_err("forbidden"))?;

    let body = with_ledger(state, ledger, true, |data| {
        let matched: Vec<&PinnedShareRecord> = data
            .pinned_shares
            .values()
            .filter(|s| s.work_id == work_id && cursor.as_deref().is_none_or(|c| s.id.as_str() > c))
            .take(26)
            .collect();
        let items: Vec<Value> = matched.iter().take(25).map(|r| owner_view_json(r)).collect();
        let next = if matched.len() > 25 {
            Some(matched[24].id.clone())
        } else {
            None
        };
        Ok(json!({ "items": items, "nextCursor": next }))
    })?;
    Ok(private_json(200, &body))
}

fn owner_current(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    ctx: &RequestContext,
    work_id: &str,
    share_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let _ = compute_work_manager_digest(state, &actor.id, work_id)
        .ok_or_else(|| share_err("forbidden"))?;
    let body = with_ledger(state, ledger, true, |data| {
        let rec = data
            .pinned_shares
            .get(share_id)
            .filter(|s| s.work_id == work_id)
            .ok_or_else(|| share_err("not-found"))?;
        Ok(owner_view_json(rec))
    })?;
    Ok(private_json(200, &body))
}

fn owner_revoke(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    ctx: &RequestContext,
    work_id: &str,
    share_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let _ = compute_work_manager_digest(state, &actor.id, work_id)
        .ok_or_else(|| share_err("forbidden"))?;
    let now_str = format_iso8601_utc(unix_timestamp_ms());
    let body = with_ledger(state, ledger, false, |data| {
        let rec = data
            .pinned_shares
            .get_mut(share_id)
            .filter(|s| s.work_id == work_id)
            .ok_or_else(|| share_err("not-found"))?;
        if rec.revoked_at.is_none() {
            let effective = if now_str.as_str() < rec.created_at.as_str() {
                rec.created_at.clone()
            } else {
                now_str
            };
            rec.revoked_at = Some(effective);
            data.revision = data.revision.saturating_add(1);
        }
        Ok(owner_view_json(rec))
    })?;
    Ok(private_json(200, &body))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn owner_view_json_strips_operation_id() {
        let op_id = "87654321-1234-4234-8234-1234567890ab";
        let share_id = "12345678-1234-4234-8234-1234567890ab";
        let rec = PinnedShareRecord {
            id: share_id.into(),
            work_id: "w1".into(),
            review_id: "rv1".into(),
            created_by: "u1".into(),
            operation_id: op_id.into(),
            request_hash: "a".repeat(64),
            token_hash: "b".repeat(64),
            input: json!({
                "id": share_id,
                "operationId": op_id,
                "title": "외부 검토",
            }),
            pages: Vec::new(),
            manager_digest: "c".repeat(64),
            approval_digest: None,
            created_at: "2026-12-27T00:00:00.000Z".into(),
            expires_at: "2026-12-28T00:00:00.000Z".into(),
            revoked_at: None,
            feedback: Vec::new(),
            decisions: Vec::new(),
            seq: 1,
        };
        let dto = owner_view_json(&rec);
        assert!(dto["input"].get("operationId").is_none());
        assert!(!dto.to_string().contains(op_id));
        assert_eq!(dto["input"]["title"], json!("외부 검토"));
    }
}
