#![forbid(unsafe_code)]
//! 교육 LTI 1.3 Tool Provider(`0148_education_lti.sql` + `0143` 교차 테이블) PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! 운영 전제 및 보안 불변식:
//! - 자동 DDL 금지(`0148`, `0143`, `"user"`, `"account"`가 스키마 정본).
//! - **`"user"` 테이블 Naive UTC `timestamp` 주의**: `"user"."emailVerified"`와 `"user"."createdAt"`은
//!   `timestamp without time zone`이다. 삽입 시 반드시 `(now() AT TIME ZONE 'UTC')`를 사용한다.
//! - **외부 HTTP 분리**: JWKS 조회·`id_token` 검증·AGS OAuth/lineitem/점수 전송 중 DB 트랜잭션을 보유하지 않는다.
//! - **비밀키 비노출**: `LTI_TOOL_PRIVATE_KEY`를 읽거나 저장·직렬화·반환하지 않으며 원문 `id_token`·`access_token`도 저장하지 않는다.
//! - **Nonce 재전송 방지 제약 (중요)**: `0148_education_lti.sql`에는 PostgreSQL nonce 재전송 방지 테이블이 없다.
//!   다중 인스턴스 운영 시 nonce 1회성 소비는 별도 공유 저장소 또는 후속 추가형 마이그레이션이 필요하다.
//! - 재활성화/역할 전환 시 `education_class_member."joinedAt"`을 마이크로초 단조 증가로 갱신해 `0163` 이전 공유 동의를 무효화한다.

use std::net::{Ipv4Addr, Ipv6Addr};

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const LOCK_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL lock_timeout = '3s'";
const ADVISORY_LOCK_KEY_SQL: &str = "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))";
const MAX_TEXT_LEN: usize = 2_048;
const MAX_ID_LEN: usize = 512;
const AVATAR_COLORS: [&str; 6] = ["#ff5a36", "#9b7bff", "#5a8cff", "#22b8a6", "#ff6b9d", "#f4a52a"];

const ROW_DECODE_ERR_MSG: &str = "education lti row decode error";
const DB_UNAVAILABLE_MSG: &str = "LTI 연동 저장소에 연결하지 못했어요.";
const INVALID_INPUT_MSG: &str = "LTI 요청 입력 내용을 확인해 주세요.";
const INSTITUTION_NOT_FOUND_MSG: &str = "교육 기관을 찾을 수 없어요.";
const PLATFORM_NOT_FOUND_MSG: &str = "LMS 플랫폼을 찾을 수 없어요.";
const LAUNCH_NOT_FOUND_MSG: &str = "LTI 런치를 찾을 수 없어요.";
const OWNER_OR_ADMIN_MSG: &str = "기관 관리자만 할 수 있어요.";
const DUPLICATE_PLATFORM_MSG: &str = "이미 등록된 LMS 플랫폼이에요.";
const EXISTING_EMAIL_CONFLICT_MSG: &str = "이미 가입된 이메일이에요. 기존 방식으로 로그인한 뒤 LMS 연결을 확인해 주세요.";
const INACTIVE_ACCOUNT_MSG: &str = "사용할 수 없는 계정이에요.";

