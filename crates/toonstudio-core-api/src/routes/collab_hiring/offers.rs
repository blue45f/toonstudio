#![forbid(unsafe_code)]
//! 창작자 채용 제안 발송·목록·수락·거절/취소(`/api/collaborations/hiring/{posts/*/offers,offers*}`) 4개 엔드포인트.

use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::availability::{candidate_eligible, candidate_peak_overlap};
use super::collab_validation::{check_write_gate, too_many};
use super::hiring_validation::{
    is_valid_slot_terms_rules, parse_mutation_body, parse_strict_instant_ms,
};
use super::lifecycle::{expire_hiring_holds, invalidate_automation_for_slot};
use super::model::{
    bad_input, canonical_digest, check_hiring_uuid, check_revision, check_strict_keys,
    check_trimmed_text, parse_json_obj, require_active_account, require_active_user, HiringReceipt,
    HiringWorkspace, DAY_MS,
};
use super::records::{HiringCommitmentRecord, HiringOfferRecord, HiringOutboxRecord};
use super::resumes::{
    require_current_open, require_hiring_open, require_hiring_owner, require_hiring_post,
};

pub fn handle_offers(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Post, [p, post_id, s, slot_id, o])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && o.eq_ignore_ascii_case("offers") =>
        {
            Ok(Some((send_offer(state, ledger, req, ctx, post_id, slot_id)?, true)))
        }
        (Get | Head, [o]) if o.eq_ignore_ascii_case("offers") => {
            Ok(Some((list_offers(state, ledger, ctx)?, true)))
        }
        (Post, [o, id, acc])
            if o.eq_ignore_ascii_case("offers") && acc.eq_ignore_ascii_case("accept") =>
        {
            Ok(Some((accept_offer(state, ledger, req, ctx, id)?, true)))
        }
        (Patch, [o, id]) if o.eq_ignore_ascii_case("offers") => {
            Ok(Some((change_offer(state, ledger, req, ctx, id)?, true)))
        }
        _ => Ok(None),
    }
}

fn send_offer(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_slot_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "offer", 30, now)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let slot_id = check_hiring_uuid(raw_slot_id)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &["candidateId", "expectedRevision", "expiresAt", "mutationId"])?;
    let candidate_id = check_trimmed_text(obj.get("candidateId"), 1, 128)?;
    let expected_revision = check_revision(obj.get("expectedRevision"), 1)?;
    let expires_at_raw = obj.get("expiresAt").and_then(Value::as_str).ok_or_else(bad_input)?;
    let expires_at_ms = parse_strict_instant_ms(expires_at_raw)?;
    let mutation_id = check_hiring_uuid(obj.get("mutationId").and_then(Value::as_str).unwrap_or(""))?;

    let digest = canonical_digest(&json!({
        "candidateId": candidate_id, "expectedRevision": expected_revision,
        "expiresAt": expires_at_raw, "mutationId": mutation_id,
    }));
    let action = format!("offer:{slot_id}");
    let receipt_key = format!("{actor}:{action}:{mutation_id}");

    let out = run_ledger(state, ledger, false, |ws| {
        if let Some(prev) = ws.hiring_receipts.get(&receipt_key) {
            if prev.request_digest != digest {
                return Err(ApiError::conflict("hiring_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요.", None));
            }
            return Ok(prev.result.clone());
        }
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_owner(&post, &actor)?;
        require_hiring_open(&post, now)?;
        require_active_account(state, &candidate_id)?;
        expire_hiring_holds(ws, &post_id, now);

        let slot = ws
            .hiring_slots
            .get(&slot_id)
            .filter(|s| {
                s.post_id == post_id
                    && s.revision == expected_revision
                    && matches!(s.state.as_str(), "open" | "matching")
            })
            .cloned()
            .ok_or_else(|| ApiError::conflict("hiring_slot_changed", "모집 조건 또는 상태가 변경되었어요.", None))?;
        if !is_valid_slot_terms_rules(&slot.terms, slot.starts_at_ms, slot.due_at_ms) {
            return Err(ApiError::conflict(
                "hiring_invalid_terms",
                "지원하지 않거나 유효하지 않은 보수 조건이에요. 모집 조건을 수정해 주세요.",
                None,
            ));
        }
        if expires_at_ms <= now || expires_at_ms > now.saturating_add(2 * 3_600_000) {
            return Err(ApiError::conflict("hiring_offer_expiry", "제안 만료 시각은 현재부터 2시간 이내여야 해요.", None));
        }
        if candidate_eligible(
            state, ws, &actor, &candidate_id, &slot.terms, slot.starts_at_ms, slot.due_at_ms, now, true,
        )?
        .is_none()
        {
            return Err(ApiError::conflict(
                "hiring_candidate_ineligible",
                "후보의 동의·차단·가능 시간·조건 또는 작업 여력이 변경되었어요.",
                None,
            ));
        }
        let daily_offers = ws
            .hiring_offers
            .values()
            .filter(|o| o.recruiter_id == actor && o.created_at_ms.saturating_add(DAY_MS) > now)
            .count();
        if daily_offers >= 50 {
            return Err(too_many("24시간 제안 한도에 도달했어요."));
        }
        let dup = ws.hiring_offers.values().any(|o| {
            o.slot_id == slot_id
                && o.candidate_id == candidate_id
                && matches!(o.state.as_str(), "pending" | "accepted" | "declined")
        });
        if dup {
            return Err(ApiError::conflict(
                "hiring_offer_duplicate",
                "이미 제안했거나 거절한 후보에게 같은 자리의 제안을 반복할 수 없어요.",
                None,
            ));
        }
        require_current_open(&post, Some(slot.due_at_ms), now)?;
        let offer_id = random_uuid_v4();
        ws.hiring_offers.insert(
            offer_id.clone(),
            HiringOfferRecord {
                id: offer_id.clone(), slot_id, candidate_id, recruiter_id: actor.clone(),
                terms_revision: slot.revision, terms: slot.terms,
                terms_starts_at_ms: slot.starts_at_ms, terms_due_at_ms: slot.due_at_ms,
                state: "pending".into(), expires_at_ms, created_at_ms: now,
            },
        );
        let result = json!({ "id": offer_id });
        ws.hiring_receipts.insert(
            receipt_key,
            HiringReceipt { actor_id: actor, action, mutation_id, request_digest: digest, result: result.clone() },
        );
        Ok(result)
    })?;
    Ok(HttpResponse::json(201, &out))
}

