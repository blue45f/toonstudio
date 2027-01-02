//! `apps/api/src/main.ts`의 보안·미들웨어·예외 경계 100% 계약 일치 구현.

use serde_json::{json, Map, Value};

use crate::aes_gcm::{decrypt_session_cookie_token_cached, verify_session_token, VerifiedSession};
use crate::config::{is_canonical_browser_origin, ApiRuntimeRole, ServerConfig};
use crate::crypto::{constant_time_eq, format_iso8601_utc, unix_timestamp_ms, write_uuid_v4_bytes};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundHttpClient, OutboundRequest};
use crate::pg_read::PgReadPool;
use crate::pg_read_queries::{demo_session_profile_for_env, fetch_auth_user, PgAuthUser};
use crate::storage::CoreStorage;

pub const EDGE_ORIGIN_AUTH_HEADER: &str = "x-toonstudio-origin-secret";
pub const CSRF_HEADER: &str = "x-toonstudio-csrf";
pub const CSRF_HEADER_VALUE: &str = "1";
pub const SESSION_COOKIE_DEV: &str = "toonstudio-auth-session";
pub const SESSION_COOKIE_PROD: &str = "__Host-toonstudio-auth-session";

pub const BODY_LIMIT_ADMIN_AI_OPS: usize = 2 * 1024 * 1024;
pub const BODY_LIMIT_COMMUNITY_PARTICIPATION: usize = 16 * 1024;
pub const BODY_LIMIT_CHUNK_UPLOAD: usize = 8 * 1024 * 1024 + 65_536;
pub const BODY_LIMIT_COMMUNITY_ATTACHMENT: usize = 16 * 1024 * 1024 + 65_536;
pub const BODY_LIMIT_STUDIO_RASTER_ASSET: usize = 16 * 1024 * 1024 + 128 * 1024;
pub const BODY_LIMIT_PRODUCTION_DOCUMENSO: usize = 21 * 1024 * 1024;
pub const BODY_LIMIT_BG3D_BUNDLE_ARTIFACT: usize = 64 * 1024 * 1024 + 65_536;
pub const BODY_LIMIT_WORK_VRM_CUT: usize = 32 * 1024 * 1024 + 128 * 1024;
pub const BODY_LIMIT_WORK_LAYER_LIFT: usize = 16 * 1024 * 1024 + 128 * 1024;
pub const BODY_LIMIT_DEFAULT: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthSource {
    Header,
    Cookie,
}

#[derive(Debug, Clone)]
pub struct RequestContext {
    pub request_id: String,
    pub auth_user: Option<VerifiedSession>,
    pub auth_source: Option<AuthSource>,
}
#[derive(Debug, Clone)]
pub struct ApiError {
    pub status: u16,
    pub body: Value,
    pub headers: Vec<(String, String)>,
}

impl ApiError {
    pub fn new(status: u16, body: Value) -> Self {
        Self {
            status,
            body,
            headers: Vec::new(),
        }
    }

    pub fn bad_request(message: &str) -> Self {
        Self::new(
            400,
            json!({ "statusCode": 400, "error": "Bad Request", "message": message }),
        )
    }

    pub fn unauthorized(code: Option<&str>, message: &str) -> Self {
        let mut map = Map::new();
        map.insert("statusCode".into(), json!(401));
        map.insert("error".into(), json!("Unauthorized"));
        if let Some(c) = code {
            map.insert("code".into(), json!(c));
        }
        map.insert("message".into(), json!(message));
        Self::new(401, Value::Object(map))
    }

    pub fn forbidden(message: &str) -> Self {
        Self::new(
            403,
            json!({ "statusCode": 403, "error": "Forbidden", "message": message }),
        )
    }

    pub fn not_found(message: &str) -> Self {
        Self::new(
            404,
            json!({ "statusCode": 404, "error": "Not Found", "message": message }),
        )
    }

