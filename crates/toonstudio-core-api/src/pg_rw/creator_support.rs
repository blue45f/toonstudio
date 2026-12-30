//! `public.creator_support_application`, `public.creator_support_offer` PG 17 직접 읽기/쓰기 쿼리.
//! 최소 권한 ACL (`scripts/feedback-database-contract.mjs`, `0072_creator_support_program.sql`):
//! 두 테이블 모두 `SELECT, INSERT, UPDATE` 전용 (`DELETE`·`TRUNCATE`·런타임 DDL 금지).

use std::collections::HashSet;

use serde::Serialize;
use serde_json::{json, Value};
use tokio_postgres::types::ToSql;
use tokio_postgres::Row;
use url::Url;

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_read_queries::is_active_account_status;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const CONSENT_VERSION: &str = "creator-support-2026-09-18";
pub const OFFER_RATE_WINDOW_MS: u64 = 24 * 60 * 60 * 1000;
pub const MAX_OFFERS_PER_PROJECT_PER_DAY: i32 = 5;
pub const MAX_BUDGET_WON: i32 = 100_000_000;

pub const CATEGORIES: &[&str] = &["student", "amateur", "emerging"];
pub const AGE_BANDS: &[&str] = &["adult", "youth_14_18", "under14_guardian"];
pub const STATUSES: &[&str] = &["submitted", "reviewing", "approved", "rejected", "on_hold"];
pub const NEEDS: &[&str] = &[
    "operating_cost", "materials_equipment", "software_license", "mentorship",
    "portfolio_feedback", "collaboration", "opportunity", "sponsorship",
];
pub const OFFER_TYPES: &[&str] = &[
    "mentorship", "equipment", "software_license", "portfolio_feedback",
    "collaboration", "opportunity", "sponsorship",
];
pub const PAYOUT_STATUSES: &[&str] = &[
    "not_ready", "contract_required", "kyc_required", "ready", "blocked",
];

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const VALID_SESSION_REQUIRED_MSG: &str = "유효한 로그인 세션이 필요해요.";
pub const OPERATOR_REQUIRED_MSG: &str = "운영자 권한이 필요해요.";
pub const PROJECT_NOT_FOUND_MSG: &str = "지원 프로젝트를 찾을 수 없어요.";
pub const APPROVED_EXISTS_MSG: &str =
    "이미 승인된 지원 프로젝트가 있어요. 변경이 필요하면 운영자에게 문의해 주세요.";
pub const SELF_OFFER_FORBIDDEN_MSG: &str = "자신의 프로젝트에는 지원 제안을 보낼 수 없어요.";
pub const OFFER_RATE_LIMITED_MSG: &str =
    "같은 프로젝트에 지원 제안을 너무 자주 보내고 있어요. 내일 다시 시도해 주세요.";
pub const PAYOUT_NOT_READY_MSG: &str =
    "금전 후원은 지급대행 계약·보안키·KYC 준비가 모두 확인된 뒤에만 열 수 있어요.";
const INVALID_APPLICATION_MSG: &str = "지원 프로그램 신청 내용을 확인해 주세요.";
const INVALID_OFFER_MSG: &str = "지원 제안 내용을 확인해 주세요.";
const INVALID_STATUS_MSG: &str = "지원 프로젝트 상태를 확인해 주세요.";
const INVALID_PAYOUT_STATUS_MSG: &str = "정산 준비 상태를 확인해 주세요.";
const INVALID_REVIEW_MSG: &str = "검토 내용을 확인해 주세요.";

const CHECK_ACTIVE_USER_SQL: &str = r#"SELECT COALESCE(NULLIF(BTRIM("status"::text), ''), 'active') FROM "user" WHERE "id" = $1::text LIMIT 1"#;
const CHECK_OPERATOR_SQL: &str = r#"SELECT 1 FROM "user" WHERE "id" = $1::text AND "status" = 'active' AND LOWER("role") IN ('admin', 'operator') LIMIT 1"#;

