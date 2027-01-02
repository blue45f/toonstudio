#![forbid(unsafe_code)]

use std::collections::VecDeque;
use std::net::{IpAddr, Ipv4Addr};
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use serde_json::{json, Value};

use super::admission::{DailyCounterRecord, PaidOperation, RECEIPT_CAPACITY};
use super::custom_voice_provider::CUSTOM_VOICE_CONSENT_POLICY;
use super::custom_voices::CustomVoiceRecord;
use super::{handle, matches_path, CreatorIntelligenceLedger};
use crate::aes_gcm::VerifiedSession;
use crate::config::ServerConfig;
use crate::crypto::{base64_encode, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, HttpResponse, ResponseBody};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse};
use crate::routes::domain_store::Ledger;
use crate::routes::CoreState;
use crate::security_middleware::RequestContext;
use crate::storage::InMemoryStorage;

pub(super) static ENV_LOCK: Mutex<()> = Mutex::new(());

pub(super) struct EnvGuard {
    saved: Vec<(String, Option<String>)>,
}

impl EnvGuard {
    pub(super) fn set(pairs: &[(&str, Option<&str>)]) -> Self {
        let mut saved = Vec::with_capacity(pairs.len());
        for (k, v) in pairs {
            saved.push(((*k).to_string(), std::env::var(k).ok()));
            match v {
                Some(val) => std::env::set_var(k, val),
                None => std::env::remove_var(k),
            }
        }
        Self { saved }
    }
}

impl Drop for EnvGuard {
    fn drop(&mut self) {
        for (k, orig) in self.saved.drain(..).rev() {
            match orig {
                Some(v) => std::env::set_var(&k, v),
                None => std::env::remove_var(&k),
            }
        }
    }
}

pub(super) struct MockOutbound {
    pub(super) calls: Mutex<Vec<OutboundRequest>>,
    pub(super) responses: Mutex<VecDeque<Result<OutboundResponse, OutboundError>>>,
}

impl MockOutbound {
    pub(super) fn new(responses: Vec<Result<OutboundResponse, OutboundError>>) -> Arc<Self> {
        Arc::new(Self {
            calls: Mutex::new(Vec::new()),
            responses: Mutex::new(responses.into()),
        })
    }

    pub(super) fn call_count(&self) -> usize {
        self.calls.lock().unwrap().len()
    }

    pub(super) fn last_url(&self) -> Option<String> {
        self.calls.lock().unwrap().last().map(|r| r.url.clone())
    }
}

impl OutboundHttpClient for MockOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.calls.lock().unwrap().push(req.clone());
        self.responses
            .lock()
            .unwrap()
            .pop_front()
            .unwrap_or(Err(OutboundError::Network))
    }
}

pub(super) fn ok_json(status: u16, val: Value) -> Result<OutboundResponse, OutboundError> {
    Ok(OutboundResponse {
        status,
        headers: vec![("content-type".into(), "application/json".into())],
        body: Bytes::from(serde_json::to_vec(&val).unwrap()),
    })
}

pub(super) fn ok_bytes(status: u16, ct: &str, bytes: Vec<u8>) -> Result<OutboundResponse, OutboundError> {
    Ok(OutboundResponse {
        status,
        headers: vec![("content-type".into(), ct.into())],
        body: Bytes::from(bytes),
    })
}

pub(super) fn make_state(
    outbound: Arc<dyn OutboundHttpClient>,
    prod: bool,
) -> (CoreState, Mutex<CreatorIntelligenceLedger>) {
    let storage = Arc::new(InMemoryStorage::new());
    let cfg = ServerConfig::from_env_map(|k| match k {
        "NODE_ENV" if prod => Some("production".into()),
        "AUTH_SESSION_SECRET" if prod => Some("0123456789abcdef0123456789abcdef".into()),
        _ => None,
    })
    .unwrap();
    let state = CoreState::with_storage(cfg, storage, "in-memory").with_outbound(outbound);
    (state, Mutex::new(CreatorIntelligenceLedger::default()))
}

