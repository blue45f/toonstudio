import { fetchStudioAiStatusRaw } from "./studio-ai-status-circuit";

export interface FreeAiPoolProviderStatus {
  /** "anthropic"은 키 없는 사용자의 1순위인 운영 고성능 경로다(운영자 비용, 사용자 비용 없음). */
  id: "anthropic" | "gemini" | "qwen" | "groq" | "sambanova" | "zai" | "mistral" | "cloudflare" | "openrouter" | "siliconflow" | "deepseek";
  label: string;
  configured: boolean;
  model: string;
  /** 무료 티어 데이터 약관 배지 — 서버 풀 메타데이터가 내려줄 때만 존재한다. */
  dataUsage?: "training" | "no-training" | "varies" | "unconfirmed";
  dataTermsLabel?: string;
}

export interface FreeAiPoolCapabilityStatus {
  provider: FreeAiPoolProviderStatus["id"];
  capability: "chat" | "transcription" | "vision" | "image-generation" | "embedding";
  model: string;
  configured: boolean;
  dataUsage?: "training" | "no-training" | "varies" | "unconfirmed";
  dataTermsLabel?: string;
}

export interface FreeAiPoolStatus {
  configured: boolean;
  provider: FreeAiPoolProviderStatus["id"] | "none";
  model: string;
  providers: FreeAiPoolProviderStatus[];
  selection: {
    default: "auto";
    order: FreeAiPoolProviderStatus["id"][];
    fallback: boolean;
    fallbackPolicy?: "free_quota_exhausted" | "billing_quota_exhausted" | "premium_unavailable";
  };
  requiresAuth: boolean;
  freePool?: boolean;
  /** 자동 경로의 1순위를 운영자가 부담하는지(운영 고성능 경로가 켜져 있으면 true). */
  operatorFunded?: boolean;
  /** 운영 고성능 경로 상태. 서버가 키를 갖고 있지 않으면 configured=false다. */
  premium?: {
    configured: boolean;
    automatic: boolean;
    model: string;
    userDailyRequestLimit: number;
  };
  poolCapabilities?: FreeAiPoolCapabilityStatus[];
  settingsHref?: string;
  quota?: {
    enforced: boolean;
    timezone: "UTC";
    failureMode: "closed";
    dailyRequestLimit: number;
    dailyTokenLimit: number;
    globalDailyRequestLimit?: number;
    globalDailyTokenLimit?: number;
  };
}

export const OFFLINE_FREE_AI_POOL_STATUS: FreeAiPoolStatus = {
  configured: false,
  provider: "none",
  model: "",
  providers: [],
  selection: { default: "auto", order: [], fallback: false },
  poolCapabilities: [],
  requiresAuth: true,
  freePool: false,
  operatorFunded: false,
};

export async function getFreeAiPoolStatus(signal?: AbortSignal): Promise<FreeAiPoolStatus> {
  const status = await fetchStudioAiStatusRaw(signal);
  // 게이트웨이 상태만 있는 응답에는 무료 풀의 사용 순서가 없다. 개인 키 편집은 계속 열 수 있어야 한다.
  if (!status || typeof status !== "object" || !("configured" in status) || typeof status.configured !== "boolean" ||
    !("selection" in status) || !status.selection || typeof status.selection !== "object" ||
    !("order" in status.selection) || !Array.isArray(status.selection.order) ||
    !status.selection.order.every((item: unknown) => typeof item === "string") ||
    !("providers" in status) || !Array.isArray(status.providers) ||
    !status.providers.every((item: unknown) => item && typeof item === "object" &&
      "id" in item && typeof item.id === "string" && "label" in item && typeof item.label === "string" &&
      "configured" in item && typeof item.configured === "boolean")) {
    throw new TypeError("공용 AI 연결 순서를 확인할 수 없어요.");
  }
  return status as FreeAiPoolStatus;
}

export async function getFreeAiPoolStatusQuiet(signal?: AbortSignal): Promise<FreeAiPoolStatus> {
  try {
    return await getFreeAiPoolStatus(signal);
  } catch {
    return OFFLINE_FREE_AI_POOL_STATUS;
  }
}
