#![forbid(unsafe_code)]
//! 창작 스튜디오 팀·작품 댓글·공유 소재·시리즈·챌린지·팔로우 피드(39개 라우트) PG17 직접 핸들러.

use serde_json::{json, Value};

use super::pg17_shared::{
    clean_json_resp, clean_personal_invitation_json_resp, kw, load_work_access_pg17, map_pg_rw_err,
    optional_viewer, parse_bool_flag, parse_json_no_store, parse_query_i64,
    public_or_private_read_json, require_actor_401, require_visible_work_pg17,
    sanitize_creator_json, with_no_store_err,
};
use super::pg17_works::{opt_i32, opt_str, parse_reader_capabilities};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator::collaborators as pg_collab;
use crate::pg_rw::creator::role_directory as pg_roles;
use crate::pg_rw::creator::series_and_directory as pg_series;
use crate::pg_rw::creator::shared_assets as pg_shared_assets;
use crate::pg_rw::creator::social_engagement as pg_social;
use crate::pg_rw::creator::works_and_revisions as pg_works;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn dispatch_social_and_team(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    use HttpMethod::{Delete, Get, Head, Patch, Post};
    let m = &req.method;
    match (m, segs) {
        // 작품 팀·공동 문서·활동 로그·댓글 (14)
        (Get | Head, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "team") =>
        {
            get_team(pool, id, ctx).map(Some)
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "team") =>
        {
            invite_team_member(pool, id, req, ctx).map(Some)
        }
        (Patch, [a, b, c, id, e, f, uid])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "members") =>
        {
            update_team_member(pool, id, uid, req, ctx).map(Some)
        }
        (Delete, [a, b, c, id, e, f, uid])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "members") =>
        {
            remove_team_member(pool, id, uid, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, f, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "invitations")
                && kw(g, "respond") =>
        {
            respond_invitation(pool, id, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e, f])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "document") =>
        {
            get_team_doc(pool, id, ctx, false).map(Some)
        }
        (Get | Head, [a, b, c, id, e, f, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "document")
                && kw(g, "meta") =>
        {
            get_team_doc(pool, id, ctx, true).map(Some)
        }
        (Patch, [a, b, c, id, e, f])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "document") =>
        {
            patch_team_doc(pool, id, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e, f])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "activity") =>
        {
            get_team_activity(pool, id, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "comments") =>
        {
            list_comments(pool, id, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "comments") =>
        {
            create_comment(pool, id, req, ctx).map(Some)
        }
        (Patch, [a, b, c, id, e, cid])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "comments") =>
        {
            update_comment(pool, id, cid, req, ctx).map(Some)
        }
        (Delete, [a, b, c, id, e, cid])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "comments") =>
        {
            delete_comment(pool, id, cid, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, cid, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "comments")
                && kw(g, "like") =>
        {
            set_comment_like(pool, id, cid, req, ctx).map(Some)
        }

        // 내 팀 목록 (2)
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "team") && kw(d, "invitations") =>
        {
            let actor = require_actor_401(ctx)?;
            let out = pg_collab::list_my_invitations(pool, actor, parse_query_i64(req, "limit")).map_err(map_pg_rw_err)?;
            Ok(Some(clean_personal_invitation_json_resp(200, out)))
        }
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "team") && kw(d, "works") =>
        {
            let actor = require_actor_401(ctx)?;
            let out = pg_collab::list_shared_works(pool, actor, parse_query_i64(req, "limit"), req.query_first("cursor")).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }

        // 공유 소재 카탈로그·검수 (10)
        (Get | Head, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "assets") => {
            list_shared_assets(pool, req, ctx, false).map(Some)
        }
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(d, "catalog") =>
        {
            list_shared_assets(pool, req, ctx, true).map(Some)
        }
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(d, "moderation") =>
        {
            let actor = require_actor_401(ctx)?;
            let out = pg_shared_assets::list_asset_moderation_queue(pool, actor, req.query_first("status"), parse_query_i64(req, "limit"), parse_query_i64(req, "offset")).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }
        (Post, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "assets") => {
            publish_shared_asset(pool, req, ctx).map(Some)
        }
        (Post, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(d, "generate") =>
        {
            let _ = require_actor_401(ctx)?;
            // NestJS(asset-generation.ts:43-52)와 동일하게 운영자 키 과금 방지를 위해 영구 BYOK 503으로 fail-closed 한다.
            Err(with_no_store_err(ApiError::new(503, json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "code": "USER_AI_CONNECTION_REQUIRED",
                "message": "운영측 이미지 생성은 비활성화되어 있어요. 통합 AI 설정에서 본인 이미지 API 키를 연결하세요.",
                "settingsHref": "/settings/ai",
                "operatorFunded": false,
            }))))
        }
        (Get | Head, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(e, "content") =>
        {
            let out = pg_shared_assets::get_shared_asset_content(pool, optional_viewer(ctx), id).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }
        (Delete, [a, b, c, id]) if kw(a, "api") && kw(b, "creator") && kw(c, "assets") => {
            let actor = require_actor_401(ctx)?;
            let out = pg_shared_assets::delete_shared_asset(pool, actor, id).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(e, "report") =>
        {
            let actor = require_actor_401(ctx)?;
            let body = parse_json_no_store(req)?;
            let reason = body.get("reason").and_then(Value::as_str).unwrap_or("");
            let details = body.get("details").and_then(Value::as_str).unwrap_or("");
            let out = pg_shared_assets::report_shared_asset(pool, actor, id, reason, details).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(201, out)))
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(e, "use") =>
        {
            let actor = require_actor_401(ctx)?;
            let out = pg_shared_assets::use_shared_asset(pool, actor, id).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(201, out)))
        }
        (Patch, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(e, "moderation") =>
        {
            let actor = require_actor_401(ctx)?;
            let body = parse_json_no_store(req)?;
            let status = body.get("status").and_then(Value::as_str).unwrap_or("");
            let note = body.get("note").and_then(Value::as_str).unwrap_or("");
            let out = pg_shared_assets::moderate_shared_asset(pool, actor, id, status, note).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }

        // 시리즈 (7)
        (Get | Head, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "series") => {
            list_series(pool, req, ctx).map(Some)
        }
        (Post, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "series") => {
            create_series(pool, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id]) if kw(a, "api") && kw(b, "creator") && kw(c, "series") => {
            let out = pg_series::get_series_detail(pool, id, optional_viewer(ctx)).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }
        (Patch, [a, b, c, id]) if kw(a, "api") && kw(b, "creator") && kw(c, "series") => {
            update_series(pool, id, req, ctx).map(Some)
        }
        (Delete, [a, b, c, id]) if kw(a, "api") && kw(b, "creator") && kw(c, "series") => {
            let actor = require_actor_401(ctx)?;
            let out = pg_series::delete_series(pool, actor, id).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }
        (Get | Head, [a, b, c, sid, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "series") && kw(e, "scheduled-publications") =>
        {
            let actor = require_actor_401(ctx)?;
            let out = pg_series::list_series_scheduled_publications(pool, actor, sid).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }
        (Get | Head, [a, b, c, sid, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "series") && kw(e, "stats") =>
        {
            let actor = require_actor_401(ctx)?;
            let out = pg_series::get_series_stats(pool, actor, sid).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }

        // 챌린지 (2)
        (Get | Head, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "challenges") => {
            list_challenges(pool, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, key]) if kw(a, "api") && kw(b, "creator") && kw(c, "challenges") => {
            get_challenge(pool, key, req, ctx).map(Some)
        }

        // 창작자 디렉터리·프로필·팔로우·피드 (4)
        (Get | Head, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "users") => {
            let mut out = pg_roles::search_creator_directory(pool, pg_roles::RoleDirectoryFilter {
                role: req.query_first("role").map(str::to_string),
                specialty: req.query_first("specialty").map(str::to_string),
                collaboration_status: req.query_first("collaborationStatus").map(str::to_string),
                q: req.query_first("q").map(str::to_string),
                limit: parse_query_i64(req, "limit"),
                offset: parse_query_i64(req, "offset"),
            }).map_err(map_pg_rw_err)?;
            sanitize_creator_json(&mut out, false);
            Ok(Some(public_or_private_read_json(req, ctx, &out)))
        }
        (Get | Head, [a, b, c, uid, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "users") && kw(e, "profile") =>
        {
            get_creator_profile(pool, uid, ctx).map(Some)
        }
        (Post, [a, b, c, uid, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "users") && kw(e, "follow") =>
        {
            set_follow(pool, uid, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "feed") && kw(d, "following") =>
        {
            let actor = require_actor_401(ctx)?;
            let data = pg_series::list_following_feed(pool, actor, parse_query_i64(req, "limit")).map_err(map_pg_rw_err)?;
            let items = data.get("items").cloned().unwrap_or_else(|| json!([]));
            Ok(Some(clean_json_resp(200, json!({ "works": items, "items": items }))))
        }
        _ => Ok(None),
    }
}

fn get_team(
    pool: &PgRwPool,
    work_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = require_visible_work_pg17(pool, work_id, Some(actor))?;
    let data = pg_collab::list_collaborators(pool, actor, work_id).map_err(map_pg_rw_err)?;
    let members = data.get("items").cloned().unwrap_or_else(|| json!([]));
    Ok(clean_json_resp(
        200,
        json!({ "workId": work_id, "ownerId": work.get("userId"), "members": members }),
    ))
}

fn invite_team_member(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.manage_members {
        return Err(with_no_store_err(ApiError::forbidden(
            "팀원을 초대할 권한이 없어요.",
        )));
    }
    let body = parse_json_no_store(req)?;
    let target_uid = body
        .get("userId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("초대할 userId가 필요해요.")))?;
    let role = body
        .get("role")
        .and_then(Value::as_str)
        .unwrap_or("editor")
        .trim();
    let member =
        pg_collab::invite_collaborator(pool, actor, work_id, target_uid, role).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(201, json!({ "member": member })))
}

fn update_team_member(
    pool: &PgRwPool,
    work_id: &str,
    target_uid: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.manage_members {
        return Err(with_no_store_err(ApiError::forbidden(
            "팀원 역할을 변경할 권한이 없어요.",
        )));
    }
    let body = parse_json_no_store(req)?;
    let role = body.get("role").and_then(Value::as_str).unwrap_or("editor");
    let member = pg_collab::change_collaborator_role(pool, actor, work_id, target_uid, role)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, json!({ "member": member })))
}

fn remove_team_member(
    pool: &PgRwPool,
    work_id: &str,
    target_uid: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let _ = require_visible_work_pg17(pool, work_id, Some(actor))?;
    let out =
        pg_collab::remove_collaborator(pool, actor, work_id, target_uid).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

fn respond_invitation(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let body = parse_json_no_store(req)?;
    let invitation_id = body
        .get("invitationId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("invitationId가 필요해요.")))?;
    let accept = match body
        .get("decision")
        .and_then(Value::as_str)
        .unwrap_or("accept")
    {
        "accept" => true,
        "decline" => false,
        _ => {
            return Err(with_no_store_err(ApiError::bad_request(
                "decision은 accept 또는 decline이어야 해요.",
            )))
        }
    };
    let member = pg_collab::respond_collaborator_invite(pool, actor, work_id, invitation_id, accept)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, json!({ "member": member })))
}

fn get_team_doc(
    pool: &PgRwPool,
    work_id: &str,
    ctx: &RequestContext,
    meta_only: bool,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = require_visible_work_pg17(pool, work_id, Some(actor))?;
    // 소유자 또는 활성 협업자만 공동 문서를 열람할 수 있다.
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        let _ = pg_collab::list_collaborators(pool, actor, work_id).map_err(map_pg_rw_err)?;
    }
    if meta_only {
        Ok(clean_json_resp(
            200,
            json!({
                "workId": work_id,
                "version": work.get("revision"),
                "updatedAt": work.get("updatedAt"),
                "updatedBy": work.get("userId"),
            }),
        ))
    } else {
        Ok(clean_json_resp(
            200,
            json!({
                "workId": work_id,
                "version": work.get("revision"),
                "document": work.get("doc").cloned().unwrap_or_else(crate::http_types::json_empty_object),
                "updatedBy": work.get("userId"),
                "updatedAt": work.get("updatedAt"),
            }),
        ))
    }
}

pub(super) fn parse_optional_expected_revision(body: &Value) -> Result<Option<i32>, ApiError> {
    let bad = |msg: &str| with_no_store_err(ApiError::bad_request(msg));
    let parse_one = |v: &Value| {
        v.as_i64().filter(|r| (1..=i32::MAX as i64).contains(r)).and_then(|r| i32::try_from(r).ok())
            .ok_or_else(|| bad("expectedRevision은 1 이상의 정수여야 해요."))
    };
    let exp = body.get("expectedRevision").map(parse_one).transpose()?;
    let base = body.get("baseRevision").map(parse_one).transpose()?;
    if let (Some(e), Some(b)) = (exp, base) {
        if e != b { return Err(bad("expectedRevision과 baseRevision 값이 서로 달라요.")); }
    }
    Ok(exp.or(base))
}

fn patch_team_doc(pool: &PgRwPool, work_id: &str, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = require_visible_work_pg17(pool, work_id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden("공동 문서를 수정할 권한이 없어요.")));
    }
    let body = parse_json_no_store(req)?;
    let expected_rev = parse_optional_expected_revision(&body)?;
    let doc = body.get("document").cloned().unwrap_or_else(|| body.clone());
    let reader_capabilities = parse_reader_capabilities(&body)?;
    let patch = pg_works::WorkUpdatePatch { doc: Some(doc), reader_capabilities, ..Default::default() };
    let updated = pg_works::update_work_with_revision_checked(pool, actor, work_id, expected_rev, patch)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, json!({ "workId": work_id, "version": updated.get("revision"), "updatedBy": actor, "updatedAt": updated.get("updatedAt") })))
}

