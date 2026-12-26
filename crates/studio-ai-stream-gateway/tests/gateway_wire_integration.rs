use serde_json::json;
use std::io::Cursor;
use std::sync::Arc;
use studio_ai_stream_gateway::{
    classify_upstream_rejection, handle_http_stream, resolve_waterfall_candidates,
    validate_tts_synthesis_input, AdmissionReject, AiProviderId, AtomicQuotaFenceGate,
    FailoverDecision, GatewaySharedState, IncrementalSseTranscoder, NormalizedSseFrame,
    ProviderEndpointSpec, ReceiptState, RoutingPolicyInput, StreamTokenUsage, TtsChunkFramer,
    TtsStreamError, TtsVoiceProvider, CAPABILITY_GATEWAY_MEDIA_TYPE, TTS_STREAM_CHUNK_BYTES,
};

fn sample_registry() -> Vec<ProviderEndpointSpec> {
    vec![
        ProviderEndpointSpec {
            id: AiProviderId::Anthropic,
            model: "claude-opus-5-5".into(),
            endpoint: "https://api.anthropic.com/v1/messages".into(),
            configured: true,
            timeout_ms: 120_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Cloudflare,
            model: "@cf/google/gemma-4-26b-a4b-it".into(),
            endpoint: "https://api.cloudflare.com/client/v4/ai".into(),
            configured: true,
            timeout_ms: 45_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Gemini,
            model: "gemini-3.8-flash".into(),
            endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
                .into(),
            configured: true,
            timeout_ms: 45_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Groq,
            model: "openai/gpt-oss-120b".into(),
            endpoint: "https://api.groq.com/openai/v1/chat/completions".into(),
            configured: true,
            timeout_ms: 45_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Openrouter,
            model: "openrouter/free".into(),
            endpoint: "https://openrouter.ai/api/v1/chat/completions".into(),
            configured: true,
            timeout_ms: 45_000,
        },
    ]
}

fn execute_http_wire_bytes(raw_req: &[u8], state: &Arc<GatewaySharedState>) -> Vec<u8> {
    let mut out = Vec::new();
    handle_http_stream(Cursor::new(raw_req), &mut out, state);
    out
}

fn execute_http_wire(raw_req: &[u8], state: &Arc<GatewaySharedState>) -> String {
    String::from_utf8(execute_http_wire_bytes(raw_req, state)).expect("유효한 UTF-8 HTTP 응답")
}

#[test]
fn waterfall_excludes_training_and_openrouter_for_unpublished_manuscripts_by_default() {
    let candidates = resolve_waterfall_candidates(
        &sample_registry(),
        RoutingPolicyInput {
            preferred: None,
            premium_budget_available: true,
            allow_training_providers: false,
            openrouter_privacy_consented: false,
        },
    );
    let ids: Vec<AiProviderId> = candidates.into_iter().map(|c| c.id).collect();
    assert_eq!(
        ids,
        vec![
            AiProviderId::Anthropic,
            AiProviderId::Cloudflare,
            AiProviderId::Groq
        ]
    );
}

#[test]
fn failover_allows_pre_inference_quota_rejection_but_blocks_mid_stream_double_charge() {
    assert_eq!(
        classify_upstream_rejection(AiProviderId::Anthropic, 529, None, false),
        FailoverDecision::AdvanceNextProvider {
            reason: "premium_rejected_before_inference"
        }
    );
    assert_eq!(
        classify_upstream_rejection(AiProviderId::Cloudflare, 403, Some("5035"), false),
        FailoverDecision::AdvanceNextProvider {
            reason: "free_quota_exhausted"
        }
    );
    assert_eq!(
        classify_upstream_rejection(
            AiProviderId::Qwen,
            403,
            Some("AllocationQuota.FreeTierOnly"),
            false
        ),
        FailoverDecision::AdvanceNextProvider {
            reason: "free_quota_exhausted"
        }
    );
    assert_eq!(
        classify_upstream_rejection(AiProviderId::Groq, 429, None, true),
        FailoverDecision::AbortFailClosed {
            reason: "stream_already_committed_no_double_charge"
        }
    );
}

