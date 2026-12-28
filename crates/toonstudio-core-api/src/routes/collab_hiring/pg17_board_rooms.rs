#![forbid(unsafe_code)]
//! `meeting`(회의실 9개) 및 `collaboration` 협업 게시판(공고·신고 14개) PG 17 직접 R/W 라우트 어댑터.
//! - 모든 인증 경로는 JSON 본문 파싱 전에 세션(`require_pg17_actor`)을 먼저 검사한다.
//! - `POST /api/collaborations/rooms/:id/media`는 제공자 미구성 시 `503`으로 fail-closed 한다.
//! - 공개 `GET /posts`, `GET /posts/:id` 비로그인 응답은 `no-store, max-age=0`, 인증 응답 및 모든 오류는 `private, no-store, max-age=0`.

use serde_json::{json, Map, Value};

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::collab_hiring::{is_operator_client, posts as pg_posts, rooms as pg_rooms};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::collab_validation::check_collab_uuid;
use super::hiring_validation::parse_single_query;
use super::model::{
    bad_input, check_account_id, check_hiring_uuid, check_revision, check_strict_keys,
    check_trimmed_text, check_unique_strings, parse_json_obj, parse_positive_query_u32,
};
use super::{
    map_pg_rw_err, optional_pg17_actor, require_pg17_actor, require_pg17_pool,
    with_private_no_store_err,
};

const MEETING_CAP: &str = "meeting";
const COLLAB_CAP: &str = "collaboration";

fn map_room_err(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unavailable(ref msg) if msg == pg_rooms::MEDIA_NOT_CONFIGURED_MSG => {
            with_private_no_store_err(ApiError::new(
                503,
                json!({
                    "statusCode": 503,
                    "error": "Service Unavailable",
                    "message": pg_rooms::MEDIA_NOT_CONFIGURED_MSG,
                }),
            ))
        }
        other => map_pg_rw_err(other, MEETING_CAP),
    }
}

fn ensure_operator_before_body(pool: &PgRwPool, actor: &str) -> Result<(), ApiError> {
    let uid = actor.to_string();
    let is_op = pool
        .with_query_client(move |client| {
            Box::pin(async move { is_operator_client(&client, Some(&uid)).await })
        })
        .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
    if !is_op {
        return Err(with_private_no_store_err(ApiError::forbidden(
            "운영자만 공개 여부를 변경할 수 있어요.",
        )));
    }
    Ok(())
}

fn parse_optional_uuid(obj: &Map<String, Value>, key: &str) -> Result<Option<String>, ApiError> {
    match obj.get(key) {
        Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => check_hiring_uuid(s).map(Some),
        _ => Err(bad_input()),
    }
}

fn parse_post_version(obj: &Map<String, Value>) -> Result<i32, ApiError> {
    check_revision(obj.get("version"), 1)
        .map(|v| v as i32)
        .map_err(|_| ApiError::bad_request("수정 버전을 확인해 주세요."))
}

fn parse_filter_query(req: &HttpRequest, key: &str, fallback: &str) -> Result<String, ApiError> {
    match parse_single_query(req, key).map_err(|_| ApiError::bad_request("검색 조건을 확인해 주세요."))?
    {
        None | Some("") => Ok(fallback.to_string()),
        Some(v) => Ok(v.to_string()),
    }
}

