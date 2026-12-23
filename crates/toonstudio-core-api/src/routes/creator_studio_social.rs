#![forbid(unsafe_code)]
//! 창작 스튜디오 팀·댓글·공유 에셋·시리즈·챌린지·팔로우 피드 핸들러.

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::creator_studio_store::{
    no_store_json, parse_json, project_work, require_user, seeded_challenges, CreatorStudioState,
    SeriesRecord, SharedAssetRecord,
};
use crate::routes::creator_studio_team::{
    dispatch_work_team_and_comments, list_my_invitations, list_my_team_works,
};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;

pub fn handle_social(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CreatorStudioState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    if path.starts_with("/api/creator/works/") {
        if let Some(res) = dispatch_work_team_and_comments(req, ctx, state)? {
            return Ok(Some(res));
        }
    }
    match (&req.method, path) {
        (HttpMethod::Get, "/api/creator/team/invitations") => {
            list_my_invitations(ctx, state).map(Some)
        }
        (HttpMethod::Get, "/api/creator/team/works") => list_my_team_works(ctx, state).map(Some),
        (HttpMethod::Get, "/api/creator/assets") => list_assets(req, ctx, state, false).map(Some),
        (HttpMethod::Get, "/api/creator/assets/catalog") => {
            list_assets(req, ctx, state, true).map(Some)
        }
        (HttpMethod::Get, "/api/creator/assets/moderation") => {
            list_asset_moderation(ctx, storage, state).map(Some)
        }
        (HttpMethod::Post, "/api/creator/assets") => publish_asset(req, ctx, state).map(Some),
        (HttpMethod::Post, "/api/creator/assets/generate") => {
            generate_asset(req, ctx, state).map(Some)
        }
        (HttpMethod::Get, "/api/creator/series") => list_series(req, state).map(Some),
        (HttpMethod::Post, "/api/creator/series") => create_series(req, ctx, state).map(Some),
        (HttpMethod::Get | HttpMethod::Head, "/api/creator/challenges") => {
            Ok(Some(public_read_json(
                req,
                ctx,
                &json!({ "challenges": seeded_challenges() }),
            )))
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/creator/users") => {
            search_creator_directory(req, ctx, state).map(Some)
        }
        (HttpMethod::Get, "/api/creator/feed/following") => {
            list_following_feed(ctx, state).map(Some)
        }
        _ => dispatch_tail_routes(req, ctx, storage, state),
    }
}

fn dispatch_tail_routes(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CreatorStudioState,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    if let Some(rest) = path.strip_prefix("/api/creator/assets/") {
        let segs: Vec<&str> = rest.split('/').collect();
        return match (&req.method, segs.as_slice()) {
            (HttpMethod::Get, [id, "content"]) => {
                get_asset_content(id, ctx, storage, state).map(Some)
            }
            (HttpMethod::Delete, [id]) => delete_asset(id, ctx, storage, state).map(Some),
            (HttpMethod::Post, [id, "report"]) => report_asset(id, req, ctx, state).map(Some),
            (HttpMethod::Patch, [id, "moderation"]) => {
                moderate_asset(id, req, ctx, storage, state).map(Some)
            }
            (HttpMethod::Post, [id, "use"]) => use_asset(id, ctx, state).map(Some),
            _ => Ok(None),
        };
    }
    if let Some(rest) = path.strip_prefix("/api/creator/series/") {
        let segs: Vec<&str> = rest.split('/').collect();
        return match (&req.method, segs.as_slice()) {
            (HttpMethod::Get, [id]) => get_series(id, state).map(Some),
            (HttpMethod::Patch, [id]) => update_series(id, req, ctx, state).map(Some),
            (HttpMethod::Delete, [id]) => delete_series(id, ctx, storage, state).map(Some),
            (HttpMethod::Get, [sid, "scheduled-publications"]) => {
                list_series_scheduled(sid, ctx, state).map(Some)
            }
            (HttpMethod::Get, [sid, "stats"]) => get_series_stats(sid, ctx, state).map(Some),
            _ => Ok(None),
        };
    }
    if let Some(key) = path.strip_prefix("/api/creator/challenges/") {
        if matches!(req.method, HttpMethod::Get | HttpMethod::Head)
            && !key.is_empty()
            && !key.contains('/')
        {
            let item = seeded_challenges()
                .into_iter()
                .find(|c| c["key"] == key)
                .ok_or_else(|| ApiError::not_found("챌린지를 찾지 못했어요."))?;
            return Ok(Some(public_read_json(req, ctx, &item)));
        }
    }
    if let Some(rest) = path.strip_prefix("/api/creator/users/") {
        let segs: Vec<&str> = rest.split('/').collect();
        return match (&req.method, segs.as_slice()) {
            (HttpMethod::Get, [uid, "profile"]) => get_creator_profile(uid, ctx, state).map(Some),
            (HttpMethod::Post, [uid, "follow"]) => toggle_follow(uid, ctx, state).map(Some),
            _ => Ok(None),
        };
    }
    Ok(None)
}

