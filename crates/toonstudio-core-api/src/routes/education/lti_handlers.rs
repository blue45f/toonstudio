#![forbid(unsafe_code)]
//! 교육 LTI 1.3 Tool Provider 9개 HTTP 엔드포인트 핸들러.
//!
//! 외부 HTTP 호출(플랫폼 JWKS 조회, AGS 토큰·lineitem·점수 전송) 중에는
//! 절대 `Mutex<EducationLedger>`나 `Journal::run` 락을 보유하지 않는다.

use std::sync::Mutex;

use serde_json::{json, Value};
use url::Url;

use crate::aes_gcm::{encrypt_session_cookie_token, sign_session_jwt, SESSION_TOKEN_TTL_MS};
use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{session_cookie_name, ApiError, RequestContext};

use super::lti_ags_client::{
    build_deep_linking_response_payload, get_ags_lineitem_score_maximum, post_ags_score,
    request_ags_access_token, AGS_SCORE_SCOPE,
};
use super::lti_launch_and_ags::{
    build_lti_login_url, build_lti_tool_jwks, load_lti_tool_key_with_env, sign_lti_tool_jwt,
};
use super::lti_launch_flow::{complete_launch_core, map_launch_err, parse_launch_body};
use super::lti_state_and_policy::{
    compute_ags_score_given, is_valid_lti_platform_id, issue_lti_state, json_clean_number,
    lti_tool_base_url_with_env, resolve_lti_state_secret_with_env,
    validate_deep_link_content_items, validate_lti_platform_input, web_app_base_url_with_env,
};
use super::lti_types::{lti_account_provider, LtiPlatformRecord};
use super::model::{ClassRecord, EducationLedger};
use super::{conflict, parse_json_value, private_no_store_json, require_user_id, with_ledger};

fn platform_view(row: &LtiPlatformRecord, tool_base: Option<&str>) -> Value {
    let prefix = tool_base.unwrap_or("");
    json!({
        "id": row.id,
        "institutionId": row.institution_id,
        "name": row.name,
        "issuer": row.issuer,
        "clientId": row.client_id,
        "deploymentId": row.deployment_id,
        "status": row.status,
        "createdBy": row.created_by,
        "createdAt": format_iso8601_utc(row.created_at_ms),
        "updatedAt": format_iso8601_utc(row.updated_at_ms),
        "toolBaseUrl": tool_base,
        "loginUrl": format!("{prefix}/api/education/lti/platforms/{}/login", row.id),
        "launchUrl": format!("{prefix}/api/education/lti/launch"),
        "jwksUrl": format!("{prefix}/api/education/lti/jwks"),
        "redirectUri": format!("{prefix}/api/education/lti/launch"),
    })
}

fn is_staff_actor(state: &CoreState, ctx: &RequestContext) -> Result<bool, ApiError> {
    if !state.storage.is_ready() {
        return Ok(false);
    }
    match state.domain_actor(ctx) {
        Ok(Some(actor)) => Ok(actor.staff()),
        Ok(None) => Ok(false),
        Err(err) if err.status >= 500 => Err(err),
        Err(_) => Ok(false),
    }
}

fn require_owner_or_admin(
    state: &CoreState,
    ctx: &RequestContext,
    actor_id: &str,
    owner_id: &str,
    forbidden_msg: &str,
) -> Result<(), ApiError> {
    if owner_id == actor_id {
        return Ok(());
    }
    if is_staff_actor(state, ctx)? {
        return Ok(());
    }
    Err(ApiError::forbidden(forbidden_msg))
}

/// 1. `GET /api/education/lti/jwks`
pub(super) fn get_tool_jwks() -> Result<HttpResponse, ApiError> {
    let get_env = |k: &str| std::env::var(k).ok();
    get_tool_jwks_with_env(&get_env)
}

pub(super) fn get_tool_jwks_with_env<F: Fn(&str) -> Option<String>>(
    get_env: &F,
) -> Result<HttpResponse, ApiError> {
    match load_lti_tool_key_with_env(get_env) {
        Ok(Some(tool_key)) => {
            let mut res = HttpResponse::json(200, &build_lti_tool_jwks(&tool_key));
            res.set_header("Cache-Control", "public, max-age=3600");
            Ok(res)
        }
        Ok(None) => {
            let mut res = HttpResponse::json(
                503,
                &json!({
                    "statusCode": 503,
                    "error": "Service Unavailable",
                    "message": "LTI 도구 키가 설정되지 않았어요.",
                }),
            );
            res.set_header("Cache-Control", "no-store");
            Ok(res)
        }
        Err(err) => {
            let mut res = HttpResponse::json(
                503,
                &json!({
                    "statusCode": 503,
                    "error": "Service Unavailable",
                    "message": err.message,
                }),
            );
            res.set_header("Cache-Control", "no-store");
            Ok(res)
        }
    }
}

