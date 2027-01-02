#![forbid(unsafe_code)]
//! 창작 지능(`/api/creator-intelligence/*` 20개 엔드포인트) 영속 원장, 유료 승인, 무료 참고 자료, 복제 음성, GLB 프리플라이트 통합 모듈.

mod admission;
mod core_providers;
mod custom_voice_provider;
mod custom_voices;
mod custom_voices_pg17;
mod mesh_artifacts;
mod mesh_tokens_and_glb;
mod provider_transport;
mod reference_providers;
mod voice_synthesis;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_mesh_and_voices;

use std::collections::{BTreeMap, HashSet};
use std::net::IpAddr;
use std::sync::{Arc, Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use url::Url;

use admission::{
    enforce_free_reference_limit, execute_paid, paid_execution_status, DailyCounterRecord,
    FixedWindowLimiter, PaidOperation, PaidReceiptRecord, RECEIPT_CAPACITY,
};
use core_providers::{
    create_meshy_job, describe_providers, generate_sound_effect, get_meshy_job, safe_search,
    translate_text,
};
use custom_voice_provider::{valid_provider_voice_id, CUSTOM_VOICE_CONSENT_POLICY};
use custom_voices::{handle_custom_voices, CustomVoiceRecord};
use mesh_artifacts::{
    assert_mesh_create_ready, internalize_mesh_artifacts, mesh_artifacts_status,
    signed_mesh_artifact_read,
};
use mesh_tokens_and_glb::{
    handle_glb_preflight, sign_mesh_job_token, verify_mesh_artifact_token, verify_mesh_job_token,
};
use reference_providers::{
    scene_reference, search_anilist, search_references, search_sound_effects, ReferenceSearchCache,
};
use voice_synthesis::{stream_voice, synthesize_voice};

use super::domain_store::Ledger;
use super::me_validation::is_valid_uuid;
use super::CoreState;
use crate::crypto::unix_timestamp_ms;
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::{
    OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse, SystemOutboundHttpClient,
};
use crate::security_middleware::{ApiError, RequestContext};

const ROOT_PATH: &str = "/api/creator-intelligence";
const CACHE_CONTROL_NO_STORE: &str = "private, no-store";

#[derive(Debug, Default)]
pub(crate) struct CreatorIntelligenceRuntime {
    free_reference_limiter: FixedWindowLimiter,
    custom_voice_limiter: FixedWindowLimiter,
    reference_cache: ReferenceSearchCache,
    /// `rust-pg17-runtime`에서 사용하는 단일 인스턴스 휘발성 유료 승인 상태.
    /// NestJS `CreatorIntelligencePaidAdmission`의 Upstash 미연결 로컬 폴백(`localReceipts`·`localLimiter`)과 동등하며
    /// `state.journal.run`이나 WAL/PG 영속화에 절대 태우지 않는다.
    paid_admission: admission::PaidAdmissionState,
}

#[derive(Debug, Default, Serialize, Deserialize, Clone, PartialEq)]
pub(crate) struct CreatorIntelligenceLedger {
    #[serde(default)]
    custom_voices: BTreeMap<String, CustomVoiceRecord>,
    #[serde(default)]
    paid_receipts: BTreeMap<String, PaidReceiptRecord>,
    #[serde(default)]
    paid_user_daily: BTreeMap<String, DailyCounterRecord>,
    #[serde(default)]
    paid_global_daily: BTreeMap<String, DailyCounterRecord>,
}

impl Ledger for CreatorIntelligenceLedger {
    const NAME: &'static str = "creator_intelligence";

    fn valid(&self) -> bool {
        if self.custom_voices.len() > 50_000 || self.paid_receipts.len() > RECEIPT_CAPACITY {
            return false;
        }
        let mut seen_keys = HashSet::new();
        let mut seen_active_samples = HashSet::new();
        for (id, rec) in &self.custom_voices {
            if rec.id != *id
                || !is_valid_uuid(&rec.id)
                || rec.owner_id.trim().is_empty()
                || rec.owner_id.len() > 240
                || !(1..=80).contains(&rec.name.trim().chars().count())
                || rec.provider != "elevenlabs"
                || rec.consent_policy != CUSTOM_VOICE_CONSENT_POLICY
                || !matches!(
                    rec.state.as_str(),
                    "creating"
                        | "ready"
                        | "verification-required"
                        | "ambiguous"
                        | "delete-pending"
                        | "deleted"
                )
                || !is_hex64(&rec.key_hash)
                || !is_hex64(&rec.request_hash)
                || !is_hex64(&rec.sample_hash)
            {
                return false;
            }
            if let Some(ref pvid) = rec.provider_voice_id {
                if !valid_provider_voice_id(pvid) {
                    return false;
                }
            }
            if !seen_keys.insert((rec.owner_id.as_str(), rec.key_hash.as_str())) {
                return false;
            }
            if rec.state != "deleted"
                && !seen_active_samples.insert((rec.owner_id.as_str(), rec.sample_hash.as_str()))
            {
                return false;
            }
        }
        let receipts_ok = self.paid_receipts.iter().all(|(k, r)| {
            !k.is_empty()
                && !r.request_fingerprint.is_empty()
                && matches!(r.state.as_str(), "pending" | "completed")
        });
        let user_daily_ok = self
            .paid_user_daily
            .iter()
            .all(|(k, c)| !k.is_empty() && c.count > 0);
        let global_daily_ok = self
            .paid_global_daily
            .iter()
            .all(|(k, c)| !k.is_empty() && c.count > 0);
        receipts_ok && user_daily_ok && global_daily_ok
    }
}

fn is_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

pub(crate) fn matches_path(lower_path: &str) -> bool {
    let collapsed = crate::routes::native_dispatch::collapsed_lower_path(lower_path);
    let trimmed = collapsed.trim_end_matches('/');
    trimmed == ROOT_PATH
        || trimmed
            .strip_prefix(ROOT_PATH)
            .is_some_and(|rest| rest.starts_with('/'))
}

pub(crate) fn handle(
    state: &CoreState,
    ledger: &Mutex<CreatorIntelligenceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    peer: Option<IpAddr>,
) -> Result<Option<HttpResponse>, ApiError> {
    let collapsed = crate::routes::native_dispatch::collapsed_lower_path(&req.normalized_lower_path);
    if !matches_path(&collapsed) {
        return Ok(None);
    }
    let lower: Vec<&str> = collapsed
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let orig: Vec<&str> = req
        .path
        .trim_end_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let sub_lower = lower.get(2..).unwrap_or(&[]);
    let sub_orig = orig.get(2..).unwrap_or(&[]);

    if sub_lower.first().copied() == Some("custom-voices") {
        return handle_custom_voices(
            state,
            ledger,
            req,
            ctx,
            sub_lower.get(1..).unwrap_or(&[]),
            sub_orig.get(1..).unwrap_or(&[]),
        );
    }

    match (&req.method, sub_lower) {
        (HttpMethod::Get | HttpMethod::Head, ["status"]) => {
            let mut body = describe_providers();
            if let Value::Object(ref mut map) = body {
                map.insert("paidExecution".into(), paid_execution_status(state));
                map.insert("meshArtifacts".into(), mesh_artifacts_status());
            }
            Ok(Some(no_store_json(200, &body)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["references"]) => {
            enforce_free_reference_limit(state, req, peer)?;
            let out = search_references(
                state,
                req.query_first("provider"),
                req.query_first("q"),
                req.query_first("page"),
                req.query_first("media"),
            )?;
            Ok(Some(no_store_json(200, &out)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["scene"]) => {
            enforce_free_reference_limit(state, req, peer)?;
            let out = scene_reference(state, req.query_first("place"), req.query_first("date"))?;
            Ok(Some(no_store_json(200, &out)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["anilist"]) => {
            enforce_free_reference_limit(state, req, peer)?;
            let out = search_anilist(state, req.query_first("q"), req.query_first("type"))?;
            Ok(Some(no_store_json(200, &out)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["sfx", "search"]) => {
            enforce_free_reference_limit(state, req, peer)?;
            let out = search_sound_effects(state, req.query_first("q"), req.query_first("page"))?;
            Ok(Some(no_store_json(200, &out)))
        }
        (HttpMethod::Post, ["voice", "synthesize"]) => {
            let actor = require_auth_user(ctx)?;
            let body_map = parse_json_object(req)?;
            let body_val = Value::Object(body_map.clone());
            let out = execute_paid(
                state,
                ledger,
                PaidOperation::Voice,
                &actor,
                req.single_header("idempotency-key"),
                &body_val,
                || synthesize_voice(state, &body_map),
            )?;
            Ok(Some(no_store_json(201, &out)))
        }
        (HttpMethod::Post, ["voice", "stream"]) => {
            let actor = require_auth_user(ctx)?;
            let body_map = parse_json_object(req)?;
            let body_val = Value::Object(body_map.clone());
            let idem = req.single_header("idempotency-key");
            let res = execute_paid(
                state,
                ledger,
                PaidOperation::Voice,
                &actor,
                idem,
                &body_val,
                || stream_voice(state, &actor, idem, &body_map),
            )?;
            Ok(Some(res))
        }
        (HttpMethod::Post, ["sfx", "generate"]) => {
            let actor = require_auth_user(ctx)?;
            let body_map = parse_json_object(req)?;
            let body_val = Value::Object(body_map.clone());
            let out = execute_paid(
                state,
                ledger,
                PaidOperation::SoundEffect,
                &actor,
                req.single_header("idempotency-key"),
                &body_val,
                || generate_sound_effect(state, &body_map),
            )?;
            Ok(Some(no_store_json(201, &out)))
        }
        (HttpMethod::Post, ["translate"]) => {
            let actor = require_auth_user(ctx)?;
            let body_map = parse_json_object(req)?;
            let body_val = Value::Object(body_map.clone());
            let out = execute_paid(
                state,
                ledger,
                PaidOperation::Translation,
                &actor,
                req.single_header("idempotency-key"),
                &body_val,
                || translate_text(state, &body_map),
            )?;
            Ok(Some(no_store_json(201, &out)))
        }
        (HttpMethod::Post, ["mesh", "jobs"]) => {
            let actor = require_auth_user(ctx)?;
            assert_mesh_create_ready(state)?;
            let body_map = parse_json_object(req)?;
            let body_val = Value::Object(body_map.clone());
            let mut out = execute_paid(
                state,
                ledger,
                PaidOperation::MeshCreate,
                &actor,
                req.single_header("idempotency-key"),
                &body_val,
                || create_meshy_job(state, &body_map),
            )?;
            if out.get("status").and_then(Value::as_str) == Some("ready") {
                if let Some(raw_job_id) = out.get("jobId").and_then(Value::as_str).map(String::from)
                {
                    let signed = sign_mesh_job_token(state, &actor, &raw_job_id, unix_timestamp_ms())?;
                    if let Value::Object(ref mut map) = out {
                        map.insert("jobId".into(), json!(signed));
                    }
                }
            }
            Ok(Some(no_store_json(201, &out)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["mesh", "jobs", _]) => {
            let actor = require_auth_user(ctx)?;
            let job_token = sub_orig.get(2).copied().unwrap_or("");
            let provider_job_id =
                verify_mesh_job_token(state, job_token, &actor, unix_timestamp_ms()).ok_or_else(
                    || {
                        ApiError::bad_request(
                            "3D 작업 식별자가 만료됐거나 현재 계정과 일치하지 않아요.",
                        )
                    },
                )?;
            let raw_result = get_meshy_job(state, &provider_job_id)?;
            let mut internalized =
                internalize_mesh_artifacts(state, &actor, &provider_job_id, raw_result)?;
            if internalized.get("status").and_then(Value::as_str) == Some("ready")
                && internalized.get("jobId").and_then(Value::as_str).is_some()
            {
                if let Value::Object(ref mut map) = internalized {
                    map.insert("jobId".into(), json!(job_token));
                }
            }
            Ok(Some(no_store_json(200, &internalized)))
        }
        (HttpMethod::Get | HttpMethod::Head, ["mesh", "artifacts", _]) => {
            let actor = require_auth_user(ctx)?;
            let token = sub_orig.get(2).copied().unwrap_or("");
            let artifact = verify_mesh_artifact_token(state, token, &actor, unix_timestamp_ms())
                .ok_or_else(|| {
                    ApiError::bad_request("3D 결과 링크가 만료됐거나 현재 계정과 일치하지 않아요.")
                })?;
            let signed_url = signed_mesh_artifact_read(state, &artifact)?;
            let mut res = HttpResponse::empty(307);
            res.set_header("Location", &signed_url);
            res.set_header("Cache-Control", CACHE_CONTROL_NO_STORE);
            res.set_header(
                "Content-Disposition",
                &format!("inline; filename=\"{}\"", artifact.filename),
            );
            res.set_header("X-Content-Type-Options", "nosniff");
            Ok(Some(res))
        }
        (HttpMethod::Post, ["preflight", "safe-search"]) => {
            let actor = require_auth_user(ctx)?;
            let body_map = parse_json_object(req)?;
            let body_val = Value::Object(body_map.clone());
            let out = execute_paid(
                state,
                ledger,
                PaidOperation::SafeSearch,
                &actor,
                req.single_header("idempotency-key"),
                &body_val,
                || safe_search(state, &body_map),
            )?;
            Ok(Some(no_store_json(201, &out)))
        }
        (HttpMethod::Post, ["glb", "preflight"]) => handle_glb_preflight(state, req).map(Some),
        _ => Ok(None),
    }
}

pub(super) fn no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", CACHE_CONTROL_NO_STORE);
    res
}

pub(super) fn parse_json_object(req: &HttpRequest) -> Result<Map<String, Value>, ApiError> {
    if req.body.is_empty() {
        return Ok(Map::new());
    }
    let val: Value = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("요청 본문 JSON 형식이 올바르지 않아요."))?;
    match val {
        Value::Object(map) => Ok(map),
        _ => Ok(Map::new()),
    }
}

fn require_auth_user(ctx: &RequestContext) -> Result<String, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.trim())
        .filter(|s| !s.is_empty() && s.len() <= 256)
        .map(str::to_string)
        .ok_or_else(|| {
            ApiError::unauthorized(None, "이 클라우드 AI 기능을 사용하려면 로그인하세요.")
        })
}

pub(super) fn env_trimmed(key: &str) -> String {
    std::env::var(key)
        .ok()
        .map(|s| s.trim().to_string())
        .unwrap_or_default()
}

pub(super) fn env_enabled(key: &str) -> bool {
    env_trimmed(key).eq_ignore_ascii_case("true")
}

pub(super) fn is_production_env(state: &CoreState) -> bool {
    match std::env::var("NODE_ENV") {
        Ok(val) if !val.trim().is_empty() => val.trim() == "production",
        _ => state.config.is_production(),
    }
}

pub(super) fn valid_idempotency_key_format(key: &str) -> bool {
    let bytes = key.as_bytes();
    if !(8..=200).contains(&bytes.len()) || !bytes[0].is_ascii_alphanumeric() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b':' | b'-'))
}

pub(super) struct SidecarEndpoint {
    pub origin: String,
    pub token: Option<String>,
    pub is_loopback: bool,
}

fn has_ctl_chars(s: &str) -> bool {
    s.bytes().any(|b| b <= 0x1f || b == 0x7f)
}

pub(super) fn resolve_sidecar_origin(
    raw_url: &str,
    raw_token: &str,
    require_token: bool,
) -> Result<Option<SidecarEndpoint>, String> {
    if raw_url.is_empty() || (require_token && raw_token.is_empty()) {
        return Ok(None);
    }
    if has_ctl_chars(raw_url) || has_ctl_chars(raw_token) {
        return Err("Rust AI 사이드카 인증 설정 또는 URL 형식이 유효하지 않습니다.".into());
    }
    if !raw_token.is_empty() && raw_token.len() < 16 {
        return Err("Rust AI 사이드카 인증 설정 또는 URL 형식이 유효하지 않습니다.".into());
    }
    let parsed = Url::parse(raw_url)
        .map_err(|_| "Rust AI 사이드카 URL을 파싱할 수 없습니다.".to_string())?;
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || raw_url.contains('?')
        || raw_url.contains('#')
    {
        return Err("Rust AI 사이드카 URL에는 자격증명·쿼리·프래그먼트를 포함할 수 없습니다.".into());
    }
    let is_https = parsed.scheme() == "https";
    let host = parsed.host_str().unwrap_or("");
    let is_loopback = parsed.scheme() == "http" && matches!(host, "127.0.0.1" | "[::1]" | "::1");
    if !is_https && !is_loopback {
        return Err("Rust AI 사이드카는 HTTPS 또는 127.0.0.1/[::1] 루프백만 허용합니다.".into());
    }
    Ok(Some(SidecarEndpoint {
        origin: parsed.origin().ascii_serialization(),
        token: (!raw_token.is_empty()).then(|| raw_token.to_string()),
        is_loopback,
    }))
}

const MAX_LOOPBACK_SIDECAR_CLIENT_CACHE: usize = 16;
static LOOPBACK_SIDECAR_CLIENTS: OnceLock<Mutex<BTreeMap<String, Arc<SystemOutboundHttpClient>>>> =
    OnceLock::new();

pub(super) fn cached_loopback_sidecar_client(url: &str) -> Arc<SystemOutboundHttpClient> {
    let origin_key = Url::parse(url)
        .map(|u| u.origin().ascii_serialization())
        .unwrap_or_else(|_| url.to_string());
    let cache = LOOPBACK_SIDECAR_CLIENTS.get_or_init(|| Mutex::new(BTreeMap::new()));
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
        if guard.len() >= MAX_LOOPBACK_SIDECAR_CLIENT_CACHE {
            let _ = guard.pop_first();
        }
        guard.insert(origin_key, Arc::clone(&created));
    }
    created
}

pub(super) fn execute_sidecar_request(
    state: &CoreState,
    req: &OutboundRequest,
    is_loopback: bool,
) -> Result<OutboundResponse, OutboundError> {
    match state.outbound.execute(req) {
        Err(OutboundError::InvalidUrl(_)) if is_loopback => {
            cached_loopback_sidecar_client(&req.url).execute(req)
        }
        other => other,
    }
}

fn std_b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

pub(super) fn base64_decode_strict(input: &str) -> Option<Vec<u8>> {
    let bytes = input.as_bytes();
    if bytes.is_empty() || !bytes.len().is_multiple_of(4) {
        return None;
    }
    let pad = if bytes.ends_with(b"==") {
        2
    } else if bytes.ends_with(b"=") {
        1
    } else {
        0
    };
    let core_len = bytes.len() - pad;
    let mut out = Vec::with_capacity((bytes.len() / 4) * 3);
    for (idx, chunk) in bytes.as_chunks::<4>().0.iter().enumerate() {
        let is_last = (idx + 1) * 4 == bytes.len();
        let v0 = std_b64_val(chunk[0])?;
        let v1 = std_b64_val(chunk[1])?;
        out.push((v0 << 2) | (v1 >> 4));
        if !is_last || pad < 2 {
            let v2 = std_b64_val(chunk[2])?;
            out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
            if !is_last || pad == 0 {
                let v3 = std_b64_val(chunk[3])?;
                out.push(((v2 & 0x03) << 6) | v3);
            } else if (v2 & 0x03) != 0 {
                return None;
            }
        } else if (v1 & 0x0f) != 0 {
            return None;
        }
    }
    if bytes[..core_len].contains(&b'=') {
        return None;
    }
    Some(out)
}

pub(super) fn base64_decode_tolerant(input: &str) -> Option<Vec<u8>> {
    let mut normalized: String = input
        .chars()
        .map(|c| match c {
            '-' => '+',
            '_' => '/',
            other => other,
        })
        .collect();
    if normalized.len() % 4 == 1 {
        return None;
    }
    while !normalized.len().is_multiple_of(4) {
        normalized.push('=');
    }
    base64_decode_strict(&normalized)
}
