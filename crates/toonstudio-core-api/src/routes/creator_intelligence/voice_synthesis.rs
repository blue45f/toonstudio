#![forbid(unsafe_code)]
//! 창작 지능 클라우드 음성 합성(Gemini TTS · Deepgram Aura-2) 및 바이너리 음성 스트림 사이드카 중계.

use serde_json::{json, Map, Value};

use super::admission::PaidOpError;
use super::core_providers::read_upstream_audio_b64;
use super::provider_transport::{clean_query, clean_text, upstream_502, upstream_json};
use super::{
    base64_decode_strict, env_enabled, env_trimmed, execute_sidecar_request,
    resolve_sidecar_origin,
};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{percent_encode_component, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundRequest};
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

pub(super) const MAX_AUDIO_BYTES: usize = 4 * 1024 * 1024;
const MAX_TTS_JSON_BYTES: usize = MAX_AUDIO_BYTES.div_ceil(3) * 4 + 128 * 1024;
const TTS_REQUEST_TIMEOUT_MS: u64 = 45_000;

const GEMINI_TTS_MODELS: [&str; 2] = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"];
const GEMINI_TTS_VOICES: [&str; 30] = [
    "Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Aoede", "Callirrhoe",
    "Autonoe", "Enceladus", "Iapetus", "Umbriel", "Algieba", "Despina", "Erinome", "Algenib",
    "Rasalgethi", "Laomedeia", "Achernar", "Alnilam", "Schedar", "Gacrux", "Pulcherrima",
    "Achird", "Zubenelgenubi", "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat",
];

fn validate_voice_text(val: Option<&Value>) -> Result<String, ApiError> {
    let Some(raw) = val.and_then(Value::as_str) else {
        return Err(ApiError::bad_request("음성으로 읽을 문장 형식이 올바르지 않아요."));
    };
    let normalized = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let has_ctrl = normalized.chars().any(|c| {
        let code = c as u32;
        code <= 31 || code == 127
    });
    let len = normalized.chars().count();
    if !(1..=1_500).contains(&len) || has_ctrl {
        return Err(ApiError::bad_request("음성으로 읽을 문장은 1~1,500자로 입력하세요."));
    }
    Ok(normalized)
}

fn validate_voice_language(raw: &str) -> bool {
    if raw.is_empty() {
        return true;
    }
    let mut parts = raw.split('-');
    let Some(first) = parts.next() else { return false };
    if !(2..=3).contains(&first.len()) || !first.bytes().all(|b| b.is_ascii_lowercase()) {
        return false;
    }
    match parts.next() {
        None => true,
        Some(second) => {
            parts.next().is_none()
                && (2..=8).contains(&second.len())
                && second
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        }
    }
}

fn contains_cjk_or_hangul(s: &str) -> bool {
    s.chars().any(|ch| {
        matches!(
            ch as u32,
            0xAC00..=0xD7A3
                | 0x3131..=0x314E
                | 0x314F..=0x3163
                | 0x3041..=0x3093
                | 0x30A1..=0x30F6
                | 0x4E00..=0x9FEF
        )
    })
}

fn gemini_tts_model() -> String {
    let configured = env_trimmed("GEMINI_TTS_MODEL");
    if GEMINI_TTS_MODELS.contains(&configured.as_str()) {
        configured
    } else {
        "gemini-3.8-flash-lite-tts".to_string()
    }
}

fn deepgram_tts_model() -> String {
    let configured = env_trimmed("DEEPGRAM_TTS_MODEL");
    if configured.starts_with("aura-") && configured.len() <= 120 {
        configured
    } else {
        "aura-2-thalia-en".to_string()
    }
}

