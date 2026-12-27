//! `community-participation` 모듈 핸들러 (`/api/community/participation*`, `/api/admin/community-participation`).

use std::net::IpAddr;

use serde_json::{json, Map, Value};

use crate::crypto::{hex_encode, hmac_sha256, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::community_participation as pg_cp;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::{shared_rate_limit, CoreState};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_domain_types::ParticipationRecord;
use crate::storage_types::StorageError;

pub const PRIVACY_VERSION: &str = "2026-12-09";
pub const RETENTION_DAYS: u64 = 180;
const MAX_BODY_BYTES: usize = 16_384;
const RATE_LIMITED_MESSAGE: &str = "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요.";
const NO_STORE_CACHE_CONTROL: &str = "no-store, max-age=0";
const ADMIN_NO_STORE_CACHE_CONTROL: &str = "private, no-store, max-age=0";

enum ParticipationRoute {
    Status,
    Summary,
    Create,
    Withdraw,
    AdminList,
}

fn match_route(method: &HttpMethod, path: &str) -> Option<ParticipationRoute> {
    match (method, path) {
        (HttpMethod::Get | HttpMethod::Head, "/api/community/participation/status") => Some(ParticipationRoute::Status),
        (HttpMethod::Get | HttpMethod::Head, "/api/community/participation/summary") => Some(ParticipationRoute::Summary),
        (HttpMethod::Post, "/api/community/participation") => Some(ParticipationRoute::Create),
        (HttpMethod::Post, "/api/community/participation/withdraw") => Some(ParticipationRoute::Withdraw),
        (HttpMethod::Get | HttpMethod::Head, "/api/admin/community-participation") => Some(ParticipationRoute::AdminList),
        _ => None,
    }
}

pub(super) fn matches_path(path: &str) -> bool {
    matches!(
        path.trim_end_matches('/'),
        "/api/community/participation"
            | "/api/community/participation/status"
            | "/api/community/participation/summary"
            | "/api/community/participation/withdraw"
            | "/api/admin/community-participation"
    )
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = match_route(&req.method, req.normalized_lower_path.as_str()) else { return Ok(None); };
    let res = dispatch_storage(&route, req, ctx, storage, None);
    finalize_route_result(&route, res).map(Some)
}

pub(super) fn handle_with_state_and_peer(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    peer: Option<IpAddr>,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = match_route(&req.method, req.normalized_lower_path.as_str()) else { return Ok(None); };
    let resolved_ip = shared_rate_limit::resolve_rate_limit_client_ip_addr(req, peer, &state.config);
    let res = if !state.config.is_pg17_domain_enabled("community-participation") {
        dispatch_storage(&route, req, ctx, state.storage.as_ref(), resolved_ip)
    } else if let Some(pool) = state.pg_rw.as_deref() {
        dispatch_pg17(&route, req, ctx, state, pool, resolved_ip)
    } else {
        Ok(unavailable_response())
    };
    finalize_route_result(&route, res).map(Some)
}

fn dispatch_storage(
    route: &ParticipationRoute,
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    resolved_ip: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    match route {
        ParticipationRoute::Status => get_status(req, storage, resolved_ip),
        ParticipationRoute::Summary => get_summary(req, storage, resolved_ip),
        ParticipationRoute::Create => create_participation(req, storage, resolved_ip),
        ParticipationRoute::Withdraw => withdraw_participation(req, storage, resolved_ip),
        ParticipationRoute::AdminList => list_admin(req, ctx, storage),
    }
}

fn dispatch_pg17(
    route: &ParticipationRoute,
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    pool: &PgRwPool,
    resolved_ip: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    let now_ms = unix_timestamp_ms();
    match route {
        ParticipationRoute::Status => {
            rate_limit_pg17_or_429(req, state, resolved_ip, "part_status", 60, 60_000, now_ms)?;
            if let Err(err) = pg_cp::check_ready(pool) { return map_pg_rw_error(err); }
            Ok(status_response())
        }
        ParticipationRoute::Summary => {
            rate_limit_pg17_or_429(req, state, resolved_ip, "part_status", 60, 60_000, now_ms)?;
            match pg_cp::summarize_collaboration(pool) {
                Ok(summary) => Ok(no_store(200, &summary)),
                Err(err) => map_pg_rw_error(err),
            }
        }
        ParticipationRoute::Create => {
            rate_limit_pg17_or_429(req, state, resolved_ip, "part_submit", 10, 3_600_000, now_ms)?;
            let (submission_id, withdrawal_token, payload, _, _) = parse_create_body(req)?;
            let request_hash = pg_cp::compute_nestjs_request_hmac(&withdrawal_token, &payload);
            let withdrawal_hash = sha256_hex(withdrawal_token.as_bytes());
            match pg_cp::accept(pool, &submission_id, payload, &request_hash, &withdrawal_hash) {
                Ok(receipt_id) => Ok(no_store(200, &json!({ "accepted": true, "receiptId": receipt_id }))),
                Err(err) => map_pg_rw_error(err),
            }
        }
        ParticipationRoute::Withdraw => {
            rate_limit_pg17_or_429(req, state, resolved_ip, "part_withdraw", 20, 3_600_000, now_ms)?;
            let (sub_id, tok) = parse_withdraw_body(req)?;
            let withdrawal_hash = sha256_hex(tok.as_bytes());
            match pg_cp::withdraw(pool, &sub_id, &withdrawal_hash) {
                Ok(receipt_id) => Ok(no_store(200, &json!({ "withdrawn": true, "receiptId": receipt_id }))),
                Err(err) => map_pg_rw_error(err),
            }
        }
        ParticipationRoute::AdminList => dispatch_admin_list_pg17(
            req,
            ctx,
            |actor| pg_cp::ensure_admin(pool, actor),
            |actor, limit, before| pg_cp::list_admin(pool, actor, limit, before),
        ),
    }
}

fn dispatch_admin_list_pg17(
    req: &HttpRequest,
    ctx: &RequestContext,
    ensure_admin: impl FnOnce(&str) -> Result<(), PgRwError>,
    list_admin: impl FnOnce(&str, i64, Option<&str>) -> Result<Value, PgRwError>,
) -> Result<HttpResponse, ApiError> {
    let actor = require_admin_actor(ctx)?;
    if let Err(err) = ensure_admin(actor) {
        return map_pg_rw_error(err).map_err(admin_no_store_err);
    }
    let limit = match pg_cp::parse_strict_limit(req.query_first("limit")) {
        Ok(n) => n,
        Err(err) => return map_pg_rw_error(err).map_err(admin_no_store_err),
    };
    let before = parse_before_uuid(req)?;
    match list_admin(actor, limit, before) {
        Ok(body) => Ok(admin_no_store(200, &body)),
        Err(err) => map_pg_rw_error(err).map_err(admin_no_store_err),
    }
}

fn no_store(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", NO_STORE_CACHE_CONTROL);
    res
}

fn admin_no_store(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", ADMIN_NO_STORE_CACHE_CONTROL);
    res
}

fn set_cache_control_err(mut err: ApiError, value: &str) -> ApiError {
    err.headers.retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers.push(("Cache-Control".into(), value.into()));
    err
}

fn no_store_err(err: ApiError) -> ApiError {
    set_cache_control_err(err, NO_STORE_CACHE_CONTROL)
}

fn admin_no_store_err(err: ApiError) -> ApiError {
    set_cache_control_err(err, ADMIN_NO_STORE_CACHE_CONTROL)
}

fn finalize_route_result(route: &ParticipationRoute, res: Result<HttpResponse, ApiError>) -> Result<HttpResponse, ApiError> {
    let cc = if matches!(route, ParticipationRoute::AdminList) {
        ADMIN_NO_STORE_CACHE_CONTROL
    } else {
        NO_STORE_CACHE_CONTROL
    };
    match res {
        Ok(mut r) => {
            r.set_header("Cache-Control", cc);
            Ok(r)
        }
        Err(err) => Err(set_cache_control_err(err, cc)),
    }
}

fn status_response() -> HttpResponse {
    no_store(200, &json!({ "available": true, "privacyVersion": PRIVACY_VERSION, "retentionDays": RETENTION_DAYS }))
}

fn unavailable_response() -> HttpResponse {
    let mut res = no_store(503, &pg_cp::unavailable_error_payload());
    res.set_header("Retry-After", "30");
    res
}

fn client_key(req: &HttpRequest, resolved_ip: Option<IpAddr>, bucket: &str) -> String {
    let ip = resolved_ip.map(|a| a.to_string());
    let ua = req.single_header("user-agent").unwrap_or("");
    format!("{bucket}:{}", sha256_hex(format!("{}\n{ua}", ip.as_deref().unwrap_or("unknown")).as_bytes()))
}

fn rate_limit_error(window_ms: u64, with_code: bool) -> ApiError {
    if !with_code {
        return no_store_err(ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "message": RATE_LIMITED_MESSAGE })));
    }
    let retry_after_secs = window_ms.div_ceil(1000).max(1);
    let mut err = ApiError::new(
        429,
        json!({
            "statusCode": 429, "error": "Too Many Requests", "code": "rate_limited",
            "message": RATE_LIMITED_MESSAGE, "retryAfterSeconds": retry_after_secs,
        }),
    );
    err.headers.push(("Retry-After".into(), retry_after_secs.to_string()));
    no_store_err(err)
}