/// 2. `POST /api/education/institutions/:institutionId/lti-platforms`
pub(super) fn register_platform(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let get_env = |k: &str| std::env::var(k).ok();
    register_platform_with_env(state, ledger, req, ctx, institution_id, &get_env)
}

pub(super) fn register_platform_with_env<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    institution_id: &str,
    get_env: &F,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?.to_string();
    let owner_id = with_ledger(state, ledger, true, |data| {
        Ok(data.require_institution(institution_id)?.owner_id.clone())
    })?;
    require_owner_or_admin(state, ctx, &actor_id, &owner_id, "기관 관리자만 할 수 있어요.")?;
    let body = parse_json_value(req)?;
    let input = validate_lti_platform_input(&body)
        .ok_or_else(|| ApiError::bad_request("LMS 플랫폼 정보가 올바르지 않아요."))?;
    let tool_base = lti_tool_base_url_with_env(get_env);
    let now_ms = unix_timestamp_ms();
    let payload = run_ledger(state, ledger, false, |data| {
        let inst = data.require_institution(institution_id)?;
        let inst_id = inst.id.clone();
        if data
            .find_lti_platform_by_identity(&input.issuer, &input.client_id, &input.deployment_id)
            .is_some()
        {
            return Err(conflict("이미 등록된 LMS 플랫폼이에요."));
        }
        let id = random_uuid_v4();
        let row = LtiPlatformRecord {
            id: id.clone(),
            institution_id: inst_id,
            name: input.name,
            issuer: input.issuer,
            client_id: input.client_id,
            auth_login_url: input.auth_login_url,
            auth_token_url: input.auth_token_url,
            key_set_url: input.key_set_url,
            deployment_id: input.deployment_id,
            status: "active".to_string(),
            created_by: actor_id,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        let view = platform_view(&row, tool_base.as_deref());
        data.lti_platforms.insert(id, row);
        Ok(json!({ "platform": view }))
    })?;
    Ok(HttpResponse::json(201, &payload))
}

/// 3. `GET /api/education/institutions/:institutionId/lti-platforms`
pub(super) fn list_platforms(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    institution_id: &str,
) -> Result<HttpResponse, ApiError> {
    let get_env = |k: &str| std::env::var(k).ok();
    list_platforms_with_env(state, ledger, ctx, institution_id, &get_env)
}

pub(super) fn list_platforms_with_env<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    institution_id: &str,
    get_env: &F,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let owner_id = with_ledger(state, ledger, true, |data| {
        Ok(data.require_institution(institution_id)?.owner_id.clone())
    })?;
    require_owner_or_admin(state, ctx, actor_id, &owner_id, "기관 관리자만 할 수 있어요.")?;
    let tool_base = lti_tool_base_url_with_env(get_env);
    let payload = run_ledger(state, ledger, true, |data| {
        let inst_id = data.require_institution(institution_id)?.id.as_str();
        let mut rows: Vec<&LtiPlatformRecord> = data
            .lti_platforms
            .values()
            .filter(|r| r.institution_id == inst_id)
            .collect();
        rows.sort_by_key(|r| std::cmp::Reverse(r.created_at_ms));
        let platforms: Vec<Value> = rows
            .into_iter()
            .map(|r| platform_view(r, tool_base.as_deref()))
            .collect();
        Ok(json!({ "platforms": platforms }))
    })?;
    Ok(private_no_store_json(200, &payload))
}

/// 4. `DELETE /api/education/lti-platforms/:platformId`
pub(super) fn delete_platform(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    platform_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let owner_id = with_ledger(state, ledger, true, |data| {
        let platform = data.require_lti_platform(platform_id)?;
        let inst = data.require_institution(&platform.institution_id)?;
        Ok(inst.owner_id.clone())
    })?;
    require_owner_or_admin(state, ctx, actor_id, &owner_id, "기관 관리자만 할 수 있어요.")?;
    let payload = run_ledger(state, ledger, false, |data| {
        if !data.delete_lti_platform_cascade(platform_id) {
            return Err(ApiError::not_found("LMS 플랫폼을 찾을 수 없어요."));
        }
        Ok(crate::http_types::json_deleted(true))
    })?;
    Ok(HttpResponse::json(200, &payload))
}

