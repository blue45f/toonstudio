import type { OpenRouterPrivacySettings } from "@toonstudio/contracts/studio-ai-transmission-policy";

import { normalizeOpenRouterPrivacySettings } from "./ai-data-transfer-policy";
import { isPrivateOrLocalAiHostname } from "./ai-host-policy";
import {
  inferLegacyUserAiCostPolicy,
  USER_AI_COST_POLICIES,
  type UserAiCostPolicy,
} from "./free-ai-policy";

export { isPrivateOrLocalAiHostname } from "./ai-host-policy";
export type { UserAiCostPolicy } from "./free-ai-policy";

/** Cloud AI capabilities share one vault and one deterministic routing policy. */
export type UserAiCapability = "text" | "image" | "inference" | "three-d";
export type UserAiRoutingMode = "automatic" | "priority" | "manual";
export type UserAiServerProviderId =
  | "gemini"
  | "qwen"
  | "groq"
  | "sambanova"
  | "zai"
  | "mistral"
  | "cloudflare"
  | "openrouter"
  | "siliconflow";

export const USER_AI_SERVER_PROVIDER_IDS: readonly UserAiServerProviderId[] = Object.freeze([
  "gemini",
  "qwen",
  "groq",
  "sambanova",
  "zai",
  "mistral",
  "cloudflare",
  "openrouter",
  "siliconflow",
]);

export interface UserAiApiKeyProfile {
  id: string;
  label: string;
  apiKey: string;
  enabled: boolean;
  priority: number;
  /** 이 키 계정에서 외부 유료 기능과 추가 청구를 차단했는지 사용자 확인. */
  openRouterFreeBillingConfirmed?: boolean;
  /** 이 키에 대해서만 확인한 OpenRouter 데이터 처리 조건. 새 키에 상속하지 않는다. */
  openRouterPrivacy?: OpenRouterPrivacySettings;
}

export interface UserAiModelProfile {
  id: string;
  label: string;
  model: string;
  capability: UserAiCapability;
  enabled: boolean;
  priority: number;
}

export interface UserAiRouteAssignment {
  connectionId: string;
  apiKeyId: string | null;
  modelId: string | null;
}

export interface UserAiRoutingSettings {
  mode: UserAiRoutingMode;
  /** 내 유료 키를 자동 경로에서 써도 된다. 기본은 무료 경로(내 무료 키·ToonStudio AI)가 끝난 뒤에만 쓴다. */
  allowPaidFallback: boolean;
  /**
   * 내 유료 키를 무료 경로보다 먼저 쓴다(내 키 먼저). 사용자가 유료 키를 등록하며 "먼저 쓴다"에 동의했거나 설정에서
   * 골랐을 때만 켜진다. allowPaidFallback이 꺼져 있으면 의미가 없다. 예전의 "무료 소진 뒤 유료 키" 동의는 이 값이 없는 채로 남는다.
   * 저장된 예전 설정에는 없으므로 선택 항목이고, 정규화한 설정에는 늘 들어 있다.
   */
  preferPaidKeys?: boolean;
  managedPoolPriority: number;
  serverProviderOrder: UserAiServerProviderId[];
  /**
   * 유료 키 자동 사용 동의를 연결마다(`UserAiConnection.paidAutoUse`) 기록하는 형식인지. 예전 형식(이 값 없음)은 동의가
   * 전역 값 하나뿐이어서, 정규화 때 한 번만 그때 있던 유료 연결 모두에 동의를 옮긴다.
   */
  paidAutoUsePerKey?: boolean;
}

