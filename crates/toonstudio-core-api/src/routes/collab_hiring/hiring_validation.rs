#![forbid(unsafe_code)]
//! 창작자 채용 이력서·슬롯·IANA 시간대·후보 커서·매칭·동시 작업 중첩 검증 도우미.

use std::collections::HashSet;

use serde_json::{json, Value};

use crate::crypto::{base64url_decode, base64url_encode, parse_iso8601_ms};
use crate::http_types::HttpRequest;
use crate::security_middleware::ApiError;

use super::model::{
    bad_input, check_hiring_uuid, check_month, check_revision, check_strict_keys,
    check_trimmed_text, is_public_https_url, parse_json_obj, DAY_MS, HIRING_ROLES,
};
use super::records::{HiringAvailabilityRecord, HiringSlotTerms};

pub const HIRING_TOOLS: &[&str] = &[
    "Clip Studio Paint", "Photoshop", "Procreate", "Blender", "SketchUp", "ToonStudio",
    "Illustrator", "Krita", "After Effects", "Excel", "Google Docs", "기타",
];
pub const HIRING_FORMATS: &[&str] = &[
    "PSD", "PSB", "CLIP", "PNG", "JPEG", "TIFF", "WEBP", "SVG", "PDF", "BLEND", "GLB", "FBX",
    "TXT", "DOCX", "기타",
];
pub const HIRING_MODELS: &[&str] = &[
    "employment",
    "freelance-task",
    "co-creation",
    "partial-collaboration",
];
pub const HIRING_RATE_UNITS: &[&str] = &["hour", "cut", "episode", "task"];
pub const QUANTITY_UNITS: &[&str] = &["cut", "episode", "page", "task"];
pub const POLICY_VALUES: &[&str] = &["allowed", "approval-required", "prohibited"];
pub const SLOT_COMPENSATION: &[&str] = &["paid", "unpaid", "revenue-share"];
pub const SUBMISSION_CONSENT_REVISION: &str = "2026-09-20";

const IANA_AREAS: &[&str] = &[
    "Africa", "America", "Antarctica", "Arctic", "Asia", "Atlantic", "Australia", "Europe",
    "Indian", "Pacific", "Etc",
];

fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

pub fn parse_strict_instant_ms(raw: &str) -> Result<u64, ApiError> {
    let b = raw.as_bytes();
    if b.len() < 20 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' {
        return Err(bad_input());
    }
    let year: i64 = raw.get(0..4).and_then(|s| s.parse().ok()).ok_or_else(bad_input)?;
    let month: u32 = raw.get(5..7).and_then(|s| s.parse().ok()).ok_or_else(bad_input)?;
    let day: u32 = raw.get(8..10).and_then(|s| s.parse().ok()).ok_or_else(bad_input)?;
    if !(1..=12).contains(&month) || day == 0 || day > days_in_month(year, month) {
        return Err(bad_input());
    }
    let ms = parse_iso8601_ms(raw).ok_or_else(bad_input)?;
    if ms < 0 {
        return Err(bad_input());
    }
    Ok(ms as u64)
}

pub fn is_valid_iana_timezone(raw: &str) -> bool {
    if raw.is_empty() || raw.len() > 80 || raw.trim() != raw {
        return false;
    }
    if matches!(
        raw,
        "UTC" | "GMT" | "EST" | "MST" | "HST" | "CET" | "EET" | "MET" | "WET"
    ) {
        return true;
    }
    let segs: Vec<&str> = raw.split('/').collect();
    if !(2..=3).contains(&segs.len()) || !IANA_AREAS.contains(&segs[0]) {
        return false;
    }
    if segs[0] == "Etc" {
        if segs.len() != 2 {
            return false;
        }
        let loc = segs[1];
        return matches!(
            loc,
            "UTC" | "GMT" | "UCT" | "Universal" | "Zulu" | "Greenwich" | "GMT+0" | "GMT-0" | "GMT0"
        ) || loc
            .strip_prefix("GMT+")
            .is_some_and(|r| r.parse::<u8>().is_ok_and(|n| (1..=12).contains(&n)))
            || loc
                .strip_prefix("GMT-")
                .is_some_and(|r| r.parse::<u8>().is_ok_and(|n| (1..=14).contains(&n)));
    }
    segs[1..].iter().all(|seg| {
        !seg.is_empty()
            && seg.len() <= 32
            && seg.as_bytes()[0].is_ascii_alphanumeric()
            && seg
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'+'))
    })
}

