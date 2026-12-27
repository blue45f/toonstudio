#![forbid(unsafe_code)]
//! 승인 검수 납품(`/api/creator/works/:workId/review-deliveries*`, 6 라우트).

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::ledger_guard::{
    evict_delivery_slot, prune_delivery_events, work_scoped_key, MAX_DELIVERY_EVENTS,
    MAX_STORED_DELIVERIES,
};
use super::review_delivery_download::{
    download_delivery, job_view_json, list_deliveries, resolve_operation_mode,
    resolve_recipient_binding, verify_approved_source_and_rights,
    verify_delivery_source_still_current,
};
use super::{
    apply_private_share_headers, canonical_json_string, canonical_sha256, check_exact_keys,
    compute_work_manager_digest, err_code, is_sha256_hex, is_studio_entity_id, is_uuid, now_iso,
    parse_capture_subject, parse_json_object, require_bounded_str, require_entity_id,
    resolve_actor, with_ledger, StudioProjectGraphCapturesLedger,
};

pub(super) const MAX_SOURCE_BYTES: usize = 128 * 1024 * 1024;
pub(super) const MAX_PAGES: usize = 100;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct ReviewDeliveryRecord {
    pub id: String,
    pub work_id: String,
    pub review_id: String,
    pub created_by: String,
    pub recipient_user_id: String,
    pub operation_id: String,
    pub request_hash: String,
    pub source: Value,
    pub source_hash: String,
    pub profile: Value,
    pub profile_hash: String,
    pub rights: Value,
    pub manifest: Value,
    pub manifest_hash: String,
    pub recipient_binding_hash: String,
    pub state: String, // prepared | issued | delivered | accepted | cancelled
    pub version: u64,
    pub archive_sha256: Option<String>,
    pub archive_byte_length: Option<usize>,
    pub created_at: String,
    pub updated_at: String,
    pub issued_at: Option<String>,
    pub delivered_at: Option<String>,
    pub accepted_at: Option<String>,
    pub cancelled_at: Option<String>,
    #[serde(default)]
    pub seq: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct DeliveryEventRecord {
    pub delivery_id: String,
    #[serde(default)]
    pub delivery_key: String,
    pub request_hash: String,
    pub action: String,
    pub created_at: String,
    #[serde(default)]
    pub seq: u64,
}

pub(super) fn validate_ledger(data: &StudioProjectGraphCapturesLedger) -> bool {
    data.review_deliveries.len() <= MAX_STORED_DELIVERIES
        && data.review_delivery_events.len() <= MAX_DELIVERY_EVENTS
        && data.review_deliveries.iter().all(|(k, v)| {
            k == &work_scoped_key(&v.work_id, &v.id)
                && is_uuid(&v.id)
                && is_sha256_hex(&v.source_hash)
                && is_sha256_hex(&v.manifest_hash)
                && matches!(
                    v.state.as_str(),
                    "prepared" | "issued" | "delivered" | "accepted" | "cancelled"
                )
        })
}

pub(super) fn dispatch(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_l: &[&str],
    sub_o: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, sub_l) {
        (HttpMethod::Get | HttpMethod::Head, ["works", _, "review-deliveries"]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            list_deliveries(state, ledger, req, ctx, work_id).map(Some)
        }
        (HttpMethod::Post, ["works", _, "review-deliveries"]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            prepare_delivery(state, ledger, req, ctx, work_id).map(Some)
        }
        (HttpMethod::Post, ["works", _, "review-deliveries", _, "issue"]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            let did = require_delivery_uuid(sub_o[3])?;
            issue_delivery(state, ledger, req, ctx, work_id, did).map(Some)
        }
        (HttpMethod::Post, ["works", _, "review-deliveries", _, "cancel"]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            let did = require_delivery_uuid(sub_o[3])?;
            cancel_delivery(state, ledger, req, ctx, work_id, did).map(Some)
        }
        (HttpMethod::Post, ["works", _, "review-deliveries", _, "accept"]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            let did = require_delivery_uuid(sub_o[3])?;
            accept_delivery(state, ledger, req, ctx, work_id, did).map(Some)
        }
        (HttpMethod::Post, ["works", _, "review-deliveries", _, "download"]) => {
            let work_id = require_entity_id(sub_o[1], "workId")?;
            let did = require_delivery_uuid(sub_o[3])?;
            download_delivery(state, ledger, req, ctx, work_id, did).map(Some)
        }
        _ => Ok(None),
    }
}

