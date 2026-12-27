#![forbid(unsafe_code)]
//! `0143` 과제 배포·제출·5축 루브릭 채점·통과·수업 계획·이용권 장부 12개 엔드포인트 PG17 구현.
//!
//! - 교착 방지 락 순서: `education_class (SHARE)` -> `education_institution (SHARE)`
//!   -> `education_assignment (SHARE)` -> `education_submission (UPDATE)` -> `education_grade`.
//! - `GET /api/admin/education/licenses`는 비잠금 `with_query_client`에서 활성 `admin`/`operator` 권한을 강제한다.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::random_uuid_v4;
use crate::pg_rw::{PgRwError, PgRwPool};

use super::sql;
use super::{
    conflict_err, decode_err, grade_rubric_scores, is_usable_id, map_edu_pg_error,
    normalize_education_notes, normalize_education_title, require_admin_actor_client,
    require_class_access_client, require_class_client, require_class_instructor_tx,
    require_class_tx, require_institution_client, require_institution_tx,
    require_student_member_tx, require_user_id_403, strict_js_int, submission_status_label,
    validate_lesson_plan_document, INSTITUTION_OWNER_ONLY_MSG, MAX_LICENSE_AMOUNT_KRW,
    MAX_LICENSE_SEATS,
};

const ASSIGNMENT_NOT_FOUND_MSG: &str = "과제를 찾을 수 없어요.";
const SUBMISSION_NOT_FOUND_MSG: &str = "제출을 찾을 수 없어요.";

fn assignment_view_from_row(r: &Row) -> Result<(String, String, String, Value), PgRwError> {
    let id: String = r.try_get(0).map_err(decode_err)?;
    let class_id: String = r.try_get(1).map_err(decode_err)?;
    let title: String = r.try_get(2).map_err(decode_err)?;
    let week: i32 = r.try_get(3).map_err(decode_err)?;
    let lesson_id: Option<String> = r.try_get(4).map_err(decode_err)?;
    let due_date: String = r.try_get(5).map_err(decode_err)?;
    let notes: String = r.try_get(6).map_err(decode_err)?;
    let status: String = r.try_get(7).map_err(decode_err)?;
    let created_by: String = r.try_get(8).map_err(decode_err)?;
    let created_at: String = r.try_get(9).map_err(decode_err)?;
    let updated_at: String = r.try_get(10).map_err(decode_err)?;
    let view = json!({
        "id": id, "classId": class_id, "title": title, "week": week, "lessonId": lesson_id,
        "dueDate": due_date, "notes": notes, "status": status, "createdBy": created_by,
        "createdAt": created_at, "updatedAt": updated_at,
    });
    Ok((id, class_id, status, view))
}

fn grade_view_from_row(r: &Row, o: usize) -> Result<Option<Value>, PgRwError> {
    let Some(id) = r.try_get::<_, Option<String>>(o).map_err(decode_err)? else {
        return Ok(None);
    };
    Ok(Some(json!({
        "id": id,
        "submissionId": r.try_get::<_, String>(o + 1).map_err(decode_err)?,
        "graderId": r.try_get::<_, String>(o + 2).map_err(decode_err)?,
        "scores": r.try_get::<_, Value>(o + 3).map_err(decode_err)?,
        "totalScore": r.try_get::<_, i32>(o + 4).map_err(decode_err)?,
        "grade": r.try_get::<_, String>(o + 5).map_err(decode_err)?,
        "feedback": r.try_get::<_, String>(o + 6).map_err(decode_err)?,
        "gradedAt": r.try_get::<_, String>(o + 7).map_err(decode_err)?,
    })))
}