pub fn check_unique_enum(
    v: Option<&Value>,
    allowed: &[&str],
    min: usize,
    max: usize,
) -> Result<Vec<String>, ApiError> {
    let arr = v.and_then(Value::as_array).ok_or_else(bad_input)?;
    if arr.len() < min || arr.len() > max {
        return Err(bad_input());
    }
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let s = item.as_str().filter(|s| allowed.contains(s)).ok_or_else(bad_input)?;
        if !seen.insert(s) {
            return Err(bad_input());
        }
        out.push(s.to_string());
    }
    Ok(out)
}

fn parse_opt_ep(v: Option<&Value>) -> Result<Option<u32>, ApiError> {
    match v {
        Some(Value::Null) => Ok(None),
        Some(val) => Ok(Some(
            val.as_u64().filter(|&x| x <= 100_000).ok_or_else(bad_input)? as u32,
        )),
        None => Err(bad_input()),
    }
}

pub fn validate_resume_content(v: Option<&Value>) -> Result<Value, ApiError> {
    let obj = v.and_then(Value::as_object).ok_or_else(bad_input)?;
    check_strict_keys(
        obj,
        &["penName", "summary", "roles", "tools", "formats", "languages", "experiences", "portfolio"],
    )?;
    let pen_name = check_trimmed_text(obj.get("penName"), 1, 60)?;
    let summary = check_trimmed_text(obj.get("summary"), 0, 1500)?;
    let roles = check_unique_enum(obj.get("roles"), HIRING_ROLES, 1, 6)?;
    let tools = check_unique_enum(obj.get("tools"), HIRING_TOOLS, 0, 12)?;
    let formats = check_unique_enum(obj.get("formats"), HIRING_FORMATS, 0, 12)?;
    let lang_arr = obj.get("languages").and_then(Value::as_array).filter(|a| a.len() <= 8).ok_or_else(bad_input)?;
    let mut seen_lang = HashSet::new();
    let mut languages = Vec::with_capacity(lang_arr.len());
    for item in lang_arr {
        let s = check_trimmed_text(Some(item), 1, 30)?;
        if !seen_lang.insert(s.clone()) {
            return Err(bad_input());
        }
        languages.push(s);
    }
    let exp_arr = obj.get("experiences").and_then(Value::as_array).filter(|a| a.len() <= 20).ok_or_else(bad_input)?;
    let mut experiences = Vec::with_capacity(exp_arr.len());
    for item in exp_arr {
        let e = item.as_object().ok_or_else(bad_input)?;
        check_strict_keys(
            e,
            &["title", "role", "startMonth", "endMonth", "episodeFrom", "episodeTo", "contribution"],
        )?;
        let title = check_trimmed_text(e.get("title"), 1, 100)?;
        let role = e.get("role").and_then(Value::as_str).filter(|r| HIRING_ROLES.contains(r)).ok_or_else(bad_input)?;
        let start_month = check_month(e.get("startMonth").and_then(Value::as_str).ok_or_else(bad_input)?)?;
        let end_month = match e.get("endMonth") {
            Some(Value::Null) => None,
            Some(Value::String(s)) => Some(check_month(s)?),
            _ => return Err(bad_input()),
        };
        if end_month.as_deref().is_some_and(|em| em < start_month.as_str()) {
            return Err(bad_input());
        }
        let (ep_from, ep_to) = (parse_opt_ep(e.get("episodeFrom"))?, parse_opt_ep(e.get("episodeTo"))?);
        if !matches!((ep_from, ep_to), (None, None) | (Some(_), Some(_)))
            || matches!((ep_from, ep_to), (Some(a), Some(b)) if a > b)
        {
            return Err(bad_input());
        }
        let contribution = check_trimmed_text(e.get("contribution"), 1, 800)?;
        experiences.push(json!({
            "title": title, "role": role, "startMonth": start_month, "endMonth": end_month,
            "episodeFrom": ep_from, "episodeTo": ep_to, "contribution": contribution,
        }));
    }
    let port_arr = obj.get("portfolio").and_then(Value::as_array).filter(|a| a.len() <= 12).ok_or_else(bad_input)?;
    let mut portfolio = Vec::with_capacity(port_arr.len());
    for item in port_arr {
        let p = item.as_object().ok_or_else(bad_input)?;
        check_strict_keys(p, &["title", "url", "contribution", "permission"])?;
        let title = check_trimmed_text(p.get("title"), 1, 100)?;
        let url = check_trimmed_text(p.get("url"), 1, 500)?;
        if !is_public_https_url(&url) {
            return Err(bad_input());
        }
        let contribution = check_trimmed_text(p.get("contribution"), 1, 500)?;
        let permission = match p.get("permission").and_then(Value::as_str) {
            Some(perm @ ("owned" | "authorized")) => perm,
            _ => return Err(bad_input()),
        };
        portfolio.push(json!({ "title": title, "url": url, "contribution": contribution, "permission": permission }));
    }
    Ok(json!({
        "penName": pen_name, "summary": summary, "roles": roles, "tools": tools,
        "formats": formats, "languages": languages, "experiences": experiences, "portfolio": portfolio,
    }))
}

