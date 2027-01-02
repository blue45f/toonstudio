#![forbid(unsafe_code)]
//! 교육 LTI 1.3 Tool Provider 9개 엔드포인트 PostgreSQL 17 직접 읽기/쓰기 라우트 핸들러.
//!
//! - `GET|HEAD /api/education/lti/jwks`는 DB 무관(`state.pg_rw`가 `None`이어도 동작) 공개키 응답이다.
//! - 외부 HTTP(JWKS 조회, AGS OAuth2 토큰·lineitem·점수 전송)와 JWT 서명은 DB 트랜잭션 바깥에서 수행한다.
//! - `0148_education_lti.sql`에는 DB nonce 테이블이 없으므로 단일 프로세스 유한 캐시로 1회성 소비를 보강한다
//!   (다중 인스턴스 배포 시 공유 nonce 저장소 또는 추가형 마이그레이션 필요).

use std::collections::BTreeMap;
use std::sync::{Mutex, OnceLock};

use serde_json::json;

use crate::aes_gcm::{encrypt_session_cookie_token, sign_session_jwt, SESSION_TOKEN_TTL_MS};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::education::lti as pg_lti;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::CoreState;
use crate::security_middleware::{session_cookie_name, ApiError, RequestContext};

use super::lti_ags_client::{
    build_deep_linking_response_payload, get_ags_lineitem_score_maximum, post_ags_score,
    request_ags_access_token, AGS_SCORE_SCOPE,
};
use super::lti_handlers::get_tool_jwks_with_env;
use super::lti_launch_and_ags::{
    build_lti_login_url, load_lti_tool_key_with_env, sign_lti_tool_jwt, verify_lti_id_token,
    LtiMessageType, VerifyIdTokenOptions,
};
use super::lti_launch_flow::{map_launch_err, parse_launch_body};
use super::lti_state_and_policy::{
    compute_ags_score_given, is_valid_lti_platform_id, issue_lti_state, json_clean_number,
    lti_tool_base_url_with_env, read_lti_state, resolve_lti_state_secret_with_env,
    web_app_base_url_with_env, LtiDeepLinkContentItem, LTI_STATE_TTL_MS,
};
use super::{
    collapsed_orig_segments, kw, map_pg_rw_err, parse_json_value_no_store, pg_rw_unavailable_503,
    private_no_store_json, require_user_id_no_store, with_no_store_err, CACHE_PRIVATE_NO_STORE,
    EDUCATION_LTI_DOMAIN,
};

const MAX_LTI_USED_NONCES: usize = 10_000;

static PG17_LTI_USED_NONCES: OnceLock<Mutex<BTreeMap<String, u64>>> = OnceLock::new();

#[derive(Debug, Clone, PartialEq, Eq)]
enum LtiRoute<'a> {
    Jwks,
    RegisterPlatform(&'a str),
    ListPlatforms(&'a str),
    DeletePlatform(&'a str),
    StartLogin(&'a str),
    Launch,
    GetDeepLinkingLaunch(&'a str),
    CreateDeepLinkingResponse(&'a str),
    PostSubmissionScore(&'a str),
}

fn match_route<'a>(method: &HttpMethod, segs: &[&'a str]) -> Option<LtiRoute<'a>> {
    use HttpMethod::{Delete, Get, Head, Post};
    match (method, segs) {
        (Get | Head, [a, b, c, d])
            if kw(a, "api") && kw(b, "education") && kw(c, "lti") && kw(d, "jwks") =>
        {
            Some(LtiRoute::Jwks)
        }
        (Post, [a, b, c, inst_id, e])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "institutions")
                && kw(e, "lti-platforms") =>
        {
            Some(LtiRoute::RegisterPlatform(inst_id))
        }
        (Get | Head, [a, b, c, inst_id, e])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "institutions")
                && kw(e, "lti-platforms") =>
        {
            Some(LtiRoute::ListPlatforms(inst_id))
        }
        (Delete, [a, b, c, platform_id])
            if kw(a, "api") && kw(b, "education") && kw(c, "lti-platforms") =>
        {
            Some(LtiRoute::DeletePlatform(platform_id))
        }
        (Get | Head, [a, b, c, d, platform_id, f])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "lti")
                && kw(d, "platforms")
                && kw(f, "login") =>
        {
            Some(LtiRoute::StartLogin(platform_id))
        }
        (Post, [a, b, c, d])
            if kw(a, "api") && kw(b, "education") && kw(c, "lti") && kw(d, "launch") =>
        {
            Some(LtiRoute::Launch)
        }
        (Get | Head, [a, b, c, d, launch_id, f])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "lti")
                && kw(d, "launches")
                && kw(f, "deep-linking") =>
        {
            Some(LtiRoute::GetDeepLinkingLaunch(launch_id))
        }
        (Post, [a, b, c, d, launch_id, f, g])
            if kw(a, "api")
                && kw(b, "education")
                && kw(c, "lti")
                && kw(d, "launches")
                && kw(f, "deep-linking")
                && kw(g, "response") =>
        {
            Some(LtiRoute::CreateDeepLinkingResponse(launch_id))
        }
        (Post, [a, b, c, sub_id, e])
            if kw(a, "api") && kw(b, "education") && kw(c, "submissions") && kw(e, "lti-score") =>
        {
            Some(LtiRoute::PostSubmissionScore(sub_id))
        }
        _ => None,
    }
}

