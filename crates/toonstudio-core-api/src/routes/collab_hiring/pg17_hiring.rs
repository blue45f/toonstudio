#![forbid(unsafe_code)]
//! `collaboration` 채용 하위 도메인(이력서 7 · 슬롯/포지션 5 · 가용성/제안 7 · 캠페인/초대 5 · 자동화 3 = 27개) PG 17 직접 R/W 라우트 어댑터.
//! - 모든 인증 경로는 JSON 본문 파싱 전에 세션(`require_pg17_actor`)을 먼저 검사한다.
//! - 공개 `GET /hiring/positions`만 `no-store, max-age=0`, 인증 응답 및 모든 오류는 `private, no-store, max-age=0`.
//! - `automation/start`는 `CREATOR_HIRING_AUTOMATION != "in-app-v1"`일 때 DB 진입 전 `503`으로 fail-closed 한다(`GET`/`stop`은 계속 호출 가능).
//! - `claim_token`·DSN·SQLSTATE는 절대 응답에 노출하지 않는다.

use serde_json::{json, Map, Value};

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::collab_hiring::{
    campaigns as pg_camp, resumes as pg_resumes, slots_offers as pg_so,
};
use crate::pg_rw::PgRwError;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::confirmation_rules::check_allowed_query_keys;
use super::hiring_validation::{parse_mutation_body, parse_single_query};
use super::model::{
    bad_input, check_hiring_uuid, check_revision, check_strict_keys, parse_json_obj,
    parse_positive_query_u32,
};
use super::{map_pg_rw_err, require_pg17_actor, require_pg17_pool, with_private_no_store_err};

const COLLAB_CAP: &str = "collaboration";
const AUTOMATION_DISABLED_MSG: &str =
    "자동 초대가 운영 설정에서 활성화되지 않았어요. 수동 초대를 이용해 주세요.";

fn map_hiring_err(err: PgRwError) -> ApiError {
    map_pg_rw_err(err, COLLAB_CAP)
}

fn map_automation_err(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unavailable(ref msg) if msg == AUTOMATION_DISABLED_MSG => {
            with_private_no_store_err(ApiError::new(
                503,
                json!({
                    "statusCode": 503,
                    "error": "Service Unavailable",
                    "message": AUTOMATION_DISABLED_MSG,
                }),
            ))
        }
        other => map_pg_rw_err(other, COLLAB_CAP),
    }
}

fn req_str(obj: &Map<String, Value>, key: &str) -> Result<String, ApiError> {
    obj.get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(bad_input)
}

fn parse_string_array(obj: &Map<String, Value>, key: &str) -> Result<Vec<String>, ApiError> {
    let arr = obj.get(key).and_then(Value::as_array).ok_or_else(bad_input)?;
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        out.push(item.as_str().ok_or_else(bad_input)?.to_string());
    }
    Ok(out)
}

fn parse_save_resume_input(req: &HttpRequest) -> Result<pg_resumes::SaveResumeInput, ApiError> {
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &["title", "content", "expectedRevision"])?;
    Ok(pg_resumes::SaveResumeInput {
        title: req_str(&obj, "title")?,
        content: obj.get("content").cloned().ok_or_else(bad_input)?,
        expected_revision: check_revision(obj.get("expectedRevision"), 0)? as i32,
        mutation_id: None,
    })
}

fn parse_slot_input(req: &HttpRequest) -> Result<pg_so::SlotInput, ApiError> {
    let obj = parse_json_obj(&req.body)?;
    check_strict_keys(&obj, &["terms", "expectedRevision", "expectedPostVersion"])?;
    Ok(pg_so::SlotInput {
        terms: obj.get("terms").cloned().ok_or_else(bad_input)?,
        expected_revision: check_revision(obj.get("expectedRevision"), 0)? as i32,
        expected_post_version: check_revision(obj.get("expectedPostVersion"), 1)? as i32,
    })
}

fn opt_query_string(req: &HttpRequest, key: &str) -> Result<Option<String>, ApiError> {
    Ok(parse_single_query(req, key)?.map(str::to_string))
}

