//! `traffic-analytics` 및 `og` 모듈 핸들러.

use std::sync::OnceLock;

use serde_json::{json, Value};

use crate::catalog_store::CatalogStore;
use crate::config::{is_ephemeral_dev_session_secret, ServerConfig};
use crate::crypto::{format_iso8601_utc, hex_encode, hmac_sha256, random_bytes, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::traffic_analytics as pg_traffic;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{
    database_unavailable_503, is_allowed_csrf_origin, is_same_request_origin, ApiError,
    CSRF_HEADER, CSRF_HEADER_VALUE,
};
use crate::storage::CoreStorage;
use crate::storage_types::TrafficEventRecord;

pub mod public;
pub mod readers;
pub mod render;

#[cfg(test)]
mod render_tests;

use readers::{CatalogOnlyOgReaders, Pg17OgReaders};
use render::render_og_response;

static EPHEMERAL_DEV_TRAFFIC_SECRET: OnceLock<String> = OnceLock::new();

fn ephemeral_dev_traffic_secret() -> Result<&'static str, ApiError> {
    if let Some(existing) = EPHEMERAL_DEV_TRAFFIC_SECRET.get() {
        return Ok(existing.as_str());
    }
    let bytes = random_bytes(32).map_err(|_| {
        ApiError::service_unavailable_message(
            "트래픽 분석 수집 키 생성에 필요한 난수 생성기를 사용할 수 없어요.",
        )
    })?;
    let candidate = format!("traffic-v1:dev-ephemeral-{}", hex_encode(&bytes));
    Ok(EPHEMERAL_DEV_TRAFFIC_SECRET
        .get_or_init(|| candidate)
        .as_str())
}

pub fn matches_traffic_path(path: &str) -> bool {
    let normalized = path.trim_end_matches('/');
    matches!(
        normalized,
        "/api/analytics/traffic/page-view"
            | "/api/analytics/traffic/heartbeat"
            | "/api/analytics/traffic/web-vitals"
            | "/api/analytics/traffic/share-event"
    )
}

pub fn handle(
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
    catalog: &CatalogStore,
    rust_db_authoritative: bool,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.path.as_str()) {
        (HttpMethod::Post, "/api/analytics/traffic/page-view") if rust_db_authoritative => {
            record_traffic("page-view", req, config, storage).map(Some)
        }
        (HttpMethod::Post, "/api/analytics/traffic/heartbeat") if rust_db_authoritative => {
            record_traffic("heartbeat", req, config, storage).map(Some)
        }
        (HttpMethod::Post, "/api/analytics/traffic/web-vitals") if rust_db_authoritative => {
            record_traffic("web-vitals", req, config, storage).map(Some)
        }
        (HttpMethod::Post, "/api/analytics/traffic/share-event") if rust_db_authoritative => {
            record_traffic("share-event", req, config, storage).map(Some)
        }
        (HttpMethod::Get, "/api/og") if rust_db_authoritative => {
            let readers = CatalogOnlyOgReaders {
                catalog,
                catalog_file: config.catalog_file.as_deref(),
            };
            Ok(Some(render_og_response(req, &config.canonical_host, &readers)))
        }
        _ => Ok(None),
    }
}

fn handle_traffic_kind(kind: pg_traffic::TrafficEventKind, req: &HttpRequest, state: &CoreState, rust_db_auth: bool) -> Result<Option<HttpResponse>, ApiError> {
    if state.uses_pg17_direct("traffic-analytics") || state.config.is_pg17_domain_enabled("traffic-analytics") {
        let pool = state.pg_rw.as_deref().ok_or_else(|| database_unavailable_503("traffic-analytics"))?;
        return record_traffic_pg17(kind, req, &state.config, pool).map(Some);
    }
    if rust_db_auth {
        return record_traffic(kind.as_str(), req, &state.config, state.storage.as_ref()).map(Some);
    }
    Ok(None)
}