const SELECT_ADMIN_ROLE_SQL: &str = r#"SELECT 1 FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND LOWER("role") IN ('admin', 'operator') LIMIT 1"#;
const SELECT_INSTITUTION_OWNER_SQL: &str = r#"SELECT "id"::text, "ownerId"::text FROM public.education_institution WHERE "id" = $1::text LIMIT 1"#;
const INSERT_PLATFORM_SQL: &str = r#"INSERT INTO public.education_lti_platform ("id", "institutionId", "name", "issuer", "clientId", "authLoginUrl", "authTokenUrl", "keySetUrl", "deploymentId", "status", "createdBy", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, 'active', $10::text, now(), now()) RETURNING "id"::text, "institutionId"::text, "name"::text, "issuer"::text, "clientId"::text, "authLoginUrl"::text, "authTokenUrl"::text, "keySetUrl"::text, "deploymentId"::text, "status"::text, "createdBy"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const SELECT_PLATFORM_SQL: &str = r#"SELECT "id"::text, "institutionId"::text, "name"::text, "issuer"::text, "clientId"::text, "authLoginUrl"::text, "authTokenUrl"::text, "keySetUrl"::text, "deploymentId"::text, "status"::text, "createdBy"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.education_lti_platform WHERE "id" = $1::text LIMIT 1"#;
const LOCK_PLATFORM_FOR_LAUNCH_SQL: &str = r#"SELECT p."id"::text, p."institutionId"::text, p."status"::text, p."deploymentId"::text, i."ownerId"::text FROM public.education_lti_platform p JOIN public.education_institution i ON i."id" = p."institutionId" WHERE p."id" = $1::text FOR SHARE OF p, i"#;
const LIST_PLATFORMS_BY_INSTITUTION_SQL: &str = r#"SELECT "id"::text, "institutionId"::text, "name"::text, "issuer"::text, "clientId"::text, "authLoginUrl"::text, "authTokenUrl"::text, "keySetUrl"::text, "deploymentId"::text, "status"::text, "createdBy"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.education_lti_platform WHERE "institutionId" = $1::text ORDER BY "createdAt" DESC, "id" DESC"#;
const DELETE_PLATFORM_SQL: &str = r#"DELETE FROM public.education_lti_platform WHERE "id" = $1::text RETURNING "id"::text"#;
const SELECT_ACCOUNT_USER_SQL: &str = r#"SELECT "userId"::text FROM public."account" WHERE "provider" = $1::text AND "providerAccountId" = $2::text LIMIT 1"#;
const SELECT_USER_BY_ID_SQL: &str = r#"SELECT "id"::text, "status"::text, COALESCE("sessionVersion", 1) FROM public."user" WHERE "id" = $1::text LIMIT 1"#;
const SELECT_USER_BY_EMAIL_SQL: &str = r#"SELECT "id"::text, "status"::text, COALESCE("sessionVersion", 1) FROM public."user" WHERE lower(btrim("email"::text)) = $1::text LIMIT 1"#;
/// `"user"."emailVerified"` 및 `"createdAt"`은 naive UTC `timestamp`이므로 `(now() AT TIME ZONE 'UTC')`를 명시한다.
const INSERT_LTI_USER_SQL: &str = r#"INSERT INTO public."user" ("id", "name", "email", "emailVerified", "image", "avatar", "role", "status", "sessionVersion", "createdAt") VALUES ($1::text, $2::text, $3::text, (now() AT TIME ZONE 'UTC'), $4::text, $5::text, 'user', 'active', 1, (now() AT TIME ZONE 'UTC')) ON CONFLICT ("email") DO NOTHING RETURNING "id"::text, "status"::text, COALESCE("sessionVersion", 1)"#;
const INSERT_ACCOUNT_LINK_SQL: &str = r#"INSERT INTO public."account" ("userId", "type", "provider", "providerAccountId") VALUES ($1::text, 'oauth', $2::text, $3::text) ON CONFLICT DO NOTHING"#;
const SELECT_CONTEXT_CLASS_SQL: &str = r#"SELECT l."classId"::text FROM public.education_lti_context l JOIN public.education_class c ON c."id" = l."classId" WHERE l."platformId" = $1::text AND l."contextId" = $2::text LIMIT 1"#;
const INSERT_CLASS_SQL: &str = r#"INSERT INTO public.education_class ("id", "institutionId", "name", "templateId", "description", "status", "createdBy", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, 'webtoon-foundation', 'LMS에서 연결된 반', 'active', $4::text, now(), now()) RETURNING "id"::text"#;
const INSERT_CONTEXT_SQL: &str = r#"INSERT INTO public.education_lti_context ("id", "platformId", "contextId", "classId", "title", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, now(), now()) ON CONFLICT ("platformId", "contextId") DO NOTHING RETURNING "classId"::text"#;
const SELECT_CLASS_MEMBER_SQL: &str = r#"SELECT "id"::text, "role"::text, "status"::text FROM public.education_class_member WHERE "classId" = $1::text AND "userId" = $2::text LIMIT 1"#;
const INSERT_CLASS_MEMBER_SQL: &str = r#"INSERT INTO public.education_class_member ("id", "classId", "userId", "role", "status", "joinedAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, 'active', clock_timestamp(), now(), now()) ON CONFLICT ("classId", "userId") DO NOTHING"#;
const REACTIVATE_CLASS_MEMBER_SQL: &str = r#"UPDATE public.education_class_member SET "status" = 'active', "role" = $2::text, "joinedAt" = GREATEST(clock_timestamp(), "joinedAt" + interval '1 microsecond'), "updatedAt" = clock_timestamp() WHERE "id" = $1::text AND ("status" <> 'active' OR "role" <> $2::text)"#;
const SELECT_RESOURCE_LINK_SQL: &str = r#"SELECT l."id"::text, l."assignmentId"::text, l."lineitemUrl"::text FROM public.education_lti_resource_link l JOIN public.education_assignment a ON a."id" = l."assignmentId" WHERE l."platformId" = $1::text AND l."resourceLinkId" = $2::text LIMIT 1"#;
const UPDATE_RESOURCE_LINK_LINEITEM_SQL: &str = r#"UPDATE public.education_lti_resource_link SET "lineitemUrl" = $2::text, "updatedAt" = clock_timestamp() WHERE "id" = $1::text"#;
const SELECT_ASSIGNMENT_IN_CLASS_SQL: &str = r#"SELECT "id"::text, "title"::text FROM public.education_assignment WHERE "id" = $1::text AND "classId" = $2::text LIMIT 1"#;
const INSERT_ASSIGNMENT_SQL: &str = r#"INSERT INTO public.education_assignment ("id", "classId", "title", "week", "lessonId", "dueDate", "notes", "status", "createdBy", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, 1, NULL, '', 'LMS에서 연결된 과제', 'open', $4::text, now(), now()) RETURNING "id"::text"#;
const INSERT_RESOURCE_LINK_SQL: &str = r#"INSERT INTO public.education_lti_resource_link ("id", "platformId", "resourceLinkId", "assignmentId", "title", "lineitemUrl", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, now(), now()) ON CONFLICT ("platformId", "resourceLinkId") DO NOTHING RETURNING "assignmentId"::text"#;
const ENSURE_ASSIGNED_SUBMISSION_SQL: &str = r#"INSERT INTO public.education_submission ("id", "assignmentId", "studentId", "status", "contentRef", "submittedAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, 'assigned', '', NULL, now(), now()) ON CONFLICT ("assignmentId", "studentId") DO NOTHING"#;
const INSERT_LAUNCH_SQL: &str = r#"INSERT INTO public.education_lti_launch ("id", "platformId", "deploymentId", "messageType", "userId", "ltiSub", "contextId", "resourceLinkId", "roles", "lineitemUrl", "targetLinkUri", "deepLinkReturnUrl", "deepLinkData", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb, $10::text, $11::text, $12::text, $13::text, now()) RETURNING "id"::text"#;
const SELECT_LAUNCH_WITH_PLATFORM_SQL: &str = r#"SELECT l."id"::text, l."platformId"::text, l."messageType"::text, l."userId"::text, l."deepLinkReturnUrl"::text, l."deepLinkData"::text, p."name"::text, p."issuer"::text, p."clientId"::text, p."deploymentId"::text, p."institutionId"::text, i."ownerId"::text FROM public.education_lti_launch l JOIN public.education_lti_platform p ON p."id" = l."platformId" JOIN public.education_institution i ON i."id" = p."institutionId" WHERE l."id" = $1::text LIMIT 1"#;
const LIST_INSTITUTION_CLASSES_SQL: &str = r#"SELECT "id"::text, "name"::text FROM public.education_class WHERE "institutionId" = $1::text ORDER BY "createdAt" ASC, "id" ASC"#;
const SELECT_AGS_SCORE_PREP_SQL: &str = r#"SELECT s."id"::text, s."studentId"::text, a."id"::text, c."institutionId"::text, i."ownerId"::text, m."role"::text, m."status"::text, g."totalScore", g."feedback"::text FROM public.education_submission s JOIN public.education_assignment a ON a."id" = s."assignmentId" JOIN public.education_class c ON c."id" = a."classId" JOIN public.education_institution i ON i."id" = c."institutionId" LEFT JOIN public.education_class_member m ON m."classId" = c."id" AND m."userId" = $2::text LEFT JOIN public.education_grade g ON g."submissionId" = s."id" WHERE s."id" = $1::text LIMIT 1"#;
const SELECT_RESOURCE_LINK_BY_ASSIGNMENT_SQL: &str = r#"SELECT l."lineitemUrl"::text, p."id"::text, p."status"::text, p."authTokenUrl"::text, p."clientId"::text FROM public.education_lti_resource_link l JOIN public.education_lti_platform p ON p."id" = l."platformId" WHERE l."assignmentId" = $1::text LIMIT 1"#;
const SELECT_LTI_SUB_SQL: &str = r#"SELECT "providerAccountId"::text FROM public."account" WHERE "userId" = $1::text AND "provider" = $2::text LIMIT 1"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LtiPlatformRecord {
    pub id: String, pub institution_id: String, pub name: String, pub issuer: String,
    pub client_id: String, pub auth_login_url: String, pub auth_token_url: String,
    pub key_set_url: String, pub deployment_id: String, pub status: String,
    pub created_by: String, pub created_at: String, pub updated_at: String,
}
#[derive(Debug, Clone)]
pub struct CompleteLtiLaunchInput {
    pub platform_id: String, pub sub: String, pub email: String,
    pub name: Option<String>, pub picture: Option<String>, pub message_type: String,
    pub context_id: Option<String>, pub context_title: Option<String>,
    pub resource_link_id: Option<String>, pub resource_link_title: Option<String>,
    pub roles: Vec<String>, pub lineitem_url: Option<String>, pub target_link_uri: Option<String>,
    pub deep_link_return_url: Option<String>, pub deep_link_data: Option<String>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LtiLaunchResult {
    pub user_id: String, pub session_version: i32, pub class_id: String,
    pub assignment_id: Option<String>, pub message_type: String, pub redirect_url: String, pub launch_id: String,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeepLinkContentItem { pub item_type: String, pub title: String, pub url: String }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedDeepLinkingResponse {
    pub return_url: String, pub issuer: String, pub audience: String,
    pub deployment_id: String, pub data: Option<String>, pub content_items: Vec<DeepLinkContentItem>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedAgsScore {
    pub submission_id: String, pub platform_id: String, pub auth_token_url: String,
    pub client_id: String, pub lineitem_url: String, pub lti_sub: String,
    pub total_score: i32, pub feedback: String,
}
struct LtiPlatformInput {
    name: String, issuer: String, client_id: String, auth_login_url: String,
    auth_token_url: String, key_set_url: String, deployment_id: String,
}

fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.into())
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        let code = db_err.code().code();
        if code == "23505" {
            let msg = if db_err.constraint() == Some("uq_education_lti_platform_issuer_client_deployment") {
                DUPLICATE_PLATFORM_MSG
            } else {
                "LTI 연동 상태가 충돌했어요."
            };
            return PgRwError::Conflict { code: None, message: msg.into(), details: None };
        }
        if matches!(code, "22P02" | "22007" | "22008" | "22003" | "23514" | "23503") {
            return PgRwError::BadRequest(INVALID_INPUT_MSG.into());
        }
    }
    let _ = redact_pg_error_text(&err.to_string(), "");
    PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into())
}

