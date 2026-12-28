#![forbid(unsafe_code)]
//! 창작 스튜디오 작품·리비전·릴리스·외부 발행·임시 협업 방(`/api/creator/*`) 핸들러.

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::creator_studio_publishing::{
    cancel_scheduled_pub, create_release, decide_release, delete_external_pub, list_external_pubs,
    list_releases, promote_draft_room, provision_draft_room, publish_release, save_external_pub,
    unpublish_work,
};
use crate::routes::creator_studio_social;
use crate::routes::creator_studio_store::{
    can_edit_work, can_view_work, no_store_json, parse_json, project_work, require_user,
    CreatorStudioState, WorkRecord, WorkRevisionRecord,
};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

fn is_excluded_creator_subpath(path: &str) -> bool {
    path == "/api/creator/trash"
        || path.starts_with("/api/creator/trash/")
        || path == "/api/creator/uploads"
        || path.starts_with("/api/creator/uploads/")
        || path == "/api/creator/analytics"
        || path.starts_with("/api/creator/analytics/")
        || path == "/api/creator/marketplace"
        || path.starts_with("/api/creator/marketplace/")
}

/// `creator` PG17 도메인 활성화 시 `pg_rw::creator` 직접 R/W 경로로 위임하며,
/// 풀이 없거나 장애가 나면 인메모리 `state.creator_studio`로 폴백하지 않고 `503`으로 fail-closed 한다.
pub fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &crate::routes::CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if state.config.is_pg17_domain_enabled("creator") {
        return crate::routes::creator_studio_ext::handle_pg17_creator(state, req, ctx);
    }
    handle(req, ctx, state.storage.as_ref(), &state.creator_studio)
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CreatorStudioState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    if path != "/api/creator" && !path.starts_with("/api/creator/") {
        return Ok(None);
    }
    if is_excluded_creator_subpath(path) {
        return Ok(None);
    }

    match (&req.method, path) {
        (HttpMethod::Get, "/api/creator/works") => list_works(req, ctx, state).map(Some),
        (HttpMethod::Post, "/api/creator/works") => create_work(req, ctx, state).map(Some),
        (HttpMethod::Post, "/api/creator/draft-collaboration/rooms") => {
            provision_draft_room(req, ctx, state).map(Some)
        }
        _ => {
            if let Some(rest) = path.strip_prefix("/api/creator/draft-collaboration/rooms/") {
                if let Some(room_id) = rest.strip_suffix("/promote") {
                    if req.method == HttpMethod::Post
                        && !room_id.is_empty()
                        && !room_id.contains('/')
                    {
                        return promote_draft_room(room_id, req, ctx, state).map(Some);
                    }
                }
            }
            if let Some(res) = dispatch_work_routes(req, ctx, storage, state)? {
                return Ok(Some(res));
            }
            creator_studio_social::handle_social(req, ctx, storage, state)
        }
    }
}

