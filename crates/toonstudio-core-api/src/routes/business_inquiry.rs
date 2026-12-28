//! `business-inquiry` 모듈 핸들러 (`/api/business/inquiries`, `/api/admin/business-inquiries*`).

use serde_json::{json, Value};

use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::business_inquiry as pg_inquiry;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_domain_types::NewBusinessInquiryInput;
use crate::storage_types::StorageError;

const CONSENT_VERSION: &str = "business-inquiry-2026-09-18";
const ANON_RATE_LIMIT_MAX: usize = 10;
const ANON_RATE_LIMIT_WINDOW_MS: u64 = 3_600_000;
const ANON_RATE_LIMIT_MAX_BUCKETS: usize = 10_000;

#[derive(Default)]
pub(in crate::routes) struct AnonRateLimiter(
    std::sync::Mutex<std::collections::HashMap<String, Vec<u64>>>,
);

impl AnonRateLimiter {
    pub(crate) fn check(&self, key: &str, limit: usize, window_ms: u64, now_ms: u64) -> bool {
        let Ok(mut map) = self.0.lock() else {
            return false;
        };
        let cutoff = now_ms.saturating_sub(window_ms);
        if let Some(timestamps) = map.get_mut(key) {
            let active = timestamps.iter().filter(|&&t| t > cutoff).count();
            if active >= limit {
                return false;
            }
            timestamps.retain(|&t| t > cutoff);
            timestamps.push(now_ms);
            return true;
        }
        if limit == 0 {
            return false;
        }
        if map.len() >= ANON_RATE_LIMIT_MAX_BUCKETS {
            map.retain(|_, ts| ts.iter().any(|&t| t > cutoff));
            if map.len() >= ANON_RATE_LIMIT_MAX_BUCKETS {
                return false;
            }
        }
        map.insert(key.to_string(), vec![now_ms]);
        true
    }
}

pub fn matches_path(path: &str) -> bool {
    path == "/api/business/inquiries"
        || path == "/api/admin/business-inquiries"
        || extract_status_inquiry_id(path, path).is_some()
}

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    let limiter = AnonRateLimiter::default();
    dispatch(req, ctx, storage, None, "unknown", &limiter)
}

pub fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    client_ip: &str,
) -> Result<Option<HttpResponse>, ApiError> {
    if state.config.is_pg17_domain_enabled("business-inquiry") && state.pg_rw.is_none() {
        let matched = matches!(
            (&req.method, req.normalized_lower_path.as_str()),
            (HttpMethod::Post, "/api/business/inquiries")
                | (HttpMethod::Get | HttpMethod::Head, "/api/admin/business-inquiries")
        ) || (req.method == HttpMethod::Post
            && extract_status_inquiry_id(req.normalized_lower_path.as_str(), &req.path).is_some());
        if matched {
            return Err(database_unavailable_503("business-inquiry"));
        }
        return Ok(None);
    }
    let pg_rw = state
        .uses_pg17_direct("business-inquiry")
        .then_some(state.pg_rw.as_deref())
        .flatten();
    dispatch(
        req,
        ctx,
        state.storage.as_ref(),
        pg_rw,
        client_ip,
        &state.business_inquiry_limits,
    )
}

fn dispatch(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    pg_rw: Option<&PgRwPool>,
    client_ip: &str,
    limiter: &AnonRateLimiter,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.normalized_lower_path.as_str()) {
        (HttpMethod::Post, "/api/business/inquiries") => {
            create_inquiry(req, storage, pg_rw, client_ip, limiter).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/admin/business-inquiries") => {
            list_inquiries(req, ctx, storage, pg_rw).map(Some)
        }
        (HttpMethod::Post, p) if p.starts_with("/api/admin/business-inquiries/") => {
            let Some(orig_id) = extract_status_inquiry_id(p, &req.path) else {
                return Ok(None);
            };
            set_inquiry_status(req, ctx, storage, pg_rw, orig_id).map(Some)
        }
        _ => Ok(None),
    }
}

