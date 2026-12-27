#![forbid(unsafe_code)]
//! 교육 포트폴리오 서버 내보내기(`0150_education_portfolio_export.sql`) PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! 운영 전제 및 불변식:
//! - 자동 DDL 금지(`0150_education_portfolio_export.sql`, `0143_education_institution_class.sql`이 정본).
//! - **트랜잭션 풀러 읽기 전용(RO) 함정 회피**: `get_export`, `list_exports`, `download_export`는
//!   `with_query_client` 안에서 행을 수정(`UPDATE`)하지 않고 SQL `CASE` 식으로 `'expired'` 상태를 계산한다.
//!   실제 영속 갱신은 호출자가 별도로 `mark_expired`(`with_rw_tx`)를 실행한다.
//! - `"fileBytes"`(`bytea`)는 목록·단건 조회 SQL에서 절대 선택하지 않으며 JSON 보기에 직렬화하지 않는다.
//! - `download_export`에서 만료 건은 `PgRwError::Conflict { code: Some("GONE"), .. }`로 반환한다(HTTP 410 매핑용).
//! - ZIP 조립·해싱은 DB 트랜잭션 밖에서 수행하고, `complete_export`가 `0150` CHECK 제약을 사전 검증한다.

use std::collections::HashSet;

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const LOCK_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL lock_timeout = '3s'";
const MAX_ASSIGNMENTS: usize = 100;
const MAX_ARCHIVE_BYTES: usize = 20 * 1024 * 1024;
const EXPORT_TTL_MS: u64 = 24 * 60 * 60 * 1_000;
const MAX_ERROR_CHARS: usize = 500;
const GONE_ERROR_CODE: &str = "GONE";

const ROW_DECODE_ERR_MSG: &str = "education portfolio row decode error";
const DB_UNAVAILABLE_MSG: &str = "포트폴리오 내보내기 저장소에 연결하지 못했어요.";
const INVALID_INPUT_MSG: &str = "내보내기 요청이 올바르지 않아요.";
const CLASS_NOT_FOUND_MSG: &str = "반을 찾을 수 없어요.";
const EXPORT_NOT_FOUND_MSG: &str = "내보내기를 찾을 수 없어요.";
const CLASS_ACCESS_DENIED_MSG: &str = "이 반의 구성원만 볼 수 있어요.";
const EXPORT_VIEW_DENIED_MSG: &str = "이 내보내기는 볼 수 없어요.";
const EXPIRED_MSG: &str = "다운로드 기한(24시간)이 지났어요. 다시 내보내기를 요청해 주세요.";

const SELECT_CLASS_ACCESS_SQL: &str = r#"SELECT c."id"::text, c."institutionId"::text, i."ownerId"::text, m."role"::text, m."status"::text
FROM public.education_class c
JOIN public.education_institution i ON i."id" = c."institutionId"
LEFT JOIN public.education_class_member m ON m."classId" = c."id" AND m."userId" = $2::text
WHERE c."id" = $1::text LIMIT 1"#;

const SELECT_ACTIVE_STUDENT_SQL: &str = r#"SELECT "id"::text FROM public.education_class_member
WHERE "classId" = $1::text AND "userId" = $2::text AND "role" = 'student' AND "status" = 'active' LIMIT 1"#;

const LIST_CLASS_ASSIGNMENT_IDS_SQL: &str =
    r#"SELECT "id"::text FROM public.education_assignment WHERE "classId" = $1::text"#;

const INSERT_EXPORT_SQL: &str = r#"INSERT INTO public.education_portfolio_export (
  "id", "classId", "studentId", "requestedBy", "kind", "assignmentIds", "fromWeek", "toWeek",
  "status", "fileSha256", "fileSizeBytes", "fileBytes", "error", "expiresAt", "createdAt", "updatedAt"
) VALUES (
  $1::text, $2::text, $3::text, $4::text, $5::text, $6::jsonb, $7::integer, $8::integer,
  'pending', NULL, NULL, NULL, '', NULL, now(), now()
)
RETURNING "id"::text, "classId"::text, "studentId"::text, "requestedBy"::text, "kind"::text,
  "assignmentIds", "fromWeek", "toWeek", "status"::text, "fileSha256"::text, "fileSizeBytes", "error"::text,
  CASE WHEN "expiresAt" IS NULL THEN NULL ELSE to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

