#![forbid(unsafe_code)]
//! PixVerse BYOK 모션 제작 6개 라우트(`/api/studio-ai/motion/*`, `artifacts/*` 포함).
//! 운영 환경키를 절대 읽지 않고 로그인 사용자의 `x-motion-api-key`만 사용한다.

use bytes::Bytes;
use serde_json::{json, Map, Value};

use super::super::native_dispatch::has_sensitive_auth_headers;
use super::super::CoreState;
use super::motion_byok_contracts::{
    capabilities_json, validate_motion_request, validate_motion_resource_id,
    validate_motion_resource_id_str, MotionResultKind,
};
use super::motion_byok_media::{
    decode_motion_upload, nonneg_int, nonneg_num, safe_motion_output_url, safe_text, safe_token,
    sanitize_catalog_item,
};
use super::{json_no_store, require_session_user_id};
use crate::crypto::random_uuid_v4;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::OutboundRequest;
use crate::security_middleware::{check_csrf_protection, ApiError, AuthSource, RequestContext};

const API_ORIGIN: &str = "https://app-api.pixverse.ai";
const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;

const DEFINITE_REJECTION_CODES: &[i64] = &[
    400, 10001, 10002, 10003, 10004, 10005, 10011, 400009, 400011, 400012, 400013, 400017,
    400018, 400019, 400032, 500008, 500012, 500020, 500030, 500031, 500032, 500033, 500042,
    500044, 500047, 500052, 500054, 500058, 500060, 500061, 500063, 500064, 500069, 500070,
    500071, 500081, 500085, 500090, 500111, 500112, 500113, 500170, 701001, 701002, 701003,
    701009, 701020, 701024, 701025, 702003, 712008, 4000012,
];

#[derive(Debug)]
pub(super) struct ProviderFailure {
    audio_verification_failed: bool,
    provider_rejected: bool,
    http_status: u16,
    delivery_unknown: bool,
    provider_code: Option<i64>,
}

const PUBLIC_MOTION_CAPABILITIES_CACHE: &str =
    "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600, stale-if-error=86400";
const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
const VARY_MOTION_HEADERS: &str = "Authorization, Cookie, X-User-Id, X-Motion-Api-Key";

fn build_capabilities_response(req: &HttpRequest, ctx: Option<&RequestContext>) -> HttpResponse {
    let mut res = HttpResponse::json(200, &capabilities_json());
    let is_public = ctx.is_none_or(|c| c.auth_user.is_none())
        && !has_sensitive_auth_headers(req)
        && !req.has_header("x-motion-api-key");
    res.set_header(
        "Cache-Control",
        if is_public { PUBLIC_MOTION_CAPABILITIES_CACHE } else { PRIVATE_NO_STORE },
    );
    res.set_header("Vary", VARY_MOTION_HEADERS);
    res
}

pub(super) fn matches_public_stateless_route(req: &HttpRequest) -> bool {
    matches!(req.method, HttpMethod::Get | HttpMethod::Head)
        && !has_sensitive_auth_headers(req)
        && !req.has_header("x-motion-api-key")
        && req.normalized_lower_path.trim_end_matches('/') == "/api/studio-ai/motion/capabilities"
}

pub(super) fn handle_public_stateless(req: &HttpRequest) -> Option<HttpResponse> {
    if !matches_public_stateless_route(req) {
        return None;
    }
    Some(build_capabilities_response(req, None))
}

pub(super) fn matches_path(path: &str) -> bool {
    let p = path.trim_end_matches('/');
    if p == "/api/studio-ai/motion/capabilities" || p == "/api/studio-ai/motion/requests" {
        return true;
    }
    for prefix in [
        "/api/studio-ai/motion/tasks/",
        "/api/studio-ai/motion/catalog/",
        "/api/studio-ai/motion/uploads/",
        "/api/studio-ai/motion/artifacts/",
    ] {
        if let Some(rest) = p.strip_prefix(prefix) {
            return !rest.is_empty() && !rest.contains('/');
        }
    }
    false
}

