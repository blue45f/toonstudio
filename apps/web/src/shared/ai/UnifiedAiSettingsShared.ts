import type { BilingualText } from "@/shared/lib/i18n-bilingual-copy";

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

/** 두 언어를 함께 든 표에서 지금 언어의 글을 고른다. 제품 이름처럼 두 말이 같으면 번역에 넘기지 않는다. */
export function pickCopy(t: (ko: string, en: string) => string, text: BilingualText): string {
  return text.ko === text.en ? text.ko : t(text.ko, text.en);
}

/** 보관함 알림(user-ai-store)의 영어. 저장소는 한국어 원문을 들고 있고, 화면이 보일 때 고른다. */
const NOTICE_ENGLISH: Readonly<Record<string, string>> = Object.freeze({
  "클라우드 API 키는 현재 브라우저 문서의 메모리에만 보관돼요.": "Cloud API keys stay only in this page's memory.",
  "클라우드 AI 라우팅을 메모리에 적용했어요. 암호화 저장 전에는 디스크에 키를 기록하지 않아요.": "AI settings applied in memory. Keys are not written to disk until you save them encrypted.",
  "클라우드 AI 보관함을 잠그고 진행 중인 요청을 취소했어요. 요청은 자동 재전송하지 않아요.": "Vault locked and running requests cancelled. They are not sent again automatically.",
  "이 기기에 암호화 저장했어요. 비밀번호는 저장하지 않으며 새 탭에서는 직접 잠금 해제해야 해요.": "Saved encrypted on this device. The password is not stored, so unlock it yourself in a new tab.",
  "보관함 잠금을 해제했어요. 키는 현재 문서의 메모리에서만 사용돼요.": "Vault unlocked. Keys are used only in this page's memory.",
  "이 기기의 보관함을 삭제했어요. 공급자 측 키 폐기는 공급자 콘솔에서 진행하세요.": "Vault deleted from this device. Revoke the keys in each provider's console.",
  "이전 클라우드 설정을 메모리로 가져왔어요. 비용 정책을 확인하기 전에는 요청하지 않아요.": "Earlier cloud settings loaded into memory. No requests are sent until you check the cost policy.",
  "기존 평문 설정을 제거했어요. 클라우드 비용 정책과 모델 우선순위를 다시 확인하세요.": "Old unencrypted settings removed. Check the cost policy and model order again.",
});

/** 주소만 채우는 단추(studio-ai-byok-providers)의 영어. 원표는 한국어 문자열이라 화면에서 고른다. */
export const BYOK_PRESET_ENGLISH: Readonly<Record<string, { readonly label: string; readonly note: string }>> = Object.freeze({
  openai: {
    label: "OpenAI compatible",
    note: "Same as the default. For OpenAI images, enter a current model such as gpt-image-1.5.",
  },
  custom: { label: "Enter my own", note: "Enter an OpenAI-compatible endpoint address yourself." },
});

export function noticeCopy(t: (ko: string, en: string) => string, notice: string): string {
  const english = NOTICE_ENGLISH[notice];
  return english ? t(notice, english) : notice;
}

export const CAPABILITY_LABELS: Readonly<Record<UserAiCapability, BilingualText>> = Object.freeze({
  text: { ko: "글·대사·번역", en: "Text, dialogue, translation" },
  image: { ko: "이미지 생성·편집", en: "Image creation and editing" },
  inference: { ko: "영상·미디어", en: "Video and media" },
  "three-d": { ko: "2D↔3D", en: "2D↔3D" },
});

