#![forbid(unsafe_code)]
//! 교육 도메인(`0143`/`0148`/`0149`/`0150`/`0151`/`0163`) PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! - 모든 시각 컬럼은 `timestamptz` 정본이다(naive timestamp 금지, 자동 DDL 금지).
//! - `with_query_client` 읽기 경로는 `FOR SHARE`/`FOR UPDATE` 없이 비잠금으로 유지한다.
//! - 미인증 요청은 Nest `ForbiddenException` 패리티로 `403("로그인이 필요해요.")`를 반환한다.
//! - `invite.codeHash`, `apiTokenEncrypted`, `fileBytes`, DSN, 원시 SQLSTATE는 외부에 노출하지 않는다.

pub mod assignments;
pub mod canvas;
pub mod conversations;
pub mod institutions;
pub mod lti;
pub mod portfolio;
pub mod sql;

use deadpool_postgres::Transaction;
use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_bytes, sha256, sha256_hex};
use crate::pg_read_queries::normalize_user_role;
use crate::pg_rw::{PgRwClient, PgRwError};

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const ADMIN_ONLY_MSG: &str = "관리자만 볼 수 있어요.";
pub const INSTITUTION_NOT_FOUND_MSG: &str = "교육 기관을 찾을 수 없어요.";
pub const INSTITUTION_OWNER_ONLY_MSG: &str = "기관 관리자만 할 수 있어요.";
pub const CLASS_NOT_FOUND_MSG: &str = "반을 찾을 수 없어요.";
pub const CLASS_MEMBER_ONLY_MSG: &str = "이 반의 구성원만 볼 수 있어요.";
pub const CLASS_INSTRUCTOR_ONLY_MSG: &str = "강사 또는 기관 관리자만 할 수 있어요.";
pub const CLASS_STUDENT_ONLY_MSG: &str = "이 반의 학생만 제출할 수 있어요.";
pub const INVALID_INPUT_MSG: &str = "요청 입력 내용을 확인해 주세요.";
pub const CONFLICT_MSG: &str = "요청 상태가 충돌했어요. 다시 확인한 뒤 시도해 주세요.";
pub const SCHEMA_UNAVAILABLE_MSG: &str = "교육 저장소를 준비하는 중이에요. 잠시 후 다시 시도해 주세요.";
pub const STORE_UNAVAILABLE_MSG: &str = "교육 저장소를 일시적으로 사용할 수 없어요. 잠시 후 다시 시도해 주세요.";
pub(crate) const ROW_DECODE_ERR_MSG: &str = "education row decode error";

pub const RUBRIC_AXES: [&str; 5] = [
    "direction-composition", "perspective-anatomy", "lineart-pressure", "balloon-readability", "finish-polish",
];
pub const RUBRIC_GRADE_S_MIN: i32 = 23;
pub const RUBRIC_GRADE_A_MIN: i32 = 19;
pub const RUBRIC_GRADE_B_MIN: i32 = 15;
pub const MAX_WEEKS: usize = 24;
pub const MAX_PLAN_ASSIGNMENTS: usize = 100;
pub const MAX_WEEK_ITEMS: usize = 12;
pub const INVITE_CODE_LENGTH: usize = 12;
pub const INVITE_CODE_ALPHABET: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
pub const INVITE_TTL_MS: i64 = 30 * 24 * 60 * 60 * 1_000;
pub const INVITE_DEFAULT_MAX_USES: i32 = 100;
pub const MAX_LICENSE_SEATS: i64 = 10_000;
pub const MAX_LICENSE_AMOUNT_KRW: i64 = 100_000_000;