/// RO 안전 메타데이터 조회(`"fileBytes"` 미선택, SQL `CASE`로 만료 계산).
const SELECT_EXPORT_META_SQL: &str = r#"SELECT "id"::text, "classId"::text, "studentId"::text, "requestedBy"::text, "kind"::text,
  "assignmentIds", "fromWeek", "toWeek",
  CASE WHEN "status" = 'ready' AND "expiresAt" IS NOT NULL AND "expiresAt" <= clock_timestamp() THEN 'expired' ELSE "status"::text END,
  "fileSha256"::text, "fileSizeBytes", "error"::text,
  CASE WHEN "expiresAt" IS NULL THEN NULL ELSE to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.education_portfolio_export WHERE "id" = $1::text LIMIT 1"#;

/// RO 안전 목록 조회(`"fileBytes"` 미선택, SQL `CASE`로 만료 계산).
const LIST_EXPORTS_BY_CLASS_SQL: &str = r#"SELECT "id"::text, "classId"::text, "studentId"::text, "requestedBy"::text, "kind"::text,
  "assignmentIds", "fromWeek", "toWeek",
  CASE WHEN "status" = 'ready' AND "expiresAt" IS NOT NULL AND "expiresAt" <= clock_timestamp() THEN 'expired' ELSE "status"::text END,
  "fileSha256"::text, "fileSizeBytes", "error"::text,
  CASE WHEN "expiresAt" IS NULL THEN NULL ELSE to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.education_portfolio_export
WHERE "classId" = $1::text AND ($2::boolean OR "requestedBy" = $3::text OR ("kind" = 'personal' AND "studentId" = $3::text))
ORDER BY "createdAt" DESC, "id" DESC"#;

/// 권한·만료 확인 후에만 `"fileBytes"`를 읽는다(만료/대기/실패 시 본문 전송 회피).
const SELECT_EXPORT_BYTES_SQL: &str = r#"SELECT "kind"::text,
  CASE WHEN "status" = 'ready' AND "expiresAt" IS NOT NULL AND "expiresAt" <= clock_timestamp() THEN 'expired' ELSE "status"::text END,
  "fileBytes", "fileSha256"::text, "error"::text,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.education_portfolio_export WHERE "id" = $1::text LIMIT 1"#;

const SELECT_PENDING_EXPORT_CLASS_SQL: &str = r#"SELECT e."id"::text, e."classId"::text, e."studentId"::text, e."requestedBy"::text,
  e."kind"::text, e."assignmentIds", e."fromWeek", e."toWeek", c."name"::text, i."name"::text
FROM public.education_portfolio_export e
JOIN public.education_class c ON c."id" = e."classId"
JOIN public.education_institution i ON i."id" = c."institutionId"
WHERE e."id" = $1::text AND e."status" = 'pending' LIMIT 1"#;

const LIST_ACTIVE_STUDENT_IDS_SQL: &str = r#"SELECT "userId"::text FROM public.education_class_member
WHERE "classId" = $1::text AND "role" = 'student' AND "status" = 'active' ORDER BY "userId" ASC"#;

const LIST_CLASS_ASSIGNMENTS_SQL: &str = r#"SELECT "id"::text, "title"::text, "week", "dueDate"::text
FROM public.education_assignment WHERE "classId" = $1::text ORDER BY "week" ASC, "createdAt" ASC, "id" ASC"#;

