//! Standalone Rust cutover handler for the public developer manifest read.
//!
//! Active in `route_request` when `LEGACY_API_UPSTREAM_URL` is unset (standalone Rust cutover
//! with live `SharedRateLimiter`), while mixed Strangler mode keeps Nest fallback so a client's
//! read rate-limit budget is never split across runtimes.

use crate::http_types::{HttpRequest, HttpResponse};
use bytes::Bytes;

const PATH: &str = "/api/integrations/developer-manifest";
const TRAILING_SLASH_PATH: &str = "/api/integrations/developer-manifest/";
const CACHE_CONTROL: &str = "public, max-age=300, s-maxage=300";
const CONTENT_TYPE: &str = "application/json; charset=utf-8";
// Captured from the actual Nest HTTP contract. The Nest HTTP parity suite
// compares these fixtures to the live handler, including byte order and ETag.
const BODY: &[u8] = include_bytes!("fixtures/integrations-developer-manifest.json");
const ETAG: &str = include_str!("fixtures/integrations-developer-manifest.etag");

pub fn handle(req: &HttpRequest) -> Option<HttpResponse> {
    if !req.method.is_read_only()
        || !matches!(
            req.normalized_lower_path.as_str(),
            PATH | TRAILING_SLASH_PATH
        )
    {
        return None;
    }
    let no_cache = req
        .headers
        .iter()
        .filter(|(name, _)| name == "cache-control")
        .flat_map(|(_, value)| value.split(','))
        .any(|token| token.trim() == "no-cache");
    let fresh = !no_cache
        && (req.single_header("if-none-match") == Some("*")
            || req
                .headers
                .iter()
                .filter(|(name, _)| name == "if-none-match")
                .flat_map(|(_, value)| value.split(','))
                .map(str::trim)
                .any(|token| token.strip_prefix("W/").unwrap_or(token) == &ETAG[2..]));
    let mut response = if fresh {
        HttpResponse::empty(304)
    } else {
        // The common HTTP writer suppresses the HEAD body while preserving length.
        HttpResponse::text(200, CONTENT_TYPE, Bytes::from_static(BODY))
    };
    response.set_header("Cache-Control", CACHE_CONTROL);
    response.set_header("ETag", ETAG);
    Some(response)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::{HttpMethod, ResponseBody};

    fn request(method: HttpMethod, path: &str, headers: &[(&str, &str)]) -> HttpRequest {
        HttpRequest {
            method,
            raw_target: path.to_owned(),
            path: path.to_owned(),
            normalized_lower_path: path.to_ascii_lowercase(),
            raw_query: String::new(),
            query: Default::default(),
            headers: headers
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
            body: Bytes::new(),
        }
    }

    fn header<'a>(response: &'a HttpResponse, name: &str) -> Option<&'a str> {
        response
            .headers
            .iter()
            .find_map(|(key, value)| key.eq_ignore_ascii_case(name).then_some(value.as_ref()))
    }

    #[test]
    fn public_manifest_preserves_the_nest_wire_representation() {
        for method in [HttpMethod::Get, HttpMethod::Head] {
            for path in [
                PATH,
                TRAILING_SLASH_PATH,
                "/api/Integrations/Developer-Manifest",
            ] {
                let res = handle(&request(method.clone(), path, &[])).unwrap();
                assert_eq!(res.status, 200);
                assert_eq!(header(&res, "cache-control"), Some(CACHE_CONTROL));
                assert_eq!(header(&res, "content-type"), Some(CONTENT_TYPE));
                assert_eq!(header(&res, "etag"), Some(ETAG));
                assert!(matches!(res.body, ResponseBody::Bytes(body) if body.as_ref() == BODY));
            }
        }
    }

    #[test]
    fn bare_conditional_and_reload_requests_follow_nest_freshness() {
        for (headers, status) in [
            (vec![("if-none-match", ETAG)], 304),
            (vec![("if-none-match", &ETAG[2..])], 304),
            (vec![("if-none-match", "*")], 304),
            (
                vec![
                    ("if-none-match", ETAG),
                    ("cache-control", "max-age=0, no-cache"),
                ],
                200,
            ),
            (
                vec![
                    ("if-none-match", ETAG),
                    ("if-modified-since", "Wed, 21 Oct 2015 07:28:00 GMT"),
                ],
                304,
            ),
            (
                vec![("if-modified-since", "Wed, 21 Oct 2015 07:28:00 GMT")],
                200,
            ),
            (vec![("if-none-match", "\"stale\"")], 200),
        ] {
            let res = handle(&request(HttpMethod::Get, PATH, &headers)).unwrap();
            assert_eq!(res.status, status);
            assert_eq!(header(&res, "etag"), Some(ETAG));
            if status == 304 {
                assert!(header(&res, "content-type").is_none());
                assert!(matches!(res.body, ResponseBody::Bytes(body) if body.is_empty()));
            }
        }
    }

    #[test]
    fn unrelated_reads_and_writes_never_match() {
        for path in [
            "/api/integrations/catalog",
            "/api/integrations/recipes",
            "/api/integrations/runtime",
            "/api/integrations/developer-manifest/other",
        ] {
            assert!(handle(&request(HttpMethod::Get, path, &[])).is_none());
        }
        assert!(handle(&request(HttpMethod::Post, PATH, &[])).is_none());
    }
}