pub(super) fn handle_hiring(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    if let Some(res) = handle_resumes(state, req, ctx, segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = handle_slots_positions(state, req, ctx, segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = handle_availability_offers(state, req, ctx, segs)? {
        return Ok(Some(res));
    }
    if let Some(res) = handle_campaigns_invitations(state, req, ctx, segs)? {
        return Ok(Some(res));
    }
    handle_automation(state, req, ctx, segs)
}

fn handle_resumes(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [s]) if s.eq_ignore_ascii_case("resumes") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let out = pg_resumes::list_resumes(pool, actor).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [s]) if s.eq_ignore_ascii_case("resumes") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let input = parse_save_resume_input(req)?;
            let out = pg_resumes::create_resume(pool, actor, input).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [s, id, v])
            if s.eq_ignore_ascii_case("resumes") && v.eq_ignore_ascii_case("versions") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let resume_id = check_hiring_uuid(id)?;
            let out = pg_resumes::list_resume_versions(pool, actor, &resume_id)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Patch, [s, id]) if s.eq_ignore_ascii_case("resumes") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let resume_id = check_hiring_uuid(id)?;
            let input = parse_save_resume_input(req)?;
            let out = pg_resumes::update_resume(pool, actor, &resume_id, input)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Delete, [s, id]) if s.eq_ignore_ascii_case("resumes") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let resume_id = check_hiring_uuid(id)?;
            let expected = parse_positive_query_u32(parse_single_query(req, "revision")?)? as i32;
            let out = pg_resumes::delete_resume(pool, actor, &resume_id, expected)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [p, post_id, sub])
            if p.eq_ignore_ascii_case("posts") && sub.eq_ignore_ascii_case("submit") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(
                &obj,
                &[
                    "resumeVersionId",
                    "portfolioIndexes",
                    "message",
                    "contact",
                    "consentRevision",
                    "expectedPostVersion",
                    "mutationId",
                ],
            )?;
            let raw_idx = obj
                .get("portfolioIndexes")
                .and_then(Value::as_array)
                .filter(|a| a.len() <= 12)
                .ok_or_else(bad_input)?;
            let mut portfolio_indexes = Vec::with_capacity(raw_idx.len());
            for item in raw_idx {
                let n = item.as_u64().filter(|&x| x <= 11).ok_or_else(bad_input)? as usize;
                portfolio_indexes.push(n);
            }
            let input = pg_resumes::SubmitResumeInput {
                resume_version_id: check_hiring_uuid(&req_str(&obj, "resumeVersionId")?)?,
                portfolio_indexes,
                message: req_str(&obj, "message")?,
                contact: req_str(&obj, "contact")?,
                consent_revision: req_str(&obj, "consentRevision")?,
                expected_post_version: check_revision(obj.get("expectedPostVersion"), 1)? as i32,
                mutation_id: check_hiring_uuid(&req_str(&obj, "mutationId")?)?,
            };
            let out = pg_resumes::submit_resume(pool, actor, &post_id, input)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [p, post_id, a, app_id, snap])
            if p.eq_ignore_ascii_case("posts")
                && a.eq_ignore_ascii_case("applications")
                && snap.eq_ignore_ascii_case("snapshots") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let application_id = check_hiring_uuid(app_id)?;
            let out =
                pg_resumes::list_application_snapshots(pool, actor, &post_id, &application_id)
                    .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        _ => Ok(None),
    }
}

fn handle_slots_positions(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [p, post_id, sl])
            if p.eq_ignore_ascii_case("posts") && sl.eq_ignore_ascii_case("slots") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let out = pg_so::list_slots(pool, actor, &post_id).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [p, post_id, sl])
            if p.eq_ignore_ascii_case("posts") && sl.eq_ignore_ascii_case("slots") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let input = parse_slot_input(req)?;
            let out = pg_so::create_slot(pool, actor, &post_id, input).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Patch, [p, post_id, sl, slot_id])
            if p.eq_ignore_ascii_case("posts") && sl.eq_ignore_ascii_case("slots") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let slot_id = check_hiring_uuid(slot_id)?;
            let input = parse_slot_input(req)?;
            let out = pg_so::update_slot(pool, actor, &post_id, &slot_id, input)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Patch, [p, post_id, sl, slot_id, st])
            if p.eq_ignore_ascii_case("posts")
                && sl.eq_ignore_ascii_case("slots")
                && st.eq_ignore_ascii_case("state") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let slot_id = check_hiring_uuid(slot_id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["state", "expectedRevision"])?;
            let state_val = req_str(&obj, "state")?;
            let expected = check_revision(obj.get("expectedRevision"), 1)? as i32;
            let out = pg_so::set_slot_state(pool, actor, &post_id, &slot_id, &state_val, expected)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Get | Head, [pos]) if pos.eq_ignore_ascii_case("positions") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            check_allowed_query_keys(
                req,
                &["postId", "after", "role", "tool", "format", "model", "compensation"],
            )?;
            let query = pg_so::PositionQuery {
                post_id: opt_query_string(req, "postId")?,
                after: opt_query_string(req, "after")?,
                role: opt_query_string(req, "role")?,
                tool: opt_query_string(req, "tool")?,
                format: opt_query_string(req, "format")?,
                model: opt_query_string(req, "model")?,
                compensation: opt_query_string(req, "compensation")?,
            };
            let out = pg_so::list_public_positions(pool, query).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), false)))
        }
        _ => Ok(None),
    }
}