pub(super) fn require_delivery_uuid(raw: &str) -> Result<&str, ApiError> {
    if !is_uuid(raw) {
        return Err(ApiError::bad_request("deliveryId는 UUID 형식이어야 해요."));
    }
    Ok(raw)
}

pub(super) fn private_json(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    apply_private_share_headers(&mut res);
    res
}

pub(super) fn page_path(ordinal: usize, media_type: &str) -> String {
    let ext = match media_type {
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        _ => "png",
    };
    format!("pages/{:06}.{ext}", ordinal + 1)
}

pub(super) fn op_key(work_id: &str, actor_id: &str, op_id: &str) -> String {
    format!("{work_id}\0{actor_id}\0{op_id}")
}

fn prepare_delivery(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(
        &obj,
        &["id", "operationId", "subject", "title", "recipientUserId", "profile", "rights"],
    )?;
    let id = obj.get("id").and_then(Value::as_str).filter(|s| is_uuid(s))
        .ok_or_else(|| ApiError::bad_request("id는 UUID여야 해요."))?;
    let op_id = obj.get("operationId").and_then(Value::as_str).filter(|s| is_uuid(s))
        .ok_or_else(|| ApiError::bad_request("operationId는 UUID여야 해요."))?;
    let subject = parse_capture_subject(obj.get("subject"))?;
    let title = require_bounded_str(&obj, "title", 1, 160)?;
    let recipient_id = obj
        .get("recipientUserId")
        .and_then(Value::as_str)
        .filter(|s| is_studio_entity_id(s))
        .ok_or_else(|| ApiError::bad_request("recipientUserId 형식이 올바르지 않아요."))?;

    let prof_obj = obj
        .get("profile")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("profile은 JSON 객체여야 해요."))?;
    for k in prof_obj.keys() {
        if !matches!(
            k.as_str(),
            "contract" | "id" | "version" | "container" | "includeReadme" | "includeEditableSource"
        ) {
            return Err(ApiError::bad_request("허용되지 않은 profile 필드예요."));
        }
    }
    if prof_obj.get("contract").and_then(Value::as_str) != Some("studio-review-delivery-profile-v1")
        || prof_obj.get("id").and_then(Value::as_str) != Some("approved-review-original-zip")
        || prof_obj.get("version").and_then(Value::as_u64) != Some(1)
        || prof_obj.get("container").and_then(Value::as_str) != Some("zip-store")
        || prof_obj.get("includeReadme").and_then(Value::as_bool) != Some(true)
    {
        return Err(ApiError::bad_request("profile 계약이 올바르지 않아요."));
    }
    let include_editable = match prof_obj.get("includeEditableSource") {
        None => false,
        Some(Value::Bool(true)) => true,
        _ => return Err(ApiError::bad_request("includeEditableSource는 true만 허용해요.")),
    };
    let mut profile_clean = Map::new();
    profile_clean.insert("contract".into(), json!("studio-review-delivery-profile-v1"));
    profile_clean.insert("id".into(), json!("approved-review-original-zip"));
    profile_clean.insert("version".into(), json!(1));
    profile_clean.insert("container".into(), json!("zip-store"));
    profile_clean.insert("includeReadme".into(), json!(true));
    if include_editable {
        profile_clean.insert("includeEditableSource".into(), json!(true));
    }
    let profile_val = Value::Object(profile_clean);

    let r_obj = obj
        .get("rights")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("rights는 JSON 객체여야 해요."))?;
    check_exact_keys(
        r_obj,
        &["contract", "statementVersion", "mode", "rightsGraphDigest", "confirmed", "statement"],
    )?;
    if r_obj.get("contract").and_then(Value::as_str) != Some("studio-review-delivery-rights-v1")
        || r_obj.get("statementVersion").and_then(Value::as_u64) != Some(1)
        || r_obj.get("confirmed").and_then(Value::as_bool) != Some(true)
    {
        return Err(ApiError::bad_request("rights 계약이 올바르지 않아요."));
    }
    let r_mode = r_obj
        .get("mode")
        .and_then(Value::as_str)
        .filter(|m| matches!(*m, "free" | "paid"))
        .ok_or_else(|| ApiError::bad_request("rights.mode가 올바르지 않아요."))?;
    let r_digest = r_obj
        .get("rightsGraphDigest")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| ApiError::bad_request("rightsGraphDigest가 올바르지 않아요."))?;
    let statement = require_bounded_str(r_obj, "statement", 1, 2_000)?;
    let rights_val = json!({
        "contract": "studio-review-delivery-rights-v1",
        "statementVersion": 1,
        "mode": r_mode,
        "rightsGraphDigest": r_digest,
        "confirmed": true,
        "statement": statement,
    });

    let input_canon = json!({
        "id": id,
        "operationId": op_id,
        "subject": subject.to_json(),
        "title": title,
        "recipientUserId": recipient_id,
        "profile": profile_val,
        "rights": rights_val,
    });
    let req_hash = canonical_sha256(&input_canon);
    let dkey = work_scoped_key(work_id, id);
    let event_key = op_key(work_id, &actor.id, op_id);

    if compute_work_manager_digest(state, &actor.id, work_id).is_none() {
        return Err(err_code(
            403,
            "studio_review_delivery_forbidden",
            "납품 준비 권한이 없어요.",
        ));
    }

    // Check idempotent replay after work-level manager authorization
    if let Some(existing) = with_ledger(state, ledger, true, |data| {
        if let Some(ev) = data.review_delivery_events.get(&event_key) {
            if ev.delivery_key != dkey || ev.request_hash != req_hash {
                return Err(err_code(
                    409,
                    "studio_review_delivery_operation_conflict",
                    "같은 operationId가 다른 납품 요청에 사용됐어요.",
                ));
            }
            return Ok(data.review_deliveries.get(&ev.delivery_key).cloned());
        }
        Ok(None)
    })? {
        return Ok(private_json(200, &job_view_json(state, &actor.id, &existing)?));
    }
    if subject.work_id != work_id || recipient_id == actor.id {
        return Err(err_code(409, "studio_review_delivery_scope_invalid", "납품 대상 작품 또는 수신자가 올바르지 않아요."));
    }
    let effective_mode = resolve_operation_mode(state, &actor.id)?;
    if r_mode != effective_mode {
        return Err(ApiError::conflict(
            "studio_review_delivery_mode_changed",
            "현재 운영 모드가 변경됐어요.",
            Some(json!({ "mode": effective_mode })),
        ));
    }
    let recipient = resolve_recipient_binding(state, work_id, recipient_id)?.ok_or_else(|| {
        err_code(409, "studio_review_delivery_recipient_unavailable", "수신자를 확인할 수 없어요.")
    })?;
    if include_editable && !recipient.can_receive_source {
        return Err(err_code(
            409,
            "studio_review_delivery_editor_required",
            "편집 원본 전달은 편집 권한이 있는 팀원에게만 가능해요.",
        ));
    }
    let expected_rights_digest = canonical_sha256(&json!({
        "subject": subject.to_json(),
        "recipient": recipient_id,
        "mode": effective_mode,
        "statement": statement,
        "profile": profile_val,
    }));
    if r_digest != expected_rights_digest {
        return Err(err_code(
            409,
            "studio_review_delivery_rights_digest_invalid",
            "권리 진술 해시가 일치하지 않아요.",
        ));
    }

    let (approval_digest, decided_at, rasters, snapshot) =
        verify_approved_source_and_rights(state, ledger, &actor.id, &subject, include_editable)?;

    let mut pages_json = Vec::with_capacity(rasters.len());
    let mut manifest_pages = Vec::with_capacity(rasters.len());
    let mut total_page_bytes = 0usize;
    for r in &rasters {
        total_page_bytes = total_page_bytes.saturating_add(r.byte_length);
        pages_json.push(json!({
            "ordinal": r.ordinal,
            "sha256": r.sha256,
            "byteLength": r.byte_length,
            "mediaType": r.media_type,
            "width": r.width,
            "height": r.height,
        }));
        manifest_pages.push(json!({
            "ordinal": r.ordinal,
            "sha256": r.sha256,
            "byteLength": r.byte_length,
            "mediaType": r.media_type,
            "width": r.width,
            "height": r.height,
            "path": page_path(r.ordinal, &r.media_type),
        }));
    }
    if total_page_bytes > MAX_SOURCE_BYTES {
        return Err(err_code(409, "studio_review_delivery_size_limit", "납품 용량 한도를 초과했어요."));
    }
    if include_editable {
        let src_bytes = canonical_json_string(&snapshot).len();
        if src_bytes.saturating_add(total_page_bytes) > MAX_SOURCE_BYTES {
            return Err(err_code(409, "studio_review_delivery_size_limit", "편집 원본 포함 용량 한도를 초과했어요."));
        }
    }

    let source_val = json!({
        "subject": subject.to_json(),
        "approvalDigest": approval_digest,
        "decidedAt": decided_at,
        "pages": pages_json,
    });
    let source_hash = canonical_sha256(&source_val);
    let profile_hash = canonical_sha256(&profile_val);
    let created_at = now_iso();
    let mut manifest_map = Map::new();
    manifest_map.insert("contract".into(), json!("toonstudio.approved-review-delivery/v1"));
    manifest_map.insert("jobId".into(), json!(id));
    manifest_map.insert("title".into(), json!(title));
    manifest_map.insert("preparedAt".into(), json!(created_at));
    manifest_map.insert(
        "source".into(),
        json!({
            "reviewId": subject.review_id,
            "revisionId": subject.revision_id,
            "rootGraphHash": subject.root_graph_hash,
            "sourceDigest": source_hash,
            "approvalDigest": approval_digest,
        }),
    );
    manifest_map.insert("profile".into(), profile_val.clone());
    manifest_map.insert(
        "rights".into(),
        json!({
            "contract": "studio-review-delivery-rights-v1",
            "statementVersion": 1,
            "mode": r_mode,
            "rightsGraphDigest": r_digest,
            "confirmed": true,
        }),
    );
    manifest_map.insert("pages".into(), Value::Array(manifest_pages));
    if include_editable {
        manifest_map.insert(
            "editableSource".into(),
            json!({
                "path": "source/manuscript.toonstudio-work.json",
                "sha256": subject.root_graph_hash,
            }),
        );
    }
    manifest_map.insert("totalPageBytes".into(), json!(total_page_bytes));
    manifest_map.insert("checksum".into(), json!("SHA-256"));
    let manifest_val = Value::Object(manifest_map);
    let manifest_hash = canonical_sha256(&manifest_val);

    let saved = with_ledger(state, ledger, false, |data| {
        if let Some(ev) = data.review_delivery_events.get(&event_key) {
            if ev.delivery_key != dkey || ev.request_hash != req_hash {
                return Err(err_code(
                    409,
                    "studio_review_delivery_operation_conflict",
                    "같은 operationId가 다른 납품 요청에 사용됐어요.",
                ));
            }
            if let Some(existing) = data.review_deliveries.get(&ev.delivery_key) {
                return Ok(existing.clone());
            }
        }
        if data.review_deliveries.contains_key(&dkey) {
            return Err(err_code(
                409,
                "studio_review_delivery_conflict",
                "같은 ID의 납품 작업이 이미 존재해요.",
            ));
        }
        evict_delivery_slot(data)?;
        prune_delivery_events(data);
        let seq = data.alloc_seq();
        let ev_seq = data.alloc_seq();
        let rec = ReviewDeliveryRecord {
            id: id.to_string(),
            work_id: work_id.to_string(),
            review_id: subject.review_id,
            created_by: actor.id.clone(),
            recipient_user_id: recipient_id.to_string(),
            operation_id: op_id.to_string(),
            request_hash: req_hash.clone(),
            source: source_val,
            source_hash,
            profile: profile_val,
            profile_hash,
            rights: rights_val,
            manifest: manifest_val,
            manifest_hash,
            recipient_binding_hash: recipient.digest,
            state: "prepared".into(),
            version: 0,
            archive_sha256: None,
            archive_byte_length: None,
            created_at: created_at.clone(),
            updated_at: created_at.clone(),
            issued_at: None,
            delivered_at: None,
            accepted_at: None,
            cancelled_at: None,
            seq,
        };
        data.review_deliveries.insert(dkey.clone(), rec.clone());
        data.review_delivery_events.insert(
            event_key,
            DeliveryEventRecord {
                delivery_id: id.to_string(),
                delivery_key: dkey,
                request_hash: req_hash,
                action: "prepare".into(),
                created_at,
                seq: ev_seq,
            },
        );
        data.revision = data.revision.saturating_add(1);
        Ok(rec)
    })?;

    Ok(private_json(200, &job_view_json(state, &actor.id, &saved)?))
}

