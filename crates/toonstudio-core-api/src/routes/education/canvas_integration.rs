#![forbid(unsafe_code)]
//! 교육 Canvas LMS 연결·루브릭 기준 매핑·피드백 전송 8개 엔드포인트 구현.
//!
//! 주의: `send_canvas_feedback`의 외부 HTTP `PUT` 호출 중에는 절대
//! `Mutex<EducationLedger>`나 `Journal::run` 락을 보유하지 않는다(3단계 락프리 설계).

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::canvas_client::{
    build_canvas_rubric_assessment, decrypt_canvas_token, encrypt_canvas_token,
    format_canvas_feedback_comment, hash_canvas_feedback_content,
    resolve_canvas_encryption_key_with_env, send_canvas_submission_comment, PreparedCanvasDelivery,
};
use super::model::{
    CanvasConnectionRecord, CanvasFeedbackDeliveryRecord, CanvasRubricMappingRecord,
    EducationLedger,
};
use super::policy::{
    is_canvas_base_url, is_canvas_criterion_id, is_canvas_id, is_canvas_rubric_points_possible,
    is_rubric_axis, strict_js_f64, utf16_len, RUBRIC_AXES,
};
use super::views::{canvas_connection_view, canvas_delivery_view, canvas_rubric_mapping_view};
use super::{
    conflict, parse_json_value, private_no_store_json, require_user_id, service_unavailable,
    with_ledger,
};

pub(super) fn connect_canvas(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let get_env = |k: &str| std::env::var(k).ok();
    connect_canvas_with_env(state, ledger, req, ctx, institution_id, &get_env)
}

pub(super) fn connect_canvas_with_env<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    institution_id: &str,
    get_env: &F,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let institution = data.require_institution(institution_id)?;
        data.require_institution_owner(&actor_id, institution)?;
        let inst_id = institution.id.clone();
        let Some(map) = body.as_object() else {
            return Err(ApiError::bad_request("Canvas 연결 정보가 올바르지 않아요."));
        };
        let Some(canvas_base_url) = map
            .get("canvasBaseUrl")
            .and_then(Value::as_str)
            .filter(|u| is_canvas_base_url(u))
        else {
            return Err(ApiError::bad_request(
                "Canvas 주소는 https 호스트만 입력할 수 있어요. (예: https://school.instructure.com)",
            ));
        };
        let Some(api_token) = map
            .get("apiToken")
            .and_then(Value::as_str)
            .filter(|t| !t.is_empty() && utf16_len(t) <= 1024)
        else {
            return Err(ApiError::bad_request("Canvas API 토큰을 입력해 주세요."));
        };
        let key = resolve_canvas_encryption_key_with_env(get_env)?;
        let api_token_encrypted = encrypt_canvas_token(api_token, &key)?;
        let existing_id = data
            .canvas_connections
            .values()
            .find(|c| c.institution_id == inst_id)
            .map(|c| c.id.clone());
        if let Some(cid) = existing_id {
            let conn = data
                .canvas_connections
                .get_mut(&cid)
                .ok_or_else(|| conflict("Canvas 연결 저장에 실패했어요."))?;
            conn.canvas_base_url = canvas_base_url.to_string();
            conn.api_token_encrypted = api_token_encrypted;
            conn.status = "active".to_string();
            conn.updated_at_ms = now_ms;
            return Ok(json!({ "connection": canvas_connection_view(conn) }));
        }
        let id = random_uuid_v4();
        let created = CanvasConnectionRecord {
            id: id.clone(),
            institution_id: inst_id,
            canvas_base_url: canvas_base_url.to_string(),
            api_token_encrypted,
            status: "active".to_string(),
            created_by: actor_id,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        let view = canvas_connection_view(&created);
        data.canvas_connections.insert(id, created);
        Ok(json!({ "connection": view }))
    })?;
    Ok(HttpResponse::json(201, &payload))
}

