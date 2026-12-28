#![forbid(unsafe_code)]

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{IpAddr, TcpListener};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use bytes::Bytes;
use url::Url;

use super::format::{
    inspect_reference_image, ImageFormatError, ReferenceImageMediaType, MAX_GIF_BLOCKS,
    MAX_GIF_SUB_BLOCKS, MAX_JPEG_SEGMENTS, MAX_WEBP_CHUNKS,
};
use super::network::{
    is_public_reference_address, parse_reference_url, resolve_reference_endpoint,
    NetworkFetchError, ReferenceDnsResolver, ReferenceHttpRequester, ReferenceHttpResponse,
    SystemReferenceHttpRequester,
};
use super::{
    handle, import_validated_image, matches_path, DeliveryError, DeliveryLimiter,
    RemoteReferenceRuntime,
};
use crate::aes_gcm::VerifiedSession;
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest};
use crate::security_middleware::RequestContext;

const PNG_1X1: &[u8] = &[
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x04, 0x00, 0x00, 0x00, 0xb5, 0x1c, 0x0c,
    0x02, 0x00, 0x00, 0x00, 0x0b, 0x49, 0x44, 0x41, 0x54, 0x78, 0xda, 0x63, 0x64, 0xf8, 0x0f, 0x00,
    0x01, 0x05, 0x01, 0x02, 0x27, 0x18, 0xe3, 0x66, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82,
];

const GIF_1X1: &[u8] = &[
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00,
    0xff, 0xff, 0xff, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x4c,
    0x01, 0x00, 0x3b,
];

fn structural_jpeg(w: u16, h: u16) -> Vec<u8> {
    vec![
        0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08,
        (h >> 8) as u8, h as u8, (w >> 8) as u8, w as u8, 0x01, 0x01, 0x11, 0x00,
        0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9,
    ]
}

fn webp_chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(8 + data.len() + (data.len() % 2));
    out.extend_from_slice(kind);
    out.extend_from_slice(&(data.len() as u32).to_le_bytes());
    out.extend_from_slice(data);
    if data.len() % 2 == 1 {
        out.push(0);
    }
    out
}

fn lossless_webp_payload(w: u32, h: u32) -> [u8; 5] {
    let ew = w - 1;
    let eh = h - 1;
    [
        0x2f,
        ew as u8,
        (((ew >> 8) & 0x3f) | ((eh & 0x03) << 6)) as u8,
        (eh >> 2) as u8,
        ((eh >> 10) & 0x0f) as u8,
    ]
}

fn webp_container(chunks: &[Vec<u8>]) -> Vec<u8> {
    let mut body = b"WEBP".to_vec();
    for c in chunks {
        body.extend_from_slice(c);
    }
    let mut out = Vec::with_capacity(8 + body.len());
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(&body);
    out
}

struct MockDns(Result<Vec<IpAddr>, NetworkFetchError>);
impl ReferenceDnsResolver for MockDns {
    fn resolve(&self, _hostname: &str) -> Result<Vec<IpAddr>, NetworkFetchError> {
        self.0.clone()
    }
}

struct MockHttp {
    routes: HashMap<String, Result<ReferenceHttpResponse, NetworkFetchError>>,
    calls: Mutex<Vec<(String, IpAddr)>>,
}
impl ReferenceHttpRequester for MockHttp {
    fn get_pinned(
        &self,
        url: &Url,
        pinned_ip: IpAddr,
        _deadline: Instant,
        _max_body_bytes: usize,
        should_read_body: &mut super::network::BodyReadCheck<'_>,
    ) -> Result<ReferenceHttpResponse, NetworkFetchError> {
        self.calls
            .lock()
            .unwrap()
            .push((url.as_str().to_string(), pinned_ip));
        let res = self
            .routes
            .get(url.as_str())
            .cloned()
            .unwrap_or(Err(NetworkFetchError::RequestFailed))?;
        if !should_read_body(res.status_code, &res.headers) {
            return Ok(ReferenceHttpResponse {
                status_code: res.status_code,
                headers: res.headers,
                body: Bytes::new(),
            });
        }
        Ok(res)
    }
}