fn extract_tail_segment<'a>(lower: &'a str, raw: &'a str, prefix_segments: &[&str]) -> Option<&'a str> {
    let lower_trimmed = lower.trim_end_matches('/');
    let lower_segs: Vec<&str> = lower_trimmed.strip_prefix('/')?.split('/').collect();
    if lower_segs.len() != prefix_segments.len() + 1
        || lower_segs[..prefix_segments.len()] != *prefix_segments
        || lower_segs[prefix_segments.len()].is_empty()
    {
        return None;
    }
    let raw_trimmed = raw.trim_end_matches('/');
    if let Some(raw_rest) = raw_trimmed.strip_prefix('/') {
        let raw_segs: Vec<&str> = raw_rest.split('/').collect();
        if raw_segs.len() == lower_segs.len()
            && raw_segs[..prefix_segments.len()]
                .iter()
                .zip(prefix_segments.iter())
                .all(|(r, p)| r.eq_ignore_ascii_case(p))
            && !raw_segs[prefix_segments.len()].is_empty()
        {
            return Some(raw_segs[prefix_segments.len()]);
        }
    }
    Some(lower_segs[prefix_segments.len()])
}

pub(super) fn handle(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let lower = req.normalized_lower_path.trim_end_matches('/');
    if lower == "/api/studio-ai/motion/capabilities" && matches!(req.method, HttpMethod::Get | HttpMethod::Head) {
        return Ok(Some(build_capabilities_response(req, Some(ctx))));
    }
    if lower == "/api/studio-ai/motion/requests" && req.method == HttpMethod::Post {
        return handle_submit(state, req, ctx).map(Some);
    }
    if req.method == HttpMethod::Get {
        if let Some(id) = extract_tail_segment(
            &req.normalized_lower_path,
            &req.path,
            &["api", "studio-ai", "motion", "tasks"],
        ) {
            return handle_task_status(state, req, ctx, id).map(Some);
        }
        if let Some(kind) = extract_tail_segment(
            &req.normalized_lower_path,
            &req.path,
            &["api", "studio-ai", "motion", "catalog"],
        ) {
            return handle_catalog(state, req, ctx, kind).map(Some);
        }
    }
    if req.method == HttpMethod::Post {
        if let Some(kind) = extract_tail_segment(
            &req.normalized_lower_path,
            &req.path,
            &["api", "studio-ai", "motion", "uploads"],
        ) {
            return handle_upload(state, req, ctx, kind).map(Some);
        }
        if let Some(id) = extract_tail_segment(
            &req.normalized_lower_path,
            &req.path,
            &["api", "studio-ai", "motion", "artifacts"],
        ) {
            return super::motion_byok_artifacts::handle_artifact(state, req, ctx, id).map(Some);
        }
    }
    Ok(None)
}

pub(super) fn bad_req_code(code: &str, message: &str) -> ApiError {
    ApiError::new(
        400,
        json!({ "statusCode": 400, "error": "Bad Request", "code": code, "message": message }),
    )
}

pub(super) fn require_credentials<'a>(
    state: &CoreState,
    req: &'a HttpRequest,
    ctx: &'a RequestContext,
) -> Result<Result<(&'a str, &'a str), HttpResponse>, ApiError> {
    let uid = require_session_user_id(ctx, Some("AUTH_REQUIRED"), "미디어 제작을 사용하려면 로그인해 주세요.")?;
    if uid.len() > 256 {
        return Err(ApiError::unauthorized(Some("AUTH_REQUIRED"), "미디어 제작을 사용하려면 로그인해 주세요."));
    }
    if req.method.is_csrf_protected() && ctx.auth_source == Some(AuthSource::Cookie) {
        if let Some(res) = check_csrf_protection(req, ctx.auth_source, &state.config, &ctx.request_id) {
            return Ok(Err(res));
        }
    }
    let key = req.single_header("x-motion-api-key").map(str::trim).unwrap_or("");
    if key.len() < 8 || key.len() > 512 || !key.bytes().all(|b| (0x21..=0x7e).contains(&b)) {
        return Err(bad_req_code("MOTION_KEY_REQUIRED", "본인의 미디어 API 키를 입력해 주세요."));
    }
    Ok(Ok((uid, key)))
}

