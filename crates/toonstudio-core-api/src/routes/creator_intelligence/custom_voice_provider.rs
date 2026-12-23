#![forbid(unsafe_code)]
//! 복제 음성 PCM16 WAV 검증, HMAC 메타데이터 바인딩 및 ElevenLabs IVC/STS/TTS HTTP 어댑터.

use serde_json::{json, Value};

use super::{env_enabled, env_trimmed};
use crate::crypto::{constant_time_eq, hex_encode, hmac_sha256, random_uuid_v4};
use crate::http_types::percent_encode_component;
use crate::outbound_http::OutboundRequest;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

pub(super) const CUSTOM_VOICE_CONSENT_POLICY: &str = "own-voice-synthesis-consent";
pub(super) const CUSTOM_VOICE_MAX_SAMPLE_BYTES: usize = 6 * 1024 * 1024;
const MAX_PROVIDER_BYTES: usize = 12 * 1024 * 1024;
const PROVIDER_TIMEOUT_MS: u64 = 50_000;
const ELEVENLABS_BASE: &str = "https://api.elevenlabs.io";

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct WaveInfo {
    pub sample_rate: u32,
    pub channels: u16,
    pub frame_count: u32,
    pub duration_sec: f64,
}

pub(super) fn custom_voice_error(status: u16, code: &str, message: &str) -> ApiError {
    ApiError::new(
        status,
        json!({
            "statusCode": status,
            "error": crate::http_types::reason_phrase(status),
            "code": code,
            "message": message,
        }),
    )
}

pub(super) fn provider_503() -> ApiError {
    ApiError::new(
        503,
        json!({
            "statusCode": 503,
            "error": "Service Unavailable",
            "message": "복제 음성의 저장소 또는 공급자 응답을 확인하지 못했습니다. 자동으로 다시 요청하지 않았습니다.",
        }),
    )
}