fn make_req(method: HttpMethod, target: &str, body: &[u8]) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: vec![("content-type".into(), "application/json".into())],
        body: Bytes::copy_from_slice(body),
    }
}

fn ctx_user(id: &str) -> RequestContext {
    RequestContext {
        request_id: "req-ref-test".into(),
        auth_user: Some(VerifiedSession {
            user_id: id.into(),
            session_version: 1,
            expires_at_ms: u64::MAX,
        }),
        auth_source: None,
    }
}

fn assert_sec_headers(headers: &[(String, String)]) {
    let has = |k: &str, v: &str| {
        headers
            .iter()
            .any(|(hk, hv)| hk.eq_ignore_ascii_case(k) && hv == v)
    };
    assert!(has("cache-control", "private, no-store, max-age=0"));
    assert!(has("pragma", "no-cache"));
    assert!(has("x-content-type-options", "nosniff"));
    assert!(has("referrer-policy", "no-referrer"));
}

#[test]
fn matches_path_and_blocks_private_reserved_and_mapped_ips() {
    assert!(matches_path("/api/creator/reference-images/import"));
    assert!(matches_path("/API//creator//reference-images/IMPORT"));
    assert!(!matches_path("/api/creator/reference-images"));

    for bad in [
        "0.0.0.0",
        "10.2.3.4",
        "100.64.0.1",
        "127.255.255.254",
        "169.254.169.254",
        "172.31.255.255",
        "192.0.0.1",
        "192.0.2.1",
        "192.88.99.1",
        "192.168.1.1",
        "198.18.0.1",
        "198.51.100.1",
        "203.0.113.1",
        "224.0.0.1",
        "255.255.255.255",
        "::",
        "::1",
        "::127.0.0.1",
        "::ffff:127.0.0.1",
        "::ffff:93.184.216.34",
        "64:ff9b::7f00:1",
        "2001::1",
        "2001:db8::1",
        "2002:7f00:1::",
        "3fff::1",
        "fc00::1",
        "fe80::1",
        "fec0::1",
        "ff02::1",
    ] {
        let ip: IpAddr = bad.parse().unwrap();
        assert!(!is_public_reference_address(ip), "must block {bad}");
    }
    for good in [
        "1.1.1.1",
        "8.8.8.8",
        "93.184.216.34",
        "2001:4860:4860::8888",
        "2606:4700:4700::1111",
    ] {
        let ip: IpAddr = good.parse().unwrap();
        assert!(is_public_reference_address(ip), "must allow {good}");
    }
}

#[test]
fn validates_urls_dns_answers_and_hostnames_strictly() {
    for ok in [
        "https://images.example.org/reference.png?token=signed",
        "http://cdn.example.org:80/reference.jpg",
        "https://cdn.example.org:443/reference.webp",
    ] {
        assert!(parse_reference_url(ok).is_ok(), "must accept {ok}");
    }
    let userinfo_url = ["https://", "acct", ":", "placeholder", "@images.example.org/reference.png"].concat();
    for bad in [
        "ftp://images.example.org/reference.png",
        "file:///etc/passwd",
        userinfo_url.as_str(),
        "https://images.example.org/reference.png#frag",
        "https://images.example.org:8443/reference.png",
        "http://images.example.org:8080/reference.png",
        "https://images.example.org/path with space.png",
        "https:\\images.example.org\\reference.png",
        "https://images.example.org/\u{0000}.png",
        "https://images.example.org/a#",
    ] {
        assert!(parse_reference_url(bad).is_err(), "must reject {bad}");
    }
    // Alternate decimal IPv4 normalizes to 127.0.0.1 and is blocked without DNS.
    let alt = parse_reference_url("http://2130706433/image.png").unwrap();
    let dns = MockDns(Ok(vec!["93.184.216.34".parse().unwrap()]));
    assert!(resolve_reference_endpoint(&alt, &dns).is_err());

    for host in [
        "http://localhost/a.png",
        "http://metadata.google.internal/a",
        "http://metadata.azure.internal/a",
        "http://instance-data.ec2.internal/a",
        "http://service.internal/a.png",
        "http://printer.local/a.png",
        "http://router.lan/a.png",
        "http://foo.test/a.png",
    ] {
        let u = parse_reference_url(host).unwrap();
        assert!(resolve_reference_endpoint(&u, &dns).is_err(), "must block {host}");
    }

    // Mixed public + private DNS answer rejects the entire resolution.
    let mixed = MockDns(Ok(vec![
        "93.184.216.34".parse().unwrap(),
        "10.0.0.7".parse().unwrap(),
    ]));
    let u = parse_reference_url("https://images.example.org/reference.png").unwrap();
    assert_eq!(
        resolve_reference_endpoint(&u, &mixed),
        Err(NetworkFetchError::Policy(
            super::network::NetworkPolicyError::ForbiddenAddress
        ))
    );
}

