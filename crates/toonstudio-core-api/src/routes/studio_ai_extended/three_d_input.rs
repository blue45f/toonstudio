#![forbid(unsafe_code)]
//! 3D 생성 요청 페이로드 Fail-Closed 검증, 서버 권위 크레딧 산출, 안정 JSON 해시 및 GLB v2 검사.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::parse_json_object;
use crate::crypto::sha256_hex;
use crate::http_types::HttpRequest;
use crate::security_middleware::ApiError;

pub(super) const STUDIO_3D_INLINE_INPUT_MAX_BYTES: usize = 10 * 1024 * 1024;
pub(super) const STUDIO_3D_MAX_ARTIFACT_BYTES: usize = 100 * 1024 * 1024;
const STUDIO_3D_MAX_PROMPT_CHARS: usize = 1_024;
const STUDIO_3D_MAX_IMAGES: usize = 5;
const STUDIO_3D_MAX_OPTION_KEYS: usize = 32;
const STUDIO_3D_MAX_OPTION_STRING_CHARS: usize = 512;
const STUDIO_3D_MAX_OPTION_ARRAY_ITEMS: usize = 16;

pub(super) const HYPER3D_RODIN_PROVIDER_ID: &str = "hyper3d-rodin";
pub(super) const VARCO_3D_PROVIDER_ID: &str = "varco-3d";
pub(super) const TRIPO_3D_PROVIDER_ID: &str = "tripo-3d";
pub(super) const MESHY_3D_PROVIDER_ID: &str = "meshy-3d";

#[derive(Debug, Clone)]
pub(super) struct ValidatedBinaryInput {
    pub filename: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
    pub label: Option<String>,
}

#[derive(Debug, Clone)]
pub(super) struct Validated3dCreateInput {
    pub request_id: String,
    pub mode: String,
    pub prompt: Option<String>,
    pub images: Vec<ValidatedBinaryInput>,
    pub model: Option<ValidatedBinaryInput>,
    pub options: Map<String, Value>,
    pub provider_id: &'static str,
    pub summary: ThreeDJobRequestSummary,
    pub estimated_credits: u64,
    pub request_hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ThreeDJobRequestSummary {
    pub mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt_hash: Option<String>,
    pub input_content_hashes: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_asset_revision_id: Option<String>,
    pub provider: String,
    pub model: String,
    pub tier: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mesh_mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_face_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub material: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub texture_mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub texture_resolution: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seed: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symmetry: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pose: Option<String>,
    pub transport: String,
}

impl ThreeDJobRequestSummary {
    pub(super) fn valid(&self) -> bool {
        matches!(
            self.mode.as_str(),
            "text-to-3d" | "image-to-3d" | "multiview-to-3d" | "texture-only"
        ) && !self.provider.is_empty()
            && self.provider.len() <= 64
            && !self.model.is_empty()
            && self.model.len() <= 160
            && !self.tier.is_empty()
            && self.tier.len() <= 160
            && self.input_content_hashes.len() <= STUDIO_3D_MAX_IMAGES
            && matches!(self.transport.as_str(), "server" | "byok")
    }
}

pub(super) fn require_provider_api_key(req: &HttpRequest) -> Result<&str, ApiError> {
    let key = req
        .single_header("x-studio-3d-provider-key")
        .map(str::trim)
        .unwrap_or("");
    if !(12..=4_096).contains(&key.len()) {
        return Err(ApiError::new(
            400,
            json!({
                "statusCode": 400,
                "error": "Bad Request",
                "code": "USER_PROVIDER_KEY_REQUIRED",
                "message": "통합 AI 설정에서 선택한 3D 공급자의 사용자 키를 등록하세요.",
                "settingsHref": "/settings/ai",
                "operatorFunded": false,
            }),
        ));
    }
    if key.bytes().any(|b| b < 32 || b == 127) {
        return Err(ApiError::bad_request("3D 공급자 키 형식을 확인해 주세요."));
    }
    Ok(key)
}

pub(super) fn resolve_provider_id(
    requested_provider: Option<&str>,
    provider_api_key: &str,
) -> &'static str {
    match requested_provider {
        Some("meshy-3d" | "meshy3d" | "meshy") => return MESHY_3D_PROVIDER_ID,
        Some("tripo-3d" | "tripo3d" | "tripo") => return TRIPO_3D_PROVIDER_ID,
        Some("varco-3d" | "varco3d") => return VARCO_3D_PROVIDER_ID,
        _ => {}
    }
    let key = provider_api_key.trim();
    if key.starts_with("meshy:") || key.starts_with("msy_") {
        return MESHY_3D_PROVIDER_ID;
    }
    if key.starts_with("tripo:") || key.starts_with("tsk_") {
        return TRIPO_3D_PROVIDER_ID;
    }
    if key.starts_with("varco:") {
        return VARCO_3D_PROVIDER_ID;
    }
    HYPER3D_RODIN_PROVIDER_ID
}