/// 공급자 오류를 컨트롤러 계약대로 변환한다.
/// 502 응답은 `format_exception_response`가 `deliveryUnknown`/`providerCode`를 제거하지 않도록 직접 반환한다.
pub(super) fn provider_failure_response(err: ProviderFailure) -> HttpResponse {
    if err.audio_verification_failed {
        let mut body = Map::new();
        body.insert("statusCode".into(), json!(400));
        body.insert("code".into(), json!("MOTION_AUDIO_VERIFICATION_FAILED"));
        body.insert("message".into(), json!("오디오를 확인하지 못해 영상 생성 요청을 보내지 않았어요. 본인 계정의 오디오 ID와 파일을 확인해 주세요."));
        body.insert("retryable".into(), json!(false));
        body.insert("deliveryUnknown".into(), json!(false));
        if let Some(pc) = err.provider_code {
            body.insert("providerCode".into(), json!(pc));
        }
        return json_no_store(400, &Value::Object(body));
    }
    // 공급자 401은 사용자 키 문제이므로 ToonStudio 세션 401이 아닌 400으로 변환한다.
    let status: u16 = if err.delivery_unknown {
        502
    } else if err.provider_rejected || (400..500).contains(&err.http_status) {
        400
    } else {
        502
    };
    let mut body = Map::new();
    body.insert("statusCode".into(), json!(status));
    body.insert(
        "code".into(),
        json!(if err.delivery_unknown { "MOTION_SUBMISSION_UNKNOWN" } else { "MOTION_PROVIDER_REQUEST_FAILED" }),
    );
    body.insert(
        "message".into(),
        json!(if err.delivery_unknown {
            "접수 결과를 확인하지 못했어요. 공급자 작업 내역을 확인하고 요청 ID로 복구해 주세요."
        } else {
            "API 키, 입력 조건, 계정 잔액을 확인해 주세요."
        }),
    );
    body.insert("retryable".into(), json!(false));
    body.insert("deliveryUnknown".into(), json!(err.delivery_unknown));
    if let Some(pc) = err.provider_code {
        body.insert("providerCode".into(), json!(pc));
    }
    json_no_store(status, &Value::Object(body))
}

