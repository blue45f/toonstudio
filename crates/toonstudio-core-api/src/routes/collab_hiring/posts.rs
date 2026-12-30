#![forbid(unsafe_code)]
//! 창작자 협업 공고 CRUD·목록·상태·삭제·신고 조회·모더레이션(`/api/collaborations/posts*`, `/api/collaborations/reports`).

use std::sync::Mutex;

use serde_json::{json, Map, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::collab_validation::{
    check_collab_uuid, check_write_gate, collab_text, optional_active_actor, require_active_actor,
    too_many, validate_collab_input, COLLAB_MODES, COLLAB_PAY, COLLAB_ROLES, COLLAB_STATUS,
    COLLAB_TYPES,
};
use super::hiring_validation::parse_strict_instant_ms;
use super::lifecycle::{
    apply_application_withdrawn_cascade, apply_post_unavailable_cascade,
    invalidate_automation_for_post,
};
use super::model::{
    display_name_of, parse_json_obj, require_active_user, HiringWorkspace, DAY_MS,
};
use super::post_interactions::{
    apply_to_post, create_report, list_applications, project_application, set_application_status,
    set_bookmark, withdraw_application,
};
use super::records::{post_user_key, CollabPostRecord, CollabReportRecord};

struct PostListQuery {
    view: String,
    q: String,
    cursor: Option<(u64, String)>,
    post_type: String,
    role: String,
    pay_type: String,
    work_mode: String,
    status: String,
}

fn single_query_opt<'a>(
    req: &'a HttpRequest,
    key: &str,
    err_msg: &str,
) -> Result<Option<&'a str>, ApiError> {
    match req.query.get(key) {
        None => Ok(None),
        Some(vals) if vals.len() == 1 => Ok(Some(vals[0].as_str())),
        Some(_) => Err(ApiError::bad_request(err_msg)),
    }
}

fn parse_filter(
    req: &HttpRequest,
    key: &str,
    allowed: &[&str],
    fallback: &str,
) -> Result<String, ApiError> {
    match single_query_opt(req, key, "검색 조건을 확인해 주세요.")? {
        None | Some("") => Ok(fallback.to_string()),
        Some("all") => Ok("all".to_string()),
        Some(v) if allowed.contains(&v) => Ok(v.to_string()),
        Some(_) => Err(ApiError::bad_request("검색 조건을 확인해 주세요.")),
    }
}