const LIST_SUBMISSIONS_BY_ASSIGNMENTS_SQL: &str = r#"SELECT "id"::text, "assignmentId"::text, "studentId"::text, "status"::text, "contentRef"::text,
  CASE WHEN "submittedAt" IS NULL THEN NULL ELSE to_char(("submittedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END
FROM public.education_submission WHERE "assignmentId" = ANY($1::text[])"#;

const LIST_GRADES_BY_ASSIGNMENTS_SQL: &str = r#"SELECT g."submissionId"::text, g."scores", g."totalScore", g."grade"::text, g."feedback"::text,
  to_char((g."gradedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.education_grade g JOIN public.education_submission s ON s."id" = g."submissionId"
WHERE s."assignmentId" = ANY($1::text[])"#;

const COMPLETE_EXPORT_SQL: &str = r#"UPDATE public.education_portfolio_export
SET "status" = 'ready', "fileBytes" = $2::bytea, "fileSha256" = $3::text, "fileSizeBytes" = $4::integer,
  "expiresAt" = $5::text::timestamptz, "error" = '', "updatedAt" = clock_timestamp()
WHERE "id" = $1::text AND "status" = 'pending'
RETURNING "id"::text, "classId"::text, "studentId"::text, "requestedBy"::text, "kind"::text,
  "assignmentIds", "fromWeek", "toWeek", "status"::text, "fileSha256"::text, "fileSizeBytes", "error"::text,
  CASE WHEN "expiresAt" IS NULL THEN NULL ELSE to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const FAIL_EXPORT_SQL: &str = r#"UPDATE public.education_portfolio_export
SET "status" = 'failed', "error" = $2::text, "updatedAt" = clock_timestamp()
WHERE "id" = $1::text AND "status" = 'pending'
RETURNING "id"::text, "classId"::text, "studentId"::text, "requestedBy"::text, "kind"::text,
  "assignmentIds", "fromWeek", "toWeek", "status"::text, "fileSha256"::text, "fileSizeBytes", "error"::text,
  CASE WHEN "expiresAt" IS NULL THEN NULL ELSE to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

const MARK_EXPIRED_SQL: &str = r#"UPDATE public.education_portfolio_export
SET "status" = 'expired', "updatedAt" = clock_timestamp()
WHERE "id" = $1::text AND "status" = 'ready' AND "expiresAt" IS NOT NULL AND "expiresAt" <= clock_timestamp()
RETURNING "id"::text, "classId"::text, "studentId"::text, "requestedBy"::text, "kind"::text,
  "assignmentIds", "fromWeek", "toWeek", "status"::text, "fileSha256"::text, "fileSizeBytes", "error"::text,
  CASE WHEN "expiresAt" IS NULL THEN NULL ELSE to_char(("expiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortfolioDownload {
    pub file_name: String,
    pub bytes: Vec<u8>,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortfolioSourceGrade {
    pub submission_id: String,
    pub scores: Value,
    pub total_score: i32,
    pub grade: String,
    pub feedback: String,
    pub graded_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortfolioSourceSubmission {
    pub id: String,
    pub assignment_id: String,
    pub student_id: String,
    pub status: String,
    pub content_ref: String,
    pub submitted_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortfolioSourceAssignment {
    pub id: String,
    pub title: String,
    pub week: i32,
    pub due_date: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortfolioGenerationInputs {
    pub export_id: String,
    pub class_id: String,
    pub class_name: String,
    pub institution_name: String,
    pub kind: String,
    pub student_id: Option<String>,
    pub requested_by: String,
    pub student_ids: Vec<String>,
    pub assignments: Vec<PortfolioSourceAssignment>,
    pub submissions: Vec<PortfolioSourceSubmission>,
    pub grades: Vec<PortfolioSourceGrade>,
    pub generated_at_iso: String,
    pub expires_at_iso: String,
}

struct RequestExportInput {
    kind: String,
    student_id: Option<String>,
    assignment_ids: Option<Vec<String>>,
    from_week: Option<i32>,
    to_week: Option<i32>,
}

fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.into())
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    match err.as_db_error().map(|e| e.code().code()) {
        Some("22P02" | "22007" | "22008" | "22003" | "23514" | "23503") => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.into())
        }
        Some("23505") => PgRwError::Conflict { code: None, message: "내보내기 요청이 충돌했어요.".into(), details: None },
        _ => {
            let _ = redact_pg_error_text(&err.to_string(), "");
            PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into())
        }
    }
}

fn require_actor_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(PgRwError::Forbidden("로그인이 필요해요.".into()));
    }
    Ok(trimmed.to_string())
}

fn require_non_empty_id(raw: &str, msg: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 200 {
        return Err(PgRwError::NotFound(msg.into()));
    }
    Ok(trimmed.to_string())
}

fn is_sha256_hex(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
}

pub fn effective_export_status(stored_status: &str, expires_at_ms: Option<i64>, now_ms: i64) -> &str {
    if stored_status == "ready" && expires_at_ms.is_some_and(|exp| exp <= now_ms) {
        "expired"
    } else {
        stored_status
    }
}

pub fn portfolio_zip_file_name(kind: &str, created_at_iso: &str) -> String {
    let stamp: String = created_at_iso.chars().filter(char::is_ascii_digit).take(12).collect();
    format!("toonstudio-portfolio-{kind}-{stamp}.zip")
}

fn parse_assignment_ids(val: Option<&Value>) -> Result<Option<Vec<String>>, PgRwError> {
    let Some(v) = val.filter(|v| !v.is_null()) else {
        return Ok(None);
    };
    let Some(arr) = v.as_array().filter(|a| !a.is_empty() && a.len() <= MAX_ASSIGNMENTS) else {
        return Err(PgRwError::BadRequest("과제 선택이 올바르지 않아요.".into()));
    };
    let mut seen = HashSet::with_capacity(arr.len());
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(id) = item.as_str().filter(|s| !s.is_empty() && s.len() <= 120) else {
            return Err(PgRwError::BadRequest("과제 선택이 올바르지 않아요.".into()));
        };
        if seen.insert(id) {
            out.push(id.to_string());
        }
    }
    Ok(Some(out))
}

fn parse_week(val: Option<&Value>) -> Result<Option<i32>, PgRwError> {
    let Some(v) = val.filter(|v| !v.is_null()) else {
        return Ok(None);
    };
    let n = v
        .as_i64()
        .filter(|&w| (1..=24).contains(&w))
        .and_then(|w| i32::try_from(w).ok())
        .ok_or_else(|| PgRwError::BadRequest("주차는 1–24주 사이여야 해요.".into()))?;
    Ok(Some(n))
}

fn parse_request_export_input(body: &Value, actor_id: &str, is_teacher: bool) -> Result<RequestExportInput, PgRwError> {
    let Some(map) = body.as_object() else {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    };
    let kind = map.get("kind").and_then(Value::as_str).unwrap_or("");
    if kind != "personal" && kind != "class" {
        return Err(PgRwError::BadRequest("내보내기 종류는 personal 또는 class여야 해요.".into()));
    }
    let student_id = if kind == "personal" {
        let sid = match map.get("studentId") {
            None => actor_id.to_string(),
            Some(v) => v
                .as_str()
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .ok_or_else(|| PgRwError::BadRequest("학습자 식별자가 올바르지 않아요.".into()))?,
        };
        if sid != actor_id && !is_teacher {
            return Err(PgRwError::Forbidden("다른 학습자의 포트폴리오는 내보낼 수 없어요.".into()));
        }
        Some(sid)
    } else {
        if map.contains_key("studentId") {
            return Err(PgRwError::BadRequest("반 전체 내보내기에는 학습자를 지정하지 않아요.".into()));
        }
        if !is_teacher {
            return Err(PgRwError::Forbidden("반 전체 내보내기는 강사 또는 기관 관리자만 할 수 있어요.".into()));
        }
        None
    };
    let assignment_ids = parse_assignment_ids(map.get("assignmentIds"))?;
    let from_week = parse_week(map.get("fromWeek"))?;
    let to_week = parse_week(map.get("toWeek"))?;
    if let (Some(from), Some(to)) = (from_week, to_week) {
        if from > to {
            return Err(PgRwError::BadRequest("시작 주차가 끝 주차보다 늦어요.".into()));
        }
    }
    Ok(RequestExportInput { kind: kind.to_string(), student_id, assignment_ids, from_week, to_week })
}

async fn require_class_access(client: &PgRwClient<'_>, class_id: &str, actor_id: &str) -> Result<bool, PgRwError> {
    let row = client
        .query_opt(SELECT_CLASS_ACCESS_SQL, &[&class_id, &actor_id])
        .await
        .map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(CLASS_NOT_FOUND_MSG.into()))?;
    let owner_id: String = row.try_get(2).map_err(decode_err)?;
    if owner_id == actor_id {
        return Ok(true);
    }
    let role: Option<String> = row.try_get(3).map_err(decode_err)?;
    let status: Option<String> = row.try_get(4).map_err(decode_err)?;
    if status.as_deref() != Some("active") {
        return Err(PgRwError::Forbidden(CLASS_ACCESS_DENIED_MSG.into()));
    }
    match role.as_deref() {
        Some("instructor") => Ok(true),
        Some("student") => Ok(false),
        _ => Err(PgRwError::Forbidden(CLASS_ACCESS_DENIED_MSG.into())),
    }
}

