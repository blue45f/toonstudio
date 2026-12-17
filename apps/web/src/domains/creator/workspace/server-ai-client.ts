import { useSyncExternalStore } from "react";

import {
  isStudioAiCreditBillingReceipt,
  type StudioAiCreditBillingReceipt,
} from "@toonstudio/contracts/studio-ai-credit-limit";

import { HTTPError, api, getApiErrorMessage, isAppApiError } from "@/platform/api";
import { fetchStudioAiStatusRaw } from "@/shared/ai/studio-ai-status-circuit";
import { isOpenRouterConnection } from "@/shared/ai/ai-data-transfer-policy";
import { completeWithUserTextKey } from "@/shared/ai/unified-ai-settings";
import {
  getUserAiSnapshot,
  userAiAutomaticExternalConnectionsForCapability,
  userAiPersonalFirstConnectionsForCapability,
  userAiTextKeyOrder,
  userAiTextKeyOrderOf,
  type UserAiTextKeyOrder,
} from "@/shared/ai/user-ai-store";
import { userAiRoutingSettings, type UserAiResolvedConnection } from "@/shared/ai/user-ai-types";
import { aiErrorText } from "../ai/studio-ai-error-i18n";

export type StudioServerAiTask = "assistant" | "composition" | "scenario" | "translation" | "dialogue" | "palette";
export type StudioFreePoolProvider = "gemini" | "qwen" | "groq" | "sambanova" | "zai" | "mistral" | "cloudflare" | "openrouter" | "siliconflow" | "deepseek";
/** 키 없는 사용자의 1순위인 운영 고성능 경로(운영자 비용, 사용자 비용 없음). */
export type StudioPremiumProvider = "anthropic";
export type StudioServerAiProvider = StudioPremiumProvider | StudioFreePoolProvider | "user";
export type StudioServerAiProviderPreference = "auto" | StudioPremiumProvider | StudioFreePoolProvider;
export type StudioServerAiFailoverReason = "free_quota_exhausted" | "billing_quota_exhausted" | "premium_unavailable";

/** 서버의 고성능 경로 제한 시간(120초)보다 길게 기다려, 이미 처리된 결과를 브라우저가 먼저 끊지 않게 한다. */
export const STUDIO_SERVER_AI_TIMEOUT_MS = 135_000;

const LABELS: Record<StudioServerAiProvider, string> = {
  anthropic: "ToonStudio 고성능 AI",
  gemini: "Gemini 무료",
  qwen: "Qwen 베이징 무료 할당량",
  groq: "Groq 무료",
  sambanova: "SambaNova 무료",
  zai: "Z.AI 무료 Flash",
  mistral: "Mistral 무료",
  cloudflare: "Cloudflare Workers AI 무료",
  openrouter: "OpenRouter 무료",
  siliconflow: "SiliconFlow 무료 텍스트",
  deepseek: "DeepSeek",
  user: "내 클라우드 AI",
};

export function studioServerAiProviderLabel(provider: StudioServerAiProvider): string {
  return LABELS[provider];
}


export interface StudioServerAiFailoverMetadata {
  attemptedProvider: StudioServerAiProvider;
  attemptedModel: string;
  actualProvider: StudioServerAiProvider;
  actualModel: string;
  reason: StudioServerAiFailoverReason;
}

export type StudioServerAiStatus = {
  configured: boolean;
  provider: StudioServerAiProvider | "none";
  model: string;
  providers: Array<{
    id: StudioServerAiProvider;
    label: string;
    configured: boolean;
    model: string;
  }>;
  selection: {
    default: "auto";
    order: StudioServerAiProvider[];
    fallback: boolean;
    fallbackPolicy?: StudioServerAiFailoverReason;
  };
  capabilities: string[];
  requiresAuth: boolean;
  operatorFunded?: boolean;
  freePool?: boolean;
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
  /** 키 없는 무료 이미지 생성(`POST /studio-ai/images`). 서버가 이 능력을 모르면 없다. */
  images?: StudioServerFreeImageStatus;
};

export type StudioServerFreeImageStatus = {
  configured: boolean;
  model: string;
  width: number;
  height: number;
  userDailyLimit: number;
  /** 제공자의 데이터 학습 정책 분류(화면 언어로 옮길 때 쓴다). 서버가 모르면 없다. */
  dataUsage?: "training" | "no-training" | "unconfirmed" | "varies";
  /** 제공자별 데이터 약관 문구(서버가 한국어로만 준다). */
  dataTermsLabel?: string;
  /** 캐릭터 시트 등 참조 이미지를 함께 받는 무료 생성(FLUX.2 klein). 서버가 모르면 없다. */
  references?: StudioServerFreeImageReferenceStatus;
};