fn dispatch_work_routes(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CreatorStudioState,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(rest) = req
        .normalized_lower_path
        .strip_prefix("/api/creator/works/")
    else {
        return Ok(None);
    };
    let segs: Vec<&str> = rest.split('/').collect();
    match (&req.method, segs.as_slice()) {
        (HttpMethod::Get, [id]) => get_work(id, ctx, state).map(Some),
        (HttpMethod::Patch, [id]) => update_work(id, req, ctx, state).map(Some),
        (HttpMethod::Delete, [id]) => delete_work(id, ctx, storage, state).map(Some),
        (HttpMethod::Get, [id, "media", "cover", digest]) => {
            get_work_media(id, Some(digest), None, ctx, state).map(Some)
        }
        (HttpMethod::Get, [id, "media", "pages", page_idx, digest]) => {
            get_work_media(id, Some(digest), Some(page_idx), ctx, state).map(Some)
        }
        (HttpMethod::Get, [id, "revisions"]) => list_revisions(id, ctx, state).map(Some),
        (HttpMethod::Get, [id, "revisions", rev]) => get_revision(id, rev, ctx, state).map(Some),
        (HttpMethod::Get, [id, "revisions", rev, "comparison"]) => {
            compare_revision(id, rev, ctx, state).map(Some)
        }
        (HttpMethod::Post, [id, "revisions", rev, "restore"]) => {
            restore_revision(id, rev, req, ctx, state).map(Some)
        }
        (HttpMethod::Post, [id, "like"]) => toggle_work_like(id, ctx, state).map(Some),
        (HttpMethod::Post, [id, "bookmark"]) => toggle_work_bookmark(id, ctx, state).map(Some),
        (HttpMethod::Post, [id, "report"]) => report_work(id, req, ctx, state).map(Some),
        (HttpMethod::Get, [id, "releases"]) => list_releases(id, ctx, state).map(Some),
        (HttpMethod::Post, [id, "releases"]) => create_release(id, ctx, state).map(Some),
        (HttpMethod::Post, [id, "releases", rid, "decide"]) => {
            decide_release(id, rid, req, ctx, storage, state).map(Some)
        }
        (HttpMethod::Post, [id, "releases", rid, "publish"]) => {
            publish_release(id, rid, req, ctx, state).map(Some)
        }
        (HttpMethod::Post, [id, "unpublish"]) => unpublish_work(id, ctx, state).map(Some),
        (HttpMethod::Post, [id, "scheduled-publication", "cancel"]) => {
            cancel_scheduled_pub(id, ctx, state).map(Some)
        }
        (HttpMethod::Get, [id, "external-publications"]) => {
            list_external_pubs(id, ctx, state).map(Some)
        }
        (HttpMethod::Post, [id, "external-publications"]) => {
            save_external_pub(id, req, ctx, state).map(Some)
        }
        (HttpMethod::Delete, [id, "external-publications", pid]) => {
            delete_external_pub(id, pid, ctx, state).map(Some)
        }
        _ => Ok(None),
    }
}

fn list_works(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let viewer = ctx.auth_user.as_ref().map(|p| p.user_id.as_str());
    let author_filter = req.query_first("authorId").map(str::trim);
    let status_filter = req.query_first("status").map(str::trim);
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let mut works: Vec<Value> = guard
        .works
        .values()
        .filter(|w| can_view_work(&guard, w, viewer))
        .filter(|w| author_filter.is_none_or(|a| a.is_empty() || w.author_id == a))
        .filter(|w| status_filter.is_none_or(|s| s.is_empty() || w.status == s))
        .map(|w| project_work(w, viewer))
        .collect();
    works.sort_by(|a, b| b["updatedAt"].as_str().cmp(&a["updatedAt"].as_str()));
    Ok(no_store_json(200, &json!({ "works": works })))
}

fn create_work(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = parse_json(req)?;
    let title = body
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("작품 제목이 필요해요."))?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let work_id = format!("wrk_{}", random_uuid_v4());
    let tags = extract_tags(body.get("tags"));
    let work = WorkRecord {
        id: work_id.clone(),
        author_id: actor.to_string(),
        series_id: body
            .get("seriesId")
            .and_then(Value::as_str)
            .map(str::to_string),
        title: title.to_string(),
        synopsis: body
            .get("synopsis")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        format: body
            .get("format")
            .and_then(Value::as_str)
            .unwrap_or("scroll")
            .to_string(),
        status: "draft".to_string(),
        visibility: body
            .get("visibility")
            .and_then(Value::as_str)
            .unwrap_or("private")
            .to_string(),
        tags,
        content: body
            .get("content")
            .cloned()
            .unwrap_or_else(|| json!({ "cuts": [] })),
        likes: Default::default(),
        bookmarks: Default::default(),
        current_revision: 1,
        scheduled_publish_at: None,
        created_at: now_iso.clone(),
        updated_at: now_iso.clone(),
    };
    let rev = WorkRevisionRecord {
        work_id: work_id.clone(),
        revision: 1,
        author_id: actor.to_string(),
        summary: "초안 생성".to_string(),
        snapshot: json!({ "title": work.title, "synopsis": work.synopsis, "content": work.content }),
        created_at: now_iso,
    };
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    guard.revisions.insert(work_id.clone(), vec![rev]);
    let projected = project_work(&work, Some(actor));
    guard.works.insert(work_id, work);
    Ok(no_store_json(201, &json!({ "work": projected })))
}