fn rate_limit_or_429(req: &HttpRequest, storage: &dyn CoreStorage, resolved_ip: Option<IpAddr>, bucket: &str, limit: usize, window_ms: u64, now_ms: u64) -> Result<(), ApiError> {
    if !storage.check_rate_limit(&client_key(req, resolved_ip, bucket), limit, window_ms, now_ms) {
        return Err(rate_limit_error(window_ms, false));
    }
    Ok(())
}

fn rate_limit_pg17_or_429(req: &HttpRequest, state: &CoreState, resolved_ip: Option<IpAddr>, bucket: &str, limit: usize, window_ms: u64, now_ms: u64) -> Result<(), ApiError> {
    if !state.storage.check_rate_limit(&client_key(req, resolved_ip, bucket), limit, window_ms, now_ms) {
        return Err(rate_limit_error(window_ms, true));
    }
    Ok(())
}

fn get_status(req: &HttpRequest, storage: &dyn CoreStorage, resolved_ip: Option<IpAddr>) -> Result<HttpResponse, ApiError> {
    rate_limit_or_429(req, storage, resolved_ip, "part_status", 60, 60_000, unix_timestamp_ms())?;
    Ok(status_response())
}

fn get_summary(req: &HttpRequest, storage: &dyn CoreStorage, resolved_ip: Option<IpAddr>) -> Result<HttpResponse, ApiError> {
    let now_ms = unix_timestamp_ms();
    rate_limit_or_429(req, storage, resolved_ip, "part_status", 60, 60_000, now_ms)?;
    Ok(no_store(200, &storage.summarize_participation(now_ms).map_err(map_storage_error)?))
}

