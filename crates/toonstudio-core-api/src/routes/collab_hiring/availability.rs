#![forbid(unsafe_code)]
//! 창작자 채용 가용성(2)·후보 탐색(1) 엔드포인트 및 후보 적합성·동시 작업 여력 계산 모듈.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::collab_validation::check_write_gate;
use super::hiring_validation::{
    check_unique_enum, matching_facts, parse_single_query, parse_strict_instant_ms, peak_overlap,
    read_candidate_cursor, write_candidate_cursor, CandidateCursorScope, HIRING_FORMATS,
    HIRING_RATE_UNITS, HIRING_TOOLS,
};
use super::lifecycle::expire_hiring_holds;
use super::model::{
    bad_input, check_hiring_uuid, check_revision, check_strict_keys, display_name_of,
    is_blocked_between, parse_json_obj, parse_positive_query_u32, require_active_user,
    HiringWorkspace, DAY_MS, HIRING_ROLES,
};
use super::records::{is_post_unavailable, HiringAvailabilityRecord, HiringSlotTerms};
use super::resumes::{
    require_current_open, require_hiring_open, require_hiring_owner, require_hiring_post,
};

pub struct CandidateMatch {
    pub user_id: String,
    pub display_name: String,
    pub roles: Vec<String>,
    pub tools: Vec<String>,
    pub formats: Vec<String>,
    pub starts_at_ms: u64,
    pub ends_at_ms: u64,
    pub confirmed_at_ms: u64,
    pub expires_at_ms: u64,
    pub capacity: u32,
    pub min_rate: u64,
    pub rate_unit: String,
    pub reasons: Vec<String>,
}

impl CandidateMatch {
    pub fn to_json(&self) -> Value {
        json!({
            "userId": self.user_id,
            "displayName": self.display_name,
            "roles": self.roles,
            "tools": self.tools,
            "formats": self.formats,
            "startsAt": format_iso8601_utc(self.starts_at_ms),
            "endsAt": format_iso8601_utc(self.ends_at_ms),
            "confirmedAt": format_iso8601_utc(self.confirmed_at_ms),
            "expiresAt": format_iso8601_utc(self.expires_at_ms),
            "capacity": self.capacity,
            "minRate": self.min_rate,
            "rateUnit": self.rate_unit,
            "reasons": self.reasons,
        })
    }
}

pub fn candidate_peak_overlap(
    ws: &HiringWorkspace,
    candidate_id: &str,
    window: Option<(u64, u64)>,
    now_ms: u64,
) -> u32 {
    let mut intervals: Vec<(u64, u64)> = Vec::new();
    for c in ws.hiring_commitments.values() {
        if c.candidate_id != candidate_id || c.ends_at_ms <= now_ms {
            continue;
        }
        let counts = if c.state == "active" {
            true
        } else if c.state == "reserved" && c.hold_expires_at_ms > now_ms {
            ws.hiring_slots.get(&c.slot_id).is_some_and(|s| {
                ws.collab_posts
                    .get(&s.post_id)
                    .is_some_and(|p| !is_post_unavailable(p, now_ms))
            })
        } else {
            false
        };
        if counts {
            intervals.push((c.starts_at_ms, c.ends_at_ms));
        }
    }
    peak_overlap(&intervals, window)
}

#[allow(clippy::too_many_arguments)]
pub fn candidate_eligible(
    state: &CoreState,
    ws: &HiringWorkspace,
    recruiter: &str,
    candidate: &str,
    terms: &HiringSlotTerms,
    starts_at_ms: u64,
    due_at_ms: u64,
    now_ms: u64,
    notification: bool,
) -> Result<Option<CandidateMatch>, ApiError> {
    if candidate == recruiter {
        return Ok(None);
    }
    let Some(avail) = ws.hiring_availabilities.get(candidate) else {
        return Ok(None);
    };
    let profiles = state.domain_profiles([candidate, recruiter], false)?;
    if !profiles.get(candidate).is_some_and(|p| p.active)
        || !profiles.get(recruiter).is_some_and(|p| p.active)
    {
        return Ok(None);
    }
    if is_blocked_between(state, ws, candidate, recruiter)? {
        return Ok(None);
    }
    let Some(mut facts) =
        matching_facts(avail, terms, starts_at_ms, due_at_ms, now_ms, notification)
    else {
        return Ok(None);
    };
    let cap = ws.hiring_capacities.get(candidate).copied().unwrap_or(1);
    let remaining = cap.saturating_sub(candidate_peak_overlap(
        ws,
        candidate,
        Some((starts_at_ms, due_at_ms)),
        now_ms,
    ));
    if remaining == 0 {
        return Ok(None);
    }
    facts.push(format!("해당 기간 동시 작업 여력 {remaining}건"));
    Ok(Some(CandidateMatch {
        user_id: avail.user_id.clone(),
        display_name: display_name_of(&profiles, candidate),
        roles: avail.roles.clone(),
        tools: avail.tools.clone(),
        formats: avail.formats.clone(),
        starts_at_ms: avail.starts_at_ms,
        ends_at_ms: avail.ends_at_ms,
        confirmed_at_ms: avail.confirmed_at_ms,
        expires_at_ms: avail.expires_at_ms,
        capacity: remaining,
        min_rate: avail.min_rate,
        rate_unit: avail.rate_unit.clone(),
        reasons: facts,
    }))
}

