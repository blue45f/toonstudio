#![forbid(unsafe_code)]
//! 창작자 채용 수동 초대 캠페인·초대함(`/api/collaborations/hiring/{posts/*/campaign*,invitations*}`) 5개 엔드포인트.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::availability::{candidate_eligible, discover_candidates};
use super::collab_validation::check_write_gate;
use super::hiring_validation::parse_mutation_body;
use super::lifecycle::{expire_hiring_holds, invalidate_automation_for_campaign_stop};
use super::model::{
    bad_input, canonical_digest, check_hiring_uuid, check_strict_keys, is_blocked_between,
    parse_json_obj, require_active_user, HiringReceipt, HiringWorkspace, DAY_MS,
};
use super::records::{HiringCampaignRecord, HiringInvitationRecord};
use super::resumes::{
    require_current_open, require_hiring_open, require_hiring_owner, require_hiring_post,
};

const CAMPAIGN_ROUNDS: [usize; 2] = [5, 10];
const SECOND_ROUND_DELAY_MS: u64 = 5 * 60_000;
const CANDIDATE_DAILY_LIMIT: usize = 5;
const RECRUITER_DAILY_LIMIT: usize = 100;
const POST_TOTAL_LIMIT: usize = 15;

pub fn handle_campaigns(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [p, post_id, s, slot_id, c])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("campaign") =>
        {
            Ok(Some((get_campaign(state, ledger, ctx, post_id, slot_id)?, true)))
        }
        (Post, [p, post_id, s, slot_id, c, d])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("campaign")
                && d.eq_ignore_ascii_case("dispatch") =>
        {
            Ok(Some((dispatch_campaign(state, ledger, req, ctx, post_id, slot_id)?, true)))
        }
        (Post, [p, post_id, s, slot_id, c, st])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("campaign")
                && st.eq_ignore_ascii_case("stop") =>
        {
            Ok(Some((stop_campaign(state, ledger, req, ctx, post_id, slot_id)?, true)))
        }
        (Get | Head, [i]) if i.eq_ignore_ascii_case("invitations") => {
            Ok(Some((list_invitations(state, ledger, ctx)?, true)))
        }
        (Patch, [i, id]) if i.eq_ignore_ascii_case("invitations") => {
            Ok(Some((respond_invitation(state, ledger, req, ctx, id)?, true)))
        }
        _ => Ok(None),
    }
}

fn get_campaign(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_slot_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let slot_id = check_hiring_uuid(raw_slot_id)?;
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |ws| {
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_owner(&post, &actor)?;
        expire_hiring_holds(ws, &post_id, now);
        let slot_belongs = ws.hiring_slots.get(&slot_id).is_some_and(|s| s.post_id == post_id);
        let Some(camp) = slot_belongs.then(|| ws.hiring_campaigns.get(&slot_id)).flatten() else {
            return Ok(Value::Null);
        };
        let invited_count = ws.hiring_invitations.values().filter(|i| i.slot_id == slot_id).count();
        Ok(json!({
            "slotId": slot_id,
            "round": camp.round,
            "state": camp.state,
            "nextDispatchAt": (camp.state == "active").then(|| format_iso8601_utc(camp.next_dispatch_at_ms)),
            "invitedCount": invited_count,
            "automaticDispatchEnabled": false,
        }))
    })?;
    Ok(HttpResponse::json(200, &out))
}