fn can_view_export(is_teacher: bool, actor_id: &str, requested_by: &str, kind: &str, student_id: Option<&str>) -> bool {
    is_teacher || requested_by == actor_id || (kind == "personal" && student_id == Some(actor_id))
}

/// 포트폴리오 내보내기 보기 JSON(`"fileBytes"`는 절대 포함하지 않는다).
fn project_export_view(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "classId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "studentId": row.try_get::<_, Option<String>>(2).map_err(decode_err)?,
        "requestedBy": row.try_get::<_, String>(3).map_err(decode_err)?,
        "kind": row.try_get::<_, String>(4).map_err(decode_err)?,
        "assignmentIds": row.try_get::<_, Option<Value>>(5).map_err(decode_err)?,
        "fromWeek": row.try_get::<_, Option<i32>>(6).map_err(decode_err)?,
        "toWeek": row.try_get::<_, Option<i32>>(7).map_err(decode_err)?,
        "status": row.try_get::<_, String>(8).map_err(decode_err)?,
        "fileSha256": row.try_get::<_, Option<String>>(9).map_err(decode_err)?,
        "fileSizeBytes": row.try_get::<_, Option<i32>>(10).map_err(decode_err)?,
        "error": row.try_get::<_, String>(11).map_err(decode_err)?,
        "expiresAt": row.try_get::<_, Option<String>>(12).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(13).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(14).map_err(decode_err)?,
    }))
}