#[allow(clippy::too_many_arguments)]
pub fn discover_candidates(
    state: &CoreState,
    ws: &HiringWorkspace,
    recruiter: &str,
    terms: &HiringSlotTerms,
    starts_at_ms: u64,
    due_at_ms: u64,
    now_ms: u64,
    notification: bool,
    campaign_post_id: Option<&str>,
    after: Option<&str>,
    take: usize,
) -> Result<Vec<CandidateMatch>, ApiError> {
    if due_at_ms <= now_ms {
        return Ok(Vec::new());
    }
    let mut prefiltered: Vec<(&HiringAvailabilityRecord, Vec<String>)> = ws
        .hiring_availabilities
        .values()
        .filter(|a| {
            a.user_id != recruiter && after.is_none_or(|cur| a.user_id.as_bytes() > cur.as_bytes())
        })
        .filter_map(|a| {
            matching_facts(a, terms, starts_at_ms, due_at_ms, now_ms, notification)
                .map(|facts| (a, facts))
        })
        .collect();
    prefiltered.sort_by(|a, b| a.0.user_id.as_bytes().cmp(b.0.user_id.as_bytes()));

    let mut id_list: Vec<&str> = Vec::with_capacity(prefiltered.len() + 1);
    id_list.push(recruiter);
    id_list.extend(prefiltered.iter().map(|(a, _)| a.user_id.as_str()));
    let profiles = state.domain_profiles(id_list, false)?;
    if !profiles.get(recruiter).is_some_and(|p| p.active) {
        return Ok(Vec::new());
    }
    let post_slot_ids: HashSet<&str> = campaign_post_id
        .map(|pid| {
            ws.hiring_slots
                .values()
                .filter(|s| s.post_id == pid)
                .map(|s| s.id.as_str())
                .collect()
        })
        .unwrap_or_default();

    let mut results = Vec::new();
    for (avail, mut facts) in prefiltered {
        if !profiles.get(&avail.user_id).is_some_and(|p| p.active)
            || is_blocked_between(state, ws, &avail.user_id, recruiter)?
        {
            continue;
        }
        if let Some(pid) = campaign_post_id {
            let invited = ws.hiring_invitations.values().any(|i| {
                i.candidate_id == avail.user_id && post_slot_ids.contains(i.slot_id.as_str())
            });
            let daily = ws
                .hiring_invitations
                .values()
                .filter(|i| {
                    i.candidate_id == avail.user_id
                        && i.created_at_ms.saturating_add(DAY_MS) > now_ms
                })
                .count();
            let withdrawn = ws.collab_applications.values().any(|a| {
                a.post_id == pid && a.user_id == avail.user_id && a.status == "withdrawn"
            });
            if invited || daily >= 5 || withdrawn {
                continue;
            }
        }
        let cap = ws.hiring_capacities.get(&avail.user_id).copied().unwrap_or(1);
        let remaining = cap.saturating_sub(candidate_peak_overlap(
            ws,
            &avail.user_id,
            Some((starts_at_ms, due_at_ms)),
            now_ms,
        ));
        if remaining == 0 {
            continue;
        }
        facts.push(format!("해당 기간 동시 작업 여력 {remaining}건"));
        results.push(CandidateMatch {
            user_id: avail.user_id.clone(),
            display_name: display_name_of(&profiles, &avail.user_id),
            roles: avail.roles.clone(),
            tools: avail.tools.clone(),
            formats: avail.formats.clone(),
            starts_at_ms: avail.starts_at_ms,
            ends_at_ms: avail.ends_at_ms,
            confirmed_at_ms: avail.confirmed_at_ms,
            expires_at_ms: avail.expires_at_ms,
            capacity: remaining,
            min_rate: avail.min_rate,
            rate_unit: avail.rate_unit.clone(),
            reasons: facts,
        });
        if results.len() >= take {
            break;
        }
    }
    Ok(results)
}

