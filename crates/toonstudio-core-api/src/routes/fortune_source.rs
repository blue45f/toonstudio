//! 단독 Rust 컷오버 별자리 운세 원천 라우트 (`POST /api/fortune/source/zodiac`).
//!
//! 혼합 Strangler 모드에서는 NestJS 요청 한도와 예산을 분할하지 않도록 프록시를 유지하고,
//! `LEGACY_API_UPSTREAM_URL`이 비어 있는 단독 Rust 컷오버 모드에서 활성화한다.

#![forbid(unsafe_code)]

use crate::crypto::unix_timestamp_ms;
use crate::fortune_zodiac::local_response;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};

const ZODIAC_PATH: &str = "/api/fortune/source/zodiac";
const ZODIAC_TRAILING_SLASH_PATH: &str = "/api/fortune/source/zodiac/";

pub fn handle(req: &HttpRequest) -> Option<HttpResponse> {
    if req.method != HttpMethod::Post
        || !matches!(
            req.normalized_lower_path.as_str(),
            ZODIAC_PATH | ZODIAC_TRAILING_SLASH_PATH
        )
    {
        return None;
    }
    Some(local_response(&req.body, unix_timestamp_ms()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::http_types::parse_request_target;
    use bytes::Bytes;

    fn req(method: HttpMethod, target: &str, body: &'static [u8]) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method,
            raw_target: target.to_string(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: Vec::new(),
            body: Bytes::from_static(body),
        }
    }

    #[test]
    fn matches_only_post_zodiac_source_paths() {
        assert_eq!(
            handle(&req(HttpMethod::Post, ZODIAC_PATH, br#"{"sign":"aries"}"#))
                .expect("zodiac post")
                .status,
            201
        );
        assert_eq!(
            handle(&req(HttpMethod::Post, ZODIAC_TRAILING_SLASH_PATH, b"{}"))
                .expect("trailing slash")
                .status,
            400
        );
        assert!(handle(&req(HttpMethod::Get, ZODIAC_PATH, b"")).is_none());
        assert!(handle(&req(HttpMethod::Post, "/api/fortune/source/other", b"{}")).is_none());
    }
}