fn submission_view_from_row(r: &Row, grade: Option<Value>) -> Result<Value, PgRwError> {
    let status: String = r.try_get(3).map_err(decode_err)?;
    Ok(json!({
        "id": r.try_get::<_, String>(0).map_err(decode_err)?,
        "assignmentId": r.try_get::<_, String>(1).map_err(decode_err)?,
        "studentId": r.try_get::<_, String>(2).map_err(decode_err)?,
        "status": status,
        "statusLabel": submission_status_label(&status),
        "contentRef": r.try_get::<_, String>(4).map_err(decode_err)?,
        "submittedAt": r.try_get::<_, Option<String>>(5).map_err(decode_err)?,
        "createdAt": r.try_get::<_, String>(6).map_err(decode_err)?,
        "updatedAt": r.try_get::<_, String>(7).map_err(decode_err)?,
        "grade": grade,
    }))
}

fn lesson_plan_view_from_row(r: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": r.try_get::<_, String>(0).map_err(decode_err)?,
        "classId": r.try_get::<_, String>(1).map_err(decode_err)?,
        "ownerId": r.try_get::<_, String>(2).map_err(decode_err)?,
        "name": r.try_get::<_, String>(3).map_err(decode_err)?,
        "templateId": r.try_get::<_, String>(4).map_err(decode_err)?,
        "document": r.try_get::<_, Value>(5).map_err(decode_err)?,
        "revision": r.try_get::<_, i32>(6).map_err(decode_err)?,
        "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
        "updatedAt": r.try_get::<_, String>(8).map_err(decode_err)?,
    }))
}

fn license_view_from_row(r: &Row) -> Result<Value, PgRwError> {
    Ok(json!({
        "id": r.try_get::<_, String>(0).map_err(decode_err)?,
        "institutionId": r.try_get::<_, String>(1).map_err(decode_err)?,
        "seats": r.try_get::<_, i32>(2).map_err(decode_err)?,
        "amountKrw": r.try_get::<_, i32>(3).map_err(decode_err)?,
        "currency": r.try_get::<_, String>(4).map_err(decode_err)?,
        "status": r.try_get::<_, String>(5).map_err(decode_err)?,
        "note": r.try_get::<_, String>(6).map_err(decode_err)?,
        "recordedBy": r.try_get::<_, String>(7).map_err(decode_err)?,
        "recordedAt": r.try_get::<_, String>(8).map_err(decode_err)?,
        "createdAt": r.try_get::<_, String>(9).map_err(decode_err)?,
        "updatedAt": r.try_get::<_, String>(10).map_err(decode_err)?,
    }))
}

pub(crate) fn parse_admin_licenses_limit(raw_limit: Option<&str>) -> i64 {
    raw_limit
        .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
        .map(|s| s.parse::<u64>().unwrap_or(100).clamp(1, 100) as i64)
        .unwrap_or(50)
}

/// 전역 락 순서에 따라 강사/소유자 권한을 재검증한 뒤 제출 행을 `FOR UPDATE`로 잠근다.
async fn lock_instructor_submission_tx(
    tx: &Transaction<'_>,
    actor: &str,
    submission_id: &str,
) -> Result<String, PgRwError> {
    if !is_usable_id(submission_id) {
        return Err(PgRwError::NotFound(SUBMISSION_NOT_FOUND_MSG.into()));
    }
    let ref_row = tx
        .query_opt(sql::SELECT_SUBMISSION_REFS_CLIENT_SQL, &[&submission_id])
        .await
        .map_err(map_edu_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(SUBMISSION_NOT_FOUND_MSG.into()))?;
    let ref_assignment_id: String = ref_row.try_get(0).map_err(decode_err)?;
    let ref_class_id: String = ref_row.try_get(1).map_err(decode_err)?;

    let class_row = require_class_tx(tx, &ref_class_id).await?;
    require_class_instructor_tx(tx, actor, &class_row).await?;
    if tx
        .query_opt(sql::SELECT_ASSIGNMENT_FOR_SHARE_SQL, &[&ref_assignment_id])
        .await
        .map_err(map_edu_pg_error)?
        .is_none()
    {
        return Err(PgRwError::NotFound(ASSIGNMENT_NOT_FOUND_MSG.into()));
    }
    let sub_row = tx
        .query_opt(sql::SELECT_SUBMISSION_FOR_UPDATE_BY_ID_SQL, &[&submission_id])
        .await
        .map_err(map_edu_pg_error)?
        .ok_or_else(|| PgRwError::NotFound(SUBMISSION_NOT_FOUND_MSG.into()))?;
    let sub_assignment_id: String = sub_row.try_get(1).map_err(decode_err)?;
    if sub_assignment_id != ref_assignment_id {
        return Err(conflict_err("제출 정보가 바뀌었어요. 목록을 다시 확인해 주세요."));
    }
    sub_row.try_get(3).map_err(decode_err)
}

