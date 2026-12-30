#![forbid(unsafe_code)]
//! 교육 Canvas LMS 연동(`0149_education_canvas_feedback.sql`, `0151_education_canvas_rubric_mapping.sql`)
//! PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! 운영 전제 및 불변식:
//! - 자동 DDL 금지(`0149`, `0151`, `0143` 마이그레이션이 정본).
//! - **비밀값 비노출**: `"apiTokenEncrypted"`는 연결 조회·응답 JSON·`Debug`·오류 문자열 어디에도 직렬화하지 않는다.
//!   유일하게 `prepare_canvas_feedback`만 DB 밖 복호화 전달용 비공개 필드에 담는다.
//! - **분리형(Split-phase) 피드백 전송**: `prepare_canvas_feedback`(`with_query_client`, 락 없음) ->
//!   DB 트랜잭션 밖에서 토큰 복호화 및 Canvas HTTP `PUT` -> `record_canvas_delivery`(`with_rw_tx`).
//! - `education_canvas_rubric_mapping."pointsPossible"`은 PG `real`(`float4`)이므로 `f32`로 바인딩·디코딩한다.
//! - `v1.<iv>.<tag>.<ciphertext>` 암복호화는 외부 계층이 수행하며, 이 모듈은 봉투 형식만 검증한다.

use std::collections::HashSet;
use std::fmt;
use std::fmt::Write as _;
use std::net::{Ipv4Addr, Ipv6Addr};

use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{base64url_decode, format_iso8601_utc, random_uuid_v4, sha256_hex};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const LOCK_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL lock_timeout = '3s'";
const RUBRIC_AXES: [&str; 5] = ["direction-composition", "perspective-anatomy", "lineart-pressure", "balloon-readability", "finish-polish"];
const CANVAS_RUBRIC_POINTS_MIN: f64 = 0.5;
const CANVAS_RUBRIC_POINTS_MAX: f64 = 100.0;
const MAX_ERROR_CHARS: usize = 500;

const ROW_DECODE_ERR_MSG: &str = "education canvas row decode error";
const DB_UNAVAILABLE_MSG: &str = "Canvas 연동 저장소에 연결하지 못했어요.";
const INVALID_INPUT_MSG: &str = "Canvas 요청 입력 내용을 확인해 주세요.";
const INSTITUTION_NOT_FOUND_MSG: &str = "교육 기관을 찾을 수 없어요.";
const OWNER_ONLY_MSG: &str = "기관 관리자만 할 수 있어요.";
const CONNECTION_NOT_FOUND_MSG: &str = "Canvas 연결을 찾을 수 없어요.";
const CONNECTION_MISSING_MSG: &str = "등록된 Canvas 연결이 없어요.";
const MAPPING_NOT_FOUND_MSG: &str = "Canvas 루브릭 매핑을 찾을 수 없어요.";
const DUPLICATE_DELIVERY_MSG: &str = "이미 Canvas에 전송한 피드백이에요.";
const DUPLICATE_CONSTRAINT: &str = "uq_education_canvas_delivery_sent_content";

