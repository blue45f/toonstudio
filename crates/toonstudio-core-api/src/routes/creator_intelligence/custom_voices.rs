#![forbid(unsafe_code)]
//! 복제 음성(`CustomVoiceController`, `/api/creator-intelligence/custom-voices*` 6개 경로) 영속 원장 및 생명주기 핸들러.

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::admission::{
    enforce_custom_voice_user_limit, execute_paid, PaidOpError, PaidOperation,
};
use super::custom_voice_provider::{
    custom_voice_error, elevenlabs_convert, elevenlabs_create, elevenlabs_find, elevenlabs_remove,
    elevenlabs_synthesize, inspect_custom_voice_wave, provider_503, provider_configured,
    CUSTOM_VOICE_CONSENT_POLICY, CUSTOM_VOICE_MAX_SAMPLE_BYTES,
};
use super::{
    base64_decode_strict, no_store_json, parse_json_object, valid_idempotency_key_format,
    CreatorIntelligenceLedger,
};
use crate::crypto::{base64_encode, format_iso8601_utc, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::Ledger;
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const CUSTOM_VOICE_MAX_PER_USER: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct CustomVoiceRecord {
    pub id: String,
    pub owner_id: String,
    pub key_hash: String,
    pub request_hash: String,
    pub sample_hash: String,
    pub name: String,
    pub provider: String,
    pub provider_voice_id: Option<String>,
    pub state: String,
    pub consent_policy: String,
    pub consent_at_ms: u64,
    pub revoked_at_ms: Option<u64>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

pub(super) fn input_400() -> ApiError {
    ApiError::bad_request("복제 음성 입력 형식을 확인해 주세요.")
}

pub(super) fn missing_404() -> ApiError {
    custom_voice_error(404, "custom_voice_missing", "현재 계정의 복제 음성을 찾을 수 없습니다.")
}

fn unavailable_403() -> ApiError {
    custom_voice_error(
        403,
        "custom_voice_unavailable",
        "동의와 공급자 확인이 유효한 음성만 생성에 사용할 수 있습니다.",
    )
}

fn lock_err<E>(_: E) -> ApiError {
    database_unavailable_503(CreatorIntelligenceLedger::NAME)
}

pub(super) fn public_voice_json(rec: &CustomVoiceRecord) -> Value {
    json!({
        "id": rec.id,
        "name": rec.name,
        "provider": rec.provider,
        "state": rec.state,
        "consentPolicy": rec.consent_policy,
        "consentAtIso": format_iso8601_utc(rec.consent_at_ms),
        "revokedAtIso": rec.revoked_at_ms.map(format_iso8601_utc),
        "createdAtIso": format_iso8601_utc(rec.created_at_ms),
        "updatedAtIso": format_iso8601_utc(rec.updated_at_ms),
    })
}

pub(super) fn require_custom_voice_owner(
    state: &CoreState,
    ctx: &RequestContext,
) -> Result<String, ApiError> {
    let raw = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.trim())
        .filter(|s| !s.is_empty() && s.len() <= 240)
        .ok_or_else(|| {
            ApiError::unauthorized(None, "복제 음성은 로그인한 계정에서만 사용할 수 있습니다.")
        })?;
    enforce_custom_voice_user_limit(state, raw)?;
    Ok(raw.to_string())
}

pub(super) fn require_voice_id(raw: &str) -> Result<String, ApiError> {
    if !is_valid_uuid(raw) {
        return Err(input_400());
    }
    Ok(raw.to_string())
}

pub(super) fn require_request_key(req: &HttpRequest) -> Result<String, ApiError> {
    let key = req.single_header("idempotency-key").map(str::trim).unwrap_or("");
    if !valid_idempotency_key_format(key) {
        return Err(custom_voice_error(400, "custom_voice_key_required", "요청 식별자가 필요합니다."));
    }
    Ok(key.to_string())
}

pub(super) fn check_strict_keys(map: &Map<String, Value>, allowed: &[&str]) -> Result<(), ApiError> {
    if map.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(input_400());
    }
    Ok(())
}