fn provider_defaults(provider_id: &str) -> (&'static str, &'static str) {
    match provider_id {
        VARCO_3D_PROVIDER_ID => ("VARCO 3D", "VARCO-3D-v2"),
        TRIPO_3D_PROVIDER_ID => ("Tripo v3.1", "v3.1-20260211"),
        MESHY_3D_PROVIDER_ID => ("Meshy Latest", "latest"),
        _ => ("Rodin Gen-2.5", "Gen-2.5-Medium"),
    }
}

pub(super) fn decode_base64_standard(input: &str) -> Option<Vec<u8>> {
    let mut cleaned = Vec::with_capacity(input.len());
    for &b in input.as_bytes() {
        if b.is_ascii_whitespace() {
            continue;
        }
        cleaned.push(b);
    }
    if cleaned.is_empty() || cleaned.len() % 4 == 1 {
        return None;
    }
    while cleaned.len() % 4 != 0 {
        cleaned.push(b'=');
    }
    let mut out = Vec::with_capacity((cleaned.len() / 4) * 3);
    for (idx, chunk) in cleaned.as_chunks::<4>().0.iter().enumerate() {
        let is_last = (idx + 1) * 4 == cleaned.len();
        let v0 = b64_val(chunk[0])?;
        let v1 = b64_val(chunk[1])?;
        out.push((v0 << 2) | (v1 >> 4));
        if chunk[2] == b'=' {
            if !is_last || chunk[3] != b'=' {
                return None;
            }
            break;
        }
        let v2 = b64_val(chunk[2])?;
        out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
        if chunk[3] == b'=' {
            if !is_last {
                return None;
            }
            break;
        }
        let v3 = b64_val(chunk[3])?;
        out.push(((v2 & 0x03) << 6) | v3);
    }
    Some(out)
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' | b'-' => Some(62),
        b'/' | b'_' => Some(63),
        _ => None,
    }
}