pub fn handle_availability(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [a, m])
            if a.eq_ignore_ascii_case("availability") && m.eq_ignore_ascii_case("me") =>
        {
            Ok(Some((get_availability(state, ledger, ctx)?, true)))
        }
        (Put, [a, m])
            if a.eq_ignore_ascii_case("availability") && m.eq_ignore_ascii_case("me") =>
        {
            Ok(Some((put_availability(state, ledger, req, ctx)?, true)))
        }
        (Get | Head, [p, post_id, s, slot_id, c])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("candidates") =>
        {
            Ok(Some((
                get_candidates(state, ledger, req, ctx, post_id, slot_id)?,
                true,
            )))
        }
        _ => Ok(None),
    }
}

fn get_availability(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |ws| {
        let Some(a) = ws.hiring_availabilities.get(&actor) else {
            return Ok(Value::Null);
        };
        let capacity = ws.hiring_capacities.get(&actor).copied().unwrap_or(1);
        Ok(json!({
            "userId": a.user_id,
            "startsAt": format_iso8601_utc(a.starts_at_ms),
            "endsAt": format_iso8601_utc(a.ends_at_ms),
            "confirmedAt": format_iso8601_utc(a.confirmed_at_ms),
            "expiresAt": format_iso8601_utc(a.expires_at_ms),
            "roles": a.roles, "tools": a.tools, "formats": a.formats,
            "capacity": capacity, "minRate": a.min_rate, "rateUnit": a.rate_unit,
            "discoverable": a.discoverable, "notificationOptIn": a.notification_opt_in,
            "revision": a.revision, "expectedRevision": a.revision,
            "valid": a.expires_at_ms > now && a.starts_at_ms <= now,
        }))
    })?;
    Ok(HttpResponse::json(200, &out))
}

fn put_availability(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "availability", 30, now)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(
        &obj,
        &[
            "startsAt", "endsAt", "roles", "tools", "formats", "capacity", "minRate", "rateUnit",
            "discoverable", "notificationOptIn", "expectedRevision",
        ],
    )?;
    let starts_at_ms = parse_strict_instant_ms(obj.get("startsAt").and_then(Value::as_str).unwrap_or(""))?;
    let ends_at_ms = parse_strict_instant_ms(obj.get("endsAt").and_then(Value::as_str).unwrap_or(""))?;
    if starts_at_ms >= ends_at_ms {
        return Err(bad_input());
    }
    let roles = check_unique_enum(obj.get("roles"), HIRING_ROLES, 1, 6)?;
    let tools = check_unique_enum(obj.get("tools"), HIRING_TOOLS, 0, 12)?;
    let formats = check_unique_enum(obj.get("formats"), HIRING_FORMATS, 0, 12)?;
    let capacity = obj.get("capacity").and_then(Value::as_u64).filter(|&n| (1..=24).contains(&n)).ok_or_else(bad_input)? as u32;
    let min_rate = obj.get("minRate").and_then(Value::as_u64).filter(|&n| n <= 1_000_000_000).ok_or_else(bad_input)?;
    let rate_unit = obj.get("rateUnit").and_then(Value::as_str).filter(|s| HIRING_RATE_UNITS.contains(s)).ok_or_else(bad_input)?.to_string();
    let discoverable = obj.get("discoverable").and_then(Value::as_bool).ok_or_else(bad_input)?;
    let notification_opt_in = obj.get("notificationOptIn").and_then(Value::as_bool).ok_or_else(bad_input)?;
    let expected_revision = check_revision(obj.get("expectedRevision"), 0)?;

    let out = run_ledger(state, ledger, false, |ws| {
        if starts_at_ms > now
            || starts_at_ms.saturating_add(DAY_MS) < now
            || ends_at_ms <= now
            || ends_at_ms > now.saturating_add(31 * DAY_MS)
        {
            return Err(ApiError::conflict(
                "hiring_availability_window",
                "현재 가능한 시작 시각과 31일 이내 작업 가능 기간을 확인해 주세요.",
                None,
            ));
        }
        if ws.hiring_availabilities.get(&actor).map_or(0, |a| a.revision) != expected_revision {
            return Err(ApiError::conflict("hiring_availability_conflict", "작업 가능 정보가 변경되었어요. 다시 불러와 주세요.", None));
        }
        if capacity < candidate_peak_overlap(ws, &actor, None, now) {
            return Err(ApiError::conflict("hiring_capacity_in_use", "이미 예약된 동시 작업 수보다 낮출 수 없어요. 예약을 먼저 취소해 주세요.", None));
        }
        let expires_at_ms = now.saturating_add(2 * 3_600_000).min(ends_at_ms);
        let next_rev = expected_revision.saturating_add(1);
        ws.hiring_capacities.insert(actor.clone(), capacity);
        ws.hiring_availabilities.insert(
            actor.clone(),
            HiringAvailabilityRecord {
                user_id: actor.clone(), starts_at_ms, ends_at_ms, confirmed_at_ms: now, expires_at_ms,
                roles, tools, formats, min_rate, rate_unit, discoverable, notification_opt_in, revision: next_rev,
            },
        );
        if !notification_opt_in || !discoverable {
            for inv in ws.hiring_invitations.values_mut() {
                if inv.candidate_id == actor && matches!(inv.state.as_str(), "unread" | "read" | "interested") {
                    inv.state = "cancelled".into();
                }
            }
        }
        Ok(json!({
            "revision": next_rev,
            "confirmedAt": format_iso8601_utc(now),
            "expiresAt": format_iso8601_utc(expires_at_ms),
        }))
    })?;
    Ok(HttpResponse::json(200, &out))
}

