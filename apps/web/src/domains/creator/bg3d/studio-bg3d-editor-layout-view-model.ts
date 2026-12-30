"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import type { BgCustomModelInstance, BgPrimitive, StudioBg3dLayerListItem, StudioToolHintSpec } from "./studio-bg3d-editor-runtime-bindings";
import { shouldRenderStudioBg3dPrimitiveEditLineArtIndividually } from "./studio-bg3d-primitive-edit-material-runtime";
import { isStudioBg3dBatchExcluded } from "./studio-bg3d-three-instancing";
import { stageSelectionIssue } from "./studio-stage-selection";
import { stageFramingAspectRatio } from "./studio-bg3d-camera-composition";
import { resolveStudioBg3dInsertQualityPlan, STUDIO_BG3D_INSERT_MIN_EDGE } from "./studio-bg3d-insert-quality-policy";
import { resolveStudioBg3dFocusSelection } from "./studio-bg3d-camera-selection";
import { isStudioBg3dTagHidden, projectStudioBg3dTagVisibility, readStudioBg3dHiddenTagSet } from "./studio-bg3d-hierarchy";
import { resolveStudioBg3dStableEntityLabels } from "./studio-bg3d-instance-naming";
import { hasStudioBg3dMissingTextures } from "./studio-bg3d-glb-missing-textures";
import { hasStudioBg3dSkpInteractiveSource } from "./studio-bg3d-skp-interaction-runtime";
import { shouldShowStageConeStand } from "./studio-stage-cone-stand";

export function groupStudioBg3dStaticInstances(candidates: readonly BgCustomModelInstance[], contentHash: string) {
  const groups: BgCustomModelInstance[][] = [];
  if (candidates.length < 3) return groups;
  let instances: BgCustomModelInstance[] = [];
  for (const model of candidates) {
    // 바닥에 세운 젤라토 받침은 원본에 없고 개별 복제본에만 붙는다.
    if (shouldShowStageConeStand(contentHash, model)) continue;
    instances.push(model);
    if (instances.length === 1_024) {
      groups.push(instances);
      instances = [];
    }
  }
  if (instances.length >= 3) groups.push(instances);
  return groups;
}