pub(super) fn require_trimmed_str<'a>(map: &'a Map<String, Value>, key: &str, min: usize, max: usize) -> Result<&'a str, ApiError> {
    map.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| (min..=max).contains(&s.chars().count()))
        .ok_or_else(input_400)
}

pub(super) fn require_true(map: &Map<String, Value>, key: &str) -> Result<(), ApiError> {
    if map.get(key).and_then(Value::as_bool) != Some(true) {
        return Err(input_400());
    }
    Ok(())
}

pub(super) fn decode_canonical_audio(raw_b64: &str, err_code: &str, err_msg: &str) -> Result<Vec<u8>, ApiError> {
    base64_decode_strict(raw_b64)
        .filter(|bytes| base64_encode(bytes) == raw_b64)
        .ok_or_else(|| custom_voice_error(400, err_code, err_msg))
}

fn get_owned(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    owner_id: &str,
    id: &str,
) -> Result<CustomVoiceRecord, ApiError> {
    state.journal.run(state, ledger, true, || {
        let data = ledger.lock().map_err(lock_err)?;
        data.custom_voices
            .get(id)
            .filter(|v| v.owner_id == owner_id)
            .cloned()
            .ok_or_else(missing_404)
    })
}

fn get_active(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    owner_id: &str,
    id: &str,
) -> Result<(CustomVoiceRecord, String), ApiError> {
    let rec = get_owned(state, ledger, owner_id, id)?;
    let Some(pvid) = rec.provider_voice_id.clone() else {
        return Err(unavailable_403());
    };
    if rec.state != "ready" || rec.revoked_at_ms.is_some() {
        return Err(unavailable_403());
    }
    Ok((rec, pvid))
}

fn attach_voice(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    owner_id: &str,
    id: &str,
    provider_id: String,
    verification_required: bool,
) -> Result<CustomVoiceRecord, ApiError> {
    state.journal.run(state, ledger, false, || {
        let mut data = ledger.lock().map_err(lock_err)?;
        let rec = data
            .custom_voices
            .get_mut(id)
            .filter(|v| v.owner_id == owner_id && v.state != "deleted")
            .ok_or_else(missing_404)?;
        rec.provider_voice_id = Some(provider_id);
        rec.state = if rec.revoked_at_ms.is_some() {
            "delete-pending"
        } else if verification_required {
            "verification-required"
        } else {
            "ready"
        }
        .to_string();
        rec.updated_at_ms = unix_timestamp_ms();
        Ok(rec.clone())
    })
}

fn remove_flow(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    owner_id: &str,
    id: &str,
) -> Result<CustomVoiceRecord, ApiError> {
    let revoked = state.journal.run(state, ledger, false, || {
        let mut data = ledger.lock().map_err(lock_err)?;
        let rec = data
            .custom_voices
            .get_mut(id)
            .filter(|v| v.owner_id == owner_id)
            .ok_or_else(missing_404)?;
        let now = unix_timestamp_ms();
        rec.revoked_at_ms.get_or_insert(now);
        if rec.state != "deleted" {
            rec.state = "delete-pending".to_string();
        }
        rec.updated_at_ms = now;
        Ok(rec.clone())
    })?;
    if revoked.state == "deleted" {
        return Ok(revoked);
    }
    let provider_id = match revoked.provider_voice_id.clone() {
        Some(pid) => Some(pid),
        None => elevenlabs_find(state, &revoked.owner_id, &revoked.id, &revoked.sample_hash)
            .ok()
            .flatten()
            .map(|(pid, _)| pid),
    };
    let Some(pid) = provider_id else {
        return Ok(revoked);
    };
    if elevenlabs_remove(state, &pid).is_err() {
        return get_owned(state, ledger, owner_id, id);
    }
    state.journal.run(state, ledger, false, || {
        let mut data = ledger.lock().map_err(lock_err)?;
        let rec = data
            .custom_voices
            .get_mut(id)
            .filter(|v| v.owner_id == owner_id)
            .ok_or_else(missing_404)?;
        let now = unix_timestamp_ms();
        rec.state = "deleted".to_string();
        rec.revoked_at_ms.get_or_insert(now);
        rec.updated_at_ms = now;
        Ok(rec.clone())
    })
}