pub(super) fn provider_request(
    state: &CoreState,
    api_key: &str,
    method: &str,
    path: &str,
    content_type: Option<&str>,
    body: Option<Bytes>,
    timeout_ms: u64,
) -> Result<(Map<String, Value>, String), ProviderFailure> {
    let trace_id = random_uuid_v4();
    let mutation = method == "POST";
    let mut headers = vec![
        ("API-KEY".to_string(), api_key.to_string()),
        ("Ai-trace-id".to_string(), trace_id.clone()),
        ("Accept".to_string(), "application/json".to_string()),
    ];
    if let Some(ct) = content_type {
        headers.push(("Content-Type".to_string(), ct.to_string()));
    }
    let out_req = OutboundRequest {
        method: method.to_string(),
        url: format!("{API_ORIGIN}{path}"),
        headers,
        body,
        timeout_ms,
        max_response_bytes: MAX_RESPONSE_BYTES,
    };
    let res = state.outbound.execute(&out_req).map_err(|_| ProviderFailure {
        audio_verification_failed: false,
        provider_rejected: false,
        http_status: 502,
        delivery_unknown: mutation,
        provider_code: None,
    })?;
    if !(200..300).contains(&res.status) {
        let definitive = (400..500).contains(&res.status) && res.status != 408;
        return Err(ProviderFailure {
            audio_verification_failed: false,
            provider_rejected: false,
            http_status: if definitive { res.status } else { 502 },
            delivery_unknown: mutation && !definitive,
            provider_code: None,
        });
    }
    let parsed: Value = serde_json::from_slice(&res.body).map_err(|_| ProviderFailure {
        audio_verification_failed: false,
        provider_rejected: false,
        http_status: 502,
        delivery_unknown: mutation,
        provider_code: None,
    })?;
    let env = parsed.as_object().ok_or(ProviderFailure {
        audio_verification_failed: false,
        provider_rejected: false,
        http_status: 502,
        delivery_unknown: mutation,
        provider_code: None,
    })?;
    let err_code = env.get("ErrCode").and_then(Value::as_i64).ok_or(ProviderFailure {
        audio_verification_failed: false,
        provider_rejected: false,
        http_status: 502,
        delivery_unknown: mutation,
        provider_code: None,
    })?;
    if err_code != 0 {
        let definitive = DEFINITE_REJECTION_CODES.contains(&err_code);
        let http_status = if matches!(err_code, 500044 | 500069 | 712008) {
            429
        } else if definitive {
            422
        } else {
            502
        };
        return Err(ProviderFailure {
            audio_verification_failed: false,
            provider_rejected: definitive,
            http_status,
            delivery_unknown: mutation && !definitive,
            provider_code: Some(err_code),
        });
    }
    let resp = env
        .get("Resp")
        .and_then(Value::as_object)
        .cloned()
        .ok_or(ProviderFailure {
            audio_verification_failed: false,
            provider_rejected: false,
            http_status: 502,
            delivery_unknown: mutation,
            provider_code: None,
        })?;
    Ok((resp, trace_id))
}

fn verify_audio(
    state: &CoreState,
    api_key: &str,
    audio_id: &Value,
    preflight: bool,
) -> Result<String, ProviderFailure> {
    let payload = serde_json::to_vec(&json!({ "audio_media_id": audio_id })).unwrap_or_default();
    let timeout_ms = if preflight { 15_000 } else { 30_000 };
    let res = provider_request(
        state,
        api_key,
        "POST",
        "/openapi/v2/audio/verification",
        Some("application/json"),
        Some(Bytes::from(payload)),
        timeout_ms,
    );
    match res {
        Ok((resp, trace_id)) if resp.is_empty() => Ok(trace_id),
        Ok(_) => Err(ProviderFailure {
            audio_verification_failed: preflight,
            provider_rejected: false,
            http_status: if preflight { 422 } else { 502 },
            delivery_unknown: false,
            provider_code: None,
        }),
        Err(err) if preflight => Err(ProviderFailure {
            audio_verification_failed: true,
            provider_rejected: false,
            http_status: 422,
            delivery_unknown: false,
            provider_code: err.provider_code,
        }),
        Err(err) => Err(err),
    }
}