/// 1. `POST /api/education/classes/:classId/assignments` (HTTP 201)
pub fn create_assignment(
    pool: &PgRwPool,
    actor_id: &str,
    class_id: &str,
    body: &Value,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let (cid, payload) = (class_id.to_string(), body.clone());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let class_row = require_class_tx(tx, &cid).await?;
            require_class_instructor_tx(tx, &actor, &class_row).await?;
            if class_row.status != "active" {
                return Err(conflict_err("보관된 반에는 과제를 배포할 수 없어요."));
            }
            let map = payload.as_object().ok_or_else(|| PgRwError::BadRequest("과제 정보가 올바르지 않아요.".into()))?;
            let title = normalize_education_title(map.get("title"))
                .ok_or_else(|| PgRwError::BadRequest("과제 제목이 비어 있거나 너무 길어요.".into()))?;
            let week = map.get("week").and_then(strict_js_int).filter(|&w| (1..=24).contains(&w))
                .map(|w| w as i32)
                .ok_or_else(|| PgRwError::BadRequest("과제 주차는 1–24주 사이여야 해요.".into()))?;
            let lesson_id: Option<String> = map.get("lessonId").and_then(Value::as_str)
                .filter(|s| !s.is_empty() && !s.contains('\0'))
                .map(|s| s.chars().take(120).collect());
            let due_date: String = map.get("dueDate").and_then(Value::as_str)
                .map(|s| s.chars().filter(|&c| c != '\0').take(20).collect())
                .unwrap_or_default();
            let empty = Value::String(String::new());
            let notes = normalize_education_notes(Some(map.get("notes").filter(|v| !v.is_null()).unwrap_or(&empty)))
                .ok_or_else(|| PgRwError::BadRequest("과제 안내가 너무 길어요.".into()))?;
            let id = random_uuid_v4();
            let row = tx
                .query_one(sql::INSERT_ASSIGNMENT_SQL, &[&id, &class_row.id, &title, &week, &lesson_id, &due_date, &notes, &actor])
                .await
                .map_err(map_edu_pg_error)?;
            let (assignment_id, _, _, view) = assignment_view_from_row(&row)?;
            let students = tx.query(sql::LIST_ACTIVE_STUDENT_IDS_SQL, &[&class_row.id]).await.map_err(map_edu_pg_error)?;
            for student_row in &students {
                let student_id: String = student_row.try_get(0).map_err(decode_err)?;
                let sub_id = random_uuid_v4();
                tx.execute(sql::INSERT_ASSIGNED_SUBMISSION_SQL, &[&sub_id, &assignment_id, &student_id])
                    .await
                    .map_err(map_edu_pg_error)?;
            }
            Ok(json!({ "assignment": view }))
        })
    })
}