export function bindStudioBg3dEditorLayoutViewModel(h: StudioBg3dEditorHostBag) {
  const {
    PRIMITIVE_DEFS, getSkyPreset, normalizePanoramaRotationDegrees,
    createStudioShared3dCharacterShadowEntity, resolveStudioBg3dCameraDistanceLimits,
    resolveStudioBg3dCameraNearClip, resolveStudioBg3dCameraUpVector,
    listStudioBg3dCaptureAspectPresets, matchStudioBg3dCaptureAspectPreset,
    resolveStudioBg3dCaptureFrame, matchingLtPreset, collectStudioBg3dEffectivelyVisibleEntityIds,
    resolveStudioBg3dHierarchy, studioBg3dFovDegreesToFocalLength, resolveStudioBg3dLtCaptureSize,
    STUDIO_BG3D_LT_RENDER_MAX_PIXELS, resolveStudioBg3dAppliedMoodRig, filterStudioBg3dLayerItems,
    isBgObjectLocked, isBgObjectTransformBlocked, isBgObjectVisible, studioBg3dSnapSettingsSummary,
    STUDIO_BG3D_PHYSICS_MAX_DYNAMIC_BODIES, STUDIO_BG3D_FOG_MIN_GAP,
    collectStudioBg3dShadowSceneBounds, fitStudioBg3dDirectionalShadowFrustum,
    readStudioBg3dShadowGeometryLocalBounds, readStudioBg3dShadowModelLocalBounds,
    createStudioBg3dSharedCharacterGroundSurfaceRevision, resolveStudioBg3dSunLightState,
    STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS, BG3D_VIEWPORT_HINTS, documentCanvasSize, targetCut, primitiveGeometryPool,
    primitives, selectedIds, lineArtPreview, isTransforming, isQuadView, viewPerspRef, isCapturing,
    activePanelTab, ltUserPresetPayload, ltPreferredPresetId, ltManagedUserPresetId,
    isBatchRenderingShots, sunRigConfig, measurementActive, snapSettings, surfaceSnapArmed, layerQuery,
    customModels, modelLibrary, placementSession, isUploadingModel, deletingModelId, isRestoringScene,
    isSavingTemplate, applyingTemplateId, failedCloneIds, readyCloneIds, excludedBatchKeys,
    sceneBaseDocument, savedShots, shotBatchSelectedIds, selectedShotBatchPasses, skyPresetId,
    insertBackgroundIntent, transparentInsert, viewportHostRef, viewportBoxSize, primitiveObjectsRef,
    modelRootCacheRef, captureInFlightRef, destructiveMutationGuardRef, deviceQuality, hasCloneFailure,
    hasPendingClone, hasPendingSharedCharacter, hasUnavailableSharedCharacter, physicsInteractionLocked,
    insertBlocked, magicLayerSelectedPrimitive, magicLayerLensShift, magicLayerUnavailableReason,
    shotBatchBlockedReason, firstSelectedId, selectedPrimitive, selectedCustomModel, selectedEntity,
    selectedModelCacheEntry, selectedSemanticMaterials, selectedSemanticAssignments, selectedCharacterPassPlan,
    selectedBackgroundPassPlan, selectedModelAnimations, selectedModelJoints, selectedGenericModelManifest,
    selectedGenericModelProxies, effectiveGenericModelProxyId, selectedIsLocked, selectedEntities,
    canGroundSelection, selectedPlaceableModels, sharedCharacters, canPlaceSelectedModelRecipe,
    centerGroundSelectionDisabledReason, groundSelectionDisabledReason, magicLayerEffectivelyVisibleIds,
    sharedStageUpdateBlockedReason, transformSpace, captureBackgroundSnapshot, immersiveStagePlan,
    sceneRecoveryError, webXrController, webXrSessionState, engineRuntime,
  } = readStudioBg3dEditorBindings(R, h);

  const snapSettingsSummary = studioBg3dSnapSettingsSummary(snapSettings);
  const quadViewHint: StudioToolHintSpec = isQuadView
    ? {
        ...BG3D_VIEWPORT_HINTS.quad,
        title: "단일 뷰로 복귀",
        description: "다음 클릭으로 4분할 화면을 닫고 원근 단일 뷰로 돌아가 장면 편집 공간을 넓혀요.",
        preview: "quad-view",
        previewVariant: "close",
        tip: "필요할 때 같은 버튼을 다시 누르면 네 시점을 함께 열 수 있어요.",
      }
    : BG3D_VIEWPORT_HINTS.quad;
  const snapToggleHint: StudioToolHintSpec = snapSettings.enabled
    ? {
        ...BG3D_VIEWPORT_HINTS.snap,
        title: "변형 스냅 끄기",
        description: `다음 클릭으로 이동·회전 스냅을 꺼요. 현재 설정: ${snapSettingsSummary}.`,
        preview: "object-snap",
        previewVariant: "disable",
        tip: "다시 켜면 현재 간격과 축 설정을 그대로 이어서 사용할 수 있어요.",
      }
    : {
        ...BG3D_VIEWPORT_HINTS.snap,
        description: `${BG3D_VIEWPORT_HINTS.snap.description} 현재 설정: ${snapSettingsSummary}.`,
      };
  const lineArtPreviewHint: StudioToolHintSpec = lineArtPreview
    ? {
        ...BG3D_VIEWPORT_HINTS.linePreview,
        title: "선화·톤 추출 끄기",
        description: "다음 클릭으로 외곽선 중심 미리보기를 끄고 재질색과 조명이 적용된 컬러 장면으로 돌아가요.",
        preview: "line-art",
        previewVariant: "disable",
        tip: "필요할 때 같은 버튼으로 외곽선 미리보기를 다시 켤 수 있어요.",
      }
    : BG3D_VIEWPORT_HINTS.linePreview;
  const surfaceSnapHint: StudioToolHintSpec = surfaceSnapArmed
    ? {
        ...BG3D_VIEWPORT_HINTS.surfaceSnap,
        title: "표면 붙이기 취소",
        description: "현재 다른 객체의 표면 클릭을 기다리고 있어요. 이 버튼이나 Esc를 누르면 배치하지 않고 취소해요.",
        previewVariant: "disable",
        tip: "객체를 클릭해도 현재 선택은 바뀌지 않아요.",
      }
    : BG3D_VIEWPORT_HINTS.surfaceSnap;
  // 숨긴 태그는 오브젝트 visible 과 따로 렌더에서만 빠진다(저장되는 visible 값은 그대로).
  const hiddenTagSet = readStudioBg3dHiddenTagSet(sceneBaseDocument);
  if (!(h.stableFallbackLabelByEntityId instanceof Map)) {
    h.stableFallbackLabelByEntityId = new Map<string, string>();
  }
  const stableEntityLabels = resolveStudioBg3dStableEntityLabels({
    primitives,
    customModels,
    modelLibrary,
    fallbackCache: h.stableFallbackLabelByEntityId as Map<string, string>,
  });
  const layerListItems: StudioBg3dLayerListItem[] = [
    ...primitives.map((prim: BgPrimitive) => ({
      id: prim.id,
      label: prim.name || stableEntityLabels.get(prim.id) || PRIMITIVE_DEFS[prim.kind].label,
      kind: "primitive" as const,
      visible: isBgObjectVisible(prim),
      locked: isBgObjectLocked(prim),
      parentId: prim.parentId,
      tags: prim.tags,
    })),
    ...customModels.map((inst: BgCustomModelInstance) => {
      const modelName = modelLibrary.find((entry) => entry.id === inst.modelId)?.name ?? "3D 모델";
      return {
        id: inst.id,
        label: inst.name || stableEntityLabels.get(inst.id) || modelName,
        kind: "model" as const,
        visible: isBgObjectVisible(inst),
        locked: isBgObjectLocked(inst),
        parentId: inst.parentId,
        tags: inst.tags,
      };
    }),
  ];
  const sceneHierarchy = resolveStudioBg3dHierarchy(layerListItems);
  const effectivelyVisibleLayerIds = collectStudioBg3dEffectivelyVisibleEntityIds(layerListItems, hiddenTagSet);
  const surfaceSnapDisabledReason = isQuadView
    ? "표면 붙이기는 단일 뷰에서만 사용할 수 있어요."
    : isCapturing || isBatchRenderingShots
      ? "3D 장면을 캡처하는 중에는 표면 붙이기를 사용할 수 없어요."
      : isRestoringScene || isUploadingModel || applyingTemplateId !== null ||
          deletingModelId !== null || isSavingTemplate
        ? "3D 장면 또는 모델 작업이 끝난 뒤 표면 붙이기를 사용해 주세요."
        : physicsInteractionLocked || isTransforming
          ? "물리 미리보기나 변형 작업 중에는 표면 붙이기를 사용할 수 없어요."
          : selectedIds.size === 0
            ? "표면에 붙일 객체를 선택해 주세요."
            : selectedIds.size > STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS
              ? `표면 붙이기는 한 번에 최대 ${STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS}개까지 지원해요.`
              : selectedEntities.length === 0
                ? "표면에 붙일 객체를 선택해 주세요."
                : selectedEntities.every((entity) => isBgObjectTransformBlocked(entity))
                  ? "선택한 객체의 잠금을 먼저 해제해 주세요."
                  : selectedEntities.every((entity) => !effectivelyVisibleLayerIds.has(entity.id))
                    ? "숨겨진 객체는 표면에 붙일 수 없어요."
                    : selectedEntities.every((entity) => {
                        const custom = customModels.find((model: BgCustomModelInstance) => model.id === entity.id);
                        if (custom && !readyCloneIds.has(custom.id)) return true;
                        return !primitiveObjectsRef.current.has(entity.id);
                      })
                      ? "선택한 객체의 지오메트리를 준비하는 중이에요."
                      : null;
  const measurementDisabledReason = isQuadView
    ? "줄자는 단일 뷰에서만 사용할 수 있어요."
    : isCapturing || isBatchRenderingShots
      ? "3D 장면을 캡처하는 중에는 줄자를 사용할 수 없어요."
      : isRestoringScene || isUploadingModel || applyingTemplateId !== null ||
          deletingModelId !== null || isSavingTemplate
        ? "3D 장면 또는 모델 작업이 끝난 뒤 줄자를 사용해 주세요."
        : physicsInteractionLocked || isTransforming ||
            placementSession.phase === "preview"
          ? "배치, 물리, 변형 작업이 끝난 뒤 줄자를 사용해 주세요."
          : null;
  const focusSelection = resolveStudioBg3dFocusSelection({
    selectedIds,
    entities: layerListItems,
    customModels,
    visibleIds: effectivelyVisibleLayerIds,
    readyModelIds: readyCloneIds,
    failedModelIds: failedCloneIds,
    registeredObjects: primitiveObjectsRef.current,
    interactionLocked: isCapturing || isBatchRenderingShots || isRestoringScene ||
      physicsInteractionLocked || isTransforming || placementSession.phase === "preview",
  });
  const focusSelectionDisabledReason = focusSelection.disabledReason;
  h.focusSelectionIds = focusSelection.ids;

  let physicsSelectionUnavailableReason: string | null = null;
  if (selectedIds.size > STUDIO_BG3D_PHYSICS_MAX_DYNAMIC_BODIES) {
    physicsSelectionUnavailableReason =
      `한 번에 최대 ${STUDIO_BG3D_PHYSICS_MAX_DYNAMIC_BODIES}개 오브젝트를 시뮬레이션할 수 있어요.`;
  } else {
    for (const id of selectedIds) {
      const entity = primitives.find((primitive: BgPrimitive) => primitive.id === id) ??
        customModels.find((model: BgCustomModelInstance) => model.id === id);
      if (!entity || !isBgObjectVisible(entity) || isStudioBg3dTagHidden(entity, hiddenTagSet)) {
        physicsSelectionUnavailableReason = "숨긴 오브젝트는 물리 미리보기에 사용할 수 없어요.";
        break;
      }
      if (isBgObjectTransformBlocked(entity)) {
        physicsSelectionUnavailableReason = "선택한 오브젝트의 잠금을 먼저 해제하세요.";
        break;
      }
      if ((sceneHierarchy.parentById.get(id) ?? null) !== null) {
        physicsSelectionUnavailableReason = "그룹 안의 자식 대신 독립된 최상위 오브젝트를 선택하세요.";
        break;
      }
      if ((sceneHierarchy.childrenByParent.get(id)?.length ?? 0) > 0) {
        physicsSelectionUnavailableReason = "자식이 있는 그룹은 아직 동적 충돌체로 바꿀 수 없어요.";
        break;
      }
      const model = customModels.find((candidate: BgCustomModelInstance) => candidate.id === id);
      const cacheEntry = model ? R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, model.modelId, h.engineRuntime?.plan?.backend) : undefined;
      if (
        model && (
          model.animation !== undefined || model.pose !== undefined || model.morph !== undefined ||
          model.constraints !== undefined || (cacheEntry?.metrics.skins ?? 0) > 0 ||
          (cacheEntry?.metrics.morphTargets ?? 0) > 0
        )
      ) {
        physicsSelectionUnavailableReason =
          "리그·애니메이션 모델은 자세를 고정하거나 일반 소품 모델로 바꾼 뒤 사용하세요.";
        break;
      }
    }
  }
  if (!physicsSelectionUnavailableReason) {
    const unsupportedVisibleModel = customModels.find((model: BgCustomModelInstance) => {
      if (!effectivelyVisibleLayerIds.has(model.id)) return false;
      const cacheEntry = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, model.modelId, h.engineRuntime?.plan?.backend);
      return model.animation !== undefined || model.pose !== undefined || model.morph !== undefined ||
        model.constraints !== undefined || (cacheEntry?.metrics.skins ?? 0) > 0 ||
        (cacheEntry?.metrics.morphTargets ?? 0) > 0;
    });
    if (unsupportedVisibleModel) {
      physicsSelectionUnavailableReason =
        "보이는 리그, 애니메이션, 모프 모델은 현재 자세와 충돌체가 어긋날 수 있어요. 해당 모델을 숨기거나 정적 소품으로 고정한 뒤 물리를 실행하세요.";
    }
  }
  const filteredLayerItems = filterStudioBg3dLayerItems(layerListItems, layerQuery);
  const ltLineSettings = sceneBaseDocument.output.line;
  const ltToneSettings = sceneBaseDocument.output.tone;
  const hasFilledOutput = ltToneSettings.mode !== "none" && ltToneSettings.opacity > 0;
  const appliedLtPreset = matchingLtPreset(
    ltLineSettings,
    ltToneSettings,
    ltUserPresetPayload,
    ltPreferredPresetId
  );
  const appliedLtPresetId = appliedLtPreset?.id ?? "custom";
  const appliedMoodRig = resolveStudioBg3dAppliedMoodRig(sceneBaseDocument);
  const managedLtUserPreset = ltManagedUserPresetId
    ? ltUserPresetPayload.presets.find((preset) => preset.id === ltManagedUserPresetId) ?? null
    : null;
  // 복제할 컷의 비율은 원본 장면·자동 저장·실행 취소 이력에 넣지 않는다.
  // 묶음 촬영 중에는 각 컷의 비율이 편집 캔버스 크기와 캡처 소유권을 바꾸지 않게 한다.
  const ltExportAspectRatio = stageFramingAspectRatio(h, h.shotBatchProgress?.viewportAspectRatio);
  // 세이프 프레임 오버레이와 라벨은 실제 캡처와 같은 식(같은 순수 함수)을 쓴다. 자동일 때만
  // 뷰포트 비율을 따르고, 고정 비율이면 패널 크기와 무관하게 같은 결과가 나온다.
  const ltCaptureSafeFrame = resolveStudioBg3dCaptureFrame({
    viewportWidth: viewportBoxSize?.width ?? deviceQuality.renderWidth,
    viewportHeight: viewportBoxSize?.height ?? deviceQuality.renderHeight,
    aspectRatio: ltExportAspectRatio,
  });
  // 다음 컷의 높이 한도는 삽입 때와 같은 픽셀 예산·정수 반올림으로 미리 계산한다.
  const copyQuality = h.cutCopy && ltCaptureSafeFrame && deviceQuality.maxRenderPixels >= STUDIO_BG3D_INSERT_MIN_EDGE ** 2
    ? resolveStudioBg3dInsertQualityPlan({
      exportHeight: sceneBaseDocument.output.exportHeight, aspectRatio: ltCaptureSafeFrame.aspectRatio,
      deviceMaxPixels: deviceQuality.maxRenderPixels, rendererMaxPixels: STUDIO_BG3D_LT_RENDER_MAX_PIXELS,
    }) : null;
  const ltCaptureSizePreview = resolveStudioBg3dLtCaptureSize({
    sourceWidth: deviceQuality.renderWidth,
    sourceHeight: deviceQuality.renderHeight,
    ...(ltCaptureSafeFrame ? { aspectRatio: ltCaptureSafeFrame.aspectRatio } : {}),
    requestedHeight: copyQuality?.requestedHeight ?? sceneBaseDocument.output.exportHeight,
    maxPixels: copyQuality?.maxPixels ?? Math.min(deviceQuality.maxRenderPixels, STUDIO_BG3D_LT_RENDER_MAX_PIXELS),
  });
  const ltCaptureAspectPresets = listStudioBg3dCaptureAspectPresets({ canvas: documentCanvasSize, cut: targetCut });
  const ltCaptureAspectPresetId = matchStudioBg3dCaptureAspectPreset(
    ltExportAspectRatio,
    ltCaptureAspectPresets,
  );
  const ltCaptureAspectLabel = ltCaptureAspectPresets.find(
    (preset) => preset.id === ltCaptureAspectPresetId,
  )?.label ?? `${(ltExportAspectRatio ?? 1).toFixed(2)} : 1`;
  const placementActive =
    placementSession.phase === "preview";
  const immersiveSceneActive = immersiveStagePlan !== null;
  const immersiveTransitionActive = webXrSessionState.status === "requesting"
    || webXrSessionState.status === "presenting"
    || webXrSessionState.status === "ending";
  // Capture renders the main View's virtual Scene/Camera into an offscreen target, so the quad
  // topology can remain intact. Keeping this View mounted prevents linked VRMs, wardrobe, props,
  // auto-grip, and their post-commit readiness generation from restarting during capture.
  const effectiveIsQuadView = isQuadView
    && !physicsInteractionLocked
    && !placementActive
    && !immersiveSceneActive;
  const mainViewTrackRef = effectiveIsQuadView ? viewPerspRef : viewportHostRef;
  const isMainOrtho = sceneBaseDocument.camera.projection === "orthographic";
  const currentFocalLengthMm = Math.round(
    studioBg3dFovDegreesToFocalLength(sceneBaseDocument.camera.fovDegrees),
  );
  const twoPointPerspectiveActive = sceneBaseDocument.camera.twoPointLocked === true;
  const sunLightState = resolveStudioBg3dSunLightState(sunRigConfig.timeOfDayHours);
  const selectedSky = getSkyPreset(skyPresetId);
  const panoramaRotation = normalizePanoramaRotationDegrees(
    sceneBaseDocument.background.panoramaRotation,
  );
  const renderedSkyPresetId = captureBackgroundSnapshot?.skyPresetId ?? skyPresetId;
  const renderedPanoramaRotation =
    captureBackgroundSnapshot?.panoramaRotation ?? panoramaRotation;
  const renderedBackgroundSettings =
    captureBackgroundSnapshot?.background ?? sceneBaseDocument.background;
  const fogNear = sceneBaseDocument.background.fogNear ?? 10;
  const fogFar = Math.max(
    fogNear + STUDIO_BG3D_FOG_MIN_GAP,
    sceneBaseDocument.background.fogFar ?? 50,
  );
  const fogSliderMax = Math.max(
    120,
    Math.ceil(Math.max(fogNear + STUDIO_BG3D_FOG_MIN_GAP, fogFar) / 10) * 10,
  );
  const renderPrimitives = projectStudioBg3dTagVisibility<BgPrimitive>(primitives, hiddenTagSet);
  const renderCustomModels = projectStudioBg3dTagVisibility<BgCustomModelInstance>(customModels, hiddenTagSet);
  const primitiveById = new Map(renderPrimitives.map((primitive) => [primitive.id, primitive] as const));
  const customModelById = new Map(renderCustomModels.map((model) => [model.id, model] as const));
  const sharedCharacterGroundSurfaceRevision =
    createStudioBg3dSharedCharacterGroundSurfaceRevision({
      primitives,
      customModels,
      readyCloneIds,
    });
  const batchCandidatesByModelId = new Map<string, BgCustomModelInstance[]>();
  // 손에서 따로 그리는 원화는 바닥에 있는 같은 파일의 다른 복제본과 묶지 않는다.
  const heldIds = new Set(h.sharedCharacters?.flatMap(actor => actor.heldArtwork ? [actor.heldArtwork.propNodeId] : []));
  for (const model of renderCustomModels) {
    if (heldIds.has(model.id)) continue;
    const cacheEntry = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, model.modelId, h.engineRuntime?.plan?.backend);
    if (
      !cacheEntry || model.billboard !== undefined || sceneBaseDocument.output.objectScope != null || activePanelTab === "models" || sceneBaseDocument.materialEditing !== undefined || !isBgObjectVisible(model) ||
      isStudioBg3dBatchExcluded(excludedBatchKeys, cacheEntry.root, model.scale) ||
      hasStudioBg3dMissingTextures(cacheEntry.root) ||
      model.skpInteractions !== undefined || hasStudioBg3dSkpInteractiveSource(cacheEntry.root) ||
      shouldRenderStudioBg3dPrimitiveEditLineArtIndividually(cacheEntry.root, lineArtPreview) ||
      selectedIds.has(model.id) || (sceneHierarchy.parentById.get(model.id) ?? null) !== null ||
      (sceneHierarchy.childrenByParent.get(model.id)?.length ?? 0) > 0 ||
      model.materialOverride !== undefined || model.modelTexturePaint !== undefined || model.animation !== undefined || model.pose !== undefined ||
      model.bodyProportions !== undefined || model.morph !== undefined || model.constraints !== undefined ||
      cacheEntry.metrics.skins > 0 || cacheEntry.metrics.morphTargets > 0 || cacheEntry.metrics.lights > 0 ||
      model.scale.some((component: number) => component <= 0)
    ) continue;
    const candidates = batchCandidatesByModelId.get(model.modelId) ?? [];
    candidates.push(model);
    batchCandidatesByModelId.set(model.modelId, candidates);
  }
  const staticModelBatches: {
    readonly key: string;
    readonly modelId: string;
    readonly sourceRoot: R.THREE.Object3D;
    readonly instances: readonly BgCustomModelInstance[];
  }[] = [];
  const batchedNodeIds = new Set<string>();
  for (const [modelId, candidates] of batchCandidatesByModelId) {
    const entry = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, modelId, h.engineRuntime?.plan?.backend);
    if (!entry) continue;
    for (const instances of groupStudioBg3dStaticInstances(candidates, entry.record.contentHash)) {
      const key = instances.map((instance) => [
        instance.id,
        ...instance.position,
        ...instance.rotation,
        ...instance.scale,
      ].join(":")).join("|");
      staticModelBatches.push({ key, modelId, sourceRoot: entry.root, instances });
      for (const instance of instances) batchedNodeIds.add(instance.id);
    }
  }
  const shadowSceneBounds = collectStudioBg3dShadowSceneBounds([
    ...renderPrimitives.map((primitive) => ({
      id: primitive.id,
      parentId: primitive.parentId,
      position: primitive.position,
      rotation: primitive.rotation,
      scale: primitive.scale,
      visible: primitive.visible,
      localBounds: readStudioBg3dShadowGeometryLocalBounds(
        primitiveGeometryPool.get(primitive.kind).geometry,
      ),
    })),
    ...renderCustomModels.map((model) => {
      const entry = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, model.modelId, h.engineRuntime?.plan?.backend);
      return {
        id: model.id,
        parentId: model.parentId,
        position: model.position,
        rotation: model.rotation,
        scale: model.scale,
        visible: model.visible,
        localBounds: readStudioBg3dShadowModelLocalBounds(entry?.root),
        // armClearance는 원본과 스킨 검사를 통과한 배역의 골반 관절에만 붙는다.
        fittedCharacter: entry?.joints.some(joint => !!joint.armClearance),
        // 일시 정지 중에도 샘플링한 프레임의 위치는 정지 모델의 경계와 다를 수 있다.
        animated: Boolean(model.animation || model.skpInteractions?.components.length),
      };
    }),
    ...sharedCharacters.map(createStudioShared3dCharacterShadowEntity),
  ]);
  const shadowMapSize = deviceQuality.shadowMapSize || 1_024;
  const keyShadowFit = fitStudioBg3dDirectionalShadowFrustum({
    bounds: shadowSceneBounds.bounds,
    boundsWereClamped: shadowSceneBounds.clamped,
    direction: sceneBaseDocument.lighting.key.direction,
    characterDetail: shadowSceneBounds.canFitCharacter && !immersiveSceneActive
      && deviceQuality.shadows && sceneBaseDocument.render.shadows && sceneBaseDocument.lighting.key.castsShadow,
    focus: sceneBaseDocument.camera.target,
    groundY: 0,
    mapSize: shadowMapSize,
  });
  const fillShadowFit = fitStudioBg3dDirectionalShadowFrustum({
    bounds: shadowSceneBounds.bounds,
    boundsWereClamped: shadowSceneBounds.clamped,
    direction: sceneBaseDocument.lighting.fill.direction,
    focus: sceneBaseDocument.camera.target,
    groundY: 0,
    mapSize: shadowMapSize,
  });

  // 몰입형 브리지는 `WebGLRenderer.xr` 을 구동한다. WebGPU 세션에서 시작을 허용하면
  // `controller.start()` 가 WebGPU canvas 의 controller 로 네이티브 세션을 이미 요청한 뒤에야
  // 엔진 정책이 선택된 WebGPU 를 사용 불가로 만들고 Canvas 를 내리면서 요청 중인 controller 를
  // 파괴한다 — 아티스트의 첫 시도가 조용히 취소된다. 먼저 엔진 선택을 바꾼 뒤 start 를 부르는 것도
  // 답이 아니다: 클릭의 user activation 이 그 사이에 사라진다. 그래서 시작 자체를 막고,
  // 무엇을 해야 하는지 말해 준다.
  const webXrDisabledReason = engineRuntime?.plan?.backend === "webgpu"
    ? "몰입형(AR·VR) 미리보기는 WebGL2 엔진에서만 열려요. 보기 탭의 3D 렌더 엔진에서 WebGL2를 고른 뒤 다시 시도해 주세요."
    : !webXrController
    ? "기존 Three.js 렌더러의 WebXR 연결을 준비하는 중이에요."
    : sceneRecoveryError
      ? "3D 장면 복원 오류를 해결한 뒤 AR·VR 미리보기를 열어 주세요."
      : hasCloneFailure || hasUnavailableSharedCharacter
        ? "불러오지 못한 3D 모델이 있어 모든 공간 경계를 검증할 수 없어요."
        : hasPendingClone || hasPendingSharedCharacter
          ? "모든 3D 모델과 캐릭터가 표시될 때까지 기다려 주세요."
          : isCapturing || isBatchRenderingShots || captureInFlightRef.current
            ? "3D 캡처나 컷 배치 출력이 끝난 뒤 AR·VR 미리보기를 열어 주세요."
            : isRestoringScene
              ? "3D 장면 복원이 끝난 뒤 AR·VR 미리보기를 열어 주세요."
              : isUploadingModel || applyingTemplateId !== null || deletingModelId !== null
                || isSavingTemplate
                ? "3D 소재 작업이 끝난 뒤 AR·VR 미리보기를 열어 주세요."
                : physicsInteractionLocked
                  ? "물리 미리보기를 적용하거나 초기화한 뒤 AR·VR 미리보기를 열어 주세요."
                  : isTransforming || placementActive || measurementActive || surfaceSnapArmed
                    ? "현재 배치, 측정, 변형 도구를 마친 뒤 AR·VR 미리보기를 열어 주세요."
                    : destructiveMutationGuardRef.current.blocksClose
                      ? "진행 중인 3D 변경을 마친 뒤 AR·VR 미리보기를 열어 주세요."
                      : shadowSceneBounds.includedEntityCount === 0
                        ? "몰입형 미리보기에 표시할 3D 오브젝트가 없어요."
                        : shadowSceneBounds.clamped || shadowSceneBounds.rejectedEntityCount > 0
                          ? "일부 3D 오브젝트의 실제 공간 경계를 확인하지 못했어요."
                          : null;
  const mainCameraNearClip = resolveStudioBg3dCameraNearClip(
    sceneBaseDocument.camera.nearClip,
  );
  const { farClip: mainCameraFarClip, maxOrbitDistance: mainCameraMaxOrbitDistance } =
    resolveStudioBg3dCameraDistanceLimits(
      sceneBaseDocument.camera.position, sceneBaseDocument.camera.target,
    );
  const mainCameraUp = resolveStudioBg3dCameraUpVector(sceneBaseDocument.camera);
  Object.assign(h, {
    isBatchRenderingShots,
    savedShots,
    shotBatchSelectedIds,
    selectedShotBatchPasses,
    skyPresetId,
    insertBackgroundIntent,
    transparentInsert,
    deviceQuality,
    hasCloneFailure,
    hasPendingClone,
    hasPendingSharedCharacter,
    hasUnavailableSharedCharacter,
    sharedStageUpdateBlockedReason,
    physicsInteractionLocked,
    transformSpace,
    insertBlocked,
    magicLayerEffectivelyVisibleIds,
    magicLayerSelectedPrimitive,
    magicLayerLensShift,
    magicLayerUnavailableReason,
    shotBatchBlockedReason,
    firstSelectedId,
    selectedPrimitive,
    selectedCustomModel,
    selectedEntity,
    selectedModelCacheEntry,
    selectedSemanticMaterials,
    selectedSemanticAssignments,
    selectedCharacterPassPlan,
    selectedBackgroundPassPlan,
    selectedModelAnimations,
    selectedModelJoints,
    selectedGenericModelManifest,
    selectedGenericModelProxies,
    effectiveGenericModelProxyId,
    selectedIsLocked: selectedIsLocked || (selectedIds.size > 1
      && stageSelectionIssue(layerListItems, selectedIds, effectivelyVisibleLayerIds) !== null),
    selectedEntities,
    canGroundSelection,
    selectedPlaceableModels,
    canPlaceSelectedModelRecipe,
    groundSelectionDisabledReason,
    centerGroundSelectionDisabledReason,
    snapSettingsSummary,
    quadViewHint,
    snapToggleHint,
    lineArtPreviewHint,
    surfaceSnapHint,
    layerListItems,
    sceneHierarchy,
    effectivelyVisibleLayerIds,
    surfaceSnapDisabledReason,
    measurementDisabledReason,
    focusSelectionDisabledReason,
    physicsSelectionUnavailableReason,
    filteredLayerItems,
    ltLineSettings,
    ltToneSettings,
    hasFilledOutput,
    appliedLtPreset,
    appliedLtPresetId,
    appliedMoodRig,
    managedLtUserPreset,
    ltExportAspectRatio,
    ltCaptureSafeFrame,
    ltCaptureSizePreview,
    ltCaptureAspectPresets,
    ltCaptureAspectPresetId,
    ltCaptureAspectLabel,
    placementActive,
    immersiveSceneActive,
    immersiveTransitionActive,
    effectiveIsQuadView,
    mainViewTrackRef,
    isMainOrtho,
    currentFocalLengthMm,
    twoPointPerspectiveActive,
    sunLightState,
    selectedSky,
    panoramaRotation,
    renderedSkyPresetId,
    renderedPanoramaRotation,
    renderedBackgroundSettings,
    fogNear,
    fogFar,
    fogSliderMax,
    primitiveById,
    customModelById,
    sharedCharacterGroundSurfaceRevision,
    staticModelBatches,
    batchedNodeIds,
    shadowSceneBounds,
    shadowMapSize,
    keyShadowFit,
    fillShadowFit,
    webXrDisabledReason,
    mainCameraNearClip,
    mainCameraFarClip,
    mainCameraMaxOrbitDistance,
    mainCameraUp,
  });
}