fn handle_availability_offers(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [a, m])
            if a.eq_ignore_ascii_case("availability") && m.eq_ignore_ascii_case("me") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let out = pg_so::get_my_availability(pool, actor).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Put, [a, m])
            if a.eq_ignore_ascii_case("availability") && m.eq_ignore_ascii_case("me") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(
                &obj,
                &[
                    "startsAt",
                    "endsAt",
                    "roles",
                    "tools",
                    "formats",
                    "capacity",
                    "minRate",
                    "rateUnit",
                    "discoverable",
                    "notificationOptIn",
                    "expectedRevision",
                ],
            )?;
            let input = pg_so::AvailabilityInput {
                starts_at: req_str(&obj, "startsAt")?,
                ends_at: req_str(&obj, "endsAt")?,
                roles: parse_string_array(&obj, "roles")?,
                tools: parse_string_array(&obj, "tools")?,
                formats: parse_string_array(&obj, "formats")?,
                capacity: obj
                    .get("capacity")
                    .and_then(Value::as_u64)
                    .filter(|&n| (1..=24).contains(&n))
                    .ok_or_else(bad_input)? as i32,
                min_rate: obj
                    .get("minRate")
                    .and_then(Value::as_u64)
                    .filter(|&n| n <= 1_000_000_000)
                    .ok_or_else(bad_input)? as i64,
                rate_unit: req_str(&obj, "rateUnit")?,
                discoverable: obj
                    .get("discoverable")
                    .and_then(Value::as_bool)
                    .ok_or_else(bad_input)?,
                notification_opt_in: obj
                    .get("notificationOptIn")
                    .and_then(Value::as_bool)
                    .ok_or_else(bad_input)?,
                expected_revision: check_revision(obj.get("expectedRevision"), 0)? as i32,
            };
            let out = pg_so::save_my_availability(pool, actor, input).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Get | Head, [p, post_id, s, slot_id, c])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("candidates") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let slot_id = check_hiring_uuid(slot_id)?;
            check_allowed_query_keys(req, &["after", "expectedRevision"])?;
            let after = opt_query_string(req, "after")?;
            let expected_revision = match parse_single_query(req, "expectedRevision")? {
                None => None,
                Some(raw) => Some(parse_positive_query_u32(Some(raw))? as i32),
            };
            let query = pg_so::CandidateQuery {
                after,
                expected_revision,
            };
            let out = pg_so::discover_slot_candidates(pool, actor, &post_id, &slot_id, query)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [p, post_id, s, slot_id, o])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && o.eq_ignore_ascii_case("offers") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let slot_id = check_hiring_uuid(slot_id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(
                &obj,
                &["candidateId", "expectedRevision", "expiresAt", "mutationId"],
            )?;
            let input = pg_so::OfferSendInput {
                candidate_id: req_str(&obj, "candidateId")?,
                expected_revision: check_revision(obj.get("expectedRevision"), 1)? as i32,
                expires_at: req_str(&obj, "expiresAt")?,
                mutation_id: check_hiring_uuid(&req_str(&obj, "mutationId")?)?,
            };
            let out = pg_so::send_offer(pool, actor, &post_id, &slot_id, input)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [o]) if o.eq_ignore_ascii_case("offers") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let out = pg_so::list_offers(pool, actor).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [o, id, acc])
            if o.eq_ignore_ascii_case("offers") && acc.eq_ignore_ascii_case("accept") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let offer_id = check_hiring_uuid(id)?;
            let mutation_id = parse_mutation_body(&req.body)?;
            let out =
                pg_so::accept_offer(pool, actor, &offer_id, &mutation_id).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Patch, [o, id]) if o.eq_ignore_ascii_case("offers") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let offer_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["action", "mutationId"])?;
            let action = req_str(&obj, "action")?;
            let mutation_id = check_hiring_uuid(&req_str(&obj, "mutationId")?)?;
            let out = pg_so::change_offer(pool, actor, &offer_id, &action, &mutation_id)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        _ => Ok(None),
    }
}

fn handle_campaigns_invitations(
    state: &CoreState,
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
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let slot_id = check_hiring_uuid(slot_id)?;
            let out =
                pg_camp::get_campaign(pool, actor, &post_id, &slot_id).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [p, post_id, s, slot_id, c, d])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("campaign")
                && d.eq_ignore_ascii_case("dispatch") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let slot_id = check_hiring_uuid(slot_id)?;
            let mutation_id = parse_mutation_body(&req.body)?;
            let out = pg_camp::dispatch_campaign(pool, actor, &post_id, &slot_id, &mutation_id)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [p, post_id, s, slot_id, c, st])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("campaign")
                && st.eq_ignore_ascii_case("stop") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let slot_id = check_hiring_uuid(slot_id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &[])?;
            let out =
                pg_camp::stop_campaign(pool, actor, &post_id, &slot_id).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [i]) if i.eq_ignore_ascii_case("invitations") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let out = pg_camp::list_invitations(pool, actor).map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Patch, [i, id]) if i.eq_ignore_ascii_case("invitations") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let inv_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["action"])?;
            let action = req_str(&obj, "action")?;
            let out = pg_camp::respond_invitation(pool, actor, &inv_id, &action)
                .map_err(map_hiring_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        _ => Ok(None),
    }
}