fn dispatch_campaign(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_slot_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "campaign", 20, now)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let slot_id = check_hiring_uuid(raw_slot_id)?;
    let mutation_id = parse_mutation_body(&req.body)?;

    let digest = canonical_digest(&json!({ "slotId": slot_id }));
    let action = format!("campaign:{slot_id}");
    let receipt_key = format!("{actor}:{action}:{mutation_id}");

    let out = run_ledger(state, ledger, false, |ws| {
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_owner(&post, &actor)?;
        if let Some(prev) = ws.hiring_receipts.get(&receipt_key) {
            if prev.request_digest != digest {
                return Err(ApiError::conflict("hiring_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요.", None));
            }
            return Ok(prev.result.clone());
        }
        require_hiring_open(&post, now)?;
        expire_hiring_holds(ws, &post_id, now);
        let slot = ws
            .hiring_slots
            .get(&slot_id)
            .filter(|s| s.post_id == post_id && matches!(s.state.as_str(), "open" | "matching"))
            .cloned()
            .ok_or_else(|| ApiError::conflict("hiring_campaign_slot_closed", "초대 가능한 모집 자리가 아니에요.", None))?;
        let camp = ws
            .hiring_campaigns
            .entry(slot_id.clone())
            .or_insert_with(|| HiringCampaignRecord {
                slot_id: slot_id.clone(), round: 0, state: "active".into(),
                next_dispatch_at_ms: now, created_at_ms: now,
            })
            .clone();
        if camp.state != "active" || camp.round >= 2 || camp.next_dispatch_at_ms > now {
            return Err(ApiError::conflict("hiring_campaign_not_ready", "다음 초대 시간이 아니거나 캠페인이 종료되었어요.", None));
        }
        let candidates = discover_candidates(
            state, ws, &actor, &slot.terms, slot.starts_at_ms, slot.due_at_ms,
            now, true, Some(&post_id), None, 30,
        )?;
        let post_slot_ids: HashSet<String> = ws
            .hiring_slots
            .values()
            .filter(|s| s.post_id == post_id)
            .map(|s| s.id.clone())
            .collect();
        let round_cap = CAMPAIGN_ROUNDS[camp.round as usize];
        let mut sent = 0usize;
        for cand in candidates {
            if sent >= round_cap {
                break;
            }
            if candidate_eligible(
                state, ws, &actor, &cand.user_id, &slot.terms, slot.starts_at_ms, slot.due_at_ms, now, true,
            )?
            .is_none()
            {
                continue;
            }
            let recruiter_daily = ws.hiring_invitations.values().filter(|i| i.recruiter_id == actor && i.created_at_ms.saturating_add(DAY_MS) > now).count();
            let post_total = ws.hiring_invitations.values().filter(|i| post_slot_ids.contains(&i.slot_id)).count();
            if recruiter_daily >= RECRUITER_DAILY_LIMIT || post_total >= POST_TOTAL_LIMIT {
                break;
            }
            let candidate_daily = ws.hiring_invitations.values().filter(|i| i.candidate_id == cand.user_id && i.created_at_ms.saturating_add(DAY_MS) > now).count();
            let dup = ws.hiring_invitations.values().any(|i| i.candidate_id == cand.user_id && post_slot_ids.contains(&i.slot_id));
            if candidate_daily >= CANDIDATE_DAILY_LIMIT || dup {
                continue;
            }
            require_current_open(&post, Some(slot.due_at_ms), now)?;
            let inv_id = random_uuid_v4();
            let inv_exp = cand.expires_at_ms.min(slot.due_at_ms).min(now.saturating_add(2 * 3_600_000));
            ws.hiring_invitations.insert(
                inv_id.clone(),
                HiringInvitationRecord {
                    id: inv_id, slot_id: slot_id.clone(), candidate_id: cand.user_id,
                    recruiter_id: actor.clone(), state: "unread".into(),
                    expires_at_ms: inv_exp, created_at_ms: now,
                },
            );
            sent += 1;
        }
        require_current_open(&post, Some(slot.due_at_ms), now)?;
        let next_round = camp.round + 1;
        let next_state = if next_round >= 2 { "completed" } else { "active" };
        if let Some(c) = ws.hiring_campaigns.get_mut(&slot_id) {
            c.round = next_round;
            c.state = next_state.into();
            c.next_dispatch_at_ms = now.saturating_add(SECOND_ROUND_DELAY_MS);
        }
        let result = json!({ "sent": sent, "round": next_round, "state": next_state, "automaticDispatchEnabled": false });
        ws.hiring_receipts.insert(
            receipt_key,
            HiringReceipt { actor_id: actor, action, mutation_id, request_digest: digest, result: result.clone() },
        );
        Ok(result)
    })?;
    Ok(HttpResponse::json(201, &out))
}

fn stop_campaign(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_slot_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "campaign", 40, now)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let slot_id = check_hiring_uuid(raw_slot_id)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &[])?;

    let out = run_ledger(state, ledger, false, |ws| {
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_owner(&post, &actor)?;
        if !ws.hiring_slots.get(&slot_id).is_some_and(|s| s.post_id == post_id) {
            return Err(ApiError::not_found("모집 자리를 찾을 수 없어요."));
        }
        if let Some(camp) = ws.hiring_campaigns.get_mut(&slot_id) {
            camp.state = "stopped".into();
        }
        for inv in ws.hiring_invitations.values_mut() {
            if inv.slot_id == slot_id && matches!(inv.state.as_str(), "unread" | "read" | "interested") {
                inv.state = "cancelled".into();
            }
        }
        invalidate_automation_for_campaign_stop(ws, &slot_id, now);
        Ok(crate::http_types::json_ok())
    })?;
    Ok(HttpResponse::json(201, &out))
}

