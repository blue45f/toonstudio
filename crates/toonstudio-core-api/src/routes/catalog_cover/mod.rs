#![forbid(unsafe_code)]
//! `GET | HEAD /api/cover` SSRF-안전 표지 이미지 프록시 + 순수 Rust 네이티브 변환·최적화 핸들러.

pub use toonstudio_media_codecs::{catalog_jpeg as jpeg, catalog_transcode as transcode};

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
    _config: &ServerConfig,
    _env: &dyn Fn(&str) -> Option<String>,
) -> bool {
    req.method.is_read_only() && req.path == "/api/cover"
}

pub fn handle(
    req: &HttpRequest,
    _config: &ServerConfig,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Option<HttpResponse> {
    if !req.method.is_read_only() || req.path != "/api/cover" {
        return None;
    }
    if env("COVER_IMAGE_POLICY").as_deref() == Some("off") {
        return Some(text_res(404, "cover image disabled"));
    }
    let raw_url = match req.query.get("u").map(Vec::as_slice) {
        None | Some([]) => return Some(text_res(400, "missing u")),
        Some([single]) if single.is_empty() => return Some(text_res(400, "missing u")),
        Some([single]) => single.as_str(),
        Some(_) => return Some(text_res(403, "forbidden host")),
    };
    let Some((mut origin, mut current_url)) = split_https_allowlisted(raw_url, COVER_ORIGINS)
    else {
        return Some(text_res(403, "forbidden host"));
    };
    let raw_width = match req.query.get("w").map(Vec::as_slice) {
        Some([single]) => Some(single.as_str()),
        _ => None,
    };
    let width = parse_cover_width(raw_width);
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
            let Some(candidate) = resolve_redirect_url(origin, &current_url, loc) else {
                return Some(text_res(502, "bad redirect"));
            };
            let Some((next_orig, next_url)) = split_https_allowlisted(&candidate, COVER_ORIGINS)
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

    let transcode_enabled = is_policy_on(env("COVER_SERVER_TRANSCODE"));
    let optimize_enabled = is_policy_on(env("COVER_SERVER_TRANSCODE_OPTIMIZE"));
    let transcoded = match (width, transcode_enabled) {
        (Some(w), true) => transcode::transcode_cover_to_width(&up.body, &served_type, w),
        _ => None,
    };
    let reduced = transcoded.or_else(|| {
        if optimize_enabled {
            transcode::optimize_cover_bytes(&up.body, &served_type, width)
        } else {
            None
        }
    });
    let (final_type, final_body) = match reduced {
        Some(r) => (r.content_type.to_string(), bytes::Bytes::from(r.body)),
        None => (served_type, up.body),
    };

    let mut res = HttpResponse {
        status: 200,
        headers: vec![("Content-Type".into(), final_type.into())],
        body: ResponseBody::Bytes(final_body),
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
mod tests;
#[cfg(test)]
mod transcode_tests;