const SELECT_INSTITUTION_OWNER_SQL: &str = r#"SELECT "id"::text, "ownerId"::text FROM public.education_institution WHERE "id" = $1::text LIMIT 1"#;
const SELECT_INSTRUCTOR_IN_INSTITUTION_SQL: &str = r#"SELECT 1 FROM public.education_class c JOIN public.education_class_member m ON m."classId" = c."id" WHERE c."institutionId" = $1::text AND m."userId" = $2::text AND m."status" = 'active' AND m."role" = 'instructor' LIMIT 1"#;
const UPSERT_CANVAS_CONNECTION_SQL: &str = r#"INSERT INTO public.education_canvas_connection ("id", "institutionId", "canvasBaseUrl", "apiTokenEncrypted", "status", "createdBy", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, 'active', $5::text, now(), now()) ON CONFLICT ("institutionId") DO UPDATE SET "canvasBaseUrl" = EXCLUDED."canvasBaseUrl", "apiTokenEncrypted" = EXCLUDED."apiTokenEncrypted", "status" = 'active', "updatedAt" = clock_timestamp() RETURNING "institutionId"::text, "canvasBaseUrl"::text, "status"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
/// 연결 상태 조회 SQL: `"apiTokenEncrypted"`를 절대 선택하지 않는다.
const SELECT_CANVAS_CONNECTION_VIEW_SQL: &str = r#"SELECT "institutionId"::text, "canvasBaseUrl"::text, "status"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.education_canvas_connection WHERE "institutionId" = $1::text LIMIT 1"#;
const DISABLE_CANVAS_CONNECTION_SQL: &str = r#"UPDATE public.education_canvas_connection SET "status" = 'disabled', "updatedAt" = clock_timestamp() WHERE "institutionId" = $1::text RETURNING "institutionId"::text, "canvasBaseUrl"::text, "status"::text, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPSERT_RUBRIC_MAPPING_SQL: &str = r#"INSERT INTO public.education_canvas_rubric_mapping ("id", "institutionId", "canvasCourseId", "canvasAssignmentId", "axis", "criterionId", "pointsPossible", "createdBy", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::real, $8::text, now(), now()) ON CONFLICT ("institutionId", "canvasCourseId", "canvasAssignmentId", "axis") DO UPDATE SET "criterionId" = EXCLUDED."criterionId", "pointsPossible" = EXCLUDED."pointsPossible", "updatedAt" = clock_timestamp() RETURNING "id"::text, "institutionId"::text, "canvasCourseId"::text, "canvasAssignmentId"::text, "axis"::text, "criterionId"::text, "pointsPossible", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const DELETE_RUBRIC_MAPPING_BY_AXIS_SQL: &str = r#"DELETE FROM public.education_canvas_rubric_mapping WHERE "institutionId" = $1::text AND "canvasCourseId" = $2::text AND "canvasAssignmentId" = $3::text AND "axis" = $4::text"#;
const LIST_RUBRIC_MAPPINGS_SQL: &str = r#"SELECT "id"::text, "institutionId"::text, "canvasCourseId"::text, "canvasAssignmentId"::text, "axis"::text, "criterionId"::text, "pointsPossible", to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.education_canvas_rubric_mapping WHERE "institutionId" = $1::text AND "canvasCourseId" = $2::text AND "canvasAssignmentId" = $3::text ORDER BY "axis" ASC"#;
const DELETE_RUBRIC_MAPPING_BY_ID_SQL: &str = r#"DELETE FROM public.education_canvas_rubric_mapping WHERE "id" = $1::text AND "institutionId" = $2::text RETURNING "id"::text"#;
const SELECT_SUBMISSION_CONTEXT_SQL: &str = r#"SELECT s."id"::text, a."classId"::text, c."institutionId"::text, i."ownerId"::text, m."role"::text, m."status"::text FROM public.education_submission s JOIN public.education_assignment a ON a."id" = s."assignmentId" JOIN public.education_class c ON c."id" = a."classId" JOIN public.education_institution i ON i."id" = c."institutionId" LEFT JOIN public.education_class_member m ON m."classId" = c."id" AND m."userId" = $2::text WHERE s."id" = $1::text LIMIT 1"#;
const SELECT_GRADE_BY_SUBMISSION_SQL: &str = r#"SELECT "id"::text, "scores", "totalScore", "grade"::text, "feedback"::text FROM public.education_grade WHERE "submissionId" = $1::text LIMIT 1"#;
/// 분리형 전송 1단계 전용: 활성 연결의 암호문 봉투를 읽기 전용으로 조회한다(외부 직렬화 금지).
const SELECT_ACTIVE_CONNECTION_FOR_DELIVERY_SQL: &str = r#"SELECT "canvasBaseUrl"::text, "apiTokenEncrypted"::text FROM public.education_canvas_connection WHERE "institutionId" = $1::text AND "status" = 'active' LIMIT 1"#;
const SELECT_SENT_DELIVERY_EXISTS_SQL: &str = r#"SELECT 1 FROM public.education_canvas_feedback_delivery WHERE "gradeId" = $1::text AND "feedbackHash" = $2::text AND "status" = 'sent' LIMIT 1"#;
const INSERT_DELIVERY_SQL: &str = r#"INSERT INTO public.education_canvas_feedback_delivery ("id", "gradeId", "submissionId", "canvasCourseId", "canvasAssignmentId", "canvasUserId", "feedbackHash", "status", "canvasCommentId", "errorMessage", "attemptedAt", "sentAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::text, $11::text::timestamptz, $12::text::timestamptz, now(), now()) RETURNING "id"::text, "gradeId"::text, "submissionId"::text, "canvasCourseId"::text, "canvasAssignmentId"::text, "canvasUserId"::text, "status"::text, "canvasCommentId"::text, "errorMessage"::text, to_char(("attemptedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN "sentAt" IS NULL THEN NULL ELSE to_char(("sentAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const LIST_DELIVERIES_BY_SUBMISSION_SQL: &str = r#"SELECT "id"::text, "gradeId"::text, "submissionId"::text, "canvasCourseId"::text, "canvasAssignmentId"::text, "canvasUserId"::text, "status"::text, "canvasCommentId"::text, "errorMessage"::text, to_char(("attemptedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN "sentAt" IS NULL THEN NULL ELSE to_char(("sentAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.education_canvas_feedback_delivery WHERE "submissionId" = $1::text ORDER BY "createdAt" DESC, "id" DESC"#;

#[derive(Debug, Clone, PartialEq)]
pub struct CanvasRubricAssessmentEntry {
    pub criterion_id: String,
    pub points: f64,
    pub comment: String,
}

/// 분리형 전송 1단계 산출물. `api_token_encrypted`는 비공개 필드이며 `Debug` 출력에서 가려진다.
pub struct PreparedCanvasDelivery {
    pub grade_id: String,
    pub submission_id: String,
    pub canvas_base_url: String,
    api_token_encrypted: String,
    pub canvas_course_id: String,
    pub canvas_assignment_id: String,
    pub canvas_user_id: String,
    pub text_comment: String,
    pub rubric_assessment: Vec<CanvasRubricAssessmentEntry>,
    pub feedback_hash: String,
}

