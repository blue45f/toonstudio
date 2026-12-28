import type { StudioComicEditorContext } from "./studio-comic-session-context";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { compileStudioComicArtDirection } from "./studio-comic-creation-settings";
import { studioComicEditorContextIsCurrent } from "./studio-comic-editor-scope";
import { parseCanonPromptBlocks } from "./canon/studio-character-canon-prompt";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import {
  buildStudioCharacterBiblePromptContext,
  type StudioCharacterBible,
} from "../studio-character-bible";
import { scenarioAspectToImageSize } from "../project/page-editor-runtime-contracts";

import {
  generateBackgroundImage,
  generateConsistentCharacterImage,
  generateImageWithRoleReferences,
  isStudioAiConfigured,
  STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS,
  type StudioAiResolvedImageReference,
  type StudioAiResult,
  type StudioAiSettings,
  type StudioTextAiProvenance,
} from "./studio-ai-client";
import {
  appendScenarioImageCandidate,
  compileStudioScenarioImagePromptDirective,
  inspectStudioScenarioImageGeneration,
  planStudioScenarioImageGeneration,
  scenarioImageInputFingerprint,
  scenarioImageReferenceSignature,
  STUDIO_SCENARIO_IMAGE_MAX_REQUESTS_PER_BATCH,
  type StudioScenarioImageGenerationRequest,
} from "./studio-scenario-candidate-workflow";
import { captureStudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";
import { aiErrorText } from "./studio-ai-error-i18n-t4t5-core";
import {
  parseStudioAiRequestedSize,
  studioFreeImageAiProviderContext,
  studioImageAiProviderContext,
  type SettleStudioAiOperationOptions,
  type StudioAiObservableResult,
  type StudioAiPendingOperationInput,
} from "./studio-ai-provenance-recorder";

import type { StudioAiImageReferenceResolution } from "./studio-ai-image-reference-resolution";
import type { StudioAiImageReferenceDocument } from "./studio-ai-image-reference-roles";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { ScenarioPreviewItem } from "../workspace/scenario-layout";
import type { Dispatch, SetStateAction } from "react";

/** 무료 이미지 클라이언트는 키 없이 그릴 때만 쓰므로 스튜디오 진입 그래프에 넣지 않고 그때 불러온다. */
const loadFreeImageClient = () => import("./studio-ai-free-image");

function requiresCompleteScenarioInputs(snapshot: StudioScenarioImageGenerationSnapshot, panel: ScenarioPreviewItem): boolean {
  return Boolean(snapshot.comicContext || panel.worldPlaceSnapshot || parseCanonPromptBlocks(panel.imagePrompt).length > 0);
}

function describeContinuityStates(states: NonNullable<ScenarioPreviewItem["continuity"]>["props"]): string {
  return Object.entries(states ?? {})
    .filter(([name]) => name.trim())
    .map(([name, state]) => state?.trim() ? `${name.trim()} (${state.trim()})` : name.trim())
    .join(", ");
}

function scenarioContinuityAnchors(panel: ScenarioPreviewItem): string {
  const beat = panel.continuity;
  const anchors = [
    ["등장인물", beat?.characterNames?.filter(Boolean).join(", ")],
    ["장소", beat?.location],
    ["시간", beat?.time],
    ["의상", describeContinuityStates(beat?.costumes)],
    ["소품", describeContinuityStates(beat?.props)],
  ].filter(([, value]) => value?.trim()).map(([label, value]) => `${label}: ${value}`).join("\n");
  return anchors ? `[이 컷의 연속성]\n${anchors}` : "";
}

function reviewedCutPrompt(panel: ScenarioPreviewItem, characterContext: string, direction: string): string {
  const continuity = scenarioContinuityAnchors(panel);
  return [
    characterContext && `[캐릭터 바이블 — [고정] 설정 유지]\n${characterContext}`,
    panel.imagePrompt, continuity, direction,
  ].filter(value => value.trim()).join("\n\n");
}

function freeCutPrompt(
  panel: ScenarioPreviewItem,
  characterDescription: string,
  characterContext: string,
  direction: string,
): string {
  const continuity = scenarioContinuityAnchors(panel);
  const characterSection = characterContext
    ? `[캐릭터 바이블 — [고정] 설정 유지]\n${characterContext}`
    : "";
  // 무료 이미지 모델은 앞부분을 가장 잘 따르고 긴 설명은 잘리므로, 이 컷의 장면을 맨 앞에 둔다.
  return [panel.imagePrompt, continuity, characterDescription, direction, characterSection]
    .filter((value) => value.trim().length > 0)
    .join("\n\n");
}

/** StudioPage's scenario preview state — the reviewed scenes the image executors fill in. */
export interface StudioScenarioImageGenerationSnapshot {
  comicContext?: StudioComicEditorContext;
  items: ScenarioPreviewItem[];
  nextCanvasH: number;
  characterDescription: string;
  textAiProvenance: StudioTextAiProvenance | null;
  deviceSession?: import("./studio-ai-comic-composer-handoff").StudioComicDeviceSession;
}

/**
 * Everything the scenario image executors read from the editor. Values are captured per render
 * (the factory is invoked in the component body), refs stay refs — reads inside the async loops
 * intentionally observe the same objects StudioPage mutates.
 */
export interface StudioScenarioImageGenerationContext {
  readonly collaborationAccessRef: { readonly current: { readonly locked: boolean } };
  readonly scenarioAbortControllerRef: { readonly current: AbortController | null };
  readonly scenarioCancelRef: { current: boolean };
  readonly scenarioResult: StudioScenarioImageGenerationSnapshot | null;
  readonly scenarioBusy: boolean;
  readonly scenarioRegeneratingIndex: number | null;
  readonly aiSettings: StudioAiSettings;
  /**
   * 개인 키로 이미지를 그릴 경로(이미지 모델이 있는 이미지 연결)가 있는지. 호스트가 통합 AI 설정으로 판정해 넘기며,
   * 없으면 개인 키 설정이 채워졌는지(텍스트 키만 있어도 참)로 대신한다.
   */
  readonly personalImageConfigured?: boolean;
  /** 개인 이미지 키가 없을 때 쓸 서버 무료 이미지 AI의 모델. 쓸 수 없으면 null이다. */
  readonly freeImageModel: string | null;
  /** 서버 무료 이미지 AI가 캐릭터 참조(FLUX.2 klein)를 받을 수 있으면 그 모델·한도. 없으면 참조 없이 그린다. */
  readonly freeImageReferences: {
    readonly model: string;
    readonly maxReferences: number;
    readonly maxEdge: number;
  } | null;
  readonly scenarioImageReferenceDocument: StudioAiImageReferenceDocument;
  readonly scenarioImageReferenceResolution: StudioAiImageReferenceResolution;
  readonly assetsLoaded: boolean;
  readonly assetsLoading: boolean;
  readonly characterBible: StudioCharacterBible;
  readonly activePage: { readonly id: string };
  readonly captureStudioMutationTicket: () => StudioEditorMutationTicket;
  readonly canApplyStudioMutation: (ticket: StudioEditorMutationTicket) => boolean;
  readonly beginScenarioRequest: () => AbortController;
  readonly finishScenarioRequest: (controller: AbortController) => void;
  readonly beginTrackedStudioAiOperation: (
    scope: string,
    input: Omit<StudioAiPendingOperationInput, "id">
  ) => string;
  readonly settleTrackedStudioAiOperation: (
    operationId: string,
    result: StudioAiObservableResult,
    options?: SettleStudioAiOperationOptions
  ) => void;
  readonly setScenarioBusy: (busy: boolean) => void;
  readonly setScenarioError: (error: string | null) => void;
  readonly setScenarioStageLabel: (label: string | null) => void;
  readonly setScenarioProgress: (
    progress: { done: number; total: number } | null
  ) => void;
  readonly setScenarioResult: Dispatch<
    SetStateAction<StudioScenarioImageGenerationSnapshot | null>
  >;
  readonly setScenarioRegeneratingIndex: (index: number | null) => void;
}

export interface StudioScenarioImageGenerationExecutors {
  readonly executeGenerateScenarioImages: (request?: StudioScenarioImageGenerationRequest, onStarted?: () => void) => Promise<void>;
  readonly executeRegenerateScenarioImage: (index: number) => Promise<void>;
}

/**
 * Scenario image generation executors extracted from StudioPage, with dependencies received
 * through {@link ctx}. Mutation tickets are captured before the first await and revalidated
 * before every state application. A failed replacement keeps the previously reviewed image.
 */
export function createStudioScenarioImageGenerationExecutors(
  ctx: StudioScenarioImageGenerationContext,
): StudioScenarioImageGenerationExecutors {
  const {
    collaborationAccessRef,
    scenarioAbortControllerRef,
    scenarioCancelRef,
    scenarioResult,
    scenarioBusy,
    scenarioRegeneratingIndex,
    aiSettings,
    personalImageConfigured = isStudioAiConfigured(aiSettings),
    freeImageModel,
    freeImageReferences,
    scenarioImageReferenceDocument,
    scenarioImageReferenceResolution,
    assetsLoaded,
    assetsLoading,
    characterBible,
    activePage,
    captureStudioMutationTicket,
    canApplyStudioMutation,
    beginScenarioRequest,
    finishScenarioRequest,
    beginTrackedStudioAiOperation,
    settleTrackedStudioAiOperation,
    setScenarioBusy,
    setScenarioError,
    setScenarioStageLabel,
    setScenarioProgress,
    setScenarioResult,
    setScenarioRegeneratingIndex,
  } = ctx;

  function previewCharacterReference(dataUrl: string): StudioAiResolvedImageReference {
    return {
      referenceId: "scenario-preview-character-reference",
      role: "character",
      dataUrl,
      label: "앞 장면 캐릭터 연속성",
      guidance: "앞 장면의 인물 정체성만 유지합니다.",
    };
  }

  function scenarioRoleReferencesForRequest(
    previewCharacterDataUrl: string | null
  ): readonly StudioAiResolvedImageReference[] {
    if (scenarioImageReferenceResolution.references.length === 0) return [];
    if (
      scenarioImageReferenceResolution.hasCharacterReference
      || !previewCharacterDataUrl
    ) {
      return scenarioImageReferenceResolution.references;
    }
    return [
      previewCharacterReference(previewCharacterDataUrl),
      ...scenarioImageReferenceResolution.references,
    ];
  }

  /**
   * 무료 참조 생성(FLUX.2 klein)에 보낼 참조. 참조 팩이 없어도 앞 장면 이미지를 캐릭터 연속성 참조로 쓰고,
   * 일반 요청은 모델 한도에서 캐릭터 참조를 우선한다. 확정 기준이 있는 컷은 전체 참조를 검증 경계로 넘긴다.
   */
  function freeImageRoleReferences(
    previewCharacterDataUrl: string | null,
    preserveAll = false,
  ): readonly StudioAiResolvedImageReference[] {
    if (!freeImageReferences) return [];
    const roleReferences = scenarioRoleReferencesForRequest(previewCharacterDataUrl);
    const candidates = roleReferences.length > 0 || !previewCharacterDataUrl
      ? roleReferences
      : [previewCharacterReference(previewCharacterDataUrl)];
    const ordered = [
      ...candidates.filter((reference) => reference.role === "character"),
      ...candidates.filter((reference) => reference.role !== "character"),
    ];
    return scenarioResult?.comicContext || preserveAll ? ordered : ordered.slice(0, freeImageReferences.maxReferences);
  }

  async function contextError(snapshot: StudioScenarioImageGenerationSnapshot, panels = snapshot.items): Promise<string | null> {
    if (!studioComicEditorContextIsCurrent(snapshot.comicContext)) return "편집 계정이나 작품이 바뀌었어요. 현재 원고에서 제작을 다시 열어 주세요.";
    if (snapshot.comicContext) {
      const error = await (await import("./studio-comic-request-authorization")).studioComicRequestAuthorizationError(snapshot.comicContext);
      if (error) return error;
    }
    if (!panels.some(panel => requiresCompleteScenarioInputs(snapshot, panel)) || personalImageConfigured || !scenarioImageReferenceDocument.references.length) return null;
    if (!freeImageReferences) return "선택한 참조를 받을 이미지 연결이 없어요. 참조를 유지하려면 이미지 연결을 확인해 주세요.";
    if (scenarioImageReferenceDocument.references.length > freeImageReferences.maxReferences) return `이 이미지 연결은 참조를 ${freeImageReferences.maxReferences}개까지 받아요. 참조를 줄인 뒤 다시 시도해 주세요.`;
    return null;
  }

  async function executeGenerateScenarioImages(request: StudioScenarioImageGenerationRequest = {}, onStarted?: () => void) {
    if (collaborationAccessRef.current.locked) return;
    if (scenarioAbortControllerRef.current) return;
    const mutationTicket = captureStudioMutationTicket();
    const authScope = captureStudioComicAuthScope();
    const snapshot = scenarioResult;
    const isCurrent = () => studioComicAuthScopeIsCurrent(authScope) && canApplyStudioMutation(mutationTicket) && studioComicEditorContextIsCurrent(snapshot?.comicContext);
    // 개인 이미지 키가 없으면 서버 무료 이미지 AI(1024×1024)로 그린다. 서버가 캐릭터 참조를 받으면 참조도 보낸다.
    const useFreeImage = !personalImageConfigured;
    const usesReferencePack = !useFreeImage || freeImageReferences !== null;
    if (!snapshot || scenarioBusy || scenarioRegeneratingIndex !== null || (useFreeImage && freeImageModel === null)) return;
    if (
      usesReferencePack
      && scenarioImageReferenceDocument.references.length > 0
      && (!assetsLoaded || assetsLoading)
    ) {
      setScenarioError(aiErrorText("studio.aiError.scenarioImage.referenceAssetsLoading", "AI 참조 소재를 불러오는 중이에요. 잠시 뒤 다시 시도해 주세요."));
      return;
    }
    if (
      !useFreeImage
      && scenarioImageReferenceDocument.references.length
      > STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxImages
    ) {
      setScenarioError(aiErrorText("studio.aiError.scenarioImage.referenceLimitExceeded", { count: STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxImages }, "AI 이미지 참조는 최대 {count}개까지 사용할 수 있어요. 참조 팩에서 일부를 제거해 주세요."));
      return;
    }
    if (usesReferencePack && scenarioImageReferenceResolution.missing.length > 0) {
      setScenarioError(aiErrorText("studio.aiError.scenarioImage.referenceAssetsMissing", { count: scenarioImageReferenceResolution.missing.length }, "연결된 AI 참조 소재 {count}개를 찾을 수 없어요. 참조 팩에서 제거하거나 소재를 다시 추가해 주세요."));
      return;
    }
    const generationPreflight = inspectStudioScenarioImageGeneration(snapshot.items, request);
    if (!generationPreflight.withinLimit) {
      setScenarioError(aiErrorText("studio.aiError.scenarioImage.batchLimitExceeded", { count: STUDIO_SCENARIO_IMAGE_MAX_REQUESTS_PER_BATCH }, "한 번에 최대 {count}개까지 생성할 수 있어요. 선택 컷 또는 후보 수를 줄여 나눠 생성해 주세요."));
      return;
    }
    const tasks = planStudioScenarioImageGeneration(snapshot.items, request);
    if (tasks.length === 0) return;
    const blocked = await contextError(snapshot, tasks.map(task => snapshot.items[task.index]));
    if (!isCurrent()) return;
    if (blocked) { setScenarioError(blocked); return; }
    if (scenarioAbortControllerRef.current || !canApplyStudioMutation(mutationTicket)) return;
    const referenceSignature = scenarioImageReferenceSignature(
      scenarioImageReferenceDocument.references
    );

    scenarioCancelRef.current = false;
    const controller = beginScenarioRequest();
    const stopAuthWatch = abortOnStudioComicAuthScopeChange(authScope, controller);
    setScenarioBusy(true);
    setScenarioError(null);
    setScenarioStageLabel(useFreeImage
      ? freeImageReferences
        ? "무료 이미지 AI로 장면 이미지 생성 중 · 캐릭터 참조와 앞 장면을 이어 1024×1024"
        : "무료 이미지 AI로 장면 이미지 생성 중 · 참조 이미지 없이 1024×1024"
      : `검토한 장면 이미지 생성 중 · ${tasks[0]?.qualityLabel ?? "균형 제작"}`);
    setScenarioProgress({ done: 0, total: tasks.length });
    let continuityReferenceDataUrl = snapshot.comicContext?.cover ? null : snapshot.items.find((item) => item.imageDataUrl)?.imageDataUrl ?? null;
    let currentCutIndex: number | null = null;
    let firstSuccessForCurrentCut: string | null = null;
    try {
      const generationBatchId = createSecureRandomUuid("페이지 제작 기록에 필요한 식별자를 만들 수 없어요. 기존 후보는 보존했어요.");
      const characterContext = [buildStudioCharacterBiblePromptContext(characterBible, 4_000), compileStudioComicArtDirection(snapshot.comicContext?.creationSettings?.artStyleId)].filter(Boolean).join("\n\n");
      const freeClient = useFreeImage ? await loadFreeImageClient() : null;
      if (!isCurrent()) return;
      onStarted?.();
      const batchTranslationCache = new Map<string, string>();
      let batchChatAttempted = false;
      if (
        freeClient
        && tasks.length > 1
        && typeof freeClient.translateFreeImageBatchPrompts === "function"
      ) {
        const preloopPrompts = tasks
          .map((task) => {
            const panel = snapshot.items[task.index];
            if (!panel || snapshot.comicContext || panel.worldPlaceSnapshot) return "";
            return freeCutPrompt(panel, snapshot.characterDescription, characterContext, task.promptDirective);
          })
          .filter((prompt) => /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(prompt));
        if (preloopPrompts.length > 0) {
          batchChatAttempted = true;
          const translated = await freeClient.translateFreeImageBatchPrompts(preloopPrompts, controller.signal);
          if (!isCurrent() || controller.signal.aborted || scenarioCancelRef.current) return;
          for (const [source, target] of translated) {
            batchTranslationCache.set(source, target);
          }
        }
      }
      for (let taskIndex = 0; taskIndex < tasks.length; taskIndex++) {
        if (scenarioCancelRef.current || controller.signal.aborted || !isCurrent()) break;
        const task = tasks[taskIndex];
        const index = task.index;
        if (currentCutIndex !== index) {
          continuityReferenceDataUrl ??= firstSuccessForCurrentCut;
          currentCutIndex = index;
          firstSuccessForCurrentCut = null;
        }
        const panel = snapshot.items[index];
        const preserveInputs = requiresCompleteScenarioInputs(snapshot, panel);
        const references = useFreeImage ? freeImageRoleReferences(continuityReferenceDataUrl, preserveInputs) : scenarioRoleReferencesForRequest(continuityReferenceDataUrl);
        const prepared = snapshot.comicContext || panel.worldPlaceSnapshot ? await (await import("./world/studio-comic-world-image-request")).prepareStudioComicWorldImageRequest({
          panel, comicContext: snapshot.comicContext, signal: controller.signal,
          references,
          previewCharacterReference: !useFreeImage && continuityReferenceDataUrl ? previewCharacterReference(continuityReferenceDataUrl) : undefined,
          referenceLimit: useFreeImage ? freeImageReferences?.maxReferences ?? 0 : STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxImages,
        }) : { panel, references, worldReferenceIds: [] };
        if (!isCurrent() || controller.signal.aborted || scenarioCancelRef.current) break;
        const authorizationError = snapshot.comicContext ? await contextError(snapshot) : null;
        if (!isCurrent() || controller.signal.aborted || scenarioCancelRef.current) break;
        if (authorizationError) throw new Error(authorizationError);
        let imageResult: StudioAiResult<{ dataUrl: string }>;
        const reviewedImagePrompt = reviewedCutPrompt(prepared.panel, characterContext, task.promptDirective);
        const roleReferences = prepared.references;
        const usesRoleReferences = roleReferences.length > 0;
        const provider = useFreeImage
          ? studioFreeImageAiProviderContext(usesRoleReferences ? freeImageReferences?.model : freeImageModel)
          : studioImageAiProviderContext(aiSettings);
        const requestProvenance = captureStudioAiGeneratedAssetProvenance(provider, "generated");
        const usesPreviewReference = !useFreeImage && Boolean(continuityReferenceDataUrl);
        const hasCharacterAnchor = useFreeImage
          ? roleReferences.some((reference) => reference.role === "character")
          : scenarioImageReferenceResolution.hasCharacterReference || usesPreviewReference;
        const usesReference = usesRoleReferences || usesPreviewReference;
        const requestPrompt = useFreeImage
          ? freeCutPrompt(prepared.panel, snapshot.characterDescription, characterContext, task.promptDirective)
          : hasCharacterAnchor
            ? reviewedImagePrompt
            : [snapshot.characterDescription, reviewedImagePrompt]
                .filter((value) => value.trim().length > 0)
                .join(", ");
        const batchTranslationOptions = useFreeImage && tasks.length > 1
          ? {
              translationCache: batchTranslationCache,
              skipTranslation: batchChatAttempted,
            }
          : {};
        if (useFreeImage && tasks.length > 1 && /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(requestPrompt)) {
          batchChatAttempted = true;
        }
        const trackedReferenceAssetIds = useFreeImage
          ? roleReferences.map((reference) => reference.referenceId)
          : [
              ...scenarioImageReferenceResolution.trackingAssetIds,
              ...prepared.worldReferenceIds,
              ...(!scenarioImageReferenceResolution.hasCharacterReference && usesPreviewReference
                ? ["scenario-preview-character-reference"]
                : []),
            ];
        const operationId = beginTrackedStudioAiOperation("scenario-image", {
          kind: "image",
          task: usesReference
            ? hasCharacterAnchor
              ? "character-image"
              : "image-edit"
            : "background-image",
          provider: provider.provider,
          model: provider.model,
          transport: provider.transport,
          promptVersion: 1,
          prompt: requestPrompt,
          target: { pageId: activePage.id },
          ...(usesReference
            ? {
                references: trackedReferenceAssetIds.map((assetId) => ({ assetId })),
              }
            : {
                requestedSize: parseStudioAiRequestedSize(
                  useFreeImage ? "1024x1024" : scenarioAspectToImageSize(panel.aspect)
                ),
                references: [],
              }),
        });
        if (freeClient && usesRoleReferences && freeImageReferences) {
          imageResult = await freeClient.generateFreeServerReferenceImage(requestPrompt, roleReferences, {
            signal: controller.signal,
            maxReferences: freeImageReferences.maxReferences,
            maxEdge: freeImageReferences.maxEdge, requireAllReferences: preserveInputs,
            ...batchTranslationOptions,
          });
        } else if (freeClient) {
          imageResult = await freeClient.generateFreeServerBackgroundImage(requestPrompt, {
            signal: controller.signal,
            preservePrompt: preserveInputs,
            ...batchTranslationOptions,
          });
        } else if (usesRoleReferences) {
          imageResult = await generateImageWithRoleReferences(
            aiSettings,
            roleReferences,
            requestPrompt,
            { signal: controller.signal }
          );
        } else if (continuityReferenceDataUrl) {
          imageResult = await generateConsistentCharacterImage(
            aiSettings,
            continuityReferenceDataUrl,
            reviewedImagePrompt,
            { signal: controller.signal }
          );
        } else {
          imageResult = await generateBackgroundImage(
            aiSettings,
            requestPrompt,
            { size: scenarioAspectToImageSize(panel.aspect), signal: controller.signal }
          );
        }
        if (!isCurrent()) break;
        settleTrackedStudioAiOperation(operationId, imageResult, {
          aborted: !imageResult.ok && controller.signal.aborted,
          target: { pageId: activePage.id },
        });
        if (controller.signal.aborted || scenarioCancelRef.current) break;

        if (imageResult.ok) {
          const dataUrl = imageResult.data.dataUrl;
          firstSuccessForCurrentCut ??= dataUrl;
          setScenarioResult((previous) =>
            previous && isCurrent()
              ? {
                  ...previous,
                  items: previous.items.map((item, itemIndex) =>
                    itemIndex === index
                      ? appendScenarioImageCandidate(item, {
                          id: operationId,
                          generationBatchId: `${generationBatchId}:${task.variant}`,
                          imageDataUrl: dataUrl,
                          imageProvenance: requestProvenance,
                          inputFingerprint: scenarioImageInputFingerprint(
                            panel,
                            referenceSignature
                          ),
                          createdAt: requestProvenance.createdAt,
                          qualityProfile: task.qualityProfile,
                          variationStrategy: task.variationStrategy,
                          variationLabel: task.variationLabel,
                        })
                      : item
                  ),
                }
              : previous
          );
        } else {
          setScenarioResult((previous) =>
            previous && isCurrent()
              ? {
                  ...previous,
                  items: previous.items.map((item, itemIndex) =>
                    itemIndex === index ? { ...item, imageError: imageResult.error } : item
                  ),
                }
              : previous
          );
          // 무료 이미지의 하루 장수 소진·로그인 필요는 남은 컷도 같은 이유로 실패하므로 더 보내지 않고 이유를 알린다.
          if (useFreeImage && (imageResult.code === "free_exhausted" || imageResult.code === "login_required")) {
            setScenarioError(imageResult.error);
            break;
          }
        }
        setScenarioProgress({ done: taskIndex + 1, total: tasks.length });
      }
    } catch (cause) {
      if (isCurrent() && !controller.signal.aborted) setScenarioError(cause instanceof Error ? cause.message : "장소·참조를 확인하지 못해 생성을 중단했어요. 원고와 기존 후보는 보존했어요.");
    } finally {
      stopAuthWatch();
      if (scenarioAbortControllerRef.current === controller) { setScenarioBusy(false); setScenarioStageLabel(null); }
      finishScenarioRequest(controller);
    }
  }

  async function executeRegenerateScenarioImage(index: number) {
    if (collaborationAccessRef.current.locked) return;
    if (scenarioAbortControllerRef.current) return;
    const mutationTicket = captureStudioMutationTicket();
    const authScope = captureStudioComicAuthScope();
    const snapshot = scenarioResult;
    const isCurrent = () => studioComicAuthScopeIsCurrent(authScope) && canApplyStudioMutation(mutationTicket) && studioComicEditorContextIsCurrent(snapshot?.comicContext);
    const panel = snapshot?.items[index];
    const useFreeImage = !personalImageConfigured;
    const usesReferencePack = !useFreeImage || freeImageReferences !== null;
    if (
      !snapshot
      || !panel
      || scenarioBusy
      || scenarioRegeneratingIndex !== null
      || (useFreeImage && freeImageModel === null)
    ) {
      return;
    }
    if (
      usesReferencePack
      && scenarioImageReferenceDocument.references.length > 0
      && (!assetsLoaded || assetsLoading)
    ) {
      setScenarioError(aiErrorText("studio.aiError.scenarioImage.referenceAssetsLoading", "AI 참조 소재를 불러오는 중이에요. 잠시 뒤 다시 시도해 주세요."));
      return;
    }
    if (
      !useFreeImage
      && scenarioImageReferenceDocument.references.length
      > STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxImages
    ) {
      setScenarioError(aiErrorText("studio.aiError.scenarioImage.referenceLimitExceeded", { count: STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxImages }, "AI 이미지 참조는 최대 {count}개까지 사용할 수 있어요. 참조 팩에서 일부를 제거해 주세요."));
      return;
    }
    if (usesReferencePack && scenarioImageReferenceResolution.missing.length > 0) {
      setScenarioError(aiErrorText("studio.aiError.scenarioImage.referenceAssetsMissing", { count: scenarioImageReferenceResolution.missing.length }, "연결된 AI 참조 소재 {count}개를 찾을 수 없어요. 참조 팩에서 제거하거나 소재를 다시 추가해 주세요."));
      return;
    }
    const referenceSignature = scenarioImageReferenceSignature(
      scenarioImageReferenceDocument.references
    );
    const blocked = await contextError(snapshot, [panel]);
    if (!isCurrent()) return;
    if (blocked) { setScenarioError(blocked); return; }
    if (scenarioAbortControllerRef.current || !canApplyStudioMutation(mutationTicket)) return;
    const controller = beginScenarioRequest();
    const stopAuthWatch = abortOnStudioComicAuthScopeChange(authScope, controller);
    setScenarioRegeneratingIndex(index);
    setScenarioError(null);
    setScenarioResult((previous) =>
      previous
        ? {
            ...previous,
            items: previous.items.map((item, itemIndex) =>
              itemIndex === index ? { ...item, imageError: undefined } : item
            ),
          }
        : previous
    );
    const referenceImageDataUrl =
      snapshot.items.find((item, itemIndex) => itemIndex !== index && item.imageDataUrl)?.imageDataUrl ?? null;
    try {
      const freeClient = useFreeImage ? await loadFreeImageClient() : null;
      const preserveInputs = requiresCompleteScenarioInputs(snapshot, panel);
      const references = useFreeImage ? freeImageRoleReferences(referenceImageDataUrl, preserveInputs) : scenarioRoleReferencesForRequest(referenceImageDataUrl);
      const prepared = snapshot.comicContext || panel.worldPlaceSnapshot ? await (await import("./world/studio-comic-world-image-request")).prepareStudioComicWorldImageRequest({
        panel, comicContext: snapshot.comicContext, signal: controller.signal,
        references,
        previewCharacterReference: !useFreeImage && referenceImageDataUrl ? previewCharacterReference(referenceImageDataUrl) : undefined,
        referenceLimit: useFreeImage ? freeImageReferences?.maxReferences ?? 0 : STUDIO_AI_ROLE_REFERENCE_REQUEST_LIMITS.maxImages,
      }) : { panel, references, worldReferenceIds: [] };
      if (!isCurrent() || controller.signal.aborted) return;
      const authorizationError = snapshot.comicContext ? await contextError(snapshot) : null;
      if (!isCurrent() || controller.signal.aborted) return;
      if (authorizationError) throw new Error(authorizationError);
      const characterContext = [buildStudioCharacterBiblePromptContext(characterBible, 4_000), compileStudioComicArtDirection(snapshot.comicContext?.creationSettings?.artStyleId)].filter(Boolean).join("\n\n");
      const defaultRecipe = compileStudioScenarioImagePromptDirective();
      const reviewedImagePrompt = reviewedCutPrompt(prepared.panel, characterContext, defaultRecipe.promptDirective);
      const roleReferences = prepared.references;
      const usesRoleReferences = roleReferences.length > 0;
      const provider = useFreeImage
        ? studioFreeImageAiProviderContext(usesRoleReferences ? freeImageReferences?.model : freeImageModel)
        : studioImageAiProviderContext(aiSettings);
      const requestProvenance = captureStudioAiGeneratedAssetProvenance(provider, "generated");
      const usesPreviewReference = !useFreeImage && Boolean(referenceImageDataUrl);
      const hasCharacterAnchor = useFreeImage
        ? roleReferences.some((reference) => reference.role === "character")
        : scenarioImageReferenceResolution.hasCharacterReference || usesPreviewReference;
      const usesReference = usesRoleReferences || usesPreviewReference;
      const requestPrompt = useFreeImage
        ? freeCutPrompt(prepared.panel, snapshot.characterDescription, characterContext, defaultRecipe.promptDirective)
        : hasCharacterAnchor
          ? reviewedImagePrompt
          : [snapshot.characterDescription, reviewedImagePrompt]
              .filter((value) => value.trim().length > 0)
              .join(", ");
      const trackedReferenceAssetIds = useFreeImage
        ? roleReferences.map((reference) => reference.referenceId)
        : [
            ...scenarioImageReferenceResolution.trackingAssetIds,
            ...prepared.worldReferenceIds,
            ...(!scenarioImageReferenceResolution.hasCharacterReference && usesPreviewReference
              ? ["scenario-preview-character-reference"]
              : []),
          ];
      const operationId = beginTrackedStudioAiOperation("scenario-image", {
        kind: "image",
        task: usesReference
          ? hasCharacterAnchor
            ? "character-image"
            : "image-edit"
          : "background-image",
        provider: provider.provider,
        model: provider.model,
        transport: provider.transport,
        promptVersion: 1,
        prompt: requestPrompt,
        target: { pageId: activePage.id },
        ...(usesReference
          ? {
              references: trackedReferenceAssetIds.map((assetId) => ({ assetId })),
            }
          : {
              requestedSize: parseStudioAiRequestedSize(
                useFreeImage ? "1024x1024" : scenarioAspectToImageSize(panel.aspect)
              ),
              references: [],
            }),
      });
      const imageResult = freeClient && usesRoleReferences && freeImageReferences
        ? await freeClient.generateFreeServerReferenceImage(requestPrompt, roleReferences, {
            signal: controller.signal,
            maxReferences: freeImageReferences.maxReferences,
            maxEdge: freeImageReferences.maxEdge, requireAllReferences: preserveInputs,
          })
        : freeClient
        ? await freeClient.generateFreeServerBackgroundImage(requestPrompt, { signal: controller.signal, preservePrompt: preserveInputs })
        : usesRoleReferences
        ? await generateImageWithRoleReferences(aiSettings, roleReferences, requestPrompt, {
            signal: controller.signal,
          })
        : referenceImageDataUrl
          ? await generateConsistentCharacterImage(aiSettings, referenceImageDataUrl, reviewedImagePrompt, {
              signal: controller.signal,
            })
          : await generateBackgroundImage(
              aiSettings,
              requestPrompt,
              { size: scenarioAspectToImageSize(panel.aspect), signal: controller.signal }
            );
      if (!isCurrent()) return;
      settleTrackedStudioAiOperation(operationId, imageResult, {
        aborted: !imageResult.ok && controller.signal.aborted,
        target: { pageId: activePage.id },
      });
      if (controller.signal.aborted) return;
      setScenarioResult((previous) =>
        previous && isCurrent()
          ? {
              ...previous,
              items: previous.items.map((item, itemIndex) =>
                itemIndex === index
                  ? imageResult.ok
                    ? appendScenarioImageCandidate(item, {
                      id: operationId,
                      generationBatchId: operationId,
                      imageDataUrl: imageResult.data.dataUrl,
                      imageProvenance: requestProvenance,
                      inputFingerprint: scenarioImageInputFingerprint(
                        panel,
                        referenceSignature
                      ),
                      createdAt: requestProvenance.createdAt,
                      qualityProfile: "balanced",
                      variationStrategy: "directorial",
                      variationLabel: defaultRecipe.variationLabel,
                    })
                    // The failed attempt belongs in the operation ledger. The reviewed image,
                    // alternatives and approval remain authoritative until a replacement succeeds.
                    : { ...item, imageError: imageResult.error }
                  : item
              ),
            }
          : previous
      );
    } catch (cause) {
      if (isCurrent() && !controller.signal.aborted) setScenarioError(cause instanceof Error ? cause.message : "장소·참조를 확인하지 못해 생성을 중단했어요. 기존 후보는 보존했어요.");
    } finally {
      stopAuthWatch();
      if (scenarioAbortControllerRef.current === controller) setScenarioRegeneratingIndex(null);
      finishScenarioRequest(controller);
    }
  }

  return { executeGenerateScenarioImages, executeRegenerateScenarioImage };
}
