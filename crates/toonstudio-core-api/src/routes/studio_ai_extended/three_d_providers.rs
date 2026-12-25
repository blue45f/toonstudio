#![forbid(unsafe_code)]
//! 3D 생성 공급자 디스패처 및 Meshy 3D 순수 Rust 프로토콜 구현.

use bytes::Bytes;
use serde_json::{json, Map, Value};

use super::super::CoreState;
use super::three_d_input::{
    validate_glb_v2, Validated3dCreateInput, ValidatedBinaryInput, HYPER3D_RODIN_PROVIDER_ID,
    MESHY_3D_PROVIDER_ID, STUDIO_3D_INLINE_INPUT_MAX_BYTES, STUDIO_3D_MAX_ARTIFACT_BYTES,
    TRIPO_3D_PROVIDER_ID, VARCO_3D_PROVIDER_ID,
};
use super::three_d_providers_http::{
    assert_safe_provider_url, execute_with_redirects, parse_retry_after_ms,
    redact_sensitive_message, ProviderDownloadResult, ProviderError, ProviderIdentity,
    ProviderPollResult, ProviderPollState, ProviderSubmission, MAX_JSON_RESPONSE_BYTES,
    MAX_REDIRECTS,
};
use super::three_d_providers_rodin_varco::{
    hyper3d_download, hyper3d_poll, hyper3d_submit, varco_download, varco_poll, varco_submit,
};
use super::three_d_providers_tripo::{tripo_download, tripo_poll, tripo_submit};
use crate::crypto::base64_encode;
use crate::http_types::percent_encode_component;

const MESHY_BASE_URL: &str = "https://api.meshy.ai";
const MESHY_HOST: &str = "api.meshy.ai";
const MESHY_TASKS_ENDPOINT: &str = "/openapi/v2/tasks";
const MESHY_CREATIVE_LAB_ENDPOINT: &str = "/openapi/v1/creative-lab";

struct MeshyJsonResponse {
    status: u16,
    retry_after: Option<String>,
    payload: Map<String, Value>,
}

pub(super) fn provider_supports_cancellation(provider_id: &str) -> bool {
    provider_id == MESHY_3D_PROVIDER_ID
}

pub(super) fn submit_to_provider(
    state: &CoreState,
    provider_id: &str,
    api_key: &str,
    input: &Validated3dCreateInput,
) -> Result<ProviderSubmission, ProviderError> {
    match provider_id {
        MESHY_3D_PROVIDER_ID => meshy_submit(state, api_key, input),
        TRIPO_3D_PROVIDER_ID => tripo_submit(state, api_key, input),
        VARCO_3D_PROVIDER_ID => varco_submit(state, api_key, input),
        HYPER3D_RODIN_PROVIDER_ID => hyper3d_submit(state, api_key, input),
        _ => Err(ProviderError::invalid_request("지원하지 않는 3D 공급자입니다.")),
    }
}