fn get_work(
    id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let viewer = ctx.auth_user.as_ref().map(|p| p.user_id.as_str());
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(&guard, w, viewer) {
        return Err(ApiError::forbidden("비공개 작품은 열람할 수 없어요."));
    }
    Ok(no_store_json(
        200,
        &json!({ "work": project_work(w, viewer) }),
    ))
}

fn update_work(
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = parse_json(req)?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let existing = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .clone();
    if !can_edit_work(&guard, &existing, actor) {
        return Err(ApiError::forbidden("작품을 수정할 권한이 없어요."));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let next_rev = existing.current_revision + 1;
    let mut updated = existing;
    if let Some(t) = body
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        updated.title = t.to_string();
    }
    if let Some(syn) = body.get("synopsis").and_then(Value::as_str) {
        updated.synopsis = syn.to_string();
    }
    if let Some(vis) = body.get("visibility").and_then(Value::as_str) {
        updated.visibility = vis.to_string();
    }
    if let Some(content) = body.get("content") {
        updated.content = content.clone();
    }
    if body.get("tags").is_some() {
        updated.tags = extract_tags(body.get("tags"));
    }
    updated.current_revision = next_rev;
    updated.updated_at = now_iso.clone();
    let rev = WorkRevisionRecord {
        work_id: id.to_string(),
        revision: next_rev,
        author_id: actor.to_string(),
        summary: body
            .get("summary")
            .and_then(Value::as_str)
            .unwrap_or("작품 수정")
            .to_string(),
        snapshot: json!({ "title": updated.title, "synopsis": updated.synopsis, "content": updated.content }),
        created_at: now_iso,
    };
    guard.revisions.entry(id.to_string()).or_default().push(rev);
    let projected = project_work(&updated, Some(actor));
    guard.works.insert(id.to_string(), updated);
    Ok(no_store_json(200, &json!({ "work": projected })))
}

fn delete_work(
    id: &str,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let is_admin = storage
        .find_user_by_id(actor)
        .is_some_and(|u| u.role == "admin");
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if w.author_id != actor && !is_admin {
        return Err(ApiError::forbidden("작품을 삭제할 권한이 없어요."));
    }
    guard.works.remove(id);
    Ok(no_store_json(200, &json!({ "ok": true })))
}

fn get_work_media(
    id: &str,
    digest: Option<&str>,
    page_idx: Option<&str>,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let viewer = ctx.auth_user.as_ref().map(|p| p.user_id.as_str());
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(&guard, w, viewer) {
        return Err(ApiError::forbidden("미디어를 볼 권한이 없어요."));
    }
    Ok(no_store_json(
        200,
        &json!({ "workId": id, "digest": digest, "pageIndex": page_idx, "available": false }),
    ))
}

fn list_revisions(
    id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(&guard, w, Some(actor)) {
        return Err(ApiError::forbidden("이력 조회 권한이 없어요."));
    }
    let revs = guard.revisions.get(id).cloned().unwrap_or_default();
    Ok(no_store_json(200, &json!({ "revisions": revs })))
}

fn get_revision(
    id: &str,
    rev_str: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let rev_num: u64 = rev_str
        .parse()
        .map_err(|_| ApiError::bad_request("유효하지 않은 리비전 번호예요."))?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(&guard, w, Some(actor)) {
        return Err(ApiError::forbidden("이력 조회 권한이 없어요."));
    }
    let rev = guard
        .revisions
        .get(id)
        .and_then(|l| l.iter().find(|r| r.revision == rev_num))
        .ok_or_else(|| ApiError::not_found("리비전을 찾을 수 없어요."))?;
    Ok(no_store_json(200, &json!({ "revision": rev })))
}

fn compare_revision(
    id: &str,
    rev_str: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let rev_num: u64 = rev_str
        .parse()
        .map_err(|_| ApiError::bad_request("유효하지 않은 리비전 번호예요."))?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(&guard, w, Some(actor)) {
        return Err(ApiError::forbidden("비교 권한이 없어요."));
    }
    let rev = guard
        .revisions
        .get(id)
        .and_then(|l| l.iter().find(|r| r.revision == rev_num))
        .ok_or_else(|| ApiError::not_found("리비전을 찾을 수 없어요."))?;
    Ok(no_store_json(
        200,
        &json!({
            "workId": id,
            "targetRevision": rev.revision,
            "currentRevision": w.current_revision,
            "targetSnapshot": rev.snapshot,
            "currentSnapshot": { "title": w.title, "synopsis": w.synopsis, "content": w.content },
        }),
    ))
}