export const ROUTING_MODES: ReadonlyArray<{
  id: UserAiRoutingMode;
  title: BilingualText;
  description: BilingualText;
  recommended?: boolean;
}> = Object.freeze([
  {
    id: "automatic",
    title: { ko: "자동 추천", en: "Automatic" },
    description: { ko: "내 키를 먼저 쓰고, 막히면 ToonStudio AI로 이어 가요.", en: "Uses your keys first, then ToonStudio AI if they are blocked." },
    recommended: true,
  },
  {
    id: "priority",
    title: { ko: "내가 정한 순서", en: "My order" },
    description: { ko: "무엇을 먼저 쓸지 내가 정해요.", en: "You choose what goes first." },
  },
  {
    id: "manual",
    title: { ko: "하나만 고정", en: "Pin one" },
    description: { ko: "기능마다 고른 AI만 쓰고 다른 것으로 바꾸지 않아요.", en: "Uses only the AI chosen for each feature and never switches." },
  },
]);

export type WizardStep = "choose" | "credentials" | "done";
export type PoolState =
  | { mode: "loading" }
  | { mode: "ready"; status: FreeAiPoolStatus }
  | { mode: "error" };

export type PresetId = FreeAiPreset["id"];

export const PRESET_DISPLAY: Readonly<Record<PresetId, {
  name: BilingualText;
  description: BilingualText;
  recommended?: boolean;
  badge?: BilingualText;
}>> = Object.freeze({
  "openrouter-free": {
    name: { ko: "OpenRouter", en: "OpenRouter" },
    description: { ko: "여러 무료 텍스트 모델을 하나의 키로 간단히 사용해요.", en: "Use many free text models with one key." },
    recommended: true,
    badge: { ko: "가장 쉬움", en: "Easiest" },
  },
  "gemini-free": {
    name: { ko: "Google Gemini", en: "Google Gemini" },
    description: { ko: "Google AI Studio 키로 대사·요약·이미지 이해 작업을 연결해요.", en: "Use a Google AI Studio key for dialogue, summaries and image understanding." },
    recommended: true,
    badge: { ko: "추천", en: "Recommended" },
  },
  "groq-free": {
    name: { ko: "Groq", en: "Groq" },
    description: { ko: "빠른 텍스트 생성과 대사 초안 작업에 적합해요.", en: "Good for fast text and first drafts of dialogue." },
    recommended: true,
    badge: { ko: "빠름", en: "Fast" },
  },
  "mistral-free": {
    name: { ko: "Mistral", en: "Mistral" },
    description: { ko: "글쓰기와 문서 이해에 사용할 무료 모드 키를 연결해요.", en: "Connect a free mode key for writing and reading documents." },
  },
  "sambanova-free": {
    name: { ko: "SambaNova", en: "SambaNova" },
    description: { ko: "대형 오픈 모델의 무료 사용량을 활용해요.", en: "Use the free allowance of large open models." },
  },
  "zai-free": {
    name: { ko: "Z.AI", en: "Z.AI" },
    description: { ko: "무료 Flash 모델을 글·기획 작업에 연결해요.", en: "Use free Flash models for writing and planning." },
  },
  "qwen-beijing-free": {
    name: { ko: "Qwen", en: "Qwen" },
    description: { ko: "Alibaba 무료 사용량을 써요. 내 작업 공간 주소가 필요해요.", en: "Uses the free Alibaba allowance. Needs your workspace address." },
  },
  "siliconflow-free": {
    name: { ko: "SiliconFlow", en: "SiliconFlow" },
    description: { ko: "가격표상 무료인 텍스트 모델을 사용해요.", en: "Uses text models listed as free." },
  },
  "huggingface-free": {
    name: { ko: "Hugging Face", en: "Hugging Face" },
    description: { ko: "계정에 든 무료 사용량을 써요.", en: "Uses the free allowance in your account." },
  },
  "cerebras-free": {
    name: { ko: "Cerebras", en: "Cerebras" },
    description: { ko: "개발자 무료 범위의 빠른 텍스트 모델을 연결해요.", en: "Connect fast text models in the free developer tier." },
  },
  "custom-cloud": {
    name: { ko: "기타 AI 서비스", en: "Other AI service" },
    description: { ko: "주소·모델·키를 직접 적어요.", en: "Enter the address, model and key yourself." },
    badge: { ko: "고급", en: "Advanced" },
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
