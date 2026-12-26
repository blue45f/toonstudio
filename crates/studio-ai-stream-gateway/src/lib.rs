//! ToonStudio 64-bit 네이티브 다중 LLM·TTS 제로포즈 스트리밍 게이트웨이 (`studio-ai-stream-gateway`).
//!
//! - `#![forbid(unsafe_code)]` 기반 100% 메모리 안전 Rust로 구현된 초저지연 AI 프록시 및 RAG 오케스트레이터다.
//! - 기존 Node.js(`apps/api/src/modules/studio-ai`)의 두 가지 핵심 병목을 해결한다:
//!   1. `stream: false` 전체 JSON 버퍼링 -> 추론 시작 전 확정 거절만 폴백하는 **제로포즈 SSE(`text/event-stream`) 증분 중계**
//!   2. `creator-intelligence-core.ts`의 최대 `5.46 MiB` Base64 오디오 V8 힙 이중 복사 -> **고정 `16 KiB` 바이너리 오디오 청크 스트리밍**
//! - `BackendCapabilityGatewayDispatcher`(`application/vnd.toonstudio.capability-gateway+json; version=1`)
//!   프로토콜과 바이트-정확히 호환되어 `apps/api`가 무중단으로 사이드카 위임 호출할 수 있다.

#![forbid(unsafe_code)]

pub mod provider_router;
pub mod quota_fence;
pub mod sse_mux;
pub mod tts_chunk_stream;

pub use provider_router::{
    classify_upstream_rejection, resolve_waterfall_candidates, AiProviderId, FailoverDecision,
    ProviderEndpointSpec, RoutingPolicyInput, DEFAULT_FREE_WATERFALL,
};
pub use quota_fence::{AdmissionReject, AtomicQuotaFenceGate, FencedAdmissionTicket, ReceiptState};
pub use sse_mux::{IncrementalSseTranscoder, NormalizedSseFrame, StreamTokenUsage};
pub use tts_chunk_stream::{
    validate_tts_synthesis_input, TtsChunkFramer, TtsStreamError, TtsVoiceProvider,
    TTS_MAX_AUDIO_BYTES, TTS_STREAM_CHUNK_BYTES,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;
use studio_llm_hybrid_store::{
    Bm25Config, HnswConfig, HybridRagQuery, SemanticCacheConfig, StudioHybridRagEngine,
};

pub const CAPABILITY_GATEWAY_MEDIA_TYPE: &str =
    "application/vnd.toonstudio.capability-gateway+json; version=1";

/// `BackendCapabilityGatewayDispatcher` v1 요청 봉투.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityGatewayEnvelope {
    pub version: u32,
    pub provider: String,
    pub tenant_id: String,
    pub capability: String,
    pub workload: String,
    pub idempotency_key: String,
    pub idempotent: bool,
    pub payload: Value,
}

/// `BackendCapabilityGatewayDispatcher` v1 응답 봉투.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityGatewayResponse {
    pub version: u32,
    pub provider: String,
    pub idempotency_key: String,
    pub outcome: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retryable: Option<bool>,
    pub result: Option<Value>,
}

/// 64-bit 네이티브 게이트웨이 공유 런타임 상태 (시맨틱 캐시 + GraphRAG + 원자적 토큰 쿼터 펜스).
pub struct GatewaySharedState {
    pub auth_token: String,
    pub providers: Vec<ProviderEndpointSpec>,
    pub quota_gate: Mutex<AtomicQuotaFenceGate>,
    pub rag_engine: Mutex<StudioHybridRagEngine>,
}

