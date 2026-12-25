#![forbid(unsafe_code)]
//! 시나리오 런타임 SSRF 검증·3대 엔드포인트 프로브·ComfyUI 업로드/제출 클라이언트.

use bytes::Bytes;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;
use url::{Host, Url};

use super::super::CoreState;
use super::comfy_templates::{
    inspect_comfy_object_info, normalize_comfy_upload_file_name, parse_comfy_upload_response_payload,
};
use super::raster_inspector::{decode_canonical_base64, inspect_comfy_input_raster_bytes};
use super::types::{invalid_input, SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES};
use crate::crypto::random_uuid_v4;
use crate::outbound_http::{
    OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse, SystemOutboundHttpClient,
};
use crate::security_middleware::ApiError;

const RUNTIME_MAX_JSON_BYTES: usize = 2 * 1024 * 1024;
const MAX_LOOPBACK_CLIENT_CACHE: usize = 16;
static LOOPBACK_CLIENTS: OnceLock<Mutex<BTreeMap<String, Arc<SystemOutboundHttpClient>>>> =
    OnceLock::new();
const CUSTOM_EXTENSION_NODE_CLASSES: &[&str] = &[
    "ControlNetLoader",
    "LineArtPreprocessor",
    "ControlNetApplyAdvanced",
    "IPAdapterUnifiedLoaderFaceID",
    "IPAdapterFaceID",
    "UNETLoader",
    "Wan22ImageToVideoLatent",
    "SaveWEBM",
];

fn service_unavailable(code: &str, msg: &str) -> ApiError {
    ApiError::new(
        503,
        json!({ "statusCode": 503, "error": "Service Unavailable", "code": code, "message": msg }),
    )
}

fn is_loopback_host(host: &str) -> bool {
    let clean = host.trim_matches(|c| c == '[' || c == ']').trim_end_matches('.').to_ascii_lowercase();
    clean == "localhost" || clean == "127.0.0.1" || clean == "::1"
}

fn is_forbidden_ipv4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_broadcast()
        || ip.is_documentation()
        || ip.is_unspecified()
        || ip.is_multicast()
        || o[0] == 0
        || (o[0] == 100 && (o[1] & 0b1100_0000) == 64)
        || (o[0] == 192 && o[1] == 0 && o[2] == 0)
        || (o[0] == 198 && (o[1] == 18 || o[1] == 19))
        || o[0] >= 240
}

fn is_forbidden_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() || ip.is_unique_local() || ip.is_unicast_link_local() {
        return true;
    }
    if let Some(v4) = ip.to_ipv4() {
        return is_forbidden_ipv4(v4);
    }
    let s = ip.segments();
    if (s[0] == 0x0064 && s[1] == 0xff9b)
        || (s[0] == 0x0100 && s[1] == 0 && s[2] == 0 && s[3] == 0)
        || (s[0] == 0x2001 && (s[1] == 0x0db8 || s[1] == 0))
        || (s[0] & 0xffc0) == 0xfec0
    {
        return true;
    }
    if s[0] == 0x2002 {
        let embedded = Ipv4Addr::new((s[1] >> 8) as u8, (s[1] & 0xff) as u8, (s[2] >> 8) as u8, (s[2] & 0xff) as u8);
        return is_forbidden_ipv4(embedded);
    }
    false
}

fn is_public_host(parsed: &Url) -> bool {
    match parsed.host() {
        Some(Host::Ipv4(v4)) => !is_forbidden_ipv4(v4),
        Some(Host::Ipv6(v6)) => !is_forbidden_ipv6(v6),
        Some(Host::Domain(dom)) => {
            let lower = dom.trim_end_matches('.').to_ascii_lowercase();
            if lower.is_empty() || lower == "localhost" {
                return false;
            }
            if let Ok(ip) = lower.parse::<IpAddr>() {
                return match ip {
                    IpAddr::V4(v4) => !is_forbidden_ipv4(v4),
                    IpAddr::V6(v6) => !is_forbidden_ipv6(v6),
                };
            }
            ![".localhost", ".local", ".internal", ".lan", ".home", ".localdomain", ".test", ".invalid"]
                .iter()
                .any(|suf| lower.ends_with(suf))
        }
        None => false,
    }
}