export type StudioServerFreeImageReferenceStatus = {
  configured: boolean;
  model: string;
  maxReferences: number;
  /** 참조 한 장의 가로·세로 상한(px). */
  maxEdge: number;
};

/** 무료 참조 생성에 보내는 참조 한 장(서버가 형식·크기를 다시 검사한다). */
export type StudioServerFreeImageReference = {
  contentType: "image/png" | "image/jpeg";
  base64: string;
};

/** 텍스트 AI 요청에서 내 키와 ToonStudio AI의 순서(화면 표시용). completeStudioServerText와 같은 규칙이다. */
export function studioTextKeyOrder(configuration = getUserAiSnapshot().configuration): UserAiTextKeyOrder {
  return userAiTextKeyOrder(configuration);
}

export { resolveActiveServerAiProviderLabel } from "../ai/studio-ai-client-config";

export type StudioServerAiCompletion = {
  content: string;
  provider: StudioServerAiProvider;
  model: string;
  requestId?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  failover?: StudioServerAiFailoverMetadata;
  /** 서버 정산 영수증. 차감·환불 금액은 이 값으로만 표시한다. */
  billing?: StudioAiCreditBillingReceipt;
};

export type { StudioAiCreditBillingReceipt };

export type StudioServerAiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code:
        | "invalid_input"
        | "network_error"
        | "http_error"
        | "parse_error"
        | "free_exhausted"
        | "login_required";
      error: string;
      /** 실패 응답에 실린 정산 영수증(예약 해제·환불 금액). */
      billing?: StudioAiCreditBillingReceipt;
    };

function parseStudioServerAiStatus(value: unknown): StudioServerAiStatus {
  const source = isRecord(value) ? value : {};
  const providers = Array.isArray(source.providers)
    ? source.providers.flatMap((candidate) => {
        if (!isRecord(candidate)) return [];
        const id = provider(candidate.id);
        const label = text(candidate.label, 120);
        const model = text(candidate.model, 200);
        if (!id || !label || !model) return [];
        return [{
          id,
          label,
          configured: candidate.configured === true,
          model,
        }];
      })
    : [];
  const rawSelection = isRecord(source.selection) ? source.selection : {};
  const order = Array.isArray(rawSelection.order)
    ? rawSelection.order.flatMap((candidate) => {
        const parsed = provider(candidate);
        return parsed ? [parsed] : [];
      })
    : [];
  const selectedProvider = source.provider === "none"
    ? "none"
    : provider(source.provider) ?? "none";
  const rawCapabilities = Array.isArray(source.capabilities)
    ? source.capabilities
    : [];
  const capabilities = rawCapabilities.flatMap((candidate) => {
    const parsed = text(candidate, 80);
    return parsed ? [parsed] : [];
  });
  const rawQuota = isRecord(source.quota) ? source.quota : null;
  const quota = rawQuota
    && typeof rawQuota.enforced === "boolean"
    && rawQuota.timezone === "UTC"
    && rawQuota.failureMode === "closed"
    && count(rawQuota.dailyRequestLimit) !== undefined
    && count(rawQuota.dailyTokenLimit) !== undefined
    ? {
        enforced: rawQuota.enforced,
        timezone: "UTC" as const,
        failureMode: "closed" as const,
        dailyRequestLimit: count(rawQuota.dailyRequestLimit)!,
        dailyTokenLimit: count(rawQuota.dailyTokenLimit)!,
        ...(count(rawQuota.globalDailyRequestLimit) === undefined
          ? {}
          : { globalDailyRequestLimit: count(rawQuota.globalDailyRequestLimit) }),
        ...(count(rawQuota.globalDailyTokenLimit) === undefined
          ? {}
          : { globalDailyTokenLimit: count(rawQuota.globalDailyTokenLimit) }),
      }
    : undefined;
  return {
    configured: source.configured === true,
    provider: selectedProvider,
    model: text(source.model, 200) ?? "",
    providers,
    selection: {
      default: "auto",
      order,
      fallback: rawSelection.fallback === true,
      ...(failoverReason(rawSelection.fallbackPolicy) === undefined
        ? {}
        : { fallbackPolicy: failoverReason(rawSelection.fallbackPolicy) }),
    },
    capabilities,
    requiresAuth: source.requiresAuth !== false,
    ...(typeof source.operatorFunded === "boolean"
      ? { operatorFunded: source.operatorFunded }
      : {}),
    ...(typeof source.freePool === "boolean" ? { freePool: source.freePool } : {}),
    ...(text(source.settingsHref, 500) === undefined
      ? {}
      : { settingsHref: text(source.settingsHref, 500) }),
    ...(quota ? { quota } : {}),
    ...(parseFreeImageStatus(source.images) ?? {}),
  };
}

const FREE_IMAGE_DATA_USAGES = ["training", "no-training", "unconfirmed", "varies"] as const;

