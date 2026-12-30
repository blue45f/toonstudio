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
mod tests {
    use super::*;
    use crate::http_types::HttpMethod;
    use crate::outbound_http::OutboundResponse;
    use crate::routes::production_collaboration::cover_png_codec::{encode_png_rgba, RgbaImage};
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    };
    use toonstudio_rust_db::checksum_crypto::crc32_ieee;

    struct MockCoverClient {
        steps: AtomicUsize,
        captured_headers: Mutex<Vec<Vec<(String, String)>>>,
        forced_status: Option<u16>,
        payload: Option<(String, Vec<u8>)>,
    }

    impl MockCoverClient {
        fn ok() -> Self {
            Self {
                steps: AtomicUsize::new(0),
                captured_headers: Mutex::new(Vec::new()),
                forced_status: None,
                payload: None,
            }
        }

        fn with_status(status: u16) -> Self {
            Self {
                steps: AtomicUsize::new(0),
                captured_headers: Mutex::new(Vec::new()),
                forced_status: Some(status),
                payload: None,
            }
        }

        fn with_payload(ct: &str, body: Vec<u8>) -> Self {
            Self {
                steps: AtomicUsize::new(0),
                captured_headers: Mutex::new(Vec::new()),
                forced_status: None,
                payload: Some((ct.to_string(), body)),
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
            if let Some((ct, body)) = &self.payload {
                return Ok(OutboundResponse {
                    status: 200,
                    headers: vec![("content-type".into(), ct.clone())],
                    body: body.clone().into(),
                });
            }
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

    fn make_gradient_rgba(width: u32, height: u32, alpha: u8) -> RgbaImage {
        let mut data = Vec::with_capacity((width * height * 4) as usize);
        for y in 0..height {
            for x in 0..width {
                let r = ((x * 255) / width.max(1)) as u8;
                let g = ((y * 255) / height.max(1)) as u8;
                let b = (((x * 7 + y * 13) ^ (x * y)) & 0xff) as u8;
                data.extend_from_slice(&[r, g, b, alpha]);
            }
        }
        RgbaImage { width, height, data }
    }

    fn png_chunk(ctype: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(12 + data.len());
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(ctype);
        out.extend_from_slice(data);
        out.extend_from_slice(&crc32_ieee(&out[4..]).to_be_bytes());
        out
    }

    fn jpeg_sof(marker: u8, w: u16, h: u16, comps: u8) -> Vec<u8> {
        let len = (8 + 3 * usize::from(comps)) as u16;
        let mut out = vec![0xff, marker];
        out.extend_from_slice(&len.to_be_bytes());
        out.push(8);
        out.extend_from_slice(&h.to_be_bytes());
        out.extend_from_slice(&w.to_be_bytes());
        out.push(comps);
        for i in 0..comps {
            out.extend_from_slice(&[i + 1, 0x11, 0]);
        }
        out
    }

    fn jpeg_seg(marker: u8, payload: &[u8]) -> Vec<u8> {
        let mut out = vec![0xff, marker];
        out.extend_from_slice(&((payload.len() + 2) as u16).to_be_bytes());
        out.extend_from_slice(payload);
        out
    }

    fn decode_b64(input: &str) -> Vec<u8> {
        let vals: Vec<u8> = input
            .bytes()
            .filter(|b| !b.is_ascii_whitespace())
            .map(|b| match b {
                b'A'..=b'Z' => b - b'A',
                b'a'..=b'z' => b - b'a' + 26,
                b'0'..=b'9' => b - b'0' + 52,
                b'+' => 62,
                b'/' => 63,
                b'=' => 64,
                _ => 65,
            })
            .collect();
        let mut out = Vec::new();
        for c in vals.as_chunks::<4>().0 {
            out.push((c[0] << 2) | (c[1] >> 4));
            if c[2] != 64 {
                out.push((c[1] << 4) | (c[2] >> 2));
            }
            if c[3] != 64 {
                out.push((c[2] << 6) | c[3]);
            }
        }
        out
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
        // Repeated ?u= matches Express string[] rejection -> 403
        assert_eq!(
            handle(
                &make_req(
                    HttpMethod::Get,
                    "/api/cover?u=https://image-comic.pstatic.net/a.png&u=https://image-comic.pstatic.net/b.png",
                ),
                &cfg,
                &client,
                &|_| None,
            )
            .unwrap()
            .status,
            403
        );
        // Explicit :443 and #fragment parity
        let ok_443 = handle(
            &make_req(
                HttpMethod::Get,
                "/api/cover?u=https://www.kmas.or.kr:443/a.png#ignored",
            ),
            &cfg,
            &client,
            &|_| None,
        )
        .unwrap();
        assert_eq!(ok_443.status, 200);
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
    fn handles_transcode_and_optimize_natively_without_legacy_fallback() {
        let mut cfg = ServerConfig::from_env_map(|_| None).unwrap();
        cfg.legacy_api_upstream_url = Some("http://127.0.0.1:4100".into());
        let png = encode_png_rgba(&make_gradient_rgba(400, 300, 255));
        let client = MockCoverClient::with_payload("image/png", png.clone());

        let req_w = make_req(
            HttpMethod::Get,
            "/api/cover?u=https://image-comic.pstatic.net/cover.png&w=160",
        );
        assert!(will_handle_natively_with_env(&req_w, &cfg, &|_| Some(
            "on".into()
        )));
        let res = handle(&req_w, &cfg, &client, &|k| {
            (k == "COVER_SERVER_TRANSCODE").then(|| "on".into())
        })
        .expect("transcode must run natively");
        assert_eq!(res.status, 200);
        assert!(res
            .headers
            .iter()
            .any(|(k, v)| k == "Content-Type" && v == "image/jpeg"));
        let ResponseBody::Bytes(body) = res.body else {
            panic!("expected bytes");
        };
        assert!(body.len() < png.len());
        let dec = jpeg::decode_jpeg(&body).expect("valid encoded jpeg");
        assert_eq!((dec.width, dec.height), (160, 120));

        // optimize=on without width runs natively and shrinks opaque PNG to JPEG
        let req_no_w = make_req(
            HttpMethod::Get,
            "/api/cover?u=https://image-comic.pstatic.net/cover.png",
        );
        let opt_res = handle(&req_no_w, &cfg, &client, &|k| {
            (k == "COVER_SERVER_TRANSCODE_OPTIMIZE").then(|| "on".into())
        })
        .expect("optimize must run natively");
        assert_eq!(opt_res.status, 200);
        assert!(opt_res
            .headers
            .iter()
            .any(|(k, v)| k == "Content-Type" && v == "image/jpeg"));
        let ResponseBody::Bytes(opt_body) = opt_res.body else {
            panic!("expected bytes");
        };
        assert!(opt_body.len() < png.len());
        let opt_dec = jpeg::decode_jpeg(&opt_body).expect("valid optimized jpeg");
        assert_eq!((opt_dec.width, opt_dec.height), (400, 300));

        // Both transcode=on and optimize=on: single transcode pass (no double-lossy re-encode)
        let both = handle(&req_w, &cfg, &client, &|k| {
            matches!(k, "COVER_SERVER_TRANSCODE" | "COVER_SERVER_TRANSCODE_OPTIMIZE")
                .then(|| "on".into())
        })
        .expect("both flags native");
        let ResponseBody::Bytes(both_body) = both.body else {
            panic!("expected bytes");
        };
        assert_eq!(both_body, body);

        // Non-"on" values and repeated ?w= do not transcode
        let non_on = handle(&req_w, &cfg, &client, &|_| Some("true".into())).unwrap();
        let ResponseBody::Bytes(non_on_body) = non_on.body else {
            panic!("expected bytes");
        };
        assert_eq!(non_on_body.as_ref(), png.as_slice());

        let rep_w = make_req(
            HttpMethod::Get,
            "/api/cover?u=https://image-comic.pstatic.net/cover.png&w=160&w=320",
        );
        let rep_res = handle(&rep_w, &cfg, &client, &|k| {
            (k == "COVER_SERVER_TRANSCODE").then(|| "on".into())
        })
        .unwrap();
        let ResponseBody::Bytes(rep_body) = rep_res.body else {
            panic!("expected bytes");
        };
        assert_eq!(rep_body.as_ref(), png.as_slice());
    }

    #[test]
    fn transcodes_png_alpha_to_clean_png_and_enforces_optimize_shrink_gate() {
        let mut png = encode_png_rgba(&make_gradient_rgba(240, 160, 128));
        // Inject ancillary tEXt and iCCP chunks before IDAT
        let mut with_anc = Vec::new();
        with_anc.extend_from_slice(&png[..33]);
        with_anc.extend_from_slice(&png_chunk(b"tEXt", b"Software\0secret"));
        with_anc.extend_from_slice(&png_chunk(b"iCCP", b"p\0\x00\x78\x9c\x03\x00\x00\x00\x00\x01"));
        with_anc.extend_from_slice(&png[33..]);
        png = with_anc;

        let res = transcode::transcode_cover_to_width(&png, "image/png", 120).expect("alpha png");
        assert_eq!(res.content_type, "image/png");
        assert_eq!((res.width, res.height), (120, 80));
        assert!(!res.body.windows(4).any(|w| w == b"tEXt" || w == b"iCCP"));
        let (dec, has_alpha) = transcode::decode_guarded_png(&res.body).expect("decode clean png");
        assert!(has_alpha);
        assert_eq!(dec.data[3], 128);

        // Already q=82 tiny JPEG must not inflate -> optimize returns None or strictly smaller
        let tiny_jpg =
            jpeg::encode_jpeg_rgba(&make_gradient_rgba(16, 16, 255), 82).expect("encode tiny");
        if let Some(opt) = transcode::optimize_cover_bytes(&tiny_jpg, "image/jpeg", None) {
            assert!(opt.body.len() < tiny_jpg.len());
        }
    }

    #[test]
    fn decodes_progressive_baseline_cmyk_mpf_and_ignores_broken_exif_rotation() {
        // Real Pillow progressive 4:2:0 48x32 sample
        let prog = decode_b64(
            "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywt\
             QFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09P\
             T09PT09PT09PT09PT09PT09PT0//wgARCAAgADADASIAAhEBAxEB/8QAGAAAAgMAAAAAAAAAAAAAAAAAAwQBAgX/xAAZ\
             AQADAAMAAAAAAAAAAAAAAAACAwQABQb/2gAMAwEAAhADEAAAAcs9nckVmCt2SZdQQWJ6FDr5lUzkjZQDJUV//8QAHBAA\
             AgMBAQEBAAAAAAAAAAAAAQIAAxESBBMj/9oACAEBAAEFAqaFZTQoCeS4h/PbWM2BYmqLPyY9Oa+kmfVQsyOhuIWBJnzX\
             mBYq5OzOmnMCz//EABkRAAMBAQEAAAAAAAAAAAAAAAABAwIRIf/aAAgBAwEBPwFao34zG2TsTtwxsnTh/8QAGxEBAAID\
             AQEAAAAAAAAAAAAAAgABAxEhFDH/2gAIAQIBAT8BYyFb3yelfDKO+3NJ3tS8wHIkstz/xAAiEAEAAQQBAwUAAAAAAAAA\
             AAABAAIQESEiQVFxEzIzUoH/2gAIAQEABj8Cy5nWfG/upuhvglIe82zkrOKkXAVnbrf1Kd/Yu92+psKnxNYPF//EACAQ\
             AQEAAQQDAAMAAAAAAAAAAAERABAhMVFBYXGBkfD/2gAIAQEAAT8hRrVm2LUaDKoD+POVE3ZvP1g+WioAx2Gwel6x2fcb\
             ia/NeclsjVEnzfejT6yQ6Qh4fnWjbgw3zjgesE86KKpHsy35I4sQdsYW10f/2gAMAwEAAgADAAAAEFloOT1f/8QAGREA\
             AwEBAQAAAAAAAAAAAAAAAAERITFB/9oACAEDAQE/EK3I6KUwQk8EvUxA/8QAGhEBAAIDAQAAAAAAAAAAAAAAAQARIVFh\
             Qf/aAAgBAgEBPxDBgtuKWON1HatvYWBbF/TyXxwan//EAB8QAQACAwACAwEAAAAAAAAAAAEAESExYUFRcYGRsf/aAAgB\
             AQABPxAMgMCAqjnYm6hLT18RcYGshfiGaT5Wkg2ravuLfxOcaUC3kiOi0UU+QGsYzbdw0zChdB6tln8otwU1Zp+5qyNB\
             5A1Rzfm6qAFtB2aIU9EvFHbBgY2tRW/M5xECK4ANxlkL/wA0tr652I3ZnOByLSUkficE1zEHBaVh3GSxVtXzOc//2Q==",
        );
        let prog_out =
            transcode::transcode_cover_to_width(&prog, "image/jpeg", 24).expect("progressive");
        assert_eq!((prog_out.width, prog_out.height), (24, 16));

        // Real Pillow CMYK Adobe APP14 48x32 sample
        let cmyk = decode_b64(
            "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\
             FbNp2pPsHtXQ2Oj9Plor/9k=",
        );
        let cmyk_out = transcode::transcode_cover_to_width(&cmyk, "image/jpeg", 24).expect("cmyk");
        assert_eq!((cmyk_out.width, cmyk_out.height), (24, 16));

        // MPF trailing bytes + malformed APP1 EXIF must succeed without rotating!
        let mut with_broken_exif_and_mpf = vec![0xff, 0xd8];
        let mut bad_exif = b"Exif\0\0".to_vec();
        bad_exif.extend_from_slice(&[0xff; 40]);
        with_broken_exif_and_mpf.extend_from_slice(&jpeg_seg(0xe1, &bad_exif));
        with_broken_exif_and_mpf.extend_from_slice(&prog[2..]);
        with_broken_exif_and_mpf.extend_from_slice(&jpeg_sof(0xc0, 30_000, 30_000, 3));
        let mpf_out =
            transcode::transcode_cover_to_width(&with_broken_exif_and_mpf, "image/jpeg", 24)
                .expect("mpf+broken exif");
        assert_eq!(mpf_out.body, prog_out.body);
    }

    #[test]
    fn enforces_16mp_pixel_boundary_and_rejects_apng_dual_sof_and_ff00_bypass() {
        let mut ok_wide = vec![0xff, 0xd8];
        ok_wide.extend_from_slice(&jpeg_sof(0xc0, 65_535, 244, 3));
        ok_wide.extend_from_slice(&[0xff, 0xd9]);
        assert_eq!(
            jpeg::guard_jpeg(&ok_wide),
            Some(jpeg::GuardedJpeg {
                width: 65_535,
                height: 244,
                components: 3
            })
        );

        for (w, h) in [(4_001, 4_000), (65_535, 245), (0, 32)] {
            let mut bad = vec![0xff, 0xd8];
            bad.extend_from_slice(&jpeg_sof(0xc0, w, h, 3));
            bad.extend_from_slice(&[0xff, 0xd9]);
            assert!(jpeg::guard_jpeg(&bad).is_none());
        }

        // Dual-SOF and SOF3/SOF9 rejected
        let mut dual = vec![0xff, 0xd8];
        dual.extend_from_slice(&jpeg_sof(0xc0, 1, 1, 3));
        dual.extend_from_slice(&jpeg_sof(0xc2, 48, 32, 3));
        dual.extend_from_slice(&[0xff, 0xd9]);
        assert!(jpeg::guard_jpeg(&dual).is_none());

        let mut sof3 = vec![0xff, 0xd8];
        sof3.extend_from_slice(&jpeg_sof(0xc3, 48, 32, 3));
        sof3.extend_from_slice(&[0xff, 0xd9]);
        assert!(jpeg::guard_jpeg(&sof3).is_none());

        // FF00 bypass hiding oversized SOF rejected
        let mut ff00 = vec![0xff, 0xd8, 0xff, 0x00];
        ff00.extend_from_slice(&jpeg_sof(0xc0, 8_000, 8_000, 3));
        ff00.resize(2 + 2 + 0xffc0, 0xff);
        ff00.extend_from_slice(&jpeg_sof(0xc0, 1, 1, 3));
        ff00.extend_from_slice(&[0xff, 0xd9]);
        assert!(jpeg::guard_jpeg(&ff00).is_none());

        // APNG (acTL) rejected
        let clean = encode_png_rgba(&make_gradient_rgba(64, 48, 255));
        let mut apng = Vec::new();
        apng.extend_from_slice(&clean[..33]);
        apng.extend_from_slice(&png_chunk(b"acTL", &[0, 0, 0, 2, 0, 0, 0, 0]));
        apng.extend_from_slice(&clean[33..]);
        assert!(transcode::transcode_cover_to_width(&apng, "image/png", 32).is_none());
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
            resolve_redirect_url("https://image-comic.pstatic.net", base, "   "),
            None
        );
    }
}