fn list_assets(
    _req: &HttpRequest,
    _ctx: &RequestContext,
    state: &CreatorStudioState,
    catalog_only: bool,
) -> Result<HttpResponse, ApiError> {
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let assets: Vec<Value> = guard.assets.values()
        .filter(|a| a.moderation_status == "approved")
        .map(|a| if catalog_only {
            json!({ "id": a.id, "name": a.name, "category": a.category, "tags": a.tags, "usesCount": a.uses_count })
        } else {
            json!(a)
        })
        .collect();
    Ok(no_store_json(200, &json!({ "assets": assets })))
}

fn get_asset_content(
    id: &str,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let a = guard
        .assets
        .get(id)
        .ok_or_else(|| ApiError::not_found("소재를 찾지 못했어요."))?;
    let is_admin = ctx
        .auth_user
        .as_ref()
        .and_then(|p| storage.find_user_by_id(&p.user_id))
        .is_some_and(|u| u.role == "admin");
    if a.moderation_status != "approved"
        && !is_admin
        && ctx
            .auth_user
            .as_ref()
            .is_none_or(|p| p.user_id != a.author_id)
    {
        return Err(ApiError::forbidden("접근할 수 없는 소재예요."));
    }
    Ok(no_store_json(
        200,
        &json!({ "id": a.id, "content": a.content }),
    ))
}

fn list_asset_moderation(
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    require_admin(ctx, storage)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let items: Vec<&SharedAssetRecord> = guard
        .assets
        .values()
        .filter(|a| a.reports_count > 0 || a.moderation_status != "approved")
        .collect();
    Ok(no_store_json(200, &json!({ "assets": items })))
}

fn publish_asset(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = parse_json(req)?;
    let name = body
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("소재 이름이 필요해요."))?;
    let rec = SharedAssetRecord {
        id: format!("ast_{}", random_uuid_v4()),
        author_id: actor.to_string(),
        name: name.to_string(),
        category: body
            .get("category")
            .and_then(Value::as_str)
            .unwrap_or("prop")
            .to_string(),
        tags: vec![],
        content: body.get("content").cloned().unwrap_or_else(|| json!({})),
        moderation_status: "approved".to_string(),
        uses_count: 0,
        reports_count: 0,
        created_at: format_iso8601_utc(unix_timestamp_ms()),
    };
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    guard.assets.insert(rec.id.clone(), rec.clone());
    Ok(no_store_json(201, &json!({ "asset": rec })))
}

fn generate_asset(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let body = parse_json(req)?;
    let prompt = body
        .get("prompt")
        .and_then(Value::as_str)
        .unwrap_or("스케치 소재")
        .trim();
    let rec = SharedAssetRecord {
        id: format!("ast_{}", random_uuid_v4()),
        author_id: actor.to_string(),
        name: prompt.chars().take(48).collect(),
        category: "generated".to_string(),
        tags: vec!["ai".to_string()],
        content: json!({ "prompt": prompt }),
        moderation_status: "approved".to_string(),
        uses_count: 0,
        reports_count: 0,
        created_at: format_iso8601_utc(unix_timestamp_ms()),
    };
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    guard.assets.insert(rec.id.clone(), rec.clone());
    Ok(no_store_json(201, &json!({ "asset": rec })))
}