function parseFreeImageStatus(value: unknown): { images: StudioServerFreeImageStatus } | undefined {
  if (!isRecord(value)) return undefined;
  const width = count(value.width);
  const height = count(value.height);
  const userDailyLimit = count(value.userDailyLimit);
  if (!width || !height || userDailyLimit === undefined) return undefined;
  const dataTermsLabel = text(value.dataTermsLabel, 200);
  const dataUsage = FREE_IMAGE_DATA_USAGES.find((usage) => usage === value.dataUsage);
  const references = parseFreeImageReferenceStatus(value.references);
  return {
    images: {
      configured: value.configured === true,
      model: text(value.model, 200) ?? "",
      width,
      height,
      userDailyLimit,
      ...(dataUsage ? { dataUsage } : {}),
      ...(dataTermsLabel ? { dataTermsLabel } : {}),
      ...(references ? { references } : {}),
    },
  };
}

function parseFreeImageReferenceStatus(value: unknown): StudioServerFreeImageReferenceStatus | undefined {
  if (!isRecord(value)) return undefined;
  const maxReferences = count(value.maxReferences);
  const maxEdge = count(value.maxEdge);
  if (!maxReferences || !maxEdge) return undefined;
  return {
    configured: value.configured === true,
    model: text(value.model, 200) ?? "",
    maxReferences: Math.min(maxReferences, 4),
    maxEdge: Math.min(maxEdge, 1_024),
  };
}

export const OFFLINE_STUDIO_SERVER_AI_STATUS: StudioServerAiStatus = {
  configured: false, provider: "none", model: "", providers: [], capabilities: [],
  selection: { default: "auto", order: [], fallback: false }, requiresAuth: true, operatorFunded: false, freePool: false,
};

export async function getStudioServerAiStatus(signal?: AbortSignal): Promise<StudioServerAiStatus> {
  try {
    const status = parseStudioServerAiStatus(await fetchStudioAiStatusRaw(signal));
    publishStudioServerFreeImageStatus(status.images ?? null);
    return status;
  } catch (error) {
    publishStudioServerFreeImageStatus(null);
    throw error;
  }
}

export const getStudioServerAiStatusQuiet = (signal?: AbortSignal): Promise<StudioServerAiStatus> =>
  getStudioServerAiStatus(signal).catch(() => OFFLINE_STUDIO_SERVER_AI_STATUS);

// 서버 무료 이미지 상태 구독. 상태 응답은 편집기 호스트가 한 번 받아 두는데, 배경 패널·장면 이미지
// 화면처럼 호스트 props가 닿지 않는 곳도 "개인 키 없이 그릴 수 있는가"를 알아야 해서 마지막 응답의
// images 항목만 모듈 범위에 둔다. 아직 받지 못했으면 null(무료 이미지 없음으로 본다).
let latestFreeImageStatus: StudioServerFreeImageStatus | null = null;
const freeImageStatusListeners = new Set<() => void>();

function publishStudioServerFreeImageStatus(status: StudioServerFreeImageStatus | null): void {
  latestFreeImageStatus = status;
  for (const listener of freeImageStatusListeners) listener();
}

function subscribeStudioServerFreeImageStatus(listener: () => void): () => void {
  freeImageStatusListeners.add(listener);
  return () => {
    freeImageStatusListeners.delete(listener);
  };
}

/** 마지막으로 받은 서버 상태의 무료 이미지 항목. 상태를 아직 받지 못했으면 null. */
export function useStudioServerFreeImageStatus(): StudioServerFreeImageStatus | null {
  return useSyncExternalStore(
    subscribeStudioServerFreeImageStatus,
    () => latestFreeImageStatus,
    () => null,
  );
}

/**
 * 무료 이미지 생성 응답이 알려 준 오늘(UTC) 장수. 상태 응답에는 남은 장수가 없어 생성 응답·한도 오류에서 받아 둔다.
 * 하루 잠금은 사용자 장수가 0일 때뿐이다. 서버는 서비스 전체 한도와 제공자의 짧은 속도 제한을 같은 코드
 * (FREE_AI_IMAGE_POOL_EXHAUSTED)로 알려서, 그때는 coolingDownUntil까지 잠시만 쉬고 시각이 지나면 저절로 푼다.
 */
export type StudioServerFreeImageQuota = {
  readonly userRemaining?: number;
  readonly userDailyLimit?: number;
  readonly coolingDownUntil?: number;
  readonly utcDate: string;
};

export const STUDIO_SERVER_FREE_IMAGE_COOLDOWN_MS = 60_000;
let latestFreeImageQuota: StudioServerFreeImageQuota | null = null;
const freeImageQuotaListeners = new Set<() => void>();
const utcDateOf = (now: Date) => now.toISOString().slice(0, 10);