/// 미인증·공백·NUL 포함 사용자 ID를 `403("로그인이 필요해요.")`로 거부한다.
pub fn require_user_id_403(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if raw.contains('\0') || trimmed.is_empty() {
        return Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

fn check_staff_role_row(row: Option<Row>) -> Result<(), PgRwError> {
    let Some(row) = row else {
        return Err(PgRwError::Forbidden(ADMIN_ONLY_MSG.to_string()));
    };
    let role: Option<String> = row.try_get(0).map_err(decode_err)?;
    if matches!(normalize_user_role(role.as_deref()).as_str(), "admin" | "operator") {
        Ok(())
    } else {
        Err(PgRwError::Forbidden(ADMIN_ONLY_MSG.to_string()))
    }
}

/// 쓰기 트랜잭션 안에서 활성 `admin`/`operator` 권한을 `FOR SHARE`로 재검증한다.
pub async fn require_admin_actor_tx(tx: &Transaction<'_>, actor_id: &str) -> Result<String, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let row = tx.query_opt(sql::SELECT_ACTIVE_STAFF_FOR_SHARE_SQL, &[&actor]).await.map_err(map_edu_pg_error)?;
    check_staff_role_row(row)?;
    Ok(actor)
}

/// 읽기 전용 경로(`with_query_client`)에서 비잠금으로 활성 `admin`/`operator` 권한을 검증한다.
pub async fn require_admin_actor_client(client: &PgRwClient<'_>, actor_id: &str) -> Result<String, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let row = client.query_opt(sql::SELECT_ACTIVE_STAFF_CLIENT_SQL, &[&actor]).await.map_err(map_edu_pg_error)?;
    check_staff_role_row(row)?;
    Ok(actor)
}

/// 행 디코딩 실패를 원시 오류/컬럼명 없이 고정 메시지로 축약한다.
pub fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.to_string())
}

pub fn conflict_err(message: &str) -> PgRwError {
    PgRwError::Conflict { code: None, message: message.to_string(), details: None }
}

pub(crate) fn map_edu_sqlstate(code: &str) -> PgRwError {
    match code {
        "23505" => conflict_err(CONFLICT_MSG),
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "22003" | "23514" | "23503" => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        }
        "42P01" | "42703" | "42501" => PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string()),
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

/// PostgreSQL 오류에서 DSN·SQLSTATE·원시 상세를 완전히 제거해 안전 오류로 변환한다.
pub fn map_edu_pg_error(err: tokio_postgres::Error) -> PgRwError {
    match err.as_db_error() {
        Some(db_err) => map_edu_sqlstate(db_err.code().code()),
        None => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

pub fn unique_violation_constraint(err: &tokio_postgres::Error) -> Option<&str> {
    let db_err = err.as_db_error()?;
    (db_err.code().code() == "23505").then(|| db_err.constraint()).flatten()
}

pub(crate) fn is_usable_id(raw: &str) -> bool { !raw.is_empty() && !raw.contains('\0') }
pub(crate) fn is_institution_kind(v: &str) -> bool { matches!(v, "university" | "academy" | "public" | "online") }
pub(crate) fn is_class_role(v: &str) -> bool { matches!(v, "instructor" | "student") }
pub(crate) fn is_classroom_template_id(v: &str) -> bool {
    matches!(v, "webtoon-foundation" | "story-direction" | "visual-production")
}

pub(crate) fn institution_kind_label(kind: &str) -> &'static str {
    match kind {
        "university" => "대학·학과",
        "academy" => "학원",
        "public" => "공공기관",
        "online" => "온라인 교육",
        _ => "",
    }
}

pub(crate) fn class_role_label(role: &str) -> &'static str {
    if role == "instructor" { "강사" } else { "학생" }
}

pub(crate) fn submission_status_label(status: &str) -> &'static str {
    match status {
        "assigned" => "배포됨",
        "submitted" => "제출됨",
        "critiqued" => "피드백 완료",
        "revised" => "수정 제출됨",
        "passed" => "통과",
        _ => "",
    }
}

/// 전각 ASCII·호환 공백을 표준 ASCII로 정규화한다.
pub(crate) fn nfkc_normalize(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        let code = ch as u32;
        if (0xFF01..=0xFF5E).contains(&code) {
            if let Some(mapped) = char::from_u32(code - 0xFEE0) {
                out.push(mapped);
                continue;
            }
        }
        if matches!(code, 0x00A0 | 0x2000..=0x200A | 0x202F | 0x205F | 0x3000) {
            out.push(' ');
        } else {
            out.push(ch);
        }
    }
    out
}

pub(crate) fn utf16_len(s: &str) -> usize { s.encode_utf16().count() }

pub(crate) fn normalize_bounded_text(value: Option<&Value>, max_len: usize) -> Option<String> {
    let normalized = nfkc_normalize(value?.as_str()?);
    let trimmed = normalized.trim();
    (!trimmed.is_empty() && !trimmed.contains('\0') && utf16_len(trimmed) <= max_len)
        .then(|| trimmed.to_string())
}