fn require_actor_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::Forbidden("로그인이 필요해요.".into()));
    }
    Ok(trimmed.to_string())
}

pub fn lti_account_provider(platform_id: &str) -> String {
    format!("lti:{platform_id}")
}

fn avatar_for(seed: &str) -> &'static str {
    let mut hash: u32 = 0;
    for unit in seed.encode_utf16() {
        hash = hash.wrapping_mul(31).wrapping_add(u32::from(unit));
    }
    AVATAR_COLORS[(hash as usize) % AVATAR_COLORS.len()]
}

fn is_public_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    !(a == 0 || a == 10 || a == 127 || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168) || (a == 169 && b == 254)
        || (a == 100 && (64..=127).contains(&b)) || a >= 224)
}

fn is_public_ipv6(ip: Ipv6Addr) -> bool {
    let seg0 = ip.segments()[0];
    !ip.is_loopback() && !ip.is_unspecified() && !ip.is_multicast()
        && (seg0 & 0xffc0) != 0xfe80 && (seg0 & 0xfe00) != 0xfc00 && ip.to_ipv4_mapped().is_none()
}

pub fn is_public_https_url(raw: &str) -> bool {
    if raw.is_empty() || raw.len() > MAX_TEXT_LEN {
        return false;
    }
    let Some(rest) = raw.strip_prefix("https://") else {
        return false;
    };
    if rest.chars().any(|c| c.is_whitespace() || c.is_control() || c == '\\') {
        return false;
    }
    let authority = &rest[..rest.find(['/', '?', '#']).unwrap_or(rest.len())];
    if authority.is_empty() || authority.contains('@') {
        return false;
    }
    let host = if let Some(bracket_end) = authority.find(']') {
        if !authority.starts_with('[') {
            return false;
        }
        let after = &authority[bracket_end + 1..];
        if !after.is_empty() && after.strip_prefix(':').and_then(|p| p.parse::<u16>().ok()).filter(|&p| p > 0).is_none() {
            return false;
        }
        &authority[..=bracket_end]
    } else if let Some((h, port)) = authority.rsplit_once(':') {
        if port.parse::<u16>().ok().filter(|&p| p > 0).is_none() {
            return false;
        }
        h
    } else {
        authority
    };
    let lower = host.trim_end_matches('.').to_ascii_lowercase();
    if lower.is_empty() || lower == "localhost" || lower.ends_with(".localhost") || lower.ends_with(".local") || lower.ends_with(".internal") {
        return false;
    }
    if let Some(inner) = lower.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
        return inner.parse::<Ipv6Addr>().is_ok_and(is_public_ipv6);
    }
    if lower.contains(':') {
        return false;
    }
    if let Ok(ip) = lower.parse::<Ipv4Addr>() {
        return is_public_ipv4(ip);
    }
    if !lower.contains('.') {
        return false;
    }
    !lower.split('.').all(|l| {
        !l.is_empty()
            && (l.bytes().all(|b| b.is_ascii_digit())
                || l.strip_prefix("0x").is_some_and(|h| !h.is_empty() && h.bytes().all(|b| b.is_ascii_hexdigit())))
    })
}

pub fn lti_roles_to_class_role(roles: &[String]) -> Option<&'static str> {
    let mut has_learner = false;
    for role in roles {
        let tail = role.rsplit(['/', '#']).next().unwrap_or(role.as_str());
        match tail.trim().to_ascii_lowercase().as_str() {
            "instructor" | "teacher" | "contentdeveloper" => return Some("instructor"),
            "learner" | "student" => has_learner = true,
            _ => {}
        }
    }
    has_learner.then_some("student")
}

fn trimmed_field(map: &serde_json::Map<String, Value>, key: &str, max_len: usize) -> Option<String> {
    let s = map.get(key)?.as_str()?.trim();
    (!s.is_empty() && s.len() <= max_len).then(|| s.to_string())
}