#[test]
fn handles_redirects_downgrade_headers_magic_mismatch_and_timeout() {
    let dns = MockDns(Ok(vec!["93.184.216.34".parse().unwrap()]));

    // 1) Happy path with 1 redirect + exact contract output
    let mut routes = HashMap::new();
    routes.insert(
        "https://images.example.org/start".into(),
        Ok(ReferenceHttpResponse {
            status_code: 302,
            headers: vec![("location".into(), "https://images.example.org/final.png".into())],
            body: Bytes::new(),
        }),
    );
    routes.insert(
        "https://images.example.org/final.png".into(),
        Ok(ReferenceHttpResponse {
            status_code: 200,
            headers: vec![
                ("content-type".into(), "image/png; charset=binary".into()),
                ("content-length".into(), PNG_1X1.len().to_string()),
            ],
            body: Bytes::from_static(PNG_1X1),
        }),
    );
    let http = MockHttp {
        routes,
        calls: Mutex::new(Vec::new()),
    };
    let out = import_validated_image(
        "https://images.example.org/start",
        &dns,
        &http,
        Duration::from_secs(5),
    )
    .expect("valid import");
    assert_eq!(out["version"], 1);
    assert_eq!(out["mediaType"], "image/png");
    assert_eq!(out["byteLength"], PNG_1X1.len());
    assert_eq!(out["width"], 1);
    assert_eq!(out["height"], 1);
    assert_eq!(out["decodedRgbaBytes"], 4);
    assert_eq!(out["sha256"].as_str().unwrap().len(), 64);
    assert!(out["dataUrl"]
        .as_str()
        .unwrap()
        .starts_with("data:image/png;base64,"));

    // 2) HTTPS -> HTTP downgrade => 400
    let mut down = HashMap::new();
    down.insert(
        "https://images.example.org/start".into(),
        Ok(ReferenceHttpResponse {
            status_code: 301,
            headers: vec![("location".into(), "http://images.example.org/plain.png".into())],
            body: Bytes::new(),
        }),
    );
    let err = import_validated_image(
        "https://images.example.org/start",
        &dns,
        &MockHttp { routes: down, calls: Mutex::new(Vec::new()) },
        Duration::from_secs(5),
    )
    .unwrap_err();
    assert_eq!(err.status, 400);
    assert_sec_headers(&err.headers);

    // 3) Redirect loop & >3 redirects => 502
    let mut lp = HashMap::new();
    lp.insert(
        "https://images.example.org/a".into(),
        Ok(ReferenceHttpResponse {
            status_code: 302,
            headers: vec![("location".into(), "https://images.example.org/a".into())],
            body: Bytes::new(),
        }),
    );
    assert_eq!(
        import_validated_image(
            "https://images.example.org/a",
            &dns,
            &MockHttp { routes: lp, calls: Mutex::new(Vec::new()) },
            Duration::from_secs(5),
        )
        .unwrap_err()
        .status,
        502
    );
    let mut too_many = HashMap::new();
    for i in 0..5 {
        too_many.insert(
            format!("https://images.example.org/r{i}"),
            Ok(ReferenceHttpResponse {
                status_code: 302,
                headers: vec![("location".into(), format!("https://images.example.org/r{}", i + 1))],
                body: Bytes::new(),
            }),
        );
    }
    assert_eq!(
        import_validated_image(
            "https://images.example.org/r0",
            &dns,
            &MockHttp { routes: too_many, calls: Mutex::new(Vec::new()) },
            Duration::from_secs(5),
        )
        .unwrap_err()
        .status,
        502
    );

    // 4) Magic mismatch & gzip content-encoding => 415
    let mut mismatch = HashMap::new();
    mismatch.insert(
        "https://images.example.org/m".into(),
        Ok(ReferenceHttpResponse {
            status_code: 200,
            headers: vec![("content-type".into(), "image/jpeg".into())],
            body: Bytes::from_static(PNG_1X1),
        }),
    );
    assert_eq!(
        import_validated_image(
            "https://images.example.org/m",
            &dns,
            &MockHttp { routes: mismatch, calls: Mutex::new(Vec::new()) },
            Duration::from_secs(5),
        )
        .unwrap_err()
        .status,
        415
    );
    let mut gzipped = HashMap::new();
    gzipped.insert(
        "https://images.example.org/gz".into(),
        Ok(ReferenceHttpResponse {
            status_code: 200,
            headers: vec![
                ("content-type".into(), "image/png".into()),
                ("content-encoding".into(), "gzip".into()),
            ],
            body: Bytes::from_static(PNG_1X1),
        }),
    );
    assert_eq!(
        import_validated_image(
            "https://images.example.org/gz",
            &dns,
            &MockHttp { routes: gzipped, calls: Mutex::new(Vec::new()) },
            Duration::from_secs(5),
        )
        .unwrap_err()
        .status,
        415
    );

    // 5) Duplicate headers & content-length mismatch => 502; >3MB content-length => 413
    let mut dup = HashMap::new();
    dup.insert(
        "https://images.example.org/dup".into(),
        Ok(ReferenceHttpResponse {
            status_code: 200,
            headers: vec![
                ("content-type".into(), "image/png".into()),
                ("content-type".into(), "image/png".into()),
            ],
            body: Bytes::from_static(PNG_1X1),
        }),
    );
    assert_eq!(
        import_validated_image(
            "https://images.example.org/dup",
            &dns,
            &MockHttp { routes: dup, calls: Mutex::new(Vec::new()) },
            Duration::from_secs(5),
        )
        .unwrap_err()
        .status,
        502
    );
    let mut big = HashMap::new();
    big.insert(
        "https://images.example.org/big".into(),
        Ok(ReferenceHttpResponse {
            status_code: 200,
            headers: vec![
                ("content-type".into(), "image/png".into()),
                ("content-length".into(), "3000001".into()),
            ],
            body: Bytes::new(),
        }),
    );
    assert_eq!(
        import_validated_image(
            "https://images.example.org/big",
            &dns,
            &MockHttp { routes: big, calls: Mutex::new(Vec::new()) },
            Duration::from_secs(5),
        )
        .unwrap_err()
        .status,
        413
    );

    // 6) Timeout => 504
    let mut slow = HashMap::new();
    slow.insert(
        "https://images.example.org/slow".into(),
        Err(NetworkFetchError::Timeout),
    );
    assert_eq!(
        import_validated_image(
            "https://images.example.org/slow",
            &dns,
            &MockHttp { routes: slow, calls: Mutex::new(Vec::new()) },
            Duration::from_secs(5),
        )
        .unwrap_err()
        .status,
        504
    );
}

