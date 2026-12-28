#![forbid(unsafe_code)]
//! 고정 검수 공유 게스트 조회·페이지 워터마크·피드백·결정·공개 쇼케이스(5 라우트).

use std::sync::Mutex;

use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

use super::pinned_share_watermark::{
    limit_pinned_share_request, render_pinned_share_watermark, require_pinned_share_browser_origin,
    PinnedShareRateKind,
};
use super::pinned_shares::{
    approval_digest_for, decision_json, feedback_json, is_download_blocked,
    is_guest_decision_enabled, is_latest_only, page_json_from_raster, private_json, share_err,
    PinnedShareDecisionRecord, PinnedShareFeedbackRecord, PinnedShareRecord,
    PINNED_SHARE_IMAGE_BYTES,
};
use super::{
    apply_private_share_headers, canonical_json_string, canonical_sha256, check_exact_keys,
    compute_work_manager_digest, is_uuid, parse_capture_subject, parse_json_object,
    require_bounded_str, resolve_live_review_approval, with_ledger, CaptureSubject,
    StudioProjectGraphCapturesLedger,
};

pub(super) fn is_valid_token(raw: &str) -> bool {
    raw.len() == 43
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub(super) enum ShareAccessKey {
    Token(String),
    PublicId(String),
}

pub(super) fn parse_access(val: Option<&Value>) -> Result<(ShareAccessKey, String), ApiError> {
    let obj = val
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("access는 JSON 객체여야 해요."))?;
    let raw_json = serde_json::to_string(obj).unwrap_or_default();
    if obj.len() == 1 {
        if let Some(tok) = obj.get("token").and_then(Value::as_str) {
            if is_valid_token(tok) {
                return Ok((ShareAccessKey::Token(tok.to_string()), raw_json));
            }
        } else if let Some(pid) = obj.get("publicId").and_then(Value::as_str) {
            if is_uuid(pid) {
                return Ok((ShareAccessKey::PublicId(pid.to_string()), raw_json));
            }
        }
    }
    Err(ApiError::bad_request("access 토큰 또는 publicId 형식이 올바르지 않아요."))
}

