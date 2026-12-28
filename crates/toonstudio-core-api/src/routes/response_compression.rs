#![forbid(unsafe_code)]
//! HTTP 응답 조건부 Gzip 압축 고속 경로 (`< 1024 B` 및 비압축 바이너리 미디어 즉시 건너뜀).

use bytes::Bytes;
use std::borrow::Cow;

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::routes::production_collaboration::gzip_response::{
    accepts_gzip, gzip_compress, MIN_GZIP_BYTES,
};

#[inline]
fn starts_with_ignore_ascii_case(s: &str, prefix: &str) -> bool {
    s.len() >= prefix.len() && s.as_bytes()[..prefix.len()].eq_ignore_ascii_case(prefix.as_bytes())
}

#[inline]
fn has_structured_suffix(media: &str, suffix: &str) -> bool {
    let Some((kind, subtype)) = media.split_once('/') else {
        return false;
    };
    !kind.is_empty()
        && subtype.len() > suffix.len()
        && subtype.as_bytes()[subtype.len() - suffix.len()..]
            .eq_ignore_ascii_case(suffix.as_bytes())
}

#[inline]
fn is_non_compressible_media(media: &str) -> bool {
    starts_with_ignore_ascii_case(media, "image/")
        || starts_with_ignore_ascii_case(media, "audio/")
        || starts_with_ignore_ascii_case(media, "video/")
        || media.eq_ignore_ascii_case("application/wasm")
        || media.eq_ignore_ascii_case("application/octet-stream")
        || media.eq_ignore_ascii_case("application/zip")
}

fn is_compressible_content_type(raw_ct: &str) -> bool {
    let media = raw_ct.split(';').next().unwrap_or("").trim();
    if media.eq_ignore_ascii_case("image/svg+xml") {
        return true;
    }
    if is_non_compressible_media(media) {
        return false;
    }
    if media.eq_ignore_ascii_case("application/json")
        || media.eq_ignore_ascii_case("application/javascript")
        || media.eq_ignore_ascii_case("application/xml")
        || has_structured_suffix(media, "+json")
        || has_structured_suffix(media, "+xml")
    {
        return true;
    }
    media.len() > 5
        && starts_with_ignore_ascii_case(media, "text/")
        && !media.eq_ignore_ascii_case("text/event-stream")
}

fn append_vary_accept_encoding(res: &mut HttpResponse) {
    if let Some((_, existing)) = res
        .headers
        .iter_mut()
        .find(|(k, _)| k.eq_ignore_ascii_case("vary"))
    {
        if existing
            .split(',')
            .any(|p| p.trim().eq_ignore_ascii_case("accept-encoding"))
        {
            return;
        }
        if existing.trim().is_empty() {
            *existing = Cow::Borrowed("Accept-Encoding");
        } else {
            existing.to_mut().push_str(", Accept-Encoding");
        }
    } else {
        res.set_static_header("Vary", "Accept-Encoding");
    }
}

fn weaken_strong_etag(res: &mut HttpResponse) {
    if let Some((_, val)) = res
        .headers
        .iter_mut()
        .find(|(k, _)| k.eq_ignore_ascii_case("etag"))
    {
        let trimmed = val.trim();
        if trimmed.starts_with('"') {
            let mut weak = String::with_capacity(trimmed.len() + 2);
            weak.push_str("W/");
            weak.push_str(trimmed);
            *val = Cow::Owned(weak);
        }
    }
}

