//! `GET | HEAD /api/cover` SSRF-안전 표지 이미지 프록시 핸들러.

use super::catalog_stateless::{split_https_allowlisted, text_res, COVER_ORIGINS};
use crate::config::ServerConfig;
use crate::http_types::{HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest};
use url::Url;

const COVER_MAX_BYTES: usize = 10 * 1024 * 1024;
const COVER_USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const COVER_STANDARD_WIDTHS: &[u32] = &[160, 320, 480, 640, 960];

pub fn will_handle_natively(req: &HttpRequest, config: &ServerConfig) -> bool {
    will_handle_natively_with_env(req, config, &|k| std::env::var(k).ok())
}

pub fn will_handle_natively_with_env(
    req: &HttpRequest,
    config: &ServerConfig,
    env: &dyn Fn(&str) -> Option<String>,
) -> bool {
    if !req.method.is_read_only() || req.path != "/api/cover" {
        return false;
    }
    if env("COVER_IMAGE_POLICY").as_deref() == Some("off") {
        return true;
    }
    let Some(raw_url) = req.query_first("u").filter(|s| !s.is_empty()) else {
        return true;
    };
    if split_https_allowlisted(raw_url, COVER_ORIGINS).is_none() {
        return true;
    }
    let width = parse_cover_width(req.query_first("w"));
    let optimize = is_policy_on(env("COVER_SERVER_TRANSCODE_OPTIMIZE"));
    let transcode = is_policy_on(env("COVER_SERVER_TRANSCODE"));
    !(config.legacy_api_upstream_url.is_some() && (optimize || (transcode && width.is_some())))
}

pub fn handle(
    req: &HttpRequest,
    config: &ServerConfig,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Option<HttpResponse> {
    if !req.method.is_read_only() || req.path != "/api/cover" {
        return None;
    }
    if env("COVER_IMAGE_POLICY").as_deref() == Some("off") {
        return Some(text_res(404, "cover image disabled"));
    }
    let Some(raw_url) = req.query_first("u").filter(|s| !s.is_empty()) else {
        return Some(text_res(400, "missing u"));
    };
    let Some((mut origin, mut current_url)) = split_https_allowlisted(raw_url, COVER_ORIGINS)
    else {
        return Some(text_res(403, "forbidden host"));
    };
    let width = parse_cover_width(req.query_first("w"));
    let optimize = is_policy_on(env("COVER_SERVER_TRANSCODE_OPTIMIZE"));
    let transcode = is_policy_on(env("COVER_SERVER_TRANSCODE"));
    if config.legacy_api_upstream_url.is_some() && (optimize || (transcode && width.is_some())) {
        return None;
    }
    let upstream_accept = cover_upstream_accept(req.single_header("accept"));

    let mut final_res = None;
    for _ in 0..4 {
        let mut hdrs = vec![
            ("User-Agent".into(), COVER_USER_AGENT.into()),
            ("Accept".into(), upstream_accept.to_string()),
        ];
        if let Some(w) = width {
            hdrs.push(("Width".into(), w.to_string()));
        }
        let resp = match outbound.execute(&OutboundRequest {
            method: "GET".into(),
            url: current_url.clone(),
            headers: hdrs,
            body: None,
            timeout_ms: 10_000,
            max_response_bytes: COVER_MAX_BYTES,
        }) {
            Ok(r) => r,
            Err(OutboundError::TooLarge) => return Some(text_res(502, "cover too large")),
            Err(_) => return Some(text_res(502, "fetch failed")),
        };
        if (300..400).contains(&resp.status) {
            let Some(loc) = resp.header("location") else {
                return Some(text_res(502, "bad redirect"));
            };
            let candidate = resolve_redirect_url(origin, &current_url, loc);
            let Some((next_orig, next_url)) = candidate
                .as_deref()
                .and_then(|u| split_https_allowlisted(u, COVER_ORIGINS))
            else {
                return Some(text_res(403, "forbidden redirect"));
            };
            origin = next_orig;
            current_url = next_url;
            continue;
        }
        final_res = Some(resp);
        break;
    }

    let Some(up) = final_res else {
        return Some(text_res(502, "too many redirects"));
    };
    if matches!(up.status, 403 | 404 | 410) {
        let mut r = HttpResponse {
            status: 404,
            headers: vec![("Content-Type".into(), "text/plain; charset=utf-8".into())],
            body: ResponseBody::Bytes(bytes::Bytes::from_static(b"cover unavailable")),
        };
        r.set_header(
            "Cache-Control",
            "public, max-age=60, s-maxage=300, must-revalidate",
        );
        r.set_header("Vary", "Accept");
        r.set_header("X-ToonStudio-Cover-Status", "upstream-unavailable");
        r.set_header("X-ToonStudio-Cover-Upstream-Status", &up.status.to_string());
        return Some(r);
    }
    if !(200..300).contains(&up.status) {
        return Some(text_res(502, "upstream error"));
    }
    if up.body.len() > COVER_MAX_BYTES {
        return Some(text_res(502, "cover too large"));
    }
    let header_type = up.header("content-type").unwrap_or("").to_string();
    let sniffed = sniff_image_type(&up.body);
    if !is_ok_image_content_type(&header_type) && sniffed.is_none() {
        return Some(text_res(415, "not an image"));
    }
    let served_type = sniffed.map(str::to_string).unwrap_or(header_type);
    let mut res = HttpResponse {
        status: 200,
        headers: vec![("Content-Type".into(), served_type)],
        body: ResponseBody::Bytes(up.body),
    };
    res.set_header(
        "Cache-Control",
        "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
    );
    res.set_header("Vary", "Accept");
    Some(res)
}

fn is_policy_on(raw: Option<String>) -> bool {
    raw.is_some_and(|v| v.trim().eq_ignore_ascii_case("on"))
}

pub fn parse_cover_width(value: Option<&str>) -> Option<u32> {
    let raw = value?;
    if raw.is_empty() || raw.len() > 4 || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let w: u32 = raw.parse().ok()?;
    COVER_STANDARD_WIDTHS.contains(&w).then_some(w)
}

pub fn cover_upstream_accept(client_accept: Option<&str>) -> &'static str {
    let Some(raw) = client_accept else {
        return "image/avif,image/webp,image/*,*/*;q=0.8";
    };
    let lower = raw.to_ascii_lowercase();
    if lower.contains("image/avif") {
        "image/avif,image/webp,image/*,*/*;q=0.8"
    } else if lower.contains("image/webp") {
        "image/webp,image/*,*/*;q=0.8"
    } else {
        "image/*,*/*;q=0.8"
    }
}