impl PreparedCanvasDelivery {
    pub fn api_token_encrypted(&self) -> &str {
        &self.api_token_encrypted
    }
}

impl fmt::Debug for PreparedCanvasDelivery {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PreparedCanvasDelivery")
            .field("grade_id", &self.grade_id)
            .field("submission_id", &self.submission_id)
            .field("canvas_base_url", &self.canvas_base_url)
            .field("api_token_encrypted", &"[REDACTED]")
            .field("canvas_course_id", &self.canvas_course_id)
            .field("canvas_assignment_id", &self.canvas_assignment_id)
            .field("canvas_user_id", &self.canvas_user_id)
            .field("rubric_assessment_len", &self.rubric_assessment.len())
            .field("feedback_hash", &self.feedback_hash)
            .finish()
    }
}

#[derive(Debug, Clone)]
pub struct RecordCanvasDeliveryInput {
    pub grade_id: String,
    pub submission_id: String,
    pub canvas_course_id: String,
    pub canvas_assignment_id: String,
    pub canvas_user_id: String,
    pub feedback_hash: String,
    pub status: String,
    pub canvas_comment_id: Option<String>,
    pub error_message: String,
    pub attempted_at_ms: u64,
    pub sent_at_ms: Option<u64>,
}

enum MappingOp {
    Delete(String),
    Upsert { axis: String, criterion_id: String, points_possible: f32 },
}

fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.into())
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        let code = db_err.code().code();
        if code == "23505" {
            let msg = if db_err.constraint() == Some(DUPLICATE_CONSTRAINT) { DUPLICATE_DELIVERY_MSG } else { "Canvas 연동 상태가 충돌했어요." };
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

fn rubric_axis_label_ko(axis: &str) -> &'static str {
    match axis {
        "direction-composition" => "연출 · 구성",
        "perspective-anatomy" => "투시 · 인체",
        "lineart-pressure" => "선화 · 필압",
        "balloon-readability" => "말풍선 · 가독성",
        "finish-polish" => "마감 · 완성도",
        _ => "",
    }
}

pub fn is_canvas_id(raw: &str) -> bool {
    (1..=19).contains(&raw.len()) && raw.bytes().all(|b| b.is_ascii_digit())
}

pub fn is_canvas_criterion_id(raw: &str) -> bool {
    (1..=128).contains(&raw.encode_utf16().count()) && raw.chars().all(|c| !c.is_whitespace() && !c.is_control())
}

pub fn is_canvas_rubric_points_possible(value: f64) -> bool {
    value.is_finite() && (CANVAS_RUBRIC_POINTS_MIN..=CANVAS_RUBRIC_POINTS_MAX).contains(&value)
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

fn is_public_host(raw_host: &str) -> bool {
    let lower = raw_host.trim_end_matches('.').to_ascii_lowercase();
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

pub fn is_canvas_base_url(raw: &str) -> bool {
    if raw.is_empty() || raw.len() > 200 {
        return false;
    }
    let Some(host) = raw.strip_prefix("https://") else {
        return false;
    };
    !host.chars().any(|c| matches!(c, '/' | '?' | '#' | '\\' | '@') || c.is_whitespace() || c.is_control())
        && is_public_host(host)
}

/// TS `education-canvas-crypto.ts`와 동일한 `v1.<iv(12B)>.<tag(16B)>.<ciphertext>` 봉투 형식 검증.
pub fn is_valid_canvas_token_envelope(envelope: &str) -> bool {
    let parts: Vec<&str> = envelope.split('.').collect();
    parts.len() == 4
        && parts[0] == "v1"
        && base64url_decode(parts[1]).is_some_and(|b| b.len() == 12)
        && base64url_decode(parts[2]).is_some_and(|b| b.len() == 16)
        && base64url_decode(parts[3]).is_some_and(|b| !b.is_empty())
}

fn is_sha256_hex(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
}

fn format_clean_number(value: f64) -> String {
    if value.fract() == 0.0 && value.abs() < 1e15 {
        format!("{}", value as i64)
    } else {
        format!("{value}")
    }
}

fn score_for_axis(scores: &Value, axis: &str) -> Option<i64> {
    scores.as_object()?.get(axis)?.as_i64().filter(|&v| (1..=5).contains(&v))
}

fn format_feedback_comment(scores: &Value, total_score: i32, grade: &str, feedback: &str) -> String {
    let parts: Vec<String> = RUBRIC_AXES
        .iter()
        .map(|&axis| format!("{} {}/5", rubric_axis_label_ko(axis), score_for_axis(scores, axis).unwrap_or(0)))
        .collect();
    let mut lines = vec![format!("[ToonStudio 피드백] 등급 {grade} · 합계 {total_score}/25점"), parts.join(" · ")];
    let trimmed = feedback.trim();
    if !trimmed.is_empty() {
        lines.push(trimmed.to_string());
    }
    lines.join("\n")
}

fn build_rubric_assessment(scores: &Value, mappings: &[(String, String, f64)]) -> Vec<CanvasRubricAssessmentEntry> {
    RUBRIC_AXES
        .iter()
        .filter_map(|&axis| {
            let (_, criterion_id, points_possible) = mappings.iter().find(|(a, _, _)| a == axis)?;
            if !is_canvas_criterion_id(criterion_id) || !is_canvas_rubric_points_possible(*points_possible) {
                return None;
            }
            let score = score_for_axis(scores, axis)?;
            let points = ((f64::from(score as i32) / 5.0) * *points_possible * 10.0).round() / 10.0;
            Some(CanvasRubricAssessmentEntry {
                criterion_id: criterion_id.clone(),
                points,
                comment: format!("{} {score}/5", rubric_axis_label_ko(axis)),
            })
        })
        .collect()
}

/// TS `hashCanvasFeedbackContent`와 키 순서·숫자 표기까지 동일하게 SHA-256 해시를 계산한다.
pub fn hash_canvas_feedback_content(
    scores: &Value,
    total_score: i32,
    grade: &str,
    feedback: &str,
    rubric_assessment: &[CanvasRubricAssessmentEntry],
) -> Result<String, PgRwError> {
    let mut axes_buf = String::from("[");
    for (idx, &axis) in RUBRIC_AXES.iter().enumerate() {
        if idx > 0 {
            axes_buf.push(',');
        }
        let _ = write!(axes_buf, "[\"{axis}\",{}]", score_for_axis(scores, axis).unwrap_or(0));
    }
    axes_buf.push(']');
    let mut ra_buf = String::from("[");
    for (idx, entry) in rubric_assessment.iter().enumerate() {
        if idx > 0 {
            ra_buf.push(',');
        }
        let cid = serde_json::to_string(&entry.criterion_id).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.into()))?;
        let _ = write!(ra_buf, "[{cid},{}]", format_clean_number(entry.points));
    }
    ra_buf.push(']');
    let grade_j = serde_json::to_string(grade).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.into()))?;
    let feedback_j = serde_json::to_string(feedback).map_err(|_| PgRwError::BadRequest(INVALID_INPUT_MSG.into()))?;
    let canonical = format!(
        "{{\"axes\":{axes_buf},\"totalScore\":{total_score},\"grade\":{grade_j},\"feedback\":{feedback_j},\"rubricAssessment\":{ra_buf}}}"
    );
    Ok(sha256_hex(canonical.as_bytes()))
}