/// 5. `GET /api/education/lti/platforms/:platformId/login`
pub(super) fn start_login(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    platform_id: &str,
) -> Result<HttpResponse, ApiError> {
    let get_env = |k: &str| std::env::var(k).ok();
    start_login_with_env(state, ledger, req, platform_id, &get_env, unix_timestamp_ms())
}

pub(super) fn start_login_with_env<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    platform_id: &str,
    get_env: &F,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let web = web_app_base_url_with_env(&state.config, get_env);
    let fail = || Ok(HttpResponse::redirect(&format!("{web}/learn/classroom?lti=failed")));
    if !is_valid_lti_platform_id(platform_id) {
        return fail();
    }
    let login_hint = req.query_first("login_hint").filter(|s| !s.is_empty());
    let Ok(platform) = with_ledger(state, ledger, true, |data| {
        Ok(data.require_lti_platform(platform_id)?.clone())
    }) else {
        return fail();
    };
    if platform.status != "active" {
        return fail();
    }
    let Some(base) = lti_tool_base_url_with_env(get_env) else {
        return fail();
    };
    let Ok(secret) = resolve_lti_state_secret_with_env(&state.config, get_env) else {
        return fail();
    };
    let issued = issue_lti_state(&platform.id, &secret, now_ms);
    let redirect_uri = format!("{base}/api/education/lti/launch");
    let Ok(authorize_url) = build_lti_login_url(
        &platform.auth_login_url,
        &platform.client_id,
        &redirect_uri,
        &issued.state,
        &issued.nonce,
        login_hint,
    ) else {
        return fail();
    };
    Ok(HttpResponse::redirect(&authorize_url))
}

/// 6. `POST /api/education/lti/launch`
pub(super) fn launch(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
) -> Result<HttpResponse, ApiError> {
    let get_env = |k: &str| std::env::var(k).ok();
    launch_with_env(state, ledger, req, &get_env, unix_timestamp_ms())
}

pub(super) fn launch_with_env<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    get_env: &F,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let web = web_app_base_url_with_env(&state.config, get_env);
    let fail = || Ok(HttpResponse::redirect(&format!("{web}/learn/classroom?lti=failed")));
    let Some((id_token, raw_state)) = parse_launch_body(req) else {
        return fail();
    };
    let Ok(result) = complete_launch_core(state, ledger, &id_token, &raw_state, get_env, now_ms)
    else {
        return fail();
    };
    let jwt = sign_session_jwt(
        &result.user_id,
        result.session_version,
        &state.config.auth_session_secret,
        now_ms,
    );
    let wrapped = encrypt_session_cookie_token(&jwt, &state.config.auth_session_secret).ok_or_else(|| {
        let mut err = ApiError::new(503, json!({ "error": "세션 쿠키를 보호하지 못했어요. 잠시 후 다시 시도해 주세요." }));
        err.headers.push(("Cache-Control".into(), "private, no-store, max-age=0".into()));
        err
    })?;
    let mut res = HttpResponse::redirect(&result.redirect_url);
    res.set_cookie(
        session_cookie_name(&state.config),
        &wrapped,
        SESSION_TOKEN_TTL_MS / 1_000,
        state.config.is_production(),
    );
    Ok(res)
}

/// 7. `GET /api/education/lti/launches/:launchId/deep-linking`
pub(super) fn get_deep_linking_launch(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    launch_id: &str,
) -> Result<HttpResponse, ApiError> {
    let get_env = |k: &str| std::env::var(k).ok();
    get_deep_linking_launch_with_env(state, ledger, ctx, launch_id, &get_env)
}