fn get_team_activity(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let _ = require_visible_work_pg17(pool, work_id, Some(actor))?;
    let data = pg_collab::list_collaboration_events(
        pool,
        actor,
        work_id,
        parse_query_i64(req, "beforeSequence"),
        parse_query_i64(req, "limit"),
    )
    .map_err(map_pg_rw_err)?;
    let items = data.get("items").cloned().unwrap_or_else(|| json!([]));
    Ok(clean_json_resp(200, json!({ "activities": items })))
}

fn list_comments(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _ = require_visible_work_pg17(pool, work_id, optional_viewer(ctx))?;
    let data = pg_social::list_work_comments(pool, work_id, parse_query_i64(req, "limit"))
        .map_err(map_pg_rw_err)?;
    let comments = data.get("items").cloned().unwrap_or_else(|| json!([]));
    Ok(clean_json_resp(200, json!({ "comments": comments })))
}

fn create_comment(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let _ = require_visible_work_pg17(pool, work_id, Some(actor))?;
    let body = parse_json_no_store(req)?;
    let text = body
        .get("text")
        .and_then(Value::as_str)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("댓글 내용이 필요해요.")))?;
    let parent_id = body.get("parentId").and_then(Value::as_str);
    let comment =
        pg_social::create_work_comment(pool, actor, work_id, parent_id, text).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(201, json!({ "comment": comment })))
}