pub(super) fn valid_provider_voice_id(id: &str) -> bool {
    (1..=120).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(super) fn provider_configured() -> bool {
    env_enabled("CREATOR_INTELLIGENCE_CUSTOM_VOICE_ENABLED")
        && !env_trimmed("ELEVENLABS_API_KEY").is_empty()
        && std::env::var("CREATOR_CUSTOM_VOICE_METADATA_SECRET")
            .map(|s| s.len() >= 32)
            .unwrap_or(false)
}

fn metadata_binding(owner_id: &str, id: &str, sample_hash: &str) -> Result<String, ApiError> {
    let secret = std::env::var("CREATOR_CUSTOM_VOICE_METADATA_SECRET").unwrap_or_default();
    if secret.len() < 32 {
        return Err(custom_voice_error(
            503,
            "custom_voice_not_configured",
            "복제 음성 공급자가 설정되지 않았습니다.",
        ));
    }
    let payload = serde_json::to_string(&[owner_id, id, sample_hash]).map_err(|_| provider_503())?;
    Ok(hex_encode(&hmac_sha256(secret.as_bytes(), payload.as_bytes())))
}

pub(super) fn inspect_custom_voice_wave(
    bytes: &[u8],
    min_seconds: f64,
    max_seconds: f64,
    required_sample_rate: Option<u32>,
) -> Result<WaveInfo, &'static str> {
    if bytes.len() < 44
        || bytes.len() > CUSTOM_VOICE_MAX_SAMPLE_BYTES
        || &bytes[0..4] != b"RIFF"
        || &bytes[8..12] != b"WAVE"
    {
        return Err("PCM16 WAV 녹음 파일이 필요합니다.");
    }
    let riff_size = u32::from_le_bytes(
        bytes[4..8]
            .try_into()
            .map_err(|_| "WAV 파일 크기가 맞지 않습니다.")?,
    );
    if usize::try_from(riff_size)
        .ok()
        .and_then(|v| v.checked_add(8))
        != Some(bytes.len())
    {
        return Err("WAV 파일 크기가 맞지 않습니다.");
    }
    let mut offset = 12_usize;
    let mut formats = 0_u32;
    let mut data_chunks = 0_u32;
    let mut sample_rate = 0_u32;
    let mut channels = 0_u16;
    let mut block_align = 0_u16;
    let mut data_length = 0_u32;

    while offset < bytes.len() {
        if offset + 8 > bytes.len() {
            return Err("WAV 청크가 손상됐습니다.");
        }
        let tag = &bytes[offset..offset + 4];
        let size = u32::from_le_bytes(
            bytes[offset + 4..offset + 8]
                .try_into()
                .map_err(|_| "WAV 청크가 손상됐습니다.")?,
        );
        let size_usize = usize::try_from(size).map_err(|_| "WAV 청크가 손상됐습니다.")?;
        let end = offset
            .checked_add(8)
            .and_then(|v| v.checked_add(size_usize))
            .ok_or("WAV 청크가 손상됐습니다.")?;
        let next = end
            .checked_add(size_usize % 2)
            .ok_or("WAV 청크가 손상됐습니다.")?;
        if end > bytes.len() || next > bytes.len() {
            return Err("WAV 청크가 손상됐습니다.");
        }
        if tag == b"fmt " {
            formats += 1;
            if size_usize < 16 {
                return Err("16비트 PCM WAV만 지원합니다.");
            }
            let audio_fmt = u16::from_le_bytes([bytes[offset + 8], bytes[offset + 9]]);
            let bits_per_sample = u16::from_le_bytes([bytes[offset + 22], bytes[offset + 23]]);
            if audio_fmt != 1 || bits_per_sample != 16 {
                return Err("16비트 PCM WAV만 지원합니다.");
            }
            channels = u16::from_le_bytes([bytes[offset + 10], bytes[offset + 11]]);
            sample_rate = u32::from_le_bytes([
                bytes[offset + 12],
                bytes[offset + 13],
                bytes[offset + 14],
                bytes[offset + 15],
            ]);
            let byte_rate = u32::from_le_bytes([
                bytes[offset + 16],
                bytes[offset + 17],
                bytes[offset + 18],
                bytes[offset + 19],
            ]);
            block_align = u16::from_le_bytes([bytes[offset + 20], bytes[offset + 21]]);
            if !matches!(channels, 1 | 2)
                || !(8_000..=48_000).contains(&sample_rate)
                || block_align != channels * 2
                || byte_rate != sample_rate.saturating_mul(u32::from(block_align))
            {
                return Err("WAV 샘플 형식이 맞지 않습니다.");
            }
        } else if tag == b"data" {
            data_chunks += 1;
            data_length = size;
        }
        offset = next;
    }

    if formats != 1
        || data_chunks != 1
        || !matches!(channels, 1 | 2)
        || block_align == 0
        || sample_rate == 0
    {
        return Err("녹음 길이는 5~60초여야 합니다.");
    }
    if !data_length.is_multiple_of(u32::from(block_align)) {
        return Err("WAV 샘플 형식이 맞지 않습니다.");
    }
    let frame_count = data_length / u32::from(block_align);
    if frame_count < 1 {
        return Err("녹음 길이가 올바르지 않습니다.");
    }
    let duration_sec = f64::from(frame_count) / f64::from(sample_rate);
    if !duration_sec.is_finite() || duration_sec < min_seconds || duration_sec > max_seconds {
        return Err("녹음 길이는 5~60초여야 합니다.");
    }
    if let Some(req_sr) = required_sample_rate {
        if sample_rate != req_sr {
            return Err("WAV 샘플 형식이 맞지 않습니다.");
        }
    }
    Ok(WaveInfo {
        sample_rate,
        channels,
        frame_count,
        duration_sec,
    })
}

pub(super) fn wrap_pcm24k_wav(pcm: &[u8]) -> Result<Vec<u8>, ApiError> {
    if pcm.is_empty() || !pcm.len().is_multiple_of(2) {
        return Err(provider_503());
    }
    let total_len = 44_usize.checked_add(pcm.len()).ok_or_else(provider_503)?;
    let riff_size = u32::try_from(total_len - 8).map_err(|_| provider_503())?;
    let data_size = u32::try_from(pcm.len()).map_err(|_| provider_503())?;
    let mut wave = Vec::with_capacity(total_len);
    wave.extend_from_slice(b"RIFF");
    wave.extend_from_slice(&riff_size.to_le_bytes());
    wave.extend_from_slice(b"WAVEfmt ");
    wave.extend_from_slice(&16_u32.to_le_bytes());
    wave.extend_from_slice(&1_u16.to_le_bytes());
    wave.extend_from_slice(&1_u16.to_le_bytes());
    wave.extend_from_slice(&24_000_u32.to_le_bytes());
    wave.extend_from_slice(&48_000_u32.to_le_bytes());
    wave.extend_from_slice(&2_u16.to_le_bytes());
    wave.extend_from_slice(&16_u16.to_le_bytes());
    wave.extend_from_slice(b"data");
    wave.extend_from_slice(&data_size.to_le_bytes());
    wave.extend_from_slice(pcm);
    Ok(wave)
}

