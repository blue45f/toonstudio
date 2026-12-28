#![forbid(unsafe_code)]
//! 교실 선택 대화 공유(`0163_classroom_conversations.sql`) PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! 운영 전제 및 불변식:
//! - 자동 DDL 금지(`0163_classroom_conversations.sql`, `0143_education_institution_class.sql`이 정본).
//! - **RLS / 권한 주의**: `0163`은 RLS 활성화 + 정책 0개 + `REVOKE ALL FROM PUBLIC, anon, authenticated` 상태다.
//!   비소유 런타임 역할은 별도 운영 ACL/RLS SQL로 permissive 정책, `education_institution`/`education_class`/
//!   `education_class_member`의 `UPDATE ("updatedAt")`(잠금용), `education_conversation_share`의 열별 `UPDATE` 제한을
//!   부여해야 한다(불변 열 변경·`DELETE`·`TRUNCATE` 금지).
//! - **마이크로초 정밀도 보존**: `"membershipJoinedAt"`(`timestamptz`)는 밀리초로 자르지 않고 `s."joinedAt"::text`
//!   원문을 그대로 읽어 `$5::text::timestamptz`로 삽입한다.
//! - `list`/`get`은 `with_query_client`만 사용해 트랜잭션 풀러 읽기 전용 모드에서도 락·쓰기 없이 실행된다.
//! - `FOR SHARE`는 `create`의 `with_rw_tx` 내부에서만 실행한다(`SET LOCAL lock_timeout = '3s'`).
//! - 커서는 기존 계약(61자 `YYYY-MM-DDTHH:MM:SS.MMMZ_<uuid>`)을 따르며, 동일 ms 내 다건 경계 제약이 있다.

use std::collections::HashSet;
use std::fmt::Write as _;

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, sha256_hex};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const LOCK_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL lock_timeout = '3s'";
const CONSENT_VERSION: i32 = 1;
const MAX_MESSAGES: usize = 50;
const MAX_TOTAL_TEXT: usize = 24_000;
const MAX_MESSAGE_TEXT: usize = 4_000;
const MAX_TITLE: usize = 100;
const MAX_REASON: usize = 1_000;
const PAGE_SIZE: usize = 50;
const REVOKED_TITLE: &str = "철회한 대화";

const ROW_DECODE_ERR_MSG: &str = "education conversations row decode error";
const DB_UNAVAILABLE_MSG: &str =
    "대화 공유 저장소에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.";
const INVALID_INPUT_MSG: &str = "대화 공유 요청 입력 내용을 확인해 주세요.";
const ACCESS_DENIED_MSG: &str = "현재 참여 중인 반에서만 대화 공유를 볼 수 있어요.";
const STUDENT_ONLY_CREATE_MSG: &str = "이 반의 활성 학생만 선택한 대화를 공유할 수 있어요.";
const CREATE_CONFLICT_MSG: &str =
    "공유 요청이나 반 참여 상태가 바뀌었어요. 내용을 다시 확인해 주세요.";
const NOT_FOUND_MSG: &str = "공유 대화를 볼 수 없어요.";
const INSTRUCTOR_ONLY_REVIEW_MSG: &str = "이 반의 교사·기관 관리자만 검토할 수 있어요.";
const REVIEW_CONFLICT_MSG: &str =
    "대화가 철회됐거나 검토 상태가 바뀌었어요. 목록을 새로 불러와 주세요.";
const REVOKE_NOT_FOUND_MSG: &str = "본인이 공유한 대화를 찾을 수 없어요.";
const INVALID_CURSOR_MSG: &str = "목록 위치가 올바르지 않아요.";

const SELECT_ACCESS_SQL: &str = r#"SELECT i."ownerId"::text, m."role"::text, m."status"::text
FROM public.education_class c
JOIN public.education_institution i ON i."id" = c."institutionId"
LEFT JOIN public.education_class_member m ON m."classId" = c."id" AND m."userId" = $2::text
WHERE c."id" = $1::text AND c."status" = 'active' AND i."status" = 'active' LIMIT 1"#;

/// `create`: 활성 학생 구성원 행을 마이크로초 원문(`::text`)과 함께 `FOR SHARE`로 잠근다.
const LOCK_ACTIVE_STUDENT_FOR_CREATE_SQL: &str = r#"SELECT s."id"::text, s."joinedAt"::text
FROM public.education_class_member s
JOIN public.education_class c ON c."id" = s."classId"
JOIN public.education_institution i ON i."id" = c."institutionId"
WHERE s."classId" = $1::text AND s."userId" = $2::text
  AND s."status" = 'active' AND s."role" = 'student'
  AND c."status" = 'active' AND i."status" = 'active'
FOR SHARE"#;

