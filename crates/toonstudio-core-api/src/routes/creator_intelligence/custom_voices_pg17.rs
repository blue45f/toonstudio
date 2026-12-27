#![forbid(unsafe_code)]
//! 복제 음성(`/api/creator-intelligence/custom-voices*` 6개 경로) PostgreSQL 17 직접 저장소 어댑터.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::admission::{execute_paid, PaidOpError, PaidOperation};
use super::custom_voice_provider::{
    custom_voice_error, elevenlabs_convert, elevenlabs_create, elevenlabs_find, elevenlabs_remove,
    elevenlabs_synthesize, inspect_custom_voice_wave, provider_503, provider_configured,
    CUSTOM_VOICE_CONSENT_POLICY, CUSTOM_VOICE_MAX_SAMPLE_BYTES,
};
use super::custom_voices::{
    check_strict_keys, decode_canonical_audio, input_400, missing_404, require_custom_voice_owner,
    require_request_key, require_trimmed_str, require_true, require_voice_id,
};
use super::{parse_json_object, CreatorIntelligenceLedger};
use crate::crypto::{
    base64_encode, constant_time_eq, format_iso8601_utc, sha256_hex, unix_timestamp_ms,
};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::creator_intelligence as pg_ci;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const PG17_DOMAIN: &str = "creator-intelligence";
const CACHE_CONTROL_PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";

fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_CONTROL_PRIVATE_NO_STORE);
    res
}

fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), CACHE_CONTROL_PRIVATE_NO_STORE.into()));
    err
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => custom_voice_error(403, "custom_voice_unavailable", &m),
        PgRwError::NotFound(m) => custom_voice_error(404, "custom_voice_missing", &m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(
            code.as_deref().unwrap_or("custom_voice_conflict"),
            &message,
            details,
        ),
        PgRwError::RateLimited(m) => custom_voice_error(429, "rate_limited", &m),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503(PG17_DOMAIN)
        }
    };
    private_no_store_err(mapped)
}

fn remove_flow_pg17(
    state: &CoreState,
    pool: &PgRwPool,
    owner_id: &str,
    id: &str,
) -> Result<pg_ci::CustomVoiceRecord, ApiError> {
    let Some(revoked) =
        pg_ci::begin_delete_custom_voice(pool, owner_id, id).map_err(map_pg_rw_error)?
    else {
        return Err(private_no_store_err(missing_404()));
    };
    if revoked.state == pg_ci::CustomVoiceState::Deleted {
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
        return pg_ci::get_custom_voice_for_user(pool, owner_id, id)
            .map_err(map_pg_rw_error)?
            .ok_or_else(|| private_no_store_err(missing_404()));
    }
    pg_ci::finalize_delete_custom_voice(pool, owner_id, id).map_err(map_pg_rw_error)
}

fn handle_list_pg17(pool: &PgRwPool, owner_id: &str) -> Result<HttpResponse, ApiError> {
    let voices = pg_ci::list_custom_voices(pool, owner_id).map_err(map_pg_rw_error)?;
    let public_voices: Vec<Value> = voices
        .iter()
        .map(pg_ci::CustomVoiceRecord::to_public_json)
        .collect();
    Ok(private_no_store_json(
        200,
        &json!({
            "configured": provider_configured(),
            "voices": public_voices,
            "paidProvider": true,
            "walletBilling": false,
        }),
    ))
}

