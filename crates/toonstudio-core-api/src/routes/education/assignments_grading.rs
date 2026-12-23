#![forbid(unsafe_code)]
//! 교육 과제 배포·제출·5축 루브릭 채점·통과 처리 6개 엔드포인트 구현.

use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::model::{AssignmentRecord, EducationLedger, GradeRecord, SubmissionRecord};
use super::views::{assignment_view, submission_view};
use super::policy::{
    grade_rubric_scores, normalize_education_notes, normalize_education_title, strict_js_int,
};
use super::{conflict, parse_json_value, private_no_store_json, require_user_id};

pub(super) fn create_assignment(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    class_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let class_row = data.require_class(class_id)?.clone();
        data.require_class_instructor(&actor_id, &class_row)?;
        if class_row.status != "active" {
            return Err(conflict("보관된 반에는 과제를 배포할 수 없어요."));
        }
        let Some(map) = body.as_object() else {
            return Err(ApiError::bad_request("과제 정보가 올바르지 않아요."));
        };
        let Some(title) = normalize_education_title(map.get("title")) else {
            return Err(ApiError::bad_request("과제 제목이 비어 있거나 너무 길어요."));
        };
        let Some(week) = map
            .get("week")
            .and_then(strict_js_int)
            .filter(|&w| (1..=24).contains(&w))
        else {
            return Err(ApiError::bad_request("과제 주차는 1–24주 사이여야 해요."));
        };
        let lesson_id = map
            .get("lessonId")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(120).collect());
        let due_date: String = map
            .get("dueDate")
            .and_then(Value::as_str)
            .map(|s| s.chars().take(20).collect())
            .unwrap_or_default();
        let empty = Value::String(String::new());
        let Some(notes) = normalize_education_notes(Some(
            map.get("notes").filter(|v| !v.is_null()).unwrap_or(&empty),
        )) else {
            return Err(ApiError::bad_request("과제 안내가 너무 길어요."));
        };
        let id = random_uuid_v4();
        let row = AssignmentRecord {
            id: id.clone(),
            class_id: class_row.id.clone(),
            title,
            week: week as u8,
            lesson_id,
            due_date,
            notes,
            status: "open".to_string(),
            created_by: actor_id,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        let view = assignment_view(&row);
        data.assignments.insert(id.clone(), row);
        let student_ids = data.active_student_ids(&class_row.id);
        data.ensure_assigned_submissions(&id, &student_ids, now_ms);
        Ok(json!({ "assignment": view }))
    })?;
    Ok(HttpResponse::json(201, &payload))
}

pub(super) fn list_assignments(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    class_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let class_row = data.require_class(class_id)?;
        data.require_class_access(actor_id, class_row)?;
        let rows = data.list_assignments_sorted(&class_row.id);
        let items: Vec<Value> = rows.iter().map(assignment_view).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn submit_assignment(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    assignment_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let assignment = data
            .assignments
            .get(assignment_id)
            .cloned()
            .ok_or_else(|| ApiError::not_found("과제를 찾을 수 없어요."))?;
        if assignment.status != "open" {
            return Err(conflict("마감된 과제는 제출할 수 없어요."));
        }
        let class_row = data.require_class(&assignment.class_id)?.clone();
        data.require_student_member(&actor_id, &class_row)?;
        let Some(map) = body.as_object() else {
            return Err(ApiError::bad_request("제출 정보가 올바르지 않아요."));
        };
        let empty = Value::String(String::new());
        let content_ref = normalize_education_notes(Some(
            map.get("contentRef")
                .filter(|v| !v.is_null())
                .unwrap_or(&empty),
        ))
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::bad_request("제출물 위치(링크·설명)를 입력해 주세요."))?;
        let existing_id = data
            .submissions
            .values()
            .find(|s| s.assignment_id == assignment.id && s.student_id == actor_id)
            .map(|s| s.id.clone());
        let Some(sub_id) = existing_id else {
            let id = random_uuid_v4();
            let created = SubmissionRecord {
                id: id.clone(),
                assignment_id: assignment.id,
                student_id: actor_id,
                status: "submitted".to_string(),
                content_ref,
                submitted_at_ms: Some(now_ms),
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
            };
            let view = submission_view(&created, None);
            data.submissions.insert(id, created);
            return Ok(json!({ "submission": view }));
        };
        let updated = {
            let sub = data
                .submissions
                .get_mut(&sub_id)
                .ok_or_else(|| conflict("제출에 실패했어요. 다시 시도해 주세요."))?;
            if sub.status == "passed" {
                return Err(conflict("이미 통과한 과제는 다시 제출할 수 없어요."));
            }
            sub.status = if matches!(sub.status.as_str(), "critiqued" | "revised") {
                "revised".to_string()
            } else {
                "submitted".to_string()
            };
            sub.content_ref = content_ref;
            sub.submitted_at_ms = Some(now_ms);
            sub.updated_at_ms = now_ms;
            sub.clone()
        };
        let grade = data.find_grade_by_submission(&updated.id);
        Ok(json!({ "submission": submission_view(&updated, grade) }))
    })?;
    Ok(HttpResponse::json(200, &payload))
}

