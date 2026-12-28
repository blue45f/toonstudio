//! `traffic-analytics` 및 `og` 모듈 핸들러.

use serde_json::{json, Value};
use std::collections::BTreeSet;
use unicode_normalization::UnicodeNormalization;

use crate::catalog_store::CatalogStore;
use crate::config::{ServerConfig, DEV_FALLBACK_SESSION_SECRET};
use crate::crypto::{format_iso8601_utc, hex_encode, hmac_sha256, unix_timestamp_ms};
use crate::http_types::{percent_decode_str, percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::traffic_analytics as pg_traffic;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{
    database_unavailable_503, is_allowed_csrf_origin, is_same_request_origin, ApiError,
    CSRF_HEADER, CSRF_HEADER_VALUE,
};
use crate::storage::CoreStorage;
use crate::storage_types::TrafficEventRecord;

const DEV_FALLBACK_TRAFFIC_SECRET: &str = "toonstudio-local-development";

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
        // 혼합 모드에서는 작가·랭킹·창작물·커뮤니티 공유 페이지와 판본 대표 주소까지 아는
        // NestJS 렌더러가 권위자다. 네이티브 렌더러는 작품·마켓·일부 허브만 알아서, 여기서
        // 가로채면 나머지 공개 페이지가 검색 로봇에 404(noindex)로 나간다.
        (HttpMethod::Get, "/api/og") if rust_db_authoritative => {
            Ok(Some(render_og(req, config, catalog)))
        }
        _ => Ok(None),
    }
}

fn handle_traffic_kind(kind: pg_traffic::TrafficEventKind, req: &HttpRequest, state: &CoreState, rust_db_auth: bool) -> Result<Option<HttpResponse>, ApiError> {
    if state.uses_pg17_direct("traffic-analytics") {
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
        // 혼합 모드에서는 작가·랭킹·창작물·커뮤니티 공유 페이지와 판본 대표 주소까지 아는
        // NestJS 렌더러가 권위자다. 네이티브 렌더러는 작품·마켓·일부 허브만 알아서, 여기서
        // 가로채면 나머지 공개 페이지가 검색 로봇에 404(noindex)로 나간다.
        (HttpMethod::Get, "/api/og") if rust_db_auth => Ok(Some(render_og(req, &state.config, &state.catalog))),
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
    if let Some(s) = config.traffic_analytics_hash_secret.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(format!("traffic-v1:{s}"));
    }
    let session = config.auth_session_secret.trim();
    if !session.is_empty() && session != DEV_FALLBACK_SESSION_SECRET {
        return Ok(format!("traffic-v1:{session}"));
    }
    if config.is_production() {
        return Err(ApiError::new(503, json!({ "statusCode": 503, "error": "Service Unavailable", "message": "트래픽 분석 수집 키가 설정되지 않았어요." })));
    }
    Ok(format!("traffic-v1:{DEV_FALLBACK_TRAFFIC_SECRET}"))
}

fn hash_traffic_identifier(secret_key: &str, kind: &str, value: &str) -> String {
    hex_encode(&hmac_sha256(secret_key.as_bytes(), format!("{kind}:{value}").as_bytes()))
}

fn excluded_response() -> HttpResponse {
    HttpResponse::json(202, &json!({ "accepted": false, "excluded": true }))
}

fn record_object_body(bytes: &[u8]) -> Value {
    serde_json::from_slice::<Value>(bytes).ok().filter(Value::is_object).unwrap_or_else(|| json!({}))
}