fn parse_platform_input(body: &Value) -> Result<LtiPlatformInput, PgRwError> {
    let invalid = || PgRwError::BadRequest("LMS 플랫폼 정보가 올바르지 않아요.".into());
    let Some(map) = body.as_object() else { return Err(invalid()); };
    let (Some(name), Some(issuer), Some(client_id), Some(deployment_id)) = (
        trimmed_field(map, "name", 200), trimmed_field(map, "issuer", MAX_TEXT_LEN),
        trimmed_field(map, "clientId", MAX_ID_LEN), trimmed_field(map, "deploymentId", MAX_ID_LEN),
    ) else { return Err(invalid()); };
    let (Some(auth_login_url), Some(auth_token_url), Some(key_set_url)) = (
        trimmed_field(map, "authLoginUrl", MAX_TEXT_LEN),
        trimmed_field(map, "authTokenUrl", MAX_TEXT_LEN),
        trimmed_field(map, "keySetUrl", MAX_TEXT_LEN),
    ) else { return Err(invalid()); };
    if !is_public_https_url(&issuer) || !is_public_https_url(&auth_login_url)
        || !is_public_https_url(&auth_token_url) || !is_public_https_url(&key_set_url)
    {
        return Err(invalid());
    }
    Ok(LtiPlatformInput { name, issuer, client_id, auth_login_url, auth_token_url, key_set_url, deployment_id })
}

fn validate_deep_link_items(raw: Option<&Value>, login_prefix: &str) -> Result<Vec<DeepLinkContentItem>, PgRwError> {
    let Some(arr) = raw.and_then(Value::as_array).filter(|a| !a.is_empty() && a.len() <= 10) else {
        return Err(PgRwError::BadRequest("딥 링킹 항목이 올바르지 않아요.".into()));
    };
    let mut items = Vec::with_capacity(arr.len());
    for entry in arr {
        let Some(map) = entry.as_object().filter(|m| m.get("type").and_then(Value::as_str) == Some("ltiResourceLink")) else {
            return Err(PgRwError::BadRequest("딥 링킹 항목이 올바르지 않아요.".into()));
        };
        let (Some(title), Some(url)) = (trimmed_field(map, "title", 200), trimmed_field(map, "url", MAX_TEXT_LEN)) else {
            return Err(PgRwError::BadRequest("딥 링킹 항목이 올바르지 않아요.".into()));
        };
        if !is_public_https_url(&url) {
            return Err(PgRwError::BadRequest("딥 링킹 항목이 올바르지 않아요.".into()));
        }
        let matches = url == login_prefix || url.strip_prefix(login_prefix).is_some_and(|rest| rest.starts_with('?') || rest.is_empty());
        if !matches {
            return Err(PgRwError::BadRequest("딥 링킹 항목 주소가 ToonStudio 로그인 주소가 아니에요.".into()));
        }
        items.push(DeepLinkContentItem { item_type: "ltiResourceLink".into(), title, url });
    }
    Ok(items)
}

fn assignment_id_from_target_link_uri(raw: Option<&str>) -> Option<String> {
    let query = raw?.split_once('?')?.1.split('#').next().unwrap_or("");
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == "assignment" && !v.is_empty() && v.len() <= 512).then(|| v.to_string())
    })
}

fn normalize_tool_base(tool_base_url: Option<&str>) -> Option<String> {
    let raw = tool_base_url?.trim().trim_end_matches('/');
    is_public_https_url(raw).then(|| raw.to_string())
}

fn row_to_platform(row: &Row) -> Result<LtiPlatformRecord, PgRwError> {
    Ok(LtiPlatformRecord {
        id: row.try_get(0).map_err(decode_err)?, institution_id: row.try_get(1).map_err(decode_err)?,
        name: row.try_get(2).map_err(decode_err)?, issuer: row.try_get(3).map_err(decode_err)?,
        client_id: row.try_get(4).map_err(decode_err)?, auth_login_url: row.try_get(5).map_err(decode_err)?,
        auth_token_url: row.try_get(6).map_err(decode_err)?, key_set_url: row.try_get(7).map_err(decode_err)?,
        deployment_id: row.try_get(8).map_err(decode_err)?, status: row.try_get(9).map_err(decode_err)?,
        created_by: row.try_get(10).map_err(decode_err)?, created_at: row.try_get(11).map_err(decode_err)?,
        updated_at: row.try_get(12).map_err(decode_err)?,
    })
}

fn platform_view(row: &LtiPlatformRecord, tool_base: Option<&str>) -> Value {
    let prefix = tool_base.unwrap_or("");
    json!({
        "id": row.id, "institutionId": row.institution_id, "name": row.name,
        "issuer": row.issuer, "clientId": row.client_id, "deploymentId": row.deployment_id,
        "status": row.status, "createdBy": row.created_by, "createdAt": row.created_at,
        "updatedAt": row.updated_at, "toolBaseUrl": tool_base,
        "loginUrl": format!("{prefix}/api/education/lti/platforms/{}/login", row.id),
        "launchUrl": format!("{prefix}/api/education/lti/launch"),
        "jwksUrl": format!("{prefix}/api/education/lti/jwks"),
        "redirectUri": format!("{prefix}/api/education/lti/launch"),
    })
}

async fn require_owner_or_admin(client: &PgRwClient<'_>, actor_id: &str, owner_id: &str, msg: &str) -> Result<(), PgRwError> {
    if owner_id == actor_id || client.query_opt(SELECT_ADMIN_ROLE_SQL, &[&actor_id]).await.map_err(map_pg_error)?.is_some() {
        return Ok(());
    }
    Err(PgRwError::Forbidden(msg.into()))
}

/// 1. `POST /api/education/institutions/:institutionId/lti-platforms` (`GET /lti/jwks`는 DB 무관 공개키 응답).
pub fn register_platform(pool: &PgRwPool, actor_id: &str, institution_id: &str, body: &Value, tool_base_url: Option<&str>) -> Result<Value, PgRwError> {
    let (actor, inst, input) = (require_actor_id(actor_id)?, institution_id.trim().to_string(), parse_platform_input(body)?);
    let (base, new_id) = (normalize_tool_base(tool_base_url), random_uuid_v4());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            let owner_id: String = client
                .query_opt(SELECT_INSTITUTION_OWNER_SQL, &[&inst])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(INSTITUTION_NOT_FOUND_MSG.into()))?
                .try_get(1)
                .map_err(decode_err)?;
            require_owner_or_admin(&client, &actor, &owner_id, OWNER_OR_ADMIN_MSG).await?;
            let row = client
                .query_opt(INSERT_PLATFORM_SQL, &[&new_id, &inst, &input.name, &input.issuer, &input.client_id, &input.auth_login_url, &input.auth_token_url, &input.key_set_url, &input.deployment_id, &actor])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into()))?;
            Ok(json!({ "platform": platform_view(&row_to_platform(&row)?, base.as_deref()) }))
        })
    })
}