fn handle_create_pg17(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    pool: &PgRwPool,
    req: &HttpRequest,
    owner_id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_object(req).map_err(|_| private_no_store_err(input_400()))?;
    check_strict_keys(
        &body,
        &[
            "expectedOwnerId",
            "requestId",
            "name",
            "sampleBase64",
            "consent",
        ],
    )
    .map_err(private_no_store_err)?;
    let expected_owner =
        require_trimmed_str(&body, "expectedOwnerId", 1, 240).map_err(private_no_store_err)?;
    let request_id = body
        .get("requestId")
        .and_then(Value::as_str)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(|| private_no_store_err(input_400()))?;
    let name = require_trimmed_str(&body, "name", 1, 80).map_err(private_no_store_err)?;
    let max_b64 = CUSTOM_VOICE_MAX_SAMPLE_BYTES.div_ceil(3) * 4;
    let sample_b64 = body
        .get("sampleBase64")
        .and_then(Value::as_str)
        .filter(|s| (64..=max_b64).contains(&s.len()))
        .ok_or_else(|| private_no_store_err(input_400()))?;
    let consent = body
        .get("consent")
        .and_then(Value::as_object)
        .ok_or_else(|| private_no_store_err(input_400()))?;
    check_strict_keys(
        consent,
        &[
            "policy",
            "ownVoice",
            "allowSynthesis",
            "allowProviderProcessing",
        ],
    )
    .map_err(private_no_store_err)?;
    if consent.get("policy").and_then(Value::as_str) != Some(CUSTOM_VOICE_CONSENT_POLICY) {
        return Err(private_no_store_err(input_400()));
    }
    require_true(consent, "ownVoice").map_err(private_no_store_err)?;
    require_true(consent, "allowSynthesis").map_err(private_no_store_err)?;
    require_true(consent, "allowProviderProcessing").map_err(private_no_store_err)?;

    let key = require_request_key(req).map_err(private_no_store_err)?;
    if expected_owner != owner_id {
        return Err(private_no_store_err(custom_voice_error(
            403,
            "custom_voice_account_changed",
            "등록을 시작한 계정이 바뀌었습니다. 현재 계정에서 다시 확인하세요.",
        )));
    }
    let sample = decode_canonical_audio(
        sample_b64,
        "custom_voice_sample_invalid",
        "녹음 파일 인코딩이 올바르지 않습니다.",
    )
    .map_err(private_no_store_err)?;
    if let Err(msg) = inspect_custom_voice_wave(&sample, 5.0, 60.0, None) {
        return Err(private_no_store_err(custom_voice_error(
            400,
            "custom_voice_sample_invalid",
            msg,
        )));
    }
    let sample_hash = sha256_hex(&sample);
    let req_hash_src =
        serde_json::to_string(&json!([name, sample_hash, Value::Object(consent.clone())]))
            .unwrap_or_default();
    let request_hash = sha256_hex(req_hash_src.as_bytes());
    let key_hash = sha256_hex(key.as_bytes());

    if let Some(prev) =
        pg_ci::get_custom_voice_by_key(pool, owner_id, &key_hash).map_err(map_pg_rw_error)?
    {
        if !constant_time_eq(prev.request_hash.as_bytes(), request_hash.as_bytes()) {
            return Err(private_no_store_err(custom_voice_error(
                409,
                "custom_voice_key_reused",
                "요청 식별자가 다른 녹음에 재사용됐습니다.",
            )));
        }
        return Ok(private_no_store_json(201, &prev.to_public_json()));
    }
    if !provider_configured() {
        return Err(private_no_store_err(custom_voice_error(
            503,
            "custom_voice_not_configured",
            "복제 음성 공급자가 설정되지 않았습니다.",
        )));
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
            let begin = pg_ci::begin_create_custom_voice(
                pool,
                &pg_ci::BeginCreateCustomVoiceInput {
                    voice_id: None,
                    user_id: owner_id,
                    key_hash: &key_hash,
                    request_hash: &request_hash,
                    sample_hash: &sample_hash,
                    name,
                },
            )
            .map_err(|err| PaidOpError::PreProvider(map_pg_rw_error(err)))?;
            let voice = match begin {
                pg_ci::BeginCreateCustomVoiceOutcome::Existing(existing) => return Ok(existing),
                pg_ci::BeginCreateCustomVoiceOutcome::Created(created) => created,
            };
            match elevenlabs_create(state, &voice.owner_id, &voice.id, &voice.sample_hash, &sample)
            {
                Ok((provider_voice_id, verification_required)) => {
                    let outcome = if verification_required {
                        pg_ci::FinalizeCreateOutcome::VerificationRequired { provider_voice_id }
                    } else {
                        pg_ci::FinalizeCreateOutcome::Ready { provider_voice_id }
                    };
                    let attached =
                        pg_ci::finalize_create_custom_voice(pool, owner_id, &voice.id, outcome)
                            .map_err(|err| PaidOpError::PostDispatch(map_pg_rw_error(err)))?;
                    if attached.revoked_at_iso.is_some() {
                        return remove_flow_pg17(state, pool, owner_id, &voice.id)
                            .map_err(PaidOpError::PostDispatch);
                    }
                    Ok(attached)
                }
                Err(_) => pg_ci::finalize_create_custom_voice(
                    pool,
                    owner_id,
                    &voice.id,
                    pg_ci::FinalizeCreateOutcome::Ambiguous,
                )
                .map_err(|err| PaidOpError::PostDispatch(map_pg_rw_error(err))),
            }
        },
    )
    .map_err(private_no_store_err)?;
    Ok(private_no_store_json(201, &created_voice.to_public_json()))
}