fn list_offers(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |ws| {
        let mut rows: Vec<(&HiringOfferRecord, &str, bool)> = ws
            .hiring_offers
            .values()
            .filter(|o| o.candidate_id == actor || o.recruiter_id == actor)
            .filter_map(|o| {
                let slot = ws.hiring_slots.get(&o.slot_id)?;
                let post = ws.collab_posts.get(&slot.post_id).filter(|p| p.deleted_at_ms.is_none())?;
                let unavailable = post.status != "open" || post.hidden || post.deadline_at_ms.is_some_and(|d| d <= now);
                Some((o, slot.post_id.as_str(), unavailable))
            })
            .collect();
        rows.sort_by(|a, b| b.0.created_at_ms.cmp(&a.0.created_at_ms).then_with(|| a.0.id.cmp(&b.0.id)));
        rows.truncate(100);
        let items: Vec<Value> = rows
            .into_iter()
            .map(|(o, post_id, unavailable)| {
                let comm = ws.hiring_commitments.values().find(|c| c.offer_id == o.id);
                let expired = (matches!(o.state.as_str(), "pending" | "accepted") && o.terms_due_at_ms <= now)
                    || (o.state == "pending" && o.expires_at_ms <= now)
                    || (o.state == "accepted" && comm.is_some_and(|c| c.state == "reserved" && c.hold_expires_at_ms <= now));
                let eff_state = if unavailable && matches!(o.state.as_str(), "pending" | "accepted") {
                    "cancelled"
                } else if expired {
                    "expired"
                } else {
                    o.state.as_str()
                };
                let onboarding = if eff_state == "accepted" {
                    "pending"
                } else if comm.is_some() {
                    "cancelled"
                } else {
                    "not-started"
                };
                json!({
                    "id": o.id, "postId": post_id, "slotId": o.slot_id,
                    "candidateId": o.candidate_id, "recruiterId": o.recruiter_id,
                    "termsRevision": o.terms_revision, "terms": o.terms, "state": eff_state,
                    "expiresAt": format_iso8601_utc(o.expires_at_ms),
                    "createdAt": format_iso8601_utc(o.created_at_ms),
                    "commitmentId": comm.map(|c| c.id.as_str()), "onboardingStatus": onboarding,
                })
            })
            .collect();
        Ok(Value::Array(items))
    })?;
    Ok(HttpResponse::json(200, &out))
}