fn build_multipart_form(
    fields: &[(&str, &str)],
    file_field: &str,
    filename: &str,
    file_ct: &str,
    file_bytes: &[u8],
) -> (String, Vec<u8>) {
    let boundary = format!("----ToonStudioVoice{}", random_uuid_v4().replace('-', ""));
    let mut out = Vec::with_capacity(file_bytes.len() + 512);
    for (name, val) in fields {
        out.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        out.extend_from_slice(
            format!("Content-Disposition: form-data; name=\"{name}\"\r\n\r\n{val}\r\n").as_bytes(),
        );
    }
    out.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    out.extend_from_slice(
        format!(
            "Content-Disposition: form-data; name=\"{file_field}\"; filename=\"{filename}\"\r\nContent-Type: {file_ct}\r\n\r\n"
        )
        .as_bytes(),
    );
    out.extend_from_slice(file_bytes);
    out.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    (format!("multipart/form-data; boundary={boundary}"), out)
}

fn elevenlabs_api_key() -> Result<String, ApiError> {
    if !provider_configured() {
        return Err(custom_voice_error(
            503,
            "custom_voice_not_configured",
            "복제 음성 공급자가 설정되지 않았습니다.",
        ));
    }
    Ok(env_trimmed("ELEVENLABS_API_KEY"))
}

pub(super) fn elevenlabs_create(
    state: &CoreState,
    owner_id: &str,
    voice_id: &str,
    sample_hash: &str,
    sample: &[u8],
) -> Result<(String, bool), ApiError> {
    let api_key = elevenlabs_api_key()?;
    let binding = metadata_binding(owner_id, voice_id, sample_hash)?;
    let labels = json!({
        "toonstudio_voice_id": voice_id,
        "toonstudio_binding": binding,
    })
    .to_string();
    let voice_name = format!("toonstudio-{voice_id}");
    let (ct, body) = build_multipart_form(
        &[("name", &voice_name), ("labels", &labels)],
        "files",
        "recording.wav",
        "audio/wav",
        sample,
    );
    let res = state
        .outbound
        .execute(&OutboundRequest {
            method: "POST".into(),
            url: format!("{ELEVENLABS_BASE}/v1/voices/add"),
            headers: vec![("xi-api-key".into(), api_key), ("Content-Type".into(), ct)],
            body: Some(body.into()),
            timeout_ms: PROVIDER_TIMEOUT_MS,
            max_response_bytes: 128_000,
        })
        .map_err(|_| provider_503())?;
    if !(200..300).contains(&res.status) {
        return Err(provider_503());
    }
    let val: Value = serde_json::from_slice(&res.body).map_err(|_| provider_503())?;
    let Some(vid) = val
        .get("voice_id")
        .and_then(Value::as_str)
        .filter(|s| valid_provider_voice_id(s))
    else {
        return Err(provider_503());
    };
    let Some(req_ver) = val.get("requires_verification").and_then(Value::as_bool) else {
        return Err(provider_503());
    };
    Ok((vid.to_string(), req_ver))
}

