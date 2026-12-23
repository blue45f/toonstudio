#![forbid(unsafe_code)]
//! 교육 포트폴리오 내보내기 요청·목록·조회·ZIP 다운로드 4개 엔드포인트 구현.

use std::collections::HashSet;
use std::sync::Mutex;

use serde_json::{json, Value};

use crate::crypto::{
    base64url_decode, base64url_encode, format_iso8601_utc, random_uuid_v4, unix_timestamp_ms,
};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

use super::model::{AssignmentRecord, EducationLedger, PortfolioExportRecord};
use super::policy::{
    strict_js_int, utf16_len, PORTFOLIO_EXPORT_MAX_ASSIGNMENTS, PORTFOLIO_EXPORT_TTL_MS,
};
use super::portfolio_archive::{
    build_class_entries, build_education_portfolio_zip, build_personal_entries,
};
use super::views::portfolio_export_view;
use super::{
    conflict, gone, parse_json_value, private_no_store_json, require_user_id, with_ledger,
};

fn zip_file_name(kind: &str, created_at_ms: u64) -> String {
    let iso = format_iso8601_utc(created_at_ms);
    let stamp: String = iso
        .chars()
        .filter(|c| c.is_ascii_digit())
        .take(12)
        .collect();
    format!("toonstudio-portfolio-{kind}-{stamp}.zip")
}

fn parse_assignment_ids(val: Option<&Value>) -> Result<Option<Vec<String>>, ApiError> {
    let Some(v) = val else {
        return Ok(None);
    };
    if v.is_null() {
        return Ok(None);
    }
    let Some(arr) = v.as_array() else {
        return Err(ApiError::bad_request("과제 선택이 올바르지 않아요."));
    };
    if arr.is_empty() || arr.len() > PORTFOLIO_EXPORT_MAX_ASSIGNMENTS {
        return Err(ApiError::bad_request("과제 선택이 올바르지 않아요."));
    }
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(s) = item
            .as_str()
            .filter(|s| !s.is_empty() && utf16_len(s) <= 120)
        else {
            return Err(ApiError::bad_request("과제 선택이 올바르지 않아요."));
        };
        if seen.insert(s.to_string()) {
            out.push(s.to_string());
        }
    }
    Ok(Some(out))
}

fn parse_week_bound(val: Option<&Value>) -> Result<Option<u8>, ApiError> {
    match val {
        None | Some(Value::Null) => Ok(None),
        Some(v) => strict_js_int(v)
            .filter(|&w| (1..=24).contains(&w))
            .map(|w| Some(w as u8))
            .ok_or_else(|| ApiError::bad_request("주차는 1–24주 사이여야 해요.")),
    }
}

fn check_visible_export<'a>(
    data: &'a EducationLedger,
    actor_id: &str,
    export_id: &str,
) -> Result<&'a PortfolioExportRecord, ApiError> {
    let job = data
        .portfolio_exports
        .get(export_id)
        .ok_or_else(|| ApiError::not_found("내보내기를 찾을 수 없어요."))?;
    let class_row = data.require_class(&job.class_id)?;
    let (institution, member) = data.require_class_access(actor_id, class_row)?;
    let is_teacher =
        institution.owner_id == actor_id || member.is_some_and(|m| m.role == "instructor");
    if is_teacher
        || job.requested_by == actor_id
        || (job.kind == "personal" && job.student_id.as_deref() == Some(actor_id))
    {
        return Ok(job);
    }
    Err(ApiError::forbidden("이 내보내기는 볼 수 없어요."))
}

