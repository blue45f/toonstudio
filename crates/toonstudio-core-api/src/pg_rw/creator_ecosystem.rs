#![forbid(unsafe_code)]
//! `creator_ecosystem` 4개 도메인 테이블 PostgreSQL 17 직접 읽기/쓰기 쿼리 (자동 DDL 금지).
//! 정본: `0074_creator_ecosystem.sql` 및 `CreatorEcosystemService` (도서관 소장 XML은 라우트 계층 유지).

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::types::{FromSql, ToSql};
use tokio_postgres::Row;
use url::Url;

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const PROPOSAL_RATE_WINDOW_MS: u64 = 24 * 60 * 60 * 1000;
pub const MAX_PROPOSALS_PER_TARGET_PER_DAY: i32 = 5;
pub const MAX_PROPOSAL_BUDGET_WON: i64 = 10_000_000_000;
pub const MAX_PROPOSAL_DURATION_MONTHS: i64 = 120;
pub const MAX_DIRECTORY_LIMIT: usize = 100;

pub const COLLABORATION_TYPES: [&str; 11] = [
    "goods", "video", "brand", "advertising", "publishing", "animation",
    "game", "popup_event", "overseas_license", "adaptation", "other",
];
pub const BUSINESS_VERIFICATION_STATUSES: [&str; 4] = ["draft", "pending", "verified", "rejected"];
pub const COLLABORATION_PROPOSAL_STATUSES: [&str; 5] = ["new", "reviewing", "accepted", "declined", "withdrawn"];
pub const PROPOSAL_CURRENCIES: [&str; 4] = ["KRW", "USD", "JPY", "EUR"];
pub const COLLECTION_OWNERSHIP_STATUSES: [&str; 6] = ["owned", "wanted", "borrowed", "lent", "sold", "lost"];
pub const COLLECTION_READ_STATUSES: [&str; 3] = ["unread", "reading", "read"];
pub const COLLECTION_EDITION_TYPES: [&str; 5] = ["standard", "limited", "first", "signed", "digital"];

const VALID_SESSION_REQUIRED_MSG: &str = "유효한 로그인 세션이 필요해요.";
const INVALID_PREF_MSG: &str = "제안 수신 설정을 확인해 주세요.";
const INVALID_BUSINESS_MSG: &str = "기업 정보를 확인해 주세요.";
const INVALID_PROPOSAL_MSG: &str = "협업 제안 내용을 확인해 주세요.";
const INVALID_PROPOSAL_TYPE_MSG: &str = "협업 제안 유형을 확인해 주세요.";
const INVALID_BUDGET_MSG: &str = "예산 범위를 확인해 주세요.";
const INVALID_COLLECTION_MSG: &str = "소장 도서 정보를 확인해 주세요.";
const INVALID_VERIFICATION_RESULT_MSG: &str = "기업 인증 결과를 확인해 주세요.";
const PROFILE_NOT_FOUND_MSG: &str = "기업 프로필을 찾을 수 없어요.";
const SELF_PROPOSAL_MSG: &str = "자신에게 협업 제안을 보낼 수 없어요.";
const TARGET_NOT_FOUND_MSG: &str = "제안을 받을 작가를 찾을 수 없어요.";
const PROPOSAL_NOT_FOUND_MSG: &str = "협업 제안을 찾을 수 없어요.";
const COLLECTION_NOT_FOUND_MSG: &str = "서재 항목을 찾을 수 없어요.";
const DUPLICATE_COLLECTION_MSG: &str = "이미 같은 ISBN·권차를 서재에 저장했어요.";

