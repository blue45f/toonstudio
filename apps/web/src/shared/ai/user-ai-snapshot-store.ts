import { useSyncExternalStore } from "react";

import type {
  UserAiCapability,
  UserAiConfiguration,
  UserAiConnection,
  UserAiResolvedConnection,
} from "./user-ai-types";

export interface UserAiSnapshot {
  configuration: UserAiConfiguration;
  revision: number;
  persisted: boolean;
  notice: string;
}

export type UserAiTextKeyOrderValue = "fixed" | "first" | "after" | "none";

const INITIAL_EMPTY_CONNECTION: UserAiConnection = {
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

const INITIAL_EMPTY_CONFIGURATION: UserAiConfiguration = {
  version: 1,
  connections: [],
  assignments: { text: null, image: null, inference: null, "three-d": null },
  routeAssignments: { text: null, image: null, inference: null, "three-d": null },
  routing: {
    mode: "automatic",
    allowPaidFallback: false,
    preferPaidKeys: false,
    managedPoolPriority: 100,
    serverProviderOrder: [
      "gemini",
      "qwen",
      "groq",
      "sambanova",
      "zai",
      "mistral",
      "cloudflare",
      "openrouter",
      "siliconflow",
    ],
    paidAutoUsePerKey: true,
  },
};

let snapshot: UserAiSnapshot = {
  configuration: structuredClone(INITIAL_EMPTY_CONFIGURATION),
  revision: 0,
  persisted: false,
  notice: "클라우드 API 키는 현재 브라우저 문서의 메모리에만 보관돼요.",
};

const listeners = new Set<() => void>();
const activeRequests = new Set<AbortController>();

interface UserAiSelectorRegistry {
  legacySettings: (configuration?: UserAiConfiguration) => UserAiConnection | UserAiResolvedConnection;
  textKeyOrder: (configuration?: UserAiConfiguration) => UserAiTextKeyOrderValue;
  automaticExternalConnectionsForCapability: (
    capability: UserAiCapability,
    configuration?: UserAiConfiguration,
  ) => UserAiResolvedConnection[];
}

let selectors: UserAiSelectorRegistry | null = null;

export function registerUserAiSelectors(registry: UserAiSelectorRegistry): void {
  selectors = registry;
}

export function getUserAiSnapshot(): UserAiSnapshot {
  return snapshot;
}

export function publishUserAiSnapshot(
  configuration: UserAiConfiguration,
  notice: string,
  persisted = snapshot.persisted,
): void {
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

export function subscribeUserAi(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUserAi(): UserAiSnapshot {
  return useSyncExternalStore(
    subscribeUserAi,
    getUserAiSnapshot,
    getUserAiSnapshot,
  );
}

export function registerUserAiRequest(controller: AbortController): () => void {
  activeRequests.add(controller);
  return () => {
    activeRequests.delete(controller);
  };
}

export function readUserAiLegacySettings(
  configuration: UserAiConfiguration = snapshot.configuration,
): UserAiConnection | UserAiResolvedConnection {
  if (selectors) return selectors.legacySettings(configuration);
  return structuredClone(INITIAL_EMPTY_CONNECTION);
}

export function readUserAiTextKeyOrder(
  configuration: UserAiConfiguration = snapshot.configuration,
): UserAiTextKeyOrderValue {
  if (selectors) return selectors.textKeyOrder(configuration);
  return configuration.routing?.mode === "manual" ? "fixed" : "none";
}

export function readUserAiAutomaticExternalConnectionsForCapability(
  capability: UserAiCapability,
  configuration: UserAiConfiguration = snapshot.configuration,
): UserAiResolvedConnection[] {
  if (selectors) return selectors.automaticExternalConnectionsForCapability(capability, configuration);
  return [];
}

export function readUserAiPersonalImageRoutes(
  configuration: UserAiConfiguration = snapshot.configuration,
): UserAiResolvedConnection[] {
  return readUserAiAutomaticExternalConnectionsForCapability("image", configuration)
    .filter((route) =>
      route.baseUrl.trim().length > 0
      && route.apiKey.trim().length > 0
      && route.imageModel.trim().length > 0);
}
