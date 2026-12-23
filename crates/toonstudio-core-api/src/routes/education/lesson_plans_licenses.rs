#![forbid(unsafe_code)]
//! 교육 반 수업 계획(2개) 및 기관 일괄 이용권 장부·관리자 조회(4개) 엔드포인트 구현.

use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::model::{EducationLedger, LessonPlanRecord, LicenseLedgerRecord};
use super::views::{lesson_plan_view, license_view};
use super::policy::{
    normalize_education_notes, strict_js_int, validate_lesson_plan_document,
    MAX_LICENSE_AMOUNT_KRW, MAX_LICENSE_SEATS,
};
use super::{conflict, parse_json_value, private_no_store_json, require_user_id, unavailable};

pub(super) fn get_lesson_plan(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    class_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let class_row = data.require_class(class_id)?;
        data.require_class_access(actor_id, class_row)?;
        let plan = data
            .lesson_plans
            .values()
            .find(|p| p.class_id == class_row.id)
            .map(lesson_plan_view);
        Ok(json!({ "plan": plan }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn save_lesson_plan(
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
        let Some(map) = body.as_object() else {
            return Err(ApiError::bad_request("수업 계획 문서가 아니에요."));
        };
        let target_doc = map
            .get("document")
            .filter(|v| !v.is_null())
            .unwrap_or(&body);
        let validated =
            validate_lesson_plan_document(target_doc).map_err(|reason| ApiError::bad_request(&reason))?;
        let existing_id = data
            .lesson_plans
            .values()
            .find(|p| p.class_id == class_row.id)
            .map(|p| p.id.clone());
        if let Some(pid) = existing_id {
            let plan = data
                .lesson_plans
                .get_mut(&pid)
                .ok_or_else(|| conflict("수업 계획 저장에 실패했어요."))?;
            plan.owner_id = actor_id;
            plan.name = validated.name;
            plan.template_id = validated.template_id;
            plan.document = validated.document;
            plan.revision = plan.revision.saturating_add(1);
            plan.updated_at_ms = now_ms;
            return Ok(json!({ "plan": lesson_plan_view(plan) }));
        }
        let id = random_uuid_v4();
        let created = LessonPlanRecord {
            id: id.clone(),
            class_id: class_row.id,
            owner_id: actor_id,
            name: validated.name,
            template_id: validated.template_id,
            document: validated.document,
            revision: 1,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        let view = lesson_plan_view(&created);
        data.lesson_plans.insert(id, created);
        Ok(json!({ "plan": view }))
    })?;
    Ok(HttpResponse::json(200, &payload))
}

pub(super) fn record_license(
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
        let institution = data.require_institution(institution_id)?;
        data.require_institution_owner(&actor_id, institution)?;
        let inst_id = institution.id.clone();
        let Some(map) = body.as_object() else {
            return Err(ApiError::bad_request("이용권 정보가 올바르지 않아요."));
        };
        let Some(seats) = map
            .get("seats")
            .and_then(strict_js_int)
            .filter(|&s| (1..=MAX_LICENSE_SEATS).contains(&s))
        else {
            return Err(ApiError::bad_request(&format!(
                "이용권 좌석은 1–{MAX_LICENSE_SEATS}석 사이여야 해요."
            )));
        };
        let Some(amount_krw) = map
            .get("amountKrw")
            .and_then(strict_js_int)
            .filter(|&a| (0..=MAX_LICENSE_AMOUNT_KRW).contains(&a))
        else {
            return Err(ApiError::bad_request("이용권 금액이 올바르지 않아요."));
        };
        let empty = Value::String(String::new());
        let Some(note) = normalize_education_notes(Some(
            map.get("note").filter(|v| !v.is_null()).unwrap_or(&empty),
        )) else {
            return Err(ApiError::bad_request("이용권 메모가 너무 길어요."));
        };
        let id = random_uuid_v4();
        let row = LicenseLedgerRecord {
            id: id.clone(),
            institution_id: inst_id,
            seats,
            amount_krw,
            currency: "KRW".to_string(),
            status: "recorded".to_string(),
            note,
            recorded_by: actor_id,
            recorded_at_ms: now_ms,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        let view = license_view(&row);
        data.licenses.insert(id, row);
        Ok(json!({ "license": view }))
    })?;
    Ok(HttpResponse::json(201, &payload))
}

pub(super) fn list_licenses(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let payload = run_ledger(state, ledger, true, |data| {
        let institution = data.require_institution(institution_id)?;
        data.require_institution_owner(actor_id, institution)?;
        let inst_id = institution.id.as_str();
        let mut rows: Vec<&LicenseLedgerRecord> = data
            .licenses
            .values()
            .filter(|l| l.institution_id == inst_id)
            .collect();
        rows.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        let items: Vec<Value> = rows.into_iter().map(license_view).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn void_license(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    institution_id: &str,
    license_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let institution = data.require_institution(institution_id)?;
        data.require_institution_owner(actor_id, institution)?;
        let inst_id = institution.id.clone();
        let Some(target) = data
            .licenses
            .get_mut(license_id)
            .filter(|l| l.institution_id == inst_id)
        else {
            return Err(ApiError::not_found("이용권 기록을 찾을 수 없어요."));
        };
        if target.status == "voided" {
            return Err(conflict("이미 취소된 이용권 기록이에요."));
        }
        target.status = "voided".to_string();
        target.updated_at_ms = now_ms;
        Ok(json!({ "license": license_view(target) }))
    })?;
    Ok(HttpResponse::json(200, &payload))
}

pub(super) fn list_admin_licenses(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let _ = require_user_id(ctx)?;
    if !state.storage.is_ready() {
        return Err(unavailable());
    }
    let actor = state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))?;
    if !actor.staff() {
        return Err(ApiError::forbidden("관리자만 볼 수 있어요."));
    }
    let limit = req
        .query_first("limit")
        .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
        .map(|s| s.parse::<u64>().unwrap_or(100).clamp(1, 100) as usize)
        .unwrap_or(50);
    let payload = run_ledger(state, ledger, true, |data| {
        let mut rows: Vec<&LicenseLedgerRecord> = data.licenses.values().collect();
        rows.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        rows.truncate(limit);
        let items: Vec<Value> = rows.into_iter().map(license_view).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}