fn extract_status_inquiry_id<'a>(lower_path: &str, orig_path: &'a str) -> Option<&'a str> {
    const PREFIX: &str = "/api/admin/business-inquiries/";
    const SUFFIX: &str = "/status";
    let rest = lower_path.strip_prefix(PREFIX)?;
    let id = rest.strip_suffix(SUFFIX)?;
    if id.is_empty() || id.contains('/') {
        return None;
    }
    let end_idx = orig_path.len().saturating_sub(SUFFIX.len());
    Some(orig_path.get(PREFIX.len()..end_idx).unwrap_or(orig_path))
}

fn no_store(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

fn anon_client_key(req: &HttpRequest, client_ip: &str) -> String {
    let ip = client_ip.trim();
    let ip = if ip.is_empty() { "unknown" } else { ip };
    let ua = req.single_header("user-agent").unwrap_or("");
    format!("biz_inq:{}", sha256_hex(format!("{ip}\n{ua}").as_bytes()))
}

enum CreateParseResult {
    SpamHoneypot,
    Valid(Box<NewBusinessInquiryInput>),
}

fn parse_create_inquiry(body_bytes: &[u8]) -> Result<CreateParseResult, ApiError> {
    let body: Value = serde_json::from_slice(body_bytes)
        .map_err(|_| ApiError::bad_request("문의 내용을 확인해 주세요."))?;
    let Some(obj) = body.as_object() else {
        return Err(ApiError::bad_request("문의 내용을 확인해 주세요."));
    };
    if let Some(Value::String(honeypot)) = obj.get("faxNumber") {
        if !honeypot.trim().is_empty() {
            return Ok(CreateParseResult::SpamHoneypot);
        }
    }
    let Some(inq_type) = obj
        .get("type")
        .and_then(Value::as_str)
        .filter(|t| pg_inquiry::is_valid_inquiry_type(t))
    else {
        return Err(ApiError::bad_request("문의 유형을 선택해 주세요."));
    };
    let org = clean_line(obj.get("organization"), 120);
    let contact_name = clean_line(obj.get("contactName"), 80);
    let email = clean_line(obj.get("email"), 254).to_ascii_lowercase();
    let website = clean_line(obj.get("website"), 300);
    let message = clean_message(obj.get("message"));
    let source_path = safe_business_source_path(obj.get("sourcePath"));
    if contact_name.chars().count() < 2 {
        return Err(ApiError::bad_request(
            "담당자 이름을 2자 이상 입력해 주세요.",
        ));
    }
    if !is_valid_email(&email) {
        return Err(ApiError::bad_request(
            "회신받을 이메일 주소를 확인해 주세요.",
        ));
    }
    if !website.is_empty() && !is_valid_http_url(&website) {
        return Err(ApiError::bad_request(
            "웹사이트 주소는 http 또는 https 주소로 입력해 주세요.",
        ));
    }
    let msg_len = message.chars().count();
    if msg_len < 10 {
        return Err(ApiError::bad_request(
            "문의 내용을 10자 이상 입력해 주세요.",
        ));
    }
    if msg_len > 5000 {
        return Err(ApiError::bad_request(
            "문의 내용은 5000자 이하로 입력해 주세요.",
        ));
    }
    if obj.get("consentAccepted") != Some(&Value::Bool(true)) {
        return Err(ApiError::bad_request(
            "문의 처리를 위한 개인정보 수집·이용에 동의해 주세요.",
        ));
    }
    let norm_msg = message.split_whitespace().collect::<Vec<_>>().join(" ");
    let fp = sha256_hex(format!("{inq_type}\n{email}\n{norm_msg}").as_bytes());
    Ok(CreateParseResult::Valid(Box::new(NewBusinessInquiryInput {
        inquiry_type: inq_type.to_string(),
        organization: org,
        contact_name,
        email,
        website,
        message,
        source_path,
        consent_version: CONSENT_VERSION.to_string(),
        fingerprint: fp,
    })))
}

fn create_inquiry(
    req: &HttpRequest,
    storage: &dyn CoreStorage,
    pg_rw: Option<&PgRwPool>,
    client_ip: &str,
    limiter: &AnonRateLimiter,
) -> Result<HttpResponse, ApiError> {
    let now_ms = unix_timestamp_ms();
    if !limiter.check(
        &anon_client_key(req, client_ip),
        ANON_RATE_LIMIT_MAX,
        ANON_RATE_LIMIT_WINDOW_MS,
        now_ms,
    ) {
        return Err(ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요." }),
        ));
    }
    let input = match parse_create_inquiry(&req.body)? {
        CreateParseResult::SpamHoneypot => {
            return Ok(no_store(201, &json!({ "received": true })));
        }
        CreateParseResult::Valid(v) => *v,
    };
    if let Some(pool) = pg_rw {
        pg_inquiry::insert_business_inquiry(pool, input).map_err(map_pg_rw_error)?;
        return Ok(no_store(201, &json!({ "received": true })));
    }
    let now_iso = crate::crypto::format_iso8601_utc(now_ms);
    storage
        .create_business_inquiry(input, now_ms, &now_iso)
        .map_err(|e| match e {
            StorageError::Conflict {
                code,
                message,
                details,
            } if code == "RATE_LIMITED" => ApiError::new(
                429,
                json!({ "statusCode": 429, "error": "Too Many Requests", "code": code, "message": message, "details": details }),
            ),
            StorageError::BadRequest(m) => ApiError::bad_request(&m),
            other => ApiError::new(500, json!({ "error": other.to_string() })),
        })?;
    Ok(no_store(201, &json!({ "received": true })))
}

