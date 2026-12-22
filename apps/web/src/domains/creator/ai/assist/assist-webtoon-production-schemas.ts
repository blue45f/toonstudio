/** 대본을 읽는 AI 도구들이 함께 쓰는 입력과 실행 옵션. */
import type { CharacterRelationshipDynamicId, GenvasPosePresetId } from "../studio-webtoon-storyboard-pipeline";
import type { AssistRoute } from "@/shared/ai/assist/assist-route";

export interface WebtoonProductionAssistInput {
  readonly scriptText?: string;
  readonly genre?: string;
  readonly coreConflict?: string;
  readonly protagonistName?: string;
  readonly partnerName?: string;
  readonly artistLabel?: string;
  readonly triggerWord?: string;
  readonly relationshipDynamic?: CharacterRelationshipDynamicId;
  readonly posePresetId?: GenvasPosePresetId;
  readonly targetLocale?: "ko" | "en" | "ja" | "es";
}

export interface RunWebtoonProductionAssistOptions {
  readonly route?: Pick<AssistRoute, "apiKey" | "revision" | "model"> | null;
  readonly model?: string;
  readonly signal?: AbortSignal;
  readonly budgetOverride?: boolean;
  readonly fallbackOnError?: boolean;
}

export function clampInt(raw: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(raw)) return fallback;
  return Math.max(min, Math.min(max, Math.round(raw)));
}