fn export_status_conflict(status: &str, error_text: &str) -> PgRwError {
    match status {
        "pending" => PgRwError::Conflict { code: None, message: "포트폴리오를 아직 만드는 중이에요.".into(), details: None },
        "failed" => PgRwError::Conflict {
            code: None,
            message: if error_text.is_empty() { "포트폴리오를 만드는 데 실패했어요.".into() } else { error_text.to_string() },
            details: None,
        },
        "expired" => PgRwError::Conflict { code: Some(GONE_ERROR_CODE.into()), message: EXPIRED_MSG.into(), details: None },
        _ => PgRwError::Conflict { code: None, message: "내보내기 파일을 찾을 수 없어요.".into(), details: None },
    }
}

/// 1. `POST /api/education/classes/:classId/portfolio-exports`
pub fn request_export(pool: &PgRwPool, actor_id: &str, class_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let class = require_non_empty_id(class_id, CLASS_NOT_FOUND_MSG)?;
    let body_owned = body.clone();
    let new_id = random_uuid_v4();

    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            let is_teacher = require_class_access(&client, &class, &actor).await?;
            let input = parse_request_export_input(&body_owned, &actor, is_teacher)?;
            if let Some(ref sid) = input.student_id {
                if client.query_opt(SELECT_ACTIVE_STUDENT_SQL, &[&class, sid]).await.map_err(map_pg_error)?.is_none() {
                    return Err(PgRwError::BadRequest("해당 학습자가 이 반에 없어요.".into()));
                }
            }
            if let Some(ref requested_ids) = input.assignment_ids {
                let rows = client.query(LIST_CLASS_ASSIGNMENT_IDS_SQL, &[&class]).await.map_err(map_pg_error)?;
                let mut known = HashSet::with_capacity(rows.len());
                for row in rows {
                    known.insert(row.try_get::<_, String>(0).map_err(decode_err)?);
                }
                if requested_ids.iter().any(|id| !known.contains(id)) {
                    return Err(PgRwError::BadRequest("반에 없는 과제가 포함돼 있어요.".into()));
                }
            }
            let ids_json = input.assignment_ids.map(|ids| Value::Array(ids.into_iter().map(Value::String).collect()));
            let row = client
                .query_opt(INSERT_EXPORT_SQL, &[&new_id, &class, &input.student_id, &actor, &input.kind, &ids_json, &input.from_week, &input.to_week])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into()))?;
            Ok(json!({ "export": project_export_view(&row)? }))
        })
    })
}

/// 2. `GET /api/education/classes/:classId/portfolio-exports` (RO 안전: 쓰기·락 없음, `fileBytes` 미조회)
pub fn list_exports(pool: &PgRwPool, actor_id: &str, class_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let class = require_non_empty_id(class_id, CLASS_NOT_FOUND_MSG)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            let is_teacher = require_class_access(&client, &class, &actor).await?;
            let rows = client.query(LIST_EXPORTS_BY_CLASS_SQL, &[&class, &is_teacher, &actor]).await.map_err(map_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(project_export_view(row)?);
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 3. `GET /api/education/portfolio-exports/:exportId` (RO 안전: 쓰기·락 없음, `fileBytes` 미조회)
pub fn get_export(pool: &PgRwPool, actor_id: &str, export_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let id = require_non_empty_id(export_id, EXPORT_NOT_FOUND_MSG)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_EXPORT_META_SQL, &[&id])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(EXPORT_NOT_FOUND_MSG.into()))?;
            let class_id: String = row.try_get(1).map_err(decode_err)?;
            let student_id: Option<String> = row.try_get(2).map_err(decode_err)?;
            let requested_by: String = row.try_get(3).map_err(decode_err)?;
            let kind: String = row.try_get(4).map_err(decode_err)?;
            let is_teacher = require_class_access(&client, &class_id, &actor).await?;
            if !can_view_export(is_teacher, &actor, &requested_by, &kind, student_id.as_deref()) {
                return Err(PgRwError::Forbidden(EXPORT_VIEW_DENIED_MSG.into()));
            }
            Ok(json!({ "export": project_export_view(&row)? }))
        })
    })
}