pub(super) fn get_canvas_connection(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let institution = data.require_institution(institution_id)?;
        data.require_canvas_connection_access(actor_id, institution)?;
        let inst_id = institution.id.as_str();
        let conn = data
            .canvas_connections
            .values()
            .find(|c| c.institution_id == inst_id)
            .map(canvas_connection_view);
        Ok(json!({ "connection": conn }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn disable_canvas_connection(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let institution = data.require_institution(institution_id)?;
        data.require_institution_owner(actor_id, institution)?;
        let inst_id = institution.id.clone();
        let existing_id = data
            .canvas_connections
            .values()
            .find(|c| c.institution_id == inst_id)
            .map(|c| c.id.clone())
            .ok_or_else(|| ApiError::not_found("등록된 Canvas 연결이 없어요."))?;
        let conn = data
            .canvas_connections
            .get_mut(&existing_id)
            .ok_or_else(|| conflict("Canvas 연결 해제에 실패했어요."))?;
        conn.status = "disabled".to_string();
        conn.updated_at_ms = now_ms;
        Ok(json!({ "connection": canvas_connection_view(conn) }))
    })?;
    Ok(HttpResponse::json(200, &payload))
}

enum MappingMutation {
    Delete(String),
    Upsert {
        axis: String,
        criterion_id: String,
        points_possible: f64,
    },
}

pub(super) fn set_canvas_rubric_mappings(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let body = parse_json_value(req)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let institution = data.require_institution(institution_id)?.clone();
        data.require_canvas_connection_access(&actor_id, &institution)?;
        let Some(map) = body.as_object() else {
            return Err(ApiError::bad_request("Canvas 루브릭 매핑이 올바르지 않아요."));
        };
        let (Some(course_id), Some(assignment_id)) = (
            map.get("canvasCourseId").and_then(Value::as_str).filter(|s| is_canvas_id(s)),
            map.get("canvasAssignmentId")
                .and_then(Value::as_str)
                .filter(|s| is_canvas_id(s)),
        ) else {
            return Err(ApiError::bad_request("Canvas 과정·과제 식별자는 숫자여야 해요."));
        };
        let Some(raw_mappings) = map.get("mappings").and_then(Value::as_array) else {
            return Err(ApiError::bad_request("매핑할 루브릭 축을 하나 이상 넣어 주세요."));
        };
        if raw_mappings.is_empty() {
            return Err(ApiError::bad_request("매핑할 루브릭 축을 하나 이상 넣어 주세요."));
        }
        if raw_mappings.len() > RUBRIC_AXES.len() {
            return Err(ApiError::bad_request("루브릭 축은 5개를 넘을 수 없어요."));
        }
        let mut seen = HashSet::new();
        let mut ops = Vec::with_capacity(raw_mappings.len());
        for entry in raw_mappings {
            let Some(emap) = entry.as_object() else {
                return Err(ApiError::bad_request("Canvas 루브릭 매핑이 올바르지 않아요."));
            };
            let Some(axis) = emap
                .get("axis")
                .and_then(Value::as_str)
                .filter(|a| is_rubric_axis(a))
            else {
                return Err(ApiError::bad_request("루브릭 축이 올바르지 않거나 중복됐어요."));
            };
            if !seen.insert(axis) {
                return Err(ApiError::bad_request("루브릭 축이 올바르지 않거나 중복됐어요."));
            }
            if let Some(cid) = emap.get("criterionId").and_then(Value::as_str) {
                if cid.trim().is_empty() {
                    ops.push(MappingMutation::Delete(axis.to_string()));
                    continue;
                }
            }
            let Some(criterion_id) = emap
                .get("criterionId")
                .and_then(Value::as_str)
                .filter(|c| is_canvas_criterion_id(c))
            else {
                return Err(ApiError::bad_request(
                    "Canvas 기준 식별자는 공백 없는 문자열로 입력해 주세요.",
                ));
            };
            let points_possible = match emap.get("pointsPossible") {
                None => 5.0,
                Some(v) => strict_js_f64(v)
                    .filter(|&p| is_canvas_rubric_points_possible(p))
                    .ok_or_else(|| {
                        ApiError::bad_request("기준 만점은 0.5~100 사이의 숫자로 입력해 주세요.")
                    })?,
            };
            ops.push(MappingMutation::Upsert {
                axis: axis.to_string(),
                criterion_id: criterion_id.to_string(),
                points_possible,
            });
        }
        let mut saved = Vec::new();
        for op in ops {
            match op {
                MappingMutation::Delete(axis) => {
                    let target_id = data
                        .canvas_rubric_mappings
                        .values()
                        .find(|m| {
                            m.institution_id == institution.id
                                && m.canvas_course_id == course_id
                                && m.canvas_assignment_id == assignment_id
                                && m.axis == axis
                        })
                        .map(|m| m.id.clone());
                    if let Some(tid) = target_id {
                        data.canvas_rubric_mappings.remove(&tid);
                    }
                }
                MappingMutation::Upsert {
                    axis,
                    criterion_id,
                    points_possible,
                } => {
                    let existing_id = data
                        .canvas_rubric_mappings
                        .values()
                        .find(|m| {
                            m.institution_id == institution.id
                                && m.canvas_course_id == course_id
                                && m.canvas_assignment_id == assignment_id
                                && m.axis == axis
                        })
                        .map(|m| m.id.clone());
                    if let Some(eid) = existing_id {
                        if let Some(row) = data.canvas_rubric_mappings.get_mut(&eid) {
                            row.criterion_id = criterion_id;
                            row.points_possible = points_possible;
                            row.updated_at_ms = now_ms;
                            saved.push(canvas_rubric_mapping_view(row));
                        }
                    } else {
                        let id = random_uuid_v4();
                        let row = CanvasRubricMappingRecord {
                            id: id.clone(),
                            institution_id: institution.id.clone(),
                            canvas_course_id: course_id.to_string(),
                            canvas_assignment_id: assignment_id.to_string(),
                            axis,
                            criterion_id,
                            points_possible,
                            created_by: actor_id.clone(),
                            created_at_ms: now_ms,
                            updated_at_ms: now_ms,
                        };
                        saved.push(canvas_rubric_mapping_view(&row));
                        data.canvas_rubric_mappings.insert(id, row);
                    }
                }
            }
        }
        Ok(json!({ "mappings": saved }))
    })?;
    Ok(HttpResponse::json(201, &payload))
}

