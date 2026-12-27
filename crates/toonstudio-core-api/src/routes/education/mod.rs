#![forbid(unsafe_code)]
//! 교육 도메인(`/api/education/*`, `/api/admin/education/*` — LTI 1.3 포함 51개 엔드포인트) 통합 라우터.

mod assignments_grading;
mod canvas_client;
mod canvas_integration;
mod conversations;
mod institutions_classes;
mod lesson_plans_licenses;
mod lti_ags_client;
mod lti_handlers;
mod lti_launch_and_ags;
mod lti_launch_flow;
mod lti_state_and_policy;
mod lti_types;
mod model;
mod policy;
mod portfolio_archive;
mod portfolio_zip;
pub(crate) mod rsa_bigint;
pub(crate) mod rsa_rs256;
mod views;

#[cfg(test)]
mod lti_security_tests;
#[cfg(test)]
mod lti_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_integrations;

use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::domain_store::Ledger;
use super::CoreState;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

pub(crate) use model::EducationLedger;

const CACHE_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";

/// LTI 1.3 경로 여부를 판별한다(후행 `/` 제거 기준).
pub(crate) fn is_education_lti_path(lower_path: &str) -> bool {
    let trimmed = lower_path.trim_end_matches('/');
    if trimmed == "/api/education/lti"
        || trimmed.starts_with("/api/education/lti/")
        || trimmed == "/api/education/lti-platforms"
        || trimmed.starts_with("/api/education/lti-platforms/")
    {
        return true;
    }
    if let Some(rest) = trimmed.strip_prefix("/api/education/institutions/") {
        if let Some(inst_id) = rest.strip_suffix("/lti-platforms") {
            return !inst_id.is_empty() && !inst_id.contains('/');
        }
    }
    if let Some(rest) = trimmed.strip_prefix("/api/education/submissions/") {
        if let Some(sub_id) = rest.strip_suffix("/lti-score") {
            return !sub_id.is_empty() && !sub_id.contains('/');
        }
    }
    false
}

/// 교육 도메인(LTI 1.3 포함)·관리자 이용권 장부 경로 여부를 판별한다.
pub(crate) fn matches_path(lower_path: &str) -> bool {
    let trimmed = lower_path.trim_end_matches('/');
    trimmed == "/api/education"
        || trimmed.starts_with("/api/education/")
        || trimmed == "/api/admin/education"
        || trimmed.starts_with("/api/admin/education/")
}