/// `HEAD`도 RFC 9110 `Content-Length`/`Content-Encoding`/`Vary`/`ETag` 일치를 위해 `GET`과 동일하게 압축하고,
/// 실제 본문 바이트는 `http_server_write` 단계에서 제거한다.
pub(super) fn maybe_gzip_response(req: &HttpRequest, res: &mut HttpResponse) {
    if !matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        || res.status == 204
        || res.status == 304
        || (100..200).contains(&res.status)
    {
        return;
    }
    let raw_len = match res.body {
        ResponseBody::Bytes(ref body) => body.len(),
        _ => return,
    };
    if raw_len < MIN_GZIP_BYTES {
        return;
    }
    let mut content_type: Option<&str> = None;
    for (k, v) in &res.headers {
        if k.eq_ignore_ascii_case("content-encoding") {
            return;
        }
        if content_type.is_none() && k.eq_ignore_ascii_case("content-type") {
            content_type = Some(v.as_ref());
        }
    }
    let Some(raw_ct) = content_type else {
        return;
    };
    if !is_compressible_content_type(raw_ct) {
        return;
    }
    append_vary_accept_encoding(res);
    if !accepts_gzip(req) {
        return;
    }
    let gz = match res.body {
        ResponseBody::Bytes(ref body) => gzip_compress(body),
        _ => return,
    };
    if gz.len() < raw_len {
        res.body = ResponseBody::Bytes(Bytes::from(gz));
        res.set_static_header("Content-Encoding", "gzip");
        weaken_strong_etag(res);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gzip_inflate::inflate_gzip;
    use std::collections::HashMap;

    fn make_req(method: HttpMethod, headers: Vec<(String, String)>) -> HttpRequest {
        HttpRequest {
            method,
            raw_target: "/api/test".into(),
            path: "/api/test".into(),
            normalized_lower_path: "/api/test".into(),
            raw_query: String::new(),
            query: HashMap::new(),
            headers,
            body: Bytes::new(),
        }
    }

    #[test]
    fn maybe_gzip_response_compresses_large_get_json_and_preserves_head_and_encoded() {
        let big = serde_json::to_vec(&serde_json::json!({
            "items": (0..60).map(|i| format!("웹툰 데이터 압축 테스트 항목 번호 {i}")).collect::<Vec<_>>()
        }))
        .unwrap();

        let mut res = HttpResponse::text(200, "application/json; charset=utf-8", big.clone());
        res.set_header("ETag", "\"strong-123\"");
        maybe_gzip_response(
            &make_req(
                HttpMethod::Get,
                vec![("accept-encoding".into(), "gzip".into())],
            ),
            &mut res,
        );
        assert!(res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"));
        assert!(res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("etag") && v == "W/\"strong-123\""));
        assert!(res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("vary") && v.contains("Accept-Encoding")));
        let ResponseBody::Bytes(ref gz) = res.body else {
            panic!("expected bytes body");
        };
        assert!(gz.len() < big.len());
        assert_eq!(inflate_gzip(gz).unwrap(), big);

        // HEAD도 GET과 동일한 압축/Vary/약한 ETag 메타데이터를 유지(본문은 HTTP 직렬화 시 제거)
        let mut head_res = HttpResponse::text(200, "application/json; charset=utf-8", big.clone());
        head_res.set_header("ETag", "\"strong-123\"");
        maybe_gzip_response(
            &make_req(
                HttpMethod::Head,
                vec![("accept-encoding".into(), "gzip".into())],
            ),
            &mut head_res,
        );
        assert!(head_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"));
        assert!(head_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("vary") && v.contains("Accept-Encoding")));
        assert!(head_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("etag") && v == "W/\"strong-123\""));
        let ResponseBody::Bytes(ref head_gz) = head_res.body else {
            panic!("expected bytes body for head");
        };
        assert_eq!(head_gz.len(), gz.len());
    }

    #[test]
    fn maybe_gzip_response_respects_min_threshold_and_structured_content_types() {
        let gzip_req = make_req(
            HttpMethod::Get,
            vec![("accept-encoding".into(), "gzip".into())],
        );

        let below_min = vec![b'a'; MIN_GZIP_BYTES - 1];
        let mut below_res = HttpResponse::text(200, "text/plain; charset=utf-8", below_min);
        maybe_gzip_response(&gzip_req, &mut below_res);
        assert!(!below_res
            .headers
            .iter()
            .any(|(k, _)| k.eq_ignore_ascii_case("content-encoding")));

        let at_min = vec![b'a'; MIN_GZIP_BYTES];
        let mut at_res = HttpResponse::text(200, "text/plain; charset=utf-8", at_min.clone());
        maybe_gzip_response(&gzip_req, &mut at_res);
        assert!(at_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"));
        let ResponseBody::Bytes(ref at_gz) = at_res.body else {
            panic!("expected bytes body");
        };
        assert_eq!(inflate_gzip(at_gz).unwrap(), at_min);

        let compressible_body = "console.log('toonstudio-compression-check');".repeat(48).into_bytes();
        for ct in [
            "application/javascript",
            "application/javascript; charset=utf-8",
            "application/xml",
            "application/problem+json",
            "application/ld+json; charset=utf-8",
            "APPLICATION/VND.API+JSON",
            "application/rss+xml",
            "application/xhtml+xml; charset=utf-8",
        ] {
            let mut res = HttpResponse::text(200, ct, compressible_body.clone());
            maybe_gzip_response(&gzip_req, &mut res);
            assert!(
                res.headers
                    .iter()
                    .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"),
                "must gzip {ct}"
            );
            let ResponseBody::Bytes(ref gz) = res.body else {
                panic!("expected bytes body");
            };
            assert_eq!(inflate_gzip(gz).unwrap(), compressible_body);
        }

        for skipped_ct in ["application/+json", "application/+xml", "+json", "text/event-stream"] {
            let mut res = HttpResponse::text(200, skipped_ct, compressible_body.clone());
            maybe_gzip_response(&gzip_req, &mut res);
            assert!(
                !res.headers
                    .iter()
                    .any(|(k, _)| k.eq_ignore_ascii_case("content-encoding")),
                "must skip gzip for {skipped_ct}"
            );
        }
    }

    #[test]
    fn maybe_gzip_response_skips_small_bodies_and_binary_content_types_immediately() {
        let gzip_req = make_req(
            HttpMethod::Get,
            vec![("accept-encoding".into(), "gzip".into())],
        );

        let small = vec![b'a'; 511];
        let mut small_res = HttpResponse::text(200, "application/json; charset=utf-8", small);
        maybe_gzip_response(&gzip_req, &mut small_res);
        assert!(!small_res
            .headers
            .iter()
            .any(|(k, _)| k.eq_ignore_ascii_case("content-encoding")));
        assert!(!small_res
            .headers
            .iter()
            .any(|(k, _)| k.eq_ignore_ascii_case("vary")));

        let large = vec![b'x'; 4096];
        for ct in [
            "image/png",
            "image/webp",
            "audio/mpeg",
            "video/mp4",
            "application/wasm",
            "application/octet-stream",
            "application/zip",
            "IMAGE/JPEG; charset=binary",
            "text/event-stream",
            "text/",
            "text/; charset=utf-8",
        ] {
            let mut bin_res = HttpResponse::text(200, ct, large.clone());
            maybe_gzip_response(&gzip_req, &mut bin_res);
            assert!(
                !bin_res
                    .headers
                    .iter()
                    .any(|(k, _)| k.eq_ignore_ascii_case("content-encoding")),
                "must skip gzip for {ct}"
            );
            assert!(
                !bin_res
                    .headers
                    .iter()
                    .any(|(k, _)| k.eq_ignore_ascii_case("vary")),
                "must not add Vary for skipped {ct}"
            );
        }

        // image/svg+xml은 텍스트 XML이므로 압축 대상이어야 한다.
        let svg_body = format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\">{}</svg>",
            "<path d=\"M0 0 L100 100\"/>".repeat(64)
        )
        .into_bytes();
        for svg_ct in ["image/svg+xml", "IMAGE/SVG+XML; charset=utf-8"] {
            let mut svg_res = HttpResponse::text(200, svg_ct, svg_body.clone());
            maybe_gzip_response(&gzip_req, &mut svg_res);
            assert!(
                svg_res
                    .headers
                    .iter()
                    .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"),
                "must gzip {svg_ct}"
            );
            assert!(svg_res
                .headers
                .iter()
                .any(|(k, v)| k.eq_ignore_ascii_case("vary") && v.contains("Accept-Encoding")));
            let ResponseBody::Bytes(ref gz) = svg_res.body else {
                panic!("expected bytes body");
            };
            assert!(gz.len() < svg_body.len());
            assert_eq!(inflate_gzip(gz).unwrap(), svg_body);
        }

        let mut text_res = HttpResponse::text(200, "text/plain; charset=utf-8", large);
        maybe_gzip_response(&gzip_req, &mut text_res);
        assert!(text_res
            .headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "gzip"));
    }
}