pub(super) fn parse_action_body(
    req: &HttpRequest,
    require_confirmed: bool,
) -> Result<(String, u64, String, Value), ApiError> {
    let obj = parse_json_object(req)?;
    if require_confirmed {
        check_exact_keys(&obj, &["operationId", "expectedVersion", "manifestDigest", "confirmed"])?;
        if obj.get("confirmed").and_then(Value::as_bool) != Some(true) {
            return Err(ApiError::bad_request("confirmed는 true여야 해요."));
        }
    } else {
        check_exact_keys(&obj, &["operationId", "expectedVersion", "manifestDigest"])?;
    }
    let op_id = obj.get("operationId").and_then(Value::as_str).filter(|s| is_uuid(s))
        .ok_or_else(|| ApiError::bad_request("operationId는 UUID여야 해요."))?;
    let expected_ver = obj.get("expectedVersion").and_then(Value::as_u64)
        .filter(|&v| v <= 2_147_483_647)
        .ok_or_else(|| ApiError::bad_request("expectedVersion이 올바르지 않아요."))?;
    let digest = obj.get("manifestDigest").and_then(Value::as_str).filter(|s| is_sha256_hex(s))
        .ok_or_else(|| ApiError::bad_request("manifestDigest가 올바르지 않아요."))?;
    let canon = if require_confirmed {
        json!({ "operationId": op_id, "expectedVersion": expected_ver, "manifestDigest": digest, "confirmed": true })
    } else {
        json!({ "operationId": op_id, "expectedVersion": expected_ver, "manifestDigest": digest })
    };
    Ok((op_id.to_string(), expected_ver, digest.to_string(), canon))
}

