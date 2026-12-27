#![forbid(unsafe_code)]
//! VARCO 3D(`nc-openapi` | `studio`) 및 Hyper3D/Rodin 순수 Rust 공급자 프로토콜 구현.

use bytes::Bytes;
use serde_json::{json, Map, Value};

use super::super::CoreState;
use super::three_d_input::{
    validate_glb_v2, Validated3dCreateInput, HYPER3D_RODIN_PROVIDER_ID,
    STUDIO_3D_MAX_ARTIFACT_BYTES, VARCO_3D_PROVIDER_ID,
};
use super::three_d_providers_http::{
    assert_safe_provider_url, download_metered_model, execute_with_redirects, parse_retry_after_ms,
    redact_sensitive_message, MultipartBuilder, ProviderDownloadResult, ProviderError,
    ProviderIdentity, ProviderPollResult, ProviderPollState, ProviderSubmission,
    MAX_JSON_RESPONSE_BYTES, MAX_REDIRECTS,
};
use crate::http_types::percent_encode_component;

const VARCO_NC_BASE_URL: &str = "https://openapi.ai.nc.com";
const VARCO_NC_HOST: &str = "openapi.ai.nc.com";
const VARCO_STUDIO_BASE_URL: &str = "https://3d.varco.ai/api/rest/v1";
const VARCO_STUDIO_HOST: &str = "3d.varco.ai";

const HYPER3D_BASE_URL: &str = "https://api.hyper3d.com/api/v2";
const HYPER3D_HOST: &str = "api.hyper3d.com";

fn bounded_str(val: Option<&Value>, max: usize) -> Option<String> {
    let s = val?.as_str()?.trim();
    if s.is_empty() {
        None
    } else {
        Some(s.chars().take(max).collect())
    }
}