fn delete_asset(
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
    let a = guard
        .assets
        .get(id)
        .ok_or_else(|| ApiError::not_found("소재를 찾지 못했어요."))?;
    if a.author_id != actor && !is_admin {
        return Err(ApiError::forbidden("삭제 권한이 없어요."));
    }
    guard.assets.remove(id);
    Ok(no_store_json(200, &json!({ "ok": true })))
}

fn report_asset(
    id: &str,
    _req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let _actor = require_user(ctx)?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let a = guard
        .assets
        .get_mut(id)
        .ok_or_else(|| ApiError::not_found("소재를 찾지 못했어요."))?;
    a.reports_count += 1;
    Ok(no_store_json(
        200,
        &json!({ "ok": true, "reportsCount": a.reports_count }),
    ))
}

fn moderate_asset(
    id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    require_admin(ctx, storage)?;
    let body = parse_json(req)?;
    let status = body
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("approved");
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let a = guard
        .assets
        .get_mut(id)
        .ok_or_else(|| ApiError::not_found("소재를 찾지 못했어요."))?;
    a.moderation_status = status.to_string();
    Ok(no_store_json(200, &json!({ "asset": a })))
}

fn use_asset(
    id: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let _actor = require_user(ctx)?;
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let a = guard
        .assets
        .get_mut(id)
        .ok_or_else(|| ApiError::not_found("소재를 찾지 못했어요."))?;
    a.uses_count += 1;
    Ok(no_store_json(200, &json!({ "usesCount": a.uses_count })))
}

fn list_series(_req: &HttpRequest, state: &CreatorStudioState) -> Result<HttpResponse, ApiError> {
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let items: Vec<&SeriesRecord> = guard.series.values().collect();
    Ok(no_store_json(200, &json!({ "series": items })))
}

fn create_series(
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
        .ok_or_else(|| ApiError::bad_request("시리즈 제목이 필요해요."))?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let rec = SeriesRecord {
        id: format!("ser_{}", random_uuid_v4()),
        author_id: actor.to_string(),
        title: title.to_string(),
        synopsis: body
            .get("synopsis")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        tags: vec![],
        created_at: now_iso.clone(),
        updated_at: now_iso,
    };
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    guard.series.insert(rec.id.clone(), rec.clone());
    Ok(no_store_json(201, &json!({ "series": rec })))
}

fn get_series(id: &str, state: &CreatorStudioState) -> Result<HttpResponse, ApiError> {
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let s = guard
        .series
        .get(id)
        .ok_or_else(|| ApiError::not_found("시리즈를 찾지 못했어요."))?;
    Ok(no_store_json(200, &json!({ "series": s })))
}

fn update_series(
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
    let s = guard
        .series
        .get_mut(id)
        .ok_or_else(|| ApiError::not_found("시리즈를 찾지 못했어요."))?;
    if s.author_id != actor {
        return Err(ApiError::forbidden("수정 권한이 없어요."));
    }
    if let Some(t) = body.get("title").and_then(Value::as_str) {
        s.title = t.trim().to_string();
    }
    if let Some(syn) = body.get("synopsis").and_then(Value::as_str) {
        s.synopsis = syn.to_string();
    }
    s.updated_at = format_iso8601_utc(unix_timestamp_ms());
    Ok(no_store_json(200, &json!({ "series": s })))
}

fn delete_series(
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
    let s = guard
        .series
        .get(id)
        .ok_or_else(|| ApiError::not_found("시리즈를 찾지 못했어요."))?;
    if s.author_id != actor && !is_admin {
        return Err(ApiError::forbidden("삭제 권한이 없어요."));
    }
    guard.series.remove(id);
    Ok(no_store_json(200, &json!({ "ok": true })))
}