pub(super) fn check_replay(
    data: &StudioProjectGraphCapturesLedger,
    event_key: &str,
    delivery_key: &str,
    req_hash: &str,
) -> Result<bool, ApiError> {
    if let Some(prior) = data.review_delivery_events.get(event_key) {
        if prior.delivery_key != delivery_key || prior.request_hash != req_hash {
            return Err(err_code(
                409,
                "studio_review_delivery_operation_conflict",
                "같은 operationId가 다른 납품 작업에 사용됐어요.",
            ));
        }
        return Ok(true);
    }
    Ok(false)
}

fn delivery_forbidden(msg: &str) -> ApiError {
    err_code(403, "studio_review_delivery_forbidden", msg)
}

fn delivery_not_found() -> ApiError {
    err_code(404, "studio_review_delivery_not_found", "납품 작업을 찾을 수 없어요.")
}

fn find_delivery<'a>(
    data: &'a StudioProjectGraphCapturesLedger,
    dkey: &str,
    work_id: &str,
    delivery_id: &str,
) -> Result<&'a ReviewDeliveryRecord, ApiError> {
    data.review_deliveries
        .get(dkey)
        .filter(|r| r.work_id == work_id && r.id == delivery_id)
        .ok_or_else(delivery_not_found)
}

fn find_delivery_mut<'a>(
    data: &'a mut StudioProjectGraphCapturesLedger,
    dkey: &str,
    work_id: &str,
    delivery_id: &str,
) -> Result<&'a mut ReviewDeliveryRecord, ApiError> {
    data.review_deliveries
        .get_mut(dkey)
        .filter(|r| r.work_id == work_id && r.id == delivery_id)
        .ok_or_else(delivery_not_found)
}