const LIST_PUBLIC_PROJECTS_SQL: &str = r#"SELECT a.id, a."creatorId", u.name, a.category, a.title, a.story, a."intendedUse", a."supportNeeds", a."portfolioUrl", a."estimatedBudgetWon", a."monetarySupportEnabled", a."payoutStatus", to_char((a."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.creator_support_application a LEFT JOIN "user" u ON u.id = a."creatorId" WHERE a.status = 'approved' AND ($1::text IS NULL OR a.category = $1::text) ORDER BY a."updatedAt" DESC LIMIT 100"#;
const GET_PUBLIC_PROJECT_SQL: &str = r#"SELECT a.id, a."creatorId", u.name, a.category, a.title, a.story, a."intendedUse", a."supportNeeds", a."portfolioUrl", a."estimatedBudgetWon", a."monetarySupportEnabled", a."payoutStatus", to_char((a."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.creator_support_application a LEFT JOIN "user" u ON u.id = a."creatorId" WHERE a.id = $1::text AND a.status = 'approved' LIMIT 1"#;
const GET_MY_APPLICATION_SQL: &str = r#"SELECT id, "creatorId", category, "ageBand", "applicantRole", title, story, "intendedUse", "supportNeeds", "portfolioUrl", "estimatedBudgetWon", "guardianConfirmed", "consentVersion", status, "reviewNote", "reviewedBy", CASE WHEN "reviewedAt" IS NULL THEN NULL ELSE to_char(("reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, "monetarySupportEnabled", "payoutStatus", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.creator_support_application WHERE "creatorId" = $1::text ORDER BY "updatedAt" DESC LIMIT 1"#;
const ADVISORY_LOCK_APPLY_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtext('creator_support_apply:' || $1::text))"#;
const SELECT_LATEST_APPLICATION_STATUS_SQL: &str = r#"SELECT id, status FROM public.creator_support_application WHERE "creatorId" = $1::text ORDER BY "updatedAt" DESC LIMIT 1"#;
const UPDATE_APPLICATION_SQL: &str = r#"UPDATE public.creator_support_application SET category = $2::text, "ageBand" = $3::text, "applicantRole" = $4::text, title = $5::text, story = $6::text, "intendedUse" = $7::text, "supportNeeds" = $8::jsonb, "portfolioUrl" = $9::text, "estimatedBudgetWon" = $10::int4, "guardianConfirmed" = $11::boolean, "consentVersion" = $12::text, status = 'submitted', "reviewNote" = '', "reviewedBy" = NULL, "reviewedAt" = NULL, "updatedAt" = $13::text::timestamptz WHERE id = $1::text RETURNING id, "creatorId", category, "ageBand", "applicantRole", title, story, "intendedUse", "supportNeeds", "portfolioUrl", "estimatedBudgetWon", "guardianConfirmed", "consentVersion", status, "reviewNote", "reviewedBy", CASE WHEN "reviewedAt" IS NULL THEN NULL ELSE to_char(("reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, "monetarySupportEnabled", "payoutStatus", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_APPLICATION_SQL: &str = r#"INSERT INTO public.creator_support_application (id, "creatorId", category, "ageBand", "applicantRole", title, story, "intendedUse", "supportNeeds", "portfolioUrl", "estimatedBudgetWon", "guardianConfirmed", "consentVersion", status, "reviewNote", "reviewedBy", "reviewedAt", "monetarySupportEnabled", "payoutStatus", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, $10::text, $11::int4, $12::boolean, $13::text, 'submitted', '', NULL, NULL, false, 'not_ready', $14::text::timestamptz, $14::text::timestamptz) RETURNING id, "creatorId", category, "ageBand", "applicantRole", title, story, "intendedUse", "supportNeeds", "portfolioUrl", "estimatedBudgetWon", "guardianConfirmed", "consentVersion", status, "reviewNote", "reviewedBy", CASE WHEN "reviewedAt" IS NULL THEN NULL ELSE to_char(("reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, "monetarySupportEnabled", "payoutStatus", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_APPROVED_PROJECT_OWNER_SQL: &str = r#"SELECT id, "creatorId" FROM public.creator_support_application WHERE id = $1::text AND status = 'approved' LIMIT 1"#;
const ADVISORY_LOCK_OFFER_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtext('creator_support_offer:' || $1::text), hashtext($2::text))"#;
const COUNT_RECENT_OFFERS_SQL: &str = r#"SELECT count(*)::int4 FROM public.creator_support_offer WHERE "applicationId" = $1::text AND "supporterId" = $2::text AND "createdAt" >= $3::text::timestamptz"#;
const INSERT_OFFER_SQL: &str = r#"INSERT INTO public.creator_support_offer (id, "applicationId", "supporterId", type, message, "contactEmail", "consentVersion", status, "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, 'new', $8::text::timestamptz, $8::text::timestamptz)"#;
const LIST_MY_OFFERS_SQL: &str = r#"SELECT o.id, o."applicationId", o."supporterId", o.type, o.message, o."contactEmail", o.status, to_char((o."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), a.title FROM public.creator_support_offer o INNER JOIN public.creator_support_application a ON a.id = o."applicationId" WHERE a."creatorId" = $1::text ORDER BY o."createdAt" DESC LIMIT 200"#;
const LIST_ADMIN_APPLICATIONS_SQL: &str = r#"SELECT a.id, a."creatorId", a.category, a."ageBand", a."applicantRole", a.title, a.story, a."intendedUse", a."supportNeeds", a."portfolioUrl", a."estimatedBudgetWon", a."guardianConfirmed", a."consentVersion", a.status, a."reviewNote", a."reviewedBy", CASE WHEN a."reviewedAt" IS NULL THEN NULL ELSE to_char((a."reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, a."monetarySupportEnabled", a."payoutStatus", to_char((a."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((a."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), u.name, u.email FROM public.creator_support_application a LEFT JOIN "user" u ON u.id = a."creatorId" WHERE ($1::text IS NULL OR a.status = $1::text) ORDER BY a."updatedAt" DESC LIMIT 300"#;
const REVIEW_APPLICATION_SQL: &str = r#"UPDATE public.creator_support_application SET status = $2::text, "reviewNote" = $3::text, "reviewedBy" = $4::text, "reviewedAt" = $5::text::timestamptz, "payoutStatus" = $6::text, "monetarySupportEnabled" = $7::boolean, "updatedAt" = $5::text::timestamptz WHERE id = $1::text RETURNING id, "creatorId", category, "ageBand", "applicantRole", title, story, "intendedUse", "supportNeeds", "portfolioUrl", "estimatedBudgetWon", "guardianConfirmed", "consentVersion", status, "reviewNote", "reviewedBy", CASE WHEN "reviewedAt" IS NULL THEN NULL ELSE to_char(("reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, "monetarySupportEnabled", "payoutStatus", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PayoutConfig {
    pub requested: bool,
    pub ready: bool,
    pub disabled_reason: Option<&'static str>,
}

impl PayoutConfig {
    pub fn resolve() -> Self {
        Self::resolve_with(|key| std::env::var(key).ok())
    }