pub(super) fn ctx(uid: Option<&str>) -> RequestContext {
    RequestContext {
        request_id: "req-ci-test".into(),
        auth_user: uid.map(|u| VerifiedSession {
            user_id: u.into(),
            session_version: 1,
            expires_at_ms: unix_timestamp_ms() + 3_600_000,
        }),
        auth_source: None,
    }
}

pub(super) fn mk_req(
    method: HttpMethod,
    target: &str,
    headers: &[(&str, &str)],
    body: Bytes,
) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .iter()
            .map(|(k, v)| (k.to_ascii_lowercase(), (*v).to_string()))
            .collect(),
        body,
    }
}

pub(super) fn json_req(
    method: HttpMethod,
    target: &str,
    headers: &[(&str, &str)],
    body: &Value,
) -> HttpRequest {
    mk_req(method, target, headers, Bytes::from(serde_json::to_vec(body).unwrap()))
}

pub(super) fn resp_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("expected bytes body");
    };
    serde_json::from_slice(b).expect("valid json body")
}

pub(super) fn resp_header<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_ref())
}

pub(super) fn expect_ok(res: Result<Option<HttpResponse>, crate::security_middleware::ApiError>) -> HttpResponse {
    match res {
        Ok(Some(r)) => r,
        Ok(None) => panic!("expected Some(HttpResponse), got None"),
        Err(e) => panic!("expected Ok, got Err({}): {}", e.status, e.body),
    }
}

pub(super) fn expect_err(res: Result<Option<HttpResponse>, crate::security_middleware::ApiError>) -> crate::security_middleware::ApiError {
    match res {
        Err(e) => e,
        Ok(Some(r)) => panic!("expected Err, got Ok(Some({}))", r.status),
        Ok(None) => panic!("expected Err, got Ok(None)"),
    }
}

pub(super) fn make_pcm16_wav(sample_rate: u32, seconds: u32) -> Vec<u8> {
    let data_len = sample_rate * seconds * 2;
    let total = 44 + data_len as usize;
    let mut b = vec![0_u8; total];
    b[0..4].copy_from_slice(b"RIFF");
    b[4..8].copy_from_slice(&((total - 8) as u32).to_le_bytes());
    b[8..12].copy_from_slice(b"WAVE");
    b[12..16].copy_from_slice(b"fmt ");
    b[16..20].copy_from_slice(&16_u32.to_le_bytes());
    b[20..22].copy_from_slice(&1_u16.to_le_bytes());
    b[22..24].copy_from_slice(&1_u16.to_le_bytes());
    b[24..28].copy_from_slice(&sample_rate.to_le_bytes());
    b[28..32].copy_from_slice(&(sample_rate * 2).to_le_bytes());
    b[32..34].copy_from_slice(&2_u16.to_le_bytes());
    b[34..36].copy_from_slice(&16_u16.to_le_bytes());
    b[36..40].copy_from_slice(b"data");
    b[40..44].copy_from_slice(&data_len.to_le_bytes());
    b
}

#[test]
fn matches_path_and_ledger_validation_and_transient_skip() {
    assert!(matches_path("/api/creator-intelligence"));
    assert!(matches_path("/api/creator-intelligence/status"));
    assert!(matches_path("/api/creator-intelligence/custom-voices/abc/synthesize"));
    assert!(!matches_path("/api/creator-intelligence-extra"));
    assert!(!matches_path("/api/creator/works"));

    let mut ledger = CreatorIntelligenceLedger::default();
    assert_eq!(CreatorIntelligenceLedger::NAME, "creator_intelligence");
    assert!(ledger.valid());

    let id = random_uuid_v4();
    ledger.custom_voices.insert(
        id.clone(),
        CustomVoiceRecord {
            id: id.clone(),
            owner_id: "user-1".into(),
            key_hash: "a".repeat(64),
            request_hash: "b".repeat(64),
            sample_hash: "c".repeat(64),
            name: "내 목소리".into(),
            provider: "elevenlabs".into(),
            provider_voice_id: Some("el_voice_1".into()),
            state: "ready".into(),
            consent_policy: CUSTOM_VOICE_CONSENT_POLICY.into(),
            consent_at_ms: 1_000,
            revoked_at_ms: None,
            created_at_ms: 1_000,
            updated_at_ms: 1_000,
        },
    );
    assert!(ledger.valid());
    let serialized = serde_json::to_value(&ledger).unwrap();
    assert!(serialized.get("free_reference_limiter").is_none());
    assert!(serialized.get("reference_cache").is_none());
    let restored: CreatorIntelligenceLedger = serde_json::from_value(serialized).unwrap();
    assert_eq!(restored, ledger);
    assert_eq!(RECEIPT_CAPACITY, 40_000);
}