fn accept_offer(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_offer_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "accept", 30, now)?;
    let offer_id = check_hiring_uuid(raw_offer_id)?;
    let mutation_id = parse_mutation_body(&req.body)?;

    let digest = canonical_digest(&json!({ "offerId": offer_id }));
    let action = format!("accept:{offer_id}");
    let receipt_key = format!("{actor}:{action}:{mutation_id}");

    let out = run_ledger(state, ledger, false, |ws| {
        if let Some(prev) = ws.hiring_receipts.get(&receipt_key) {
            if prev.request_digest != digest {
                return Err(ApiError::conflict("hiring_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요.", None));
            }
            return Ok(prev.result.clone());
        }
        let offer_ref = ws.hiring_offers.get(&offer_id).cloned().ok_or_else(|| ApiError::not_found("제안을 찾을 수 없어요."))?;
        let post_id = ws.hiring_slots.get(&offer_ref.slot_id).map(|s| s.post_id.clone()).ok_or_else(|| ApiError::not_found("제안을 찾을 수 없어요."))?;
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_active_account(state, &post.user_id)?;
        if offer_ref.candidate_id != actor {
            return Err(ApiError::forbidden("제안받은 계정만 수락할 수 있어요."));
        }
        require_hiring_open(&post, now)?;
        expire_hiring_holds(ws, &post_id, now);

        let slot = ws.hiring_slots.get(&offer_ref.slot_id).cloned().ok_or_else(|| ApiError::not_found("제안을 찾을 수 없어요."))?;
        let offer = ws.hiring_offers.get(&offer_id).cloned().ok_or_else(|| ApiError::not_found("제안을 찾을 수 없어요."))?;
        let slot_occupied = ws.hiring_commitments.values().any(|c| c.slot_id == slot.id && matches!(c.state.as_str(), "reserved" | "active"));
        if !matches!(slot.state.as_str(), "open" | "matching")
            || offer.state != "pending"
            || offer.expires_at_ms <= now
            || offer.terms_revision != slot.revision
            || slot_occupied
        {
            return Err(ApiError::conflict("hiring_offer_unavailable", "제안이 만료되었거나 모집 조건·상태가 변경되었어요.", None));
        }
        if !is_valid_slot_terms_rules(&offer.terms, offer.terms_starts_at_ms, offer.terms_due_at_ms) {
            return Err(ApiError::conflict("hiring_invalid_terms", "지원하지 않거나 유효하지 않은 보수 조건은 확정할 수 없어요.", None));
        }
        let capacity = ws.hiring_capacities.get(&actor).copied().unwrap_or(1);
        let eligible = candidate_eligible(
            state, ws, &post.user_id, &actor, &offer.terms, offer.terms_starts_at_ms, offer.terms_due_at_ms, now, true,
        )?;
        let overlap = candidate_peak_overlap(ws, &actor, Some((offer.terms_starts_at_ms, offer.terms_due_at_ms)), now);
        if eligible.is_none() || overlap >= capacity {
            return Err(ApiError::conflict("hiring_candidate_unavailable", "동의·차단·작업 가능 시간 또는 동시 작업 여력이 변경되었어요.", None));
        }
        require_current_open(&post, Some(offer.terms_due_at_ms), now)?;
        if offer.expires_at_ms <= now {
            return Err(ApiError::conflict("hiring_offer_expired", "제안이 만료되었어요.", None));
        }

        let commitment_id = random_uuid_v4();
        let hold_expires_at_ms = now.saturating_add(30 * 60_000).min(offer.terms_due_at_ms);
        ws.hiring_commitments.insert(
            commitment_id.clone(),
            HiringCommitmentRecord {
                id: commitment_id.clone(), slot_id: slot.id.clone(), offer_id: offer_id.clone(),
                candidate_id: actor.clone(), state: "reserved".into(),
                starts_at_ms: offer.terms_starts_at_ms, ends_at_ms: offer.terms_due_at_ms,
                hold_expires_at_ms, created_at_ms: now,
            },
        );
        if let Some(o) = ws.hiring_offers.get_mut(&offer_id) {
            o.state = "accepted".into();
        }
        if let Some(s) = ws.hiring_slots.get_mut(&slot.id) {
            s.state = "reserved".into();
            s.updated_at_ms = now;
        }
        let outbox_id = random_uuid_v4();
        ws.hiring_outbox.insert(
            outbox_id.clone(),
            HiringOutboxRecord {
                id: outbox_id, event_type: "role-assignment-requested".into(),
                aggregate_id: commitment_id.clone(),
                payload: json!({ "commitmentId": commitment_id, "postId": post.id, "slotId": slot.id }),
                state: "pending".into(), attempts: 0, available_at_ms: now, lease_until_ms: None, created_at_ms: now,
            },
        );
        if let Some(camp) = ws.hiring_campaigns.get_mut(&slot.id) {
            camp.state = "completed".into();
        }
        for inv in ws.hiring_invitations.values_mut() {
            if inv.slot_id == slot.id && matches!(inv.state.as_str(), "unread" | "read" | "interested") {
                inv.state = "cancelled".into();
            }
        }
        invalidate_automation_for_slot(ws, &slot.id, now);
        let result = json!({
            "offerId": offer_id, "commitmentId": commitment_id,
            "holdExpiresAt": format_iso8601_utc(hold_expires_at_ms),
            "onboardingStatus": "pending", "documentAccessGranted": false,
        });
        ws.hiring_receipts.insert(
            receipt_key,
            HiringReceipt { actor_id: actor, action, mutation_id, request_digest: digest, result: result.clone() },
        );
        Ok(result)
    })?;
    Ok(HttpResponse::json(201, &out))
}

