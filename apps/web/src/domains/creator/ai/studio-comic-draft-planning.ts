import { isStudioAiComicDirectorSessionTitle, STUDIO_AI_COMIC_DIRECTOR_SESSION_TITLE_MAX_LENGTH } from "@toonstudio/contracts/studio-ai-comic-director-limits";
import { layoutScenarioPanels, type ScenarioPreviewItem } from "../workspace/scenario-layout";
import { loadOptionalStudioAiCodec } from "./studio-ai-optional-codec";
import { compileStudioDerivedBibleContext } from "./studio-comic-derived-session";
import { compileStudioPreviousEpisodeContext } from "./studio-comic-session-context";
import { DEFAULT_STUDIO_COMIC_CREATION_SETTINGS, hydrateStudioComicCreationSettings, compileStudioComicArtDirection, type StudioComicCreationSettings } from "./studio-comic-creation-settings";
import { STUDIO_COMIC_DRAFT_PANEL_LIMIT } from "./studio-comic-draft-review";
import { compileContinuationTailContext } from "./studio-comic-next-scene";
import { parseStudioComicScript } from "./studio-comic-script-import";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";
import type { StudioTextAiProvenance } from "./studio-ai-response-parsing";
import type { completeAutomaticFreeText } from "../workspace/server-ai-client";

export interface StudioComicDraftPlan {
  readonly kind: "authored-script" | "ai";
  readonly creationSettings: StudioComicCreationSettings;
  readonly scenes: readonly ScenarioPreviewItem[];
  readonly characterDescription: string;
  readonly provenance: StudioTextAiProvenance | null;
  readonly defaultApplyMode?: "replace" | "append";
}

export interface PlanStudioComicDraftOptions {
  readonly mode?: "full" | "next-scene";
  readonly branchDirection?: string;
}

