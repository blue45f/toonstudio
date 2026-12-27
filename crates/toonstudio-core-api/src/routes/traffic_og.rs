//! `traffic-analytics` 및 `og` 모듈 핸들러.

use serde_json::{json, Value};

use crate::catalog_store::CatalogStore;
use crate::config::ServerConfig;
use crate::crypto::{format_iso8601_utc, hex_encode, hmac_sha256, unix_timestamp_ms};
use crate::http_types::{percent_encode_component, HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{
    is_allowed_csrf_origin, is_same_request_origin, ApiError, CSRF_HEADER, CSRF_HEADER_VALUE,
};
use crate::storage::CoreStorage;
use crate::storage_types::TrafficEventRecord;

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
fn require_browser_proof(req: &HttpRequest, config: &ServerConfig) -> Result<(), ApiError> {
    if req.single_header(CSRF_HEADER) != Some(CSRF_HEADER_VALUE) {
        return Err(ApiError::forbidden(
            "트래픽 수집 요청의 출처를 확인할 수 없어요.",
        ));
    }
    if let Some(origin) = req.single_header("origin") {
        if !is_same_request_origin(origin, req, config) && !is_allowed_csrf_origin(origin, config) {
            return Err(ApiError::forbidden(
                "트래픽 수집 요청의 출처를 확인할 수 없어요.",
            ));
        }
        return Ok(());
    }
    let site = req.single_header("sec-fetch-site");
    let mode = req.single_header("sec-fetch-mode");
    if site != Some("same-origin") || !matches!(mode, Some("cors" | "same-origin")) {
        return Err(ApiError::forbidden(
            "트래픽 수집 요청의 출처를 확인할 수 없어요.",
        ));
    }
    Ok(())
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
    format!(
        "<!doctype html>\n<html lang=\"ko\">\n<head>\n<meta charset=\"UTF-8\" />\n<title>{t}</title>\n<meta name=\"description\" content=\"{d}\" />\n{robots_meta}\n{canon}\n<meta property=\"og:type\" content=\"{ot}\" />\n<meta property=\"og:site_name\" content=\"툰스튜디오\" />\n<meta property=\"og:title\" content=\"{t}\" />\n<meta property=\"og:description\" content=\"{d}\" />\n<meta property=\"og:locale\" content=\"ko_KR\" />\n{ld_tag}\n</head>\n<body><main><h1>{t}</h1><p>{d}</p></main></body>\n</html>",
        t = escape_html(title),
        d = escape_html(desc),
        ot = escape_html(og_type),
    )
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
        if matches!(
            clean,
            "/" | "/explore"
                | "/ranking"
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
