#![forbid(unsafe_code)]
//! 창작자 협업 공고 지원·철회·심사·북마크·신고 접수 핸들러.

use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::collab_validation::{
    check_collab_uuid, check_write_gate, collab_text, require_active_actor, too_many,
    validate_collab_application, APPLICATION_STATUS,
};
use super::lifecycle::{
    apply_application_withdrawn_cascade, revoke_application_rooms, sync_interview_application,
};
use super::model::{display_name_of, parse_json_obj, require_active_user, HiringWorkspace};
use super::posts::{check_post_owner, find_readable_post, lock_live_post};
use super::records::{post_user_key, CollabApplicationRecord, CollabReportRecord};

pub fn project_application(app: &CollabApplicationRecord, applicant_name: &str) -> Value {
    json!({
        "id": app.id,
        "postId": app.post_id,
        "userId": app.user_id,
        "applicantName": applicant_name,
        "message": app.message,
        "contact": app.contact,
        "portfolioUrl": app.portfolio_url,
        "status": app.status,
        "createdAt": format_iso8601_utc(app.created_at_ms),
    })
}

pub fn apply_to_post(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "apply", 15, now)?;
    let id = check_collab_uuid(raw_id)?;
    let obj = parse_json_obj(&req.body)?;
    let (message, contact, portfolio_url) = validate_collab_application(&obj)?;
    let out = run_ledger(state, ledger, false, |ws| {
        let post = lock_live_post(ws, &id)?;
        if post.hidden {
            return Err(ApiError::not_found("공고를 찾을 수 없어요."));
        }
        if post.user_id == actor {
            return Err(ApiError::forbidden("내 공고에는 지원할 수 없어요."));
        }
        if post.status != "open" || post.deadline_at_ms.is_some_and(|d| d < now) {
            return Err(ApiError::conflict("collab_post_closed", "접수가 마감된 공고예요.", None));
        }
        let existing_id = ws
            .collab_applications
            .values()
            .find(|a| a.post_id == id && a.user_id == actor)
            .map(|a| (a.id.clone(), a.status.clone()));
        if existing_id.as_ref().is_some_and(|(_, st)| st != "withdrawn") {
            return Err(ApiError::conflict(
                "collab_already_applied",
                "이미 지원했어요. 기존 지원 현황을 확인해 주세요.",
                None,
            ));
        }
        let active_count = ws
            .collab_applications
            .values()
            .filter(|a| a.post_id == id && a.status != "withdrawn")
            .count();
        if active_count >= 200 {
            return Err(too_many("이 공고의 지원 정원 200명에 도달했어요."));
        }
        let app_id = if let Some((old_id, _)) = existing_id {
            if let Some(app) = ws.collab_applications.get_mut(&old_id) {
                app.message = message;
                app.contact = contact;
                app.portfolio_url = portfolio_url;
                app.status = "submitted".into();
                app.created_at_ms = now;
                app.updated_at_ms = now;
            }
            old_id
        } else {
            let aid = random_uuid_v4();
            ws.collab_applications.insert(
                aid.clone(),
                CollabApplicationRecord {
                    id: aid.clone(), post_id: id.clone(), user_id: actor.clone(),
                    message, contact, portfolio_url, status: "submitted".into(),
                    created_at_ms: now, updated_at_ms: now,
                },
            );
            aid
        };
        sync_interview_application(ws, &app_id);
        Ok(crate::http_types::json_ok())
    })?;
    Ok(Some(HttpResponse::json(201, &out)))
}

pub fn list_applications(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let id = check_collab_uuid(raw_id)?;
    let out = run_ledger(state, ledger, true, |ws| {
        let post = find_readable_post(ws, &id, Some(&actor.id), actor.staff())?;
        if post.user_id != actor.id {
            return Err(ApiError::forbidden("지원서는 공고 작성자만 볼 수 있어요."));
        }
        let mut apps: Vec<&CollabApplicationRecord> =
            ws.collab_applications.values().filter(|a| a.post_id == id).collect();
        apps.sort_by(|a, b| {
            (a.status == "withdrawn")
                .cmp(&(b.status == "withdrawn"))
                .then_with(|| b.created_at_ms.cmp(&a.created_at_ms))
        });
        apps.truncate(200);
        let profiles = state.domain_profiles(apps.iter().map(|a| a.user_id.as_str()), false)?;
        let items: Vec<Value> = apps
            .into_iter()
            .map(|a| project_application(a, &display_name_of(&profiles, &a.user_id)))
            .collect();
        Ok(Value::Array(items))
    })?;
    Ok(Some(HttpResponse::json(200, &out)))
}