pub(super) fn request_export(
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
        let (institution, member) = data.require_class_access(&actor_id, &class_row)?;
        let institution_name = institution.name.clone();
        let is_teacher =
            institution.owner_id == actor_id || member.is_some_and(|m| m.role == "instructor");
        let Some(map) = body.as_object() else {
            return Err(ApiError::bad_request("내보내기 요청이 올바르지 않아요."));
        };
        let Some(kind) = map
            .get("kind")
            .and_then(Value::as_str)
            .filter(|k| matches!(*k, "personal" | "class"))
        else {
            return Err(ApiError::bad_request(
                "내보내기 종류는 personal 또는 class여야 해요.",
            ));
        };
        let student_id = if kind == "personal" {
            let sid = match map.get("studentId") {
                None => actor_id.clone(),
                Some(Value::String(s)) => s.clone(),
                Some(_) => {
                    return Err(ApiError::bad_request("학습자 식별자가 올바르지 않아요."));
                }
            };
            if sid != actor_id && !is_teacher {
                return Err(ApiError::forbidden(
                    "다른 학습자의 포트폴리오는 내보낼 수 없어요.",
                ));
            }
            let target = data.find_active_class_member(&class_row.id, &sid);
            if target.is_none_or(|m| m.role != "student") {
                return Err(ApiError::bad_request("해당 학습자가 이 반에 없어요."));
            }
            Some(sid)
        } else {
            if map.contains_key("studentId") {
                return Err(ApiError::bad_request(
                    "반 전체 내보내기에는 학습자를 지정하지 않아요.",
                ));
            }
            if !is_teacher {
                return Err(ApiError::forbidden(
                    "반 전체 내보내기는 강사 또는 기관 관리자만 할 수 있어요.",
                ));
            }
            None
        };
        let assignment_ids = parse_assignment_ids(map.get("assignmentIds"))?;
        let from_week = parse_week_bound(map.get("fromWeek"))?;
        let to_week = parse_week_bound(map.get("toWeek"))?;
        if let (Some(f), Some(t)) = (from_week, to_week) {
            if f > t {
                return Err(ApiError::bad_request("시작 주차가 끝 주차보다 늦어요."));
            }
        }
        let all_assignments = data.list_assignments_sorted(&class_row.id);
        if let Some(ref ids) = assignment_ids {
            let known: HashSet<&str> = all_assignments.iter().map(|a| a.id.as_str()).collect();
            if ids.iter().any(|id| !known.contains(id.as_str())) {
                return Err(ApiError::bad_request("반에 없는 과제가 포함돼 있어요."));
            }
        }
        let selected: Vec<AssignmentRecord> = all_assignments
            .into_iter()
            .filter(|a| {
                assignment_ids
                    .as_ref()
                    .is_none_or(|ids| ids.iter().any(|id| id == &a.id))
            })
            .filter(|a| from_week.is_none_or(|f| a.week >= f))
            .filter(|a| to_week.is_none_or(|t| a.week <= t))
            .collect();

        let expires_at_ms = now_ms.saturating_add(PORTFOLIO_EXPORT_TTL_MS);
        let generated_at = format_iso8601_utc(now_ms);
        let expires_at_iso = format_iso8601_utc(expires_at_ms);
        let entries = if kind == "personal" {
            let sid = student_id.as_deref().unwrap_or(&actor_id);
            build_personal_entries(
                data,
                &class_row,
                &institution_name,
                sid,
                &selected,
                &generated_at,
                &expires_at_iso,
            )
        } else {
            build_class_entries(
                data,
                &class_row,
                &institution_name,
                &selected,
                &generated_at,
                &expires_at_iso,
            )
        };
        let id = random_uuid_v4();
        let record = match build_education_portfolio_zip(&entries) {
            Ok(zip) => PortfolioExportRecord {
                id: id.clone(),
                class_id: class_row.id,
                student_id,
                requested_by: actor_id,
                kind: kind.to_string(),
                assignment_ids,
                from_week,
                to_week,
                status: "ready".to_string(),
                file_sha256: Some(zip.sha256),
                file_size_bytes: Some(zip.bytes.len()),
                file_bytes_b64: Some(base64url_encode(&zip.bytes)),
                error: String::new(),
                expires_at_ms: Some(expires_at_ms),
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
            },
            Err(_) => PortfolioExportRecord {
                id: id.clone(),
                class_id: class_row.id,
                student_id,
                requested_by: actor_id,
                kind: kind.to_string(),
                assignment_ids,
                from_week,
                to_week,
                status: "failed".to_string(),
                file_sha256: None,
                file_size_bytes: None,
                file_bytes_b64: None,
                error: "포트폴리오를 만드는 데 실패했어요. 다시 요청해 주세요.".to_string(),
                expires_at_ms: None,
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
            },
        };
        let view = portfolio_export_view(&record);
        data.portfolio_exports.insert(id, record);
        Ok(json!({ "export": view }))
    })?;
    Ok(HttpResponse::json(202, &payload))
}