#[test]
fn incremental_sse_transcoder_parses_split_byte_boundaries_for_anthropic_and_openai() {
    let mut anth = IncrementalSseTranscoder::new(AiProviderId::Anthropic);
    let raw_a1 =
        b"data: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":25}}}\n";
    let raw_a2_part1 =
        b"data: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\"\xEC\x9B\xB9\xED\x88\xB0 ";
    let raw_a2_part2 = b"\xEC\xBD\x98\xED\x8B\xB0\"}}\r\ndata: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"},\"usage\":{\"output_tokens\":9}}\n";

    assert!(anth.push_chunk(raw_a1).is_empty());
    assert!(anth.push_chunk(raw_a2_part1).is_empty());
    let frames = anth.push_chunk(raw_a2_part2);
    assert!(anth.first_token_emitted());
    assert_eq!(
        frames,
        vec![
            NormalizedSseFrame::Delta {
                text: "웹툰 콘티".into()
            },
            NormalizedSseFrame::Usage {
                usage: StreamTokenUsage {
                    prompt_tokens: 25,
                    completion_tokens: 9,
                    total_tokens: 34,
                }
            },
            NormalizedSseFrame::Done {
                stop_reason: "end_turn".into()
            }
        ]
    );

    let mut oai = IncrementalSseTranscoder::new(AiProviderId::Groq);
    let oai_frames = oai.push_chunk(
        "data: {\"choices\":[{\"delta\":{\"content\":\"컷 1\"}}]}\ndata: {\"choices\":[],\"usage\":{\"prompt_tokens\":10,\"completion_tokens\":4,\"total_tokens\":14}}\ndata: [DONE]\n"
            .as_bytes(),
    );
    assert_eq!(oai_frames.len(), 3);
    assert_eq!(oai.usage().total_tokens, 14);
}

#[test]
fn tts_chunk_framer_streams_fixed_16kib_slices_and_blocks_korean_on_deepgram_aura() {
    assert_eq!(
        validate_tts_synthesis_input(TtsVoiceProvider::Deepgram, "안녕하세요", Some("en")),
        Err(TtsStreamError::NonEnglishOnDeepgramAura)
    );
    assert!(validate_tts_synthesis_input(
        TtsVoiceProvider::Gemini,
        "강민우의 독백 대사",
        Some("ko")
    )
    .is_ok());

    let mut framer = TtsChunkFramer::new(TtsVoiceProvider::Gemini);
    let mut fake_wav = Vec::with_capacity(40_000);
    fake_wav.extend_from_slice(b"RIFF\x24\x9C\x00\x00WAVE");
    fake_wav.resize(40_000, 0x55);

    let emitted = framer
        .push_audio_bytes(&fake_wav)
        .expect("WAV 청크 분할 성공");
    assert_eq!(emitted.len(), 2);
    assert_eq!(emitted[0].len(), TTS_STREAM_CHUNK_BYTES);
    assert_eq!(emitted[1].len(), TTS_STREAM_CHUNK_BYTES);
    let tail = framer.finish().unwrap().expect("잔여 오디오 청크");
    assert_eq!(tail.len(), 40_000 - TTS_STREAM_CHUNK_BYTES * 2);
    assert_eq!(framer.total_bytes(), 40_000);
}

#[test]
fn quota_fence_refunds_unused_reservation_and_locks_ambiguous_receipts() {
    let mut gate = AtomicQuotaFenceGate::new(10_000, 50_000);
    let t1 = gate
        .acquire_and_reserve("user-1", "idem-1", 0xABCD, 4_000)
        .expect("예약 성공");
    assert_eq!(gate.user_tokens_used("user-1"), 4_000);

    assert_eq!(
        gate.acquire_and_reserve("user-1", "idem-2", 0x1234, 1_000),
        Err(AdmissionReject::UserBusyActiveLease)
    );

    gate.mark_sent("user-1", "idem-1", t1.fence).unwrap();
    let charged = gate
        .settle_and_release(
            "user-1",
            "idem-1",
            t1,
            Some(650),
            Some(ReceiptState::Succeeded),
        )
        .unwrap();
    assert_eq!(charged, 650);
    assert_eq!(gate.user_tokens_used("user-1"), 650);

    assert_eq!(
        gate.acquire_and_reserve("user-1", "idem-1", 0xABCD, 4_000),
        Err(AdmissionReject::IdempotencyAlreadyCompleted)
    );
}