pub(crate) fn normalize_education_name(value: Option<&Value>) -> Option<String> { normalize_bounded_text(value, 80) }
pub(crate) fn normalize_education_title(value: Option<&Value>) -> Option<String> { normalize_bounded_text(value, 160) }

pub(crate) fn normalize_education_notes(value: Option<&Value>) -> Option<String> {
    let normalized = nfkc_normalize(value?.as_str()?);
    let trimmed = normalized.trim();
    (!trimmed.contains('\0') && utf16_len(trimmed) <= 1200).then(|| trimmed.to_string())
}

pub(crate) fn strict_js_int(val: &Value) -> Option<i64> {
    let Value::Number(n) = val else { return None };
    if let Some(i) = n.as_i64() {
        return Some(i);
    }
    if let Some(u) = n.as_u64() {
        return i64::try_from(u).ok();
    }
    let f = n.as_f64()?;
    (f.is_finite() && f.fract() == 0.0 && (-9_007_199_254_740_991.0..=9_007_199_254_740_991.0).contains(&f))
        .then_some(f as i64)
}

pub(crate) fn parse_canonical_iso_ms(raw: &str) -> Option<u64> {
    if raw.len() != 24 { return None; }
    let ms = u64::try_from(parse_iso8601_ms(raw)?).ok()?;
    (format_iso8601_utc(ms) == raw).then_some(ms)
}

pub(crate) fn parse_any_date_ms(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() { return None; }
    if trimmed.len() == 10 && trimmed.as_bytes()[4] == b'-' && trimmed.as_bytes()[7] == b'-' {
        let ms = parse_iso8601_ms(&format!("{trimmed}T00:00:00.000Z"))?;
        return (ms >= 0 && format_iso8601_utc(ms as u64).starts_with(trimmed)).then_some(ms);
    }
    parse_iso8601_ms(trimmed)
}

pub(crate) fn create_invite_code() -> String {
    let bytes = random_bytes(INVITE_CODE_LENGTH).unwrap_or_else(|_| {
        sha256(&crate::crypto::unix_timestamp_ms().to_le_bytes())[..INVITE_CODE_LENGTH].to_vec()
    });
    bytes.into_iter().take(INVITE_CODE_LENGTH).map(|b| INVITE_CODE_ALPHABET[(b & 0x1F) as usize] as char).collect()
}

pub(crate) fn hash_invite_code(code: &str) -> String { sha256_hex(code.as_bytes()) }