export interface UserAiConnection {
  id: string;
  label: string;
  baseUrl: string;
  /** Compatibility projection of the highest-priority enabled key. */
  apiKey: string;
  /** 현재 선택된 키 프로필의 무료 OpenRouter 계정 확인 상태. */
  openRouterFreeBillingConfirmed?: boolean;
  /** 실제 선택한 키의 확인 상태를 투영한다. 비용 확인과 별도다. */
  openRouterPrivacy?: OpenRouterPrivacySettings;
  /** Compatibility projection of the highest-priority enabled text model. */
  textModel: string;
  /** Compatibility projection of the highest-priority enabled image model. */
  imageModel: string;
  imageGenerationPath: string;
  imageEditPath: string;
  chatCompletionsPath: string;
  costPolicy: UserAiCostPolicy;
  enabled?: boolean;
  priority?: number;
  apiKeys?: UserAiApiKeyProfile[];
  models?: UserAiModelProfile[];
  /**
   * 사용자 결제(`user-funded-byok`) 연결을 자동 경로에서 써도 된다는 이 연결에 대한 동의. 키를 등록하며 비용 청구를
   * 확인했거나 설정에서 유료 키 자동 사용을 골랐을 때만 켜진다. 전역 `allowPaidFallback`이 켜져 있어도 이 값이 없는
   * 유료 연결(예: AI 보조 카드에서 대화상자용으로 연결한 키)은 자동 경로에 들어가지 않는다.
   */
  paidAutoUse?: boolean;
}

export interface UserAiResolvedConnection extends UserAiConnection {
  apiKeyProfileId: string;
  modelProfileId: string;
  routeId: string;
}

export interface UserAiConfiguration {
  version: 1;
  connections: UserAiConnection[];
  assignments: Record<UserAiCapability, string | null>;
  routeAssignments?: Record<UserAiCapability, UserAiRouteAssignment | null>;
  routing?: UserAiRoutingSettings;
}

export const USER_AI_SETTINGS_HREF = "/settings/ai";
export const USER_AI_VAULT_KEY = "toonstudio:user-ai:encrypted:v1";
export const USER_AI_LOCK_KEY = "toonstudio:user-ai:lock:v1";
export const USER_AI_CAPABILITIES: readonly UserAiCapability[] = ["text", "image", "inference", "three-d"];

export const DEFAULT_USER_AI_ROUTING: UserAiRoutingSettings = Object.freeze({
  mode: "automatic",
  allowPaidFallback: false,
  preferPaidKeys: false,
  managedPoolPriority: 50,
  serverProviderOrder: [...USER_AI_SERVER_PROVIDER_IDS],
  paidAutoUsePerKey: true,
});

const EMPTY_ASSIGNMENTS: Record<UserAiCapability, null> = {
  text: null,
  image: null,
  inference: null,
  "three-d": null,
};

export const EMPTY_AI_CONFIGURATION: UserAiConfiguration = {
  version: 1,
  connections: [],
  assignments: { ...EMPTY_ASSIGNMENTS },
  routeAssignments: { ...EMPTY_ASSIGNMENTS },
  routing: { ...DEFAULT_USER_AI_ROUTING, serverProviderOrder: [...USER_AI_SERVER_PROVIDER_IDS] },
};

export const EMPTY_AI_CONNECTION: UserAiConnection = {
  id: "",
  label: "새 클라우드 AI 연결",
  baseUrl: "https://openrouter.ai/api/v1",
  apiKey: "",
  textModel: "openrouter/free",
  imageModel: "",
  imageGenerationPath: "/images/generations",
  imageEditPath: "/images/edits",
  chatCompletionsPath: "/chat/completions",
  costPolicy: "openrouter-free",
  enabled: true,
  priority: 100,
  apiKeys: [{ id: "key-1", label: "기본 키", apiKey: "", enabled: true, priority: 100 }],
  models: [{
    id: "text-1",
    label: "OpenRouter 무료 자동",
    model: "openrouter/free",
    capability: "text",
    enabled: true,
    priority: 100,
  }],
};

export function validateUserAiBaseUrl(value: string): string {
  const url = new URL(value.trim());
  if (
    url.protocol !== "https:"
    || url.username
    || url.password
    || url.search
    || url.hash
    || isPrivateOrLocalAiHostname(url.hostname)
    || /(?:^|\.)toonstudio\.cloud$/u.test(url.hostname)
    || (typeof location !== "undefined" && url.origin === location.origin)
  ) {
    throw new Error("공개 HTTPS 클라우드 AI 주소를 입력하세요. localhost, 사설망, 사이트 자체 주소는 사용할 수 없어요.");
  }
  return url.href.replace(/\/+$/u, "");
}