fn resolve_guest_share(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    access: &ShareAccessKey,
) -> Result<(PinnedShareRecord, CaptureSubject), ApiError> {
    let now_ms = unix_timestamp_ms() as i64;
    let rec = with_ledger(state, ledger, true, |data| {
        let share_id = match access {
            ShareAccessKey::Token(tok) => data
                .pinned_share_token_index
                .get(&sha256_hex(tok.as_bytes()))
                .cloned(),
            ShareAccessKey::PublicId(pid) => Some(pid.clone()),
        }
        .ok_or_else(|| share_err("not-found"))?;
        let rec = data
            .pinned_shares
            .get(&share_id)
            .ok_or_else(|| share_err("not-found"))?
            .clone();
        if rec.revoked_at.is_some() {
            return Err(share_err("revoked"));
        }
        if parse_iso8601_ms(&rec.expires_at).is_none_or(|e| e <= now_ms) {
            return Err(share_err("expired"));
        }
        if matches!(access, ShareAccessKey::PublicId(_))
            && rec.input.get("purpose").and_then(Value::as_str) != Some("showcase")
        {
            return Err(share_err("not-found"));
        }
        if is_latest_only(&rec.input) {
            let superseded = data.pinned_shares.values().any(|other| {
                other.work_id == rec.work_id
                    && other.review_id == rec.review_id
                    && other.id != rec.id
                    && (other.created_at > rec.created_at
                        || (other.created_at == rec.created_at && other.seq > rec.seq))
            });
            if superseded {
                return Err(share_err("superseded"));
            }
        }
        Ok(rec)
    })?;

    let current_mgr = compute_work_manager_digest(state, &rec.created_by, &rec.work_id);
    if current_mgr.as_deref() != Some(rec.manager_digest.as_str()) {
        return Err(share_err("revoked"));
    }
    let subject = parse_capture_subject(rec.input.get("subject"))
        .map_err(|_| share_err("invalid-source"))?;
    let capture_ok = with_ledger(state, ledger, true, |data| {
        Ok(data
            .attested_captures
            .get(&subject.review_id)
            .is_some_and(|c| c.subject == subject))
    })?;
    if !capture_ok {
        return Err(share_err("invalid-source"));
    }
    let live = resolve_live_review_approval(state, &subject, &rec.created_by)?;
    if live.as_ref().is_some_and(|r| r.status == "cancelled") {
        return Err(share_err("invalid-source"));
    }
    if rec.input.get("purpose").and_then(Value::as_str) == Some("showcase") {
        let cur_approval = live.as_ref().and_then(|r| {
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
        if cur_approval.is_none() || cur_approval != rec.approval_digest {
            return Err(share_err("revoked"));
        }
    }
    Ok((rec, subject))
}

fn build_guest_view_json(rec: &PinnedShareRecord, subject: &CaptureSubject) -> Value {
    let now_ms = unix_timestamp_ms();
    let exp_ms = parse_iso8601_ms(&rec.expires_at).unwrap_or(0).max(0) as u64;
    let lease_ms = exp_ms.min(now_ms.saturating_add(15_000));
    let purpose = rec.input["purpose"].as_str().unwrap_or("");
    let mut map = Map::new();
    map.insert("id".into(), json!(rec.id));
    map.insert("title".into(), rec.input["title"].clone());
    map.insert("instructions".into(), rec.input["instructions"].clone());
    map.insert("purpose".into(), json!(purpose));
    map.insert("role".into(), rec.input["role"].clone());
    map.insert("watermark".into(), rec.input["watermark"].clone());
    if is_download_blocked(&rec.input) {
        map.insert("downloadPolicy".into(), json!("blocked"));
    }
    map.insert(
        "guestDecision".into(),
        json!(if is_guest_decision_enabled(&rec.input) {
            "approve-or-request-changes"
        } else {
            "none"
        }),
    );
    map.insert(
        "versionPolicy".into(),
        json!(if is_latest_only(&rec.input) { "latest-only" } else { "pinned" }),
    );
    map.insert("rightsStatement".into(), rec.input["rightsStatement"].clone());
    map.insert("revisionFingerprint".into(), json!(subject.root_graph_hash));
    map.insert("expiresAt".into(), json!(rec.expires_at));
    map.insert("leaseExpiresAt".into(), json!(format_iso8601_utc(lease_ms)));
    map.insert("pages".into(), Value::Array(rec.pages.clone()));
    map.insert("feedback".into(), json!([]));
    let masked_decisions: Vec<Value> = if purpose == "showcase" {
        Vec::new()
    } else {
        rec.decisions.iter().map(|d| decision_json(d, true)).collect()
    };
    map.insert("decisions".into(), Value::Array(masked_decisions));
    Value::Object(map)
}

fn recheck_share_active_in_write_lock(
    state: &CoreState,
    data: &StudioProjectGraphCapturesLedger,
    share_id: &str,
    subject: &CaptureSubject,
    now_ms: i64,
) -> Result<(), ApiError> {
    let rec = data
        .pinned_shares
        .get(share_id)
        .ok_or_else(|| share_err("not-found"))?;
    if rec.revoked_at.is_some() {
        return Err(share_err("revoked"));
    }
    if parse_iso8601_ms(&rec.expires_at).is_none_or(|e| e <= now_ms) {
        return Err(share_err("expired"));
    }
    if is_latest_only(&rec.input) {
        let superseded = data.pinned_shares.values().any(|other| {
            other.work_id == rec.work_id
                && other.review_id == rec.review_id
                && other.id != rec.id
                && (other.created_at > rec.created_at
                    || (other.created_at == rec.created_at && other.seq > rec.seq))
        });
        if superseded {
            return Err(share_err("superseded"));
        }
    }
    let current_mgr = compute_work_manager_digest(state, &rec.created_by, &rec.work_id);
    if current_mgr.as_deref() != Some(rec.manager_digest.as_str()) {
        return Err(share_err("revoked"));
    }
    if !data
        .attested_captures
        .get(&subject.review_id)
        .is_some_and(|c| &c.subject == subject)
    {
        return Err(share_err("invalid-source"));
    }
    Ok(())
}

pub(super) fn guest_view(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    peer: Option<std::net::IpAddr>,
) -> Result<HttpResponse, ApiError> {
    require_pinned_share_browser_origin(req, &state.config)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(&obj, &["access"])?;
    let (access, access_raw) = parse_access(obj.get("access"))?;
    limit_pinned_share_request(
        req,
        peer,
        &state.config,
        PinnedShareRateKind::Read,
        Some(&access_raw),
    )?;
    let (rec, subject) = resolve_guest_share(state, ledger, &access)?;
    Ok(private_json(200, &build_guest_view_json(&rec, &subject)))
}

pub(super) fn guest_page(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    peer: Option<std::net::IpAddr>,
) -> Result<HttpResponse, ApiError> {
    require_pinned_share_browser_origin(req, &state.config)?;
    let obj = parse_json_object(req)?;
    for k in obj.keys() {
        if !matches!(k.as_str(), "access" | "ordinal" | "intent") {
            return Err(ApiError::bad_request("허용되지 않은 페이지 요청 필드예요."));
        }
    }
    let (access, access_raw) = parse_access(obj.get("access"))?;
    let ordinal = obj
        .get("ordinal")
        .and_then(Value::as_u64)
        .filter(|&o| o <= 99_999)
        .ok_or_else(|| ApiError::bad_request("ordinal 범위가 올바르지 않아요."))? as usize;
    let intent = match obj.get("intent") {
        None => "view",
        Some(v) => v
            .as_str()
            .filter(|s| matches!(*s, "view" | "download"))
            .ok_or_else(|| ApiError::bad_request("intent는 view 또는 download여야 해요."))?,
    };
    limit_pinned_share_request(
        req,
        peer,
        &state.config,
        PinnedShareRateKind::Image,
        Some(&access_raw),
    )?;

    let (rec, subject) = resolve_guest_share(state, ledger, &access)?;
    let download_blocked = is_download_blocked(&rec.input);
    if intent == "download" && download_blocked {
        return Err(share_err("forbidden"));
    }
    let expected_page = rec
        .pages
        .iter()
        .find(|p| p["ordinal"].as_u64() == Some(ordinal as u64))
        .ok_or_else(|| share_err("forbidden"))?;
    let raster = with_ledger(state, ledger, true, |data| {
        let cap = data
            .attested_captures
            .get(&subject.review_id)
            .ok_or_else(|| share_err("unavailable"))?;
        let r = cap
            .page_rasters
            .get(ordinal)
            .filter(|r| r.ordinal == ordinal)
            .ok_or_else(|| share_err("unavailable"))?;
        if canonical_json_string(&page_json_from_raster(r)) != canonical_json_string(expected_page) {
            return Err(share_err("unavailable"));
        }
        Ok(r.clone())
    })?;

    let storage = CaptureStorageBackend::from_env().ok_or_else(|| share_err("unavailable"))?;
    let raw_bytes = storage
        .fetch_signed_object(
            state,
            &raster.object_ref,
            &raster.media_type,
            raster.byte_length,
            &raster.sha256,
            PINNED_SHARE_IMAGE_BYTES,
        )
        .map_err(|_| share_err("unavailable"))?;

    let watermark = rec.input["watermark"].as_bool() == Some(true);
    let (out_bytes, out_mime) = if watermark || download_blocked {
        let burned = render_pinned_share_watermark(
            &raw_bytes,
            &raster.media_type,
            raster.width,
            raster.height,
        )?;
        (burned, "image/png")
    } else {
        (raw_bytes, raster.media_type.as_str())
    };

    let (current, _) = resolve_guest_share(state, ledger, &access)?;
    if (intent == "download" && is_download_blocked(&current.input))
        || current.id != rec.id
        || current.input["watermark"] != rec.input["watermark"]
        || is_download_blocked(&current.input) != download_blocked
    {
        return Err(share_err("unavailable"));
    }

    let ext = match out_mime {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        _ => "webp",
    };
    let mut res = HttpResponse::text(200, out_mime, out_bytes);
    apply_private_share_headers(&mut res);
    res.set_header(
        "Content-Disposition",
        &format!("inline; filename=\"review-page-{}.{ext}\"", ordinal + 1),
    );
    Ok(res)
}

pub(super) fn guest_feedback(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    peer: Option<std::net::IpAddr>,
) -> Result<HttpResponse, ApiError> {
    require_pinned_share_browser_origin(req, &state.config)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(&obj, &["access", "feedback"])?;
    let (access, access_raw) = parse_access(obj.get("access"))?;
    let fb_obj = obj
        .get("feedback")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("feedback은 JSON 객체여야 해요."))?;
    check_exact_keys(fb_obj, &["id", "pageOrdinal", "reviewerName", "body"])?;
    let fb_id = fb_obj
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .ok_or_else(|| ApiError::bad_request("feedback.id는 UUID여야 해요."))?;
    let page_ordinal = fb_obj
        .get("pageOrdinal")
        .and_then(Value::as_u64)
        .filter(|&o| o <= 99_999)
        .ok_or_else(|| ApiError::bad_request("pageOrdinal 범위가 올바르지 않아요."))? as usize;
    let reviewer_name = require_bounded_str(fb_obj, "reviewerName", 1, 120)?;
    let body = require_bounded_str(fb_obj, "body", 1, 4_000)?;
    limit_pinned_share_request(
        req,
        peer,
        &state.config,
        PinnedShareRateKind::Comment,
        Some(&access_raw),
    )?;

    let (share, subject) = resolve_guest_share(state, ledger, &access)?;
    if share.input["role"].as_str() != Some("commenter")
        || share.input["purpose"].as_str() == Some("showcase")
        || !share
            .pages
            .iter()
            .any(|p| p["ordinal"].as_u64() == Some(page_ordinal as u64))
    {
        return Err(share_err("forbidden"));
    }

    let fb_input = json!({
        "id": fb_id,
        "pageOrdinal": page_ordinal,
        "reviewerName": reviewer_name,
        "body": body,
    });
    let req_hash = canonical_sha256(&fb_input);
    let now_ms = unix_timestamp_ms();
    let out = with_ledger(state, ledger, false, |data| {
        recheck_share_active_in_write_lock(state, data, &share.id, &subject, now_ms as i64)?;
        let rec = data
            .pinned_shares
            .get_mut(&share.id)
            .ok_or_else(|| share_err("not-found"))?;
        if let Some(prev) = rec.feedback.iter().find(|f| f.id == fb_id) {
            if prev.request_hash != req_hash {
                return Err(share_err("conflict"));
            }
            return Ok(feedback_json(prev));
        }
        let cutoff = (now_ms as i64) - 60_000;
        let recent = rec
            .feedback
            .iter()
            .filter(|f| parse_iso8601_ms(&f.created_at).is_some_and(|t| t >= cutoff))
            .count();
        if rec.feedback.len() >= 100 || recent >= 10 {
            return Err(share_err("quota"));
        }
        let entry = PinnedShareFeedbackRecord {
            id: fb_id.to_string(),
            page_ordinal,
            reviewer_name,
            body,
            request_hash: req_hash,
            created_at: format_iso8601_utc(now_ms),
        };
        let val = feedback_json(&entry);
        rec.feedback.push(entry);
        data.revision = data.revision.saturating_add(1);
        Ok(val)
    })?;
    Ok(private_json(200, &out))
}

pub(super) fn guest_decision(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    peer: Option<std::net::IpAddr>,
) -> Result<HttpResponse, ApiError> {
    require_pinned_share_browser_origin(req, &state.config)?;
    let obj = parse_json_object(req)?;
    check_exact_keys(&obj, &["access", "decision"])?;
    let (access, access_raw) = parse_access(obj.get("access"))?;
    let dec_obj = obj
        .get("decision")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("decision은 JSON 객체여야 해요."))?;
    check_exact_keys(dec_obj, &["id", "reviewerName", "decision", "note"])?;
    let dec_id = dec_obj
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| is_uuid(s))
        .ok_or_else(|| ApiError::bad_request("decision.id는 UUID여야 해요."))?;
    let reviewer_name = require_bounded_str(dec_obj, "reviewerName", 1, 120)?;
    let decision = dec_obj
        .get("decision")
        .and_then(Value::as_str)
        .filter(|s| matches!(*s, "approved" | "changes-requested"))
        .ok_or_else(|| ApiError::bad_request("decision 값이 올바르지 않아요."))?;
    let note = dec_obj
        .get("note")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| s.chars().count() <= 2_000)
        .ok_or_else(|| ApiError::bad_request("note 형식이 올바르지 않아요."))?;
    if decision == "changes-requested" && note.is_empty() {
        return Err(ApiError::bad_request("수정 요청에는 사유(note)가 필요해요."));
    }
    limit_pinned_share_request(
        req,
        peer,
        &state.config,
        PinnedShareRateKind::Comment,
        Some(&access_raw),
    )?;

    let (share, subject) = resolve_guest_share(state, ledger, &access)?;
    if !is_guest_decision_enabled(&share.input) || share.input["role"].as_str() != Some("commenter") {
        return Err(share_err("forbidden"));
    }

    let dec_input = json!({
        "id": dec_id,
        "reviewerName": reviewer_name,
        "decision": decision,
        "note": note,
    });
    let req_hash = canonical_sha256(&dec_input);
    let now_ms = unix_timestamp_ms();
    let out = with_ledger(state, ledger, false, |data| {
        recheck_share_active_in_write_lock(state, data, &share.id, &subject, now_ms as i64)?;
        let rec = data
            .pinned_shares
            .get_mut(&share.id)
            .ok_or_else(|| share_err("not-found"))?;
        if let Some(prev) = rec.decisions.iter().find(|d| d.id == dec_id) {
            if prev.request_hash != req_hash {
                return Err(share_err("conflict"));
            }
            return Ok(decision_json(prev, false));
        }
        let cutoff = (now_ms as i64) - 60_000;
        let recent = rec
            .decisions
            .iter()
            .filter(|d| parse_iso8601_ms(&d.created_at).is_some_and(|t| t >= cutoff))
            .count();
        if rec.decisions.len() >= 100 || recent >= 10 {
            return Err(share_err("quota"));
        }
        let entry = PinnedShareDecisionRecord {
            id: dec_id.to_string(),
            reviewer_name,
            decision: decision.to_string(),
            note: note.to_string(),
            revision_fingerprint: subject.root_graph_hash.clone(),
            request_hash: req_hash,
            created_at: format_iso8601_utc(now_ms),
        };
        let val = decision_json(&entry, false);
        rec.decisions.push(entry);
        data.revision = data.revision.saturating_add(1);
        Ok(val)
    })?;
    Ok(private_json(200, &out))
}

