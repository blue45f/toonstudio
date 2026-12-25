#![forbid(unsafe_code)]
//! Tripo 3D v3(`/v3/files`, `/v3/generation/*`, `/v3/tasks/*`) 순수 Rust 공급자 프로토콜 구현.

use bytes::Bytes;
use serde_json::{json, Map, Value};

use super::super::CoreState;
use super::three_d_input::{
    validate_glb_v2, Validated3dCreateInput, ValidatedBinaryInput, STUDIO_3D_MAX_ARTIFACT_BYTES,
    TRIPO_3D_PROVIDER_ID,
};
use super::three_d_providers::{bounded_str, is_valid_task_id, parse_json_map};
use super::three_d_providers_http::{
    assert_safe_provider_url, execute_with_redirects, redact_sensitive_message, MultipartBuilder,
    ProviderDownloadResult, ProviderError, ProviderIdentity, ProviderPollResult, ProviderPollState,
    ProviderSubmission, MAX_JSON_RESPONSE_BYTES, MAX_REDIRECTS,
};
use crate::http_types::percent_encode_component;

const TRIPO_V3_PREFIX: &str = "tripo-v3:";

#[derive(Clone, Copy)]
struct TripoEndpoint {
    base: &'static str,
    host: &'static str,
}

const TRIPO_OPENAPI: TripoEndpoint = TripoEndpoint {
    base: "https://openapi.tripo3d.ai",
    host: "openapi.tripo3d.ai",
};
const TRIPO_LEGACY: TripoEndpoint = TripoEndpoint {
    base: "https://api.tripo3d.ai",
    host: "api.tripo3d.ai",
};

fn strip_tripo_key(api_key: &str) -> &str {
    let t = api_key.trim();
    t.strip_prefix("tripo:").map(str::trim).unwrap_or(t)
}

fn map_tripo_failure(status: u16, payload: &Map<String, Value>, api_key: &str) -> ProviderError {
    let tripo_code = payload.get("code").and_then(Value::as_i64);
    let raw_msg = redact_sensitive_message(
        &bounded_str(payload.get("message"), 240)
            .or_else(|| bounded_str(payload.get("suggestion"), 240))
            .unwrap_or_else(|| format!("Tripo 3D rejected the request with HTTP {status}.")),
        api_key,
    );
    if matches!(status, 401 | 403) {
        return ProviderError {
            code: "authentication",
            message: "Tripo 3D authentication failed.".into(),
            retryable: false,
            response_status: Some(status),
            retry_after_ms: None,
            provider_code: tripo_code.map(|c| c.to_string()),
        };
    }
    if status == 429 || tripo_code == Some(2000) {
        return ProviderError {
            code: "rate-limited",
            message: "Tripo 3D rate limit was reached.".into(),
            retryable: true,
            response_status: Some(429),
            retry_after_ms: None,
            provider_code: Some(tripo_code.unwrap_or(2000).to_string()),
        };
    }
    if status >= 500 || tripo_code == Some(1000) {
        return ProviderError::unavailable("Tripo 3D is temporarily unavailable.", Some(status));
    }
    ProviderError {
        code: "provider-rejected",
        message: raw_msg,
        retryable: false,
        response_status: Some(status),
        retry_after_ms: None,
        provider_code: tripo_code.map(|c| c.to_string()),
    }
}

fn tripo_request_json(
    state: &CoreState,
    key: &str,
    method: &str,
    ep: TripoEndpoint,
    path: &str,
    content_type: Option<String>,
    body: Option<Bytes>,
) -> Result<(u16, Map<String, Value>), ProviderError> {
    let mut headers = vec![
        ("Authorization".into(), format!("Bearer {key}")),
        ("Accept".into(), "application/json".into()),
    ];
    if let Some(ct) = content_type {
        headers.push(("Content-Type".into(), ct));
    }
    let max_redirs = if method == "GET" { MAX_REDIRECTS } else { 0 };
    let res = execute_with_redirects(
        state,
        method,
        &format!("{}{path}", ep.base),
        headers,
        body,
        max_redirs,
        Some(ep.host),
        true,
        MAX_JSON_RESPONSE_BYTES,
        "Tripo 3D request",
    )?;
    let map = parse_json_map(&res.body, res.status, "Tripo 3D")?;
    Ok((res.status, map))
}