pub(super) fn get_deep_linking_launch_with_env<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    launch_id: &str,
    get_env: &F,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let (launch, platform, inst_id, owner_id, classes) = with_ledger(state, ledger, true, |data| {
        let launch = data.require_lti_launch(launch_id)?.clone();
        if launch.message_type != "deep-linking" {
            return Err(ApiError::bad_request("딥 링킹 런치가 아니에요."));
        }
        let platform = data.require_lti_platform(&launch.platform_id)?.clone();
        let inst = data.require_institution(&platform.institution_id)?;
        let inst_id = inst.id.clone();
        let owner_id = inst.owner_id.clone();
        let mut class_rows: Vec<&ClassRecord> = data
            .classes
            .values()
            .filter(|c| c.institution_id == inst_id)
            .collect();
        class_rows.sort_by_key(|c| c.created_at_ms);
        let classes: Vec<Value> = class_rows
            .into_iter()
            .map(|c| json!({ "id": c.id, "name": c.name }))
            .collect();
        Ok((launch, platform, inst_id, owner_id, classes))
    })?;
    if launch.user_id != actor_id {
        require_owner_or_admin(
            state,
            ctx,
            actor_id,
            &owner_id,
            "딥 링킹을 시작한 강사만 볼 수 있어요.",
        )?;
    }
    let Some(return_url) = launch.deep_link_return_url else {
        return Err(ApiError::bad_request("딥 링킹 반환 주소가 없어요."));
    };
    let tool_base = lti_tool_base_url_with_env(get_env);
    let prefix = tool_base.as_deref().unwrap_or("");
    let payload = json!({
        "launch": {
            "id": launch.id,
            "platformId": platform.id,
            "platformName": platform.name,
            "loginUrl": format!("{prefix}/api/education/lti/platforms/{}/login", platform.id),
            "returnUrl": return_url,
            "data": launch.deep_link_data,
            "acceptTypes": ["ltiResourceLink"],
        },
        "institutionId": inst_id,
        "classes": classes,
    });
    Ok(private_no_store_json(200, &payload))
}

fn is_valid_deep_link_login_url(item_url: &str, expected: &Url) -> bool {
    let Ok(parsed) = Url::parse(item_url) else {
        return false;
    };
    parsed.scheme() == "https"
        && parsed.scheme() == expected.scheme()
        && parsed.username().is_empty()
        && parsed.password().is_none()
        && parsed.origin() == expected.origin()
        && parsed.path() == expected.path()
}

/// 8. `POST /api/education/lti/launches/:launchId/deep-linking/response`
pub(super) fn create_deep_linking_response(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    launch_id: &str,
) -> Result<HttpResponse, ApiError> {
    let get_env = |k: &str| std::env::var(k).ok();
    create_deep_linking_response_with_env(
        state,
        ledger,
        req,
        ctx,
        launch_id,
        &get_env,
        unix_timestamp_ms(),
    )
}

pub(super) fn create_deep_linking_response_with_env<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    launch_id: &str,
    get_env: &F,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
    let body = parse_json_value(req)?;
    let (launch, platform, owner_id) = with_ledger(state, ledger, true, |data| {
        let launch = data.require_lti_launch(launch_id)?.clone();
        if launch.message_type != "deep-linking" {
            return Err(ApiError::bad_request("딥 링킹 런치가 아니에요."));
        }
        let platform = data.require_lti_platform(&launch.platform_id)?.clone();
        let owner_id = data
            .require_institution(&platform.institution_id)?
            .owner_id
            .clone();
        Ok((launch, platform, owner_id))
    })?;
    if launch.user_id != actor_id {
        require_owner_or_admin(
            state,
            ctx,
            actor_id,
            &owner_id,
            "딥 링킹을 시작한 강사만 할 수 있어요.",
        )?;
    }
    let Some(return_url) = launch.deep_link_return_url else {
        return Err(ApiError::bad_request("딥 링킹 반환 주소가 없어요."));
    };
    let items =
        validate_deep_link_content_items(body.as_object().and_then(|m| m.get("contentItems")))
            .ok_or_else(|| ApiError::bad_request("딥 링킹 항목이 올바르지 않아요."))?;
    let tool_base = lti_tool_base_url_with_env(get_env);
    let login_url_prefix = format!(
        "{}/api/education/lti/platforms/{}/login",
        tool_base.as_deref().unwrap_or(""),
        platform.id,
    );
    let expected_login_url = Url::parse(&login_url_prefix)
        .ok()
        .filter(|u| u.scheme() == "https")
        .ok_or_else(|| {
            ApiError::bad_request("딥 링킹 항목 주소가 ToonStudio 로그인 주소가 아니에요.")
        })?;
    if items
        .iter()
        .any(|item| !is_valid_deep_link_login_url(&item.url, &expected_login_url))
    {
        return Err(ApiError::bad_request(
            "딥 링킹 항목 주소가 ToonStudio 로그인 주소가 아니에요.",
        ));
    }
    let tool_key = load_lti_tool_key_with_env(get_env)
        .map_err(map_launch_err)?
        .ok_or_else(|| ApiError::bad_request("LTI 도구 키가 설정되지 않았어요."))?;
    let claims = build_deep_linking_response_payload(
        &platform.client_id,
        &platform.issuer,
        &platform.deployment_id,
        launch.deep_link_data.as_deref(),
        &items,
        now_ms,
    );
    let jwt = sign_lti_tool_jwt(&tool_key, claims, now_ms).map_err(map_launch_err)?;
    Ok(HttpResponse::json(
        201,
        &json!({ "returnUrl": return_url, "jwt": jwt }),
    ))
}