/** 원고를 나눈 결과는 후보로만 반환한다. 저장·기존 컷 교체는 사용자가 검토한 다음에 한다. */
export async function planStudioComicDraft(
  session: StudioAiComicDirectorSessionDocument,
  signal: AbortSignal,
  complete: typeof completeAutomaticFreeText = async (system, user, abort) =>
    (await import("../workspace/server-ai-client")).completeAutomaticFreeText(system, user, abort),
  worldContext = "",
  sceneCountHint?: number,
  importScenarioCodec: () => Promise<typeof import("../workspace/scenario-scenes")> = () => import("../workspace/scenario-scenes"),
  options: PlanStudioComicDraftOptions = {},
): Promise<StudioComicDraftPlan> {
  if (signal.aborted) throw new Error("컷 구성을 취소했어요.");
  if (session.cover) throw new Error("표지는 한 장의 구성을 유지해요. 본편에서 컷을 구성해 주세요.");
  if (!isStudioAiComicDirectorSessionTitle(session.title))
    throw new Error(`세션 제목은 1~${STUDIO_AI_COMIC_DIRECTOR_SESSION_TITLE_MAX_LENGTH}자로 입력해 주세요. 입력한 원문은 보존했어요.`);
  if (session.characterDescription.length > 4_000)
    throw new Error("원고는 12,000자, 인물 설명은 4,000자까지 구성할 수 있어요. 입력한 원문은 보존했어요.");
  const settings = session.creationSettings === undefined ? DEFAULT_STUDIO_COMIC_CREATION_SETTINGS : hydrateStudioComicCreationSettings(session.creationSettings);
  if (!settings) throw new Error("화풍과 대사 언어를 다시 선택해 주세요.");

  const isNextScene = options.mode === "next-scene";
  if (isNextScene) {
    if (session.scenes.length === 0) throw new Error("기존 컷이 있어야 다음 장면을 이어서 만들 수 있어요.");
    const remaining = STUDIO_COMIC_DRAFT_PANEL_LIMIT - session.scenes.length;
    if (remaining <= 0) throw new Error("이미 최대 24컷에 도달해 다음 장면을 더 추가할 수 없어요. 기존 컷은 보존했어요.");
    if (sceneCountHint !== undefined && (!Number.isSafeInteger(sceneCountHint) || sceneCountHint < 1 || sceneCountHint > 4))
      throw new Error("다음 장면 컷 수는 1~4컷으로 선택해 주세요. 기존 컷은 보존했어요.");
    const targetCount = Math.max(1, Math.min(4, remaining, sceneCountHint ?? Math.min(2, remaining)));
    const context = [session.characterDescription, compileStudioDerivedBibleContext(session.visualBible),
      compileStudioPreviousEpisodeContext(session.previousEpisodeContext), compileStudioComicArtDirection(settings.artStyleId), worldContext].filter(Boolean).join("\n\n");
    if (context.length > 12_000) throw new Error("이번 다음 장면 구성에 쓰는 인물·세계관·이전 회차 문맥을 12,000자 이내로 줄여 주세요. 기준을 생략하지 않았어요.");
    const continuationTail = compileContinuationTailContext(session, 3);
    const direction = (options.branchDirection?.trim() || "직전 장면의 감정선과 사건을 자연스럽게 이어서 전개해 주세요.").slice(0, 2_000);
    const { buildScenarioScenesPrompt, parseScenarioScenesResponse } = await loadOptionalStudioAiCodec(importScenarioCodec, signal);
    const prompt = buildScenarioScenesPrompt(direction, targetCount, context, settings.dialogueLanguage,
      { strictContextLength: true, mode: "next-scene", continuationTail });
    if (prompt.system.length > 6_000 || prompt.user.length > 12_000)
      throw new Error("직전 장면 문맥과 제작 기준을 합친 AI 입력이 12,000자를 넘었어요. 기준을 줄여 다시 시도해 주세요.");
    const result = await complete(prompt.system, prompt.user, signal);
    if (signal.aborted) throw new Error("다음 장면 구성을 취소했어요.");
    if (!result.ok) throw new Error(result.error);
    const parsed = parseScenarioScenesResponse(result.data.content, { rejectOverflow: true });
    if (!parsed.ok) throw new Error(parsed.error);
    if (parsed.data.scenes.length > Math.min(4, remaining))
      throw new Error(`AI가 요청한 ${targetCount}컷 대신 ${parsed.data.scenes.length}컷을 반환했어요. 기존 컷은 보존했어요. 다시 시도해 주세요.`);
    if (sceneCountHint !== undefined && parsed.data.scenes.length !== targetCount)
      throw new Error(`AI가 요청한 ${targetCount}컷 대신 ${parsed.data.scenes.length}컷을 반환했어요. 기존 컷은 보존했어요. 다시 시도해 주세요.`);
    if (parsed.data.characterDescription.length > 4_000) throw new Error("생성된 인물 설명이 저장 한도를 넘었어요. 기존 컷은 보존했어요.");
    return { kind: "ai", defaultApplyMode: "append", creationSettings: settings, characterDescription: session.characterDescription || parsed.data.characterDescription,
      scenes: layoutScenarioPanels([], 800, 1_280, parsed.data.scenes.map(scene => ({ ...scene, sourceScript: undefined, comicArtStyleId: settings.artStyleId }))).panels,
      provenance: { provider: result.data.provider, model: result.data.model, transport: "server", promptVersion: 1,
        createdAt: new Date().toISOString(), requestId: result.data.requestId, usage: result.data.usage },
    };
  }

  if (!session.storyText.trim()) throw new Error("이야기나 컷 원고를 입력해 주세요.");
  if (session.storyText.length > 12_000)
    throw new Error("원고는 12,000자, 인물 설명은 4,000자까지 구성할 수 있어요. 입력한 원문은 보존했어요.");
  if (sceneCountHint !== undefined && (!Number.isSafeInteger(sceneCountHint) || sceneCountHint < 2 || sceneCountHint > 10))
    throw new Error("AI 컷 수는 자동 또는 2~10컷으로 선택해 주세요. 원문과 기존 컷은 보존했어요.");
  const script = parseStudioComicScript(session.storyText);
  if (script.kind === "invalid") throw new Error(script.issues.map(issue => `${issue.line}행: ${issue.message}`).join("\n"));
  if (script.kind === "structured") {
    return { kind: "authored-script", creationSettings: settings, characterDescription: session.characterDescription, provenance: null,
      scenes: layoutScenarioPanels([], 800, 1_280, script.panels.map(panel => ({
        imagePrompt: panel.imagePrompt, dialogue: panel.dialogue, comicArtStyleId: settings.artStyleId,
        sourceScript: { version: 1 as const, page: panel.sourcePage, panel: panel.sourcePanel, text: panel.sourceText },
        summary: `${panel.sourcePage}페이지 · ${panel.sourcePanel}컷`,
      }))).panels,
    };
  }
  const context = [session.characterDescription, compileStudioDerivedBibleContext(session.visualBible),
    compileStudioPreviousEpisodeContext(session.previousEpisodeContext), compileStudioComicArtDirection(settings.artStyleId), worldContext].filter(Boolean).join("\n\n");
  if (context.length > 12_000) throw new Error("이번 컷 구성에 쓰는 인물·세계관·이전 회차 문맥을 12,000자 이내로 줄여 주세요. 기준을 생략하지 않았어요.");
  const { buildScenarioScenesPrompt, parseScenarioScenesResponse } = await loadOptionalStudioAiCodec(importScenarioCodec, signal);
  const prompt = buildScenarioScenesPrompt(session.storyText, sceneCountHint, context, settings.dialogueLanguage, { strictContextLength: true });
  if (prompt.system.length > 6_000 || prompt.user.length > 12_000) throw new Error("원고와 제작 기준을 합친 AI 입력이 12,000자를 넘었어요. 이번에 구성할 원고나 참고 문맥을 줄여 주세요. 원문은 그대로 보존했어요.");
  const result = await complete(prompt.system, prompt.user, signal);
  if (signal.aborted) throw new Error("컷 구성을 취소했어요.");
  if (!result.ok) throw new Error(result.error);
  const parsed = parseScenarioScenesResponse(result.data.content, { rejectOverflow: true });
  if (!parsed.ok) throw new Error(parsed.error);
  if (sceneCountHint !== undefined && parsed.data.scenes.length !== sceneCountHint)
    throw new Error(`AI가 요청한 ${sceneCountHint}컷 대신 ${parsed.data.scenes.length}컷을 반환했어요. 원고와 기존 컷은 보존했어요. 컷 수를 다시 선택해 구성해 주세요.`);
  if (parsed.data.characterDescription.length > 4_000) throw new Error("생성된 인물 설명이 저장 한도를 넘었어요. 원고와 기존 컷은 보존했어요.");
  return { kind: "ai", creationSettings: settings, characterDescription: session.characterDescription || parsed.data.characterDescription,
    scenes: layoutScenarioPanels([], 800, 1_280, parsed.data.scenes.map(scene => ({ ...scene, sourceScript: undefined, comicArtStyleId: settings.artStyleId }))).panels,
    provenance: { provider: result.data.provider, model: result.data.model, transport: "server", promptVersion: 1,
      createdAt: new Date().toISOString(), requestId: result.data.requestId, usage: result.data.usage },
  };
}