pub(super) fn validate_scenario_runtime_base_url(
    raw_url: &str,
    is_production: bool,
    allow_local_inference: bool,
) -> Result<(String, bool), ApiError> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.len() > 2_048 {
        return Err(ApiError::bad_request("추론 서버 URL 형식이 올바르지 않아요."));
    }
    let parsed = Url::parse(trimmed)
        .map_err(|_| ApiError::bad_request("추론 서버 URL 형식이 올바르지 않아요."))?;
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err(ApiError::bad_request("추론 서버 URL에는 계정 정보나 쿼리·해시를 포함할 수 없어요."));
    }
    let host_str = parsed.host_str().unwrap_or("");
    let loopback = is_loopback_host(host_str);
    if loopback {
        if is_production || !allow_local_inference {
            return Err(ApiError::bad_request(
                "로컬 루프백 추론 서버는 개발 환경에서 STUDIO_ALLOW_LOCAL_INFERENCE=true 설정 시에만 허용돼요.",
            ));
        }
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(ApiError::bad_request("HTTP 또는 HTTPS 프로토콜만 지원해요."));
        }
    } else if parsed.scheme() != "https" || !is_public_host(&parsed) {
        return Err(ApiError::bad_request("원격 사내·클라우드 추론 서버는 HTTPS 주소만 바인딩할 수 있어요."));
    }
    let origin = parsed.origin().ascii_serialization();
    let path = parsed.path().trim_end_matches('/');
    Ok((format!("{origin}{path}"), loopback))
}

fn env_allow_local() -> bool {
    std::env::var("STUDIO_ALLOW_LOCAL_INFERENCE")
        .ok()
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("true"))
}