fn invalid_participation() -> ApiError {
    no_store_err(ApiError::new(400, json!({ "statusCode": 400, "error": "Bad Request", "code": "invalid_participation", "message": pg_cp::INVALID_PARTICIPATION_MESSAGE })))
}

fn too_large_error() -> ApiError {
    no_store_err(ApiError::new(413, json!({ "statusCode": 413, "error": "Payload Too Large", "code": "participation_too_large", "message": "응답 내용이 너무 길어요." })))
}

fn parse_create_body(req: &HttpRequest) -> Result<(String, String, Value, String, String), ApiError> {
    if req.body.len() > MAX_BODY_BYTES { return Err(too_large_error()); }
    let body: Value = serde_json::from_slice(&req.body).map_err(|_| invalid_participation())?;
    if serde_json::to_vec(&body).map(|b| b.len()).unwrap_or(usize::MAX) > MAX_BODY_BYTES {
        return Err(too_large_error());
    }
    parse_participation_body(&body)
}

fn parse_withdraw_body(req: &HttpRequest) -> Result<(String, String), ApiError> {
    if req.body.len() > MAX_BODY_BYTES { return Err(too_large_error()); }
    let body: Value = serde_json::from_slice(&req.body).map_err(|_| invalid_participation())?;
    let obj = body.as_object().ok_or_else(invalid_participation)?;
    if obj.len() != 2 { return Err(invalid_participation()); }
    let sub_id = obj.get("submissionId").and_then(Value::as_str).filter(|s| is_valid_uuid(s)).ok_or_else(invalid_participation)?;
    let tok = obj.get("withdrawalToken").and_then(Value::as_str).filter(|s| is_lower_hex64(s)).ok_or_else(invalid_participation)?;
    Ok((sub_id.to_string(), tok.to_string()))
}

fn create_participation(req: &HttpRequest, storage: &dyn CoreStorage, resolved_ip: Option<IpAddr>) -> Result<HttpResponse, ApiError> {
    let now_ms = unix_timestamp_ms();
    rate_limit_or_429(req, storage, resolved_ip, "part_submit", 10, 3_600_000, now_ms)?;
    let (submission_id, withdrawal_token, payload, role, age_group) = parse_create_body(req)?;
    let canon_bytes = serde_json::to_vec(&crate::operation_policy_logic::canonical_json_value(&payload)).map_err(|_| invalid_participation())?;
    let request_hash = hex_encode(&hmac_sha256(withdrawal_token.as_bytes(), &canon_bytes));
    let withdrawal_hash = sha256_hex(withdrawal_token.as_bytes());
    let expires_at_ms = now_ms + RETENTION_DAYS * 24 * 60 * 60 * 1000;
    let rec = ParticipationRecord {
        receipt_id: submission_id.clone(), role, age_group, request_hash, withdrawal_hash, payload,
        created_at: crate::crypto::format_iso8601_utc(now_ms), created_at_ms: now_ms,
        expires_at: crate::crypto::format_iso8601_utc(expires_at_ms), expires_at_ms,
    };
    if !storage.accept_participation(rec).map_err(map_storage_error)? {
        return Err(no_store_err(ApiError::conflict(pg_cp::PARTICIPATION_CONFLICT_CODE, pg_cp::PARTICIPATION_CONFLICT_MESSAGE, None)));
    }
    Ok(no_store(200, &json!({ "accepted": true, "receiptId": submission_id })))
}

fn withdraw_participation(req: &HttpRequest, storage: &dyn CoreStorage, resolved_ip: Option<IpAddr>) -> Result<HttpResponse, ApiError> {
    let now_ms = unix_timestamp_ms();
    rate_limit_or_429(req, storage, resolved_ip, "part_withdraw", 20, 3_600_000, now_ms)?;
    let (sub_id, tok) = parse_withdraw_body(req)?;
    if !storage.withdraw_participation(&sub_id, &sha256_hex(tok.as_bytes()), now_ms).map_err(map_storage_error)? {
        return Err(no_store_err(ApiError::new(
            404,
            json!({ "statusCode": 404, "error": "Not Found", "code": pg_cp::PARTICIPATION_NOT_FOUND_CODE, "message": pg_cp::PARTICIPATION_NOT_FOUND_MESSAGE }),
        )));
    }
    Ok(no_store(200, &json!({ "withdrawn": true, "receiptId": sub_id })))
}

fn require_admin_actor(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user.as_ref().map(|u| u.user_id.as_str()).filter(|s| !s.is_empty())
        .ok_or_else(|| admin_no_store_err(ApiError::forbidden(pg_cp::ADMIN_FORBIDDEN_MESSAGE)))
}

fn parse_before_uuid(req: &HttpRequest) -> Result<Option<&str>, ApiError> {
    match req.query_first("before") {
        None => Ok(None),
        Some(b) if is_valid_uuid(b) => Ok(Some(b)),
        Some(_) => Err(admin_no_store_err(ApiError::bad_request(pg_cp::INVALID_ADMIN_QUERY_MESSAGE))),
    }
}