pub(super) fn public_showcase(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    peer: Option<std::net::IpAddr>,
) -> Result<HttpResponse, ApiError> {
    limit_pinned_share_request(req, peer, &state.config, PinnedShareRateKind::Read, None)?;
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
    let now_ms = unix_timestamp_ms() as i64;
    let candidate_ids: Vec<String> = with_ledger(state, ledger, true, |data| {
        Ok(data
            .pinned_shares
            .values()
            .filter(|s| {
                s.input.get("purpose").and_then(Value::as_str) == Some("showcase")
                    && s.revoked_at.is_none()
                    && parse_iso8601_ms(&s.expires_at).is_some_and(|e| e > now_ms)
                    && cursor.as_deref().is_none_or(|c| s.id.as_str() > c)
            })
            .take(11)
            .map(|s| s.id.clone())
            .collect())
    })?;

    let mut items = Vec::new();
    for id in candidate_ids.iter().take(10) {
        if let Ok((rec, _)) =
            resolve_guest_share(state, ledger, &ShareAccessKey::PublicId(id.clone()))
        {
            let mut entry = Map::new();
            entry.insert("id".into(), json!(rec.id));
            entry.insert("title".into(), rec.input["title"].clone());
            entry.insert("pageCount".into(), json!(rec.pages.len()));
            if let Some(cover) = rec.pages.first() {
                entry.insert("cover".into(), cover.clone());
            }
            entry.insert("expiresAt".into(), json!(rec.expires_at));
            items.push(Value::Object(entry));
        }
    }
    let next_cursor = if candidate_ids.len() > 10 {
        Some(candidate_ids[9].clone())
    } else {
        None
    };
    Ok(private_json(
        200,
        &json!({ "items": items, "nextCursor": next_cursor }),
    ))
}
