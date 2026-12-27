//! `community-participation` 모듈 핸들러 (`/api/community/participation*`, `/api/admin/community-participation`).

use serde_json::{json, Value};

use crate::crypto::{hex_encode, hmac_sha256, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::me_validation::{has_control_chars, is_valid_uuid};
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_domain_types::ParticipationRecord;
use crate::storage_types::StorageError;

pub const PRIVACY_VERSION: &str = "2026-12-09";
pub const RETENTION_DAYS: u64 = 180;
const MAX_BODY_BYTES: usize = 16_384;

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.normalized_lower_path.as_str()) {
        (HttpMethod::Get | HttpMethod::Head, "/api/community/participation/status") => {
            get_status(req, storage).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/community/participation/summary") => {
            get_summary(req, storage).map(Some)
        }
        (HttpMethod::Post, "/api/community/participation") => {
            create_participation(req, storage).map(Some)
        }
        (HttpMethod::Post, "/api/community/participation/withdraw") => {
            withdraw_participation(req, storage).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, "/api/admin/community-participation") => {
            list_admin(req, ctx, storage).map(Some)
        }
        _ => Ok(None),
    }
}

fn no_store(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

fn client_key(req: &HttpRequest, bucket: &str) -> String {
    let ip = req
        .single_header("cf-connecting-ip")
        .or_else(|| req.single_header("x-forwarded-for"))
        .unwrap_or("unknown");
    let ua = req.single_header("user-agent").unwrap_or("");
    format!("{bucket}:{}", sha256_hex(format!("{ip}\n{ua}").as_bytes()))
}
fn rate_limit_or_429(
    req: &HttpRequest,
    storage: &dyn CoreStorage,
    bucket: &str,
    limit: usize,
    window_ms: u64,
    now_ms: u64,
) -> Result<(), ApiError> {
    if !storage.check_rate_limit(&client_key(req, bucket), limit, window_ms, now_ms) {
        return Err(ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": "요청이 너무 잦아요. 잠시 후 다시 시도해 주세요." }),
        ));
    }
    Ok(())
}

fn get_status(req: &HttpRequest, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    rate_limit_or_429(req, storage, "part_status", 60, 60_000, unix_timestamp_ms())?;
    Ok(no_store(
        200,
        &json!({
            "available": true,
            "privacyVersion": PRIVACY_VERSION,
            "retentionDays": RETENTION_DAYS,
        }),
    ))
}

fn get_summary(req: &HttpRequest, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let now_ms = unix_timestamp_ms();
    rate_limit_or_429(req, storage, "part_status", 60, 60_000, now_ms)?;
    let summary = storage
        .summarize_participation(now_ms)
        .map_err(map_storage_error)?;
    Ok(no_store(200, &summary))
}
fn invalid_participation() -> ApiError {
    ApiError::new(
        400,
        json!({
            "statusCode": 400,
            "error": "Bad Request",
            "code": "invalid_participation",
            "message": "응답 항목과 동의 내용을 다시 확인해 주세요."
        }),
    )
}

fn create_participation(
    req: &HttpRequest,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let now_ms = unix_timestamp_ms();
    rate_limit_or_429(req, storage, "part_submit", 10, 3_600_000, now_ms)?;
    if req.body.len() > MAX_BODY_BYTES {
        return Err(ApiError::new(
            413,
            json!({ "statusCode": 413, "error": "Payload Too Large", "code": "participation_too_large", "message": "응답 내용이 너무 길어요." }),
        ));
    }
    let body: Value = serde_json::from_slice(&req.body).map_err(|_| invalid_participation())?;
    let serialized_len = serde_json::to_vec(&body)
        .map(|b| b.len())
        .unwrap_or(usize::MAX);
    if serialized_len > MAX_BODY_BYTES {
        return Err(ApiError::new(
            413,
            json!({ "statusCode": 413, "error": "Payload Too Large", "code": "participation_too_large", "message": "응답 내용이 너무 길어요." }),
        ));
    }
    let (submission_id, withdrawal_token, payload, role, age_group) =
        parse_participation_body(&body)?;
    let canon_bytes = serde_json::to_vec(&crate::operation_policy_logic::canonical_json_value(
        &payload,
    ))
    .map_err(|_| invalid_participation())?;
    let request_hash = hex_encode(&hmac_sha256(withdrawal_token.as_bytes(), &canon_bytes));
    let withdrawal_hash = sha256_hex(withdrawal_token.as_bytes());
    let expires_at_ms = now_ms + RETENTION_DAYS * 24 * 60 * 60 * 1000;
    let rec = ParticipationRecord {
        receipt_id: submission_id.clone(),
        role,
        age_group,
        request_hash,
        withdrawal_hash,
        payload,
        created_at: crate::crypto::format_iso8601_utc(now_ms),
        created_at_ms: now_ms,
        expires_at: crate::crypto::format_iso8601_utc(expires_at_ms),
        expires_at_ms,
    };
    let accepted = storage
        .accept_participation(rec)
        .map_err(map_storage_error)?;
    if !accepted {
        return Err(ApiError::conflict(
            "participation_conflict",
            "이미 사용했거나 철회된 접수 번호예요. 새 응답으로 다시 시작해 주세요.",
            None,
        ));
    }
    Ok(no_store(
        200,
        &json!({ "accepted": true, "receiptId": submission_id }),
    ))
}