/// 2. `GET /api/education/institutions/:institutionId/lti-platforms`
pub fn list_platforms(pool: &PgRwPool, actor_id: &str, institution_id: &str, tool_base_url: Option<&str>) -> Result<Value, PgRwError> {
    let (actor, inst, base) = (require_actor_id(actor_id)?, institution_id.trim().to_string(), normalize_tool_base(tool_base_url));
    pool.with_query_client(|client| {
        Box::pin(async move {
            let owner_id: String = client
                .query_opt(SELECT_INSTITUTION_OWNER_SQL, &[&inst])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(INSTITUTION_NOT_FOUND_MSG.into()))?
                .try_get(1)
                .map_err(decode_err)?;
            require_owner_or_admin(&client, &actor, &owner_id, OWNER_OR_ADMIN_MSG).await?;
            let rows = client.query(LIST_PLATFORMS_BY_INSTITUTION_SQL, &[&inst]).await.map_err(map_pg_error)?;
            let mut platforms = Vec::with_capacity(rows.len());
            for row in &rows {
                platforms.push(platform_view(&row_to_platform(row)?, base.as_deref()));
            }
            Ok(json!({ "platforms": platforms }))
        })
    })
}

/// 3. `DELETE /api/education/lti-platforms/:platformId`
pub fn delete_platform(pool: &PgRwPool, actor_id: &str, platform_id: &str) -> Result<Value, PgRwError> {
    let (actor, pid) = (require_actor_id(actor_id)?, platform_id.trim().to_string());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            let inst_id: String = client
                .query_opt(SELECT_PLATFORM_SQL, &[&pid])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PLATFORM_NOT_FOUND_MSG.into()))?
                .try_get(1)
                .map_err(decode_err)?;
            let owner_id: String = client
                .query_opt(SELECT_INSTITUTION_OWNER_SQL, &[&inst_id])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(INSTITUTION_NOT_FOUND_MSG.into()))?
                .try_get(1)
                .map_err(decode_err)?;
            require_owner_or_admin(&client, &actor, &owner_id, OWNER_OR_ADMIN_MSG).await?;
            if client.query_opt(DELETE_PLATFORM_SQL, &[&pid]).await.map_err(map_pg_error)?.is_none() {
                return Err(PgRwError::NotFound(PLATFORM_NOT_FOUND_MSG.into()));
            }
            Ok(crate::http_types::json_deleted(true))
        })
    })
}

/// 4 & 5a. `GET /lti/platforms/:platformId/login` 및 `POST /lti/launch` 1단계 (JWKS HTTP 전 읽기 전용 조회).
pub fn load_platform_for_launch(pool: &PgRwPool, platform_id: &str) -> Result<LtiPlatformRecord, PgRwError> {
    let pid = platform_id.trim().to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_PLATFORM_SQL, &[&pid])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PLATFORM_NOT_FOUND_MSG.into()))?;
            let platform = row_to_platform(&row)?;
            if platform.status != "active" {
                return Err(PgRwError::Forbidden("사용 중지된 LMS 플랫폼이에요.".into()));
            }
            Ok(platform)
        })
    })
}

/// 5b. `POST /api/education/lti/launch` 2단계: JWKS 검증 완료 클레임으로 계정·반·과제·런치를 원자 반영한다.
/// 주의: `0148`에는 PG nonce 재전송 테이블이 없으므로 호출자는 별도 공유 nonce 저장소로 재전송을 막아야 한다.
pub fn complete_launch(pool: &PgRwPool, input: &CompleteLtiLaunchInput, web_app_base_url: &str) -> Result<LtiLaunchResult, PgRwError> {
    let role = lti_roles_to_class_role(&input.roles).ok_or_else(|| PgRwError::BadRequest("LMS 역할이 강사·학습자가 아니에요.".into()))?;
    let email = input.email.trim().to_ascii_lowercase();
    if email.is_empty() || email.len() > 320 || !email.contains('@') {
        return Err(PgRwError::BadRequest("LMS에서 이메일이 없는 계정은 열 수 없어요.".into()));
    }
    let message_type = match input.message_type.as_str() {
        "resource-link" | "LtiResourceLinkRequest" => "resource-link",
        "deep-linking" | "LtiDeepLinkingRequest" => "deep-linking",
        _ => return Err(PgRwError::BadRequest("지원하지 않는 LTI 메시지예요.".into())),
    };
    let context_id = input.context_id.clone().filter(|s| !s.is_empty()).ok_or_else(|| PgRwError::BadRequest("LMS 강좌 정보가 없는 런치예요.".into()))?;
    let lineitem_clean = input.lineitem_url.clone().filter(|u| is_public_https_url(u));
    let (web_base, launch_in) = (web_app_base_url.trim_end_matches('/').to_string(), input.clone());

    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            let p_row = client
                .query_opt(LOCK_PLATFORM_FOR_LAUNCH_SQL, &[&launch_in.platform_id])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(PLATFORM_NOT_FOUND_MSG.into()))?;
            let inst_id: String = p_row.try_get(1).map_err(decode_err)?;
            let status: String = p_row.try_get(2).map_err(decode_err)?;
            let deployment_id: String = p_row.try_get(3).map_err(decode_err)?;
            let owner_id: String = p_row.try_get(4).map_err(decode_err)?;
            if status != "active" {
                return Err(PgRwError::Forbidden("사용 중지된 LMS 플랫폼이에요.".into()));
            }
            // 동시 강사 런치의 고아 반/과제 생성을 방지한다.
            let ctx_lock = format!("lti-ctx:{}:{context_id}", launch_in.platform_id);
            client.query_opt(ADVISORY_LOCK_KEY_SQL, &[&ctx_lock]).await.map_err(map_pg_error)?;
            let existing_class = client
                .query_opt(SELECT_CONTEXT_CLASS_SQL, &[&launch_in.platform_id, &context_id])
                .await
                .map_err(map_pg_error)?
                .map(|r| r.try_get::<_, String>(0).map_err(decode_err))
                .transpose()?;
            if existing_class.is_none() && role != "instructor" {
                return Err(PgRwError::BadRequest("아직 LMS 강좌에 연결된 반이 없어요. 강사가 먼저 열어 주세요.".into()));
            }
            if message_type == "resource-link" {
                if let (Some(ref cid), Some(ref rlid)) = (&existing_class, &launch_in.resource_link_id) {
                    let rl_lock = format!("lti-rl:{}:{rlid}", launch_in.platform_id);
                    client.query_opt(ADVISORY_LOCK_KEY_SQL, &[&rl_lock]).await.map_err(map_pg_error)?;
                    let has_link = client.query_opt(SELECT_RESOURCE_LINK_SQL, &[&launch_in.platform_id, rlid]).await.map_err(map_pg_error)?.is_some();
                    let has_hint = match assignment_id_from_target_link_uri(launch_in.target_link_uri.as_deref()) {
                        Some(ref aid) => client.query_opt(SELECT_ASSIGNMENT_IN_CLASS_SQL, &[aid, cid]).await.map_err(map_pg_error)?.is_some(),
                        None => false,
                    };
                    if !has_link && !has_hint && role != "instructor" {
                        return Err(PgRwError::BadRequest("아직 LMS 과제에 연결된 과제가 없어요. 강사가 먼저 열어 주세요.".into()));
                    }
                }
            }
            let (user_id, session_version) = upsert_lti_user(&client, &launch_in, &email, &owner_id).await?;
            let class_id = match existing_class {
                Some(cid) => cid,
                None => {
                    let cid = random_uuid_v4();
                    let name = launch_in.context_title.clone().filter(|s| !s.is_empty()).unwrap_or_else(|| "LMS 강좌".into());
                    client.query_opt(INSERT_CLASS_SQL, &[&cid, &inst_id, &name, &user_id]).await.map_err(map_pg_error)?;
                    let (ctx_row_id, ctx_title) = (random_uuid_v4(), launch_in.context_title.clone().unwrap_or_default());
                    let inserted = client
                        .query_opt(INSERT_CONTEXT_SQL, &[&ctx_row_id, &launch_in.platform_id, &context_id, &cid, &ctx_title])
                        .await
                        .map_err(map_pg_error)?;
                    match inserted {
                        Some(r) => r.try_get::<_, String>(0).map_err(decode_err)?,
                        None => client.query_opt(SELECT_CONTEXT_CLASS_SQL, &[&launch_in.platform_id, &context_id]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into()))?.try_get::<_, String>(0).map_err(decode_err)?,
                    }
                }
            };
            ensure_class_member_tx(&client, &class_id, &user_id, role).await?;
            let assignment_id = if message_type == "resource-link" {
                resolve_assignment_tx(&client, &launch_in, &class_id, &user_id, role, lineitem_clean.as_deref()).await?
            } else {
                None
            };
            let launch_id = random_uuid_v4();
            let roles_json = Value::Array(launch_in.roles.iter().map(|r| Value::String(r.clone())).collect());
            client
                .query_opt(
                    INSERT_LAUNCH_SQL,
                    &[&launch_id, &launch_in.platform_id, &deployment_id, &message_type, &user_id, &launch_in.sub, &Some(context_id), &launch_in.resource_link_id, &roles_json, &lineitem_clean, &launch_in.target_link_uri, &launch_in.deep_link_return_url, &launch_in.deep_link_data],
                )
                .await
                .map_err(map_pg_error)?;
            let redirect_url = if message_type == "deep-linking" {
                format!("{web_base}/learn/lti/deep-linking?launch={launch_id}")
            } else {
                format!("{web_base}/learn/classroom?classId={class_id}")
            };
            Ok(LtiLaunchResult { user_id, session_version, class_id, assignment_id, message_type: message_type.to_string(), redirect_url, launch_id })
        })
    })
}