fn record_event(
    data: &mut StudioProjectGraphCapturesLedger,
    event_key: String,
    delivery_id: &str,
    delivery_key: String,
    request_hash: String,
    action: &str,
    created_at: String,
) {
    prune_delivery_events(data);
    let seq = data.alloc_seq();
    data.review_delivery_events.insert(
        event_key,
        DeliveryEventRecord {
            delivery_id: delivery_id.to_string(),
            delivery_key,
            request_hash,
            action: action.into(),
            created_at,
            seq,
        },
    );
    data.revision = data.revision.saturating_add(1);
}

fn issue_delivery(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    delivery_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let (op_id, expected_ver, digest, canon) = parse_action_body(req, false)?;
    if compute_work_manager_digest(state, &actor.id, work_id).is_none() {
        return Err(delivery_forbidden("납품 발행 권한이 없어요."));
    }
    let req_hash = canonical_sha256(&canon);
    let dkey = work_scoped_key(work_id, delivery_id);
    let event_key = op_key(work_id, &actor.id, &op_id);

    let (replayed, row) = with_ledger(state, ledger, true, |data| {
        let rep = check_replay(data, &event_key, &dkey, &req_hash)?;
        let r = find_delivery(data, &dkey, work_id, delivery_id)?.clone();
        Ok((rep, r))
    })?;
    if replayed {
        return Ok(private_json(200, &job_view_json(state, &actor.id, &row)?));
    }
    if row.state != "prepared" || row.version != expected_ver || row.manifest_hash != digest {
        return Err(err_code(409, "studio_review_delivery_conflict", "납품 상태 또는 버전이 일치하지 않아요."));
    }
    let current_mode = resolve_operation_mode(state, &actor.id)?;
    if row.rights["mode"].as_str() != Some(current_mode.as_str()) {
        return Err(ApiError::conflict(
            "studio_review_delivery_mode_changed",
            "운영 모드가 변경됐어요.",
            Some(json!({ "mode": current_mode })),
        ));
    }
    let _ = verify_delivery_source_still_current(state, ledger, &actor.id, &row)?;
    let now = now_iso();
    let updated = with_ledger(state, ledger, false, |data| {
        if compute_work_manager_digest(state, &actor.id, work_id).is_none() {
            return Err(delivery_forbidden("납품 발행 권한이 없어요."));
        }
        if check_replay(data, &event_key, &dkey, &req_hash)? {
            return Ok(find_delivery(data, &dkey, work_id, delivery_id)?.clone());
        }
        let slot = find_delivery_mut(data, &dkey, work_id, delivery_id)?;
        if slot.state != "prepared" || slot.version != expected_ver || slot.manifest_hash != digest {
            return Err(err_code(409, "studio_review_delivery_conflict", "납품 상태가 변경됐어요."));
        }
        slot.state = "issued".into();
        slot.version += 1;
        slot.issued_at = Some(now.clone());
        slot.updated_at = now.clone();
        let copy = slot.clone();
        record_event(data, event_key, delivery_id, dkey, req_hash, "issue", now);
        Ok(copy)
    })?;
    Ok(private_json(200, &job_view_json(state, &actor.id, &updated)?))
}