/** 오늘(UTC) 받은 장수. 날짜가 지났으면 null(UTC 자정에 장수가 다시 찬다). */
export function readStudioServerFreeImageQuota(now: Date = new Date()): StudioServerFreeImageQuota | null {
  return latestFreeImageQuota?.utcDate === utcDateOf(now) ? latestFreeImageQuota : null;
}

function publishStudioServerFreeImageQuota(next: Omit<StudioServerFreeImageQuota, "utcDate">): void {
  latestFreeImageQuota = { ...next, utcDate: utcDateOf(new Date()) };
  for (const listener of freeImageQuotaListeners) listener();
}

function coolDownStudioServerFreeImage(known: StudioServerFreeImageQuota | null): void {
  const until = Date.now() + STUDIO_SERVER_FREE_IMAGE_COOLDOWN_MS;
  publishStudioServerFreeImageQuota({ ...known, coolingDownUntil: until });
  globalThis.setTimeout(() => {
    const current = latestFreeImageQuota;
    if (current?.coolingDownUntil !== until) return;
    const { coolingDownUntil: _ended, ...rest } = current;
    latestFreeImageQuota = rest;
    for (const listener of freeImageQuotaListeners) listener();
  }, STUDIO_SERVER_FREE_IMAGE_COOLDOWN_MS);
}

function subscribeStudioServerFreeImageQuota(listener: () => void): () => void {
  freeImageQuotaListeners.add(listener);
  return () => {
    freeImageQuotaListeners.delete(listener);
  };
}

export function useStudioServerFreeImageQuota(): StudioServerFreeImageQuota | null {
  return useSyncExternalStore(subscribeStudioServerFreeImageQuota, readStudioServerFreeImageQuota, () => null);
}