fn withdraw_participation(
    req: &HttpRequest,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let now_ms = unix_timestamp_ms();
    rate_limit_or_429(req, storage, "part_withdraw", 20, 3_600_000, now_ms)?;
    if req.body.len() > MAX_BODY_BYTES {
        return Err(ApiError::new(
            413,
            json!({ "statusCode": 413, "error": "Payload Too Large", "code": "participation_too_large", "message": "응답 내용이 너무 길어요." }),
        ));
    }
    let body: Value = serde_json::from_slice(&req.body).map_err(|_| invalid_participation())?;
    let Some(obj) = body.as_object() else {
        return Err(invalid_participation());
    };
    if obj.len() != 2 {
        return Err(invalid_participation());
    }
    let Some(sub_id) = obj
        .get("submissionId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
    else {
        return Err(invalid_participation());
    };
    let Some(tok) = obj
        .get("withdrawalToken")
        .and_then(Value::as_str)
        .filter(|s| is_lower_hex64(s))
    else {
        return Err(invalid_participation());
    };
    let withdrawal_hash = sha256_hex(tok.as_bytes());
    let withdrawn = storage
        .withdraw_participation(sub_id, &withdrawal_hash, now_ms)
        .map_err(map_storage_error)?;
    if !withdrawn {
        return Err(ApiError::new(
            404,
            json!({
                "statusCode": 404,
                "error": "Not Found",
                "code": "participation_receipt_not_found",
                "message": "접수 번호와 철회 키를 확인해 주세요."
            }),
        ));
    }
    Ok(no_store(
        200,
        &json!({ "withdrawn": true, "receiptId": sub_id }),
    ))
}

fn list_admin(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let actor = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::forbidden("관리자만 참여 응답을 조회할 수 있어요."))?;
    let limit = match req.query_first("limit") {
        None => 50,
        Some(s) => {
            let Ok(n) = s.parse::<usize>() else {
                return Err(ApiError::bad_request("조회 범위를 확인해 주세요."));
            };
            if !(1..=100).contains(&n) {
                return Err(ApiError::bad_request("조회 범위를 확인해 주세요."));
            }
            n
        }
    };
    let before = match req.query_first("before") {
        None => None,
        Some(b) if is_valid_uuid(b) => Some(b),
        Some(_) => return Err(ApiError::bad_request("조회 범위를 확인해 주세요.")),
    };
    let items = storage
        .list_participation_admin(actor, limit, before, unix_timestamp_ms())
        .map_err(map_storage_error)?;
    Ok(no_store(200, &json!({ "items": items })))
}

fn map_storage_error(err: StorageError) -> ApiError {
    match err {
        StorageError::Forbidden(m) => ApiError::forbidden(&m),
        StorageError::BadRequest(m) => ApiError::bad_request(&m),
        StorageError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(&code, &message, details),
        StorageError::Unavailable(_) => ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "code": "community_participation_unavailable",
                "message": "참여 응답 저장소를 준비 중이에요. 잠시 후 다시 시도해 주세요.",
                "retryable": true,
                "retryAfterSeconds": 30
            }),
        ),
        other => ApiError::new(500, json!({ "error": other.to_string() })),
    }
}