async fn upsert_lti_user(client: &PgRwClient<'_>, input: &CompleteLtiLaunchInput, email: &str, institution_owner_id: &str) -> Result<(String, i32), PgRwError> {
    let provider = lti_account_provider(&input.platform_id);
    if let Some(acc_row) = client.query_opt(SELECT_ACCOUNT_USER_SQL, &[&provider, &input.sub]).await.map_err(map_pg_error)? {
        let uid: String = acc_row.try_get(0).map_err(decode_err)?;
        if let Some(user_row) = client.query_opt(SELECT_USER_BY_ID_SQL, &[&uid]).await.map_err(map_pg_error)? {
            if user_row.try_get::<_, String>(1).map_err(decode_err)? != "active" {
                return Err(PgRwError::Forbidden(INACTIVE_ACCOUNT_MSG.into()));
            }
            return Ok((uid, user_row.try_get::<_, i32>(2).map_err(decode_err)?.max(1)));
        }
    }
    let (user_id, session_version) = if let Some(existing) = client.query_opt(SELECT_USER_BY_EMAIL_SQL, &[&email]).await.map_err(map_pg_error)? {
        let uid: String = existing.try_get(0).map_err(decode_err)?;
        if existing.try_get::<_, String>(1).map_err(decode_err)? != "active" {
            return Err(PgRwError::Forbidden(INACTIVE_ACCOUNT_MSG.into()));
        }
        if institution_owner_id != uid {
            return Err(PgRwError::Forbidden(EXISTING_EMAIL_CONFLICT_MSG.into()));
        }
        (uid, existing.try_get::<_, i32>(2).map_err(decode_err)?.max(1))
    } else {
        let new_uid = random_uuid_v4();
        let display_name = input.name.clone().filter(|s| !s.is_empty()).unwrap_or_else(|| email.split('@').next().unwrap_or("LTI").to_string());
        let picture = input.picture.clone().filter(|p| is_public_https_url(p));
        let created = client
            .query_opt(INSERT_LTI_USER_SQL, &[&new_uid, &display_name, &email, &picture, &avatar_for(email)])
            .await
            .map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::Forbidden(EXISTING_EMAIL_CONFLICT_MSG.into()))?;
        (created.try_get::<_, String>(0).map_err(decode_err)?, created.try_get::<_, i32>(2).map_err(decode_err)?.max(1))
    };
    client.execute(INSERT_ACCOUNT_LINK_SQL, &[&user_id, &provider, &input.sub]).await.map_err(map_pg_error)?;
    let linked_uid: Option<String> = client
        .query_opt(SELECT_ACCOUNT_USER_SQL, &[&provider, &input.sub])
        .await
        .map_err(map_pg_error)?
        .map(|r| r.try_get(0).map_err(decode_err))
        .transpose()?;
    if linked_uid.as_deref() != Some(user_id.as_str()) {
        return Err(PgRwError::Conflict { code: None, message: "LMS 계정 연결 정보가 충돌했어요.".into(), details: None });
    }
    Ok((user_id, session_version))
}

async fn ensure_class_member_tx(client: &PgRwClient<'_>, class_id: &str, user_id: &str, role: &str) -> Result<(), PgRwError> {
    if let Some(row) = client.query_opt(SELECT_CLASS_MEMBER_SQL, &[&class_id, &user_id]).await.map_err(map_pg_error)? {
        let mid: String = row.try_get(0).map_err(decode_err)?;
        let cur_role: String = row.try_get(1).map_err(decode_err)?;
        let cur_status: String = row.try_get(2).map_err(decode_err)?;
        if cur_status != "active" || cur_role != role {
            client.execute(REACTIVATE_CLASS_MEMBER_SQL, &[&mid, &role]).await.map_err(map_pg_error)?;
        }
        return Ok(());
    }
    let mid = random_uuid_v4();
    client.execute(INSERT_CLASS_MEMBER_SQL, &[&mid, &class_id, &user_id, &role]).await.map_err(map_pg_error)?;
    Ok(())
}