export function validateUserAiPath(path: string): string {
  if (
    !/^\/[A-Za-z0-9_./-]+$/u.test(path)
    || path.includes("//")
    || path.split("/").some((part) => part === "." || part === "..")
    || path.length > 160
  ) {
    throw new Error("API 경로는 /로 시작하는 상대 경로여야 해요.");
  }
  return path;
}

function integerPriority(value: unknown, fallback = 100): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= 999
    ? value
    : fallback;
}

function cleanId(value: unknown, message: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,80}$/u.test(value)) {
    throw new Error(message);
  }
  return value;
}

function cleanText(value: unknown, maximum: number, message: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maximum) {
    throw new Error(message);
  }
  return value.trim();
}

function cleanSecret(value: unknown): string {
  if (typeof value !== "string" || value.length > 4096) {
    throw new Error("AI API 키 형식을 확인하세요.");
  }
  const secret = value.trim();
  const hasControl = Array.from(secret).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
  if (!secret || hasControl) throw new Error("각 클라우드 연결에는 유효한 API 키가 필요해요.");
  return secret;
}

function normalizedCostPolicy(
  source: Record<string, unknown>,
  connection: Pick<UserAiConnection, "baseUrl" | "textModel" | "imageModel">,
): UserAiCostPolicy {
  const value = source.costPolicy;
  if (typeof value === "string" && USER_AI_COST_POLICIES.includes(value as UserAiCostPolicy)) {
    return value as UserAiCostPolicy;
  }
  return inferLegacyUserAiCostPolicy(connection);
}

function normalizeApiKeys(source: Record<string, unknown>): UserAiApiKeyProfile[] {
  const raw = Array.isArray(source.apiKeys)
    ? source.apiKeys
    : typeof source.apiKey === "string" && source.apiKey.trim()
      ? [{ id: "key-1", label: "기본 키", apiKey: source.apiKey, enabled: true, priority: 100, openRouterFreeBillingConfirmed: source.openRouterFreeBillingConfirmed, openRouterPrivacy: source.openRouterPrivacy }]
      : [];
  if (raw.length === 0 || raw.length > 12) {
    throw new Error("클라우드 연결마다 1~12개의 API 키를 등록하세요.");
  }
  const result = raw.map((item, index): UserAiApiKeyProfile => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("API 키 프로필 형식을 확인하세요.");
    }
    const value = item as Record<string, unknown>;
    const openRouterPrivacy = normalizeOpenRouterPrivacySettings(value.openRouterPrivacy);
    return {
      id: cleanId(value.id ?? `key-${index + 1}`, "API 키 프로필 ID를 확인하세요."),
      label: cleanText(value.label ?? `키 ${index + 1}`, 120, "API 키 프로필 이름을 확인하세요."),
      apiKey: cleanSecret(value.apiKey),
      ...(value.openRouterFreeBillingConfirmed === true ? { openRouterFreeBillingConfirmed: true } : {}),
      ...(openRouterPrivacy ? { openRouterPrivacy } : {}),
      enabled: value.enabled !== false,
      priority: integerPriority(value.priority, (index + 1) * 100),
    };
  });
  if (new Set(result.map((item) => item.id)).size !== result.length) {
    throw new Error("중복된 API 키 프로필 ID가 있어요.");
  }
  if (!result.some((item) => item.enabled)) throw new Error("활성 API 키가 하나 이상 필요해요.");
  return result;
}

