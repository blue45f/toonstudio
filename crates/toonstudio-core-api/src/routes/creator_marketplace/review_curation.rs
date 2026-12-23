#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 스태프 후기 큐레이션(`/api/creator/marketplace/reviews/:reviewId/curation`, 2개 라우트) 핸들러.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::types::{
    bad_request_code, not_found_code, ReviewCurationAuditRecord, ReviewCurationRecord,
    CURATION_MAX_REVISION, CURATION_REASON_MAX_CHARS,
};
use super::{parse_strict_json_object, private_no_store_json, CreatorMarketplaceLedger};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

fn require_curation_staff(state: &CoreState, ctx: &RequestContext) -> Result<String, ApiError> {
    let forbidden = || {
        ApiError::new(
            403,
            json!({
                "statusCode": 403,
                "error": "Forbidden",
                "code": "market_review_curation_forbidden",
                "message": "관리자만 마켓 후기 노출을 조정할 수 있어요.",
            }),
        )
    };
    let actor = state
        .domain_actor(ctx)
        .map_err(|_| forbidden())?
        .ok_or_else(forbidden)?;
    if !actor.staff() {
        return Err(forbidden());
    }
    Ok(actor.id)
}

fn curation_state_json(review_id: &str, rec: Option<&ReviewCurationRecord>) -> Value {
    match rec {
        Some(c) => json!({
            "reviewId": review_id,
            "placement": c.placement,
            "revision": c.revision,
            "reason": c.reason,
            "updatedBy": c.updated_by,
            "updatedAt": format_iso8601_utc(c.updated_at_ms),
        }),
        None => json!({
            "reviewId": review_id,
            "placement": "normal",
            "revision": 0,
            "reason": null,
            "updatedBy": null,
            "updatedAt": null,
        }),
    }
}

pub fn handle_get_review_curation(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    ctx: &RequestContext,
    review_id: &str,
) -> Result<HttpResponse, ApiError> {
    let _staff = require_curation_staff(state, ctx)?;
    let trimmed = review_id.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 200 {
        return Err(bad_request_code(
            "market_review_curation_invalid_id",
            "유효하지 않은 후기 식별자예요.",
        ));
    }
    let val = run_ledger(state, ledger, true, |d| {
        if !d.reviews.contains_key(trimmed) {
            return Err(not_found_code(
                "market_review_not_found",
                "후기를 찾을 수 없어요.",
            ));
        }
        Ok(curation_state_json(trimmed, d.review_curations.get(trimmed)))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_set_review_curation(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    review_id: &str,
) -> Result<HttpResponse, ApiError> {
    let staff_id = require_curation_staff(state, ctx)?;
    let trimmed = review_id.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 200 {
        return Err(bad_request_code(
            "market_review_curation_invalid_id",
            "유효하지 않은 후기 식별자예요.",
        ));
    }
    let body = parse_strict_json_object(req)?;
    if body.len() != 3
        || body
            .keys()
            .any(|k| !matches!(k.as_str(), "placement" | "expectedRevision" | "reason"))
    {
        return Err(bad_request_code(
            "market_review_curation_invalid_input",
            "후기 큐레이션 입력이 올바르지 않아요.",
        ));
    }
    let placement = body
        .get("placement")
        .and_then(Value::as_str)
        .filter(|p| matches!(*p, "featured" | "normal" | "deprioritized"))
        .ok_or_else(|| {
            bad_request_code(
                "market_review_curation_invalid_input",
                "placement는 featured, normal, deprioritized 중 하나여야 해요.",
            )
        })?
        .to_string();
    let expected_revision = body
        .get("expectedRevision")
        .and_then(Value::as_u64)
        .and_then(|v| u32::try_from(v).ok())
        .filter(|&v| v <= CURATION_MAX_REVISION)
        .ok_or_else(|| {
            bad_request_code(
                "market_review_curation_invalid_input",
                "expectedRevision 값이 올바르지 않아요.",
            )
        })?;
    let reason = body
        .get("reason")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= CURATION_REASON_MAX_CHARS)
        .ok_or_else(|| {
            bad_request_code(
                "market_review_curation_invalid_input",
                "사유는 1~1000자여야 해요.",
            )
        })?
        .to_string();
    let now_ms = unix_timestamp_ms();

    let val = run_ledger(state, ledger, false, |d| {
        let rev = d
            .reviews
            .get(trimmed)
            .cloned()
            .ok_or_else(|| not_found_code("market_review_not_found", "후기를 찾을 수 없어요."))?;
        let prev = d.review_curations.get(trimmed).cloned();
        let prev_rev = prev.as_ref().map_or(0, |c| c.revision);
        let prev_placement = prev
            .as_ref()
            .map_or_else(|| "normal".to_string(), |c| c.placement.clone());
        if expected_revision != prev_rev || prev_rev >= CURATION_MAX_REVISION {
            return Err(ApiError::conflict(
                "market_review_curation_conflict",
                "다른 변경이 먼저 반영되었어요. 최신 상태를 다시 확인해 주세요.",
                Some(json!({ "currentRevision": prev_rev })),
            ));
        }
        let next_rev = prev_rev + 1;
        let next_rec = ReviewCurationRecord {
            review_id: trimmed.to_string(),
            placement: placement.clone(),
            revision: next_rev,
            reason: reason.clone(),
            updated_by: staff_id.clone(),
            updated_at_ms: now_ms,
        };
        d.review_curations
            .insert(trimmed.to_string(), next_rec.clone());
        d.review_curation_audits.push(ReviewCurationAuditRecord {
            id: random_uuid_v4(),
            review_id: trimmed.to_string(),
            thread_id: rev.thread_id,
            previous_placement: prev_placement,
            placement,
            previous_revision: prev_rev,
            revision: next_rev,
            actor_id: staff_id.clone(),
            reason,
            created_at_ms: now_ms,
        });
        Ok(curation_state_json(trimmed, Some(&next_rec)))
    })?;
    Ok(private_no_store_json(200, &val))
}