fn list_inquiries(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    pg_rw: Option<&PgRwPool>,
) -> Result<HttpResponse, ApiError> {
    let actor = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::forbidden("운영자 권한이 필요해요."))?;
    let status = req.query_first("status").filter(|s| !s.is_empty());
    if let Some(st) = status {
        if !pg_inquiry::is_valid_inquiry_status(st) {
            return Err(ApiError::bad_request("문의 상태 필터를 확인해 주세요."));
        }
    }
    let limit = parse_list_limit(req.query_first("limit"));
    let res = if let Some(pool) = pg_rw {
        pg_inquiry::list_business_inquiries(pool, actor, status, limit).map_err(map_pg_rw_error)?
    } else {
        storage
            .list_business_inquiries_admin(actor, status, limit)
            .map_err(map_storage_error)?
    };
    Ok(no_store(200, &res))
}

fn set_inquiry_status(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    pg_rw: Option<&PgRwPool>,
    inquiry_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::forbidden("운영자 권한이 필요해요."))?;
    let body: Value = serde_json::from_slice(&req.body).unwrap_or(Value::Null);
    let status = body.get("status").and_then(Value::as_str).unwrap_or("");
    if !pg_inquiry::is_valid_inquiry_status(status) {
        return Err(ApiError::bad_request("변경할 문의 상태를 확인해 주세요."));
    }
    let trimmed_id = inquiry_id.trim();
    if trimmed_id.is_empty() || trimmed_id.chars().count() > 100 {
        return Err(ApiError::bad_request("문의 ID를 확인해 주세요."));
    }
    let updated = if let Some(pool) = pg_rw {
        pg_inquiry::update_business_inquiry_status(pool, actor, trimmed_id, status)
            .map_err(map_pg_rw_error)?
    } else {
        let now_iso = crate::crypto::format_iso8601_utc(unix_timestamp_ms());
        storage
            .set_business_inquiry_status(actor, trimmed_id, status, &now_iso)
            .map_err(map_storage_error)?
    };
    Ok(no_store(201, &updated))
}