fn parse_list_query(req: &HttpRequest, viewer_id: Option<&str>) -> Result<PostListQuery, ApiError> {
    let view = match single_query_opt(req, "view", "목록 범위를 확인해 주세요.")? {
        None | Some("") => "all",
        Some(v @ ("all" | "mine" | "saved" | "applied")) => v,
        Some(_) => return Err(ApiError::bad_request("목록 범위를 확인해 주세요.")),
    };
    if view != "all" && viewer_id.is_none() {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    let q = match single_query_opt(req, "q", "검색어는 100자 이내로 입력해 주세요.")? {
        None => String::new(),
        Some(s) => {
            if s.encode_utf16().count() > 100 {
                return Err(ApiError::bad_request("검색어는 100자 이내로 입력해 주세요."));
            }
            collab_text(Some(&Value::String(s.to_string())))
        }
    };
    let cursor = match single_query_opt(req, "cursor", "페이지 주소를 확인해 주세요.")? {
        None | Some("") => None,
        Some(s) => {
            if s.encode_utf16().count() > 100 {
                return Err(ApiError::bad_request("페이지 주소를 확인해 주세요."));
            }
            let parts: Vec<&str> = s.split('|').collect();
            if parts.len() != 2 || !is_valid_uuid(parts[1]) {
                return Err(ApiError::bad_request("페이지 주소를 확인해 주세요."));
            }
            let b = parts[0].as_bytes();
            if b.len() < 11
                || b[4] != b'-'
                || b[7] != b'-'
                || b[10] != b'T'
                || !b[0..4].iter().all(u8::is_ascii_digit)
                || !b[5..7].iter().all(u8::is_ascii_digit)
                || !b[8..10].iter().all(u8::is_ascii_digit)
            {
                return Err(ApiError::bad_request("페이지 주소를 확인해 주세요."));
            }
            let ms = parse_strict_instant_ms(parts[0])
                .map_err(|_| ApiError::bad_request("페이지 주소를 확인해 주세요."))?;
            Some((ms, parts[1].to_string()))
        }
    };
    let status_fallback = if view == "all" { "open" } else { "all" };
    Ok(PostListQuery {
        view: view.to_string(),
        q,
        cursor,
        post_type: parse_filter(req, "type", COLLAB_TYPES, "all")?,
        role: parse_filter(req, "role", COLLAB_ROLES, "all")?,
        pay_type: parse_filter(req, "payType", COLLAB_PAY, "all")?,
        work_mode: parse_filter(req, "workMode", COLLAB_MODES, "all")?,
        status: parse_filter(req, "status", COLLAB_STATUS, status_fallback)?,
    })
}

fn version_of(obj: &Map<String, Value>) -> Result<u32, ApiError> {
    let n = obj
        .get("version")
        .and_then(Value::as_u64)
        .filter(|&v| v >= 1 && v <= u64::from(u32::MAX))
        .ok_or_else(|| ApiError::bad_request("수정 버전을 확인해 주세요."))?;
    Ok(n as u32)
}

fn project_post(post: &CollabPostRecord, author_name: &str, saved: bool, now_ms: u64) -> Value {
    json!({
        "id": post.id,
        "author": { "id": post.user_id, "name": author_name },
        "type": post.post_type,
        "role": post.role,
        "title": post.title,
        "payType": post.pay_type,
        "workMode": post.work_mode,
        "details": post.details,
        "status": post.status,
        "version": post.version,
        "hidden": post.hidden,
        "saved": saved,
        "createdAt": format_iso8601_utc(post.created_at_ms),
        "updatedAt": format_iso8601_utc(post.updated_at_ms),
        "expired": post.deadline_at_ms.is_some_and(|d| d < now_ms),
    })
}

pub fn lock_live_post<'a>(ws: &'a HiringWorkspace, id: &str) -> Result<&'a CollabPostRecord, ApiError> {
    ws.collab_posts
        .get(id)
        .filter(|p| p.deleted_at_ms.is_none())
        .ok_or_else(|| ApiError::not_found("공고를 찾을 수 없어요."))
}

pub fn check_post_owner(
    post: &CollabPostRecord,
    actor: &str,
    expected_version: Option<u32>,
) -> Result<(), ApiError> {
    if post.user_id != actor {
        return Err(ApiError::forbidden("공고 작성자만 변경할 수 있어요."));
    }
    if expected_version.is_some_and(|v| post.version != v) {
        return Err(ApiError::conflict(
            "collab_post_version_conflict",
            "다른 화면에서 공고가 변경되었어요. 새로 불러온 뒤 다시 수정해 주세요.",
            None,
        ));
    }
    Ok(())
}

pub fn find_readable_post<'a>(
    ws: &'a HiringWorkspace,
    id: &str,
    viewer_id: Option<&str>,
    can_moderate: bool,
) -> Result<&'a CollabPostRecord, ApiError> {
    ws.collab_posts
        .get(id)
        .filter(|p| {
            p.deleted_at_ms.is_none()
                && (!p.hidden || viewer_id == Some(p.user_id.as_str()) || can_moderate)
        })
        .ok_or_else(|| ApiError::not_found("삭제되었거나 공개되지 않은 공고예요."))
}