function normalizeModels(source: Record<string, unknown>): UserAiModelProfile[] {
  const legacy: UserAiModelProfile[] = [];
  if (typeof source.textModel === "string" && source.textModel.trim()) {
    legacy.push({ id: "text-1", label: source.textModel.trim(), model: source.textModel.trim(), capability: "text", enabled: true, priority: 100 });
  }
  if (typeof source.imageModel === "string" && source.imageModel.trim()) {
    legacy.push({ id: "image-1", label: source.imageModel.trim(), model: source.imageModel.trim(), capability: "image", enabled: true, priority: 100 });
  }
  const raw = Array.isArray(source.models) ? source.models : legacy;
  if (raw.length === 0 || raw.length > 32) {
    throw new Error("클라우드 연결마다 1~32개의 모델을 등록하세요.");
  }
  const result = raw.map((item, index): UserAiModelProfile => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("AI 모델 프로필 형식을 확인하세요.");
    }
    const value = item as Record<string, unknown>;
    const capability = value.capability;
    if (!USER_AI_CAPABILITIES.includes(capability as UserAiCapability)) {
      throw new Error("AI 모델의 기능 유형을 확인하세요.");
    }
    const model = cleanText(value.model, 300, "AI 모델 ID를 확인하세요.");
    return {
      id: cleanId(value.id ?? `model-${index + 1}`, "AI 모델 프로필 ID를 확인하세요."),
      label: cleanText(value.label ?? model, 120, "AI 모델 프로필 이름을 확인하세요."),
      model,
      capability: capability as UserAiCapability,
      enabled: value.enabled !== false,
      priority: integerPriority(value.priority, (index + 1) * 100),
    };
  });
  if (new Set(result.map((item) => item.id)).size !== result.length) {
    throw new Error("중복된 AI 모델 프로필 ID가 있어요.");
  }
  if (!result.some((item) => item.enabled)) throw new Error("활성 AI 모델이 하나 이상 필요해요.");
  return result;
}

function sortByPriority<T extends { priority: number; id: string }>(values: readonly T[]): T[] {
  return [...values].sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id));
}

export function userAiConnectionApiKeys(connection: UserAiConnection): UserAiApiKeyProfile[] {
  if (connection.apiKeys?.length) return sortByPriority(connection.apiKeys.filter((item) => item.enabled));
  return connection.apiKey.trim()
    ? [{ id: "key-1", label: "기본 키", apiKey: connection.apiKey, enabled: true, priority: 100, openRouterFreeBillingConfirmed: connection.openRouterFreeBillingConfirmed === true, openRouterPrivacy: connection.openRouterPrivacy }]
    : [];
}

export function userAiConnectionModels(
  connection: UserAiConnection,
  capability?: UserAiCapability,
): UserAiModelProfile[] {
  const profiles = connection.models?.length
    ? connection.models
    : [
        ...(connection.textModel.trim() ? [{ id: "text-1", label: connection.textModel, model: connection.textModel, capability: "text" as const, enabled: true, priority: 100 }] : []),
        ...(connection.imageModel.trim() ? [{ id: "image-1", label: connection.imageModel, model: connection.imageModel, capability: "image" as const, enabled: true, priority: 100 }] : []),
      ];
  return sortByPriority(profiles.filter((item) => item.enabled && (!capability || item.capability === capability)));
}

/** 요청 경로는 연결마다 앞의 64개(`limit`)만 쓴다. 사용 기록 정리처럼 모든 경로를 봐야 하는 곳만 `limit`을 늘린다. */
export function resolvedUserAiRoutes(
  connection: UserAiConnection,
  capability: UserAiCapability,
  limit = 64,
): UserAiResolvedConnection[] {
  if (connection.enabled === false) return [];
  const keys = userAiConnectionApiKeys(connection);
  const models = userAiConnectionModels(connection, capability);
  const routes: UserAiResolvedConnection[] = [];
  for (const model of models) {
    for (const key of keys) {
      routes.push({
        ...connection,
        apiKey: key.apiKey,
        openRouterFreeBillingConfirmed: key.openRouterFreeBillingConfirmed === true,
        openRouterPrivacy: key.openRouterPrivacy,
        textModel: capability === "text" ? model.model : connection.textModel,
        imageModel: capability === "image" ? model.model : connection.imageModel,
        apiKeyProfileId: key.id,
        modelProfileId: model.id,
        routeId: `${connection.id}:${model.id}:${key.id}`,
      });
      if (routes.length >= limit) return routes;
    }
  }
  return routes;
}