    pub fn resolve_with<F: Fn(&str) -> Option<String>>(get: F) -> Self {
        let env = |key: &str| get(key).unwrap_or_default();
        let requested = env("CREATOR_SUPPORT_PAYOUTS_ENABLED").trim().eq_ignore_ascii_case("true");
        let disabled_reason = if !requested {
            Some("disabled")
        } else if env("TOSS_PAYMENTS_SECRET_KEY").trim().is_empty() {
            Some("missing-payment-secret")
        } else if !is_valid_security_key(env("TOSS_PAYOUTS_SECURITY_KEY").trim()) {
            Some("missing-security-key")
        } else if env("PRODUCTION_INTEGRATION_COST_POLICY") != "explicit-cost-enabled" {
            Some("cost-policy-disabled")
        } else {
            None
        };
        Self { requested, ready: disabled_reason.is_none(), disabled_reason }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedApplicationInput {
    pub category: String, pub age_band: String, pub applicant_role: String,
    pub title: String, pub story: String, pub intended_use: String,
    pub support_needs: Vec<String>, pub portfolio_url: String,
    pub estimated_budget_won: i32, pub guardian_confirmed: bool,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedOfferInput { pub offer_type: String, pub message: String, pub contact_email: String }
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OfferParseResult { SpamHoneypot, Valid(ValidatedOfferInput) }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedReviewInput {
    pub status: String, pub review_note: String, pub payout_status: String, pub monetary_support_enabled: bool,
}
#[derive(Debug, Clone, PartialEq)]
pub enum AdminReviewOutcome { Updated(Value), PayoutNotReady }
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ErrorContext { Read, ApplicationWrite, OfferWrite }
enum SupportExec<'a, 'b> { Client(&'a PgRwClient<'b>), Tx(&'a deadpool_postgres::Transaction<'b>) }
impl SupportExec<'_, '_> {
    async fn query_opt(&self, sql: &str, params: &[&(dyn ToSql + Sync)]) -> Result<Option<Row>, tokio_postgres::Error> {
        match self { Self::Client(c) => c.query_opt(sql, params).await, Self::Tx(tx) => tx.query_opt(sql, params).await }
    }
}

pub fn is_valid_security_key(s: &str) -> bool { s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()) }
pub fn clip_utf16(s: &str, max: usize) -> String {
    let mut used = 0;
    s.chars().take_while(|c| { used += c.len_utf16(); used <= max }).collect()
}
pub fn safe_string(s: &str, max: usize) -> String { clip_utf16(s.trim(), max) }
pub fn clean_text(v: &Value, max: usize) -> String {
    let Some(s) = v.as_str() else { return String::new(); };
    clip_utf16(&s.split_whitespace().take(max).collect::<Vec<_>>().join(" "), max)
}
pub fn is_valid_contact_email(email: &str) -> bool {
    !email.chars().any(char::is_whitespace) && email.split_once('@').is_some_and(|(local, domain)| {
        !local.is_empty() && !domain.contains('@') && domain.match_indices('.').any(|(i, _)| i > 0 && i + 1 < domain.len())
    })
}
fn reject_nul(value: &str, message: &str) -> Result<(), PgRwError> {
    if value.contains('\0') { Err(PgRwError::BadRequest(message.into())) } else { Ok(()) }
}
fn pick_choice<'a>(v: &'a Value, choices: &[&str], message: &str) -> Result<&'a str, PgRwError> {
    v.as_str().filter(|s| choices.contains(s)).ok_or_else(|| PgRwError::BadRequest(message.into()))
}

fn parse_budget_won(v: &Value) -> Result<i32, PgRwError> {
    let parsed = match v {
        Value::Null => Some(0.0),
        Value::String(s) if s.trim().is_empty() => Some(0.0),
        Value::String(s) => s.trim().parse::<f64>().ok(),
        Value::Number(_) => v.as_f64(),
        _ => None,
    };
    let Some(num) = parsed.filter(|n| n.is_finite() && (0.0..=f64::from(MAX_BUDGET_WON)).contains(n) && n.fract() == 0.0) else {
        return Err(PgRwError::BadRequest("예상 필요 비용을 확인해 주세요.".into()));
    };
    Ok(num as i32)
}