fn handle_refresh_pg17(
    state: &CoreState,
    pool: &PgRwPool,
    owner_id: &str,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let voice = pg_ci::get_custom_voice_for_user(pool, owner_id, id)
        .map_err(map_pg_rw_error)?
        .ok_or_else(|| private_no_store_err(missing_404()))?;
    if matches!(
        voice.state,
        pg_ci::CustomVoiceState::Deleted | pg_ci::CustomVoiceState::Ready
    ) {
        return Ok(private_no_store_json(201, &voice.to_public_json()));
    }
    if voice.revoked_at_iso.is_some() {
        let removed = remove_flow_pg17(state, pool, owner_id, id)?;
        return Ok(private_no_store_json(201, &removed.to_public_json()));
    }
    if let Some((provider_voice_id, verification_required)) =
        elevenlabs_find(state, &voice.owner_id, &voice.id, &voice.sample_hash)
            .map_err(private_no_store_err)?
    {
        let refreshed = pg_ci::refresh_custom_voice_state(
            pool,
            owner_id,
            id,
            &provider_voice_id,
            verification_required,
        )
        .map_err(map_pg_rw_error)?;
        return Ok(private_no_store_json(201, &refreshed.to_public_json()));
    }
    Ok(private_no_store_json(201, &voice.to_public_json()))
}