pub(crate) struct RubricEvaluation { pub scores: Value, pub total_score: i32, pub grade: &'static str }

pub(crate) fn grade_rubric_scores(input: Option<&Value>) -> Option<RubricEvaluation> {
    let map = input?.as_object()?;
    let mut out = Map::with_capacity(RUBRIC_AXES.len());
    let mut total: i32 = 0;
    for axis in RUBRIC_AXES {
        let v = strict_js_int(map.get(axis)?)?;
        if !(1..=5).contains(&v) { return None; }
        let score = v as i32;
        out.insert(axis.to_string(), json!(score));
        total += score;
    }
    let grade = if total >= RUBRIC_GRADE_S_MIN { "S" }
        else if total >= RUBRIC_GRADE_A_MIN { "A" }
        else if total >= RUBRIC_GRADE_B_MIN { "B" }
        else { "C" };
    Some(RubricEvaluation { scores: Value::Object(out), total_score: total, grade })
}

fn is_valid_string_array(val: Option<&Value>, max_items: usize, max_len: usize) -> Option<Vec<String>> {
    let arr = val?.as_array()?;
    if arr.len() > max_items { return None; }
    arr.iter().map(|item| {
        let s = item.as_str()?;
        let len = utf16_len(s);
        (len > 0 && len <= max_len && !s.contains('\0')).then(|| s.to_string())
    }).collect()
}

pub(crate) struct ValidatedLessonPlan { pub name: String, pub template_id: String, pub document: Value }

fn validate_plan_week(idx: usize, raw: &Value) -> Result<Value, String> {
    let week_num = (idx + 1) as i64;
    let wmap = raw.as_object().ok_or_else(|| format!("{week_num}주차 내용이 올바르지 않아요."))?;
    if wmap.get("week").and_then(strict_js_int) != Some(week_num) {
        return Err("주차 번호가 순서대로 이어지지 않아요.".into());
    }
    let title = normalize_bounded_text(wmap.get("title"), 160).ok_or_else(|| format!("{week_num}주차 제목이 비어 있거나 너무 길어요."))?;
    let summary = normalize_bounded_text(wmap.get("summary"), 1200).ok_or_else(|| format!("{week_num}주차 설명이 너무 길어요."))?;
    let lesson_ids = is_valid_string_array(wmap.get("lessonIds"), MAX_WEEK_ITEMS, 120).ok_or_else(|| format!("{week_num}주차 강좌 연결이 올바르지 않아요."))?;
    let resource_ids = is_valid_string_array(wmap.get("resourceIds"), MAX_WEEK_ITEMS, 120).ok_or_else(|| format!("{week_num}주차 자료 연결이 올바르지 않아요."))?;
    Ok(json!({ "week": week_num, "title": title, "summary": summary, "lessonIds": lesson_ids, "resourceIds": resource_ids }))
}

fn validate_plan_assignment(raw: &Value, week_count: i64) -> Result<Value, String> {
    let amap = raw.as_object().ok_or("과제 항목이 올바르지 않아요.")?;
    let id = amap.get("id").and_then(Value::as_str).filter(|s| !s.is_empty() && !s.contains('\0') && utf16_len(s) <= 120).ok_or("과제 식별자가 올바르지 않아요.")?;
    let title = normalize_education_title(amap.get("title")).ok_or("과제 제목이 비어 있거나 너무 길어요.")?;
    let week = amap.get("week").and_then(strict_js_int).filter(|&w| w >= 1 && w <= week_count).ok_or("과제 주차가 수업 계획 범위를 벗어났어요.")?;
    let lesson_id = match amap.get("lessonId") {
        Some(Value::Null) => Value::Null,
        Some(Value::String(s)) if !s.contains('\0') && utf16_len(s) <= 120 => Value::String(s.clone()),
        _ => return Err("과제 연결 강좌가 올바르지 않아요.".into()),
    };
    let due_date = amap.get("dueDate").and_then(Value::as_str).filter(|s| !s.contains('\0') && utf16_len(s) <= 20).ok_or("과제 마감일이 올바르지 않아요.")?;
    let notes = normalize_education_notes(amap.get("notes")).ok_or("과제 안내가 너무 길어요.")?;
    let completed = amap.get("completed").and_then(Value::as_bool).ok_or("과제 완료 표시가 올바르지 않아요.")?;
    Ok(json!({ "id": id, "title": title, "week": week, "lessonId": lesson_id, "dueDate": due_date, "notes": notes, "completed": completed }))
}

pub(crate) fn validate_lesson_plan_document(input: &Value) -> Result<ValidatedLessonPlan, String> {
    let map = input.as_object().ok_or("수업 계획 문서가 아니에요.")?;
    if map.get("version").and_then(strict_js_int) != Some(1) { return Err("지원하지 않는 수업 계획 버전이에요.".into()); }
    let name = normalize_education_name(map.get("name")).ok_or("수업 계획 이름이 비어 있거나 너무 길어요.")?;
    let template_id = map.get("templateId").and_then(Value::as_str).filter(|s| is_classroom_template_id(s)).ok_or("알 수 없는 수업 템플릿이에요.")?;
    let updated_at = map.get("updatedAt").and_then(Value::as_str).filter(|s| parse_any_date_ms(s).is_some()).ok_or("수업 계획 갱신 시각이 올바르지 않아요.")?;
    let raw_weeks = map.get("weeks").and_then(Value::as_array).filter(|w| !w.is_empty() && w.len() <= MAX_WEEKS)
        .ok_or_else(|| format!("수업 계획은 1–{MAX_WEEKS}주까지 구성할 수 있어요."))?;
    let weeks: Vec<Value> = raw_weeks.iter().enumerate().map(|(i, w)| validate_plan_week(i, w)).collect::<Result<_, _>>()?;
    let raw_assignments = map.get("assignments").and_then(Value::as_array).filter(|a| a.len() <= MAX_PLAN_ASSIGNMENTS)
        .ok_or_else(|| format!("수업 계획 과제는 최대 {MAX_PLAN_ASSIGNMENTS}개까지 저장할 수 있어요."))?;
    let assignments: Vec<Value> = raw_assignments.iter().map(|a| validate_plan_assignment(a, weeks.len() as i64)).collect::<Result<_, _>>()?;
    Ok(ValidatedLessonPlan {
        name: name.clone(),
        template_id: template_id.to_string(),
        document: json!({ "version": 1, "name": name, "templateId": template_id, "weeks": weeks, "assignments": assignments, "updatedAt": updated_at }),
    })
}

pub(crate) struct InstitutionRow {
    pub id: String, pub name: String, pub kind: String, pub region: String,
    pub contact_email: String, pub owner_id: String, pub status: String, pub created_at: String, pub updated_at: String,
}

impl InstitutionRow {
    pub fn from_row(r: &Row) -> Result<Self, PgRwError> {
        Ok(Self {
            id: r.try_get(0).map_err(decode_err)?, name: r.try_get(1).map_err(decode_err)?,
            kind: r.try_get(2).map_err(decode_err)?, region: r.try_get(3).map_err(decode_err)?,
            contact_email: r.try_get(4).map_err(decode_err)?, owner_id: r.try_get(5).map_err(decode_err)?,
            status: r.try_get(6).map_err(decode_err)?, created_at: r.try_get(7).map_err(decode_err)?,
            updated_at: r.try_get(8).map_err(decode_err)?,
        })
    }
    pub fn to_view(&self) -> Value {
        json!({
            "id": self.id, "name": self.name, "kind": self.kind, "kindLabel": institution_kind_label(&self.kind),
            "region": self.region, "contactEmail": self.contact_email, "ownerId": self.owner_id,
            "status": self.status, "createdAt": self.created_at, "updatedAt": self.updated_at,
        })
    }
}

pub(crate) struct ClassRow {
    pub id: String, pub institution_id: String, pub name: String, pub template_id: String,
    pub description: String, pub status: String, pub created_by: String, pub created_at: String, pub updated_at: String,
}

impl ClassRow {
    pub fn from_row(r: &Row) -> Result<Self, PgRwError> {
        Ok(Self {
            id: r.try_get(0).map_err(decode_err)?, institution_id: r.try_get(1).map_err(decode_err)?,
            name: r.try_get(2).map_err(decode_err)?, template_id: r.try_get(3).map_err(decode_err)?,
            description: r.try_get(4).map_err(decode_err)?, status: r.try_get(5).map_err(decode_err)?,
            created_by: r.try_get(6).map_err(decode_err)?, created_at: r.try_get(7).map_err(decode_err)?,
            updated_at: r.try_get(8).map_err(decode_err)?,
        })
    }
    pub fn to_view(&self) -> Value {
        json!({
            "id": self.id, "institutionId": self.institution_id, "name": self.name, "templateId": self.template_id,
            "description": self.description, "status": self.status, "createdBy": self.created_by,
            "createdAt": self.created_at, "updatedAt": self.updated_at,
        })
    }
}

pub(crate) struct ClassMemberRow {
    pub id: String, pub class_id: String, pub user_id: String, pub role: String, pub status: String, pub joined_at: String,
}

impl ClassMemberRow {
    pub fn from_row(r: &Row) -> Result<Self, PgRwError> {
        Ok(Self {
            id: r.try_get(0).map_err(decode_err)?, class_id: r.try_get(1).map_err(decode_err)?,
            user_id: r.try_get(2).map_err(decode_err)?, role: r.try_get(3).map_err(decode_err)?,
            status: r.try_get(4).map_err(decode_err)?, joined_at: r.try_get(5).map_err(decode_err)?,
        })
    }
    pub fn to_view(&self) -> Value {
        json!({
            "id": self.id, "classId": self.class_id, "userId": self.user_id,
            "role": self.role, "roleLabel": class_role_label(&self.role), "status": self.status, "joinedAt": self.joined_at,
        })
    }
}

pub(crate) async fn require_institution_client(client: &PgRwClient<'_>, id: &str) -> Result<InstitutionRow, PgRwError> {
    if !is_usable_id(id) { return Err(PgRwError::NotFound(INSTITUTION_NOT_FOUND_MSG.to_string())); }
    let row = client.query_opt(sql::SELECT_INSTITUTION_CLIENT_SQL, &[&id]).await.map_err(map_edu_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(INSTITUTION_NOT_FOUND_MSG.to_string()))?;
    InstitutionRow::from_row(&row)
}

pub(crate) async fn require_institution_tx(tx: &Transaction<'_>, id: &str) -> Result<InstitutionRow, PgRwError> {
    if !is_usable_id(id) { return Err(PgRwError::NotFound(INSTITUTION_NOT_FOUND_MSG.to_string())); }
    let row = tx.query_opt(sql::SELECT_INSTITUTION_FOR_SHARE_SQL, &[&id]).await.map_err(map_edu_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(INSTITUTION_NOT_FOUND_MSG.to_string()))?;
    InstitutionRow::from_row(&row)
}

pub(crate) async fn require_class_client(client: &PgRwClient<'_>, id: &str) -> Result<ClassRow, PgRwError> {
    if !is_usable_id(id) { return Err(PgRwError::NotFound(CLASS_NOT_FOUND_MSG.to_string())); }
    let row = client.query_opt(sql::SELECT_CLASS_CLIENT_SQL, &[&id]).await.map_err(map_edu_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(CLASS_NOT_FOUND_MSG.to_string()))?;
    ClassRow::from_row(&row)
}

pub(crate) async fn require_class_tx(tx: &Transaction<'_>, id: &str) -> Result<ClassRow, PgRwError> {
    if !is_usable_id(id) { return Err(PgRwError::NotFound(CLASS_NOT_FOUND_MSG.to_string())); }
    let row = tx.query_opt(sql::SELECT_CLASS_FOR_SHARE_SQL, &[&id]).await.map_err(map_edu_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(CLASS_NOT_FOUND_MSG.to_string()))?;
    ClassRow::from_row(&row)
}

pub(crate) async fn require_class_access_client(
    client: &PgRwClient<'_>, actor_id: &str, class_row: &ClassRow,
) -> Result<(InstitutionRow, Option<ClassMemberRow>), PgRwError> {
    let institution = require_institution_client(client, &class_row.institution_id).await?;
    if institution.owner_id == actor_id { return Ok((institution, None)); }
    let member = client.query_opt(sql::SELECT_CLASS_MEMBER_CLIENT_SQL, &[&class_row.id, &actor_id]).await
        .map_err(map_edu_pg_error)?.map(|r| ClassMemberRow::from_row(&r)).transpose()?.filter(|m| m.status == "active")
        .ok_or_else(|| PgRwError::Forbidden(CLASS_MEMBER_ONLY_MSG.to_string()))?;
    Ok((institution, Some(member)))
}

pub(crate) async fn require_class_instructor_tx(
    tx: &Transaction<'_>, actor_id: &str, class_row: &ClassRow,
) -> Result<(InstitutionRow, Option<ClassMemberRow>), PgRwError> {
    let institution = require_institution_tx(tx, &class_row.institution_id).await?;
    if institution.owner_id == actor_id { return Ok((institution, None)); }
    let member = tx.query_opt(sql::SELECT_CLASS_MEMBER_FOR_SHARE_SQL, &[&class_row.id, &actor_id]).await
        .map_err(map_edu_pg_error)?.map(|r| ClassMemberRow::from_row(&r)).transpose()?.filter(|m| m.status == "active")
        .ok_or_else(|| PgRwError::Forbidden(CLASS_MEMBER_ONLY_MSG.to_string()))?;
    if member.role != "instructor" { return Err(PgRwError::Forbidden(CLASS_INSTRUCTOR_ONLY_MSG.to_string())); }
    Ok((institution, Some(member)))
}

pub(crate) async fn require_class_instructor_client(
    client: &PgRwClient<'_>, actor_id: &str, class_row: &ClassRow,
) -> Result<(InstitutionRow, Option<ClassMemberRow>), PgRwError> {
    let (institution, member) = require_class_access_client(client, actor_id, class_row).await?;
    if institution.owner_id == actor_id || member.as_ref().is_some_and(|m| m.role == "instructor") {
        return Ok((institution, member));
    }
    Err(PgRwError::Forbidden(CLASS_INSTRUCTOR_ONLY_MSG.to_string()))
}

pub(crate) async fn require_student_member_tx(
    tx: &Transaction<'_>, actor_id: &str, class_row: &ClassRow,
) -> Result<ClassMemberRow, PgRwError> {
    tx.query_opt(sql::SELECT_CLASS_MEMBER_FOR_SHARE_SQL, &[&class_row.id, &actor_id]).await
        .map_err(map_edu_pg_error)?.map(|r| ClassMemberRow::from_row(&r)).transpose()?
        .filter(|m| m.status == "active" && m.role == "student")
        .ok_or_else(|| PgRwError::Forbidden(CLASS_STUDENT_ONLY_MSG.to_string()))
}

#[cfg(test)]
pub(crate) fn assert_no_runtime_ddl(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
        assert!(!upper.contains(kw), "unexpected DDL keyword {kw} in SQL: {sql_text}");
    }
}