fn list_series_scheduled(
    sid: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let s = guard
        .series
        .get(sid)
        .ok_or_else(|| ApiError::not_found("시리즈를 찾지 못했어요."))?;
    if s.author_id != actor {
        return Err(ApiError::forbidden("조회 권한이 없어요."));
    }
    let scheduled: Vec<Value> = guard
        .works
        .values()
        .filter(|w| w.series_id.as_deref() == Some(sid) && w.scheduled_publish_at.is_some())
        .map(|w| project_work(w, Some(actor)))
        .collect();
    Ok(no_store_json(200, &json!({ "scheduled": scheduled })))
}

fn get_series_stats(
    sid: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let s = guard
        .series
        .get(sid)
        .ok_or_else(|| ApiError::not_found("시리즈를 찾지 못했어요."))?;
    if s.author_id != actor {
        return Err(ApiError::forbidden("조회 권한이 없어요."));
    }
    let works: Vec<&crate::routes::creator_studio_store::WorkRecord> = guard
        .works
        .values()
        .filter(|w| w.series_id.as_deref() == Some(sid))
        .collect();
    let total_likes: usize = works.iter().map(|w| w.likes.len()).sum();
    Ok(no_store_json(
        200,
        &json!({ "seriesId": sid, "workCount": works.len(), "totalLikes": total_likes }),
    ))
}

fn public_read_json(req: &HttpRequest, ctx: &RequestContext, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(200, value);
    if matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && ctx.auth_user.is_none()
        && !crate::routes::native_dispatch::has_sensitive_auth_headers(req)
    {
        res.set_header(
            "Cache-Control",
            "public, max-age=60, s-maxage=300, stale-while-revalidate=900, stale-if-error=86400",
        );
    } else {
        res.set_header("Cache-Control", "private, no-store, max-age=0");
    }
    res.set_header("Vary", "Authorization, Cookie, X-User-Id");
    res
}

fn search_creator_directory(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let q = req
        .query_first("q")
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let mut authors = std::collections::BTreeSet::new();
    for w in guard.works.values() {
        if q.is_empty() || w.author_id.to_ascii_lowercase().contains(&q) {
            authors.insert(w.author_id.clone());
        }
    }
    Ok(public_read_json(
        req,
        ctx,
        &json!({ "creators": authors.into_iter().map(|id| json!({ "id": id })).collect::<Vec<_>>() }),
    ))
}

fn get_creator_profile(
    target_uid: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let guard = state
        .inner
        .read()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let followers = guard
        .follows
        .iter()
        .filter(|(_, dst)| dst == target_uid)
        .count();
    let following = ctx.auth_user.as_ref().is_some_and(|p| {
        guard
            .follows
            .contains(&(p.user_id.clone(), target_uid.to_string()))
    });
    Ok(no_store_json(
        200,
        &json!({ "id": target_uid, "followersCount": followers, "following": following }),
    ))
}

fn toggle_follow(
    target_uid: &str,
    ctx: &RequestContext,
    state: &CreatorStudioState,
) -> Result<HttpResponse, ApiError> {
    let actor = require_user(ctx)?;
    if actor == target_uid {
        return Err(ApiError::bad_request("자신은 팔로우할 수 없어요."));
    }
    let mut guard = state
        .inner
        .write()
        .map_err(|_| ApiError::new(500, json!({ "error": "Creator state poisoned" })))?;
    let key = (actor.to_string(), target_uid.to_string());
    let following = if !guard.follows.remove(&key) {
        guard.follows.insert(key);
        true
    } else {
        false
    };
    Ok(no_store_json(200, &json!({ "following": following })))
}

fn list_following_feed(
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
            w.status == "published"
                && guard
                    .follows
                    .contains(&(actor.to_string(), w.author_id.clone()))
        })
        .map(|w| project_work(w, Some(actor)))
        .collect();
    Ok(no_store_json(200, &json!({ "works": works })))
}

fn require_admin(ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<(), ApiError> {
    let actor = require_user(ctx)?;
    let user = storage
        .find_user_by_id(actor)
        .ok_or_else(|| ApiError::unauthorized(None, "다시 로그인해 주세요."))?;
    if user.role != "admin" {
        return Err(ApiError::forbidden("관리자 권한이 필요해요."));
    }
    Ok(())
}
