#![forbid(unsafe_code)]
//! 협업 게시판 공고·지원 입력 검증, 액터 권한 및 쓰기 속도 제한 도우미.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Map, Value};
use url::Url;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};
use crate::routes::domain_store::Ledger;
use crate::routes::domain_users::Actor;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use super::model::HiringWorkspace;
use super::records::CollabPostDetails;

pub const COLLAB_TYPES: &[&str] = &["team", "commission", "available"];
pub const COLLAB_ROLES: &[&str] = &[
    "story", "sketch", "ink", "flat", "color", "background", "model3d", "lettering", "animation",
    "other",
];
pub const COLLAB_PAY: &[&str] = &["paid", "negotiable", "revenue_share", "volunteer"];
pub const COLLAB_MODES: &[&str] = &["remote", "onsite", "hybrid"];
pub const COLLAB_UNITS: &[&str] = &["episode", "cut", "project", "hour", "month"];
pub const COLLAB_STATUS: &[&str] = &["open", "in_progress", "closed"];
pub const APPLICATION_STATUS: &[&str] = &[
    "submitted",
    "shortlisted",
    "selected",
    "declined",
    "withdrawn",
];

pub fn too_many(msg: &str) -> ApiError {
    ApiError::new(
        429,
        json!({ "statusCode": 429, "error": "Too Many Requests", "message": msg }),
    )
}

pub fn require_active_actor(state: &CoreState, ctx: &RequestContext) -> Result<Actor, ApiError> {
    let Some(session) = ctx.auth_user.as_ref() else {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    };
    if session.user_id.is_empty() {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    if !state.storage.is_ready() {
        return Err(database_unavailable_503(HiringWorkspace::NAME));
    }
    match state.domain_actor(ctx) {
        Ok(Some(actor)) => Ok(actor),
        Ok(None) => Err(ApiError::unauthorized(
            None,
            "사용 가능한 계정으로 로그인해 주세요.",
        )),
        Err(err) if err.status == 403 => Err(ApiError::unauthorized(
            None,
            "사용 가능한 계정으로 로그인해 주세요.",
        )),
        Err(err) => Err(err),
    }
}

pub fn optional_active_actor(
    state: &CoreState,
    ctx: &RequestContext,
) -> Result<Option<Actor>, ApiError> {
    if !state.storage.is_ready() {
        return Err(database_unavailable_503(HiringWorkspace::NAME));
    }
    let Some(session) = ctx.auth_user.as_ref() else {
        return Ok(None);
    };
    if session.user_id.is_empty() {
        return Ok(None);
    }
    match state.domain_actor(ctx) {
        Ok(actor) => Ok(actor),
        Err(err) if err.status == 403 => Ok(None),
        Err(err) => Err(err),
    }
}

pub fn check_write_gate(
    ledger: &Mutex<HiringWorkspace>,
    user_id: &str,
    action: &str,
    limit: usize,
    now_ms: u64,
) -> Result<(), ApiError> {
    let mut ws = ledger
        .lock()
        .map_err(|_| database_unavailable_503(HiringWorkspace::NAME))?;
    if !ws
        .write_rate_gates
        .check_and_record(user_id, action, limit, now_ms)
    {
        return Err(too_many("요청이 너무 잦아요. 잠시 후 다시 시도해 주세요."));
    }
    Ok(())
}

pub fn check_collab_uuid(raw: &str) -> Result<String, ApiError> {
    if is_valid_uuid(raw) {
        Ok(raw.to_string())
    } else {
        Err(ApiError::bad_request("올바른 공고·지원서 주소가 아니에요."))
    }
}

pub fn collab_text(val: Option<&Value>) -> String {
    let Some(s) = val.and_then(Value::as_str) else {
        return String::new();
    };
    let mut normalized = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\r' {
            if chars.peek() == Some(&'\n') {
                let _ = chars.next();
            }
            normalized.push('\n');
        } else {
            normalized.push(c);
        }
    }
    normalized.trim().to_string()
}

pub fn safe_collab_url(val: Option<&Value>) -> Result<String, ()> {
    let text = collab_text(val);
    if text.is_empty() {
        return Ok(String::new());
    }
    if text.encode_utf16().count() > 500
        || text.chars().any(|c| (c as u32) <= 0x20 || (c as u32) == 0x7f)
    {
        return Err(());
    }
    let url = Url::parse(&text).map_err(|_| ())?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(());
    }
    Ok(url.as_str().to_string())
}