/// 51개 교육 도메인(LTI 1.3 포함) 라우트 진입점.
pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    let (lower, orig) = route_segments(req);
    let m = &req.method;

    match (m, lower.as_slice()) {
        // 1. 기관·반·초대·구성원 (13 routes)
        (HttpMethod::Post, ["api", "education", "institutions"]) => {
            institutions_classes::create_institution(state, ledger, req, ctx).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "education", "institutions"]) => {
            institutions_classes::list_my_institutions(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "education", "institutions", _, "classes"]) => {
            institutions_classes::create_class(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "institutions", _, "classes"],
        ) => institutions_classes::list_classes(state, ledger, ctx, orig[3]).map(Some),
        (HttpMethod::Get | HttpMethod::Head, ["api", "education", "classes", "me"]) => {
            institutions_classes::list_my_classes(state, ledger, ctx).map(Some)
        }
        (HttpMethod::Post, ["api", "education", "classes", _, "invites"]) => {
            institutions_classes::create_invite(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (HttpMethod::Post, ["api", "education", "classes", _, "invites", "students"]) => {
            institutions_classes::create_student_invites(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (HttpMethod::Post, ["api", "education", "classes", _, "invites", _, "revoke"]) => {
            institutions_classes::revoke_invite(state, ledger, ctx, orig[3], orig[5]).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "education", "classes", _, "invites"]) => {
            institutions_classes::list_invites(state, ledger, ctx, orig[3]).map(Some)
        }
        (HttpMethod::Post, ["api", "education", "classes", "join"]) => {
            institutions_classes::join_class_with_invite(state, ledger, req, ctx).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "institutions", _, "enrollment"],
        ) => institutions_classes::enrollment(state, ledger, ctx, orig[3]).map(Some),
        (HttpMethod::Post, ["api", "education", "classes", _, "members", _, "remove"]) => {
            institutions_classes::remove_student(state, ledger, req, ctx, orig[3], orig[5])
                .map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "education", "classes", _, "members"]) => {
            institutions_classes::list_class_members(state, ledger, ctx, orig[3]).map(Some)
        }

        // 2. 과제·제출·채점·통과 (6 routes)
        (HttpMethod::Post, ["api", "education", "classes", _, "assignments"]) => {
            assignments_grading::create_assignment(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "education", "classes", _, "assignments"]) => {
            assignments_grading::list_assignments(state, ledger, ctx, orig[3]).map(Some)
        }
        (HttpMethod::Post, ["api", "education", "assignments", _, "submissions"]) => {
            assignments_grading::submit_assignment(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "assignments", _, "submissions"],
        ) => assignments_grading::list_submissions(state, ledger, ctx, orig[3]).map(Some),
        (HttpMethod::Post, ["api", "education", "submissions", _, "grades"]) => {
            assignments_grading::grade_submission(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (HttpMethod::Post, ["api", "education", "submissions", _, "pass"]) => {
            assignments_grading::mark_submission_passed(state, ledger, ctx, orig[3]).map(Some)
        }

        // 3. Canvas 연동·루브릭 매핑·피드백 전송 (8 routes)
        (HttpMethod::Post, ["api", "education", "institutions", _, "canvas-connection"]) => {
            canvas_integration::connect_canvas(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "institutions", _, "canvas-connection"],
        ) => canvas_integration::get_canvas_connection(state, ledger, ctx, orig[3]).map(Some),
        (
            HttpMethod::Post,
            ["api", "education", "institutions", _, "canvas-connection", "disable"],
        ) => canvas_integration::disable_canvas_connection(state, ledger, ctx, orig[3]).map(Some),
        (HttpMethod::Post, ["api", "education", "institutions", _, "canvas-rubric-mappings"]) => {
            canvas_integration::set_canvas_rubric_mappings(state, ledger, req, ctx, orig[3])
                .map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "institutions", _, "canvas-rubric-mappings"],
        ) => canvas_integration::list_canvas_rubric_mappings(state, ledger, req, ctx, orig[3])
            .map(Some),
        (
            HttpMethod::Delete,
            ["api", "education", "institutions", _, "canvas-rubric-mappings", _],
        ) => canvas_integration::delete_canvas_rubric_mapping(
            state, ledger, ctx, orig[3], orig[5],
        )
        .map(Some),
        (HttpMethod::Post, ["api", "education", "submissions", _, "canvas-feedback"]) => {
            canvas_integration::send_canvas_feedback(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "submissions", _, "canvas-feedback"],
        ) => canvas_integration::list_canvas_deliveries(state, ledger, ctx, orig[3]).map(Some),

        // 4. 수업 계획·이용권 장부 (6 routes)
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "classes", _, "lesson-plan"],
        ) => lesson_plans_licenses::get_lesson_plan(state, ledger, ctx, orig[3]).map(Some),
        (HttpMethod::Put, ["api", "education", "classes", _, "lesson-plan"]) => {
            lesson_plans_licenses::save_lesson_plan(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (HttpMethod::Post, ["api", "education", "institutions", _, "licenses"]) => {
            lesson_plans_licenses::record_license(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "institutions", _, "licenses"],
        ) => lesson_plans_licenses::list_licenses(state, ledger, ctx, orig[3]).map(Some),
        (HttpMethod::Post, ["api", "education", "institutions", _, "licenses", _, "void"]) => {
            lesson_plans_licenses::void_license(state, ledger, ctx, orig[3], orig[5]).map(Some)
        }
        (HttpMethod::Get | HttpMethod::Head, ["api", "admin", "education", "licenses"]) => {
            lesson_plans_licenses::list_admin_licenses(state, ledger, req, ctx).map(Some)
        }

        // 5. 포트폴리오 내보내기 및 저장형 ZIP (4 routes)
        (HttpMethod::Post, ["api", "education", "classes", _, "portfolio-exports"]) => {
            portfolio_zip::request_export(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "classes", _, "portfolio-exports"],
        ) => portfolio_zip::list_exports(state, ledger, ctx, orig[3]).map(Some),
        (HttpMethod::Get | HttpMethod::Head, ["api", "education", "portfolio-exports", _]) => {
            portfolio_zip::get_export(state, ledger, ctx, orig[3]).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "portfolio-exports", _, "download"],
        ) => portfolio_zip::download_export(state, ledger, ctx, orig[3]).map(Some),

        // 6. 교실 선택 대화 공유 (5 routes)
        (HttpMethod::Post, ["api", "education", "classes", _, "conversations"]) => {
            conversations::create_conversation(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "classes", _, "conversations"],
        ) => conversations::list_conversations(state, ledger, req, ctx, orig[3]).map(Some),
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "classes", _, "conversations", _],
        ) => conversations::get_conversation(state, ledger, ctx, orig[3], orig[5]).map(Some),
        (HttpMethod::Post, ["api", "education", "classes", _, "conversations", _, "review"]) => {
            conversations::review_conversation(state, ledger, req, ctx, orig[3], orig[5]).map(Some)
        }
        (HttpMethod::Post, ["api", "education", "classes", _, "conversations", _, "revoke"]) => {
            conversations::revoke_conversation(state, ledger, req, ctx, orig[3], orig[5]).map(Some)
        }

        // 7. LTI 1.3 Tool Provider (9 routes)
        (HttpMethod::Get | HttpMethod::Head, ["api", "education", "lti", "jwks"]) => {
            lti_handlers::get_tool_jwks().map(Some)
        }
        (HttpMethod::Post, ["api", "education", "institutions", _, "lti-platforms"]) => {
            lti_handlers::register_platform(state, ledger, req, ctx, orig[3]).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "institutions", _, "lti-platforms"],
        ) => lti_handlers::list_platforms(state, ledger, ctx, orig[3]).map(Some),
        (HttpMethod::Delete, ["api", "education", "lti-platforms", _]) => {
            lti_handlers::delete_platform(state, ledger, ctx, orig[3]).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "lti", "platforms", _, "login"],
        ) => lti_handlers::start_login(state, ledger, req, orig[4]).map(Some),
        (HttpMethod::Post, ["api", "education", "lti", "launch"]) => {
            lti_handlers::launch(state, ledger, req).map(Some)
        }
        (
            HttpMethod::Get | HttpMethod::Head,
            ["api", "education", "lti", "launches", _, "deep-linking"],
        ) => lti_handlers::get_deep_linking_launch(state, ledger, ctx, orig[4]).map(Some),
        (
            HttpMethod::Post,
            ["api", "education", "lti", "launches", _, "deep-linking", "response"],
        ) => lti_handlers::create_deep_linking_response(state, ledger, req, ctx, orig[4])
            .map(Some),
        (HttpMethod::Post, ["api", "education", "submissions", _, "lti-score"]) => {
            lti_handlers::post_submission_score(state, ledger, ctx, orig[3]).map(Some)
        }

        _ => Ok(None),
    }
}