fn map_err(err: PgRwError) -> ApiError {
    map_pg_rw_err(EDUCATION_LTI_DOMAIN, err)
}

fn lti_failed_redirect(web_base: &str) -> HttpResponse {
    let mut res = HttpResponse::redirect(&format!("{web_base}/learn/classroom?lti=failed"));
    res.set_static_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

fn consume_lti_nonce(
    cache: &mut BTreeMap<String, u64>,
    nonce_key: String,
    now_ms: u64,
) -> bool {
    cache.retain(|_, exp| *exp > now_ms);
    if cache.contains_key(&nonce_key) {
        return false;
    }
    while cache.len() >= MAX_LTI_USED_NONCES {
        let Some(oldest) = cache
            .iter()
            .min_by_key(|(_, exp)| **exp)
            .map(|(k, _)| k.clone())
        else {
            break;
        };
        cache.remove(&oldest);
    }
    cache.insert(nonce_key, now_ms.saturating_add(LTI_STATE_TTL_MS as u64));
    true
}

fn reserve_nonce_global(platform_id: &str, nonce: &str, now_ms: u64) -> bool {
    let store = PG17_LTI_USED_NONCES.get_or_init(|| Mutex::new(BTreeMap::new()));
    let Ok(mut guard) = store.lock() else {
        return false;
    };
    consume_lti_nonce(&mut guard, format!("{platform_id}:{nonce}"), now_ms)
}

pub(super) fn jwks_with_env<F: Fn(&str) -> Option<String>>(
    get_env: &F,
) -> Result<HttpResponse, ApiError> {
    let mut res = get_tool_jwks_with_env(get_env)?;
    // 오류(503)는 private, no-store, max-age=0로 고정하고 정상(200)은 public, max-age=3600을 유지한다.
    if res.status == 200 {
        res.set_static_header("Cache-Control", "public, max-age=3600");
    } else {
        res.set_static_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    }
    Ok(res)
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs = collapsed_orig_segments(req);
    let Some(route) = match_route(&req.method, &segs) else {
        return Ok(None);
    };
    let get_env = |k: &str| std::env::var(k).ok();

    // GET/HEAD /jwks는 DB 무관 공개키 응답이다.
    if route == LtiRoute::Jwks {
        return jwks_with_env(&get_env).map(Some);
    }

    let Some(pool) = state.pg_rw.as_deref() else {
        return Err(pg_rw_unavailable_503(EDUCATION_LTI_DOMAIN));
    };

    match route {
        LtiRoute::Jwks => unreachable!(),
        LtiRoute::RegisterPlatform(inst_id) => {
            let actor_id = require_user_id_no_store(ctx)?;
            let body = parse_json_value_no_store(req)?;
            let tool_base = lti_tool_base_url_with_env(&get_env);
            let payload =
                pg_lti::register_platform(pool, actor_id, inst_id, &body, tool_base.as_deref())
                    .map_err(map_err)?;
            Ok(Some(private_no_store_json(201, &payload)))
        }
        LtiRoute::ListPlatforms(inst_id) => {
            let actor_id = require_user_id_no_store(ctx)?;
            let tool_base = lti_tool_base_url_with_env(&get_env);
            let payload = pg_lti::list_platforms(pool, actor_id, inst_id, tool_base.as_deref())
                .map_err(map_err)?;
            Ok(Some(private_no_store_json(200, &payload)))
        }
        LtiRoute::DeletePlatform(platform_id) => {
            let actor_id = require_user_id_no_store(ctx)?;
            let payload = pg_lti::delete_platform(pool, actor_id, platform_id).map_err(map_err)?;
            Ok(Some(private_no_store_json(200, &payload)))
        }
        LtiRoute::StartLogin(platform_id) => {
            Ok(Some(start_login(state, pool, req, platform_id, &get_env, unix_timestamp_ms())))
        }
        LtiRoute::Launch => {
            Ok(Some(launch(state, pool, req, &get_env, unix_timestamp_ms())))
        }
        LtiRoute::GetDeepLinkingLaunch(launch_id) => {
            let actor_id = require_user_id_no_store(ctx)?;
            let tool_base = lti_tool_base_url_with_env(&get_env);
            let payload = pg_lti::get_deep_linking_launch(
                pool,
                actor_id,
                launch_id,
                tool_base.as_deref(),
            )
            .map_err(map_err)?;
            Ok(Some(private_no_store_json(200, &payload)))
        }
        LtiRoute::CreateDeepLinkingResponse(launch_id) => create_deep_linking_response(
            pool,
            req,
            ctx,
            launch_id,
            &get_env,
            unix_timestamp_ms(),
        )
        .map(Some),
        LtiRoute::PostSubmissionScore(sub_id) => {
            post_submission_score(state, pool, ctx, sub_id, &get_env, unix_timestamp_ms()).map(Some)
        }
    }
}

fn start_login<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    platform_id: &str,
    get_env: &F,
    now_ms: u64,
) -> HttpResponse {
    let web = web_app_base_url_with_env(&state.config, get_env);
    if !is_valid_lti_platform_id(platform_id) {
        return lti_failed_redirect(&web);
    }
    let Ok(platform) = pg_lti::load_platform_for_launch(pool, platform_id) else {
        return lti_failed_redirect(&web);
    };
    if platform.status != "active" {
        return lti_failed_redirect(&web);
    }
    let Some(base) = lti_tool_base_url_with_env(get_env) else {
        return lti_failed_redirect(&web);
    };
    let Ok(secret) = resolve_lti_state_secret_with_env(&state.config, get_env) else {
        return lti_failed_redirect(&web);
    };
    let issued = issue_lti_state(&platform.id, &secret, now_ms);
    let redirect_uri = format!("{base}/api/education/lti/launch");
    let login_hint = req.query_first("login_hint").filter(|s| !s.is_empty());
    let Ok(authorize_url) = build_lti_login_url(
        &platform.auth_login_url,
        &platform.client_id,
        &redirect_uri,
        &issued.state,
        &issued.nonce,
        login_hint,
    ) else {
        return lti_failed_redirect(&web);
    };
    let mut res = HttpResponse::redirect(&authorize_url);
    res.set_static_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res
}

