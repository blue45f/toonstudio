#![forbid(unsafe_code)]
//! 창작 스튜디오 협업 확장 27개 비실시간 라우트 PG17 직접 읽기/쓰기 핸들러.
//! - `reviewToken`은 `create_review_link` 최초 발급 응답에만 포함하며, 목록·폐기 응답에는 절대 노출하지 않는다.
//! - `tokenHash`·`payoutHandle`·`objectPath`·`deleteToken`·`passwordHash`·`invitationId`는 외부 투영 금지다.

use std::collections::HashSet;

use serde_json::{json, Value};

use super::pg17_ext_comments;
use super::pg17_shared::{
    clean_json_resp, collapsed_segments, kw, load_work_access_pg17, map_pg_rw_err,
    not_yet_ported_503, parse_json_no_store, parse_query_i64, private_no_store_json,
    require_actor_403, require_pg_pool, sanitize_creator_json, with_no_store_err,
};
use super::production::{
    capabilities_json, empty_personal_kit_doc, empty_production_doc,
    protected_production_operation, validate_personal_kit_doc, validate_production_document,
};
use super::review_links::{parse_feedback_anchor, project_work_pages, validate_review_token};
use super::{collab_ops, is_opaque_id};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator::production_and_workflow as pg_prod;
use crate::pg_rw::creator::review_links as pg_rl;
use crate::pg_rw::PgRwPool;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = collapsed_segments(&req.path);
    use HttpMethod::{Get, Head, Post, Put};
    let m = &req.method;

    // 4~6. collab_ops (4 routes): offline-owner-receipt, auth-ticket, ice
    match (m, segs.as_slice()) {
        (Get | Head, [a, b, c, id, e, f, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "document")
                && kw(g, "offline-owner-receipt") =>
        {
            return collab_ops::issue_offline_owner_receipt(state, id, req, ctx).map(Some);
        }
        (Post, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "studio-live") && kw(d, "auth-ticket") =>
        {
            return collab_ops::issue_studio_live_auth_ticket(state, req, ctx).map(Some);
        }
        (Get | Head, [a, b, c, id, e, f])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "screen-share")
                && kw(f, "ice") =>
        {
            return collab_ops::issue_ice_policy(state, id, "screen-share", ctx).map(Some);
        }
        (Get | Head, [a, b, c, id, e, f])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "voice") && kw(f, "ice") =>
        {
            return collab_ops::issue_ice_policy(state, id, "voice", ctx).map(Some);
        }
        _ => {}
    }

    let pool = require_pg_pool(state)?;
    match (m, segs.as_slice()) {
        // 1. 제작 운영 워크스페이스 · Personal Kit · 외부 검수 링크 (9)
        (Get | Head, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "production") =>
        {
            get_workspace(pool, id, ctx).map(Some)
        }
        (Put, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "production") =>
        {
            save_workspace(pool, id, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "studio") && kw(d, "personal-kit") =>
        {
            get_personal_kit(pool, ctx).map(Some)
        }
        (Put, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "studio") && kw(d, "personal-kit") =>
        {
            save_personal_kit(pool, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "review-links") =>
        {
            list_review_links(pool, id, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "review-links") =>
        {
            create_review_link(pool, id, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, link_id, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "review-links")
                && kw(g, "revoke") =>
        {
            revoke_review_link(pool, id, link_id, ctx).map(Some)
        }
        (Get | Head, [a, b, c, _tok])
            if kw(a, "api") && kw(b, "creator") && kw(c, "review") =>
        {
            Err(not_yet_ported_503(
                "외부 검토 링크 열람은 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Post, [a, b, c, tok, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "review") && kw(e, "feedback") =>
        {
            add_external_review_feedback(pool, tok, req, ctx).map(Some)
        }

        // 2. 팀 검수 댓글 (10)
        (Get | Head, [a, b, c, id, e, f])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments") =>
        {
            pg17_ext_comments::list_threads(pool, id, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, f])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments") =>
        {
            pg17_ext_comments::create_thread(pool, id, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, f, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments")
                && kw(g, "read") =>
        {
            pg17_ext_comments::mark_all_read(pool, id, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e, f, tid])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments") =>
        {
            pg17_ext_comments::get_thread(pool, id, tid, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, f, tid, h])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments")
                && kw(h, "replies") =>
        {
            pg17_ext_comments::add_reply(pool, id, tid, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, f, tid, h])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments")
                && kw(h, "resolve") =>
        {
            pg17_ext_comments::transition_thread(pool, id, tid, true, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, f, tid, h])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments")
                && kw(h, "reopen") =>
        {
            pg17_ext_comments::transition_thread(pool, id, tid, false, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, f, tid, h])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments")
                && kw(h, "reanchor") =>
        {
            pg17_ext_comments::reanchor_thread(pool, id, tid, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, f, tid, h])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments")
                && kw(h, "visibility") =>
        {
            pg17_ext_comments::set_visibility(pool, id, tid, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, f, tid, h])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "team")
                && kw(f, "comments")
                && kw(h, "read") =>
        {
            pg17_ext_comments::mark_read(pool, id, tid, ctx).map(Some)
        }

        // 3. 직무 워크스페이스 · 일괄 프로필 · 디렉터리 (4)
        (Get | Head, [a, b, c, pk])
            if kw(a, "api") && kw(b, "creator") && kw(c, "role-workspaces") =>
        {
            super::pg17_ext_scoped::get_role_workspace(pool, pk, ctx).map(Some)
        }
        (Put, [a, b, c, pk]) if kw(a, "api") && kw(b, "creator") && kw(c, "role-workspaces") => {
            super::pg17_ext_scoped::save_role_workspace(pool, pk, req, ctx).map(Some)
        }
        (Post, [a, b, c, d])
            if kw(a, "api") && kw(b, "creator") && kw(c, "role-profiles") && kw(d, "batch") =>
        {
            let _ = require_actor_403(ctx)?;
            Err(not_yet_ported_503(
                "직무 공개 프로필 일괄 조회는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }
        (Get | Head, [a, b, c])
            if kw(a, "api") && kw(b, "creator") && kw(c, "role-directory") =>
        {
            Err(not_yet_ported_503(
                "직무 디렉터리는 PG17 저장소 인터페이스를 준비 중이에요.",
            ))
        }

        // 7. 제한 편집 정책 (2)
        (Get | Head, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "scoped-write") =>
        {
            super::pg17_ext_scoped::read_scoped_write(pool, id, ctx).map(Some)
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "scoped-write") =>
        {
            super::pg17_ext_scoped::manage_scoped_write(pool, id, req, ctx).map(Some)
        }

        // 8. 검수 작업 완료 영수증 (2)
        (Get | Head, [a, b, c, id, e, task_id, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "production-tasks")
                && kw(g, "review-completion") =>
        {
            super::pg17_ext_scoped::read_review_task_completion(pool, id, task_id, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, task_id, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "production-tasks")
                && kw(g, "review-completion") =>
        {
            super::pg17_ext_scoped::complete_review_task(pool, id, task_id, req, ctx).map(Some)
        }

        _ => Ok(None),
    }
}

fn get_workspace(
    pool: &PgRwPool,
    work_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.view {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품의 제작 운영 정보를 볼 권한이 없어요.",
        )));
    }
    let existing = pg_prod::get_production_workspace(pool, actor, work_id).map_err(map_pg_rw_err)?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let out = match existing {
        Some(row) => {
            let doc = row.get("document").cloned().unwrap_or_else(|| {
                empty_production_doc(work_id, &work.title, &now_iso)
            });
            json!({
                "workId": work_id,
                "revision": row.get("revision"),
                "updatedAt": row.get("updatedAt"),
                "capabilities": capabilities_json(work.access),
                "document": doc,
            })
        }
        None => json!({
            "workId": work_id,
            "revision": 0,
            "updatedAt": now_iso,
            "capabilities": capabilities_json(work.access),
            "document": empty_production_doc(work_id, &work.title, &now_iso),
        }),
    };
    Ok(clean_json_resp(200, out))
}

fn save_workspace(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.edit {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품의 제작 운영 정보를 편집할 권한이 없어요.",
        )));
    }
    let body = parse_json_no_store(req)?;
    let obj = body.as_object().ok_or_else(|| {
        with_no_store_err(ApiError::bad_request(
            "제작 운영 저장 요청 형식이 올바르지 않아요.",
        ))
    })?;
    if obj
        .keys()
        .any(|k| !matches!(k.as_str(), "baseRevision" | "document"))
    {
        return Err(with_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let base_rev = obj
        .get("baseRevision")
        .and_then(Value::as_i64)
        .filter(|&r| (0..=i32::MAX as i64).contains(&r))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("baseRevision을 확인해 주세요.")))?
        as i32;
    let mut doc = obj
        .get("document")
        .cloned()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("document가 필요해요.")))?;
    validate_production_document(work_id, &doc).map_err(with_no_store_err)?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    if !work.access.manage_members {
        let current = pg_prod::get_production_workspace(pool, actor, work_id)
            .map_err(map_pg_rw_err)?
            .and_then(|r| r.get("document").cloned())
            .unwrap_or_else(|| empty_production_doc(work_id, &work.title, &now_iso));
        if let Some(msg) = protected_production_operation(&current, &doc) {
            return Err(with_no_store_err(ApiError::forbidden(msg)));
        }
    }
    let saved = pg_prod::save_production_workspace(pool, actor, work_id, base_rev, doc.clone())
        .map_err(map_pg_rw_err)?;
    let next_rev = saved.get("revision").and_then(Value::as_i64).unwrap_or(1);
    if let Some(d_obj) = doc.as_object_mut() {
        d_obj.insert("revision".into(), json!(next_rev));
        d_obj.insert("scopeKey".into(), json!(format!("work:{work_id}")));
        d_obj.insert(
            "updatedAt".into(),
            saved
                .get("updatedAt")
                .cloned()
                .unwrap_or_else(|| json!(now_iso)),
        );
        d_obj.insert("inviteToken".into(), Value::Null);
    }
    Ok(clean_json_resp(
        200,
        json!({
            "workId": work_id,
            "revision": next_rev,
            "updatedAt": saved.get("updatedAt"),
            "capabilities": capabilities_json(work.access),
            "document": doc,
        }),
    ))
}

fn get_personal_kit(pool: &PgRwPool, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let existing = pg_prod::get_personal_kit(pool, actor).map_err(map_pg_rw_err)?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let out = match existing {
        Some(row) => {
            let doc = row
                .get("document")
                .cloned()
                .unwrap_or_else(|| empty_personal_kit_doc(&now_iso));
            json!({
                "revision": row.get("revision"),
                "updatedAt": row.get("updatedAt"),
                "document": doc,
            })
        }
        None => json!({
            "revision": 0,
            "updatedAt": now_iso,
            "document": empty_personal_kit_doc(&now_iso),
        }),
    };
    Ok(clean_json_resp(200, out))
}

fn save_personal_kit(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let body = parse_json_no_store(req)?;
    let obj = body.as_object().ok_or_else(|| {
        with_no_store_err(ApiError::bad_request(
            "Personal Kit 요청 형식이 올바르지 않아요.",
        ))
    })?;
    if obj
        .keys()
        .any(|k| !matches!(k.as_str(), "baseRevision" | "document"))
    {
        return Err(with_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let base_rev = obj
        .get("baseRevision")
        .and_then(Value::as_i64)
        .filter(|&r| (0..=i32::MAX as i64).contains(&r))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("baseRevision을 확인해 주세요.")))?
        as i32;
    let mut doc = obj
        .get("document")
        .cloned()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("document가 필요해요.")))?;
    validate_personal_kit_doc(&doc).map_err(with_no_store_err)?;
    let saved = pg_prod::save_personal_kit(pool, actor, base_rev, doc.clone())
        .map_err(map_pg_rw_err)?;
    if let (Some(updated_at), Some(d_obj)) = (saved.get("updatedAt"), doc.as_object_mut()) {
        d_obj.insert("updatedAt".into(), updated_at.clone());
    }
    Ok(clean_json_resp(
        200,
        json!({
            "revision": saved.get("revision"),
            "updatedAt": saved.get("updatedAt"),
            "document": doc,
        }),
    ))
}

fn list_review_links(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.manage_members {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품의 외부 검토 링크를 관리할 권한이 없어요.",
        )));
    }
    let data = pg_rl::list_work_review_links(pool, actor, work_id, parse_query_i64(req, "limit"))
        .map_err(map_pg_rw_err)?;
    let items = data.get("items").cloned().unwrap_or_else(|| json!([]));
    Ok(clean_json_resp(200, items))
}