const OPERATION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/u;
export function canonicalStudioServerAiOperationId(value: unknown): string | null {
  return typeof value === "string" && OPERATION_ID.test(value) ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function provider(value: unknown): StudioServerAiProvider | undefined {
  return value === "anthropic"
    || value === "gemini"
    || value === "qwen"
    || value === "groq"
    || value === "sambanova"
    || value === "zai"
    || value === "mistral"
    || value === "cloudflare"
    || value === "openrouter"
    || value === "siliconflow"
    || value === "deepseek"
    || value === "user"
    ? value
    : undefined;
}

function text(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized && normalized.length <= limit ? normalized : undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= 2_147_483_647
    ? value
    : undefined;
}

function failoverReason(value: unknown): StudioServerAiFailoverReason | undefined {
  return value === "free_quota_exhausted" || value === "billing_quota_exhausted" || value === "premium_unavailable"
    ? value
    : undefined;
}

export function parseStudioServerAiFailoverMetadata(
  value: unknown,
  actual: Pick<StudioServerAiCompletion, "provider" | "model">,
): StudioServerAiFailoverMetadata | undefined {
  if (!isRecord(value)) return undefined;
  const attemptedProvider = provider(value.attemptedProvider);
  const actualProvider = provider(value.actualProvider);
  const attemptedModel = text(value.attemptedModel, 200);
  const actualModel = text(value.actualModel, 200);
  const reason = failoverReason(value.reason);
  if (
    !attemptedProvider
    || !actualProvider
    || !attemptedModel
    || !actualModel
    || !reason
    || attemptedProvider === actualProvider
    || actualProvider !== actual.provider
    || actualModel !== actual.model
  ) {
    return undefined;
  }
  return { attemptedProvider, attemptedModel, actualProvider, actualModel, reason };
}

export function parseStudioServerAiCompletion(value: unknown): StudioServerAiCompletion | undefined {
  if (!isRecord(value)) return undefined;
  const content = text(value.content, 100_000);
  const actualProvider = provider(value.provider);
  const model = text(value.model, 200);
  if (!content || !actualProvider || !model) return undefined;
  const usageRecord = isRecord(value.usage) ? value.usage : {};
  const promptTokens = count(usageRecord.promptTokens);
  const completionTokens = count(usageRecord.completionTokens);
  const totalTokens = count(usageRecord.totalTokens);
  const usage = promptTokens === undefined
    && completionTokens === undefined
    && totalTokens === undefined
    ? undefined
    : {
        ...(promptTokens === undefined ? {} : { promptTokens }),
        ...(completionTokens === undefined ? {} : { completionTokens }),
        ...(totalTokens === undefined ? {} : { totalTokens }),
      };
  const failover = parseStudioServerAiFailoverMetadata(
    value.failover,
    { provider: actualProvider, model },
  );
  const requestId = text(value.requestId, 240);
  const billing = isStudioAiCreditBillingReceipt(value.billing)
    ? value.billing
    : undefined;
  return {
    content,
    provider: actualProvider,
    model,
    ...(requestId ? { requestId } : {}),
    ...(usage ? { usage } : {}),
    ...(failover ? { failover } : {}),
    ...(billing ? { billing } : {}),
  };
}

function httpErrorBilling(error: unknown): StudioAiCreditBillingReceipt | undefined {
  if (isAppApiError(error)) {
    return isStudioAiCreditBillingReceipt(error.billing) ? error.billing : undefined;
  }
  if (error instanceof HTTPError && isRecord(error.data)) {
    return isStudioAiCreditBillingReceipt(error.data.billing)
      ? error.data.billing
      : undefined;
  }
  return undefined;
}

function httpErrorCode(error: unknown): string | undefined {
  if (isAppApiError(error)) return error.code ?? undefined;
  if (!(error instanceof HTTPError) || !isRecord(error.data)) return undefined;
  return typeof error.data.code === "string" ? error.data.code : undefined;
}

const PERSONAL_FALLBACK_CODES = new Set([
  "FREE_AI_POOL_EXHAUSTED",
  "FREE_AI_POOL_UNAVAILABLE",
  // 서버 고성능 경로가 추론 전에 거절됐고 이어 갈 무료 경로도 없을 때. 아직 쓰지 않은 내 키가 있으면 그쪽으로 간다.
  "PREMIUM_AI_UNAVAILABLE",
  "USER_AI_CONNECTION_REQUIRED",
]);

function loginRequiredMessage(): string {
  return aiErrorText("studio.aiError.server.loginRequired", "로그인하면 자동 무료 AI를 바로 사용할 수 있어요. 현재 입력은 그대로 유지돼요. 로그인하지 않으려면 통합 AI 설정에서 개인 무료 API 키를 연결하세요.");
}

function exhaustedMessage(): string {
  return aiErrorText("studio.aiError.server.poolExhausted", "현재 사용할 수 있는 자동 무료 AI와 개인 무료 키의 한도가 모두 소진됐어요. 통합 AI 설정에서 다른 무료 경로를 연결하거나 한도가 갱신된 뒤 다시 시도해 주세요.");
}

interface PersonalTextAttempt {
  readonly allowProviderHandoff?: boolean;
  readonly result: StudioServerAiResult<StudioServerAiCompletion>;
  /** 모든 내 키가 인증에서 거절됐다. 추론 전 확정 거절이라 다음 경로로 넘겨도 중복 생성이 없다. */
  readonly authenticationRejected: boolean;
  /** 답이 출력 상한에 걸려 잘렸다(무료 키 안전 상한). 다음 경로가 있으면 그쪽에서 온전한 답을 받는다. */
  readonly truncated: boolean;
}

async function attemptPersonalText(
  input: { system: string; user: string },
  operationId: string,
  signal: AbortSignal | undefined,
  connections: readonly UserAiResolvedConnection[],
): Promise<PersonalTextAttempt> {
  const result = await completeWithUserTextKey(input.system, input.user, signal, { connections });
  if (!result.ok) {
    if (["not-configured", "quota-exhausted", "all-free-exhausted"].includes(result.code)) {
      return { result: { ok: false, code: "free_exhausted", error: exhaustedMessage() }, authenticationRejected: false, truncated: false };
    }
    return {
      result: { ok: false, code: "http_error", error: result.error },
      authenticationRejected: result.code === "authentication",
      // 답이 출력 상한에 걸려 비었다(추론 모델이 생각에 상한을 다 썼다). 쓸 내용이 없으니 다음 경로로 넘긴다.
      truncated: result.truncated === true,
    };
  }
  return {
    result: {
      ok: true,
      data: {
        content: result.content,
        provider: "user",
        model: result.model,
        requestId: `byok:${operationId}`.slice(0, 240),
      },
    },
    authenticationRejected: false,
    allowProviderHandoff: !isOpenRouterConnection(`https://${result.provider}`),
    truncated: result.truncated,
  };
}

export async function completeStudioServerText(
  input: {
    task: StudioServerAiTask;
    provider?: StudioServerAiProviderPreference;
    promptVersion: 1;
    system: string;
    user: string;
    operationId?: string;
  },
  signal?: AbortSignal,
): Promise<StudioServerAiResult<StudioServerAiCompletion>> {
  const operationId = canonicalStudioServerAiOperationId(input.operationId);
  if (!operationId) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.server.invalidOperationId", "AI 요청 식별자가 올바르지 않아요.") };
  }
  const { operationId: _operationId, ...requestInput } = input;
  const configuration = getUserAiSnapshot().configuration;
  const routing = userAiRoutingSettings(configuration);
  // 자동 경로에 쓸 수 있는 내 키 전체와, 그중 ToonStudio AI보다 먼저 쓰는 키(무료 키 + "유료 키 먼저"에 동의한 유료 키).
  const personalRoutes = userAiAutomaticExternalConnectionsForCapability("text");
  const personalFirstRoutes = userAiPersonalFirstConnectionsForCapability("text");
  const explicitServerProvider = input.provider && input.provider !== "auto";
  // 등록한 내 키가 있으면 내 키를 먼저 쓴다(자동·고정 모드). 내 키가 없거나 확정적으로 거절되면
  // ToonStudio AI(운영 고성능 → 무료 순)로 간다. "내가 정한 순서"에서는 사용자가 정한 앞뒤를 따른다.
  // "무료 경로가 끝나면 유료 키"에 동의한 유료 키는 ToonStudio AI 다음의 대체 경로로만 쓴다.
  const keyOrder = userAiTextKeyOrderOf(routing, personalFirstRoutes);
  const personalFirst = !explicitServerProvider && (keyOrder === "first" || keyOrder === "fixed");
  const attemptedRouteIds = new Set<string>();
  // 자동 모드에서 내 키가 인증에서 거절됐거나 출력 상한에 걸린 빈 답을 내 ToonStudio AI로 넘겼다면, 그쪽도 쓸 수 없을 때는
  // 사용자가 손쓸 수 있는 내 키 쪽 이유를 알린다(일반 소진 문구로 덮지 않는다).
  let personalRejection: StudioServerAiResult<StudioServerAiCompletion> | null = null;
  // 내 무료 키의 답이 출력 상한에 걸려 잘렸으면 ToonStudio AI에서 온전한 답을 받고, 그쪽이 안 되면 잘린 답이라도 돌려준다.
  let truncatedPersonal: StudioServerAiResult<StudioServerAiCompletion> | null = null;
  if (personalFirst) {
    for (const route of personalFirstRoutes) attemptedRouteIds.add(route.routeId);
    const attempt = await attemptPersonalText(input, operationId, signal, personalFirstRoutes);
    if (attempt.result.ok) {
      if (attempt.allowProviderHandoff === false || !attempt.truncated || routing.mode === "manual" || signal?.aborted) return attempt.result;
      truncatedPersonal = attempt.result;
    } else {
      // 자동·"내가 정한 순서" 모두, 한도 소진·모든 키의 인증 거절(추론 전 확정 거절)·출력 상한에 걸린 빈 답이면 다음 경로로 넘긴다.
      const handOff = attempt.result.code === "free_exhausted" || attempt.authenticationRejected || attempt.truncated;
      if (routing.mode === "manual" || !handOff) return attempt.result;
      if (attempt.authenticationRejected || attempt.truncated) personalRejection = attempt.result;
    }
  }
  // 서버 경로를 쓸 수 없을 때 아직 쓰지 않은 내 키(대체 경로로 둔 유료 키 포함)로 이어 간다.
  const completeWithRemainingPersonal = async () => {
    const remaining = personalRoutes.filter((route) => !attemptedRouteIds.has(route.routeId));
    if (remaining.length === 0) return null;
    for (const route of remaining) attemptedRouteIds.add(route.routeId);
    return (await attemptPersonalText(input, operationId, signal, remaining)).result;
  };
  const request = {
    ...requestInput,
    ...(!explicitServerProvider ? { providerOrder: routing.serverProviderOrder } : {}),
  };
  try {
    const raw = await api.post<unknown>("/studio-ai/chat", request, {
      signal,
      headers: { "Idempotency-Key": operationId },
      timeout: STUDIO_SERVER_AI_TIMEOUT_MS,
      totalTimeout: STUDIO_SERVER_AI_TIMEOUT_MS + 5_000,
    });
    const data = parseStudioServerAiCompletion(raw);
    if (data) return { ok: true, data };
    return truncatedPersonal
      ?? { ok: false, code: "parse_error", error: aiErrorText("studio.aiError.server.responseFormatUnconfirmed", "자동 무료 AI 응답 형식을 확인하지 못했어요.") };
  } catch (error) {
    if (truncatedPersonal) return truncatedPersonal;
    const code = httpErrorCode(error);
    if (code === "FREE_AI_LOGIN_REQUIRED") {
      const personalResult = await completeWithRemainingPersonal();
      if (personalResult && (personalResult.ok || personalResult.code !== "free_exhausted")) return personalResult;
      if (personalRejection) return personalRejection;
      return { ok: false, code: "login_required", error: loginRequiredMessage() };
    }
    if (code && PERSONAL_FALLBACK_CODES.has(code)) {
      const personalResult = await completeWithRemainingPersonal();
      if (personalResult && (personalResult.ok || personalResult.code !== "free_exhausted")) return personalResult;
      if (personalRejection) return personalRejection;
      // 고성능 경로가 잠시 쓸 수 없을 뿐이면(한도 소진이 아니다) "잠시 후 다시 시도·내 키 연결"을 안내한다.
      // 503은 공통 오류 문구("일부 온라인 기능…")로 바뀌므로 서버 문구 대신 같은 뜻의 사전 문구를 쓴다.
      if (code === "PREMIUM_AI_UNAVAILABLE") {
        return {
          ok: false,
          code: "http_error",
          error: aiErrorText("studio.aiError.server.premiumUnavailable", "ToonStudio 고성능 AI를 지금 쓸 수 없어요. 잠시 후 다시 시도하거나 통합 AI 설정에서 내 API 키를 연결하세요."),
        };
      }
      return { ok: false, code: "free_exhausted", error: exhaustedMessage() };
    }
    if (signal?.aborted) {
      return {
        ok: false,
        code: "network_error",
        error: aiErrorText("studio.aiError.server.requestCancelledNoRetry", "AI 요청이 취소됐어요. 같은 요청을 다른 공급자로 자동 재전송하지 않았어요."),
      };
    }
    const billing = httpErrorBilling(error);
    return {
      ok: false,
      code: code === "FREE_AI_POOL_EXHAUSTED" ? "free_exhausted" : "http_error",
      error: await getApiErrorMessage(error, aiErrorText("studio.aiError.server.requestFailed", "자동 무료 AI 요청에 실패했어요.")),
      ...(billing ? { billing } : {}),
    };
  }
}

