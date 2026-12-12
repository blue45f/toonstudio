//! 10-공급자 Fail-Closed AI 워터폴 라우터 및 미공개 원고 학습 차단(Privacy Guard) 판정기.
//!
//! - `apps/api/src/modules/studio-ai/studio-ai-provider.ts`의 계약을 100% 보존한다.
//! - 추론 시작(첫 SSE 바이트 송출) 이전의 확정 거절(`402`, `429`, `529`, Cloudflare `403/5035`,
//!   Qwen `403/AllocationQuota.FreeTierOnly`)에서만 다음 공급자로 폴백하며,
//!   스트리밍이 시작된 이후의 네트워크 끊김·`5xx`는 이중 과금 방지를 위해 절대 재전송하지 않는다.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AiProviderId {
    Anthropic,
    Cloudflare,
    Groq,
    Gemini,
    Qwen,
    Sambanova,
    Zai,
    Mistral,
    Openrouter,
    Siliconflow,
}

impl AiProviderId {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Anthropic => "anthropic",
            Self::Cloudflare => "cloudflare",
            Self::Groq => "groq",
            Self::Gemini => "gemini",
            Self::Qwen => "qwen",
            Self::Sambanova => "sambanova",
            Self::Zai => "zai",
            Self::Mistral => "mistral",
            Self::Openrouter => "openrouter",
            Self::Siliconflow => "siliconflow",
        }
    }

    pub const fn is_free_pool(self) -> bool {
        !matches!(self, Self::Anthropic)
    }

    pub const fn is_sponsored_premium(self) -> bool {
        matches!(self, Self::Anthropic)
    }

    /// 미공개 웹툰 원고 전송 시 모델 학습에 사용하지 않음이 보장된 공급자 여부.
    pub const fn is_manuscript_safe_default(self) -> bool {
        matches!(
            self,
            Self::Anthropic | Self::Cloudflare | Self::Groq | Self::Sambanova
        )
    }
}

pub const DEFAULT_FREE_WATERFALL: [AiProviderId; 9] = [
    AiProviderId::Cloudflare,
    AiProviderId::Groq,
    AiProviderId::Gemini,
    AiProviderId::Qwen,
    AiProviderId::Sambanova,
    AiProviderId::Zai,
    AiProviderId::Mistral,
    AiProviderId::Openrouter,
    AiProviderId::Siliconflow,
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderEndpointSpec {
    pub id: AiProviderId,
    pub model: String,
    pub endpoint: String,
    pub configured: bool,
    pub timeout_ms: u64,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub struct RoutingPolicyInput {
    pub preferred: Option<AiProviderId>,
    pub premium_budget_available: bool,
    pub allow_training_providers: bool,
    pub openrouter_privacy_consented: bool,
}

/// 원고 보호 정책과 프리미엄 예산 가용성을 반영해 결정론적 시도 순서(최대 9개)를 산출한다.
pub fn resolve_waterfall_candidates(
    registry: &[ProviderEndpointSpec],
    policy: RoutingPolicyInput,
) -> Vec<ProviderEndpointSpec> {
    let is_allowed = |id: AiProviderId| -> bool {
        match id {
            AiProviderId::Anthropic => policy.premium_budget_available,
            AiProviderId::Openrouter => policy.openrouter_privacy_consented,
            other => policy.allow_training_providers || other.is_manuscript_safe_default(),
        }
    };

    let find_spec = |target: AiProviderId| -> Option<ProviderEndpointSpec> {
        registry
            .iter()
            .find(|s| s.id == target && s.configured && is_allowed(target))
            .cloned()
    };

    let mut out = Vec::with_capacity(9);

    if let Some(pref) = policy.preferred {
        if let Some(spec) = find_spec(pref) {
            out.push(spec);
        } else if pref != AiProviderId::Anthropic {
            return out;
        }
    } else if let Some(premium) = find_spec(AiProviderId::Anthropic) {
        out.push(premium);
    }

    for &candidate_id in &DEFAULT_FREE_WATERFALL {
        if out.len() >= 9 {
            break;
        }
        if out.iter().any(|existing| existing.id == candidate_id) {
            continue;
        }
        if let Some(spec) = find_spec(candidate_id) {
            out.push(spec);
        }
    }

    out
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FailoverDecision {
    /// 추론 시작 전 확정 거절 — 중복 과금 위험 없이 다음 후보 공급자로 즉시 전환 가능.
    AdvanceNextProvider { reason: &'static str },
    /// 인증·요청 형식 오류 또는 이미 첫 토큰이 송출된 뒤의 오류 — 즉시 종료(Fail-Closed).
    AbortFailClosed { reason: &'static str },
}

/// HTTP 응답 상태 코드, 공급자 비즈니스 오류 코드, 첫 스트리밍 바이트 송출 여부로 폴백 가능 여부를 판정한다.
pub fn classify_upstream_rejection(
    provider: AiProviderId,
    http_status: u16,
    business_code: Option<&str>,
    first_token_emitted: bool,
) -> FailoverDecision {
    if first_token_emitted {
        return FailoverDecision::AbortFailClosed {
            reason: "stream_already_committed_no_double_charge",
        };
    }

    if provider == AiProviderId::Anthropic {
        if matches!(http_status, 400 | 401 | 402 | 403 | 404 | 413 | 429 | 529) {
            return FailoverDecision::AdvanceNextProvider {
                reason: "premium_rejected_before_inference",
            };
        }
        return FailoverDecision::AbortFailClosed {
            reason: "premium_ambiguous_5xx_or_transport",
        };
    }

    let cf_quota = provider == AiProviderId::Cloudflare
        && http_status == 403
        && business_code == Some("5035");
    let qwen_quota = provider == AiProviderId::Qwen
        && http_status == 403
        && business_code == Some("AllocationQuota.FreeTierOnly");

    if http_status == 402 || http_status == 429 || cf_quota || qwen_quota {
        return FailoverDecision::AdvanceNextProvider {
            reason: "free_quota_exhausted",
        };
    }

    FailoverDecision::AbortFailClosed {
        reason: if http_status >= 500 {
            "provider_5xx_ambiguous"
        } else {
            "request_or_auth_rejected"
        },
    }
}