async fn resolve_assignment_tx(client: &PgRwClient<'_>, input: &CompleteLtiLaunchInput, class_id: &str, user_id: &str, role: &str, lineitem_url: Option<&str>) -> Result<Option<String>, PgRwError> {
    let Some(ref rlid) = input.resource_link_id else {
        return Ok(None);
    };
    let rl_lock = format!("lti-rl:{}:{rlid}", input.platform_id);
    client.query_opt(ADVISORY_LOCK_KEY_SQL, &[&rl_lock]).await.map_err(map_pg_error)?;
    if let Some(link) = client.query_opt(SELECT_RESOURCE_LINK_SQL, &[&input.platform_id, rlid]).await.map_err(map_pg_error)? {
        let (link_id, aid, prev_li): (String, String, Option<String>) = (
            link.try_get(0).map_err(decode_err)?, link.try_get(1).map_err(decode_err)?, link.try_get(2).map_err(decode_err)?,
        );
        if let Some(next_li) = lineitem_url.filter(|next| prev_li.as_deref() != Some(*next)) {
            client.execute(UPDATE_RESOURCE_LINK_LINEITEM_SQL, &[&link_id, &next_li]).await.map_err(map_pg_error)?;
        }
        if role == "student" {
            let sid = random_uuid_v4();
            client.execute(ENSURE_ASSIGNED_SUBMISSION_SQL, &[&sid, &aid, &user_id]).await.map_err(map_pg_error)?;
        }
        return Ok(Some(aid));
    }
    let li_opt = lineitem_url.map(str::to_string);
    if let Some(hint_aid) = assignment_id_from_target_link_uri(input.target_link_uri.as_deref()) {
        if let Some(hint_row) = client.query_opt(SELECT_ASSIGNMENT_IN_CLASS_SQL, &[&hint_aid, &class_id]).await.map_err(map_pg_error)? {
            let aid: String = hint_row.try_get(0).map_err(decode_err)?;
            let atitle: String = hint_row.try_get(1).map_err(decode_err)?;
            let ltitle = input.resource_link_title.clone().unwrap_or(atitle);
            let lid = random_uuid_v4();
            client.query_opt(INSERT_RESOURCE_LINK_SQL, &[&lid, &input.platform_id, rlid, &aid, &ltitle, &li_opt]).await.map_err(map_pg_error)?;
            if role == "student" {
                let sid = random_uuid_v4();
                client.execute(ENSURE_ASSIGNED_SUBMISSION_SQL, &[&sid, &aid, &user_id]).await.map_err(map_pg_error)?;
            }
            return Ok(Some(aid));
        }
    }
    let aid = random_uuid_v4();
    let title = input.resource_link_title.clone().filter(|s| !s.is_empty()).unwrap_or_else(|| "LMS 과제".into());
    client.query_opt(INSERT_ASSIGNMENT_SQL, &[&aid, &class_id, &title, &user_id]).await.map_err(map_pg_error)?;
    let lid = random_uuid_v4();
    let inserted = client.query_opt(INSERT_RESOURCE_LINK_SQL, &[&lid, &input.platform_id, rlid, &aid, &title, &li_opt]).await.map_err(map_pg_error)?;
    Ok(Some(match inserted { Some(r) => r.try_get(0).map_err(decode_err)?, None => aid }))
}

/// 6. `GET /api/education/lti/launches/:launchId/deep-linking`
pub fn get_deep_linking_launch(pool: &PgRwPool, actor_id: &str, launch_id: &str, tool_base_url: Option<&str>) -> Result<Value, PgRwError> {
    let (actor, lid, base) = (require_actor_id(actor_id)?, launch_id.trim().to_string(), normalize_tool_base(tool_base_url));
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client.query_opt(SELECT_LAUNCH_WITH_PLATFORM_SQL, &[&lid]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound(LAUNCH_NOT_FOUND_MSG.into()))?;
            if row.try_get::<_, String>(2).map_err(decode_err)? != "deep-linking" {
                return Err(PgRwError::BadRequest("딥 링킹 런치가 아니에요.".into()));
            }
            if row.try_get::<_, String>(3).map_err(decode_err)? != actor {
                let owner_id: String = row.try_get(11).map_err(decode_err)?;
                require_owner_or_admin(&client, &actor, &owner_id, "딥 링킹을 시작한 강사만 볼 수 있어요.").await?;
            }
            let return_url = row.try_get::<_, Option<String>>(4).map_err(decode_err)?.ok_or_else(|| PgRwError::BadRequest("딥 링킹 반환 주소가 없어요.".into()))?;
            let (platform_id, inst_id): (String, String) = (row.try_get(1).map_err(decode_err)?, row.try_get(10).map_err(decode_err)?);
            let mut classes = Vec::new();
            for c in client.query(LIST_INSTITUTION_CLASSES_SQL, &[&inst_id]).await.map_err(map_pg_error)? {
                classes.push(json!({ "id": c.try_get::<_, String>(0).map_err(decode_err)?, "name": c.try_get::<_, String>(1).map_err(decode_err)? }));
            }
            let prefix = base.as_deref().unwrap_or("");
            Ok(json!({
                "launch": {
                    "id": row.try_get::<_, String>(0).map_err(decode_err)?, "platformId": platform_id,
                    "platformName": row.try_get::<_, String>(6).map_err(decode_err)?,
                    "loginUrl": format!("{prefix}/api/education/lti/platforms/{platform_id}/login"),
                    "returnUrl": return_url, "data": row.try_get::<_, Option<String>>(5).map_err(decode_err)?,
                    "acceptTypes": ["ltiResourceLink"],
                },
                "institutionId": inst_id, "classes": classes,
            }))
        })
    })
}

/// 7. `POST /api/education/lti/launches/:launchId/deep-linking/response` (JWT 서명은 DB 밖에서 호출자가 수행).
pub fn prepare_deep_linking_response(pool: &PgRwPool, actor_id: &str, launch_id: &str, body: &Value, tool_base_url: Option<&str>) -> Result<PreparedDeepLinkingResponse, PgRwError> {
    let (actor, lid) = (require_actor_id(actor_id)?, launch_id.trim().to_string());
    let base = normalize_tool_base(tool_base_url).ok_or_else(|| PgRwError::BadRequest("딥 링킹 항목 주소가 ToonStudio 로그인 주소가 아니에요.".into()))?;
    let body_owned = body.clone();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client.query_opt(SELECT_LAUNCH_WITH_PLATFORM_SQL, &[&lid]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound(LAUNCH_NOT_FOUND_MSG.into()))?;
            if row.try_get::<_, String>(2).map_err(decode_err)? != "deep-linking" {
                return Err(PgRwError::BadRequest("딥 링킹 런치가 아니에요.".into()));
            }
            if row.try_get::<_, String>(3).map_err(decode_err)? != actor {
                let owner_id: String = row.try_get(11).map_err(decode_err)?;
                require_owner_or_admin(&client, &actor, &owner_id, "딥 링킹을 시작한 강사만 할 수 있어요.").await?;
            }
            let return_url = row.try_get::<_, Option<String>>(4).map_err(decode_err)?.ok_or_else(|| PgRwError::BadRequest("딥 링킹 반환 주소가 없어요.".into()))?;
            let platform_id: String = row.try_get(1).map_err(decode_err)?;
            let content_items = validate_deep_link_items(body_owned.as_object().and_then(|m| m.get("contentItems")), &format!("{base}/api/education/lti/platforms/{platform_id}/login"))?;
            Ok(PreparedDeepLinkingResponse {
                return_url, issuer: row.try_get(8).map_err(decode_err)?, audience: row.try_get(7).map_err(decode_err)?,
                deployment_id: row.try_get(9).map_err(decode_err)?, data: row.try_get(5).map_err(decode_err)?, content_items,
            })
        })
    })
}

