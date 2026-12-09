import { useSyncExternalStore } from "react";

import { decryptUserAiVault, encryptUserAiVault } from "./user-ai-crypto";
import { freeAiConnectionPolicyIssue } from "./free-ai-policy";
import { forgetFreeAiRuntimeRoutes } from "./free-ai-runtime-budget";
import { revokeChangedOpenRouterPrivacy, type UserAiConfigurationUpdateOptions } from "./user-ai-privacy-settings";
import {
  EMPTY_AI_CONFIGURATION,
  EMPTY_AI_CONNECTION,
  normalizeUserAiConfiguration,
  resolvedUserAiRoutes,
  userAiConnectionApiKeys,
  userAiConnectionModels,
  userAiRoutingSettings,
  USER_AI_LOCK_KEY,
  USER_AI_VAULT_KEY,
  type UserAiCapability,
  type UserAiConfiguration,
  type UserAiConnection,
  type UserAiResolvedConnection,
  type UserAiRoutingSettings,
} from "./user-ai-types";

interface AiSnapshot {
  configuration: UserAiConfiguration;
  revision: number;
  persisted: boolean;
  notice: string;
}

let snapshot: AiSnapshot = {
  configuration: structuredClone(EMPTY_AI_CONFIGURATION),
  revision: 0,
  persisted: false,
  notice: "클라우드 API 키는 현재 브라우저 문서의 메모리에만 보관돼요.",
};
const listeners = new Set<() => void>();
const activeRequests = new Set<AbortController>();

function publish(
  configuration: UserAiConfiguration,
  notice: string,
  persisted = snapshot.persisted,
) {
  for (const controller of activeRequests) controller.abort();
  activeRequests.clear();
  snapshot = {
    configuration,
    revision: snapshot.revision + 1,
    notice,
    persisted,
  };
  for (const listener of listeners) listener();
}

function storage(): Storage {
  return globalThis.localStorage;
}

export const getUserAiSnapshot = () => snapshot;