fn delete_comment(
    pool: &PgRwPool,
    work_id: &str,
    comment_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let _ = require_visible_work_pg17(pool, work_id, Some(actor))?;
    let _ = pg_social::soft_delete_work_comment(pool, actor, work_id, comment_id)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, crate::http_types::json_ok()))
}

fn set_comment_like(
    pool: &PgRwPool,
    work_id: &str,
    comment_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let _ = require_visible_work_pg17(pool, work_id, Some(actor))?;
    let body = parse_json_no_store(req)?;
    let liked = parse_bool_flag(&body, &["liked"], "liked(boolean) 값이 필요해요.")?;
    let out = pg_social::set_comment_like(pool, actor, comment_id, liked).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

fn list_series(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let creator_uid = req
        .query_first("creatorUserId")
        .or_else(|| req.query_first("authorId"));
    let mut data = pg_social::list_public_series(pool, creator_uid, parse_query_i64(req, "limit"))
        .map_err(map_pg_rw_err)?;
    sanitize_creator_json(&mut data, false);
    let items = data.get("items").cloned().unwrap_or_else(|| json!([]));
    Ok(public_or_private_read_json(
        req,
        ctx,
        &json!({ "series": items }),
    ))
}

fn create_series(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let body = parse_json_no_store(req)?;
    let title = body
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("시리즈 제목이 필요해요.")))?;
    let created = pg_social::create_series(
        pool,
        actor,
        pg_social::SeriesCreateInput {
            author: body
                .get("author")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            avatar: body
                .get("avatar")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            title: title.to_string(),
            description: body
                .get("description")
                .or_else(|| body.get("synopsis"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            cover: body
                .get("cover")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            tags: body
                .get("tags")
                .filter(|v| v.is_array())
                .cloned()
                .unwrap_or_else(|| json!([])),
            status: body
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("ongoing")
                .to_string(),
            showcase_enabled: body
                .get("showcaseEnabled")
                .and_then(Value::as_bool)
                .unwrap_or(false),
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(201, json!({ "series": created })))
}

fn list_challenges(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let mut data = pg_social::list_challenges(pool, parse_query_i64(req, "limit"))
        .map_err(map_pg_rw_err)?;
    sanitize_creator_json(&mut data, false);
    let items = data.get("items").cloned().unwrap_or_else(|| json!([]));
    Ok(public_or_private_read_json(
        req,
        ctx,
        &json!({ "challenges": items }),
    ))
}

fn get_challenge(
    pool: &PgRwPool,
    key: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let data = pg_social::list_challenges(pool, Some(100)).map_err(map_pg_rw_err)?;
    let found = data
        .get("items")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter()
                .find(|item| item.get("slug").and_then(Value::as_str) == Some(key))
        })
        .cloned()
        .ok_or_else(|| with_no_store_err(ApiError::not_found("챌린지를 찾지 못했어요.")))?;
    let mut clean = found;
    sanitize_creator_json(&mut clean, false);
    Ok(public_or_private_read_json(req, ctx, &clean))
}

