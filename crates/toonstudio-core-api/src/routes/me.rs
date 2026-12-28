//! `me` 모듈 핸들러 (`/api/me*`).

use serde_json::{json, Value};

use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::me as pg_me;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::me_validation::{
    empty_creator_role_profile, parse_collection_mutation, parse_merge_input, parse_profile_patch,
    parse_rating_x10, parse_review_tags, parse_review_text, parse_spoiler, parse_title_id,
};
use crate::security_middleware::{
    database_unavailable_503, session_cookie_name, ApiError, RequestContext,
};
use crate::storage::CoreStorage;
use crate::storage_domain_types::{CollectionMutationCommand, MeMergeInput, MeReviewInput};
use crate::storage_types::StorageError;

const VALID_READ_STATES: [&str; 6] = ["want", "reading", "paused", "hiatus", "done", "dropped"];

pub(super) fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), "private, no-store, max-age=0".into()));
    err
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    if let Some(res) = crate::routes::me_canon_world::handle(req, ctx, storage)
        .map_err(private_no_store_err)?
    {
        return Ok(Some(res));
    }
    let path = crate::routes::native_dispatch::collapsed_lower_path(&req.normalized_lower_path);
    match (&req.method, path.as_ref()) {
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
    .map_err(private_no_store_err)
}

pub fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &crate::routes::CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if !state.config.is_pg17_domain_enabled("me") {
        return handle(req, ctx, &state.config, state.storage.as_ref())
            .map_err(private_no_store_err);
    }
    let pool = state
        .pg_rw
        .as_deref()
        .ok_or_else(|| private_no_store_err(database_unavailable_503("me")))?;
    handle_pg17(req, ctx, &state.config, pool).map_err(private_no_store_err)
}

fn handle_pg17(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    pool: &PgRwPool,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_pg17_inner(req, ctx, config, pool).map_err(private_no_store_err)
}

fn handle_pg17_inner(
    req: &HttpRequest,
    ctx: &RequestContext,
    config: &ServerConfig,
    pool: &PgRwPool,
) -> Result<Option<HttpResponse>, ApiError> {
    if let Some(res) = crate::routes::me_canon_world::handle_pg17(req, ctx, pool)? {
        return Ok(Some(res));
    }
    let path = crate::routes::native_dispatch::collapsed_lower_path(&req.normalized_lower_path);
    let res = match (&req.method, path.as_ref()) {
        (HttpMethod::Get | HttpMethod::Head, "/api/me") => {
            let uid = require_uid(ctx)?;
            let snap = pg_me::load_me(pool, uid).map_err(map_pg_rw_error)?;
            no_store(200, &snap)
        }
        (HttpMethod::Patch, "/api/me/profile") => {
            let uid = require_uid(ctx)?;
            let body = require_body_obj(req)?;
            let patch = parse_profile_patch(&body)?;
            let updated = pg_me::update_profile(pool, uid, patch).map_err(map_pg_rw_error)?;
            no_store(200, &json!({ "profile": updated }))
        }
        (HttpMethod::Delete, "/api/me/account") => {
            let uid = require_uid(ctx)?;
            let deleted_at = pg_me::delete_my_account(pool, uid).map_err(map_pg_rw_error)?;
            let mut out = no_store(200, &json!({ "ok": true, "deletedAt": deleted_at }));
            out.clear_cookie(session_cookie_name(config), config.is_production());
            out
        }
        (HttpMethod::Post, "/api/me/review") => {
            let uid = require_uid(ctx)?;
            let input = parse_review_input(req)?;
            pg_me::upsert_review(pool, uid, input).map_err(map_pg_rw_error)?;
            no_store(201, &json!({ "ok": true }))
        }
        (HttpMethod::Delete, "/api/me/review") => {
            let uid = require_uid(ctx)?;
            let body = require_body_obj(req)?;
            let title_id = require_title_id(&body)?;
            pg_me::delete_review(pool, uid, &title_id).map_err(map_pg_rw_error)?;
            no_store(200, &json!({ "ok": true }))
        }
        (HttpMethod::Post, "/api/me/review-like") => {
            let uid = require_uid(ctx)?;
            let review_id = parse_review_like_id(req)?;
            let liked = pg_me::toggle_review_like(pool, uid, &review_id).map_err(map_pg_rw_error)?;
            no_store(201, &json!({ "ok": true, "liked": liked }))
        }
        (HttpMethod::Post, "/api/me/rating") => {
            let uid = require_uid(ctx)?;
            let (title_id, val_x10) = parse_rating_input(req)?;
            pg_me::set_rating(pool, uid, &title_id, val_x10).map_err(map_pg_rw_error)?;
            no_store(201, &json!({ "ok": true }))
        }
        (HttpMethod::Post, "/api/me/read") => {
            let uid = require_uid(ctx)?;
            let (title_id, opt_state) = parse_read_input(req)?;
            pg_me::set_read_state(pool, uid, &title_id, opt_state.as_deref())
                .map_err(map_pg_rw_error)?;
            no_store(201, &json!({ "ok": true }))
        }
        (HttpMethod::Post, "/api/me/subscription") => {
            let uid = require_uid(ctx)?;
            let body = require_body_obj(req)?;
            let title_id = require_title_id(&body)?;
            let subscribed =
                pg_me::toggle_subscription(pool, uid, &title_id).map_err(map_pg_rw_error)?;
            no_store(201, &json!({ "ok": true, "subscribed": subscribed }))
        }
        (HttpMethod::Post, "/api/me/collection") => {
            let uid = require_uid(ctx)?;
            let cmd = parse_collection_cmd(req)?;
            let out = pg_me::mutate_collection(pool, uid, cmd).map_err(map_pg_rw_error)?;
            no_store(201, &out)
        }
        (HttpMethod::Post, "/api/me/merge") => {
            let uid = require_uid(ctx)?;
            let parsed = parse_merge_payload(req)?;
            let out = pg_me::merge_local_state(pool, uid, parsed).map_err(map_pg_rw_error)?;
            no_store(201, &out)
        }
        _ => return Ok(None),
    };
    Ok(Some(res))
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
    let mapped = match err {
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
    };
    private_no_store_err(mapped)
}