export function subscribeUserAi(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUserAi() {
  return useSyncExternalStore(
    subscribeUserAi,
    getUserAiSnapshot,
    getUserAiSnapshot,
  );
}

/**
 * 설정의 모든 텍스트 경로(끈 키·모델·연결 포함). 켜고 끄기만 한 경로는 같은 키라서 사라진 것으로 세지 않는다.
 * 안전 한도 기록은 텍스트 경로만 쓴다. 이미지·추론·3D 경로는 연결의 텍스트 모델 이름을 물려받아 같은 기록 칸을
 * 가리키므로, 함께 세면 쓰지 않던 이미지 모델 하나를 지워도 텍스트 키의 기록(결제 잠금·하루 횟수)이 지워진다.
 * 요청용 64개 제한 없이 모두 센다. 제한에 걸리면 64번째 뒤 경로의 키를 지워도 사라진 것으로 세지 않고(잠금이 남는다),
 * 앞 순위에 모델을 더하면 그대로 둔 키의 경로가 밀려나 사라진 것으로 센다(잠금이 지워진다). 연결당 최대 32×12개다.
 */
function everyRoute(configuration: UserAiConfiguration): Map<string, UserAiResolvedConnection> {
  const routes = new Map<string, UserAiResolvedConnection>();
  for (const connection of configuration.connections) {
    const switchedOn: UserAiConnection = {
      ...connection,
      enabled: true,
      apiKeys: connection.apiKeys?.map((item) => ({ ...item, enabled: true })),
      models: connection.models?.map((item) => ({ ...item, enabled: true })),
    };
    for (const route of resolvedUserAiRoutes(switchedOn, "text", Number.POSITIVE_INFINITY)) {
      routes.set(`${route.baseUrl}\n${route.routeId}\n${route.apiKey}`, route);
    }
  }
  return routes;
}

/**
 * 앞 설정에는 있었지만 새 설정에서 사라진 경로(지운 키, 주소·키 값이 바뀐 경로)의 사용 기록을 지운다. 새로 생긴 경로의
 * 기록은 지우지 않는다: 새로 고침·잠금 뒤 같은 키를 다시 붙여 넣으면 하루 안전 한도가 이어져야 한다(기록은 키마다 따로
 * 쌓이므로 다른 키는 새 기록으로 시작한다). 그 기록을 실제로 쓰는 경로(켜져 있고 정책 검사를 통과한 텍스트 경로)가 같은
 * 키로 남아 있으면 기록 모듈이 그 기록을 남긴다. 꺼 둔 연결이나 "재확인 필요" 연결이 같은 키를 들고 있다고 남기면,
 * 결제 잠금 안내의 "삭제 후 다시 등록"이 듣지 않는다.
 */
function forgetRemovedRoutes(previous: UserAiConfiguration, next: UserAiConfiguration): void {
  const after = everyRoute(next);
  const removed = [...everyRoute(previous)].filter(([signature]) => !after.has(signature)).map(([, route]) => route);
  const live = next.connections
    .flatMap((connection) => resolvedUserAiRoutes(connection, "text"))
    .filter((route) => freeAiConnectionPolicyIssue(route, "text") === null);
  forgetFreeAiRuntimeRoutes(removed, live);
}

export function setUserAiConfiguration(configuration: UserAiConfiguration, options: UserAiConfigurationUpdateOptions = {}) {
  const next = revokeChangedOpenRouterPrivacy(snapshot.configuration, normalizeUserAiConfiguration(configuration), options);
  // 지운 키·바꾼 키의 경로 기록을 지운다(결제 잠금은 "삭제 후 다시 등록"으로 풀린다).
  forgetRemovedRoutes(snapshot.configuration, next);
  publish(
    next,
    "클라우드 AI 라우팅을 메모리에 적용했어요. 암호화 저장 전에는 디스크에 키를 기록하지 않아요.",
    false,
  );
}

function connectionQualityRank(connection: UserAiConnection): number {
  let host: string;
  try {
    host = new URL(connection.baseUrl).hostname.toLowerCase();
  } catch {
    return 10_000;
  }
  if (host === "generativelanguage.googleapis.com") return 10;
  if (host === "models.github.ai") return 15;
  if (host.endsWith(".cn-beijing.maas.aliyuncs.com")) return 20;
  if (host === "api.groq.com") return 30;
  if (host === "api.cerebras.ai") return 35;
  if (host === "api.sambanova.ai") return 40;
  if (host === "api.z.ai") return 50;
  if (host === "api.mistral.ai") return 60;
  if (host === "router.huggingface.co") return 65;
  if (host === "openrouter.ai") return 70;
  if (host === "api.siliconflow.cn") return 80;
  return 100;
}

function routePriority(route: UserAiResolvedConnection): number {
  const connectionPriority = route.priority ?? 100;
  const keyPriority = userAiConnectionApiKeys(route)
    .find((item) => item.id === route.apiKeyProfileId)?.priority ?? 100;
  const modelPriority = userAiConnectionModels(route)
    .find((item) => item.id === route.modelProfileId)?.priority ?? 100;
  return connectionPriority * 1_000_000 + modelPriority * 1_000 + keyPriority;
}

function assignedRoute(
  configuration: UserAiConfiguration,
  capability: UserAiCapability,
): UserAiResolvedConnection | null {
  const assignment = configuration.routeAssignments?.[capability];
  const connectionId = assignment?.connectionId ?? configuration.assignments[capability];
  if (!connectionId) return null;
  const connection = configuration.connections.find((item) => item.id === connectionId);
  if (!connection) return null;
  const candidates = resolvedUserAiRoutes(connection, capability);
  return candidates.find((route) => (
    (!assignment?.apiKeyId || route.apiKeyProfileId === assignment.apiKeyId)
    && (!assignment?.modelId || route.modelProfileId === assignment.modelId)
  )) ?? candidates[0] ?? null;
}

function validRoutes(
  configuration: UserAiConfiguration,
  capability: UserAiCapability,
): UserAiResolvedConnection[] {
  return configuration.connections
    .flatMap((connection) => resolvedUserAiRoutes(connection, capability))
    .filter((route) => freeAiConnectionPolicyIssue(route, capability) === null);
}

/** Returns cloud routes in the selected automatic, priority, or manual order. */
export function userAiConnectionsForCapability(
  capability: UserAiCapability,
  configuration: UserAiConfiguration = snapshot.configuration,
): UserAiResolvedConnection[] {
  const routing = userAiRoutingSettings(configuration);
  const assigned = assignedRoute(configuration, capability);
  if (routing.mode === "manual") {
    if (assigned?.costPolicy === "openrouter-free" && freeAiConnectionPolicyIssue(assigned, capability)) return [];
    return assigned ? [assigned] : [];
  }
  return validRoutes(configuration, capability).sort((left, right) => {
    if (routing.mode === "automatic") {
      const quality = connectionQualityRank(left) - connectionQualityRank(right);
      if (quality) return quality;
    }
    const priority = routePriority(left) - routePriority(right);
    if (priority) return priority;
    if (left.routeId === assigned?.routeId) return -1;
    if (right.routeId === assigned?.routeId) return 1;
    return left.routeId.localeCompare(right.routeId);
  });
}

export function userAiConnection(
  capability: UserAiCapability,
): UserAiResolvedConnection | null {
  return userAiConnectionsForCapability(capability)[0] ?? null;
}

/**
 * Automatic personal-cloud fallback. Free routes are always eligible; explicitly billed BYOK
 * routes join the chain only after the user enables paid fallback and consented for that connection
 * (`paidAutoUse`). Manual mode uses one exact route.
 */
export function userAiAutomaticExternalConnectionsForCapability(
  capability: UserAiCapability,
  configuration: UserAiConfiguration = snapshot.configuration,
): UserAiResolvedConnection[] {
  const routing = userAiRoutingSettings(configuration);
  return userAiConnectionsForCapability(capability, configuration).filter((connection) => (
    connection.costPolicy === "provider-free-tier"
    || connection.costPolicy === "openrouter-free"
    // 유료 연결은 "하나만 고정"으로 직접 골랐거나, 유료 키 자동 사용이 켜져 있고 이 연결에 동의했을 때만 쓴다.
    || (connection.costPolicy === "user-funded-byok" && (
      routing.mode === "manual" || (routing.allowPaidFallback && connection.paidAutoUse === true)
    ))
  ));
}

/**
 * "내 키 먼저"에 들어가는 연결: 무료 키는 늘, 유료 키는 사용자가 유료 키를 먼저 쓰기로 골랐을 때(또는 수동 모드)만.
 * 나머지 유료 키는 무료 경로(ToonStudio AI 포함)가 끝난 뒤의 대체 경로로 남는다.
 */
export function userAiPersonalFirstConnectionsForCapability(
  capability: UserAiCapability,
  configuration: UserAiConfiguration = snapshot.configuration,
): UserAiResolvedConnection[] {
  const routing = userAiRoutingSettings(configuration);
  return userAiAutomaticExternalConnectionsForCapability(capability, configuration).filter((connection) => (
    connection.costPolicy !== "user-funded-byok" || routing.preferPaidKeys === true || routing.mode === "manual"
  ));
}

/**
 * 텍스트 AI 요청에서 등록한 내 키와 ToonStudio AI의 순서. 실제 요청(스튜디오 텍스트 AI)과 화면 표시가 이 규칙 하나를 쓴다.
 * - fixed: "하나만 고정"으로 고른 내 키만 쓰고 ToonStudio AI로 넘기지 않는다.
 * - first: 내 키를 먼저 쓰고, 한도·인증 오류 등으로 안 되면 ToonStudio AI로 넘긴다.
 * - after: "내가 정한 순서"에서 ToonStudio AI를 내 키보다 앞에 두었다. 내 키는 ToonStudio AI를 쓸 수 없을 때 쓴다.
 * - none: 먼저 쓰는 내 키가 없다.
 */
export type UserAiTextKeyOrder = "fixed" | "first" | "after" | "none";

export function userAiTextKeyOrderOf(
  routing: UserAiRoutingSettings,
  personalFirstRoutes: readonly UserAiResolvedConnection[],
): UserAiTextKeyOrder {
  if (routing.mode === "manual") return "fixed";
  if (personalFirstRoutes.length === 0) return "none";
  if (routing.mode === "priority" && (personalFirstRoutes[0]?.priority ?? 100) >= routing.managedPoolPriority) return "after";
  return "first";
}

export function userAiTextKeyOrder(configuration: UserAiConfiguration = snapshot.configuration): UserAiTextKeyOrder {
  return userAiTextKeyOrderOf(
    userAiRoutingSettings(configuration),
    userAiPersonalFirstConnectionsForCapability("text", configuration),
  );
}

export function requireUserAiConnection(
  capability: UserAiCapability,
): UserAiResolvedConnection {
  const connection = userAiConnection(capability);
  if (!connection) {
    throw new Error("통합 AI 설정에서 사용할 클라우드 공급자, API 키, 모델 경로를 구성하세요.");
  }
  return connection;
}

export function userAiLegacySettings(configuration = snapshot.configuration) {
  const previous = snapshot.configuration;
  if (configuration !== previous) {
    const normalized = normalizeUserAiConfiguration(configuration);
    const capability = normalized.assignments.image ? "image" : "text";
    const connectionId = normalized.assignments[capability];
    const connection = normalized.connections.find((item) => item.id === connectionId);
    return connection
      ? resolvedUserAiRoutes(connection, capability)[0] ?? { ...EMPTY_AI_CONNECTION }
      : { ...EMPTY_AI_CONNECTION };
  }
  return userAiConnection("image")
    ?? userAiConnection("text")
    ?? { ...EMPTY_AI_CONNECTION };
}

export function lockUserAi(broadcast = true) {
  publish(
    structuredClone(EMPTY_AI_CONFIGURATION),
    "클라우드 AI 보관함을 잠그고 진행 중인 요청을 취소했어요. 요청은 자동 재전송하지 않아요.",
  );
  if (broadcast) {
    try {
      storage().setItem(USER_AI_LOCK_KEY, crypto.randomUUID());
    } catch {
      // Memory lock remains effective.
    }
  }
}

export function hasPersistedUserAiVault(): boolean {
  try {
    return Boolean(storage().getItem(USER_AI_VAULT_KEY));
  } catch {
    return false;
  }
}

export async function persistUserAiVault(passphrase: string) {
  const revision = snapshot.revision;
  const configuration = snapshot.configuration;
  const ciphertext = await encryptUserAiVault(configuration, passphrase);
  if (revision !== snapshot.revision) {
    throw new Error("암호화 중 설정이 변경됐어요. 다시 저장하세요.");
  }
  storage().setItem(USER_AI_VAULT_KEY, ciphertext);
  publish(
    configuration,
    "이 기기에 암호화 저장했어요. 비밀번호는 저장하지 않으며 새 탭에서는 직접 잠금 해제해야 해요.",
    true,
  );
}

export async function unlockUserAiVault(passphrase: string) {
  const revision = snapshot.revision;
  const ciphertext = storage().getItem(USER_AI_VAULT_KEY);
  if (!ciphertext) throw new Error("이 기기에 저장된 보관함이 없어요.");
  const configuration = await decryptUserAiVault(ciphertext, passphrase);
  if (
    revision !== snapshot.revision
    || storage().getItem(USER_AI_VAULT_KEY) !== ciphertext
  ) {
    throw new Error("잠금 해제 중 설정이 변경됐어요. 다시 시도하세요.");
  }
  publish(
    configuration,
    "보관함 잠금을 해제했어요. 키는 현재 문서의 메모리에서만 사용돼요.",
    true,
  );
}

export function deleteUserAiVault() {
  storage().removeItem(USER_AI_VAULT_KEY);
  lockUserAi();
  publish(
    structuredClone(EMPTY_AI_CONFIGURATION),
    "이 기기의 보관함을 삭제했어요. 공급자 측 키 폐기는 공급자 콘솔에서 진행하세요.",
    false,
  );
}

export function registerUserAiRequest(controller: AbortController): () => void {
  activeRequests.add(controller);
  return () => {
    activeRequests.delete(controller);
  };
}

/** Migration is explicit: local and private-network endpoints are rejected instead of retained. */
export function migrateLegacyUserAi(): boolean {
  if (snapshot.configuration.connections.length) {
    throw new Error("기존 통합 연결을 자동 덮어쓰지 않아요. 연결을 먼저 보관하세요.");
  }
  const key = "toonstudio-studio-ai-settings";
  const sources = [globalThis.sessionStorage, storage()];
  const raw = sources.map((source) => source.getItem(key)).find(Boolean);
  if (!raw) return false;
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("기존 AI 설정을 확인할 수 없어요.");
  }
  const configuration = normalizeUserAiConfiguration({
    version: 1,
    connections: [{
      ...EMPTY_AI_CONNECTION,
      ...parsed,
      id: "migrated",
      label: "기존 클라우드 Studio 연결",
      costPolicy: "unverified",
      apiKeys: undefined,
      models: undefined,
    }],
    assignments: {
      text: "migrated",
      image: "migrated",
      inference: null,
      "three-d": null,
    },
  });
  publish(
    configuration,
    "이전 클라우드 설정을 메모리로 가져왔어요. 비용 정책을 확인하기 전에는 요청하지 않아요.",
    false,
  );
  for (const source of sources) source.removeItem(key);
  publish(
    configuration,
    "기존 평문 설정을 제거했어요. 클라우드 비용 정책과 모델 우선순위를 다시 확인하세요.",
    false,
  );
  return true;
}

// 운영자 키를 `VITE_*` 환경변수로 브라우저 번들에 넣어 자동 연결하던 경로는 없앴다. 번들에 들어간 키는
// 모든 방문자에게 노출된다. 키 없는 사용자는 서버가 운영 키로 처리하는 관리형 경로(`managedAssistRoute`)를 쓴다.

if (typeof globalThis.addEventListener === "function") {
  globalThis.addEventListener("storage", (event: StorageEvent) => {
    if (
      event.key === USER_AI_LOCK_KEY
      || event.key === USER_AI_VAULT_KEY
      || event.key === null
    ) {
      lockUserAi(false);
    }
  });
  globalThis.addEventListener("pagehide", () => lockUserAi(false));
  globalThis.addEventListener("toonspectrum:session-ended", () => lockUserAi());
}