fn cancel_delivery(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    delivery_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let (op_id, expected_ver, digest, canon) = parse_action_body(req, false)?;
    if compute_work_manager_digest(state, &actor.id, work_id).is_none() {
        return Err(delivery_forbidden("납품 취소 권한이 없어요."));
    }
    let req_hash = canonical_sha256(&canon);
    let dkey = work_scoped_key(work_id, delivery_id);
    let event_key = op_key(work_id, &actor.id, &op_id);
    let now = now_iso();
    let updated = with_ledger(state, ledger, false, |data| {
        if check_replay(data, &event_key, &dkey, &req_hash)? {
            return Ok(find_delivery(data, &dkey, work_id, delivery_id)?.clone());
        }
        let slot = find_delivery_mut(data, &dkey, work_id, delivery_id)?;
        if !matches!(slot.state.as_str(), "prepared" | "issued" | "delivered")
            || slot.version != expected_ver
            || slot.manifest_hash != digest
        {
            return Err(err_code(409, "studio_review_delivery_conflict", "취소할 수 없는 납품 상태예요."));
        }
        slot.state = "cancelled".into();
        slot.version += 1;
        slot.cancelled_at = Some(now.clone());
        slot.updated_at = now.clone();
        let copy = slot.clone();
        record_event(data, event_key, delivery_id, dkey, req_hash, "cancel", now);
        Ok(copy)
    })?;
    Ok(private_json(200, &job_view_json(state, &actor.id, &updated)?))
}