fn handle_list(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    owner_id: &str,
) -> Result<HttpResponse, ApiError> {
    let voices: Vec<Value> = state.journal.run(state, ledger, true, || {
        let data = ledger.lock().map_err(lock_err)?;
        let mut owned: Vec<&CustomVoiceRecord> = data
            .custom_voices
            .values()
            .filter(|v| v.owner_id == owner_id)
            .collect();
        owned.sort_by(|a, b| {
            (a.state == "deleted")
                .cmp(&(b.state == "deleted"))
                .then_with(|| b.updated_at_ms.cmp(&a.updated_at_ms))
        });
        Ok(owned.into_iter().take(100).map(public_voice_json).collect())
    })?;
    Ok(no_store_json(
        200,
        &json!({
            "configured": provider_configured(),
            "voices": voices,
            "paidProvider": true,
            "walletBilling": false,
        }),
    ))
}

fn handle_create(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    req: &HttpRequest,
    owner_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_object(req).map_err(|_| input_400())?;
    check_strict_keys(
        &body,
        &["expectedOwnerId", "requestId", "name", "sampleBase64", "consent"],
    )?;
    let expected_owner = require_trimmed_str(&body, "expectedOwnerId", 1, 240)?;
    let request_id = body
        .get("requestId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(input_400)?;
    let name = require_trimmed_str(&body, "name", 1, 80)?;
    let max_b64 = CUSTOM_VOICE_MAX_SAMPLE_BYTES.div_ceil(3) * 4;
    let sample_b64 = body
        .get("sampleBase64")
        .and_then(Value::as_str)
        .filter(|s| (64..=max_b64).contains(&s.len()))
        .ok_or_else(input_400)?;
    let consent = body.get("consent").and_then(Value::as_object).ok_or_else(input_400)?;
    check_strict_keys(consent, &["policy", "ownVoice", "allowSynthesis", "allowProviderProcessing"])?;
    if consent.get("policy").and_then(Value::as_str) != Some(CUSTOM_VOICE_CONSENT_POLICY) {
        return Err(input_400());
    }
    require_true(consent, "ownVoice")?;
    require_true(consent, "allowSynthesis")?;
    require_true(consent, "allowProviderProcessing")?;

    let key = require_request_key(req)?;
    if expected_owner != owner_id {
        return Err(custom_voice_error(
            403,
            "custom_voice_account_changed",
            "등록을 시작한 계정이 바뀌었습니다. 현재 계정에서 다시 확인하세요.",
        ));
    }
    let sample = decode_canonical_audio(
        sample_b64,
        "custom_voice_sample_invalid",
        "녹음 파일 인코딩이 올바르지 않습니다.",
    )?;
    if let Err(msg) = inspect_custom_voice_wave(&sample, 5.0, 60.0, None) {
        return Err(custom_voice_error(400, "custom_voice_sample_invalid", msg));
    }
    let sample_hash = sha256_hex(&sample);
    let req_hash_src = serde_json::to_string(&json!([name, sample_hash, Value::Object(consent.clone())]))
        .unwrap_or_default();
    let request_hash = sha256_hex(req_hash_src.as_bytes());
    let key_hash = sha256_hex(key.as_bytes());

    let existing_by_key: Option<CustomVoiceRecord> = state.journal.run(state, ledger, true, || {
        let data = ledger.lock().map_err(lock_err)?;
        Ok(data
            .custom_voices
            .values()
            .find(|v| v.owner_id == owner_id && v.key_hash == key_hash)
            .cloned())
    })?;
    if let Some(prev) = existing_by_key {
        if prev.request_hash != request_hash {
            return Err(custom_voice_error(
                409,
                "custom_voice_key_reused",
                "요청 식별자가 다른 녹음에 재사용됐습니다.",
            ));
        }
        return Ok(no_store_json(201, &public_voice_json(&prev)));
    }
    if !provider_configured() {
        return Err(custom_voice_error(
            503,
            "custom_voice_not_configured",
            "복제 음성 공급자가 설정되지 않았습니다.",
        ));
    }

    let fp_payload = json!({ "requestId": request_id, "requestHash": request_hash });
    let created_voice = execute_paid(
        state,
        ledger,
        PaidOperation::VoiceClone,
        owner_id,
        Some(&key),
        &fp_payload,
        || {
            enum ClaimOutcome {
                Existing(CustomVoiceRecord),
                Created(CustomVoiceRecord),
                Rejected(ApiError),
            }
            let claimed = state
                .journal
                .run(state, ledger, false, || {
                    let mut data = ledger.lock().map_err(lock_err)?;
                    if let Some(prev) = data
                        .custom_voices
                        .values()
                        .find(|v| v.owner_id == owner_id && v.key_hash == key_hash)
                        .cloned()
                    {
                        if prev.request_hash != request_hash {
                            return Ok(ClaimOutcome::Rejected(custom_voice_error(
                                409,
                                "custom_voice_key_reused",
                                "요청 식별자가 다른 녹음에 재사용됐습니다.",
                            )));
                        }
                        return Ok(ClaimOutcome::Existing(prev));
                    }
                    if let Some(same) = data
                        .custom_voices
                        .values()
                        .find(|v| {
                            v.owner_id == owner_id
                                && v.sample_hash == sample_hash
                                && v.state != "deleted"
                        })
                        .cloned()
                    {
                        return Ok(ClaimOutcome::Existing(same));
                    }
                    let active_count = data
                        .custom_voices
                        .values()
                        .filter(|v| v.owner_id == owner_id && v.state != "deleted")
                        .count();
                    if active_count >= CUSTOM_VOICE_MAX_PER_USER {
                        return Ok(ClaimOutcome::Rejected(custom_voice_error(
                            409,
                            "custom_voice_capacity",
                            "복제 음성은 계정당 10개까지 보관할 수 있습니다. 이전 음성 삭제를 먼저 완료하세요.",
                        )));
                    }
                    let now = unix_timestamp_ms();
                    let rec = CustomVoiceRecord {
                        id: random_uuid_v4(),
                        owner_id: owner_id.to_string(),
                        key_hash: key_hash.clone(),
                        request_hash: request_hash.clone(),
                        sample_hash: sample_hash.clone(),
                        name: name.to_string(),
                        provider: "elevenlabs".to_string(),
                        provider_voice_id: None,
                        state: "creating".to_string(),
                        consent_policy: CUSTOM_VOICE_CONSENT_POLICY.to_string(),
                        consent_at_ms: now,
                        revoked_at_ms: None,
                        created_at_ms: now,
                        updated_at_ms: now,
                    };
                    data.custom_voices.insert(rec.id.clone(), rec.clone());
                    Ok(ClaimOutcome::Created(rec))
                })
                .map_err(PaidOpError::PreProvider)?;

            let voice = match claimed {
                ClaimOutcome::Rejected(err) => return Err(PaidOpError::PreProvider(err)),
                ClaimOutcome::Existing(existing) => return Ok(existing),
                ClaimOutcome::Created(v) => v,
            };
            match elevenlabs_create(state, &voice.owner_id, &voice.id, &voice.sample_hash, &sample)
            {
                Ok((pid, req_ver)) => {
                    let attached = attach_voice(state, ledger, owner_id, &voice.id, pid, req_ver)
                        .map_err(PaidOpError::PostDispatch)?;
                    if attached.revoked_at_ms.is_some() {
                        return remove_flow(state, ledger, owner_id, &voice.id)
                            .map_err(PaidOpError::PostDispatch);
                    }
                    Ok(attached)
                }
                Err(_) => {
                    let _ = state.journal.run(state, ledger, false, || {
                        let mut data = ledger.lock().map_err(lock_err)?;
                        if let Some(rec) = data
                            .custom_voices
                            .get_mut(&voice.id)
                            .filter(|v| v.owner_id == owner_id && v.state == "creating")
                        {
                            rec.state = "ambiguous".to_string();
                            rec.updated_at_ms = unix_timestamp_ms();
                        }
                        Ok(())
                    });
                    get_owned(state, ledger, owner_id, &voice.id).map_err(PaidOpError::PostDispatch)
                }
            }
        },
    )?;
    Ok(no_store_json(201, &public_voice_json(&created_voice)))
}

fn handle_refresh(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    owner_id: &str,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let voice = get_owned(state, ledger, owner_id, id)?;
    if voice.state == "deleted" || voice.state == "ready" {
        return Ok(no_store_json(201, &public_voice_json(&voice)));
    }
    if voice.revoked_at_ms.is_some() {
        let removed = remove_flow(state, ledger, owner_id, id)?;
        return Ok(no_store_json(201, &public_voice_json(&removed)));
    }
    if let Some((pid, req_ver)) =
        elevenlabs_find(state, &voice.owner_id, &voice.id, &voice.sample_hash)?
    {
        let attached = attach_voice(state, ledger, owner_id, id, pid, req_ver)?;
        return Ok(no_store_json(201, &public_voice_json(&attached)));
    }
    Ok(no_store_json(201, &public_voice_json(&voice)))
}

fn handle_convert(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    req: &HttpRequest,
    owner_id: &str,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_object(req).map_err(|_| input_400())?;
    check_strict_keys(&body, &["expectedOwnerId", "audioBase64", "consent"])?;
    let expected_owner = require_trimmed_str(&body, "expectedOwnerId", 1, 240)?;
    let max_b64 = CUSTOM_VOICE_MAX_SAMPLE_BYTES.div_ceil(3) * 4;
    let audio_b64 = body
        .get("audioBase64")
        .and_then(Value::as_str)
        .filter(|s| (64..=max_b64).contains(&s.len()))
        .ok_or_else(input_400)?;
    let consent = body.get("consent").and_then(Value::as_object).ok_or_else(input_400)?;
    check_strict_keys(consent, &["ownOrAuthorizedSource", "allowVoiceConversion", "allowProviderProcessing"])?;
    require_true(consent, "ownOrAuthorizedSource")?;
    require_true(consent, "allowVoiceConversion")?;
    require_true(consent, "allowProviderProcessing")?;

    let key = require_request_key(req)?;
    if expected_owner != owner_id {
        return Err(custom_voice_error(
            403,
            "custom_voice_account_changed",
            "변환을 시작한 계정이 바뀌었습니다.",
        ));
    }
    let sample = decode_canonical_audio(
        audio_b64,
        "custom_voice_audio_invalid",
        "변환할 녹음의 인코딩이 올바르지 않습니다.",
    )?;
    if inspect_custom_voice_wave(&sample, 1.0, 60.0, None).is_err() {
        return Err(custom_voice_error(
            400,
            "custom_voice_audio_invalid",
            "1~60초, 최대 6 MiB의 PCM16 WAV 녹음을 사용해 주세요.",
        ));
    }
    let (original, _) = get_active(state, ledger, owner_id, id)?;
    if !provider_configured() {
        return Err(custom_voice_error(
            503,
            "custom_voice_not_configured",
            "등록 음성 변환 공급자가 설정되지 않았습니다.",
        ));
    }
    let fp_payload = json!({
        "kind": "voice-conversion",
        "voiceId": id,
        "consentAt": format_iso8601_utc(original.consent_at_ms),
        "audioHash": sha256_hex(&sample),
        "consent": Value::Object(consent.clone()),
    });
    let output = execute_paid(state, ledger, PaidOperation::Voice, owner_id, Some(&key), &fp_payload, || {
        let (_, provider_vid) = get_active(state, ledger, owner_id, id).map_err(PaidOpError::PreProvider)?;
        let bytes = elevenlabs_convert(state, &provider_vid, &sample).map_err(PaidOpError::PostDispatch)?;
        let info = inspect_custom_voice_wave(&bytes, 0.1, 65.0, Some(24_000))
            .map_err(|_| PaidOpError::PostDispatch(provider_503()))?;
        let _ = get_active(state, ledger, owner_id, id).map_err(PaidOpError::PostDispatch)?;
        Ok(json!({
            "status": "ready", "provider": "elevenlabs", "model": "eleven_multilingual_sts_v2",
            "voice": id, "mimeType": "audio/wav", "audioBase64": base64_encode(&bytes),
            "sampleRate": info.sample_rate, "channels": info.channels,
            "durationSec": info.duration_sec, "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        }))
    })?;
    let _ = get_active(state, ledger, owner_id, id)?;
    Ok(no_store_json(201, &output))
}

fn handle_synthesize(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    req: &HttpRequest,
    owner_id: &str,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_object(req).map_err(|_| input_400())?;
    check_strict_keys(&body, &["text"])?;
    let text = require_trimmed_str(&body, "text", 1, 1_500)?;
    let key = require_request_key(req)?;
    let (original, _) = get_active(state, ledger, owner_id, id)?;
    if !provider_configured() {
        return Err(custom_voice_error(
            503,
            "custom_voice_not_configured",
            "복제 음성 공급자가 설정되지 않았습니다.",
        ));
    }
    let fp_payload = json!({
        "voiceId": id,
        "consentAt": format_iso8601_utc(original.consent_at_ms),
        "text": text,
    });
    let output = execute_paid(state, ledger, PaidOperation::Voice, owner_id, Some(&key), &fp_payload, || {
        let (_, provider_vid) = get_active(state, ledger, owner_id, id).map_err(PaidOpError::PreProvider)?;
        let wav = elevenlabs_synthesize(state, &provider_vid, text).map_err(PaidOpError::PostDispatch)?;
        let _ = get_active(state, ledger, owner_id, id).map_err(PaidOpError::PostDispatch)?;
        Ok(json!({
            "status": "ready", "provider": "elevenlabs", "model": "eleven_multilingual_v2",
            "voice": id, "mimeType": "audio/wav", "audioBase64": base64_encode(&wav),
            "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
        }))
    })?;
    let _ = get_active(state, ledger, owner_id, id)?;
    Ok(no_store_json(201, &output))
}

pub(super) fn handle_custom_voices(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_lower: &[&str],
    sub_orig: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    if state.config.is_pg17_domain_enabled("creator-intelligence") {
        return super::custom_voices_pg17::handle_custom_voices_pg17(
            state, ledger, req, ctx, sub_lower, sub_orig,
        );
    }
    match (&req.method, sub_lower) {
        (HttpMethod::Get | HttpMethod::Head, []) => {
            let owner = require_custom_voice_owner(state, ctx)?;
            handle_list(state, ledger, &owner).map(Some)
        }
        (HttpMethod::Post, []) => {
            let owner = require_custom_voice_owner(state, ctx)?;
            handle_create(state, ledger, req, &owner).map(Some)
        }
        (HttpMethod::Post, [_, "refresh"]) => {
            let owner = require_custom_voice_owner(state, ctx)?;
            let id = require_voice_id(sub_orig.first().copied().unwrap_or(""))?;
            handle_refresh(state, ledger, &owner, &id).map(Some)
        }
        (HttpMethod::Delete, [_]) => {
            let owner = require_custom_voice_owner(state, ctx)?;
            let id = require_voice_id(sub_orig.first().copied().unwrap_or(""))?;
            let removed = remove_flow(state, ledger, &owner, &id)?;
            Ok(Some(no_store_json(200, &public_voice_json(&removed))))
        }
        (HttpMethod::Post, [_, "convert"]) => {
            let owner = require_custom_voice_owner(state, ctx)?;
            let id = require_voice_id(sub_orig.first().copied().unwrap_or(""))?;
            handle_convert(state, ledger, req, &owner, &id).map(Some)
        }
        (HttpMethod::Post, [_, "synthesize"]) => {
            let owner = require_custom_voice_owner(state, ctx)?;
            let id = require_voice_id(sub_orig.first().copied().unwrap_or(""))?;
            handle_synthesize(state, ledger, req, &owner, &id).map(Some)
        }
        _ => Ok(None),
    }
}
