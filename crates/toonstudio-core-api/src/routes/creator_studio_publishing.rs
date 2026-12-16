#![forbid(unsafe_code)]
//! 창작 스튜디오 릴리스·자체 게시·외부 발행·임시 협업 방 승격 핸들러.

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::creator_studio_store::{
    can_edit_work, can_view_work, no_store_json, parse_json, require_user, CreatorStudioState,
    DraftCollabRoomRecord, ExternalPublicationRecord, WorkReleaseRecord, WorkRevisionRecord,
};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

pub(crate) fn list_releases(
    id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(
        &guard,
        w,
        ctx.auth_user.as_ref().map(|p| p.user_id.as_str()),
    ) {
        return Err(ApiError::forbidden("릴리스 조회 권한이 없어요."));
    }
    let list = guard.releases.get(id).cloned().unwrap_or_default();
    Ok(no_store_json(200, &json!({ "releases": list })))
}

pub(crate) fn create_release(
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
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .clone();
    if !can_edit_work(&guard, &w, actor) {
        return Err(ApiError::forbidden("릴리스를 생성할 권한이 없어요."));
    }
    let rec = WorkReleaseRecord {
        id: format!("rel_{}", random_uuid_v4()),
        work_id: id.to_string(),
        author_id: actor.to_string(),
        revision: w.current_revision,
        status: "pending".to_string(),
        decision_note: None,
        scheduled_at: None,
        published_at: None,
        created_at: format_iso8601_utc(unix_timestamp_ms()),
    };
    guard
        .releases
        .entry(id.to_string())
        .or_default()
        .push(rec.clone());
    Ok(no_store_json(201, &json!({ "release": rec })))
}

pub(crate) fn decide_release(
    id: &str,
    rid: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let is_admin = storage
        .find_user_by_id(actor)
        .is_some_and(|u| matches!(u.role.as_str(), "admin" | "operator"));
    let body = parse_json(req)?;
    let decision = body
        .get("decision")
        .and_then(Value::as_str)
        .unwrap_or("approved");
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let owner = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .author_id
        .clone();
    if !is_admin && owner != actor {
        return Err(ApiError::forbidden("승인 권한이 없어요."));
    }
    let list = guard
        .releases
        .get_mut(id)
        .ok_or_else(|| ApiError::not_found("릴리스를 찾을 수 없어요."))?;
    let rel = list
        .iter_mut()
        .find(|r| r.id == rid)
        .ok_or_else(|| ApiError::not_found("릴리스를 찾을 수 없어요."))?;
    rel.status = if decision == "rejected" {
        "rejected"
    } else {
        "approved"
    }
    .into();
    rel.decision_note = body.get("note").and_then(Value::as_str).map(str::to_string);
    Ok(no_store_json(200, &json!({ "release": rel })))
}

pub(crate) fn publish_release(
    id: &str,
    rid: &str,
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
    let scheduled_at = body
        .get("scheduledAt")
        .and_then(Value::as_str)
        .map(str::to_string);
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .clone();
    if !can_edit_work(&guard, &w, actor) {
        return Err(ApiError::forbidden("게시 권한이 없어요."));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let list = guard
        .releases
        .get_mut(id)
        .ok_or_else(|| ApiError::not_found("릴리스를 찾을 수 없어요."))?;
    let rel = list
        .iter_mut()
        .find(|r| r.id == rid)
        .ok_or_else(|| ApiError::not_found("릴리스를 찾을 수 없어요."))?;
    let rel_clone = if scheduled_at.is_some() {
        rel.status = "scheduled".to_string();
        rel.scheduled_at = scheduled_at.clone();
        rel.clone()
    } else {
        rel.status = "published".to_string();
        rel.published_at = Some(now_iso.clone());
        rel.clone()
    };
    if let Some(work_mut) = guard.works.get_mut(id) {
        work_mut.scheduled_publish_at = scheduled_at.clone();
        if scheduled_at.is_none() {
            work_mut.status = "published".to_string();
            work_mut.visibility = "public".to_string();
        }
        work_mut.updated_at = now_iso;
    }
    Ok(no_store_json(200, &json!({ "release": rel_clone })))
}

pub(crate) fn unpublish_work(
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
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .clone();
    if !can_edit_work(&guard, &w, actor) {
        return Err(ApiError::forbidden("권한이 없어요."));
    }
    if let Some(work_mut) = guard.works.get_mut(id) {
        work_mut.status = "draft".to_string();
        work_mut.visibility = "private".to_string();
        work_mut.updated_at = format_iso8601_utc(unix_timestamp_ms());
    }
    Ok(no_store_json(200, &json!({ "ok": true })))
}

pub(crate) fn cancel_scheduled_pub(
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
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .clone();
    if !can_edit_work(&guard, &w, actor) {
        return Err(ApiError::forbidden("권한이 없어요."));
    }
    if let Some(work_mut) = guard.works.get_mut(id) {
        work_mut.scheduled_publish_at = None;
    }
    Ok(no_store_json(200, &json!({ "ok": true })))
}

pub(crate) fn list_external_pubs(
    id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(
        &guard,
        w,
        ctx.auth_user.as_ref().map(|p| p.user_id.as_str()),
    ) {
        return Err(ApiError::forbidden("조회 권한이 없어요."));
    }
    let items = guard.external_pubs.get(id).cloned().unwrap_or_default();
    Ok(no_store_json(200, &json!({ "publications": items })))
}

pub(crate) fn save_external_pub(
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = parse_json(req)?;
    let platform = body
        .get("platform")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("platform이 필요해요."))?;
    let external_url = body
        .get("externalUrl")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("externalUrl이 필요해요."))?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let w = guard
        .works
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .clone();
    if !can_edit_work(&guard, &w, actor) {
        return Err(ApiError::forbidden("저장 권한이 없어요."));
    }
    let rec = ExternalPublicationRecord {
        id: format!("ext_{}", random_uuid_v4()),
        work_id: id.to_string(),
        platform: platform.to_string(),
        external_url: external_url.to_string(),
        published_at: format_iso8601_utc(unix_timestamp_ms()),
    };
    guard
        .external_pubs
        .entry(id.to_string())
        .or_default()
        .push(rec.clone());
    Ok(no_store_json(201, &json!({ "publication": rec })))
}