/// `create`: `"membershipJoinedAt"`은 `$5::text::timestamptz`로 마이크로초를 버리지 않고 고정한다.
const INSERT_CONVERSATION_SQL: &str = r#"INSERT INTO public.education_conversation_share (
  "id", "classId", "studentId", "studentMembershipId", "membershipJoinedAt",
  "requestId", "requestDigest", "title", "messages", "status", "revision",
  "consentVersion", "consentedAt", "createdAt", "updatedAt"
) VALUES (
  $1::text, $2::text, $3::text, $4::text, $5::text::timestamptz,
  $6::text, $7::text, $8::text, $9::jsonb, 'pending', 1,
  $10::integer, now(), now(), now()
)
ON CONFLICT ("classId", "studentId", "requestId") DO NOTHING
RETURNING "id"::text, "classId"::text, "studentId"::text, "title"::text, "messages", "status"::text,
  "revision", "consentVersion", "requestDigest"::text, "reviewReason"::text, "reviewedBy"::text,
  CASE WHEN "reviewedAt" IS NULL THEN NULL ELSE to_char(("reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("consentedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN "revokedAt" IS NULL THEN NULL ELSE to_char(("revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const SELECT_EXISTING_BY_REQUEST_SQL: &str = r#"SELECT ecs."id"::text, ecs."classId"::text, ecs."studentId"::text, ecs."title"::text,
  ecs."messages", ecs."status"::text, ecs."revision", ecs."consentVersion", ecs."requestDigest"::text,
  ecs."reviewReason"::text, ecs."reviewedBy"::text,
  CASE WHEN ecs."reviewedAt" IS NULL THEN NULL ELSE to_char((ecs."reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((ecs."consentedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN ecs."revokedAt" IS NULL THEN NULL ELSE to_char((ecs."revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((ecs."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((ecs."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.education_conversation_share ecs
WHERE ecs."classId" = $1::text AND ecs."studentId" = $2::text AND ecs."requestId" = $3::text
  AND EXISTS (
    SELECT 1 FROM public.education_class c
    JOIN public.education_institution i ON i."id" = c."institutionId"
    JOIN public.education_class_member s ON s."classId" = c."id"
    WHERE c."id" = ecs."classId" AND c."status" = 'active' AND i."status" = 'active'
      AND s."id" = ecs."studentMembershipId" AND s."userId" = ecs."studentId"
      AND s."role" = 'student' AND s."status" = 'active' AND s."joinedAt" = ecs."membershipJoinedAt"
      AND (ecs."studentId" = $4::text OR i."ownerId" = $4::text OR EXISTS (
        SELECT 1 FROM public.education_class_member v
        WHERE v."classId" = c."id" AND v."userId" = $4::text AND v."status" = 'active' AND v."role" = 'instructor'
      ))
  ) LIMIT 1"#;

const LIST_CONVERSATIONS_SQL: &str = r#"SELECT ecs."id"::text, ecs."classId"::text, ecs."studentId"::text, ecs."title"::text,
  ecs."status"::text, ecs."revision", jsonb_array_length(ecs."messages"), ecs."reviewReason"::text, ecs."reviewedBy"::text,
  CASE WHEN ecs."reviewedAt" IS NULL THEN NULL ELSE to_char((ecs."reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((ecs."consentedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN ecs."revokedAt" IS NULL THEN NULL ELSE to_char((ecs."revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((ecs."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((ecs."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.education_conversation_share ecs
WHERE ecs."classId" = $1::text
  AND (ecs."status" <> 'revoked' OR ecs."studentId" = $2::text)
  AND EXISTS (
    SELECT 1 FROM public.education_class c
    JOIN public.education_institution i ON i."id" = c."institutionId"
    JOIN public.education_class_member s ON s."classId" = c."id"
    WHERE c."id" = ecs."classId" AND c."status" = 'active' AND i."status" = 'active'
      AND s."id" = ecs."studentMembershipId" AND s."userId" = ecs."studentId"
      AND s."role" = 'student' AND s."status" = 'active' AND s."joinedAt" = ecs."membershipJoinedAt"
      AND (ecs."studentId" = $2::text OR i."ownerId" = $2::text OR EXISTS (
        SELECT 1 FROM public.education_class_member v
        WHERE v."classId" = c."id" AND v."userId" = $2::text AND v."status" = 'active' AND v."role" = 'instructor'
      ))
  )
  AND ($3::text IS NULL OR (ecs."createdAt" < $3::text::timestamptz OR (ecs."createdAt" = $3::text::timestamptz AND ecs."id" < $4::text)))
ORDER BY ecs."createdAt" DESC, ecs."id" DESC LIMIT 51"#;

const GET_CONVERSATION_SQL: &str = r#"SELECT ecs."id"::text, ecs."classId"::text, ecs."studentId"::text, ecs."title"::text,
  ecs."messages", ecs."status"::text, ecs."revision", ecs."consentVersion", ecs."requestDigest"::text,
  ecs."reviewReason"::text, ecs."reviewedBy"::text,
  CASE WHEN ecs."reviewedAt" IS NULL THEN NULL ELSE to_char((ecs."reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((ecs."consentedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN ecs."revokedAt" IS NULL THEN NULL ELSE to_char((ecs."revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((ecs."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((ecs."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.education_conversation_share ecs
WHERE ecs."id" = $1::text AND ecs."classId" = $2::text AND ecs."status" <> 'revoked'
  AND EXISTS (
    SELECT 1 FROM public.education_class c
    JOIN public.education_institution i ON i."id" = c."institutionId"
    JOIN public.education_class_member s ON s."classId" = c."id"
    WHERE c."id" = ecs."classId" AND c."status" = 'active' AND i."status" = 'active'
      AND s."id" = ecs."studentMembershipId" AND s."userId" = ecs."studentId"
      AND s."role" = 'student' AND s."status" = 'active' AND s."joinedAt" = ecs."membershipJoinedAt"
      AND (ecs."studentId" = $3::text OR i."ownerId" = $3::text OR EXISTS (
        SELECT 1 FROM public.education_class_member v
        WHERE v."classId" = c."id" AND v."userId" = $3::text AND v."status" = 'active' AND v."role" = 'instructor'
      ))
  ) LIMIT 1"#;

/// 불변 열을 건드리지 않고 검토 열(`status`, `reviewReason`, `reviewedBy`, `reviewedAt`, `updatedAt`, `revision`)만 갱신한다.
const REVIEW_CONVERSATION_SQL: &str = r#"UPDATE public.education_conversation_share ecs
SET "status" = $4::text, "reviewReason" = $5::text, "reviewedBy" = $6::text,
  "reviewedAt" = clock_timestamp(), "updatedAt" = clock_timestamp(), "revision" = ecs."revision" + 1
WHERE ecs."id" = $1::text AND ecs."classId" = $2::text AND ecs."studentId" <> $6::text
  AND ecs."revision" = $3::integer AND ecs."status" <> 'revoked'
  AND EXISTS (
    SELECT 1 FROM public.education_class c
    JOIN public.education_institution i ON i."id" = c."institutionId"
    JOIN public.education_class_member s ON s."classId" = c."id"
    WHERE c."id" = ecs."classId" AND c."status" = 'active' AND i."status" = 'active'
      AND s."id" = ecs."studentMembershipId" AND s."userId" = ecs."studentId"
      AND s."role" = 'student' AND s."status" = 'active' AND s."joinedAt" = ecs."membershipJoinedAt"
      AND (i."ownerId" = $6::text OR EXISTS (
        SELECT 1 FROM public.education_class_member v
        WHERE v."classId" = c."id" AND v."userId" = $6::text AND v."status" = 'active' AND v."role" = 'instructor'
      ))
  )
RETURNING ecs."id"::text, ecs."classId"::text, ecs."studentId"::text, ecs."title"::text, ecs."messages",
  ecs."status"::text, ecs."revision", ecs."consentVersion", ecs."requestDigest"::text, ecs."reviewReason"::text, ecs."reviewedBy"::text,
  CASE WHEN ecs."reviewedAt" IS NULL THEN NULL ELSE to_char((ecs."reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((ecs."consentedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN ecs."revokedAt" IS NULL THEN NULL ELSE to_char((ecs."revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char((ecs."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((ecs."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

/// 본인 철회는 탈퇴·기관 중단 뒤에도 허용한다(`education_conversation_revocation_check` 충족).
const REVOKE_CONVERSATION_SQL: &str = r#"UPDATE public.education_conversation_share
SET "status" = 'revoked', "revokedAt" = clock_timestamp(), "updatedAt" = clock_timestamp(),
  "title" = '철회한 대화', "messages" = '[]'::jsonb, "requestDigest" = NULL,
  "reviewReason" = '', "reviewedBy" = NULL, "reviewedAt" = NULL, "revision" = "revision" + 1
WHERE "id" = $1::text AND "classId" = $2::text AND "studentId" = $3::text AND "status" <> 'revoked'
RETURNING "id"::text, "classId"::text, "studentId"::text, "title"::text, "status"::text, "revision",
  jsonb_array_length("messages"), "reviewReason"::text, "reviewedBy"::text,
  CASE WHEN "reviewedAt" IS NULL THEN NULL ELSE to_char(("reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("consentedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN "revokedAt" IS NULL THEN NULL ELSE to_char(("revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const SELECT_REVOKED_OWN_SQL: &str = r#"SELECT "id"::text, "classId"::text, "studentId"::text, "title"::text, "status"::text, "revision",
  jsonb_array_length("messages"), "reviewReason"::text, "reviewedBy"::text,
  CASE WHEN "reviewedAt" IS NULL THEN NULL ELSE to_char(("reviewedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("consentedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN "revokedAt" IS NULL THEN NULL ELSE to_char(("revokedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.education_conversation_share
WHERE "id" = $1::text AND "classId" = $2::text AND "studentId" = $3::text AND "status" = 'revoked' LIMIT 1"#;

#[derive(Debug, Clone, PartialEq, Eq)]
struct ConversationMessage {
    id: String,
    role: String,
    speaker: String,
    content: String,
}

#[derive(Debug, Clone)]
struct CreateInput {
    request_id: String,
    title: String,
    messages: Vec<ConversationMessage>,
    consent_version: i32,
}

#[derive(Debug, Clone)]
struct ReviewInput {
    revision: i32,
    status: String,
    reason: String,
}

fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.into())
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    match err.as_db_error().map(|e| e.code().code()) {
        Some("22P02" | "22P05" | "22021" | "22007" | "22008" | "22003" | "23514" | "23503") => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.into())
        }
        Some("23505") => PgRwError::Conflict {
            code: None,
            message: CREATE_CONFLICT_MSG.into(),
            details: None,
        },
        _ => {
            let _ = redact_pg_error_text(&err.to_string(), "");
            PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into())
        }
    }
}

fn is_valid_class_id(raw: &str) -> bool {
    (1..=100).contains(&raw.len())
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn is_uuid_v1_to_8(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(idx, &ch)| match idx {
            8 | 13 | 18 | 23 => ch == b'-',
            14 => matches!(ch, b'1'..=b'8'),
            19 => matches!(ch, b'8' | b'9' | b'a' | b'b' | b'A' | b'B'),
            _ => ch.is_ascii_hexdigit(),
        })
}

fn require_class_id(raw: &str) -> Result<String, PgRwError> {
    if !is_valid_class_id(raw) {
        return Err(PgRwError::BadRequest("반 식별자가 올바르지 않아요.".into()));
    }
    Ok(raw.to_string())
}

fn require_conversation_id(raw: &str) -> Result<String, PgRwError> {
    if !is_uuid_v1_to_8(raw) {
        return Err(PgRwError::BadRequest(
            "공유 대화 식별자가 올바르지 않아요.".into(),
        ));
    }
    Ok(raw.to_ascii_lowercase())
}

fn require_actor_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::Forbidden("로그인이 필요해요.".into()));
    }
    Ok(trimmed.to_string())
}

fn is_database_text(value: &str) -> bool {
    value
        .chars()
        .all(|c| !c.is_control() || matches!(c, '\t' | '\n' | '\r'))
}

fn bounded_db_text(val: Option<&Value>, max_utf16: usize, min_chars: usize) -> Option<&str> {
    let s = val?.as_str()?;
    (s.encode_utf16().count() <= max_utf16
        && s.trim().chars().count() >= min_chars
        && is_database_text(s))
    .then_some(s)
}

fn strict_i32_range(val: &Value, min: i64, max_exclusive: i64) -> Option<i32> {
    let n = val.as_i64()?;
    (n >= min && n < max_exclusive)
        .then(|| i32::try_from(n).ok())
        .flatten()
}

fn has_only_keys(map: &serde_json::Map<String, Value>, allowed: &[&str]) -> bool {
    map.keys().all(|k| allowed.contains(&k.as_str()))
}

/// PostgreSQL `timestamptz::text` 원문(예: `2026-12-01 00:00:00.123456+00`)이
/// 마이크로초 정밀도를 손실 없이 보존할 수 있는 형식인지 검사한다.
pub fn validate_pg_timestamptz_text(raw: &str) -> bool {
    if !(19..=64).contains(&raw.len()) {
        return false;
    }
    let b = raw.as_bytes();
    b[4] == b'-'
        && b[7] == b'-'
        && (b[10] == b' ' || b[10] == b'T')
        && b[13] == b':'
        && b[16] == b':'
        && raw
            .bytes()
            .all(|ch| ch.is_ascii_digit() || matches!(ch, b'-' | b':' | b'.' | b'+' | b' ' | b'T' | b'Z'))
}

fn parse_messages(input: Option<&Value>) -> Result<Vec<ConversationMessage>, PgRwError> {
    let invalid_msg = "대화의 식별자·화자·본문을 확인해 주세요. 메시지는 각각 4,000자 이하여야 해요.";
    let Some(arr) = input.and_then(Value::as_array) else {
        return Err(PgRwError::BadRequest("공유할 대화는 1개 이상 50개 이하로 골라 주세요.".into()));
    };
    if arr.is_empty() || arr.len() > MAX_MESSAGES {
        return Err(PgRwError::BadRequest("공유할 대화는 1개 이상 50개 이하로 골라 주세요.".into()));
    }
    let mut ids = HashSet::with_capacity(arr.len());
    let mut out = Vec::with_capacity(arr.len());
    let mut total_utf16: usize = 0;
    for item in arr {
        let Some(map) = item.as_object().filter(|m| has_only_keys(m, &["id", "role", "speaker", "content"])) else {
            return Err(PgRwError::BadRequest(invalid_msg.into()));
        };
        let (Some(id), Some(speaker), Some(content), Some(role)) = (
            bounded_db_text(map.get("id"), 100, 1),
            bounded_db_text(map.get("speaker"), 80, 1),
            bounded_db_text(map.get("content"), MAX_MESSAGE_TEXT, 1),
            map.get("role").and_then(Value::as_str).filter(|r| matches!(*r, "user" | "assistant")),
        ) else {
            return Err(PgRwError::BadRequest(invalid_msg.into()));
        };
        if !ids.insert(id) {
            return Err(PgRwError::BadRequest(invalid_msg.into()));
        }
        total_utf16 = total_utf16.saturating_add(content.encode_utf16().count());
        if total_utf16 > MAX_TOTAL_TEXT {
            return Err(PgRwError::BadRequest("선택한 대화의 전체 본문은 24,000자 이하여야 해요.".into()));
        }
        out.push(ConversationMessage {
            id: id.to_string(),
            role: role.to_string(),
            speaker: speaker.to_string(),
            content: content.to_string(),
        });
    }
    Ok(out)
}

fn parse_create_input(body: &Value) -> Result<CreateInput, PgRwError> {
    let Some(map) = body.as_object().filter(|m| {
        has_only_keys(m, &["requestId", "title", "messages", "consent", "consentVersion"])
    }) else {
        return Err(PgRwError::BadRequest("대화 공유 요청 형식이 올바르지 않아요.".into()));
    };
    let Some(request_id) = map.get("requestId").and_then(Value::as_str).filter(|s| is_uuid_v1_to_8(s)) else {
        return Err(PgRwError::BadRequest("공유 요청 식별자가 올바르지 않아요.".into()));
    };
    if map.get("consent") != Some(&Value::Bool(true))
        || map.get("consentVersion").and_then(|v| strict_i32_range(v, 1, 2)) != Some(CONSENT_VERSION)
    {
        return Err(PgRwError::BadRequest(
            "선택한 대화를 이 반의 교사·기관 관리자에게 공유하는 데 동의해 주세요.".into(),
        ));
    }
    let Some(title) = bounded_db_text(map.get("title"), MAX_TITLE, 2) else {
        return Err(PgRwError::BadRequest("제목은 2자 이상 100자 이하로 입력해 주세요.".into()));
    };
    let messages = parse_messages(map.get("messages"))?;
    Ok(CreateInput {
        request_id: request_id.to_ascii_lowercase(),
        title: title.trim().to_string(),
        messages,
        consent_version: CONSENT_VERSION,
    })
}

fn parse_review_input(body: &Value) -> Result<ReviewInput, PgRwError> {
    let invalid = || PgRwError::BadRequest("검토 상태와 사유를 확인해 주세요. 반려할 때는 사유가 필요해요.".into());
    let Some(map) = body.as_object().filter(|m| has_only_keys(m, &["revision", "status", "reason"])) else {
        return Err(invalid());
    };
    let Some(revision) = map.get("revision").and_then(|v| strict_i32_range(v, 1, i64::from(i32::MAX))) else {
        return Err(invalid());
    };
    let Some(status) = map.get("status").and_then(Value::as_str).filter(|s| matches!(*s, "approved" | "rejected")) else {
        return Err(invalid());
    };
    let Some(reason) = map.get("reason").and_then(Value::as_str).filter(|r| r.encode_utf16().count() <= MAX_REASON && is_database_text(r)) else {
        return Err(invalid());
    };
    let trimmed = reason.trim();
    if status == "rejected" && trimmed.is_empty() {
        return Err(invalid());
    }
    Ok(ReviewInput { revision, status: status.to_string(), reason: trimmed.to_string() })
}

/// TS `JSON.stringify({ title, messages, consentVersion })`와 바이트 단위로 동일한 SHA-256 해시를 계산한다.
fn hash_conversation_digest(input: &CreateInput) -> Result<String, PgRwError> {
    let title_j = serde_json::to_string(&input.title).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.into()))?;
    let mut messages_buf = String::from("[");
    for (idx, msg) in input.messages.iter().enumerate() {
        if idx > 0 {
            messages_buf.push(',');
        }
        let id_j = serde_json::to_string(&msg.id).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.into()))?;
        let role_j = serde_json::to_string(&msg.role).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.into()))?;
        let speaker_j = serde_json::to_string(&msg.speaker).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.into()))?;
        let content_j = serde_json::to_string(&msg.content).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.into()))?;
        let _ = write!(
            messages_buf,
            "{{\"id\":{id_j},\"role\":{role_j},\"speaker\":{speaker_j},\"content\":{content_j}}}"
        );
    }
    messages_buf.push(']');
    let canonical = format!(
        "{{\"title\":{title_j},\"messages\":{messages_buf},\"consentVersion\":{}}}",
        input.consent_version
    );
    Ok(sha256_hex(canonical.as_bytes()))
}

fn messages_to_json(messages: &[ConversationMessage]) -> Value {
    Value::Array(
        messages
            .iter()
            .map(|m| json!({ "id": m.id, "role": m.role, "speaker": m.speaker, "content": m.content }))
            .collect(),
    )
}

fn parse_cursor(raw: &str) -> Option<(String, String)> {
    if raw.len() != 61 || raw.as_bytes()[24] != b'_' {
        return None;
    }
    let (date_part, id_part) = (&raw[..24], &raw[25..]);
    if !is_uuid_v1_to_8(id_part) || !date_part.ends_with('Z') {
        return None;
    }
    let ms = u64::try_from(parse_iso8601_ms(date_part)?).ok()?;
    (format_iso8601_utc(ms) == date_part).then(|| (date_part.to_string(), id_part.to_ascii_lowercase()))
}

async fn resolve_access(client: &PgRwClient<'_>, class_id: &str, actor_id: &str) -> Result<Option<&'static str>, PgRwError> {
    let Some(row) = client.query_opt(SELECT_ACCESS_SQL, &[&class_id, &actor_id]).await.map_err(map_pg_error)? else {
        return Ok(None);
    };
    let owner_id: String = row.try_get(0).map_err(decode_err)?;
    if owner_id == actor_id {
        return Ok(Some("instructor"));
    }
    let role: Option<String> = row.try_get(1).map_err(decode_err)?;
    let status: Option<String> = row.try_get(2).map_err(decode_err)?;
    if status.as_deref() != Some("active") {
        return Ok(None);
    }
    match role.as_deref() {
        Some("instructor") => Ok(Some("instructor")),
        Some("student") => Ok(Some("student")),
        _ => Ok(None),
    }
}

fn project_summary_row(row: &Row) -> Result<(Value, String, String), PgRwError> {
    let id: String = row.try_get(0).map_err(decode_err)?;
    let status: String = row.try_get(4).map_err(decode_err)?;
    let revoked = status == "revoked";
    let title: String = row.try_get(3).map_err(decode_err)?;
    let msg_count: i32 = row.try_get(6).map_err(decode_err)?;
    let review_reason: String = row.try_get(7).map_err(decode_err)?;
    let reviewed_by: Option<String> = row.try_get(8).map_err(decode_err)?;
    let reviewed_at: Option<String> = row.try_get(9).map_err(decode_err)?;
    let created_at: String = row.try_get(12).map_err(decode_err)?;
    let summary = json!({
        "id": id,
        "classId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "studentId": row.try_get::<_, String>(2).map_err(decode_err)?,
        "title": if revoked { REVOKED_TITLE } else { title.as_str() },
        "status": status,
        "revision": row.try_get::<_, i32>(5).map_err(decode_err)?,
        "messageCount": if revoked { 0 } else { msg_count.max(0) },
        "reviewReason": if revoked { "" } else { review_reason.as_str() },
        "reviewedBy": if revoked { Value::Null } else { json!(reviewed_by) },
        "reviewedAt": if revoked { Value::Null } else { json!(reviewed_at) },
        "consentedAt": row.try_get::<_, String>(10).map_err(decode_err)?,
        "revokedAt": row.try_get::<_, Option<String>>(11).map_err(decode_err)?,
        "createdAt": created_at,
        "updatedAt": row.try_get::<_, String>(13).map_err(decode_err)?,
    });
    Ok((summary, created_at, id))
}

fn project_detail_row(row: &Row) -> Result<(Value, String, Option<String>), PgRwError> {
    let status: String = row.try_get(5).map_err(decode_err)?;
    if status == "revoked" {
        return Err(PgRwError::NotFound(NOT_FOUND_MSG.into()));
    }
    let revision: i32 = row.try_get(6).map_err(decode_err)?;
    let consent_version: i32 = row.try_get(7).map_err(decode_err)?;
    if revision < 1 || consent_version != CONSENT_VERSION {
        return Err(PgRwError::Unavailable(ROW_DECODE_ERR_MSG.into()));
    }
    let messages: Value = row.try_get(4).map_err(decode_err)?;
    let message_count = messages.as_array().ok_or_else(|| PgRwError::Unavailable(ROW_DECODE_ERR_MSG.into()))?.len();
    let request_digest: Option<String> = row.try_get(8).map_err(decode_err)?;
    let detail = json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "classId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "studentId": row.try_get::<_, String>(2).map_err(decode_err)?,
        "title": row.try_get::<_, String>(3).map_err(decode_err)?,
        "status": status,
        "revision": revision,
        "messageCount": message_count,
        "reviewReason": row.try_get::<_, String>(9).map_err(decode_err)?,
        "reviewedBy": row.try_get::<_, Option<String>>(10).map_err(decode_err)?,
        "reviewedAt": row.try_get::<_, Option<String>>(11).map_err(decode_err)?,
        "consentedAt": row.try_get::<_, String>(12).map_err(decode_err)?,
        "revokedAt": row.try_get::<_, Option<String>>(13).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(14).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(15).map_err(decode_err)?,
        "messages": messages,
        "consentVersion": consent_version,
    });
    Ok((detail, status, request_digest))
}

/// 1. `POST /api/education/classes/:classId/conversations`
pub fn create_conversation(pool: &PgRwPool, actor_id: &str, class_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let class = require_class_id(class_id)?;
    let input = parse_create_input(body)?;
    let digest = hash_conversation_digest(&input)?;
    let messages_json = messages_to_json(&input.messages);
    let new_id = random_uuid_v4();

    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            let Some(member_row) = client.query_opt(LOCK_ACTIVE_STUDENT_FOR_CREATE_SQL, &[&class, &actor]).await.map_err(map_pg_error)? else {
                return if resolve_access(&client, &class, &actor).await?.is_some() {
                    Err(PgRwError::Forbidden(STUDENT_ONLY_CREATE_MSG.into()))
                } else {
                    Err(PgRwError::Forbidden(ACCESS_DENIED_MSG.into()))
                };
            };
            let membership_id: String = member_row.try_get(0).map_err(decode_err)?;
            let joined_at_text: String = member_row.try_get(1).map_err(decode_err)?;
            if !validate_pg_timestamptz_text(&joined_at_text) {
                return Err(PgRwError::Unavailable(ROW_DECODE_ERR_MSG.into()));
            }
            let created = client
                .query_opt(
                    INSERT_CONVERSATION_SQL,
                    &[&new_id, &class, &actor, &membership_id, &joined_at_text, &input.request_id, &digest, &input.title, &messages_json, &input.consent_version],
                )
                .await
                .map_err(map_pg_error)?;
            let row = match created {
                Some(r) => r,
                None => client
                    .query_opt(SELECT_EXISTING_BY_REQUEST_SQL, &[&class, &actor, &input.request_id, &actor])
                    .await
                    .map_err(map_pg_error)?
                    .ok_or_else(|| PgRwError::Conflict { code: None, message: CREATE_CONFLICT_MSG.into(), details: None })?,
            };
            let (detail, status, stored_digest) = project_detail_row(&row)?;
            if status == "revoked" || stored_digest.as_deref() != Some(digest.as_str()) {
                return Err(PgRwError::Conflict { code: None, message: CREATE_CONFLICT_MSG.into(), details: None });
            }
            Ok(json!({ "conversation": detail }))
        })
    })
}

/// 2. `GET /api/education/classes/:classId/conversations`
pub fn list_conversations(pool: &PgRwPool, actor_id: &str, class_id: &str, cursor_raw: Option<&str>) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let class = require_class_id(class_id)?;
    let (cursor_ts, cursor_id) = match cursor_raw {
        None => (None, None),
        Some(raw) => {
            let (ts, id) = parse_cursor(raw).ok_or_else(|| PgRwError::BadRequest(INVALID_CURSOR_MSG.into()))?;
            (Some(ts), Some(id))
        }
    };
    pool.with_query_client(|client| {
        Box::pin(async move {
            let role = resolve_access(&client, &class, &actor).await?.ok_or_else(|| PgRwError::Forbidden(ACCESS_DENIED_MSG.into()))?;
            let rows = client.query(LIST_CONVERSATIONS_SQL, &[&class, &actor, &cursor_ts, &cursor_id]).await.map_err(map_pg_error)?;
            let has_more = rows.len() > PAGE_SIZE;
            let mut items = Vec::with_capacity(rows.len().min(PAGE_SIZE));
            let mut last_key: Option<(String, String)> = None;
            for row in rows.iter().take(PAGE_SIZE) {
                let (summary, created_at, id) = project_summary_row(row)?;
                last_key = Some((created_at, id));
                items.push(summary);
            }
            let next_cursor = if has_more { last_key.map(|(ts, id)| format!("{ts}_{id}")) } else { None };
            Ok(json!({ "role": role, "items": items, "nextCursor": next_cursor }))
        })
    })
}

/// 3. `GET /api/education/classes/:classId/conversations/:id`
pub fn get_conversation(pool: &PgRwPool, actor_id: &str, class_id: &str, conversation_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let class = require_class_id(class_id)?;
    let id = require_conversation_id(conversation_id)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            resolve_access(&client, &class, &actor).await?.ok_or_else(|| PgRwError::Forbidden(ACCESS_DENIED_MSG.into()))?;
            let row = client
                .query_opt(GET_CONVERSATION_SQL, &[&id, &class, &actor])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(NOT_FOUND_MSG.into()))?;
            let (detail, _, _) = project_detail_row(&row)?;
            Ok(json!({ "conversation": detail }))
        })
    })
}

/// 4. `POST /api/education/classes/:classId/conversations/:id/review`
pub fn review_conversation(pool: &PgRwPool, actor_id: &str, class_id: &str, conversation_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let class = require_class_id(class_id)?;
    let id = require_conversation_id(conversation_id)?;
    let input = parse_review_input(body)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            let role = resolve_access(&client, &class, &actor).await?.ok_or_else(|| PgRwError::Forbidden(ACCESS_DENIED_MSG.into()))?;
            if role != "instructor" {
                return Err(PgRwError::Forbidden(INSTRUCTOR_ONLY_REVIEW_MSG.into()));
            }
            let row = client
                .query_opt(REVIEW_CONVERSATION_SQL, &[&id, &class, &input.revision, &input.status, &input.reason, &actor])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Conflict { code: None, message: REVIEW_CONFLICT_MSG.into(), details: None })?;
            let (detail, _, _) = project_detail_row(&row)?;
            Ok(json!({ "conversation": detail }))
        })
    })
}

/// 5. `POST /api/education/classes/:classId/conversations/:id/revoke`
pub fn revoke_conversation(pool: &PgRwPool, actor_id: &str, class_id: &str, conversation_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let class = require_class_id(class_id)?;
    let id = require_conversation_id(conversation_id)?;
    if !body.as_object().is_some_and(serde_json::Map::is_empty) {
        return Err(PgRwError::BadRequest("철회 요청에는 다른 사용자의 정보나 대화 내용을 넣을 수 없어요.".into()));
    }
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            let updated = client.query_opt(REVOKE_CONVERSATION_SQL, &[&id, &class, &actor]).await.map_err(map_pg_error)?;
            let row = match updated {
                Some(r) => r,
                None => client
                    .query_opt(SELECT_REVOKED_OWN_SQL, &[&id, &class, &actor])
                    .await
                    .map_err(map_pg_error)?
                    .ok_or_else(|| PgRwError::NotFound(REVOKE_NOT_FOUND_MSG.into()))?,
            };
            let (summary, _, _) = project_summary_row(&row)?;
            Ok(json!({ "conversation": summary }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_microsecond_precision_and_zero_ddl_sql() {
        assert!(validate_pg_timestamptz_text("2026-12-01 00:00:00.123456+00"));
        assert!(validate_pg_timestamptz_text("2026-12-01 00:00:00+00"));
        assert!(!validate_pg_timestamptz_text("2026-12-01\n00:00:00+00"));
        assert!(LOCK_ACTIVE_STUDENT_FOR_CREATE_SQL.contains(r#"s."joinedAt"::text"#));
        assert!(INSERT_CONVERSATION_SQL.contains("$5::text::timestamptz"));
        assert!(LOCK_ACTIVE_STUDENT_FOR_CREATE_SQL.contains("FOR SHARE"));
        for ro_sql in [LIST_CONVERSATIONS_SQL, GET_CONVERSATION_SQL] {
            assert!(!ro_sql.contains("FOR SHARE") && !ro_sql.contains("FOR UPDATE"));
        }
        for sql in [
            SELECT_ACCESS_SQL, LOCK_ACTIVE_STUDENT_FOR_CREATE_SQL, INSERT_CONVERSATION_SQL,
            SELECT_EXISTING_BY_REQUEST_SQL, LIST_CONVERSATIONS_SQL, GET_CONVERSATION_SQL,
            REVIEW_CONVERSATION_SQL, REVOKE_CONVERSATION_SQL, SELECT_REVOKED_OWN_SQL,
        ] {
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("CREATE TABLE") && !upper.contains("ALTER TABLE") && !upper.contains("DROP TABLE"));
            assert!(!upper.contains("DELETE FROM") && !upper.contains("TRUNCATE "));
        }
        assert!(!REVIEW_CONVERSATION_SQL.contains(r#""membershipJoinedAt" ="#));
        assert!(!REVOKE_CONVERSATION_SQL.contains(r#""membershipJoinedAt" ="#));
        assert!(REVOKE_CONVERSATION_SQL.contains(r#""messages" = '[]'::jsonb"#));
        assert!(REVOKE_CONVERSATION_SQL.contains(r#""requestDigest" = NULL"#));
    }

    #[test]
    fn digest_cursor_and_input_validation_match_contract() {
        let req_id = "11111111-1111-4111-8111-111111111111";
        let body = json!({
            "requestId": req_id.to_ascii_uppercase(),
            "title": "  장면 구성 질문  ",
            "consent": true,
            "consentVersion": 1,
            "messages": [
                { "id": "m1", "role": "user", "speaker": "학생", "content": "구도가 궁금해요." },
                { "id": "m2", "role": "assistant", "speaker": "튜터", "content": "여백을 활용해 보세요." }
            ]
        });
        let parsed = parse_create_input(&body).unwrap();
        assert_eq!(parsed.request_id, req_id);
        assert_eq!(parsed.title, "장면 구성 질문");
        let canonical = concat!(
            r#"{"title":"장면 구성 질문","messages":["#,
            r#"{"id":"m1","role":"user","speaker":"학생","content":"구도가 궁금해요."},"#,
            r#"{"id":"m2","role":"assistant","speaker":"튜터","content":"여백을 활용해 보세요."}"#,
            r#"],"consentVersion":1}"#
        );
        assert_eq!(hash_conversation_digest(&parsed).unwrap(), sha256_hex(canonical.as_bytes()));
        let cursor = "2026-12-01T00:00:00.123Z_11111111-1111-4111-8111-111111111111";
        assert_eq!(parse_cursor(cursor), Some(("2026-12-01T00:00:00.123Z".to_string(), req_id.to_string())));
        assert!(parse_cursor("2026-12-01T00:00:00.123456Z_11111111-1111-4111-8111-111111111111").is_none());
        assert!(parse_review_input(&json!({ "revision": 1, "status": "rejected", "reason": "  " })).is_err());
        assert!(parse_review_input(&json!({ "revision": 1, "status": "approved", "reason": "" })).is_ok());
    }
}