#[cfg(test)]
pub(crate) fn assert_lock_free_read_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in ["FOR SHARE", "FOR UPDATE", "FOR NO KEY UPDATE", "FOR KEY SHARE", "PG_ADVISORY_", "INSERT ", "UPDATE ", "DELETE "] {
        assert!(!upper.contains(kw), "unexpected lock/write keyword {kw} in read SQL: {sql_text}");
    }
}

#[cfg(test)]
pub(crate) fn assert_no_naive_timestamp_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in ["TIMESTAMP WITHOUT TIME ZONE", "TIMEZONE('UTC'", "LOCALTIMESTAMP"] {
        assert!(!upper.contains(kw), "unexpected naive timestamp {kw} in SQL: {sql_text}");
    }
    let bytes = upper.as_bytes();
    let mut pos = 0;
    while let Some(offset) = upper[pos..].find("::TIMESTAMP") {
        let after = pos + offset + b"::TIMESTAMP".len();
        assert_eq!(bytes.get(after..after + 2), Some(b"TZ".as_slice()), "unexpected non-tz cast in SQL: {sql_text}");
        pos = after;
    }
}

#[cfg(test)]
pub(crate) fn assert_sequential_placeholders(sql_text: &str, expected_count: usize) {
    let mut found = std::collections::BTreeSet::new();
    let bytes = sql_text.as_bytes();
    let (mut in_single, mut i) = (false, 0);
    while i < bytes.len() {
        if bytes[i] == b'\'' { in_single = !in_single; i += 1; continue; }
        if !in_single && bytes[i] == b'$' {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end].is_ascii_digit() { end += 1; }
            if end > start {
                found.insert(sql_text[start..end].parse::<usize>().unwrap());
                i = end;
                continue;
            }
        }
        i += 1;
    }
    let expected: std::collections::BTreeSet<usize> = (1..=expected_count).collect();
    assert_eq!(found, expected, "placeholder mismatch in SQL: {sql_text}");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auth_403_redaction_and_helpers_hold() {
        assert_eq!(require_user_id_403("  u-1  ").unwrap(), "u-1");
        assert_eq!(require_user_id_403(""), Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.to_string())));
        assert_eq!(require_user_id_403("   \t"), Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.to_string())));
        assert_eq!(require_user_id_403("u-1\0x"), Err(PgRwError::Forbidden(LOGIN_REQUIRED_MSG.to_string())));
        assert_eq!(map_edu_sqlstate("23505"), conflict_err(CONFLICT_MSG));
        assert_eq!(map_edu_sqlstate("22P02"), PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
        assert_eq!(map_edu_sqlstate("42P01"), PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string()));
        assert_eq!(map_edu_sqlstate("08006"), PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()));
        for msg in [ROW_DECODE_ERR_MSG, SCHEMA_UNAVAILABLE_MSG, STORE_UNAVAILABLE_MSG, INVALID_INPUT_MSG, CONFLICT_MSG] {
            for leaked in ["postgres://", "SQLSTATE", "codeHash", "DETAIL", "Key ("] {
                assert!(!msg.contains(leaked), "leaked {leaked:?} in {msg:?}");
            }
        }
        let eval = grade_rubric_scores(Some(&json!({
            "direction-composition": 5, "perspective-anatomy": 5, "lineart-pressure": 5,
            "balloon-readability": 4, "finish-polish": 4
        }))).unwrap();
        assert_eq!((eval.total_score, eval.grade), (23, "S"));
        assert!(grade_rubric_scores(Some(&json!({ "direction-composition": 5 }))).is_none());
        let code = create_invite_code();
        assert_eq!(code.len(), INVITE_CODE_LENGTH);
        assert!(code.bytes().all(|b| INVITE_CODE_ALPHABET.contains(&b)));
        assert_eq!(hash_invite_code(&code).len(), 64);
    }
}