fn restore_revision(
    id: &str,
    rev_str: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let rev_num: u64 = rev_str
        .parse()
        .map_err(|_| ApiError::bad_request("유효하지 않은 리비전 번호예요."))?;
    let body = if req.body.is_empty() {
        json!({})
    } else {
        parse_json(req)?
    };
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let mut w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .clone();
    if !can_edit_work(&guard, &w, actor) {
        return Err(ApiError::forbidden("복원 권한이 없어요."));
    }
    if let Some(base) = body.get("baseRevision").and_then(Value::as_u64) {
        if base != w.current_revision {
            return Err(ApiError::conflict(
                "STALE_REVISION",
                "최신 리비전이 변경되어 복원할 수 없어요.",
                None,
            ));
        }
    }
    let target = guard
        .revisions
        .get(id)
        .and_then(|l| l.iter().find(|r| r.revision == rev_num))
        .ok_or_else(|| ApiError::not_found("리비전을 찾을 수 없어요."))?
        .clone();
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    if let Some(t) = target.snapshot.get("title").and_then(Value::as_str) {
        w.title = t.to_string();
    }
    if let Some(s) = target.snapshot.get("synopsis").and_then(Value::as_str) {
        w.synopsis = s.to_string();
    }
    if let Some(c) = target.snapshot.get("content") {
        w.content = c.clone();
    }
    w.current_revision += 1;
    w.updated_at = now_iso.clone();
    let next_rev = WorkRevisionRecord {
        work_id: id.to_string(),
        revision: w.current_revision,
        author_id: actor.to_string(),
        summary: format!("리비전 {rev_num}에서 복원"),
        snapshot: target.snapshot,
        created_at: now_iso,
    };
    guard
        .revisions
        .entry(id.to_string())
        .or_default()
        .push(next_rev);
    let projected = project_work(&w, Some(actor));
    guard.works.insert(id.to_string(), w);
    Ok(no_store_json(
        200,
        &json!({ "ok": true, "restoredFromRevision": rev_num, "work": projected }),
    ))
}

fn toggle_work_like(
    id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get_mut(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    let liked = if !w.likes.remove(actor) {
        w.likes.insert(actor.to_string());
        true
    } else {
        false
    };
    Ok(no_store_json(
        200,
        &json!({ "liked": liked, "likesCount": w.likes.len() }),
    ))
}

fn toggle_work_bookmark(
    id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get_mut(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    let bookmarked = if !w.bookmarks.remove(actor) {
        w.bookmarks.insert(actor.to_string());
        true
    } else {
        false
    };
    Ok(no_store_json(
        200,
        &json!({ "bookmarked": bookmarked, "bookmarksCount": w.bookmarks.len() }),
    ))
}

fn report_work(
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = if req.body.is_empty() {
        json!({})
    } else {
        parse_json(req)?
    };
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    if !guard.works.contains_key(id) {
        return Err(ApiError::not_found("작품을 찾을 수 없어요."));
    }
    guard
        .work_reports
        .entry(id.to_string())
        .or_default()
        .push(json!({
            "reporterId": actor,
            "reason": body.get("reason").and_then(Value::as_str).unwrap_or("other"),
            "createdAt": format_iso8601_utc(unix_timestamp_ms()),
        }));
    Ok(no_store_json(200, &json!({ "ok": true })))
}

fn extract_tags(val: Option<&Value>) -> Vec<String> {
    val.and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .take(16)
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::is_excluded_creator_subpath;

    #[test]
    fn excludes_only_dedicated_creator_domains_not_legacy_test_probes() {
        for dedicated in [
            "/api/creator/trash",
            "/api/creator/trash/items",
            "/api/creator/uploads",
            "/api/creator/analytics",
            "/api/creator/marketplace/assets",
        ] {
            assert!(is_excluded_creator_subpath(dedicated));
        }
        for removed in [
            "/api/creator/dashboard",
            "/api/creator/dashboard/summary",
            "/api/creator/keepalive-check",
        ] {
            assert!(!is_excluded_creator_subpath(removed));
        }
    }
}