fn change_offer(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_offer_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "offer-change", 40, now)?;
    let offer_id = check_hiring_uuid(raw_offer_id)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &["action", "mutationId"])?;
    let offer_action = match obj.get("action").and_then(Value::as_str) {
        Some(a @ ("decline" | "cancel")) => a.to_string(),
        _ => return Err(bad_input()),
    };
    let mutation_id = check_hiring_uuid(obj.get("mutationId").and_then(Value::as_str).unwrap_or(""))?;
    let digest = canonical_digest(&json!({ "action": offer_action }));
    let action_key = format!("offer-action:{offer_id}");
    let receipt_key = format!("{actor}:{action_key}:{mutation_id}");

    let out = run_ledger(state, ledger, false, |ws| {
        let offer_ref = ws.hiring_offers.get(&offer_id).cloned().ok_or_else(|| ApiError::not_found("제안을 찾을 수 없어요."))?;
        let post_id = ws.hiring_slots.get(&offer_ref.slot_id).map(|s| s.post_id.clone()).ok_or_else(|| ApiError::not_found("제안을 찾을 수 없어요."))?;
        let post = require_hiring_post(ws, &post_id)?.clone();
        if actor != offer_ref.candidate_id && actor != post.user_id {
            return Err(ApiError::not_found("제안을 찾을 수 없어요."));
        }
        if offer_action == "decline" && actor != offer_ref.candidate_id {
            return Err(ApiError::forbidden("후보만 거절할 수 있어요."));
        }
        if let Some(prev) = ws.hiring_receipts.get(&receipt_key) {
            if prev.request_digest != digest {
                return Err(ApiError::conflict("hiring_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요.", None));
            }
            return Ok(prev.result.clone());
        }
        expire_hiring_holds(ws, &post_id, now);
        let cur_state = ws.hiring_offers.get(&offer_id).map(|o| o.state.clone()).unwrap_or_default();
        if !matches!(cur_state.as_str(), "pending" | "accepted") {
            return Err(ApiError::conflict("hiring_offer_closed", "이미 종료된 제안이에요.", None));
        }
        if let Some(o) = ws.hiring_offers.get_mut(&offer_id) {
            o.state = if offer_action == "decline" { "declined" } else { "cancelled" }.into();
        }
        for c in ws.hiring_commitments.values_mut() {
            if c.offer_id == offer_id && c.state == "reserved" {
                c.state = "cancelled".into();
            }
        }
        let still_held = ws.hiring_commitments.values().any(|c| {
            c.slot_id == offer_ref.slot_id && matches!(c.state.as_str(), "active" | "reserved")
        });
        if !still_held {
            if let Some(s) = ws.hiring_slots.get_mut(&offer_ref.slot_id) {
                if s.state == "reserved" {
                    s.state = "open".into();
                    s.updated_at_ms = now;
                }
            }
        }
        expire_hiring_holds(ws, &post_id, now);
        let result = crate::http_types::json_ok();
        ws.hiring_receipts.insert(
            receipt_key,
            HiringReceipt { actor_id: actor, action: action_key, mutation_id, request_digest: digest, result: result.clone() },
        );
        Ok(result)
    })?;
    Ok(HttpResponse::json(200, &out))
}