pub fn parse_application_input(body: &Value) -> Result<ValidatedApplicationInput, PgRwError> {
    if !body.is_object() { return Err(PgRwError::BadRequest(INVALID_APPLICATION_MSG.into())); }
    let category = pick_choice(&body["category"], CATEGORIES, "창작자 유형을 확인해 주세요.")?;
    let age_band = pick_choice(&body["ageBand"], AGE_BANDS, "연령 구분을 확인해 주세요.")?;
    let guardian = body["applicantRole"] == "guardian";
    let confirmed = body["guardianConfirmed"] == true;
    if age_band == "under14_guardian" && !(guardian && confirmed) {
        return Err(PgRwError::BadRequest("만 14세 미만 신청은 법정대리인이 직접 신청하고 동의해야 해요.".into()));
    }
    if age_band == "youth_14_18" && !confirmed {
        return Err(PgRwError::BadRequest("미성년 창작자 지원은 보호자 확인이 필요해요.".into()));
    }
    if body["consentAccepted"] != true {
        return Err(PgRwError::BadRequest("지원 프로그램 운영 및 연락 안내에 동의해 주세요.".into()));
    }
    let (title, story, intended_use) = (
        clean_text(&body["title"], 120),
        clean_text(&body["story"], 3000),
        clean_text(&body["intendedUse"], 2000),
    );
    if title.encode_utf16().count() < 3 || story.encode_utf16().count() < 20 || intended_use.encode_utf16().count() < 10 {
        return Err(PgRwError::BadRequest("프로젝트 제목과 소개, 필요한 지원 설명을 충분히 입력해 주세요.".into()));
    }
    let mut seen = HashSet::new();
    let support_needs: Vec<String> = body["supportNeeds"]
        .as_array().into_iter().flatten().filter_map(Value::as_str)
        .filter(|s| NEEDS.contains(s) && seen.insert(*s)).map(String::from).collect();
    if support_needs.is_empty() {
        return Err(PgRwError::BadRequest("필요한 지원 유형을 하나 이상 선택해 주세요.".into()));
    }
    let estimated_budget_won = parse_budget_won(&body["estimatedBudgetWon"])?;
    let raw_url = clean_text(&body["portfolioUrl"], 500);
    let portfolio_url = if raw_url.is_empty() {
        raw_url
    } else {
        Url::parse(&raw_url).ok()
            .filter(|u| u.scheme() == "https" && u.username().is_empty() && u.password().is_none())
            .map(|u| u.to_string()).filter(|s| s.chars().count() <= 500)
            .ok_or_else(|| PgRwError::BadRequest("포트폴리오 주소는 안전한 HTTPS 주소만 사용할 수 있어요.".into()))?
    };
    for s in [&title, &story, &intended_use, &portfolio_url] { reject_nul(s, INVALID_APPLICATION_MSG)?; }
    Ok(ValidatedApplicationInput {
        category: category.into(),
        age_band: age_band.into(),
        applicant_role: if guardian { "guardian" } else { "self" }.into(),
        title, story, intended_use, support_needs, portfolio_url,
        estimated_budget_won, guardian_confirmed: confirmed,
    })
}

pub fn parse_offer_input(body: &Value) -> Result<OfferParseResult, PgRwError> {
    if !body.is_object() { return Err(PgRwError::BadRequest(INVALID_OFFER_MSG.into())); }
    if !clean_text(&body["website"], 300).is_empty() { return Ok(OfferParseResult::SpamHoneypot); }
    let offer_type = pick_choice(&body["type"], OFFER_TYPES, "지원 제안 유형을 확인해 주세요.")?;
    let message = clean_text(&body["message"], 2000);
    if message.encode_utf16().count() < 10 {
        return Err(PgRwError::BadRequest("지원 제안 내용을 10자 이상 입력해 주세요.".into()));
    }
    let contact_email = clean_text(&body["contactEmail"], 254).to_lowercase();
    if !is_valid_contact_email(&contact_email) {
        return Err(PgRwError::BadRequest("연락받을 이메일을 확인해 주세요.".into()));
    }
    if body["consentAccepted"] != true {
        return Err(PgRwError::BadRequest("연락 정보 전달 안내에 동의해 주세요.".into()));
    }
    reject_nul(&message, INVALID_OFFER_MSG)?;
    reject_nul(&contact_email, INVALID_OFFER_MSG)?;
    Ok(OfferParseResult::Valid(ValidatedOfferInput { offer_type: offer_type.into(), message, contact_email }))
}

pub fn parse_review_input(body: &Value) -> Result<ValidatedReviewInput, PgRwError> {
    if !body.is_object() { return Err(PgRwError::BadRequest(INVALID_REVIEW_MSG.into())); }
    let status = pick_choice(&body["status"], STATUSES, INVALID_STATUS_MSG)?;
    let payout_status = body["payoutStatus"].as_str().map(|s| safe_string(s, 40))
        .filter(|s| !s.is_empty()).unwrap_or_else(|| "not_ready".into());
    if !PAYOUT_STATUSES.contains(&payout_status.as_str()) {
        return Err(PgRwError::BadRequest(INVALID_PAYOUT_STATUS_MSG.into()));
    }
    let review_note = body["reviewNote"].as_str().map(|s| safe_string(s, 1000)).unwrap_or_default();
    reject_nul(&review_note, INVALID_REVIEW_MSG)?;
    Ok(ValidatedReviewInput {
        status: status.into(), review_note, payout_status,
        monetary_support_enabled: body["monetarySupportEnabled"] == true,
    })
}