pub fn validate_slot_terms(v: Option<&Value>) -> Result<(HiringSlotTerms, u64, u64), ApiError> {
    let obj = v.and_then(Value::as_object).ok_or_else(bad_input)?;
    check_strict_keys(
        obj,
        &[
            "model", "role", "publicScope", "quantity", "quantityUnit", "startsAt", "dueAt",
            "timeZone", "compensation", "currency", "minRate", "maxRate", "rateUnit", "tools",
            "formats", "revisionRounds", "acceptanceCriteria", "ndaRequired", "creditPolicy",
            "portfolioPolicy", "aiPolicy",
        ],
    )?;
    let model = obj.get("model").and_then(Value::as_str).filter(|s| HIRING_MODELS.contains(s)).ok_or_else(bad_input)?;
    let role = obj.get("role").and_then(Value::as_str).filter(|s| HIRING_ROLES.contains(s)).ok_or_else(bad_input)?;
    let public_scope = check_trimmed_text(obj.get("publicScope"), 1, 1200)?;
    let quantity = obj.get("quantity").and_then(Value::as_u64).filter(|&n| (1..=100_000).contains(&n)).ok_or_else(bad_input)? as u32;
    let quantity_unit = obj.get("quantityUnit").and_then(Value::as_str).filter(|s| QUANTITY_UNITS.contains(s)).ok_or_else(bad_input)?;
    let starts_at_raw = obj.get("startsAt").and_then(Value::as_str).ok_or_else(bad_input)?;
    let due_at_raw = obj.get("dueAt").and_then(Value::as_str).ok_or_else(bad_input)?;
    let starts_at_ms = parse_strict_instant_ms(starts_at_raw)?;
    let due_at_ms = parse_strict_instant_ms(due_at_raw)?;
    let time_zone = check_trimmed_text(obj.get("timeZone"), 1, 80)?;
    let compensation = obj.get("compensation").and_then(Value::as_str).filter(|s| SLOT_COMPENSATION.contains(s)).ok_or_else(bad_input)?;
    let currency = obj.get("currency").and_then(Value::as_str).filter(|&s| s == "KRW").ok_or_else(bad_input)?;
    let min_rate = obj.get("minRate").and_then(Value::as_u64).filter(|&n| n <= 1_000_000_000).ok_or_else(bad_input)?;
    let max_rate = obj.get("maxRate").and_then(Value::as_u64).filter(|&n| n <= 1_000_000_000).ok_or_else(bad_input)?;
    let rate_unit = obj.get("rateUnit").and_then(Value::as_str).filter(|s| HIRING_RATE_UNITS.contains(s)).ok_or_else(bad_input)?;
    let tools = check_unique_enum(obj.get("tools"), HIRING_TOOLS, 0, 12)?;
    let formats = check_unique_enum(obj.get("formats"), HIRING_FORMATS, 0, 12)?;
    let revision_rounds = obj.get("revisionRounds").and_then(Value::as_u64).filter(|&n| n <= 30).ok_or_else(bad_input)? as u32;
    let acceptance_criteria = check_trimmed_text(obj.get("acceptanceCriteria"), 1, 1500)?;
    let nda_required = obj.get("ndaRequired").and_then(Value::as_bool).ok_or_else(bad_input)?;
    let credit_policy = check_trimmed_text(obj.get("creditPolicy"), 1, 500)?;
    let portfolio_policy = obj.get("portfolioPolicy").and_then(Value::as_str).filter(|s| POLICY_VALUES.contains(s)).ok_or_else(bad_input)?;
    let ai_policy = obj.get("aiPolicy").and_then(Value::as_str).filter(|s| POLICY_VALUES.contains(s)).ok_or_else(bad_input)?;

    let terms = HiringSlotTerms {
        model: model.into(), role: role.into(), public_scope, quantity,
        quantity_unit: quantity_unit.into(), starts_at: starts_at_raw.into(), due_at: due_at_raw.into(),
        time_zone, compensation: compensation.into(), currency: currency.into(), min_rate, max_rate,
        rate_unit: rate_unit.into(), tools, formats, revision_rounds, acceptance_criteria, nda_required,
        credit_policy, portfolio_policy: portfolio_policy.into(), ai_policy: ai_policy.into(),
    };
    if !is_valid_slot_terms_rules(&terms, starts_at_ms, due_at_ms) {
        return Err(bad_input());
    }
    Ok((terms, starts_at_ms, due_at_ms))
}

