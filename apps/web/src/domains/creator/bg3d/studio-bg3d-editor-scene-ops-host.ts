"use no memo";
import type { StudioBg3dEditorHostBag, StudioBg3dImmediateHistoryOptions, StudioBg3dTemplateSource } from "./studio-bg3d-editor-host-bag";
import { rememberHistorySelection, restoreHistorySelection } from "./studio-bg3d-history-selection";
import type { StudioBg3dTemplateOrganizerCommand } from "./studio-bg3d-template-organizer-runtime";
// 렌더마다 같은 호스트 객체에 새 상태를 채운다. 참조를 기준으로 캐시하면 탭 전환이 화면에 반영되지 않는다.
import { persistTemporaryStudioModels, SESSION_MODEL_STORAGE_NOTICE } from "./studio-bg3d-session-model-storage";
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import type { BgCustomModelInstance, BgPrimitive, BgPrimitiveKind, StudioBg3dCameraSettings, StudioBg3dHistorySnapshot, StudioBg3dProceduralInsertionPlan, StudioBg3dRoomSpec, StudioBg3dSceneDocument, StudioBg3dSceneRemovalSuccess } from "./studio-bg3d-editor-runtime-bindings";
import { commitGradeRoutedHistoryTransition, ensureStudio3dGradeHistory, stepUnifiedStudio3dHistory } from "./studio-bg3d-grade-history-bridge";
import { applyStudio3dCommand } from "./studio-bg3d-grade-plates";
import { captureStudio3dPlatesFromAdapter } from "./studio-bg3d-grade-plates-production";
import { assignUniqueNamesToDuplicatedBatch, nameNewStudioBg3dPrimitive } from "./studio-bg3d-instance-naming";
import { stageFloorMovingIds } from "./studio-stage-floor-contact";
import { planStudioBg3dSelectionNudge, type StageNudgeAxis } from "./studio-bg3d-selection-nudge";
import { blockStageHeldArtwork, conflictsWithHeldArtwork } from "./studio-stage-held-artwork-edit";
import { stageHeldPropNudgeIssue, stageLiveSelectionIssue, stageSelectionNotice } from "./studio-stage-selection";
import { releaseStageArm } from "./studio-stage-hand-prop-pose";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { isStudioBg3dSceneEditReady } from "./studio-bg3d-scene-edit-readiness";
import { finishStageCharacterGesture } from "./studio-bg3d-character-gesture";
import { resolveLinkedCloneRootId } from "./studio-bg3d-linked-clones";
import { hasStageFormationChange, planStageFormationModels } from "./studio-stage-formation";
import type { StudioBg3dSharedPlacementChange } from "./studio-bg3d-shared-stage-editor-session";
import { commitStudioBg3dHistoryTransition, readStudioBg3dSharedPlacementStep, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory } from "./studio-bg3d-history-command-adapter";
import {
  type StudioBg3dTemplateInstance,
  allocateStudioBg3dTemplateInstanceNodeIds,
  collectStudioBg3dTemplateInstances,
  orderStudioBg3dHierarchySelectionRootsFirst,
  resolveStudioBg3dDuplicateHierarchyPatch,
  resolveStudioBg3dDuplicateModelSource,
  resolveStudioBg3dTemplateSourceByKey,
} from "./studio-bg3d-template-instance";
import { readStudioBg3dTemplateStaticModelWorldBounds } from "./studio-bg3d-template-organizer-bounds";
import { formatNumber } from "@/shared/lib/format";
import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";
import { createStudioBg3dGeneratedPartsCommand } from "./studio-bg3d-generated-parts-command";
import { hasStudioBg3dTemplateContent, prepareStudioBg3dTemplateSave } from "./studio-bg3d-measurement-template";
import type { StudioBg3dRuntimeToDocumentResult } from "./studio-bg3d-scene-runtime";