fn create_review_link(
    pool: &PgRwPool,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.manage_members {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품의 외부 검토 링크를 관리할 권한이 없어요.",
        )));
    }
    let body = parse_json_no_store(req)?;
    let obj = body.as_object().ok_or_else(|| {
        with_no_store_err(ApiError::bad_request("검토 링크 생성 요청을 확인해 주세요."))
    })?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "role" | "pageIds" | "watermark" | "allowDownload" | "expiresInHours"
        )
    }) {
        return Err(with_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let role = obj
        .get("role")
        .and_then(Value::as_str)
        .filter(|r| matches!(*r, "viewer" | "commenter"))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "역할은 viewer 또는 commenter여야 해요.",
            ))
        })?;
    let raw_pages = obj
        .get("pageIds")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= pg_rl::MAX_REVIEW_LINK_PAGES)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("pageIds 배열이 필요해요.")))?;
    let mut seen = HashSet::with_capacity(raw_pages.len());
    let mut page_ids = Vec::with_capacity(raw_pages.len());
    for p in raw_pages {
        let pid = p
            .as_str()
            .filter(|s| is_opaque_id(s, 160))
            .ok_or_else(|| with_no_store_err(ApiError::bad_request("페이지 식별자를 확인해 주세요.")))?;
        if !seen.insert(pid) {
            return Err(with_no_store_err(ApiError::bad_request(
                "검토 페이지를 중복 지정할 수 없어요.",
            )));
        }
        page_ids.push(pid.to_string());
    }
    let available: HashSet<String> = project_work_pages(&work.raw)
        .into_iter()
        .map(|(pid, _, _)| pid)
        .collect();
    if page_ids.iter().any(|pid| !available.contains(pid)) {
        return Err(with_no_store_err(ApiError::bad_request(
            "선택한 검토 페이지가 현재 작품에 없거나 더 이상 존재하지 않아요.",
        )));
    }
    let watermark = obj
        .get("watermark")
        .and_then(Value::as_bool)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("watermark 설정이 필요해요.")))?;
    let allow_download = obj
        .get("allowDownload")
        .and_then(Value::as_bool)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("allowDownload 설정이 필요해요.")))?;
    let expires_in_hours = obj
        .get("expiresInHours")
        .and_then(Value::as_u64)
        .filter(|&h| (1..=720).contains(&h))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request("만료 시간은 1..=720시간이어야 해요."))
        })?;
    let expires_at_iso = format_iso8601_utc(unix_timestamp_ms().saturating_add(expires_in_hours * 3_600_000));
    let mut created = pg_rl::create_review_link(
        pool,
        actor,
        pg_rl::CreateReviewLinkInput {
            work_id: work_id.to_string(),
            role: role.to_string(),
            page_ids: Value::Array(page_ids.into_iter().map(Value::String).collect()),
            watermark,
            allow_download,
            expires_at_iso,
        },
    )
    .map_err(map_pg_rw_err)?;
    // reviewToken은 최초 발급 응답에서만 1회 반환한다(tokenHash 등 금지 필드는 제거).
    sanitize_creator_json(&mut created, true);
    Ok(private_no_store_json(201, &created))
}