pub fn withdraw_application(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "withdraw", 40, now)?;
    let id = check_collab_uuid(raw_id)?;
    let out = run_ledger(state, ledger, false, |ws| {
        let app_id = ws
            .collab_applications
            .values()
            .find(|a| a.post_id == id && a.user_id == actor)
            .map(|a| a.id.clone())
            .ok_or_else(|| ApiError::not_found("내 지원서를 찾을 수 없어요."))?;
        if let Some(app) = ws.collab_applications.get_mut(&app_id) {
            app.status = "withdrawn".into();
            app.message.clear();
            app.contact.clear();
            app.portfolio_url.clear();
            app.updated_at_ms = now;
        }
        apply_application_withdrawn_cascade(ws, &app_id, &id, &actor, now);
        Ok(crate::http_types::json_ok())
    })?;
    Ok(Some(HttpResponse::json(200, &out)))
}

pub fn set_application_status(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
    raw_app_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "review", 40, now)?;
    let id = check_collab_uuid(raw_id)?;
    let app_id = check_collab_uuid(raw_app_id)?;
    let obj = parse_json_obj(&req.body)?;
    let status = obj
        .get("status")
        .and_then(Value::as_str)
        .filter(|s| APPLICATION_STATUS.contains(s) && *s != "withdrawn")
        .ok_or_else(|| ApiError::bad_request("지원 처리 상태를 확인해 주세요."))?
        .to_string();
    let out = run_ledger(state, ledger, false, |ws| {
        check_post_owner(lock_live_post(ws, &id)?, &actor, None)?;
        let Some(app) = ws.collab_applications.get_mut(&app_id) else {
            return Err(ApiError::conflict(
                "collab_application_unavailable",
                "철회되었거나 존재하지 않는 지원서예요.",
                None,
            ));
        };
        if app.post_id != id || app.status == "withdrawn" {
            return Err(ApiError::conflict(
                "collab_application_unavailable",
                "철회되었거나 존재하지 않는 지원서예요.",
                None,
            ));
        }
        let is_declined = status == "declined";
        app.status = status;
        app.updated_at_ms = now;
        if is_declined {
            revoke_application_rooms(ws, &app_id);
        }
        sync_interview_application(ws, &app_id);
        Ok(crate::http_types::json_ok())
    })?;
    Ok(Some(HttpResponse::json(200, &out)))
}

pub fn set_bookmark(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "bookmark", 100, now)?;
    let id = check_collab_uuid(raw_id)?;
    let obj = parse_json_obj(&req.body)?;
    let saved = obj
        .get("saved")
        .and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("저장 여부를 확인해 주세요."))?;
    let out = run_ledger(state, ledger, false, |ws| {
        let key = post_user_key(&id, &actor);
        if !saved {
            ws.collab_bookmarks.remove(&key);
            return Ok(crate::http_types::json_ok());
        }
        if lock_live_post(ws, &id)?.hidden {
            return Err(ApiError::not_found("저장할 공고를 찾을 수 없어요."));
        }
        ws.collab_bookmarks.insert(key);
        Ok(crate::http_types::json_ok())
    })?;
    Ok(Some(HttpResponse::json(201, &out)))
}

pub fn create_report(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor.id, "report", 10, now)?;
    let id = check_collab_uuid(raw_id)?;
    let obj = parse_json_obj(&req.body)?;
    let reason = collab_text(obj.get("reason"));
    if !(10..=1000).contains(&reason.encode_utf16().count()) {
        return Err(ApiError::bad_request("신고 사유를 10~1000자로 입력해 주세요."));
    }
    let out = run_ledger(state, ledger, false, |ws| {
        let _ = find_readable_post(ws, &id, Some(&actor.id), actor.staff())?;
        ws.collab_reports.insert(
            post_user_key(&id, &actor.id),
            CollabReportRecord { post_id: id, user_id: actor.id, reason, created_at_ms: now },
        );
        Ok(crate::http_types::json_ok())
    })?;
    Ok(Some(HttpResponse::json(201, &out)))
}