fn map_pg_rw_error(kind: pg_traffic::TrafficEventKind, err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details),
        PgRwError::RateLimited(m) => ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "code": "RATE_LIMITED", "message": m })),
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
    Ok(HttpResponse::json(202, &json!({ "accepted": true })))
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
    let body: Value = serde_json::from_slice(&req.body).unwrap_or_else(|_| json!({}));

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

    let secret_key = format!(
        "traffic-v1:{}",
        config
            .traffic_analytics_hash_secret
            .as_deref()
            .unwrap_or(&config.auth_session_secret)
    );
    let visitor_hash = hex_encode(&hmac_sha256(
        secret_key.as_bytes(),
        format!("visitor:{visitor_id}").as_bytes(),
    ));
    let session_hash = hex_encode(&hmac_sha256(
        secret_key.as_bytes(),
        format!("session:{session_id}").as_bytes(),
    ));

    storage
        .record_traffic_event(TrafficEventRecord {
            kind: kind.to_string(),
            path: norm_path,
            visitor_hash,
            session_hash,
            occurred_at: format_iso8601_utc(unix_timestamp_ms()),
            metadata: body,
        })
        .map_err(|e| ApiError::new(503, json!({ "error": e.to_string() })))?;
    Ok(HttpResponse::json(202, &json!({ "accepted": true })))
}
fn is_crawler_ua(ua: &str) -> bool {
    let lower = ua.to_ascii_lowercase();
    [
        "bot",
        "crawl",
        "spider",
        "google-inspectiontool",
        "facebookexternalhit",
        "kakaotalk",
        "slack",
        "twitter",
        "discord",
        "whatsapp",
        "telegram",
        "line",
        "pinterest",
        "embedly",
        "preview",
        "naver",
        "daum",
        "skype",
        "vkshare",
    ]
    .iter()
    .any(|tok| lower.contains(tok))
}