fn get_creator_profile(
    pool: &PgRwPool,
    target_uid: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let viewer = optional_viewer(ctx);
    let profile = if viewer == Some(target_uid) {
        match pg_works::get_owner_creator_profile(pool, target_uid) {
            Ok(Some(p)) => p,
            Ok(None) => pg_works::get_public_creator_profile(pool, target_uid)
                .map_err(map_pg_rw_err)?,
            Err(PgRwError::NotFound(_)) => {
                return Err(with_no_store_err(ApiError::not_found(
                    "창작자 프로필을 찾을 수 없어요.",
                )))
            }
            Err(err) => return Err(map_pg_rw_err(err)),
        }
    } else {
        pg_works::get_public_creator_profile(pool, target_uid).map_err(map_pg_rw_err)?
    };
    Ok(clean_json_resp(200, profile))
}

fn update_comment(pool: &PgRwPool, work_id: &str, comment_id: &str, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let _ = require_visible_work_pg17(pool, work_id, Some(actor))?;
    let body = parse_json_no_store(req)?;
    let text = body.get("text").and_then(Value::as_str).ok_or_else(|| with_no_store_err(ApiError::bad_request("댓글 내용이 필요해요.")))?;
    let comment = pg_social::update_work_comment(pool, actor, work_id, comment_id, text).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, json!({ "comment": comment })))
}