pub fn collab_deadline_ms(date: &str) -> Option<u64> {
    let b = date.as_bytes();
    if b.len() != 10
        || b[4] != b'-'
        || b[7] != b'-'
        || !b[0..4].iter().all(u8::is_ascii_digit)
        || !b[5..7].iter().all(u8::is_ascii_digit)
        || !b[8..10].iter().all(u8::is_ascii_digit)
    {
        return None;
    }
    let midnight = parse_iso8601_ms(&format!("{date}T00:00:00.000Z"))?;
    if midnight < 0 || format_iso8601_utc(midnight as u64).get(0..10) != Some(date) {
        return None;
    }
    let end = parse_iso8601_ms(&format!("{date}T23:59:59.999+09:00"))?;
    (end >= 0).then_some(end as u64)
}

fn parse_budget_amount(v: Option<&Value>) -> Result<Option<u64>, ()> {
    match v {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if s.is_empty() => Ok(None),
        Some(val) => {
            let n = val.as_u64().ok_or(())?;
            if (1..=1_000_000_000).contains(&n) {
                Ok(Some(n))
            } else {
                Err(())
            }
        }
    }
}

pub struct ValidatedCollabInput {
    pub post_type: String,
    pub role: String,
    pub title: String,
    pub pay_type: String,
    pub work_mode: String,
    pub details: CollabPostDetails,
    pub deadline_at_ms: Option<u64>,
}

pub fn validate_collab_input(
    obj: &Map<String, Value>,
    now_ms: u64,
) -> Result<ValidatedCollabInput, ApiError> {
    let post_type = obj.get("type").and_then(Value::as_str).filter(|s| COLLAB_TYPES.contains(s));
    let role = obj.get("role").and_then(Value::as_str).filter(|s| COLLAB_ROLES.contains(s));
    let pay_type = obj.get("payType").and_then(Value::as_str).filter(|s| COLLAB_PAY.contains(s));
    let work_mode = obj.get("workMode").and_then(Value::as_str).filter(|s| COLLAB_MODES.contains(s));
    let (Some(post_type), Some(role), Some(pay_type), Some(work_mode)) =
        (post_type, role, pay_type, work_mode)
    else {
        return Err(ApiError::bad_request("모집 유형·작업 분야·보수·작업 방식을 확인해 주세요."));
    };
    if post_type != "team" && !matches!(pay_type, "paid" | "negotiable") {
        return Err(ApiError::bad_request(
            "작업 의뢰와 작업자 홍보는 유료 또는 금액 협의로 등록해 주세요. 무보수·수익 배분은 팀원 모집에서만 명시할 수 있어요.",
        ));
    }
    let details_obj = obj.get("details").and_then(Value::as_object).cloned().unwrap_or_default();
    let title = collab_text(obj.get("title"));
    let description = collab_text(details_obj.get("description"));
    let deliverables = collab_text(details_obj.get("deliverables"));
    let terms = collab_text(details_obj.get("terms"));
    let compensation = collab_text(details_obj.get("compensation"));
    if !(5..=100).contains(&title.encode_utf16().count()) {
        return Err(ApiError::bad_request("제목을 5~100자로 입력해 주세요."));
    }
    if !(30..=6000).contains(&description.encode_utf16().count()) {
        return Err(ApiError::bad_request("작업 소개를 30~6000자로 입력해 주세요."));
    }
    if !(5..=1000).contains(&deliverables.encode_utf16().count()) {
        return Err(ApiError::bad_request("작업 분량·납품물·일정을 5~1000자로 입력해 주세요."));
    }
    if !(5..=1000).contains(&terms.encode_utf16().count()) {
        return Err(ApiError::bad_request("저작권·크레딧·수정 범위를 5~1000자로 입력해 주세요."));
    }
    if !(5..=1000).contains(&compensation.encode_utf16().count()) {
        return Err(ApiError::bad_request("보수·지급 조건을 5~1000자로 입력해 주세요."));
    }
    let budget_err = || {
        ApiError::bad_request("금액은 1원~10억원 범위의 정수이며, 최대 금액은 최소 금액 이상이어야 해요.")
    };
    let budget_min = parse_budget_amount(details_obj.get("budgetMin")).map_err(|_| budget_err())?;
    let budget_max = parse_budget_amount(details_obj.get("budgetMax")).map_err(|_| budget_err())?;
    if let (Some(lo), Some(hi)) = (budget_min, budget_max) {
        if hi < lo {
            return Err(budget_err());
        }
    }
    if pay_type == "paid" && budget_min.is_none() {
        return Err(ApiError::bad_request("유료 의뢰는 최소 보수를 명시해 주세요."));
    }
    if matches!(pay_type, "volunteer" | "revenue_share")
        && (budget_min.is_some() || budget_max.is_some())
    {
        return Err(ApiError::bad_request(
            "무보수·수익 배분은 금액 대신 보수·지급 조건에 구체적으로 적어 주세요.",
        ));
    }
    let budget_unit = details_obj
        .get("budgetUnit")
        .and_then(Value::as_str)
        .filter(|s| COLLAB_UNITS.contains(s))
        .ok_or_else(|| ApiError::bad_request("보수 산정 단위를 선택해 주세요."))?;
    let deadline = collab_text(details_obj.get("deadline"));
    let deadline_at_ms = if deadline.is_empty() {
        None
    } else {
        let Some(ms) = collab_deadline_ms(&deadline).filter(|&ms| ms >= now_ms) else {
            return Err(ApiError::bad_request(
                "모집 마감일은 오늘 이후의 올바른 날짜로 입력해 주세요.",
            ));
        };
        Some(ms)
    };
    let location = collab_text(details_obj.get("location"));
    let genre = collab_text(details_obj.get("genre"));
    if location.encode_utf16().count() > 80 || genre.encode_utf16().count() > 80 {
        return Err(ApiError::bad_request("지역과 장르는 각각 80자 이내로 입력해 주세요."));
    }
    if work_mode != "remote" && location.encode_utf16().count() < 2 {
        return Err(ApiError::bad_request(
            "대면·혼합 작업은 지역을 입력해 주세요. 상세 주소는 공개하지 마세요.",
        ));
    }
    let tool_err = || ApiError::bad_request("사용 도구는 30자 이내 이름으로 최대 8개까지 입력해 주세요.");
    let tools_arr = details_obj
        .get("tools")
        .and_then(Value::as_array)
        .filter(|arr| arr.len() <= 8)
        .ok_or_else(tool_err)?;
    let mut seen = HashSet::new();
    let mut tools = Vec::with_capacity(tools_arr.len());
    for item in tools_arr {
        let s = item.as_str().map(str::trim).ok_or_else(tool_err)?;
        if s.is_empty() || s.encode_utf16().count() > 30 {
            return Err(tool_err());
        }
        if seen.insert(s.to_string()) {
            tools.push(s.to_string());
        }
    }
    let portfolio_url = safe_collab_url(details_obj.get("portfolioUrl"))
        .map_err(|_| ApiError::bad_request("포트폴리오는 http 또는 https 주소로 입력해 주세요."))?;
    Ok(ValidatedCollabInput {
        post_type: post_type.to_string(),
        role: role.to_string(),
        title,
        pay_type: pay_type.to_string(),
        work_mode: work_mode.to_string(),
        details: CollabPostDetails {
            description,
            deliverables,
            terms,
            compensation,
            budget_min,
            budget_max,
            budget_unit: budget_unit.to_string(),
            deadline,
            location,
            genre,
            tools,
            portfolio_url,
        },
        deadline_at_ms,
    })
}