/// 4. `GET /api/education/portfolio-exports/:exportId/download` (RO 안전: 권한·만료 확인 후에만 `fileBytes` 조회)
pub fn download_export(pool: &PgRwPool, actor_id: &str, export_id: &str) -> Result<PortfolioDownload, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let id = require_non_empty_id(export_id, EXPORT_NOT_FOUND_MSG)?;
    pool.with_query_client(|client| {
        Box::pin(async move {
            let meta = client
                .query_opt(SELECT_EXPORT_META_SQL, &[&id])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(EXPORT_NOT_FOUND_MSG.into()))?;
            let class_id: String = meta.try_get(1).map_err(decode_err)?;
            let student_id: Option<String> = meta.try_get(2).map_err(decode_err)?;
            let requested_by: String = meta.try_get(3).map_err(decode_err)?;
            let kind: String = meta.try_get(4).map_err(decode_err)?;
            let status: String = meta.try_get(8).map_err(decode_err)?;
            let error_text: String = meta.try_get(11).map_err(decode_err)?;
            let is_teacher = require_class_access(&client, &class_id, &actor).await?;
            if !can_view_export(is_teacher, &actor, &requested_by, &kind, student_id.as_deref()) {
                return Err(PgRwError::Forbidden(EXPORT_VIEW_DENIED_MSG.into()));
            }
            if status != "ready" {
                return Err(export_status_conflict(&status, &error_text));
            }
            let row = client
                .query_opt(SELECT_EXPORT_BYTES_SQL, &[&id])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(EXPORT_NOT_FOUND_MSG.into()))?;
            let effective_status: String = row.try_get(1).map_err(decode_err)?;
            let row_error: String = row.try_get(4).map_err(decode_err)?;
            if effective_status != "ready" {
                return Err(export_status_conflict(&effective_status, &row_error));
            }
            let (Some(bytes), Some(sha256)) = (
                row.try_get::<_, Option<Vec<u8>>>(2).map_err(decode_err)?,
                row.try_get::<_, Option<String>>(3).map_err(decode_err)?,
            ) else {
                return Err(export_status_conflict("missing", ""));
            };
            let row_kind: String = row.try_get(0).map_err(decode_err)?;
            let created_at: String = row.try_get(5).map_err(decode_err)?;
            Ok(PortfolioDownload { file_name: portfolio_zip_file_name(&row_kind, &created_at), bytes, sha256 })
        })
    })
}