/// 8 & 9. `POST /api/education/submissions/:submissionId/lti-score` 준비 단계 (읽기 전용; AGS HTTP는 DB 밖에서 실행).
pub fn prepare_ags_score(pool: &PgRwPool, actor_id: &str, submission_id: &str) -> Result<PreparedAgsScore, PgRwError> {
    let (actor, sub_id) = (require_actor_id(actor_id)?, submission_id.trim().to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client.query_opt(SELECT_AGS_SCORE_PREP_SQL, &[&sub_id, &actor]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound("제출을 찾을 수 없어요.".into()))?;
            let (student_id, assignment_id, owner_id): (String, String, String) = (
                row.try_get(1).map_err(decode_err)?, row.try_get(2).map_err(decode_err)?, row.try_get(4).map_err(decode_err)?,
            );
            if owner_id != actor {
                if row.try_get::<_, Option<String>>(6).map_err(decode_err)?.as_deref() != Some("active") {
                    return Err(PgRwError::Forbidden("이 반의 구성원만 볼 수 있어요.".into()));
                }
                if row.try_get::<_, Option<String>>(5).map_err(decode_err)?.as_deref() != Some("instructor") {
                    return Err(PgRwError::Forbidden("강사 또는 기관 관리자만 할 수 있어요.".into()));
                }
            }
            let total_score = row.try_get::<_, Option<i32>>(7).map_err(decode_err)?.ok_or_else(|| PgRwError::Conflict { code: None, message: "아직 채점되지 않은 제출이에요.".into(), details: None })?;
            let feedback = row.try_get::<_, Option<String>>(8).map_err(decode_err)?.unwrap_or_default();
            let link_row = client.query_opt(SELECT_RESOURCE_LINK_BY_ASSIGNMENT_SQL, &[&assignment_id]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::BadRequest("LMS에 연결된 과제가 아니에요.".into()))?;
            if link_row.try_get::<_, String>(2).map_err(decode_err)? != "active" {
                return Err(PgRwError::BadRequest("사용 중지된 LMS 플랫폼이에요.".into()));
            }
            let lineitem_url = link_row.try_get::<_, Option<String>>(0).map_err(decode_err)?.filter(|u| is_public_https_url(u)).ok_or_else(|| PgRwError::BadRequest("LMS 성적 주소가 없어요. LMS에서 과제를 다시 열어 주세요.".into()))?;
            let platform_id: String = link_row.try_get(1).map_err(decode_err)?;
            let provider = lti_account_provider(&platform_id);
            let lti_sub = client.query_opt(SELECT_LTI_SUB_SQL, &[&student_id, &provider]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::BadRequest("LMS 계정으로 들어온 학생이 아니에요.".into()))?.try_get::<_, String>(0).map_err(decode_err)?;
            Ok(PreparedAgsScore {
                submission_id: sub_id, platform_id, auth_token_url: link_row.try_get(3).map_err(decode_err)?,
                client_id: link_row.try_get(4).map_err(decode_err)?, lineitem_url, lti_sub, total_score, feedback,
            })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_timestamps_use_naive_utc_and_no_private_key_or_ddl_exists() {
        assert_eq!(INSERT_LTI_USER_SQL.matches("(now() AT TIME ZONE 'UTC')").count(), 2);
        assert!(REACTIVATE_CLASS_MEMBER_SQL.contains("interval '1 microsecond'"));
        assert!(LOCK_PLATFORM_FOR_LAUNCH_SQL.contains("FOR SHARE OF p, i"));
        for ro_sql in [SELECT_PLATFORM_SQL, SELECT_AGS_SCORE_PREP_SQL, SELECT_LAUNCH_WITH_PLATFORM_SQL] {
            let upper = ro_sql.to_ascii_uppercase();
            assert!(!upper.contains("FOR SHARE") && !upper.contains("FOR UPDATE"));
        }
        for sql in [INSERT_PLATFORM_SQL, SELECT_PLATFORM_SQL, INSERT_LTI_USER_SQL, INSERT_ACCOUNT_LINK_SQL, INSERT_LAUNCH_SQL, SELECT_AGS_SCORE_PREP_SQL] {
            assert!(!sql.contains("LTI_TOOL_PRIVATE_KEY") && !sql.contains("id_token"));
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("CREATE TABLE") && !upper.contains("ALTER TABLE"));
        }
    }

    #[test]
    fn validates_public_https_urls_roles_and_deep_link_items() {
        assert!(is_public_https_url("https://lms.example.edu/jwks"));
        for bad in ["http://lms.example.edu/jwks", "https://127.0.0.1/jwks", "https://10.0.0.5/jwks", "https://user:pw@lms.example.edu/jwks", "https://[::1]/jwks", "https://db.internal/jwks", "https://0x7f000001/jwks"] {
            assert!(!is_public_https_url(bad), "{bad}");
        }
        assert_eq!(lti_roles_to_class_role(&["http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor".into()]), Some("instructor"));
        assert_eq!(lti_roles_to_class_role(&["http://purl.imsglobal.org/vocab/lis/v2/membership#Learner".into()]), Some("student"));
        assert_eq!(lti_roles_to_class_role(&["observer".into()]), None);
        let prefix = "https://api.toonstudio.cloud/api/education/lti/platforms/p1/login";
        assert!(validate_deep_link_items(Some(&json!([{ "type": "ltiResourceLink", "title": "1주차", "url": format!("{prefix}?assignment=a1") }])), prefix).is_ok());
        assert!(validate_deep_link_items(Some(&json!([{ "type": "ltiResourceLink", "title": "악성", "url": format!("{prefix}.evil.com") }])), prefix).is_err());
    }
}