    pub fn conflict(code: &str, message: &str, details: Option<Value>) -> Self {
        let mut map = Map::new();
        map.insert("statusCode".into(), json!(409));
        map.insert("error".into(), json!("Conflict"));
        map.insert("code".into(), json!(code));
        map.insert("message".into(), json!(message));
        if let Some(Value::Object(extra)) = details {
            for (k, v) in extra {
                map.insert(k, v);
            }
        }
        Self::new(409, Value::Object(map))
    }
}

pub fn database_unavailable_503(capability: &str) -> ApiError {
    ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "code": "DATABASE_UNAVAILABLE",
            "status": "degraded",
            "capability": capability,
            "retryable": true,
            "retryAfterSeconds": 30,
        }),
    )
}
pub fn session_cookie_name(config: &ServerConfig) -> &'static str {
    if config.is_production() {
        SESSION_COOKIE_PROD
    } else {
        SESSION_COOKIE_DEV
    }
}

pub fn body_limit_for_path(normalized_lower_path: &str) -> usize {
    let trimmed = normalized_lower_path.trim_end_matches('/');
    let path = if trimmed.is_empty() { "/" } else { trimmed };
    if path == "/api/admin/ai-operations" || path.starts_with("/api/admin/ai-operations/") {
        return BODY_LIMIT_ADMIN_AI_OPS;
    }
    if path == "/api/community/participation"
        || path.starts_with("/api/community/participation/")
    {
        return BODY_LIMIT_COMMUNITY_PARTICIPATION;
    }
    if path.starts_with("/api/creator/uploads/") && path.contains("/chunks/") {
        return BODY_LIMIT_CHUNK_UPLOAD;
    }
    if crate::routes::studio_raster_asset::is_raster_asset_item_path(path) {
        return BODY_LIMIT_STUDIO_RASTER_ASSET;
    }
    if path.starts_with("/api/community/cafes/")
        && path.contains("/attachments/")
        && path.ends_with("/content")
    {
        return BODY_LIMIT_COMMUNITY_ATTACHMENT;
    }
    if path.starts_with("/api/production/projects/")
        && path.ends_with("/integrations/documenso/envelopes")
    {
        return BODY_LIMIT_PRODUCTION_DOCUMENSO;
    }
    if let Some(rest) = path.strip_prefix("/api/creator/works/") {
        let mut s = [""; 8];
        let mut n = 0;
        for seg in rest.split('/').filter(|p| !p.is_empty()) {
            if n == s.len() { return BODY_LIMIT_DEFAULT; }
            s[n] = seg;
            n += 1;
        }
        return match &s[..n] {
            [_, "bg3d-bundles", _, "revisions", _, "artifacts", _] => BODY_LIMIT_BG3D_BUNDLE_ARTIFACT,
            [_, "vrm-cuts", _] => BODY_LIMIT_WORK_VRM_CUT,
            [_, "asset-batches", "layer-lift"] => BODY_LIMIT_WORK_LAYER_LIFT,
            _ => BODY_LIMIT_DEFAULT,
        };
    }
    BODY_LIMIT_DEFAULT
}