pub(super) fn list_canvas_rubric_mappings(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let course_id = req.query_first("canvasCourseId").unwrap_or("");
    let assignment_id = req.query_first("canvasAssignmentId").unwrap_or("");
    let payload = run_ledger(state, ledger, true, |data| {
        let institution = data.require_institution(institution_id)?;
        data.require_canvas_connection_access(actor_id, institution)?;
        if !is_canvas_id(course_id) || !is_canvas_id(assignment_id) {
            return Err(ApiError::bad_request("Canvas 과정·과제 식별자는 숫자여야 해요."));
        }
        let mut rows: Vec<&CanvasRubricMappingRecord> = data
            .canvas_rubric_mappings
            .values()
            .filter(|m| {
                m.institution_id == institution.id
                    && m.canvas_course_id == course_id
                    && m.canvas_assignment_id == assignment_id
            })
            .collect();
        rows.sort_by(|a, b| a.axis.cmp(&b.axis));
        let mappings: Vec<Value> = rows.into_iter().map(canvas_rubric_mapping_view).collect();
        Ok(json!({ "mappings": mappings }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn delete_canvas_rubric_mapping(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    institution_id: &str,
    mapping_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, false, |data| {
        let institution = data.require_institution(institution_id)?;
        data.require_canvas_connection_access(actor_id, institution)?;
        let inst_id = institution.id.clone();
        let matches_inst = data
            .canvas_rubric_mappings
            .get(mapping_id)
            .is_some_and(|m| m.institution_id == inst_id);
        if !matches_inst {
            return Err(ApiError::not_found("Canvas 루브릭 매핑을 찾을 수 없어요."));
        }
        data.canvas_rubric_mappings.remove(mapping_id);
        Ok(crate::http_types::json_deleted(true))
    })?;
    Ok(HttpResponse::json(200, &payload))
}

pub(super) fn send_canvas_feedback(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    submission_id: &str,
) -> Result<HttpResponse, ApiError> {
    let get_env = |k: &str| std::env::var(k).ok();
    send_canvas_feedback_with_env(state, ledger, req, ctx, submission_id, &get_env)
}

pub(super) fn send_canvas_feedback_with_env<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    submission_id: &str,
    get_env: &F,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let body = parse_json_value(req)?;

    // Phase 1: 읽기 전용 검증 후 락 해제.
    let prepared = with_ledger(state, ledger, true, |data| {
        let submission = data
            .submissions
            .get(submission_id)
            .ok_or_else(|| ApiError::not_found("제출을 찾을 수 없어요."))?;
        let assignment = data
            .assignments
            .get(&submission.assignment_id)
            .ok_or_else(|| ApiError::not_found("과제를 찾을 수 없어요."))?;
        let class_row = data.require_class(&assignment.class_id)?;
        data.require_class_instructor(actor_id, class_row)?;
        let grade = data
            .find_grade_by_submission(&submission.id)
            .ok_or_else(|| conflict("채점 기록이 없는 제출이에요."))?;
        let Some(map) = body.as_object() else {
            return Err(ApiError::bad_request("Canvas 전송 정보가 올바르지 않아요."));
        };
        let (Some(course_id), Some(canvas_assignment_id), Some(canvas_user_id)) = (
            map.get("canvasCourseId").and_then(Value::as_str).filter(|s| is_canvas_id(s)),
            map.get("canvasAssignmentId")
                .and_then(Value::as_str)
                .filter(|s| is_canvas_id(s)),
            map.get("canvasUserId").and_then(Value::as_str).filter(|s| is_canvas_id(s)),
        ) else {
            return Err(ApiError::bad_request(
                "Canvas 과정·과제·사용자 식별자가 없어요. LTI로 들어온 제출이 아니거나 식별자가 연결되지 않았어요.",
            ));
        };
        let institution = data.require_institution(&class_row.institution_id)?;
        let connection = data
            .canvas_connections
            .values()
            .find(|c| c.institution_id == institution.id)
            .filter(|c| c.status == "active")
            .ok_or_else(|| {
                conflict(
                    "Canvas 연동이 설정되지 않았어요. 기관 관리자가 Canvas 연결을 먼저 등록해 주세요.",
                )
            })?;
        let mappings: Vec<CanvasRubricMappingRecord> = data
            .canvas_rubric_mappings
            .values()
            .filter(|m| {
                m.institution_id == institution.id
                    && m.canvas_course_id == course_id
                    && m.canvas_assignment_id == canvas_assignment_id
            })
            .cloned()
            .collect();
        let rubric_assessment = build_canvas_rubric_assessment(&grade.scores, &mappings);
        let feedback_hash = hash_canvas_feedback_content(
            &grade.scores,
            grade.total_score,
            &grade.grade,
            &grade.feedback,
            &rubric_assessment,
        );
        let duplicate = data.canvas_deliveries.values().any(|d| {
            d.grade_id == grade.id && d.feedback_hash == feedback_hash && d.status == "sent"
        });
        if duplicate {
            return Err(conflict("이미 Canvas에 전송한 피드백이에요."));
        }
        let text_comment = format_canvas_feedback_comment(
            &grade.scores,
            grade.total_score,
            &grade.grade,
            &grade.feedback,
        );
        Ok(PreparedCanvasDelivery {
            grade_id: grade.id.clone(),
            submission_id: submission.id.clone(),
            canvas_base_url: connection.canvas_base_url.clone(),
            api_token_encrypted: connection.api_token_encrypted.clone(),
            canvas_course_id: course_id.to_string(),
            canvas_assignment_id: canvas_assignment_id.to_string(),
            canvas_user_id: canvas_user_id.to_string(),
            text_comment,
            rubric_assessment,
            feedback_hash,
        })
    })?;

    // Phase 2: 락 밖에서 토큰 복호화 및 외부 HTTP PUT 호출.
    let key = resolve_canvas_encryption_key_with_env(get_env)?;
    let api_token = decrypt_canvas_token(&prepared.api_token_encrypted, &key)
        .map_err(|_| service_unavailable("Canvas API 토큰을 복호화하지 못했어요."))?;
    let attempted_at_ms = unix_timestamp_ms();
    let outbound_result =
        send_canvas_submission_comment(state.outbound.as_ref(), &prepared, &api_token);

    // Phase 3: 쓰기 모드로 sent 또는 failed 전송 기록 영속화.
    match outbound_result {
        Ok(comment_id) => {
            let now_ms = unix_timestamp_ms();
            let payload = run_ledger(state, ledger, false, |data| {
                let duplicate = data.canvas_deliveries.values().any(|d| {
                    d.grade_id == prepared.grade_id
                        && d.feedback_hash == prepared.feedback_hash
                        && d.status == "sent"
                });
                if duplicate {
                    return Err(conflict("이미 Canvas에 전송한 피드백이에요."));
                }
                let id = random_uuid_v4();
                let record = CanvasFeedbackDeliveryRecord {
                    id: id.clone(),
                    grade_id: prepared.grade_id,
                    submission_id: prepared.submission_id,
                    canvas_course_id: prepared.canvas_course_id,
                    canvas_assignment_id: prepared.canvas_assignment_id,
                    canvas_user_id: prepared.canvas_user_id,
                    feedback_hash: prepared.feedback_hash,
                    status: "sent".to_string(),
                    canvas_comment_id: comment_id,
                    error_message: String::new(),
                    attempted_at_ms,
                    sent_at_ms: Some(now_ms),
                    created_at_ms: now_ms,
                    updated_at_ms: now_ms,
                };
                let view = canvas_delivery_view(&record);
                data.canvas_deliveries.insert(id, record);
                Ok(json!({ "delivery": view }))
            })?;
            Ok(HttpResponse::json(200, &payload))
        }
        Err(err) => {
            let now_ms = unix_timestamp_ms();
            let truncated: String = err.message.chars().take(500).collect();
            let _ = run_ledger(state, ledger, false, |data| {
                let id = random_uuid_v4();
                let record = CanvasFeedbackDeliveryRecord {
                    id: id.clone(),
                    grade_id: prepared.grade_id,
                    submission_id: prepared.submission_id,
                    canvas_course_id: prepared.canvas_course_id,
                    canvas_assignment_id: prepared.canvas_assignment_id,
                    canvas_user_id: prepared.canvas_user_id,
                    feedback_hash: prepared.feedback_hash,
                    status: "failed".to_string(),
                    canvas_comment_id: None,
                    error_message: truncated,
                    attempted_at_ms,
                    sent_at_ms: None,
                    created_at_ms: now_ms,
                    updated_at_ms: now_ms,
                };
                data.canvas_deliveries.insert(id, record);
                Ok(Value::Null)
            });
            if err.code == "canvas_unreachable" {
                Err(service_unavailable(&err.message))
            } else {
                Err(ApiError::bad_request(&err.message))
            }
        }
    }
}

pub(super) fn list_canvas_deliveries(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    submission_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let submission = data
            .submissions
            .get(submission_id)
            .ok_or_else(|| ApiError::not_found("제출을 찾을 수 없어요."))?;
        let assignment = data
            .assignments
            .get(&submission.assignment_id)
            .ok_or_else(|| ApiError::not_found("과제를 찾을 수 없어요."))?;
        let class_row = data.require_class(&assignment.class_id)?;
        data.require_class_instructor(actor_id, class_row)?;
        let mut rows: Vec<&CanvasFeedbackDeliveryRecord> = data
            .canvas_deliveries
            .values()
            .filter(|d| d.submission_id == submission.id)
            .collect();
        rows.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        let items: Vec<Value> = rows.into_iter().map(canvas_delivery_view).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}