fn launch<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    get_env: &F,
    now_ms: u64,
) -> HttpResponse {
    let web = web_app_base_url_with_env(&state.config, get_env);
    let Some((id_token, raw_state)) = parse_launch_body(req) else {
        return lti_failed_redirect(&web);
    };
    let Ok(secret) = resolve_lti_state_secret_with_env(&state.config, get_env) else {
        return lti_failed_redirect(&web);
    };
    let Some(parsed_state) = read_lti_state(&raw_state, &secret, now_ms) else {
        return lti_failed_redirect(&web);
    };

    // 1단계: 읽기 전용 플랫폼 조회(JWKS HTTP 전 트랜잭션 미보유).
    let Ok(platform) = pg_lti::load_platform_for_launch(pool, &parsed_state.platform_id) else {
        return lti_failed_redirect(&web);
    };
    if platform.status != "active" {
        return lti_failed_redirect(&web);
    }

    // 2단계: DB 트랜잭션 바깥에서 JWKS 조회 및 RS256 id_token 검증 수행.
    let Ok(claims) = verify_lti_id_token(
        &id_token,
        &VerifyIdTokenOptions {
            issuer: &platform.issuer,
            audience: &platform.client_id,
            deployment_id: &platform.deployment_id,
            nonce: &parsed_state.nonce,
            key_set_url: &platform.key_set_url,
            now_ms,
        },
        state.outbound.as_ref(),
    ) else {
        return lti_failed_redirect(&web);
    };

    // 재전송 방지: 단일 프로세스 유한 캐시로 nonce 1회성 소비를 강제한다(fail-closed).
    if !reserve_nonce_global(&platform.id, &parsed_state.nonce, now_ms) {
        return lti_failed_redirect(&web);
    }

    let message_type = match claims.message_type {
        LtiMessageType::ResourceLink => "resource-link",
        LtiMessageType::DeepLinking => "deep-linking",
    };
    let launch_input = pg_lti::CompleteLtiLaunchInput {
        platform_id: platform.id,
        sub: claims.sub,
        email: claims.email,
        name: claims.name,
        picture: claims.picture,
        message_type: message_type.to_string(),
        context_id: claims.context.as_ref().map(|c| c.id.clone()),
        context_title: claims.context.as_ref().and_then(|c| c.title.clone()),
        resource_link_id: claims.resource_link.as_ref().map(|r| r.id.clone()),
        resource_link_title: claims.resource_link.as_ref().and_then(|r| r.title.clone()),
        roles: claims.roles,
        lineitem_url: claims.ags.as_ref().and_then(|a| a.lineitem.clone()),
        target_link_uri: claims.target_link_uri,
        deep_link_return_url: claims
            .deep_linking_settings
            .as_ref()
            .map(|s| s.deep_link_return_url.clone()),
        deep_link_data: claims
            .deep_linking_settings
            .as_ref()
            .and_then(|s| s.data.clone()),
    };

    // 3단계: 검증된 클레임으로 계정·반·과제·런치를 PG17에 원자 반영.
    let Ok(result) = pg_lti::complete_launch(pool, &launch_input, &web) else {
        return lti_failed_redirect(&web);
    };

    // 4단계: DB 트랜잭션 바깥에서 세션 JWT 서명 및 쿠키 암호화.
    let session_version = u64::try_from(result.session_version).unwrap_or(1).max(1);
    let jwt = sign_session_jwt(
        &result.user_id,
        session_version,
        &state.config.auth_session_secret,
        now_ms,
    );
    let Some(wrapped) = encrypt_session_cookie_token(&jwt, &state.config.auth_session_secret) else {
        let mut res = HttpResponse::json(503, &json!({ "error": "세션 쿠키를 보호하지 못했어요. 잠시 후 다시 시도해 주세요." }));
        res.set_static_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
        return res;
    };
    let mut res = HttpResponse::redirect(&result.redirect_url);
    res.set_static_header("Cache-Control", CACHE_PRIVATE_NO_STORE);
    res.set_cookie(
        session_cookie_name(&state.config),
        &wrapped,
        SESSION_TOKEN_TTL_MS / 1_000,
        state.config.is_production(),
    );
    res
}