function normalizeRouting(value: unknown): UserAiRoutingSettings {
  const source = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const mode = source.mode === "priority" || source.mode === "manual" ? source.mode : "automatic";
  const requestedOrder = Array.isArray(source.serverProviderOrder)
    ? source.serverProviderOrder.filter((item): item is UserAiServerProviderId =>
        typeof item === "string" && USER_AI_SERVER_PROVIDER_IDS.includes(item as UserAiServerProviderId))
    : [];
  const allowPaidFallback = source.allowPaidFallback === true;
  return {
    mode,
    allowPaidFallback,
    preferPaidKeys: allowPaidFallback && source.preferPaidKeys === true,
    managedPoolPriority: integerPriority(source.managedPoolPriority, 50),
    serverProviderOrder: [...new Set([...requestedOrder, ...USER_AI_SERVER_PROVIDER_IDS])],
    paidAutoUsePerKey: source.paidAutoUsePerKey === true,
  };
}

export function userAiRoutingSettings(configuration: UserAiConfiguration): UserAiRoutingSettings {
  return normalizeRouting(configuration.routing);
}

/**
 * 설정에서 유료 키 자동 사용 방식을 고른 결과. 켜면 지금 등록한 유료 연결 모두에 자동 사용 동의를 남기고, 끄면 모두 지운다.
 * (키를 등록하며 한 동의는 그 연결에만 남으므로, 나중에 더한 유료 키는 여기서 다시 고르거나 키마다 동의해야 자동 경로에 든다.)
 */
export function withPaidAutoUseChoice(
  configuration: UserAiConfiguration,
  choice: { readonly allowPaidFallback: boolean; readonly preferPaidKeys: boolean },
): UserAiConfiguration {
  return {
    ...configuration,
    connections: configuration.connections.map((item) => (item.costPolicy === "user-funded-byok"
      ? { ...item, paidAutoUse: choice.allowPaidFallback }
      : item)),
    routing: {
      ...userAiRoutingSettings(configuration),
      allowPaidFallback: choice.allowPaidFallback,
      preferPaidKeys: choice.allowPaidFallback && choice.preferPaidKeys,
    },
  };
}

function normalizeRouteAssignments(
  value: unknown,
  connections: readonly UserAiConnection[],
  assignments: Record<UserAiCapability, string | null>,
): Record<UserAiCapability, UserAiRouteAssignment | null> {
  const source = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const result = { ...EMPTY_ASSIGNMENTS } as Record<UserAiCapability, UserAiRouteAssignment | null>;
  for (const capability of USER_AI_CAPABILITIES) {
    const raw = source[capability];
    const legacyConnectionId = assignments[capability];
    const candidate = raw && typeof raw === "object" && !Array.isArray(raw)
      ? raw as Record<string, unknown>
      : legacyConnectionId
        ? { connectionId: legacyConnectionId, apiKeyId: null, modelId: null }
        : null;
    if (!candidate) continue;
    const connectionId = typeof candidate.connectionId === "string" ? candidate.connectionId : "";
    const connection = connections.find((item) => item.id === connectionId);
    if (!connection) throw new Error("AI 기능의 연결 대상을 확인하세요.");
    const keys = userAiConnectionApiKeys(connection);
    const models = userAiConnectionModels(connection, capability);
    const apiKeyId = typeof candidate.apiKeyId === "string" ? candidate.apiKeyId : null;
    const modelId = typeof candidate.modelId === "string" ? candidate.modelId : null;
    if (apiKeyId && !keys.some((item) => item.id === apiKeyId)) throw new Error("AI 기능의 API 키 대상을 확인하세요.");
    if (modelId && !models.some((item) => item.id === modelId)) throw new Error("AI 기능의 모델 대상을 확인하세요.");
    result[capability] = { connectionId, apiKeyId, modelId };
  }
  return result;
}