pub(super) fn elevenlabs_find(
    state: &CoreState,
    owner_id: &str,
    voice_id: &str,
    sample_hash: &str,
) -> Result<Option<(String, bool)>, ApiError> {
    let api_key = elevenlabs_api_key()?;
    let expected_binding = metadata_binding(owner_id, voice_id, sample_hash)?;
    let expected_name = format!("toonstudio-{voice_id}");
    let url = format!(
        "{ELEVENLABS_BASE}/v2/voices?page_size=100&search={}",
        percent_encode_component(&expected_name)
    );
    let res = state
        .outbound
        .execute(&OutboundRequest {
            method: "GET".into(),
            url,
            headers: vec![("xi-api-key".into(), api_key)],
            body: None,
            timeout_ms: PROVIDER_TIMEOUT_MS,
            max_response_bytes: 1_000_000,
        })
        .map_err(|_| provider_503())?;
    if !(200..300).contains(&res.status) {
        return Err(provider_503());
    }
    let val: Value = serde_json::from_slice(&res.body).map_err(|_| provider_503())?;
    let voices = val
        .get("voices")
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 100)
        .ok_or_else(provider_503)?;
    let mut matches: Vec<(String, bool)> = Vec::new();
    for item in voices {
        let Some(vid) = item
            .get("voice_id")
            .and_then(Value::as_str)
            .filter(|s| valid_provider_voice_id(s))
        else {
            continue;
        };
        if item.get("name").and_then(Value::as_str) != Some(expected_name.as_str()) {
            continue;
        }
        let labels = item.get("labels").and_then(Value::as_object);
        let label_vid = labels
            .and_then(|m| m.get("toonstudio_voice_id"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let label_bind = labels
            .and_then(|m| m.get("toonstudio_binding"))
            .and_then(Value::as_str)
            .unwrap_or("");
        if label_vid == voice_id
            && constant_time_eq(label_bind.as_bytes(), expected_binding.as_bytes())
        {
            let vv = item.get("voice_verification").and_then(Value::as_object);
            let req_ver = vv
                .and_then(|v| v.get("requires_verification"))
                .and_then(Value::as_bool)
                != Some(false)
                || vv
                    .and_then(|v| v.get("is_verified"))
                    .and_then(Value::as_bool)
                    == Some(false);
            matches.push((vid.to_string(), req_ver));
        }
    }
    if matches.len() > 1 {
        return Err(provider_503());
    }
    Ok(matches.into_iter().next())
}

pub(super) fn elevenlabs_remove(state: &CoreState, provider_id: &str) -> Result<(), ApiError> {
    if !valid_provider_voice_id(provider_id) {
        return Err(provider_503());
    }
    let api_key = elevenlabs_api_key()?;
    let res = state
        .outbound
        .execute(&OutboundRequest {
            method: "DELETE".into(),
            url: format!(
                "{ELEVENLABS_BASE}/v1/voices/{}",
                percent_encode_component(provider_id)
            ),
            headers: vec![("xi-api-key".into(), api_key)],
            body: None,
            timeout_ms: PROVIDER_TIMEOUT_MS,
            max_response_bytes: 32_000,
        })
        .map_err(|_| provider_503())?;
    if res.status == 404 {
        return Ok(());
    }
    if !(200..300).contains(&res.status) {
        return Err(provider_503());
    }
    let val: Value = serde_json::from_slice(&res.body).map_err(|_| provider_503())?;
    if val.get("status").and_then(Value::as_str) != Some("ok") {
        return Err(provider_503());
    }
    Ok(())
}

pub(super) fn elevenlabs_convert(
    state: &CoreState,
    provider_id: &str,
    audio: &[u8],
) -> Result<Vec<u8>, ApiError> {
    if !valid_provider_voice_id(provider_id) {
        return Err(provider_503());
    }
    let api_key = elevenlabs_api_key()?;
    let (ct, body) = build_multipart_form(
        &[("model_id", "eleven_multilingual_sts_v2")],
        "audio",
        "source.wav",
        "audio/wav",
        audio,
    );
    let res = state
        .outbound
        .execute(&OutboundRequest {
            method: "POST".into(),
            url: format!(
                "{ELEVENLABS_BASE}/v1/voice-changer/{}?output_format=wav_24000",
                percent_encode_component(provider_id)
            ),
            headers: vec![("xi-api-key".into(), api_key), ("Content-Type".into(), ct)],
            body: Some(body.into()),
            timeout_ms: PROVIDER_TIMEOUT_MS,
            max_response_bytes: MAX_PROVIDER_BYTES,
        })
        .map_err(|_| provider_503())?;
    if !(200..300).contains(&res.status) || res.body.is_empty() {
        return Err(provider_503());
    }
    Ok(res.body.to_vec())
}

pub(super) fn elevenlabs_synthesize(
    state: &CoreState,
    provider_id: &str,
    text: &str,
) -> Result<Vec<u8>, ApiError> {
    if !valid_provider_voice_id(provider_id) {
        return Err(provider_503());
    }
    let api_key = elevenlabs_api_key()?;
    let body = serde_json::to_vec(&json!({ "text": text, "model_id": "eleven_multilingual_v2" }))
        .map_err(|_| provider_503())?;
    let res = state
        .outbound
        .execute(&OutboundRequest {
            method: "POST".into(),
            url: format!(
                "{ELEVENLABS_BASE}/v1/text-to-speech/{}?output_format=pcm_24000",
                percent_encode_component(provider_id)
            ),
            headers: vec![
                ("xi-api-key".into(), api_key),
                ("Content-Type".into(), "application/json".into()),
            ],
            body: Some(body.into()),
            timeout_ms: PROVIDER_TIMEOUT_MS,
            max_response_bytes: MAX_PROVIDER_BYTES,
        })
        .map_err(|_| provider_503())?;
    if !(200..300).contains(&res.status) {
        return Err(provider_503());
    }
    wrap_pcm24k_wav(&res.body)
}