fn create_deep_linking_response<F: Fn(&str) -> Option<String>>(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    launch_id: &str,
    get_env: &F,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id_no_store(ctx)?;
    let body = parse_json_value_no_store(req)?;
    let tool_base = lti_tool_base_url_with_env(get_env);

    // 1단계: 읽기 전용 준비(개인키 조회·JWT 서명 전 DB 반환).
    let prepared = pg_lti::prepare_deep_linking_response(
        pool,
        actor_id,
        launch_id,
        &body,
        tool_base.as_deref(),
    )
    .map_err(map_err)?;

    // 2단계: DB 트랜잭션 바깥에서 도구 키 로드 및 RS256 JWT 서명.
    let tool_key = load_lti_tool_key_with_env(get_env)
        .map_err(|e| with_no_store_err(map_launch_err(e)))?
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("LTI 도구 키가 설정되지 않았어요.")))?;
    let items: Vec<LtiDeepLinkContentItem> = prepared
        .content_items
        .into_iter()
        .map(|item| LtiDeepLinkContentItem {
            title: item.title,
            url: item.url,
        })
        .collect();
    let claims = build_deep_linking_response_payload(
        &prepared.issuer,
        &prepared.audience,
        &prepared.deployment_id,
        prepared.data.as_deref(),
        &items,
        now_ms,
    );
    let jwt = sign_lti_tool_jwt(&tool_key, claims, now_ms)
        .map_err(|e| with_no_store_err(map_launch_err(e)))?;
    Ok(private_no_store_json(
        201,
        &json!({ "returnUrl": prepared.return_url, "jwt": jwt }),
    ))
}