fn map_storage_error(err: StorageError) -> ApiError {
    match err {
        StorageError::Forbidden(m) => ApiError::forbidden(&m),
        StorageError::NotFound(m) => ApiError::not_found(&m),
        StorageError::BadRequest(m) => ApiError::bad_request(&m),
        other => ApiError::new(500, json!({ "error": other.to_string() })),
    }
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(code.as_deref().unwrap_or("CONFLICT"), &message, details),
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "code": "RATE_LIMITED",
                "message": m,
            }),
        ),
        PgRwError::Unavailable(msg) => {
            log_pg_rw_error("unavailable", &msg);
            database_unavailable_503("business-inquiry")
        }
        PgRwError::InvalidConfig(msg) => {
            log_pg_rw_error("invalid_config", &msg);
            database_unavailable_503("business-inquiry")
        }
    }
}

fn log_pg_rw_error(kind: &str, msg: &str) {
    let redacted = crate::pg_tls::redact_pg_error_text(msg, "");
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_business_inquiry_error",
            "kind": kind,
            "message": redacted,
        })
    );
}

fn clean_line(val: Option<&Value>, max_chars: usize) -> String {
    let Some(s) = val.and_then(Value::as_str) else {
        return String::new();
    };
    s.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max_chars)
        .collect()
}

fn clean_message(val: Option<&Value>) -> String {
    let Some(s) = val.and_then(Value::as_str) else {
        return String::new();
    };
    let unified = s.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = unified.trim();
    let mut out = String::with_capacity(trimmed.len());
    let mut newline_run = 0_u8;
    for ch in trimmed.chars() {
        if ch == '\n' {
            newline_run += 1;
            if newline_run <= 2 {
                out.push('\n');
            }
        } else {
            newline_run = 0;
            out.push(ch);
        }
    }
    out
}

fn safe_business_source_path(val: Option<&Value>) -> String {
    let Some(s) = val.and_then(Value::as_str) else {
        return String::new();
    };
    if s.chars().count() > 500 || !s.starts_with('/') || s.starts_with("//") || s.contains('\\') {
        return String::new();
    }
    let path = s.split(['?', '#']).next().unwrap_or("");
    if matches!(path, "/business" | "/business/" | "/contact" | "/contact/") {
        path.to_string()
    } else {
        String::new()
    }
}

fn is_valid_email(email: &str) -> bool {
    if email.is_empty() || email.contains(char::is_whitespace) {
        return false;
    }
    let Some((local, dom)) = email.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !dom.contains('@')
        && dom.contains('.')
        && !dom.starts_with('.')
        && !dom.ends_with('.')
}

fn is_valid_http_url(raw: &str) -> bool {
    if raw.chars().any(char::is_whitespace) {
        return false;
    }
    url::Url::parse(raw)
        .is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
}