fn validate_binary_input(raw: &Value, field: &str) -> Result<(ValidatedBinaryInput, usize), ApiError> {
    let obj = raw
        .as_object()
        .ok_or_else(|| ApiError::bad_request(&format!("{field} must be an object.")))?;
    let filename = obj
        .get("filename")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 180)
        .ok_or_else(|| ApiError::bad_request(&format!("{field}.filename is invalid.")))?;
    if filename.contains('/') || filename.contains('\\') || filename.contains('\0') {
        return Err(ApiError::bad_request(&format!(
            "{field}.filename contains disallowed path characters."
        )));
    }
    let mime_type = obj
        .get("mimeType")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 120)
        .ok_or_else(|| ApiError::bad_request(&format!("{field}.mimeType is invalid.")))?;
    let max_b64 = (STUDIO_3D_INLINE_INPUT_MAX_BYTES * 4).div_ceil(3) + 16;
    let data_b64 = obj
        .get("dataBase64")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty() && s.len() <= max_b64)
        .ok_or_else(|| {
            ApiError::bad_request(&format!("{field} exceeds the 10MB request budget or is empty."))
        })?;
    let label = match obj.get("label") {
        None => None,
        Some(v) => {
            let s = v
                .as_str()
                .map(str::trim)
                .filter(|t| t.chars().count() <= 80)
                .ok_or_else(|| ApiError::bad_request(&format!("{field}.label is invalid.")))?;
            if s.is_empty() {
                None
            } else {
                Some(s.to_string())
            }
        }
    };
    let bytes = decode_base64_standard(data_b64).ok_or_else(|| {
        ApiError::bad_request(&format!("{field} base64 encoding is invalid."))
    })?;
    if bytes.is_empty() || bytes.len() > STUDIO_3D_INLINE_INPUT_MAX_BYTES {
        return Err(ApiError::bad_request(&format!(
            "{field} byte length is invalid."
        )));
    }
    Ok((
        ValidatedBinaryInput {
            filename: filename.to_string(),
            mime_type: mime_type.to_string(),
            bytes,
            label,
        },
        data_b64.len(),
    ))
}

fn validate_options(raw: Option<&Value>) -> Result<Map<String, Value>, ApiError> {
    let Some(val) = raw else {
        return Ok(Map::new());
    };
    let obj = val
        .as_object()
        .ok_or_else(|| ApiError::bad_request("3D 생성 options 필드는 객체여야 해요."))?;
    if obj.len() > STUDIO_3D_MAX_OPTION_KEYS {
        return Err(ApiError::bad_request(
            "3D 생성 options 항목 수가 허용 상한을 초과했어요.",
        ));
    }
    let mut clean = Map::new();
    for (key, value) in obj {
        if key.is_empty()
            || key.len() > 64
            || matches!(key.as_str(), "__proto__" | "constructor" | "prototype")
        {
            return Err(ApiError::bad_request(&format!(
                "허용되지 않은 3D 옵션 키입니다: {key}"
            )));
        }
        match value {
            Value::String(s) => {
                if s.chars().count() > STUDIO_3D_MAX_OPTION_STRING_CHARS {
                    return Err(ApiError::bad_request(&format!(
                        "options.{key} 문자열 길이가 상한을 초과했어요."
                    )));
                }
                clean.insert(key.clone(), Value::String(s.clone()));
            }
            Value::Number(n) => {
                if !n.as_f64().is_some_and(f64::is_finite) {
                    return Err(ApiError::bad_request(&format!(
                        "options.{key} 숫자가 유효하지 않아요."
                    )));
                }
                clean.insert(key.clone(), Value::Number(n.clone()));
            }
            Value::Bool(b) => {
                clean.insert(key.clone(), Value::Bool(*b));
            }
            Value::Array(items) => {
                if items.len() > STUDIO_3D_MAX_OPTION_ARRAY_ITEMS {
                    return Err(ApiError::bad_request(&format!(
                        "options.{key} 배열 길이가 상한을 초과했어요."
                    )));
                }
                let all_nums = items
                    .iter()
                    .all(|v| v.as_f64().is_some_and(f64::is_finite));
                let all_strs = items.iter().all(|v| {
                    v.as_str()
                        .is_some_and(|s| s.chars().count() <= STUDIO_3D_MAX_OPTION_STRING_CHARS)
                });
                if !all_nums && !all_strs {
                    return Err(ApiError::bad_request(&format!(
                        "options.{key} 배열 원소 형식이 올바르지 않아요."
                    )));
                }
                clean.insert(key.clone(), Value::Array(items.clone()));
            }
            _ => {
                return Err(ApiError::bad_request(&format!(
                    "options.{key} 값 형식이 지원되지 않아요."
                )));
            }
        }
    }
    if let Some(q) = clean.get("quality") {
        if !matches!(q.as_str(), Some("extra-low" | "low" | "medium" | "high")) {
            return Err(ApiError::bad_request("3D 생성 quality 옵션이 올바르지 않아요."));
        }
    }
    if let Some(mm) = clean.get("meshMode") {
        if !matches!(mm.as_str(), Some("Raw" | "Quad")) {
            return Err(ApiError::bad_request("3D 생성 meshMode 옵션이 올바르지 않아요."));
        }
    }
    if let Some(mat) = clean.get("material") {
        if !matches!(mat.as_str(), Some("PBR" | "Shaded" | "Hybrid" | "All" | "None")) {
            return Err(ApiError::bad_request("3D 생성 material 옵션이 올바르지 않아요."));
        }
    }
    if let Some(surf) = clean.get("surface") {
        if !matches!(surf.as_str(), Some("studio" | "nc-openapi")) {
            return Err(ApiError::bad_request("3D 생성 surface 옵션이 올바르지 않아요."));
        }
    }
    if let Some(prov) = clean.get("provider") {
        let valid = prov
            .as_str()
            .map(str::trim)
            .is_some_and(|s| !s.is_empty() && s.len() <= 64);
        if !valid {
            return Err(ApiError::bad_request("3D 생성 provider 옵션이 올바르지 않아요."));
        }
    }
    if let Some(tier) = clean.get("tier") {
        let Some(trimmed) = tier
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.len() <= 160)
        else {
            return Err(ApiError::bad_request("3D 생성 tier 옵션이 올바르지 않아요."));
        };
        let normalized = trimmed.to_string();
        clean.insert("tier".to_string(), Value::String(normalized));
    }
    if let Some(fc) = clean.get("targetFaceCount") {
        let ok = fc.as_u64().is_some_and(|n| (500..=2_000_000).contains(&n));
        if !ok {
            return Err(ApiError::bad_request(
                "3D 생성 targetFaceCount는 500~2000000 사이의 정수여야 해요.",
            ));
        }
    }
    if let Some(sd) = clean.get("seed") {
        let ok = sd.as_u64().is_some_and(|n| n <= 65_535);
        if !ok {
            return Err(ApiError::bad_request(
                "3D 생성 seed는 0~65535 사이의 정수여야 해요.",
            ));
        }
    }
    Ok(clean)
}

