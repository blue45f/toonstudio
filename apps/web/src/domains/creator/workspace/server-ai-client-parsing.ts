/**
 * 서버 AI 상태 응답 파싱 도우미.
 * 클라이언트 본체가 커져 책임을 나눴다. 판정 규칙은 옮기기 전과 같다.
 */
import type {
  StudioServerAiFailoverReason,
  StudioServerAiProvider,
  StudioServerAiStatus,
  StudioServerFreeImageReferenceStatus,
  StudioServerFreeImageStatus,
} from "./server-ai-client";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function provider(value: unknown): StudioServerAiProvider | undefined {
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

export function text(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized && normalized.length <= limit ? normalized : undefined;
}

export function count(value: unknown): number | undefined {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= 2_147_483_647
    ? value
    : undefined;
}

export function failoverReason(value: unknown): StudioServerAiFailoverReason | undefined {
  return value === "free_quota_exhausted" || value === "billing_quota_exhausted" || value === "premium_unavailable"
    ? value
    : undefined;
}

export function parseStudioServerAiStatus(value: unknown): StudioServerAiStatus {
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