export function normalizeUserAiConfiguration(value: unknown): UserAiConfiguration {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("AI 설정 형식이 올바르지 않아요.");
  }
  const raw = value as Record<string, unknown>;
  if (
    raw.version !== 1
    || !Array.isArray(raw.connections)
    || raw.connections.length > 24
    || !raw.assignments
    || typeof raw.assignments !== "object"
  ) {
    throw new Error("AI 설정 버전을 확인하세요.");
  }
  const connections = raw.connections.map((item): UserAiConnection => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("잘못된 AI 연결이에요.");
    const source = item as Record<string, unknown>;
    const id = cleanId(source.id, "AI 연결 ID를 확인하세요.");
    const label = cleanText(source.label, 300, "AI 연결 이름을 확인하세요.");
    const baseUrl = validateUserAiBaseUrl(cleanText(source.baseUrl, 300, "AI 제공자 주소를 확인하세요."));
    const apiKeys = normalizeApiKeys(source);
    const models = normalizeModels(source);
    const firstKey = sortByPriority(apiKeys.filter((entry) => entry.enabled))[0];
    const firstText = sortByPriority(models.filter((entry) => entry.enabled && entry.capability === "text"))[0];
    const firstImage = sortByPriority(models.filter((entry) => entry.enabled && entry.capability === "image"))[0];
    const compatibility = {
      baseUrl,
      textModel: firstText?.model ?? "",
      imageModel: firstImage?.model ?? "",
    };
    return {
      id,
      label,
      baseUrl,
      apiKey: firstKey?.apiKey ?? "",
      ...(firstKey?.openRouterFreeBillingConfirmed ? { openRouterFreeBillingConfirmed: true } : {}),
      ...(firstKey?.openRouterPrivacy ? { openRouterPrivacy: firstKey.openRouterPrivacy } : {}),
      textModel: compatibility.textModel,
      imageModel: compatibility.imageModel,
      imageGenerationPath: validateUserAiPath(cleanText(source.imageGenerationPath, 160, "이미지 생성 경로를 확인하세요.")),
      imageEditPath: validateUserAiPath(cleanText(source.imageEditPath, 160, "이미지 편집 경로를 확인하세요.")),
      chatCompletionsPath: validateUserAiPath(cleanText(source.chatCompletionsPath, 160, "텍스트 요청 경로를 확인하세요.")),
      costPolicy: normalizedCostPolicy(source, compatibility),
      enabled: source.enabled !== false,
      priority: integerPriority(source.priority, 100),
      apiKeys,
      models,
      ...(source.paidAutoUse === true ? { paidAutoUse: true } : {}),
    };
  });
  if (new Set(connections.map((item) => item.id)).size !== connections.length) {
    throw new Error("중복된 AI 연결 ID가 있어요.");
  }
  const sourceAssignments = raw.assignments as Record<string, unknown>;
  const assignments = { ...EMPTY_ASSIGNMENTS } as Record<UserAiCapability, string | null>;
  for (const capability of USER_AI_CAPABILITIES) {
    const id = sourceAssignments[capability] ?? null;
    if (id !== null && (typeof id !== "string" || !connections.some((item) => item.id === id))) {
      throw new Error("AI 기능의 연결 대상을 확인하세요.");
    }
    assignments[capability] = id as string | null;
  }
  const routing = normalizeRouting(raw.routing);
  // 예전 형식은 유료 키 자동 사용 동의가 전역 값 하나뿐이었다. 켜져 있었다면 그때 있던 유료 연결 모두에 동의를 옮긴다.
  // 형식 표시(paidAutoUsePerKey)를 함께 남기므로 한 번만 옮긴다. 이후에 더한 유료 연결은 따로 동의해야 자동 경로에 든다.
  const migratedConnections = routing.paidAutoUsePerKey || !routing.allowPaidFallback
    ? connections
    : connections.map((item) => (item.costPolicy === "user-funded-byok" ? { ...item, paidAutoUse: true } : item));
  return {
    version: 1,
    connections: migratedConnections,
    assignments,
    routeAssignments: normalizeRouteAssignments(raw.routeAssignments, connections, assignments),
    routing: { ...routing, paidAutoUsePerKey: true },
  };
}
