import { SERVER_PROVIDER_LABELS } from "./unified-ai-provider-labels";
import type { FreeAiPreset } from "./free-ai-policy";
import type { FreeAiPoolStatus } from "./free-ai-pool-status";
import { USER_AI_CAPABILITIES, userAiConnectionModels } from "./user-ai-types";
import type {
  UserAiCapability,
  UserAiConfiguration,
  UserAiConnection,
  UserAiRoutingMode,
  UserAiServerProviderId,
} from "./user-ai-types";

/** AI 설정에서 한 번에 하나만 보이는 화면. home은 지금 상태 한 장이다. */
export type UnifiedAiSettingsView = "home" | "keys" | "order" | "cost" | "status" | "advanced";

export const INPUT = "min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
export const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2 text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40";
export const PRIMARY_BUTTON = `${BUTTON} border-accent bg-accent text-on-accent hover:bg-accent/90`;
export const QUIET_BUTTON = `${BUTTON} border-transparent px-3 text-fg-2 hover:border-line`;

export const CAPABILITY_LABELS: Readonly<Record<UserAiCapability, string>> = Object.freeze({
  text: "글·대사·번역",
  image: "이미지 생성·편집",
  inference: "영상·미디어",
  "three-d": "2D↔3D",
});

export const ROUTING_MODES: ReadonlyArray<{
  id: UserAiRoutingMode;
  title: string;
  description: string;
  recommended?: boolean;
}> = Object.freeze([
  {
    id: "automatic",
    title: "자동 추천",
    description: "내 키를 먼저 쓰고, 막히면 ToonStudio AI로 이어 가요.",
    recommended: true,
  },
  {
    id: "priority",
    title: "내가 정한 순서",
    description: "무엇을 먼저 쓸지 내가 정해요.",
  },
  {
    id: "manual",
    title: "하나만 고정",
    description: "기능마다 고른 AI만 쓰고 다른 것으로 바꾸지 않아요.",
  },
]);

export type WizardStep = "choose" | "credentials" | "done";
export type PoolState =
  | { mode: "loading" }
  | { mode: "ready"; status: FreeAiPoolStatus }
  | { mode: "error" };

export type PresetId = FreeAiPreset["id"];

export const PRESET_DISPLAY: Readonly<Record<PresetId, {
  name: string;
  description: string;
  recommended?: boolean;
  badge?: string;
}>> = Object.freeze({
  "openrouter-free": {
    name: "OpenRouter",
    description: "여러 무료 텍스트 모델을 하나의 키로 간단히 사용해요.",
    recommended: true,
    badge: "가장 쉬움",
  },
  "gemini-free": {
    name: "Google Gemini",
    description: "Google AI Studio 키로 대사·요약·이미지 이해 작업을 연결해요.",
    recommended: true,
    badge: "추천",
  },
  "groq-free": {
    name: "Groq",
    description: "빠른 텍스트 생성과 대사 초안 작업에 적합해요.",
    recommended: true,
    badge: "빠름",
  },
  "mistral-free": {
    name: "Mistral",
    description: "글쓰기와 문서 이해에 사용할 무료 모드 키를 연결해요.",
  },
  "sambanova-free": {
    name: "SambaNova",
    description: "대형 오픈 모델의 무료 사용량을 활용해요.",
  },
  "zai-free": {
    name: "Z.AI",
    description: "무료 Flash 모델을 글·기획 작업에 연결해요.",
  },
  "qwen-beijing-free": {
    name: "Qwen",
    description: "Alibaba 무료 사용량을 써요. 내 작업 공간 주소가 필요해요.",
  },
  "siliconflow-free": {
    name: "SiliconFlow",
    description: "가격표상 무료인 텍스트 모델을 사용해요.",
  },
  "huggingface-free": {
    name: "Hugging Face",
    description: "계정에 든 무료 사용량을 써요.",
  },
  "cerebras-free": {
    name: "Cerebras",
    description: "개발자 무료 범위의 빠른 텍스트 모델을 연결해요.",
  },
  "custom-cloud": {
    name: "기타 AI 서비스",
    description: "주소·모델·키를 직접 적어요.",
    badge: "고급",
  },
});

export function capabilityList(connection: UserAiConnection): UserAiCapability[] {
  return USER_AI_CAPABILITIES.filter((capability) =>
    userAiConnectionModels(connection, capability).length > 0,
  );
}

export function orderedConnections(configuration: UserAiConfiguration): UserAiConnection[] {
  return [...configuration.connections].sort((left, right) =>
    (left.priority ?? 100) - (right.priority ?? 100)
      || left.label.localeCompare(right.label),
  );
}

export function poolProviderOrder(pool: PoolState, fallback: readonly UserAiServerProviderId[]): string[] {
  if (pool.mode !== "ready") return [...fallback];
  const labels = pool.status.selection.order.map((id) => {
    const provider = pool.status.providers.find((item) => item.id === id);
    return provider?.label ?? SERVER_PROVIDER_LABELS[id as UserAiServerProviderId] ?? id;
  });
  return labels.length ? labels : [...fallback].map((id) => SERVER_PROVIDER_LABELS[id]);
}
