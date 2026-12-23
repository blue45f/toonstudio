#![forbid(unsafe_code)]
//! 창작 지능 핵심 제공처 상태 요약 및 유료 생성(ElevenLabs SFX · DeepL/LibreTranslate · Meshy v2 · Google Vision SafeSearch).

use serde_json::{json, Map, Value};
use url::Url;

use super::admission::PaidOpError;
use super::provider_transport::{
    clean_query, clean_text, configured_endpoint, finite_json_number, safe_https, upstream_502,
    upstream_json, MAX_JSON_BYTES, REQUEST_TIMEOUT_MS, USER_AGENT,
};
use super::voice_synthesis::MAX_AUDIO_BYTES;
use super::{base64_decode_strict, env_enabled, env_trimmed};
use crate::crypto::{base64_encode, format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::percent_encode_component;
use crate::outbound_http::OutboundRequest;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

const MAX_SAFE_SEARCH_BYTES: usize = 2 * 1024 * 1024;
const DEEPL_PRO_DEFAULT_BASE_URL: &str = "https://api.deepl.com";
const DEEPL_FREE_BLOCK_MESSAGE: &str = "DeepL Free API(api-free.deepl.com 또는 :fx 키)는 원고 텍스트가 번역 모델 개선·학습에 사용될 수 있어 미공개 상업 원고 전송을 기본 차단해요. DeepL Pro(api.deepl.com) 키를 사용하거나 학습 가능성을 확인한 뒤 allowTrainingProvider: true로 명시 동의해 주세요.";
const DEEPL_FREE_OPT_IN_NOTICE: &str = "DeepL Free API 경로를 명시적 동의로 사용했습니다. 미공개 상업 원고·개인정보 입력을 피하고 상업 번역에는 DeepL Pro(api.deepl.com)를 권장해요.";

fn status_obj(status_val: &str, reason: &str) -> Value {
    json!({ "status": status_val, "reason": reason })
}

pub(super) fn describe_providers() -> Value {
    let open_meteo_ready = env_enabled("CREATOR_INTELLIGENCE_OPEN_METEO_ENABLED")
        && configured_endpoint(&env_trimmed("OPEN_METEO_ARCHIVE_BASE_URL"), "").is_some();
    let geocode_ready = configured_endpoint(&env_trimmed("NOMINATIM_BASE_URL"), "").is_some()
        || configured_endpoint(&env_trimmed("OPEN_METEO_GEOCODING_BASE_URL"), "").is_some();
    let voice_on = env_enabled("CREATOR_INTELLIGENCE_VOICE_ENABLED");
    let has = |k: &str| !env_trimmed(k).is_empty();

    json!({
        "schema": "toonstudio.creator-intelligence.status.v1",
        "references": {
            "openverse": status_obj("ready", "discovery-only; verify source rights before reuse"),
            "pexels": if has("PEXELS_API_KEY") {
                status_obj("ready", "free reference search configured; attribution retained; six-hour cache protects rate limits")
            } else {
                status_obj("not_configured", "PEXELS_API_KEY required")
            },
            "pixabay": if has("PIXABAY_API_KEY") {
                status_obj("ready", "free reference search configured; source links retained; 24-hour cache enabled")
            } else {
                status_obj("not_configured", "PIXABAY_API_KEY required")
            },
        },
        "translation": {
            "deepl": if has("DEEPL_API_KEY") {
                status_obj("ready", "server key configured")
            } else {
                status_obj("not_configured", "DEEPL_API_KEY required")
            },
            "libretranslate": if configured_endpoint(&env_trimmed("LIBRETRANSLATE_BASE_URL"), "").is_some() {
                status_obj("ready", "custom endpoint configured")
            } else {
                status_obj("not_configured", "LIBRETRANSLATE_BASE_URL required")
            },
        },
        "voice": {
            "gemini": if voice_on && has("GEMINI_TTS_API_KEY") {
                status_obj("ready", "Gemini Korean and multilingual TTS enabled with server-side credentials")
            } else {
                status_obj("disabled", "voice feature flag and GEMINI_TTS_API_KEY required")
            },
            "deepgram": if voice_on && has("DEEPGRAM_API_KEY") {
                status_obj("ready", "Deepgram Aura-2 English TTS enabled; Korean routes stay on Gemini or local speech")
            } else {
                status_obj("disabled", "voice feature flag and DEEPGRAM_API_KEY required")
            },
        },
        "scene": if open_meteo_ready && geocode_ready {
            status_obj("ready", "contracted geocoder/weather endpoint configured")
        } else {
            status_obj("disabled", "commercial geocoding/weather endpoint must be configured explicitly")
        },
        "anilist": if env_enabled("CREATOR_INTELLIGENCE_ANILIST_ENABLED") {
            status_obj("ready", "operator confirmed commercial/API terms")
        } else {
            status_obj("disabled", "commercial use requires explicit operator enablement")
        },
        "freesound": if env_enabled("CREATOR_INTELLIGENCE_FREESOUND_ENABLED") && has("FREESOUND_API_KEY") {
            status_obj("ready", "operator confirmed API and commercial terms; per-sound license still required")
        } else {
            status_obj("disabled", "commercial API terms were not enabled; local/project audio remains available")
        },
        "soundEffects": if env_enabled("CREATOR_INTELLIGENCE_ELEVENLABS_SFX_ENABLED") && has("ELEVENLABS_API_KEY") {
            status_obj("ready", "paid generation enabled by operator")
        } else {
            status_obj("disabled", "explicit paid SFX enablement required")
        },
        "meshy": if env_enabled("CREATOR_INTELLIGENCE_MESHY_ENABLED") && has("MESHY_API_KEY") {
            status_obj("ready", "paid image-to-3D enabled by operator")
        } else {
            status_obj("disabled", "explicit Meshy enablement and MESHY_API_KEY required")
        },
        "safeSearch": if env_enabled("CREATOR_INTELLIGENCE_SAFESEARCH_ENABLED") && has("GOOGLE_CLOUD_VISION_API_KEY") {
            status_obj("ready", "external image moderation enabled by operator")
        } else {
            status_obj("disabled", "optional external moderation is disabled")
        },
    })
}

pub(super) fn read_upstream_audio_b64(
    state: &CoreState,
    url: String,
    extra_headers: Vec<(String, String)>,
    body: Vec<u8>,
    timeout_ms: u64,
) -> Result<String, ApiError> {
    let mut headers = vec![
        ("User-Agent".to_string(), USER_AGENT.to_string()),
        ("Content-Type".to_string(), "application/json".to_string()),
    ];
    headers.extend(extra_headers);
    let res = state
        .outbound
        .execute(&OutboundRequest {
            method: "POST".to_string(),
            url,
            headers,
            body: Some(body.into()),
            timeout_ms,
            max_response_bytes: MAX_AUDIO_BYTES,
        })
        .map_err(|_| upstream_502())?;
    if !(200..300).contains(&res.status) {
        return Err(upstream_502());
    }
    let ct = res
        .header("content-type")
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if !ct.contains("audio") && !ct.contains("mpeg") && !ct.contains("octet-stream") {
        return Err(upstream_502());
    }
    if res.body.len() > MAX_AUDIO_BYTES {
        return Err(upstream_502());
    }
    Ok(base64_encode(&res.body))
}

pub(super) fn generate_sound_effect(
    state: &CoreState,
    body: &Map<String, Value>,
) -> Result<Value, PaidOpError> {
    let api_key = env_trimmed("ELEVENLABS_API_KEY");
    if !env_enabled("CREATOR_INTELLIGENCE_ELEVENLABS_SFX_ENABLED") || api_key.is_empty() {
        return Ok(json!({ "status": "disabled" }));
    }
    let prompt = clean_query(body.get("prompt").and_then(Value::as_str), "효과음 설명", 450)
        .map_err(PaidOpError::PreProvider)?;
    let duration = match body.get("durationSeconds") {
        None | Some(Value::Null) => None,
        Some(v) => {
            let n = match v {
                Value::Number(num) => num.as_f64(),
                Value::String(s) => s.trim().parse::<f64>().ok(),
                _ => None,
            }
            .filter(|f| f.is_finite() && (0.5..=15.0).contains(f));
            match n {
                Some(valid) => Some(valid),
                None => {
                    return Err(PaidOpError::PreProvider(ApiError::bad_request(
                        "효과음 길이는 0.5~15초 범위여야 해요.",
                    )))
                }
            }
        }
    };
    let mut payload = Map::new();
    payload.insert("text".into(), json!(prompt));
    if let Some(d) = duration {
        payload.insert("duration_seconds".into(), json!(d));
    }
    payload.insert(
        "loop".into(),
        json!(body.get("loop").and_then(Value::as_bool) == Some(true)),
    );
    payload.insert("model_id".into(), json!("eleven_text_to_sound_v2"));
    let req_bytes = serde_json::to_vec(&Value::Object(payload))
        .map_err(|_| PaidOpError::PreProvider(upstream_502()))?;
    let audio_b64 = read_upstream_audio_b64(
        state,
        "https://api.elevenlabs.io/v1/sound-generation".into(),
        vec![
            ("xi-api-key".into(), api_key),
            ("Accept".into(), "audio/mpeg".into()),
        ],
        req_bytes,
        REQUEST_TIMEOUT_MS,
    )
    .map_err(PaidOpError::PostDispatch)?;
    Ok(json!({
        "status": "ready",
        "provider": "elevenlabs",
        "mimeType": "audio/mpeg",
        "audioBase64": audio_b64,
        "prompt": prompt,
        "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
    }))
}

fn valid_target_language(code: &str) -> bool {
    let mut parts = code.split('-');
    let Some(first) = parts.next() else { return false };
    if !(2..=10).contains(&first.len()) || !first.bytes().all(|b| b.is_ascii_uppercase()) {
        return false;
    }
    match parts.next() {
        None => true,
        Some(second) => {
            parts.next().is_none()
                && (2..=10).contains(&second.len())
                && second.bytes().all(|b| b.is_ascii_uppercase())
        }
    }
}

pub(super) fn is_deepl_free_configuration(api_key: &str, base_url: &Url) -> bool {
    if api_key.trim().ends_with(":fx") {
        return true;
    }
    base_url
        .host_str()
        .is_some_and(|h| h.eq_ignore_ascii_case("api-free.deepl.com"))
}

fn deepl_free_training_allowed(body: &Map<String, Value>) -> bool {
    match body.get("allowTrainingProvider").and_then(Value::as_bool) {
        Some(true) => true,
        Some(false) => false,
        None => env_enabled("DEEPL_ALLOW_FREE_TRAINING_ENDPOINT"),
    }
}

pub(super) fn translate_text(
    state: &CoreState,
    body: &Map<String, Value>,
) -> Result<Value, PaidOpError> {
    let provider = match body.get("provider").and_then(Value::as_str) {
        Some("deepl") => "deepl",
        Some("libretranslate") => "libretranslate",
        _ => {
            return Err(PaidOpError::PreProvider(ApiError::bad_request(
                "지원하지 않는 번역 제공처예요.",
            )))
        }
    };
    let source_text = clean_query(body.get("text").and_then(Value::as_str), "번역할 문장", 5_000)
        .map_err(PaidOpError::PreProvider)?;
    let target = clean_text(body.get("targetLanguage"), 20, None).to_ascii_uppercase();
    if !valid_target_language(&target) {
        return Err(PaidOpError::PreProvider(ApiError::bad_request(
            "대상 언어 코드가 올바르지 않아요.",
        )));
    }

    if provider == "deepl" {
        let api_key = env_trimmed("DEEPL_API_KEY");
        if api_key.is_empty() {
            return Ok(json!({ "provider": "deepl", "status": "not_configured" }));
        }
        let base_raw = {
            let v = env_trimmed("DEEPL_API_BASE_URL");
            if v.is_empty() { DEEPL_PRO_DEFAULT_BASE_URL.to_string() } else { v }
        };
        let base = configured_endpoint(&base_raw, "")
            .ok_or_else(|| PaidOpError::PreProvider(upstream_502()))?;
        let free_tier = is_deepl_free_configuration(&api_key, &base);
        if free_tier && !deepl_free_training_allowed(body) {
            return Err(PaidOpError::PreProvider(ApiError::bad_request(
                DEEPL_FREE_BLOCK_MESSAGE,
            )));
        }
        let url = base
            .join("/v2/translate")
            .map_err(|_| PaidOpError::PreProvider(upstream_502()))?;
        let mut req_map = Map::new();
        req_map.insert("text".into(), json!([source_text]));
        req_map.insert("target_lang".into(), json!(target));
        let source = clean_text(body.get("sourceLanguage"), 20, None).to_ascii_uppercase();
        if !source.is_empty() {
            req_map.insert("source_lang".into(), json!(source));
        }
        let glossary = clean_text(body.get("glossaryId"), 100, None);
        if !glossary.is_empty() {
            req_map.insert("glossary_id".into(), json!(glossary));
        }
        let req_bytes = serde_json::to_vec(&Value::Object(req_map))
            .map_err(|_| PaidOpError::PreProvider(upstream_502()))?;
        let payload = upstream_json(
            state,
            "POST",
            url.into(),
            vec![
                ("Authorization".into(), format!("DeepL-Auth-Key {api_key}")),
                ("Content-Type".into(), "application/json".into()),
            ],
            Some(req_bytes),
            REQUEST_TIMEOUT_MS,
            MAX_JSON_BYTES,
        )
        .map_err(PaidOpError::PostDispatch)?;
        let first = payload
            .get("translations")
            .and_then(Value::as_array)
            .and_then(|a| a.first());
        let translated = clean_text(first.and_then(|f| f.get("text")), 7_000, None);
        if translated.is_empty() {
            return Err(PaidOpError::PostDispatch(upstream_502()));
        }
        let detected = clean_text(
            first.and_then(|f| f.get("detected_source_language")),
            30,
            None,
        );
        let mut out = Map::new();
        out.insert("provider".into(), json!("deepl"));
        out.insert("status".into(), json!("ready"));
        out.insert("text".into(), json!(translated));
        out.insert("detectedSourceLanguage".into(), json!(detected));
        if free_tier {
            out.insert("privacyNotice".into(), json!(DEEPL_FREE_OPT_IN_NOTICE));
        }
        return Ok(Value::Object(out));
    }

    let Some(base) = configured_endpoint(&env_trimmed("LIBRETRANSLATE_BASE_URL"), "") else {
        return Ok(json!({ "provider": "libretranslate", "status": "not_configured" }));
    };
    let url = base
        .join("/translate")
        .map_err(|_| PaidOpError::PreProvider(upstream_502()))?;
    let source = {
        let s = clean_text(body.get("sourceLanguage"), 20, None).to_ascii_lowercase();
        if s.is_empty() { "auto".to_string() } else { s }
    };
    let mut req_map = Map::new();
    req_map.insert("q".into(), json!(source_text));
    req_map.insert("source".into(), json!(source));
    req_map.insert("target".into(), json!(target.to_ascii_lowercase()));
    req_map.insert("format".into(), json!("text"));
    let api_key = env_trimmed("LIBRETRANSLATE_API_KEY");
    if !api_key.is_empty() {
        req_map.insert("api_key".into(), json!(api_key));
    }
    let req_bytes = serde_json::to_vec(&Value::Object(req_map))
        .map_err(|_| PaidOpError::PreProvider(upstream_502()))?;
    let payload = upstream_json(
        state,
        "POST",
        url.into(),
        vec![("Content-Type".into(), "application/json".into())],
        Some(req_bytes),
        REQUEST_TIMEOUT_MS,
        MAX_JSON_BYTES,
    )
    .map_err(PaidOpError::PostDispatch)?;
    let translated = clean_text(payload.get("translatedText"), 7_000, None);
    if translated.is_empty() {
        return Err(PaidOpError::PostDispatch(upstream_502()));
    }
    let detected = clean_text(
        payload.get("detectedLanguage").and_then(|d| d.get("language")),
        30,
        None,
    );
    Ok(json!({
        "provider": "libretranslate",
        "status": "ready",
        "text": translated,
        "detectedSourceLanguage": detected,
    }))
}

pub(super) fn valid_meshy_job_id(id: &str) -> bool {
    (6..=120).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(super) fn create_meshy_job(
    state: &CoreState,
    body: &Map<String, Value>,
) -> Result<Value, PaidOpError> {
    let api_key = env_trimmed("MESHY_API_KEY");
    if !env_enabled("CREATOR_INTELLIGENCE_MESHY_ENABLED") || api_key.is_empty() {
        return Ok(json!({ "status": "disabled" }));
    }
    let image_url = safe_https(body.get("imageUrl"));
    if image_url.is_empty() {
        return Err(PaidOpError::PreProvider(ApiError::bad_request(
            "Meshy 입력은 공개 HTTPS 이미지 URL이어야 해요. 로컬 이미지는 기기 내 2D→3D 변환을 사용하세요.",
        )));
    }
    let req_bytes = serde_json::to_vec(&json!({
        "image_url": image_url,
        "target_formats": ["glb"],
        "ai_model": "meshy-7.1",
        "moderation": true,
        "should_remesh": true,
        "should_texture": true,
        "texture_model": "meshy-7",
    }))
    .map_err(|_| PaidOpError::PreProvider(upstream_502()))?;
    let payload = upstream_json(
        state,
        "POST",
        "https://api.meshy.ai/openapi/v2/image-to-3d".into(),
        vec![
            ("Authorization".into(), format!("Bearer {api_key}")),
            ("Content-Type".into(), "application/json".into()),
        ],
        Some(req_bytes),
        REQUEST_TIMEOUT_MS,
        MAX_JSON_BYTES,
    )
    .map_err(PaidOpError::PostDispatch)?;
    let Some(id) = payload.get("id").and_then(Value::as_str) else {
        return Err(PaidOpError::PostDispatch(upstream_502()));
    };
    if !valid_meshy_job_id(id) {
        return Err(PaidOpError::PostDispatch(upstream_502()));
    }
    Ok(json!({ "status": "ready", "provider": "meshy", "jobId": id }))
}

pub(super) fn get_meshy_job(state: &CoreState, job_id_raw: &str) -> Result<Value, ApiError> {
    let api_key = env_trimmed("MESHY_API_KEY");
    if !env_enabled("CREATOR_INTELLIGENCE_MESHY_ENABLED") || api_key.is_empty() {
        return Ok(json!({ "status": "disabled" }));
    }
    let job_id = job_id_raw.trim();
    if !valid_meshy_job_id(job_id) {
        return Err(ApiError::bad_request("3D 작업 ID가 올바르지 않아요."));
    }
    let payload = upstream_json(
        state,
        "GET",
        format!(
            "https://api.meshy.ai/openapi/v2/tasks/{}",
            percent_encode_component(job_id)
        ),
        vec![("Authorization".into(), format!("Bearer {api_key}"))],
        None,
        REQUEST_TIMEOUT_MS,
        MAX_JSON_BYTES,
    )?;
    let status_str = payload.get("status").and_then(Value::as_str).unwrap_or("");
    if payload.get("id").and_then(Value::as_str) != Some(job_id)
        || !matches!(
            status_str,
            "PENDING" | "IN_PROGRESS" | "SUCCEEDED" | "FAILED" | "CANCELED"
        )
    {
        return Err(upstream_502());
    }
    let output = payload.get("output");
    let glb_url = safe_https(output.and_then(|o| o.get("model_urls")).and_then(|m| m.get("glb")));
    let thumb_url = safe_https(output.and_then(|o| o.get("thumbnail_url")));
    let task_err = clean_text(
        payload.get("task_error").and_then(|e| e.get("message")),
        500,
        Some(&api_key),
    );
    Ok(json!({
        "status": "ready",
        "provider": "meshy",
        "jobId": job_id,
        "jobStatus": clean_text(payload.get("status"), 40, None),
        "progress": finite_json_number(payload.get("progress")),
        "glbUrl": glb_url,
        "thumbnailUrl": thumb_url,
        "taskError": task_err,
    }))
}

pub(super) fn safe_search(
    state: &CoreState,
    body: &Map<String, Value>,
) -> Result<Value, PaidOpError> {
    let api_key = env_trimmed("GOOGLE_CLOUD_VISION_API_KEY");
    if !env_enabled("CREATOR_INTELLIGENCE_SAFESEARCH_ENABLED") || api_key.is_empty() {
        return Ok(json!({ "status": "disabled" }));
    }
    let data_url = body.get("dataUrl").and_then(Value::as_str).unwrap_or("");
    let b64 = data_url
        .strip_prefix("data:image/png;base64,")
        .or_else(|| data_url.strip_prefix("data:image/jpeg;base64,"))
        .or_else(|| data_url.strip_prefix("data:image/webp;base64,"))
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            PaidOpError::PreProvider(ApiError::bad_request(
                "PNG/JPEG/WebP 이미지 데이터만 검사할 수 있어요.",
            ))
        })?;
    let bytes = base64_decode_strict(b64).ok_or_else(|| {
        PaidOpError::PreProvider(ApiError::bad_request(
            "PNG/JPEG/WebP 이미지 데이터만 검사할 수 있어요.",
        ))
    })?;
    if bytes.is_empty() || bytes.len() > MAX_SAFE_SEARCH_BYTES {
        return Err(PaidOpError::PreProvider(ApiError::bad_request(
            "외부 민감도 검사는 2MB 이하 이미지에만 사용할 수 있어요.",
        )));
    }
    let req_bytes = serde_json::to_vec(&json!({
        "requests": [{
            "image": { "content": b64 },
            "features": [{ "type": "SAFE_SEARCH_DETECTION", "maxResults": 1 }],
        }],
    }))
    .map_err(|_| PaidOpError::PreProvider(upstream_502()))?;
    let payload = upstream_json(
        state,
        "POST",
        "https://vision.googleapis.com/v1/images:annotate".into(),
        vec![
            ("x-goog-api-key".into(), api_key),
            ("Content-Type".into(), "application/json".into()),
        ],
        Some(req_bytes),
        REQUEST_TIMEOUT_MS,
        MAX_JSON_BYTES,
    )
    .map_err(PaidOpError::PostDispatch)?;
    let ann = payload
        .get("responses")
        .and_then(Value::as_array)
        .and_then(|a| a.first())
        .and_then(|r| r.get("safeSearchAnnotation"));
    let likelihood = |name: &str| {
        let v = clean_text(ann.and_then(|a| a.get(name)), 30, None);
        if v.is_empty() { "UNKNOWN".to_string() } else { v }
    };
    let adult = likelihood("adult");
    let spoof = likelihood("spoof");
    let medical = likelihood("medical");
    let violence = likelihood("violence");
    let racy = likelihood("racy");
    let review_required = [&adult, &violence, &racy]
        .iter()
        .any(|v| v.as_str() == "LIKELY" || v.as_str() == "VERY_LIKELY");
    Ok(json!({
        "status": "ready",
        "provider": "google-vision",
        "values": {
            "adult": adult,
            "spoof": spoof,
            "medical": medical,
            "violence": violence,
            "racy": racy,
        },
        "reviewRequired": review_required,
        "policy": "flag-for-human-review",
    }))
}
