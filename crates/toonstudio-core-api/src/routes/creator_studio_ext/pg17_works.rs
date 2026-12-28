#![forbid(unsafe_code)]
//! 창작 스튜디오 작품·리비전·미디어·릴리스·외부 발행·임시 협업 방(25개 라우트) PG17 직접 핸들러.

use serde_json::{json, Value};

use super::pg17_shared::{
    clean_json_resp, map_pg_rw_err, optional_viewer, parse_bool_flag, parse_json_no_store,
    parse_optional_json_no_store, parse_query_i64, require_actor_401, require_visible_work_pg17,
    with_no_store_err,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator::publishing_and_social as pg_pub;
use crate::pg_rw::creator::social_engagement as pg_social;
use crate::pg_rw::creator::works_and_revisions::{self as pg_works, WorkPayload};
use crate::pg_rw::creator::assets_and_bundles as pg_assets;
use crate::pg_rw::studio_team_trash as pg_trash;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn dispatch_works(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    use HttpMethod::{Delete, Get, Head, Patch, Post};
    let m = &req.method;
    let kw = super::pg17_shared::kw;
    match (m, segs) {
        (Get | Head, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "works") => {
            list_works(pool, req, ctx).map(Some)
        }
        (Post, [a, b, c]) if kw(a, "api") && kw(b, "creator") && kw(c, "works") => {
            create_work(pool, req, ctx).map(Some)
        }
        (Post, [a, b, c, d])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "draft-collaboration")
                && kw(d, "rooms") =>
        {
            super::pg17_works_publishing::provision_draft_room(pool, req, ctx).map(Some)
        }
        (Post, [a, b, c, d, room_id, f])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "draft-collaboration")
                && kw(d, "rooms")
                && kw(f, "promote") =>
        {
            super::pg17_works_publishing::promote_draft_room(pool, room_id, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id]) if kw(a, "api") && kw(b, "creator") && kw(c, "works") => {
            get_work(pool, id, ctx).map(Some)
        }
        (Patch, [a, b, c, id]) if kw(a, "api") && kw(b, "creator") && kw(c, "works") => {
            update_work(pool, id, req, ctx).map(Some)
        }
        (Delete, [a, b, c, id]) if kw(a, "api") && kw(b, "creator") && kw(c, "works") => {
            delete_work(pool, id, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e, f, digest])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "media")
                && kw(f, "cover") =>
        {
            get_work_media(pool, id, digest, None, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e, f, page_idx, digest])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "media")
                && kw(f, "pages") =>
        {
            get_work_media(pool, id, digest, Some(page_idx), ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "revisions") =>
        {
            list_revisions(pool, id, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e, rev])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "revisions") =>
        {
            get_revision(pool, id, rev, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e, rev, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "revisions")
                && kw(g, "comparison") =>
        {
            compare_revision(pool, id, rev, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, rev, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "revisions")
                && kw(g, "restore") =>
        {
            restore_revision(pool, id, rev, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "like") =>
        {
            set_work_like(pool, id, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "bookmark") =>
        {
            set_work_bookmark(pool, id, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "report") =>
        {
            report_work(pool, id, req, ctx).map(Some)
        }
        (Get | Head, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "releases") =>
        {
            super::pg17_works_publishing::list_releases(pool, id, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "releases") =>
        {
            super::pg17_works_publishing::create_release(pool, id, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, rid, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "releases")
                && kw(g, "decide") =>
        {
            super::pg17_works_publishing::decide_release(pool, id, rid, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, rid, g])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "releases")
                && kw(g, "publish") =>
        {
            super::pg17_works_publishing::publish_release(pool, id, rid, req, ctx).map(Some)
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api") && kw(b, "creator") && kw(c, "works") && kw(e, "unpublish") =>
        {
            super::pg17_works_publishing::unpublish_work(pool, id, ctx).map(Some)
        }
        (Post, [a, b, c, id, e, f])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "scheduled-publication")
                && kw(f, "cancel") =>
        {
            let actor = require_actor_401(ctx)?;
            let out = pg_pub::cancel_scheduled_publication(pool, actor, id).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }
        (Get | Head, [a, b, c, id, e])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "external-publications") =>
        {
            let viewer = optional_viewer(ctx);
            let _ = require_visible_work_pg17(pool, id, viewer)?;
            let out = pg_pub::list_external_publications(
                pool,
                id,
                viewer,
                parse_query_i64(req, "limit"),
            )
            .map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }
        (Post, [a, b, c, id, e])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "external-publications") =>
        {
            super::pg17_works_publishing::save_external_pub(pool, id, req, ctx).map(Some)
        }
        (Delete, [a, b, c, id, e, pid])
            if kw(a, "api")
                && kw(b, "creator")
                && kw(c, "works")
                && kw(e, "external-publications") =>
        {
            let actor = require_actor_401(ctx)?;
            let out =
                pg_pub::remove_external_publication(pool, actor, id, pid).map_err(map_pg_rw_err)?;
            Ok(Some(clean_json_resp(200, out)))
        }
        _ => Ok(None),
    }
}

pub(super) fn opt_str(body: &Value, key: &str) -> Option<String> {
    body.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub(super) fn opt_i32(body: &Value, key: &str) -> Option<i32> {
    body.get(key)
        .and_then(Value::as_i64)
        .and_then(|v| i32::try_from(v).ok())
}

fn build_create_payload(body: &Value) -> Result<WorkPayload, ApiError> {
    let title = body
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("작품 제목이 필요해요.")))?;
    let description = body
        .get("description")
        .or_else(|| body.get("synopsis"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let format = body
        .get("format")
        .and_then(Value::as_str)
        .unwrap_or("cuttoon")
        .to_string();
    let status = body
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("draft")
        .to_string();
    let tags = body
        .get("tags")
        .filter(|v| v.is_array())
        .cloned()
        .unwrap_or_else(|| json!([]));
    let pages = body
        .get("pages")
        .filter(|v| v.is_array())
        .cloned()
        .unwrap_or_else(|| json!([]));
    let doc = body
        .get("doc")
        .or_else(|| body.get("content"))
        .filter(|v| v.is_object())
        .cloned()
        .unwrap_or_else(|| json!({}));
    Ok(WorkPayload {
        title_id: opt_str(body, "titleId"),
        title: title.to_string(),
        description,
        cover: body
            .get("cover")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        tags,
        format,
        pages,
        doc,
        status,
        series_id: opt_str(body, "seriesId"),
        episode_no: opt_i32(body, "episodeNo"),
        challenge_id: opt_str(body, "challengeId"),
        remix_from_id: opt_str(body, "remixFromId"),
    })
}

pub(super) fn merge_work_payload(existing: &Value, body: &Value) -> WorkPayload {
    let pick_str = |k: &str, alt: Option<&str>| -> String {
        body.get(k)
            .or_else(|| alt.and_then(|a| body.get(a)))
            .and_then(Value::as_str)
            .or_else(|| existing.get(k).and_then(Value::as_str))
            .unwrap_or("")
            .to_string()
    };
    let pick_opt_str = |k: &str| -> Option<String> {
        if let Some(v) = body.get(k) {
            v.as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        } else {
            opt_str(existing, k)
        }
    };
    let tags = body
        .get("tags")
        .filter(|v| v.is_array())
        .or_else(|| existing.get("tags").filter(|v| v.is_array()))
        .cloned()
        .unwrap_or_else(|| json!([]));
    let pages = body
        .get("pages")
        .filter(|v| v.is_array())
        .or_else(|| existing.get("pages").filter(|v| v.is_array()))
        .cloned()
        .unwrap_or_else(|| json!([]));
    let doc = body
        .get("doc")
        .or_else(|| body.get("content"))
        .filter(|v| v.is_object())
        .or_else(|| existing.get("doc").filter(|v| v.is_object()))
        .cloned()
        .unwrap_or_else(|| json!({}));
    let format = body
        .get("format")
        .and_then(Value::as_str)
        .or_else(|| existing.get("format").and_then(Value::as_str))
        .unwrap_or("cuttoon")
        .to_string();
    let status = body
        .get("status")
        .and_then(Value::as_str)
        .or_else(|| existing.get("status").and_then(Value::as_str))
        .unwrap_or("draft")
        .to_string();
    let episode_no = if body.get("episodeNo").is_some() {
        opt_i32(body, "episodeNo")
    } else {
        opt_i32(existing, "episodeNo")
    };
    WorkPayload {
        title_id: pick_opt_str("titleId"),
        title: pick_str("title", None),
        description: pick_str("description", Some("synopsis")),
        cover: pick_str("cover", None),
        tags,
        format,
        pages,
        doc,
        status,
        series_id: pick_opt_str("seriesId"),
        episode_no,
        challenge_id: pick_opt_str("challengeId"),
        remix_from_id: opt_str(existing, "remixFromId"),
    }
}

fn list_works(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let viewer = optional_viewer(ctx);
    let author_filter = req.query_first("authorId").map(str::trim).filter(|s| !s.is_empty());
    let status_filter = req.query_first("status").map(str::trim).filter(|s| !s.is_empty());
    let title_id = req.query_first("titleId").map(str::trim).filter(|s| !s.is_empty());
    let limit = parse_query_i64(req, "limit");
    let offset = parse_query_i64(req, "offset");
    let include_trashed = req.query_first("includeTrashed") == Some("true");
    let want_mine = status_filter == Some("draft")
        || author_filter.is_some_and(|a| viewer == Some(a));
    let data = if want_mine {
        let actor = require_actor_401(ctx)?;
        pg_works::list_my_works(pool, actor, include_trashed, limit, offset)
            .map_err(map_pg_rw_err)?
    } else {
        pg_works::list_public_works(pool, author_filter, title_id, limit, offset)
            .map_err(map_pg_rw_err)?
    };
    let items = data.get("items").cloned().unwrap_or_else(|| json!([]));
    Ok(clean_json_resp(
        200,
        json!({
            "works": items,
            "items": data.get("items").cloned().unwrap_or_else(|| json!([])),
            "limit": data.get("limit"),
            "offset": data.get("offset"),
        }),
    ))
}

fn create_work(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let body = parse_json_no_store(req)?;
    let payload = build_create_payload(&body)?;
    let created = pg_works::create_work(pool, actor, payload).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(201, json!({ "work": created })))
}

fn get_work(
    pool: &PgRwPool,
    id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let work = require_visible_work_pg17(pool, id, optional_viewer(ctx))?;
    Ok(clean_json_resp(200, json!({ "work": work })))
}

fn update_work(
    pool: &PgRwPool,
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let existing = require_visible_work_pg17(pool, id, Some(actor))?;
    if existing.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden(
            "작품을 수정할 권한이 없어요.",
        )));
    }
    let body = parse_json_no_store(req)?;
    let expected_rev = opt_i32(&body, "expectedRevision")
        .or_else(|| opt_i32(&body, "baseRevision"))
        .or_else(|| opt_i32(&existing, "revision"))
        .unwrap_or(1);
    let payload = merge_work_payload(&existing, &body);
    let updated = pg_works::update_work_with_revision(pool, actor, id, expected_rev, payload)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, json!({ "work": updated })))
}