#[test]
fn http_wire_sidecar_serves_liveness_sse_tts_and_capability_gateway_protocol() {
    let state = Arc::new(
        GatewaySharedState::new(
            "secret-sidecar-token-32-characters!!".into(),
            sample_registry(),
            4,
            100_000,
            500_000,
        )
        .unwrap(),
    );

    // 1) /health/live 무인증 64-bit 프로브 검증
    let health_resp = execute_http_wire(
        b"GET /health/live HTTP/1.1\r\nHost: localhost\r\n\r\n",
        &state,
    );
    assert!(health_resp.starts_with("HTTP/1.1 200 OK"));
    assert!(health_resp.contains("studio-ai-stream-gateway-rs"));
    assert!(health_resp.contains("\"pointerBits\":64"));

    // 2) 미인증 요청 401 차단 검증
    let unauth_resp = execute_http_wire(
        b"POST /v1/ai/stream HTTP/1.1\r\nHost: localhost\r\nContent-Length: 2\r\n\r\n{}",
        &state,
    );
    assert!(unauth_resp.starts_with("HTTP/1.1 401 Unauthorized"));

    // 3) /v1/ai/stream 제로포즈 SSE 스트리밍 검증
    let sse_resp = execute_http_wire(
        concat!(
            "POST /v1/ai/stream HTTP/1.1\r\n",
            "Host: localhost\r\n",
            "x-toonstudio-gateway-token: secret-sidecar-token-32-characters!!\r\n",
            "Content-Length: 2\r\n\r\n{}"
        )
        .as_bytes(),
        &state,
    );
    assert!(sse_resp.contains("Content-Type: text/event-stream"));
    assert!(sse_resp.contains("event: meta"));
    assert!(sse_resp.contains("event: delta"));
    assert!(sse_resp.contains("Rust SSE 스트리밍 완료"));
    assert!(sse_resp.contains("event: done"));

    // 4) /internal/v1/capability-gateway (NestJS BackendCapabilityGatewayDispatcher 호환 + 중복 멱등 키 처리)
    let body = serde_json::to_vec(&json!({
        "version": 1,
        "provider": "rust-sidecar",
        "tenantId": "tenant-alpha",
        "capability": "async-job",
        "workload": "webhook",
        "idempotencyKey": "idem-live-001",
        "idempotent": true,
        "payload": { "maxTokens": 1024 }
    }))
    .unwrap();
    let mut gw_wire = format!(
        "POST /internal/v1/capability-gateway HTTP/1.1\r\nHost: localhost\r\nx-toonstudio-gateway-token: secret-sidecar-token-32-characters!!\r\nContent-Type: {CAPABILITY_GATEWAY_MEDIA_TYPE}\r\nContent-Length: {}\r\n\r\n",
        body.len()
    )
    .into_bytes();
    gw_wire.extend_from_slice(&body);

    let gw_resp = execute_http_wire(&gw_wire, &state);
    assert!(gw_resp.starts_with("HTTP/1.1 200 OK"));
    assert!(gw_resp.contains(CAPABILITY_GATEWAY_MEDIA_TYPE));
    assert!(gw_resp.contains("\"outcome\":\"completed\""));
    assert!(gw_resp.contains("\"provider\":\"anthropic\""));

    let gw_dup_resp = execute_http_wire(&gw_wire, &state);
    assert!(gw_dup_resp.contains("\"outcome\":\"duplicate\""));

    // 5) /v1/tts/stream 바이너리 16KiB 청크 WAV 응답 및 Deepgram 한국어 입력 400 차단 검증
    let tts_ok_body = serde_json::to_vec(&json!({
        "provider": "gemini",
        "text": "강민우의 옥상 독백 대사입니다.",
        "language": "ko"
    }))
    .unwrap();
    let mut tts_ok_wire = format!(
        "POST /v1/tts/stream HTTP/1.1\r\nHost: localhost\r\nx-toonstudio-gateway-token: secret-sidecar-token-32-characters!!\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n",
        tts_ok_body.len()
    )
    .into_bytes();
    tts_ok_wire.extend_from_slice(&tts_ok_body);
    let tts_ok_resp = execute_http_wire_bytes(&tts_ok_wire, &state);
    let header_sep = b"\r\n\r\n";
    let split_pos = tts_ok_resp
        .windows(header_sep.len())
        .position(|w| w == header_sep)
        .expect("HTTP 헤더 구분자 존재");
    let tts_headers = std::str::from_utf8(&tts_ok_resp[..split_pos]).unwrap();
    let tts_audio = &tts_ok_resp[split_pos + header_sep.len()..];
    assert!(tts_headers.starts_with("HTTP/1.1 200 OK"));
    assert!(tts_headers.contains("Content-Type: audio/wav"));
    assert!(tts_headers.contains("Content-Length: 20480"));
    assert_eq!(tts_audio.len(), 20_480);
    assert_eq!(&tts_audio[..4], b"RIFF");

    let tts_bad_body = serde_json::to_vec(&json!({
        "provider": "deepgram",
        "text": "한국어 대사는 영어 모델에서 차단",
        "language": "en"
    }))
    .unwrap();
    let mut tts_bad_wire = format!(
        "POST /v1/tts/stream HTTP/1.1\r\nHost: localhost\r\nx-toonstudio-gateway-token: secret-sidecar-token-32-characters!!\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n",
        tts_bad_body.len()
    )
    .into_bytes();
    tts_bad_wire.extend_from_slice(&tts_bad_body);
    let tts_bad_resp = execute_http_wire(&tts_bad_wire, &state);
    assert!(tts_bad_resp.starts_with("HTTP/1.1 400 Bad Request"));
    assert!(tts_bad_resp.contains("invalid_tts_input"));
}