#[test]
fn format_inspector_validates_containers_and_complexity_caps() {
    assert_eq!(
        inspect_reference_image(ReferenceImageMediaType::Png, PNG_1X1)
            .unwrap()
            .width,
        1
    );
    assert_eq!(
        inspect_reference_image(ReferenceImageMediaType::Jpeg, &structural_jpeg(2, 3))
            .unwrap()
            .decoded_rgba_bytes,
        24
    );
    let webp = webp_container(&[webp_chunk(b"VP8L", &lossless_webp_payload(4, 5))]);
    assert_eq!(
        inspect_reference_image(ReferenceImageMediaType::Webp, &webp)
            .unwrap()
            .decoded_rgba_bytes,
        80
    );
    assert_eq!(
        inspect_reference_image(ReferenceImageMediaType::Gif, GIF_1X1)
            .unwrap()
            .width,
        1
    );

    // Oversized PNG axis => DecodedImageTooLarge
    let mut oversized_png = PNG_1X1.to_vec();
    oversized_png[16..20].copy_from_slice(&20_000u32.to_be_bytes());
    assert_eq!(
        inspect_reference_image(ReferenceImageMediaType::Png, &oversized_png),
        Err(ImageFormatError::DecodedImageTooLarge)
    );

    // JPEG segment limit
    let base_jpg = structural_jpeg(1, 1);
    let mut ok_jpg = base_jpg[..2].to_vec();
    for _ in 0..(MAX_JPEG_SEGMENTS - 2) {
        ok_jpg.extend_from_slice(&[0xff, 0xe0, 0x00, 0x02]);
    }
    ok_jpg.extend_from_slice(&base_jpg[8..]);
    assert!(inspect_reference_image(ReferenceImageMediaType::Jpeg, &ok_jpg).is_ok());
    let mut bad_jpg = base_jpg[..2].to_vec();
    for _ in 0..(MAX_JPEG_SEGMENTS - 1) {
        bad_jpg.extend_from_slice(&[0xff, 0xe0, 0x00, 0x02]);
    }
    bad_jpg.extend_from_slice(&base_jpg[8..]);
    assert_eq!(
        inspect_reference_image(ReferenceImageMediaType::Jpeg, &bad_jpg),
        Err(ImageFormatError::JpegStructureTooComplex)
    );

    // WebP chunk limit
    let mut chunks = vec![webp_chunk(b"JUNK", &[]); MAX_WEBP_CHUNKS - 1];
    chunks.push(webp_chunk(b"VP8L", &lossless_webp_payload(1, 1)));
    assert!(inspect_reference_image(ReferenceImageMediaType::Webp, &webp_container(&chunks)).is_ok());
    chunks.insert(0, webp_chunk(b"JUNK", &[]));
    assert_eq!(
        inspect_reference_image(ReferenceImageMediaType::Webp, &webp_container(&chunks)),
        Err(ImageFormatError::WebpStructureTooComplex)
    );

    // GIF frame & block & sub-block limits
    let frame = &GIF_1X1[19..GIF_1X1.len() - 1];
    let mut gif_241 = GIF_1X1[..19].to_vec();
    for _ in 0..241 {
        gif_241.extend_from_slice(frame);
    }
    gif_241.push(0x3b);
    assert_eq!(
        inspect_reference_image(ReferenceImageMediaType::Gif, &gif_241),
        Err(ImageFormatError::GifAnimationTooLarge)
    );
    let mut gif_blocks = GIF_1X1[..19].to_vec();
    for _ in 0..(MAX_GIF_BLOCKS - 1) {
        gif_blocks.extend_from_slice(&[0x21, 0xfe, 0x00]);
    }
    gif_blocks.extend_from_slice(&GIF_1X1[19..]);
    assert_eq!(
        inspect_reference_image(ReferenceImageMediaType::Gif, &gif_blocks),
        Err(ImageFormatError::GifStructureTooComplex)
    );
    let mut gif_subs = GIF_1X1[..19].to_vec();
    gif_subs.extend_from_slice(&[0x21, 0xfe]);
    for _ in 0..(MAX_GIF_SUB_BLOCKS - 2) {
        gif_subs.extend_from_slice(&[0x01, 0x00]);
    }
    gif_subs.push(0x00);
    gif_subs.extend_from_slice(&GIF_1X1[19..]);
    assert_eq!(
        inspect_reference_image(ReferenceImageMediaType::Gif, &gif_subs),
        Err(ImageFormatError::GifStructureTooComplex)
    );
}

