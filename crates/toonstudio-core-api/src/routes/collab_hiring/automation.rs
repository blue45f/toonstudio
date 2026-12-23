#![forbid(unsafe_code)]
//! 창작자 채용 캠페인 자동화(`/api/collaborations/hiring/posts/*/slots/*/campaign/automation*`) 3개 엔드포인트.

use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::collab_validation::check_write_gate;
use super::lifecycle::reconcile_campaign_jobs;
use super::model::{
    bad_input, canonical_digest, check_hiring_uuid, check_revision, check_strict_keys,
    parse_json_obj, require_active_user, HiringReceipt, HiringWorkspace,
};
use super::records::{HiringCampaignJobRecord, HiringCampaignRecord};
use super::resumes::{
    require_current_open, require_hiring_open, require_hiring_owner, require_hiring_post,
};

fn automation_flags() -> (bool, bool) {
    automation_flags_for(std::env::var("CREATOR_HIRING_AUTOMATION").ok().as_deref())
}

pub(super) fn automation_flags_for(mode: Option<&str>) -> (bool, bool) {
    match mode {
        Some("in-app-v1") => (true, true),
        None | Some("") | Some("off") => (false, true),
        Some(_) => (false, false),
    }
}

pub fn handle_automation(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [p, post_id, s, slot_id, c, a])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("campaign")
                && a.eq_ignore_ascii_case("automation") =>
        {
            Ok(Some((
                get_automation(state, ledger, ctx, post_id, slot_id, automation_flags())?,
                true,
            )))
        }
        (Post, [p, post_id, s, slot_id, c, a, act])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("campaign")
                && a.eq_ignore_ascii_case("automation")
                && act.eq_ignore_ascii_case("start") =>
        {
            Ok(Some((
                start_automation_with_flags(
                    state,
                    ledger,
                    req,
                    ctx,
                    post_id,
                    slot_id,
                    automation_flags(),
                )?,
                true,
            )))
        }
        (Post, [p, post_id, s, slot_id, c, a, act])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("campaign")
                && a.eq_ignore_ascii_case("automation")
                && act.eq_ignore_ascii_case("stop") =>
        {
            Ok(Some((
                stop_automation(state, ledger, req, ctx, post_id, slot_id)?,
                true,
            )))
        }
        _ => Ok(None),
    }
}

pub(super) fn get_automation(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_slot_id: &str,
    flags: (bool, bool),
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let slot_id = check_hiring_uuid(raw_slot_id)?;
    let (enabled, supported) = flags;
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |ws| {
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_owner(&post, &actor)?;
        reconcile_campaign_jobs(state, ws, &post_id, now)?;
        let job_json = ws
            .hiring_campaign_jobs
            .get(&slot_id)
            .filter(|j| j.post_id == post_id)
            .map(|j| {
                // claim_token은 절대 응답에 노출하지 않는다.
                json!({
                    "id": j.id,
                    "generation": j.generation,
                    "termsRevision": j.terms_revision,
                    "mode": j.requested_mode,
                    "status": j.status,
                    "attempts": j.attempts,
                    "nextExecutionAt": format_iso8601_utc(j.next_execution_at_ms),
                    "leaseUntil": j.lease_until_ms.map(format_iso8601_utc),
                    "terminalReason": j.terminal_reason,
                    "updatedAt": format_iso8601_utc(j.updated_at_ms),
                })
            });
        Ok(json!({
            "enabled": enabled && supported,
            "supported": supported,
            "job": job_json,
        }))
    })?;
    Ok(HttpResponse::json(200, &out))
}