fn handle_submit(state: &CoreState, req: &HttpRequest, ctx: &RequestContext) -> Result<HttpResponse, ApiError> {
    let (_, key) = match require_credentials(state, req, ctx)? {
        Ok(k) => k,
        Err(csrf) => return Ok(csrf),
    };
    let parsed: Value = serde_json::from_slice(&req.body)
        .map_err(|_| bad_req_code("MOTION_INPUT_INVALID", "제작 입력을 확인해 주세요."))?;
    let input = parsed
        .as_object()
        .ok_or_else(|| bad_req_code("MOTION_INPUT_INVALID", "제작 입력을 확인해 주세요."))?;
    if input.keys().any(|k| !matches!(k.as_str(), "operation" | "payload" | "costConfirmed")) {
        return Err(bad_req_code("MOTION_INPUT_INVALID", "제작 기능과 입력을 확인해 주세요."));
    }
    let Some(operation) = input.get("operation").and_then(Value::as_str) else {
        return Err(bad_req_code("MOTION_INPUT_INVALID", "제작 기능과 입력을 확인해 주세요."));
    };
    let Some(payload) = input.get("payload").filter(|v| v.is_object()) else {
        return Err(bad_req_code("MOTION_INPUT_INVALID", "제작 기능과 입력을 확인해 주세요."));
    };
    if operation != "verify-audio" && input.get("costConfirmed") != Some(&Value::Bool(true)) {
        return Err(bad_req_code(
            "MOTION_BILLING_CONFIRMATION_REQUIRED",
            "선택한 작업의 본인 계정 과금을 확인해 주세요.",
        ));
    }
    let validated = validate_motion_request(operation, payload).map_err(|_| {
        ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "MOTION_INPUT_INVALID",
                "message": "선택한 기능의 입력 조건을 확인해 주세요.",
                "retryable": false,
            }),
        )
    })?;

    if validated.result_kind == MotionResultKind::Verification || validated.operation == "vibe-mv" {
        let preflight = validated.operation == "vibe-mv";
        let audio_id = validated.payload.get("audio_media_id").cloned().unwrap_or(Value::Null);
        let trace_id = match verify_audio(state, key, &audio_id, preflight) {
            Ok(tid) => tid,
            Err(err) => return Ok(provider_failure_response(err)),
        };
        if validated.result_kind == MotionResultKind::Verification {
            let aid_str = audio_id.as_u64().map(|n| n.to_string()).unwrap_or_default();
            return Ok(json_no_store(
                200,
                &json!({ "kind": "data", "data": { "verified": true, "audio_media_id": aid_str }, "traceId": trace_id }),
            ));
        }
    }

    let body_bytes = serde_json::to_vec(&Value::Object(validated.payload)).unwrap_or_default();
    let (resp, trace_id) = match provider_request(
        state,
        key,
        "POST",
        validated.path,
        Some("application/json"),
        Some(Bytes::from(body_bytes)),
        30_000,
    ) {
        Ok(pair) => pair,
        Err(err) => return Ok(provider_failure_response(err)),
    };

    if validated.result_kind == MotionResultKind::Mask {
        let Some(keyframe) = nonneg_int(resp.get("keyframe_id")) else {
            return Ok(provider_failure_response(unknown_submit_err()));
        };
        let Some(mask_arr) = resp.get("mask_info").and_then(Value::as_array) else {
            return Ok(provider_failure_response(unknown_submit_err()));
        };
        let masks: Vec<Value> = mask_arr
            .iter()
            .take(128)
            .filter_map(Value::as_object)
            .filter_map(|m| {
                let id = safe_token(m.get("mask_id"))?;
                Some(json!({
                    "mask_id": id,
                    "mask_name": safe_text(m.get("mask_name"), 200),
                    "mask_url": safe_motion_output_url(m.get("mask_url")),
                }))
            })
            .collect();
        return Ok(json_no_store(
            200,
            &json!({
                "kind": "data",
                "data": {
                    "keyframe_id": keyframe,
                    "keyframe_url": safe_motion_output_url(resp.get("keyframe_url")),
                    "mask_info": masks,
                },
                "traceId": trace_id,
            }),
        ));
    }

    let id_field = if validated.result_kind == MotionResultKind::Image { "image_id" } else { "video_id" };
    let Ok(task_id) = resp.get(id_field).ok_or("missing").and_then(validate_motion_resource_id) else {
        return Ok(provider_failure_response(unknown_submit_err()));
    };
    let mut out = Map::new();
    out.insert("id".into(), Value::String(task_id));
    out.insert("kind".into(), Value::String(validated.result_kind.as_str().to_string()));
    out.insert("traceId".into(), Value::String(trace_id));
    if let Some(credits) = nonneg_num(resp.get("credits")) {
        out.insert("credits".into(), credits);
    }
    Ok(json_no_store(200, &Value::Object(out)))
}