fn parse_post_list_params(
    req: &HttpRequest,
    viewer_id: Option<&str>,
) -> Result<pg_posts::PostListParams, ApiError> {
    let view = match parse_single_query(req, "view")
        .map_err(|_| ApiError::bad_request("목록 범위를 확인해 주세요."))?
    {
        None | Some("") => "all",
        Some(v @ ("all" | "mine" | "saved" | "applied")) => v,
        Some(_) => return Err(ApiError::bad_request("목록 범위를 확인해 주세요.")),
    };
    if view != "all" && viewer_id.is_none() {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    let q = match parse_single_query(req, "q")
        .map_err(|_| ApiError::bad_request("검색어는 100자 이내로 입력해 주세요."))?
    {
        None => String::new(),
        Some(s) => {
            if s.encode_utf16().count() > 100 {
                return Err(ApiError::bad_request("검색어는 100자 이내로 입력해 주세요."));
            }
            s.to_string()
        }
    };
    let cursor = match parse_single_query(req, "cursor")
        .map_err(|_| ApiError::bad_request("페이지 주소를 확인해 주세요."))?
    {
        None | Some("") => None,
        Some(raw) => Some(pg_posts::parse_post_cursor(raw).map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?),
    };
    let status_fallback = if view == "all" { "open" } else { "all" };
    Ok(pg_posts::PostListParams {
        view: view.to_string(),
        post_type: parse_filter_query(req, "type", "all")?,
        role: parse_filter_query(req, "role", "all")?,
        pay_type: parse_filter_query(req, "payType", "all")?,
        work_mode: parse_filter_query(req, "workMode", "all")?,
        status: parse_filter_query(req, "status", status_fallback)?,
        q,
        cursor,
    })
}

pub(super) fn handle_rooms(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    match (&req.method, segs) {
        (Get | Head, []) => {
            let pool = require_pg17_pool(state, MEETING_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let out = pg_rooms::list_rooms(pool, actor).map_err(map_room_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, []) => {
            let pool = require_pg17_pool(state, MEETING_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(
                &obj,
                &[
                    "title",
                    "kind",
                    "applicationId",
                    "teamId",
                    "participantIds",
                    "startsAt",
                    "endsAt",
                ],
            )?;
            let input = pg_rooms::CreateRoomInput {
                title: check_trimmed_text(obj.get("title"), 1, 100)?,
                kind: obj
                    .get("kind")
                    .and_then(Value::as_str)
                    .filter(|k| matches!(*k, "interview" | "meeting"))
                    .ok_or_else(bad_input)?
                    .to_string(),
                application_id: parse_optional_uuid(&obj, "applicationId")?,
                team_id: parse_optional_uuid(&obj, "teamId")?,
                participant_ids: check_unique_strings(obj.get("participantIds"), 1, 11, 128)?,
                starts_at: obj
                    .get("startsAt")
                    .and_then(Value::as_str)
                    .ok_or_else(bad_input)?
                    .to_string(),
                ends_at: obj
                    .get("endsAt")
                    .and_then(Value::as_str)
                    .ok_or_else(bad_input)?
                    .to_string(),
            };
            let out = pg_rooms::create_room(pool, actor, &input).map_err(map_room_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [id]) => {
            let pool = require_pg17_pool(state, MEETING_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let out = pg_rooms::get_room(pool, actor, &room_id).map_err(map_room_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [id, action])
            if action.eq_ignore_ascii_case("enter") || action.eq_ignore_ascii_case("leave") =>
        {
            let pool = require_pg17_pool(state, MEETING_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["expectedEpoch"])?;
            let expected = check_revision(obj.get("expectedEpoch"), 1)? as i32;
            let out = if action.eq_ignore_ascii_case("leave") {
                pg_rooms::leave_room(pool, actor, &room_id, expected)
            } else {
                pg_rooms::enter_room(pool, actor, &room_id, expected)
            }
            .map_err(map_room_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("host") => {
            let pool = require_pg17_pool(state, MEETING_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["expectedEpoch", "action", "targetAccountId"])?;
            let expected_epoch = check_revision(obj.get("expectedEpoch"), 1)? as i32;
            let action = obj
                .get("action")
                .and_then(Value::as_str)
                .filter(|a| matches!(*a, "admit" | "remove" | "end"))
                .ok_or_else(bad_input)?
                .to_string();
            let target_account_id = match obj.get("targetAccountId") {
                Some(Value::Null) => None,
                Some(Value::String(s)) => Some(check_account_id(s, false)?),
                _ => return Err(bad_input()),
            };
            let input = pg_rooms::HostActionInput {
                expected_epoch,
                action,
                target_account_id,
            };
            let out = pg_rooms::host_action(pool, actor, &room_id, &input).map_err(map_room_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [id, sub]) if sub.eq_ignore_ascii_case("messages") => {
            let pool = require_pg17_pool(state, MEETING_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let epoch = parse_positive_query_u32(parse_single_query(req, "epoch")?)? as i32;
            let out =
                pg_rooms::list_messages(pool, actor, &room_id, epoch).map_err(map_room_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("messages") => {
            let pool = require_pg17_pool(state, MEETING_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["expectedEpoch", "audience", "text"])?;
            let input = pg_rooms::RoomMessageInput {
                expected_epoch: check_revision(obj.get("expectedEpoch"), 1)? as i32,
                audience: obj
                    .get("audience")
                    .and_then(Value::as_str)
                    .filter(|a| matches!(*a, "lobby" | "admitted"))
                    .ok_or_else(bad_input)?
                    .to_string(),
                text: check_trimmed_text(obj.get("text"), 1, 2000)?,
            };
            let out =
                pg_rooms::send_message(pool, actor, &room_id, &input).map_err(map_room_err)?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("media") => {
            let pool = require_pg17_pool(state, MEETING_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let room_id = check_hiring_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            check_strict_keys(&obj, &["expectedEpoch"])?;
            let expected = check_revision(obj.get("expectedEpoch"), 1)? as i32;
            let out = pg_rooms::media(pool, actor, &room_id, expected).map_err(map_room_err)?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        _ => Ok(None),
    }
}

pub(super) fn handle_posts(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    domain: &str,
    segs: &[&str],
) -> Result<Option<(HttpResponse, bool)>, ApiError> {
    use HttpMethod::*;
    if domain == "reports" {
        return match (&req.method, segs) {
            (Get | Head, []) => {
                let pool = require_pg17_pool(state, COLLAB_CAP)?;
                let actor = require_pg17_actor(ctx)?;
                let out = pg_posts::list_reports(pool, actor)
                    .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
                Ok(Some((HttpResponse::json(200, &out), true)))
            }
            _ => Ok(None),
        };
    }
    match (&req.method, segs) {
        (Get | Head, []) => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let viewer_id = optional_pg17_actor(ctx);
            let params = parse_post_list_params(req, viewer_id)?;
            let is_private = viewer_id.is_some() || params.view != "all";
            let out = pg_posts::list_posts(pool, &params, viewer_id)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(200, &out), is_private)))
        }
        (Post, []) => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let obj = parse_json_obj(&req.body)?;
            let out = pg_posts::create_post(pool, actor, &obj)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [id]) => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let post_id = check_collab_uuid(id)?;
            let viewer_id = optional_pg17_actor(ctx);
            let out = pg_posts::get_post(pool, &post_id, viewer_id)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(200, &out), viewer_id.is_some())))
        }
        (Patch, [id]) => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_collab_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            let version = parse_post_version(&obj)?;
            let out = pg_posts::update_post(pool, actor, &post_id, version, &obj)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Delete, [id]) => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_collab_uuid(id)?;
            let out = pg_posts::delete_post(pool, actor, &post_id)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Patch, [id, sub]) if sub.eq_ignore_ascii_case("status") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_collab_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            let version = parse_post_version(&obj)?;
            let status = obj
                .get("status")
                .and_then(Value::as_str)
                .ok_or_else(|| ApiError::bad_request("모집 상태를 확인해 주세요."))?;
            let out = pg_posts::set_post_status(pool, actor, &post_id, status, version)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Patch, [id, sub]) if sub.eq_ignore_ascii_case("visibility") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            ensure_operator_before_body(pool, actor)?;
            let post_id = check_collab_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            let hidden = obj
                .get("hidden")
                .and_then(Value::as_bool)
                .ok_or_else(|| ApiError::bad_request("공개 여부를 확인해 주세요."))?;
            let out = pg_posts::moderate_post(pool, actor, &post_id, hidden)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("bookmark") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_collab_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            let saved = obj
                .get("saved")
                .and_then(Value::as_bool)
                .ok_or_else(|| ApiError::bad_request("저장 여부를 확인해 주세요."))?;
            let out = pg_posts::set_bookmark(pool, actor, &post_id, saved)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("reports") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_collab_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            let reason = obj.get("reason").and_then(Value::as_str).unwrap_or("");
            let out = pg_posts::create_report(pool, actor, &post_id, reason)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("applications") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_collab_uuid(id)?;
            let obj = parse_json_obj(&req.body)?;
            let out = pg_posts::apply_to_post(pool, actor, &post_id, &obj)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(201, &out), true)))
        }
        (Get | Head, [id, sub]) if sub.eq_ignore_ascii_case("applications") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_collab_uuid(id)?;
            let out = pg_posts::list_applications(pool, actor, &post_id)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Delete, [id, sub, me])
            if sub.eq_ignore_ascii_case("applications") && me.eq_ignore_ascii_case("me") =>
        {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_collab_uuid(id)?;
            let out = pg_posts::withdraw_application(pool, actor, &post_id)
                .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(200, &out), true)))
        }
        (Patch, [id, sub, app_id]) if sub.eq_ignore_ascii_case("applications") => {
            let pool = require_pg17_pool(state, COLLAB_CAP)?;
            let actor = require_pg17_actor(ctx)?;
            let post_id = check_collab_uuid(id)?;
            let application_id = check_collab_uuid(app_id)?;
            let obj = parse_json_obj(&req.body)?;
            let status = obj
                .get("status")
                .and_then(Value::as_str)
                .ok_or_else(|| ApiError::bad_request("지원 처리 상태를 확인해 주세요."))?;
            let out =
                pg_posts::set_application_status(pool, actor, &post_id, &application_id, status)
                    .map_err(|e| map_pg_rw_err(e, COLLAB_CAP))?;
            Ok(Some((HttpResponse::json(200, &out), true)))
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
    fn media_not_configured_maps_to_503_and_sqlstate_is_redacted() {
        let media_err = map_room_err(pg_rooms::media_not_configured_error());
        assert_eq!(media_err.status, 503);
        assert_eq!(media_err.body["message"], pg_rooms::MEDIA_NOT_CONFIGURED_MSG);
        assert_private_err(&media_err);

        let db_err = map_room_err(PgRwError::Unavailable(
            "postgres://user:pw@host/db SQLSTATE 55P03".into(),
        ));
        assert_eq!(db_err.status, 503);
        assert_eq!(db_err.body["code"], "DATABASE_UNAVAILABLE");
        let text = serde_json::to_string(&db_err.body).unwrap();
        assert!(!text.contains("pw") && !text.contains("55P03"));
        assert_private_err(&db_err);
    }

    #[test]
    fn public_posts_view_filter_and_missing_pool_fail_closed() {
        let (state, _ledger) = build_state(&[("u1", "user")]);
        let req_unauth_mine = mk_req(HttpMethod::Get, "/api/collaborations/posts?view=mine", vec![]);
        assert_eq!(parse_post_list_params(&req_unauth_mine, None).unwrap_err().status, 401);

        let req_public = mk_req(HttpMethod::Get, "/api/collaborations/posts", vec![]);
        let parsed = parse_post_list_params(&req_public, None).unwrap();
        assert_eq!(parsed.view, "all");
        assert_eq!(parsed.status, "open");

        let Err(err) = handle_rooms(&state, &mk_req(HttpMethod::Post, "/api/collaborations/rooms", b"{bad".to_vec()), &mk_ctx(None), &[]) else {
            panic!("expected 503");
        };
        assert_eq!(err.status, 503);
        assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
        assert_private_err(&err);

        let Err(err_post) = handle_posts(&state, &mk_req(HttpMethod::Post, "/api/collaborations/posts", b"{bad".to_vec()), &mk_ctx(None), "posts", &[]) else {
            panic!("expected 503");
        };
        assert_eq!(err_post.status, 503);
        assert_eq!(err_post.body["code"], "DATABASE_UNAVAILABLE");
        assert_private_err(&err_post);
    }
}