/// 2. `GET /api/education/classes/:classId/assignments` (HTTP 200, private no-store)
pub fn list_assignments(pool: &PgRwPool, actor_id: &str, class_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let cid = class_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let class_row = require_class_client(&client, &cid).await?;
            require_class_access_client(&client, &actor, &class_row).await?;
            let rows = client.query(sql::LIST_ASSIGNMENTS_BY_CLASS_SQL, &[&class_row.id]).await.map_err(map_edu_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                let (_, _, _, view) = assignment_view_from_row(row)?;
                items.push(view);
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 3. `POST /api/education/assignments/:assignmentId/submissions` (HTTP 200)
pub fn submit_assignment(
    pool: &PgRwPool,
    actor_id: &str,
    assignment_id: &str,
    body: &Value,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let (aid, payload) = (assignment_id.to_string(), body.clone());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            if !is_usable_id(&aid) {
                return Err(PgRwError::NotFound(ASSIGNMENT_NOT_FOUND_MSG.into()));
            }
            let ref_row = tx.query_opt(sql::SELECT_ASSIGNMENT_CLIENT_SQL, &[&aid]).await.map_err(map_edu_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(ASSIGNMENT_NOT_FOUND_MSG.into()))?;
            let (_, ref_class_id, _, _) = assignment_view_from_row(&ref_row)?;

            // 전역 락 순서: class(SHARE) -> institution(SHARE) -> assignment(SHARE) -> member(SHARE) -> submission(UPDATE)
            let class_row = require_class_tx(tx, &ref_class_id).await?;
            let _ = require_institution_tx(tx, &class_row.institution_id).await?;
            let a_row = tx.query_opt(sql::SELECT_ASSIGNMENT_FOR_SHARE_SQL, &[&aid]).await.map_err(map_edu_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(ASSIGNMENT_NOT_FOUND_MSG.into()))?;
            let (locked_aid, _, a_status, _) = assignment_view_from_row(&a_row)?;
            if a_status != "open" {
                return Err(conflict_err("마감된 과제는 제출할 수 없어요."));
            }
            require_student_member_tx(tx, &actor, &class_row).await?;
            let map = payload.as_object().ok_or_else(|| PgRwError::BadRequest("제출 정보가 올바르지 않아요.".into()))?;
            let empty = Value::String(String::new());
            let content_ref = normalize_education_notes(Some(map.get("contentRef").filter(|v| !v.is_null()).unwrap_or(&empty)))
                .filter(|s| !s.is_empty())
                .ok_or_else(|| PgRwError::BadRequest("제출물 위치(링크·설명)를 입력해 주세요.".into()))?;

            let Some(existing_row) = tx
                .query_opt(sql::SELECT_SUBMISSION_FOR_UPDATE_BY_PAIR_SQL, &[&locked_aid, &actor])
                .await
                .map_err(map_edu_pg_error)?
            else {
                let id = random_uuid_v4();
                let created = tx.query_one(sql::INSERT_SUBMITTED_SUBMISSION_SQL, &[&id, &locked_aid, &actor, &content_ref])
                    .await
                    .map_err(map_edu_pg_error)?;
                return Ok(json!({ "submission": submission_view_from_row(&created, None)? }));
            };
            let existing_id: String = existing_row.try_get(0).map_err(decode_err)?;
            let existing_status: String = existing_row.try_get(3).map_err(decode_err)?;
            if existing_status == "passed" {
                return Err(conflict_err("이미 통과한 과제는 다시 제출할 수 없어요."));
            }
            let next_status = if matches!(existing_status.as_str(), "critiqued" | "revised") { "revised" } else { "submitted" };
            let updated = tx.query_one(sql::UPDATE_SUBMITTED_SUBMISSION_SQL, &[&existing_id, &next_status, &content_ref])
                .await
                .map_err(map_edu_pg_error)?;
            let grade = tx.query_opt(sql::SELECT_GRADE_BY_SUBMISSION_SQL, &[&existing_id]).await.map_err(map_edu_pg_error)?
                .map(|r| grade_view_from_row(&r, 0)).transpose()?.flatten();
            Ok(json!({ "submission": submission_view_from_row(&updated, grade)? }))
        })
    })
}

/// 4. `GET /api/education/assignments/:assignmentId/submissions` (HTTP 200, private no-store)
pub fn list_submissions(pool: &PgRwPool, actor_id: &str, assignment_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let aid = assignment_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            if !is_usable_id(&aid) {
                return Err(PgRwError::NotFound(ASSIGNMENT_NOT_FOUND_MSG.into()));
            }
            let a_row = client.query_opt(sql::SELECT_ASSIGNMENT_CLIENT_SQL, &[&aid]).await.map_err(map_edu_pg_error)?
                .ok_or_else(|| PgRwError::NotFound(ASSIGNMENT_NOT_FOUND_MSG.into()))?;
            let (locked_aid, class_id, _, _) = assignment_view_from_row(&a_row)?;
            let class_row = require_class_client(&client, &class_id).await?;
            let (institution, member) = require_class_access_client(&client, &actor, &class_row).await?;
            let is_teacher = institution.owner_id == actor || member.as_ref().is_some_and(|m| m.role == "instructor");
            let rows = client.query(sql::LIST_SUBMISSIONS_WITH_GRADE_SQL, &[&locked_aid, &is_teacher, &actor])
                .await
                .map_err(map_edu_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                let grade = grade_view_from_row(row, 8)?;
                items.push(submission_view_from_row(row, grade)?);
            }
            Ok(json!({ "items": items }))
        })
    })
}