pub fn handle_with_state(req: &HttpRequest, state: &CoreState, rust_db_auth: bool) -> Result<Option<HttpResponse>, ApiError> {
    let path = req.normalized_lower_path.as_str();
    match (&req.method, path) {
        (HttpMethod::Post, p) if matches_traffic_path(p) => handle_traffic_kind(traffic_kind_from_path(p), req, state, rust_db_auth),
        (HttpMethod::Get, "/api/og") if rust_db_auth || state.uses_pg17_direct("og") => {
            let res = if let Some(pool) = state.pg_rw.as_deref() {
                let readers = Pg17OgReaders {
                    catalog: &state.catalog,
                    catalog_file: state.config.catalog_file.as_deref(),
                    pool,
                };
                render_og_response(req, &state.config.canonical_host, &readers)
            } else {
                let readers = CatalogOnlyOgReaders {
                    catalog: &state.catalog,
                    catalog_file: state.config.catalog_file.as_deref(),
                };
                render_og_response(req, &state.config.canonical_host, &readers)
            };
            Ok(Some(res))
        }
        _ => Ok(None),
    }
}

fn traffic_kind_from_path(path: &str) -> pg_traffic::TrafficEventKind {
    match path.trim_end_matches('/') {
        "/api/analytics/traffic/heartbeat" => pg_traffic::TrafficEventKind::Heartbeat,
        "/api/analytics/traffic/web-vitals" => pg_traffic::TrafficEventKind::WebVitals,
        "/api/analytics/traffic/share-event" => pg_traffic::TrafficEventKind::ShareEvent,
        _ => pg_traffic::TrafficEventKind::PageView,
    }
}

fn trimmed_single_header<'a>(req: &'a HttpRequest, name: &str) -> Option<&'a str> {
    req.single_header(name).map(str::trim).filter(|s| !s.is_empty())
}

fn require_browser_proof(req: &HttpRequest, config: &ServerConfig) -> Result<(), ApiError> {
    if trimmed_single_header(req, CSRF_HEADER) != Some(CSRF_HEADER_VALUE) {
        return Err(ApiError::forbidden("트래픽 수집 요청의 출처를 확인할 수 없어요."));
    }
    if let Some(origin) = trimmed_single_header(req, "origin") {
        if !is_same_request_origin(origin, req, config) && !is_allowed_csrf_origin(origin, config) {
            return Err(ApiError::forbidden("트래픽 수집 요청의 출처를 확인할 수 없어요."));
        }
        return Ok(());
    }
    if trimmed_single_header(req, "sec-fetch-site") != Some("same-origin")
        || !matches!(trimmed_single_header(req, "sec-fetch-mode"), Some("cors" | "same-origin"))
    {
        return Err(ApiError::forbidden("트래픽 수집 요청의 출처를 확인할 수 없어요."));
    }
    Ok(())
}

fn resolve_analytics_secret(config: &ServerConfig) -> Result<String, ApiError> {
    if let Some(s) = config
        .traffic_analytics_hash_secret
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Ok(format!("traffic-v1:{s}"));
    }
    let session = config.auth_session_secret.trim();
    if !session.is_empty() && !is_ephemeral_dev_session_secret(session) {
        return Ok(format!("traffic-v1:{session}"));
    }
    if config.is_production() {
        return Err(ApiError::service_unavailable_message(
            "트래픽 분석 수집 키가 설정되지 않았어요.",
        ));
    }
    Ok(ephemeral_dev_traffic_secret()?.to_string())
}

fn hash_traffic_identifier(secret_key: &str, kind: &str, value: &str) -> String {
    hex_encode(&hmac_sha256(secret_key.as_bytes(), format!("{kind}:{value}").as_bytes()))
}

fn excluded_response() -> HttpResponse {
    HttpResponse::json(202, &json!({ "accepted": false, "excluded": true }))
}

fn record_object_body(bytes: &[u8]) -> Value {
    serde_json::from_slice::<Value>(bytes).ok().filter(Value::is_object).unwrap_or_else(crate::http_types::json_empty_object)
}