export function attachStudioBg3dEditorSceneOpsHost(h: StudioBg3dEditorHostBag) {
  const {
    useRef, COMPOSITE_PRESETS, instantiateCompositePreset, cloneBgCustomModelInstances,
    duplicateBgCustomModelInstance, clonePrimitives, createPrimitive, duplicatePrimitive, BG_SCENE_TEMPLATES,
    instantiateSceneTemplate, readStudioBg3dObjectWorldBounds, applyOrDeferStudioBg3dHistoryCamera,
    deriveStudioBg3dGlbValidationPolicy, createStudioBg3dHistorySnapshot, studioBg3dHistoryDocumentAtView,
    studioBg3dModalOperationCoordinator, isStudioBg3dPhysicsTransientPhase,
    calculateStudioBg3dProceduralSceneUsage, getStudioBg3dProceduralStarterAsset,
    planStudioBg3dProceduralStarterInsertion, clampStudioBg3dRoomSpec, getStudioBg3dRoomPreset,
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES, deleteBg3dTemplate,
    saveBg3dTemplate, primitives, selectedIds, setSelectedIds, isTransforming, setIsTransforming, isCapturing,
    error, setError, canUndo, setCanUndo, canRedo, setCanRedo, isBatchRenderingShots, roomBuilderSpec,
    setRoomBuilderSpec, customModels, modelLibrary, isUploadingModel, isRestoringScene, templateLibrary,
    setTemplateLibrary, setTemplateLibraryStatus, setTemplateLibraryNotice, isSavingTemplate,
    setIsSavingTemplate, applyingTemplateId, sceneBaseDocument, captureRef, viewportApiRef,
    pendingInitialCameraRef, primitiveObjectsRef, modelRootCacheRef, attachmentByStorageModelIdRef,
    modalAssetSessionRef, ltInsertSceneEpochRef, physicsPhaseRef, physicsRuntimeSourceRef,
    replaceCanonicalDocumentState, isModalAssetSessionCurrent, historyRef, historyIndexRef,
    historyCommandTimelineRef, deviceQuality, physicsInteractionLocked, proceduralStarterDisabledReason,
    placementActive,
  } = readStudioBg3dEditorBindings(R, h);

  const generateId = () => "template-" + Math.random().toString(36).substring(2, 15);

  h.generateId = generateId;
  const handleSaveSceneAsTemplate = async (): Promise<boolean> => {
    if (
      applyingTemplateId !== null ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    ) return false;
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return false;
    let adapted: StudioBg3dRuntimeToDocumentResult;
    try {
      const snapshot = physicsRuntimeSourceRef.current;
      if (!hasStudioBg3dTemplateContent(snapshot)) return false;
      adapted = prepareStudioBg3dTemplateSave({
        snapshot,
        camera: viewportApiRef.current?.readView() ?? snapshot.document.camera,
        attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
      });
    } catch {
      setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.losslessSourceUnavailable", "현재 장면을 손실 없는 템플릿 원본으로 만들 수 없어요. 문제가 있는 도형이나 모델을 확인해 주세요."));
      return false;
    }
    setIsSavingTemplate(true);
    try {
      const saved = await persistTemporaryStudioModels(customModels, attachmentByStorageModelIdRef.current);
      if (!isModalAssetSessionCurrent(session)) return false;
      if (!saved) { setError(SESSION_MODEL_STORAGE_NOTICE); return false; }
      const templateName = `내 소재 ${new Date().toLocaleDateString()}`;
      const entries = await saveBg3dTemplate({
        id: generateId(),
        name: templateName,
        createdAt: Date.now(),
        document: adapted.document,
      });
      if (!isModalAssetSessionCurrent(session)) return false;
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setTemplateLibrary(entries);
        setTemplateLibraryStatus("ready");
        setTemplateLibraryNotice(null);
        setError(null);
      });
      return true;
    } catch (err) {
      console.error(err);
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.templateSaveFailed", "현재 장면 템플릿을 저장하지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요."));
      });
      return false;
    } finally {
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setIsSavingTemplate(false);
      });
    }
  };
  h.handleSaveSceneAsTemplate = handleSaveSceneAsTemplate;
  const handleDeleteTemplate = async (id: string) => {
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return;
    try {
      const entries = await deleteBg3dTemplate(id);
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setTemplateLibrary(entries);
        setTemplateLibraryStatus("ready");
        setTemplateLibraryNotice(null);
      });
    } catch (err) {
      console.error(err);
      studioBg3dModalOperationCoordinator.commitIfCurrent(session, () => {
        setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.templateDeleteFailed", "템플릿을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요."));
      });
    }
  };
  h.handleDeleteTemplate = handleDeleteTemplate;
  const commandHistoryRefs = { historyRef, historyIndexRef, historyCommandTimelineRef };
  if (!h.gradeHistoryRef) h.gradeHistoryRef = { current: null };
  const gradeHistoryRef = h.gradeHistoryRef;
  function commitImmediateHistoryTransition(
    nextPrimitives: readonly BgPrimitive[],
    nextCustomModels: readonly BgCustomModelInstance[],
    nextDocument: StudioBg3dSceneDocument,
    beforeOverride?: StudioBg3dHistorySnapshot,
    options: StudioBg3dImmediateHistoryOptions = {},
  ): void {
    if (!historyRef && !historyCommandTimelineRef) return;
    if (h.sharedCharacters?.length && conflictsWithHeldArtwork(h, physicsRuntimeSourceRef.current, {
      primitives: nextPrimitives, customModels: nextCustomModels, document: nextDocument,
    })) return;
    const liveView = viewportApiRef.current?.readView() ?? sceneBaseDocument.camera;
    const rawBefore = beforeOverride ?? createStudioBg3dHistorySnapshot({
      primitives,
      customModels,
      document: sceneBaseDocument,
    });
    const before: StudioBg3dHistorySnapshot = {
      ...rawBefore,
      document: options.preserveBeforeCamera
        ? rawBefore.document
        : studioBg3dHistoryDocumentAtView(rawBefore.document, liveView),
    };
    const commandChangesCamera = options.preserveBeforeCamera || JSON.stringify(nextDocument.camera) !==
      JSON.stringify(sceneBaseDocument.camera);
    const after = createStudioBg3dHistorySnapshot({
      primitives: nextPrimitives,
      customModels: nextCustomModels,
      document: commandChangesCamera
        ? nextDocument
        : studioBg3dHistoryDocumentAtView(nextDocument, liveView),
    });
    rememberHistorySelection(after, h, options.selectionAfter);
    const receipt = commitStudioBg3dHistoryTransition(commandHistoryRefs, {
      before,
      after,
      commandId: options.commandId,
      label: options.label,
      source: options.source,
    });
    setCanUndo?.(receipt.canUndo);
    setCanRedo?.(receipt.canRedo);
  }
  h.commitImmediateHistoryTransition = commitImmediateHistoryTransition;
  const historyReady = () => isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])
    && !isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current);
  // 가져온 모델의 축소판은 격리된 복제본을 촬영한다. 비동기 픽셀 수신 중에도 원고 인물의 좌표는 편집할 수 있다.
  // 원고 자체를 촬영하거나 전환하는 동안에는 배치와 실행 취소를 함께 막는다.
  const placementHistoryBlocked = () => isCapturing || isBatchRenderingShots
    || (h.captureInFlightRef?.current && !h.modelThumbnailGpuLeaseRef?.current)
    || h.immersiveSceneActive || placementActive || physicsInteractionLocked;
  const placementModels = (change: StudioBg3dSharedPlacementChange, direction: "undo" | "redo") => {
    const instances: readonly BgCustomModelInstance[] = physicsRuntimeSourceRef.current.customModels;
    if (!("models" in change)) return instances;
    if (isTransforming || h.frozenCut || isUploadingModel || applyingTemplateId || h.deletingModelId
      || (change.linked.length && h.sharedStageUpdateBlockedReason)
      || (change.models.length && typeof replaceCanonicalDocumentState !== "function")) return null;
    return planStageFormationModels(instances, change.models, direction, {
      readyCloneIds: h.readyCloneIds, failedCloneIds: h.failedCloneIds, modelLibrary: h.modelLibrary,
    });
  };
  h.recordSharedPlacementHistory = (change: StudioBg3dSharedPlacementChange): boolean => {
    if (!historyReady() || placementHistoryBlocked()) return false;
    const previous = physicsRuntimeSourceRef.current.customModels;
    const next = placementModels(change, "redo");
    if (!next) return false;
    const formation = "models" in change;
    if (formation && !hasStageFormationChange(change)) return true;
    h.finishCameraLensGesture?.();
    h.finishLtDocumentGesture?.();
    // 직전 자유 회전은 배치의 실행 취소 단계로 만들지 않는다. 대기 중인 물체 편집은 어댑터가 먼저 기록한다.
    const live = physicsRuntimeSourceRef.current;
    if (formation && previous !== live.customModels) return false;
    const anchor = historyRef.current[historyIndexRef.current];
    const before = createStudioBg3dHistorySnapshot({
      ...live, document: studioBg3dHistoryDocumentAtView(live.document, anchor?.document.camera ?? live.document.camera),
    });
    const receipt = commitStudioBg3dHistoryTransition(commandHistoryRefs, {
      before,
      after: { ...before, customModels: formation && previous !== next ? [...next] : before.customModels, sharedPlacement: change },
      commandId: formation ? "bg3d.stage-formation" : "bg3d.shared-placement",
      label: formation ? "인물 마주 보기" : "heldArtwork" in change ? "원화 소품 쥐기·놓기" : "연결 인물 배치", source: "canvas",
    });
    setCanUndo(receipt.canUndo);
    setCanRedo(receipt.canRedo);
    if (receipt.commandCommit.status !== "applied") return false;
    if (formation && previous !== next) replaceCanonicalDocumentState({ customModels: next });
    return true;
  };
  const applyCommandHistoryStep = (direction: "undo" | "redo"): void => {
    if (!historyReady()) return;
    finishStageCharacterGesture(h);
    let placement = readStudioBg3dSharedPlacementStep(commandHistoryRefs, direction);
    if (placement && (h.ltGradeDocumentGestureRef?.current || h.cameraLensGestureBeforeViewRef?.current)) {
      if (placementHistoryBlocked()) return;
      h.finishCameraLensGesture?.();
      h.finishLtDocumentGesture?.();
      placement = readStudioBg3dSharedPlacementStep(commandHistoryRefs, direction);
    }
    if (placement) {
      if (placementHistoryBlocked() || isTransforming || !h.restoreSharedCharacterPlacement) return;
      // 세션·잠금·배치 해시가 일치할 때만 커서를 옮긴다. 조명 이력과 배경 카메라는 그대로 둔다.
      const previous = physicsRuntimeSourceRef.current.customModels;
      const next = placementModels(placement, direction);
      if (!next) { setError("장면의 모델이나 위치가 바뀌었어요. 현재 배치를 확인해 주세요."); return; }
      const reason = h.restoreSharedCharacterPlacement(placement, direction);
      if (reason) { setError(reason); return; }
      if (previous !== next) replaceCanonicalDocumentState({ customModels: next });
      stepStudioBg3dCommandHistory(commandHistoryRefs, direction);
      setCanUndo(historyCommandTimelineRef.current?.canUndo ?? false);
      setCanRedo(historyCommandTimelineRef.current?.canRedo ?? false);
      setError(null);
      return;
    }
    const grade = ensureStudio3dGradeHistory(gradeHistoryRef.current, sceneBaseDocument);
    const unified = stepUnifiedStudio3dHistory(commandHistoryRefs, grade, direction);
    gradeHistoryRef.current = unified.grade;
    if (!unified.snapshot) return;
    const snap = unified.snapshot;
    const nextPrimitives = clonePrimitives(snap.primitives);
    const nextCustomModels = cloneBgCustomModelInstances(snap.customModels);
    replaceCanonicalDocumentState({
      primitives: nextPrimitives,
      customModels: nextCustomModels,
      document: snap.document,
    });
    restoreHistorySelection(h, direction, snap);
    applyOrDeferStudioBg3dHistoryCamera(
      viewportApiRef.current,
      pendingInitialCameraRef,
      snap.document.camera,
    );
    const timeline = historyCommandTimelineRef.current;
    setCanUndo(timeline?.canUndo ?? false);
    setCanRedo(timeline?.canRedo ?? false);
  };
  const doUndo = () => applyCommandHistoryStep("undo");
  h.doUndo = doUndo;
  const doRedo = () => applyCommandHistoryStep("redo");
  h.doRedo = doRedo;
  const canAdmitSceneNodes = (additionalNodeCount: number): boolean => {
    if (!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])) return false;
    const live = physicsRuntimeSourceRef.current;
    const nodeLimit = Math.min(
      STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
      live.document.budgets.complexity.maxNodes,
    );
    if (
      !Number.isSafeInteger(additionalNodeCount) || additionalNodeCount < 0 ||
      live.primitives.length + live.customModels.length > nodeLimit - additionalNodeCount
    ) {
      setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.objectLimit", { limit: formatNumber(nodeLimit) }, `이 장면에는 오브젝트를 최대 ${formatNumber(nodeLimit)}개까지 둘 수 있어요. 장면을 나누거나 기존 오브젝트를 정리해 주세요.`));
      return false;
    }
    return true;
  };
  h.canAdmitSceneNodes = canAdmitSceneNodes;
  const addPrimitive = (kind: BgPrimitiveKind) => {
    if (!canAdmitSceneNodes(1)) return;
    const live = physicsRuntimeSourceRef.current;
    const next = nameNewStudioBg3dPrimitive(
      createPrimitive(kind, live.primitives.length),
      live,
      h.stableFallbackLabelByEntityId,
    );
    const nextPrimitives = [...live.primitives, next];
    const position = next.position ?? [0, 0, 0];
    const grade = ensureStudio3dGradeHistory(gradeHistoryRef.current, live.document ?? sceneBaseDocument);
    const command = {
      id: "place-prop" as const,
      propId: next.id,
      x: position[0] ?? 0,
      y: position[1] ?? 0,
      z: position[2] ?? 0,
    };
    const graded = applyStudio3dCommand(grade, command);
    const before = createStudioBg3dHistorySnapshot(live);
    replaceCanonicalDocumentState({ primitives: nextPrimitives });
    const after = createStudioBg3dHistorySnapshot({
      primitives: nextPrimitives,
      customModels: live.customModels,
      document: live.document ?? sceneBaseDocument,
    });
    const committed = commitGradeRoutedHistoryTransition({
      grade,
      refs: commandHistoryRefs,
      before,
      after,
      commandIds: ["place-prop"],
      label: "소품 배치",
      source: "palette",
    });
    gradeHistoryRef.current = {
      scene: graded.scene,
      past: committed.grade.past,
      future: committed.grade.future,
    };
    setCanUndo(committed.receipt.canUndo);
    setCanRedo(committed.receipt.canRedo);
    setSelectedIds(new Set([next.id]));
    void captureStudio3dPlatesFromAdapter(graded.scene, 48, 27, captureRef?.current?.adapter ?? null);
  };
  h.addPrimitive = addPrimitive;
  const addGeneratedParts = createStudioBg3dGeneratedPartsCommand({
    readRuntime: () => physicsRuntimeSourceRef.current,
    readView: () => viewportApiRef.current?.readView() ?? sceneBaseDocument.camera,
    canAdmitSceneNodes, replace: replaceCanonicalDocumentState, select: setSelectedIds,
    readAttachments: () => attachmentByStorageModelIdRef.current,
    onPersistenceRejected: () => setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.generatedPartsRejected", "저장 가능한 장면 용량이나 도형 정보의 범위를 초과해 배치하지 못했어요.")),
    commitHistory: commitImmediateHistoryTransition,
  });
  h.addGeneratedParts = addGeneratedParts;
  const runGeneratedBatchWithHistory = <T,>(label: string, run: () => T): T => {
    const before = (historyRef || historyCommandTimelineRef) ? createStudioBg3dHistorySnapshot?.(physicsRuntimeSourceRef.current) : undefined;
    const parts = run();
    if (parts && before) commitImmediateHistoryTransition(physicsRuntimeSourceRef.current.primitives, physicsRuntimeSourceRef.current.customModels, physicsRuntimeSourceRef.current.document, before, { commandId: "studio.bg3d.workbench.insert", label, source: "menu" });
    return parts;
  };
  // "숨긴 벽 되돌리기": 자동 단면이 숨긴 조각(id 목록)만 한 번의 상태 교체로 다시 보이게 한다.
  h.showSceneParts = (ids: readonly string[]) => replaceCanonicalDocumentState({ primitives: physicsRuntimeSourceRef.current.primitives.map((p: BgPrimitive) => (ids.includes(p.id) && p.visible === false ? { ...p, visible: true } : p)) });
  h.addComposite = (presetId: string) => {
    const preset = COMPOSITE_PRESETS.find((p) => p.id === presetId);
    if (preset) runGeneratedBatchWithHistory(preset.label ?? "복합 도형 배치", () => addGeneratedParts((count: number) => instantiateCompositePreset(preset, count)));
  };
  const addProceduralStarterAsset = (assetId: string): StudioBg3dProceduralInsertionPlan => {
    if (proceduralStarterDisabledReason) return { ok: false, reason: "invalid-budget" };
    const live = physicsRuntimeSourceRef.current;
    const currentUsage = calculateStudioBg3dProceduralSceneUsage(
      live.primitives,
      live.customModels,
      (modelId: string) => R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, modelId, h.engineRuntime?.plan?.backend)?.metrics ?? null,
    );
    if (!currentUsage) return { ok: false, reason: "invalid-budget" };
    const asset = getStudioBg3dProceduralStarterAsset(assetId);
    const policy = deriveStudioBg3dGlbValidationPolicy(live.document, deviceQuality);
    const limits = policy.budgets[policy.profile].complexity;
    const placementOrdinal = live.primitives.length + live.customModels.length;
    const column = placementOrdinal % 3;
    const row = Math.floor(placementOrdinal / 3) % 3;
    const plan = planStudioBg3dProceduralStarterInsertion({
      assetId,
      occupiedNodeIds: [
        ...live.primitives.map((primitive: BgPrimitive) => primitive.id),
        ...live.customModels.map((model: BgCustomModelInstance) => model.id),
      ],
      currentUsage,
      limits,
      origin: asset ? [column * (asset.bounds.width + 0.75), 0, -row * (asset.bounds.depth + 0.75)] : [0, 0, 0],
    });
    if (!plan.ok) return plan;
    const before = createStudioBg3dHistorySnapshot(live);
    const nextPrimitives = [...live.primitives, ...plan.primitives];
    commitImmediateHistoryTransition(nextPrimitives, live.customModels, live.document, before, { commandId: "studio.bg3d.procedural.insert", label: asset?.label ?? "스타터 자산 배치", source: "menu" });
    replaceCanonicalDocumentState({ primitives: nextPrimitives });
    setSelectedIds(new Set([plan.primitives[0].id]));
    return plan;
  };
  h.addProceduralStarterAsset = addProceduralStarterAsset;
  const addSceneTemplate = (templateId: string) => {
    const template = BG_SCENE_TEMPLATES.find((t) => t.id === templateId);
    if (!template) return false;
    const live = physicsRuntimeSourceRef.current;
    const rawParts = instantiateSceneTemplate(template, live.primitives.length);
    if (rawParts.length === 0 || !canAdmitSceneNodes(rawParts.length)) return false;
    const allocation = allocateStudioBg3dTemplateInstanceNodeIds({
      sourceKind: "catalog",
      sourceId: template.id,
      insertionOffset: live.primitives.length,
      nodeCount: rawParts.length,
      occupiedNodeIds: new Set<string>([
        ...live.primitives.map((primitive: BgPrimitive) => primitive.id),
        ...live.customModels.map((model: BgCustomModelInstance) => model.id),
      ]),
      createSeed: () => generateId(),
    });
    if (!allocation) {
      setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.bundleIdFailed", "템플릿을 한 묶음으로 추적할 안전한 식별자를 만들지 못해 장면을 변경하지 않았어요."));
      return false;
    }
    const parts = rawParts.map((part: BgPrimitive, index: number) => ({ ...part, id: allocation.nodeIds[index] }));
    const nextPrimitives = [...live.primitives, ...parts];
    replaceCanonicalDocumentState({ primitives: nextPrimitives });
    // 템플릿의 첫 번째 노드만 선택한다. 추가된 노드 전부를 선택하면 교실 템플릿처럼
    // 111개가 한 번에 선택돼 변환 핸들과 "선택 111개" 배지가 방 전체를 뒤덮는다.
    // 다른 삽입(절차 자산·모델 가져오기·레시피)도 삽입한 항목 하나만 선택하는 같은 규칙을 쓴다.
    setSelectedIds(new Set(allocation.nodeIds.slice(0, 1)));
    setError(null);
    return true;
  };
  h.addSceneTemplate = addSceneTemplate;
  const addRoomBuild = ({ autoCutaway = false } = {}) => runGeneratedBatchWithHistory("방 빌더 배치", () => addGeneratedParts((count: number, view: StudioBg3dCameraSettings) =>
    R.planStudioBg3dRoomBuild(roomBuilderSpec, count, undefined, { autoCutawayCamera: autoCutaway ? view : null }).primitives));
  h.addRoomBuild = addRoomBuild;
  const applyRoomBuilderPreset = (presetId: string) => {
    const preset = getStudioBg3dRoomPreset(presetId);
    if (preset) setRoomBuilderSpec(preset.spec);
  };
  h.applyRoomBuilderPreset = applyRoomBuilderPreset;
  const handleRoomBuilderSpecChange = (next: StudioBg3dRoomSpec) => {
    setRoomBuilderSpec(clampStudioBg3dRoomSpec(next));
  };
  h.handleRoomBuilderSpecChange = handleRoomBuilderSpecChange;
  const commitSceneEntityRemoval = (
    plan: StudioBg3dSceneRemovalSuccess,
    options: { readonly resetHistory?: boolean } = {},
  ): void => {
    const next = plan.snapshot;
    // 다음 렌더 전 대기 중인 작업도 삭제 결과와 복원된 자세를 읽도록 정본을 먼저 바꾼다.
    replaceCanonicalDocumentState({ primitives: next.primitives, customModels: next.customModels, document: next.document });
    if (options.resetHistory) {
      // IndexedDB 원본까지 삭제한 경우 사라진 첨부를 실행 취소로 되살리지 않는다.
      resetStudioBg3dCommandHistory(commandHistoryRefs, createStudioBg3dHistorySnapshot(next));
      setCanUndo(false);
      setCanRedo(false);
    }
  };
  h.commitSceneEntityRemoval = commitSceneEntityRemoval;
  const planStudioBg3dSceneEntityRemoval: typeof R.planStudioBg3dSceneEntityRemoval = input => R.planStudioBg3dSceneEntityRemoval({
    ...input,
    releaseHeldArm: (actor, grip) => {
      const root = modelRootCacheRef?.current && R.readStudioBg3dModelCacheEntry(
        modelRootCacheRef.current, actor.modelId, h.engineRuntime?.plan?.backend,
      )?.root;
      return root ? releaseStageArm(root, actor, grip) : null;
    },
  });
  const removeSceneEntities = (ids: ReadonlySet<string>): boolean => {
    if (!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])) return false;
    if (ids.size === 0 || blockStageHeldArtwork(h, ids)) return false;
    const live = physicsRuntimeSourceRef.current;
    const plan = planStudioBg3dSceneEntityRemoval({ snapshot: live, entityIds: ids });
    if (!plan.ok) {
      setError(plan.reason === "hand-grip-unavailable" ? translateBilingualPair("StudioStageHandProp",
        "팔을 원래 자세로 되돌릴 수 없어 소품을 남겼어요. 인물의 잠금과 모델 상태를 확인하세요.",
        "Couldn’t restore the arm. Check the character’s lock and model before deleting the prop.")
        : frozenStatus6Text("studio.frozenStatus6.sceneOps.childTransformUnpreservable", "부모를 삭제해도 자식의 월드 변환을 보존할 수 없어 삭제를 취소했어요."));
      return false;
    }
    // 소품 삭제와 팔 복원은 같은 실행 취소 항목에 남긴다.
    const grade = ensureStudio3dGradeHistory(gradeHistoryRef.current, live.document ?? sceneBaseDocument);
    let graded = grade;
    for (const propId of ids) {
      graded = applyStudio3dCommand(graded, { id: "remove-prop", propId });
    }
    const before = createStudioBg3dHistorySnapshot(live);
    const after = createStudioBg3dHistorySnapshot(plan.snapshot);
    if (ids === h.selectedIds) rememberHistorySelection(after, h, new Set());
    const committed = commitGradeRoutedHistoryTransition({
      grade,
      refs: commandHistoryRefs,
      before,
      after,
      commandIds: ["remove-prop"],
      label: "소품 제거",
      source: "keyboard",
    });
    gradeHistoryRef.current = {
      scene: graded.scene,
      past: committed.grade.past,
      future: committed.grade.future,
    };
    commitSceneEntityRemoval(plan);
    setCanUndo(committed.receipt.canUndo);
    setCanRedo(committed.receipt.canRedo);
    void captureStudio3dPlatesFromAdapter(graded.scene, 48, 27, captureRef?.current?.adapter ?? null);
    setError(null);
    return true;
  };
  h.removeSceneEntities = removeSceneEntities;
  const canEditSelection = () => {
    if (!selectedIds.size || !historyReady() || placementHistoryBlocked() || isTransforming || h.frozenCut
      || isUploadingModel || applyingTemplateId || h.deletingModelId || selectedIds !== h.selectedIds) return false;
    if (blockStageHeldArtwork(h, selectedIds)) return false;
    const issue = stageLiveSelectionIssue(physicsRuntimeSourceRef.current, selectedIds);
    if (issue) setError(stageSelectionNotice(issue));
    return !issue;
  };
  h.nudgeSceneSelection = (axis: StageNudgeAxis, direction: -1 | 1) => {
    if (!canEditSelection()) return;
    const live = physicsRuntimeSourceRef.current;
    const targets = stageFloorMovingIds(h, live.customModels, selectedIds, axis, direction);
    const next = planStudioBg3dSelectionNudge(live, targets, axis, direction, h.primitiveObjectsRef?.current, h);
    if (!next) {
      setError(stageSelectionNotice(stageHeldPropNudgeIssue(live.customModels, selectedIds) ?? "transform"));
      return;
    }
    commitImmediateHistoryTransition(next.primitives, next.customModels, live.document, createStudioBg3dHistorySnapshot(live), {
      commandId: "studio.bg3d.selection.nudge", label: axis === "turn" ? "방향 조정" : "위치 조정", source: "inspector",
    });
    replaceCanonicalDocumentState(next);
    setError(null);
  };
  const deleteSelected = () => {
    if (!canEditSelection() || !removeSceneEntities(selectedIds)) return;
    setSelectedIds(new Set());
    setIsTransforming(false);
  };
  h.deleteSelected = deleteSelected;
  const deleteSelectedCustomModel = () => {
    deleteSelected();
  };
  h.deleteSelectedCustomModel = deleteSelectedCustomModel;
  function deleteSelectedEntity() {
    deleteSelected();
  }
  h.deleteSelectedEntity = deleteSelectedEntity;
  const resolveTemplateInstanceSource = (instance: StudioBg3dTemplateInstance): StudioBg3dTemplateSource | null => instance.sourceKind === "catalog"
    ? resolveStudioBg3dTemplateSourceByKey(instance.sourceKey, BG_SCENE_TEMPLATES)
    : resolveStudioBg3dTemplateSourceByKey(instance.sourceKey, templateLibrary);
  const templateSourceNodeCount = (instance: StudioBg3dTemplateInstance, source: StudioBg3dTemplateSource) => instance.sourceKind === "catalog" && "placements" in source
    ? source.placements.reduce((count: number, placement) => count + (placement.type === "primitive"
      ? 1
      : COMPOSITE_PRESETS.find((preset) => preset.id === placement.presetId)?.parts.length ?? 0), 0)
    : "document" in source ? source.document.nodes.length : 0;
  const templateInstanceMatchesCompleteSource = (instance: StudioBg3dTemplateInstance, source: StudioBg3dTemplateSource) =>
    templateSourceNodeCount(instance, source) === instance.nodes.length &&
    instance.nodes.every((node, ordinal) => node.ordinal === ordinal);
  const duplicateSelectedImpl = (linked: boolean) => {
    if (!canEditSelection()) return;
    const live = physicsRuntimeSourceRef.current;
    const occupiedNodeIds = new Set<string>([
      ...live.primitives.map((primitive: BgPrimitive) => primitive.id),
      ...live.customModels.map((model: BgCustomModelInstance) => model.id),
    ]);
    const taggedCloneIdBySourceId = new Map<string, string>();
    for (const instance of collectStudioBg3dTemplateInstances(
      live.primitives,
      live.customModels,
    )) {
      const source = resolveTemplateInstanceSource(instance);
      if (
        !source ||
        !templateInstanceMatchesCompleteSource(instance, source) ||
        !instance.nodes.every((node) => selectedIds.has(node.id))
      ) continue;
      const allocation = allocateStudioBg3dTemplateInstanceNodeIds({
        sourceKind: instance.sourceKind,
        sourceId: source.id,
        insertionOffset: instance.insertionOffset,
        baselineOffset: [
          instance.baselineOffset[0] + 0.4,
          instance.baselineOffset[1],
          instance.baselineOffset[2] + 0.4,
        ],
        nodeCount: instance.nodes.length,
        occupiedNodeIds,
        createSeed: () => generateId(),
      });
      if (!allocation) {
        setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.cloneBundleIdFailed", "템플릿 복제 묶음의 안전한 식별자를 만들지 못해 장면을 변경하지 않았어요."));
        return;
      }
      instance.nodes.forEach((node, ordinal) => {
        const cloneId = allocation.nodeIds[ordinal];
        if (cloneId) {
          taggedCloneIdBySourceId.set(node.id, cloneId);
          occupiedNodeIds.add(cloneId);
        }
      });
    }

    const primitivePairs: Array<{ source: BgPrimitive; clone: BgPrimitive }> = [];
    const modelPairs: Array<{ source: BgCustomModelInstance; clone: BgCustomModelInstance }> = [];

    for (const id of selectedIds) {
      const p = live.primitives.find((x: BgPrimitive) => x.id === id);
      if (p) {
        const clone = duplicatePrimitive(p);
        primitivePairs.push({ source: p, clone: {
          ...clone,
          id: taggedCloneIdBySourceId.get(p.id) ?? clone.id,
          // 연결 복제: 루트 원본에 링크한다. 일반 복제: 원본이 링크돼 있어도 독립 복사본으로 끊는다.
          linkedSourceId: linked ? (resolveLinkedCloneRootId(p) ?? undefined) : undefined,
        } });
      } else {
        const m = live.customModels.find((x: BgCustomModelInstance) => x.id === id);
        if (m) {
          const source = resolveStudioBg3dDuplicateModelSource(m, selectedIds, live, R.calculateStudioBg3dThreeReparentTransform);
          if (!source) { setError(stageSelectionNotice("transform")); return; }
          const clone = duplicateBgCustomModelInstance(source);
          modelPairs.push({ source, clone: {
            ...clone,
            id: taggedCloneIdBySourceId.get(m.id) ?? clone.id,
            linkedSourceId: linked ? (resolveLinkedCloneRootId(m) ?? undefined) : undefined,
          } });
        }
      }
    }

    if (!canAdmitSceneNodes(primitivePairs.length + modelPairs.length)) return;
    const namedPairs = assignUniqueNamesToDuplicatedBatch({
      primitives: live.primitives, customModels: live.customModels, modelLibrary,
      fallbackLabelsByEntityId: h.stableFallbackLabelByEntityId, primitivePairs, modelPairs,
    });
    const cloneIdBySourceId = new Map<string, string>([
      ...namedPairs.primitivePairs.map(({ source, clone }): [string, string] => [source.id, clone.id]),
      ...namedPairs.modelPairs.map(({ source, clone }): [string, string] => [source.id, clone.id]),
    ]);
    const preserveSelectedHierarchy = <T extends BgPrimitive | BgCustomModelInstance>({ source, clone }: { source: T; clone: T }): T => ({
      ...clone, ...resolveStudioBg3dDuplicateHierarchyPatch({ source, clone, cloneIdBySourceId }),
    });
    const newPrimitives: BgPrimitive[] = namedPairs.primitivePairs.map(preserveSelectedHierarchy);
    const newModels: BgCustomModelInstance[] = namedPairs.modelPairs.map(preserveSelectedHierarchy);
    const nextPrimitives = [...live.primitives, ...newPrimitives];
    const nextCustomModels = [...live.customModels, ...newModels];
    commitImmediateHistoryTransition(nextPrimitives, nextCustomModels, live.document, createStudioBg3dHistorySnapshot(live), {
      commandId: linked ? "studio.bg3d.duplicate.linked" : "studio.bg3d.duplicate",
      label: linked ? "연결 복제" : "오브젝트 복제",
      source: "inspector",
    });
    replaceCanonicalDocumentState({
      ...(newPrimitives.length > 0 ? { primitives: nextPrimitives } : {}),
      ...(newModels.length > 0 ? { customModels: nextCustomModels } : {}),
    });
    const clonedEntities = [...newPrimitives, ...newModels];
    setSelectedIds(new Set(orderStudioBg3dHierarchySelectionRootsFirst(clonedEntities)));
    setError(null);
  };
  const duplicateSelected = () => duplicateSelectedImpl(false);
  h.duplicateSelected = duplicateSelected;
  const duplicateSelectedLinked = () => duplicateSelectedImpl(true);
  h.duplicateSelectedLinked = duplicateSelectedLinked;
  const duplicateSelectedCustomModel = () => {
    duplicateSelected();
  };
  h.duplicateSelectedCustomModel = duplicateSelectedCustomModel;

  const templateInstances = collectStudioBg3dTemplateInstances(primitives, customModels);
  const templateInstanceById = new Map(
    templateInstances.map((instance) => [instance.id, instance]),
  );
  const templateOrganizationBlockedReason = isCapturing || isBatchRenderingShots
    ? "3D 장면을 캡처하는 중에는 템플릿을 정리할 수 없어요."
    : isRestoringScene || isUploadingModel || applyingTemplateId !== null || isSavingTemplate
      ? "장면 또는 템플릿 작업이 끝난 뒤 정리해 주세요."
      : physicsInteractionLocked || isTransforming || placementActive
        ? "배치, 물리, 변형 작업을 마친 뒤 템플릿을 정리해 주세요."
        : null;

  const templateInstanceSummaries = templateInstances.map((instance, index) => {
    const source = resolveTemplateInstanceSource(instance);
    const lockedNodeCount = instance.nodes.filter((node) => node.locked).length;
    const completeNodeSet = source !== null &&
      templateInstanceMatchesCompleteSource(instance, source);
    return {
      id: instance.id,
      label: source ? ("label" in source ? source.label : source.name) : `템플릿 배치 ${index + 1}`,
      sourceKind: instance.sourceKind,
      nodeCount: instance.nodes.length,
      lockedNodeCount,
      selected: instance.nodes.length > 0 &&
        instance.nodes.every((node) => selectedIds.has(node.id)),
      resetAvailable: completeNodeSet &&
        !instance.hasDuplicateOrdinals && lockedNodeCount === 0,
      sourceAvailable: source !== null,
    };
  });

  const selectTemplateInstances = (instances: readonly StudioBg3dTemplateInstance[]) => {
    if (instances.length === 0) return;
    setSelectedIds(new Set(instances.flatMap((instance) =>
      orderStudioBg3dHierarchySelectionRootsFirst(instance.nodes)
    )));
    setError(null);
  };
  const selectTemplateInstance = (instanceId: string) => {
    const instance = templateInstanceById.get(instanceId);
    if (instance) selectTemplateInstances([instance]);
  };
  const selectAllTemplateInstances = () => selectTemplateInstances(templateInstances);

  const runTemplateOrganizerCommand = (command: StudioBg3dTemplateOrganizerCommand, instanceId?: string) => {
    if (h.templateOrganizerActionPending) return;
    const targetInstanceIds = command.endsWith("-all")
      ? templateInstances.map((instance) => instance.id)
      : instanceId && templateInstanceById.has(instanceId)
        ? [instanceId]
        : [];
    if (targetInstanceIds.length === 0) return;
    const session = modalAssetSessionRef.current;
    if (!session || !isModalAssetSessionCurrent(session)) return;
    const request = Object.freeze({
      command,
      targetInstanceIds: Object.freeze([...targetInstanceIds]),
      membershipInstanceIds: Object.freeze(
        templateInstances.map((instance) => instance.id).sort(),
      ),
      session,
      sceneEpoch: ltInsertSceneEpochRef.current,
    });
    const requestStillOwnsCurrentScene = () =>
      modalAssetSessionRef.current === session &&
      isModalAssetSessionCurrent(session) &&
      ltInsertSceneEpochRef.current === request.sceneEpoch;
    h.templateOrganizerActionPending = true;
    void import("./studio-bg3d-template-organizer-runtime")
      .then(({ runStudioBg3dTemplateOrganizerCommand }) => {
        runStudioBg3dTemplateOrganizerCommand(h, request);
      })
      .catch(() => {
        if (requestStillOwnsCurrentScene()) {
          setError(frozenStatus6Text("studio.frozenStatus6.sceneOps.organizerLoadFailed", "템플릿 정리 도구를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."));
        }
      })
      .finally(() => {
        h.templateOrganizerActionPending = false;
      });
  };
  h.templateInstances = templateInstances;
  h.selectTemplateInstances = selectTemplateInstances;
  h.resolveTemplateInstanceSource = resolveTemplateInstanceSource;
  h.instantiateSceneTemplate = instantiateSceneTemplate;
  h.readStudioBg3dTemplateNodeWorldBounds = (nodeId: string) => {
    const renderedBounds = readStudioBg3dObjectWorldBounds(
      primitiveObjectsRef.current.get(nodeId),
    );
    if (renderedBounds) return renderedBounds;
    // Static GPU batches intentionally omit one Object3D per model. The verified cache root plus
    // the document transform still gives the organizer a deterministic world AABB, so grounding
    // and arrange-all do not depend on selection temporarily disabling batching.
    const model = physicsRuntimeSourceRef.current.customModels.find(
      (candidate: BgCustomModelInstance) => candidate.id === nodeId,
    );
    if (!model) return null;
    return readStudioBg3dTemplateStaticModelWorldBounds(
      R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, model.modelId, h.engineRuntime?.plan?.backend)?.root,
      model,
    );
  };
  h.createStudioBg3dHistorySnapshot = createStudioBg3dHistorySnapshot;
  h.planStudioBg3dSceneEntityRemoval = planStudioBg3dSceneEntityRemoval;
  h.templateInstanceSummaries = templateInstanceSummaries;
  h.templateOrganizationBlockedReason = templateOrganizationBlockedReason;
  h.selectTemplateInstance = selectTemplateInstance;
  h.selectAllTemplateInstances = selectAllTemplateInstances;
  h.groundTemplateInstance = (instanceId: string) => runTemplateOrganizerCommand("arrange-one", instanceId);
  h.arrangeAllTemplateInstances = () => runTemplateOrganizerCommand("arrange-all");
  h.resetTemplateInstance = (instanceId: string) => runTemplateOrganizerCommand("reset-one", instanceId);
  h.resetAllTemplateInstances = () => runTemplateOrganizerCommand("reset-all");
  h.deleteTemplateInstance = (instanceId: string) => runTemplateOrganizerCommand("delete-one", instanceId);
  h.deleteAllTemplateInstances = () => runTemplateOrganizerCommand("delete-all");

  // Refs shared across hosts and effects. Created here because every consumer binds after
  // scene-ops, mirroring the original monolith order: actions first, refs second.
  const selectedIdsRef = useRef(selectedIds);
  const undoRef = useRef(doUndo);
  const redoRef = useRef(doRedo);
  const deleteSelectedRef = useRef(deleteSelectedEntity);
  const addPrimitiveRef = useRef(addPrimitive);
  const addSceneTemplateRef = useRef(addSceneTemplate);
  h.selectedIdsRef = selectedIdsRef;
  h.undoRef = undoRef;
  h.redoRef = redoRef;
  h.deleteSelectedRef = deleteSelectedRef;
  h.addPrimitiveRef = addPrimitiveRef;
  h.addSceneTemplateRef = addSceneTemplateRef;
}