/// 5. `POST /api/education/submissions/:submissionId/grades` (HTTP 200)
pub fn grade_submission(
    pool: &PgRwPool,
    actor_id: &str,
    submission_id: &str,
    body: &Value,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let (sid, payload) = (submission_id.to_string(), body.clone());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let sub_status = lock_instructor_submission_tx(tx, &actor, &sid).await?;
            if sub_status == "assigned" {
                return Err(conflict_err("아직 제출되지 않은 과제는 채점할 수 없어요."));
            }
            if sub_status == "passed" {
                return Err(conflict_err("이미 통과한 제출은 다시 채점할 수 없어요."));
            }
            let map = payload.as_object().ok_or_else(|| PgRwError::BadRequest("채점 정보가 올바르지 않아요.".into()))?;
            let eval = grade_rubric_scores(map.get("scores"))
                .ok_or_else(|| PgRwError::BadRequest("5축 점수는 각 1–5점 정수로 모두 입력해야 해요.".into()))?;
            let empty = Value::String(String::new());
            let feedback = normalize_education_notes(Some(map.get("feedback").filter(|v| !v.is_null()).unwrap_or(&empty)))
                .ok_or_else(|| PgRwError::BadRequest("피드백이 너무 길어요.".into()))?;
            let grade_id = random_uuid_v4();
            let grade_row = tx
                .query_one(sql::UPSERT_GRADE_SQL, &[&grade_id, &sid, &actor, &eval.scores, &eval.total_score, &eval.grade, &feedback])
                .await
                .map_err(map_edu_pg_error)?;
            let grade_view = grade_view_from_row(&grade_row, 0)?;
            let updated_sub = tx.query_one(sql::UPDATE_SUBMISSION_STATUS_SQL, &[&sid, &"critiqued"])
                .await
                .map_err(map_edu_pg_error)?;
            Ok(json!({ "submission": submission_view_from_row(&updated_sub, grade_view)? }))
        })
    })
}

/// 6. `POST /api/education/submissions/:submissionId/pass` (HTTP 200)
pub fn mark_submission_passed(pool: &PgRwPool, actor_id: &str, submission_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let sid = submission_id.to_string();
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let sub_status = lock_instructor_submission_tx(tx, &actor, &sid).await?;
            if sub_status == "passed" {
                return Err(conflict_err("이미 통과 처리된 제출이에요."));
            }
            if !matches!(sub_status.as_str(), "critiqued" | "revised") {
                return Err(conflict_err("채점된 제출만 통과 처리할 수 있어요."));
            }
            let grade_row = tx.query_opt(sql::SELECT_GRADE_BY_SUBMISSION_SQL, &[&sid]).await.map_err(map_edu_pg_error)?
                .ok_or_else(|| conflict_err("채점 기록이 없는 제출이에요."))?;
            let grade_view = grade_view_from_row(&grade_row, 0)?;
            let updated_sub = tx.query_one(sql::UPDATE_SUBMISSION_STATUS_SQL, &[&sid, &"passed"])
                .await
                .map_err(map_edu_pg_error)?;
            Ok(json!({ "submission": submission_view_from_row(&updated_sub, grade_view)? }))
        })
    })
}