fn handle_task_status(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_id: &str,
) -> Result<HttpResponse, ApiError> {
    let (_, key) = match require_credentials(state, req, ctx)? {
        Ok(k) => k,
        Err(csrf) => return Ok(csrf),
    };
    let kind = match req.query_first("kind") {
        None | Some("video") => "video",
        Some("image") => "image",
        _ => return Err(bad_req_code("MOTION_KIND_INVALID", "영상 또는 이미지 결과를 선택해 주세요.")),
    };
    let task_id = validate_motion_resource_id_str(raw_id).map_err(|_| {
        ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "MOTION_INPUT_INVALID",
                "message": "선택한 기능의 입력 조건을 확인해 주세요.",
                "retryable": false,
            }),
        )
    })?;
    let path = format!("/openapi/v2/{kind}/result/{task_id}");
    let (resp, trace_id) = match provider_request(state, key, "GET", &path, None, None, 30_000) {
        Ok(pair) => pair,
        Err(err) => return Ok(provider_failure_response(err)),
    };
    let id_field = if kind == "image" { "image_id" } else { "id" };
    let reply_id = resp.get(id_field).and_then(|v| validate_motion_resource_id(v).ok());
    if reply_id.as_deref() != Some(task_id.as_str()) {
        return Ok(provider_failure_response(invalid_get_err()));
    }
    let Some(pstatus) = resp.get("status").and_then(Value::as_u64).filter(|&s| s <= 999) else {
        return Ok(provider_failure_response(invalid_get_err()));
    };
    let output_url = if pstatus == 1 { safe_motion_output_url(resp.get("url")) } else { None };
    let state_str = match pstatus {
        1 if output_url.is_some() => "succeeded",
        5 => "running",
        7 => "blocked",
        8 => "failed",
        _ => "unknown",
    };
    let mut out = Map::new();
    out.insert("id".into(), Value::String(task_id));
    out.insert("kind".into(), Value::String(kind.to_string()));
    out.insert("state".into(), Value::String(state_str.to_string()));
    out.insert("traceId".into(), Value::String(trace_id));
    out.insert("providerStatus".into(), json!(pstatus));
    if let Some(url) = output_url {
        out.insert("url".into(), Value::String(url));
    }
    Ok(json_no_store(200, &Value::Object(out)))
}

fn handle_catalog(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    kind: &str,
) -> Result<HttpResponse, ApiError> {
    let (_, key) = match require_credentials(state, req, ctx)? {
        Ok(k) => k,
        Err(csrf) => return Ok(csrf),
    };
    if !matches!(kind, "templates" | "speakers" | "restyles" | "balance") {
        return Err(bad_req_code("MOTION_CATALOG_INVALID", "지원하는 목록을 선택해 주세요."));
    }
    let page: u64 = match req.query_first("page") {
        None => 1,
        Some(raw) => {
            let b = raw.as_bytes();
            let valid_digits = !b.is_empty()
                && b.len() <= 5
                && (b'1'..=b'9').contains(&b[0])
                && b.iter().all(u8::is_ascii_digit);
            let parsed = if valid_digits { raw.parse::<u64>().ok() } else { None };
            match parsed {
                Some(n) if (1..=10_000).contains(&n) => n,
                _ => return Err(bad_req_code("MOTION_CATALOG_PAGE_INVALID", "목록 페이지를 확인해 주세요.")),
            }
        }
    };
    let page_size: u64 = 100;
    let path = match kind {
        "templates" => format!("/openapi/v2/video/effects/templates/list?page={page}&pageSize={page_size}"),
        "speakers" => format!("/openapi/v2/video/tts_speaker?page_num={page}&page_size={page_size}&speaker_type=all"),
        "restyles" => format!("/openapi/v2/video/restyle/list?page_num={page}&page_size={page_size}"),
        _ => "/openapi/v2/account/balance".to_string(),
    };
    let (resp, trace_id) = match provider_request(state, key, "GET", &path, None, None, 30_000) {
        Ok(pair) => pair,
        Err(err) => return Ok(provider_failure_response(err)),
    };
    let data = if kind == "balance" {
        let mut d = Map::new();
        d.insert("catalog".into(), json!("balance"));
        if let Some(v) = nonneg_num(resp.get("credit_monthly")) {
            d.insert("credit_monthly".into(), v);
        }
        if let Some(v) = nonneg_num(resp.get("credit_package")) {
            d.insert("credit_package".into(), v);
        }
        Value::Object(d)
    } else {
        let raw_key = if kind == "templates" { "effect_items" } else { "data" };
        let Some(raw_arr) = resp.get(raw_key).and_then(Value::as_array) else {
            return Ok(provider_failure_response(invalid_get_err()));
        };
        let items: Vec<Value> = raw_arr
            .iter()
            .take(page_size as usize)
            .filter_map(Value::as_object)
            .map(|item| sanitize_catalog_item(kind, item))
            .collect();
        let total = nonneg_int(resp.get("total"));
        let has_next = match total {
            None => (raw_arr.len() as u64) >= page_size,
            Some(t) => page.saturating_mul(page_size) < t,
        };
        let mut d = Map::new();
        d.insert("catalog".into(), json!(kind));
        d.insert("items".into(), Value::Array(items));
        d.insert("page".into(), json!(page));
        d.insert("pageSize".into(), json!(page_size));
        if let Some(t) = total {
            d.insert("total".into(), json!(t));
        }
        if has_next {
            d.insert("nextPage".into(), json!(page + 1));
        }
        Value::Object(d)
    };
    Ok(json_no_store(200, &json!({ "kind": kind, "data": data, "traceId": trace_id })))
}