#[test]
fn sse_zero_copy_deframing_handles_escaped_json_split_boundaries_and_scratch_writer() {
    let mut transcoder = IncrementalSseTranscoder::new(AiProviderId::Anthropic);
    // 1) 완전한 라인 연속 고속 경로 + 이스케이프(\" \n) 포함
    let burst = b"data: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\"hello \\\"toon\\\"\\nworld\"}}\r\ndata: {\"type\":\"message_delta\",\"usage\":{\"output_tokens\":7},\"delta\":{\"stop_reason\":\"end_turn\"}}\n";
    let frames = transcoder.push_chunk(burst);
    assert_eq!(
        frames,
        vec![
            NormalizedSseFrame::Delta {
                text: "hello \"toon\"\nworld".into()
            },
            NormalizedSseFrame::Usage {
                usage: StreamTokenUsage {
                    prompt_tokens: 0,
                    completion_tokens: 7,
                    total_tokens: 7,
                }
            },
            NormalizedSseFrame::Done {
                stop_reason: "end_turn".into()
            }
        ]
    );
    let mut scratch = Vec::with_capacity(128);
    frames[0].write_sse_wire_into(&mut scratch).unwrap();
    assert_eq!(String::from_utf8(scratch).unwrap(), frames[0].to_sse_wire());

    // 2) OpenAI 다중 choice 배열에서 첫 번째만 무할당 추출하고 나머지는 무시
    let mut oai = IncrementalSseTranscoder::new(AiProviderId::Groq);
    let p1 = b"data: {\"choices\":[{\"delta\":{\"content\":\"first\"";
    let p2 = b"}},{\"delta\":{\"content\":\"ignored\"}}]}\ndata: [DONE]\n";
    assert!(oai.push_chunk(p1).is_empty());
    let out = oai.push_chunk(p2);
    assert_eq!(
        out,
        vec![
            NormalizedSseFrame::Delta {
                text: "first".into()
            },
            NormalizedSseFrame::Done {
                stop_reason: "stop".into()
            }
        ]
    );

    // 3) quota_fence 중첩 영수증 맵: 사전 거절 시 회수 후 재시도 허용 및 사용자 격리 확인
    let mut gate = AtomicQuotaFenceGate::new(5_000, 10_000);
    let t1 = gate.acquire_and_reserve("u-a", "k-1", 111, 1_000).unwrap();
    let t2 = gate.acquire_and_reserve("u-b", "k-1", 222, 1_000).unwrap();
    assert_eq!(gate.settle_and_release("u-a", "k-1", t1, None, None).unwrap(), 0);
    assert_eq!(gate.user_tokens_used("u-a"), 0);
    assert_eq!(gate.user_tokens_used("u-b"), 1_000);
    // u-a는 같은 키로 재시도 가능, u-b는 여전히 진행 중으로 차단
    assert!(gate.acquire_and_reserve("u-a", "k-1", 111, 500).is_ok());
    assert_eq!(
        gate.acquire_and_reserve("u-b", "k-1", 222, 500),
        Err(AdmissionReject::IdempotencyInFlight)
    );
    let _ = gate.settle_and_release("u-b", "k-1", t2, Some(100), Some(ReceiptState::Succeeded));
}