pub(super) fn compute_authoritative_credits(mode: &str, options: &Map<String, Value>) -> u64 {
    let base = if mode == "multiview-to-3d" { 2 } else { 1 };
    let high_quality = options.get("quality").and_then(Value::as_str) == Some("high")
        || options.get("highDefinitionTexture") == Some(&Value::Bool(true))
        || options.get("ultraHighDefinitionTexture") == Some(&Value::Bool(true));
    base + u64::from(high_quality)
}

fn canonicalize_value(val: &Value) -> Value {
    match val {
        Value::Array(arr) => Value::Array(arr.iter().map(canonicalize_value).collect()),
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut out = Map::with_capacity(map.len());
            for k in keys {
                out.insert(k.clone(), canonicalize_value(&map[k]));
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

pub(super) fn validate_create_input(
    body: &[u8],
    user_id: &str,
    idempotency_key: &str,
    provider_api_key: &str,
) -> Result<Validated3dCreateInput, ApiError> {
    let obj = parse_json_object(body, "3D 생성 요청 본문이 올바르지 않아요.")?;
    let mode = obj
        .get("mode")
        .and_then(Value::as_str)
        .filter(|m| matches!(*m, "text-to-3d" | "image-to-3d" | "multiview-to-3d" | "texture-only"))
        .ok_or_else(|| ApiError::bad_request("지원하지 않는 3D 생성 mode입니다."))?;
    let prompt = match obj.get("prompt") {
        None => None,
        Some(v) => {
            let s = v
                .as_str()
                .ok_or_else(|| ApiError::bad_request("3D 생성 prompt는 문자열이어야 해요."))?;
            let trimmed = s.trim();
            if trimmed.chars().count() > STUDIO_3D_MAX_PROMPT_CHARS {
                return Err(ApiError::bad_request(
                    "3D generation prompt exceeds 1024 characters.",
                ));
            }
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
    };
    if mode == "text-to-3d" && prompt.is_none() {
        return Err(ApiError::bad_request(
            "text-to-3d 요청에는 비어 있지 않은 prompt가 필요해요.",
        ));
    }
    let transport = match obj.get("transport") {
        None => "server",
        Some(v) => v
            .as_str()
            .filter(|t| matches!(*t, "server" | "byok"))
            .ok_or_else(|| {
                ApiError::bad_request("3D 생성 transport는 'server' 또는 'byok'여야 해요.")
            })?,
    };
    if let Some(ec) = obj.get("estimatedCredits") {
        if !ec.as_f64().is_some_and(|n| n.is_finite() && n >= 0.0) {
            return Err(ApiError::bad_request("estimatedCredits 형식이 올바르지 않아요."));
        }
    }

    let mut total_b64_chars: usize = 0;
    let mut images = Vec::new();
    if let Some(raw_imgs) = obj.get("images") {
        let arr = raw_imgs.as_array().ok_or_else(|| {
            ApiError::bad_request("3D 생성 images는 최대 5개 배열이어야 해요.")
        })?;
        if arr.len() > STUDIO_3D_MAX_IMAGES {
            return Err(ApiError::bad_request(
                "3D 생성 images는 최대 5개 배열이어야 해요.",
            ));
        }
        for (idx, item) in arr.iter().enumerate() {
            let (bin, b64_len) = validate_binary_input(item, &format!("images[{idx}]"))?;
            total_b64_chars = total_b64_chars.saturating_add(b64_len);
            images.push(bin);
        }
    }
    let model = match obj.get("model") {
        None => None,
        Some(raw_m) => {
            let (bin, b64_len) = validate_binary_input(raw_m, "model")?;
            total_b64_chars = total_b64_chars.saturating_add(b64_len);
            Some(bin)
        }
    };
    let max_agg_b64 = (STUDIO_3D_INLINE_INPUT_MAX_BYTES * 4).div_ceil(3) + 128;
    // 패딩 허용치가 실제 파일 크기 예산을 늘리지 않도록 디코딩한 바이트도 합산한다.
    let total_bytes: usize = images.iter().chain(model.iter()).map(|item| item.bytes.len()).sum();
    if total_b64_chars > max_agg_b64 || total_bytes > STUDIO_3D_INLINE_INPUT_MAX_BYTES {
        return Err(ApiError::bad_request(
            "3D inline input exceeds the 10MB request budget. Use object storage for larger assets.",
        ));
    }

    if mode == "image-to-3d" && images.len() != 1 {
        return Err(ApiError::bad_request(
            "image-to-3d 요청에는 참조 이미지 1장이 필요해요.",
        ));
    }
    if mode == "multiview-to-3d" && !(2..=STUDIO_3D_MAX_IMAGES).contains(&images.len()) {
        return Err(ApiError::bad_request(
            "multiview-to-3d 요청에는 2~5장의 참조 이미지가 필요해요.",
        ));
    }
    let options = validate_options(obj.get("options"))?;
    let opt_provider = options.get("provider").and_then(Value::as_str);
    if mode == "texture-only" {
        let meshy = matches!(opt_provider, Some("meshy-3d" | "meshy3d" | "meshy"));
        let valid_style = if meshy {
            (prompt.is_some() && images.is_empty()) || (prompt.is_none() && images.len() == 1)
        } else {
            images.len() == 1
        };
        if model.is_none() || !valid_style {
            return Err(ApiError::bad_request(if meshy {
                "Meshy 재질 생성에는 원본 모델과 설명 또는 참조 이미지 1장 중 한 가지가 필요해요."
            } else {
                "texture-only 요청에는 참조 이미지 1장과 원본 모델이 필요해요."
            }));
        }
    }

    let provider_id = resolve_provider_id(opt_provider, provider_api_key);
    if provider_id == VARCO_3D_PROVIDER_ID {
        super::three_d_model_views::validate_model_views(mode, &images, &options)
            .map_err(ApiError::bad_request)?;
    }
    let (def_model, def_tier) = provider_defaults(provider_id);
    let trimmed_tier = options
        .get("tier")
        .and_then(Value::as_str)
        .map(str::trim);
    let tier_str = trimmed_tier.unwrap_or(def_tier).to_string();
    let model_str = trimmed_tier.unwrap_or(def_model).to_string();

    let summary = ThreeDJobRequestSummary {
        mode: mode.to_string(),
        prompt_hash: prompt.as_deref().map(|p| sha256_hex(p.as_bytes())),
        input_content_hashes: images.iter().map(|img| sha256_hex(&img.bytes)).collect(),
        source_asset_revision_id: model.as_ref().map(|m| sha256_hex(&m.bytes)),
        provider: provider_id.to_string(),
        model: model_str,
        tier: tier_str,
        mesh_mode: options.get("meshMode").and_then(Value::as_str).map(String::from),
        target_face_count: options.get("targetFaceCount").and_then(Value::as_u64),
        material: options.get("material").and_then(Value::as_str).map(String::from),
        texture_mode: options.get("textureMode").and_then(Value::as_str).map(String::from),
        texture_resolution: options.get("textureResolution").and_then(Value::as_u64),
        seed: options.get("seed").and_then(Value::as_u64),
        symmetry: options.get("symmetry").and_then(Value::as_bool),
        pose: options.get("pose").and_then(Value::as_str).map(String::from),
        transport: transport.to_string(),
    };
    if !summary.valid() {
        return Err(ApiError::bad_request("3D 생성 요청 요약이 유효하지 않아요."));
    }
    let summary_val = serde_json::to_value(&summary).unwrap_or(Value::Null);
    // 같은 이미지도 촬영 방향과 API 종류가 다르면 다른 유료 작업이다.
    let identity = if provider_id == VARCO_3D_PROVIDER_ID {
        serde_json::json!({
            "summary": summary_val,
            "surface": options.get("surface").and_then(Value::as_str).unwrap_or("nc-openapi"),
            "views": images.iter().map(|image| image.label.as_deref()).collect::<Vec<_>>(),
        })
    } else {
        summary_val
    };
    let canon = serde_json::to_string(&canonicalize_value(&identity)).unwrap_or_default();
    let request_hash = sha256_hex(canon.as_bytes());
    let req_id_digest = sha256_hex(format!("{user_id}\0{idempotency_key}").as_bytes());
    let request_id = format!("studio-3d-{}", &req_id_digest[..24]);
    let estimated_credits = compute_authoritative_credits(mode, &options);

    Ok(Validated3dCreateInput {
        request_id,
        mode: mode.to_string(),
        prompt,
        images,
        model,
        options,
        provider_id,
        summary,
        estimated_credits,
        request_hash,
    })
}

/// GLB v2 바이너리 헤더(magic `0x46546c67`, version `2`, 전체 바이트 길이 일치) 검증.
pub(super) fn validate_glb_v2(bytes: &[u8]) -> Result<(), &'static str> {
    if bytes.len() < 20 {
        return Err("generated GLB is too small.");
    }
    if bytes.len() > STUDIO_3D_MAX_ARTIFACT_BYTES {
        return Err("generated GLB exceeds 100 MiB size limit.");
    }
    let magic = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    let version = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
    let length = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]) as usize;
    if magic != 0x4654_6c67 || version != 2 {
        return Err("generated artifact is not a GLB v2 container.");
    }
    if length != bytes.len() {
        return Err("generated GLB length is invalid.");
    }
    Ok(())
}