fn parse_json_obj(body: &[u8], status: u16, provider: &str) -> Result<Map<String, Value>, ProviderError> {
    if body.is_empty() || body.iter().all(|b| b.is_ascii_whitespace()) {
        return Ok(Map::new());
    }
    match serde_json::from_slice::<Value>(body) {
        Ok(Value::Object(m)) => Ok(m),
        Ok(other) => {
            let mut m = Map::new();
            m.insert("data".into(), other);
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

// ---------- VARCO 3D ----------

fn strip_varco_key(api_key: &str) -> &str {
    let t = api_key.trim();
    t.strip_prefix("varco:").map(str::trim).unwrap_or(t)
}

fn map_varco_failure(status: u16, payload: &Map<String, Value>, key: &str) -> ProviderError {
    let raw_msg = redact_sensitive_message(
        &bounded_str(payload.get("message"), 240)
            .or_else(|| bounded_str(payload.get("error"), 240))
            .unwrap_or_else(|| format!("VARCO 3D rejected the request with HTTP {status}.")),
        key,
    );
    let reason = payload.get("error").and_then(|error| error.get("code")).and_then(Value::as_str);
    if status == 402 || (status == 403 && matches!(reason, Some("DOWNLOAD_LIMIT_REACHED" | "PLAN_RESTRICTED" | "NO_WORKSPACE_PLAN"))) {
        let code = match (status, reason) {
            (402, _) => "credits-exhausted",
            (_, Some("DOWNLOAD_LIMIT_REACHED")) => "download-limit",
            _ => "plan-required",
        };
        return ProviderError {
            code,
            message: "VARCO 3D 계정의 이용 한도를 확인해 주세요.".into(),
            retryable: false,
            response_status: Some(status),
            retry_after_ms: None,
            provider_code: Some(code.into()),
        };
    }
    if matches!(status, 401 | 403) {
        return ProviderError {
            code: "authentication",
            message: "VARCO 3D authentication failed.".into(),
            retryable: false,
            response_status: Some(status),
            retry_after_ms: None,
            provider_code: None,
        };
    }
    if status == 429 {
        return ProviderError {
            code: "rate-limited",
            message: "VARCO 3D rate limit was reached.".into(),
            retryable: true,
            response_status: Some(429),
            retry_after_ms: None,
            provider_code: None,
        };
    }
    if status >= 500 {
        return ProviderError::unavailable("VARCO 3D is temporarily unavailable.", Some(status));
    }
    ProviderError {
        code: "provider-rejected",
        message: raw_msg,
        retryable: false,
        response_status: Some(status),
        retry_after_ms: None,
        provider_code: None,
    }
}

// Studio REST는 파일을 먼저 올리고 확인된 저장 경로를 한 번의 모델 생성 요청에 묶는다.
fn post_studio_json(
    state: &CoreState,
    key: &str,
    path: &str,
    content_type: &str,
    body: Bytes,
) -> Result<Map<String, Value>, ProviderError> {
    let response = execute_with_redirects(
        state,
        "POST",
        &format!("{VARCO_STUDIO_BASE_URL}/{path}"),
        vec![
            ("Authorization".into(), format!("Bearer {key}")),
            ("Accept".into(), "application/json".into()),
            ("Content-Type".into(), content_type.into()),
        ],
        Some(body),
        0,
        Some(VARCO_STUDIO_HOST),
        true,
        MAX_JSON_RESPONSE_BYTES,
        "VARCO 3D Studio",
    )?;
    let payload = parse_json_obj(&response.body, response.status, "VARCO 3D Studio")?;
    if !(200..300).contains(&response.status) {
        return Err(map_varco_failure(response.status, &payload, key));
    }
    Ok(payload)
}

fn studio_object_path(url: &str) -> Option<&str> {
    let path = url.strip_prefix("https://3d.varco.ai").unwrap_or(url);
    let (id, ext) = path.strip_prefix("/api/objects/")?.split_once('.')?;
    (id.len() == 32
        && id.bytes().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        && matches!(ext, "png" | "jpg" | "jpeg" | "webp"))
        .then_some(path)
}

fn submit_studio_model(
    state: &CoreState,
    key: &str,
    input: &Validated3dCreateInput,
) -> Result<String, ProviderError> {
    let mut images = Map::new();
    for image in &input.images {
        let direction = if input.mode == "image-to-3d" {
            "front"
        } else {
            image.label.as_deref().ok_or_else(|| ProviderError::invalid_request("사진 방향을 지정해 주세요."))?
        };
        let upload = post_studio_json(
            state, key, "uploads", "application/octet-stream", Bytes::copy_from_slice(&image.bytes),
        )?;
        let path = upload.get("url").and_then(Value::as_str).and_then(studio_object_path)
            .ok_or_else(|| ProviderError::invalid_response("VARCO 3D 이미지 업로드 경로가 올바르지 않아요.", None))?;
        images.insert(direction.into(), Value::from(path));
    }
    let options = &input.options;
    let mesh = json!({
        "workspace": "personal",
        "images": images,
        "topology": if options.get("meshMode").and_then(Value::as_str) == Some("Quad") { "quad" } else { "tri" },
        "polygonCount": options.get("targetFaceCount"),
        "textureSize": options.get("textureResolution"),
        "usePbrTexture": options.get("material").and_then(Value::as_str) == Some("PBR"),
        "useTPoseEdit": options.get("pose").and_then(Value::as_str) == Some("T-pose"),
    });
    let payload = post_studio_json(
        state, key, "tasks/generate-textured-mesh", "application/json", Bytes::from(mesh.to_string()),
    )?;
    payload.get("id").and_then(Value::as_str)
        .filter(|id| !id.is_empty() && id.len() <= 240 && id.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-')))
        .map(str::to_owned)
        .ok_or_else(|| ProviderError::invalid_response("VARCO 3D가 작업 번호를 돌려주지 않았어요.", None))
}

pub(super) fn varco_submit(
    state: &CoreState,
    api_key: &str,
    input: &Validated3dCreateInput,
) -> Result<ProviderSubmission, ProviderError> {
    let key = strip_varco_key(api_key);
    super::three_d_model_views::validate_model_views(&input.mode, &input.images, &input.options)
        .map_err(ProviderError::invalid_request)?;
    let is_studio = input.options.get("surface").and_then(Value::as_str) == Some("studio");
    let (task_uuid, sub_key) = if is_studio {
        (submit_studio_model(state, key, input)?, "studio")
    } else {
        let Some(first_img) = input.images.first() else {
            return Err(ProviderError::invalid_request("기준 사진을 한 장 지정해 주세요."));
        };
        let face_type = if input.options.get("meshMode").and_then(Value::as_str) == Some("Quad") {
            "quad"
        } else {
            "tri"
        };
        let face_num = input.options.get("targetFaceCount").and_then(Value::as_u64).unwrap_or(300_000);
        let gen_tex = if input.options.get("material").and_then(Value::as_str) == Some("None") {
            "false"
        } else {
            "true"
        };
        let seed = input
            .options
            .get("seed")
            .and_then(Value::as_u64)
            .map(|n| n.to_string())
            .unwrap_or_else(|| "-1".into());
        let mut mp = MultipartBuilder::new("ToonVarcoNc");
        mp.file("image", &first_img.filename, &first_img.mime_type, &first_img.bytes);
        mp.field("target_face_type", face_type);
        mp.field("target_face_num", &face_num.to_string());
        mp.field("generate_texture", gen_tex);
        mp.field("seed", &seed);
        let (ct, body) = mp.finish();
        let res = execute_with_redirects(
            state, "POST", &format!("{VARCO_NC_BASE_URL}/3d/varco/v1/image-to-3d"),
            vec![
                ("OPENAPI_KEY".into(), key.into()),
                ("Accept".into(), "application/json".into()),
                ("Content-Type".into(), ct),
            ],
            Some(body), 0, Some(VARCO_NC_HOST), true, MAX_JSON_RESPONSE_BYTES, "VARCO 3D submit",
        )?;
        let payload = parse_json_obj(&res.body, res.status, "VARCO 3D")?;
        if !(200..300).contains(&res.status) {
            return Err(map_varco_failure(res.status, &payload, key));
        }
        let id = bounded_str(payload.get("requestId"), 240)
            .or_else(|| bounded_str(payload.get("taskId"), 240))
            .ok_or_else(|| ProviderError::invalid_response(
                "VARCO 3D submission did not return a task identifier.", Some(res.status),
            ))?;
        (id, "nc-openapi")
    };
    Ok(ProviderSubmission {
        identity: ProviderIdentity {
            provider_id: VARCO_3D_PROVIDER_ID.into(),
            request_id: input.request_id.clone(),
            task_uuid: task_uuid.clone(),
            subscription_key: sub_key.into(),
            job_uuids: vec![task_uuid],
        },
        provider_request_id: None,
    })
}

fn varco_get_json(
    state: &CoreState,
    key: &str,
    url: &str,
    host: &str,
    is_studio: bool,
) -> Result<Map<String, Value>, ProviderError> {
    let auth_hdr = if is_studio {
        ("Authorization".to_string(), format!("Bearer {key}"))
    } else {
        ("OPENAPI_KEY".to_string(), key.to_string())
    };
    let res = execute_with_redirects(
        state,
        "GET",
        url,
        vec![auth_hdr, ("Accept".into(), "application/json".into())],
        None,
        0,
        Some(host),
        true,
        MAX_JSON_RESPONSE_BYTES,
        "VARCO 3D query",
    )?;
    let payload = parse_json_obj(&res.body, res.status, "VARCO 3D")?;
    if !(200..300).contains(&res.status) {
        return Err(map_varco_failure(res.status, &payload, key));
    }
    Ok(payload)
}

pub(super) fn varco_poll(
    state: &CoreState,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<ProviderPollResult, ProviderError> {
    let key = strip_varco_key(api_key);
    let is_studio = identity.subscription_key.starts_with("studio");
    let enc_id = percent_encode_component(&identity.task_uuid);
    let (url, host) = if is_studio {
        (format!("{VARCO_STUDIO_BASE_URL}/tasks/{enc_id}"), VARCO_STUDIO_HOST)
    } else {
        (format!("{VARCO_NC_BASE_URL}/inference/result/{enc_id}"), VARCO_NC_HOST)
    };
    let payload = varco_get_json(state, key, &url, host, is_studio)?;
    if is_studio && payload.get("id").and_then(Value::as_str) != Some(identity.task_uuid.as_str()) {
        return Err(ProviderError::invalid_response(
            "VARCO 3D가 다른 작업의 상태를 반환했어요.", None,
        ));
    }
    let raw_status = bounded_str(payload.get("status"), 64).unwrap_or_else(|| "running".into());
    let has_url = bounded_str(payload.get("model_url"), 2_048).is_some()
        || bounded_str(payload.get("glbUrl"), 2_048).is_some();
    let upper = raw_status.to_ascii_uppercase();
    let state_enum = match upper.as_str() {
        "FAILED" | "ERROR" | "CANCELLED" | "CANCELED" | "DELETED" => ProviderPollState::Failed,
        "COMPLETED" => ProviderPollState::Succeeded,
        "DONE" | "SUCCEEDED" | "SUCCESS" if !is_studio => ProviderPollState::Succeeded,
        _ if !is_studio && has_url => ProviderPollState::Succeeded,
        "PENDING" => ProviderPollState::Queued,
        "QUEUED" if !is_studio => ProviderPollState::Queued,
        "IN_PROGRESS" => ProviderPollState::Running,
        _ if is_studio => return Err(ProviderError::invalid_response("VARCO 3D 작업 상태가 올바르지 않아요.", None)),
        _ => ProviderPollState::Running,
    };
    let terminal_reason = if state_enum == ProviderPollState::Failed {
        let msg = bounded_str(payload.get("errorMessage"), 240)
            .or_else(|| bounded_str(payload.get("error"), 240))
            .unwrap_or_else(|| "VARCO 3D generation failed.".into());
        Some(redact_sensitive_message(&msg, key))
    } else {
        None
    };
    Ok(ProviderPollResult {
        state: state_enum,
        terminal_reason,
    })
}

pub(super) fn varco_download(
    state: &CoreState,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<ProviderDownloadResult, ProviderError> {
    let key = strip_varco_key(api_key);
    let is_studio = identity.subscription_key.starts_with("studio");
    let enc_id = percent_encode_component(&identity.task_uuid);
    let dl = if is_studio {
        // 완료된 작업만 요청한다. 공식 파일 응답은 CDN으로 한 번 이동하며 인증 헤더를 전달하지 않는다.
        download_metered_model(
            state,
            &format!("{VARCO_STUDIO_BASE_URL}/tasks/{enc_id}/model?format=glb&pivotToBottom=true"),
            VARCO_STUDIO_HOST,
            vec![
                ("Authorization".into(), format!("Bearer {key}")),
                ("Accept-Encoding".into(), "identity".into()),
            ],
            STUDIO_3D_MAX_ARTIFACT_BYTES,
        )?
    } else {
        let meta_url = format!("{VARCO_NC_BASE_URL}/inference/result/{enc_id}");
        let payload = varco_get_json(state, key, &meta_url, VARCO_NC_HOST, false)?;
        let glb_url = bounded_str(payload.get("glbUrl"), 2_048)
            .or_else(|| bounded_str(payload.get("model_url"), 2_048))
            .ok_or_else(|| {
                ProviderError::invalid_response("VARCO 3D download response omitted GLB URL.", None)
            })?;
        let safe = assert_safe_provider_url(&glb_url, None, "VARCO artifact URL", "invalid-response")?;
        // NC 다운로드는 리다이렉트 0회 강제
        execute_with_redirects(
            state,
            "GET",
            safe.as_str(),
            Vec::new(),
            None,
            0,
            None,
            true,
            STUDIO_3D_MAX_ARTIFACT_BYTES,
            "VARCO artifact download",
        )?
    };
    if !(200..300).contains(&dl.status) {
        let body = dl.body.get(..dl.body.len().min(MAX_JSON_RESPONSE_BYTES)).unwrap_or_default();
        let payload = parse_json_obj(body, dl.status, "VARCO 3D")?;
        return Err(map_varco_failure(dl.status, &payload, key));
    }
    validate_glb_v2(&dl.body).map_err(|m| ProviderError::invalid_response(m, Some(dl.status)))?;
    Ok(ProviderDownloadResult {
        bytes: dl.body.to_vec(),
        mime_type: "model/gltf-binary".into(),
    })
}

// ---------- Hyper3D / Rodin ----------

fn map_hyper3d_failure(
    status: u16,
    payload: &Map<String, Value>,
    retry_after: Option<&str>,
    key: &str,
) -> ProviderError {
    let err_code = bounded_str(payload.get("error"), 120)
        .map(|s| redact_sensitive_message(&s, key));
    let ra_ms = parse_retry_after_ms(retry_after);
    if matches!(status, 401 | 403) {
        return ProviderError {
            code: "authentication",
            message: "Hyper3D authentication failed.".into(),
            retryable: false,
            response_status: Some(status),
            retry_after_ms: None,
            provider_code: err_code,
        };
    }
    if status == 429 {
        return ProviderError {
            code: "rate-limited",
            message: "Hyper3D rate limit was reached.".into(),
            retryable: true,
            response_status: Some(429),
            retry_after_ms: ra_ms,
            provider_code: err_code,
        };
    }
    if status >= 500 {
        return ProviderError {
            code: "provider-unavailable",
            message: "Hyper3D is temporarily unavailable.".into(),
            retryable: true,
            response_status: Some(status),
            retry_after_ms: ra_ms,
            provider_code: err_code,
        };
    }
    ProviderError {
        code: "provider-rejected",
        message: format!("Hyper3D rejected the request with HTTP {status}."),
        retryable: false,
        response_status: Some(status),
        retry_after_ms: ra_ms,
        provider_code: err_code,
    }
}

fn check_hyper3d_body_error(payload: &Map<String, Value>, status: u16, key: &str) -> Result<(), ProviderError> {
    if let Some(code) = bounded_str(payload.get("error"), 120) {
        if !code.eq_ignore_ascii_case("none") {
            let safe = redact_sensitive_message(&code, key);
            return Err(ProviderError {
                code: "provider-rejected",
                message: format!("Hyper3D rejected the request ({safe})."),
                retryable: false,
                response_status: Some(status),
                retry_after_ms: None,
                provider_code: Some(safe),
            });
        }
    }
    Ok(())
}

fn append_opt_scalar(mp: &mut MultipartBuilder, opts: &Map<String, Value>, opt_key: &str, field: &str) {
    let Some(val) = opts.get(opt_key) else {
        return;
    };
    match val {
        Value::String(s) if !s.trim().is_empty() => mp.field(field, s.trim()),
        Value::Number(n) => mp.field(field, &n.to_string()),
        Value::Bool(b) => mp.field(field, if *b { "true" } else { "false" }),
        _ => {}
    }
}

pub(super) fn hyper3d_submit(
    state: &CoreState,
    api_key: &str,
    input: &Validated3dCreateInput,
) -> Result<ProviderSubmission, ProviderError> {
    let key = api_key.trim();
    let opts = &input.options;
    let mut mp = MultipartBuilder::new("ToonRodin");
    let path = if input.mode == "texture-only" {
        let img = input
            .images
            .first()
            .ok_or_else(|| ProviderError::invalid_request("Texture-only requires 1 image."))?;
        let model = input
            .model
            .as_ref()
            .ok_or_else(|| ProviderError::invalid_request("Texture-only requires a model."))?;
        mp.file("image", &img.filename, &img.mime_type, &img.bytes);
        mp.file("model", &model.filename, &model.mime_type, &model.bytes);
        if let Some(p) = &input.prompt {
            mp.field("prompt", p);
        }
        if let Some(mat) = opts.get("material").and_then(Value::as_str) {
            if !matches!(mat, "Hybrid" | "None") {
                mp.field("material", mat);
            }
        }
        append_opt_scalar(&mut mp, opts, "textureResolution", "resolution");
        append_opt_scalar(&mut mp, opts, "textureMode", "texture_mode");
        append_opt_scalar(&mut mp, opts, "seed", "seed");
        append_opt_scalar(&mut mp, opts, "highDefinitionTexture", "hd_texture");
        append_opt_scalar(&mut mp, opts, "textureDelight", "texture_delight");
        append_opt_scalar(&mut mp, opts, "geometryFormat", "geometry_file_format");
        "/rodin_texture_only"
    } else {
        for img in &input.images {
            mp.file("images", &img.filename, &img.mime_type, &img.bytes);
        }
        for img in &input.images {
            if let Some(lbl) = &img.label {
                mp.field("image_label", lbl);
            }
        }
        if let Some(p) = &input.prompt {
            mp.field("prompt", p);
        }
        let tier = opts
            .get("tier")
            .and_then(Value::as_str)
            .unwrap_or("Gen-2.5-Medium");
        mp.field("tier", tier);
        append_opt_scalar(&mut mp, opts, "meshMode", "mesh_mode");
        append_opt_scalar(&mut mp, opts, "quality", "quality");
        append_opt_scalar(&mut mp, opts, "targetFaceCount", "quality_override");
        append_opt_scalar(&mut mp, opts, "geometryFormat", "geometry_file_format");
        append_opt_scalar(&mut mp, opts, "material", "material");
        append_opt_scalar(&mut mp, opts, "textureMode", "texture_mode");
        append_opt_scalar(&mut mp, opts, "seed", "seed");
        append_opt_scalar(&mut mp, opts, "symmetry", "is_symmetric");
        append_opt_scalar(&mut mp, opts, "taPose", "TAPose");
        append_opt_scalar(&mut mp, opts, "preserveAlpha", "use_original_alpha");
        append_opt_scalar(&mut mp, opts, "highDefinitionTexture", "hd_texture");
        append_opt_scalar(&mut mp, opts, "ultraHighDefinitionTexture", "uhd_texture");
        if opts.get("highPack") == Some(&Value::Bool(true)) {
            mp.field("addons", "HighPack");
        }
        "/rodin"
    };
    let (ct, body) = mp.finish();
    let res = execute_with_redirects(
        state,
        "POST",
        &format!("{HYPER3D_BASE_URL}{path}"),
        vec![
            ("Authorization".into(), format!("Bearer {key}")),
            ("Content-Type".into(), ct),
        ],
        Some(body),
        0,
        Some(HYPER3D_HOST),
        true,
        MAX_JSON_RESPONSE_BYTES,
        "Hyper3D submit",
    )?;
    let payload = parse_json_obj(&res.body, res.status, "Hyper3D")?;
    if !(200..300).contains(&res.status) {
        return Err(map_hyper3d_failure(res.status, &payload, res.header("retry-after"), key));
    }
    check_hyper3d_body_error(&payload, res.status, key)?;
    let jobs = payload.get("jobs").and_then(Value::as_object);
    let task_uuid = bounded_str(payload.get("uuid"), 240);
    let sub_key = bounded_str(jobs.and_then(|j| j.get("subscription_key")), 512);
    let uuids: Vec<String> = jobs
        .and_then(|j| j.get("uuids"))
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|v| bounded_str(Some(v), 240)).collect())
        .unwrap_or_default();
    let (Some(task_uuid), Some(subscription_key)) = (task_uuid, sub_key) else {
        return Err(ProviderError::invalid_response(
            "Hyper3D submission response omitted task identities.",
            Some(res.status),
        ));
    };
    if uuids.is_empty() {
        return Err(ProviderError::invalid_response(
            "Hyper3D submission response omitted job uuids.",
            Some(res.status),
        ));
    }
    Ok(ProviderSubmission {
        identity: ProviderIdentity {
            provider_id: HYPER3D_RODIN_PROVIDER_ID.into(),
            request_id: input.request_id.clone(),
            task_uuid,
            subscription_key,
            job_uuids: uuids,
        },
        provider_request_id: None,
    })
}

fn hyper3d_post_json(
    state: &CoreState,
    key: &str,
    path: &str,
    body: Value,
) -> Result<Map<String, Value>, ProviderError> {
    let bytes = Bytes::from(serde_json::to_vec(&body).unwrap_or_default());
    let res = execute_with_redirects(
        state,
        "POST",
        &format!("{HYPER3D_BASE_URL}{path}"),
        vec![
            ("Authorization".into(), format!("Bearer {key}")),
            ("Content-Type".into(), "application/json".into()),
        ],
        Some(bytes),
        0,
        Some(HYPER3D_HOST),
        true,
        MAX_JSON_RESPONSE_BYTES,
        "Hyper3D query",
    )?;
    let payload = parse_json_obj(&res.body, res.status, "Hyper3D")?;
    if !(200..300).contains(&res.status) {
        return Err(map_hyper3d_failure(res.status, &payload, res.header("retry-after"), key));
    }
    check_hyper3d_body_error(&payload, res.status, key)?;
    Ok(payload)
}

pub(super) fn hyper3d_poll(
    state: &CoreState,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<ProviderPollResult, ProviderError> {
    let key = api_key.trim();
    let payload = hyper3d_post_json(
        state,
        key,
        "/status",
        json!({ "subscription_key": identity.subscription_key }),
    )?;
    let jobs = payload
        .get("jobs")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
        .ok_or_else(|| {
            ProviderError::invalid_response("Hyper3D status response omitted jobs.", None)
        })?;
    let mut statuses = Vec::with_capacity(jobs.len());
    for item in jobs {
        let st = bounded_str(item.get("status"), 80)
            .ok_or_else(|| ProviderError::invalid_response("Hyper3D returned invalid job status.", None))?;
        statuses.push(st.to_ascii_lowercase());
    }
    if statuses.iter().any(|s| matches!(s.as_str(), "failed" | "error")) {
        return Ok(ProviderPollResult {
            state: ProviderPollState::Failed,
            terminal_reason: Some("Hyper3D reported a failed generation job.".into()),
        });
    }
    if statuses.iter().all(|s| matches!(s.as_str(), "done" | "succeeded")) {
        return Ok(ProviderPollResult {
            state: ProviderPollState::Succeeded,
            terminal_reason: None,
        });
    }
    if statuses
        .iter()
        .all(|s| matches!(s.as_str(), "created" | "waiting" | "queued" | "pending"))
    {
        return Ok(ProviderPollResult {
            state: ProviderPollState::Queued,
            terminal_reason: None,
        });
    }
    if statuses.iter().any(|s| s.contains("texture")) {
        return Ok(ProviderPollResult {
            state: ProviderPollState::RunningTexture,
            terminal_reason: None,
        });
    }
    Ok(ProviderPollResult {
        state: ProviderPollState::Running,
        terminal_reason: None,
    })
}

pub(super) fn hyper3d_download(
    state: &CoreState,
    api_key: &str,
    identity: &ProviderIdentity,
) -> Result<ProviderDownloadResult, ProviderError> {
    let key = api_key.trim();
    let payload = hyper3d_post_json(
        state,
        key,
        "/download",
        json!({ "task_uuid": identity.task_uuid }),
    )?;
    let list = payload
        .get("list")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
        .ok_or_else(|| {
            ProviderError::invalid_response("Hyper3D returned no downloadable artifacts.", None)
        })?;
    let mut fallback_url: Option<String> = None;
    let mut glb_url: Option<String> = None;
    for entry in list {
        let Some(url) = bounded_str(entry.get("url"), 4_096) else {
            continue;
        };
        let name = bounded_str(entry.get("name"), 240).unwrap_or_default();
        if fallback_url.is_none() {
            fallback_url = Some(url.clone());
        }
        if name.to_ascii_lowercase().ends_with(".glb")
            || url.split('?').next().unwrap_or("").to_ascii_lowercase().ends_with(".glb")
        {
            glb_url = Some(url);
            break;
        }
    }
    let chosen = glb_url.or(fallback_url).ok_or_else(|| {
        ProviderError::invalid_response("Hyper3D returned an invalid artifact entry.", None)
    })?;
    let safe = assert_safe_provider_url(&chosen, None, "Hyper3D artifact URL", "invalid-response")?;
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
        "Hyper3D artifact download",
    )?;
    if !(200..300).contains(&dl.status) {
        return Err(ProviderError::unavailable(
            format!("Hyper3D GLB download failed with HTTP {}.", dl.status),
            Some(dl.status),
        ));
    }
    validate_glb_v2(&dl.body).map_err(|m| ProviderError::invalid_response(m, Some(dl.status)))?;
    Ok(ProviderDownloadResult {
        bytes: dl.body.to_vec(),
        mime_type: "model/gltf-binary".into(),
    })
}