fn map_pg_rw_error(kind: pg_traffic::TrafficEventKind, err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details),
        PgRwError::RateLimited(m) => ApiError::rate_limited(m),
        PgRwError::Unavailable(msg) => { log_pg_rw_error(kind, "unavailable", &msg); database_unavailable_503("traffic-analytics") }
        PgRwError::InvalidConfig(msg) => { log_pg_rw_error(kind, "invalid_config", &msg); database_unavailable_503("traffic-analytics") }
    }
}

fn log_pg_rw_error(kind: pg_traffic::TrafficEventKind, err_kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!("{}", json!({ "level": "error", "event": "pg17_traffic_analytics_error", "operation": kind.as_str(), "kind": err_kind, "message": redacted }));
}

fn record_traffic_pg17(kind: pg_traffic::TrafficEventKind, req: &HttpRequest, config: &ServerConfig, pool: &PgRwPool) -> Result<HttpResponse, ApiError> {
    require_browser_proof(req, config)?;
    if trimmed_single_header(req, "dnt") == Some("1") || trimmed_single_header(req, "sec-gpc") == Some("1") {
        return Ok(excluded_response());
    }
    let body = record_object_body(&req.body);
    let path = if kind == pg_traffic::TrafficEventKind::ShareEvent {
        pg_traffic::normalize_traffic_share_path(&body)
    } else {
        pg_traffic::normalize_traffic_path(body.get("path"))
    }.map_err(|e| map_pg_rw_error(kind, e))?;
    if pg_traffic::is_excluded_traffic_path(&path) || (kind == pg_traffic::TrafficEventKind::WebVitals && !pg_traffic::is_public_web_vitals_path(&path)) {
        return Ok(excluded_response());
    }
    let device = pg_traffic::classify_traffic_device(trimmed_single_header(req, "user-agent"));
    if device.is_bot {
        return Ok(excluded_response());
    }
    let visitor_id = pg_traffic::require_traffic_identifier(body.get("visitorId"), "방문자 식별자").map_err(|e| map_pg_rw_error(kind, e))?;
    let session_id = pg_traffic::require_traffic_identifier(body.get("sessionId"), "세션 식별자").map_err(|e| map_pg_rw_error(kind, e))?;
    let secret_key = resolve_analytics_secret(config)?;
    let visitor_hash = hash_traffic_identifier(&secret_key, "visitor", &visitor_id);
    let session_hash = hash_traffic_identifier(&secret_key, "session", &session_id);
    pg_traffic::enforce_rate_limit(&session_hash, kind).map_err(|e| map_pg_rw_error(kind, e))?;
    let country_code = pg_traffic::normalize_traffic_country_code(trimmed_single_header(req, "cf-ipcountry"));
    let meta = pg_traffic::TrafficClientMeta {
        visitor_hash, session_hash, path, country_code,
        device_type: device.device_type, browser: device.browser, os: device.os,
    };
    match kind {
        pg_traffic::TrafficEventKind::PageView => {
            let referrer_host = pg_traffic::normalize_traffic_referrer_host(body.get("referrer"), trimmed_single_header(req, "referer"), trimmed_single_header(req, "host"));
            let source = pg_traffic::classify_traffic_source(
                pg_traffic::normalize_traffic_campaign_token(body.get("utmSource")),
                pg_traffic::normalize_traffic_campaign_token(body.get("utmMedium")),
                pg_traffic::normalize_traffic_campaign_token(body.get("utmCampaign")),
                referrer_host.as_deref(),
            );
            let raw_load = pg_traffic::bounded_traffic_integer(body.get("loadTimeMs"), 0, 0, pg_traffic::TRAFFIC_MAX_LOAD_TIME_MS);
            pg_traffic::persist_page_view(pool, pg_traffic::PageViewPersistInput {
                meta, referrer_host, source: source.source, medium: source.medium, campaign: source.campaign,
                screen_class: pg_traffic::normalize_traffic_screen_class(body.get("screenClass")),
                load_time_ms: (raw_load > 0).then_some(raw_load),
            }).map_err(|e| map_pg_rw_error(kind, e))?;
        }
        pg_traffic::TrafficEventKind::Heartbeat => {
            let engaged_seconds = pg_traffic::bounded_traffic_integer(body.get("engagedSeconds"), 0, 0, pg_traffic::TRAFFIC_MAX_ENGAGED_SECONDS);
            pg_traffic::persist_heartbeat(pool, pg_traffic::HeartbeatPersistInput { meta, engaged_seconds }).map_err(|e| map_pg_rw_error(kind, e))?;
        }
        pg_traffic::TrafficEventKind::ShareEvent => {
            let channel = pg_traffic::require_traffic_share_channel(body.get("channel")).map_err(|e| map_pg_rw_error(kind, e))?;
            let raw_outcome = pg_traffic::require_traffic_share_outcome(body.get("outcome")).map_err(|e| map_pg_rw_error(kind, e))?;
            pg_traffic::persist_share_event(pool, pg_traffic::ShareEventPersistInput {
                meta, channel, outcome: pg_traffic::to_stored_traffic_share_outcome(raw_outcome),
            }).map_err(|e| map_pg_rw_error(kind, e))?;
        }
        pg_traffic::TrafficEventKind::WebVitals => {
            let metrics = pg_traffic::normalize_web_vitals_metrics(&body).map_err(|e| map_pg_rw_error(kind, e))?;
            pg_traffic::persist_web_vitals(pool, pg_traffic::WebVitalsPersistInput { meta, metrics }).map_err(|e| map_pg_rw_error(kind, e))?;
        }
    }
    pg_traffic::maybe_cleanup_expired(pool, crate::crypto::unix_timestamp_ms());
    Ok(HttpResponse::static_json(202, crate::http_types::JSON_ACCEPTED_TRUE_BYTES))
}