pub fn handle_posts(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    domain: &str,
    segs: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    use HttpMethod::*;
    if domain == "reports" {
        return match (&req.method, segs) {
            (Get | Head, []) => list_reports(state, ledger, ctx),
            _ => Ok(None),
        };
    }
    match (&req.method, segs) {
        (Get | Head, []) => list_posts(state, ledger, req, ctx),
        (Post, []) => create_post(state, ledger, req, ctx),
        (Get | Head, [id]) => get_post(state, ledger, ctx, id),
        (Patch, [id]) => update_post(state, ledger, req, ctx, id),
        (Delete, [id]) => delete_post(state, ledger, ctx, id),
        (Patch, [id, sub]) if sub.eq_ignore_ascii_case("status") => {
            set_post_status(state, ledger, req, ctx, id)
        }
        (Patch, [id, sub]) if sub.eq_ignore_ascii_case("visibility") => {
            moderate_post(state, ledger, req, ctx, id)
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("bookmark") => {
            set_bookmark(state, ledger, req, ctx, id)
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("reports") => {
            create_report(state, ledger, req, ctx, id)
        }
        (Post, [id, sub]) if sub.eq_ignore_ascii_case("applications") => {
            apply_to_post(state, ledger, req, ctx, id)
        }
        (Get | Head, [id, sub]) if sub.eq_ignore_ascii_case("applications") => {
            list_applications(state, ledger, ctx, id)
        }
        (Delete, [id, sub, me])
            if sub.eq_ignore_ascii_case("applications") && me.eq_ignore_ascii_case("me") =>
        {
            withdraw_application(state, ledger, ctx, id)
        }
        (Patch, [id, sub, app_id]) if sub.eq_ignore_ascii_case("applications") => {
            set_application_status(state, ledger, req, ctx, id, app_id)
        }
        _ => Ok(None),
    }
}

fn list_posts(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = optional_active_actor(state, ctx)?;
    let viewer_id = actor.as_ref().map(|a| a.id.as_str());
    let can_moderate = actor.as_ref().is_some_and(|a| a.staff());
    let query = parse_list_query(req, viewer_id)?;
    let now = unix_timestamp_ms();
    let q_lower = query.q.to_lowercase();
    let out = run_ledger(state, ledger, true, |ws| {
        let mut matched: Vec<&CollabPostRecord> = ws
            .collab_posts
            .values()
            .filter(|p| matches_post_filter(ws, p, &query, viewer_id, &q_lower, now))
            .collect();
        matched.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms).then_with(|| b.id.cmp(&a.id)));
        let has_more = matched.len() > 24;
        matched.truncate(24);
        let profiles = state.domain_profiles(matched.iter().map(|p| p.user_id.as_str()), false)?;
        let items: Vec<Value> = matched
            .iter()
            .map(|p| {
                let saved = viewer_id
                    .is_some_and(|uid| ws.collab_bookmarks.contains(&post_user_key(&p.id, uid)));
                project_post(p, &display_name_of(&profiles, &p.user_id), saved, now)
            })
            .collect();
        let next_cursor = if has_more {
            matched.last().map(|p| format!("{}|{}", format_iso8601_utc(p.created_at_ms), p.id))
        } else {
            None
        };
        Ok(json!({ "items": items, "nextCursor": next_cursor, "hasMore": has_more, "canModerate": can_moderate }))
    })?;
    Ok(Some(HttpResponse::json(200, &out)))
}

fn matches_post_filter(
    ws: &HiringWorkspace,
    p: &CollabPostRecord,
    query: &PostListQuery,
    viewer_id: Option<&str>,
    q_lower: &str,
    now: u64,
) -> bool {
    if p.deleted_at_ms.is_some()
        || (query.view != "mine" && p.hidden)
        || (query.post_type != "all" && p.post_type != query.post_type)
        || (query.role != "all" && p.role != query.role)
        || (query.pay_type != "all" && p.pay_type != query.pay_type)
        || (query.work_mode != "all" && p.work_mode != query.work_mode)
    {
        return false;
    }
    let status_ok = match query.status.as_str() {
        "open" => p.status == "open" && p.deadline_at_ms.is_none_or(|d| d >= now),
        "closed" => p.status == "closed" || (p.status == "open" && p.deadline_at_ms.is_some_and(|d| d < now)),
        "all" => true,
        other => p.status == other,
    };
    if !status_ok {
        return false;
    }
    if !q_lower.is_empty()
        && !p.title.to_lowercase().contains(q_lower)
        && !p.details.description.to_lowercase().contains(q_lower)
    {
        return false;
    }
    let view_ok = match query.view.as_str() {
        "mine" => viewer_id == Some(p.user_id.as_str()),
        "saved" => viewer_id.is_some_and(|u| ws.collab_bookmarks.contains(&post_user_key(&p.id, u))),
        "applied" => viewer_id.is_some_and(|u| {
            ws.collab_applications
                .values()
                .any(|a| a.post_id == p.id && a.user_id == u && a.status != "withdrawn")
        }),
        _ => true,
    };
    if !view_ok {
        return false;
    }
    query
        .cursor
        .as_ref()
        .is_none_or(|(c_ms, c_id)| (p.created_at_ms, p.id.as_str()) < (*c_ms, c_id.as_str()))
}