fn post_submission_score<F: Fn(&str) -> Option<String>>(
    state: &CoreState,
    pool: &PgRwPool,
    ctx: &RequestContext,
    sub_id: &str,
    get_env: &F,
    now_ms: u64,
) -> Result<HttpResponse, ApiError> {
    let actor_id = require_user_id_no_store(ctx)?;

    // 1단계: 읽기 전용 준비(AGS HTTP 전 DB 반환).
    let prepared = pg_lti::prepare_ags_score(pool, actor_id, sub_id).map_err(map_err)?;

    // 2단계: DB 트랜잭션 바깥에서 JWT 어설션 서명 및 AGS OAuth2/점수 HTTP 전송.
    let tool_key = load_lti_tool_key_with_env(get_env)
        .map_err(|e| with_no_store_err(map_launch_err(e)))?
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("LTI 도구 키가 설정되지 않았어요.")))?;
    let outbound = state.outbound.as_ref();
    let access_token = request_ags_access_token(
        outbound,
        &prepared.auth_token_url,
        &prepared.client_id,
        &tool_key,
        AGS_SCORE_SCOPE,
        now_ms,
    )
    .map_err(|e| with_no_store_err(map_launch_err(e)))?;
    let score_maximum =
        get_ags_lineitem_score_maximum(outbound, &prepared.lineitem_url, &access_token)
            .unwrap_or(25.0);
    let score_given = compute_ags_score_given(f64::from(prepared.total_score), score_maximum)
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("채점 점수가 올바르지 않아요.")))?;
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
    .map_err(|e| with_no_store_err(map_launch_err(e)))?;
    Ok(private_no_store_json(
        201,
        &json!({
            "scoreGiven": json_clean_number(score_given),
            "scoreMaximum": json_clean_number(score_maximum),
            "lineitemUrl": prepared.lineitem_url,
            "postedAt": format_iso8601_utc(now_ms),
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::education::lti_tests::lti_env;
    use crate::routes::education::tests::{body_json, ctx_for, header_val, make_state, req};
    use crate::routes::education::{handle as edu_handle, is_education_lti_path};

    fn err_cache_control(err: &ApiError) -> Option<&str> {
        err.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
            .map(|(_, v)| v.as_str())
    }

    #[test]
    fn matches_all_9_lti_routes_with_double_slash_and_case_preserved_ids() {
        let cases = [
            (HttpMethod::Get, "//api//EDUCATION//LTI//JWKS", LtiRoute::Jwks),
            (HttpMethod::Head, "/api/education/lti/jwks/", LtiRoute::Jwks),
            (HttpMethod::Post, "/api//education/institutions/Inst_AbC/LTI-PLATFORMS", LtiRoute::RegisterPlatform("Inst_AbC")),
            (HttpMethod::Get, "/api/education/institutions/Inst_AbC/lti-platforms", LtiRoute::ListPlatforms("Inst_AbC")),
            (HttpMethod::Delete, "/api/education/LTI-PLATFORMS/Plat_XyZ", LtiRoute::DeletePlatform("Plat_XyZ")),
            (HttpMethod::Get, "/api/education/lti/PLATFORMS/Plat_XyZ/LOGIN", LtiRoute::StartLogin("Plat_XyZ")),
            (HttpMethod::Post, "/api//education//lti//LAUNCH", LtiRoute::Launch),
            (HttpMethod::Get, "/api/education/lti/LAUNCHES/Lnch_12/DEEP-LINKING", LtiRoute::GetDeepLinkingLaunch("Lnch_12")),
            (HttpMethod::Post, "/api/education/lti/launches/Lnch_12/deep-linking/RESPONSE", LtiRoute::CreateDeepLinkingResponse("Lnch_12")),
            (HttpMethod::Post, "/api/education/submissions/Sub_99/LTI-SCORE", LtiRoute::PostSubmissionScore("Sub_99")),
        ];
        for (method, path, expected) in cases {
            let r = req(method, path, None);
            assert!(is_education_lti_path(&r.path), "expected LTI path: {path}");
            assert_eq!(match_route(&r.method, &collapsed_orig_segments(&r)), Some(expected));
        }
        assert!(!is_education_lti_path("/api/education/institutions//lti-platforms"));
        assert!(!is_education_lti_path("/api/education/institutions/a/b/lti-platforms"));
    }

    #[test]
    fn jwks_is_db_free_while_other_lti_routes_fail_closed_503_and_nonces_reject_replay() {
        let (state, ledger) = make_state(None);
        assert!(state.pg_rw.is_none());
        assert!(!state.config.is_pg17_domain_enabled(EDUCATION_LTI_DOMAIN));

        // JWKS: 키 설정 시 DB 없이 200 + public, max-age=3600 (개인키 필드 비노출)
        let ok_res = jwks_with_env(&lti_env(true)).unwrap();
        assert_eq!(ok_res.status, 200);
        assert_eq!(header_val(&ok_res, "cache-control"), Some("public, max-age=3600"));
        let doc = body_json(&ok_res);
        assert!(doc["keys"].as_array().is_some_and(|k| !k.is_empty()));
        assert!(doc["keys"][0].get("d").is_none());

        // JWKS: 키 미설정 시 503 + private, no-store, max-age=0
        let missing_res = jwks_with_env(&lti_env(false)).unwrap();
        assert_eq!(missing_res.status, 503);
        assert_eq!(header_val(&missing_res, "cache-control"), Some(CACHE_PRIVATE_NO_STORE));

        // JWKS 외 8개 LTI 경로는 pg_rw 미설정 시 503 DATABASE_UNAVAILABLE + private, no-store, max-age=0
        for (method, path) in [
            (HttpMethod::Post, "/api/education/institutions/Inst_1/lti-platforms"),
            (HttpMethod::Get, "/api/education/institutions/Inst_1/lti-platforms"),
            (HttpMethod::Delete, "/api/education/lti-platforms/Plat_1"),
            (HttpMethod::Get, "/api/education/lti/platforms/Plat_1/login"),
            (HttpMethod::Post, "/api/education/lti/launch"),
            (HttpMethod::Get, "/api/education/lti/launches/Lnch_1/deep-linking"),
            (HttpMethod::Post, "/api/education/lti/launches/Lnch_1/deep-linking/response"),
            (HttpMethod::Post, "/api/education/submissions/Sub_1/lti-score"),
        ] {
            let Err(err) = handle(&state, &req(method, path, None), &ctx_for(Some("u-1"))) else {
                panic!("expected 503 for {path}");
            };
            assert_eq!(err.status, 503, "{path}");
            assert_eq!(err.body["code"], json!("DATABASE_UNAVAILABLE"));
            assert_eq!(err_cache_control(&err), Some(CACHE_PRIVATE_NO_STORE));
        }

        // Nonce 재전송 방지 및 만료 정리
        let mut cache = BTreeMap::new();
        assert!(consume_lti_nonce(&mut cache, "p1:abc".into(), 1_000));
        assert!(!consume_lti_nonce(&mut cache, "p1:abc".into(), 2_000));
        assert!(consume_lti_nonce(&mut cache, "p1:abc".into(), 1_000 + LTI_STATE_TTL_MS as u64));

        // 플래그 비활성 시 기존 원장 경로로 폴백 (GET /jwks 응답 동작 확인)
        let fallback = edu_handle(
            &state,
            &ledger,
            &req(HttpMethod::Get, "/api/education/lti/jwks", None),
            &ctx_for(None),
        )
        .unwrap()
        .unwrap();
        assert!(matches!(fallback.status, 200 | 503));
    }
}