struct PreparedAgsScore {
    auth_token_url: String,
    client_id: String,
    lineitem_url: String,
    lti_sub: String,
    total_score: u8,
    feedback: String,
}

/// 9. `POST /api/education/submissions/:submissionId/lti-score`
pub(super) fn post_submission_score(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    submission_id: &str,
) -> Result<HttpResponse, ApiError> {
    let get_env = |k: &str| std::env::var(k).ok();
    post_submission_score_with_env(
        state,
        ledger,
        ctx,
        submission_id,
        &get_env,
        unix_timestamp_ms(),
    )
}

pub(super) fn post_submission_score_with_env<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    ledger: &Mutex<EducationLedger>,
    ctx: &RequestContext,
    submission_id: &str,
    get_env: &F,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id(ctx)?;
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
            .find_grade_by_submission(submission_id)
            .ok_or_else(|| conflict("아직 채점되지 않은 제출이에요."))?;
        let link = data
            .find_lti_resource_link_by_assignment(&assignment.id)
            .ok_or_else(|| ApiError::bad_request("LMS에 연결된 과제가 아니에요."))?;
        let platform = data.require_lti_platform(&link.platform_id)?;
        if platform.status != "active" {
            return Err(ApiError::bad_request("사용 중지된 LMS 플랫폼이에요."));
        }
        let lineitem_url = link.lineitem_url.clone().ok_or_else(|| {
            ApiError::bad_request("LMS 성적 주소가 없어요. LMS에서 과제를 다시 열어 주세요.")
        })?;
        let provider = lti_account_provider(&platform.id);
        let lti_sub = data
            .find_lti_sub_by_user_platform(&submission.student_id, &provider)
            .ok_or_else(|| ApiError::bad_request("LMS 계정으로 들어온 학생이 아니에요."))?
            .to_string();
        Ok(PreparedAgsScore {
            auth_token_url: platform.auth_token_url.clone(),
            client_id: platform.client_id.clone(),
            lineitem_url,
            lti_sub,
            total_score: grade.total_score,
            feedback: grade.feedback.clone(),
        })
    })?;

    let tool_key = load_lti_tool_key_with_env(get_env)
        .map_err(map_launch_err)?
        .ok_or_else(|| ApiError::bad_request("LTI 도구 키가 설정되지 않았어요."))?;
    let outbound = state.outbound.as_ref();
    let access_token = request_ags_access_token(
        outbound,
        &prepared.auth_token_url,
        &prepared.client_id,
        &tool_key,
        AGS_SCORE_SCOPE,
        now_ms,
    )
    .map_err(map_launch_err)?;
    let score_maximum =
        get_ags_lineitem_score_maximum(outbound, &prepared.lineitem_url, &access_token)
            .unwrap_or(25.0);
    let score_given = compute_ags_score_given(f64::from(prepared.total_score), score_maximum)
        .ok_or_else(|| ApiError::bad_request("채점 점수가 올바르지 않아요."))?;
    let comment = (!prepared.feedback.is_empty()).then_some(prepared.feedback.as_str());
    post_ags_score(
        outbound,
        &prepared.lineitem_url,
        &access_token,
        &prepared.lti_sub,
        score_given,
        score_maximum,
        comment,
        now_ms,
    )
    .map_err(map_launch_err)?;
    Ok(HttpResponse::json(
        201,
        &json!({
            "scoreGiven": json_clean_number(score_given),
            "scoreMaximum": json_clean_number(score_maximum),
            "lineitemUrl": prepared.lineitem_url,
            "postedAt": format_iso8601_utc(now_ms),
        }),
    ))
}
