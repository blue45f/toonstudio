/* Extracted from StudioBackground3D. Closures keep original identifiers via an `any` host bag. */
"use no memo";
import { useStudioBg3dViewportQuality } from "./useStudioBg3dViewportQuality";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { isStudioBg3dCanvasFactoryPending } from "./studio-bg3d-canvas-renderer-admission";
import { deriveStudioBg3dReadinessState } from "./studio-bg3d-readiness-state";
import type { BgCustomModelInstance, BgPrimitive, StudioBg3dCaptureBackgroundSnapshot, StudioBg3dDeviceSignals } from "./studio-bg3d-editor-runtime-bindings";

export function bindStudioBg3dEditorViewModel(h: Record<string, any>) {
  const {
    Canvas, useState, useStudioBg3dEngineRuntime, collectStudioBg3dEffectivelyVisibleEntityIds,
    resolveStudioBg3dInsertBackgroundFromDocument, isStudioBg3dPhysicsTransientPhase,
    resolveStudioBg3dSharedStageMutationBlockedReason, STUDIO_BG3D_SHOT_BATCH_PASSES, open,
    sharedStageResolution, operation, primitives, selectedIds, transformMode, isTransforming,
    webXrSessionState, isCapturing, physicsPhase, shotBatchExcludedIds, shotBatchPasses, shotBatchProgress,
    customModels, modelRenderer, isUploadingModel, deletingModelId, isRestoringScene, isSavingTemplate,
    applyingTemplateId, failedCloneIds, readyCloneIds, sceneBaseDocument, addProceduralStarterAsset,
    includeSharedCharactersInCapture, sharedCharacterCaptureReadiness, sharedCharacters,
    sharedStageMutationKind, sceneRecoveryError, transformSpaceOverride,
  } = readStudioBg3dEditorBindings(R, h);
  const isBatchRenderingShots = shotBatchProgress !== null;
  const savedShots = sceneBaseDocument.shots ?? [];
  const shotBatchSelectedIds = savedShots
    .filter(({ id }: { id: string }) => !shotBatchExcludedIds.has(id))
    .map(({ id }: { id: string }) => id);
  const selectedShotBatchPasses = STUDIO_BG3D_SHOT_BATCH_PASSES.filter((pass) =>
    shotBatchPasses.has(pass),
  );
  const [captureBackgroundSnapshot, setCaptureBackgroundSnapshot] =
    useState<StudioBg3dCaptureBackgroundSnapshot | null>(null);
  const { deviceSignals, setDeviceSignals, deviceQuality } = useStudioBg3dViewportQuality({
    document: sceneBaseDocument, isCapturing, recoveryCeiling: h.recoveryQuality?.active === true,
  });
  const skyPresetId = sceneBaseDocument.background.skyPresetId;
  const insertBackgroundIntent = resolveStudioBg3dInsertBackgroundFromDocument({
    transparentBackground: sceneBaseDocument.output.transparentBackground,
    backgroundMode: sceneBaseDocument.background.mode,
  });
  const transparentInsert = insertBackgroundIntent.ok
    ? insertBackgroundIntent.plan.transparent
    : false;
  // Next-generation engine admission. The plan owns which renderer the R3F Canvas builds, so it is
  // resolved beside device quality rather than inside the viewport, where a late decision would
  // remount the canvas after the scene had already been hydrated.
  const engineRuntime = useStudioBg3dEngineRuntime({
    enabled: open,
    deviceProfile: deviceQuality.profile,
    antialias: deviceQuality.antialias,
    saveData: deviceSignals.saveData,
    deviceMemoryGb: deviceSignals.deviceMemoryGb,
    observedWebglOnlyFeatures: {
      // The immersive bridge needs WebGLRenderer.xr, so it makes a selected WebGPU plan unavailable
      // until the artist explicitly chooses WebGL2.
      webxr: webXrSessionState.status !== "idle",
      // A character has the same explicit-choice requirement — not because WebGPU cannot load
      // MToon, but because the two implementations shade differently and delivery must match the
      // poser and every other machine. See studio-bg3d-engine-selection.
      vrmCharacters: sharedCharacters.length > 0,
    },
  });
  const readinessState = deriveStudioBg3dReadinessState({
    enginePhase: engineRuntime.phase,
    planStatus: engineRuntime.plan.status,
    selectedBackend: engineRuntime.plan.backend,
    canvasFactoryPending: isStudioBg3dCanvasFactoryPending(engineRuntime),
    hasModelRenderer: modelRenderer != null,
    isRestoringScene: isRestoringScene || engineRuntime.canvasStage !== "rendered",
    deviceLostMessage: engineRuntime.deviceLostMessage,
    planNotice: engineRuntime.plan.notice,
  });
  const hasCloneFailure = customModels.some((model: BgCustomModelInstance) => failedCloneIds.has(model.id));
  const hasPendingClone = customModels.some(
    (model: BgCustomModelInstance) => !readyCloneIds.has(model.id) && !failedCloneIds.has(model.id)
  );
  const hasPendingSharedCharacter = includeSharedCharactersInCapture
    && sharedCharacterCaptureReadiness.phase === "loading";
  const hasUnavailableSharedCharacter = includeSharedCharactersInCapture
    && sharedCharacterCaptureReadiness.phase === "unavailable";
  const sharedStageUpdateBlockedReason =
    resolveStudioBg3dSharedStageMutationBlockedReason({
      operation,
      stageResolution: sharedStageResolution,
      mutationKind: sharedStageMutationKind,
      includeCharactersInCapture: includeSharedCharactersInCapture,
      captureReadiness: sharedCharacterCaptureReadiness,
    });
  const physicsInteractionLocked = isStudioBg3dPhysicsTransientPhase(physicsPhase);
  // 파일 분할 때 계산 자체가 누락됐던 파생값 — 분할 전 StudioBackground3D 원문 그대로 복원
  // (소비처: scene-ops 호스트의 addProceduralStarterAsset 가드, ShapesPanel disabledReason).
  const proceduralStarterDisabledReason = isRestoringScene
    ? "3D 장면을 복원하는 중이에요. 복원이 끝난 뒤 추가할 수 있어요."
    : isUploadingModel || applyingTemplateId !== null || deletingModelId !== null ||
        isSavingTemplate
      ? "다른 3D 소재 작업이 끝난 뒤 추가할 수 있어요."
      : isCapturing || isBatchRenderingShots
        ? "3D 장면을 캡처하는 동안에는 소재를 추가할 수 없어요."
        : physicsInteractionLocked || isTransforming
          ? "물리 미리보기 또는 변형 작업을 마친 뒤 추가할 수 있어요."
          : null;
  const transformSpace =
    transformSpaceOverride ?? (transformMode === "rotate" ? "local" : "world");
  const insertBlocked = Boolean(sceneRecoveryError) || hasCloneFailure || hasPendingClone ||
    hasPendingSharedCharacter || hasUnavailableSharedCharacter || isRestoringScene ||
    physicsInteractionLocked || isBatchRenderingShots;
  const magicLayerEffectivelyVisibleIds =
    collectStudioBg3dEffectivelyVisibleEntityIds([...primitives, ...customModels]);
  const magicLayerSelectedPrimitive = selectedIds.size === 1
    ? primitives.find((primitive: BgPrimitive) => selectedIds.has(primitive.id)) ?? null
    : null;
  const magicLayerLensShift = sceneBaseDocument.camera.lensShift;
  const magicLayerUnavailableReason = operation === "update"
    ? "첫 단계에서는 새 3D 배경을 추가할 때만 매직 마스크를 만들 수 있어요."
    : customModels.length > 0
      ? "첫 단계에서는 외부 모델이 없는 프리미티브 장면만 정확하게 분리할 수 있어요."
      : selectedIds.size !== 1
        ? "보이는 프리미티브 한 개를 선택하면 사용할 수 있어요."
        : !magicLayerSelectedPrimitive
          ? "현재 선택은 프리미티브가 아니어서 매직 마스크를 만들 수 없어요."
          : !magicLayerEffectivelyVisibleIds.has(magicLayerSelectedPrimitive.id)
            ? "숨겨진 프리미티브나 숨겨진 그룹의 자식은 마스크에 나타나지 않아요. 먼저 표시해 주세요."
            : sceneBaseDocument.camera.projection === "orthographic"
              ? "첫 단계의 매직 마스크는 원근 카메라에서만 지원해요."
              : magicLayerLensShift &&
                  (magicLayerLensShift[0] !== 0 || magicLayerLensShift[1] !== 0)
                ? "렌즈 시프트를 0으로 되돌리면 매직 마스크를 만들 수 있어요."
                : sceneBaseDocument.background.mode === "sky-preset" &&
                    sceneBaseDocument.background.skyPresetId !== "blank"
                  ? "첫 단계에서는 단색, 투명, 빈 하늘 배경에서만 매직 마스크를 만들 수 있어요."
                  : sceneBaseDocument.output.tone.mode === "none" ||
                      sceneBaseDocument.output.tone.opacity <= 0
                    ? "매직 마스크를 붙일 컬러 또는 톤 베이스 출력을 먼저 켜 주세요."
                    : null;
  const shotBatchBlockedReason = sceneRecoveryError
    ? "3D 장면 복원 오류를 해결하기 전에는 누락 가능성이 있는 컷을 배치 출력할 수 없어요."
    : hasCloneFailure
      ? "불러오기에 실패한 3D 모델이 있어 컷 배치 출력을 막았어요. 모델 파일 상태를 확인해 주세요."
      : hasPendingClone
        ? "3D 모델 렌더 복제본을 준비하는 중이에요. 모든 모델이 표시된 뒤 컷 배치 출력을 다시 실행해 주세요."
        : hasUnavailableSharedCharacter
          ? "연결된 3D 캐릭터 모델을 불러오지 못해 컷 배치 출력을 막았어요. 캐릭터 레이어의 모델 파일을 확인해 주세요."
          : hasPendingSharedCharacter
            ? "연결된 3D 캐릭터를 준비하는 중이에요. 모든 캐릭터가 표시된 뒤 컷 배치 출력을 다시 실행해 주세요."
            : isRestoringScene
              ? "3D 장면을 복원하는 중이에요. 복원이 끝난 뒤 컷 배치 출력을 실행해 주세요."
              : physicsInteractionLocked
                ? "물리 미리보기 중에는 컷 배치 출력을 실행할 수 없어요. 현재 자세를 적용하거나 미리보기를 초기화해 주세요."
                : isCapturing || isBatchRenderingShots
                  ? "다른 3D 캡처가 진행 중이에요. 완료하거나 취소한 뒤 컷 배치 출력을 다시 실행해 주세요."
                  : null;
  // 선택된 것이 도형(primitives)인지 커스텀 모델(customModels)인지는 배타적이다 — 둘 다 같은
  // selectedId/primitiveObjectsRef를 공유하므로(§4) "primitives에 있으면 도형, 아니면 모델"로 분기한다.
  Object.assign(h, {
    // 파일 분할 때 출력 목록에서 빠져 소비 모듈(레이아웃 VM·캡처/삽입 호스트·이펙트)이
    // ReferenceError 를 던지던 useState 쌍 — 복구. deviceSignals 쌍은 이펙트의 matchMedia
    // 리스너가 setDeviceSignals 를 undefined 로 호출하던 TypeError 의 원인이었다.
    captureBackgroundSnapshot,
    setCaptureBackgroundSnapshot,
    deviceSignals,
    setDeviceSignals,
    proceduralStarterDisabledReason,
    isBatchRenderingShots,
    savedShots,
    shotBatchSelectedIds,
    selectedShotBatchPasses,
    skyPresetId,
    insertBackgroundIntent,
    transparentInsert,
    deviceQuality,
    engineRuntime,
    readinessState,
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
  });
}