fn get_post(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let id = check_collab_uuid(raw_id)?;
    let actor = optional_active_actor(state, ctx)?;
    let viewer_id = actor.as_ref().map(|a| a.id.as_str());
    let can_moderate = actor.as_ref().is_some_and(|a| a.staff());
    let now = unix_timestamp_ms();
    let out = run_ledger(state, ledger, true, |ws| {
        let post = find_readable_post(ws, &id, viewer_id, can_moderate)?;
        let own_app = viewer_id.and_then(|uid| {
            ws.collab_applications
                .values()
                .find(|a| a.post_id == id && a.user_id == uid)
        });
        let mut user_ids = vec![post.user_id.as_str()];
        if let Some(app) = own_app {
            user_ids.push(app.user_id.as_str());
        }
        let profiles = state.domain_profiles(user_ids, false)?;
        let saved = viewer_id.is_some_and(|u| ws.collab_bookmarks.contains(&post_user_key(&post.id, u)));
        Ok(json!({
            "post": project_post(post, &display_name_of(&profiles, &post.user_id), saved, now),
            "application": own_app.map(|a| project_application(a, &display_name_of(&profiles, &a.user_id))).unwrap_or(Value::Null),
            "canManage": viewer_id == Some(post.user_id.as_str()),
            "canModerate": can_moderate,
        }))
    })?;
    Ok(Some(HttpResponse::json(200, &out)))
}

fn create_post(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "create", 8, now)?;
    let obj = parse_json_obj(&req.body)?;
    let input = validate_collab_input(&obj, now)?;
    let out = run_ledger(state, ledger, false, |ws| {
        let daily = ws.collab_posts.values().filter(|p| p.user_id == actor && p.created_at_ms.saturating_add(DAY_MS) >= now).count();
        let active = ws.collab_posts.values().filter(|p| p.user_id == actor && p.deleted_at_ms.is_none()).count();
        if daily >= 5 || active >= 100 {
            return Err(too_many("공고는 최근 24시간 5개, 계정당 보관 공고 100개까지 등록할 수 있어요."));
        }
        let id = random_uuid_v4();
        ws.collab_posts.insert(
            id.clone(),
            CollabPostRecord {
                id: id.clone(), user_id: actor, post_type: input.post_type, role: input.role,
                title: input.title, pay_type: input.pay_type, work_mode: input.work_mode,
                status: "open".into(), details: input.details, deadline_at_ms: input.deadline_at_ms,
                version: 1, hidden: false, deleted_at_ms: None, created_at_ms: now, updated_at_ms: now,
            },
        );
        Ok(json!({ "id": id }))
    })?;
    Ok(Some(HttpResponse::json(201, &out)))
}

fn update_post(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "update", 40, now)?;
    let id = check_collab_uuid(raw_id)?;
    let obj = parse_json_obj(&req.body)?;
    let version = version_of(&obj)?;
    let input = validate_collab_input(&obj, now)?;
    let out = run_ledger(state, ledger, false, |ws| {
        check_post_owner(lock_live_post(ws, &id)?, &actor, Some(version))?;
        if let Some(p) = ws.collab_posts.get_mut(&id) {
            p.post_type = input.post_type;
            p.role = input.role;
            p.title = input.title;
            p.pay_type = input.pay_type;
            p.work_mode = input.work_mode;
            p.details = input.details;
            p.deadline_at_ms = input.deadline_at_ms;
            p.version = p.version.saturating_add(1);
            p.updated_at_ms = now;
        }
        invalidate_automation_for_post(ws, &id, now);
        Ok(crate::http_types::json_ok())
    })?;
    Ok(Some(HttpResponse::json(200, &out)))
}

fn set_post_status(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "status", 40, now)?;
    let id = check_collab_uuid(raw_id)?;
    let obj = parse_json_obj(&req.body)?;
    let version = version_of(&obj)?;
    let status = obj
        .get("status")
        .and_then(Value::as_str)
        .filter(|s| COLLAB_STATUS.contains(s))
        .ok_or_else(|| ApiError::bad_request("모집 상태를 확인해 주세요."))?
        .to_string();
    let out = run_ledger(state, ledger, false, |ws| {
        let post = lock_live_post(ws, &id)?;
        check_post_owner(post, &actor, Some(version))?;
        if status == "open" && post.deadline_at_ms.is_some_and(|d| d < now) {
            return Err(ApiError::conflict("collab_post_expired", "마감일을 수정한 뒤 모집을 재개해 주세요.", None));
        }
        let unavailable = status != "open" || post.hidden;
        if let Some(p) = ws.collab_posts.get_mut(&id) {
            p.status = status;
            p.version = p.version.saturating_add(1);
            p.updated_at_ms = now;
        }
        invalidate_automation_for_post(ws, &id, now);
        if unavailable {
            apply_post_unavailable_cascade(ws, &id, now);
        }
        Ok(crate::http_types::json_ok())
    })?;
    Ok(Some(HttpResponse::json(200, &out)))
}