pub fn is_safe_machine_token(val: &str) -> bool {
    let bytes = val.as_bytes();
    if bytes.len() < 2 || bytes.len() > 96 || !bytes[0].is_ascii_alphabetic() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

pub fn resolve_request_id(req: &HttpRequest) -> String {
    if let Some(inbound) = req.single_header("x-request-id") {
        let trimmed = inbound.trim();
        if is_safe_machine_token(trimmed) {
            return trimmed.to_string();
        }
    }
    let mut buf = [0_u8; 40];
    buf[0..4].copy_from_slice(b"req_");
    let uuid_slice: &mut [u8; 36] = (&mut buf[4..40]).try_into().expect("36-byte UUID buffer");
    write_uuid_v4_bytes(uuid_slice);
    String::from_utf8(buf.to_vec()).unwrap_or_default()
}
pub fn apply_security_headers(res: &mut HttpResponse, config: &ServerConfig, request_id: &str) {
    if !res
        .headers
        .iter()
        .any(|(k, _)| k.eq_ignore_ascii_case("content-security-policy"))
    {
        res.set_static_header(
            "Content-Security-Policy",
            "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
        );
    }
    res.set_static_header("Cross-Origin-Opener-Policy", "same-origin");
    res.set_static_header(
        "Permissions-Policy",
        "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
    );
    res.set_static_header("Referrer-Policy", "no-referrer");
    res.set_static_header("X-Content-Type-Options", "nosniff");
    res.set_static_header("X-DNS-Prefetch-Control", "off");
    res.set_static_header("X-Frame-Options", "DENY");
    if config.is_production() {
        res.set_static_header(
            "Strict-Transport-Security",
            "max-age=63072000; includeSubDomains",
        );
    }
    res.set_static_name_header("X-Request-Id", request_id);
}

pub fn format_exception_response(
    err: ApiError,
    req_path: &str,
    ctx: &RequestContext,
    config: &ServerConfig,
) -> HttpResponse {
    let status = err.status;
    let mut out_map = Map::new();
    out_map.insert("statusCode".into(), json!(status));
    if status >= 500 {
        out_map.insert("message".into(), json!("Request could not be completed"));
        if let Value::Object(src) = err.body {
            for key in [
                "code",
                "capability",
                "incidentId",
                "error",
                "status",
                "retryable",
                "retryAfterSeconds",
            ] {
                if let Some(val) = src.get(key) {
                    out_map.insert(key.to_string(), val.clone());
                }
            }
        }
    } else if let Value::Object(src) = err.body {
        for (k, v) in src {
            out_map.insert(k, v);
        }
    }
    out_map.insert("path".into(), json!(req_path));
    out_map.insert(
        "timestamp".into(),
        json!(format_iso8601_utc(unix_timestamp_ms())),
    );
    out_map.insert("requestId".into(), json!(ctx.request_id));

    let mut res = HttpResponse::json(status, &Value::Object(out_map));
    for (k, v) in err.headers {
        res.set_header(&k, &v);
    }
    if status >= 500 {
        let has_no_store = res.headers.iter().any(|(k, v)| {
            k.eq_ignore_ascii_case("cache-control")
                && v.split(',')
                    .any(|part| part.trim().eq_ignore_ascii_case("no-store"))
        });
        if !has_no_store {
            res.set_header("Cache-Control", "no-store");
        }
    }
    apply_security_headers(&mut res, config, &ctx.request_id);
    res
}
pub fn is_edge_health_probe(req: &HttpRequest) -> bool {
    req.method.is_read_only()
        && matches!(
            req.path.as_str(),
            "/api/health" | "/api/health/live" | "/api/health/ready"
        )
}

pub fn check_edge_origin_auth(
    req: &HttpRequest,
    config: &ServerConfig,
    request_id: &str,
) -> Option<HttpResponse> {
    let expected = config.edge_origin_secret.as_deref()?;
    if is_edge_health_probe(req) {
        return None;
    }
    let matched = req
        .single_header(EDGE_ORIGIN_AUTH_HEADER)
        .is_some_and(|supplied| constant_time_eq(supplied.as_bytes(), expected));
    if matched {
        return None;
    }
    let mut res = HttpResponse::json(
        403,
        &json!({
            "statusCode": 403,
            "error": "forbidden",
            "message": "Trusted edge origin is required",
        }),
    );
    apply_security_headers(&mut res, config, request_id);
    Some(res)
}

pub fn apply_cors_headers(req: &HttpRequest, res: &mut HttpResponse, config: &ServerConfig) {
    if config.runtime_role == ApiRuntimeRole::CapabilityWorker {
        return;
    }
    res.set_static_header(
        "Access-Control-Expose-Headers",
        "x-studio-required-reader-capabilities, x-content-sha256",
    );
    if let Some(origin) = req.single_header("origin") {
        if config.cors_allowed_origins.contains(origin) {
            res.set_static_name_header("Access-Control-Allow-Origin", origin);
            append_vary_header(res, "Origin");
            res.set_static_header("Access-Control-Allow-Credentials", "true");
        }
    } else {
        append_vary_header(res, "Origin");
    }
}

fn append_vary_header(res: &mut HttpResponse, token: &'static str) {
    if let Some((_, existing)) = res
        .headers
        .iter_mut()
        .find(|(k, _)| k.eq_ignore_ascii_case("vary"))
    {
        let already = existing
            .split(',')
            .any(|p| p.trim().eq_ignore_ascii_case(token));
        if !already {
            if existing.trim().is_empty() {
                *existing = std::borrow::Cow::Borrowed(token);
            } else {
                let owned = existing.to_mut();
                owned.push_str(", ");
                owned.push_str(token);
            }
        }
    } else {
        res.set_static_header("Vary", token);
    }
}

pub fn handle_cors_preflight(
    req: &HttpRequest,
    config: &ServerConfig,
    request_id: &str,
) -> Option<HttpResponse> {
    if config.runtime_role == ApiRuntimeRole::CapabilityWorker || req.method != HttpMethod::Options
    {
        return None;
    }
    let mut res = HttpResponse::empty(204);
    apply_security_headers(&mut res, config, request_id);
    apply_cors_headers(req, &mut res, config);
    res.set_header(
        "Access-Control-Allow-Methods",
        "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS",
    );
    res.set_header(
        "Access-Control-Allow-Headers",
        "Content-Type, x-user-id, x-motion-api-key, Idempotency-Key, x-studio-reader-capabilities, x-toonstudio-csrf",
    );
    res.set_header("Access-Control-Max-Age", "86400");
    Some(res)
}
pub fn check_runtime_role_guard(
    req: &HttpRequest,
    config: &ServerConfig,
    request_id: &str,
) -> Option<HttpResponse> {
    let allowed = match config.runtime_role {
        ApiRuntimeRole::Full => true,
        ApiRuntimeRole::CapabilityWorker => {
            (req.path == "/api/health/live" && req.method.is_read_only())
                || (req.path == "/.well-known/toonstudio/backend-capabilities/v1/execute"
                    && req.method == HttpMethod::Post)
                || (req.path == "/.well-known/toonstudio/backend-capabilities/v1/health"
                    && req.method.is_read_only())
        }
        ApiRuntimeRole::StudioLive => {
            if matches!(req.path.as_str(), "/api/health/live" | "/api/health/ready") {
                req.method.is_read_only()
            } else {
                (req.path == "/studio-live"
                    || req.path.starts_with("/studio-live/")
                    || req.path == "/studio-live-collab"
                    || req.path.starts_with("/studio-live-collab/")
                    || req.path == "/api/studio/strokes/ws"
                    || (config.legacy_api_upstream_url.is_some()
                        && (req.path == "/socket.io" || req.path.starts_with("/socket.io/"))))
                    && matches!(
                        req.method,
                        HttpMethod::Get | HttpMethod::Options
                    )
            }
        }
    };
    if allowed {
        return None;
    }
    let mut res = HttpResponse::json(
        404,
        &json!({
            "statusCode": 404,
            "error": "Not Found",
            "message": "Route is not available on this runtime role",
        }),
    );
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    apply_security_headers(&mut res, config, request_id);
    Some(res)
}

pub fn authenticate_session(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    now_ms: u64,
) -> (Option<VerifiedSession>, Option<AuthSource>) {
    authenticate_session_with_mode(req, config, storage, now_ms, true)
}

pub struct ResolvedAuthSession {
    pub session: Option<VerifiedSession>,
    pub source: Option<AuthSource>,
    pub pg_user: Option<PgAuthUser>,
}

pub fn authenticate_session_with_mode(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    now_ms: u64,
    rust_db_authoritative: bool,
) -> (Option<VerifiedSession>, Option<AuthSource>) {
    match authenticate_session_with_pg(req, config, storage, None, now_ms, rust_db_authoritative) {
        Ok(resolved) => (resolved.session, resolved.source),
        Err(_) => (None, None),
    }
}

pub fn authenticate_session_with_pg(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    pg_read: Option<&PgReadPool>,
    now_ms: u64,
    rust_db_authoritative: bool,
) -> Result<ResolvedAuthSession, ApiError> {
    let empty = || ResolvedAuthSession {
        session: None,
        source: None,
        pg_user: None,
    };
    if config.runtime_role == ApiRuntimeRole::CapabilityWorker
        || is_edge_health_probe(req)
        || (req.method.is_read_only() && req.path == "/api/health/capabilities")
    {
        return Ok(empty());
    }
    let Some((session, source)) = extract_verified_session_candidate(req, config, now_ms) else {
        return Ok(empty());
    };
    if let Some(pg) = pg_read {
        if let Some(demo) = demo_session_profile_for_env(
            &session.user_id,
            session.session_version,
            config.is_production(),
        ) {
            return Ok(ResolvedAuthSession {
                session: Some(session),
                source: Some(source),
                pg_user: Some(demo),
            });
        }
        let user_opt = fetch_auth_user(pg, &session.user_id)
            .map_err(|_| database_unavailable_503("auth.session"))?;
        let Some(user) = user_opt else {
            return Ok(empty());
        };
        if user.is_active() && user.session_version == session.session_version.max(1) {
            return Ok(ResolvedAuthSession {
                session: Some(session),
                source: Some(source),
                pg_user: Some(user),
            });
        }
        return Ok(empty());
    }
    if !rust_db_authoritative
        || storage.is_session_allowed_for_env(
            &session.user_id,
            session.session_version,
            config.is_production(),
        )
    {
        return Ok(ResolvedAuthSession {
            session: Some(session),
            source: Some(source),
            pg_user: None,
        });
    }
    Ok(empty())
}

fn extract_verified_session_candidate(
    req: &HttpRequest,
    config: &ServerConfig,
    now_ms: u64,
) -> Option<(VerifiedSession, AuthSource)> {
    if let Some(raw_header) = req.single_header("x-user-id") {
        let session = verify_session_token(raw_header, &config.auth_session_secret, now_ms)?;
        return Some((session, AuthSource::Header));
    }
    let header_count = req.headers.iter().filter(|(k, _)| k == "x-user-id").count();
    if header_count > 1 {
        return None;
    }
    let cookie_name = session_cookie_name(config);
    let raw_cookie = req.cookie_value(cookie_name)?;
    let token = decrypt_session_cookie_token_cached(&raw_cookie, &config.session_crypto)?;
    let session = verify_session_token(&token, &config.auth_session_secret, now_ms)?;
    Some((session, AuthSource::Cookie))
}

pub fn verify_upstream_session(
    req: &HttpRequest,
    candidate: &VerifiedSession,
    config: &ServerConfig,
    outbound: &dyn OutboundHttpClient,
    request_id: &str,
) -> bool {
    let Some(upstream) = config.legacy_api_upstream_url.as_deref() else {
        return false;
    };
    let mut headers = vec![
        ("Accept".to_string(), "application/json".to_string()),
        ("X-Request-Id".to_string(), request_id.to_string()),
    ];
    if let Some(secret) = config.edge_origin_secret.as_deref() {
        headers.push((
            EDGE_ORIGIN_AUTH_HEADER.to_string(),
            String::from_utf8_lossy(secret).into_owned(),
        ));
    }
    if let Some(uid_hdr) = req.single_header("x-user-id") {
        headers.push(("x-user-id".to_string(), uid_hdr.to_string()));
    } else if let Some(cookie) = req.merged_cookie_header() {
        headers.push(("cookie".to_string(), cookie));
    }
    // 세션 확인은 원래 요청에 딸린 구간으로만 집계한다.
    let _session = crate::http_metrics::stage("upstream_session");
    let Ok(res) = outbound.execute(&OutboundRequest {
        method: "GET".into(),
        url: format!("{}/api/auth/session", upstream.trim_end_matches('/')),
        headers,
        body: None,
        timeout_ms: 1_500,
        max_response_bytes: 32 * 1024,
    }) else {
        return false;
    };
    if res.status != 200 {
        return false;
    }
    let Ok(val) = serde_json::from_slice::<Value>(&res.body) else {
        return false;
    };
    val.get("authenticated").and_then(Value::as_bool) == Some(true)
        && val
            .get("user")
            .and_then(|u| u.get("id"))
            .and_then(Value::as_str)
            == Some(candidate.user_id.as_str())
}

/// 신뢰된 엣지(`edge_origin_secret` 인증) 또는 신뢰 프록시 경유 요청에서만 전달 IP를 인정한다.
pub fn extract_client_ip(req: &HttpRequest, peer: Option<std::net::IpAddr>, config: &ServerConfig) -> String {
    let edge_ok = config.edge_origin_secret.as_deref().is_some_and(|expected| {
        req.single_header(EDGE_ORIGIN_AUTH_HEADER)
            .is_some_and(|supplied| constant_time_eq(supplied.as_bytes(), expected))
    });
    if edge_ok {
        if config.rate_limit_env.edge_client_ip_enabled {
            if let Some(ip) = req.single_header("x-toonstudio-client-ip").and_then(|v| v.trim().parse::<std::net::IpAddr>().ok()) {
                return ip.to_canonical().to_string();
            }
        }
        if let Some(ip) = req.single_header("cf-connecting-ip").and_then(|v| v.trim().parse::<std::net::IpAddr>().ok()) {
            return ip.to_canonical().to_string();
        }
    }
    crate::routes::shared_rate_limit::resolve_rate_limit_client_ip(req, peer, config)
        .unwrap_or_else(|| "unknown".to_string())
}
pub fn is_allowed_csrf_origin(origin: &str, config: &ServerConfig) -> bool {
    is_canonical_browser_origin(origin, config.is_production())
        && config.cors_allowed_origins.contains(origin)
}

pub fn is_same_request_origin(origin: &str, req: &HttpRequest, config: &ServerConfig) -> bool {
    if !is_canonical_browser_origin(origin, config.is_production()) {
        return false;
    }
    let Some(origin_host) = origin.split("://").nth(1) else {
        return false;
    };
    let Some(req_host) = req.single_header("host") else {
        return false;
    };
    origin_host.eq_ignore_ascii_case(req_host)
}

pub fn is_auth_mutation_path(lower_path: &str) -> bool {
    lower_path == "/auth"
        || lower_path == "/api/auth"
        || lower_path.starts_with("/auth/")
        || lower_path.starts_with("/api/auth/")
}

pub fn is_realtime_ticket_mutation_path(lower_path: &str) -> bool {
    lower_path == "/studio-realtime/tickets" || lower_path == "/api/studio-realtime/tickets"
}

pub fn is_community_participation_mutation_path(lower_path: &str) -> bool {
    matches!(
        lower_path,
        "/community/participation"
            | "/api/community/participation"
            | "/community/participation/withdraw"
            | "/api/community/participation/withdraw"
    )
}

fn is_cross_site_form_post_callback(req: &HttpRequest) -> bool {
    if req.method != HttpMethod::Post {
        return false;
    }
    let ct = req
        .single_header("content-type")
        .and_then(|s| s.split(';').next())
        .map(|s| s.trim().to_ascii_lowercase());
    if ct.as_deref() != Some("application/x-www-form-urlencoded") {
        return false;
    }
    let p = req.normalized_lower_path.as_str();
    if p == "/auth/oauth/apple/callback"
        || p == "/api/auth/oauth/apple/callback"
        || p == "/education/lti/launch"
        || p == "/api/education/lti/launch"
    {
        return true;
    }
    if let Some(rest) = p.strip_prefix("/api/auth/sso/") {
        if let Some(provider) = rest.strip_suffix("/callback") {
            return !provider.is_empty() && !provider.contains('/');
        }
    }
    false
}
pub fn check_csrf_protection(
    req: &HttpRequest,
    auth_source: Option<AuthSource>,
    config: &ServerConfig,
    request_id: &str,
) -> Option<HttpResponse> {
    if config.runtime_role == ApiRuntimeRole::CapabilityWorker || !req.method.is_csrf_protected() {
        return None;
    }
    if is_cross_site_form_post_callback(req) || auth_source == Some(AuthSource::Header) {
        return None;
    }
    let p = req.normalized_lower_path.as_str();
    let auth_mut = is_auth_mutation_path(p);
    let ticket_mut = is_realtime_ticket_mutation_path(p);
    let part_mut = is_community_participation_mutation_path(p);
    if auth_source != Some(AuthSource::Cookie) && !auth_mut && !ticket_mut && !part_mut {
        return None;
    }
    if req.single_header(CSRF_HEADER) != Some(CSRF_HEADER_VALUE) {
        return Some(csrf_reject_response(config, request_id, req));
    }
    if let Some(origin) = req.single_header("origin") {
        if !is_same_request_origin(origin, req, config) && !is_allowed_csrf_origin(origin, config) {
            return Some(csrf_reject_response(config, request_id, req));
        }
        return None;
    }
    let site = req.single_header("sec-fetch-site");
    let mode = req.single_header("sec-fetch-mode");
    let fetch_ok = site == Some("same-origin") && matches!(mode, Some("cors" | "same-origin"));
    if auth_mut || ticket_mut || part_mut || !fetch_ok {
        return Some(csrf_reject_response(config, request_id, req));
    }
    None
}

fn csrf_reject_response(
    config: &ServerConfig,
    request_id: &str,
    req: &HttpRequest,
) -> HttpResponse {
    let mut res = HttpResponse::json(
        403,
        &json!({
            "statusCode": 403,
            "error": "Forbidden",
            "message": "요청 출처를 확인할 수 없어요.",
        }),
    );
    res.set_header("Cache-Control", "no-store");
    apply_security_headers(&mut res, config, request_id);
    apply_cors_headers(req, &mut res, config);
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn body_limit_normalizes_trailing_slashes() {
        assert_eq!(
            body_limit_for_path("/api/community/cafes/c1/attachments/a1/content/"),
            BODY_LIMIT_COMMUNITY_ATTACHMENT
        );
        assert_eq!(
            body_limit_for_path("/api/community/cafes/c1/attachments/a1/content///"),
            BODY_LIMIT_COMMUNITY_ATTACHMENT
        );
        assert_eq!(
            body_limit_for_path("/api/admin/ai-operations/"),
            BODY_LIMIT_ADMIN_AI_OPS
        );
        assert_eq!(
            body_limit_for_path("/api/community/participation/"),
            BODY_LIMIT_COMMUNITY_PARTICIPATION
        );
        assert_eq!(body_limit_for_path("/"), BODY_LIMIT_DEFAULT);
    }

    #[test]
    fn format_exception_response_preserves_caller_no_store_cache_control_on_5xx() {
        let config = ServerConfig::from_env_map(|_| None).expect("config");
        let ctx = RequestContext {
            request_id: "req-cc".into(),
            auth_user: None,
            auth_source: None,
        };
        let cache_header = |res: &HttpResponse| {
            res.headers
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
                .map(|(_, v)| v.as_ref().to_string())
        };

        let mut custom = database_unavailable_503("me");
        custom
            .headers
            .push(("Cache-Control".into(), "private, no-store, max-age=0".into()));
        let res_custom = format_exception_response(custom, "/api/me", &ctx, &config);
        assert_eq!(
            cache_header(&res_custom).as_deref(),
            Some("private, no-store, max-age=0")
        );

        let mut upper = database_unavailable_503("me");
        upper
            .headers
            .push(("cache-control".into(), "private, NO-STORE".into()));
        let res_upper = format_exception_response(upper, "/api/me", &ctx, &config);
        assert_eq!(cache_header(&res_upper).as_deref(), Some("private, NO-STORE"));

        let res_default =
            format_exception_response(database_unavailable_503("me"), "/api/me", &ctx, &config);
        assert_eq!(cache_header(&res_default).as_deref(), Some("no-store"));

        let mut public = database_unavailable_503("me");
        public
            .headers
            .push(("Cache-Control".into(), "public, max-age=60".into()));
        let res_public = format_exception_response(public, "/api/me", &ctx, &config);
        assert_eq!(cache_header(&res_public).as_deref(), Some("no-store"));
    }
}