macro_rules! iso_utc { ($p:literal, $col:literal) => { concat!(r#"to_char(("#, $p, $col, r#" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#) }; }
macro_rules! iso_utc_opt { ($p:literal, $col:literal) => { concat!(r#"CASE WHEN "#, $p, $col, r#" IS NULL THEN NULL ELSE "#, iso_utc!($p, $col), r#" END"#) }; }
macro_rules! pref_cols { () => { concat!(r#""userId", "discoverable", "acceptedTypes", "acceptUnverified", "note", "#, iso_utc!("", r#""createdAt""#), ", ", iso_utc!("", r#""updatedAt""#)) }; }
macro_rules! profile_cols { ($p:literal) => { concat!($p, r#""userId", "#, $p, r#""organization", "#, $p, r#""website", "#, $p, r#""contactEmail", "#, $p, r#""evidenceNote", "#, $p, r#""verificationStatus", "#, $p, r#""reviewNote", "#, $p, r#""reviewedBy", "#, iso_utc_opt!($p, r#""reviewedAt""#), ", ", iso_utc!($p, r#""createdAt""#), ", ", iso_utc!($p, r#""updatedAt""#)) }; }
macro_rules! proposal_cols { ($p:literal) => { concat!($p, r#""id", "#, $p, r#""senderId", "#, $p, r#""targetCreatorId", "#, $p, r#""type", "#, $p, r#""organization", "#, $p, r#""contactEmail", "#, $p, r#""senderVerificationStatus", "#, $p, r#""title", "#, $p, r#""summary", "#, $p, r#""budgetMinWon", "#, $p, r#""budgetMaxWon", "#, $p, r#""currency", "#, $p, r#""territories", "#, $p, r#""exclusive", "#, $p, r#""durationMonths", "#, $p, r#""projectUrl", "#, $p, r#""rightsRequested", "#, $p, r#""status", "#, iso_utc!($p, r#""createdAt""#), ", ", iso_utc!($p, r#""updatedAt""#)) }; }
macro_rules! collection_cols { () => { concat!(r#""id", "userId", "isbn13", "title", "creator", "publisher", "volumeLabel", "coverUrl", "ownershipStatus", "readStatus", "editionType", "lentTo", "notes", "sourceProvider", "sourceUrl", "#, iso_utc!("", r#""createdAt""#), ", ", iso_utc!("", r#""updatedAt""#)) }; }

const CHECK_ACTIVE_USER_SQL: &str = r#"SELECT 1 FROM public."user" WHERE "id" = $1::text AND "status" = 'active' LIMIT 1"#;
const CHECK_OPERATOR_SQL: &str = r#"SELECT 1 FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND LOWER("role") IN ('admin', 'operator') LIMIT 1"#;
const LIST_DISCOVERABLE_CREATORS_SQL: &str = r#"SELECT p."userId", u."name", u."avatar", p."acceptedTypes", p."acceptUnverified", p."note" FROM public.creator_collaboration_preference p INNER JOIN public."user" u ON u."id" = p."userId" WHERE p."discoverable" = true AND u."status" = 'active' AND jsonb_typeof(p."acceptedTypes") = 'array' AND jsonb_array_length(p."acceptedTypes") > 0 AND ($1::text IS NULL OR p."acceptedTypes" @> jsonb_build_array($1::text)) AND ($2::boolean IS NULL OR p."acceptUnverified" = $2::boolean) ORDER BY p."updatedAt" DESC, p."userId" ASC LIMIT $3::int8"#;
const GET_PREFERENCE_SQL: &str = concat!("SELECT ", pref_cols!(), r#" FROM public.creator_collaboration_preference WHERE "userId" = $1::text LIMIT 1"#);
const UPSERT_PREFERENCE_SQL: &str = concat!(r#"INSERT INTO public.creator_collaboration_preference ("userId", "discoverable", "acceptedTypes", "acceptUnverified", "note", "createdAt", "updatedAt") VALUES ($1::text, $2::boolean, $3::jsonb, $4::boolean, $5::text, $6::text::timestamptz, $6::text::timestamptz) ON CONFLICT ("userId") DO UPDATE SET "discoverable" = EXCLUDED."discoverable", "acceptedTypes" = EXCLUDED."acceptedTypes", "acceptUnverified" = EXCLUDED."acceptUnverified", "note" = EXCLUDED."note", "updatedAt" = EXCLUDED."updatedAt" RETURNING "#, pref_cols!());
const ADVISORY_LOCK_PROFILE_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('creator-business-profile:' || $1::text, 0))"#;
const GET_BUSINESS_PROFILE_SQL: &str = concat!("SELECT ", profile_cols!(""), r#" FROM public.creator_business_profile WHERE "userId" = $1::text LIMIT 1"#);
const INSERT_BUSINESS_PROFILE_SQL: &str = concat!(r#"INSERT INTO public.creator_business_profile ("userId", "organization", "website", "contactEmail", "evidenceNote", "verificationStatus", "reviewNote", "reviewedBy", "reviewedAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, 'draft', '', NULL, NULL, $6::text::timestamptz, $6::text::timestamptz) RETURNING "#, profile_cols!(""));
const UPDATE_BUSINESS_PROFILE_SQL: &str = concat!(r#"UPDATE public.creator_business_profile SET "organization" = $2::text, "website" = $3::text, "contactEmail" = $4::text, "evidenceNote" = $5::text, "verificationStatus" = $6::text, "reviewNote" = $7::text, "reviewedBy" = $8::text, "reviewedAt" = $9::text::timestamptz, "updatedAt" = $10::text::timestamptz WHERE "userId" = $1::text RETURNING "#, profile_cols!(""));
const SUBMIT_BUSINESS_VERIFICATION_SQL: &str = concat!(r#"UPDATE public.creator_business_profile SET "verificationStatus" = 'pending', "reviewNote" = '', "reviewedBy" = NULL, "reviewedAt" = NULL, "updatedAt" = $2::text::timestamptz WHERE "userId" = $1::text RETURNING "#, profile_cols!(""));
const ADVISORY_LOCK_PROPOSAL_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('creator-ip-proposal:' || $1::text || ':' || $2::text, 0))"#;
const COUNT_RECENT_PROPOSALS_SQL: &str = r#"SELECT count(*)::int4 FROM public.creator_ip_proposal WHERE "senderId" = $1::text AND "targetCreatorId" = $2::text AND "createdAt" >= $3::text::timestamptz"#;
const INSERT_PROPOSAL_SQL: &str = concat!(r#"INSERT INTO public.creator_ip_proposal ("id", "senderId", "targetCreatorId", "type", "organization", "contactEmail", "senderVerificationStatus", "title", "summary", "budgetMinWon", "budgetMaxWon", "currency", "territories", "exclusive", "durationMonths", "projectUrl", "rightsRequested", "status", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::int8, $11::int8, $12::text, $13::jsonb, $14::boolean, $15::int4, $16::text, $17::jsonb, 'new', $18::text::timestamptz, $18::text::timestamptz) RETURNING "#, proposal_cols!(""));
const LIST_INBOX_PROPOSALS_SQL: &str = concat!("SELECT ", proposal_cols!("p."), r#", u."id", u."name", u."avatar" FROM public.creator_ip_proposal p LEFT JOIN public."user" u ON u."id" = p."senderId" WHERE p."targetCreatorId" = $1::text ORDER BY p."createdAt" DESC, p."id" DESC LIMIT 200"#);
const LIST_SENT_PROPOSALS_SQL: &str = concat!("SELECT ", proposal_cols!("p."), r#", u."id", u."name", u."avatar" FROM public.creator_ip_proposal p LEFT JOIN public."user" u ON u."id" = p."targetCreatorId" WHERE p."senderId" = $1::text ORDER BY p."createdAt" DESC, p."id" DESC LIMIT 200"#);
const LOCK_PROPOSAL_FOR_UPDATE_SQL: &str = r#"SELECT "id", "senderId", "targetCreatorId", "status" FROM public.creator_ip_proposal WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;
const UPDATE_PROPOSAL_STATUS_SQL: &str = concat!(r#"UPDATE public.creator_ip_proposal SET "status" = $2::text, "updatedAt" = $3::text::timestamptz WHERE "id" = $1::text RETURNING "#, proposal_cols!(""));
const LIST_COLLECTION_ITEMS_SQL: &str = concat!("SELECT ", collection_cols!(), r#" FROM public.creator_collection_item WHERE "userId" = $1::text ORDER BY "updatedAt" DESC, "id" DESC LIMIT 1000"#);
const ADVISORY_LOCK_COLLECTION_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('creator-collection-isbn:' || $1::text || ':' || $2::text || ':' || $3::text, 0))"#;
const CHECK_COLLECTION_DUPLICATE_SQL: &str = r#"SELECT 1 FROM public.creator_collection_item WHERE "userId" = $1::text AND "isbn13" = $2::text AND "volumeLabel" = $3::text LIMIT 1"#;
const INSERT_COLLECTION_ITEM_SQL: &str = concat!(r#"INSERT INTO public.creator_collection_item ("id", "userId", "isbn13", "title", "creator", "publisher", "volumeLabel", "coverUrl", "ownershipStatus", "readStatus", "editionType", "lentTo", "notes", "sourceProvider", "sourceUrl", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::text, $11::text, $12::text, $13::text, $14::text, $15::text, $16::text::timestamptz, $16::text::timestamptz) RETURNING "#, collection_cols!());
const LOCK_COLLECTION_ITEM_FOR_UPDATE_SQL: &str = concat!("SELECT ", collection_cols!(), r#" FROM public.creator_collection_item WHERE "id" = $1::text AND "userId" = $2::text LIMIT 1 FOR UPDATE"#);
const UPDATE_COLLECTION_ITEM_SQL: &str = concat!(r#"UPDATE public.creator_collection_item SET "isbn13" = $3::text, "title" = $4::text, "creator" = $5::text, "publisher" = $6::text, "volumeLabel" = $7::text, "coverUrl" = $8::text, "ownershipStatus" = $9::text, "readStatus" = $10::text, "editionType" = $11::text, "lentTo" = $12::text, "notes" = $13::text, "sourceProvider" = $14::text, "sourceUrl" = $15::text, "updatedAt" = $16::text::timestamptz WHERE "id" = $1::text AND "userId" = $2::text RETURNING "#, collection_cols!());
const DELETE_COLLECTION_ITEM_SQL: &str = r#"DELETE FROM public.creator_collection_item WHERE "id" = $1::text AND "userId" = $2::text RETURNING "id""#;
const LIST_BUSINESS_VERIFICATIONS_SQL: &str = concat!("SELECT ", profile_cols!("b."), r#", u."name", u."email" FROM public.creator_business_profile b INNER JOIN public."user" u ON u."id" = b."userId" WHERE ($1::text IS NULL OR b."verificationStatus" = $1::text) ORDER BY b."updatedAt" DESC, b."userId" ASC LIMIT 300"#);
const REVIEW_BUSINESS_VERIFICATION_SQL: &str = concat!(r#"UPDATE public.creator_business_profile SET "verificationStatus" = $2::text, "reviewNote" = $3::text, "reviewedBy" = $4::text, "reviewedAt" = $5::text::timestamptz, "updatedAt" = $5::text::timestamptz WHERE "userId" = $1::text RETURNING "#, profile_cols!(""));

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DiscoverableCreatorsFilter { pub accepted_type: Option<String>, pub accept_unverified: Option<bool>, pub limit: Option<usize> }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedPreferenceInput { pub discoverable: bool, pub accepted_types: Vec<String>, pub accept_unverified: bool, pub note: String }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedBusinessProfileInput { pub organization: String, pub website: String, pub contact_email: String, pub evidence_note: String }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BusinessProfileState {
    pub organization: String, pub website: String, pub contact_email: String, pub evidence_note: String,
    pub verification_status: String, pub review_note: String, pub reviewed_by: Option<String>, pub reviewed_at: Option<String>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedProposalInput {
    pub target_creator_id: String, pub proposal_type: String, pub title: String, pub summary: String,
    pub budget_min_won: i64, pub budget_max_won: i64, pub currency: String, pub territories: Vec<String>,
    pub exclusive: bool, pub duration_months: i32, pub project_url: String, pub rights_requested: Vec<String>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedCollectionItemInput {
    pub isbn13: String, pub title: String, pub creator: String, pub publisher: String, pub volume_label: String,
    pub cover_url: String, pub ownership_status: String, pub read_status: String, pub edition_type: String,
    pub lent_to: String, pub notes: String, pub source_provider: String, pub source_url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ProposalActorRole { Sender, Target, Other }
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ErrorContext { Read, PreferenceWrite, ProfileWrite, ProposalWrite, CollectionWrite }
enum Exec<'a, 'b> { Client(&'a PgRwClient<'b>), Tx(&'a Transaction<'b>) }

impl Exec<'_, '_> {
    async fn query_opt(&self, sql: &str, params: &[&(dyn ToSql + Sync)]) -> Result<Option<Row>, tokio_postgres::Error> {
        match self { Self::Client(c) => c.query_opt(sql, params).await, Self::Tx(tx) => tx.query_opt(sql, params).await }
    }
}

fn clip_utf16(s: &str, max: usize) -> String {
    let mut used = 0;
    s.chars().take_while(|c| { used += c.len_utf16(); used <= max }).collect()
}
fn clean_line_str(raw: &str, max: usize) -> String { clip_utf16(&raw.split_whitespace().collect::<Vec<_>>().join(" "), max) }
fn clean_line(v: &Value, max: usize) -> String { v.as_str().map(|s| clean_line_str(s, max)).unwrap_or_default() }
fn clean_multiline(v: &Value, max: usize) -> String {
    let Some(raw) = v.as_str() else { return String::new(); };
    let (mut collapsed, mut pending_space) = (String::with_capacity(raw.len()), false);
    for ch in raw.replace("\r\n", "\n").replace('\r', "\n").chars() {
        if ch == '\n' {
            if pending_space { collapsed.push(' '); pending_space = false; }
            collapsed.push('\n');
        } else if ch.is_whitespace() {
            pending_space = true;
        } else {
            if pending_space { collapsed.push(' '); pending_space = false; }
            collapsed.push(ch);
        }
    }
    let (mut out, mut newlines) = (String::with_capacity(collapsed.len()), 0usize);
    for ch in collapsed.trim().chars() {
        newlines = if ch == '\n' { newlines + 1 } else { 0 };
        if newlines <= 2 { out.push(ch); }
    }
    clip_utf16(&out, max)
}
fn reject_nul(values: &[&str], msg: &str) -> Result<(), PgRwError> {
    if values.iter().any(|v| v.contains('\0')) { Err(PgRwError::BadRequest(msg.into())) } else { Ok(()) }
}
fn is_valid_email(email: &str) -> bool {
    !email.chars().any(char::is_whitespace) && email.split_once('@').is_some_and(|(local, host)| {
        !local.is_empty() && !host.contains('@') && !host.starts_with('.') && !host.ends_with('.') && host.contains('.')
    })
}
fn parse_https_url(v: &Value, required: bool, err_msg: &str) -> Result<String, PgRwError> {
    let raw = clean_line(v, 600);
    if raw.is_empty() && !required { return Ok(raw); }
    Url::parse(&raw).ok()
        .filter(|u| u.scheme() == "https" && u.username().is_empty() && u.password().is_none() && u.has_host())
        .map(String::from).filter(|s| s.encode_utf16().count() <= 600)
        .ok_or_else(|| PgRwError::BadRequest(err_msg.into()))
}
fn clean_string_list(v: &Value, max_items: usize, max_len: usize) -> Vec<String> {
    let mut out = Vec::new();
    for item in v.as_array().into_iter().flatten() {
        let s = clean_line(item, max_len);
        if !s.is_empty() && !out.contains(&s) { out.push(s); if out.len() >= max_items { break; } }
    }
    out
}
fn choice_or_default(v: &Value, options: &[&str]) -> String {
    v.as_str().filter(|s| options.contains(s)).unwrap_or(options[0]).to_string()
}
pub fn normalize_isbn13(raw: &str) -> String {
    let code: String = clean_line_str(raw, 30).chars().filter(|c| c.is_ascii_digit() || matches!(c, 'x' | 'X')).collect();
    if code.len() == 13 && code.bytes().all(|b| b.is_ascii_digit()) { code } else { String::new() }
}
fn parse_bounded_i64(v: &Value, max: i64, err_msg: &str) -> Result<i64, PgRwError> {
    let ok_f64 = |n: f64| (n.is_finite() && n.fract() == 0.0 && (0.0..=max as f64).contains(&n)).then_some(n as i64);
    let parsed = match v {
        Value::Null => Some(0),
        Value::String(s) if s.trim().is_empty() => Some(0),
        Value::String(s) => s.trim().parse::<f64>().ok().and_then(ok_f64),
        Value::Number(num) => num.as_i64().filter(|n| (0..=max).contains(n)).or_else(|| num.as_f64().and_then(ok_f64)),
        _ => None,
    };
    parsed.ok_or_else(|| PgRwError::BadRequest(err_msg.into()))
}

pub fn parse_preferences_input(body: &Value) -> Result<ValidatedPreferenceInput, PgRwError> {
    if !body.is_object() { return Err(PgRwError::BadRequest(INVALID_PREF_MSG.into())); }
    let mut accepted_types: Vec<String> = Vec::new();
    for t in body["acceptedTypes"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        if COLLABORATION_TYPES.contains(&t) && !accepted_types.iter().any(|x| x.as_str() == t) {
            accepted_types.push(t.to_string());
        }
    }
    let note = clean_multiline(&body["note"], 500);
    reject_nul(&[&note], INVALID_PREF_MSG)?;
    Ok(ValidatedPreferenceInput { discoverable: body["discoverable"] == true, accepted_types, accept_unverified: body["acceptUnverified"] == true, note })
}

pub fn parse_business_profile_input(body: &Value) -> Result<ValidatedBusinessProfileInput, PgRwError> {
    if !body.is_object() { return Err(PgRwError::BadRequest(INVALID_BUSINESS_MSG.into())); }
    let organization = clean_line(&body["organization"], 120);
    if organization.encode_utf16().count() < 2 { return Err(PgRwError::BadRequest("기업·단체명을 2자 이상 입력해 주세요.".into())); }
    let website = parse_https_url(&body["website"], true, "기업 웹사이트는 안전한 HTTPS 주소를 입력해 주세요.")?;
    let contact_email = clean_line(&body["contactEmail"], 254).to_lowercase();
    if !is_valid_email(&contact_email) { return Err(PgRwError::BadRequest("업무용 연락 이메일을 확인해 주세요.".into())); }
    let evidence_note = clean_multiline(&body["evidenceNote"], 1200);
    if evidence_note.encode_utf16().count() < 5 { return Err(PgRwError::BadRequest("기업 확인에 참고할 설명을 5자 이상 입력해 주세요.".into())); }
    if body["consentAccepted"] != true { return Err(PgRwError::BadRequest("기업 확인 및 제안 전달을 위한 정보 처리에 동의해 주세요.".into())); }
    reject_nul(&[&organization, &website, &contact_email, &evidence_note], INVALID_BUSINESS_MSG)?;
    Ok(ValidatedBusinessProfileInput { organization, website, contact_email, evidence_note })
}

pub fn parse_proposal_input(body: &Value) -> Result<ValidatedProposalInput, PgRwError> {
    if !body.is_object() { return Err(PgRwError::BadRequest(INVALID_PROPOSAL_MSG.into())); }
    let target_creator_id = clean_line(&body["targetCreatorId"], 200);
    if target_creator_id.is_empty() { return Err(PgRwError::BadRequest("제안을 받을 작가를 선택해 주세요.".into())); }
    let proposal_type = body["type"].as_str().filter(|s| COLLABORATION_TYPES.contains(s))
        .ok_or_else(|| PgRwError::BadRequest(INVALID_PROPOSAL_TYPE_MSG.into()))?.to_string();
    let (title, summary) = (clean_line(&body["title"], 120), clean_multiline(&body["summary"], 4000));
    if title.encode_utf16().count() < 3 || summary.encode_utf16().count() < 20 {
        return Err(PgRwError::BadRequest("제목과 제안 내용을 충분히 입력해 주세요.".into()));
    }
    let budget_min_won = parse_bounded_i64(&body["budgetMinWon"], MAX_PROPOSAL_BUDGET_WON, INVALID_BUDGET_MSG)?;
    let budget_max_won = parse_bounded_i64(&body["budgetMaxWon"], MAX_PROPOSAL_BUDGET_WON, INVALID_BUDGET_MSG)?;
    if budget_min_won > budget_max_won { return Err(PgRwError::BadRequest(INVALID_BUDGET_MSG.into())); }
    let duration_i64 = parse_bounded_i64(&body["durationMonths"], MAX_PROPOSAL_DURATION_MONTHS, "계약 기간은 0~120개월 범위로 입력해 주세요.")?;
    let duration_months = i32::try_from(duration_i64).map_err(|_| PgRwError::BadRequest("계약 기간은 0~120개월 범위로 입력해 주세요.".into()))?;
    let project_url = parse_https_url(&body["projectUrl"], false, "프로젝트 주소는 HTTPS 주소를 사용해 주세요.")?;
    if body["consentAccepted"] != true { return Err(PgRwError::BadRequest("제안 전달 및 연락 정보 공유에 동의해 주세요.".into())); }
    let (territories, rights_requested) = (clean_string_list(&body["territories"], 12, 50), clean_string_list(&body["rightsRequested"], 12, 80));
    reject_nul(&[&target_creator_id, &title, &summary, &project_url], INVALID_PROPOSAL_MSG)?;
    if territories.iter().chain(rights_requested.iter()).any(|s| s.contains('\0')) {
        return Err(PgRwError::BadRequest(INVALID_PROPOSAL_MSG.into()));
    }
    Ok(ValidatedProposalInput {
        target_creator_id, proposal_type, title, summary, budget_min_won, budget_max_won,
        currency: choice_or_default(&body["currency"], &PROPOSAL_CURRENCIES),
        territories, exclusive: body["exclusive"] == true, duration_months, project_url, rights_requested,
    })
}

pub fn parse_collection_item_input(body: &Value) -> Result<ValidatedCollectionItemInput, PgRwError> {
    if !body.is_object() { return Err(PgRwError::BadRequest(INVALID_COLLECTION_MSG.into())); }
    let title = clean_line(&body["title"], 300);
    if title.is_empty() { return Err(PgRwError::BadRequest("도서 제목을 입력해 주세요.".into())); }
    let isbn_raw = clean_line(&body["isbn13"], 30);
    let isbn13 = if isbn_raw.is_empty() { String::new() } else { normalize_isbn13(&isbn_raw) };
    if !isbn_raw.is_empty() && isbn13.is_empty() { return Err(PgRwError::BadRequest("ISBN-13 형식을 확인해 주세요.".into())); }
    let cover_url = parse_https_url(&body["coverUrl"], false, "표지 주소는 HTTPS 주소만 사용할 수 있어요.")?;
    let source_url = parse_https_url(&body["sourceUrl"], false, "출처 주소는 HTTPS 주소만 사용할 수 있어요.")?;
    let item = ValidatedCollectionItemInput {
        isbn13, title, creator: clean_line(&body["creator"], 300), publisher: clean_line(&body["publisher"], 200),
        volume_label: clean_line(&body["volumeLabel"], 80), cover_url,
        ownership_status: choice_or_default(&body["ownershipStatus"], &COLLECTION_OWNERSHIP_STATUSES),
        read_status: choice_or_default(&body["readStatus"], &COLLECTION_READ_STATUSES),
        edition_type: choice_or_default(&body["editionType"], &COLLECTION_EDITION_TYPES),
        lent_to: clean_line(&body["lentTo"], 100), notes: clean_multiline(&body["notes"], 1200),
        source_provider: clean_line(&body["sourceProvider"], 80), source_url,
    };
    reject_nul(&[&item.isbn13, &item.title, &item.creator, &item.publisher, &item.volume_label, &item.cover_url, &item.lent_to, &item.notes, &item.source_provider, &item.source_url], INVALID_COLLECTION_MSG)?;
    Ok(item)
}

pub fn merge_collection_item_patch(existing: &Value, patch: &Value) -> Value {
    let mut merged = existing.clone();
    if let (Value::Object(dst), Value::Object(src)) = (&mut merged, patch) {
        for (k, v) in src { dst.insert(k.clone(), v.clone()); }
    }
    merged
}

pub fn resolve_business_profile_review_state(
    existing: Option<&BusinessProfileState>,
    next: &ValidatedBusinessProfileInput,
) -> (String, String, Option<String>, Option<String>) {
    if let Some(prev) = existing.filter(|p| {
        p.organization == next.organization && p.website == next.website
            && p.contact_email == next.contact_email && p.evidence_note == next.evidence_note
    }) {
        return (prev.verification_status.clone(), prev.review_note.clone(), prev.reviewed_by.clone(), prev.reviewed_at.clone());
    }
    ("draft".into(), String::new(), None, None)
}

fn check_proposal_transition(role: ProposalActorRole, current: &str, next: &str) -> Result<(), PgRwError> {
    let open = matches!(current, "new" | "reviewing");
    match role {
        ProposalActorRole::Sender if open && next == "withdrawn" => Ok(()),
        ProposalActorRole::Sender => Err(PgRwError::Forbidden("보낸 제안은 검토 중일 때만 철회할 수 있어요.".into())),
        ProposalActorRole::Target if open && matches!(next, "reviewing" | "accepted" | "declined") => Ok(()),
        ProposalActorRole::Target => Err(PgRwError::Forbidden("현재 상태에서는 해당 변경을 할 수 없어요.".into())),
        ProposalActorRole::Other => Err(PgRwError::Forbidden("이 제안을 변경할 권한이 없어요.".into())),
    }
}

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}
fn col<'a, T: FromSql<'a>>(row: &'a Row, idx: usize) -> Result<T, PgRwError> { row.try_get(idx).map_err(decode_err) }
fn json_array_col(row: &Row, idx: usize) -> Result<Value, PgRwError> {
    Ok(match col::<Option<Value>>(row, idx)? { Some(v @ Value::Array(_)) => v, _ => json!([]) })
}
fn map_pg_sqlstate(code: &str, constraint: Option<&str>, ctx: ErrorContext, redacted: String) -> PgRwError {
    match code {
        "23505" => PgRwError::BadRequest(if ctx == ErrorContext::CollectionWrite { DUPLICATE_COLLECTION_MSG } else { "요청 내용을 확인해 주세요." }.into()),
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "23514" => PgRwError::BadRequest(match ctx {
            ErrorContext::PreferenceWrite => INVALID_PREF_MSG,
            ErrorContext::ProfileWrite => INVALID_BUSINESS_MSG,
            ErrorContext::ProposalWrite if constraint == Some("creator_ip_proposal_not_self") => SELF_PROPOSAL_MSG,
            ErrorContext::ProposalWrite if constraint == Some("creator_ip_proposal_budget_range") => INVALID_BUDGET_MSG,
            ErrorContext::ProposalWrite => INVALID_PROPOSAL_MSG,
            ErrorContext::CollectionWrite => INVALID_COLLECTION_MSG,
            ErrorContext::Read => "요청 내용을 확인해 주세요.",
        }.into()),
        "23503" if ctx == ErrorContext::ProposalWrite && constraint.is_some_and(|c| c.to_ascii_lowercase().contains("targetcreator")) => {
            PgRwError::NotFound(TARGET_NOT_FOUND_MSG.into())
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

fn pref_from_row(r: &Row) -> Result<Value, PgRwError> {
    Ok(json!({ "userId": col::<String>(r, 0)?, "discoverable": col::<bool>(r, 1)?, "acceptedTypes": json_array_col(r, 2)?, "acceptUnverified": col::<bool>(r, 3)?, "note": col::<String>(r, 4)?, "createdAt": col::<String>(r, 5)?, "updatedAt": col::<String>(r, 6)? }))
}
fn profile_state_from_row(r: &Row) -> Result<BusinessProfileState, PgRwError> {
    Ok(BusinessProfileState { organization: col(r, 1)?, website: col(r, 2)?, contact_email: col(r, 3)?, evidence_note: col(r, 4)?, verification_status: col(r, 5)?, review_note: col(r, 6)?, reviewed_by: col(r, 7)?, reviewed_at: col(r, 8)? })
}
fn profile_from_row(r: &Row) -> Result<Value, PgRwError> {
    Ok(json!({ "userId": col::<String>(r, 0)?, "organization": col::<String>(r, 1)?, "website": col::<String>(r, 2)?, "contactEmail": col::<String>(r, 3)?, "evidenceNote": col::<String>(r, 4)?, "verificationStatus": col::<String>(r, 5)?, "reviewNote": col::<String>(r, 6)?, "reviewedBy": col::<Option<String>>(r, 7)?, "reviewedAt": col::<Option<String>>(r, 8)?, "createdAt": col::<String>(r, 9)?, "updatedAt": col::<String>(r, 10)? }))
}
fn proposal_from_row(r: &Row) -> Result<Value, PgRwError> {
    Ok(json!({ "id": col::<String>(r, 0)?, "senderId": col::<String>(r, 1)?, "targetCreatorId": col::<String>(r, 2)?, "type": col::<String>(r, 3)?, "organization": col::<String>(r, 4)?, "contactEmail": col::<String>(r, 5)?, "senderVerificationStatus": col::<String>(r, 6)?, "title": col::<String>(r, 7)?, "summary": col::<String>(r, 8)?, "budgetMinWon": col::<i64>(r, 9)?, "budgetMaxWon": col::<i64>(r, 10)?, "currency": col::<String>(r, 11)?, "territories": json_array_col(r, 12)?, "exclusive": col::<bool>(r, 13)?, "durationMonths": col::<i32>(r, 14)?, "projectUrl": col::<String>(r, 15)?, "rightsRequested": json_array_col(r, 16)?, "status": col::<String>(r, 17)?, "createdAt": col::<String>(r, 18)?, "updatedAt": col::<String>(r, 19)? }))
}
fn collection_from_row(r: &Row) -> Result<Value, PgRwError> {
    Ok(json!({ "id": col::<String>(r, 0)?, "userId": col::<String>(r, 1)?, "isbn13": col::<String>(r, 2)?, "title": col::<String>(r, 3)?, "creator": col::<String>(r, 4)?, "publisher": col::<String>(r, 5)?, "volumeLabel": col::<String>(r, 6)?, "coverUrl": col::<String>(r, 7)?, "ownershipStatus": col::<String>(r, 8)?, "readStatus": col::<String>(r, 9)?, "editionType": col::<String>(r, 10)?, "lentTo": col::<String>(r, 11)?, "notes": col::<String>(r, 12)?, "sourceProvider": col::<String>(r, 13)?, "sourceUrl": col::<String>(r, 14)?, "createdAt": col::<String>(r, 15)?, "updatedAt": col::<String>(r, 16)? }))
}

async fn require_user(exec: &Exec<'_, '_>, actor_id: &str) -> Result<String, PgRwError> {
    let uid = clean_line_str(actor_id, 200);
    if uid.is_empty() { return Err(PgRwError::Forbidden("로그인이 필요해요.".into())); }
    reject_nul(&[&uid], VALID_SESSION_REQUIRED_MSG)?;
    if exec.query_opt(CHECK_ACTIVE_USER_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?.is_none() {
        return Err(PgRwError::Forbidden(VALID_SESSION_REQUIRED_MSG.into()));
    }
    Ok(uid)
}
async fn require_operator(exec: &Exec<'_, '_>, actor_id: &str) -> Result<String, PgRwError> {
    let uid = clean_line_str(actor_id, 200);
    if uid.is_empty() || uid.contains('\0')
        || exec.query_opt(CHECK_OPERATOR_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?.is_none()
    {
        return Err(PgRwError::Forbidden("운영자 권한이 필요해요.".into()));
    }
    Ok(uid)
}

pub fn list_discoverable_creators(pool: &PgRwPool, filters: &DiscoverableCreatorsFilter) -> Result<Value, PgRwError> {
    let accepted_type = match filters.accepted_type.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(t) if COLLABORATION_TYPES.contains(&t) => Some(t.to_string()),
        Some(_) => return Err(PgRwError::BadRequest(INVALID_PROPOSAL_TYPE_MSG.into())),
        None => None,
    };
    let (accept_unverified, limit) = (
        filters.accept_unverified,
        i64::try_from(filters.limit.unwrap_or(MAX_DIRECTORY_LIMIT).clamp(1, MAX_DIRECTORY_LIMIT)).unwrap_or(100),
    );
    pool.with_query_client(move |client| Box::pin(async move {
        let type_param = accepted_type.as_deref();
        let rows = client.query(LIST_DISCOVERABLE_CREATORS_SQL, &[&type_param, &accept_unverified, &limit]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?;
        let mut items = Vec::with_capacity(rows.len());
        for r in &rows {
            let name_raw: Option<String> = col(r, 1)?;
            let name = name_raw.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("ToonStudio Creator");
            items.push(json!({
                "userId": col::<String>(r, 0)?, "name": name, "avatar": col::<Option<String>>(r, 2)?,
                "acceptedTypes": json_array_col(r, 3)?, "acceptUnverified": col::<bool>(r, 4)?, "note": col::<String>(r, 5)?,
            }));
        }
        Ok(json!({ "items": items }))
    }))
}

pub fn get_preferences(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| Box::pin(async move {
        let uid = require_user(&Exec::Client(&client), &actor).await?;
        let item = match client.query_opt(GET_PREFERENCE_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))? {
            Some(row) => pref_from_row(&row)?,
            None => json!({ "userId": uid, "discoverable": false, "acceptedTypes": [], "acceptUnverified": false, "note": "" }),
        };
        Ok(json!({ "item": item }))
    }))
}

pub fn put_preferences(pool: &PgRwPool, actor_id: &str, input: &Value) -> Result<Value, PgRwError> {
    let (actor, body, now_iso) = (actor_id.to_string(), input.clone(), format_iso8601_utc(unix_timestamp_ms()));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let uid = require_user(&Exec::Tx(tx), &actor).await?;
        let parsed = parse_preferences_input(&body)?;
        let accepted_json = Value::Array(parsed.accepted_types.into_iter().map(Value::String).collect());
        let row = tx.query_one(UPSERT_PREFERENCE_SQL, &[&uid, &parsed.discoverable, &accepted_json, &parsed.accept_unverified, &parsed.note, &now_iso])
            .await.map_err(|e| map_pg_error(e, ErrorContext::PreferenceWrite))?;
        Ok(json!({ "item": pref_from_row(&row)? }))
    }))
}

pub fn get_business_profile(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| Box::pin(async move {
        let uid = require_user(&Exec::Client(&client), &actor).await?;
        let item = client.query_opt(GET_BUSINESS_PROFILE_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?
            .as_ref().map(profile_from_row).transpose()?;
        Ok(json!({ "item": item }))
    }))
}

pub fn put_business_profile(pool: &PgRwPool, actor_id: &str, input: &Value) -> Result<Value, PgRwError> {
    let (actor, body, now_iso) = (actor_id.to_string(), input.clone(), format_iso8601_utc(unix_timestamp_ms()));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let uid = require_user(&Exec::Tx(tx), &actor).await?;
        let parsed = parse_business_profile_input(&body)?;
        tx.execute(ADVISORY_LOCK_PROFILE_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::ProfileWrite))?;
        let existing = tx.query_opt(GET_BUSINESS_PROFILE_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::ProfileWrite))?
            .as_ref().map(profile_state_from_row).transpose()?;
        let row = if let Some(prev) = existing.as_ref() {
            let (status, note, by, at) = resolve_business_profile_review_state(Some(prev), &parsed);
            tx.query_one(UPDATE_BUSINESS_PROFILE_SQL, &[&uid, &parsed.organization, &parsed.website, &parsed.contact_email, &parsed.evidence_note, &status, &note, &by, &at, &now_iso])
                .await.map_err(|e| map_pg_error(e, ErrorContext::ProfileWrite))?
        } else {
            tx.query_one(INSERT_BUSINESS_PROFILE_SQL, &[&uid, &parsed.organization, &parsed.website, &parsed.contact_email, &parsed.evidence_note, &now_iso])
                .await.map_err(|e| map_pg_error(e, ErrorContext::ProfileWrite))?
        };
        Ok(json!({ "item": profile_from_row(&row)? }))
    }))
}

pub fn submit_business_verification(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let (actor, now_iso) = (actor_id.to_string(), format_iso8601_utc(unix_timestamp_ms()));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let uid = require_user(&Exec::Tx(tx), &actor).await?;
        tx.execute(ADVISORY_LOCK_PROFILE_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::ProfileWrite))?;
        let Some(existing) = tx.query_opt(GET_BUSINESS_PROFILE_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::ProfileWrite))? else {
            return Err(PgRwError::BadRequest("먼저 기업 정보를 저장해 주세요.".into()));
        };
        if matches!(col::<String>(&existing, 5)?.as_str(), "pending" | "verified") {
            return Ok(json!({ "item": profile_from_row(&existing)? }));
        }
        let updated = tx.query_one(SUBMIT_BUSINESS_VERIFICATION_SQL, &[&uid, &now_iso]).await.map_err(|e| map_pg_error(e, ErrorContext::ProfileWrite))?;
        Ok(json!({ "item": profile_from_row(&updated)? }))
    }))
}

pub fn create_proposal(pool: &PgRwPool, actor_id: &str, input: &Value) -> Result<Value, PgRwError> {
    let (actor, body, proposal_id, now_ms) = (actor_id.to_string(), input.clone(), random_uuid_v4(), unix_timestamp_ms());
    let (now_iso, cutoff_iso) = (format_iso8601_utc(now_ms), format_iso8601_utc(now_ms.saturating_sub(PROPOSAL_RATE_WINDOW_MS)));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let sender_id = require_user(&Exec::Tx(tx), &actor).await?;
        let parsed = parse_proposal_input(&body)?;
        if sender_id == parsed.target_creator_id { return Err(PgRwError::BadRequest(SELF_PROPOSAL_MSG.into())); }
        if tx.query_opt(CHECK_ACTIVE_USER_SQL, &[&parsed.target_creator_id]).await.map_err(|e| map_pg_error(e, ErrorContext::ProposalWrite))?.is_none() {
            return Err(PgRwError::NotFound(TARGET_NOT_FOUND_MSG.into()));
        }
        let (accepts_type, accept_unverified) = match tx.query_opt(GET_PREFERENCE_SQL, &[&parsed.target_creator_id]).await.map_err(|e| map_pg_error(e, ErrorContext::ProposalWrite))?.as_ref() {
            Some(row) => {
                let ok = json_array_col(row, 2)?.as_array().is_some_and(|arr| arr.iter().any(|v| v.as_str() == Some(parsed.proposal_type.as_str())));
                (ok, col::<bool>(row, 3)?)
            }
            None => (false, false),
        };
        if !accepts_type { return Err(PgRwError::BadRequest("이 작가는 현재 해당 유형의 제안을 받고 있지 않아요.".into())); }
        let Some(biz_row) = tx.query_opt(GET_BUSINESS_PROFILE_SQL, &[&sender_id]).await.map_err(|e| map_pg_error(e, ErrorContext::ProposalWrite))? else {
            return Err(PgRwError::BadRequest("제안을 보내기 전에 기업·단체 정보를 등록해 주세요.".into()));
        };
        let (biz_org, biz_email, biz_status) = (col::<String>(&biz_row, 1)?, col::<String>(&biz_row, 3)?, col::<String>(&biz_row, 5)?);
        if biz_status != "verified" && !accept_unverified { return Err(PgRwError::Forbidden("이 작가는 인증된 기업·단체의 제안만 받고 있어요.".into())); }
        tx.execute(ADVISORY_LOCK_PROPOSAL_SQL, &[&sender_id, &parsed.target_creator_id]).await.map_err(|e| map_pg_error(e, ErrorContext::ProposalWrite))?;
        let recent_count: i32 = col(&tx.query_one(COUNT_RECENT_PROPOSALS_SQL, &[&sender_id, &parsed.target_creator_id, &cutoff_iso]).await.map_err(|e| map_pg_error(e, ErrorContext::ProposalWrite))?, 0)?;
        if recent_count >= MAX_PROPOSALS_PER_TARGET_PER_DAY {
            return Err(PgRwError::RateLimited("같은 작가에게 보낼 수 있는 하루 제안 수를 초과했어요.".into()));
        }
        let territories_json = Value::Array(parsed.territories.into_iter().map(Value::String).collect());
        let rights_json = Value::Array(parsed.rights_requested.into_iter().map(Value::String).collect());
        let row = tx.query_one(
            INSERT_PROPOSAL_SQL,
            &[&proposal_id, &sender_id, &parsed.target_creator_id, &parsed.proposal_type, &biz_org, &biz_email, &biz_status,
              &parsed.title, &parsed.summary, &parsed.budget_min_won, &parsed.budget_max_won, &parsed.currency,
              &territories_json, &parsed.exclusive, &parsed.duration_months, &parsed.project_url, &rights_json, &now_iso],
        ).await.map_err(|e| map_pg_error(e, ErrorContext::ProposalWrite))?;
        Ok(json!({ "item": proposal_from_row(&row)? }))
    }))
}

fn list_proposals_mailbox(pool: &PgRwPool, actor_id: &str, sql: &'static str, user_key: &'static str) -> Result<Value, PgRwError> {
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| Box::pin(async move {
        let uid = require_user(&Exec::Client(&client), &actor).await?;
        let rows = client.query(sql, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?;
        let mut items = Vec::with_capacity(rows.len());
        for r in &rows {
            let mut item = proposal_from_row(r)?;
            item[user_key] = match col::<Option<String>>(r, 20)? {
                Some(id) => json!({ "id": id, "name": col::<Option<String>>(r, 21)?, "avatar": col::<Option<String>>(r, 22)? }),
                None => Value::Null,
            };
            items.push(item);
        }
        Ok(json!({ "items": items }))
    }))
}
pub fn list_inbox_proposals(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> { list_proposals_mailbox(pool, actor_id, LIST_INBOX_PROPOSALS_SQL, "sender") }
pub fn list_sent_proposals(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> { list_proposals_mailbox(pool, actor_id, LIST_SENT_PROPOSALS_SQL, "targetCreator") }

pub fn update_proposal_status(pool: &PgRwPool, actor_id: &str, proposal_id: &str, status: &str) -> Result<Value, PgRwError> {
    let (actor, id, next_status, now_iso) = (actor_id.to_string(), clean_line_str(proposal_id, 100), status.to_string(), format_iso8601_utc(unix_timestamp_ms()));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let uid = require_user(&Exec::Tx(tx), &actor).await?;
        if !COLLABORATION_PROPOSAL_STATUSES.contains(&next_status.as_str()) { return Err(PgRwError::BadRequest("제안 상태를 확인해 주세요.".into())); }
        if id.is_empty() || id.contains('\0') { return Err(PgRwError::NotFound(PROPOSAL_NOT_FOUND_MSG.into())); }
        let Some(row) = tx.query_opt(LOCK_PROPOSAL_FOR_UPDATE_SQL, &[&id]).await.map_err(|e| map_pg_error(e, ErrorContext::ProposalWrite))? else {
            return Err(PgRwError::NotFound(PROPOSAL_NOT_FOUND_MSG.into()));
        };
        let (sender_id, target_id, current_status) = (col::<String>(&row, 1)?, col::<String>(&row, 2)?, col::<String>(&row, 3)?);
        let role = if uid == sender_id { ProposalActorRole::Sender } else if uid == target_id { ProposalActorRole::Target } else { ProposalActorRole::Other };
        check_proposal_transition(role, &current_status, &next_status)?;
        let updated = tx.query_one(UPDATE_PROPOSAL_STATUS_SQL, &[&id, &next_status, &now_iso]).await.map_err(|e| map_pg_error(e, ErrorContext::ProposalWrite))?;
        Ok(json!({ "item": proposal_from_row(&updated)? }))
    }))
}

pub fn list_collection_items(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| Box::pin(async move {
        let uid = require_user(&Exec::Client(&client), &actor).await?;
        let rows = client.query(LIST_COLLECTION_ITEMS_SQL, &[&uid]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?;
        let items: Vec<Value> = rows.iter().map(collection_from_row).collect::<Result<_, PgRwError>>()?;
        Ok(json!({ "items": items }))
    }))
}

pub fn add_collection_item(pool: &PgRwPool, actor_id: &str, input: &Value) -> Result<Value, PgRwError> {
    let (actor, body, item_id, now_iso) = (actor_id.to_string(), input.clone(), random_uuid_v4(), format_iso8601_utc(unix_timestamp_ms()));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let uid = require_user(&Exec::Tx(tx), &actor).await?;
        let item = parse_collection_item_input(&body)?;
        if !item.isbn13.is_empty() {
            tx.execute(ADVISORY_LOCK_COLLECTION_SQL, &[&uid, &item.isbn13, &item.volume_label]).await.map_err(|e| map_pg_error(e, ErrorContext::CollectionWrite))?;
            if tx.query_opt(CHECK_COLLECTION_DUPLICATE_SQL, &[&uid, &item.isbn13, &item.volume_label]).await.map_err(|e| map_pg_error(e, ErrorContext::CollectionWrite))?.is_some() {
                return Err(PgRwError::BadRequest(DUPLICATE_COLLECTION_MSG.into()));
            }
        }
        let row = tx.query_one(
            INSERT_COLLECTION_ITEM_SQL,
            &[&item_id, &uid, &item.isbn13, &item.title, &item.creator, &item.publisher, &item.volume_label, &item.cover_url,
              &item.ownership_status, &item.read_status, &item.edition_type, &item.lent_to, &item.notes, &item.source_provider, &item.source_url, &now_iso],
        ).await.map_err(|e| map_pg_error(e, ErrorContext::CollectionWrite))?;
        Ok(json!({ "item": collection_from_row(&row)? }))
    }))
}

pub fn update_collection_item(pool: &PgRwPool, actor_id: &str, item_id: &str, patch: &Value) -> Result<Value, PgRwError> {
    let (actor, id, body, now_iso) = (actor_id.to_string(), clean_line_str(item_id, 100), patch.clone(), format_iso8601_utc(unix_timestamp_ms()));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let uid = require_user(&Exec::Tx(tx), &actor).await?;
        if id.is_empty() || id.contains('\0') { return Err(PgRwError::NotFound(COLLECTION_NOT_FOUND_MSG.into())); }
        let Some(existing_row) = tx.query_opt(LOCK_COLLECTION_ITEM_FOR_UPDATE_SQL, &[&id, &uid]).await.map_err(|e| map_pg_error(e, ErrorContext::CollectionWrite))? else {
            return Err(PgRwError::NotFound(COLLECTION_NOT_FOUND_MSG.into()));
        };
        let item = parse_collection_item_input(&merge_collection_item_patch(&collection_from_row(&existing_row)?, &body))?;
        let updated = tx.query_one(
            UPDATE_COLLECTION_ITEM_SQL,
            &[&id, &uid, &item.isbn13, &item.title, &item.creator, &item.publisher, &item.volume_label, &item.cover_url,
              &item.ownership_status, &item.read_status, &item.edition_type, &item.lent_to, &item.notes, &item.source_provider, &item.source_url, &now_iso],
        ).await.map_err(|e| map_pg_error(e, ErrorContext::CollectionWrite))?;
        Ok(json!({ "item": collection_from_row(&updated)? }))
    }))
}

pub fn delete_collection_item(pool: &PgRwPool, actor_id: &str, item_id: &str) -> Result<Value, PgRwError> {
    let (actor, id) = (actor_id.to_string(), clean_line_str(item_id, 100));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let uid = require_user(&Exec::Tx(tx), &actor).await?;
        if id.is_empty() || id.contains('\0')
            || tx.query_opt(DELETE_COLLECTION_ITEM_SQL, &[&id, &uid]).await.map_err(|e| map_pg_error(e, ErrorContext::CollectionWrite))?.is_none()
        {
            return Err(PgRwError::NotFound(COLLECTION_NOT_FOUND_MSG.into()));
        }
        Ok(crate::http_types::json_deleted(true))
    }))
}

pub fn list_business_verifications(pool: &PgRwPool, actor_id: &str, status: Option<&str>) -> Result<Value, PgRwError> {
    let (actor, status_raw) = (actor_id.to_string(), status.map(str::to_string));
    pool.with_query_client(move |client| Box::pin(async move {
        let _ = require_operator(&Exec::Client(&client), &actor).await?;
        let filter = match status_raw.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            None => None,
            Some(s) if BUSINESS_VERIFICATION_STATUSES.contains(&s) => Some(s),
            Some(_) => return Err(PgRwError::BadRequest("기업 인증 상태를 확인해 주세요.".into())),
        };
        let rows = client.query(LIST_BUSINESS_VERIFICATIONS_SQL, &[&filter]).await.map_err(|e| map_pg_error(e, ErrorContext::Read))?;
        let items: Vec<Value> = rows.iter().map(|r| Ok(json!({ "profile": profile_from_row(r)?, "userName": col::<Option<String>>(r, 11)?, "userEmail": col::<Option<String>>(r, 12)? }))).collect::<Result<_, PgRwError>>()?;
        Ok(json!({ "items": items }))
    }))
}

pub fn review_business_verification(pool: &PgRwPool, actor_id: &str, target_user_id: &str, decision: &str, review_note: &str) -> Result<Value, PgRwError> {
    let (actor, target, next_status, note_raw, now_iso) = (actor_id.to_string(), clean_line_str(target_user_id, 200), decision.to_string(), review_note.to_string(), format_iso8601_utc(unix_timestamp_ms()));
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let operator_id = require_operator(&Exec::Tx(tx), &actor).await?;
        if !matches!(next_status.as_str(), "verified" | "rejected") { return Err(PgRwError::BadRequest(INVALID_VERIFICATION_RESULT_MSG.into())); }
        if target.is_empty() || target.contains('\0') { return Err(PgRwError::NotFound(PROFILE_NOT_FOUND_MSG.into())); }
        let note = clean_line_str(&note_raw, 1000);
        reject_nul(&[&note], INVALID_VERIFICATION_RESULT_MSG)?;
        tx.execute(ADVISORY_LOCK_PROFILE_SQL, &[&target]).await.map_err(|e| map_pg_error(e, ErrorContext::ProfileWrite))?;
        let Some(updated) = tx.query_opt(REVIEW_BUSINESS_VERIFICATION_SQL, &[&target, &next_status, &note, &operator_id, &now_iso]).await.map_err(|e| map_pg_error(e, ErrorContext::ProfileWrite))? else {
            return Err(PgRwError::NotFound(PROFILE_NOT_FOUND_MSG.into()));
        };
        Ok(json!({ "item": profile_from_row(&updated)? }))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const READ_ONLY_SQL: [&str; 9] = [
        CHECK_ACTIVE_USER_SQL, CHECK_OPERATOR_SQL, LIST_DISCOVERABLE_CREATORS_SQL, GET_PREFERENCE_SQL,
        GET_BUSINESS_PROFILE_SQL, LIST_INBOX_PROPOSALS_SQL, LIST_SENT_PROPOSALS_SQL, LIST_COLLECTION_ITEMS_SQL, LIST_BUSINESS_VERIFICATIONS_SQL,
    ];
    const ALL_SQL: [&str; 26] = [
        CHECK_ACTIVE_USER_SQL, CHECK_OPERATOR_SQL, LIST_DISCOVERABLE_CREATORS_SQL, GET_PREFERENCE_SQL,
        UPSERT_PREFERENCE_SQL, ADVISORY_LOCK_PROFILE_SQL, GET_BUSINESS_PROFILE_SQL, INSERT_BUSINESS_PROFILE_SQL,
        UPDATE_BUSINESS_PROFILE_SQL, SUBMIT_BUSINESS_VERIFICATION_SQL, ADVISORY_LOCK_PROPOSAL_SQL, COUNT_RECENT_PROPOSALS_SQL,
        INSERT_PROPOSAL_SQL, LIST_INBOX_PROPOSALS_SQL, LIST_SENT_PROPOSALS_SQL, LOCK_PROPOSAL_FOR_UPDATE_SQL,
        UPDATE_PROPOSAL_STATUS_SQL, LIST_COLLECTION_ITEMS_SQL, ADVISORY_LOCK_COLLECTION_SQL, CHECK_COLLECTION_DUPLICATE_SQL,
        INSERT_COLLECTION_ITEM_SQL, LOCK_COLLECTION_ITEM_FOR_UPDATE_SQL, UPDATE_COLLECTION_ITEM_SQL, DELETE_COLLECTION_ITEM_SQL,
        LIST_BUSINESS_VERIFICATIONS_SQL, REVIEW_BUSINESS_VERIFICATION_SQL,
    ];

    #[test]
    fn sql_enforces_zero_ddl_ro_without_row_locks_and_advisory_lock_contract() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            assert!(!sql.contains(';'), "must be single statement: {sql}");
            for bad in ["CREATE TABLE", "CREATE INDEX", "ALTER TABLE", "DROP TABLE", "DROP INDEX", "TRUNCATE "] {
                assert!(!upper.contains(bad), "forbidden DDL {bad} in {sql}");
            }
        }
        for sql in READ_ONLY_SQL {
            let upper = sql.trim().to_ascii_uppercase();
            assert!(upper.starts_with("SELECT "), "RO query must start with SELECT: {sql}");
            for bad in ["FOR SHARE", "FOR UPDATE", "INSERT ", "UPDATE ", "DELETE ", "PG_ADVISORY_XACT_LOCK"] {
                assert!(!upper.contains(bad), "forbidden RO token {bad} in {sql}");
            }
        }
        assert!(CHECK_ACTIVE_USER_SQL.contains(r#""status" = 'active'"#));
        assert!(CHECK_OPERATOR_SQL.contains(r#""status" = 'active'"#) && CHECK_OPERATOR_SQL.contains(r#"LOWER("role") IN ('admin', 'operator')"#));
        assert!(ADVISORY_LOCK_PROPOSAL_SQL.contains("pg_advisory_xact_lock(hashtextextended('creator-ip-proposal:' || $1::text || ':' || $2::text, 0))"));
        assert!(ADVISORY_LOCK_COLLECTION_SQL.contains("pg_advisory_xact_lock(hashtextextended('creator-collection-isbn:'"));
        assert!(INSERT_PROPOSAL_SQL.contains("$10::int8") && INSERT_PROPOSAL_SQL.contains("$11::int8") && INSERT_PROPOSAL_SQL.contains("$15::int4"));
        assert!(INSERT_PROPOSAL_SQL.contains("$18::text::timestamptz") && COUNT_RECENT_PROPOSALS_SQL.contains("$3::text::timestamptz"));
        assert!(UPDATE_BUSINESS_PROFILE_SQL.contains("$9::text::timestamptz") && UPDATE_BUSINESS_PROFILE_SQL.contains("$10::text::timestamptz"));
    }

    #[test]
    fn proposal_transition_matrix_matches_sender_target_and_other_rules() {
        for from in COLLABORATION_PROPOSAL_STATUSES {
            for to in COLLABORATION_PROPOSAL_STATUSES {
                let open = matches!(from, "new" | "reviewing");
                assert_eq!(check_proposal_transition(ProposalActorRole::Sender, from, to).is_ok(), open && to == "withdrawn", "sender {from}->{to}");
                assert_eq!(check_proposal_transition(ProposalActorRole::Target, from, to).is_ok(), open && matches!(to, "reviewing" | "accepted" | "declined"), "target {from}->{to}");
                assert!(matches!(check_proposal_transition(ProposalActorRole::Other, from, to), Err(PgRwError::Forbidden(_))));
            }
        }
    }

    #[test]
    fn business_profile_draft_reset_triggers_only_on_material_field_change() {
        let prev = BusinessProfileState {
            organization: "툰스튜디오".into(), website: "https://toon.example/".into(),
            contact_email: "biz@toon.example".into(), evidence_note: "사업자등록 확인 가능".into(),
            verification_status: "verified".into(), review_note: "확인 완료".into(),
            reviewed_by: Some("op-1".into()), reviewed_at: Some("2026-12-27T01:00:00.000Z".into()),
        };
        let same = ValidatedBusinessProfileInput {
            organization: prev.organization.clone(), website: prev.website.clone(),
            contact_email: prev.contact_email.clone(), evidence_note: prev.evidence_note.clone(),
        };
        assert_eq!(resolve_business_profile_review_state(Some(&prev), &same), ("verified".into(), "확인 완료".into(), Some("op-1".into()), Some("2026-12-27T01:00:00.000Z".into())));
        assert_eq!(resolve_business_profile_review_state(None, &same), ("draft".into(), String::new(), None, None));
        for field in 0..4 {
            let mut changed = same.clone();
            match field {
                0 => changed.organization = "새 스튜디오".into(),
                1 => changed.website = "https://other.example/".into(),
                2 => changed.contact_email = "new@toon.example".into(),
                _ => changed.evidence_note = "법인 등기부 확인 가능".into(),
            }
            assert_eq!(resolve_business_profile_review_state(Some(&prev), &changed), ("draft".into(), String::new(), None, None));
        }
    }

    #[test]
    fn validates_proposal_business_collection_patch_merge_and_sqlstate() {
        let biz = json!({ "organization": "스튜디오 A", "website": "https://studio.example", "contactEmail": "Team@Studio.EXAMPLE", "evidenceNote": "법인 확인 자료 제출 가능", "consentAccepted": true });
        let parsed_biz = parse_business_profile_input(&biz).unwrap();
        assert_eq!((parsed_biz.website.as_str(), parsed_biz.contact_email.as_str()), ("https://studio.example/", "team@studio.example"));
        let mut no_consent_biz = biz; no_consent_biz["consentAccepted"] = json!(false);
        assert!(matches!(parse_business_profile_input(&no_consent_biz), Err(PgRwError::BadRequest(_))));

        let prop = json!({
            "targetCreatorId": "creator-1", "type": "goods", "title": "아크릴 키링 굿즈 협업",
            "summary": "신작 주인공 3종 아크릴 키링 및 스티커 패키지 공동 제작을 제안드립니다.",
            "budgetMinWon": 1_000_000, "budgetMaxWon": "5000000", "currency": "EUR",
            "territories": ["KR", "KR", "JP"], "exclusive": true, "durationMonths": 12,
            "projectUrl": "https://goods.example/brief", "rightsRequested": ["merch", "display"], "consentAccepted": true,
        });
        let p = parse_proposal_input(&prop).unwrap();
        assert_eq!((p.budget_min_won, p.budget_max_won, p.duration_months, p.territories.len()), (1_000_000, 5_000_000, 12, 2));
        for (k, v) in [("budgetMinWon", json!(9_000_000)), ("budgetMinWon", json!(true)), ("consentAccepted", json!(false))] {
            let mut bad = prop.clone(); bad[k] = v;
            assert!(matches!(parse_proposal_input(&bad), Err(PgRwError::BadRequest(_))));
        }

        let existing = json!({
            "id": "b-1", "userId": "u-1", "isbn13": "9788901234567", "title": "원고 작법서", "creator": "김작가", "publisher": "출판사",
            "volumeLabel": "1권", "coverUrl": "https://cover.example/1.png", "ownershipStatus": "owned", "readStatus": "unread",
            "editionType": "first", "lentTo": "", "notes": "초판", "sourceProvider": "data4library", "sourceUrl": "https://www.data4library.kr/",
        });
        let item = parse_collection_item_input(&merge_collection_item_patch(&existing, &json!({ "readStatus": "read", "notes": "재독\r\n\r\n\r\n메모" }))).unwrap();
        assert_eq!((item.title.as_str(), item.read_status.as_str(), item.notes.as_str()), ("원고 작법서", "read", "재독\n\n메모"));
        assert_eq!(normalize_isbn13("978-89-0123-456-7"), "9788901234567");
        assert!(normalize_isbn13("978890123456X").is_empty());

        assert!(matches!(map_pg_sqlstate("23514", Some("creator_ip_proposal_not_self"), ErrorContext::ProposalWrite, "x".into()), PgRwError::BadRequest(_)));
        assert!(matches!(map_pg_sqlstate("23514", Some("creator_ip_proposal_budget_range"), ErrorContext::ProposalWrite, "x".into()), PgRwError::BadRequest(_)));
        assert!(matches!(map_pg_sqlstate("23503", Some("creator_ip_proposal_targetCreatorId_user_id_fk"), ErrorContext::ProposalWrite, "x".into()), PgRwError::NotFound(_)));
        assert!(matches!(map_pg_sqlstate("23503", Some("creator_ip_proposal_senderId_user_id_fk"), ErrorContext::ProposalWrite, "x".into()), PgRwError::Forbidden(_)));
        assert!(matches!(map_pg_sqlstate("23505", None, ErrorContext::CollectionWrite, "x".into()), PgRwError::BadRequest(_)));
    }
}