fn delete_work(
    pool: &PgRwPool,
    id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let _ = pg_trash::trash_work(pool, actor, id).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, json!({ "ok": true })))
}

fn get_work_media(
    pool: &PgRwPool,
    id: &str,
    digest: &str,
    page_idx: Option<&str>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _ = require_visible_work_pg17(pool, id, optional_viewer(ctx))?;
    let expected_slot = match page_idx {
        None => "cover".to_string(),
        Some(raw) => {
            let parsed = raw
                .parse::<i32>()
                .ok()
                .filter(|idx| (0..=9_999).contains(idx) && raw == idx.to_string())
                .ok_or_else(|| {
                    with_no_store_err(ApiError::bad_request("페이지 번호가 올바르지 않아요."))
                })?;
            format!("page:{parsed}")
        }
    };
    let media = pg_assets::list_publication_media(pool, id, Some(200)).map_err(map_pg_rw_err)?;
    let matched = media
        .get("items")
        .and_then(Value::as_array)
        .and_then(|arr| {
            arr.iter().find(|item| {
                item.get("slot").and_then(Value::as_str) == Some(expected_slot.as_str())
                    && item.get("objectDigest").and_then(Value::as_str) == Some(digest)
            })
        })
        .cloned();
    let Some(entry) = matched else {
        return Err(with_no_store_err(ApiError::not_found(
            "작품 미디어를 찾을 수 없어요.",
        )));
    };
    let summary = match pg_assets::get_storage_object_summary(pool, "export", digest) {
        Ok(obj) => Some(obj),
        Err(PgRwError::NotFound(_) | PgRwError::BadRequest(_)) => None,
        Err(err) => return Err(map_pg_rw_err(err)),
    };
    Ok(clean_json_resp(
        200,
        json!({
            "workId": id,
            "digest": digest,
            "pageIndex": page_idx,
            "available": summary.is_some(),
            "media": entry,
            "object": summary,
        }),
    ))
}

