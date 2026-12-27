#![forbid(unsafe_code)]
//! `recruitment`(팀 12 · 경력 9 · 상대방 확인 7 = 28개) PG 17 직접 R/W 라우트 어댑터.
//! - 모든 인증 경로는 JSON 본문 파싱 전에 세션(`require_pg17_actor`)을 먼저 검사한다.
//! - 공개 `GET /career/gallery`, `POST /career-confirmations/public-summaries`만 `no-store, max-age=0`.
//! - `confirmations.rs` 준비 실패(`CAREER_CONFIRMATION_UNAVAILABLE_CODE`)는 `503 { available: false, code, message }`로 매핑한다.

use serde_json::{json, Value};

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::collab_hiring::{
    career as pg_career, confirmations as pg_conf, teams as pg_teams,
};
use crate::pg_rw::PgRwError;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::confirmation_rules::check_allowed_query_keys;
use super::hiring_validation::parse_single_query;
use super::model::{
    bad_input, check_account_id, check_hiring_uuid, check_revision, check_strict_keys,
    check_trimmed_text, check_unique_strings, parse_json_obj, parse_positive_query_u32,
};
use super::{
    map_pg_rw_err, require_pg17_actor, require_pg17_pool, with_private_no_store_err,
};

const RECRUITMENT_CAP: &str = "recruitment";

fn map_recruitment_err(err: PgRwError) -> ApiError {
    map_pg_rw_err(err, RECRUITMENT_CAP)
}

fn map_confirmation_err(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unavailable(ref msg)
            if msg.contains(pg_conf::CAREER_CONFIRMATION_UNAVAILABLE_CODE) =>
        {
            with_private_no_store_err(ApiError::new(
                503,
                json!({
                    "statusCode": 503,
                    "error": "Service Unavailable",
                    "available": false,
                    "code": pg_conf::CAREER_CONFIRMATION_UNAVAILABLE_CODE,
                    "message": pg_conf::CAREER_CONFIRMATION_UNAVAILABLE_MSG,
                }),
            ))
        }
        other => map_pg_rw_err(other, RECRUITMENT_CAP),
    }
}

pub(super) fn handle_teams(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, []) => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let out = pg_teams::list_teams(pool, actor).map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, []) => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["name"])?;
            let name = check_trimmed_text(obj.get("name"), 1, 100)?;
            let out = pg_teams::create_team(pool, actor, &name).map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("invitations") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let out = pg_teams::list_invitations(pool, actor).map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Patch, [id]) => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["name", "expectedRevision"])?;
            let name = check_trimmed_text(obj.get("name"), 1, 100)?;
            let expected = check_revision(obj.get("expectedRevision"), 0)? as i32;
            let out = pg_teams::rename_team(pool, actor, &team_id, &name, expected)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Get | Head, [id, sub]) if sub.eq_ignore_ascii_case("members") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let out = pg_teams::list_members(pool, actor, &team_id).map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("invitations") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["targetAccountId"])?;
            let target = check_account_id(
                obj.get("targetAccountId").and_then(Value::as_str).unwrap_or(""),
                false,
            )?;
            let out = pg_teams::invite_member(pool, actor, &team_id, &target)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("respond") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["accept", "inviteRevision"])?;
            let accept = obj.get("accept").and_then(Value::as_bool).ok_or_else(bad_input)?;
            let rev = check_revision(obj.get("inviteRevision"), 0)? as i32;
            let out = pg_teams::respond_invitation(pool, actor, &team_id, accept, rev)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Delete, [id, sub, target_raw]) if sub.eq_ignore_ascii_case("members") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let target = check_account_id(target_raw, false)?;
            let out = pg_teams::remove_member(pool, actor, &team_id, &target)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Get | Head, [id, sub]) if sub.eq_ignore_ascii_case("groups") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let out = pg_teams::list_groups(pool, actor, &team_id).map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("groups") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["name", "memberIds"])?;
            let name = check_trimmed_text(obj.get("name"), 1, 80)?;
            let member_ids = check_unique_strings(obj.get("memberIds"), 0, 200, 128)?;
            let out = pg_teams::create_group(pool, actor, &team_id, &name, &member_ids)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Patch, [id, sub, gid]) if sub.eq_ignore_ascii_case("groups") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let group_id = check_hiring_uuid(gid)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["name", "memberIds"])?;
            let name = check_trimmed_text(obj.get("name"), 1, 80)?;
            let member_ids = check_unique_strings(obj.get("memberIds"), 0, 200, 128)?;
            let out = pg_teams::update_group(pool, actor, &team_id, &group_id, &name, &member_ids)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Delete, [id, sub, gid]) if sub.eq_ignore_ascii_case("groups") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let team_id = check_hiring_uuid(id)?;
            let group_id = check_hiring_uuid(gid)?;
            let out = pg_teams::delete_group(pool, actor, &team_id, &group_id)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        _ => Ok(None),
    }
}