fn extract_gemini_audio(payload: &Value) -> Result<(String, String), ApiError> {
    if let Some(legacy) = payload.get("output_audio").and_then(Value::as_object) {
        if let Some(data) = legacy.get("data").and_then(Value::as_str) {
            return Ok((
                data.to_string(),
                clean_text(legacy.get("mime_type"), 80, None).to_ascii_lowercase(),
            ));
        }
    }
    if let Some(steps) = payload.get("steps").and_then(Value::as_array) {
        for step in steps {
            if let Some(contents) = step.get("content").and_then(Value::as_array) {
                for content in contents {
                    if content.get("type").and_then(Value::as_str) == Some("audio") {
                        if let Some(data) = content.get("data").and_then(Value::as_str) {
                            return Ok((
                                data.to_string(),
                                clean_text(content.get("mime_type"), 80, None).to_ascii_lowercase(),
                            ));
                        }
                    }
                }
            }
        }
    }
    Err(upstream_502())
}

fn validate_wav_base64(raw: &str) -> Result<String, ApiError> {
    let normalized: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
    if normalized.is_empty()
        || normalized.len() > MAX_AUDIO_BYTES.div_ceil(3) * 4 + 8
        || !normalized.len().is_multiple_of(4)
    {
        return Err(upstream_502());
    }
    let bytes = base64_decode_strict(&normalized).ok_or_else(upstream_502)?;
    if bytes.is_empty() || bytes.len() > MAX_AUDIO_BYTES {
        return Err(upstream_502());
    }
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err(upstream_502());
    }
    Ok(normalized)
}

pub(super) fn synthesize_voice(
    state: &CoreState,
    body: &Map<String, Value>,
) -> Result<Value, PaidOpError> {
    let provider = match body.get("provider").and_then(Value::as_str) {
        Some("gemini") => "gemini",
        Some("deepgram") => "deepgram",
        _ => {
            return Err(PaidOpError::PreProvider(ApiError::bad_request(
                "지원하지 않는 음성 제공처예요.",
            )))
        }
    };
    if !env_enabled("CREATOR_INTELLIGENCE_VOICE_ENABLED") {
        return Ok(json!({ "provider": provider, "status": "disabled" }));
    }
    let source_text = validate_voice_text(body.get("text")).map_err(PaidOpError::PreProvider)?;
    let style = match body.get("style") {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) if s.is_empty() => String::new(),
        Some(Value::String(s)) => {
            clean_query(Some(s), "음성 연기 지시", 240).map_err(PaidOpError::PreProvider)?
        }
        _ => {
            return Err(PaidOpError::PreProvider(ApiError::bad_request(
                "음성 연기 지시 형식이 올바르지 않아요.",
            )))
        }
    };
    let language = clean_text(body.get("language"), 20, None).to_ascii_lowercase();
    if !validate_voice_language(&language) {
        return Err(PaidOpError::PreProvider(ApiError::bad_request(
            "음성 언어 코드가 올바르지 않아요.",
        )));
    }

    if provider == "gemini" {
        let api_key = env_trimmed("GEMINI_TTS_API_KEY");
        if api_key.is_empty() {
            return Ok(json!({ "provider": provider, "status": "not_configured" }));
        }
        let voice_req = body
            .get("voice")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("");
        let voice = if voice_req.is_empty() {
            "Kore"
        } else if GEMINI_TTS_VOICES.contains(&voice_req) {
            voice_req
        } else {
            return Err(PaidOpError::PreProvider(ApiError::bad_request(
                "지원하지 않는 Gemini 음성이에요.",
            )));
        };
        let model = gemini_tts_model();
        let mut annotation = Map::new();
        annotation.insert("type".into(), json!("speech_metadata"));
        if !style.is_empty() {
            annotation.insert("style".into(), json!(style));
        }
        let payload_bytes = serde_json::to_vec(&json!({
            "model": model,
            "input": [{
                "type": "user_input",
                "content": [{
                    "type": "text",
                    "text": source_text,
                    "annotations": [Value::Object(annotation)],
                }],
            }],
            "response_format": { "type": "audio" },
            "generation_config": { "speech_config": [{ "voice": voice }] },
            "store": false,
        }))
        .map_err(|_| PaidOpError::PreProvider(upstream_502()))?;

        let payload = upstream_json(
            state,
            "POST",
            "https://generativelanguage.googleapis.com/v1beta/interactions".into(),
            vec![
                ("x-goog-api-key".into(), api_key),
                ("Content-Type".into(), "application/json".into()),
            ],
            Some(payload_bytes),
            TTS_REQUEST_TIMEOUT_MS,
            MAX_TTS_JSON_BYTES,
        )
        .map_err(PaidOpError::PostDispatch)?;
        let (raw_data, mime) = extract_gemini_audio(&payload).map_err(PaidOpError::PostDispatch)?;
        if !mime.is_empty() && mime != "audio/wav" {
            return Err(PaidOpError::PostDispatch(upstream_502()));
        }
        let audio_b64 = validate_wav_base64(&raw_data).map_err(PaidOpError::PostDispatch)?;
        return Ok(json!({
            "status": "ready",
            "provider": provider,
            "model": model,
            "voice": voice,
            "mimeType": "audio/wav",
            "audioBase64": audio_b64,
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        }));
    }

    let deepgram_en = language == "en" || language.starts_with("en-");
    if !deepgram_en || contains_cjk_or_hangul(&source_text) {
        return Err(PaidOpError::PreProvider(ApiError::bad_request(
            "현재 연결된 Deepgram Aura 영어 모델은 영문 대사만 지원해요. 한국어·일본어 등은 Gemini 또는 무료 로컬 음성을 사용하세요.",
        )));
    }
    let api_key = env_trimmed("DEEPGRAM_API_KEY");
    if api_key.is_empty() {
        return Ok(json!({ "provider": provider, "status": "not_configured" }));
    }
    let model = deepgram_tts_model();
    let url = format!(
        "https://api.deepgram.com/v1/speak?model={}&encoding=mp3",
        percent_encode_component(&model)
    );
    let req_bytes = serde_json::to_vec(&json!({ "text": source_text }))
        .map_err(|_| PaidOpError::PreProvider(upstream_502()))?;
    let audio_b64 = read_upstream_audio_b64(
        state,
        url,
        vec![
            ("Authorization".into(), format!("Token {api_key}")),
            ("Accept".into(), "audio/mpeg".into()),
        ],
        req_bytes,
        TTS_REQUEST_TIMEOUT_MS,
    )
    .map_err(PaidOpError::PostDispatch)?;
    Ok(json!({
        "status": "ready",
        "provider": provider,
        "model": model,
        "voice": model,
        "mimeType": "audio/mpeg",
        "audioBase64": audio_b64,
        "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
    }))
}