async fn require_institution_owner(client: &PgRwClient<'_>, institution_id: &str, actor_id: &str) -> Result<(), PgRwError> {
    let row = client
        .query_opt(SELECT_INSTITUTION_OWNER_SQL, &[&institution_id])
        .await
        .map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(INSTITUTION_NOT_FOUND_MSG.into()))?;
    if row.try_get::<_, String>(1).map_err(decode_err)? != actor_id {
        return Err(PgRwError::Forbidden(OWNER_ONLY_MSG.into()));
    }
    Ok(())
}

async fn require_canvas_connection_access(client: &PgRwClient<'_>, institution_id: &str, actor_id: &str) -> Result<(), PgRwError> {
    let row = client
        .query_opt(SELECT_INSTITUTION_OWNER_SQL, &[&institution_id])
        .await
        .map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(INSTITUTION_NOT_FOUND_MSG.into()))?;
    if row.try_get::<_, String>(1).map_err(decode_err)? == actor_id {
        return Ok(());
    }
    if client.query_opt(SELECT_INSTRUCTOR_IN_INSTITUTION_SQL, &[&institution_id, &actor_id]).await.map_err(map_pg_error)?.is_some() {
        return Ok(());
    }
    Err(PgRwError::NotFound(CONNECTION_NOT_FOUND_MSG.into()))
}

async fn require_submission_instructor(client: &PgRwClient<'_>, submission_id: &str, actor_id: &str) -> Result<String, PgRwError> {
    let row = client
        .query_opt(SELECT_SUBMISSION_CONTEXT_SQL, &[&submission_id, &actor_id])
        .await
        .map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("제출을 찾을 수 없어요.".into()))?;
    let inst_id: String = row.try_get(2).map_err(decode_err)?;
    if row.try_get::<_, String>(3).map_err(decode_err)? == actor_id {
        return Ok(inst_id);
    }
    let role: Option<String> = row.try_get(4).map_err(decode_err)?;
    let status: Option<String> = row.try_get(5).map_err(decode_err)?;
    if status.as_deref() != Some("active") {
        return Err(PgRwError::Forbidden("이 반의 구성원만 볼 수 있어요.".into()));
    }
    if role.as_deref() == Some("instructor") {
        return Ok(inst_id);
    }
    Err(PgRwError::Forbidden("강사 또는 기관 관리자만 할 수 있어요.".into()))
}