fn parse_revision_i32(raw: &str) -> Result<i32, ApiError> {
    raw.parse::<i32>()
        .ok()
        .filter(|&r| r >= 1)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("유효하지 않은 리비전 번호예요.")))
}

fn list_revisions(
    pool: &PgRwPool,
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let work = require_visible_work_pg17(pool, id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden(
            "이력 조회 권한이 없어요.",
        )));
    }
    let data = pg_works::list_work_revisions(pool, actor, id, parse_query_i64(req, "limit"))
        .map_err(map_pg_rw_err)?;
    let revs = data.get("items").cloned().unwrap_or_else(|| json!([]));
    Ok(clean_json_resp(200, json!({ "revisions": revs })))
}

fn get_revision(
    pool: &PgRwPool,
    id: &str,
    rev_str: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let rev_num = parse_revision_i32(rev_str)?;
    let work = require_visible_work_pg17(pool, id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden(
            "이력 조회 권한이 없어요.",
        )));
    }
    let rev = pg_works::get_work_revision(pool, actor, id, rev_num).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, json!({ "revision": rev })))
}

fn compare_revision(
    pool: &PgRwPool,
    id: &str,
    rev_str: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let rev_num = parse_revision_i32(rev_str)?;
    let work = require_visible_work_pg17(pool, id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden(
            "비교 권한이 없어요.",
        )));
    }
    let rev = pg_works::get_work_revision(pool, actor, id, rev_num).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(
        200,
        json!({
            "workId": id,
            "targetRevision": rev.get("revision"),
            "currentRevision": work.get("revision"),
            "targetSnapshot": rev.get("snapshot"),
            "currentSnapshot": {
                "title": work.get("title"),
                "description": work.get("description"),
                "pages": work.get("pages"),
                "doc": work.get("doc"),
            },
        }),
    ))
}

