#![forbid(unsafe_code)]
//! 창작 스튜디오 팀·작품 댓글·공유 소재·시리즈·챌린지·팔로우 피드(39개 라우트) PG17 직접 핸들러.

use serde_json::{json, Value};

use super::pg17_shared::{
    clean_json_resp, kw, load_work_access_pg17, map_pg_rw_err, not_yet_ported_503, optional_viewer,
    parse_bool_flag, parse_json_no_store, parse_query_i64, public_or_private_read_json,
    require_actor_401, require_visible_work_pg17, sanitize_creator_json, with_no_store_err,
};
use super::pg17_works::merge_work_payload;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator::collaborators as pg_collab;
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
        (Patch, [a, b, c, _id, e, _cid])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "comments") =>
        {
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "작품 댓글 수정은 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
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
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "team")
                && (kw(d, "invitations") || kw(d, "works")) =>
        {
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "내 팀 초대·협업 작품 목록은 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }

        // 공유 소재 카탈로그·검수 (10)
        (Get | Head, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "assets") => {
            Err(not_yet_ported_503(
                "공유 소재 목록 조회는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(d, "catalog") =>
        {
            Err(not_yet_ported_503(
                "공유 소재 카탈로그는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(d, "moderation") =>
        {
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "공유 소재 검수 목록은 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Post, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "assets") => {
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "공유 소재 게시는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Post, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(d, "generate") =>
        {
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "소재 생성은 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Get | Head, [a, b, c, _id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(e, "content") =>
        {
            Err(not_yet_ported_503(
                "공유 소재 본문 조회는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Delete, [a, b, c, _id]) if kw(a, "api") && kw(b, "creator") && kw(c, "assets") => {
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "공유 소재 삭제는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Post, [a, b, c, _id, e])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "assets")
                && (kw(e, "report") || kw(e, "use")) =>
        {
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "공유 소재 신고·사용 기록은 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Patch, [a, b, c, _id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "assets") && kw(e, "moderation") =>
        {
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "공유 소재 검수 상태 변경은 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }

        // 시리즈 (7)
        (Get | Head, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "series") => {
            list_series(pool, req, ctx).map(Some)
        }
        (Post, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "series") => {
            create_series(pool, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, _id]) if kw(a, "api") && kw(b, "creator") && kw(c, "series") => {
            Err(not_yet_ported_503(
                "시리즈 상세 조회는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Patch | Delete, [a, b, c, _id])
            if kw(a, "api") && kw(b, "creator") && kw(c, "series") =>
        {
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "시리즈 수정·삭제는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Get | Head, [a, b, c, _sid, e])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "series")
                && (kw(e, "scheduled-publications") || kw(e, "stats")) =>
        {
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "시리즈 예약 발행·통계는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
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
            Err(not_yet_ported_503(
                "창작자 디렉터리 검색은 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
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
            let _ = require_actor_401(ctx)?;
            Err(not_yet_ported_503(
                "팔로잉 피드는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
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
                "document": work.get("doc").cloned().unwrap_or_else(|| json!({})),
                "updatedBy": work.get("userId"),
                "updatedAt": work.get("updatedAt"),
            }),
        ))
    }
}

fn patch_team_doc(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = require_visible_work_pg17(pool, work_id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden(
            "공동 문서를 수정할 권한이 없어요.",
        )));
    }
    let body = parse_json_no_store(req)?;
    let expected_rev = body
        .get("expectedRevision")
        .or_else(|| body.get("baseRevision"))
        .and_then(Value::as_i64)
        .and_then(|v| i32::try_from(v).ok())
        .or_else(|| {
            work.get("revision")
                .and_then(Value::as_i64)
                .and_then(|v| i32::try_from(v).ok())
        })
        .unwrap_or(1);
    let doc = body
        .get("document")
        .cloned()
        .unwrap_or_else(|| body.clone());
    let payload = merge_work_payload(&work, &json!({ "doc": doc }));
    let updated = pg_works::update_work_with_revision(pool, actor, work_id, expected_rev, payload)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(
        200,
        json!({
            "workId": work_id,
            "version": updated.get("revision"),
            "updatedBy": actor,
            "updatedAt": updated.get("updatedAt"),
        }),
    ))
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
    Ok(clean_json_resp(200, json!({ "ok": true })))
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