fn project_connection_view(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "institutionId": row.try_get::<_, String>(0).map_err(decode_err)?, "canvasBaseUrl": row.try_get::<_, String>(1).map_err(decode_err)?,
        "status": row.try_get::<_, String>(2).map_err(decode_err)?, "createdAt": row.try_get::<_, String>(3).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(4).map_err(decode_err)?,
    }))
}
fn project_mapping_view(row: &Row) -> Result<Value, PgRwError> {
    let pts: f32 = row.try_get(6).map_err(decode_err)?;
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?, "institutionId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "canvasCourseId": row.try_get::<_, String>(2).map_err(decode_err)?, "canvasAssignmentId": row.try_get::<_, String>(3).map_err(decode_err)?,
        "axis": row.try_get::<_, String>(4).map_err(decode_err)?, "criterionId": row.try_get::<_, String>(5).map_err(decode_err)?,
        "pointsPossible": f64::from(pts), "createdAt": row.try_get::<_, String>(7).map_err(decode_err)?,
        "updatedAt": row.try_get::<_, String>(8).map_err(decode_err)?,
    }))
}
fn project_delivery_view(row: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?, "gradeId": row.try_get::<_, String>(1).map_err(decode_err)?,
        "submissionId": row.try_get::<_, String>(2).map_err(decode_err)?, "canvasCourseId": row.try_get::<_, String>(3).map_err(decode_err)?,
        "canvasAssignmentId": row.try_get::<_, String>(4).map_err(decode_err)?, "canvasUserId": row.try_get::<_, String>(5).map_err(decode_err)?,
        "status": row.try_get::<_, String>(6).map_err(decode_err)?, "canvasCommentId": row.try_get::<_, Option<String>>(7).map_err(decode_err)?,
        "errorMessage": row.try_get::<_, String>(8).map_err(decode_err)?, "attemptedAt": row.try_get::<_, String>(9).map_err(decode_err)?,
        "sentAt": row.try_get::<_, Option<String>>(10).map_err(decode_err)?, "createdAt": row.try_get::<_, String>(11).map_err(decode_err)?,
    }))
}

/// 1. `POST /api/education/institutions/:institutionId/canvas-connection`
pub fn connect_canvas(pool: &PgRwPool, actor_id: &str, institution_id: &str, canvas_base_url: &str, api_token_encrypted: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let inst = institution_id.trim().to_string();
    if !is_canvas_base_url(canvas_base_url) {
        return Err(PgRwError::BadRequest("Canvas 주소는 https 호스트만 입력할 수 있어요. (예: https://school.instructure.com)".into()));
    }
    if !is_valid_canvas_token_envelope(api_token_encrypted) {
        return Err(PgRwError::BadRequest("암호화된 Canvas 토큰 봉투 형식이 올바르지 않아요.".into()));
    }
    let (base_url, encrypted, new_id) = (canvas_base_url.to_string(), api_token_encrypted.to_string(), random_uuid_v4());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            require_institution_owner(&client, &inst, &actor).await?;
            let row = client
                .query_opt(UPSERT_CANVAS_CONNECTION_SQL, &[&new_id, &inst, &base_url, &encrypted, &actor])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Conflict { code: None, message: "Canvas 연결 저장에 실패했어요.".into(), details: None })?;
            Ok(json!({ "connection": project_connection_view(&row)? }))
        })
    })
}

/// 2. `GET /api/education/institutions/:institutionId/canvas-connection`
pub fn get_canvas_connection(pool: &PgRwPool, actor_id: &str, institution_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let inst = institution_id.trim().to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            require_canvas_connection_access(&client, &inst, &actor).await?;
            let conn = client
                .query_opt(SELECT_CANVAS_CONNECTION_VIEW_SQL, &[&inst])
                .await
                .map_err(map_pg_error)?
                .map(|r| project_connection_view(&r))
                .transpose()?;
            Ok(json!({ "connection": conn }))
        })
    })
}

/// 3. `POST /api/education/institutions/:institutionId/canvas-connection/disable`
pub fn disable_canvas_connection(pool: &PgRwPool, actor_id: &str, institution_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let inst = institution_id.trim().to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            require_institution_owner(&client, &inst, &actor).await?;
            let row = client
                .query_opt(DISABLE_CANVAS_CONNECTION_SQL, &[&inst])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(CONNECTION_MISSING_MSG.into()))?;
            Ok(json!({ "connection": project_connection_view(&row)? }))
        })
    })
}