pub(crate) fn delete_external_pub(
    id: &str,
    pid: &str,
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
        .get(id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .clone();
    if !can_edit_work(&guard, &w, actor) {
        return Err(ApiError::forbidden("삭제 권한이 없어요."));
    }
    if let Some(list) = guard.external_pubs.get_mut(id) {
        list.retain(|p| p.id != pid);
    }
    Ok(no_store_json(200, &json!({ "ok": true })))
}

pub(crate) fn provision_draft_room(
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
    let now_ms = unix_timestamp_ms();
    let rec = DraftCollabRoomRecord {
        room_id: format!("droom_{}", random_uuid_v4()),
        work_id: body
            .get("workId")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| format!("wrk_{}", random_uuid_v4())),
        owner_id: actor.to_string(),
        snapshot: body.get("snapshot").cloned().unwrap_or_else(|| json!({})),
        promoted_revision: None,
        created_at: format_iso8601_utc(now_ms),
        expires_at: format_iso8601_utc(now_ms + 24 * 60 * 60 * 1_000),
    };
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    if guard.trash.contains_key(&rec.work_id) {
        return Err(ApiError::not_found("작품을 찾을 수 없어요."));
    }
    guard.draft_rooms.insert(rec.room_id.clone(), rec.clone());
    Ok(no_store_json(
        200,
        &json!({
            "roomId": rec.room_id,
            "workId": rec.work_id,
            "namespace": "/studio-live-collab",
            "expiresAt": rec.expires_at,
        }),
    ))
}

pub(crate) fn promote_draft_room(
    room_id: &str,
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
    let mut room = guard
        .draft_rooms
        .get(room_id)
        .ok_or_else(|| ApiError::not_found("협업 방을 찾지 못했어요."))?
        .clone();
    if room.owner_id != actor {
        return Err(ApiError::forbidden("협업 방 소유자만 승격할 수 있어요."));
    }
    let work_id = body
        .get("workId")
        .and_then(Value::as_str)
        .unwrap_or(&room.work_id)
        .to_string();
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    if guard.trash.contains_key(&work_id) {
        return Err(ApiError::not_found("작품을 찾을 수 없어요."));
    }
    let rev_num = if let Some(w) = guard.works.get_mut(&work_id) {
        w.current_revision += 1;
        w.updated_at = now_iso.clone();
        w.current_revision
    } else {
        1
    };
    let rev = WorkRevisionRecord {
        work_id: work_id.clone(),
        revision: rev_num,
        author_id: actor.to_string(),
        summary: "임시 협업 방 승격".to_string(),
        snapshot: body
            .get("snapshot")
            .cloned()
            .unwrap_or_else(|| room.snapshot.clone()),
        created_at: now_iso,
    };
    guard
        .revisions
        .entry(work_id.clone())
        .or_default()
        .push(rev);
    room.promoted_revision = Some(rev_num);
    guard.draft_rooms.insert(room_id.to_string(), room);
    Ok(no_store_json(
        200,
        &json!({ "ok": true, "roomId": room_id, "workId": work_id, "revision": rev_num }),
    ))
}