pub(super) fn list_exports(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    class_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let now_ms = unix_timestamp_ms();
    let needs_expire = with_ledger(state, ledger, true, |data| {
        let class_row = data.require_class(class_id)?;
        let (institution, member) = data.require_class_access(actor_id, class_row)?;
        let is_teacher =
            institution.owner_id == actor_id || member.is_some_and(|m| m.role == "instructor");
        Ok(data.portfolio_exports.values().any(|row| {
            row.class_id == class_row.id
                && (is_teacher
                    || row.requested_by == actor_id
                    || (row.kind == "personal" && row.student_id.as_deref() == Some(actor_id)))
                && row.status == "ready"
                && row.expires_at_ms.is_some_and(|exp| exp <= now_ms)
        }))
    })?;
    let payload = run_ledger(state, ledger, !needs_expire, |data| {
        let class_row = data.require_class(class_id)?.clone();
        let (institution, member) = data.require_class_access(actor_id, &class_row)?;
        let is_teacher =
            institution.owner_id == actor_id || member.is_some_and(|m| m.role == "instructor");
        if needs_expire {
            for row in data.portfolio_exports.values_mut() {
                if row.class_id == class_row.id
                    && row.status == "ready"
                    && row.expires_at_ms.is_some_and(|exp| exp <= now_ms)
                {
                    row.status = "expired".to_string();
                    row.updated_at_ms = now_ms;
                }
            }
        }
        let mut rows: Vec<&PortfolioExportRecord> = data
            .portfolio_exports
            .values()
            .filter(|row| {
                row.class_id == class_row.id
                    && (is_teacher
                        || row.requested_by == actor_id
                        || (row.kind == "personal"
                            && row.student_id.as_deref() == Some(actor_id)))
            })
            .collect();
        rows.sort_by_key(|a| std::cmp::Reverse(a.created_at_ms));
        let items: Vec<Value> = rows.into_iter().map(portfolio_export_view).collect();
        Ok(json!({ "items": items }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

pub(super) fn get_export(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    export_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let now_ms = unix_timestamp_ms();
    let needs_expire = with_ledger(state, ledger, true, |data| {
        let job = check_visible_export(data, actor_id, export_id)?;
        Ok(job.status == "ready" && job.expires_at_ms.is_some_and(|exp| exp <= now_ms))
    })?;
    let payload = run_ledger(state, ledger, !needs_expire, |data| {
        let _ = check_visible_export(data, actor_id, export_id)?;
        if needs_expire {
            if let Some(job) = data.portfolio_exports.get_mut(export_id) {
                if job.status == "ready" && job.expires_at_ms.is_some_and(|exp| exp <= now_ms) {
                    job.status = "expired".to_string();
                    job.updated_at_ms = now_ms;
                }
            }
        }
        let job = data
            .portfolio_exports
            .get(export_id)
            .ok_or_else(|| ApiError::not_found("내보내기를 찾을 수 없어요."))?;
        Ok(json!({ "export": portfolio_export_view(job) }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

enum DownloadOutcome {
    Ready { file_name: String, bytes: Vec<u8> },
    Expired,
    Pending,
    Failed(String),
    MissingBytes,
}

pub(super) fn download_export(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    export_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let now_ms = unix_timestamp_ms();
    let needs_expire = with_ledger(state, ledger, true, |data| {
        let job = check_visible_export(data, actor_id, export_id)?;
        Ok(job.status == "ready" && job.expires_at_ms.is_some_and(|exp| exp <= now_ms))
    })?;
    // 만료 전이가 발생하면 Ok로 커밋한 뒤 410 Gone을 반환해 Journal 롤백을 방지한다.
    let outcome = with_ledger(state, ledger, !needs_expire, |data| {
        let _ = check_visible_export(data, actor_id, export_id)?;
        if needs_expire {
            if let Some(job) = data.portfolio_exports.get_mut(export_id) {
                if job.status == "ready" && job.expires_at_ms.is_some_and(|exp| exp <= now_ms) {
                    job.status = "expired".to_string();
                    job.updated_at_ms = now_ms;
                }
            }
        }
        let job = data
            .portfolio_exports
            .get(export_id)
            .ok_or_else(|| ApiError::not_found("내보내기를 찾을 수 없어요."))?;
        Ok(match job.status.as_str() {
            "pending" => DownloadOutcome::Pending,
            "failed" => DownloadOutcome::Failed(job.error.clone()),
            "expired" => DownloadOutcome::Expired,
            "ready" => {
                let decoded = job
                    .file_bytes_b64
                    .as_deref()
                    .and_then(base64url_decode)
                    .filter(|_| job.file_sha256.is_some());
                match decoded {
                    Some(bytes) => DownloadOutcome::Ready {
                        file_name: zip_file_name(&job.kind, job.created_at_ms),
                        bytes,
                    },
                    None => DownloadOutcome::MissingBytes,
                }
            }
            _ => DownloadOutcome::MissingBytes,
        })
    })?;
    match outcome {
        DownloadOutcome::Ready { file_name, bytes } => {
            let mut res = HttpResponse::text(200, "application/zip", bytes);
            res.set_header(
                "Content-Disposition",
                &format!("attachment; filename=\"{file_name}\""),
            );
            res.set_header("Cache-Control", "private, no-store, max-age=0");
            Ok(res)
        }
        DownloadOutcome::Expired => Err(gone(
            "다운로드 기한(24시간)이 지났어요. 다시 내보내기를 요청해 주세요.",
        )),
        DownloadOutcome::Pending => Err(conflict("포트폴리오를 아직 만드는 중이에요.")),
        DownloadOutcome::Failed(err) => Err(conflict(if err.is_empty() {
            "포트폴리오를 만드는 데 실패했어요."
        } else {
            &err
        })),
        DownloadOutcome::MissingBytes => Err(conflict("내보내기 파일을 찾을 수 없어요.")),
    }
}