fn accept_delivery(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    delivery_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let (op_id, expected_ver, digest, canon) = parse_action_body(req, true)?;
    let binding = resolve_recipient_binding(state, work_id, &actor.id)?
        .ok_or_else(|| delivery_forbidden("납품 수령 확인 권한이 없어요."))?;
    let req_hash = canonical_sha256(&canon);
    let dkey = work_scoped_key(work_id, delivery_id);
    let event_key = op_key(work_id, &actor.id, &op_id);

    let (replayed, row) = with_ledger(state, ledger, true, |data| {
        let r = find_delivery(data, &dkey, work_id, delivery_id)?.clone();
        if actor.id != r.recipient_user_id || binding.digest != r.recipient_binding_hash {
            return Err(delivery_forbidden("납품 수령 확인 권한이 없어요."));
        }
        let rep = check_replay(data, &event_key, &dkey, &req_hash)?;
        Ok((rep, r))
    })?;
    if replayed {
        return Ok(private_json(200, &job_view_json(state, &actor.id, &row)?));
    }
    if row.state != "delivered" || row.version != expected_ver || row.manifest_hash != digest {
        return Err(err_code(409, "studio_review_delivery_conflict", "수령 확인할 수 없는 상태예요."));
    }
    let _ = verify_delivery_source_still_current(state, ledger, &actor.id, &row)?;
    let now = now_iso();
    let updated = with_ledger(state, ledger, false, |data| {
        let cur_binding = resolve_recipient_binding(state, work_id, &actor.id)?
            .ok_or_else(|| delivery_forbidden("납품 수령 확인 권한이 없어요."))?;
        let (rec_uid, rec_hash) = {
            let slot = find_delivery(data, &dkey, work_id, delivery_id)?;
            (slot.recipient_user_id.clone(), slot.recipient_binding_hash.clone())
        };
        if actor.id != rec_uid || cur_binding.digest != rec_hash {
            return Err(delivery_forbidden("납품 수령 확인 권한이 없어요."));
        }
        if check_replay(data, &event_key, &dkey, &req_hash)? {
            return Ok(find_delivery(data, &dkey, work_id, delivery_id)?.clone());
        }
        let slot = find_delivery_mut(data, &dkey, work_id, delivery_id)?;
        if slot.state != "delivered" || slot.version != expected_ver || slot.manifest_hash != digest {
            return Err(err_code(409, "studio_review_delivery_conflict", "납품 상태가 변경됐어요."));
        }
        slot.state = "accepted".into();
        slot.version += 1;
        slot.accepted_at = Some(now.clone());
        slot.updated_at = now.clone();
        let copy = slot.clone();
        record_event(data, event_key, delivery_id, dkey, req_hash, "accept", now);
        Ok(copy)
    })?;
    Ok(private_json(200, &job_view_json(state, &actor.id, &updated)?))
}