fn is_valid_traffic_id(val: &str) -> bool {
    (16..=128).contains(&val.len())
        && val
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn is_bot_user_agent(ua: &str) -> bool {
    let lower = ua.to_ascii_lowercase();
    [
        "bot",
        "crawler",
        "spider",
        "slurp",
        "headlesschrome",
        "lighthouse",
        "pagespeed",
        "facebookexternalhit",
        "twitterbot",
        "bingpreview",
        "preview",
    ]
    .iter()
    .any(|tok| lower.contains(tok))
}

fn normalize_traffic_path(raw: &str) -> Result<String, ApiError> {
    let path_only = raw.split('?').next().unwrap_or(raw);
    if !path_only.starts_with('/') || path_only == "/api" || path_only.starts_with("/api/") {
        return Err(ApiError::bad_request("수집할 수 없는 페이지 경로예요."));
    }
    if path_only == "/studio" || path_only.starts_with("/studio/") {
        return Ok("/studio/*".into());
    }
    if path_only.starts_with("/u/") && !path_only[3..].contains('/') {
        return Ok("/u/:userId".into());
    }
    Ok(path_only.chars().take(320).collect())
}
fn record_traffic(
    kind: &str,
    req: &HttpRequest,
    config: &ServerConfig,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    require_browser_proof(req, config)?;
    let body: Value = serde_json::from_slice(&req.body).unwrap_or_else(|_| crate::http_types::json_empty_object());

    let privacy_opt_out =
        req.single_header("dnt") == Some("1") || req.single_header("sec-gpc") == Some("1");
    if privacy_opt_out {
        return Ok(HttpResponse::json(
            202,
            &json!({ "accepted": false, "excluded": true }),
        ));
    }
    let ua = req.single_header("user-agent").unwrap_or("");
    if is_bot_user_agent(ua) {
        return Ok(HttpResponse::json(
            202,
            &json!({ "accepted": false, "excluded": true }),
        ));
    }

    let raw_path = if kind == "share-event" {
        body.get("path")
            .or_else(|| body.get("sourcePath"))
            .and_then(Value::as_str)
    } else {
        body.get("path").and_then(Value::as_str)
    }
    .ok_or_else(|| ApiError::bad_request("페이지 경로가 필요해요."))?;
    let norm_path = normalize_traffic_path(raw_path)?;
    if norm_path.starts_with("/admin") || norm_path.starts_with("/auth") {
        return Ok(HttpResponse::json(
            202,
            &json!({ "accepted": false, "excluded": true }),
        ));
    }

    let visitor_id = body
        .get("visitorId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| is_valid_traffic_id(s))
        .ok_or_else(|| ApiError::bad_request("방문자 식별자가 올바르지 않아요."))?;
    let session_id = body
        .get("sessionId")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| is_valid_traffic_id(s))
        .ok_or_else(|| ApiError::bad_request("세션 식별자가 올바르지 않아요."))?;

    if kind == "share-event" {
        let ch = body.get("channel").and_then(Value::as_str).unwrap_or("");
        if !matches!(
            ch,
            "native"
                | "kakao"
                | "naver"
                | "line"
                | "x"
                | "facebook"
                | "telegram"
                | "email"
                | "copy"
                | "qr"
        ) {
            return Err(ApiError::bad_request("공유 채널이 올바르지 않아요."));
        }
        let outcome = body.get("outcome").and_then(Value::as_str).unwrap_or("");
        if !matches!(
            outcome,
            "opened" | "completed" | "success" | "cancelled" | "failed"
        ) {
            return Err(ApiError::bad_request("공유 결과가 올바르지 않아요."));
        }
    }

    let secret_key = resolve_analytics_secret(config)?;
    let visitor_hash = hash_traffic_identifier(&secret_key, "visitor", visitor_id);
    let session_hash = hash_traffic_identifier(&secret_key, "session", session_id);

    storage
        .record_traffic_event(TrafficEventRecord {
            kind: kind.to_string(),
            path: norm_path,
            visitor_hash,
            session_hash,
            occurred_at: format_iso8601_utc(unix_timestamp_ms()),
            metadata: body,
        })
        .map_err(|e| ApiError::error_message(503, e.to_string()))?;
    Ok(HttpResponse::static_json(202, crate::http_types::JSON_ACCEPTED_TRUE_BYTES))
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::{parse_request_target, ResponseBody};
    use bytes::Bytes;

    fn make_req(method: HttpMethod, target: &str, headers: Vec<(&str, &str)>, body: Value) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method, raw_target: target.into(), path, normalized_lower_path, raw_query, query,
            headers: headers.into_iter().map(|(k, v)| (k.into(), v.into())).collect(),
            body: Bytes::from(serde_json::to_vec(&body).unwrap()),
        }
    }

    fn json_of(res: HttpResponse) -> Value {
        let ResponseBody::Bytes(b) = res.body else { panic!("expected bytes"); };
        serde_json::from_slice(&b).unwrap()
    }

    fn base_headers() -> Vec<(&'static str, &'static str)> {
        vec![("host", "www.toonstudio.cloud"), ("origin", "https://www.toonstudio.cloud"), ("x-toonstudio-csrf", "1"), ("user-agent", "Mozilla/5.0 Chrome/140.0 Safari/537.36")]
    }

    #[test]
    fn matches_only_four_traffic_paths_and_enforces_browser_proof() {
        for p in ["/api/analytics/traffic/page-view", "/api/analytics/traffic/heartbeat", "/api/analytics/traffic/web-vitals", "/api/analytics/traffic/share-event"] {
            assert!(matches_traffic_path(p), "{p}");
        }
        assert!(!matches_traffic_path("/api/og") && !matches_traffic_path("/api/analytics/traffic/other"));
        assert!(matches_traffic_path("/api/analytics/traffic/heartbeat/"));
        assert_eq!(traffic_kind_from_path("/api/analytics/traffic/heartbeat/"), pg_traffic::TrafficEventKind::Heartbeat);
        assert_eq!(traffic_kind_from_path("/api/analytics/traffic/share-event/"), pg_traffic::TrafficEventKind::ShareEvent);
        assert_eq!(traffic_kind_from_path("/api/analytics/traffic/web-vitals/"), pg_traffic::TrafficEventKind::WebVitals);
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let no_csrf = make_req(HttpMethod::Post, "/api/analytics/traffic/page-view", vec![("host", "www.toonstudio.cloud"), ("origin", "https://www.toonstudio.cloud")], json!({}));
        let foreign = make_req(HttpMethod::Post, "/api/analytics/traffic/page-view", vec![("host", "www.toonstudio.cloud"), ("origin", "https://attacker.example"), ("x-toonstudio-csrf", "1")], json!({}));
        let fetch_ok = make_req(HttpMethod::Post, "/api/analytics/traffic/page-view", vec![("x-toonstudio-csrf", "1"), ("sec-fetch-site", "same-origin"), ("sec-fetch-mode", "cors")], json!({}));
        assert_eq!(require_browser_proof(&no_csrf, &cfg).unwrap_err().status, 403);
        assert_eq!(require_browser_proof(&foreign, &cfg).unwrap_err().status, 403);
        assert!(require_browser_proof(&make_req(HttpMethod::Post, "/api/analytics/traffic/page-view", base_headers(), json!({})), &cfg).is_ok());
        assert!(require_browser_proof(&fetch_ok, &cfg).is_ok());
    }

    #[test]
    fn resolves_hash_secret_redacts_pg_errors_and_excludes_before_db() {
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let cfg_second = ServerConfig::from_env_map(|_| None).unwrap();
        let dev_secret = resolve_analytics_secret(&cfg).unwrap();
        assert!(dev_secret.starts_with("traffic-v1:dev-ephemeral-"));
        assert!(dev_secret.len() >= 75);
        let dev_hex = dev_secret
            .strip_prefix("traffic-v1:dev-ephemeral-")
            .expect("ephemeral traffic secret prefix");
        assert_eq!(dev_hex.len(), 64);
        assert!(dev_hex
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)));
        assert_eq!(resolve_analytics_secret(&cfg_second).unwrap(), dev_secret);
        assert_ne!(dev_secret, format!("traffic-v1:{}", cfg.auth_session_secret));

        let mut explicit_cfg = cfg.clone();
        explicit_cfg.set_auth_session_secret("explicit-session-secret-0123456789");
        assert_eq!(
            resolve_analytics_secret(&explicit_cfg).unwrap(),
            "traffic-v1:explicit-session-secret-0123456789"
        );
        explicit_cfg.traffic_analytics_hash_secret = Some("explicit-analytics-key".into());
        assert_eq!(
            resolve_analytics_secret(&explicit_cfg).unwrap(),
            "traffic-v1:explicit-analytics-key"
        );

        let mut prod_from_dev = cfg.clone();
        prod_from_dev.node_env = "production".into();
        prod_from_dev.traffic_analytics_hash_secret = None;
        assert_eq!(resolve_analytics_secret(&prod_from_dev).unwrap_err().status, 503);

        let mut prod_missing = cfg.clone();
        prod_missing.node_env = "production".into();
        prod_missing.traffic_analytics_hash_secret = None;
        prod_missing.set_auth_session_secret("");
        assert_eq!(resolve_analytics_secret(&prod_missing).unwrap_err().status, 503);
        assert_eq!(hash_traffic_identifier("traffic-v1:test", "visitor", "visitor_1234567890").len(), 64);

        let err = map_pg_rw_error(pg_traffic::TrafficEventKind::WebVitals, PgRwError::Unavailable(concat!("postgres", "://", "u:superSecret@db:5432/app relation \"traffic_web_vital\" does not exist").into()));
        assert_eq!((err.status, err.body["code"].as_str()), (503, Some("DATABASE_UNAVAILABLE")));
        assert!(!err.body.to_string().contains("superSecret") && !err.body.to_string().contains("traffic_web_vital"));
        assert_eq!(map_pg_rw_error(pg_traffic::TrafficEventKind::ShareEvent, PgRwError::RateLimited("과다 요청".into())).status, 429);

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&crate::pg_read::PgReadSettings {
            dsn: format!("{}://app:hiddenPw@127.0.0.1:{closed_port}/app?sslmode=disable", "postgres"),
            max_size: 1, connection_mode: crate::pg_tls::PgConnectionMode::Direct, extra_ca_paths: vec![], cert_sha256_pin: None,
        }).unwrap();
        let excl = json!({ "accepted": false, "excluded": true });
        for (hdr, val, kind) in [("dnt", "1", pg_traffic::TrafficEventKind::PageView), ("sec-gpc", "1", pg_traffic::TrafficEventKind::ShareEvent)] {
            let mut h = base_headers();
            h.push((hdr, val));
            assert_eq!(json_of(record_traffic_pg17(kind, &make_req(HttpMethod::Post, "/api/analytics/traffic/page-view", h, json!({})), &cfg, &pool).unwrap()), excl);
        }
        let bot = make_req(HttpMethod::Post, "/api/analytics/traffic/page-view", vec![("host", "www.toonstudio.cloud"), ("origin", "https://www.toonstudio.cloud"), ("x-toonstudio-csrf", "1"), ("user-agent", "Googlebot/2.1 (+https://www.google.com/bot.html)")], json!({ "path": "/", "visitorId": "visitor_1234567890", "sessionId": "session_1234567890" }));
        let admin = make_req(HttpMethod::Post, "/api/analytics/traffic/page-view", base_headers(), json!({ "path": "/admin/members", "visitorId": "visitor_1234567890", "sessionId": "session_1234567890" }));
        let cwv_non_pub = make_req(HttpMethod::Post, "/api/analytics/traffic/web-vitals", base_headers(), json!({ "path": "/title/demo", "visitorId": "visitor_1234567890", "sessionId": "session_1234567890", "lcpMs": 1200 }));
        assert_eq!(json_of(record_traffic_pg17(pg_traffic::TrafficEventKind::PageView, &bot, &cfg, &pool).unwrap()), excl);
        assert_eq!(json_of(record_traffic_pg17(pg_traffic::TrafficEventKind::PageView, &admin, &cfg, &pool).unwrap()), excl);
        assert_eq!(json_of(record_traffic_pg17(pg_traffic::TrafficEventKind::WebVitals, &cwv_non_pub, &cfg, &pool).unwrap()), excl);

        let valid_pv = make_req(HttpMethod::Post, "/api/analytics/traffic/page-view", base_headers(), json!({ "path": "/", "visitorId": "visitor_1234567890", "sessionId": "session_1234567890" }));
        let standalone_storage = crate::storage::InMemoryStorage::new();
        assert_eq!(
            record_traffic("page-view", &valid_pv, &cfg, &standalone_storage)
                .unwrap()
                .status,
            202
        );
        assert_eq!(
            record_traffic("page-view", &valid_pv, &prod_from_dev, &standalone_storage)
                .err()
                .expect("expected 503 for production fallback")
                .status,
            503
        );
        let db_err = record_traffic_pg17(pg_traffic::TrafficEventKind::PageView, &valid_pv, &cfg, &pool)
            .err()
            .expect("expected 503");
        assert_eq!((db_err.status, db_err.body["code"].as_str()), (503, Some("DATABASE_UNAVAILABLE")));
        assert!(!db_err.body.to_string().contains("hiddenPw"));

        let mut pg_cfg = ServerConfig::from_env_map(|_| None).unwrap();
        pg_cfg.rust_pg17_domains.insert("traffic-analytics".into());
        let no_pool_state = CoreState::with_storage(
            pg_cfg,
            std::sync::Arc::new(crate::storage::InMemoryStorage::new()),
            "pg17-direct",
        );
        let missing = handle_with_state(&valid_pv, &no_pool_state, true)
            .err()
            .expect("must fail closed 503 when pg_rw absent");
        assert_eq!((missing.status, missing.body["code"].as_str(), missing.body["capability"].as_str()), (503, Some("DATABASE_UNAVAILABLE"), Some("traffic-analytics")));
    }
}