fn parse_rubric_mapping_ops(body: &Value) -> Result<(String, String, Vec<MappingOp>), PgRwError> {
    let Some(map) = body.as_object() else {
        return Err(PgRwError::BadRequest("Canvas 루브릭 매핑이 올바르지 않아요.".into()));
    };
    let (Some(course_id), Some(assignment_id)) = (
        map.get("canvasCourseId").and_then(Value::as_str).filter(|s| is_canvas_id(s)),
        map.get("canvasAssignmentId").and_then(Value::as_str).filter(|s| is_canvas_id(s)),
    ) else {
        return Err(PgRwError::BadRequest("Canvas 과정·과제 식별자는 숫자여야 해요.".into()));
    };
    let Some(raw_mappings) = map.get("mappings").and_then(Value::as_array).filter(|a| !a.is_empty()) else {
        return Err(PgRwError::BadRequest("매핑할 루브릭 축을 하나 이상 넣어 주세요.".into()));
    };
    if raw_mappings.len() > RUBRIC_AXES.len() {
        return Err(PgRwError::BadRequest("루브릭 축은 5개를 넘을 수 없어요.".into()));
    }
    let mut seen = HashSet::new();
    let mut ops = Vec::with_capacity(raw_mappings.len());
    for entry in raw_mappings {
        let Some(emap) = entry.as_object() else {
            return Err(PgRwError::BadRequest("Canvas 루브릭 매핑이 올바르지 않아요.".into()));
        };
        let Some(axis) = emap.get("axis").and_then(Value::as_str).filter(|a| RUBRIC_AXES.contains(a)) else {
            return Err(PgRwError::BadRequest("루브릭 축이 올바르지 않거나 중복됐어요.".into()));
        };
        if !seen.insert(axis) {
            return Err(PgRwError::BadRequest("루브릭 축이 올바르지 않거나 중복됐어요.".into()));
        }
        if emap.get("criterionId").and_then(Value::as_str).is_some_and(|cid| cid.trim().is_empty()) {
            ops.push(MappingOp::Delete(axis.to_string()));
            continue;
        }
        let Some(criterion_id) = emap.get("criterionId").and_then(Value::as_str).filter(|c| is_canvas_criterion_id(c)) else {
            return Err(PgRwError::BadRequest("Canvas 기준 식별자는 공백 없는 문자열로 입력해 주세요.".into()));
        };
        let points_possible = match emap.get("pointsPossible") {
            None => 5.0_f64,
            Some(v) => v
                .as_f64()
                .filter(|&p| is_canvas_rubric_points_possible(p))
                .ok_or_else(|| PgRwError::BadRequest("기준 만점은 0.5~100 사이의 숫자로 입력해 주세요.".into()))?,
        };
        ops.push(MappingOp::Upsert { axis: axis.to_string(), criterion_id: criterion_id.to_string(), points_possible: points_possible as f32 });
    }
    Ok((course_id.to_string(), assignment_id.to_string(), ops))
}

/// 4. `POST /api/education/institutions/:institutionId/canvas-rubric-mappings`
pub fn set_canvas_rubric_mappings(pool: &PgRwPool, actor_id: &str, institution_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let inst = institution_id.trim().to_string();
    let (course_id, assignment_id, ops) = parse_rubric_mapping_ops(body)?;
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            require_canvas_connection_access(&client, &inst, &actor).await?;
            let mut saved = Vec::new();
            for op in ops {
                match op {
                    MappingOp::Delete(axis) => {
                        client.execute(DELETE_RUBRIC_MAPPING_BY_AXIS_SQL, &[&inst, &course_id, &assignment_id, &axis]).await.map_err(map_pg_error)?;
                    }
                    MappingOp::Upsert { axis, criterion_id, points_possible } => {
                        let id = random_uuid_v4();
                        let row = client
                            .query_opt(UPSERT_RUBRIC_MAPPING_SQL, &[&id, &inst, &course_id, &assignment_id, &axis, &criterion_id, &points_possible, &actor])
                            .await
                            .map_err(map_pg_error)?
                            .ok_or_else(|| PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into()))?;
                        saved.push(project_mapping_view(&row)?);
                    }
                }
            }
            Ok(json!({ "mappings": saved }))
        })
    })
}

/// 5. `GET /api/education/institutions/:institutionId/canvas-rubric-mappings`
pub fn list_canvas_rubric_mappings(pool: &PgRwPool, actor_id: &str, institution_id: &str, canvas_course_id: &str, canvas_assignment_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let (inst, course, assignment) = (institution_id.trim().to_string(), canvas_course_id.to_string(), canvas_assignment_id.to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            require_canvas_connection_access(&client, &inst, &actor).await?;
            if !is_canvas_id(&course) || !is_canvas_id(&assignment) {
                return Err(PgRwError::BadRequest("Canvas 과정·과제 식별자는 숫자여야 해요.".into()));
            }
            let rows = client.query(LIST_RUBRIC_MAPPINGS_SQL, &[&inst, &course, &assignment]).await.map_err(map_pg_error)?;
            let mut mappings = Vec::with_capacity(rows.len());
            for row in &rows {
                mappings.push(project_mapping_view(row)?);
            }
            Ok(json!({ "mappings": mappings }))
        })
    })
}

/// 6. `DELETE /api/education/institutions/:institutionId/canvas-rubric-mappings/:mappingId`
pub fn delete_canvas_rubric_mapping(pool: &PgRwPool, actor_id: &str, institution_id: &str, mapping_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let (inst, mid) = (institution_id.trim().to_string(), mapping_id.trim().to_string());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let client = PgRwClient::Tx(tx);
            require_canvas_connection_access(&client, &inst, &actor).await?;
            if client.query_opt(DELETE_RUBRIC_MAPPING_BY_ID_SQL, &[&mid, &inst]).await.map_err(map_pg_error)?.is_none() {
                return Err(PgRwError::NotFound(MAPPING_NOT_FOUND_MSG.into()));
            }
            Ok(crate::http_types::json_deleted(true))
        })
    })
}