fn list_admin(req: &HttpRequest, ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let actor = require_admin_actor(ctx)?;
    let limit = match req.query_first("limit") {
        None => 50,
        Some(s) => match s.parse::<usize>() {
            Ok(n) if (1..=100).contains(&n) => n,
            _ => return Err(admin_no_store_err(ApiError::bad_request(pg_cp::INVALID_ADMIN_QUERY_MESSAGE))),
        },
    };
    let items = storage.list_participation_admin(actor, limit, parse_before_uuid(req)?, unix_timestamp_ms()).map_err(|e| admin_no_store_err(map_storage_error(e)))?;
    Ok(admin_no_store(200, &json!({ "items": items })))
}

fn map_storage_error(err: StorageError) -> ApiError {
    let api_err = match err {
        StorageError::Forbidden(m) => ApiError::forbidden(&m),
        StorageError::BadRequest(m) => ApiError::bad_request(&m),
        StorageError::Conflict { code, message, details } => ApiError::conflict(&code, &message, details),
        StorageError::Unavailable(_) => ApiError::new(503, pg_cp::unavailable_error_payload()),
        other => ApiError::new(500, json!({ "error": other.to_string() })),
    };
    no_store_err(api_err)
}

fn map_pg_rw_error(err: PgRwError) -> Result<HttpResponse, ApiError> {
    match err {
        PgRwError::BadRequest(m) => Err(no_store_err(ApiError::bad_request(&m))),
        PgRwError::Unauthorized(m) => Err(no_store_err(ApiError::unauthorized(None, &m))),
        PgRwError::Forbidden(m) => Err(no_store_err(ApiError::forbidden(&m))),
        PgRwError::NotFound(m) => Err(no_store_err(ApiError::new(404, json!({ "statusCode": 404, "error": "Not Found", "code": pg_cp::PARTICIPATION_NOT_FOUND_CODE, "message": m })))),
        PgRwError::Conflict { code, message, details } => Err(no_store_err(ApiError::conflict(code.as_deref().unwrap_or(pg_cp::PARTICIPATION_CONFLICT_CODE), &message, details))),
        PgRwError::RateLimited(m) => Err(no_store_err(ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "code": "rate_limited", "message": m, "retryAfterSeconds": 60 })))),
        PgRwError::Unavailable(msg) => { log_pg_rw_error("unavailable", &msg); Ok(unavailable_response()) }
        PgRwError::InvalidConfig(msg) => { log_pg_rw_error("invalid_config", &msg); Ok(unavailable_response()) }
    }
}

fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!("{}", json!({ "level": "error", "event": "pg17_community_participation_error", "kind": kind, "message": redacted }));
}

fn is_lower_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn parse_participation_body(body: &Value) -> Result<(String, String, Value, String, String), ApiError> {
    let obj = body.as_object().ok_or_else(invalid_participation)?;
    let role = obj.get("role").and_then(Value::as_str).ok_or_else(invalid_participation)?;
    let age_group = obj.get("ageGroup").and_then(Value::as_str).ok_or_else(invalid_participation)?;
    if !matches!(age_group, "under14" | "14-17" | "18-29" | "30-44" | "45-plus" | "undisclosed") {
        return Err(invalid_participation());
    }
    let consent = obj.get("consent").and_then(Value::as_object).ok_or_else(invalid_participation)?;
    if consent.len() != 3 || consent.get("storage") != Some(&Value::Bool(true)) || consent.get("version").and_then(Value::as_str) != Some(PRIVACY_VERSION) {
        return Err(invalid_participation());
    }
    let contact_consent = consent.get("contact").and_then(Value::as_bool).ok_or_else(invalid_participation)?;
    let sub_id = obj.get("submissionId").and_then(Value::as_str).filter(|s| is_valid_uuid(s)).ok_or_else(invalid_participation)?;
    let tok = obj.get("withdrawalToken").and_then(Value::as_str).filter(|s| is_lower_hex64(s)).ok_or_else(invalid_participation)?;
    const ALLOWED_TOP: [&str; 7] = ["role", "ageGroup", "consent", "answers", "contact", "submissionId", "withdrawalToken"];
    if obj.keys().any(|k| !ALLOWED_TOP.contains(&k.as_str())) { return Err(invalid_participation()); }
    let answers = match role {
        "reader" => parse_reader_answers(obj.get("answers"))?,
        "creator" => parse_creator_answers(obj.get("answers"))?,
        "updates" => parse_empty_answers(obj.get("answers"))?,
        _ => return Err(invalid_participation()),
    };
    let parsed_contact = parse_participation_contact(role, obj.get("contact"))?;
    if parsed_contact.is_some() && (!contact_consent || age_group == "under14" || age_group == "undisclosed") {
        return Err(invalid_participation());
    }
    let mut payload_obj = Map::new();
    payload_obj.insert("role".into(), Value::String(role.to_string()));
    payload_obj.insert("ageGroup".into(), Value::String(age_group.to_string()));
    payload_obj.insert("consent".into(), json!({ "storage": true, "contact": contact_consent, "version": PRIVACY_VERSION }));
    payload_obj.insert("answers".into(), answers);
    if let Some(c) = parsed_contact { payload_obj.insert("contact".into(), c); }
    Ok((sub_id.to_string(), tok.to_string(), Value::Object(payload_obj), role.to_string(), age_group.to_string()))
}