fn should_update_existing_status(status: &str) -> bool { matches!(status, "submitted" | "reviewing" | "on_hold") }
fn is_payout_enable_blocked(monetary_requested: bool, payout_status: &str, config: &PayoutConfig) -> bool { monetary_requested && (payout_status != "ready" || !config.ready) }
fn is_offer_rate_limited(recent_count: i32) -> bool { recent_count >= MAX_OFFERS_PER_PROJECT_PER_DAY }
fn map_pg_sqlstate(code: &str, constraint: Option<&str>, ctx: ErrorContext, redacted: String) -> PgRwError {
    match code {
        "22P02" | "22P05" | "22021" | "23514" => PgRwError::BadRequest(match ctx {
            ErrorContext::OfferWrite => INVALID_OFFER_MSG,
            ErrorContext::ApplicationWrite => INVALID_APPLICATION_MSG,
            ErrorContext::Read => INVALID_STATUS_MSG,
        }.into()),
        "23503" if ctx == ErrorContext::OfferWrite && constraint.is_some_and(|c| c.to_ascii_lowercase().contains("application")) => {
            PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into())
        }
        "23503" => PgRwError::Forbidden(VALID_SESSION_REQUIRED_MSG.into()),
        _ => PgRwError::Unavailable(redacted),
    }
}
fn map_pg_error(err: tokio_postgres::Error, ctx: ErrorContext) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    match err.as_db_error() {
        Some(d) => map_pg_sqlstate(d.code().code(), d.constraint(), ctx, redacted),
        None => PgRwError::Unavailable(redacted),
    }
}
fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}
fn public_project_from_row(row: &Row, payout: &PayoutConfig) -> Result<Value, PgRwError> {
    let creator_name_raw: Option<String> = row.try_get(2).map_err(decode_err)?;
    let support_needs = match row.try_get::<_, Option<Value>>(7).map_err(decode_err)? { Some(v @ Value::Array(_)) => v, _ => json!([]) };
    let budget: i32 = row.try_get(9).map_err(decode_err)?;
    let monetary_flag: bool = row.try_get(10).map_err(decode_err)?;
    let payout_status: String = row.try_get(11).map_err(decode_err)?;
    let creator_name = creator_name_raw.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("ToonStudio Creator");
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?, "creatorId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "creatorName": creator_name, "category": row.try_get::<_, String>(3).map_err(decode_err)?,
        "title": row.try_get::<_, String>(4).map_err(decode_err)?, "story": row.try_get::<_, String>(5).map_err(decode_err)?,
        "intendedUse": row.try_get::<_, String>(6).map_err(decode_err)?, "supportNeeds": support_needs,
        "portfolioUrl": row.try_get::<_, String>(8).map_err(decode_err)?, "estimatedBudgetWon": budget,
        "monetarySupportEnabled": payout.ready && payout_status == "ready" && monetary_flag,
        "createdAt": row.try_get::<_, String>(12).map_err(decode_err)?,
    }))
}
fn application_from_row(row: &Row) -> Result<Value, PgRwError> {
    let support_needs = match row.try_get::<_, Option<Value>>(8).map_err(decode_err)? { Some(v @ Value::Array(_)) => v, _ => json!([]) };
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?, "creatorId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "category": row.try_get::<_, String>(2).map_err(decode_err)?, "ageBand": row.try_get::<_, String>(3).map_err(decode_err)?,
        "applicantRole": row.try_get::<_, String>(4).map_err(decode_err)?, "title": row.try_get::<_, String>(5).map_err(decode_err)?,
        "story": row.try_get::<_, String>(6).map_err(decode_err)?, "intendedUse": row.try_get::<_, String>(7).map_err(decode_err)?,
        "supportNeeds": support_needs, "portfolioUrl": row.try_get::<_, String>(9).map_err(decode_err)?,
        "estimatedBudgetWon": row.try_get::<_, i32>(10).map_err(decode_err)?, "guardianConfirmed": row.try_get::<_, bool>(11).map_err(decode_err)?,
        "consentVersion": row.try_get::<_, String>(12).map_err(decode_err)?, "status": row.try_get::<_, String>(13).map_err(decode_err)?,
        "reviewNote": row.try_get::<_, String>(14).map_err(decode_err)?, "reviewedBy": row.try_get::<_, Option<String>>(15).map_err(decode_err)?,
        "reviewedAt": row.try_get::<_, Option<String>>(16).map_err(decode_err)?, "monetarySupportEnabled": row.try_get::<_, bool>(17).map_err(decode_err)?,
        "payoutStatus": row.try_get::<_, String>(18).map_err(decode_err)?, "createdAt": row.try_get::<_, String>(19).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(20).map_err(decode_err)?,
    }))
}

async fn require_user(exec: &SupportExec<'_, '_>, actor_id: &str) -> Result<String, PgRwError> {
    let uid = safe_string(actor_id, 200);
    if uid.is_empty() { return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.into())); }
    reject_nul(&uid, VALID_SESSION_REQUIRED_MSG)?;
    let Some(row) = exec.query_opt(CHECK_ACTIVE_USER_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))? else {
        return Err(PgRwError::Forbidden(VALID_SESSION_REQUIRED_MSG.into()));
    };
    let status: String = row.try_get(0).map_err(decode_err)?;
    if !is_active_account_status(&status) { return Err(PgRwError::Forbidden(VALID_SESSION_REQUIRED_MSG.into())); }
    Ok(uid)
}

async fn require_operator(exec: &SupportExec<'_, '_>, actor_id: &str) -> Result<String, PgRwError> {
    let uid = safe_string(actor_id, 200);
    if uid.is_empty() || uid.contains('\0') { return Err(PgRwError::Forbidden(OPERATOR_REQUIRED_MSG.into())); }
    if exec.query_opt(CHECK_OPERATOR_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?.is_none() {
        return Err(PgRwError::Forbidden(OPERATOR_REQUIRED_MSG.into()));
    }
    Ok(uid)
}

pub fn list_public_projects(pool: &PgRwPool, category_value: Option<&str>) -> Result<Value, PgRwError> {
    let category = category_value.filter(|v| CATEGORIES.contains(v)).map(str::to_string);
    let payout = PayoutConfig::resolve();
    pool.with_query_client(move |client| Box::pin(async move {
        let cat_param = category.as_deref();
        let rows = client.query(LIST_PUBLIC_PROJECTS_SQL, &[&cat_param]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?;
        let mut items = Vec::with_capacity(rows.len());
        for row in &rows { items.push(public_project_from_row(row, &payout)?); }
        Ok(json!({ "items": items, "monetarySupport": payout }))
    }))
}

pub fn get_public_project(pool: &PgRwPool, id_value: &str) -> Result<Value, PgRwError> {
    let id = safe_string(id_value, 100);
    if id.is_empty() || id.contains('\0') { return Err(PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into())); }
    let payout = PayoutConfig::resolve();
    pool.with_query_client(move |client| Box::pin(async move {
        let Some(row) = client.query_opt(GET_PUBLIC_PROJECT_SQL, &[&id]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))? else {
            return Err(PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into()));
        };
        public_project_from_row(&row, &payout)
    }))
}