fn is_simple_email(raw: &str) -> bool {
    if raw.is_empty() || raw.chars().any(char::is_whitespace) {
        return false;
    }
    let Some((local, domain)) = raw.split_once('@') else {
        return false;
    };
    if local.is_empty() || domain.is_empty() || domain.contains('@') {
        return false;
    }
    let Some((left, right)) = domain.split_once('.') else {
        return false;
    };
    !left.is_empty() && !right.is_empty() && !domain.ends_with('.')
}

pub fn validate_collab_application(
    obj: &Map<String, Value>,
) -> Result<(String, String, String), ApiError> {
    let message = collab_text(obj.get("message"));
    let contact = collab_text(obj.get("contact"));
    let portfolio_url = safe_collab_url(obj.get("portfolioUrl"))
        .map_err(|_| ApiError::bad_request("포트폴리오 주소를 확인해 주세요."))?;
    if !(20..=2500).contains(&message.encode_utf16().count()) {
        return Err(ApiError::bad_request("지원·제안 내용을 20~2500자로 입력해 주세요."));
    }
    let contact_ok = contact.encode_utf16().count() <= 250
        && (is_simple_email(&contact)
            || safe_collab_url(Some(&Value::String(contact.clone())))
                .is_ok_and(|u| !u.is_empty()));
    if !contact_ok {
        return Err(ApiError::bad_request(
            "연락받을 이메일 또는 http/https 연락 링크를 입력해 주세요.",
        ));
    }
    Ok((message, contact, portfolio_url))
}