fn tripo_upload_file(
    state: &CoreState,
    key: &str,
    img: &ValidatedBinaryInput,
) -> Result<String, ProviderError> {
    let mut mp = MultipartBuilder::new("ToonTripo");
    mp.file("file", &img.filename, &img.mime_type, &img.bytes);
    let (ct, bytes) = mp.finish();
    let (status, payload) =
        tripo_request_json(state, key, "POST", TRIPO_OPENAPI, "/v3/files", Some(ct), Some(bytes))?;
    if !(200..300).contains(&status)
        || payload
            .get("code")
            .and_then(Value::as_i64)
            .is_some_and(|c| c != 0)
    {
        return Err(map_tripo_failure(status, &payload, key));
    }
    payload
        .get("data")
        .and_then(|d| bounded_str(d.get("file_token"), 512))
        .ok_or_else(|| {
            ProviderError::invalid_response(
                "Tripo 3D upload did not return a file_token.",
                Some(status),
            )
        })
}

fn tripo_select_model(opts: &Map<String, Value>) -> Result<&'static str, ProviderError> {
    let req_m = opts
        .get("tripoModelVersion")
        .or_else(|| opts.get("tier"))
        .and_then(Value::as_str);
    if req_m == Some("v2.5-20250123") {
        return Err(ProviderError::invalid_request(
            "Tripo v2.5 was retired. Select v3.1 or a P-series model.",
        ));
    }
    Ok(match req_m {
        Some("P1-20260311") => "P1-20260311",
        Some("P2-20260801") => "P2-20260801",
        Some("v3.0-20250812") => "v3.0-20250812",
        _ => "v3.1-20260211",
    })
}

