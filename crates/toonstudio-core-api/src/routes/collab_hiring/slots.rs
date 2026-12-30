#![forbid(unsafe_code)]
//! 창작자 채용 모집 슬롯(4)·공개 포지션 목록(1) 5개 엔드포인트 구현.

use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::collab_validation::{check_write_gate, too_many};
use super::hiring_validation::{
    parse_single_query, validate_slot_terms, HIRING_FORMATS, HIRING_MODELS, HIRING_TOOLS,
    SLOT_COMPENSATION,
};
use super::lifecycle::{expire_hiring_holds, invalidate_automation_for_slot};
use super::model::{
    bad_input, check_hiring_uuid, check_revision, check_strict_keys, parse_json_obj,
    require_active_user, HiringWorkspace, DAY_MS, HIRING_ROLES,
};
use super::records::{CollabPostRecord, HiringSlotRecord};
use super::resumes::{require_hiring_open, require_hiring_owner, require_hiring_post};

fn slot_json(s: &HiringSlotRecord) -> Value {
    json!({
        "id": s.id,
        "postId": s.post_id,
        "revision": s.revision,
        "state": s.state,
        "terms": s.terms,
        "createdAt": format_iso8601_utc(s.created_at_ms),
    })
}

pub fn handle_slots(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [p, post_id, sl])
            if p.eq_ignore_ascii_case("posts") && sl.eq_ignore_ascii_case("slots") =>
        {
            Ok(Some((list_slots(state, ledger, ctx, post_id)?, true)))
        }
        (Post, [p, post_id, sl])
            if p.eq_ignore_ascii_case("posts") && sl.eq_ignore_ascii_case("slots") =>
        {
            Ok(Some((save_slot(state, ledger, req, ctx, post_id, None)?, true)))
        }
        (Patch, [p, post_id, sl, slot_id])
            if p.eq_ignore_ascii_case("posts") && sl.eq_ignore_ascii_case("slots") =>
        {
            Ok(Some((
                save_slot(state, ledger, req, ctx, post_id, Some(slot_id))?,
                true,
            )))
        }
        (Patch, [p, post_id, sl, slot_id, st])
            if p.eq_ignore_ascii_case("posts")
                && sl.eq_ignore_ascii_case("slots")
                && st.eq_ignore_ascii_case("state") =>
        {
            Ok(Some((
                set_slot_state(state, ledger, req, ctx, post_id, slot_id)?,
                true,
            )))
        }
        (Get | Head, [pos]) if pos.eq_ignore_ascii_case("positions") => {
            Ok(Some((list_public_positions(state, ledger, req)?, false)))
        }
        _ => Ok(None),
    }
}

fn list_slots(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
    raw_post_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, false, |ws| {
        let post = require_hiring_post(ws, &post_id)?.clone();
        expire_hiring_holds(ws, &post_id, now);
        if post.hidden && post.user_id != actor {
            require_hiring_open(&post, now)?;
        }
        let mut slots: Vec<&HiringSlotRecord> =
            ws.hiring_slots.values().filter(|s| s.post_id == post_id).collect();
        slots.sort_by(|a, b| a.created_at_ms.cmp(&b.created_at_ms).then_with(|| a.id.cmp(&b.id)));
        slots.truncate(30);
        Ok(Value::Array(slots.into_iter().map(slot_json).collect()))
    })?;
    Ok(HttpResponse::json(200, &out))
}