pub fn get_my_application(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| Box::pin(async move {
        let exec = SupportExec::Client(&client);
        let uid = require_user(&exec, &actor).await?;
        let row = client.query_opt(GET_MY_APPLICATION_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?;
        let item = match row.as_ref() { Some(r) => Some(application_from_row(r)?), None => None };
        Ok(json!({ "item": item }))
    }))
}

pub fn submit_application(pool: &PgRwPool, actor_id: &str, input: ValidatedApplicationInput) -> Result<Value, PgRwError> {
    let (actor, new_id, now_iso) = (actor_id.to_string(), random_uuid_v4(), format_iso8601_utc(unix_timestamp_ms()));
    let needs_json = Value::Array(input.support_needs.into_iter().map(Value::String).collect());
    let budget_i32: i32 = input.estimated_budget_won;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let uid = require_user(&SupportExec::Tx(tx), &actor).await?;
        tx.execute(ADVISORY_LOCK_APPLY_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::ApplicationWrite))?;
        if let Some(row) = tx.query_opt(SELECT_LATEST_APPLICATION_STATUS_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::ApplicationWrite))? {
            let existing_id: String = row.try_get(0).map_err(decode_err)?;
            let existing_status: String = row.try_get(1).map_err(decode_err)?;
            if should_update_existing_status(&existing_status) {
                let updated = tx.query_one(
                    UPDATE_APPLICATION_SQL,
                    &[&existing_id, &input.category, &input.age_band, &input.applicant_role, &input.title, &input.story, &input.intended_use, &needs_json, &input.portfolio_url, &budget_i32, &input.guardian_confirmed, &CONSENT_VERSION, &now_iso],
                ).await.map_err(|e| map_pg_error(e, ErrorContext::ApplicationWrite))?;
                return Ok(json!({ "item": application_from_row(&updated)?, "updated": true }));
            }
            if existing_status == "approved" { return Err(PgRwError::BadRequest(APPROVED_EXISTS_MSG.into())); }
        }
        let created = tx.query_one(
            INSERT_APPLICATION_SQL,
            &[&new_id, &uid, &input.category, &input.age_band, &input.applicant_role, &input.title, &input.story, &input.intended_use, &needs_json, &input.portfolio_url, &budget_i32, &input.guardian_confirmed, &CONSENT_VERSION, &now_iso],
        ).await.map_err(|e| map_pg_error(e, ErrorContext::ApplicationWrite))?;
        Ok(json!({ "item": application_from_row(&created)?, "updated": false }))
    }))
}

pub fn submit_offer(pool: &PgRwPool, actor_id: &str, application_id_value: &str, parsed: OfferParseResult) -> Result<Value, PgRwError> {
    let (actor, app_id, offer_id) = (actor_id.to_string(), safe_string(application_id_value, 100), random_uuid_v4());
    let now_ms = unix_timestamp_ms();
    let (now_iso, cutoff_iso) = (format_iso8601_utc(now_ms), format_iso8601_utc(now_ms.saturating_sub(OFFER_RATE_WINDOW_MS)));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let uid = require_user(&SupportExec::Tx(tx), &actor).await?;
        let OfferParseResult::Valid(input) = parsed else { return Ok(crate::http_types::json_received()); };
        if app_id.is_empty() || app_id.contains('\0') { return Err(PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into())); }
        let Some(project) = tx.query_opt(SELECT_APPROVED_PROJECT_OWNER_SQL, &[&app_id]).await.map_err(|e| map_pg_error(e, ErrorContext::OfferWrite))? else {
            return Err(PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into()));
        };
        let creator_id: String = project.try_get(1).map_err(decode_err)?;
        if creator_id == uid { return Err(PgRwError::BadRequest(SELF_OFFER_FORBIDDEN_MSG.into())); }
        tx.execute(ADVISORY_LOCK_OFFER_SQL, &[&app_id, &uid]).await.map_err(|e| map_pg_error(e, ErrorContext::OfferWrite))?;
        let count_row = tx.query_one(COUNT_RECENT_OFFERS_SQL, &[&app_id, &uid, &cutoff_iso]).await.map_err(|e| map_pg_error(e, ErrorContext::OfferWrite))?;
        let recent_count: i32 = count_row.try_get(0).map_err(decode_err)?;
        if is_offer_rate_limited(recent_count) { return Err(PgRwError::RateLimited(OFFER_RATE_LIMITED_MSG.into())); }
        tx.execute(
            INSERT_OFFER_SQL,
            &[&offer_id, &app_id, &uid, &input.offer_type, &input.message, &input.contact_email, &CONSENT_VERSION, &now_iso],
        ).await.map_err(|e| map_pg_error(e, ErrorContext::OfferWrite))?;
        Ok(crate::http_types::json_received())
    }))
}

pub fn list_my_offers(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| Box::pin(async move {
        let exec = SupportExec::Client(&client);
        let uid = require_user(&exec, &actor).await?;
        let rows = client.query(LIST_MY_OFFERS_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?;
        let mut items = Vec::with_capacity(rows.len());
        for r in &rows {
            items.push(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "applicationId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "supporterId": r.try_get::<_, String>(2).map_err(decode_err)?,
                "type": r.try_get::<_, String>(3).map_err(decode_err)?,
                "message": r.try_get::<_, String>(4).map_err(decode_err)?,
                "contactEmail": r.try_get::<_, String>(5).map_err(decode_err)?,
                "status": r.try_get::<_, String>(6).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
                "projectTitle": r.try_get::<_, String>(8).map_err(decode_err)?,
            }));
        }
        Ok(json!({ "items": items }))
    }))
}

