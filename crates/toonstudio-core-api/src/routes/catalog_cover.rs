//! `GET /api/cover` SSRF-안전 표지 이미지 프록시 핸들러.

use serde_json::json;

use super::catalog_stateless::{split_https_allowlisted, text_res, COVER_ORIGINS};
use crate::config::ServerConfig;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest};

const COVER_MAX_BYTES: usize = 10 * 1024 * 1024;
const COVER_USER_AGENT: &str = "ToonStudioCoverProxy/1.0 (+https://www.toonstudio.cloud)";
const COVER_STANDARD_WIDTHS: &[u32] = &[160, 320, 480, 640, 960];

pub fn handle(
    req: &HttpRequest,
    config: &ServerConfig,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Option<HttpResponse> {
    if req.method != HttpMethod::Get || req.path != "/api/cover" {
        return None;
    }
    if env("COVER_IMAGE_POLICY").as_deref() == Some("off") {
        return Some(text_res(404, "cover image disabled"));
    }
    let Some(raw_url) = req.query_first("u") else {
        return Some(text_res(400, "missing u"));
    };
    let Some((mut origin, mut current_url)) = split_https_allowlisted(raw_url, COVER_ORIGINS)
    else {
        return Some(text_res(403, "forbidden host"));
    };
    let width = parse_cover_width(req.query_first("w"));
    if width.is_some()
        && config.legacy_api_upstream_url.is_some()
        && (is_policy_on(env("COVER_SERVER_TRANSCODE"))
            || is_policy_on(env("COVER_SERVER_TRANSCODE_OPTIMIZE")))
    {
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
            body: ResponseBody::Bytes(b"cover unavailable".to_vec()),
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
    raw.is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "on"))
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

fn resolve_redirect_url(origin: &str, current: &str, loc: &str) -> Option<String> {
    let t = loc.trim();
    if t.starts_with("https://") {
        return Some(t.to_string());
    }
    if t.starts_with("//") {
        return Some(format!("https:{t}"));
    }
    if t.starts_with('/') {
        return Some(format!("{origin}{t}"));
    }
    let base_no_q = current.split(['?', '#']).next()?;
    let slash_idx = base_no_q.rfind('/')?;
    Some(format!("{}/{t}", &base_no_q[..slash_idx]))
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
    let _ = json!({});
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outbound_http::OutboundResponse;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockCoverClient(AtomicUsize);
    impl OutboundHttpClient for MockCoverClient {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            let step = self.0.fetch_add(1, Ordering::SeqCst);
            if step == 0 && req.url.contains("redirect") {
                return Ok(OutboundResponse {
                    status: 302,
                    headers: vec![(
                        "location".into(),
                        "https://image-comic.pstatic.net/img/ok.png".into(),
                    )],
                    body: vec![],
                });
            }
            if req.url.contains("evil") {
                return Ok(OutboundResponse {
                    status: 302,
                    headers: vec![("location".into(), "https://evil.test/steal.png".into())],
                    body: vec![],
                });
            }
            Ok(OutboundResponse {
                status: 200,
                headers: vec![("content-type".into(), "application/octet-stream".into())],
                body: b"\x89PNG\r\n\x1a\n0000".to_vec(),
            })
        }
    }

    #[test]
    fn validates_hosts_follows_allowlisted_redirects_and_sniffs_png() {
        let client = MockCoverClient(AtomicUsize::new(0));
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let make_req = |u: &str| HttpRequest {
            method: HttpMethod::Get,
            raw_target: format!("/api/cover?u={u}"),
            path: "/api/cover".into(),
            normalized_lower_path: "/api/cover".into(),
            raw_query: format!("u={u}"),
            query: [("u".into(), vec![u.into()])].into_iter().collect(),
            headers: vec![],
            body: Default::default(),
        };
        assert_eq!(
            handle(&make_req("https://evil.test/x.png"), &cfg, &client, &|_| {
                None
            })
            .unwrap()
            .status,
            403
        );
        assert_eq!(
            handle(
                &make_req("https://image-comic.pstatic.net/evil"),
                &cfg,
                &client,
                &|_| None
            )
            .unwrap()
            .status,
            403
        );
        let c2 = MockCoverClient(AtomicUsize::new(0));
        let ok = handle(
            &make_req("https://image-comic.pstatic.net/redirect"),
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
}