fn get_candidates(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_slot_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let slot_id = check_hiring_uuid(raw_slot_id)?;
    for (k, vals) in &req.query {
        if !matches!(k.as_str(), "after" | "expectedRevision") || vals.len() > 1 {
            return Err(bad_input());
        }
    }
    let raw_after = parse_single_query(req, "after")?.map(str::to_string);
    if let Some(ref raw) = raw_after {
        if raw.is_empty()
            || raw.len() > 2048
            || !raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return Err(bad_input());
        }
    }
    let expected_revision = match parse_single_query(req, "expectedRevision")? {
        None => None,
        Some(raw) => Some(parse_positive_query_u32(Some(raw))?),
    };
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |ws| {
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_owner(&post, &actor)?;
        require_hiring_open(&post, now)?;
        expire_hiring_holds(ws, &post_id, now);
        let slot = ws
            .hiring_slots
            .get(&slot_id)
            .filter(|s| s.post_id == post_id && matches!(s.state.as_str(), "open" | "matching"))
            .cloned()
            .ok_or_else(|| ApiError::not_found("탐색 가능한 모집 자리가 없어요."))?;
        if expected_revision.is_some_and(|rev| slot.revision != rev) {
            return Err(ApiError::conflict(
                "hiring_slot_revision_mismatch",
                "모집 조건이 변경되었어요. 조건을 새로 불러온 뒤 다시 조회해 주세요.",
                None,
            ));
        }
        let scope = CandidateCursorScope {
            post_id: &post_id, slot_id: &slot_id, terms_revision: slot.revision, post_version: post.version,
        };
        let after = read_candidate_cursor(raw_after.as_deref(), &scope)?;
        let found = discover_candidates(
            state, ws, &actor, &slot.terms, slot.starts_at_ms, slot.due_at_ms,
            now, false, None, after.as_deref(), 31,
        )?;
        require_current_open(&post, Some(slot.due_at_ms), now)?;
        let has_more = found.len() > 30;
        let page_items = &found[..found.len().min(30)];
        let next = if has_more {
            page_items.last().map(|c| write_candidate_cursor(&c.user_id, &scope))
        } else {
            None
        };
        Ok(json!({
            "items": page_items.iter().map(CandidateMatch::to_json).collect::<Vec<_>>(),
            "ordering": "account-id", "limit": 30, "termsRevision": slot.revision,
            "observedAt": format_iso8601_utc(now), "next": next,
        }))
    })?;
    Ok(HttpResponse::json(200, &out))
}