fn handle_convert_pg17(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    pool: &PgRwPool,
    req: &HttpRequest,
    owner_id: &str,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_object(req).map_err(|_| private_no_store_err(input_400()))?;
    check_strict_keys(&body, &["expectedOwnerId", "audioBase64", "consent"])
        .map_err(private_no_store_err)?;
    let expected_owner =
        require_trimmed_str(&body, "expectedOwnerId", 1, 240).map_err(private_no_store_err)?;
    let max_b64 = CUSTOM_VOICE_MAX_SAMPLE_BYTES.div_ceil(3) * 4;
    let audio_b64 = body
        .get("audioBase64")
        .and_then(Value::as_str)
        .filter(|s| (64..=max_b64).contains(&s.len()))
        .ok_or_else(|| private_no_store_err(input_400()))?;
    let consent = body
        .get("consent")
        .and_then(Value::as_object)
        .ok_or_else(|| private_no_store_err(input_400()))?;
    check_strict_keys(
        consent,
        &[
            "ownOrAuthorizedSource",
            "allowVoiceConversion",
            "allowProviderProcessing",
        ],
    )
    .map_err(private_no_store_err)?;
    require_true(consent, "ownOrAuthorizedSource").map_err(private_no_store_err)?;
    require_true(consent, "allowVoiceConversion").map_err(private_no_store_err)?;
    require_true(consent, "allowProviderProcessing").map_err(private_no_store_err)?;

    let key = require_request_key(req).map_err(private_no_store_err)?;
    if expected_owner != owner_id {
        return Err(private_no_store_err(custom_voice_error(
            403,
            "custom_voice_account_changed",
            "변환을 시작한 계정이 바뀌었습니다.",
        )));
    }
    let sample = decode_canonical_audio(
        audio_b64,
        "custom_voice_audio_invalid",
        "변환할 녹음의 인코딩이 올바르지 않습니다.",
    )
    .map_err(private_no_store_err)?;
    if inspect_custom_voice_wave(&sample, 1.0, 60.0, None).is_err() {
        return Err(private_no_store_err(custom_voice_error(
            400,
            "custom_voice_audio_invalid",
            "1~60초, 최대 6 MiB의 PCM16 WAV 녹음을 사용해 주세요.",
        )));
    }
    let grant = pg_ci::recheck_active_voice(pool, owner_id, id).map_err(map_pg_rw_error)?;
    if !provider_configured() {
        return Err(private_no_store_err(custom_voice_error(
            503,
            "custom_voice_not_configured",
            "등록 음성 변환 공급자가 설정되지 않았습니다.",
        )));
    }
    let fp_payload = json!({
        "kind": "voice-conversion",
        "voiceId": id,
        "consentAt": grant.voice.consent_at_iso,
        "audioHash": sha256_hex(&sample),
        "consent": Value::Object(consent.clone()),
    });
    let output = execute_paid(
        state,
        ledger,
        PaidOperation::Voice,
        owner_id,
        Some(&key),
        &fp_payload,
        || {
            let active = pg_ci::recheck_active_voice(pool, owner_id, id)
                .map_err(|err| PaidOpError::PreProvider(map_pg_rw_error(err)))?;
            let bytes = elevenlabs_convert(state, &active.provider_voice_id, &sample)
                .map_err(|err| PaidOpError::PostDispatch(private_no_store_err(err)))?;
            let info = inspect_custom_voice_wave(&bytes, 0.1, 65.0, Some(24_000))
                .map_err(|_| PaidOpError::PostDispatch(private_no_store_err(provider_503())))?;
            let _ = pg_ci::recheck_active_voice(pool, owner_id, id)
                .map_err(|err| PaidOpError::PostDispatch(map_pg_rw_error(err)))?;
            Ok(json!({
                "status": "ready", "provider": "elevenlabs", "model": "eleven_multilingual_sts_v2",
                "voice": id, "mimeType": "audio/wav", "audioBase64": base64_encode(&bytes),
                "sampleRate": info.sample_rate, "channels": info.channels,
                "durationSec": info.duration_sec, "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
            }))
        },
    )
    .map_err(private_no_store_err)?;
    let _ = pg_ci::recheck_active_voice(pool, owner_id, id).map_err(map_pg_rw_error)?;
    Ok(private_no_store_json(201, &output))
}