fn build_voice_stream_response(mime: &str, mode: &str, bytes: Vec<u8>) -> HttpResponse {
    let mut res = HttpResponse {
        status: 200,
        headers: vec![("Content-Type".into(), mime.to_string().into())],
        body: ResponseBody::Bytes(bytes.into()),
    };
    res.set_header("Cache-Control", "private, no-store");
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("X-ToonStudio-Voice-Stream-Mode", mode);
    res
}

pub(super) fn stream_voice(
    state: &CoreState,
    actor_id: &str,
    idempotency_key: Option<&str>,
    body: &Map<String, Value>,
) -> Result<HttpResponse, PaidOpError> {
    let sidecar_url = env_trimmed("STUDIO_AI_RS_SIDECAR_URL");
    let sidecar_token = env_trimmed("STUDIO_AI_RS_GATEWAY_TOKEN");
    let sidecar = resolve_sidecar_origin(&sidecar_url, &sidecar_token, true).map_err(|msg| {
        PaidOpError::PreProvider(ApiError::new(
            502,
            json!({ "statusCode": 502, "error": "Bad Gateway", "message": msg }),
        ))
    })?;

    if let Some(ep) = sidecar {
        let mut headers = vec![
            ("Accept".into(), "audio/wav, audio/mpeg".into()),
            ("Content-Type".into(), "application/json".into()),
            ("x-user-id".into(), actor_id.to_string()),
        ];
        if let Some(tok) = ep.token {
            headers.push(("x-toonstudio-gateway-token".into(), tok));
        }
        if let Some(key) = idempotency_key.filter(|k| !k.is_empty()) {
            headers.push(("idempotency-key".into(), key.to_string()));
        }
        let body_bytes = serde_json::to_vec(&Value::Object(body.clone()))
            .map_err(|_| PaidOpError::PreProvider(upstream_502()))?;
        let out_req = OutboundRequest {
            method: "POST".into(),
            url: format!("{}/v1/tts/stream", ep.origin),
            headers,
            body: Some(body_bytes.into()),
            timeout_ms: TTS_REQUEST_TIMEOUT_MS,
            max_response_bytes: MAX_AUDIO_BYTES,
        };
        match execute_sidecar_request(state, &out_req, ep.is_loopback) {
            Ok(res) if (200..300).contains(&res.status) => {
                let raw_ct = res
                    .header("content-type")
                    .map(str::to_ascii_lowercase)
                    .unwrap_or_default();
                let mime = if raw_ct.contains("audio/wav") {
                    "audio/wav"
                } else if raw_ct.contains("audio/mpeg") {
                    "audio/mpeg"
                } else {
                    return Err(PaidOpError::PostDispatch(ApiError::new(
                        502,
                        json!({
                            "statusCode": 502,
                            "error": "Bad Gateway",
                            "message": "지원하지 않는 사이드카 오디오 MIME 형식입니다.",
                        }),
                    )));
                };
                if res.body.is_empty() || res.body.len() > MAX_AUDIO_BYTES {
                    return Err(PaidOpError::PostDispatch(ApiError::new(
                        502,
                        json!({
                            "statusCode": 502,
                            "error": "Bad Gateway",
                            "message": "사이드카가 유효한 오디오 스트림을 반환하지 않았습니다.",
                        }),
                    )));
                }
                return Ok(build_voice_stream_response(
                    mime,
                    "rust-sidecar",
                    res.body.to_vec(),
                ));
            }
            Ok(res) if res.status == 400 || res.status == 422 => {
                let msg = serde_json::from_slice::<Value>(&res.body)
                    .ok()
                    .and_then(|v| {
                        v.get("message")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .map(String::from)
                    })
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| format!("사이드카 음성 스트림 거절 (HTTP {})", res.status));
                return Err(PaidOpError::PreProvider(ApiError::bad_request(&msg)));
            }
            Ok(res) => {
                return Err(PaidOpError::PostDispatch(ApiError::new(
                    502,
                    json!({
                        "statusCode": 502,
                        "error": "Bad Gateway",
                        "message": format!("사이드카 음성 스트림 거절 (HTTP {})", res.status),
                    }),
                )));
            }
            Err(OutboundError::Network) => {
                // 첫 바이트 송출 전 연결 실패 시 로컬 synthesize_voice로 안전 폴백
            }
            Err(_) => {
                return Err(PaidOpError::PostDispatch(ApiError::new(
                    502,
                    json!({
                        "statusCode": 502,
                        "error": "Bad Gateway",
                        "message": "음성 스트리밍 게이트웨이 오류",
                    }),
                )));
            }
        }
    }

    let synthesized = synthesize_voice(state, body)?;
    let ready = synthesized.get("status").and_then(Value::as_str) == Some("ready");
    let Some(b64) = synthesized.get("audioBase64").and_then(Value::as_str) else {
        return Err(PaidOpError::PreProvider(ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "message": "선택한 음성 합성 제공처가 비활성 상태예요.",
            }),
        )));
    };
    if !ready {
        return Err(PaidOpError::PreProvider(ApiError::new(
            503,
            json!({
                "statusCode": 503,
                "error": "Service Unavailable",
                "message": "선택한 음성 합성 제공처가 비활성 상태예요.",
            }),
        )));
    }
    let mime = if synthesized.get("mimeType").and_then(Value::as_str) == Some("audio/mpeg") {
        "audio/mpeg"
    } else {
        "audio/wav"
    };
    let audio_bytes =
        base64_decode_strict(b64).ok_or_else(|| PaidOpError::PostDispatch(upstream_502()))?;
    Ok(build_voice_stream_response(mime, "ts-fallback", audio_bytes))
}