fn handle_automation(
    state: &CoreState,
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
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let slot_id = check_hiring_uuid(slot_id)?;
            let cfg = pg_camp::HiringAutomationConfig::from_env();
            let out = pg_camp::get_automation(pool, actor, &post_id, &slot_id, cfg)
                .map_err(map_automation_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [p, post_id, s, slot_id, c, a, act])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("campaign")
                && a.eq_ignore_ascii_case("automation")
                && act.eq_ignore_ascii_case("start") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let slot_id = check_hiring_uuid(slot_id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(
                &obj,
                &["mutationId", "expectedRevision", "expectedPostVersion", "mode"],
            )?;
            let input = pg_camp::StartAutomationInput {
                mutation_id: check_hiring_uuid(&req_str(&obj, "mutationId")?)?,
                expected_revision: check_revision(obj.get("expectedRevision"), 0)? as i32,
                expected_post_version: check_revision(obj.get("expectedPostVersion"), 0)? as i32,
                mode: req_str(&obj, "mode")?,
            };
            let cfg = pg_camp::HiringAutomationConfig::from_env();
            let out = pg_camp::start_automation(pool, actor, &post_id, &slot_id, input, cfg)
                .map_err(map_automation_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [p, post_id, s, slot_id, c, a, act])
            if p.eq_ignore_ascii_case("posts")
                && s.eq_ignore_ascii_case("slots")
                && c.eq_ignore_ascii_case("campaign")
                && a.eq_ignore_ascii_case("automation")
                && act.eq_ignore_ascii_case("stop") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_hiring_uuid(post_id)?;
            let slot_id = check_hiring_uuid(slot_id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &[])?;
            let out = pg_camp::stop_automation(pool, actor, &post_id, &slot_id)
                .map_err(map_automation_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::collab_hiring::tests::{build_state, mk_ctx, mk_req};
    use crate::routes::collab_hiring::PRIVATE_NO_STORE;

    fn assert_private_err(err: &ApiError) {
        assert!(err
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == PRIVATE_NO_STORE));
    }

    #[test]
    fn automation_disabled_maps_to_503_and_redacts_internal_errors() {
        let disabled = map_automation_err(PgRwError::Unavailable(AUTOMATION_DISABLED_MSG.into()));
        assert_eq!(disabled.status, 503);
        assert_eq!(disabled.body["message"], AUTOMATION_DISABLED_MSG);
        assert_private_err(&disabled);

        let leaked = map_automation_err(PgRwError::Unavailable(
            "claim_token=secret dsn=postgres://a:b@c SQLSTATE 42P01".into(),
        ));
        assert_eq!(leaked.status, 503);
        assert_eq!(leaked.body["code"], "DATABASE_UNAVAILABLE");
        let text = serde_json::to_string(&leaked.body).unwrap();
        assert!(!text.contains("claim_token") && !text.contains("postgres://") && !text.contains("42P01"));
        assert_private_err(&leaked);

        let off_cfg = pg_camp::HiringAutomationConfig::for_mode(Some("off"));
        assert!(!off_cfg.enabled);
        let on_cfg = pg_camp::HiringAutomationConfig::for_mode(Some("in-app-v1"));
        assert!(on_cfg.enabled && on_cfg.supported);
    }

    #[test]
    fn hiring_routes_fail_closed_when_pg_rw_missing() {
        let (state, _ledger) = build_state(&[("u1", "user")]);
        let post_id = "11111111-2222-4333-8444-555555555555";
        let slot_id = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
        for (method, path, segs) in [
            (
                HttpMethod::Get,
                "/api/collaborations/hiring/positions",
                vec!["positions"],
            ),
            (
                HttpMethod::Post,
                "/api/collaborations/hiring/resumes",
                vec!["resumes"],
            ),
            (
                HttpMethod::Get,
                "/api/collaborations/hiring/availability/me",
                vec!["availability", "me"],
            ),
            (
                HttpMethod::Post,
                "/api/collaborations/hiring/posts/11111111-2222-4333-8444-555555555555/slots/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/campaign/automation/start",
                vec!["posts", post_id, "slots", slot_id, "campaign", "automation", "start"],
            ),
        ] {
            let Err(err) = handle_hiring(&state, &mk_req(method, path, b"{bad".to_vec()), &mk_ctx(None), &segs) else {
                panic!("expected 503 for {path}");
            };
            assert_eq!(err.status, 503, "expected 503 for {path}");
            assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
            assert_private_err(&err);
        }
    }
}