fn has_unreadable_chars(s: &str) -> bool {
    s.chars().any(|c| c == '\x7f' || ((c as u32) < 32 && !matches!(c, '\t' | '\n' | '\r')))
}

fn put_str(out: &mut Map<String, Value>, map: &Map<String, Value>, key: &str, max_chars: usize) -> Result<(), ApiError> {
    let Some(v) = map.get(key) else { return Ok(()); };
    let trimmed = v.as_str().ok_or_else(invalid_participation)?.trim();
    if trimmed.is_empty() || trimmed.chars().count() > max_chars || has_unreadable_chars(trimmed) {
        return Err(invalid_participation());
    }
    out.insert(key.into(), Value::String(trimmed.to_string()));
    Ok(())
}

fn put_enum(out: &mut Map<String, Value>, map: &Map<String, Value>, key: &str, allowed: &[&str]) -> Result<(), ApiError> {
    let Some(v) = map.get(key) else { return Ok(()); };
    let s = v.as_str().ok_or_else(invalid_participation)?;
    if !allowed.contains(&s) { return Err(invalid_participation()); }
    out.insert(key.into(), Value::String(s.to_string()));
    Ok(())
}

fn put_set(out: &mut Map<String, Value>, map: &Map<String, Value>, key: &str, allowed: &[&str], max_len: usize, exclusive_none: bool) -> Result<(), ApiError> {
    let Some(v) = map.get(key) else { return Ok(()); };
    let arr = v.as_array().ok_or_else(invalid_participation)?;
    if arr.len() > max_len { return Err(invalid_participation()); }
    let mut vals = Vec::new();
    for item in arr {
        let s = item.as_str().ok_or_else(invalid_participation)?;
        if !allowed.contains(&s) { return Err(invalid_participation()); }
        if !vals.iter().any(|x| x == s) { vals.push(s.to_string()); }
    }
    vals.sort();
    if exclusive_none && vals.iter().any(|v| v == "none") && vals.len() > 1 {
        return Err(invalid_participation());
    }
    out.insert(key.into(), json!(vals));
    Ok(())
}

fn put_int(out: &mut Map<String, Value>, map: &Map<String, Value>, key: &str, min: i64, max: i64) -> Result<(), ApiError> {
    let Some(v) = map.get(key) else { return Ok(()); };
    let n = v.as_i64().ok_or_else(invalid_participation)?;
    if !(min..=max).contains(&n) { return Err(invalid_participation()); }
    out.insert(key.into(), json!(n));
    Ok(())
}

fn parse_reader_answers(val: Option<&Value>) -> Result<Value, ApiError> {
    let map = val.and_then(Value::as_object).ok_or_else(invalid_participation)?;
    const KEYS: [&str; 8] = ["need", "useIntent", "purchases", "monthlyBudget", "seasonBudget", "supportIntent", "desiredWorks", "feedback"];
    if map.keys().any(|k| !KEYS.contains(&k.as_str())) { return Err(invalid_participation()); }
    let mut out = Map::new();
    put_enum(&mut out, map, "need", &["essential", "useful", "neutral", "unneeded", "unsure"])?;
    put_enum(&mut out, map, "useIntent", &["yes", "maybe", "no"])?;
    put_set(&mut out, map, "purchases", &["episodes", "subscription", "support", "merchandise", "none"], 5, true)?;
    put_enum(&mut out, map, "monthlyBudget", &["none", "under10000", "10000-29999", "30000-49999", "50000-plus"])?;
    put_int(&mut out, map, "seasonBudget", 0, 1_000_000)?;
    put_enum(&mut out, map, "supportIntent", &["yes", "maybe", "no"])?;
    put_str(&mut out, map, "desiredWorks", 300)?;
    put_str(&mut out, map, "feedback", 1000)?;
    Ok(Value::Object(out))
}

fn parse_creator_answers(val: Option<&Value>) -> Result<Value, ApiError> {
    let map = val.and_then(Value::as_object).ok_or_else(invalid_participation)?;
    const KEYS: [&str; 15] = [
        "need", "activity", "activityOther", "painPoints", "painPointsOther",
        "seasonIntent", "seasonNote", "audienceSize", "episodeTarget", "teamSize",
        "collaborationTools", "collaborationPain", "handoffWait", "collaborationIntent", "feedback",
    ];
    if map.keys().any(|k| !KEYS.contains(&k.as_str())) { return Err(invalid_participation()); }
    let mut out = Map::new();
    put_enum(&mut out, map, "need", &["essential", "useful", "neutral", "unneeded", "unsure"])?;
    put_set(&mut out, map, "activity", &["professional", "independent", "student", "hobby", "other"], 5, false)?;
    put_str(&mut out, map, "activityOther", 200)?;
    put_set(&mut out, map, "painPoints", &["income", "discovery", "schedule", "feedback", "production", "none", "other"], 7, true)?;
    put_str(&mut out, map, "painPointsOther", 200)?;
    put_enum(&mut out, map, "seasonIntent", &["yes", "maybe", "no"])?;
    put_str(&mut out, map, "seasonNote", 200)?;
    put_enum(&mut out, map, "audienceSize", &["none", "under100", "100-999", "1000-9999", "10000-plus"])?;
    put_int(&mut out, map, "episodeTarget", 0, 10_000_000)?;
    put_enum(&mut out, map, "teamSize", &["solo", "2-3", "4-6", "7-10", "11-plus", "forming"])?;
    put_set(&mut out, map, "collaborationTools", &["chat", "email", "shared-drive", "spreadsheet", "project-tool", "in-person", "none"], 7, true)?;
    put_enum(&mut out, map, "collaborationPain", &["version-confusion", "unclear-feedback", "approval-delay", "handoff-context", "role-ownership", "none", "unsure"])?;
    put_enum(&mut out, map, "handoffWait", &["under-hour", "same-day", "one-two-days", "three-plus-days", "unknown", "not-applicable"])?;
    put_enum(&mut out, map, "collaborationIntent", &["yes", "maybe", "no"])?;
    put_str(&mut out, map, "feedback", 1000)?;
    Ok(Value::Object(out))
}

