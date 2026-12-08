/**
 * studio-ai-copilot-router.ts — 맥락 노트·역할·목표를 서비스 기능 그래프와 결합해
 * 1클릭 다음 작업 제안과 자연어 의도 라우팅 프롬프트를 생성한다. (온보딩·코파일럿 지연 경로 전용)
 */

import {
  composeIntentContextPrompt,
  recommendNextFeatureSteps,
  routeNaturalLanguageIntent,
  type StudioFeatureNode,
  type StudioIntentRouteMatch,
  type StudioNextStepContext,
  type StudioNextStepRecommendation,
} from "@/shared/architecture/studio-feature-graph";

import type { StudioAiContextNote } from "./studio-ai-context-note";
import {
  STUDIO_AI_CONTEXT_PROMPT_MAX,
  noteFragmentsFromContextNote,
} from "./studio-ai-context-prompt";

export interface StudioCopilotPromptInput {
  readonly node: StudioFeatureNode;
  readonly note?: StudioAiContextNote | null;
  readonly roleLabel?: string | null;
  readonly goalLabels?: readonly string[];
  readonly extraHints?: readonly string[];
  readonly maxLength?: number;
}

/**
 * 기능 그래프 노드의 기본 AI 템플릿에 작품 맥락 노트·역할·목표를 합성해 실행 프롬프트를 만든다.
 */
export function composeFeatureCopilotPrompt(
  input: StudioCopilotPromptInput,
): string {
  const noteFragments = noteFragmentsFromContextNote(input.note);
  return composeIntentContextPrompt({
    basePrompt: input.node.aiPromptTemplate,
    intentTitle: input.node.titleKo,
    roleLabel: input.roleLabel,
    goalLabels: input.goalLabels,
    contextFragments: [...noteFragments, ...(input.extraHints ?? [])],
    maxLength: input.maxLength ?? STUDIO_AI_CONTEXT_PROMPT_MAX,
  });
}

export interface StudioCopilotNextStep {
  readonly recommendation: StudioNextStepRecommendation;
  readonly compiledPrompt: string;
}

export interface BuildContextualCopilotStepsOptions extends StudioNextStepContext {
  readonly note?: StudioAiContextNote | null;
  readonly roleLabel?: string | null;
  readonly goalLabels?: readonly string[];
}

/**
 * 현재 경로·역할·목표·작품 맥락을 결합해 1클릭 다음 작업 제안 목록을 생성한다.
 */
export function buildContextualCopilotSteps(
  options: BuildContextualCopilotStepsOptions = {},
): readonly StudioCopilotNextStep[] {
  const recommendations = recommendNextFeatureSteps(options);
  return recommendations.map((recommendation) => ({
    recommendation,
    compiledPrompt: composeFeatureCopilotPrompt({
      node: recommendation.node,
      note: options.note,
      roleLabel: options.roleLabel,
      goalLabels: options.goalLabels,
    }),
  }));
}

export interface RouteCopilotIntentOptions {
  readonly note?: StudioAiContextNote | null;
  readonly roleLabel?: string | null;
  readonly goalLabels?: readonly string[];
  readonly limit?: number;
}

/**
 * 자연어 목표를 서비스 의도 그래프와 맥락 노트로 라우팅한다.
 */
export function routeCopilotIntentWithContext(
  query: string,
  options: RouteCopilotIntentOptions = {},
): readonly StudioIntentRouteMatch[] {
  return routeNaturalLanguageIntent(query, {
    limit: options.limit,
    roleLabel: options.roleLabel,
    goalLabels: options.goalLabels,
    contextFragments: noteFragmentsFromContextNote(options.note),
  });
}
