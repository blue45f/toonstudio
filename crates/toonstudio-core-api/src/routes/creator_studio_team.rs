#![forbid(unsafe_code)]
//! 창작 스튜디오 작품 팀·초대·공동 문서·활동 로그·댓글 핸들러.

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::creator_studio_store::{
    can_edit_work, can_view_work, no_store_json, parse_json, project_work, record_activity,
    require_user, CreatorStudioState, TeamDocumentRecord, TeamMemberRecord, WorkCommentRecord,
};
use crate::security_middleware::{ApiError, RequestContext};

pub(crate) fn dispatch_work_team_and_comments(
    req: &HttpRequest,
    ctx: &RequestContext,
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
        (HttpMethod::Get, [id, "team"]) => get_team(id, ctx, state).map(Some),
        (HttpMethod::Post, [id, "team"]) => invite_team_member(id, req, ctx, state).map(Some),
        (HttpMethod::Patch, [id, "team", "members", uid]) => {
            update_team_member(id, uid, req, ctx, state).map(Some)
        }
        (HttpMethod::Delete, [id, "team", "members", uid]) => {
            remove_team_member(id, uid, ctx, state).map(Some)
        }
        (HttpMethod::Post, [id, "team", "invitations", "respond"]) => {
            respond_invitation(id, req, ctx, state).map(Some)
        }
        (HttpMethod::Get, [id, "team", "document"]) => {
            get_team_doc(id, ctx, state, false).map(Some)
        }
        (HttpMethod::Get, [id, "team", "document", "meta"]) => {
            get_team_doc(id, ctx, state, true).map(Some)
        }
        (HttpMethod::Patch, [id, "team", "document"]) => {
            patch_team_doc(id, req, ctx, state).map(Some)
        }
        (HttpMethod::Get, [id, "team", "activity"]) => get_team_activity(id, ctx, state).map(Some),
        (HttpMethod::Get, [id, "comments"]) => list_comments(id, ctx, state).map(Some),
        (HttpMethod::Post, [id, "comments"]) => create_comment(id, req, ctx, state).map(Some),
        (HttpMethod::Patch, [id, "comments", cid]) => {
            update_comment(id, cid, req, ctx, state).map(Some)
        }
        (HttpMethod::Delete, [id, "comments", cid]) => {
            delete_comment(id, cid, ctx, state).map(Some)
        }
        (HttpMethod::Post, [id, "comments", cid, "like"]) => {
            toggle_comment_like(id, cid, ctx, state).map(Some)
        }
        _ => Ok(None),
    }
}

pub(crate) fn list_my_invitations(
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let invitations: Vec<&TeamMemberRecord> = guard
        .team_members
        .values()
        .flatten()
        .filter(|m| m.user_id == actor && m.status == "pending")
        .collect();
    Ok(no_store_json(200, &json!({ "invitations": invitations })))
}

pub(crate) fn list_my_team_works(
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let works: Vec<Value> = guard
        .works
        .values()
        .filter(|w| {
            w.author_id == actor
                || guard.team_members.get(&w.id).is_some_and(|l| {
                    l.iter()
                        .any(|m| m.user_id == actor && m.status == "accepted")
                })
        })
        .map(|w| project_work(w, Some(actor)))
        .collect();
    Ok(no_store_json(200, &json!({ "works": works })))
}

