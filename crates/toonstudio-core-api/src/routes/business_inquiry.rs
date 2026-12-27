//! `business-inquiry` 모듈 핸들러 (`/api/business/inquiries`, `/api/admin/business-inquiries*`).

use serde_json::{json, Value};

use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_domain_types::NewBusinessInquiryInput;
use crate::storage_types::StorageError;

const CONSENT_VERSION: &str = "business-inquiry-2026-09-18";

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.normalized_lower_path.as_str()) {
        (HttpMethod::Post, "/api/business/inquiries") => create_inquiry(req, storage).map(Some),
        (HttpMethod::Get | HttpMethod::Head, "/api/admin/business-inquiries") => {
            list_inquiries(req, ctx, storage).map(Some)
        }
        (HttpMethod::Post, p) if p.starts_with("/api/admin/business-inquiries/") => {
            const PREFIX: &str = "/api/admin/business-inquiries/";
            const SUFFIX: &str = "/status";
            let Some(rest) = p.strip_prefix(PREFIX) else {
                return Ok(None);
            };
            let Some(id) = rest.strip_suffix(SUFFIX) else {
                return Ok(None);
            };
            if id.is_empty() || id.contains('/') {
                return Ok(None);
            }
            let end_idx = req.path.len().saturating_sub(SUFFIX.len());
            let orig_id = req.path.get(PREFIX.len()..end_idx).unwrap_or(id);
            set_inquiry_status(req, ctx, storage, orig_id).map(Some)
        }
        _ => Ok(None),
    }
}

fn no_store(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

fn anon_client_key(req: &HttpRequest) -> String {
    let ip = req
        .single_header("cf-connecting-ip")
        .or_else(|| req.single_header("x-forwarded-for"))
        .unwrap_or("unknown");
    let ua = req.single_header("user-agent").unwrap_or("");
    format!("biz_inq:{}", sha256_hex(format!("{ip}\n{ua}").as_bytes()))
}

fn create_inquiry(req: &HttpRequest, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let now_ms = unix_timestamp_ms();
    if !storage.check_rate_limit(&anon_client_key(req), 10, 3_600_000, now_ms) {
        return Err(ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요." }),
        ));
    }
    let body: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("문의 내용을 확인해 주세요."))?;
    let Some(obj) = body.as_object() else {
        return Err(ApiError::bad_request("문의 내용을 확인해 주세요."));
    };
    if let Some(Value::String(honeypot)) = obj.get("faxNumber") {
        if !honeypot.trim().is_empty() {
            return Ok(no_store(201, &json!({ "received": true })));
        }
    }
    let Some(inq_type) = obj.get("type").and_then(Value::as_str).filter(|t| {
        matches!(
            *t,
            "investment" | "partnership" | "content_ip" | "sponsorship" | "ir_material" | "meeting"
        )
    }) else {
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
    let input = NewBusinessInquiryInput {
        inquiry_type: inq_type.to_string(),
        organization: org,
        contact_name,
        email,
        website,
        message,
        source_path,
        consent_version: CONSENT_VERSION.to_string(),
        fingerprint: fp,
    };
    let now_iso = crate::crypto::format_iso8601_utc(now_ms);
    storage
        .create_business_inquiry(input, now_ms, &now_iso)
        .map_err(|e| match e {
            StorageError::Conflict { code, message, details } if code == "RATE_LIMITED" => {
                ApiError::new(429, json!({ "statusCode": 429, "error": "Too Many Requests", "code": code, "message": message, "details": details }))
            }
            StorageError::BadRequest(m) => ApiError::bad_request(&m),
            other => ApiError::new(500, json!({ "error": other.to_string() })),
        })?;
    Ok(no_store(201, &json!({ "received": true })))
}
fn list_inquiries(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let actor = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::forbidden("운영자 권한이 필요해요."))?;
    let status = req.query_first("status").filter(|s| !s.is_empty());
    if let Some(st) = status {
        if !matches!(
            st,
            "new" | "reviewing" | "meeting_scheduled" | "negotiating" | "completed" | "on_hold"
        ) {
            return Err(ApiError::bad_request("문의 상태 필터를 확인해 주세요."));
        }
    }
    let limit = parse_list_limit(req.query_first("limit"));
    let res = storage
        .list_business_inquiries_admin(actor, status, limit)
        .map_err(map_storage_error)?;
    Ok(no_store(200, &res))
}

fn set_inquiry_status(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
    inquiry_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| ApiError::forbidden("운영자 권한이 필요해요."))?;
    let body: Value = serde_json::from_slice(&req.body).unwrap_or(Value::Null);
    let status = body.get("status").and_then(Value::as_str).unwrap_or("");
    if !matches!(
        status,
        "new" | "reviewing" | "meeting_scheduled" | "negotiating" | "completed" | "on_hold"
    ) {
        return Err(ApiError::bad_request("변경할 문의 상태를 확인해 주세요."));
    }
    let trimmed_id = inquiry_id.trim();
    if trimmed_id.is_empty() || trimmed_id.chars().count() > 100 {
        return Err(ApiError::bad_request("문의 ID를 확인해 주세요."));
    }
    let now_iso = crate::crypto::format_iso8601_utc(unix_timestamp_ms());
    let updated = storage
        .set_business_inquiry_status(actor, trimmed_id, status, &now_iso)
        .map_err(map_storage_error)?;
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
    let lower = raw.to_ascii_lowercase();
    if let Some(rest) = lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"))
    {
        !rest.is_empty() && !rest.chars().any(char::is_whitespace)
    } else {
        false
    }
}

fn parse_list_limit(raw: Option<&str>) -> usize {
    let Some(s) = raw else {
        return 50;
    };
    s.parse::<i64>()
        .map(|n| n.clamp(1, 100) as usize)
        .unwrap_or(50)
}