/// 7a. `POST /api/education/submissions/:submissionId/canvas-feedback` 1단계 (읽기 전용, 락 없음).
pub fn prepare_canvas_feedback(pool: &PgRwPool, actor_id: &str, submission_id: &str, body: &Value) -> Result<PreparedCanvasDelivery, PgRwError> {
    let actor = require_actor_id(actor_id)?;
    let (sub_id, body_owned) = (submission_id.trim().to_string(), body.clone());
    pool.with_query_client(|client| {
        Box::pin(async move {
            let inst_id = require_submission_instructor(&client, &sub_id, &actor).await?;
            let grade_row = client
                .query_opt(SELECT_GRADE_BY_SUBMISSION_SQL, &[&sub_id])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Conflict { code: None, message: "채점 기록이 없는 제출이에요.".into(), details: None })?;
            let Some(map) = body_owned.as_object() else {
                return Err(PgRwError::BadRequest("Canvas 전송 정보가 올바르지 않아요.".into()));
            };
            let (Some(course_id), Some(assignment_id), Some(canvas_user_id)) = (
                map.get("canvasCourseId").and_then(Value::as_str).filter(|s| is_canvas_id(s)),
                map.get("canvasAssignmentId").and_then(Value::as_str).filter(|s| is_canvas_id(s)),
                map.get("canvasUserId").and_then(Value::as_str).filter(|s| is_canvas_id(s)),
            ) else {
                return Err(PgRwError::BadRequest(
                    "Canvas 과정·과제·사용자 식별자가 없어요. LTI로 들어온 제출이 아니거나 식별자가 연결되지 않았어요.".into(),
                ));
            };
            let conn_row = client
                .query_opt(SELECT_ACTIVE_CONNECTION_FOR_DELIVERY_SQL, &[&inst_id])
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Conflict {
                    code: None,
                    message: "Canvas 연동이 설정되지 않았어요. 기관 관리자가 Canvas 연결을 먼저 등록해 주세요.".into(),
                    details: None,
                })?;
            let canvas_base_url: String = conn_row.try_get(0).map_err(decode_err)?;
            let api_token_encrypted: String = conn_row.try_get(1).map_err(decode_err)?;
            if !is_canvas_base_url(&canvas_base_url) {
                return Err(PgRwError::BadRequest("Canvas 주소가 올바르지 않아요.".into()));
            }
            let mapping_rows = client.query(LIST_RUBRIC_MAPPINGS_SQL, &[&inst_id, &course_id, &assignment_id]).await.map_err(map_pg_error)?;
            let mut mappings = Vec::with_capacity(mapping_rows.len());
            for row in mapping_rows {
                mappings.push((row.try_get::<_, String>(4).map_err(decode_err)?, row.try_get::<_, String>(5).map_err(decode_err)?, f64::from(row.try_get::<_, f32>(6).map_err(decode_err)?)));
            }
            let grade_id: String = grade_row.try_get(0).map_err(decode_err)?;
            let scores: Value = grade_row.try_get(1).map_err(decode_err)?;
            let total_score: i32 = grade_row.try_get(2).map_err(decode_err)?;
            let grade: String = grade_row.try_get(3).map_err(decode_err)?;
            let feedback: String = grade_row.try_get(4).map_err(decode_err)?;
            let rubric_assessment = build_rubric_assessment(&scores, &mappings);
            let feedback_hash = hash_canvas_feedback_content(&scores, total_score, &grade, &feedback, &rubric_assessment)?;
            if client.query_opt(SELECT_SENT_DELIVERY_EXISTS_SQL, &[&grade_id, &feedback_hash]).await.map_err(map_pg_error)?.is_some() {
                return Err(PgRwError::Conflict { code: None, message: DUPLICATE_DELIVERY_MSG.into(), details: None });
            }
            Ok(PreparedCanvasDelivery {
                grade_id,
                submission_id: sub_id,
                canvas_base_url,
                api_token_encrypted,
                canvas_course_id: course_id.to_string(),
                canvas_assignment_id: assignment_id.to_string(),
                canvas_user_id: canvas_user_id.to_string(),
                text_comment: format_feedback_comment(&scores, total_score, &grade, &feedback),
                rubric_assessment,
                feedback_hash,
            })
        })
    })
}

/// 7b. `POST /api/education/submissions/:submissionId/canvas-feedback` 2단계 (외부 HTTP 완료 후 결과 영속화).
pub fn record_canvas_delivery(pool: &PgRwPool, input: &RecordCanvasDeliveryInput) -> Result<Value, PgRwError> {
    if !matches!(input.status.as_str(), "sent" | "failed")
        || !is_canvas_id(&input.canvas_course_id)
        || !is_canvas_id(&input.canvas_assignment_id)
        || !is_canvas_id(&input.canvas_user_id)
        || !is_sha256_hex(&input.feedback_hash)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.into()));
    }
    let is_sent = input.status == "sent";
    let (id, attempted_iso) = (random_uuid_v4(), format_iso8601_utc(input.attempted_at_ms));
    let sent_iso = is_sent.then(|| format_iso8601_utc(input.sent_at_ms.unwrap_or(input.attempted_at_ms)));
    let comment_id = if is_sent { input.canvas_comment_id.clone() } else { None };
    let error_message: String = if is_sent {
        String::new()
    } else {
        redact_pg_error_text(&input.error_message, "").chars().take(MAX_ERROR_CHARS).collect()
    };
    let (grade_id, submission_id, course_id, assignment_id, user_id, feedback_hash, status) = (
        input.grade_id.clone(), input.submission_id.clone(), input.canvas_course_id.clone(),
        input.canvas_assignment_id.clone(), input.canvas_user_id.clone(), input.feedback_hash.clone(),
        input.status.clone(),
    );
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            tx.batch_execute(LOCK_TIMEOUT_LOCAL_SQL).await.map_err(map_pg_error)?;
            let row = PgRwClient::Tx(tx)
                .query_opt(
                    INSERT_DELIVERY_SQL,
                    &[&id, &grade_id, &submission_id, &course_id, &assignment_id, &user_id, &feedback_hash, &status, &comment_id, &error_message, &attempted_iso, &sent_iso],
                )
                .await
                .map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable(DB_UNAVAILABLE_MSG.into()))?;
            Ok(json!({ "delivery": project_delivery_view(&row)? }))
        })
    })
}