fn handle_synthesize_pg17(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    pool: &PgRwPool,
    req: &HttpRequest,
    owner_id: &str,
    id: &str,
) -> Result<HttpResponse, ApiError> {
    let body = parse_json_object(req).map_err(|_| private_no_store_err(input_400()))?;
    check_strict_keys(&body, &["text"]).map_err(private_no_store_err)?;
    let text = require_trimmed_str(&body, "text", 1, 1_500).map_err(private_no_store_err)?;
    let key = require_request_key(req).map_err(private_no_store_err)?;
    let grant = pg_ci::recheck_active_voice(pool, owner_id, id).map_err(map_pg_rw_error)?;
    if !provider_configured() {
        return Err(private_no_store_err(custom_voice_error(
            503,
            "custom_voice_not_configured",
            "복제 음성 공급자가 설정되지 않았습니다.",
        )));
    }
    let fp_payload = json!({
        "voiceId": id,
        "consentAt": grant.voice.consent_at_iso,
        "text": text,
    });
    let output = execute_paid(
        state,
        ledger,
        PaidOperation::Voice,
        owner_id,
        Some(&key),
        &fp_payload,
        || {
            let active = pg_ci::recheck_active_voice(pool, owner_id, id)
                .map_err(|err| PaidOpError::PreProvider(map_pg_rw_error(err)))?;
            let wav = elevenlabs_synthesize(state, &active.provider_voice_id, text)
                .map_err(|err| PaidOpError::PostDispatch(private_no_store_err(err)))?;
            let _ = pg_ci::recheck_active_voice(pool, owner_id, id)
                .map_err(|err| PaidOpError::PostDispatch(map_pg_rw_error(err)))?;
            Ok(json!({
                "status": "ready", "provider": "elevenlabs", "model": "eleven_multilingual_v2",
                "voice": id, "mimeType": "audio/wav", "audioBase64": base64_encode(&wav),
                "generatedAt": format_iso8601_utc(unix_timestamp_ms()),
            }))
        },
    )
    .map_err(private_no_store_err)?;
    let _ = pg_ci::recheck_active_voice(pool, owner_id, id).map_err(map_pg_rw_error)?;
    Ok(private_no_store_json(201, &output))
}

pub(super) fn handle_custom_voices_with_pool(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    pool: Option<&PgRwPool>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_lower: &[&str],
    sub_orig: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    let require_pool = || {
        pool.ok_or_else(|| private_no_store_err(database_unavailable_503(PG17_DOMAIN)))
    };
    let parse_id = || -> Result<String, ApiError> {
        Ok(require_voice_id(sub_orig.first().copied().unwrap_or(""))
            .map_err(private_no_store_err)?
            .to_ascii_lowercase())
    };
    match (&req.method, sub_lower) {
        (HttpMethod::Get | HttpMethod::Head, []) => {
            let owner = require_custom_voice_owner(state, ctx).map_err(private_no_store_err)?;
            handle_list_pg17(require_pool()?, &owner).map(Some)
        }
        (HttpMethod::Post, []) => {
            let owner = require_custom_voice_owner(state, ctx).map_err(private_no_store_err)?;
            handle_create_pg17(state, ledger, require_pool()?, req, &owner).map(Some)
        }
        (HttpMethod::Post, [_, "refresh"]) => {
            let owner = require_custom_voice_owner(state, ctx).map_err(private_no_store_err)?;
            let pool = require_pool()?;
            let id = parse_id()?;
            handle_refresh_pg17(state, pool, &owner, &id).map(Some)
        }
        (HttpMethod::Delete, [_]) => {
            let owner = require_custom_voice_owner(state, ctx).map_err(private_no_store_err)?;
            let pool = require_pool()?;
            let id = parse_id()?;
            let removed = remove_flow_pg17(state, pool, &owner, &id)?;
            Ok(Some(private_no_store_json(200, &removed.to_public_json())))
        }
        (HttpMethod::Post, [_, "convert"]) => {
            let owner = require_custom_voice_owner(state, ctx).map_err(private_no_store_err)?;
            let pool = require_pool()?;
            let id = parse_id()?;
            handle_convert_pg17(state, ledger, pool, req, &owner, &id).map(Some)
        }
        (HttpMethod::Post, [_, "synthesize"]) => {
            let owner = require_custom_voice_owner(state, ctx).map_err(private_no_store_err)?;
            let pool = require_pool()?;
            let id = parse_id()?;
            handle_synthesize_pg17(state, ledger, pool, req, &owner, &id).map(Some)
        }
        _ => Ok(None),
    }
}