fn parse_empty_answers(val: Option<&Value>) -> Result<Value, ApiError> {
    let map = val.and_then(Value::as_object).ok_or_else(invalid_participation)?;
    if !map.is_empty() { return Err(invalid_participation()); }
    Ok(json!({}))
}

fn parse_participation_contact(role: &str, val: Option<&Value>) -> Result<Option<Value>, ApiError> {
    if role == "updates" {
        let map = val.and_then(Value::as_object).ok_or_else(invalid_participation)?;
        if map.len() != 1 { return Err(invalid_participation()); }
        return Ok(Some(json!({ "email": parse_email_field(map.get("email"))? })));
    }
    let Some(raw) = val else { return Ok(None); };
    let map = raw.as_object().ok_or_else(invalid_participation)?;
    if role == "reader" {
        if map.len() != 1 { return Err(invalid_participation()); }
        return Ok(Some(json!({ "email": parse_email_field(map.get("email"))? })));
    }
    if map.is_empty() || map.keys().any(|k| !matches!(k.as_str(), "email" | "penName" | "portfolio" | "workDescription")) {
        return Err(invalid_participation());
    }
    let mut out = Map::new();
    if map.contains_key("email") { out.insert("email".into(), Value::String(parse_email_field(map.get("email"))?)); }
    put_str(&mut out, map, "penName", 80)?;
    if map.contains_key("portfolio") {
        let port = map.get("portfolio").and_then(Value::as_str).map(str::trim).unwrap_or("");
        if port.is_empty() || port.chars().count() > 300 || !is_https_url_no_creds(port) {
            return Err(invalid_participation());
        }
        out.insert("portfolio".into(), Value::String(port.to_string()));
    }
    put_str(&mut out, map, "workDescription", 1000)?;
    Ok(Some(Value::Object(out)))
}

fn parse_email_field(val: Option<&Value>) -> Result<String, ApiError> {
    let raw = val.and_then(Value::as_str).map(str::trim).unwrap_or("").to_ascii_lowercase();
    if raw.is_empty() || raw.len() > 254 || raw.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(invalid_participation());
    }
    let (local, dom) = raw.split_once('@').ok_or_else(invalid_participation)?;
    if local.is_empty() || dom.contains('@') || !dom.contains('.') || dom.split('.').any(str::is_empty) {
        return Err(invalid_participation());
    }
    Ok(raw)
}