pub fn is_valid_slot_terms_rules(terms: &HiringSlotTerms, starts_at_ms: u64, due_at_ms: u64) -> bool {
    if due_at_ms <= starts_at_ms
        || due_at_ms - starts_at_ms > 366 * DAY_MS
        || terms.max_rate < terms.min_rate
        || terms.compensation == "revenue-share"
    {
        return false;
    }
    if terms.compensation == "paid" {
        if terms.min_rate == 0 {
            return false;
        }
    } else if terms.min_rate != 0 || terms.max_rate != 0 {
        return false;
    }
    if matches!(terms.model.as_str(), "employment" | "freelance-task")
        && terms.compensation != "paid"
    {
        return false;
    }
    is_valid_iana_timezone(&terms.time_zone)
}

pub fn matching_facts(
    avail: &HiringAvailabilityRecord,
    terms: &HiringSlotTerms,
    terms_starts_ms: u64,
    terms_due_ms: u64,
    now_ms: u64,
    notification: bool,
) -> Option<Vec<String>> {
    if !avail.discoverable
        || (notification && !avail.notification_opt_in)
        || avail.rate_unit != terms.rate_unit
        || avail.min_rate > terms.max_rate
        || terms_due_ms <= now_ms
        || avail.starts_at_ms > now_ms
        || avail.expires_at_ms <= now_ms
        || avail.starts_at_ms > terms_starts_ms
        || avail.ends_at_ms < terms_due_ms
        || !avail.roles.iter().any(|r| r == &terms.role)
        || !terms.tools.iter().all(|t| avail.tools.iter().any(|a| a == t))
        || !terms.formats.iter().all(|f| avail.formats.iter().any(|a| a == f))
    {
        return None;
    }
    Some(vec![
        "선택한 역할 일치".into(),
        "필요한 도구·납품 형식 일치".into(),
        "작업 기간 포함".into(),
        "희망 단가 조건 충족".into(),
    ])
}