/// DB 트랜잭션 밖에서 ZIP을 조립할 수 있도록 `pending` 작업의 원천 데이터를 읽기 전용으로 적재한다.
pub fn load_generation_inputs(pool: &PgRwPool, export_id: &str, now_ms: u64) -> Result<Option<PortfolioGenerationInputs>, PgRwError> {
    let id = require_non_empty_id(export_id, EXPORT_NOT_FOUND_MSG)?;
    let generated_at_iso = format_iso8601_utc(now_ms);
    let expires_at_iso = format_iso8601_utc(now_ms.saturating_add(EXPORT_TTL_MS));
    pool.with_query_client(|client| {
        Box::pin(async move {
            let Some(job) = client.query_opt(SELECT_PENDING_EXPORT_CLASS_SQL, &[&id]).await.map_err(map_pg_error)? else {
                return Ok(None);
            };
            let class_id: String = job.try_get(1).map_err(decode_err)?;
            let student_id: Option<String> = job.try_get(2).map_err(decode_err)?;
            let requested_by: String = job.try_get(3).map_err(decode_err)?;
            let kind: String = job.try_get(4).map_err(decode_err)?;
            let filter_ids: Option<HashSet<String>> = job
                .try_get::<_, Option<Value>>(5)
                .map_err(decode_err)?
                .and_then(|v| v.as_array().cloned())
                .map(|arr| arr.into_iter().filter_map(|it| it.as_str().map(str::to_string)).collect());
            let from_week: Option<i32> = job.try_get(6).map_err(decode_err)?;
            let to_week: Option<i32> = job.try_get(7).map_err(decode_err)?;
            let student_ids: Vec<String> = if kind == "class" {
                client
                    .query(LIST_ACTIVE_STUDENT_IDS_SQL, &[&class_id])
                    .await
                    .map_err(map_pg_error)?
                    .into_iter()
                    .map(|r| r.try_get::<_, String>(0).map_err(decode_err))
                    .collect::<Result<Vec<_>, _>>()?
            } else {
                vec![student_id.clone().unwrap_or_else(|| requested_by.clone())]
            };
            let mut assignments = Vec::new();
            let mut selected_ids = Vec::new();
            for row in client.query(LIST_CLASS_ASSIGNMENTS_SQL, &[&class_id]).await.map_err(map_pg_error)? {
                let aid: String = row.try_get(0).map_err(decode_err)?;
                let week: i32 = row.try_get(2).map_err(decode_err)?;
                if filter_ids.as_ref().is_some_and(|set| !set.contains(aid.as_str()))
                    || from_week.is_some_and(|f| week < f)
                    || to_week.is_some_and(|t| week > t)
                {
                    continue;
                }
                selected_ids.push(aid.clone());
                assignments.push(PortfolioSourceAssignment {
                    id: aid,
                    title: row.try_get(1).map_err(decode_err)?,
                    week,
                    due_date: row.try_get(3).map_err(decode_err)?,
                });
            }
            let (submissions, grades) = if selected_ids.is_empty() {
                (Vec::new(), Vec::new())
            } else {
                let mut subs = Vec::new();
                for r in client.query(LIST_SUBMISSIONS_BY_ASSIGNMENTS_SQL, &[&selected_ids]).await.map_err(map_pg_error)? {
                    subs.push(PortfolioSourceSubmission {
                        id: r.try_get(0).map_err(decode_err)?,
                        assignment_id: r.try_get(1).map_err(decode_err)?,
                        student_id: r.try_get(2).map_err(decode_err)?,
                        status: r.try_get(3).map_err(decode_err)?,
                        content_ref: r.try_get(4).map_err(decode_err)?,
                        submitted_at: r.try_get(5).map_err(decode_err)?,
                    });
                }
                let mut grs = Vec::new();
                for r in client.query(LIST_GRADES_BY_ASSIGNMENTS_SQL, &[&selected_ids]).await.map_err(map_pg_error)? {
                    grs.push(PortfolioSourceGrade {
                        submission_id: r.try_get(0).map_err(decode_err)?,
                        scores: r.try_get(1).map_err(decode_err)?,
                        total_score: r.try_get(2).map_err(decode_err)?,
                        grade: r.try_get(3).map_err(decode_err)?,
                        feedback: r.try_get(4).map_err(decode_err)?,
                        graded_at: r.try_get(5).map_err(decode_err)?,
                    });
                }
                (subs, grs)
            };
            Ok(Some(PortfolioGenerationInputs {
                export_id: id,
                class_id,
                class_name: job.try_get(8).map_err(decode_err)?,
                institution_name: job.try_get(9).map_err(decode_err)?,
                kind,
                student_id,
                requested_by,
                student_ids,
                assignments,
                submissions,
                grades,
                generated_at_iso,
                expires_at_iso,
            }))
        })
    })
}

/// 생성된 ZIP 바이트를 `ready`로 저장한다(`0150` CHECK 제약 사전 검증).
pub fn complete_export(pool: &PgRwPool, export_id: &str, bytes: Vec<u8>, file_sha256: &str, expires_at_iso: &str) -> Result<Option<Value>, PgRwError> {
    let id = require_non_empty_id(export_id, EXPORT_NOT_FOUND_MSG)?;
    if bytes.is_empty() || bytes.len() > MAX_ARCHIVE_BYTES || !is_sha256_hex(file_sha256) || parse_iso8601_ms(expires_at_iso).is_none() {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let file_size = i32::try_from(bytes.len()).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.into()))?;
    let (sha, exp) = (file_sha256.to_string(), expires_at_iso.to_string());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let row = PgRwClient::Tx(tx)
                .query_opt(COMPLETE_EXPORT_SQL, &[&id, &bytes, &sha, &file_size, &exp])
                .await
                .map_err(map_pg_error)?;
            row.map(|r| project_export_view(&r)).transpose()
        })
    })
}