fn resolve_redirect_url(_origin: &str, current: &str, loc: &str) -> Option<String> {
    let t = loc.trim();
    if t.is_empty() {
        return None;
    }
    Url::parse(current)
        .ok()?
        .join(t)
        .ok()
        .map(|u| u.to_string())
}

fn is_ok_image_content_type(ct: &str) -> bool {
    let base = ct
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    matches!(
        base.as_str(),
        "image/jpeg" | "image/jpg" | "image/png" | "image/webp" | "image/avif" | "image/gif"
    )
}

fn sniff_image_type(buf: &[u8]) -> Option<&'static str> {
    if buf.len() < 12 {
        return None;
    }
    if buf[0] == 0xff && buf[1] == 0xd8 && buf[2] == 0xff {
        return Some("image/jpeg");
    }
    if &buf[0..4] == b"\x89PNG" {
        return Some("image/png");
    }
    if &buf[0..3] == b"GIF" {
        return Some("image/gif");
    }
    if &buf[0..4] == b"RIFF" && &buf[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if &buf[4..8] == b"ftyp" && (&buf[8..12] == b"avif" || &buf[8..12] == b"avis") {
        return Some("image/avif");
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::HttpMethod;
    use crate::outbound_http::OutboundResponse;
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    };

    struct MockCoverClient {
        steps: AtomicUsize,
        captured_headers: Mutex<Vec<Vec<(String, String)>>>,
        forced_status: Option<u16>,
    }

    impl MockCoverClient {
        fn ok() -> Self {
            Self {
                steps: AtomicUsize::new(0),
                captured_headers: Mutex::new(Vec::new()),
                forced_status: None,
            }
        }

        fn with_status(status: u16) -> Self {
            Self {
                steps: AtomicUsize::new(0),
                captured_headers: Mutex::new(Vec::new()),
                forced_status: Some(status),
            }
        }
    }

    impl OutboundHttpClient for MockCoverClient {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            self.captured_headers
                .lock()
                .unwrap()
                .push(req.headers.clone());
            let step = self.steps.fetch_add(1, Ordering::SeqCst);
            if let Some(status) = self.forced_status {
                return Ok(OutboundResponse {
                    status,
                    headers: vec![("content-type".into(), "text/plain".into())],
                    body: b"upstream response".to_vec().into(),
                });
            }
            if step == 0 && req.url.contains("redirect") {
                return Ok(OutboundResponse {
                    status: 302,
                    headers: vec![(
                        "location".into(),
                        "https://image-comic.pstatic.net/img/ok.png".into(),
                    )],
                    body: vec![].into(),
                });
            }
            if req.url.contains("evil") {
                return Ok(OutboundResponse {
                    status: 302,
                    headers: vec![("location".into(), "https://evil.test/steal.png".into())],
                    body: vec![].into(),
                });
            }
            Ok(OutboundResponse {
                status: 200,
                headers: vec![("content-type".into(), "application/octet-stream".into())],
                body: b"\x89PNG\r\n\x1a\n0000".to_vec().into(),
            })
        }
    }

    fn make_req(method: HttpMethod, target: &str) -> HttpRequest {
        let (path, raw_query) = target.split_once('?').unwrap_or((target, ""));
        let mut query = std::collections::HashMap::<String, Vec<String>>::new();
        for pair in raw_query.split('&').filter(|s| !s.is_empty()) {
            let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
            query.entry(k.to_string()).or_default().push(v.to_string());
        }
        HttpRequest {
            method,
            raw_target: target.to_string(),
            path: path.to_string(),
            normalized_lower_path: path.to_ascii_lowercase(),
            raw_query: raw_query.to_string(),
            query,
            headers: vec![
                ("referer".into(), "https://www.toonstudio.cloud/".into()),
                ("user-agent".into(), "CustomCaller/1.0".into()),
            ],
            body: Default::default(),
        }
    }

    #[test]
    fn validates_hosts_follows_allowlisted_redirects_and_sniffs_png() {
        let client = MockCoverClient::ok();
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        assert_eq!(
            handle(
                &make_req(HttpMethod::Get, "/api/cover?u=https://evil.test/x.png"),
                &cfg,
                &client,
                &|_| None,
            )
            .unwrap()
            .status,
            403
        );
        assert!(handle(
            &make_req(HttpMethod::Get, "https://image-comic.pstatic.net/evil"),
            &cfg,
            &client,
            &|_| None,
        )
        .is_none());
        let evil_req = make_req(
            HttpMethod::Get,
            "/api/cover?u=https://image-comic.pstatic.net/evil",
        );
        assert_eq!(
            handle(&evil_req, &cfg, &client, &|_| None).unwrap().status,
            403
        );
        let c2 = MockCoverClient::ok();
        let ok = handle(
            &make_req(
                HttpMethod::Get,
                "/api/cover?u=https://image-comic.pstatic.net/redirect",
            ),
            &cfg,
            &c2,
            &|_| None,
        )
        .unwrap();
        assert_eq!(ok.status, 200);
        assert!(ok
            .headers
            .iter()
            .any(|(k, v)| k == "Content-Type" && v == "image/png"));
    }

    #[test]
    fn sends_chrome_user_agent_without_referer_and_supports_head() {
        let client = MockCoverClient::ok();
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let res = handle(
            &make_req(
                HttpMethod::Head,
                "/api/cover?u=https://image-comic.pstatic.net/cover.png",
            ),
            &cfg,
            &client,
            &|_| None,
        )
        .unwrap();
        assert_eq!(res.status, 200);
        let captured = client.captured_headers.lock().unwrap();
        assert_eq!(captured.len(), 1);
        let hdrs = &captured[0];
        assert!(hdrs
            .iter()
            .any(|(k, v)| k == "User-Agent" && v == COVER_USER_AGENT));
        assert!(COVER_USER_AGENT.contains("Chrome/131.0.0.0"));
        assert!(!hdrs.iter().any(|(k, _)| k.eq_ignore_ascii_case("referer")));
    }

    #[test]
    fn maps_upstream_403_404_410_and_503_to_expected_responses() {
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        for status in [403_u16, 404, 410] {
            let client = MockCoverClient::with_status(status);
            let res = handle(
                &make_req(
                    HttpMethod::Get,
                    "/api/cover?u=https://image-comic.pstatic.net/cover.png",
                ),
                &cfg,
                &client,
                &|_| None,
            )
            .unwrap();
            assert_eq!(res.status, 404);
            assert!(res
                .headers
                .iter()
                .any(|(k, v)| k == "Cache-Control" && v.contains("max-age=60")));
            assert!(res
                .headers
                .iter()
                .any(|(k, v)| k == "Vary" && v == "Accept"));
            assert!(res
                .headers
                .iter()
                .any(|(k, v)| k == "X-ToonStudio-Cover-Status" && v == "upstream-unavailable"));
            assert!(res.headers.iter().any(
                |(k, v)| k == "X-ToonStudio-Cover-Upstream-Status" && v == &status.to_string()
            ));
        }

        let client_503 = MockCoverClient::with_status(503);
        let res_503 = handle(
            &make_req(
                HttpMethod::Get,
                "/api/cover?u=https://image-comic.pstatic.net/cover.png",
            ),
            &cfg,
            &client_503,
            &|_| None,
        )
        .unwrap();
        assert_eq!(res_503.status, 502);
    }

    #[test]
    fn matches_transcode_and_optimize_strict_on_fallback_rules() {
        let mut cfg = ServerConfig::from_env_map(|_| None).unwrap();
        cfg.legacy_api_upstream_url = Some("http://127.0.0.1:4100".into());
        let client = MockCoverClient::ok();

        // optimize=on proxies even when width is omitted.
        assert!(handle(
            &make_req(
                HttpMethod::Get,
                "/api/cover?u=https://image-comic.pstatic.net/cover.png",
            ),
            &cfg,
            &client,
            &|k| (k == "COVER_SERVER_TRANSCODE_OPTIMIZE").then(|| "on".into()),
        )
        .is_none());

        // transcode=on proxies only when width is present.
        assert!(handle(
            &make_req(
                HttpMethod::Get,
                "/api/cover?u=https://image-comic.pstatic.net/cover.png",
            ),
            &cfg,
            &client,
            &|k| (k == "COVER_SERVER_TRANSCODE").then(|| "on".into()),
        )
        .is_some());
        assert!(handle(
            &make_req(
                HttpMethod::Get,
                "/api/cover?u=https://image-comic.pstatic.net/cover.png&w=320",
            ),
            &cfg,
            &client,
            &|k| (k == "COVER_SERVER_TRANSCODE").then(|| "on".into()),
        )
        .is_none());

        // Non-"on" values like "1" or "true" do not trigger fallback.
        assert!(handle(
            &make_req(
                HttpMethod::Get,
                "/api/cover?u=https://image-comic.pstatic.net/cover.png&w=320",
            ),
            &cfg,
            &client,
            &|_| Some("true".into()),
        )
        .is_some());
    }

    #[test]
    fn resolves_uppercase_scheme_and_query_redirects() {
        let base = "https://image-comic.pstatic.net/dir/cover.png?v=1";
        assert_eq!(
            resolve_redirect_url(
                "https://image-comic.pstatic.net",
                base,
                "HTTPS://ssl.pstatic.net/next.png",
            )
            .as_deref(),
            Some("https://ssl.pstatic.net/next.png")
        );
        assert_eq!(
            resolve_redirect_url("https://image-comic.pstatic.net", base, "?w=320").as_deref(),
            Some("https://image-comic.pstatic.net/dir/cover.png?w=320")
        );
        assert_eq!(
            resolve_redirect_url("https://image-comic.pstatic.net", base, "alt.png").as_deref(),
            Some("https://image-comic.pstatic.net/dir/alt.png")
        );
        assert_eq!(
            resolve_redirect_url("https://image-comic.pstatic.net", base, "   "),
            None
        );
    }
}