fn env_opt(name: &str) -> Option<String> {
    std::env::var(name).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

pub(super) fn cached_loopback_client(base_url: &str) -> Arc<SystemOutboundHttpClient> {
    let origin_key = Url::parse(base_url)
        .map(|u| u.origin().ascii_serialization())
        .unwrap_or_else(|_| base_url.to_string());
    let cache = LOOPBACK_CLIENTS.get_or_init(|| Mutex::new(BTreeMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(existing) = guard.get(&origin_key) {
            return Arc::clone(existing);
        }
    }
    let created = Arc::new(SystemOutboundHttpClient::with_trusted_origins([
        origin_key.as_str(),
    ]));
    if let Ok(mut guard) = cache.lock() {
        if let Some(existing) = guard.get(&origin_key) {
            return Arc::clone(existing);
        }
        if guard.len() >= MAX_LOOPBACK_CLIENT_CACHE {
            let _ = guard.pop_first();
        }
        guard.insert(origin_key, Arc::clone(&created));
    }
    created
}

pub(super) fn execute_runtime_http(
    state: &CoreState,
    base_url: &str,
    is_loopback: bool,
    req: &OutboundRequest,
) -> Result<OutboundResponse, OutboundError> {
    match state.outbound.execute(req) {
        Err(OutboundError::InvalidUrl(reason))
            if is_loopback && reason.contains("forbidden internal") =>
        {
            cached_loopback_client(base_url).execute(req)
        }
        other => other,
    }
}

pub(super) fn probe_all_configured_runtimes(state: &CoreState) -> Value {
    let is_prod = state.config.is_production();
    let allow_local = env_allow_local();
    let specs: [(&str, &str, &str, &str); 3] = [
        ("comfyui", "STUDIO_COMFYUI_API_URL", "STUDIO_COMFYUI_API_TOKEN", "/object_info"),
        ("llm", "STUDIO_INTERNAL_LLM_URL", "STUDIO_INTERNAL_LLM_TOKEN", "/models"),
        ("t2v", "STUDIO_INTERNAL_T2V_URL", "STUDIO_INTERNAL_T2V_TOKEN", "/system_stats"),
    ];
    let mut resolved = Vec::with_capacity(3);
    for (role, url_env, tok_env, probe_path) in specs {
        let parsed = match env_opt(url_env) {
            None => Ok(None),
            Some(raw) => validate_scenario_runtime_base_url(&raw, is_prod, allow_local).map(Some),
        };
        match parsed {
            Ok(endpoint) => resolved.push((role, endpoint, env_opt(tok_env), probe_path)),
            Err(err) => {
                let msg = err.body.get("message").and_then(Value::as_str).unwrap_or("런타임 환경변수 검증 실패");
                let failed: Vec<Value> = ["comfyui", "llm", "t2v"]
                    .iter()
                    .map(|r| json!({
                        "role": r, "configured": false, "origin": Value::Null, "reachable": false,
                        "latencyMs": Value::Null, "detailKo": msg, "discoveredModels": [],
                    }))
                    .collect();
                return json!({ "endpoints": failed });
            }
        }
    }
    let endpoints: Vec<Value> = resolved
        .into_iter()
        .map(|(role, endpoint, token, probe_path)| probe_single(state, role, endpoint, token.as_deref(), probe_path))
        .collect();
    json!({ "endpoints": endpoints })
}

fn probe_single(
    state: &CoreState,
    role: &str,
    endpoint: Option<(String, bool)>,
    token: Option<&str>,
    probe_path: &str,
) -> Value {
    let Some((base_url, is_loopback)) = endpoint else {
        return json!({
            "role": role, "configured": false, "origin": Value::Null, "reachable": false,
            "latencyMs": Value::Null,
            "detailKo": "서버 환경변수가 아직 지정되지 않았어요. 브라우저 직접 연결 바에서 즉시 바인딩할 수 있어요.",
            "discoveredModels": [],
        });
    };
    let mut headers = vec![("Accept".to_string(), "application/json".to_string())];
    if let Some(tok) = token {
        headers.push(("Authorization".to_string(), format!("Bearer {tok}")));
    }
    let started = Instant::now();
    let res = execute_runtime_http(
        state,
        &base_url,
        is_loopback,
        &OutboundRequest {
            method: "GET".into(),
            url: format!("{base_url}{probe_path}"),
            headers,
            body: None,
            timeout_ms: 8_000,
            max_response_bytes: RUNTIME_MAX_JSON_BYTES,
        },
    );
    let latency_ms = started.elapsed().as_millis() as u64;
    let Ok(resp) = res else {
        return json!({
            "role": role, "configured": true, "origin": base_url, "reachable": false,
            "latencyMs": Value::Null,
            "detailKo": "추론 서버에 연결하지 못했어요. 서버 기동 여부와 포트를 확인해 주세요.",
            "discoveredModels": [],
        });
    };
    if !(200..300).contains(&resp.status) {
        return json!({
            "role": role, "configured": true, "origin": base_url, "reachable": false,
            "latencyMs": latency_ms,
            "detailKo": format!("추론 서버가 HTTP {} 상태를 반환했어요.", resp.status),
            "discoveredModels": [],
        });
    }
    let Ok(data) = serde_json::from_slice::<Value>(&resp.body) else {
        return json!({
            "role": role, "configured": true, "origin": base_url, "reachable": false,
            "latencyMs": Value::Null,
            "detailKo": "추론 서버에 연결하지 못했어요. 서버 기동 여부와 포트를 확인해 주세요.",
            "discoveredModels": [],
        });
    };
    let models = extract_models_from_probe(role, &data, 20);
    if role == "comfyui" {
        let insp = inspect_comfy_object_info(&data);
        return json!({
            "role": role, "configured": true, "origin": base_url, "reachable": true,
            "latencyMs": latency_ms, "detailKo": format!("연결 정상 ({latency_ms}ms)"),
            "discoveredModels": models,
            "controlNetModels": insp.control_nets,
            "wanUnetModels": insp.wan_unets,
            "comfyTemplates": Value::Object(insp.templates),
        });
    }
    json!({
        "role": role, "configured": true, "origin": base_url, "reachable": true,
        "latencyMs": latency_ms, "detailKo": format!("연결 정상 ({latency_ms}ms)"),
        "discoveredModels": models,
    })
}

fn extract_models_from_probe(role: &str, data: &Value, max: usize) -> Vec<String> {
    let Some(obj) = data.as_object() else { return Vec::new(); };
    if role == "llm" {
        return obj.get("data").and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|v| v.get("id").and_then(Value::as_str)).filter(|s| !s.is_empty() && s.len() <= 200).take(max).map(str::to_string).collect())
            .unwrap_or_default();
    }
    if role == "comfyui" {
        return obj.get("CheckpointLoaderSimple")
            .and_then(|n| n.get("input")).and_then(|i| i.get("required")).and_then(|r| r.get("ckpt_name"))
            .and_then(Value::as_array).and_then(|a| a.first()).and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).filter(|s| !s.is_empty() && s.len() <= 200).take(max).map(str::to_string).collect())
            .unwrap_or_default();
    }
    Vec::new()
}