fn revoke_review_link(
    pool: &PgRwPool,
    work_id: &str,
    link_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_403(ctx)?;
    let work = load_work_access_pg17(pool, work_id, actor)?
        .ok_or_else(|| with_no_store_err(ApiError::not_found("작품을 찾을 수 없어요.")))?;
    if !work.access.manage_members {
        return Err(with_no_store_err(ApiError::forbidden(
            "이 작품의 외부 검토 링크를 관리할 권한이 없어요.",
        )));
    }
    let revoked = pg_rl::revoke_review_link(pool, actor, work_id, link_id).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, revoked))
}

fn add_external_review_feedback(
    pool: &PgRwPool,
    token: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _ = validate_review_token(token).map_err(with_no_store_err)?;
    let parsed = parse_json_no_store(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("검토 의견 형식이 올바르지 않아요.")))?;
    if obj
        .keys()
        .any(|k| !matches!(k.as_str(), "kind" | "reviewerName" | "anchor" | "body"))
    {
        return Err(with_no_store_err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        )));
    }
    let kind = obj
        .get("kind")
        .and_then(Value::as_str)
        .filter(|k| matches!(*k, "comment" | "approve" | "reject"))
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("검토 의견 종류를 확인해 주세요.")))?;
    let reviewer_raw = obj
        .get("reviewerName")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 112)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("검토자 이름을 입력해 주세요.")))?;
    let body_text = obj
        .get("body")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| s.chars().count() <= pg_rl::MAX_FEEDBACK_BODY_CHARS)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("검토 의견 내용을 확인해 주세요.")))?;
    if kind != "approve" && body_text.is_empty() {
        return Err(with_no_store_err(ApiError::bad_request(
            "댓글 또는 반려 사유를 입력해 주세요.",
        )));
    }
    let anchor = parse_feedback_anchor(obj.get("anchor")).map_err(with_no_store_err)?;
    let reviewer_user_id = ctx.auth_user.as_ref().map(|s| s.user_id.clone());
    let reviewer_name = if reviewer_user_id.is_some() {
        reviewer_raw.to_string()
    } else {
        format!("(미인증) {reviewer_raw}")
    };
    let created = pg_rl::submit_review_feedback(
        pool,
        pg_rl::ReviewFeedbackInput {
            raw_token: token.to_string(),
            kind: kind.to_string(),
            reviewer_name: reviewer_name.clone(),
            reviewer_user_id,
            anchor: anchor.clone(),
            body: body_text.to_string(),
        },
    )
    .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(
        201,
        json!({
            "id": created.get("id"),
            "kind": created.get("kind"),
            "reviewerName": reviewer_name,
            "anchor": anchor,
            "body": body_text,
            "createdAt": created.get("createdAt"),
        }),
    ))
}