pub(super) fn handle_career(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("me") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let out = pg_career::list_careers(pool, actor).map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("gallery") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let out = pg_career::list_gallery(pool).map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), false)))
        }
        (Get | Head, [a, b])
            if a.eq_ignore_ascii_case("activity") && b.eq_ignore_ascii_case("me") =>
        {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let out = pg_career::activity_summary(pool, actor).map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, []) => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let body = Value::Object(parse_json_obj(&req.body)?);
            let out = pg_career::create_career(pool, actor, &body).map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Patch, [id]) => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let career_id = check_hiring_uuid(id)?;
            let body = Value::Object(parse_json_obj(&req.body)?);
            let out = pg_career::update_career(pool, actor, &career_id, &body)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("revoke") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let career_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &[])?;
            let out = pg_career::revoke_career(pool, actor, &career_id)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [id, v_seg, vid, r_seg])
            if v_seg.eq_ignore_ascii_case("versions") && r_seg.eq_ignore_ascii_case("resume") =>
        {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let career_id = check_hiring_uuid(id)?;
            let version_id = check_hiring_uuid(vid)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["penName", "mutationId"])?;
            let pen_name = check_trimmed_text(obj.get("penName"), 1, 60)?;
            let mutation_id =
                check_hiring_uuid(obj.get("mutationId").and_then(Value::as_str).unwrap_or(""))?;
            let out = pg_career::import_career_to_resume(
                pool,
                actor,
                &career_id,
                &version_id,
                &pen_name,
                &mutation_id,
            )
            .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [id, sub]) if sub.eq_ignore_ascii_case("versions") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let career_id = check_hiring_uuid(id)?;
            let out = pg_career::list_career_versions(pool, actor, &career_id)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Delete, [id]) => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let career_id = check_hiring_uuid(id)?;
            let expected = parse_positive_query_u32(parse_single_query(req, "revision")?)? as i32;
            let out = pg_career::delete_career(pool, actor, &career_id, expected)
                .map_err(map_recruitment_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        _ => Ok(None),
    }
}

pub(super) fn handle_confirmations(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("capability") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let out = pg_conf::get_capability(pool, actor).map_err(map_confirmation_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("collaborators") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            check_allowed_query_keys(req, &["after"])?;
            let after = parse_single_query(req, "after")?;
            let out =
                pg_conf::list_collaborators(pool, actor, after).map_err(map_confirmation_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [seg]) if seg.eq_ignore_ascii_case("preview") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let body = Value::Object(parse_json_obj(&req.body)?);
            let out =
                pg_conf::preview_confirmation(pool, actor, &body).map_err(map_confirmation_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [seg]) if seg.eq_ignore_ascii_case("requests") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let body = Value::Object(parse_json_obj(&req.body)?);
            let out = pg_conf::create_request(pool, actor, &body).map_err(map_confirmation_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [seg]) if seg.eq_ignore_ascii_case("requests") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            check_allowed_query_keys(req, &["direction", "after"])?;
            let direction = parse_single_query(req, "direction")?.ok_or_else(bad_input)?;
            let after = parse_single_query(req, "after")?;
            let out = pg_conf::list_requests(pool, actor, direction, after)
                .map_err(map_confirmation_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [r_seg, id, a_seg])
            if r_seg.eq_ignore_ascii_case("requests") && a_seg.eq_ignore_ascii_case("actions") =>
        {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let req_id = check_hiring_uuid(id)?;
            let body = Value::Object(parse_json_obj(&req.body)?);
            let out =
                pg_conf::apply_action(pool, actor, &req_id, &body).map_err(map_confirmation_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [seg]) if seg.eq_ignore_ascii_case("public-summaries") => {
            let pool = require_pg17_pool(state, RECRUITMENT_CAP)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["careerIds"])?;
            let raw_ids = obj.get("careerIds").and_then(Value::as_array).ok_or_else(bad_input)?;
            let mut career_ids = Vec::with_capacity(raw_ids.len());
            for v in raw_ids {
                career_ids.push(v.as_str().ok_or_else(bad_input)?.to_string());
            }
            let out =
                pg_conf::list_public_summaries(pool, &career_ids).map_err(map_confirmation_err)?;
            Ok(Some((HttpResponse::json(201, &out), false)))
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
    fn confirmation_readiness_error_maps_to_structured_503_with_no_store() {
        let mapped = map_confirmation_err(PgRwError::Unavailable(format!(
            "{}: {}",
            pg_conf::CAREER_CONFIRMATION_UNAVAILABLE_CODE,
            pg_conf::CAREER_CONFIRMATION_UNAVAILABLE_MSG
        )));
        assert_eq!(mapped.status, 503);
        assert_eq!(mapped.body["available"], false);
        assert_eq!(mapped.body["code"], pg_conf::CAREER_CONFIRMATION_UNAVAILABLE_CODE);
        assert_eq!(mapped.body["message"], pg_conf::CAREER_CONFIRMATION_UNAVAILABLE_MSG);
        assert_private_err(&mapped);

        let generic = map_confirmation_err(PgRwError::Unavailable(
            "postgres://u:secret@db SQLSTATE 42P01".into(),
        ));
        assert_eq!(generic.status, 503);
        assert_eq!(generic.body["code"], "DATABASE_UNAVAILABLE");
        let text = serde_json::to_string(&generic.body).unwrap();
        assert!(!text.contains("secret") && !text.contains("42P01"));
        assert_private_err(&generic);
    }

    #[test]
    fn recruitment_routes_fail_closed_when_pg_rw_missing() {
        let (state, _ledger) = build_state(&[("u1", "user")]);
        for res in [
            handle_teams(&state, &mk_req(HttpMethod::Post, "/api/collaborations/teams", b"{bad".to_vec()), &mk_ctx(None), &[]),
            handle_career(&state, &mk_req(HttpMethod::Get, "/api/collaborations/career/gallery", vec![]), &mk_ctx(None), &["gallery"]),
            handle_confirmations(&state, &mk_req(HttpMethod::Get, "/api/collaborations/career-confirmations/capability", vec![]), &mk_ctx(Some("u1")), &["capability"]),
            handle_confirmations(&state, &mk_req(HttpMethod::Post, "/api/collaborations/career-confirmations/public-summaries", vec![]), &mk_ctx(None), &["public-summaries"]),
        ] {
            let Err(err) = res else {
                panic!("expected 503");
            };
            assert_eq!(err.status, 503);
            assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
            assert_private_err(&err);
        }
    }
}