pub(super) fn poll_provider(
    state: &CoreState,
    provider_id: &str,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<ProviderPollResult, ProviderError> {
    match provider_id {
        MESHY_3D_PROVIDER_ID => meshy_poll(state, api_key, identity),
        TRIPO_3D_PROVIDER_ID => tripo_poll(state, api_key, identity),
        VARCO_3D_PROVIDER_ID => varco_poll(state, api_key, identity),
        HYPER3D_RODIN_PROVIDER_ID => hyper3d_poll(state, api_key, identity),
        _ => Err(ProviderError::invalid_request("지원하지 않는 3D 공급자입니다.")),
    }
}

pub(super) fn download_from_provider(
    state: &CoreState,
    provider_id: &str,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<ProviderDownloadResult, ProviderError> {
    match provider_id {
        MESHY_3D_PROVIDER_ID => meshy_download(state, api_key, identity),
        TRIPO_3D_PROVIDER_ID => tripo_download(state, api_key, identity),
        VARCO_3D_PROVIDER_ID => varco_download(state, api_key, identity),
        HYPER3D_RODIN_PROVIDER_ID => hyper3d_download(state, api_key, identity),
        _ => Err(ProviderError::invalid_request("지원하지 않는 3D 공급자입니다.")),
    }
}

pub(super) fn cancel_at_provider(
    state: &CoreState,
    provider_id: &str,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<(), ProviderError> {
    if provider_id != MESHY_3D_PROVIDER_ID {
        return Err(ProviderError::invalid_request(
            "3D 공급자가 원격 취소를 지원하지 않습니다.",
        ));
    }
    meshy_cancel(state, api_key, identity)
}

pub(super) fn is_valid_task_id(raw: &str) -> bool {
    !raw.is_empty()
        && raw.len() <= 128
        && raw != "."
        && raw != ".."
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

pub(super) fn bounded_str(val: Option<&Value>, max: usize) -> Option<String> {
    let s = val?.as_str()?.trim();
    if s.is_empty() {
        None
    } else {
        Some(s.chars().take(max).collect())
    }
}

pub(super) fn parse_json_map(
    body: &[u8],
    status: u16,
    provider: &str,
) -> Result<Map<String, Value>, ProviderError> {
    if body.is_empty() || body.iter().all(|b| b.is_ascii_whitespace()) {
        return Ok(Map::new());
    }
    match serde_json::from_slice::<Value>(body) {
        Ok(Value::Object(m)) => Ok(m),
        Ok(other) => {
            let mut m = Map::new();
            m.insert("result".into(), other);
            Ok(m)
        }
        Err(_) => {
            if !(200..300).contains(&status) {
                return Ok(Map::new());
            }
            Err(ProviderError::invalid_response(
                format!("{provider} returned a non-JSON response."),
                Some(status),
            ))
        }
    }
}

fn to_data_uri(bin: &ValidatedBinaryInput) -> String {
    format!(
        "data:{};base64,{}",
        bin.mime_type.trim(),
        base64_encode(&bin.bytes)
    )
}

fn strip_meshy_key(api_key: &str) -> &str {
    let t = api_key.trim();
    t.strip_prefix("meshy:").map(str::trim).unwrap_or(t)
}

fn meshy_task_endpoint(identity: &ProviderIdentity) -> Result<&'static str, ProviderError> {
    let allowed = matches!(
        identity.subscription_key.as_str(),
        MESHY_TASKS_ENDPOINT
            | "/openapi/v2/text-to-3d" | "/openapi/v2/image-to-3d" | "/openapi/v2/multi-image-to-3d"
            | "/openapi/v2/retexture" | "/openapi/v2/remesh" | "/openapi/v2/rigging"
            | "/openapi/v2/animations" | "/openapi/v2/uv-unwrap" | MESHY_CREATIVE_LAB_ENDPOINT
            | "/openapi/v2/print/analyze" | "/openapi/v2/print/multi-color"
            | "/openapi/v1/image-to-3d" | "/openapi/v1/multi-image-to-3d" | "/openapi/v1/retexture"
    );
    if !allowed || !is_valid_task_id(&identity.task_uuid) {
        return Err(ProviderError::invalid_request("Meshy task identity is not allowlisted."));
    }
    Ok(if identity.subscription_key == MESHY_CREATIVE_LAB_ENDPOINT {
        MESHY_CREATIVE_LAB_ENDPOINT
    } else {
        MESHY_TASKS_ENDPOINT
    })
}

fn map_meshy_failure(
    status: u16,
    payload: &Map<String, Value>,
    api_key: &str,
    retry_after: Option<&str>,
) -> ProviderError {
    let raw_code =
        bounded_str(payload.get("code"), 120).or_else(|| bounded_str(payload.get("error"), 120));
    let raw_type = bounded_str(payload.get("type"), 120);
    let raw_msg = bounded_str(payload.get("message"), 300)
        .or_else(|| raw_code.clone())
        .unwrap_or_else(|| format!("Meshy rejected the request with HTTP {status}."));
    let safe_code = raw_code
        .as_deref()
        .or(raw_type.as_deref())
        .map(|c| redact_sensitive_message(c, api_key).chars().take(120).collect::<String>());
    let known_type = matches!(
        raw_type.as_deref(),
        Some(
            "invalid_input"
                | "timeout"
                | "service_unavailable"
                | "server_error"
                | "authentication_error"
                | "insufficient_credits"
                | "permission_denied"
                | "not_found"
                | "conflict"
                | "rate_limited"
        )
    );
    if raw_type.as_deref() == Some("authentication_error")
        || matches!(raw_code.as_deref(), Some("api_key_missing" | "api_key_invalid"))
        || (!known_type && status == 401)
    {
        return ProviderError {
            code: "authentication",
            message: "Meshy 3D authentication failed.".into(),
            retryable: false,
            response_status: Some(status),
            retry_after_ms: None,
            provider_code: safe_code,
        };
    }
    if raw_type.as_deref() == Some("rate_limited")
        || matches!(
            raw_code.as_deref(),
            Some(
                "rate_limit_exceeded"
                    | "pending_task_limit_reached"
                    | "concurrent_task_limit_reached"
            )
        )
        || (!known_type && status == 429)
    {
        return ProviderError {
            code: "rate-limited",
            message: "Meshy 3D rate limit was reached.".into(),
            retryable: true,
            response_status: Some(status),
            retry_after_ms: parse_retry_after_ms(retry_after),
            provider_code: safe_code,
        };
    }
    if matches!(raw_type.as_deref(), Some("server_error" | "service_unavailable"))
        || matches!(raw_code.as_deref(), Some("internal_error" | "service_unavailable"))
        || (!known_type && status >= 500)
    {
        return ProviderError {
            code: "provider-unavailable",
            message: "Meshy 3D is temporarily unavailable.".into(),
            retryable: true,
            response_status: Some(status),
            retry_after_ms: parse_retry_after_ms(retry_after),
            provider_code: safe_code,
        };
    }
    ProviderError {
        code: "provider-rejected",
        message: redact_sensitive_message(&raw_msg, api_key),
        retryable: false,
        response_status: Some(status),
        retry_after_ms: parse_retry_after_ms(retry_after),
        provider_code: safe_code,
    }
}

fn meshy_json_request(
    state: &CoreState,
    key: &str,
    method: &str,
    endpoint: &str,
    body: Option<Value>,
) -> Result<MeshyJsonResponse, ProviderError> {
    let mut headers = vec![
        ("Authorization".into(), format!("Bearer {key}")),
        ("Accept".into(), "application/json".into()),
    ];
    let payload_bytes = if let Some(v) = body {
        headers.push(("Content-Type".into(), "application/json".into()));
        Some(Bytes::from(serde_json::to_vec(&v).unwrap_or_default()))
    } else {
        None
    };
    let max_redirs = if method == "GET" { MAX_REDIRECTS } else { 0 };
    let res = execute_with_redirects(
        state,
        method,
        &format!("{MESHY_BASE_URL}{endpoint}"),
        headers,
        payload_bytes,
        max_redirs,
        Some(MESHY_HOST),
        true,
        MAX_JSON_RESPONSE_BYTES,
        "Meshy 3D request",
    )?;
    let retry_after = res.header("retry-after").map(String::from);
    let payload = parse_json_map(&res.body, res.status, "Meshy 3D")?;
    Ok(MeshyJsonResponse {
        status: res.status,
        retry_after,
        payload,
    })
}

fn meshy_texture_opts(
    options: &Map<String, Value>,
    mode: &str,
    ai_model: &str,
) -> Result<(String, bool), ProviderError> {
    let default_tex = if ai_model == "latest" || ai_model == "meshy-6" {
        "meshy-7"
    } else {
        ai_model
    };
    let model = options
        .get("textureModel")
        .and_then(Value::as_str)
        .unwrap_or(default_tex);
    if !matches!(model, "meshy-7" | "meshy-n1" | "meshy-6-lite") {
        return Err(ProviderError::invalid_request(
            "Unsupported Meshy texture_model option.",
        ));
    }
    let material = options.get("material").and_then(Value::as_str);
    if mode == "multiview-to-3d" && model == "meshy-6-lite" {
        return Err(ProviderError::invalid_request(
            "Meshy multi-image textures require meshy-7 or meshy-n1.",
        ));
    }
    if model == "meshy-n1" {
        if matches!(material, Some("PBR" | "Hybrid" | "All")) {
            return Err(ProviderError::invalid_request(
                "Meshy N1 does not support PBR materials.",
            ));
        }
        if mode != "texture-only"
            && options.get("meshMode").and_then(Value::as_str) == Some("Quad")
        {
            return Err(ProviderError::invalid_request(
                "Meshy N1 textures require triangle geometry.",
            ));
        }
    }
    let img_gen = matches!(mode, "image-to-3d" | "multiview-to-3d");
    let enable_pbr = model != "meshy-n1"
        && material != Some("Shaded")
        && (!img_gen || material != Some("None"));
    Ok((model.to_string(), enable_pbr))
}

fn meshy_submit(
    state: &CoreState,
    api_key: &str,
    input: &Validated3dCreateInput,
) -> Result<ProviderSubmission, ProviderError> {
    let key = strip_meshy_key(api_key);
    let opts = &input.options;
    let requested_model = opts
        .get("aiModel")
        .or_else(|| opts.get("meshyAiModel"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty());
    let ai_model = match requested_model {
        None => "latest",
        Some(m @ ("meshy-t2" | "meshy-t2.5" | "meshy-6" | "meshy-7" | "meshy-7.1" | "latest")) => m,
        Some(_) => {
            return Err(ProviderError::invalid_request(
                "Unsupported Meshy ai_model option.",
            ))
        }
    };
    let use_stable = requested_model.is_none();
    let total_bytes: usize = input.images.iter().map(|i| i.bytes.len()).sum::<usize>()
        + input.model.as_ref().map_or(0, |m| m.bytes.len());
    if total_bytes > STUDIO_3D_INLINE_INPUT_MAX_BYTES {
        return Err(ProviderError::invalid_request(
            "Total Meshy 3D input payload exceeds the 10 MiB limit.",
        ));
    }
    for img in &input.images {
        if !img.mime_type.to_ascii_lowercase().starts_with("image/") {
            return Err(ProviderError::invalid_request(
                "Meshy image input must be an image.",
            ));
        }
    }
    if let Some(m) = &input.model {
        validate_glb_v2(&m.bytes).map_err(ProviderError::invalid_request)?;
    }

    let topology = if opts.get("meshMode").and_then(Value::as_str) == Some("Quad") {
        "quad"
    } else {
        "triangle"
    };
    let remove_lighting = opts
        .get("removeLighting")
        .and_then(Value::as_bool)
        .or_else(|| opts.get("textureDelight").and_then(Value::as_bool))
        .unwrap_or(true);
    let pose_mode = match opts.get("poseMode").and_then(Value::as_str) {
        Some("t-pose") => Some("t-pose"),
        Some("a-pose") => Some("a-pose"),
        _ => match opts.get("pose").and_then(Value::as_str) {
            Some("T-Pose") => Some("t-pose"),
            Some("A-Pose") => Some("a-pose"),
            _ if opts.get("taPose") == Some(&Value::Bool(true)) => Some("t-pose"),
            _ => None,
        },
    };
    let is_refine = input.mode == "text-to-3d"
        && (opts.get("meshyTextMode").and_then(Value::as_str) == Some("refine")
            || opts.get("previewTaskId").and_then(Value::as_str).is_some());
    let should_texture = input.mode == "texture-only"
        || is_refine
        || if input.mode == "text-to-3d" {
            opts.get("shouldTexture") == Some(&Value::Bool(true))
        } else {
            opts.get("shouldTexture") != Some(&Value::Bool(false))
        };
    let texture = if should_texture {
        Some(meshy_texture_opts(
            opts,
            &input.mode,
            if input.mode == "texture-only" {
                ai_model
            } else {
                "latest"
            },
        )?)
    } else {
        None
    };

    let formats = json!(["glb", "usdz", "fbx", "obj", "stl"]);
    let geom_model = if matches!(ai_model, "meshy-t2" | "meshy-t2.5") {
        ai_model
    } else if matches!(
        opts.get("modelType").and_then(Value::as_str),
        Some("smart-topology" | "lowpoly")
    ) {
        "meshy-t2.5"
    } else if use_stable || ai_model == "meshy-7" {
        "meshy-7.1"
    } else {
        ai_model
    };

    let (endpoint, mut body) = match input.mode.as_str() {
        "text-to-3d" if is_refine => {
            let preview_id = opts
                .get("previewTaskId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| is_valid_task_id(s))
                .ok_or_else(|| {
                    ProviderError::invalid_request("Meshy refine requires a valid previewTaskId.")
                })?;
            let prompt = opts
                .get("texturePrompt")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .or_else(|| input.prompt.clone())
                .ok_or_else(|| {
                    ProviderError::invalid_request("Meshy refine requires a texture prompt.")
                })?;
            if prompt.chars().count() > 800 {
                return Err(ProviderError::invalid_request(
                    "Meshy prompts must be at most 800 characters.",
                ));
            }
            let mut m = Map::new();
            m.insert("input_task_id".into(), json!(preview_id));
            m.insert("texture_prompt".into(), json!(prompt));
            m.insert("uv_mode".into(), json!("auto"));
            m.insert("target_formats".into(), formats);
            m.insert("remove_lighting".into(), json!(remove_lighting));
            ("/openapi/v2/retexture", m)
        }
        "text-to-3d" => {
            let prompt = input.prompt.as_deref().unwrap_or("");
            if prompt.is_empty() || prompt.chars().count() > 800 {
                return Err(ProviderError::invalid_request(
                    "Meshy prompts must be 1..=800 characters.",
                ));
            }
            let mut m = Map::new();
            m.insert("prompt".into(), json!(prompt));
            m.insert("should_texture".into(), json!(should_texture));
            m.insert("target_formats".into(), formats);
            m.insert("ai_model".into(), json!(geom_model));
            m.insert("topology".into(), json!(topology));
            if let Some(fc) = opts.get("targetFaceCount").and_then(Value::as_u64) {
                m.insert("target_polycount".into(), json!(fc));
            }
            if let Some(pm) = pose_mode {
                m.insert("pose_mode".into(), json!(pm));
            }
            ("/openapi/v2/text-to-3d", m)
        }
        "image-to-3d" => {
            let img = input.images.first().ok_or_else(|| {
                ProviderError::invalid_request("Meshy image-to-3d requires an image.")
            })?;
            let mut m = Map::new();
            m.insert("image_url".into(), json!(to_data_uri(img)));
            m.insert("should_texture".into(), json!(should_texture));
            m.insert("target_formats".into(), formats);
            m.insert("ai_model".into(), json!(geom_model));
            m.insert("topology".into(), json!(topology));
            m.insert("remove_lighting".into(), json!(remove_lighting));
            if let Some(fc) = opts.get("targetFaceCount").and_then(Value::as_u64) {
                m.insert("target_polycount".into(), json!(fc));
            }
            if let Some(pm) = pose_mode {
                m.insert("pose_mode".into(), json!(pm));
            }
            ("/openapi/v2/image-to-3d", m)
        }
        "multiview-to-3d" => {
            if !(1..=4).contains(&input.images.len()) {
                return Err(ProviderError::invalid_request(
                    "Meshy multiview-to-3d requires between 1 and 4 view images.",
                ));
            }
            let urls: Vec<Value> = input.images.iter().map(|i| json!(to_data_uri(i))).collect();
            let mut m = Map::new();
            m.insert("image_urls".into(), Value::Array(urls));
            m.insert("should_texture".into(), json!(should_texture));
            m.insert("target_formats".into(), formats);
            m.insert("ai_model".into(), json!(geom_model));
            m.insert("topology".into(), json!(topology));
            m.insert("remove_lighting".into(), json!(remove_lighting));
            if let Some(pm) = pose_mode {
                m.insert("pose_mode".into(), json!(pm));
            }
            ("/openapi/v2/multi-image-to-3d", m)
        }
        "texture-only" => {
            let mut m = Map::new();
            if let Some(model) = &input.model {
                m.insert("model_url".into(), json!(to_data_uri(model)));
            } else {
                return Err(ProviderError::invalid_request(
                    "Meshy retexture requires model binary.",
                ));
            }
            if let Some(p) = opts
                .get("texturePrompt")
                .or_else(|| opts.get("textStylePrompt"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or(input.prompt.as_deref())
            {
                m.insert("texture_prompt".into(), json!(p));
            } else if let Some(img) = input.images.first() {
                m.insert("texture_image_url".into(), json!(to_data_uri(img)));
            } else {
                return Err(ProviderError::invalid_request(
                    "Meshy retexture requires texture_prompt or texture_image_url.",
                ));
            }
            m.insert("remove_lighting".into(), json!(remove_lighting));
            let uv_mode = if opts.get("enableOriginalUv") == Some(&Value::Bool(false)) {
                "regenerate"
            } else {
                "preserve"
            };
            m.insert("uv_mode".into(), json!(uv_mode));
            m.insert("target_formats".into(), formats);
            ("/openapi/v2/retexture", m)
        }
        _ => return Err(ProviderError::invalid_request("Unsupported Meshy mode.")),
    };
    if let Some((tm, epbr)) = texture {
        body.insert("texture_model".into(), json!(tm));
        body.insert("enable_pbr".into(), json!(epbr));
    }

    let resp = meshy_json_request(state, key, "POST", endpoint, Some(Value::Object(body)))?;
    if !(200..300).contains(&resp.status) {
        return Err(map_meshy_failure(
            resp.status,
            &resp.payload,
            key,
            resp.retry_after.as_deref(),
        ));
    }
    let raw_id = resp.payload.get("id").or_else(|| {
        if endpoint == "/openapi/v2/text-to-3d" {
            resp.payload.get("result")
        } else {
            None
        }
    });
    let task_uuid = bounded_str(raw_id, 128)
        .filter(|id| is_valid_task_id(id))
        .ok_or_else(|| {
            ProviderError::invalid_response(
                "Meshy 3D submission did not return a valid task id.",
                Some(resp.status),
            )
        })?;
    Ok(ProviderSubmission {
        identity: ProviderIdentity {
            provider_id: MESHY_3D_PROVIDER_ID.into(),
            request_id: input.request_id.clone(),
            task_uuid: task_uuid.clone(),
            subscription_key: endpoint.to_string(),
            job_uuids: vec![task_uuid],
        },
        provider_request_id: None,
    })
}

fn meshy_read_task(
    state: &CoreState,
    key: &str,
    identity: &ProviderIdentity,
) -> Result<(Map<String, Value>, &'static str, String), ProviderError> {
    let endpoint = meshy_task_endpoint(identity)?;
    let path = format!("{endpoint}/{}", percent_encode_component(&identity.task_uuid));
    let resp = meshy_json_request(state, key, "GET", &path, None)?;
    if !(200..300).contains(&resp.status) {
        return Err(map_meshy_failure(
            resp.status,
            &resp.payload,
            key,
            resp.retry_after.as_deref(),
        ));
    }
    let raw_status = bounded_str(resp.payload.get("status"), 64).unwrap_or_default();
    if endpoint == MESHY_TASKS_ENDPOINT
        && (resp.payload.get("id").and_then(Value::as_str) != Some(identity.task_uuid.as_str())
            || !matches!(
                raw_status.as_str(),
                "PENDING" | "IN_PROGRESS" | "SUCCEEDED" | "FAILED" | "CANCELED" | "CANCELLED"
            ))
    {
        return Err(ProviderError::invalid_response(
            "Meshy returned an invalid task identity or status.",
            Some(resp.status),
        ));
    }
    if matches!(raw_status.as_str(), "CANCELED" | "CANCELLED") {
        return Err(ProviderError {
            code: "cancelled",
            message: "Meshy 3D task was cancelled.".into(),
            retryable: false,
            response_status: None,
            retry_after_ms: None,
            provider_code: Some(raw_status),
        });
    }
    let upper = raw_status.to_ascii_uppercase();
    if matches!(upper.as_str(), "FAILED" | "EXPIRED") {
        let err_obj = resp.payload.get("task_error").and_then(Value::as_object);
        let msg = err_obj
            .and_then(|o| o.get("message"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| redact_sensitive_message(s, key))
            .unwrap_or_else(|| format!("Meshy 3D task ended with status: {raw_status}."));
        return Err(ProviderError {
            code: "generation-failed",
            message: msg,
            retryable: false,
            response_status: None,
            retry_after_ms: None,
            provider_code: Some(raw_status),
        });
    }
    Ok((resp.payload, endpoint, upper))
}

fn meshy_poll(
    state: &CoreState,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<ProviderPollResult, ProviderError> {
    let key = strip_meshy_key(api_key);
    let (_payload, _ep, upper) = meshy_read_task(state, key, identity)?;
    let state_enum = match upper.as_str() {
        "SUCCEEDED" | "COMPLETED" => ProviderPollState::Succeeded,
        "PENDING" | "QUEUED" => ProviderPollState::Queued,
        _ => ProviderPollState::Running,
    };
    Ok(ProviderPollResult {
        state: state_enum,
        terminal_reason: None,
    })
}

fn meshy_download(
    state: &CoreState,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<ProviderDownloadResult, ProviderError> {
    let key = strip_meshy_key(api_key);
    let (payload, endpoint, upper) = meshy_read_task(state, key, identity)?;
    if !matches!(upper.as_str(), "SUCCEEDED" | "COMPLETED") {
        return Err(ProviderError::invalid_response(
            "Meshy 3D task has not succeeded yet.",
            None,
        ));
    }
    let output = if endpoint == MESHY_TASKS_ENDPOINT {
        payload.get("output").and_then(Value::as_object)
    } else {
        payload
            .get("result")
            .and_then(Value::as_object)
            .or(Some(&payload))
    };
    let model_urls = output
        .and_then(|o| o.get("model_urls"))
        .and_then(Value::as_object);
    let glb_url = bounded_str(model_urls.and_then(|m| m.get("glb")), 2_048)
        .or_else(|| bounded_str(output.and_then(|o| o.get("rigged_character_glb_url")), 2_048))
        .or_else(|| bounded_str(output.and_then(|o| o.get("animation_glb_url")), 2_048))
        .or_else(|| {
            if endpoint == MESHY_TASKS_ENDPOINT {
                None
            } else {
                bounded_str(output.and_then(|o| o.get("model_url")), 2_048)
            }
        })
        .ok_or_else(|| {
            ProviderError::invalid_response(
                "Meshy 3D task output did not include a GLB download URL.",
                None,
            )
        })?;
    let safe = assert_safe_provider_url(&glb_url, None, "Meshy artifact URL", "invalid-response")?;
    let dl = execute_with_redirects(
        state,
        "GET",
        safe.as_str(),
        Vec::new(),
        None,
        MAX_REDIRECTS,
        None,
        true,
        STUDIO_3D_MAX_ARTIFACT_BYTES,
        "Meshy artifact download",
    )?;
    if !(200..300).contains(&dl.status) {
        return Err(ProviderError::unavailable(
            format!("Meshy 3D GLB download failed with HTTP {}.", dl.status),
            Some(dl.status),
        ));
    }
    validate_glb_v2(&dl.body).map_err(|m| ProviderError::invalid_response(m, Some(dl.status)))?;
    Ok(ProviderDownloadResult {
        bytes: dl.body.to_vec(),
        mime_type: "model/gltf-binary".into(),
    })
}

fn meshy_cancel(
    state: &CoreState,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<(), ProviderError> {
    let key = strip_meshy_key(api_key);
    let endpoint = meshy_task_endpoint(identity)?;
    let path = format!("{endpoint}/{}", percent_encode_component(&identity.task_uuid));
    let resp = meshy_json_request(state, key, "DELETE", &path, None)?;
    if (200..300).contains(&resp.status) {
        return Ok(());
    }
    if resp.status == 404
        && (endpoint != MESHY_TASKS_ENDPOINT
            || resp.payload.get("code").and_then(Value::as_str) == Some("task_not_found"))
    {
        return Ok(());
    }
    Err(map_meshy_failure(
        resp.status,
        &resp.payload,
        key,
        resp.retry_after.as_deref(),
    ))
}