fn is_https_url_no_creds(raw: &str) -> bool {
    let Some(rest) = raw.strip_prefix("https://") else { return false; };
    if rest.is_empty() || rest.chars().any(|c| c.is_whitespace() || c.is_control()) { return false; }
    let auth_part = rest.split(['/', '?', '#']).next().unwrap_or("");
    !auth_part.contains('@') && !auth_part.is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::sync::Arc;

    fn make_req(method: HttpMethod, target: &str, headers: Vec<(String, String)>) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest { method, raw_target: target.into(), path, normalized_lower_path, raw_query, query, headers, body: Bytes::new() }
    }

    fn make_json_req(target: &str, body: &Value) -> HttpRequest {
        let mut req = make_req(HttpMethod::Post, target, vec![("user-agent".into(), "ua".into())]);
        req.body = Bytes::from(serde_json::to_vec(body).unwrap());
        req
    }

    fn make_ctx(user_id: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req_test".into(),
            auth_user: user_id.map(|id| VerifiedSession { user_id: id.into(), session_version: 1, expires_at_ms: u64::MAX }),
            auth_source: None,
        }
    }

    fn header_val<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
        headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }

    #[test]
    fn matches_participation_paths_and_returns_direct_503_body() {
        for path in [
            "/api/community/participation", "/api/community/participation/",
            "/api/community/participation/status", "/api/community/participation/summary",
            "/api/community/participation/withdraw", "/api/admin/community-participation",
        ] {
            assert!(matches_path(path), "{path}");
        }
        assert!(!matches_path("/api/community/posts"));
        let res = unavailable_response();
        assert_eq!(res.status, 503);
        let ResponseBody::Bytes(bytes) = res.body else { panic!("expected bytes"); };
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(body["code"], pg_cp::PARTICIPATION_UNAVAILABLE_CODE);
        assert_eq!(body["message"], pg_cp::PARTICIPATION_UNAVAILABLE_MESSAGE);
        assert_eq!((body["retryable"].as_bool(), body["retryAfterSeconds"].as_u64()), (Some(true), Some(30)));
    }

    #[test]
    fn rate_limiters_ignore_spoofed_ip_headers_thread_peer_and_set_no_store() {
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory-test");
        for i in 0..60 {
            let req = make_req(HttpMethod::Get, "/api/community/participation/status", vec![("cf-connecting-ip".into(), format!("203.0.113.{i}")), ("user-agent".into(), "ua".into())]);
            let ip = shared_rate_limit::resolve_rate_limit_client_ip_addr(&req, None, &state.config);
            rate_limit_pg17_or_429(&req, &state, ip, "part_status", 60, 60_000, 10_000).unwrap();
        }
        let req = make_req(HttpMethod::Get, "/api/community/participation/status", vec![("cf-connecting-ip".into(), "198.51.100.9".into()), ("user-agent".into(), "ua".into())]);
        let ip = shared_rate_limit::resolve_rate_limit_client_ip_addr(&req, None, &state.config);
        let err = rate_limit_pg17_or_429(&req, &state, ip, "part_status", 60, 60_000, 10_001).unwrap_err();
        assert_eq!((err.status, err.body["code"].as_str(), err.body["retryAfterSeconds"].as_u64()), (429, Some("rate_limited"), Some(60)));
        assert_eq!(header_val(&err.headers, "cache-control"), Some(NO_STORE_CACHE_CONTROL));

        let ctx = make_ctx(None);
        let peer_a: IpAddr = "203.0.113.10".parse().unwrap();
        let peer_b: IpAddr = "198.51.100.20".parse().unwrap();
        let fb_state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), Arc::new(InMemoryStorage::new()), "in-memory-test");
        for i in 0..60 {
            let fb_req = make_req(HttpMethod::Get, "/api/community/participation/status", vec![("cf-connecting-ip".into(), format!("192.0.2.{i}")), ("x-forwarded-for".into(), format!("198.51.100.{i}")), ("user-agent".into(), "ua".into())]);
            match handle_with_state_and_peer(&fb_req, &ctx, &fb_state, Some(peer_a)) {
                Ok(Some(res)) => assert_eq!(res.status, 200),
                _ => panic!("expected 200 for attempt {i}"),
            }
        }
        let limited_req = make_req(HttpMethod::Get, "/api/community/participation/status", vec![("cf-connecting-ip".into(), "192.0.2.250".into()), ("user-agent".into(), "ua".into())]);
        let fb_err = handle_with_state_and_peer(&limited_req, &ctx, &fb_state, Some(peer_a)).err().expect("expected 429");
        assert_eq!((fb_err.status, header_val(&fb_err.headers, "cache-control")), (429, Some(NO_STORE_CACHE_CONTROL)));
        match handle_with_state_and_peer(&limited_req, &ctx, &fb_state, Some(peer_b)) {
            Ok(Some(res)) => assert_eq!(res.status, 200),
            _ => panic!("expected separate peer bucket to succeed"),
        }
    }

    #[test]
    fn allows_multiline_tabs_and_newlines_while_rejecting_nul_controls_and_bad_domains() {
        assert!(!has_unreadable_chars("첫 줄\n\t둘째 줄\r\n셋째 줄"));
        for bad in ["a\u{0000}b", "a\x01b", "a\x0bb", "a\x7fb"] {
            assert!(has_unreadable_chars(bad), "{bad:?}");
        }
        let body = json!({
            "role": "creator", "ageGroup": "18-29",
            "consent": { "storage": true, "contact": true, "version": PRIVACY_VERSION },
            "submissionId": "11111111-1111-4111-8111-111111111111",
            "withdrawalToken": "a".repeat(64),
            "answers": { "feedback": "첫 줄\n\t둘째 줄\r\n셋째 줄" },
            "contact": { "email": "Writer@Example.COM", "portfolio": "https://example.com/work?ref=a@b", "workDescription": "소개\n상세" }
        });
        assert!(parse_participation_body(&body).is_ok());
        assert_eq!(parse_email_field(Some(&json!("User@Example.COM"))).unwrap(), "user@example.com");
        for bad in ["a\u{0000}@example.com", "a@example.com\u{0000}", "a@example.com\x7f", "a@\x01example.com", "a@.example.com", "a@example.com.", "a@example..com", "a@.", "a@localhost"] {
            let err = parse_email_field(Some(&json!(bad))).unwrap_err();
            assert_eq!((err.status, header_val(&err.headers, "cache-control")), (400, Some(NO_STORE_CACHE_CONTROL)), "{bad:?}");
        }
        assert!(is_https_url_no_creds("https://example.com/work?ref=a@b"));
        for bad in ["https://example.com/\u{0000}", "https://example.com/\x01", "https://example.com/\x7f", "https://example.com/\nfoo", concat!("https", "://", "user", ":", "pass", "@example.com/")] {
            assert!(!is_https_url_no_creds(bad), "{bad:?}");
        }
    }

    #[test]
    fn admin_route_checks_auth_before_query_validation_and_sets_private_no_store() {
        let bad_req = make_req(HttpMethod::Get, "/api/admin/community-participation?limit=01&before=not-a-uuid", vec![]);
        let (mut ensured, mut listed) = (false, false);
        let anon_err = dispatch_admin_list_pg17(&bad_req, &make_ctx(None), |_| { ensured = true; Ok(()) }, |_, _, _| { listed = true; Ok(json!({})) }).err().expect("expected 403");
        assert_eq!((anon_err.status, header_val(&anon_err.headers, "cache-control"), ensured, listed), (403, Some(ADMIN_NO_STORE_CACHE_CONTROL), false, false));

        let non_admin_err = dispatch_admin_list_pg17(&bad_req, &make_ctx(Some("user-1")), |_| { ensured = true; Err(PgRwError::Forbidden(pg_cp::ADMIN_FORBIDDEN_MESSAGE.into())) }, |_, _, _| { listed = true; Ok(json!({})) }).err().expect("expected 403");
        assert_eq!((non_admin_err.status, header_val(&non_admin_err.headers, "cache-control"), ensured, listed), (403, Some(ADMIN_NO_STORE_CACHE_CONTROL), true, false));

        let admin_bad_limit = dispatch_admin_list_pg17(&bad_req, &make_ctx(Some("admin-1")), |_| Ok(()), |_, _, _| { listed = true; Ok(json!({})) }).err().expect("expected 400");
        assert_eq!((admin_bad_limit.status, header_val(&admin_bad_limit.headers, "cache-control"), listed), (400, Some(ADMIN_NO_STORE_CACHE_CONTROL), false));

        let ok_req = make_req(HttpMethod::Get, "/api/admin/community-participation?limit=10", vec![]);
        match dispatch_admin_list_pg17(&ok_req, &make_ctx(Some("admin-1")), |_| Ok(()), |_, _, _| Ok(json!({ "items": [] }))) {
            Ok(res) => {
                assert_eq!(res.status, 200);
                assert!(res.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == ADMIN_NO_STORE_CACHE_CONTROL));
            }
            _ => panic!("expected 200"),
        }
    }

    #[test]
    fn maps_pg_rw_errors_and_storage_4xx_with_no_store() {
        let br = map_pg_rw_error(PgRwError::BadRequest("bad".into())).err().expect("expected 400");
        assert_eq!((br.status, header_val(&br.headers, "cache-control")), (400, Some(NO_STORE_CACHE_CONTROL)));
        let fb = map_pg_rw_error(PgRwError::Forbidden("no".into())).err().expect("expected 403");
        assert_eq!((fb.status, header_val(&fb.headers, "cache-control")), (403, Some(NO_STORE_CACHE_CONTROL)));
        let nf = map_pg_rw_error(PgRwError::NotFound(pg_cp::PARTICIPATION_NOT_FOUND_MESSAGE.into())).err().expect("expected 404");
        assert_eq!((nf.status, nf.body["code"].as_str(), header_val(&nf.headers, "cache-control")), (404, Some(pg_cp::PARTICIPATION_NOT_FOUND_CODE), Some(NO_STORE_CACHE_CONTROL)));
        let cf = map_pg_rw_error(PgRwError::Conflict { code: None, message: "dup".into(), details: None }).err().expect("expected 409");
        assert_eq!((cf.status, cf.body["code"].as_str(), header_val(&cf.headers, "cache-control")), (409, Some(pg_cp::PARTICIPATION_CONFLICT_CODE), Some(NO_STORE_CACHE_CONTROL)));
        let rl = map_pg_rw_error(PgRwError::RateLimited("slow".into())).err().expect("expected 429");
        assert_eq!((rl.status, header_val(&rl.headers, "cache-control")), (429, Some(NO_STORE_CACHE_CONTROL)));
        let res = map_pg_rw_error(PgRwError::Unavailable("postgres://u:secret@h/db".into())).unwrap();
        assert_eq!(res.status, 503);
        let ResponseBody::Bytes(bytes) = res.body else { panic!("expected bytes"); };
        let text = String::from_utf8(bytes.to_vec()).unwrap();
        assert!(!text.contains("secret") && text.contains(pg_cp::PARTICIPATION_UNAVAILABLE_MESSAGE));

        let storage = InMemoryStorage::new();
        let ctx = make_ctx(None);
        let create_a = json!({ "role": "updates", "ageGroup": "18-29", "consent": { "storage": true, "contact": true, "version": PRIVACY_VERSION }, "submissionId": "11111111-1111-4111-8111-111111111111", "withdrawalToken": "a".repeat(64), "answers": {}, "contact": { "email": "u@example.com" } });
        let create_b = json!({ "role": "updates", "ageGroup": "18-29", "consent": { "storage": true, "contact": true, "version": PRIVACY_VERSION }, "submissionId": "11111111-1111-4111-8111-111111111111", "withdrawalToken": "b".repeat(64), "answers": {}, "contact": { "email": "u@example.com" } });
        match handle(&make_json_req("/api/community/participation", &create_a), &ctx, &storage) { Ok(Some(r)) => assert_eq!(r.status, 200), _ => panic!("expected 200") }
        let conflict = handle(&make_json_req("/api/community/participation", &create_b), &ctx, &storage).err().expect("expected 409");
        assert_eq!((conflict.status, header_val(&conflict.headers, "cache-control")), (409, Some(NO_STORE_CACHE_CONTROL)));
        let missing = json!({ "submissionId": "22222222-2222-4222-8222-222222222222", "withdrawalToken": "a".repeat(64) });
        let not_found = handle(&make_json_req("/api/community/participation/withdraw", &missing), &ctx, &storage).err().expect("expected 404");
        assert_eq!((not_found.status, header_val(&not_found.headers, "cache-control")), (404, Some(NO_STORE_CACHE_CONTROL)));
    }
}
