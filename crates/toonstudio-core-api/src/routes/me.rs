//! `me` 모듈 핸들러 (`/api/me*`).

use serde_json::{json, Value};

use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::me_validation::{
    empty_creator_role_profile, parse_collection_mutation, parse_merge_input, parse_profile_patch,
    parse_rating_x10, parse_review_tags, parse_review_text, parse_spoiler, parse_title_id,
};
use crate::security_middleware::{session_cookie_name, ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_domain_types::{CollectionMutationCommand, MeReviewInput};
use crate::storage_types::StorageError;

const VALID_READ_STATES: [&str; 6] = ["want", "reading", "paused", "hiatus", "done", "dropped"];

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    if let Some(res) = crate::routes::me_canon_world::handle(req, ctx, storage)? {
        return Ok(Some(res));
    }
    match (&req.method, req.normalized_lower_path.as_str()) {
        (HttpMethod::Get | HttpMethod::Head, "/api/me") => get_me(ctx, storage).map(Some),
        (HttpMethod::Patch, "/api/me/profile") => update_profile(req, ctx, storage).map(Some),
        (HttpMethod::Delete, "/api/me/account") => delete_account(ctx, config, storage).map(Some),
        (HttpMethod::Post, "/api/me/review") => upsert_review(req, ctx, storage).map(Some),
        (HttpMethod::Delete, "/api/me/review") => delete_review(req, ctx, storage).map(Some),
        (HttpMethod::Post, "/api/me/review-like") => {
            toggle_review_like(req, ctx, storage).map(Some)
        }
        (HttpMethod::Post, "/api/me/rating") => upsert_rating(req, ctx, storage).map(Some),
        (HttpMethod::Post, "/api/me/read") => upsert_read(req, ctx, storage).map(Some),
        (HttpMethod::Post, "/api/me/subscription") => {
            toggle_subscription(req, ctx, storage).map(Some)
        }
        (HttpMethod::Post, "/api/me/collection") => mutate_collection(req, ctx, storage).map(Some),
        (HttpMethod::Post, "/api/me/merge") => merge_me(req, ctx, storage).map(Some),
        _ => Ok(None),
    }
}

fn require_uid(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))
}

fn require_body_obj(req: &HttpRequest) -> Result<Value, ApiError> {
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문(JSON 객체)이 필요해요."))?;
    if !val.is_object() {
        return Err(ApiError::bad_request("요청 본문(JSON 객체)이 필요해요."));
    }
    Ok(val)
}

fn reject_reserved_market_id(id: &str) -> Result<(), ApiError> {
    if crate::routes::creator_marketplace::is_market_social_reserved_id(id) {
        return Err(ApiError::bad_request(
            crate::routes::creator_marketplace::MARKET_SOCIAL_BOUNDARY_MESSAGE,
        ));
    }
    Ok(())
}

fn require_title_id(body: &Value) -> Result<String, ApiError> {
    let id = parse_title_id(body.get("titleId"))?;
    reject_reserved_market_id(&id)?;
    Ok(id)
}

fn map_storage_error(err: StorageError) -> ApiError {
    match err {
        StorageError::NotFound(m) => ApiError::not_found(&m),
        StorageError::Forbidden(m) => ApiError::forbidden(&m),
        StorageError::BadRequest(m) => ApiError::bad_request(&m),
        StorageError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(&code, &message, details),
        StorageError::Unavailable(m) => ApiError::new(503, json!({ "error": m })),
        other => ApiError::new(500, json!({ "error": other.to_string() })),
    }
}