fn delete_post(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_user(state, ctx)?;
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor, "delete", 40, now)?;
    let id = check_collab_uuid(raw_id)?;
    let out = run_ledger(state, ledger, false, |ws| {
        check_post_owner(lock_live_post(ws, &id)?, &actor, None)?;
        if let Some(p) = ws.collab_posts.get_mut(&id) {
            p.deleted_at_ms = Some(now);
            p.version = p.version.saturating_add(1);
            p.updated_at_ms = now;
        }
        let app_targets: Vec<(String, String)> = ws
            .collab_applications
            .values()
            .filter(|a| a.post_id == id)
            .map(|a| (a.id.clone(), a.user_id.clone()))
            .collect();
        for (app_id, applicant_id) in app_targets {
            if let Some(app) = ws.collab_applications.get_mut(&app_id) {
                app.status = "withdrawn".into();
                app.message.clear();
                app.contact.clear();
                app.portfolio_url.clear();
                app.updated_at_ms = now;
            }
            apply_application_withdrawn_cascade(ws, &app_id, &id, &applicant_id, now);
        }
        let prefix = format!("{id}:");
        ws.collab_bookmarks.retain(|k| !k.starts_with(&prefix));
        invalidate_automation_for_post(ws, &id, now);
        apply_post_unavailable_cascade(ws, &id, now);
        Ok(crate::http_types::json_ok())
    })?;
    Ok(Some(HttpResponse::json(200, &out)))
}

fn list_reports(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    if !actor.staff() {
        return Err(ApiError::forbidden("운영자만 신고를 볼 수 있어요."));
    }
    let out = run_ledger(state, ledger, true, |ws| {
        let mut rows: Vec<(&CollabReportRecord, &CollabPostRecord)> = ws
            .collab_reports
            .values()
            .filter_map(|r| {
                ws.collab_posts
                    .get(&r.post_id)
                    .filter(|p| p.deleted_at_ms.is_none())
                    .map(|p| (r, p))
            })
            .collect();
        rows.sort_by_key(|a| std::cmp::Reverse(a.0.created_at_ms));
        rows.truncate(100);
        let items: Vec<Value> = rows
            .into_iter()
            .map(|(r, p)| {
                json!({
                    "postId": r.post_id, "title": p.title, "hidden": p.hidden,
                    "reason": r.reason, "createdAt": format_iso8601_utc(r.created_at_ms),
                })
            })
            .collect();
        Ok(Value::Array(items))
    })?;
    Ok(Some(HttpResponse::json(200, &out)))
}

fn moderate_post(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    let actor = require_active_actor(state, ctx)?;
    if !actor.staff() {
        return Err(ApiError::forbidden("운영자만 공개 여부를 변경할 수 있어요."));
    }
    let now = unix_timestamp_ms();
    check_write_gate(ledger, &actor.id, "moderate", 40, now)?;
    let id = check_collab_uuid(raw_id)?;
    let obj = parse_json_obj(&req.body)?;
    let hidden = obj
        .get("hidden")
        .and_then(Value::as_bool)
        .ok_or_else(|| ApiError::bad_request("공개 여부를 확인해 주세요."))?;
    let out = run_ledger(state, ledger, false, |ws| {
        let unavailable = hidden || lock_live_post(ws, &id)?.status != "open";
        if let Some(p) = ws.collab_posts.get_mut(&id) {
            p.hidden = hidden;
            p.version = p.version.saturating_add(1);
            p.updated_at_ms = now;
        }
        invalidate_automation_for_post(ws, &id, now);
        if unavailable {
            apply_post_unavailable_cascade(ws, &id, now);
        }
        Ok(crate::http_types::json_ok())
    })?;
    Ok(Some(HttpResponse::json(200, &out)))
}