export interface StudioServerFreeImage {
  dataUrl: string;
  width: number;
  height: number;
  provider: string;
  model: string;
  userRemaining?: number;
  userDailyLimit?: number;
}

/** 서버의 이미지 제한 시간(60초)보다 조금 길게 기다려, 이미 만든 이미지를 브라우저가 먼저 끊지 않게 한다. */
export const STUDIO_SERVER_FREE_IMAGE_TIMEOUT_MS = 75_000;
/** 서버가 받는 무료 이미지 설명 상한(POST /studio-ai/images의 strict 검증과 같다). */
export const STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH = 2_000;
const BASE64_PAYLOAD = /^[A-Za-z0-9+/]+={0,2}$/u;
const FREE_IMAGE_CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
let freeImageOperationSequence = 0;

function nextFreeImageOperationId(): string {
  freeImageOperationSequence += 1;
  const entropy = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${freeImageOperationSequence.toString(36)}`;
  return `free-image-${entropy}-${freeImageOperationSequence.toString(36)}`.slice(0, 128);
}

function parseStudioServerFreeImage(value: unknown): StudioServerFreeImage | null {
  if (!isRecord(value) || !isRecord(value.image)) return null;
  const base64 = typeof value.image.base64 === "string" ? value.image.base64 : "";
  if (!base64 || base64.length % 4 !== 0 || !BASE64_PAYLOAD.test(base64)) return null;
  const contentType = typeof value.image.contentType === "string" ? value.image.contentType : "";
  if (!FREE_IMAGE_CONTENT_TYPES.has(contentType)) return null;
  const width = count(value.image.width);
  const height = count(value.image.height);
  if (!width || !height) return null;
  const quota = isRecord(value.quota) ? value.quota : {};
  const userRemaining = count(quota.userRemaining);
  const userDailyLimit = count(quota.userDailyLimit);
  return {
    dataUrl: `data:${contentType};base64,${base64}`,
    width,
    height,
    provider: text(value.provider, 40) ?? "unknown",
    model: text(value.model, 200) ?? "unknown",
    ...(userRemaining === undefined ? {} : { userRemaining }),
    ...(userDailyLimit === undefined ? {} : { userDailyLimit }),
  };
}

/**
 * 키 없는 무료 이미지 생성. 서버가 무료 풀(Cloudflare FLUX.1-schnell, 참조가 있으면 FLUX.2 klein)로
 * 1024×1024 이미지 한 장을 만들고, 사용자·서비스 전체 일일 장수를 지킨다. 같은 요청을 자동으로 다시 보내지
 * 않는다(작업 식별자당 한 번).
 */
export async function generateStudioServerFreeImage(
  input: {
    prompt: string;
    seed?: number;
    operationId?: string;
    references?: readonly StudioServerFreeImageReference[];
  },
  signal?: AbortSignal,
): Promise<StudioServerAiResult<StudioServerFreeImage>> {
  const operationId = canonicalStudioServerAiOperationId(input.operationId ?? nextFreeImageOperationId());
  if (!operationId) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.server.invalidOperationId", "AI 요청 식별자가 올바르지 않아요.") };
  }
  try {
    const raw = await api.post<unknown>("/studio-ai/images", {
      promptVersion: 1,
      prompt: input.prompt.trim().slice(0, STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH),
      ...(input.seed === undefined ? {} : { seed: input.seed }),
      ...(input.references?.length ? { references: input.references.slice(0, 4) } : {}),
    }, {
      signal,
      headers: { "Idempotency-Key": operationId },
      timeout: STUDIO_SERVER_FREE_IMAGE_TIMEOUT_MS,
      totalTimeout: STUDIO_SERVER_FREE_IMAGE_TIMEOUT_MS + 5_000,
    });
    const image = parseStudioServerFreeImage(raw);
    if (image?.userRemaining !== undefined) {
      const { userRemaining, userDailyLimit } = image;
      publishStudioServerFreeImageQuota({ userRemaining, ...(userDailyLimit === undefined ? {} : { userDailyLimit }) });
    }
    if (image) return { ok: true, data: image };
    return { ok: false, code: "parse_error", error: aiErrorText("studio.aiError.server.freeImageResponseInvalid", "무료 이미지 AI 응답에서 그림을 찾지 못했어요.") };
  } catch (error) {
    if (signal?.aborted) {
      return {
        ok: false,
        code: "network_error",
        error: aiErrorText("studio.aiError.server.requestCancelledNoRetry", "AI 요청이 취소됐어요. 같은 요청을 다른 공급자로 자동 재전송하지 않았어요."),
      };
    }
    const code = httpErrorCode(error);
    if (code === "FREE_AI_LOGIN_REQUIRED") {
      return { ok: false, code: "login_required", error: aiErrorText("studio.aiError.server.freeImageLoginRequired", "로그인하면 무료 이미지 AI로 바로 그릴 수 있어요. 로그인하지 않으려면 통합 AI 설정에서 내 이미지 API 키를 연결하세요.") };
    }
    const knownQuota = readStudioServerFreeImageQuota();
    if (code === "FREE_AI_IMAGE_DAILY_LIMIT") {
      publishStudioServerFreeImageQuota({ ...knownQuota, userRemaining: 0 });
      return { ok: false, code: "free_exhausted", error: aiErrorText("studio.aiError.server.freeImageDailyLimit", "오늘 만들 수 있는 무료 이미지를 모두 만들었어요. UTC 자정 이후 다시 시도하거나 통합 AI 설정에서 내 이미지 API 키를 연결하세요.") };
    }
    if (code === "FREE_AI_IMAGE_POOL_EXHAUSTED") {
      coolDownStudioServerFreeImage(knownQuota);
      return { ok: false, code: "free_exhausted", error: aiErrorText("studio.aiError.server.freeImagePoolExhausted", "무료 이미지 AI에 요청이 몰렸거나 오늘 서비스 전체 한도를 다 썼어요. 잠시 뒤 다시 시도해 보세요. 계속 막히면 UTC 자정 이후에 쓰거나 통합 AI 설정에서 내 이미지 API 키를 연결하세요.") };
    }
    if (code === "FREE_AI_IMAGE_UNAVAILABLE") {
      return { ok: false, code: "http_error", error: aiErrorText("studio.aiError.server.freeImageUnavailable", "무료 이미지 AI를 지금 쓸 수 없어요. 통합 AI 설정에서 내 이미지 API 키를 연결하면 바로 그릴 수 있어요.") };
    }
    if (code === "FREE_AI_IMAGE_REFERENCE_INVALID") {
      return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.server.freeImageReferenceInvalid", "참조 이미지를 무료 이미지 AI로 보낼 수 없어요. 참조 팩의 이미지를 PNG나 JPEG로 다시 넣어 주세요.") };
    }
    if (code === "FREE_AI_IMAGE_REJECTED") {
      return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.server.freeImageRejected", "이미지 AI가 이 설명으로는 그리지 않았어요. 표현을 바꿔 다시 시도해 주세요.") };
    }
    return {
      ok: false,
      code: "http_error",
      error: await getApiErrorMessage(error, aiErrorText("studio.aiError.server.freeImageFailed", "무료 이미지 AI 요청을 마치지 못했어요. 같은 요청을 자동으로 다시 보내지 않았으니 잠시 후 다시 시도해 주세요.")),
    };
  }
}

let automaticAssistantOperationSequence = 0;

function nextAutomaticAssistantOperationId(): string {
  automaticAssistantOperationSequence += 1;
  const entropy = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${automaticAssistantOperationSequence.toString(36)}`;
  return `assistant-${entropy}-${automaticAssistantOperationSequence.toString(36)}`.slice(0, 128);
}

/**
 * Site-wide text helper used outside the editor's tracked operation timeline.
 * It still follows the same shared-free -> personal-free -> unavailable chain.
 */
export function completeAutomaticFreeText(
  system: string,
  user: string,
  signal?: AbortSignal,
): Promise<StudioServerAiResult<StudioServerAiCompletion>> {
  return completeStudioServerText({
    task: "assistant",
    promptVersion: 1,
    system,
    user,
    operationId: nextAutomaticAssistantOperationId(),
  }, signal);
}