fn restore_revision(
    pool: &PgRwPool,
    id: &str,
    rev_str: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let target_rev = parse_revision_i32(rev_str)?;
    let work = require_visible_work_pg17(pool, id, Some(actor))?;
    if work.get("userId").and_then(Value::as_str) != Some(actor) {
        return Err(with_no_store_err(ApiError::forbidden(
            "복원 권한이 없어요.",
        )));
    }
    let body = parse_optional_json_no_store(req)?;
    let expected_rev = opt_i32(&body, "baseRevision")
        .or_else(|| opt_i32(&body, "expectedRevision"))
        .or_else(|| opt_i32(&work, "revision"))
        .unwrap_or(1);
    let restored = pg_works::restore_work_revision(pool, actor, id, expected_rev, target_rev)
        .map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(
        200,
        json!({ "ok": true, "restoredFromRevision": target_rev, "work": restored }),
    ))
}

fn set_work_like(
    pool: &PgRwPool,
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let _ = require_visible_work_pg17(pool, id, Some(actor))?;
    let body = parse_json_no_store(req)?;
    let liked = parse_bool_flag(&body, &["liked"], "liked(boolean) 값이 필요해요.")?;
    let out = pg_social::set_work_like(pool, actor, id, liked).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

fn set_work_bookmark(
    pool: &PgRwPool,
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let _ = require_visible_work_pg17(pool, id, Some(actor))?;
    let body = parse_json_no_store(req)?;
    let bookmarked = parse_bool_flag(
        &body,
        &["bookmarked"],
        "bookmarked(boolean) 값이 필요해요.",
    )?;
    let out = pg_social::set_work_bookmark(pool, actor, id, bookmarked).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

fn report_work(
    pool: &PgRwPool,
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor_401(ctx)?;
    let _ = require_visible_work_pg17(pool, id, Some(actor))?;
    let body = parse_optional_json_no_store(req)?;
    let reason = body.get("reason").and_then(Value::as_str).unwrap_or("other");
    let details = body.get("details").and_then(Value::as_str).unwrap_or("");
    let out = pg_social::submit_work_report(pool, actor, id, reason, details).map_err(map_pg_rw_err)?;
    Ok(clean_json_resp(200, out))
}

