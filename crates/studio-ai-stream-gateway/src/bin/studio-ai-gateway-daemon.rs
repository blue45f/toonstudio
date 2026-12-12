//! ToonStudio 64-bit 네이티브 다중 LLM·TTS 스트리밍 사이드카 실행 데몬 (`studio-ai-gateway-daemon`).

#![deny(unsafe_code)]

use std::env;
use std::net::TcpListener;
use std::sync::Arc;
use std::thread;
use studio_ai_stream_gateway::{
    handle_http_connection, AiProviderId, GatewaySharedState, ProviderEndpointSpec,
};

fn env_non_empty(key: &str) -> Option<String> {
    env::var(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn build_provider_registry_from_env() -> Vec<ProviderEndpointSpec> {
    vec![
        ProviderEndpointSpec {
            id: AiProviderId::Anthropic,
            model: env_non_empty("STUDIO_AI_ANTHROPIC_MODEL")
                .unwrap_or_else(|| "claude-opus-5-5".into()),
            endpoint: "https://api.anthropic.com/v1/messages".into(),
            configured: env_non_empty("STUDIO_AI_ANTHROPIC_API_KEY").is_some(),
            timeout_ms: 120_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Cloudflare,
            model: env_non_empty("STUDIO_AI_FREE_CLOUDFLARE_MODEL")
                .unwrap_or_else(|| "@cf/google/gemma-4-26b-a4b-it".into()),
            endpoint: "https://api.cloudflare.com/client/v4/ai/v1/chat/completions".into(),
            configured: env_non_empty("STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN").is_some(),
            timeout_ms: 45_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Groq,
            model: env_non_empty("STUDIO_AI_FREE_GROQ_MODEL")
                .unwrap_or_else(|| "openai/gpt-oss-120b".into()),
            endpoint: "https://api.groq.com/openai/v1/chat/completions".into(),
            configured: env_non_empty("STUDIO_AI_FREE_GROQ_API_KEY").is_some(),
            timeout_ms: 45_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Gemini,
            model: env_non_empty("STUDIO_AI_FREE_GEMINI_MODEL")
                .unwrap_or_else(|| "gemini-3.8-flash".into()),
            endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
                .into(),
            configured: env_non_empty("STUDIO_AI_FREE_GEMINI_API_KEY").is_some(),
            timeout_ms: 45_000,
        },
        ProviderEndpointSpec {
            id: AiProviderId::Sambanova,
            model: env_non_empty("STUDIO_AI_FREE_SAMBANOVA_MODEL")
                .unwrap_or_else(|| "DeepSeek-V3.1".into()),
            endpoint: "https://api.sambanova.ai/v1/chat/completions".into(),
            configured: env_non_empty("STUDIO_AI_FREE_SAMBANOVA_API_KEY").is_some(),
            timeout_ms: 45_000,
        },
    ]
}

fn main() {
    let bind_addr =
        env_non_empty("STUDIO_AI_RS_BIND").unwrap_or_else(|| "127.0.0.1:8094".to_string());
    let Some(auth_token) = env_non_empty("STUDIO_AI_RS_GATEWAY_TOKEN") else {
        eprintln!(
            "[studio-ai-gateway-daemon] STUDIO_AI_RS_GATEWAY_TOKEN(32자 이상 권장)이 설정되지 않아 fail-closed로 종료합니다."
        );
        std::process::exit(1);
    };

    let state = match GatewaySharedState::new(
        auth_token,
        build_provider_registry_from_env(),
        1024,
        1_000_000,
        3_000_000,
    ) {
        Ok(s) => Arc::new(s),
        Err(err) => {
            eprintln!("[studio-ai-gateway-daemon] 초기화 실패: {err}");
            std::process::exit(1);
        }
    };

    let listener = match TcpListener::bind(&bind_addr) {
        Ok(l) => l,
        Err(err) => {
            eprintln!("[studio-ai-gateway-daemon] 소켓 바인딩 실패({bind_addr}): {err}");
            std::process::exit(1);
        }
    };

    eprintln!(
        "[studio-ai-gateway-daemon] 64-bit native Rust AI streaming sidecar listening on {} (arch={}, bits={})",
        bind_addr,
        env::consts::ARCH,
        usize::BITS
    );

    for incoming in listener.incoming() {
        let Ok(stream) = incoming else {
            continue;
        };
        let shared = Arc::clone(&state);
        thread::spawn(move || {
            handle_http_connection(stream, &shared);
        });
    }
}