pub(super) fn tripo_submit(
    state: &CoreState,
    api_key: &str,
    input: &Validated3dCreateInput,
) -> Result<ProviderSubmission, ProviderError> {
    let key = strip_tripo_key(api_key);
    let opts = &input.options;
    if opts.get("meshMode").and_then(Value::as_str) == Some("Quad")
        || opts.get("quad") == Some(&Value::Bool(true))
    {
        return Err(ProviderError::invalid_request(
            "Tripo GLB generation requires meshMode Raw.",
        ));
    }
    let model = tripo_select_model(opts)?;
    let texture = opts.get("material").and_then(Value::as_str) != Some("None");
    let tex_q = if opts.get("textureResolution").and_then(Value::as_str) == Some("High")
        || opts.get("highDefinitionTexture") == Some(&Value::Bool(true))
    {
        "detailed"
    } else {
        "standard"
    };
    let mut base = Map::new();
    base.insert("model".into(), json!(model));
    base.insert("texture".into(), json!(texture));
    base.insert(
        "pbr".into(),
        json!(texture && opts.get("material").and_then(Value::as_str) != Some("Shaded")),
    );
    base.insert("texture_quality".into(), json!(tex_q));
    base.insert(
        "auto_size".into(),
        json!(opts.get("autoSize") != Some(&Value::Bool(false))),
    );
    if let Some(fc) = opts.get("targetFaceCount").and_then(Value::as_u64) {
        base.insert("face_limit".into(), json!(fc));
    }
    if let Some(sd) = opts.get("seed").and_then(Value::as_u64) {
        base.insert("model_seed".into(), json!(sd));
    }

    let (path, body) = match input.mode.as_str() {
        "text-to-3d" => {
            let prompt = input.prompt.as_deref().unwrap_or("");
            if prompt.is_empty() {
                return Err(ProviderError::invalid_request(
                    "Tripo text-to-3d requires a prompt.",
                ));
            }
            base.insert("prompt".into(), json!(prompt));
            ("/v3/generation/text-to-model", Value::Object(base))
        }
        "image-to-3d" => {
            let img = input.images.first().ok_or_else(|| {
                ProviderError::invalid_request("Tripo image-to-3d requires 1 image.")
            })?;
            let token = tripo_upload_file(state, key, img)?;
            base.insert("input".into(), json!(token));
            ("/v3/generation/image-to-model", Value::Object(base))
        }
        "multiview-to-3d" => {
            if !(2..=4).contains(&input.images.len()) {
                return Err(ProviderError::invalid_request(
                    "Tripo multiview-to-3d requires 2..=4 images.",
                ));
            }
            let view_order = ["front", "left", "back", "right"];
            let mut inputs_arr = Vec::with_capacity(input.images.len());
            for (idx, img) in input.images.iter().enumerate() {
                let tok = tripo_upload_file(state, key, img)?;
                let view = match img.label.as_deref() {
                    Some("F" | "front") => "front",
                    Some("L" | "left") => "left",
                    Some("B" | "back") => "back",
                    Some("R" | "right") => "right",
                    _ => view_order[idx],
                };
                inputs_arr.push(json!({ view: tok }));
            }
            base.insert("inputs".into(), Value::Array(inputs_arr));
            ("/v3/generation/multiview-to-model", Value::Object(base))
        }
        "texture-only" => {
            let orig = opts
                .get("originalModelTaskId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| is_valid_task_id(s))
                .ok_or_else(|| {
                    ProviderError::invalid_request(
                        "Tripo texture-only requires a valid options.originalModelTaskId.",
                    )
                })?;
            let mut m = Map::new();
            m.insert("input".into(), json!(orig));
            m.insert("model".into(), json!("v3.5-20260815"));
            m.insert("pbr".into(), json!(true));
            m.insert("texture_quality".into(), json!(tex_q));
            if let Some(p) = &input.prompt {
                m.insert("texture_prompt".into(), json!({ "text": p }));
            }
            ("/v3/models/texture", Value::Object(m))
        }
        _ => return Err(ProviderError::invalid_request("Unsupported Tripo mode.")),
    };

    let bytes = Bytes::from(serde_json::to_vec(&body).unwrap_or_default());
    let (status, payload) = tripo_request_json(
        state,
        key,
        "POST",
        TRIPO_OPENAPI,
        path,
        Some("application/json".into()),
        Some(bytes),
    )?;
    if !(200..300).contains(&status)
        || payload
            .get("code")
            .and_then(Value::as_i64)
            .is_some_and(|c| c != 0)
    {
        return Err(map_tripo_failure(status, &payload, key));
    }
    let data = payload.get("data").and_then(Value::as_object);
    let task_uuid = bounded_str(data.and_then(|d| d.get("task_id")), 128)
        .or_else(|| bounded_str(payload.get("task_id"), 128))
        .filter(|id| is_valid_task_id(id))
        .ok_or_else(|| {
            ProviderError::invalid_response(
                "Tripo 3D submission did not return a valid task_id.",
                Some(status),
            )
        })?;
    Ok(ProviderSubmission {
        identity: ProviderIdentity {
            provider_id: TRIPO_3D_PROVIDER_ID.into(),
            request_id: input.request_id.clone(),
            task_uuid: task_uuid.clone(),
            subscription_key: format!("{TRIPO_V3_PREFIX}{model}"),
            job_uuids: vec![task_uuid],
        },
        provider_request_id: None,
    })
}

fn tripo_read_task(
    state: &CoreState,
    key: &str,
    identity: &ProviderIdentity,
) -> Result<Map<String, Value>, ProviderError> {
    if !is_valid_task_id(&identity.task_uuid) {
        return Err(ProviderError::invalid_request(
            "Tripo 3D taskUuid is invalid.",
        ));
    }
    let v3 = identity.subscription_key.starts_with(TRIPO_V3_PREFIX);
    let (ep, prefix) = if v3 {
        (TRIPO_OPENAPI, "/v3/tasks/")
    } else {
        (TRIPO_LEGACY, "/v2/openapi/task/")
    };
    let path = format!("{prefix}{}", percent_encode_component(&identity.task_uuid));
    let (status, payload) = tripo_request_json(state, key, "GET", ep, &path, None, None)?;
    if !(200..300).contains(&status)
        || payload
            .get("code")
            .and_then(Value::as_i64)
            .is_some_and(|c| c != 0)
    {
        return Err(map_tripo_failure(status, &payload, key));
    }
    Ok(payload
        .get("data")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or(payload))
}

pub(super) fn tripo_poll(
    state: &CoreState,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<ProviderPollResult, ProviderError> {
    let key = strip_tripo_key(api_key);
    let data = tripo_read_task(state, key, identity)?;
    let raw_status = bounded_str(data.get("status"), 64).unwrap_or_else(|| "running".into());
    let lower = raw_status.to_ascii_lowercase();
    let state_enum = match lower.as_str() {
        "success" | "succeeded" | "completed" => ProviderPollState::Succeeded,
        "failed" | "banned" | "expired" | "cancelled" | "canceled" => ProviderPollState::Failed,
        "queued" | "pending" => ProviderPollState::Queued,
        _ => ProviderPollState::Running,
    };
    let terminal_reason = if state_enum == ProviderPollState::Failed {
        let msg = bounded_str(data.get("error_message"), 240)
            .or_else(|| bounded_str(data.get("message"), 240))
            .unwrap_or_else(|| format!("Tripo 3D task ended with status: {raw_status}."));
        Some(redact_sensitive_message(&msg, key))
    } else {
        None
    };
    Ok(ProviderPollResult {
        state: state_enum,
        terminal_reason,
    })
}

pub(super) fn tripo_download(
    state: &CoreState,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<ProviderDownloadResult, ProviderError> {
    let key = strip_tripo_key(api_key);
    let data = tripo_read_task(state, key, identity)?;
    let status_l = bounded_str(data.get("status"), 64)
        .unwrap_or_default()
        .to_ascii_lowercase();
    if data.get("files_expired") == Some(&Value::Bool(true))
        || !matches!(status_l.as_str(), "success" | "succeeded" | "completed")
    {
        return Err(ProviderError::invalid_response(
            "Tripo 3D output is not ready or expired.",
            None,
        ));
    }
    let out = data.get("output").and_then(Value::as_object);
    let res = data.get("result").and_then(Value::as_object);
    let glb_url = bounded_str(out.and_then(|o| o.get("model_url")), 2_048)
        .or_else(|| bounded_str(out.and_then(|o| o.get("pbr_model")), 2_048))
        .or_else(|| bounded_str(out.and_then(|o| o.get("model")), 2_048))
        .or_else(|| bounded_str(out.and_then(|o| o.get("base_model")), 2_048))
        .or_else(|| {
            bounded_str(
                res.and_then(|r| r.get("pbr_model")).and_then(|v| v.get("url")),
                2_048,
            )
        })
        .or_else(|| {
            bounded_str(
                res.and_then(|r| r.get("model")).and_then(|v| v.get("url")),
                2_048,
            )
        })
        .or_else(|| {
            bounded_str(
                res.and_then(|r| r.get("base_model")).and_then(|v| v.get("url")),
                2_048,
            )
        })
        .ok_or_else(|| {
            ProviderError::invalid_response(
                "Tripo 3D task output did not include a model URL.",
                None,
            )
        })?;
    let safe = assert_safe_provider_url(&glb_url, None, "Tripo artifact URL", "invalid-response")?;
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
        "Tripo artifact download",
    )?;
    if !(200..300).contains(&dl.status) {
        return Err(ProviderError::unavailable(
            format!("Tripo 3D GLB download failed with HTTP {}.", dl.status),
            Some(dl.status),
        ));
    }
    validate_glb_v2(&dl.body).map_err(|m| ProviderError::invalid_response(m, Some(dl.status)))?;
    Ok(ProviderDownloadResult {
        bytes: dl.body.to_vec(),
        mime_type: "model/gltf-binary".into(),
    })
}