pub(super) fn list_submissions(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    assignment_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let assignment = data
            .assignments
            .get(assignment_id)
            .ok_or_else(|| ApiError::not_found("과제를 찾을 수 없어요."))?;
        let class_row = data.require_class(&assignment.class_id)?;
        let (institution, member) = data.require_class_access(actor_id, class_row)?;
        let is_teacher =
            institution.owner_id == actor_id || member.is_some_and(|m| m.role == "instructor");
        let mut rows: Vec<&SubmissionRecord> = data
            .submissions
            .values()
            .filter(|row| row.assignment_id == assignment.id)
            .filter(|row| is_teacher || row.student_id == actor_id)
            .collect();
        rows.sort_by_key(|row| row.created_at_ms);
        let items: Vec<Value> = rows
            .into_iter()
            .map(|row| submission_view(row, data.find_grade_by_submission(&row.id)))
            .collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn grade_submission(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    submission_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let submission = data
            .submissions
            .get(submission_id)
            .cloned()
            .ok_or_else(|| ApiError::not_found("제출을 찾을 수 없어요."))?;
        let assignment = data
            .assignments
            .get(&submission.assignment_id)
            .cloned()
            .ok_or_else(|| ApiError::not_found("과제를 찾을 수 없어요."))?;
        let class_row = data.require_class(&assignment.class_id)?.clone();
        data.require_class_instructor(&actor_id, &class_row)?;
        if submission.status == "assigned" {
            return Err(conflict("아직 제출되지 않은 과제는 채점할 수 없어요."));
        }
        if submission.status == "passed" {
            return Err(conflict("이미 통과한 제출은 다시 채점할 수 없어요."));
        }
        let Some(map) = body.as_object() else {
            return Err(ApiError::bad_request("채점 정보가 올바르지 않아요."));
        };
        let Some(eval) = grade_rubric_scores(map.get("scores")) else {
            return Err(ApiError::bad_request(
                "5축 점수는 각 1–5점 정수로 모두 입력해야 해요.",
            ));
        };
        let empty = Value::String(String::new());
        let Some(feedback) = normalize_education_notes(Some(
            map.get("feedback")
                .filter(|v| !v.is_null())
                .unwrap_or(&empty),
        )) else {
            return Err(ApiError::bad_request("피드백이 너무 길어요."));
        };
        let existing_grade_id = data
            .find_grade_by_submission(&submission.id)
            .map(|g| g.id.clone());
        let grade = if let Some(gid) = existing_grade_id {
            let g = data
                .grades
                .get_mut(&gid)
                .ok_or_else(|| conflict("채점에 실패했어요. 다시 시도해 주세요."))?;
            g.grader_id = actor_id;
            g.scores = eval.scores;
            g.total_score = eval.total_score;
            g.grade = eval.grade.to_string();
            g.feedback = feedback;
            g.graded_at_ms = now_ms;
            g.updated_at_ms = now_ms;
            g.clone()
        } else {
            let gid = random_uuid_v4();
            let g = GradeRecord {
                id: gid.clone(),
                submission_id: submission.id.clone(),
                grader_id: actor_id,
                scores: eval.scores,
                total_score: eval.total_score,
                grade: eval.grade.to_string(),
                feedback,
                graded_at_ms: now_ms,
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
            };
            data.grades.insert(gid, g.clone());
            g
        };
        let sub_mut = data
            .submissions
            .get_mut(&submission.id)
            .ok_or_else(|| conflict("채점에 실패했어요. 다시 시도해 주세요."))?;
        sub_mut.status = "critiqued".to_string();
        sub_mut.updated_at_ms = now_ms;
        Ok(json!({ "submission": submission_view(sub_mut, Some(&grade)) }))
    })?;
    Ok(HttpResponse::json(200, &payload))
}

pub(super) fn mark_submission_passed(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    submission_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let submission = data
            .submissions
            .get(submission_id)
            .cloned()
            .ok_or_else(|| ApiError::not_found("제출을 찾을 수 없어요."))?;
        let assignment = data
            .assignments
            .get(&submission.assignment_id)
            .cloned()
            .ok_or_else(|| ApiError::not_found("과제를 찾을 수 없어요."))?;
        let class_row = data.require_class(&assignment.class_id)?.clone();
        data.require_class_instructor(actor_id, &class_row)?;
        if submission.status == "passed" {
            return Err(conflict("이미 통과 처리된 제출이에요."));
        }
        if !matches!(submission.status.as_str(), "critiqued" | "revised") {
            return Err(conflict("채점된 제출만 통과 처리할 수 있어요."));
        }
        let grade = data
            .find_grade_by_submission(&submission.id)
            .cloned()
            .ok_or_else(|| conflict("채점 기록이 없는 제출이에요."))?;
        let sub_mut = data
            .submissions
            .get_mut(&submission.id)
            .ok_or_else(|| conflict("통과 처리에 실패했어요. 다시 시도해 주세요."))?;
        sub_mut.status = "passed".to_string();
        sub_mut.updated_at_ms = now_ms;
        Ok(json!({ "submission": submission_view(sub_mut, Some(&grade)) }))
    })?;
    Ok(HttpResponse::json(200, &payload))
}
