import { studioComicEditorContextIsCurrent } from "../ai/studio-comic-editor-scope";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { compileStudioComicArtDirection } from "../ai/studio-comic-creation-settings";
import { compileStudioPreviousEpisodeContext, type StudioComicEditorContext } from "../ai/studio-comic-session-context";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { StudioReadonlyRef, StudioStageLike } from "../canvas/studio-stage-handle-types";

import type {
  generateScenarioScenes,
  StudioTextAiProvenance,
  translateDialogueBatch,
} from "../ai/studio-ai-client-lazy";
import type {
  StudioAiObservableResult,
  StudioAiPendingOperationInput,
} from "../ai/studio-ai-provenance-recorder";
import { collectDialogueItems } from "../lettering/studio-dialogue-batch";
import type { StudioDialogueOcrTranslateRequest } from "../lettering/studio-dialogue-ocr-translate";
import {
  chunkDialogueItemsForTranslation,
  localeLabel,
  type DialogueTranslationCardContextMap,
} from "../lettering/studio-dialogue-translate";
import type { StudioAutoActionPlan, StudioAutoActionSet } from "../workspace/auto-actions";
import { CANVAS_W } from "../studio-assets";
import {
  buildStudioCharacterBiblePromptContext,
  type StudioCharacterBible,
} from "../studio-character-bible";
import { containingPanel } from "../workspace/element-geometry";
import type { El, FrameEl } from "../studio-element-model";
import { coverFitInFrame } from "../studio-fit";
import { isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import {
  createStudioMacroSession,
  stopStudioMacroRecording,
  type StudioMacroSession,
} from "../studio-macro-recorder";
import type { DocumentMaster } from "../workspace/master-page";
import type { ProductBrushLibraryRepository } from "../project/page-editor-runtime-loaders";
import type { PendingBrushDelete } from "../project/page-editor-ui-contracts";
import { loadStudioCaptureReadinessRuntime } from "../studio-page-lazy-ui";
import type { PageState } from "../project/page-state";
import { layoutScenarioPanels, type ScenarioPreviewItem } from "../workspace/scenario-layout";
import type { StudioWorkAssetHydratorRuntime } from "../project/work-asset-hydrator";

export async function runStudioCaptureReadyStageForHistoryPage<
  TStage extends StudioStageLike = StudioStageLike,
>({
  page, historyIndex, studioRevisionProjectGenerationRef, ensureSharedDocumentAvailableForExport,
  studioWorkAssetHydrator, captureCommitRef, stageRef, sharedDocRequiredMessage,
}: {
  readonly page: PageState;
  readonly historyIndex: number;
  readonly studioRevisionProjectGenerationRef: MutableRefObject<number>;
  readonly ensureSharedDocumentAvailableForExport: () => boolean;
  readonly studioWorkAssetHydrator: StudioWorkAssetHydratorRuntime;
  readonly captureCommitRef: MutableRefObject<{
    pageId: string;
    historyIndex: number;
    page: PageState;
    master: DocumentMaster<El>;
    exporting: boolean;
    timelapse: boolean;
    masterEditMode: boolean;
  }>;
  readonly stageRef: StudioReadonlyRef<TStage | null>;
  readonly sharedDocRequiredMessage: () => string;
}): Promise<TStage> {
  const captureGeneration = studioRevisionProjectGenerationRef.current;
  if (!ensureSharedDocumentAvailableForExport()) {
    throw new Error(sharedDocRequiredMessage());
  }
  const {
    collectStudioCaptureAssetSources,
    waitForStudioCaptureReady,
  } = await loadStudioCaptureReadinessRuntime();
  const renderKey = `${page.id}:${historyIndex}`;
  return waitForStudioCaptureReady({
    pageId: renderKey,
    sourcePage: page,
    workAssetHydrator: studioWorkAssetHydrator,
    getMaster: () => captureCommitRef.current.master,
    getDocumentGeneration: () => studioRevisionProjectGenerationRef.current,
    expectedDocumentGeneration: captureGeneration,
    getRenderedPageId: () => {
      const committed = captureCommitRef.current;
      return committed.timelapse && !committed.masterEditMode
        ? `${committed.pageId}:${committed.historyIndex}`
        : null;
    },
    getStage: () => stageRef.current,
    assetSources: collectStudioCaptureAssetSources(page, captureCommitRef.current.master),
  });
}

export async function runStudioExecuteGenerateScenario<Ticket>({
  collaborationAccessRef, scenarioAbortControllerRef, captureStudioMutationTicket,
  masterEditMode, scenarioStoryText, textConfigured, scenarioBusy, scenarioCancelRef, beginScenarioRequest,
  finishScenarioRequest, setScenarioBusy, setScenarioError, setScenarioProgress,
  setScenarioStageLabel, characterBible, pendingTextAiProviderContext,
  beginTrackedStudioAiOperation, settleTrackedTextAiOperation, scenarioSceneCountHint,
  activePageId, requestScenarioScenes, canApplyStudioMutation, scenarioApplyTarget,
  elements, canvasW, canvasH, setScenarioResult, messages, comicContext,
}: {
  readonly collaborationAccessRef: MutableRefObject<{ locked: boolean }>;
  readonly scenarioAbortControllerRef: MutableRefObject<AbortController | null>;
  readonly captureStudioMutationTicket: () => Ticket;
  readonly masterEditMode: boolean;
  readonly scenarioStoryText: string;
  readonly textConfigured: boolean;
  readonly comicContext?: StudioComicEditorContext;
  readonly scenarioBusy: boolean;
  readonly scenarioCancelRef: MutableRefObject<boolean>;
  readonly beginScenarioRequest: () => AbortController;
  readonly finishScenarioRequest: (controller: AbortController) => void;
  readonly setScenarioBusy: Dispatch<SetStateAction<boolean>>;
  readonly setScenarioError: Dispatch<SetStateAction<string | null>>;
  readonly setScenarioProgress: Dispatch<SetStateAction<{ done: number; total: number } | null>>;
  readonly setScenarioStageLabel: Dispatch<SetStateAction<string | null>>;
  readonly characterBible: StudioCharacterBible;
  readonly pendingTextAiProviderContext: () => {
    provider: StudioAiPendingOperationInput["provider"];
    model: StudioAiPendingOperationInput["model"];
    transport: StudioAiPendingOperationInput["transport"];
  };
  readonly beginTrackedStudioAiOperation: (scope: string, input: Omit<StudioAiPendingOperationInput, "id">) => string;
  readonly settleTrackedTextAiOperation: (
    operationId: string,
    result: StudioAiObservableResult,
    textProvenance?: StudioTextAiProvenance,
    aborted?: boolean,
  ) => void;
  readonly scenarioSceneCountHint: number | undefined;
  readonly activePageId: string;
  readonly requestScenarioScenes: (
    storyText: string,
    characterContext: string,
    signal: AbortSignal,
    operationId: string,
    dialogueLanguage?: string,
  ) => ReturnType<typeof generateScenarioScenes>;
  readonly canApplyStudioMutation: (ticket: Ticket) => boolean;
  readonly scenarioApplyTarget: "current-page" | "new-page";
  readonly elements: readonly El[];
  readonly canvasW: number;
  readonly canvasH: number;
  readonly setScenarioResult: Dispatch<SetStateAction<{
    comicContext?: StudioComicEditorContext;
    items: ScenarioPreviewItem[];
    nextCanvasH: number;
    characterDescription: string;
    textAiProvenance: StudioTextAiProvenance | null;
  } | null>>;
  readonly messages: {
    readonly generating: string;
    readonly empty: string;
  };
}): Promise<void> {
  if (collaborationAccessRef.current.locked) return;
  if (scenarioAbortControllerRef.current) return;
  // 새 페이지는 기본 너비로 만든다.
  const layoutWidth = scenarioApplyTarget === "current-page" ? canvasW : CANVAS_W;
  const mutationTicket = captureStudioMutationTicket();
  const authScope = captureStudioComicAuthScope();
  const isCurrent = () => studioComicAuthScopeIsCurrent(authScope) && canApplyStudioMutation(mutationTicket) && studioComicEditorContextIsCurrent(comicContext);
  if (masterEditMode) return;
  const storyText = scenarioStoryText.trim();
  if (!storyText || scenarioBusy || comicContext?.cover) return;
  if (!studioComicEditorContextIsCurrent(comicContext)) { setScenarioError("편집 계정이나 작품이 바뀌었어요. 현재 원고에서 다시 시도해 주세요."); return; }
  if (storyText.length > 12_000) { setScenarioError("이야기는 12,000자까지 구성할 수 있어요. 내용을 줄인 뒤 다시 시도해 주세요."); return; }
  if (comicContext) {
    const error = await (await import("../ai/studio-comic-request-authorization")).studioComicRequestAuthorizationError(comicContext);
    if (!isCurrent()) return;
    if (error) { setScenarioError(error); return; }
  }

  const { parseStudioComicScript } = await import("../ai/studio-comic-script-import");
  if (!isCurrent() || scenarioAbortControllerRef.current) return;
  const script = parseStudioComicScript(scenarioStoryText);
  if (script.kind === "invalid") {
    setScenarioError(["원고 입력을 확인해 주세요.", ...script.issues.map(issue => `${issue.line}행: ${issue.message}`)].join("\n"));
    return;
  }
  if (script.kind === "structured") {
    const frames = scenarioApplyTarget === "current-page" ? elements.filter((element): element is FrameEl => element.type === "frame") : [];
    const result = layoutScenarioPanels(frames, layoutWidth, scenarioApplyTarget === "current-page" ? canvasH : 1080,
      script.panels.map(panel => ({ imagePrompt: panel.imagePrompt, dialogue: panel.dialogue,
        comicArtStyleId: comicContext?.creationSettings?.artStyleId,
        sourceScript: { version: 1 as const, page: panel.sourcePage, panel: panel.sourcePanel, text: panel.sourceText },
      })));
    setScenarioError(null);
    setScenarioResult({ comicContext, items: result.panels, nextCanvasH: result.nextCanvasH,
      characterDescription: buildStudioCharacterBiblePromptContext(characterBible), textAiProvenance: null });
    return;
  }
  if (!textConfigured) return;

  scenarioCancelRef.current = false;
  const controller = beginScenarioRequest();
  const stopAuthWatch = abortOnStudioComicAuthScopeChange(authScope, controller);
  setScenarioBusy(true);
  setScenarioError(null);
  setScenarioProgress(null);
  setScenarioStageLabel(messages.generating);
  try {
    const worldContext = comicContext ? (await (await import("../ai/world/studio-comic-world-generation")).prepareStudioComicWorldScene({}, comicContext.deviceSession.actorId, controller.signal, comicContext.worldSelection, "planning")).promptContext : "";
    if (!isCurrent() || controller.signal.aborted) return;
    const characterContext = [buildStudioCharacterBiblePromptContext(characterBible), comicContext?.bibleContext, compileStudioPreviousEpisodeContext(comicContext?.previousEpisodeContext), compileStudioComicArtDirection(comicContext?.creationSettings?.artStyleId), worldContext].filter(Boolean).join("\n\n");
    if (comicContext) {
      const error = await (await import("../ai/studio-comic-request-authorization")).studioComicRequestAuthorizationError(comicContext);
      if (!isCurrent() || controller.signal.aborted) return;
      if (error) throw new Error(error);
      const { buildScenarioScenesPrompt } = await import("../workspace/scenario-scenes");
      const prompt = buildScenarioScenesPrompt(storyText, scenarioSceneCountHint, characterContext, comicContext.creationSettings?.dialogueLanguage, { strictContextLength: true });
      if (prompt.system.length > 6_000 || prompt.user.length > 12_000) throw new Error("원고와 제작 기준을 합친 AI 입력이 너무 길어요. 원고나 참고 문맥을 줄여 주세요. 입력 내용은 보존했어요.");
    }
    if (!isCurrent() || controller.signal.aborted) return;
    const pendingProvider = pendingTextAiProviderContext();
    const operationId = beginTrackedStudioAiOperation("scenario-text", {
      kind: "text",
      task: "scenario",
      provider: pendingProvider.provider,
      model: pendingProvider.model,
      transport: pendingProvider.transport,
      promptVersion: 1,
      prompt: JSON.stringify({
        storyText,
        sceneCountHint: scenarioSceneCountHint,
        characterContext,
      }),
      target: { pageId: activePageId },
      references: [],
    });

    const scenesResult = await requestScenarioScenes(
      storyText,
      characterContext,
      controller.signal,
      operationId,
      comicContext?.creationSettings?.dialogueLanguage,
    );
    if (!isCurrent()) return;
    if (!scenesResult.ok) {
      settleTrackedTextAiOperation(operationId, scenesResult, undefined, controller.signal.aborted);
      if (!controller.signal.aborted) setScenarioError(scenesResult.error);
      return;
    }
    settleTrackedTextAiOperation(operationId, scenesResult, scenesResult.data.textProvenance);
    if (scenarioCancelRef.current || controller.signal.aborted) return;

    const existingFrames =
      scenarioApplyTarget === "current-page"
        ? elements.filter((e): e is FrameEl => e.type === "frame")
        : [];
    const baseCanvasH = scenarioApplyTarget === "current-page" ? canvasH : 1080;
    const { panels, nextCanvasH } = layoutScenarioPanels(
      existingFrames,
      layoutWidth,
      baseCanvasH,
      scenesResult.data.scenes.map(scene => ({ ...scene, sourceScript: undefined, comicArtStyleId: comicContext?.creationSettings?.artStyleId })),
    );
    if (panels.length === 0) {
      setScenarioError(messages.empty);
      return;
    }

    setScenarioResult(previous => isCurrent() ? ({
      comicContext: previous?.comicContext ?? comicContext,
      items: panels.map((panel) => ({ ...panel })),
      nextCanvasH,
      characterDescription: scenesResult.data.characterDescription.trim(),
      textAiProvenance: scenesResult.data.textProvenance,
    }) : previous);
  } catch (cause) {
    if (isCurrent() && !controller.signal.aborted) setScenarioError(cause instanceof Error ? cause.message : "제작 기준을 확인하지 못했어요. 원고와 기존 컷은 보존했어요.");
  } finally {
    stopAuthWatch();
    if (!scenarioAbortControllerRef.current || scenarioAbortControllerRef.current === controller) { setScenarioBusy(false); setScenarioStageLabel(null); }
    finishScenarioRequest(controller);
  }
}

/**
 * 대사 번역 실행부. 캔버스 대사를 청크로 나눠 AI 설정의 텍스트 경로로 보내고, 청크마다 AI 출처 기록(시작·정산)을
 * 남긴 뒤 모은 결과를 검토용 초안(setTranslateDraft)에 둔다. `ocr`을 넘기면 캔버스 대사 대신 OCR 초안 항목을 보내고
 * 결과를 ocr.onCollected로 돌려준다 — 이때는 문서를 건드리지 않으므로 문서 변경 티켓을 보지 않고, 초안도 만들지 않는다.
 * OCR 길에서는 협업 잠금이 걸리면(잠금 중에는 출처 기록이 남지 않는다) 남은 청크를 보내지 않고 그 청크 결과를 버리며,
 * 뒤 청크가 실패해도 이미 정산한 앞 청크의 결과는 넘기고 오류를 알린다(초안 보관함은 덮어쓰지 않으므로 안전하다).
 */
export async function runStudioExecuteGenerateTranslations<Ticket>({
  cardContexts, ocr, collaborationAccessRef, captureStudioMutationTicket, canApplyStudioMutation,
  editorMountedRef, translateBusy, pages, setTranslateError, nothingToTranslateMessage,
  setTranslateBusy, setTranslateProgress, pendingTextAiProviderContext,
  beginTrackedStudioAiOperation, settleTrackedTextAiOperation, translateTargetLocale,
  translateGlossary, requestTranslateBatch, setTranslateDraft,
}: {
  readonly cardContexts?: DialogueTranslationCardContextMap;
  /** OCR 초안 번역 요청(lettering/studio-dialogue-ocr-translate.ts). 없으면 캔버스 대사를 번역한다. */
  readonly ocr?: StudioDialogueOcrTranslateRequest;
  readonly collaborationAccessRef: MutableRefObject<{ locked: boolean }>;
  readonly captureStudioMutationTicket: () => Ticket;
  readonly canApplyStudioMutation: (ticket: Ticket) => boolean;
  readonly editorMountedRef: MutableRefObject<boolean>;
  readonly translateBusy: boolean;
  readonly pages: PageState[];
  readonly setTranslateError: Dispatch<SetStateAction<string | null>>;
  readonly nothingToTranslateMessage: string;
  readonly setTranslateBusy: Dispatch<SetStateAction<boolean>>;
  readonly setTranslateProgress: Dispatch<SetStateAction<{ done: number; total: number } | null>>;
  readonly pendingTextAiProviderContext: () => {
    provider: StudioAiPendingOperationInput["provider"];
    model: StudioAiPendingOperationInput["model"];
    transport: StudioAiPendingOperationInput["transport"];
  };
  readonly beginTrackedStudioAiOperation: (scope: string, input: Omit<StudioAiPendingOperationInput, "id">) => string;
  readonly settleTrackedTextAiOperation: (
    operationId: string,
    result: StudioAiObservableResult,
    textProvenance?: StudioTextAiProvenance,
  ) => void;
  readonly translateTargetLocale: string;
  readonly translateGlossary: string;
  readonly requestTranslateBatch: (
    items: Array<{ id: string; text: string; context?: DialogueTranslationCardContextMap[string] }>,
    targetLanguage: string,
    operationId: string,
  ) => ReturnType<typeof translateDialogueBatch>;
  readonly setTranslateDraft: Dispatch<SetStateAction<Map<string, string> | null>>;
}): Promise<void> {
  if (collaborationAccessRef.current.locked) return;
  const mutationTicket = captureStudioMutationTicket();
  if (translateBusy) return;
  const items = ocr ? ocr.items : collectDialogueItems(pages);
  if (items.length === 0) {
    setTranslateError(ocr ? ocr.nothingMessage : nothingToTranslateMessage);
    return;
  }
  const chunks = chunkDialogueItemsForTranslation(items, cardContexts ? { contexts: cardContexts } : {});
  setTranslateBusy(true);
  setTranslateError(null);
  setTranslateProgress({ done: 0, total: chunks.length });
  const collected = new Map<string, string>();
  for (const chunk of chunks) {
    const translationItems = chunk.map((it) => ({
      id: it.id,
      text: it.text,
      context: cardContexts && Object.hasOwn(cardContexts, it.id) ? cardContexts[it.id] : undefined,
    }));
    const pendingProvider = pendingTextAiProviderContext();
    const operationId = beginTrackedStudioAiOperation("translation", {
      kind: "text",
      task: "translation",
      provider: pendingProvider.provider,
      model: pendingProvider.model,
      transport: pendingProvider.transport,
      promptVersion: 1,
      prompt: JSON.stringify({
        items: translationItems,
        targetLocale: translateTargetLocale,
        glossary: translateGlossary,
      }),
      references: chunk.slice(0, 24).map((item) => ({ assetId: item.id })),
    });
    const result = await requestTranslateBatch(
      translationItems,
      localeLabel(translateTargetLocale),
      operationId,
    );
    // OCR 초안 번역은 문서를 바꾸지 않으므로 문서가 바뀌어도 계속한다. 편집기가 닫혔거나 협업 잠금이 걸리면(이 청크는
    // 정산을 남길 수 없다) 남은 청크를 보내지 않고, 앞서 정산한 청크의 결과만 넘긴다.
    if (ocr ? !editorMountedRef.current || collaborationAccessRef.current.locked : !canApplyStudioMutation(mutationTicket)) {
      if (editorMountedRef.current) {
        if (ocr && collected.size > 0) ocr.onCollected(collected, translateTargetLocale);
        setTranslateBusy(false);
        setTranslateProgress(null);
      }
      return;
    }
    settleTrackedTextAiOperation(
      operationId,
      result,
      result.ok ? result.data.textProvenance : undefined,
    );
    if (!result.ok) {
      if (ocr && collected.size > 0) ocr.onCollected(collected, translateTargetLocale);
      setTranslateError(result.error);
      setTranslateBusy(false);
      setTranslateProgress(null);
      return;
    }
    for (const entry of result.data.translations) collected.set(entry.id, entry.text);
    setTranslateProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
  }
  if (ocr) ocr.onCollected(collected, translateTargetLocale);
  else setTranslateDraft(collected);
  setTranslateBusy(false);
  setTranslateProgress(null);
}

export async function runStudioStopMacroRecord({
  macroSession, setMacroSession, setAutoActionSet, setAutoActionPlan, setAutoActionStatus,
}: {
  readonly macroSession: StudioMacroSession;
  readonly setMacroSession: Dispatch<SetStateAction<StudioMacroSession>>;
  readonly setAutoActionSet: (next: StudioAutoActionSet) => void;
  readonly setAutoActionPlan: Dispatch<SetStateAction<StudioAutoActionPlan | null>>;
  readonly setAutoActionStatus: Dispatch<SetStateAction<string | null>>;
}): Promise<void> {
  const stopped = stopStudioMacroRecording(macroSession);
  const { studioMacroSessionToAutoActionSet } = await import("../studio-macro-to-auto-actions");
  const actionSet = studioMacroSessionToAutoActionSet(stopped);
  setMacroSession(createStudioMacroSession(stopped.name));
  setAutoActionSet(actionSet);
  setAutoActionPlan(null);
  setAutoActionStatus(
    stopped.commands.length > 0
      ? `매크로 ${stopped.commands.length}단계를 Action Set으로 저장했어요.`
      : "녹음된 단계가 없어 빈 Action Set을 만들었어요.",
  );
}

export async function runStudioUndoBrushDelete({
  pending, productBrushRepository, refreshSavedBrushesFromRepository,
  setPendingBrushDeletes, setPausedBrushDeleteId, announceDrawingShortcut, failureMessage,
}: {
  readonly pending: PendingBrushDelete;
  readonly productBrushRepository: () => Promise<ProductBrushLibraryRepository>;
  readonly refreshSavedBrushesFromRepository: (product: ProductBrushLibraryRepository) => Promise<unknown>;
  readonly setPendingBrushDeletes: Dispatch<SetStateAction<PendingBrushDelete[]>>;
  readonly setPausedBrushDeleteId: Dispatch<SetStateAction<string | null>>;
  readonly announceDrawingShortcut: (message: string) => void;
  readonly failureMessage: string;
}): Promise<void> {
  try {
    const product = await productBrushRepository();
    await product.repository.restore(pending.deleted);
    await refreshSavedBrushesFromRepository(product);
    setPendingBrushDeletes((current) => current.filter((candidate) => candidate.id !== pending.id));
    setPausedBrushDeleteId((current) => (current === pending.id ? null : current));
    announceDrawingShortcut(`“${pending.deleted.brush.name}” 브러시를 복구했어요.`);
  } catch {
    announceDrawingShortcut(failureMessage);
  }
}

export function runStudioFitSelectedToFrame<Ticket>({
  selected, groups, elements, canvasW, canvasH, captureStudioMutationTicket, canApplyStudioMutation, patchEl,
}: {
  readonly selected: El | null | undefined;
  readonly groups: LayerGroup[];
  readonly elements: readonly El[];
  readonly canvasW: number;
  readonly canvasH: number;
  readonly captureStudioMutationTicket: () => Ticket;
  readonly canApplyStudioMutation: (ticket: Ticket) => boolean;
  readonly patchEl: (id: string, patch: Partial<El>) => boolean;
}): void {
  if (!selected || selected.type !== "image" || isEffectivelyLocked(selected, groups)) return;
  const mutationTicket = captureStudioMutationTicket();
  const frame = containingPanel(selected, elements);
  const target = frame
    ? { x: frame.x, y: frame.y, width: frame.width, height: frame.height }
    : { x: 0, y: 0, width: canvasW, height: canvasH };
  if (!canApplyStudioMutation(mutationTicket)) return;
  patchEl(selected.id, coverFitInFrame({ width: selected.width, height: selected.height }, target));
}

export async function runStudioDownloadAiPublicSummary({
  summary, title, ensureSharedDocumentAvailableForExport,
}: {
  readonly summary: unknown;
  readonly title: string;
  readonly ensureSharedDocumentAvailableForExport: () => boolean;
}): Promise<void> {
  if (!ensureSharedDocumentAvailableForExport()) return;
  const { downloadBlob } = await import("../export/studio-export");
  downloadBlob(
    new Blob([JSON.stringify(summary, null, 2)], { type: "application/json;charset=utf-8" }),
    `${(title || "toonstudio").replaceAll(/[^a-zA-Z0-9가-힣_-]+/g, "-")}-ai-summary.json`,
  );
}