/// 반열린 구간 `[starts_at, ends_at)`: 인접 작업은 겹치지 않고 동시 최대 중첩 수만 계산한다.
pub fn peak_overlap(intervals: &[(u64, u64)], window: Option<(u64, u64)>) -> u32 {
    let mut events: Vec<(u64, i32)> = Vec::with_capacity(intervals.len() * 2);
    for &(s, e) in intervals {
        let start = window.map_or(s, |(ws, _)| s.max(ws));
        let end = window.map_or(e, |(_, we)| e.min(we));
        if start < end {
            events.push((start, 1));
            events.push((end, -1));
        }
    }
    events.sort_unstable_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    let (mut active, mut peak) = (0i32, 0i32);
    for (_, delta) in events {
        active += delta;
        if active > peak {
            peak = active;
        }
    }
    peak.max(0) as u32
}

pub struct CandidateCursorScope<'a> {
    pub post_id: &'a str,
    pub slot_id: &'a str,
    pub terms_revision: u32,
    pub post_version: u32,
}

fn check_cursor_str(v: Option<&Value>, max: usize) -> Result<String, ()> {
    let s = v.and_then(Value::as_str).ok_or(())?;
    let len = s.encode_utf16().count();
    if len == 0 || len > max {
        return Err(());
    }
    Ok(s.to_string())
}

pub fn read_candidate_cursor(
    raw: Option<&str>,
    scope: &CandidateCursorScope<'_>,
) -> Result<Option<String>, ApiError> {
    let Some(raw) = raw else {
        return Ok(None);
    };
    let invalid = || ApiError::bad_request("후보 페이지 주소가 올바르지 않아요.");
    if raw.is_empty()
        || raw.len() > 2048
        || !raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(invalid());
    }
    let decoded = base64url_decode(raw).ok_or_else(invalid)?;
    let val: Value = serde_json::from_slice(&decoded).map_err(|_| invalid())?;
    let obj = val.as_object().ok_or_else(invalid)?;
    check_strict_keys(
        obj,
        &["v", "postId", "slotId", "termsRevision", "postVersion", "after"],
    )
    .map_err(|_| invalid())?;
    if obj.get("v").and_then(Value::as_u64) != Some(1) {
        return Err(invalid());
    }
    let post_id = check_cursor_str(obj.get("postId"), 128).map_err(|_| invalid())?;
    let slot_id = check_cursor_str(obj.get("slotId"), 128).map_err(|_| invalid())?;
    let terms_revision = check_revision(obj.get("termsRevision"), 1).map_err(|_| invalid())?;
    let post_version = check_revision(obj.get("postVersion"), 1).map_err(|_| invalid())?;
    let after = check_cursor_str(obj.get("after"), 128).map_err(|_| invalid())?;
    if !after.chars().all(|c| (c as u32) >= 32 && (c as u32) != 127) {
        return Err(invalid());
    }
    if post_id != scope.post_id
        || slot_id != scope.slot_id
        || terms_revision != scope.terms_revision
        || post_version != scope.post_version
    {
        return Err(ApiError::conflict(
            "candidate_cursor_scope_mismatch",
            "모집 조건이 변경되었거나 다른 모집의 페이지예요. 처음부터 다시 조회해 주세요.",
            None,
        ));
    }
    Ok(Some(after))
}

pub fn write_candidate_cursor(after: &str, scope: &CandidateCursorScope<'_>) -> String {
    let payload = json!({
        "v": 1, "postId": scope.post_id, "slotId": scope.slot_id,
        "termsRevision": scope.terms_revision, "postVersion": scope.post_version, "after": after,
    });
    base64url_encode(&serde_json::to_vec(&payload).unwrap_or_default())
}

pub fn parse_mutation_body(body: &[u8]) -> Result<String, ApiError> {
    let obj = parse_json_obj(body)?;
    check_strict_keys(&obj, &["mutationId"])?;
    check_hiring_uuid(obj.get("mutationId").and_then(Value::as_str).unwrap_or(""))
}

pub fn parse_single_query<'a>(
    req: &'a HttpRequest,
    key: &str,
) -> Result<Option<&'a str>, ApiError> {
    match req.query.get(key) {
        None => Ok(None),
        Some(vals) if vals.len() == 1 => Ok(Some(vals[0].as_str())),
        Some(_) => Err(bad_input()),
    }
}