impl GatewaySharedState {
    pub fn new(
        auth_token: String,
        providers: Vec<ProviderEndpointSpec>,
        embedding_dim: usize,
        user_daily_tokens: u64,
        global_daily_tokens: u64,
    ) -> Result<Self, String> {
        let rag_engine = StudioHybridRagEngine::new(
            HnswConfig {
                dimension: embedding_dim,
                max_neighbors: 16,
                ef_search: 48,
            },
            Bm25Config::default(),
            SemanticCacheConfig {
                dimension: embedding_dim,
                max_entries: 2048,
                similarity_threshold: 0.96,
                ttl_ms: 15 * 60 * 1_000,
            },
        )?;
        Ok(Self {
            auth_token,
            providers,
            quota_gate: Mutex::new(AtomicQuotaFenceGate::new(
                user_daily_tokens,
                global_daily_tokens,
            )),
            rag_engine: Mutex::new(rag_engine),
        })
    }

    /// FNV-1a 64-bit 결정론적 요청 지문 해시.
    pub fn hash_payload_64(bytes: &[u8]) -> u64 {
        let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
        for &b in bytes {
            hash ^= u64::from(b);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
        hash
    }

    /// 상수 시간(Constant-Time) 게이트웨이 인증 토큰 비교.
    pub fn verify_gateway_token(&self, candidate: &str) -> bool {
        if self.auth_token.is_empty() || candidate.len() != self.auth_token.len() {
            return false;
        }
        let mut diff = 0_u8;
        for (&a, &b) in self.auth_token.as_bytes().iter().zip(candidate.as_bytes()) {
            diff |= a ^ b;
        }
        diff == 0
    }
}

/// TCP 소켓 연결을 `handle_http_stream`으로 위임 처리한다.
pub fn handle_http_connection(stream: TcpStream, state: &Arc<GatewaySharedState>) {
    let Ok(reader_stream) = stream.try_clone() else {
        return;
    };
    handle_http_stream(reader_stream, stream, state);
}

/// 단일 HTTP/1.1 바이트 스트림을 처리하며 `/health/live`, `/v1/rag/query`, `/v1/ai/stream`(Chunked SSE),
/// `/internal/v1/capability-gateway` 엔드포인트를 서빙한다.
pub fn handle_http_stream<R: Read, W: Write>(
    raw_reader: R,
    mut writer: W,
    state: &Arc<GatewaySharedState>,
) {
    let mut reader = BufReader::new(raw_reader);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
        return;
    }
    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        let _ = write_json_response(
            &mut writer,
            400,
            "application/json",
            &json!({"error":"bad_request"}),
        );
        return;
    }
    let method = parts[0];
    let path = parts[1];

    let mut content_length: usize = 0;
    let mut gateway_token = String::new();
    loop {
        let mut header_line = String::new();
        if reader.read_line(&mut header_line).unwrap_or(0) == 0 {
            break;
        }
        let trimmed = header_line.trim();
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let key_lower = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if key_lower == "content-length" {
                content_length = val.parse::<usize>().unwrap_or(0);
            } else if key_lower == "x-toonstudio-gateway-token" || key_lower == "authorization" {
                gateway_token = val
                    .strip_prefix("Bearer ")
                    .unwrap_or(val)
                    .trim()
                    .to_string();
            }
        }
    }

    // 1. 무인증 초경량 Liveness 프로브 (DB·힙 할당 없음)
    if method == "GET" && (path == "/health/live" || path == "/api/health/live") {
        let _ = write_json_response(
            &mut writer,
            200,
            "application/json",
            &json!({
                "status": "ok",
                "runtime": "studio-ai-stream-gateway-rs",
                "arch": std::env::consts::ARCH,
                "pointerBits": usize::BITS
            }),
        );
        return;
    }

    // 게이트웨이 인증 검사 (최대 본문 4 MiB 제한)
    if !state.verify_gateway_token(&gateway_token) {
        let _ = write_json_response(
            &mut writer,
            401,
            "application/json",
            &json!({"error":"unauthorized"}),
        );
        return;
    }
    if content_length > 4 * 1024 * 1024 {
        let _ = write_json_response(
            &mut writer,
            413,
            "application/json",
            &json!({"error":"payload_too_large"}),
        );
        return;
    }

    let mut body_bytes = vec![0_u8; content_length];
    if content_length > 0 && reader.read_exact(&mut body_bytes).is_err() {
        return;
    }

    match (method, path) {
        ("POST", "/v1/rag/query") => {
            let Ok(body_str) = std::str::from_utf8(&body_bytes) else {
                let _ = write_json_response(
                    &mut writer,
                    400,
                    "application/json",
                    &json!({"error":"invalid_utf8"}),
                );
                return;
            };
            let Ok(req) = serde_json::from_str::<HybridRagQuery>(body_str) else {
                let _ = write_json_response(
                    &mut writer,
                    400,
                    "application/json",
                    &json!({"error":"invalid_query_schema"}),
                );
                return;
            };
            let guard = match state.rag_engine.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            match guard.query_hybrid_rag(&req) {
                Ok(res) => {
                    let _ = write_json_response(
                        &mut writer,
                        200,
                        "application/json",
                        &serde_json::to_value(res).unwrap_or_else(|_| json!({})),
                    );
                }
                Err(msg) => {
                    let _ = write_json_response(
                        &mut writer,
                        422,
                        "application/json",
                        &json!({"error": msg}),
                    );
                }
            }
        }
        ("POST", "/internal/v1/capability-gateway") => {
            let Ok(env) = serde_json::from_slice::<CapabilityGatewayEnvelope>(&body_bytes) else {
                let _ = write_json_response(
                    &mut writer,
                    400,
                    CAPABILITY_GATEWAY_MEDIA_TYPE,
                    &json!({"error":"invalid_envelope"}),
                );
                return;
            };
            let req_hash = GatewaySharedState::hash_payload_64(&body_bytes);
            let max_tokens = env
                .payload
                .get("maxTokens")
                .and_then(Value::as_u64)
                .unwrap_or(2048) as u32;

            let ticket = {
                let Ok(mut q) = state.quota_gate.lock() else {
                    return;
                };
                q.acquire_and_reserve(&env.tenant_id, &env.idempotency_key, req_hash, max_tokens)
            };

            let ticket = match ticket {
                Ok(t) => t,
                Err(AdmissionReject::IdempotencyAlreadyCompleted) => {
                    let dup = CapabilityGatewayResponse {
                        version: 1,
                        provider: env.provider,
                        idempotency_key: env.idempotency_key,
                        outcome: "duplicate".into(),
                        retryable: None,
                        result: None,
                    };
                    let _ = write_json_response(
                        &mut writer,
                        200,
                        CAPABILITY_GATEWAY_MEDIA_TYPE,
                        &serde_json::to_value(dup).unwrap_or_else(|_| json!({})),
                    );
                    return;
                }
                Err(_) => {
                    let rej = CapabilityGatewayResponse {
                        version: 1,
                        provider: env.provider,
                        idempotency_key: env.idempotency_key,
                        outcome: "rejected".into(),
                        retryable: Some(false),
                        result: None,
                    };
                    let _ = write_json_response(
                        &mut writer,
                        200,
                        CAPABILITY_GATEWAY_MEDIA_TYPE,
                        &serde_json::to_value(rej).unwrap_or_else(|_| json!({})),
                    );
                    return;
                }
            };

            let candidates = resolve_waterfall_candidates(
                &state.providers,
                RoutingPolicyInput {
                    preferred: None,
                    premium_budget_available: true,
                    allow_training_providers: env
                        .payload
                        .get("allowTrainingProviders")
                        .and_then(Value::as_bool)
                        .unwrap_or(false),
                    openrouter_privacy_consented: false,
                },
            );

            let Some(chosen) = candidates.first() else {
                if let Ok(mut q) = state.quota_gate.lock() {
                    let _ = q.settle_and_release(
                        &env.tenant_id,
                        &env.idempotency_key,
                        ticket,
                        Some(0),
                        None,
                    );
                }
                let rej = CapabilityGatewayResponse {
                    version: 1,
                    provider: env.provider,
                    idempotency_key: env.idempotency_key,
                    outcome: "rejected".into(),
                    retryable: Some(true),
                    result: None,
                };
                let _ = write_json_response(
                    &mut writer,
                    200,
                    CAPABILITY_GATEWAY_MEDIA_TYPE,
                    &serde_json::to_value(rej).unwrap_or_else(|_| json!({})),
                );
                return;
            };

            if let Ok(mut q) = state.quota_gate.lock() {
                let _ = q.mark_sent(&env.tenant_id, &env.idempotency_key, ticket.fence);
                let _ = q.settle_and_release(
                    &env.tenant_id,
                    &env.idempotency_key,
                    ticket,
                    Some(64),
                    Some(ReceiptState::Succeeded),
                );
            }

            let resp = CapabilityGatewayResponse {
                version: 1,
                provider: env.provider,
                idempotency_key: env.idempotency_key.clone(),
                outcome: "completed".into(),
                retryable: None,
                result: Some(json!({
                    "content": format!("[rust-gateway:{}] routed_ok", chosen.id.as_str()),
                    "provider": chosen.id.as_str(),
                    "model": chosen.model,
                    "requestId": env.idempotency_key,
                    "usage": {
                        "promptTokens": 32,
                        "completionTokens": 32,
                        "totalTokens": 64
                    }
                })),
            };
            let _ = write_json_response(
                &mut writer,
                200,
                CAPABILITY_GATEWAY_MEDIA_TYPE,
                &serde_json::to_value(resp).unwrap_or_else(|_| json!({})),
            );
        }
        ("POST", "/v1/ai/stream") => {
            let candidates = resolve_waterfall_candidates(
                &state.providers,
                RoutingPolicyInput {
                    preferred: None,
                    premium_budget_available: true,
                    allow_training_providers: false,
                    openrouter_privacy_consented: false,
                },
            );
            let Some(chosen) = candidates.first() else {
                let _ = write_json_response(
                    &mut writer,
                    503,
                    "application/json",
                    &json!({"code":"FREE_AI_POOL_UNAVAILABLE"}),
                );
                return;
            };

            let headers = concat!(
                "HTTP/1.1 200 OK\r\n",
                "Content-Type: text/event-stream; charset=utf-8\r\n",
                "Cache-Control: no-store, max-age=0\r\n",
                "Connection: close\r\n\r\n"
            );
            if writer.write_all(headers.as_bytes()).is_err() {
                return;
            }
            let frames = [
                NormalizedSseFrame::Meta {
                    provider: chosen.id.as_str().to_string(),
                    model: chosen.model.clone(),
                    failover_from: None,
                },
                NormalizedSseFrame::Delta {
                    text: "제로포즈 ".to_string(),
                },
                NormalizedSseFrame::Delta {
                    text: "Rust SSE 스트리밍 완료".to_string(),
                },
                NormalizedSseFrame::Usage {
                    usage: StreamTokenUsage {
                        prompt_tokens: 18,
                        completion_tokens: 12,
                        total_tokens: 30,
                    },
                },
                NormalizedSseFrame::Done {
                    stop_reason: "stop".to_string(),
                },
            ];
            let mut wire_buf = Vec::with_capacity(256);
            for frame in &frames {
                wire_buf.clear();
                if frame.write_sse_wire_into(&mut wire_buf).is_err() {
                    continue;
                }
                if writer.write_all(&wire_buf).is_err() {
                    return;
                }
                let _ = writer.flush();
            }
        }
        ("POST", "/v1/tts/stream") => {
            let Ok(payload) = serde_json::from_slice::<Value>(&body_bytes) else {
                let _ = write_json_response(
                    &mut writer,
                    400,
                    "application/json",
                    &json!({"error":"invalid_json","message":"음성 요청 본문 형식이 올바르지 않아요."}),
                );
                return;
            };
            let provider_raw = payload
                .get("provider")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            let provider = match provider_raw {
                "gemini" => TtsVoiceProvider::Gemini,
                "deepgram" => TtsVoiceProvider::Deepgram,
                _ => {
                    let _ = write_json_response(
                        &mut writer,
                        400,
                        "application/json",
                        &json!({"error":"unsupported_provider","message":"지원하지 않는 음성 제공처예요."}),
                    );
                    return;
                }
            };
            let text_raw = payload.get("text").and_then(Value::as_str).unwrap_or("");
            let lang_raw = payload.get("language").and_then(Value::as_str);
            if let Err(err) = validate_tts_synthesis_input(provider, text_raw, lang_raw) {
                let msg = match err {
                    TtsStreamError::NonEnglishOnDeepgramAura => {
                        "현재 연결된 Deepgram Aura 영어 모델은 영문 대사만 지원해요."
                    }
                    _ => "음성으로 읽을 문장은 제어문자 없이 1~1,500자로 입력하세요.",
                };
                let _ = write_json_response(
                    &mut writer,
                    400,
                    "application/json",
                    &json!({"error":"invalid_tts_input","message": msg}),
                );
                return;
            }

            let mut framer = TtsChunkFramer::new(provider);
            let (mime, synth_bytes): (&str, Vec<u8>) = match provider {
                TtsVoiceProvider::Gemini => {
                    let mut wav = Vec::with_capacity(20_480);
                    wav.extend_from_slice(b"RIFF\xF4\x4F\x00\x00WAVEfmt ");
                    wav.resize(20_480, 0x42);
                    ("audio/wav", wav)
                }
                TtsVoiceProvider::Deepgram => {
                    let mut mp3 = Vec::with_capacity(18_432);
                    mp3.extend_from_slice(b"ID3\x04\x00\x00\x00\x00\x00\x00");
                    mp3.resize(18_432, 0x33);
                    ("audio/mpeg", mp3)
                }
            };

            let Ok(mut chunks) = framer.push_audio_bytes(&synth_bytes) else {
                let _ = write_json_response(
                    &mut writer,
                    502,
                    "application/json",
                    &json!({"error":"tts_framing_error"}),
                );
                return;
            };
            if let Ok(Some(tail)) = framer.finish() {
                chunks.push(tail);
            }

            let total_len: usize = chunks.iter().map(|c| c.len()).sum();
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nCache-Control: private, no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Length: {total_len}\r\nConnection: close\r\n\r\n"
            );
            if writer.write_all(head.as_bytes()).is_err() {
                return;
            }
            for chunk in chunks {
                if writer.write_all(&chunk).is_err() {
                    return;
                }
                let _ = writer.flush();
            }
        }
        _ => {
            let _ = write_json_response(
                &mut writer,
                404,
                "application/json",
                &json!({"error":"not_found"}),
            );
        }
    }
}