/// 실패한 `pending` 작업을 `failed`로 기록한다.
pub fn fail_export(pool: &PgRwPool, export_id: &str, error_message: &str) -> Result<Option<Value>, PgRwError> {
    let id = require_non_empty_id(export_id, EXPORT_NOT_FOUND_MSG)?;
    let sanitized: String = redact_pg_error_text(error_message, "").chars().take(MAX_ERROR_CHARS).collect();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let row = PgRwClient::Tx(tx).query_opt(FAIL_EXPORT_SQL, &[&id, &sanitized]).await.map_err(map_pg_error)?;
            row.map(|r| project_export_view(&r)).transpose()
        })
    })
}

/// 만료 기한이 지난 `ready` 작업을 별도 쓰기 트랜잭션(`with_rw_tx`)으로 `'expired'`로 영속 갱신한다.
pub fn mark_expired(pool: &PgRwPool, export_id: &str) -> Result<Option<Value>, PgRwError> {
    let id = require_non_empty_id(export_id, EXPORT_NOT_FOUND_MSG)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let row = PgRwClient::Tx(tx).query_opt(MARK_EXPIRED_SQL, &[&id]).await.map_err(map_pg_error)?;
            row.map(|r| project_export_view(&r)).transpose()
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_queries_are_lock_free_and_omit_file_bytes() {
        for sql in [SELECT_EXPORT_META_SQL, LIST_EXPORTS_BY_CLASS_SQL, SELECT_PENDING_EXPORT_CLASS_SQL] {
            let upper = sql.to_ascii_uppercase();
            assert!(!sql.contains("fileBytes"));
            assert!(!upper.contains("FOR SHARE") && !upper.contains("FOR UPDATE") && !upper.contains("UPDATE "));
        }
        assert!(SELECT_EXPORT_META_SQL.contains("THEN 'expired'"));
        assert!(LIST_EXPORTS_BY_CLASS_SQL.contains("THEN 'expired'"));
        assert!(SELECT_EXPORT_BYTES_SQL.contains("THEN 'expired'"));
        for sql in [
            INSERT_EXPORT_SQL, SELECT_EXPORT_META_SQL, LIST_EXPORTS_BY_CLASS_SQL,
            SELECT_EXPORT_BYTES_SQL, COMPLETE_EXPORT_SQL, FAIL_EXPORT_SQL, MARK_EXPIRED_SQL,
        ] {
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("CREATE TABLE") && !upper.contains("ALTER TABLE") && !upper.contains("DROP TABLE"));
        }
    }

    #[test]
    fn computes_expiry_filename_and_validates_request_and_download_contract() {
        assert_eq!(effective_export_status("ready", Some(1_000), 1_000), "expired");
        assert_eq!(effective_export_status("ready", Some(1_001), 1_000), "ready");
        assert_eq!(effective_export_status("pending", Some(500), 1_000), "pending");
        assert_eq!(portfolio_zip_file_name("class", "2026-12-27T11:13:52.123Z"), "toonstudio-portfolio-class-202612271113.zip");
        match export_status_conflict("expired", "") {
            PgRwError::Conflict { code, .. } => assert_eq!(code.as_deref(), Some("GONE")),
            other => panic!("expected expired conflict with GONE code, got {other:?}"),
        }
        assert!(parse_request_export_input(&json!({ "kind": "class", "studentId": "stu-1" }), "teacher-1", true).is_err());
        assert!(parse_request_export_input(&json!({ "kind": "personal", "studentId": "other" }), "stu-1", false).is_err());
        let ok = parse_request_export_input(&json!({ "kind": "personal", "assignmentIds": ["a1", "a1", "a2"], "fromWeek": 1, "toWeek": 4 }), "stu-1", false).unwrap();
        assert_eq!(ok.assignment_ids, Some(vec!["a1".into(), "a2".into()]));
        assert!(parse_request_export_input(&json!({ "kind": "personal", "fromWeek": 5, "toWeek": 2 }), "stu-1", false).is_err());
        assert!(format!("{:?}", PortfolioDownload { file_name: "p.zip".into(), bytes: vec![80, 75], sha256: "a".repeat(64) }).contains("p.zip"));
    }
}