/// 8. `GET /api/education/submissions/:submissionId/canvas-feedback`
pub fn list_canvas_deliveries(pool: &PgRwPool, actor_id: &str, submission_id: &str) -> Result<Value, PgRwError> {
    let (actor, sub_id) = (require_actor_id(actor_id)?, submission_id.trim().to_string());
    pool.with_query_client(|client| {
        Box::pin(async move {
            require_submission_instructor(&client, &sub_id, &actor).await?;
            let rows = client.query(LIST_DELIVERIES_BY_SUBMISSION_SQL, &[&sub_id]).await.map_err(map_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                items.push(project_delivery_view(row)?);
            }
            Ok(json!({ "items": items }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn omits_encrypted_token_from_views_debug_and_read_queries() {
        assert!(!SELECT_CANVAS_CONNECTION_VIEW_SQL.contains("apiTokenEncrypted"));
        assert!(!DISABLE_CANVAS_CONNECTION_SQL.contains("apiTokenEncrypted"));
        assert!(UPSERT_CANVAS_CONNECTION_SQL.split("RETURNING").nth(1).is_some_and(|ret| !ret.contains("apiTokenEncrypted")));
        assert!(UPSERT_RUBRIC_MAPPING_SQL.contains("$7::real"));
        assert!(!SELECT_ACTIVE_CONNECTION_FOR_DELIVERY_SQL.to_ascii_uppercase().contains("FOR UPDATE"));
        let secret_envelope = "v1.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBA.AQID";
        let prepared = PreparedCanvasDelivery {
            grade_id: "g-1".into(), submission_id: "s-1".into(),
            canvas_base_url: "https://school.instructure.com".into(), api_token_encrypted: secret_envelope.into(),
            canvas_course_id: "101".into(), canvas_assignment_id: "202".into(), canvas_user_id: "303".into(),
            text_comment: "comment".into(), rubric_assessment: vec![], feedback_hash: "a".repeat(64),
        };
        let dbg = format!("{prepared:?}");
        assert!(!dbg.contains(secret_envelope) && dbg.contains("[REDACTED]"));
        for sql in [
            UPSERT_CANVAS_CONNECTION_SQL, SELECT_CANVAS_CONNECTION_VIEW_SQL,
            UPSERT_RUBRIC_MAPPING_SQL, INSERT_DELIVERY_SQL, LIST_DELIVERIES_BY_SUBMISSION_SQL,
        ] {
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("CREATE TABLE") && !upper.contains("ALTER TABLE"));
        }
    }

    #[test]
    fn validates_canvas_urls_envelopes_and_feedback_hash_parity() {
        assert!(is_canvas_base_url("https://school.instructure.com"));
        for bad in [
            "http://school.instructure.com", "https://localhost", "https://127.0.0.1",
            "https://school.instructure.com:8443", "https://school.instructure.com/api",
            concat!("https", "://", "user", ":", "pass", "@school.instructure.com"), "https://0x7f000001",
        ] {
            assert!(!is_canvas_base_url(bad), "{bad}");
        }
        assert!(is_valid_canvas_token_envelope("v1.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBA.AQID"));
        assert!(!is_valid_canvas_token_envelope("plaintext-token"));
        assert!(!is_valid_canvas_token_envelope("v1.short.tag.body"));
        let scores = json!({
            "direction-composition": 5, "perspective-anatomy": 4, "lineart-pressure": 4,
            "balloon-readability": 3, "finish-polish": 4
        });
        let assessment = vec![CanvasRubricAssessmentEntry { criterion_id: "crit_1".into(), points: 5.0, comment: "연출 · 구성 5/5".into() }];
        let canonical = r#"{"axes":[["direction-composition",5],["perspective-anatomy",4],["lineart-pressure",4],["balloon-readability",3],["finish-polish",4]],"totalScore":20,"grade":"A","feedback":"좋아요","rubricAssessment":[["crit_1",5]]}"#;
        assert_eq!(hash_canvas_feedback_content(&scores, 20, "A", "좋아요", &assessment).unwrap(), sha256_hex(canonical.as_bytes()));
        assert!(parse_rubric_mapping_ops(&json!({ "canvasCourseId": "12", "canvasAssignmentId": "34", "mappings": [{ "axis": "direction-composition", "criterionId": "c1", "pointsPossible": 10 }] })).is_ok());
    }
}