#[test]
fn enforces_auth_body_validation_rate_limit_concurrency_and_delivery_queue() {
    let runtime = RemoteReferenceRuntime::default();
    let anon = RequestContext {
        request_id: "r1".into(),
        auth_user: None,
        auth_source: None,
    };
    let Err(err_401) = handle(
        &make_req(
            HttpMethod::Post,
            "/api/creator/reference-images/import",
            br#"{"url":"https://images.example.org/a.png"}"#,
        ),
        &anon,
        &runtime,
    ) else {
        panic!("expected 401");
    };
    assert_eq!(err_401.status, 401);
    assert_sec_headers(&err_401.headers);

    // Foreign field rejected before fetch
    let Err(err_400) = handle(
        &make_req(
            HttpMethod::Post,
            "/api/creator/reference-images/import",
            br#"{"url":"https://images.example.org/a.png","cookie":"secret"}"#,
        ),
        &ctx_user("u1"),
        &runtime,
    ) else {
        panic!("expected 400");
    };
    assert_eq!(err_400.status, 400);
    assert_sec_headers(&err_400.headers);

    // Concurrency: max 2 per user, max 8 global
    let l1 = runtime.check_rate_limit_and_acquire("u1", 1_000).unwrap();
    let l2 = runtime.check_rate_limit_and_acquire("u1", 1_000).unwrap();
    assert_eq!(
        runtime.check_rate_limit_and_acquire("u1", 1_000).err().unwrap().status,
        429
    );
    drop((l1, l2));
    let mut global_leases = Vec::new();
    for i in 0..8 {
        global_leases.push(
            runtime
                .check_rate_limit_and_acquire(&format!("g{i}"), 1_000)
                .unwrap(),
        );
    }
    assert_eq!(
        runtime
            .check_rate_limit_and_acquire("g-overflow", 1_000)
            .err()
            .unwrap()
            .status,
        429
    );
    drop(global_leases);

    // Rate limit: 20 per 60s window per user
    for _ in 0..20 {
        let _lease = runtime.check_rate_limit_and_acquire("rate-u", 5_000).unwrap();
    }
    let limited = runtime.check_rate_limit_and_acquire("rate-u", 5_000).err().unwrap();
    assert_eq!(limited.status, 429);
    assert_eq!(
        limited.body["code"],
        "creator_remote_reference_rate_limited"
    );
    // Resets after 60s
    assert!(runtime.check_rate_limit_and_acquire("rate-u", 65_001).is_ok());

    // Delivery queue full and wait timeout
    let dl = DeliveryLimiter::new(1, 0, Duration::from_millis(20));
    let held = dl.acquire().unwrap();
    assert!(matches!(dl.acquire(), Err(DeliveryError::Busy)));
    drop(held);
    let dl2 = Arc::new(DeliveryLimiter::new(1, 1, Duration::from_millis(25)));
    let held2 = dl2.acquire().unwrap();
    assert!(matches!(dl2.acquire(), Err(DeliveryError::WaitTimeout)));
    assert_eq!(dl2.counts(), (1, 0));
    drop(held2);
    assert_eq!(dl2.counts(), (0, 0));
}

#[test]
fn pinned_requester_connects_to_pinned_ip_and_preserves_host_header() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let addr = listener.local_addr().unwrap();
    let srv = thread::spawn(move || {
        let (mut sock, _) = listener.accept().unwrap();
        let mut buf = [0u8; 1024];
        let n = sock.read(&mut buf).unwrap();
        let req = String::from_utf8_lossy(&buf[..n]).into_owned();
        assert!(req.contains(&format!("Host: does-not-resolve.invalid:{}\r\n", addr.port())));
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            PNG_1X1.len()
        );
        let _ = sock.write_all(resp.as_bytes());
        let _ = sock.write_all(PNG_1X1);
        let _ = sock.flush();
    });
    let requester = SystemReferenceHttpRequester::default();
    let url = Url::parse(&format!("http://does-not-resolve.invalid:{}/ref.png", addr.port())).unwrap();
    let res = requester
        .get_pinned(
            &url,
            "127.0.0.1".parse().unwrap(),
            Instant::now() + Duration::from_secs(2),
            1024,
            &mut |_, _| true,
        )
        .expect("pinned fetch");
    assert_eq!(res.status_code, 200);
    assert_eq!(res.body.as_ref(), PNG_1X1);
    let _ = srv.join();
}