fn escape_html(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn render_og_html(
    title: &str,
    desc: &str,
    url: &str,
    og_type: &str,
    robots: Option<&str>,
    json_ld: Option<&Value>,
) -> String {
    render_og_html_with_presentation(title, desc, url, og_type, robots, json_ld, None)
}

fn render_og_html_with_presentation(
    title: &str,
    desc: &str,
    url: &str,
    og_type: &str,
    robots: Option<&str>,
    json_ld: Option<&Value>,
    presentation: Option<(&str, &str)>,
) -> String {
    let robots_meta = robots
        .map(|r| format!(r#"<meta name="robots" content="{}" />"#, escape_html(r)))
        .unwrap_or_default();
    let canon = if url.is_empty() {
        String::new()
    } else {
        format!(r#"<link rel="canonical" href="{}" />"#, escape_html(url))
    };
    let ld_tag = json_ld
        .map(|v| {
            let s = serde_json::to_string(v)
                .unwrap_or_default()
                .replace('<', "\\u003c");
            format!(r#"<script type="application/ld+json">{s}</script>"#)
        })
        .unwrap_or_default();
    let presentation_meta = presentation
        .map(|(image, alt)| {
            format!(
                "<meta property=\"og:image\" content=\"{image}\" />\n<meta property=\"og:image:alt\" content=\"{alt}\" />\n<meta property=\"og:url\" content=\"{url}\" />\n<meta name=\"twitter:card\" content=\"summary_large_image\" />\n<meta name=\"twitter:title\" content=\"{title}\" />\n<meta name=\"twitter:description\" content=\"{desc}\" />\n<meta name=\"twitter:image\" content=\"{image}\" />\n",
                image = escape_html(image),
                alt = escape_html(alt),
                url = escape_html(url),
                title = escape_html(title),
                desc = escape_html(desc),
            )
        })
        .unwrap_or_default();
    format!(
        "<!doctype html>\n<html lang=\"ko\">\n<head>\n<meta charset=\"UTF-8\" />\n<title>{t}</title>\n<meta name=\"description\" content=\"{d}\" />\n{robots_meta}\n{canon}\n<meta property=\"og:type\" content=\"{ot}\" />\n<meta property=\"og:site_name\" content=\"툰스튜디오\" />\n<meta property=\"og:title\" content=\"{t}\" />\n<meta property=\"og:description\" content=\"{d}\" />\n<meta property=\"og:locale\" content=\"ko_KR\" />\n{presentation_meta}{ld_tag}\n</head>\n<body><main><h1>{t}</h1><p>{d}</p></main></body>\n</html>",
        t = escape_html(title),
        d = escape_html(desc),
        ot = escape_html(og_type),
    )
}
fn render_ranking_og(origin: &str, public_path: bool) -> HttpResponse {
    let (name, description, schema_type, image_path, image_alt, source) = if public_path {
        (
            "툰스튜디오 통합 랭킹",
            "웹툰과 웹소설의 인기, 평점, 관심 흐름을 살펴보세요.",
            "CollectionPage",
            "/og-web.png",
            "툰스튜디오 통합 랭킹 공유 이미지",
            "public",
        )
    } else {
        (
            "웹툰·웹소설 랭킹",
            "지금 주목받는 웹툰과 웹소설 순위를 플랫폼과 장르별로 살펴보세요.",
            "ItemList",
            "/brand/toonstudio-og.png",
            "웹툰·웹소설 랭킹",
            "ranking",
        )
    };
    let title = format!("{name} · 툰스튜디오");
    let url = format!("{origin}/ranking");
    let image = format!("{origin}{image_path}");
    let structured = json!({
        "@context": "https://schema.org",
        "@type": schema_type,
        "name": name,
        "description": description,
        "url": url.as_str(),
    });
    let html = render_og_html_with_presentation(
        &title,
        description,
        &url,
        "website",
        None,
        Some(&structured),
        Some((&image, image_alt)),
    );
    build_og_response(
        200,
        html,
        "public, max-age=300, s-maxage=86400",
        source,
        None,
    )
}

fn valid_author_segment(name: &str, maximum: usize) -> bool {
    !name.is_empty()
        && name.encode_utf16().count() <= maximum
        && !name.chars().any(|ch| matches!(ch, '/' | '\\') || ch <= '\u{1f}' || ch == '\u{7f}')
}

fn legacy_author_name(raw: &str) -> Option<String> {
    // HTTP query parsing has already decoded the name once; preserve any literal '%' in it.
    let normalized: String = raw.trim().nfc().collect();
    let name = normalized.trim();
    valid_author_segment(name, 180).then(|| name.to_string())
}

fn decode_public_author_segment(raw: &str) -> Option<String> {
    if raw.is_empty() || raw.encode_utf16().count() > 480 {
        return None;
    }
    let bytes = raw.as_bytes();
    if bytes.iter().enumerate().any(|(index, byte)| {
        *byte == b'%' && !bytes.get(index + 1..index + 3).is_some_and(|digits| digits.iter().all(u8::is_ascii_hexdigit))
    }) {
        return None;
    }
    let name = percent_decode_str(raw)?;
    valid_author_segment(&name, 160).then_some(name)
}

fn public_author_name(path: &str) -> Option<String> {
    if path.encode_utf16().count() > 512
        || path.contains(['?', '#', '\\'])
        || path.chars().any(|ch| ch <= '\u{1f}' || ch == '\u{7f}')
    {
        return None;
    }
    let mut segments = path.strip_prefix('/')?.split('/');
    if decode_public_author_segment(segments.next()?)? != "author" {
        return None;
    }
    let name = decode_public_author_segment(segments.next()?)?;
    segments.next().is_none().then_some(name)
}

fn encode_author_component(name: &str) -> String {
    // The public share contract uses encodeURIComponent, including its unescaped punctuation.
    percent_encode_component(name)
        .replace("%21", "!")
        .replace("%27", "'")
        .replace("%28", "(")
        .replace("%29", ")")
        .replace("%2A", "*")
}

fn compact_author_text(raw: &str, maximum: usize) -> String {
    let compact = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut units = 0;
    compact.chars().take_while(|ch| {
        units += ch.len_utf16();
        units <= maximum
    }).collect()
}

fn author_cover_image(origin: &str, cover: Option<&str>, public_path: bool) -> String {
    let fallback_path = if public_path { "/og-web.png" } else { "/brand/toonstudio-og.png" };
    let candidate = if public_path {
        cover.unwrap_or_default().trim().to_string()
    } else {
        compact_author_text(cover.unwrap_or_default(), 2048)
    };
    let absolute = if candidate.starts_with('/') && !candidate.starts_with("//") && !candidate.contains('\\') {
        format!("{origin}{candidate}")
    } else {
        candidate
    };
    url::Url::parse(&absolute).ok()
        .filter(|image| image.scheme() == "https" && image.username().is_empty() && image.password().is_none())
        .map(|image| image.to_string())
        .unwrap_or_else(|| format!("{origin}{fallback_path}"))
}

fn render_author_og(
    origin: &str,
    name: &str,
    public_path: bool,
    config: &ServerConfig,
    catalog: &CatalogStore,
) -> Option<HttpResponse> {
    let author = compact_author_text(name, 120);
    if author.is_empty() {
        return None;
    }
    // Match the actual catalog author detail: exact indexed author/artist, first work, sorted genres.
    let (count, genres, cover) = catalog.snapshot_read(config.catalog_file.as_deref(), |snap| {
        let indices = snap.by_author.get(name)?;
        let first = snap.titles.get(*indices.first()? as usize)?;
        let mut genres = BTreeSet::new();
        for index in indices {
            let work = snap.titles.get(*index as usize)?;
            genres.extend(work.genres.iter().map(String::as_str));
        }
        let genres = genres.into_iter().take(6)
            .map(|genre| compact_author_text(genre, 40))
            .filter(|genre| !genre.is_empty())
            .take(if public_path { 3 } else { 4 })
            .collect::<Vec<_>>();
        Some((indices.len(), genres, first.cover_image.clone()))
    })?;
    let description = compact_author_text(&format!(
        "{author} 작가의 작품 {count}편{}",
        if genres.is_empty() { String::new() } else { format!(" · {}", genres.join(" · ")) }
    ), 200);
    let url = format!("{origin}/author/{}", encode_author_component(name));
    let title_name = format!("{author} 작가");
    let title = format!("{title_name} · 툰스튜디오");
    let image = author_cover_image(origin, cover.as_deref(), public_path);
    let image_alt = if public_path { format!("{author} 작가 작품") } else { format!("{author} 작가 작품 모음") };
    let (structured, og_type, source) = if public_path {
        (json!({
            "@context": "https://schema.org",
            "@type": "ProfilePage",
            "name": title_name,
            "description": description,
            "url": url,
        }), "website", "public")
    } else {
        (json!({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            "name": image_alt,
            "description": description,
            "url": url,
            "about": { "@type": "Person", "name": author },
            "numberOfItems": count,
        }), "profile", "catalog-author")
    };
    let html = render_og_html_with_presentation(
        &title, &description, &url, og_type, None, Some(&structured), Some((&image, &image_alt)),
    );
    Some(build_og_response(
        200, html, "public, max-age=300, s-maxage=86400", source, None,
    ))
}

fn render_og(req: &HttpRequest, config: &ServerConfig, catalog: &CatalogStore) -> HttpResponse {
    let origin = format!("https://{}", config.canonical_host);
    let ua = req.single_header("user-agent").unwrap_or("");
    if !is_crawler_ua(ua) {
        let html = render_og_html(
            "툰스튜디오 · 살아있는 웹툰 아틀리에",
            "기획·콘티·3D/VRM·2D 작화·분업·출시까지 웹툰 제작을 한 흐름으로 연결합니다.",
            &format!("{origin}/"),
            "website",
            None,
            None,
        );
        return build_og_response(200, html, "no-store", "site", None);
    }

    if let Some(market_page) = req
        .query_first("marketPage")
        .filter(|m| *m == "home" || *m == "browse")
    {
        let html = render_og_html(
            "툰스튜디오 창작 마켓 · 툰스튜디오",
            "웹툰 제작용 브러시·소재·3D 프리셋·템플릿 마켓플레이스.",
            &format!("{origin}/market/{market_page}"),
            "website",
            None,
            None,
        );
        return build_og_response(
            200,
            html,
            "public, max-age=300, s-maxage=86400",
            "market",
            None,
        );
    }

    if let Some(public_path) = req.query_first("publicPath") {
        let clean = public_path.trim();
        if clean == "/ranking" {
            return render_ranking_og(&origin, true);
        }
        if let Some(name) = public_author_name(public_path) {
            return render_author_og(&origin, &name, true, config, catalog)
                .unwrap_or_else(og_not_found);
        }
        if matches!(
            clean,
            "/" | "/explore"
                | "/calendar"
                | "/insights"
                | "/create"
                | "/discover"
                | "/market"
                | "/community"
                | "/learn"
        ) {
            let html = render_og_html(
                &format!("툰스튜디오 {clean}"),
                "툰스튜디오 공개 아틀리에 허브.",
                &format!("{origin}{clean}"),
                "website",
                None,
                None,
            );
            return build_og_response(
                200,
                html,
                "public, max-age=300, s-maxage=86400",
                "public",
                None,
            );
        }
        return og_not_found();
    }

    if let Some(raw_name) = req.query_first("authorName") {
        return legacy_author_name(raw_name)
            .and_then(|name| render_author_og(&origin, &name, false, config, catalog))
            .unwrap_or_else(og_not_found);
    }

    if req.query_first("staticPage") == Some("ranking") {
        return render_ranking_og(&origin, false);
    }

    if let Some(slug) = req
        .query_first("slug")
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.contains('/'))
    {
        if let Some(title) = catalog.find_title(config.catalog_file.as_deref(), slug) {
            let page_title = format!("{} · 툰스튜디오", title.title);
            let url = format!("{origin}/title/{}", percent_encode_component(&title.slug));
            let ld = json!({
                "@context": "https://schema.org",
                "@type": "CreativeWork",
                "name": title.title,
                "url": url,
                "author": { "@type": "Person", "name": title.author },
            });
            let html = render_og_html(
                &page_title,
                &title.synopsis,
                &url,
                "article",
                None,
                Some(&ld),
            );
            return build_og_response(
                200,
                html,
                "public, max-age=300, s-maxage=86400",
                "title",
                None,
            );
        }
    }

    og_not_found()
}

fn og_not_found() -> HttpResponse {
    let robots = "noindex,nofollow,noarchive";
    let html = render_og_html(
        "페이지를 찾을 수 없어요 · 툰스튜디오",
        "요청한 공개 페이지를 찾을 수 없습니다.",
        "",
        "website",
        Some(robots),
        None,
    );
    build_og_response(404, html, "no-store", "fallback", Some(robots))
}

fn build_og_response(
    status: u16,
    html: String,
    cache_control: &str,
    source: &str,
    robots: Option<&str>,
) -> HttpResponse {
    let mut res = HttpResponse::text(status, "text/html; charset=utf-8", html.into_bytes());
    res.set_header("Cache-Control", cache_control);
    res.set_header("Vary", "User-Agent");
    res.set_header("X-ToonStudio-OG-Source", &format!("render-core:{source}"));
    if let Some(r) = robots {
        res.set_header("X-Robots-Tag", r);
    }
    res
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
        assert_eq!(resolve_analytics_secret(&cfg).unwrap(), "traffic-v1:toonstudio-local-development");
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
        let db_err = record_traffic_pg17(pg_traffic::TrafficEventKind::PageView, &valid_pv, &cfg, &pool)
            .err()
            .expect("expected 503");
        assert_eq!((db_err.status, db_err.body["code"].as_str()), (503, Some("DATABASE_UNAVAILABLE")));
        assert!(!db_err.body.to_string().contains("hiddenPw"));
    }
}