/// 7. `GET /api/education/classes/:classId/lesson-plan` (HTTP 200, private no-store)
pub fn get_lesson_plan(pool: &PgRwPool, actor_id: &str, class_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let cid = class_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let class_row = require_class_client(&client, &cid).await?;
            require_class_access_client(&client, &actor, &class_row).await?;
            let plan = client.query_opt(sql::SELECT_LESSON_PLAN_BY_CLASS_SQL, &[&class_row.id]).await
                .map_err(map_edu_pg_error)?.map(|r| lesson_plan_view_from_row(&r)).transpose()?;
            Ok(json!({ "plan": plan }))
        })
    })
}

/// 8. `PUT /api/education/classes/:classId/lesson-plan` (HTTP 200)
pub fn save_lesson_plan(pool: &PgRwPool, actor_id: &str, class_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let (cid, payload) = (class_id.to_string(), body.clone());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let class_row = require_class_tx(tx, &cid).await?;
            require_class_instructor_tx(tx, &actor, &class_row).await?;
            let map = payload.as_object().ok_or_else(|| PgRwError::BadRequest("수업 계획 문서가 아니에요.".into()))?;
            let target_doc = map.get("document").filter(|v| !v.is_null()).unwrap_or(&payload);
            let validated = validate_lesson_plan_document(target_doc).map_err(PgRwError::BadRequest)?;
            let id = random_uuid_v4();
            let row = tx
                .query_one(sql::UPSERT_LESSON_PLAN_SQL, &[&id, &class_row.id, &actor, &validated.name, &validated.template_id, &validated.document])
                .await
                .map_err(map_edu_pg_error)?;
            Ok(json!({ "plan": lesson_plan_view_from_row(&row)? }))
        })
    })
}

/// 9. `POST /api/education/institutions/:institutionId/licenses` (HTTP 201)
pub fn record_license(
    pool: &PgRwPool,
    actor_id: &str,
    institution_id: &str,
    body: &Value,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let (inst_id, payload) = (institution_id.to_string(), body.clone());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let institution = require_institution_tx(tx, &inst_id).await?;
            if institution.owner_id != actor {
                return Err(PgRwError::Forbidden(INSTITUTION_OWNER_ONLY_MSG.into()));
            }
            let map = payload.as_object().ok_or_else(|| PgRwError::BadRequest("이용권 정보가 올바르지 않아요.".into()))?;
            let seats = map.get("seats").and_then(strict_js_int).filter(|&s| (1..=MAX_LICENSE_SEATS).contains(&s))
                .map(|s| s as i32)
                .ok_or_else(|| PgRwError::BadRequest(format!("이용권 좌석은 1–{MAX_LICENSE_SEATS}석 사이여야 해요.")))?;
            let amount_krw = map.get("amountKrw").and_then(strict_js_int).filter(|&a| (0..=MAX_LICENSE_AMOUNT_KRW).contains(&a))
                .map(|a| a as i32)
                .ok_or_else(|| PgRwError::BadRequest("이용권 금액이 올바르지 않아요.".into()))?;
            let empty = Value::String(String::new());
            let note = normalize_education_notes(Some(map.get("note").filter(|v| !v.is_null()).unwrap_or(&empty)))
                .ok_or_else(|| PgRwError::BadRequest("이용권 메모가 너무 길어요.".into()))?;
            let id = random_uuid_v4();
            let row = tx
                .query_one(sql::INSERT_LICENSE_ENTRY_SQL, &[&id, &institution.id, &seats, &amount_krw, &note, &actor])
                .await
                .map_err(map_edu_pg_error)?;
            Ok(json!({ "license": license_view_from_row(&row)? }))
        })
    })
}

