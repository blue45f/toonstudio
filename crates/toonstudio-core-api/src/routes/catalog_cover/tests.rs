#![forbid(unsafe_code)]
//! `catalog_cover` 프록시·SSRF·헤더·리다이렉트 단위 테스트.

use super::*;
use crate::http_types::HttpMethod;
use crate::outbound_http::OutboundResponse;
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Mutex,
};

pub(super) struct MockCoverClient {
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

    pub(super) fn with_payload(ct: &str, body: Vec<u8>) -> Self {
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

pub(super) fn make_req(method: HttpMethod, target: &str) -> HttpRequest {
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