pub(super) fn route_segments(req: &HttpRequest) -> (Vec<&str>, Vec<&str>) {
    let lower: Vec<&str> = req
        .normalized_lower_path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let orig: Vec<&str> = req
        .path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    (lower, orig)
}

pub(super) fn require_user_id(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))
}

pub(super) fn parse_json_value(req: &HttpRequest) -> Result<Value, ApiError> {
    if req.body.is_empty() {
        return Ok(Value::Object(Map::new()));
    }
    serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))
}

pub(super) fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

pub(super) fn conflict(message: &str) -> ApiError {
    ApiError::new(
        409,
        json!({
            "statusCode": 409,
            "error": "Conflict",
            "message": message,
        }),
    )
}

pub(super) fn gone(message: &str) -> ApiError {
    ApiError::new(
        410,
        json!({
            "statusCode": 410,
            "error": "Gone",
            "message": message,
        }),
    )
}

pub(super) fn service_unavailable(message: &str) -> ApiError {
    ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "message": message,
        }),
    )
}

pub(super) fn unavailable() -> ApiError {
    database_unavailable_503(EducationLedger::NAME)
}

pub(super) fn with_ledger<R>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    read: bool,
    op: impl FnOnce(&mut EducationLedger) -> Result<R, ApiError>,
) -> Result<R, ApiError> {
    state.journal.run(state, ledger, read, || {
        let mut data = ledger.lock().map_err(|_| unavailable())?;
        op(&mut data)
    })
}