pub fn ensure_operator(pool: &PgRwPool, actor_id: &str) -> Result<(), PgRwError> {
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| Box::pin(async move {
        let exec = SupportExec::Client(&client);
        require_operator(&exec, &actor).await.map(|_| ())
    }))
}

pub fn list_applications_for_admin(pool: &PgRwPool, actor_id: &str, status_value: Option<&str>) -> Result<Value, PgRwError> {
    let actor = actor_id.to_string();
    let status_raw = status_value.map(str::to_string);
    let payout = PayoutConfig::resolve();
    pool.with_query_client(move |client| Box::pin(async move {
        let exec = SupportExec::Client(&client);
        let _ = require_operator(&exec, &actor).await?;
        let status = match status_raw.as_deref() {
            None | Some("") => None,
            Some(s) if STATUSES.contains(&s) => Some(s),
            Some(_) => return Err(PgRwError::BadRequest(INVALID_STATUS_MSG.into())),
        };
        let rows = client.query(LIST_ADMIN_APPLICATIONS_SQL, &[&status]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?;
        let mut items = Vec::with_capacity(rows.len());
        for row in &rows {
            let mut item = application_from_row(row)?;
            item["creatorName"] = json!(row.try_get::<_, Option<String>>(21).map_err(decode_err)?);
            item["creatorEmail"] = json!(row.try_get::<_, Option<String>>(22).map_err(decode_err)?);
            items.push(item);
        }
        Ok(json!({ "items": items, "payout": payout }))
    }))
}

pub fn review_application_for_admin(pool: &PgRwPool, actor_id: &str, id_value: &str, input: ValidatedReviewInput) -> Result<AdminReviewOutcome, PgRwError> {
    let (actor, app_id) = (actor_id.to_string(), safe_string(id_value, 100));
    let (payout, now_iso) = (PayoutConfig::resolve(), format_iso8601_utc(unix_timestamp_ms()));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let operator = require_operator(&SupportExec::Tx(tx), &actor).await?;
        if is_payout_enable_blocked(input.monetary_support_enabled, &input.payout_status, &payout) {
            return Ok(AdminReviewOutcome::PayoutNotReady);
        }
        if app_id.is_empty() || app_id.contains('\0') { return Err(PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into())); }
        let Some(updated) = tx.query_opt(
            REVIEW_APPLICATION_SQL,
            &[&app_id, &input.status, &input.review_note, &operator, &now_iso, &input.payout_status, &input.monetary_support_enabled],
        ).await.map_err(|e| map_pg_error(e, ErrorContext::ApplicationWrite))? else {
            return Err(PgRwError::NotFound(PROJECT_NOT_FOUND_MSG.into()));
        };
        Ok(AdminReviewOutcome::Updated(json!({ "item": application_from_row(&updated)? })))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 16] = [
        CHECK_ACTIVE_USER_SQL, CHECK_OPERATOR_SQL, LIST_PUBLIC_PROJECTS_SQL, GET_PUBLIC_PROJECT_SQL,
        GET_MY_APPLICATION_SQL, ADVISORY_LOCK_APPLY_SQL, SELECT_LATEST_APPLICATION_STATUS_SQL,
        UPDATE_APPLICATION_SQL, INSERT_APPLICATION_SQL, SELECT_APPROVED_PROJECT_OWNER_SQL,
        ADVISORY_LOCK_OFFER_SQL, COUNT_RECENT_OFFERS_SQL, INSERT_OFFER_SQL, LIST_MY_OFFERS_SQL,
        LIST_ADMIN_APPLICATIONS_SQL, REVIEW_APPLICATION_SQL,
    ];

    #[test]
    fn sql_enforces_strict_acl_zero_ddl_utc_and_i32_budget_binding() {
        for sql in ALL_SQL {
            let u = sql.to_ascii_uppercase();
            for forbidden in ["DELETE ", "TRUNCATE ", "CREATE TABLE", "ALTER TABLE", "DROP TABLE", "DROP INDEX"] {
                assert!(!u.contains(forbidden), "forbidden SQL token {forbidden} in {sql}");
            }
        }
        assert!(CHECK_OPERATOR_SQL.contains(r#""status" = 'active'"#));
        assert!(CHECK_OPERATOR_SQL.contains(r#"LOWER("role") IN ('admin', 'operator')"#));
        assert!(LIST_PUBLIC_PROJECTS_SQL.contains(r#"ORDER BY a."updatedAt" DESC"#) && LIST_PUBLIC_PROJECTS_SQL.contains("LIMIT 100"));
        assert!(LIST_PUBLIC_PROJECTS_SQL.contains(r#"AT TIME ZONE 'UTC'"#));
        assert!(UPDATE_APPLICATION_SQL.contains(r#""estimatedBudgetWon" = $10::int4"#));
        assert!(UPDATE_APPLICATION_SQL.contains(r#"status = 'submitted'"#) && UPDATE_APPLICATION_SQL.contains(r#""reviewNote" = ''"#));
        assert!(UPDATE_APPLICATION_SQL.contains(r#""reviewedBy" = NULL"#) && UPDATE_APPLICATION_SQL.contains(r#""reviewedAt" = NULL"#));
        assert!(UPDATE_APPLICATION_SQL.contains("$13::text::timestamptz"));
        assert!(INSERT_APPLICATION_SQL.contains("$11::int4") && INSERT_APPLICATION_SQL.contains("$14::text::timestamptz"));
        assert!(COUNT_RECENT_OFFERS_SQL.contains("$3::text::timestamptz") && INSERT_OFFER_SQL.contains("$8::text::timestamptz"));
        assert!(LIST_MY_OFFERS_SQL.contains("INNER JOIN public.creator_support_application a") && LIST_MY_OFFERS_SQL.contains("LIMIT 200"));
        assert!(LIST_ADMIN_APPLICATIONS_SQL.contains(r#"LEFT JOIN "user" u"#) && LIST_ADMIN_APPLICATIONS_SQL.contains("LIMIT 300"));
        assert!(REVIEW_APPLICATION_SQL.contains("$5::text::timestamptz"));
    }

    #[test]
    fn validates_application_budget_i32_and_guardian_rules() {
        let base = json!({
            "category": "student", "ageBand": "adult", "applicantRole": "self",
            "title": "단편 웹툰 제작 지원",
            "story": "독립 단편 웹툰 1화를 완성해 포트폴리오로 연재 준비를 하고 싶습니다.",
            "intendedUse": "태블릿 펜촉 교체와 배경 자료 구매에 사용할 예정입니다.",
            "supportNeeds": ["materials_equipment", "materials_equipment", "mentorship"],
            "portfolioUrl": "https://example.com/portfolio", "estimatedBudgetWon": "500000",
            "guardianConfirmed": false, "consentAccepted": true,
        });
        let parsed = parse_application_input(&base).unwrap();
        let budget: i32 = parsed.estimated_budget_won;
        assert_eq!(budget, 500_000);
        assert_eq!(parsed.support_needs, vec!["materials_equipment", "mentorship"]);
        let mut max_budget = base.clone();
        max_budget["estimatedBudgetWon"] = json!(MAX_BUDGET_WON);
        assert_eq!(parse_application_input(&max_budget).unwrap().estimated_budget_won, 100_000_000_i32);
        for bad in [json!(-1), json!(100_000_001), json!(10.5), json!(true), json!("abc")] {
            let mut b = base.clone();
            b["estimatedBudgetWon"] = bad;
            assert!(matches!(parse_application_input(&b), Err(PgRwError::BadRequest(_))));
        }
        let mut youth = base.clone();
        youth["ageBand"] = json!("youth_14_18");
        assert!(matches!(parse_application_input(&youth), Err(PgRwError::BadRequest(_))));
        let mut under14 = base.clone();
        under14["ageBand"] = json!("under14_guardian");
        under14["guardianConfirmed"] = json!(true);
        assert!(matches!(parse_application_input(&under14), Err(PgRwError::BadRequest(_))));
        under14["applicantRole"] = json!("guardian");
        assert!(parse_application_input(&under14).is_ok());
        assert!(should_update_existing_status("submitted") && should_update_existing_status("reviewing") && should_update_existing_status("on_hold"));
        assert!(!should_update_existing_status("approved") && !should_update_existing_status("rejected"));
    }

    #[test]
    fn validates_offer_honeypot_rate_threshold_payout_guard_and_sqlstate() {
        assert_eq!(parse_offer_input(&json!({ "website": "https://bot.example" })).unwrap(), OfferParseResult::SpamHoneypot);
        let valid = parse_offer_input(&json!({
            "type": "mentorship", "message": "작품 구성과 연출 피드백 멘토링을 제안드려요.",
            "contactEmail": "Mentor@Example.COM", "consentAccepted": true, "website": "   ",
        })).unwrap();
        assert_eq!(valid, OfferParseResult::Valid(ValidatedOfferInput {
            offer_type: "mentorship".into(),
            message: "작품 구성과 연출 피드백 멘토링을 제안드려요.".into(),
            contact_email: "mentor@example.com".into(),
        }));
        assert!(!is_offer_rate_limited(4) && is_offer_rate_limited(5) && is_offer_rate_limited(9));
        let closed = PayoutConfig::resolve_with(|_| None);
        assert!(!closed.ready && closed.disabled_reason == Some("disabled") && is_payout_enable_blocked(true, "ready", &closed));
        let ready = PayoutConfig::resolve_with(|k| match k {
            "CREATOR_SUPPORT_PAYOUTS_ENABLED" => Some("true".into()),
            "TOSS_PAYMENTS_SECRET_KEY" => Some("sk_test".into()),
            "TOSS_PAYOUTS_SECURITY_KEY" => Some("a".repeat(64)),
            "PRODUCTION_INTEGRATION_COST_POLICY" => Some("explicit-cost-enabled".into()),
            _ => None,
        });
        assert!(ready.ready && ready.disabled_reason.is_none());
        assert!(is_payout_enable_blocked(true, "kyc_required", &ready));
        assert!(!is_payout_enable_blocked(true, "ready", &ready) && !is_payout_enable_blocked(false, "not_ready", &closed));
        assert!(matches!(map_pg_sqlstate("23514", None, ErrorContext::ApplicationWrite, "raw".into()), PgRwError::BadRequest(_)));
        assert!(matches!(map_pg_sqlstate("23503", Some("creator_support_offer_applicationId_fk"), ErrorContext::OfferWrite, "raw".into()), PgRwError::NotFound(_)));
        assert!(matches!(map_pg_sqlstate("23503", Some("creator_support_application_creatorId_fk"), ErrorContext::ApplicationWrite, "raw".into()), PgRwError::Forbidden(_)));
        assert!(matches!(map_pg_sqlstate("42P01", None, ErrorContext::Read, "redacted".into()), PgRwError::Unavailable(_)));
    }
}