fn save_slot(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_slot_id: Option<&str>,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "slot", 40, now)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let existing_slot_id = raw_slot_id.map(check_hiring_uuid).transpose()?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &["terms", "expectedRevision", "expectedPostVersion"])?;
    let (terms, starts_at_ms, due_at_ms) = validate_slot_terms(obj.get("terms"))?;
    let expected_revision = check_revision(obj.get("expectedRevision"), 0)?;
    let expected_post_version = check_revision(obj.get("expectedPostVersion"), 1)?;
    let status = if existing_slot_id.is_some() { 200 } else { 201 };

    let out = run_ledger(state, ledger, false, |ws| {
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_owner(&post, &actor)?;
        require_hiring_open(&post, now)?;
        if post.version != expected_post_version {
            return Err(ApiError::conflict("hiring_post_version_conflict", "공고가 변경되었어요. 다시 불러와 주세요.", None));
        }
        if due_at_ms <= now || starts_at_ms > now.saturating_add(366 * DAY_MS) {
            return Err(ApiError::conflict("hiring_slot_schedule", "작업 시작·마감 일정을 확인해 주세요.", None));
        }
        let next_rev = expected_revision.saturating_add(1);
        let id = match existing_slot_id {
            Some(sid) => {
                let ok = ws.hiring_slots.get(&sid).is_some_and(|s| {
                    s.post_id == post_id
                        && s.revision == expected_revision
                        && matches!(s.state.as_str(), "open" | "paused" | "matching")
                });
                if !ok {
                    return Err(ApiError::conflict("hiring_slot_conflict", "모집 자리의 버전이나 상태가 변경되었어요.", None));
                }
                if let Some(slot) = ws.hiring_slots.get_mut(&sid) {
                    slot.terms = terms;
                    slot.starts_at_ms = starts_at_ms;
                    slot.due_at_ms = due_at_ms;
                    slot.revision = next_rev;
                    slot.updated_at_ms = now;
                }
                for offer in ws.hiring_offers.values_mut() {
                    if offer.slot_id == sid && offer.state == "pending" {
                        offer.state = "cancelled".into();
                    }
                }
                invalidate_automation_for_slot(ws, &sid, now);
                sid
            }
            None => {
                if expected_revision != 0 {
                    return Err(ApiError::conflict("hiring_slot_initial_revision", "새 모집 자리의 버전을 확인해 주세요.", None));
                }
                if ws.hiring_slots.values().filter(|s| s.post_id == post_id).count() >= 30 {
                    return Err(too_many("공고당 최대 30개 모집 자리를 만들 수 있어요."));
                }
                let sid = random_uuid_v4();
                ws.hiring_slots.insert(
                    sid.clone(),
                    HiringSlotRecord {
                        id: sid.clone(), post_id: post_id.clone(), revision: 1, state: "open".into(),
                        terms, starts_at_ms, due_at_ms, created_at_ms: now, updated_at_ms: now,
                    },
                );
                sid
            }
        };
        Ok(json!({ "id": id, "revision": next_rev }))
    })?;
    Ok(HttpResponse::json(status, &out))
}

fn set_slot_state(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_post_id: &str,
    raw_slot_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "slot", 40, now)?;
    let post_id = check_hiring_uuid(raw_post_id)?;
    let slot_id = check_hiring_uuid(raw_slot_id)?;
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &["state", "expectedRevision"])?;
    let next_state = match obj.get("state").and_then(Value::as_str) {
        Some(s @ ("open" | "paused" | "cancelled")) => s.to_string(),
        _ => return Err(bad_input()),
    };
    let expected_revision = check_revision(obj.get("expectedRevision"), 1)?;
    let out = run_ledger(state, ledger, false, |ws| {
        let post = require_hiring_post(ws, &post_id)?.clone();
        require_hiring_owner(&post, &actor)?;
        if next_state == "open" {
            require_hiring_open(&post, now)?;
        }
        let cur_state = ws
            .hiring_slots
            .get(&slot_id)
            .filter(|s| s.post_id == post_id && s.revision == expected_revision && s.state != "filled")
            .map(|s| s.state.clone())
            .ok_or_else(|| {
                ApiError::conflict("hiring_slot_conflict", "모집 자리의 버전이나 상태가 변경되었어요.", None)
            })?;
        if next_state == "open" && cur_state == "reserved" {
            return Err(ApiError::conflict("hiring_slot_reserved", "예약된 제안을 먼저 취소해 주세요.", None));
        }
        if let Some(slot) = ws.hiring_slots.get_mut(&slot_id) {
            slot.state = next_state.clone();
            slot.revision = slot.revision.saturating_add(1);
            slot.updated_at_ms = now;
        }
        if next_state != "open" {
            for c in ws.hiring_commitments.values_mut() {
                if c.slot_id == slot_id && c.state == "reserved" {
                    c.state = "cancelled".into();
                }
            }
            for o in ws.hiring_offers.values_mut() {
                if o.slot_id == slot_id && matches!(o.state.as_str(), "pending" | "accepted") {
                    o.state = "cancelled".into();
                }
            }
            if let Some(camp) = ws.hiring_campaigns.get_mut(&slot_id) {
                camp.state = "stopped".into();
            }
            for inv in ws.hiring_invitations.values_mut() {
                if inv.slot_id == slot_id && matches!(inv.state.as_str(), "unread" | "read" | "interested") {
                    inv.state = "cancelled".into();
                }
            }
        }
        invalidate_automation_for_slot(ws, &slot_id, now);
        expire_hiring_holds(ws, &post_id, now);
        Ok(crate::http_types::json_ok())
    })?;
    Ok(HttpResponse::json(200, &out))
}

