import type { FreeAiProviderQuotaSnapshot, FreeAiSafetyGaugeSummary } from "@/shared/ai/free-ai-zero-bill-cascade";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

type Copy = (ko: string, en: string) => string;

// Known, authored provider labels only. Do not register arbitrary server strings.
export function freeAiProviderLabel(bt: Copy, provider: FreeAiProviderQuotaSnapshot): string {
  switch (provider.id) {
    case "browser-managed-free-guard": return bt("브라우저 무료 안전 한도", "Browser free-tier safety limit");
    case "cloudflare-workers-ai-free": return bt("Cloudflare Workers AI 무료", "Cloudflare Workers AI free");
    case "groq-free": return bt("Groq 무료 플랜", "Groq free plan");
    case "openai-free-share": return bt("OpenAI 무료 데이터 공유 토큰", "OpenAI free data-sharing tokens");
    case "gemini-free": return bt("Gemini 무료 티어", "Gemini free tier");
    case "github-models-free": return bt("GitHub Models 무료", "GitHub Models free");
    case "mistral-free": return bt("Mistral 무료 티어", "Mistral free tier");
    case "sambanova-free": return bt("SambaNova 무료 티어", "SambaNova free tier");
    case "openrouter-free": return bt("OpenRouter 무료(:free 전용)", "OpenRouter free (:free only)");
    case "local-zero-cost-fallback": return provider.labelKo === "로컬 무과금 폴백 (결정론적 코치)"
      ? bt("로컬 무과금 폴백 (결정론적 코치)", "Local zero-cost fallback (deterministic coach)")
      : bt("로컬 무과금 코치", "Local zero-cost coach");
    default: return provider.labelKo;
  }
}

export function freeAiProviderQuotaLabel(bt: Copy, provider: FreeAiProviderQuotaSnapshot): string {
  if (provider.tier === "local-fallback") return bt("항상 준비", "Always ready");
  if (provider.blocked) {
    if (provider.blockReason === "free_billing_unconfirmed") return bt("무료 계정 확인 필요", "Verify free account");
    return provider.blockedUntilUtc
      ? bt("UTC 자정까지 차단", "Blocked until UTC midnight")
      : bt("모델 설정 확인 필요", "Check model settings");
  }
  if (!provider.configured) return bt("미설정", "Not configured");
  return formatI18nTemplate(bt("잔여 {count}회", "{count} requests remaining"), { count: provider.remainingSafeRequests });
}

export function freeAiGaugeDetail(bt: Copy, gauge: FreeAiSafetyGaugeSummary, cutoffRatio: number): string {
  switch (gauge.detailKind) {
    case "local": return bt("로컬 코치를 사용할 수 있어요.", "The local coach is available.");
    case "active": return formatI18nTemplate(bt(
      "활성 무료 클라우드 {active}/{configured}개 · 서버의 일일 할당량 추정치예요. 실제 청구액은 공급자 계정에서 확인하세요.",
      "Active free cloud providers {active}/{configured} · Estimated server daily quota. Check your provider account for actual charges.",
    ), { active: gauge.activeCloudCount, configured: gauge.configuredCloudCount });
    case "account-check": return bt(
      "클라우드 계정의 무료 자격과 추가 과금 차단 설정을 확인해야 해요. 로컬 코치로 계속 작업할 수 있어요.",
      "Verify your cloud account's free-tier eligibility and settings that block extra charges. You can continue with the local coach.",
    );
    case "cutoff": return formatI18nTemplate(bt(
      "클라우드 무료 사용량이 안전 한도({cutoff}%)에 도달했어요. 로컬 코치로 계속 작업할 수 있어요.",
      "Free cloud usage has reached the safety limit ({cutoff}%). You can continue with the local coach.",
    ), { cutoff: Math.round(cutoffRatio * 100) });
    case "unavailable": return bt(
      "사용 가능한 무료 클라우드가 없어요. 로컬 코치로 계속 작업할 수 있어요.",
      "No free cloud providers are available. You can continue with the local coach.",
    );
  }
}