pub(super) fn upload_comfy_input_image(
    state: &CoreState,
    raw_file_name: &str,
    image_base64: &str,
) -> Result<Value, ApiError> {
    let bytes = decode_canonical_base64(image_base64)
        .filter(|b| !b.is_empty() && b.len() <= SCENARIO_COMFY_SERVER_IMAGE_MAX_BYTES)
        .ok_or_else(|| invalid_input("이미지는 8MiB 이하의 올바른 base64로 보내 주세요."))?;
    let inspected = inspect_comfy_input_raster_bytes(&bytes).map_err(invalid_input)?;
    let tag: String = random_uuid_v4().chars().take(8).collect();
    let upload_name = normalize_comfy_upload_file_name(raw_file_name, inspected.mime, &tag)
        .map_err(|_| invalid_input("업로드 이미지 파일명을 확인해 주세요."))?;
    let Some(raw_url) = env_opt("STUDIO_COMFYUI_API_URL") else {
        return Err(service_unavailable("SCENARIO_RUNTIME_UNCONFIGURED", "서버 ComfyUI 주소가 설정되지 않았어요."));
    };
    let (base_url, is_loopback) =
        validate_scenario_runtime_base_url(&raw_url, state.config.is_production(), env_allow_local())?;
    let boundary = format!("----ToonComfy{}", random_uuid_v4().replace('-', ""));
    let mut mp = Vec::with_capacity(bytes.len() + 512);
    mp.extend_from_slice(format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{upload_name}\"\r\nContent-Type: {}\r\n\r\n",
        inspected.mime
    ).as_bytes());
    mp.extend_from_slice(&bytes);
    mp.extend_from_slice(format!(
        "\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"type\"\r\n\r\ninput\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"overwrite\"\r\n\r\nfalse\r\n--{boundary}--\r\n"
    ).as_bytes());
    let mut headers = vec![
        ("Accept".to_string(), "application/json".to_string()),
        ("Content-Type".to_string(), format!("multipart/form-data; boundary={boundary}")),
    ];
    if let Some(tok) = env_opt("STUDIO_COMFYUI_API_TOKEN") {
        headers.push(("Authorization".to_string(), format!("Bearer {tok}")));
    }
    let res = execute_runtime_http(
        state,
        &base_url,
        is_loopback,
        &OutboundRequest {
            method: "POST".into(),
            url: format!("{base_url}/upload/image"),
            headers,
            body: Some(Bytes::from(mp)),
            timeout_ms: 15_000,
            max_response_bytes: RUNTIME_MAX_JSON_BYTES,
        },
    )
    .map_err(|_| service_unavailable("SCENARIO_RUNTIME_UNAVAILABLE", "ComfyUI에 이미지를 전송하지 못했어요."))?;
    if !(200..300).contains(&res.status) {
        return Err(service_unavailable("SCENARIO_RUNTIME_UNAVAILABLE", &format!("ComfyUI 이미지 업로드가 거절됐어요 (HTTP {}).", res.status)));
    }
    let payload: Value = serde_json::from_slice(&res.body)
        .map_err(|_| service_unavailable("SCENARIO_RUNTIME_UNAVAILABLE", "ComfyUI 업로드 응답을 읽지 못했어요."))?;
    let saved_name = parse_comfy_upload_response_payload(&payload)
        .map_err(|m| service_unavailable("SCENARIO_RUNTIME_UNAVAILABLE", m))?;
    Ok(json!({
        "savedName": saved_name,
        "mime": inspected.mime,
        "width": inspected.width,
        "height": inspected.height,
        "origin": base_url,
    }))
}