/// 10. `GET /api/education/institutions/:institutionId/licenses` (HTTP 200, private no-store)
pub fn list_licenses(pool: &PgRwPool, actor_id: &str, institution_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let inst_id = institution_id.to_string();
    pool.with_query_client(|client| {
        Box::pin(async move {
            let institution = require_institution_client(&client, &inst_id).await?;
            if institution.owner_id != actor {
                return Err(PgRwError::Forbidden(INSTITUTION_OWNER_ONLY_MSG.into()));
            }
            let rows = client.query(sql::LIST_LICENSES_BY_INSTITUTION_SQL, &[&institution.id]).await.map_err(map_edu_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows { items.push(license_view_from_row(row)?); }
            Ok(json!({ "items": items }))
        })
    })
}

/// 11. `POST /api/education/institutions/:institutionId/licenses/:licenseId/void` (HTTP 200)
pub fn void_license(
    pool: &PgRwPool,
    actor_id: &str,
    institution_id: &str,
    license_id: &str,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let (inst_id, lic_id) = (institution_id.to_string(), license_id.to_string());
    pool.with_rw_tx(|tx| {
        Box::pin(async move {
            let institution = require_institution_tx(tx, &inst_id).await?;
            if institution.owner_id != actor {
                return Err(PgRwError::Forbidden(INSTITUTION_OWNER_ONLY_MSG.into()));
            }
            if !is_usable_id(&lic_id) {
                return Err(PgRwError::NotFound("이용권 기록을 찾을 수 없어요.".into()));
            }
            let locked = tx.query_opt(sql::SELECT_LICENSE_FOR_UPDATE_SQL, &[&lic_id, &institution.id]).await
                .map_err(map_edu_pg_error)?
                .ok_or_else(|| PgRwError::NotFound("이용권 기록을 찾을 수 없어요.".into()))?;
            let status: String = locked.try_get(5).map_err(decode_err)?;
            if status == "voided" {
                return Err(conflict_err("이미 취소된 이용권 기록이에요."));
            }
            let updated = tx.query_opt(sql::VOID_LICENSE_ENTRY_SQL, &[&lic_id, &institution.id]).await
                .map_err(map_edu_pg_error)?
                .ok_or_else(|| conflict_err("이미 취소된 이용권 기록이에요."))?;
            Ok(json!({ "license": license_view_from_row(&updated)? }))
        })
    })
}

/// 12. `GET /api/admin/education/licenses` (HTTP 200, private no-store, 활성 admin/operator 전용)
pub fn list_admin_licenses(
    pool: &PgRwPool,
    actor_id: &str,
    raw_limit: Option<&str>,
) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let limit = parse_admin_licenses_limit(raw_limit);
    pool.with_query_client(|client| {
        Box::pin(async move {
            require_admin_actor_client(&client, &actor).await?;
            let rows = client.query(sql::LIST_ADMIN_LICENSES_SQL, &[&limit]).await.map_err(map_edu_pg_error)?;
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows { items.push(license_view_from_row(row)?); }
            Ok(json!({ "items": items }))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_admin_license_limit_and_validates_lesson_plan() {
        assert_eq!(parse_admin_licenses_limit(None), 50);
        assert_eq!(parse_admin_licenses_limit(Some("")), 50);
        assert_eq!(parse_admin_licenses_limit(Some("abc")), 50);
        assert_eq!(parse_admin_licenses_limit(Some("0")), 1);
        assert_eq!(parse_admin_licenses_limit(Some("25")), 25);
        assert_eq!(parse_admin_licenses_limit(Some("999")), 100);
        let valid = json!({
            "version": 1, "name": "기초 웹툰반", "templateId": "webtoon-foundation",
            "updatedAt": "2026-12-27T01:02:03.456Z",
            "weeks": [{ "week": 1, "title": "연출 기초", "summary": "칸 흐름 이해", "lessonIds": ["l-1"], "resourceIds": [] }],
            "assignments": [{ "id": "a-1", "title": "4컷 콘티", "week": 1, "lessonId": null, "dueDate": "2027-01-10", "notes": "", "completed": false }]
        });
        assert!(validate_lesson_plan_document(&valid).is_ok());
        let empty_summary = json!({
            "version": 1, "name": "기초 웹툰반", "templateId": "webtoon-foundation",
            "updatedAt": "2026-12-27T01:02:03.456Z",
            "weeks": [{ "week": 1, "title": "연출 기초", "summary": "", "lessonIds": [], "resourceIds": [] }],
            "assignments": []
        });
        assert!(validate_lesson_plan_document(&empty_summary).is_err());
    }
}