fn list_shared_assets(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext, catalog: bool) -> Result<HttpResponse, ApiError> {
    let filter = pg_shared_assets::SharedAssetListFilter {
        mine: req.query_first("mine") == Some("1"),
        limit: parse_query_i64(req, "limit"),
        offset: parse_query_i64(req, "offset"),
        search: req.query_first("search").map(str::to_string),
        tag: req.query_first("tag").map(str::to_string),
        license: req.query_first("license").map(str::to_string),
        kind: req.query_first("kind").map(str::to_string),
        sort: req.query_first("sort").map(str::to_string),
    };
    let viewer = optional_viewer(ctx);
    let out = if catalog { pg_shared_assets::list_shared_asset_catalog(pool, viewer, filter) } else { pg_shared_assets::list_shared_assets(pool, viewer, filter) }.map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

fn publish_shared_asset(pool: &PgRwPool, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let body = parse_json_no_store(req)?;
    let req_i32 = |k: &str| opt_i32(&body, k).ok_or_else(|| with_no_store_err(ApiError::bad_request("이미지 크기 값이 필요해요.")));
    let req_s = |k: &str| opt_str(&body, k).ok_or_else(|| with_no_store_err(ApiError::bad_request("필수 소재 입력값이 비어 있어요.")));
    let input = pg_shared_assets::PublishSharedAssetInput {
        name: req_s("name")?,
        description: body.get("description").and_then(Value::as_str).unwrap_or("").to_string(),
        tags: body.get("tags").cloned().unwrap_or_else(|| json!([])),
        data_url: req_s("dataUrl")?,
        width: req_i32("width")?,
        height: req_i32("height")?,
        preview_data_url: req_s("previewDataUrl")?,
        preview_width: req_i32("previewWidth")?,
        preview_height: req_i32("previewHeight")?,
        kind: opt_str(&body, "kind").unwrap_or_else(|| "image".to_string()),
        license: req_s("license")?,
        attribution_text: body.get("attributionText").and_then(Value::as_str).unwrap_or("").to_string(),
        contains_ai: body.get("containsAi").and_then(Value::as_bool).unwrap_or(false),
        rights_confirmed: body.get("rightsConfirmed").and_then(Value::as_bool) == Some(true),
    };
    let out = pg_shared_assets::publish_shared_asset(pool, actor, input).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(201, out))
}

fn update_series(pool: &PgRwPool, id: &str, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let body = parse_json_no_store(req)?;
    let patch = pg_series::SeriesPatchInput {
        title: body.get("title").and_then(Value::as_str).map(str::to_string),
        description: body.get("description").or_else(|| body.get("synopsis")).and_then(Value::as_str).map(str::to_string),
        cover: body.get("cover").and_then(Value::as_str).map(str::to_string),
        tags: body.get("tags").cloned(),
        status: body.get("status").and_then(Value::as_str).map(str::to_string),
        showcase_enabled: body.get("showcaseEnabled").and_then(Value::as_bool),
    };
    let out = pg_series::update_series(pool, actor, id, patch).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

fn set_follow(
    pool: &PgRwPool,
    target_uid: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let body = parse_json_no_store(req)?;
    let follow = parse_bool_flag(
        &body,
        &["following", "follow"],
        "following(boolean) 값이 필요해요.",
    )?;
    let out = pg_social::set_follow(pool, actor, target_uid, follow).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}