pub(super) fn submit_comfy_workflow(
    state: &CoreState,
    base_url: &str,
    is_loopback: bool,
    mut workflow: Map<String, Value>,
    client_id: &str,
) -> Option<(String, String)> {
    let mut headers = vec![
        ("Content-Type".to_string(), "application/json".to_string()),
        ("Accept".to_string(), "application/json".to_string()),
    ];
    if let Some(tok) = env_opt("STUDIO_COMFYUI_API_TOKEN") {
        headers.push(("Authorization".to_string(), format!("Bearer {tok}")));
    }
    let meta = execute_runtime_http(
        state,
        base_url,
        is_loopback,
        &OutboundRequest {
            method: "GET".into(),
            url: format!("{base_url}/object_info"),
            headers: headers.clone(),
            body: None,
            timeout_ms: 15_000,
            max_response_bytes: RUNTIME_MAX_JSON_BYTES,
        },
    ).ok()?;
    if !(200..300).contains(&meta.status) { return None; }
    let obj_info: Value = serde_json::from_slice(&meta.body).ok()?;
    let info_map = obj_info.as_object()?;
    for node in workflow.values() {
        if let Some(cls) = node.get("class_type").and_then(Value::as_str) {
            if CUSTOM_EXTENSION_NODE_CLASSES.contains(&cls) && !info_map.contains_key(cls) {
                return None;
            }
        }
    }
    let insp = inspect_comfy_object_info(&obj_info);
    let loader_cls = workflow.get("1")?.get("class_type")?.as_str()?.to_string();
    if loader_cls == "UNETLoader" {
        let req_u = workflow.get("1")?.get("inputs")?.get("unet_name").and_then(Value::as_str).map(str::trim).unwrap_or("");
        let chosen = env_opt("STUDIO_COMFYUI_WAN_UNET")
            .or_else(|| if !req_u.is_empty() && insp.wan_unets.iter().any(|u| u == req_u) { Some(req_u.to_string()) } else { insp.wan_unets.first().cloned() })?;
        if !insp.wan_unets.contains(&chosen) { return None; }
        workflow.get_mut("1")?.get_mut("inputs")?.as_object_mut()?.insert("unet_name".into(), Value::String(chosen));
    } else {
        let models = extract_models_from_probe("comfyui", &obj_info, 1_000);
        let req_c = workflow.get("1")?.get("inputs")?.get("ckpt_name").and_then(Value::as_str).map(str::trim).unwrap_or("");
        let chosen = env_opt("STUDIO_COMFYUI_CHECKPOINT")
            .or_else(|| if !req_c.is_empty() && models.iter().any(|m| m == req_c) { Some(req_c.to_string()) } else { models.first().cloned() })?;
        if !models.contains(&chosen) { return None; }
        workflow.get_mut("1")?.get_mut("inputs")?.as_object_mut()?.insert("ckpt_name".into(), Value::String(chosen));
    }
    if workflow.get("5").and_then(|n| n.get("class_type")).and_then(Value::as_str) == Some("ControlNetLoader") {
        let req_cn = workflow.get("5")?.get("inputs")?.get("control_net_name").and_then(Value::as_str).map(str::trim).unwrap_or("");
        let chosen = env_opt("STUDIO_COMFYUI_CONTROLNET")
            .or_else(|| if !req_cn.is_empty() && insp.control_nets.iter().any(|c| c == req_cn) { Some(req_cn.to_string()) } else { insp.control_nets.first().cloned() })?;
        if !insp.control_nets.contains(&chosen) { return None; }
        workflow.get_mut("5")?.get_mut("inputs")?.as_object_mut()?.insert("control_net_name".into(), Value::String(chosen));
    }
    let body = serde_json::to_vec(&json!({ "client_id": client_id, "prompt": Value::Object(workflow) })).ok()?;
    let res = execute_runtime_http(
        state,
        base_url,
        is_loopback,
        &OutboundRequest {
            method: "POST".into(),
            url: format!("{base_url}/prompt"),
            headers,
            body: Some(Bytes::from(body)),
            timeout_ms: 15_000,
            max_response_bytes: RUNTIME_MAX_JSON_BYTES,
        },
    ).ok()?;
    if !(200..300).contains(&res.status) { return None; }
    let payload: Value = serde_json::from_slice(&res.body).ok()?;
    let prompt_id = payload.get("prompt_id").and_then(Value::as_str)?;
    if prompt_id.is_empty() || prompt_id.len() > 200 || !prompt_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return None;
    }
    Some((prompt_id.to_string(), base_url.to_string()))
}