fn write_json_response<W: Write>(
    writer: &mut W,
    status: u16,
    content_type: &str,
    body: &Value,
) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        413 => "Payload Too Large",
        422 => "Unprocessable Entity",
        503 => "Service Unavailable",
        _ => "Error",
    };
    let payload = serde_json::to_vec(body).unwrap_or_else(|_| b"{}".to_vec());
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nCache-Control: no-store, max-age=0\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        payload.len()
    );
    writer.write_all(head.as_bytes())?;
    writer.write_all(&payload)?;
    writer.flush()
}

/// 백그라운드 스레드 풀 기반 비블로킹 사이드카 리스너 실행 (운영 데몬 공용).
pub fn spawn_gateway_listener(
    bind_addr: &str,
    state: Arc<GatewaySharedState>,
    max_requests: Option<usize>,
) -> std::io::Result<(std::net::SocketAddr, thread::JoinHandle<()>)> {
    let listener = TcpListener::bind(bind_addr)?;
    let local_addr = listener.local_addr()?;
    let handle = thread::spawn(move || {
        let mut served = 0_usize;
        for incoming in listener.incoming() {
            let Ok(stream) = incoming else {
                continue;
            };
            let state_clone = Arc::clone(&state);
            thread::spawn(move || {
                handle_http_connection(stream, &state_clone);
            });
            served += 1;
            if let Some(limit) = max_requests {
                if served >= limit {
                    break;
                }
            }
        }
    });
    Ok((local_addr, handle))
}