fn no_store(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

fn get_me(ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let snap = storage.get_me_snapshot(uid).map_err(map_storage_error)?;
    Ok(no_store(200, &snap))
}

fn update_profile(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = require_body_obj(req)?;
    let patch = parse_profile_patch(&body)?;
    let updated = storage
        .update_user_profile(uid, patch)
        .map_err(map_storage_error)?;
    let profile = json!({
        "id": updated.id,
        "name": updated.name,
        "image": updated.image,
        "avatar": updated.avatar,
        "email": updated.email,
        "bio": updated.bio,
        "creatorRoleProfile": updated.creator_role_profile.unwrap_or_else(empty_creator_role_profile),
        "regionSettings": updated.region_settings,
    });
    Ok(no_store(200, &json!({ "profile": profile })))
}

fn delete_account(
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let deleted_at = storage
        .soft_delete_user(uid, &now_iso)
        .map_err(map_storage_error)?;
    let mut res = no_store(200, &json!({ "ok": true, "deletedAt": deleted_at }));
    res.clear_cookie(session_cookie_name(config), config.is_production());
    Ok(res)
}

fn upsert_review(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = require_body_obj(req)?;
    let title_id = require_title_id(&body)?;
    let rating_x10 = parse_rating_x10(body.get("rating"))?;
    let text = parse_review_text(body.get("text"))?;
    let tags = parse_review_tags(body.get("tags"))?;
    let spoiler = parse_spoiler(body.get("spoiler"));
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    storage
        .upsert_me_review(
            uid,
            MeReviewInput {
                title_id,
                rating_x10,
                text,
                tags,
                spoiler,
                created_at: now_iso,
            },
        )
        .map_err(map_storage_error)?;
    Ok(no_store(201, &json!({ "ok": true })))
}

fn delete_review(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = require_body_obj(req)?;
    let title_id = require_title_id(&body)?;
    storage
        .delete_me_review(uid, &title_id)
        .map_err(map_storage_error)?;
    Ok(no_store(200, &json!({ "ok": true })))
}

fn toggle_review_like(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = require_body_obj(req)?;
    let review_id = body
        .get("reviewId")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if review_id.is_empty() {
        return Err(ApiError::bad_request("reviewId 필요"));
    }
    reject_reserved_market_id(review_id)?;
    let liked = storage
        .toggle_me_review_like(uid, review_id)
        .map_err(map_storage_error)?;
    Ok(no_store(201, &json!({ "ok": true, "liked": liked })))
}

fn upsert_rating(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = require_body_obj(req)?;
    let title_id = require_title_id(&body)?;
    let val_x10 = match body.get("value") {
        None | Some(Value::Null) => None,
        Some(v) => Some(parse_rating_x10(Some(v))?),
    };
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    storage
        .upsert_me_rating(uid, &title_id, val_x10, &now_iso)
        .map_err(map_storage_error)?;
    Ok(no_store(201, &json!({ "ok": true })))
}

fn upsert_read(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = require_body_obj(req)?;
    let title_id = require_title_id(&body)?;
    let state = body
        .get("state")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    let opt_state = if state.is_empty() {
        None
    } else if VALID_READ_STATES.contains(&state) {
        Some(state.to_string())
    } else {
        return Err(ApiError::bad_request("잘못된 state"));
    };
    storage
        .upsert_me_read(uid, &title_id, opt_state)
        .map_err(map_storage_error)?;
    Ok(no_store(201, &json!({ "ok": true })))
}

fn toggle_subscription(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = require_body_obj(req)?;
    let title_id = require_title_id(&body)?;
    let subscribed = storage
        .toggle_me_subscription(uid, &title_id)
        .map_err(map_storage_error)?;
    Ok(no_store(
        201,
        &json!({ "ok": true, "subscribed": subscribed }),
    ))
}

fn mutate_collection(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = require_body_obj(req)?;
    let cmd = parse_collection_mutation(&body)?;
    match &cmd {
        CollectionMutationCommand::SetItem { title_id, .. }
        | CollectionMutationCommand::Toggle { title_id, .. } => {
            reject_reserved_market_id(title_id)?;
        }
        CollectionMutationCommand::Create { .. }
        | CollectionMutationCommand::Rename { .. }
        | CollectionMutationCommand::Delete { .. } => {}
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let out = storage
        .mutate_me_collection(uid, cmd, &now_iso)
        .map_err(map_storage_error)?;
    Ok(no_store(201, &out))
}

fn merge_me(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let body = require_body_obj(req)?;
    let parsed = parse_merge_input(&body);
    for tid in parsed
        .ratings
        .iter()
        .map(|(id, _)| id)
        .chain(parsed.reads.iter().map(|(id, _)| id))
        .chain(parsed.subscriptions.iter())
        .chain(parsed.reviews.iter().map(|r| &r.title_id))
        .chain(parsed.liked_reviews.iter())
        .chain(parsed.collections.iter().flat_map(|c| c.title_ids.iter()))
    {
        reject_reserved_market_id(tid)?;
    }
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let out = storage
        .merge_me_data(uid, parsed, &now_iso)
        .map_err(map_storage_error)?;
    Ok(no_store(201, &out))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::http_types::parse_request_target;
    use crate::storage::InMemoryStorage;
    use crate::storage_types::UserRecord;
    use bytes::Bytes;
    use std::collections::BTreeSet;

    fn test_storage_and_ctx() -> (InMemoryStorage, ServerConfig, RequestContext) {
        let storage = InMemoryStorage::new();
        let _ = storage.create_user(UserRecord {
            id: "u-me-1".into(),
            email: "me@example.invalid".into(),
            name: Some("유저".into()),
            avatar: "#336699".into(),
            image: None,
            bio: None,
            password_hash: None,
            email_verified_at: None,
            role: "user".into(),
            status: "active".into(),
            session_version: 1,
            created_at: "2026-01-01T00:00:00.000Z".into(),
            deleted_at: None,
            linked_providers: BTreeSet::new(),
            creator_role_profile: None,
            region_settings: None,
        });
        let config = ServerConfig::from_env_map(|_| None).expect("config");
        let ctx = RequestContext {
            request_id: "req-me".into(),
            auth_user: Some(VerifiedSession {
                user_id: "u-me-1".into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        };
        (storage, config, ctx)
    }

    fn post_json(target: &str, body: Value) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method: HttpMethod::Post,
            raw_target: target.to_string(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: Vec::new(),
            body: Bytes::from(serde_json::to_vec(&body).expect("json")),
        }
    }

    #[test]
    fn collection_rejects_whitespace_padded_reserved_market_ids() {
        let (storage, config, ctx) = test_storage_and_ctx();
        let created = handle(
            &post_json(
                "/api/me/collection",
                json!({ "action": "create", "name": "내 책장" }),
            ),
            &ctx,
            &config,
            &storage,
        )
        .expect("create")
        .expect("handled");
        assert_eq!(created.status, 201);

        for body in [
            json!({
                "action": "toggle",
                "id": "col-1",
                "titleId": "  toonspectrum:market-package:abc  "
            }),
            json!({
                "action": "set-item",
                "id": "col-1",
                "titleId": "\tmarket-review:999\n",
                "included": true
            }),
        ] {
            let err = handle(&post_json("/api/me/collection", body), &ctx, &config, &storage)
                .map(|_| ())
                .expect_err("reserved market id must be blocked after trim");
            assert_eq!(err.status, 400);
        }
    }

    #[test]
    fn merge_rejects_reserved_market_ids_in_liked_reviews_and_collections() {
        let (storage, config, ctx) = test_storage_and_ctx();

        let liked_err = handle(
            &post_json(
                "/api/me/merge",
                json!({
                    "likedReviews": { "  market-review:42  ": true }
                }),
            ),
            &ctx,
            &config,
            &storage,
        )
        .map(|_| ())
        .expect_err("reserved liked review blocked");
        assert_eq!(liked_err.status, 400);

        let col_err = handle(
            &post_json(
                "/api/me/merge",
                json!({
                    "collections": [{
                        "name": "정주행",
                        "titleIds": ["title-ok", "  toonspectrum:market-package:pkg-7  "]
                    }]
                }),
            ),
            &ctx,
            &config,
            &storage,
        )
        .map(|_| ())
        .expect_err("reserved collection titleId blocked");
        assert_eq!(col_err.status, 400);

        let ok = handle(
            &post_json(
                "/api/me/merge",
                json!({
                    "likedReviews": { "rev-normal-1": true },
                    "collections": [{ "name": "정주행", "titleIds": ["title-ok"] }]
                }),
            ),
            &ctx,
            &config,
            &storage,
        )
        .expect("normal merge ok")
        .expect("handled");
        assert_eq!(ok.status, 201);
    }
}