fn get_team(
    work_id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let uid = require_user(ctx)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let work = guard
        .works
        .get(work_id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(&guard, work, Some(uid)) {
        return Err(ApiError::forbidden("팀 정보를 조회할 권한이 없어요."));
    }
    let members = guard.team_members.get(work_id).cloned().unwrap_or_default();
    Ok(no_store_json(
        200,
        &json!({ "workId": work_id, "ownerId": work.author_id, "members": members }),
    ))
}

fn invite_team_member(
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = parse_json(req)?;
    let target_uid = body
        .get("userId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("초대할 userId가 필요해요."))?;
    let role = body
        .get("role")
        .and_then(Value::as_str)
        .unwrap_or("editor")
        .trim();
    if !matches!(role, "owner" | "editor" | "reviewer" | "viewer") {
        return Err(ApiError::bad_request("유효하지 않은 팀 역할이에요."));
    }
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let is_owner = guard
        .works
        .get(work_id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .author_id
        == actor;
    if !is_owner {
        return Err(ApiError::forbidden(
            "작품 소유자만 팀원을 초대할 수 있어요.",
        ));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let rec = TeamMemberRecord {
        work_id: work_id.to_string(),
        user_id: target_uid.to_string(),
        role: role.to_string(),
        status: if body.get("autoAccept").and_then(Value::as_bool) == Some(true) {
            "accepted"
        } else {
            "pending"
        }
        .into(),
        invited_by: actor.to_string(),
        invited_at: now_iso.clone(),
        responded_at: None,
    };
    let list = guard.team_members.entry(work_id.to_string()).or_default();
    list.retain(|m| m.user_id != target_uid);
    list.push(rec.clone());
    record_activity(
        &mut guard,
        work_id,
        actor,
        "team.invite",
        &format!("{target_uid} ({role})"),
        &now_iso,
    );
    Ok(no_store_json(201, &json!({ "member": rec })))
}

fn update_team_member(
    work_id: &str,
    target_uid: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = parse_json(req)?;
    let role = body.get("role").and_then(Value::as_str).unwrap_or("editor");
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let is_owner = guard
        .works
        .get(work_id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .author_id
        == actor;
    if !is_owner {
        return Err(ApiError::forbidden("권한이 없어요."));
    }
    let list = guard
        .team_members
        .get_mut(work_id)
        .ok_or_else(|| ApiError::not_found("팀원을 찾을 수 없어요."))?;
    let m = list
        .iter_mut()
        .find(|x| x.user_id == target_uid)
        .ok_or_else(|| ApiError::not_found("팀원을 찾을 수 없어요."))?;
    m.role = role.to_string();
    Ok(no_store_json(200, &json!({ "member": m })))
}

fn remove_team_member(
    work_id: &str,
    target_uid: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let is_owner = guard
        .works
        .get(work_id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .author_id
        == actor;
    if !is_owner && actor != target_uid {
        return Err(ApiError::forbidden("권한이 없어요."));
    }
    if let Some(list) = guard.team_members.get_mut(work_id) {
        list.retain(|m| m.user_id != target_uid);
    }
    Ok(no_store_json(200, &json!({ "ok": true })))
}

fn respond_invitation(
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = parse_json(req)?;
    let decision = body
        .get("decision")
        .and_then(Value::as_str)
        .unwrap_or("accept");
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let list = guard
        .team_members
        .get_mut(work_id)
        .ok_or_else(|| ApiError::not_found("초대를 찾을 수 없어요."))?;
    let m = list
        .iter_mut()
        .find(|x| x.user_id == actor)
        .ok_or_else(|| ApiError::not_found("초대를 찾을 수 없어요."))?;
    m.status = if decision == "decline" {
        "declined"
    } else {
        "accepted"
    }
    .into();
    m.responded_at = Some(format_iso8601_utc(unix_timestamp_ms()));
    Ok(no_store_json(200, &json!({ "member": m })))
}

fn get_team_doc(
    work_id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
    meta_only: bool,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let work = guard
        .works
        .get(work_id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(&guard, work, Some(actor)) {
        return Err(ApiError::forbidden("권한이 없어요."));
    }
    let doc = guard
        .team_docs
        .get(work_id)
        .cloned()
        .unwrap_or_else(|| TeamDocumentRecord {
            work_id: work_id.to_string(),
            version: 0,
            document: json!({}),
            updated_by: work.author_id.clone(),
            updated_at: work.updated_at.clone(),
        });
    if meta_only {
        Ok(no_store_json(
            200,
            &json!({ "workId": doc.work_id, "version": doc.version, "updatedAt": doc.updated_at, "updatedBy": doc.updated_by }),
        ))
    } else {
        Ok(no_store_json(200, &json!(doc)))
    }
}

fn patch_team_doc(
    work_id: &str,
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
    let work = guard
        .works
        .get(work_id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?
        .clone();
    if !can_edit_work(&guard, &work, actor) {
        return Err(ApiError::forbidden("공동 문서를 수정할 권한이 없어요."));
    }
    let next_ver = guard
        .team_docs
        .get(work_id)
        .map(|d| d.version + 1)
        .unwrap_or(1);
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let doc = TeamDocumentRecord {
        work_id: work_id.to_string(),
        version: next_ver,
        document: body.get("document").cloned().unwrap_or(body),
        updated_by: actor.to_string(),
        updated_at: now_iso.clone(),
    };
    guard.team_docs.insert(work_id.to_string(), doc.clone());
    record_activity(
        &mut guard,
        work_id,
        actor,
        "team.document.update",
        &format!("version {next_ver}"),
        &now_iso,
    );
    Ok(no_store_json(200, &json!(doc)))
}

fn get_team_activity(
    work_id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let work = guard
        .works
        .get(work_id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(&guard, work, Some(actor)) {
        return Err(ApiError::forbidden("권한이 없어요."));
    }
    let items = guard
        .team_activities
        .get(work_id)
        .cloned()
        .unwrap_or_default();
    Ok(no_store_json(200, &json!({ "activities": items })))
}

fn list_comments(
    work_id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let work = guard
        .works
        .get(work_id)
        .ok_or_else(|| ApiError::not_found("작품을 찾을 수 없어요."))?;
    if !can_view_work(
        &guard,
        work,
        ctx.auth_user.as_ref().map(|p| p.user_id.as_str()),
    ) {
        return Err(ApiError::forbidden("조회 권한이 없어요."));
    }
    let list = guard.comments.get(work_id).cloned().unwrap_or_default();
    Ok(no_store_json(200, &json!({ "comments": list })))
}

fn create_comment(
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = parse_json(req)?;
    let text = body
        .get("text")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("댓글 내용이 필요해요."))?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    if !guard.works.contains_key(work_id) {
        return Err(ApiError::not_found("작품을 찾을 수 없어요."));
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let rec = WorkCommentRecord {
        id: format!("cmt_{}", random_uuid_v4()),
        work_id: work_id.to_string(),
        author_id: actor.to_string(),
        text: text.to_string(),
        likes: Default::default(),
        created_at: now_iso.clone(),
        updated_at: now_iso,
    };
    guard
        .comments
        .entry(work_id.to_string())
        .or_default()
        .push(rec.clone());
    Ok(no_store_json(201, &json!({ "comment": rec })))
}

fn update_comment(
    work_id: &str,
    comment_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = parse_json(req)?;
    let text = body
        .get("text")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("댓글 내용이 필요해요."))?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let list = guard
        .comments
        .get_mut(work_id)
        .ok_or_else(|| ApiError::not_found("댓글을 찾지 못했어요."))?;
    let c = list
        .iter_mut()
        .find(|x| x.id == comment_id)
        .ok_or_else(|| ApiError::not_found("댓글을 찾지 못했어요."))?;
    if c.author_id != actor {
        return Err(ApiError::forbidden("본인 댓글만 수정할 수 있어요."));
    }
    c.text = text.to_string();
    c.updated_at = format_iso8601_utc(unix_timestamp_ms());
    Ok(no_store_json(200, &json!({ "comment": c })))
}

fn delete_comment(
    work_id: &str,
    comment_id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let list = guard
        .comments
        .get_mut(work_id)
        .ok_or_else(|| ApiError::not_found("댓글을 찾지 못했어요."))?;
    let before = list.len();
    list.retain(|x| !(x.id == comment_id && x.author_id == actor));
    if list.len() == before {
        return Err(ApiError::not_found("댓글을 찾지 못했어요."));
    }
    Ok(no_store_json(200, &json!({ "ok": true })))
}

fn toggle_comment_like(
    work_id: &str,
    comment_id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let list = guard
        .comments
        .get_mut(work_id)
        .ok_or_else(|| ApiError::not_found("댓글을 찾지 못했어요."))?;
    let c = list
        .iter_mut()
        .find(|x| x.id == comment_id)
        .ok_or_else(|| ApiError::not_found("댓글을 찾지 못했어요."))?;
    let liked = if !c.likes.remove(actor) {
        c.likes.insert(actor.to_string());
        true
    } else {
        false
    };
    Ok(no_store_json(
        200,
        &json!({ "liked": liked, "likesCount": c.likes.len() }),
    ))
}