pub(super) fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details),
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "code": "RATE_LIMITED",
                "message": m,
            }),
        ),
        PgRwError::Unavailable(msg) | PgRwError::InvalidConfig(msg) => {
            let redacted = crate::pg_tls::redact_pg_error_text(&msg, "");
            eprintln!(
                "{}",
                json!({
                    "level": "error",
                    "event": "pg17_me_error",
                    "message": redacted,
                })
            );
            database_unavailable_503("me")
        }
    };
    private_no_store_err(mapped)
}

fn parse_review_input(req: &HttpRequest) -> Result<MeReviewInput, ApiError> {
    let body = require_body_obj(req)?;
    let title_id = require_title_id(&body)?;
    let rating_x10 = parse_rating_x10(body.get("rating"))?;
    let text = parse_review_text(body.get("text"))?;
    let tags = parse_review_tags(body.get("tags"))?;
    let spoiler = parse_spoiler(body.get("spoiler"));
    let created_at = format_iso8601_utc(unix_timestamp_ms());
    Ok(MeReviewInput {
        title_id,
        rating_x10,
        text,
        tags,
        spoiler,
        created_at,
    })
}

fn parse_review_like_id(req: &HttpRequest) -> Result<String, ApiError> {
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
    Ok(review_id.to_string())
}

fn parse_rating_input(req: &HttpRequest) -> Result<(String, Option<i32>), ApiError> {
    let body = require_body_obj(req)?;
    let title_id = require_title_id(&body)?;
    let val_x10 = match body.get("value") {
        None | Some(Value::Null) => None,
        Some(v) => Some(parse_rating_x10(Some(v))?),
    };
    Ok((title_id, val_x10))
}

fn parse_read_input(req: &HttpRequest) -> Result<(String, Option<String>), ApiError> {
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
    Ok((title_id, opt_state))
}

fn parse_collection_cmd(req: &HttpRequest) -> Result<CollectionMutationCommand, ApiError> {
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
    Ok(cmd)
}

fn parse_merge_payload(req: &HttpRequest) -> Result<MeMergeInput, ApiError> {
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
    Ok(parsed)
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
    let input = parse_review_input(req)?;
    storage
        .upsert_me_review(uid, input)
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
    let review_id = parse_review_like_id(req)?;
    let liked = storage
        .toggle_me_review_like(uid, &review_id)
        .map_err(map_storage_error)?;
    Ok(no_store(201, &json!({ "ok": true, "liked": liked })))
}

fn upsert_rating(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let uid = require_uid(ctx)?;
    let (title_id, val_x10) = parse_rating_input(req)?;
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
    let (title_id, opt_state) = parse_read_input(req)?;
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
    let cmd = parse_collection_cmd(req)?;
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
    let parsed = parse_merge_payload(req)?;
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

    #[test]
    fn pg_rw_error_mapper_preserves_conflicts_and_redacts_unavailable() {
        let canon_conflict = map_pg_rw_error(PgRwError::Conflict {
            code: Some("canon_revision_conflict".into()),
            message: "충돌".into(),
            details: Some(json!({ "latest": { "revision": 2 } })),
        });
        assert_eq!(canon_conflict.status, 409);
        assert_eq!(canon_conflict.body["code"], "canon_revision_conflict");
        assert_eq!(canon_conflict.body["latest"]["revision"], 2);

        let generic_conflict = map_pg_rw_error(PgRwError::Conflict {
            code: None,
            message: "중복".into(),
            details: None,
        });
        assert_eq!(generic_conflict.status, 409);
        assert_eq!(generic_conflict.body["code"], "CONFLICT");

        let unavail = map_pg_rw_error(PgRwError::Unavailable(
            "postgres://u:secret@db:5432/app failed".into(),
        ));
        assert_eq!(unavail.status, 503);
        assert_eq!(unavail.body["code"], "DATABASE_UNAVAILABLE");
        assert_eq!(unavail.body["capability"], "me");
        assert!(!unavail.body.to_string().contains("secret"));
        for err in [&canon_conflict, &generic_conflict, &unavail] {
            assert!(err.headers.iter().any(|(k, v)| {
                k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"
            }));
        }
    }

    #[test]
    fn me_attaches_private_no_store_on_4xx_and_collapses_double_slashes() {
        let (storage, config, ctx) = test_storage_and_ctx();
        let anon = RequestContext {
            request_id: "req-me-anon".into(),
            auth_user: None,
            auth_source: None,
        };
        let (path, normalized_lower_path, raw_query, query) = parse_request_target("/api//me");
        let get_req = HttpRequest {
            method: HttpMethod::Get,
            raw_target: "/api//me".into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: Vec::new(),
            body: Bytes::new(),
        };
        let err = handle(&get_req, &anon, &config, &storage)
            .map(|_| ())
            .expect_err("double-slash /api//me must match and return 401");
        assert_eq!(err.status, 401);
        assert!(err.headers.iter().any(|(k, v)| {
            k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"
        }));

        let bad_req = post_json("/api//me/rating", json!({ "titleId": "" }));
        let bad_err = handle(&bad_req, &ctx, &config, &storage)
            .map(|_| ())
            .expect_err("double-slash /api//me/rating must match and return 400");
        assert_eq!(bad_err.status, 400);
        assert!(bad_err.headers.iter().any(|(k, v)| {
            k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"
        }));
    }
}