fn handle_upload(
    state: &CoreState,
    req: &HttpRequest,
    ctx: &RequestContext,
    kind: &str,
) -> Result<HttpResponse, ApiError> {
    let (_, key) = match require_credentials(state, req, ctx)? {
        Ok(k) => k,
        Err(csrf) => return Ok(csrf),
    };
    if !matches!(kind, "image" | "video" | "audio") {
        return Err(bad_req_code("MOTION_KIND_INVALID", "지원하는 미디어 종류를 선택해 주세요."));
    }
    let parsed: Value = serde_json::from_slice(&req.body)
        .map_err(|_| bad_req_code("MOTION_UPLOAD_INVALID", "업로드 입력을 확인해 주세요."))?;
    let file = decode_motion_upload(&parsed, kind).map_err(|e| bad_req_code(e.code, e.message))?;
    let (route_kind, field_name, id_field) = if kind == "image" {
        ("image", "image", "img_id")
    } else {
        ("media", "file", "media_id")
    };
    let boundary = format!("----ToonMotion{}", random_uuid_v4().replace('-', ""));
    let mut mp = Vec::with_capacity(file.bytes.len() + 256);
    mp.extend_from_slice(format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"{field_name}\"; filename=\"{}\"\r\nContent-Type: {}\r\n\r\n",
        file.filename, file.mime_type
    ).as_bytes());
    mp.extend_from_slice(&file.bytes);
    mp.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let ct = format!("multipart/form-data; boundary={boundary}");
    let (resp, trace_id) = match provider_request(
        state,
        key,
        "POST",
        &format!("/openapi/v2/{route_kind}/upload"),
        Some(&ct),
        Some(Bytes::from(mp)),
        60_000,
    ) {
        Ok(pair) => pair,
        Err(err) => return Ok(provider_failure_response(err)),
    };
    let Ok(task_id) = resp.get(id_field).ok_or("missing").and_then(validate_motion_resource_id) else {
        return Ok(provider_failure_response(unknown_submit_err()));
    };
    Ok(json_no_store(200, &json!({ "id": task_id, "kind": kind, "traceId": trace_id })))
}

fn unknown_submit_err() -> ProviderFailure {
    ProviderFailure {
        audio_verification_failed: false,
        provider_rejected: false,
        http_status: 502,
        delivery_unknown: true,
        provider_code: None,
    }
}

pub(super) fn invalid_get_err() -> ProviderFailure {
    ProviderFailure {
        audio_verification_failed: false,
        provider_rejected: false,
        http_status: 502,
        delivery_unknown: false,
        provider_code: None,
    }
}