#[test]
fn status_and_free_reference_providers_and_shared_30_per_min_limit() {
    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _env = EnvGuard::set(&[
        ("NODE_ENV", Some("test")),
        ("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED", None),
        ("PEXELS_API_KEY", Some("pexels-secret")),
        ("PIXABAY_API_KEY", Some("pixabay-secret")),
        ("CREATOR_INTELLIGENCE_OPEN_METEO_ENABLED", Some("true")),
        ("OPEN_METEO_ARCHIVE_BASE_URL", Some("https://archive.example.test/v1/archive")),
        ("NOMINATIM_BASE_URL", Some("https://geo.example.test")),
        ("CREATOR_INTELLIGENCE_ANILIST_ENABLED", Some("true")),
        ("CREATOR_INTELLIGENCE_FREESOUND_ENABLED", Some("true")),
        ("FREESOUND_API_KEY", Some("fs-key")),
        ("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false")),
        ("SUPABASE_OBJECT_STORAGE_ENABLED", None),
    ]);
    let mock = MockOutbound::new(vec![
        ok_json(200, json!({
            "total_results": 1,
            "photos": [{
                "id": 12, "width": 1000, "height": 1500, "url": "https://www.pexels.com/photo/12/",
                "photographer": "Maker", "photographer_url": "https://www.pexels.com/@maker/",
                "alt": "Street", "src": { "medium": "https://images.pexels.com/12.jpg" }
            }]
        })),
        ok_json(200, json!([{ "lat": "37.5665", "lon": "126.9780", "display_name": "Seoul" }])),
        ok_json(200, json!({
            "timezone": "Asia/Seoul",
            "daily": {
                "weather_code": [3], "temperature_2m_max": [24.5], "temperature_2m_min": [14.0],
                "precipitation_sum": [0.0], "sunrise": ["2026-09-18T06:15"], "sunset": ["2026-09-18T18:35"],
                "daylight_duration": [44400], "sunshine_duration": [36000]
            }
        })),
        ok_json(200, json!({
            "data": { "Page": { "media": [{
                "id": 99, "type": "ANIME", "format": "TV", "status": "FINISHED",
                "siteUrl": "https://anilist.co/anime/99", "seasonYear": 2024,
                "title": { "english": "Frieren", "romaji": "Sousou no Frieren", "native": "葬送のフリーレン" },
                "genres": ["Fantasy"], "description": "<b>Journey</b>"
            }] } }
        })),
        ok_json(200, json!({
            "next": null,
            "results": [{
                "id": 7, "name": "Rain loop", "url": "https://freesound.org/s/7/", "username": "foley",
                "license": "https://creativecommons.org/publicdomain/zero/1.0/", "duration": 4.2,
                "previews": { "preview-hq-mp3": "https://cdn.freesound.org/7.mp3" }, "tags": ["rain"]
            }]
        })),
    ]);
    let (state, ledger) = make_state(mock.clone(), false);
    let peer1 = Some(IpAddr::V4(Ipv4Addr::new(198, 51, 100, 40)));

    let status_res = handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/status", &[], Bytes::new()), &ctx(None), peer1).unwrap().unwrap();
    assert_eq!(status_res.status, 200);
    assert_eq!(resp_header(&status_res, "cache-control"), Some("private, no-store"));
    let st = resp_json(&status_res);
    assert_eq!(st["schema"], json!("toonstudio.creator-intelligence.status.v1"));
    assert_eq!(st["paidExecution"]["enabled"], json!(true));
    assert_eq!(st["meshArtifacts"]["configured"], json!(false));

    let r1 = handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/references?provider=pexels&q=street%20pose", &[], Bytes::new()), &ctx(None), peer1).unwrap().unwrap();
    assert_eq!(resp_json(&r1)["cache"]["hit"], json!(false));
    let r2 = handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/references?provider=pexels&q=street%20pose", &[], Bytes::new()), &ctx(None), peer1).unwrap().unwrap();
    assert_eq!(resp_json(&r2)["cache"]["hit"], json!(true));
    assert_eq!(mock.call_count(), 1);

    let bad_date = expect_err(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/scene?place=Seoul&date=2026-02-30", &[], Bytes::new()), &ctx(None), peer1));
    assert_eq!(bad_date.status, 400);
    let sc = expect_ok(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/scene?place=Seoul&date=2026-09-18", &[], Bytes::new()), &ctx(None), peer1));
    assert_eq!(resp_json(&sc)["weather"]["temperatureMaxC"], json!(24.5));

    let ani = expect_ok(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/anilist?q=Frieren&type=ANIME", &[], Bytes::new()), &ctx(None), peer1));
    assert_eq!(resp_json(&ani)["items"][0]["id"], json!("anilist:99"));
    assert_eq!(resp_json(&ani)["items"][0]["description"], json!("Journey"));

    let sfx = expect_ok(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/sfx/search?q=rain&page=1", &[], Bytes::new()), &ctx(None), peer1));
    assert_eq!(resp_json(&sfx)["items"][0]["id"], json!("freesound:7"));

    for _ in 0..24 {
        let ov = expect_ok(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/references?provider=openverse&q=alley&media=video", &[("x-forwarded-for", "203.0.113.99")], Bytes::new()), &ctx(None), peer1));
        assert_eq!(resp_json(&ov)["status"], json!("disabled"));
    }
    let limited = expect_err(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/anilist?q=Frieren", &[("x-forwarded-for", "203.0.113.200")], Bytes::new()), &ctx(None), peer1));
    assert_eq!(limited.status, 429);
    assert_eq!(limited.body["code"], json!("rate_limited"));

    let peer2 = Some(IpAddr::V4(Ipv4Addr::new(198, 51, 100, 42)));
    let ok2 = handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/references?provider=openverse&q=alley&media=video", &[], Bytes::new()), &ctx(None), peer2).unwrap().unwrap();
    assert_eq!(ok2.status, 200);
}

#[test]
fn paid_admission_guards_idempotency_conflict_duplicate_quotas_and_pre_provider_release() {
    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _env = EnvGuard::set(&[
        ("NODE_ENV", Some("test")),
        ("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED", Some("true")),
        ("CREATOR_INTELLIGENCE_VOICE_ENABLED", Some("true")),
        ("DEEPGRAM_API_KEY", Some("dg-key")),
        ("DEEPL_API_KEY", Some("pro-key")),
        ("DEEPL_API_BASE_URL", None),
        ("DEEPL_ALLOW_FREE_TRAINING_ENDPOINT", None),
    ]);
    let mock = MockOutbound::new(vec![
        ok_json(200, json!({ "translations": [{ "text": "Hello", "detected_source_language": "KO" }] })),
        ok_bytes(200, "audio/mpeg", vec![0x49, 0x44, 0x33, 3, 0, 0, 0, 0]),
    ]);
    let (state, ledger) = make_state(mock.clone(), false);

    let unauth = expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/translate", &[("idempotency-key", "key-12345678")], &json!({ "provider": "deepl", "text": "안녕", "targetLanguage": "EN" })), &ctx(None), None));
    assert_eq!(unauth.status, 401);

    let bad_key = expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/translate", &[("idempotency-key", "short")], &json!({ "provider": "deepl", "text": "안녕", "targetLanguage": "EN" })), &ctx(Some("u1")), None));
    assert_eq!(bad_key.status, 400);
    assert_eq!(bad_key.body["code"], json!("creator_intelligence_idempotency_key_required"));

    let body = json!({ "provider": "deepl", "text": "안녕하세요", "targetLanguage": "EN" });
    let ok = expect_ok(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/translate", &[("idempotency-key", "idem-key-0001")], &body), &ctx(Some("u1")), None));
    assert_eq!(ok.status, 201);
    assert_eq!(resp_json(&ok)["text"], json!("Hello"));

    let dup = expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/translate", &[("idempotency-key", "idem-key-0001")], &body), &ctx(Some("u1")), None));
    assert_eq!(dup.status, 409);
    assert_eq!(dup.body["code"], json!("creator_intelligence_duplicate_request"));

    let conflict = expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/translate", &[("idempotency-key", "idem-key-0001")], &json!({ "provider": "deepl", "text": "다른 문장", "targetLanguage": "EN" })), &ctx(Some("u1")), None));
    assert_eq!(conflict.status, 409);
    assert_eq!(conflict.body["code"], json!("creator_intelligence_idempotency_conflict"));

    let cjk_err = expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/voice/synthesize", &[("idempotency-key", "voice-key-0001")], &json!({ "provider": "deepgram", "text": "한국어 대사", "language": "ko" })), &ctx(Some("u1")), None));
    assert_eq!(cjk_err.status, 400);
    assert_eq!(mock.call_count(), 1);
    let en_ok = expect_ok(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/voice/synthesize", &[("idempotency-key", "voice-key-0001")], &json!({ "provider": "deepgram", "text": "Welcome to ToonStudio.", "language": "en" })), &ctx(Some("u1")), None));
    assert_eq!(en_ok.status, 201);
    assert_eq!(resp_json(&en_ok)["mimeType"], json!("audio/mpeg"));

    {
        let mut g = ledger.lock().unwrap();
        let ufp = sha256_hex(b"u-limited");
        g.paid_user_daily.insert(
            format!("ci:{}:user:{ufp}", PaidOperation::SafeSearch.as_str()),
            DailyCounterRecord { count: 100, expires_at_ms: unix_timestamp_ms() + 60_000 },
        );
    }
    let user_cap = expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/preflight/safe-search", &[("idempotency-key", "ss-key-0001")], &json!({})), &ctx(Some("u-limited")), None));
    assert_eq!(user_cap.status, 429);
    assert_eq!(user_cap.body["code"], json!("creator_intelligence_rate_limited"));

    {
        let mut g = ledger.lock().unwrap();
        g.paid_global_daily.insert(
            format!("ci:{}:global", PaidOperation::SoundEffect.as_str()),
            DailyCounterRecord { count: 2_000, expires_at_ms: unix_timestamp_ms() + 60_000 },
        );
    }
    let global_cap = expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/sfx/generate", &[("idempotency-key", "sfx-key-0001")], &json!({ "prompt": "rain" })), &ctx(Some("u1")), None));
    assert_eq!(global_cap.status, 503);
    assert_eq!(global_cap.body["code"], json!("creator_intelligence_global_budget_exhausted"));
}

#[test]
fn deepl_privacy_guard_voice_stream_sidecar_and_safe_search() {
    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let wav = make_pcm16_wav(24_000, 1);
    let wav_b64 = base64_encode(&wav);
    let _env = EnvGuard::set(&[
        ("NODE_ENV", Some("test")),
        ("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED", Some("true")),
        ("DEEPL_API_KEY", Some("free-key:fx")),
        ("DEEPL_API_BASE_URL", None),
        ("DEEPL_ALLOW_FREE_TRAINING_ENDPOINT", None),
        ("CREATOR_INTELLIGENCE_VOICE_ENABLED", Some("true")),
        ("GEMINI_TTS_API_KEY", Some("gem-key")),
        ("STUDIO_AI_RS_SIDECAR_URL", Some("https://sidecar.example.test")),
        ("STUDIO_AI_RS_GATEWAY_TOKEN", Some("0123456789abcdef_token")),
        ("CREATOR_INTELLIGENCE_ELEVENLABS_SFX_ENABLED", Some("true")),
        ("ELEVENLABS_API_KEY", Some("el-sfx-key")),
        ("CREATOR_INTELLIGENCE_SAFESEARCH_ENABLED", Some("true")),
        ("GOOGLE_CLOUD_VISION_API_KEY", Some("vision-key")),
    ]);
    let mock = MockOutbound::new(vec![
        ok_json(200, json!({ "translations": [{ "text": "Opted in", "detected_source_language": "KO" }] })),
        ok_bytes(200, "audio/wav", wav.clone()),
        Err(OutboundError::Network),
        ok_json(200, json!({ "steps": [{ "content": [{ "type": "audio", "data": wav_b64, "mime_type": "audio/wav" }] }] })),
        ok_bytes(200, "audio/mpeg", vec![0x49, 0x44, 0x33, 1, 2, 3]),
        ok_json(200, json!({ "responses": [{ "safeSearchAnnotation": { "adult": "VERY_UNLIKELY", "violence": "LIKELY", "racy": "UNLIKELY" } }] })),
    ]);
    let (state, ledger) = make_state(mock.clone(), false);

    let blocked = expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/translate", &[("idempotency-key", "deepl-free-01")], &json!({ "provider": "deepl", "text": "미공개 원고", "targetLanguage": "EN" })), &ctx(Some("u1")), None));
    assert_eq!(blocked.status, 400);
    assert!(blocked.body["message"].as_str().unwrap().contains("DeepL Free API"));

    let opted = handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/translate", &[("idempotency-key", "deepl-free-01")], &json!({ "provider": "deepl", "text": "테스트", "targetLanguage": "EN", "allowTrainingProvider": true })), &ctx(Some("u1")), None).unwrap().unwrap();
    assert_eq!(opted.status, 201);
    assert!(resp_json(&opted)["privacyNotice"].as_str().unwrap().contains("DeepL Free API"));

    let vs1 = handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/voice/stream", &[("idempotency-key", "vs-key-0001")], &json!({ "provider": "gemini", "text": "안녕하세요" })), &ctx(Some("u1")), None).unwrap().unwrap();
    assert_eq!(vs1.status, 200);
    assert_eq!(resp_header(&vs1, "x-toonstudio-voice-stream-mode"), Some("rust-sidecar"));
    assert_eq!(resp_header(&vs1, "x-content-type-options"), Some("nosniff"));
    assert_eq!(resp_header(&vs1, "content-type"), Some("audio/wav"));

    let vs2 = handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/voice/stream", &[("idempotency-key", "vs-key-0002")], &json!({ "provider": "gemini", "text": "폴백 테스트" })), &ctx(Some("u1")), None).unwrap().unwrap();
    assert_eq!(vs2.status, 200);
    assert_eq!(resp_header(&vs2, "x-toonstudio-voice-stream-mode"), Some("ts-fallback"));

    let sfx = handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/sfx/generate", &[("idempotency-key", "sfx-gen-0001")], &json!({ "prompt": "thunder clap", "durationSeconds": 2.5 })), &ctx(Some("u1")), None).unwrap().unwrap();
    assert_eq!(sfx.status, 201);
    assert_eq!(resp_json(&sfx)["provider"], json!("elevenlabs"));

    let data_url = format!("data:image/png;base64,{}", base64_encode(&[0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]));
    let ss = handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/preflight/safe-search", &[("idempotency-key", "ss-ok-0001")], &json!({ "dataUrl": data_url })), &ctx(Some("u1")), None).unwrap().unwrap();
    assert_eq!(ss.status, 201);
    assert_eq!(resp_json(&ss)["reviewRequired"], json!(true));
    assert_eq!(resp_json(&ss)["values"]["violence"], json!("LIKELY"));
}

#[test]
fn ledger_lock_is_released_before_outbound_http_and_production_gate_fails_closed() {
    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _env = EnvGuard::set(&[
        ("NODE_ENV", Some("production")),
        ("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED", None),
        ("LIBRETRANSLATE_BASE_URL", Some("https://lt.example.test")),
        ("STUDIO_AI_RS_SIDECAR_URL", Some("https://sidecar.example.test")),
        ("STUDIO_AI_RS_GATEWAY_TOKEN", Some("0123456789abcdef_token")),
    ]);

    // Unset paid flag in production -> disabled (503)
    let mock_prod = MockOutbound::new(vec![]);
    let (prod_state, prod_ledger) = make_state(mock_prod.clone(), true);
    let st = resp_json(&expect_ok(handle(&prod_state, &prod_ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/status", &[], Bytes::new()), &ctx(None), None)));
    assert_eq!(st["paidExecution"]["enabled"], json!(false));
    assert_eq!(st["paidExecution"]["reason"], json!("disabled"));
    let dis = expect_err(handle(&prod_state, &prod_ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/translate", &[("idempotency-key", "prod-key-0001")], &json!({ "provider": "libretranslate", "text": "hello", "targetLanguage": "KO" })), &ctx(Some("u1")), None));
    assert_eq!(dis.status, 503);
    assert_eq!(dis.body["code"], json!("creator_intelligence_paid_execution_disabled"));
    assert_eq!(mock_prod.call_count(), 0);

    // Explicitly enable in production and verify lock is NOT held during outbound HTTP call
    let _on = EnvGuard::set(&[("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED", Some("true"))]);
    struct LockProbeOutbound {
        ledger: Arc<Mutex<CreatorIntelligenceLedger>>,
        lock_was_free: Mutex<bool>,
        response: Result<OutboundResponse, OutboundError>,
    }
    impl OutboundHttpClient for LockProbeOutbound {
        fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            let free = self.ledger.try_lock().is_ok();
            *self.lock_was_free.lock().unwrap() = free;
            self.response.clone()
        }
    }
    let shared_ledger = Arc::new(Mutex::new(CreatorIntelligenceLedger::default()));
    let probe = Arc::new(LockProbeOutbound {
        ledger: Arc::clone(&shared_ledger),
        lock_was_free: Mutex::new(false),
        response: ok_json(200, json!({ "translatedText": "안녕", "detectedLanguage": { "language": "en" } })),
    });
    let (state, _) = make_state(probe.clone(), true);
    let res = expect_ok(handle(
        &state,
        shared_ledger.as_ref(),
        &json_req(HttpMethod::Post, "/api/creator-intelligence/translate", &[("idempotency-key", "lock-probe-001")], &json!({ "provider": "libretranslate", "text": "hello", "targetLanguage": "KO" })),
        &ctx(Some("u1")),
        None,
    ));
    assert_eq!(res.status, 201);
    assert_eq!(resp_json(&res)["text"], json!("안녕"));
    assert!(*probe.lock_was_free.lock().unwrap(), "ledger mutex MUST be released before outbound HTTP!");

    // Sidecar 400 and 500 fail-closed (no fallback)
    let sc_mock = MockOutbound::new(vec![
        ok_json(400, json!({ "message": "bad voice input" })),
        ok_bytes(500, "text/plain", b"internal error".to_vec()),
    ]);
    let (sc_state, sc_ledger) = make_state(sc_mock.clone(), true);
    let err400 = expect_err(handle(&sc_state, &sc_ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/voice/stream", &[("idempotency-key", "sc-400-0001")], &json!({ "provider": "gemini", "text": "hi" })), &ctx(Some("u1")), None));
    assert_eq!(err400.status, 400);
    let err500 = expect_err(handle(&sc_state, &sc_ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/voice/stream", &[("idempotency-key", "sc-500-0001")], &json!({ "provider": "gemini", "text": "hi" })), &ctx(Some("u1")), None));
    assert_eq!(err500.status, 502);
    assert_eq!(sc_mock.call_count(), 2);
}

#[test]
fn paid_admission_bypasses_journal_in_pg17_runtime_and_preserves_standalone_wal() {
    use crate::routes::creator_intelligence::admission;
    use crate::routes::domain_store::DomainStore;
    use crate::rust_db_adapter::RustDbStorage;
    use crate::security_middleware::ApiError;

    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _env = EnvGuard::set(&[
        ("NODE_ENV", Some("test")),
        ("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED", Some("true")),
    ]);

    // 1) rust-pg17-runtime: uses process-local creator_intelligence_runtime.paid_admission, never journal.run.
    let pg_db = Arc::new(RustDbStorage::open_in_memory().unwrap());
    let mut pg_state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        pg_db.clone(),
        pg_db.backend_label(),
    );
    pg_state.config.runtime_mode = crate::config::CoreRuntimeMode::RustPg17Runtime;
    let ledger = Mutex::new(CreatorIntelligenceLedger::default());
    let ok = admission::execute_paid(
        &pg_state,
        &ledger,
        admission::PaidOperation::Translation,
        "u-pg17",
        Some("idem-pg17-0001"),
        &json!({ "text": "hello" }),
        || Ok(json!({ "translated": "안녕" })),
    )
    .expect("first paid op succeeds");
    assert_eq!(ok["translated"], json!("안녕"));
    let dup = admission::execute_paid(
        &pg_state,
        &ledger,
        admission::PaidOperation::Translation,
        "u-pg17",
        Some("idem-pg17-0001"),
        &json!({ "text": "hello" }),
        || Ok(json!({ "translated": "dup" })),
    )
    .expect_err("duplicate must return 409 from ephemeral admission");
    assert_eq!(dup.status, 409);
    let rollback = admission::execute_paid::<Value, _>(
        &pg_state,
        &ledger,
        admission::PaidOperation::Translation,
        "u-pg17",
        Some("idem-pg17-rollback"),
        &json!({ "text": "fail" }),
        || Err(admission::PaidOpError::PreProvider(ApiError::bad_request("bad"))),
    )
    .expect_err("pre-provider error bubbles up");
    assert_eq!(rollback.status, 400);
    assert!(pg_db.load(CreatorIntelligenceLedger::NAME).unwrap().is_none());
    assert!(ledger.lock().unwrap().paid_receipts.is_empty());
    let rt = pg_state.creator_intelligence_runtime.lock().unwrap();
    assert_eq!(rt.paid_admission.receipts.len(), 1);
    drop(rt);

    // 2) rust-standalone: preserves WAL ledger persistence.
    let wal_db = Arc::new(RustDbStorage::open_in_memory().unwrap());
    let wal_state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        wal_db.clone(),
        wal_db.backend_label(),
    );
    let wal_ledger = Mutex::new(CreatorIntelligenceLedger::default());
    let _ = admission::execute_paid(
        &wal_state,
        &wal_ledger,
        admission::PaidOperation::Translation,
        "u-wal",
        Some("idem-wal-0001"),
        &json!({ "text": "wal" }),
        || Ok(json!({ "ok": true })),
    )
    .expect("wal paid op succeeds");
    assert!(wal_db.load(CreatorIntelligenceLedger::NAME).unwrap().is_some());
    assert_eq!(wal_ledger.lock().unwrap().paid_receipts.len(), 1);
}

#[test]
fn loopback_sidecar_client_is_cached_per_origin() {
    let a = super::cached_loopback_sidecar_client("http://127.0.0.1:18080/health");
    let b = super::cached_loopback_sidecar_client("http://127.0.0.1:18080/synthesize");
    let c = super::cached_loopback_sidecar_client("http://127.0.0.1:18081/health");
    assert!(Arc::ptr_eq(&a, &b));
    assert!(!Arc::ptr_eq(&a, &c));
}