fn list_invitations(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |ws| {
        let mut rows: Vec<(&HiringInvitationRecord, &str, &str, &str, bool, u64)> = Vec::new();
        for inv in ws.hiring_invitations.values() {
            if inv.candidate_id != actor {
                continue;
            }
            let Some(slot) = ws.hiring_slots.get(&inv.slot_id) else {
                continue;
            };
            let Some(post) = ws.collab_posts.get(&slot.post_id).filter(|p| p.deleted_at_ms.is_none()) else {
                continue;
            };
            let unavail = post.status != "open" || post.hidden
                || post.deadline_at_ms.is_some_and(|d| d <= now)
                || !matches!(slot.state.as_str(), "open" | "matching");
            rows.push((inv, slot.post_id.as_str(), post.title.as_str(), slot.terms.role.as_str(), unavail, slot.due_at_ms));
        }
        rows.sort_by(|a, b| b.0.created_at_ms.cmp(&a.0.created_at_ms).then_with(|| a.0.id.cmp(&b.0.id)));
        let profiles = state.domain_profiles(rows.iter().map(|r| r.0.recruiter_id.as_str()), false)?;
        let mut items = Vec::new();
        for (inv, post_id, title, role, unavail, due_at_ms) in rows {
            if !profiles.get(&inv.recruiter_id).is_some_and(|p| p.active)
                || is_blocked_between(state, ws, &actor, &inv.recruiter_id)?
            {
                continue;
            }
            let eff_state = if matches!(inv.state.as_str(), "unread" | "read" | "interested") {
                if unavail {
                    "cancelled"
                } else if inv.expires_at_ms <= now || due_at_ms <= now {
                    "expired"
                } else {
                    inv.state.as_str()
                }
            } else {
                inv.state.as_str()
            };
            items.push(json!({
                "id": inv.id, "slotId": inv.slot_id, "postId": post_id,
                "title": title, "role": role, "state": eff_state,
                "expiresAt": format_iso8601_utc(inv.expires_at_ms),
                "createdAt": format_iso8601_utc(inv.created_at_ms),
            }));
            if items.len() >= 100 {
                break;
            }
        }
        Ok(Value::Array(items))
    })?;
    Ok(HttpResponse::json(200, &out))
}

fn respond_invitation(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "invitation", 100, now)?;
    let inv_id = check_hiring_uuid(raw_id)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &["action"])?;
    let action = match obj.get("action").and_then(Value::as_str) {
        Some(a @ ("read" | "interested" | "declined" | "stop")) => a.to_string(),
        _ => return Err(bad_input()),
    };
    let out = run_ledger(state, ledger, false, |ws| {
        let inv = ws.hiring_invitations.get(&inv_id).filter(|i| i.candidate_id == actor).cloned()
            .ok_or_else(|| ApiError::not_found("내 초대를 찾을 수 없어요."))?;
        let slot = ws.hiring_slots.get(&inv.slot_id).cloned()
            .ok_or_else(|| ApiError::not_found("내 초대를 찾을 수 없어요."))?;
        let post = require_hiring_post(ws, &slot.post_id)?.clone();
        if action == "stop" {
            if let Some(avail) = ws.hiring_availabilities.get_mut(&actor) {
                avail.notification_opt_in = false;
                avail.revision = avail.revision.saturating_add(1);
            }
            for item in ws.hiring_invitations.values_mut() {
                if item.candidate_id == actor && matches!(item.state.as_str(), "unread" | "read" | "interested") {
                    item.state = "cancelled".into();
                }
            }
        } else {
            if inv.expires_at_ms <= now || !matches!(inv.state.as_str(), "unread" | "read" | "interested") {
                return Err(ApiError::conflict("hiring_invitation_closed", "만료되었거나 종료된 초대예요.", None));
            }
            if action != "declined" {
                require_hiring_open(&post, now)?;
                let eligible = matches!(slot.state.as_str(), "open" | "matching")
                    && candidate_eligible(
                        state, ws, &post.user_id, &actor, &slot.terms, slot.starts_at_ms, slot.due_at_ms, now, true,
                    )?
                    .is_some();
                if !eligible {
                    return Err(ApiError::forbidden("초대 동의 또는 현재 조건을 확인해 주세요."));
                }
            }
            let next_state = if action == "read" && inv.state == "interested" { "interested".to_string() } else { action };
            if let Some(item) = ws.hiring_invitations.get_mut(&inv_id) {
                item.state = next_state;
            }
        }
        Ok(json!({ "ok": true, "termsAccepted": false, "documentAccessGranted": false }))
    })?;
    Ok(HttpResponse::json(200, &out))
}