fn parse_list_limit(raw: Option<&str>) -> usize {
    let Some(s) = raw else {
        return 50;
    };
    s.parse::<i64>()
        .map(|n| n.clamp(1, 100) as usize)
        .unwrap_or(50)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::{parse_request_target, ResponseBody};
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::net::TcpListener;
    use std::sync::Arc;

    fn make_req(method: HttpMethod, target: &str, body: Value) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![("cf-connecting-ip".into(), "203.0.113.10".into())],
            body: Bytes::from(serde_json::to_vec(&body).unwrap()),
        }
    }

    fn json_of(res: HttpResponse) -> Value {
        let ResponseBody::Bytes(b) = res.body else {
            panic!("expected bytes");
        };
        serde_json::from_slice(&b).unwrap()
    }

    #[test]
    fn validates_business_inquiry_paths_payloads_and_honeypot() {
        assert!(matches_path("/api/business/inquiries"));
        assert!(matches_path("/api/admin/business-inquiries"));
        assert!(matches_path("/api/admin/business-inquiries/abc-123/status"));
        assert!(!matches_path("/api/admin/business-inquiries/a/b/status"));
        assert!(!matches_path("/api/business/other"));

        let honeypot = parse_create_inquiry(
            br#"{"type":"investment","contactName":"Bot","email":"b@example.com","message":"Hello world test","consentAccepted":true,"faxNumber":"123"}"#,
        )
        .unwrap();
        assert!(matches!(honeypot, CreateParseResult::SpamHoneypot));

        assert!(parse_create_inquiry(
            r#"{"type":"invalid","contactName":"김철수","email":"a@b.co","message":"충분히 긴 문의 내용입니다.","consentAccepted":true}"#.as_bytes()
        )
        .is_err());
        assert!(parse_create_inquiry(
            r#"{"type":"meeting","contactName":"김철수","email":"a@b.co","website":"ftp://bad.example","message":"충분히 긴 문의 내용입니다.","consentAccepted":true}"#.as_bytes()
        )
        .is_err());
        assert!(parse_create_inquiry(
            r#"{"type":"meeting","contactName":"김철수","email":"a@b.co","message":"충분히 긴 문의 내용입니다.","consentAccepted":false}"#.as_bytes()
        )
        .is_err());

        let parsed = parse_create_inquiry(
            r#"{"type":"partnership","organization":"  스튜디오 A  ","contactName":"김철수","email":"  Biz@Example.COM ","website":"https://example.com","message":"  제휴\r\n\r\n\r\n문의드립니다.  ","sourcePath":"/business?ref=1","consentAccepted":true}"#.as_bytes(),
        )
        .unwrap();
        let CreateParseResult::Valid(input) = parsed else {
            panic!("expected valid");
        };
        assert_eq!(input.organization, "스튜디오 A");
        assert_eq!(input.email, "biz@example.com");
        assert_eq!(input.source_path, "/business");
        assert_eq!(input.message, "제휴\n\n문의드립니다.");
        assert_eq!(input.fingerprint.len(), 64);

        assert_eq!(parse_list_limit(None), 50);
        assert_eq!(parse_list_limit(Some("0")), 1);
        assert_eq!(parse_list_limit(Some("999")), 100);
        assert_eq!(parse_list_limit(Some("bad")), 50);
    }

    #[test]
    fn maps_pg_rw_errors_without_leaking_dsn_or_sql() {
        assert_eq!(
            map_pg_rw_error(PgRwError::Unauthorized("인증 필요".into())).status,
            401
        );
        let conflict = map_pg_rw_error(PgRwError::Conflict {
            code: Some("VERSION_CONFLICT".into()),
            message: "충돌".into(),
            details: Some(json!({ "expected": 2 })),
        });
        assert_eq!(conflict.status, 409);
        assert_eq!(conflict.body["code"], "VERSION_CONFLICT");
        assert_eq!(conflict.body["expected"], 2);
        let forbidden = map_pg_rw_error(PgRwError::Forbidden("운영자 권한이 필요해요.".into()));
        assert_eq!(forbidden.status, 403);
        assert_eq!(map_pg_rw_error(PgRwError::NotFound("없음".into())).status, 404);
        assert_eq!(map_pg_rw_error(PgRwError::BadRequest("잘못됨".into())).status, 400);
        let limited = map_pg_rw_error(PgRwError::RateLimited("잠시 후".into()));
        assert_eq!(limited.status, 429);
        assert_eq!(limited.body["code"], "RATE_LIMITED");
        let unavailable = map_pg_rw_error(PgRwError::Unavailable(
            concat!("postgres", "://", "u:superSecret@db:5432/app SELECT * FROM secret").into(),
        ));
        assert_eq!(unavailable.status, 503);
        let serialized = unavailable.body.to_string();
        assert!(!serialized.contains("superSecret"));
        assert!(!serialized.contains("SELECT"));
        assert_eq!(unavailable.body["code"], "DATABASE_UNAVAILABLE");
    }

    #[test]
    fn anon_rate_limiter_fails_closed_at_capacity_and_ignores_forged_ip_headers() {
        let limiter = AnonRateLimiter::default();
        let now = 10_000_000_u64;
        for i in 0..ANON_RATE_LIMIT_MAX_BUCKETS {
            assert!(limiter.check(&format!("k:{i}"), ANON_RATE_LIMIT_MAX, ANON_RATE_LIMIT_WINDOW_MS, now));
        }
        assert!(!limiter.check("k:overflow", ANON_RATE_LIMIT_MAX, ANON_RATE_LIMIT_WINDOW_MS, now));
        // Active bucket k:0 must NOT have been evicted and still accepts within its 10/hr quota.
        assert!(limiter.check("k:0", ANON_RATE_LIMIT_MAX, ANON_RATE_LIMIT_WINDOW_MS, now + 1));
        // Once expired, buckets are pruned and new keys are allowed again.
        let after_window = now + ANON_RATE_LIMIT_WINDOW_MS + 10;
        assert!(limiter.check("k:after", ANON_RATE_LIMIT_MAX, ANON_RATE_LIMIT_WINDOW_MS, after_window));

        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory-test");
        let peer = Some("198.51.100.7".parse().unwrap());
        let anon_ctx = RequestContext {
            request_id: "req-spoof".into(),
            auth_user: None,
            auth_source: None,
        };
        for i in 0..ANON_RATE_LIMIT_MAX {
            let mut req = make_req(HttpMethod::Post, "/api/business/inquiries", json!({ "faxNumber": "1" }));
            req.headers = vec![
                ("cf-connecting-ip".into(), format!("203.0.113.{i}")),
                ("x-forwarded-for".into(), format!("192.0.2.{i}")),
                ("user-agent".into(), "test-agent".into()),
            ];
            let res = crate::routes::native_dispatch::route_request(&req, &anon_ctx, None, peer, &state).unwrap();
            assert_eq!(res.status, 201);
        }
        let mut eleventh = make_req(HttpMethod::Post, "/api/business/inquiries", json!({ "faxNumber": "1" }));
        eleventh.headers = vec![
            ("cf-connecting-ip".into(), "203.0.113.250".into()),
            ("x-forwarded-for".into(), "192.0.2.250".into()),
            ("user-agent".into(), "test-agent".into()),
        ];
        let err = crate::routes::native_dispatch::route_request(&eleventh, &anon_ctx, None, peer, &state)
            .err()
            .expect("11th request from same peer with forged headers must be rate-limited");
        assert_eq!(err.status, 429);
    }

    #[test]
    fn preserves_in_memory_flow_and_routes_pg17_canary_in_mixed_mode() {
        let storage = Arc::new(InMemoryStorage::new());
        let admin = crate::storage_types::UserRecord {
            id: "admin-1".into(),
            email: "admin@example.com".into(),
            name: Some("Admin".into()),
            image: None,
            avatar: "#1f4435".into(),
            role: "admin".into(),
            password_hash: None,
            email_verified_at: Some("2026-12-27T00:00:00.000Z".into()),
            status: "active".into(),
            session_version: 1,
            linked_providers: Default::default(),
            created_at: "2026-12-27T00:00:00.000Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        };
        assert!(storage.create_user(admin.clone()).unwrap());
        let _ = storage.admin_set_user_role(&admin.id, "admin");
        let admin_ctx = RequestContext {
            request_id: "req-admin".into(),
            auth_user: Some(VerifiedSession {
                user_id: admin.id.clone(),
                session_version: admin.session_version,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        };
        let anon_ctx = RequestContext {
            request_id: "req-anon".into(),
            auth_user: None,
            auth_source: None,
        };
        let create_req = make_req(
            HttpMethod::Post,
            "/api/business/inquiries",
            json!({
                "type": "content_ip",
                "organization": "Studio",
                "contactName": "박작가",
                "email": "writer@example.com",
                "message": "웹툰 IP 사업 제휴를 문의드립니다.",
                "consentAccepted": true
            }),
        );
        let created = handle(&create_req, &anon_ctx, storage.as_ref())
            .unwrap()
            .unwrap();
        assert_eq!(created.status, 201);
        assert_eq!(json_of(created)["received"], true);

        let unauth_list = handle(
            &make_req(HttpMethod::Get, "/api/admin/business-inquiries", json!({})),
            &anon_ctx,
            storage.as_ref(),
        )
        .err()
        .expect("unauthenticated list must return 403");
        assert_eq!(unauth_list.status, 403);

        let listed = json_of(
            handle(
                &make_req(HttpMethod::Get, "/api/admin/business-inquiries?status=new", json!({})),
                &admin_ctx,
                storage.as_ref(),
            )
            .unwrap()
            .unwrap(),
        );
        assert_eq!(listed["total"], 1);
        let id = listed["items"][0]["id"].as_str().unwrap().to_string();

        let updated = handle(
            &make_req(
                HttpMethod::Post,
                &format!("/api/admin/business-inquiries/{id}/status"),
                json!({ "status": "reviewing" }),
            ),
            &admin_ctx,
            storage.as_ref(),
        )
        .unwrap()
        .unwrap();
        assert_eq!(updated.status, 201);
        assert_eq!(json_of(updated)["status"], "reviewing");

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = listener.local_addr().unwrap().port();
        drop(listener);
        let dsn = format!("{}://app:hiddenPw@127.0.0.1:{closed_port}/app?sslmode=disable", "postgres");
        let cfg = ServerConfig::from_env_map(|k| match k {
            "CORE_API_RUNTIME_MODE" => Some("mixed".into()),
            "RUST_PG17_DOMAINS" => Some("business-inquiry".into()),
            "DATABASE_URL" => Some(dsn.clone()),
            "LEGACY_API_UPSTREAM_URL" => Some("http://127.0.0.1:49999".into()),
            _ => None,
        })
        .unwrap();
        let canary_state =
            CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory-test");
        assert!(canary_state.uses_pg17_direct("business-inquiry"));
        let err = crate::routes::native_dispatch::route_request(
            &create_req,
            &anon_ctx,
            None,
            None,
            &canary_state,
        )
        .err()
        .expect("pg17 canary create must hit closed PG port");
        assert_eq!(err.status, 503);
        assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
        assert!(!err.body.to_string().contains("hiddenPw"));

        let list_err = crate::routes::native_dispatch::route_request(
            &make_req(HttpMethod::Get, "/api/admin/business-inquiries", json!({})),
            &admin_ctx,
            None,
            None,
            &canary_state,
        )
        .err()
        .expect("pg17 canary list must hit closed PG port");
        assert_eq!(list_err.status, 503);
        assert_eq!(list_err.body["code"], "DATABASE_UNAVAILABLE");

        let mut pg_cfg = ServerConfig::from_env_map(|_| None).unwrap();
        pg_cfg.rust_pg17_domains.insert("business-inquiry".into());
        let no_pool_state =
            CoreState::with_storage(pg_cfg, Arc::new(InMemoryStorage::new()), "pg17-direct");
        assert!(handle_with_state(
            &make_req(HttpMethod::Get, "/api/business/unknown", json!({})),
            &anon_ctx,
            &no_pool_state,
            "127.0.0.1",
        )
        .unwrap()
        .is_none());
        let missing = handle_with_state(&create_req, &anon_ctx, &no_pool_state, "127.0.0.1")
            .err()
            .expect("must fail closed 503 when pg_rw absent");
        assert_eq!(
            (
                missing.status,
                missing.body["code"].as_str(),
                missing.body["capability"].as_str()
            ),
            (503, Some("DATABASE_UNAVAILABLE"), Some("business-inquiry"))
        );
    }
}
