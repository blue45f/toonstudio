#![forbid(unsafe_code)]
//! HTTP 응답 계층의 조건부 Gzip 협상(`GET >= 1024 B`, `Accept-Encoding: gzip`).

use bytes::Bytes;
use serde_json::Value;
pub use toonstudio_media_codecs::gzip_deflate::{deflate_fixed_huffman, gzip_compress};

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};

pub const MIN_GZIP_BYTES: usize = 1024;

/// `Accept-Encoding` 헤더의 `q`-가중치를 파싱해 클라이언트가 `gzip`을 수락하는지 판정한다.
pub fn accepts_gzip(req: &HttpRequest) -> bool {
    let mut gzip_q: Option<f32> = None;
    let mut star_q: Option<f32> = None;
    for (k, v) in &req.headers {
        if !k.eq_ignore_ascii_case("accept-encoding") {
            continue;
        }
        for part in v.split(',') {
            let mut segs = part.split(';');
            let coding = segs.next().unwrap_or("").trim().to_ascii_lowercase();
            if coding.is_empty() {
                continue;
            }
            let mut q = 1.0_f32;
            for param in segs {
                let trimmed = param.trim();
                if let Some(raw_q) = trimmed.strip_prefix("q=").or_else(|| trimmed.strip_prefix("Q=")) {
                    if let Ok(parsed) = raw_q.trim().parse::<f32>() {
                        if parsed.is_finite() && (0.0..=1.0).contains(&parsed) {
                            q = parsed;
                        } else {
                            q = 0.0;
                        }
                    } else {
                        q = 0.0;
                    }
                }
            }
            if coding == "gzip" || coding == "x-gzip" {
                gzip_q = Some(q);
            } else if coding == "*" {
                star_q = Some(q);
            }
        }
    }
    gzip_q.or(star_q).unwrap_or(0.0) > 0.0
}

/// 프로젝트 단건 조회(`GET`, `>= 1024 B`, `Accept-Encoding: gzip`) 조건부 Gzip JSON 응답을 생성한다.
pub fn conditional_gzip_json(req: &HttpRequest, status: u16, value: &Value) -> HttpResponse {
    let raw = serde_json::to_vec(value).unwrap_or_else(|_| b"{}".to_vec());
    let mut res = if req.method == HttpMethod::Get
        && raw.len() >= MIN_GZIP_BYTES
        && accepts_gzip(req)
    {
        let gz = gzip_compress(&raw);
        if gz.len() < raw.len() {
            let mut r = HttpResponse {
                status,
                headers: vec![
                    (
                        "Content-Type".into(),
                        "application/json; charset=utf-8".into(),
                    ),
                    ("Content-Encoding".into(), "gzip".into()),
                ],
                body: ResponseBody::Bytes(Bytes::from(gz)),
            };
            r.set_header("Vary", "Accept-Encoding");
            r
        } else {
            let mut r = HttpResponse {
                status,
                headers: vec![(
                    "Content-Type".into(),
                    "application/json; charset=utf-8".into(),
                )],
                body: ResponseBody::Bytes(Bytes::from(raw)),
            };
            r.set_header("Vary", "Accept-Encoding");
            r
        }
    } else {
        let mut r = HttpResponse {
            status,
            headers: vec![(
                "Content-Type".into(),
                "application/json; charset=utf-8".into(),
            )],
            body: ResponseBody::Bytes(Bytes::from(raw)),
        };
        r.set_header("Vary", "Accept-Encoding");
        r
    };
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}