pub(super) fn handle_custom_voices_pg17(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    sub_lower: &[&str],
    sub_orig: &[&str],
) -> Result<Option<HttpResponse>, ApiError> {
    handle_custom_voices_with_pool(
        state,
        ledger,
        state.pg_rw.as_deref(),
        req,
        ctx,
        sub_lower,
        sub_orig,
    )
}

#[cfg(test)]
mod tests {
    use std::net::TcpListener;

    use bytes::Bytes;

    use super::*;
    use crate::crypto::random_uuid_v4;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::routes::creator_intelligence::custom_voices::CustomVoiceRecord;
    use crate::routes::creator_intelligence::tests::{ctx, make_state, mk_req, MockOutbound};

    fn err_header<'a>(err: &'a ApiError, name: &str) -> Option<&'a str> {
        err.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    fn closed_port_pool(secret: &str) -> PgRwPool {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("postgres://cv:{secret}@127.0.0.1:{port}/app?sslmode=disable"),
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap()
    }

    #[test]
    fn maps_pg_rw_errors_with_private_no_store_and_redacts_unavailable() {
        let cases = [
            (PgRwError::Unauthorized("auth".into()), 401, None),
            (
                PgRwError::Forbidden("revoked".into()),
                403,
                Some("custom_voice_unavailable"),
            ),
            (
                PgRwError::NotFound("missing".into()),
                404,
                Some("custom_voice_missing"),
            ),
            (PgRwError::BadRequest("bad".into()), 400, None),
            (
                PgRwError::Conflict {
                    code: Some("custom_voice_capacity".into()),
                    message: "full".into(),
                    details: None,
                },
                409,
                Some("custom_voice_capacity"),
            ),
            (
                PgRwError::Conflict {
                    code: None,
                    message: "dup".into(),
                    details: None,
                },
                409,
                Some("custom_voice_conflict"),
            ),
            (
                PgRwError::RateLimited("slow".into()),
                429,
                Some("rate_limited"),
            ),
        ];
        for (input, status, code) in cases {
            let err = map_pg_rw_error(input);
            assert_eq!(err.status, status);
            assert_eq!(err.body["code"].as_str(), code);
            assert_eq!(
                err_header(&err, "cache-control"),
                Some(CACHE_CONTROL_PRIVATE_NO_STORE)
            );
        }

        let secret = "superHiddenCvPw999";
        for raw in [
            PgRwError::Unavailable(format!("postgres://u:{secret}@db:5432/app")),
            PgRwError::InvalidConfig(format!("bad dsn {secret}")),
        ] {
            let err = map_pg_rw_error(raw);
            assert_eq!(err.status, 503);
            assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
            assert_eq!(err.body["capability"], PG17_DOMAIN);
            assert!(!err.body.to_string().contains(secret));
            assert_eq!(
                err_header(&err, "cache-control"),
                Some(CACHE_CONTROL_PRIVATE_NO_STORE)
            );
        }
    }

    #[test]
    fn pg17_routes_enforce_auth_before_503_and_fail_closed_without_fallback() {
        let mock = MockOutbound::new(vec![]);
        let (state, ledger) = make_state(mock, false);
        let vid = random_uuid_v4();
        ledger.lock().unwrap().custom_voices.insert(
            vid.clone(),
            CustomVoiceRecord {
                id: vid.clone(),
                owner_id: "owner-1".into(),
                key_hash: "a".repeat(64),
                request_hash: "b".repeat(64),
                sample_hash: "c".repeat(64),
                name: "seeded".into(),
                provider: "elevenlabs".into(),
                provider_voice_id: Some("el_seeded".into()),
                state: "ready".into(),
                consent_policy: CUSTOM_VOICE_CONSENT_POLICY.into(),
                consent_at_ms: 1_000,
                revoked_at_ms: None,
                created_at_ms: 1_000,
                updated_at_ms: 1_000,
            },
        );

        let routes: Vec<(HttpMethod, String, Vec<String>)> = vec![
            (
                HttpMethod::Get,
                "/api/creator-intelligence/custom-voices".into(),
                vec![],
            ),
            (
                HttpMethod::Post,
                "/api/creator-intelligence/custom-voices".into(),
                vec![],
            ),
            (
                HttpMethod::Post,
                format!("/api/creator-intelligence/custom-voices/{vid}/refresh"),
                vec![vid.clone(), "refresh".into()],
            ),
            (
                HttpMethod::Delete,
                format!("/api/creator-intelligence/custom-voices/{vid}"),
                vec![vid.clone()],
            ),
            (
                HttpMethod::Post,
                format!("/api/creator-intelligence/custom-voices/{vid}/convert"),
                vec![vid.clone(), "convert".into()],
            ),
            (
                HttpMethod::Post,
                format!("/api/creator-intelligence/custom-voices/{vid}/synthesize"),
                vec![vid.clone(), "synthesize".into()],
            ),
        ];

        for (method, path, segs) in &routes {
            let sub: Vec<&str> = segs.iter().map(String::as_str).collect();
            let req = mk_req(method.clone(), path, &[], Bytes::from_static(b"{invalid"));
            let unauth =
                handle_custom_voices_with_pool(&state, &ledger, None, &req, &ctx(None), &sub, &sub)
                    .err()
                    .expect("expected 401");
            assert_eq!(unauth.status, 401);
            assert_eq!(
                err_header(&unauth, "cache-control"),
                Some(CACHE_CONTROL_PRIVATE_NO_STORE)
            );

            let no_pool = handle_custom_voices_with_pool(
                &state,
                &ledger,
                None,
                &req,
                &ctx(Some("owner-1")),
                &sub,
                &sub,
            )
            .err()
            .expect("expected 503");
            assert_eq!(no_pool.status, 503);
            assert_eq!(no_pool.body["code"], "DATABASE_UNAVAILABLE");
            assert_eq!(no_pool.body["capability"], PG17_DOMAIN);
            assert_eq!(
                err_header(&no_pool, "cache-control"),
                Some(CACHE_CONTROL_PRIVATE_NO_STORE)
            );
        }

        let secret = "closedPortCvSecret42";
        let pool = closed_port_pool(secret);
        let list_req = mk_req(
            HttpMethod::Get,
            "/api/creator-intelligence/custom-voices",
            &[],
            Bytes::new(),
        );
        let db_down = handle_custom_voices_with_pool(
            &state,
            &ledger,
            Some(&pool),
            &list_req,
            &ctx(Some("owner-1")),
            &[],
            &[],
        )
        .err()
        .expect("expected 503");
        assert_eq!(db_down.status, 503);
        assert_eq!(db_down.body["code"], "DATABASE_UNAVAILABLE");
        assert!(!db_down.body.to_string().contains(secret));
        assert_eq!(
            err_header(&db_down, "cache-control"),
            Some(CACHE_CONTROL_PRIVATE_NO_STORE)
        );

        let bad_id_req = mk_req(
            HttpMethod::Delete,
            "/api/creator-intelligence/custom-voices/not-a-uuid",
            &[],
            Bytes::new(),
        );
        let bad_id = handle_custom_voices_with_pool(
            &state,
            &ledger,
            Some(&pool),
            &bad_id_req,
            &ctx(Some("owner-1")),
            &["not-a-uuid"],
            &["not-a-uuid"],
        )
        .err()
        .expect("expected 400");
        assert_eq!(bad_id.status, 400);
        assert_eq!(
            err_header(&bad_id, "cache-control"),
            Some(CACHE_CONTROL_PRIVATE_NO_STORE)
        );

        let unknown = handle_custom_voices_with_pool(
            &state,
            &ledger,
            None,
            &list_req,
            &ctx(None),
            &["unknown", "extra"],
            &["unknown", "extra"],
        )
        .unwrap();
        assert!(unknown.is_none());
    }
}