fn opt_enum_query(req: &HttpRequest, key: &str, allowed: &[&str]) -> Result<Option<String>, ApiError> {
    match parse_single_query(req, key)? {
        None => Ok(None),
        Some(v) if allowed.contains(&v) => Ok(Some(v.to_string())),
        Some(_) => Err(bad_input()),
    }
}

fn list_public_positions(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
) -> Result<HttpResponse, ApiError> {
    const ALLOWED: &[&str] = &["postId", "after", "role", "tool", "format", "model", "compensation"];
    for (k, vals) in &req.query {
        if !ALLOWED.contains(&k.as_str()) || vals.len() > 1 {
            return Err(bad_input());
        }
    }
    let post_id = parse_single_query(req, "postId")?.map(check_hiring_uuid).transpose()?;
    let after = parse_single_query(req, "after")?.map(check_hiring_uuid).transpose()?;
    let role = opt_enum_query(req, "role", HIRING_ROLES)?;
    let tool = opt_enum_query(req, "tool", HIRING_TOOLS)?;
    let format = opt_enum_query(req, "format", HIRING_FORMATS)?;
    let model = opt_enum_query(req, "model", HIRING_MODELS)?;
    let compensation = opt_enum_query(req, "compensation", SLOT_COMPENSATION)?;
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |ws| {
        let mut candidates: Vec<(&HiringSlotRecord, &CollabPostRecord)> = Vec::new();
        for s in ws.hiring_slots.values() {
            let Some(p) = ws.collab_posts.get(&s.post_id) else {
                continue;
            };
            if p.status != "open" || p.hidden || p.deleted_at_ms.is_some()
                || p.deadline_at_ms.is_some_and(|d| d <= now) || s.due_at_ms <= now
            {
                continue;
            }
            let avail = matches!(s.state.as_str(), "open" | "matching")
                || (s.state == "reserved"
                    && !ws.hiring_commitments.values().any(|c| {
                        c.slot_id == s.id
                            && (c.state == "active" || (c.state == "reserved" && c.hold_expires_at_ms > now))
                    }));
            if !avail
                || post_id.as_deref().is_some_and(|pid| s.post_id != pid)
                || role.as_deref().is_some_and(|r| s.terms.role != r)
                || tool.as_deref().is_some_and(|t| !s.terms.tools.iter().any(|x| x == t))
                || format.as_deref().is_some_and(|f| !s.terms.formats.iter().any(|x| x == f))
                || model.as_deref().is_some_and(|m| s.terms.model != m)
                || compensation.as_deref().is_some_and(|c| s.terms.compensation != c)
                || after.as_deref().is_some_and(|a| s.id.as_str() <= a)
            {
                continue;
            }
            candidates.push((s, p));
        }
        candidates.sort_by(|a, b| a.0.id.as_bytes().cmp(b.0.id.as_bytes()));
        let profiles = state.domain_profiles(candidates.iter().map(|(_, p)| p.user_id.as_str()), false)?;
        let mut selected: Vec<(&HiringSlotRecord, &CollabPostRecord)> = Vec::new();
        for (s, p) in candidates {
            if !profiles.get(&p.user_id).is_some_and(|u| u.active) {
                continue;
            }
            selected.push((s, p));
            if selected.len() > 30 {
                break;
            }
        }
        let has_more = selected.len() > 30;
        selected.truncate(30);
        let next = if has_more { selected.last().map(|(s, _)| s.id.clone()) } else { None };
        let items: Vec<Value> = selected
            .into_iter()
            .map(|(s, p)| json!({ "id": s.id, "postId": s.post_id, "postTitle": p.title, "revision": s.revision, "terms": s.terms }))
            .collect();
        Ok(json!({ "items": items, "next": next }))
    })?;
    Ok(HttpResponse::json(200, &out))
}