pub(super) fn start_automation_with_flags(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_slot_id: &str,
    flags: (bool, bool),
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "auto-campaign", 20, now)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let slot_id = check_hiring_uuid(raw_slot_id)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(
        &obj,
        &["mutationId", "expectedRevision", "expectedPostVersion", "mode"],
    )?;
    let mutation_id = check_hiring_uuid(obj.get("mutationId").and_then(Value::as_str).unwrap_or(""))?;
    let expected_revision = check_revision(obj.get("expectedRevision"), 0)?;
    let expected_post_version = check_revision(obj.get("expectedPostVersion"), 0)?;
    if obj.get("mode").and_then(Value::as_str) != Some("automatic") {
        return Err(bad_input());
    }
    let (enabled, supported) = flags;
    if !enabled || !supported {
        return Err(ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "message": "자동 초대가 운영 설정에서 활성화되지 않았어요. 수동 초대를 이용해 주세요.",
            }),
        ));
    }

    let digest = canonical_digest(&json!({
        "mutationId": mutation_id,
        "expectedRevision": expected_revision,
        "expectedPostVersion": expected_post_version,
        "mode": "automatic",
    }));
    let action = format!("auto-start:{slot_id}");
    let receipt_key = format!("{actor}:{action}:{mutation_id}");

    let out = run_ledger(state, ledger, false, |ws| {
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_owner(&post, &actor)?;
        require_hiring_open(&post, now)?;
        if let Some(prev) = ws.hiring_receipts.get(&receipt_key) {
            if prev.request_digest != digest {
                return Err(ApiError::conflict("hiring_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요.", None));
            }
            return Ok(prev.result.clone());
        }
        let slot = ws
            .hiring_slots
            .get(&slot_id)
            .filter(|s| {
                s.post_id == post_id
                    && s.revision == expected_revision
                    && post.version == expected_post_version
                    && matches!(s.state.as_str(), "open" | "matching")
            })
            .cloned()
            .ok_or_else(|| {
                ApiError::conflict(
                    "hiring_auto_terms_changed",
                    "모집 조건이 변경되었어요. 새 조건을 확인하고 다시 동의해 주세요.",
                    None,
                )
            })?;
        require_current_open(&post, Some(slot.due_at_ms), now)?;
        let camp = ws
            .hiring_campaigns
            .entry(slot_id.clone())
            .or_insert_with(|| HiringCampaignRecord {
                slot_id: slot_id.clone(), round: 0, state: "active".into(),
                next_dispatch_at_ms: now, created_at_ms: now,
            })
            .clone();
        if camp.round >= 2 {
            return Err(ApiError::conflict("hiring_auto_completed", "두 차례 초대를 모두 실행했어요.", None));
        }
        let existing_job = ws.hiring_campaign_jobs.get(&slot_id).cloned();
        if existing_job.as_ref().is_some_and(|j| matches!(j.status.as_str(), "queued" | "processing")) {
            return Err(ApiError::conflict("hiring_auto_running", "자동 초대가 이미 진행 중이에요.", None));
        }
        if let Some(c) = ws.hiring_campaigns.get_mut(&slot_id) {
            c.state = "active".into();
        }
        let (job_id, generation) = match existing_job {
            Some(old) => (old.id, old.generation.saturating_add(1)),
            None => (random_uuid_v4(), 1),
        };
        ws.hiring_campaign_jobs.insert(
            slot_id.clone(),
            HiringCampaignJobRecord {
                id: job_id.clone(), slot_id, post_id, recruiter_id: actor.clone(),
                requested_mode: "automatic".into(), generation, terms_revision: slot.revision,
                post_version: post.version, next_round: camp.round, status: "queued".into(),
                next_execution_at_ms: camp.next_dispatch_at_ms, attempts: 0,
                lease_until_ms: None, claim_token: None, terminal_reason: None, updated_at_ms: now,
            },
        );
        let result = json!({ "id": job_id });
        ws.hiring_receipts.insert(
            receipt_key,
            HiringReceipt { actor_id: actor, action, mutation_id, request_digest: digest, result: result.clone() },
        );
        Ok(result)
    })?;
    Ok(HttpResponse::json(201, &out))
}

fn stop_automation(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_slot_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "auto-campaign", 20, now)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let slot_id = check_hiring_uuid(raw_slot_id)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &[])?;

    let out = run_ledger(state, ledger, false, |ws| {
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_owner(&post, &actor)?;
        if let Some(job) = ws.hiring_campaign_jobs.get_mut(&slot_id) {
            if job.post_id == post_id
                && matches!(job.status.as_str(), "queued" | "processing" | "failed")
            {
                job.status = "stopped".into();
                job.terminal_reason = Some("recruiter-stopped".into());
                job.claim_token = None;
                job.lease_until_ms = None;
                job.updated_at_ms = now;
            }
        }
        if ws.hiring_slots.get(&slot_id).is_some_and(|s| s.post_id == post_id) {
            if let Some(camp) = ws.hiring_campaigns.get_mut(&slot_id) {
                camp.state = "stopped".into();
            }
            for inv in ws.hiring_invitations.values_mut() {
                if inv.slot_id == slot_id && matches!(inv.state.as_str(), "unread" | "read" | "interested") {
                    inv.state = "cancelled".into();
                }
            }
        }
        Ok(json!({ "ok": true }))
    })?;
    Ok(HttpResponse::json(201, &out))
}