fn is_lower_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}
fn parse_participation_body(
    body: &Value,
) -> Result<(String, String, Value, String, String), ApiError> {
    let obj = body.as_object().ok_or_else(invalid_participation)?;
    let role = obj
        .get("role")
        .and_then(Value::as_str)
        .ok_or_else(invalid_participation)?;
    let age_group = obj
        .get("ageGroup")
        .and_then(Value::as_str)
        .ok_or_else(invalid_participation)?;
    if !matches!(
        age_group,
        "under14" | "14-17" | "18-29" | "30-44" | "45-plus" | "undisclosed"
    ) {
        return Err(invalid_participation());
    }
    let consent = obj
        .get("consent")
        .and_then(Value::as_object)
        .ok_or_else(invalid_participation)?;
    if consent.len() != 3
        || consent.get("storage") != Some(&Value::Bool(true))
        || consent.get("version").and_then(Value::as_str) != Some(PRIVACY_VERSION)
    {
        return Err(invalid_participation());
    }
    let Some(contact_consent) = consent.get("contact").and_then(Value::as_bool) else {
        return Err(invalid_participation());
    };
    let sub_id = obj
        .get("submissionId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(invalid_participation)?;
    let tok = obj
        .get("withdrawalToken")
        .and_then(Value::as_str)
        .filter(|s| is_lower_hex64(s))
        .ok_or_else(invalid_participation)?;
    let allowed_top = [
        "role",
        "ageGroup",
        "consent",
        "answers",
        "contact",
        "submissionId",
        "withdrawalToken",
    ];
    if obj.keys().any(|k| !allowed_top.contains(&k.as_str())) {
        return Err(invalid_participation());
    }
    let answers = match role {
        "reader" => parse_reader_answers(obj.get("answers"))?,
        "creator" => parse_creator_answers(obj.get("answers"))?,
        "updates" => parse_empty_answers(obj.get("answers"))?,
        _ => return Err(invalid_participation()),
    };
    let contact_val = obj.get("contact");
    let parsed_contact = parse_participation_contact(role, contact_val)?;
    if parsed_contact.is_some()
        && (!contact_consent || age_group == "under14" || age_group == "undisclosed")
    {
        return Err(invalid_participation());
    }
    let mut payload_obj = serde_json::Map::new();
    payload_obj.insert("role".into(), Value::String(role.to_string()));
    payload_obj.insert("ageGroup".into(), Value::String(age_group.to_string()));
    payload_obj.insert(
        "consent".into(),
        json!({ "storage": true, "contact": contact_consent, "version": PRIVACY_VERSION }),
    );
    payload_obj.insert("answers".into(), answers);
    if let Some(c) = parsed_contact {
        payload_obj.insert("contact".into(), c);
    }
    Ok((
        sub_id.to_string(),
        tok.to_string(),
        Value::Object(payload_obj),
        role.to_string(),
        age_group.to_string(),
    ))
}

fn bounded_opt_str(
    map: &serde_json::Map<String, Value>,
    key: &str,
    max_chars: usize,
) -> Result<Option<String>, ApiError> {
    let Some(v) = map.get(key) else {
        return Ok(None);
    };
    let Some(s) = v.as_str() else {
        return Err(invalid_participation());
    };
    let trimmed = s.trim();
    if trimmed.is_empty() || trimmed.chars().count() > max_chars || has_control_chars(trimmed) {
        return Err(invalid_participation());
    }
    Ok(Some(trimmed.to_string()))
}

fn enum_opt_str(
    map: &serde_json::Map<String, Value>,
    key: &str,
    allowed: &[&str],
) -> Result<Option<String>, ApiError> {
    let Some(v) = map.get(key) else {
        return Ok(None);
    };
    let Some(s) = v.as_str() else {
        return Err(invalid_participation());
    };
    if !allowed.contains(&s) {
        return Err(invalid_participation());
    }
    Ok(Some(s.to_string()))
}

fn enum_opt_set(
    map: &serde_json::Map<String, Value>,
    key: &str,
    allowed: &[&str],
    max_len: usize,
    exclusive_none: bool,
) -> Result<Option<Vec<String>>, ApiError> {
    let Some(v) = map.get(key) else {
        return Ok(None);
    };
    let arr = v.as_array().ok_or_else(invalid_participation)?;
    if arr.len() > max_len {
        return Err(invalid_participation());
    }
    let mut vals = Vec::new();
    for item in arr {
        let s = item.as_str().ok_or_else(invalid_participation)?;
        if !allowed.contains(&s) {
            return Err(invalid_participation());
        }
        if !vals.iter().any(|x| x == s) {
            vals.push(s.to_string());
        }
    }
    vals.sort();
    if exclusive_none && vals.iter().any(|v| v == "none") && vals.len() > 1 {
        return Err(invalid_participation());
    }
    Ok(Some(vals))
}

fn int_opt_range(
    map: &serde_json::Map<String, Value>,
    key: &str,
    min: i64,
    max: i64,
) -> Result<Option<i64>, ApiError> {
    let Some(v) = map.get(key) else {
        return Ok(None);
    };
    let n = v.as_i64().ok_or_else(invalid_participation)?;
    if !(min..=max).contains(&n) {
        return Err(invalid_participation());
    }
    Ok(Some(n))
}
fn parse_reader_answers(val: Option<&Value>) -> Result<Value, ApiError> {
    let map = val
        .and_then(Value::as_object)
        .ok_or_else(invalid_participation)?;
    const KEYS: [&str; 8] = [
        "need",
        "useIntent",
        "purchases",
        "monthlyBudget",
        "seasonBudget",
        "supportIntent",
        "desiredWorks",
        "feedback",
    ];
    if map.keys().any(|k| !KEYS.contains(&k.as_str())) {
        return Err(invalid_participation());
    }
    let mut out = serde_json::Map::new();
    if let Some(s) = enum_opt_str(
        map,
        "need",
        &["essential", "useful", "neutral", "unneeded", "unsure"],
    )? {
        out.insert("need".into(), Value::String(s));
    }
    if let Some(s) = enum_opt_str(map, "useIntent", &["yes", "maybe", "no"])? {
        out.insert("useIntent".into(), Value::String(s));
    }
    if let Some(p) = enum_opt_set(
        map,
        "purchases",
        &["episodes", "subscription", "support", "merchandise", "none"],
        5,
        true,
    )? {
        out.insert("purchases".into(), json!(p));
    }
    if let Some(s) = enum_opt_str(
        map,
        "monthlyBudget",
        &[
            "none",
            "under10000",
            "10000-29999",
            "30000-49999",
            "50000-plus",
        ],
    )? {
        out.insert("monthlyBudget".into(), Value::String(s));
    }
    if let Some(n) = int_opt_range(map, "seasonBudget", 0, 1_000_000)? {
        out.insert("seasonBudget".into(), json!(n));
    }
    if let Some(s) = enum_opt_str(map, "supportIntent", &["yes", "maybe", "no"])? {
        out.insert("supportIntent".into(), Value::String(s));
    }
    if let Some(s) = bounded_opt_str(map, "desiredWorks", 300)? {
        out.insert("desiredWorks".into(), Value::String(s));
    }
    if let Some(s) = bounded_opt_str(map, "feedback", 1000)? {
        out.insert("feedback".into(), Value::String(s));
    }
    Ok(Value::Object(out))
}

fn parse_creator_answers(val: Option<&Value>) -> Result<Value, ApiError> {
    let map = val
        .and_then(Value::as_object)
        .ok_or_else(invalid_participation)?;
    const KEYS: [&str; 15] = [
        "need",
        "activity",
        "activityOther",
        "painPoints",
        "painPointsOther",
        "seasonIntent",
        "seasonNote",
        "audienceSize",
        "episodeTarget",
        "teamSize",
        "collaborationTools",
        "collaborationPain",
        "handoffWait",
        "collaborationIntent",
        "feedback",
    ];
    if map.keys().any(|k| !KEYS.contains(&k.as_str())) {
        return Err(invalid_participation());
    }
    let mut out = serde_json::Map::new();
    if let Some(s) = enum_opt_str(
        map,
        "need",
        &["essential", "useful", "neutral", "unneeded", "unsure"],
    )? {
        out.insert("need".into(), Value::String(s));
    }
    if let Some(a) = enum_opt_set(
        map,
        "activity",
        &["professional", "independent", "student", "hobby", "other"],
        5,
        false,
    )? {
        out.insert("activity".into(), json!(a));
    }
    if let Some(s) = bounded_opt_str(map, "activityOther", 200)? {
        out.insert("activityOther".into(), Value::String(s));
    }
    if let Some(p) = enum_opt_set(
        map,
        "painPoints",
        &[
            "income",
            "discovery",
            "schedule",
            "feedback",
            "production",
            "none",
            "other",
        ],
        7,
        true,
    )? {
        out.insert("painPoints".into(), json!(p));
    }
    if let Some(s) = bounded_opt_str(map, "painPointsOther", 200)? {
        out.insert("painPointsOther".into(), Value::String(s));
    }
    if let Some(s) = enum_opt_str(map, "seasonIntent", &["yes", "maybe", "no"])? {
        out.insert("seasonIntent".into(), Value::String(s));
    }
    if let Some(s) = bounded_opt_str(map, "seasonNote", 200)? {
        out.insert("seasonNote".into(), Value::String(s));
    }
    if let Some(s) = enum_opt_str(
        map,
        "audienceSize",
        &["none", "under100", "100-999", "1000-9999", "10000-plus"],
    )? {
        out.insert("audienceSize".into(), Value::String(s));
    }
    if let Some(n) = int_opt_range(map, "episodeTarget", 0, 10_000_000)? {
        out.insert("episodeTarget".into(), json!(n));
    }
    if let Some(s) = enum_opt_str(
        map,
        "teamSize",
        &["solo", "2-3", "4-6", "7-10", "11-plus", "forming"],
    )? {
        out.insert("teamSize".into(), Value::String(s));
    }
    if let Some(t) = enum_opt_set(
        map,
        "collaborationTools",
        &[
            "chat",
            "email",
            "shared-drive",
            "spreadsheet",
            "project-tool",
            "in-person",
            "none",
        ],
        7,
        true,
    )? {
        out.insert("collaborationTools".into(), json!(t));
    }
    if let Some(s) = enum_opt_str(
        map,
        "collaborationPain",
        &[
            "version-confusion",
            "unclear-feedback",
            "approval-delay",
            "handoff-context",
            "role-ownership",
            "none",
            "unsure",
        ],
    )? {
        out.insert("collaborationPain".into(), Value::String(s));
    }
    if let Some(s) = enum_opt_str(
        map,
        "handoffWait",
        &[
            "under-hour",
            "same-day",
            "one-two-days",
            "three-plus-days",
            "unknown",
            "not-applicable",
        ],
    )? {
        out.insert("handoffWait".into(), Value::String(s));
    }
    if let Some(s) = enum_opt_str(map, "collaborationIntent", &["yes", "maybe", "no"])? {
        out.insert("collaborationIntent".into(), Value::String(s));
    }
    if let Some(s) = bounded_opt_str(map, "feedback", 1000)? {
        out.insert("feedback".into(), Value::String(s));
    }
    Ok(Value::Object(out))
}

fn parse_empty_answers(val: Option<&Value>) -> Result<Value, ApiError> {
    let map = val
        .and_then(Value::as_object)
        .ok_or_else(invalid_participation)?;
    if !map.is_empty() {
        return Err(invalid_participation());
    }
    Ok(json!({}))
}

fn parse_participation_contact(role: &str, val: Option<&Value>) -> Result<Option<Value>, ApiError> {
    if role == "updates" {
        let map = val
            .and_then(Value::as_object)
            .ok_or_else(invalid_participation)?;
        if map.len() != 1 {
            return Err(invalid_participation());
        }
        let email = parse_email_field(map.get("email"))?;
        return Ok(Some(json!({ "email": email })));
    }
    let Some(raw) = val else {
        return Ok(None);
    };
    let map = raw.as_object().ok_or_else(invalid_participation)?;
    if role == "reader" {
        if map.len() != 1 {
            return Err(invalid_participation());
        }
        let email = parse_email_field(map.get("email"))?;
        return Ok(Some(json!({ "email": email })));
    }
    if map.is_empty()
        || map.keys().any(|k| {
            !matches!(
                k.as_str(),
                "email" | "penName" | "portfolio" | "workDescription"
            )
        })
    {
        return Err(invalid_participation());
    }
    let mut out = serde_json::Map::new();
    if map.contains_key("email") {
        out.insert(
            "email".into(),
            Value::String(parse_email_field(map.get("email"))?),
        );
    }
    if let Some(s) = bounded_opt_str(map, "penName", 80)? {
        out.insert("penName".into(), Value::String(s));
    }
    if map.contains_key("portfolio") {
        let port = map
            .get("portfolio")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("");
        if port.is_empty() || port.chars().count() > 300 || !is_https_url_no_creds(port) {
            return Err(invalid_participation());
        }
        out.insert("portfolio".into(), Value::String(port.to_string()));
    }
    if let Some(s) = bounded_opt_str(map, "workDescription", 1000)? {
        out.insert("workDescription".into(), Value::String(s));
    }
    Ok(Some(Value::Object(out)))
}

fn parse_email_field(val: Option<&Value>) -> Result<String, ApiError> {
    let raw = val
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("")
        .to_ascii_lowercase();
    if raw.is_empty() || raw.len() > 254 || raw.chars().any(char::is_whitespace) {
        return Err(invalid_participation());
    }
    let (local, dom) = raw.split_once('@').ok_or_else(invalid_participation)?;
    if local.is_empty()
        || dom.contains('@')
        || !dom.contains('.')
        || dom.starts_with('.')
        || dom.ends_with('.')
    {
        return Err(invalid_participation());
    }
    Ok(raw)
}

fn is_https_url_no_creds(raw: &str) -> bool {
    let Some(rest) = raw.strip_prefix("https://") else {
        return false;
    };
    if rest.is_empty() || rest.chars().any(char::is_whitespace) {
        return false;
    }
    let auth_part = rest.split('/').next().unwrap_or("");
    !auth_part.contains('@') && !auth_part.is_empty()
}
