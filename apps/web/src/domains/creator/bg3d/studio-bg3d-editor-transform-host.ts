"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { blockStageHeldArtwork, isStageHeldArtwork } from "./studio-stage-held-artwork-edit";
import { restoreSceneObjectPreviews } from "./studio-bg3d-scene-object-preview";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { updateStudioBg3dModelMaterial, type StudioBg3dModelMaterialUpdate } from "./studio-bg3d-model-material-edit";
import { planStageDialogueFrame } from "./studio-stage-dialogue-frame";
import { commitStageHighFive, type StageHighFiveRequest } from "./studio-stage-high-five";
import { findStageSupportY, isStageSupportModel } from "./studio-stage-support-surface";
import { stageTabletopContacts } from "./studio-stage-tabletop-selection";
import type { StudioBg3dGroundResult } from "./studio-bg3d-ground-command";
import { commitStagePairGaze, type StagePairGazeRequest } from "./studio-stage-pair-gaze";
import { hasDrawingPalmContact } from "./studio-stage-drawing-palm-contact";
import { arrangeStageActor, stageArrangeActorNotice } from "./studio-stage-arrange-actor";
import { commitStageBodyProportions } from "./studio-stage-body-fit";
import { commitStageHandProp, planStageGripRelease, planStagePoseWithProps, type StageHandPropRequest } from "./studio-stage-hand-prop";
import { isStageGripScaleValid, stageGripScaleRequired, stageUniformGripScale } from "./studio-stage-grip-scale";
import { hasStageHeldProp, stageConstraintsBlockGrip } from "./studio-stage-grip-occupancy";
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { useStudioBg3dOutputObjectRegistry } from "./useStudioBg3dOutputObjectRegistry";
import type { BgCustomModelInstance, BgPrimitive, StudioBg3dAnimationPlayback, StudioBg3dCameraSettings, StudioBg3dConstraintLayer } from "./studio-bg3d-editor-runtime-bindings";
import { ensureStudio3dGradeHistory, pushStudio3dGradeCommand } from "./studio-bg3d-grade-history-bridge";
import { captureStudio3dPlatesFromAdapter } from "./studio-bg3d-grade-plates-production";
import { isStudioBg3dSceneEditReady } from "./studio-bg3d-scene-edit-readiness";
import { readStudioBg3dSelectionBounds } from "./studio-bg3d-camera-selection";
import { hasStudioBg3dSelectedAncestor } from "./studio-bg3d-template-instance";
import {
  calculateStudioBg3dMultiSelectFollowerTransform,
  composeStudioBg3dDriverWorldMatrix,
  planStudioBg3dGroundSelection,
  resolveStudioBg3dModeAwareDriverTransform,
  studioBg3dGroundBlockReason,
} from "./studio-bg3d-multi-transform";
import { applyBgCustomModelTransformUpdate, planBgCustomModelPoseUpdate, type CustomModelPoseUpdateInput } from "./studio-bg3d-custom-model-updaters";
import { bindStudioBg3dExpressionEdit } from "./studio-bg3d-expression-edit";
import { finishStageCharacterGesture, previewStageCharacterGesture } from "./studio-bg3d-character-gesture";
import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";

export function attachStudioBg3dEditorTransformHost(h: StudioBg3dEditorHostBag) {
  const {
    measureBg3dObjectSize, PRIMITIVE_DEFS, snapshotStudioBg3dLiveAnimationPlayback,
    readStudioBg3dObjectWorldBounds, fitStudioBg3dCameraToBounds, canonicalSceneDocument,
    createStudioBg3dHistorySnapshot, canSetStudioBg3dParent, applyStudioBg3dSnapToTransform, isBgObjectLocked,
    isBgObjectTransformBlocked, isBgObjectVisible, isStudioBg3dPhysicsTransientPhase,
    planStudioBg3dModelPlacementRecipe, createStudioBg3dRigPoseBakeHistoryTransition,
    DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK, DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER,
    buildStudioBg3dSurfacePresetOverride, STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS,
    calculateStudioBg3dThreeReparentTransform, resolveStudioBg3dThreeCenterGroundLocalPosition, primitives,
    setPrimitives, selectedIds, transformMode, isCapturing, setError, setViewportHinted, isBatchRenderingShots,
    snapSettings, setSurfaceSnapStatus, customModels, setCustomModels, modelAnimationTimeReadersRef,
    modelRigBakeReadersRef, isRestoringScene, sceneBaseDocument, setSceneBaseDocument, captureRef,
    viewportApiRef, primitiveObjectsRef, dragInitialSelectedTransformsRef, dragInitialFirstTransformRef,
    modelRootCacheRef, captureInFlightRef, physicsPhaseRef, physicsRuntimeSourceRef,
    replaceCanonicalDocumentState, physicsInteractionLocked, commitImmediateHistoryTransition,
    selectedIdsRef, firstSelectedId, primitiveById, customModelById, setRefTick,
  } = readStudioBg3dEditorBindings(R, h);

  const applyMultiSelectDelta = (snap: boolean) => {
    if (!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])) return;
    if (blockStageHeldArtwork(h, selectedIds)) return;
    const firstObj = primitiveObjectsRef.current.get(firstSelectedId!);
    const initialFirst = dragInitialFirstTransformRef.current;
    if (!firstObj || !initialFirst) return;
    const live = physicsRuntimeSourceRef.current;
    const hasSelectedTransformDriverAncestor = (item: BgPrimitive | BgCustomModelInstance) =>
      hasStudioBg3dSelectedAncestor(
        item,
        selectedIds,
        (id: string) => primitiveById.get(id) ?? customModelById.get(id),
        (ancestor: BgPrimitive | BgCustomModelInstance) => !isBgObjectTransformBlocked(ancestor),
      );
    let gripWorld: typeof firstObj.matrixWorld | undefined;
    let inherited = false;
    let previousScale: readonly [number, number, number] | undefined;
    let rejected = false;
    if (transformMode === "scale" && stageGripScaleRequired(live, selectedIds)) {
      // 크기 모드에는 종료 시 위치·각도 스냅이 없다. 자식 기즈모의 복구값을 새 배율로 읽지 않는다.
      if (snap) return;
      const before = h.gizmoDragBeforeHistoryRef?.current;
      const source = live.customModels.find(item => item.id === firstSelectedId)
        ?? live.primitives.find(item => item.id === firstSelectedId);
      const start = before?.customModels.find(item => item.id === firstSelectedId)?.scale
        ?? before?.primitives.find(item => item.id === firstSelectedId)?.scale;
      if (!source || !start) return;
      previousScale = source.scale;
      const scale = stageUniformGripScale(start, firstObj.scale.toArray(), source.scale);
      inherited = hasSelectedTransformDriverAncestor(source);
      // 자식부터 고른 경우에도 시작 월드 행렬에서 한 번만 확대한다. 선택한 부모가 같은 배율을 물려준다.
      gripWorld = initialFirst.worldMatrix.clone().scale(firstObj.scale.clone().setScalar(scale[0] / start[0]));
      firstObj.scale.fromArray(inherited ? start : scale);
    }
    firstObj.updateWorldMatrix(true, false);
    firstObj.parent?.updateWorldMatrix(true, false);
    const driverLocal = resolveStudioBg3dModeAwareDriverTransform(
      {
        position: [firstObj.position.x, firstObj.position.y, firstObj.position.z],
        rotation: [firstObj.rotation.x, firstObj.rotation.y, firstObj.rotation.z],
        scale: [firstObj.scale.x, firstObj.scale.y, firstObj.scale.z],
      },
      transformMode,
      snap,
      snapSettings,
    );
    const effectiveDriverWorldMatrix = gripWorld ?? (snap && snapSettings.enabled
      ? composeStudioBg3dDriverWorldMatrix(driverLocal, firstObj.parent?.matrixWorld ?? null)
      : firstObj.matrixWorld);

    const patchTransform = (item: BgPrimitive | BgCustomModelInstance, isFirst: boolean) => {
      if (isFirst) {
        return inherited ? item : { ...item, ...driverLocal };
      }
      const initial = dragInitialSelectedTransformsRef.current.get(item.id);
      const object = primitiveObjectsRef.current.get(item.id);
      if (!initial || !object) {
        if (gripWorld) rejected = true;
        return item;
      }
      object.parent?.updateWorldMatrix(true, false);
      const targetLocal = calculateStudioBg3dMultiSelectFollowerTransform({
        initialDriverWorldMatrix: initialFirst.worldMatrix,
        effectiveDriverWorldMatrix,
        initialTargetWorldMatrix: initial.worldMatrix,
        targetParentWorldMatrix: object.parent?.matrixWorld,
      });
      if (gripWorld && (!targetLocal || !isStageGripScaleValid(targetLocal.scale))) rejected = true;
      return targetLocal ? { ...item, ...targetLocal } : item;
    };

    const nextPrimitives = live.primitives.map((p: BgPrimitive) => {
      if (
        !selectedIds.has(p.id) ||
        isBgObjectTransformBlocked(p) ||
        p.id !== firstSelectedId && hasSelectedTransformDriverAncestor(p)
      ) return p;
      return patchTransform(p, p.id === firstSelectedId) as BgPrimitive;
    });
    const nextCustomModels = live.customModels.map((m: BgCustomModelInstance) => {
      if (
        !selectedIds.has(m.id) ||
        isBgObjectTransformBlocked(m) ||
        m.id !== firstSelectedId && hasSelectedTransformDriverAncestor(m)
      ) return m;
      return patchTransform(m, m.id === firstSelectedId) as BgCustomModelInstance;
    });
    // 한 물체라도 저장 범위를 넘거나 역변환을 못 하면 기즈모까지 직전 크기에 둔다.
    if (rejected && previousScale) {
      firstObj.scale.fromArray(previousScale);
      firstObj.updateWorldMatrix(true, true);
      return;
    }
    replaceCanonicalDocumentState({ primitives: nextPrimitives, customModels: nextCustomModels });
  };
  h.applyMultiSelectDelta = applyMultiSelectDelta;
  const updateTransform = (
    id: string,
    patch: Partial<Pick<BgPrimitive, "position" | "rotation" | "scale">>,
    options: { readonly snap?: boolean } = {}
  ) => {
    if (!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])) return;
    const shouldSnap = options.snap !== false;
    setPrimitives((prev: BgPrimitive[]) =>
      prev.map((p: BgPrimitive) => {
        if (p.id !== id) return p;
        if (isBgObjectTransformBlocked(p)) return p;
        const next = { ...p, ...patch };
        if (patch.scale && stageGripScaleRequired(physicsRuntimeSourceRef.current, new Set([id]))) {
          next.scale = stageUniformGripScale(p.scale, patch.scale, p.scale);
        }
        if (shouldSnap && (patch.position || patch.rotation)) {
          const snapped = applyStudioBg3dSnapToTransform(
            {
              position: next.position,
              rotation: next.rotation,
            },
            snapSettings
          );
          if (patch.position) next.position = snapped.position;
          if (patch.rotation) next.rotation = snapped.rotation;
        }
        return next;
      })
    );
  };
  h.updateTransform = updateTransform;
  h.getCustomModels = () => physicsRuntimeSourceRef.current.customModels;
  h.getSelectedCustomModel = () => {
    const live = physicsRuntimeSourceRef.current.customModels;
    const activeIds = selectedIdsRef.current;
    return live.find((model: BgCustomModelInstance) => activeIds.has(model.id)) ?? h.selectedCustomModel ?? null;
  };
  function updateCustomModelTransform(
    id: string,
    patchOrField: Partial<Pick<BgCustomModelInstance, "position" | "rotation" | "scale">> | "position" | "rotation" | "scale",
    optionsOrAxis: { readonly snap?: boolean } | 0 | 1 | 2 = {},
    axisValue?: number,
  ) {
    if (!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])) return;
    if (typeof patchOrField === "string" && (typeof optionsOrAxis !== "number" || typeof axisValue !== "number" || !Number.isFinite(axisValue))) return;
    const model = physicsRuntimeSourceRef.current.customModels.find(item => item.id === id);
    if (!model || isBgObjectTransformBlocked(model) || blockStageHeldArtwork(h, id)) return;
    const live = physicsRuntimeSourceRef.current;
    const resizing = typeof patchOrField === "string" ? patchOrField === "scale" : Boolean(patchOrField.scale);
    if (resizing && stageGripScaleRequired(live, new Set([id]))) {
      const patch = typeof patchOrField === "string" ? {} : patchOrField;
      const raw: [number, number, number] = [...(patch.scale ?? model.scale)];
      if (typeof optionsOrAxis === "number" && axisValue !== undefined) raw[optionsOrAxis] = axisValue;
      // 축별 편집은 현재 비율을 지킨다. 이미 찌그러진 최상위 배역에 명시한 균일 크기는 그대로 복구한다.
      const uniform = patch.scale && !model.parentId && raw.every(value => value === raw[0]) && hasStageHeldProp(live.customModels, id);
      const scale = stageUniformGripScale(uniform ? [1, 1, 1] : model.scale, raw, model.scale);
      patchOrField = { ...patch, scale };
    }
    setCustomModels((prev: BgCustomModelInstance[]) =>
      applyBgCustomModelTransformUpdate(prev, id, patchOrField, optionsOrAxis, axisValue, snapSettings),
    );
  }
  h.updateCustomModelTransform = updateCustomModelTransform;
  function updateCustomModelMaterial(id: string, update: StudioBg3dModelMaterialUpdate, atomic = false) {
    if (!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0]) || captureInFlightRef.current || h.cameraLensInteractionLocked?.()) return;
    const live = physicsRuntimeSourceRef.current;
    if (blockStageHeldArtwork(h, id)) return;
    const next = updateStudioBg3dModelMaterial(live, id, update);
    if (!next) return;
    if (atomic) commitImmediateHistoryTransition(live.primitives, next, live.document);
    replaceCanonicalDocumentState({ customModels: next });
  }
  h.updateCustomModelMaterial = updateCustomModelMaterial;
  function updateCustomModelAnimation(
    id: string,
    update: StudioBg3dAnimationPlayback | null | ((current: StudioBg3dAnimationPlayback) => StudioBg3dAnimationPlayback),
  ) {
    if (blockStageHeldArtwork(h, id)) return;
    setCustomModels((prev: BgCustomModelInstance[]) => prev.map((model: BgCustomModelInstance) => {
      if (model.id !== id) return model;
      if (update === null) return { ...model, animation: undefined };
      const stored = model.animation ?? DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK;
      const liveTimeSeconds = modelAnimationTimeReadersRef.current.get(id)?.();
      const current = snapshotStudioBg3dLiveAnimationPlayback(stored, liveTimeSeconds);
      const animation = typeof update === "function" ? update(current) : update;
      return { ...model, animation: { ...animation } };
    }));
  }
  h.updateCustomModelAnimation = updateCustomModelAnimation;
  const canEditRig = () => isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0]) && !captureInFlightRef?.current && !h.cameraLensInteractionLocked?.();
  const stageTransformBlocked = () => Boolean(h.frozenCut || h.placementActive || h.placementSession?.phase === "preview"
    || h.physicsInteractionLocked || h.isTransforming || h.isUploadingModel || h.applyingTemplateId
    || h.deletingModelId || h.immersiveSceneActive);
  const handEditContext = () => ({
    physicsRuntimeSourceRef, modelRootCacheRef, backend: h.engineRuntime?.plan?.backend, editingHost: h,
    commitImmediateHistoryTransition, replaceCanonicalDocumentState,
    readyCloneIds: h.readyCloneIds, failedCloneIds: h.failedCloneIds,
    effectivelyVisibleLayerIds: h.effectivelyVisibleLayerIds,
    blocked: stageTransformBlocked(),
  });
  h.commitStageHighFive = (request: StageHighFiveRequest) => canEditRig() && commitStageHighFive(handEditContext(), request);
  h.commitStagePairGaze = (request: StagePairGazeRequest) =>
    canEditRig() ? commitStagePairGaze({ ...handEditContext(), linkedHost: h }, request) : "blocked";
  h.commitStageHandProp = (request: StageHandPropRequest) => canEditRig()
    && !blockStageHeldArtwork(h, request.propId) && commitStageHandProp(handEditContext(), request);
  h.commitStageBodyProportions = request => {
    if (!canEditRig() || stageTransformBlocked() || selectedIdsRef.current.size !== 1
      || !selectedIdsRef.current.has(request.actorId) || hasDrawingPalmContact(h)) return false;
    finishStageCharacterGesture(h);
    return commitStageBodyProportions(handEditContext(), request);
  };
  h.finishStageHandGesture = id => finishStageCharacterGesture(h, "hand", id);
  h.updateCustomModelPose = (id: string, update: CustomModelPoseUpdateInput, edit) => {
    if (!canEditRig() || (edit && stageTransformBlocked()) || blockStageHeldArtwork(h, id)) return false;
    if (update === null && hasStageHeldProp(physicsRuntimeSourceRef.current.customModels, id)) return false;
    if (!edit) finishStageCharacterGesture(h);
    const live = physicsRuntimeSourceRef.current;
    const plan = planStagePoseWithProps(handEditContext(), id, models =>
      planBgCustomModelPoseUpdate(models, id, update, modelRootCacheRef?.current, h.engineRuntime?.plan?.backend));
    if (!plan) return false;
    if (edit === "hand-drag") {
      previewStageCharacterGesture(h, "hand", id, plan.customModels);
      return true;
    }
    if (plan.command) commitImmediateHistoryTransition?.(live.primitives, plan.customModels, live.document, createStudioBg3dHistorySnapshot(live), plan.command);
    replaceCanonicalDocumentState({ customModels: plan.customModels });
    return true;
  };
  bindStudioBg3dExpressionEdit(h, canEditRig, stageTransformBlocked);
  function updateCustomModelConstraints(
    id: string,
    update: StudioBg3dConstraintLayer | null | ((current: StudioBg3dConstraintLayer) => StudioBg3dConstraintLayer),
  ) {
    if (blockStageHeldArtwork(h, id)) return;
    setCustomModels((previous: BgCustomModelInstance[]) => {
      const index = previous.findIndex(model => model.id === id);
      const model = previous[index];
      if (!model) return previous;
      const current: StudioBg3dConstraintLayer = model.constraints
        ? {
            ...model.constraints,
            aims: Array.isArray(model.constraints.aims) ? model.constraints.aims : [],
            twoBoneIks: Array.isArray(model.constraints.twoBoneIks) ? model.constraints.twoBoneIks : [],
          }
        : DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER;
      const constraints = typeof update === "function" ? update(current) : update;
      // 같은 입력 안에서 소품을 들거나 분리했을 수 있다. 거절하면 정본과 이력 모두 그대로 둔다.
      if (stageConstraintsBlockGrip(constraints) && hasStageHeldProp(previous, id)) return previous;
      const next = previous.slice();
      next[index] = {
        ...model,
        constraints: constraints ? {
          ...constraints,
          aims: constraints.aims.map((aim) => ({ ...aim, target: [...aim.target] })),
          twoBoneIks: constraints.twoBoneIks.map((ik) => ({
            ...ik,
            target: [...ik.target],
            poleTarget: [...ik.poleTarget],
          })),
        } : undefined,
      };
      return next;
    });
  }
  h.updateCustomModelConstraints = updateCustomModelConstraints;
  function reparentSceneEntity(id: string, nextParentId: string | null): void {
    const entities = [...primitives, ...customModels];
    const entity = entities.find((candidate: BgPrimitive | BgCustomModelInstance) => candidate.id === id);
    if (
      !entity ||
      isBgObjectLocked(entity) || blockStageHeldArtwork(h, id) || blockStageHeldArtwork(h, nextParentId) ||
      ("handGrip" in entity && entity.handGrip && entity.parentId === nextParentId) ||
      !canSetStudioBg3dParent(entities, id, nextParentId)
    ) {
      return;
    }
    const preserved = calculateStudioBg3dThreeReparentTransform(entities, id, nextParentId);
    if (!preserved) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.skewParent", "현재 부모 변환에는 기울어짐이 생겨 위치를 보존할 수 없어요. 부모의 비균일 크기 조정을 확인해 주세요."));
      return;
    }
    if ("handGrip" in entity && entity.handGrip && entity.parentId !== nextParentId) {
      if (!canEditRig()) return;
      const live = physicsRuntimeSourceRef.current;
      const pair = planStageGripRelease(handEditContext(), id);
      if (!pair || !live.customModels.includes(entity) || pair[0].id !== entity.parentId) return;
      const [actor, prop] = pair;
      const next = live.customModels.map((item: BgCustomModelInstance) =>
        item.id === actor.id ? actor : item.id === id ? { ...prop, ...preserved, parentId: nextParentId } : item);
      commitImmediateHistoryTransition(live.primitives, next, live.document, createStudioBg3dHistorySnapshot(live), {
        commandId: "studio.bg3d.hand.prop", label: "손에서 소품 분리",
      });
      replaceCanonicalDocumentState({ customModels: next });
      return;
    }
    const apply = <T extends BgPrimitive | BgCustomModelInstance>(candidate: T): T => {
      if (candidate.id !== id) return candidate;
      return {
        ...candidate,
        parentId: nextParentId,
        ...preserved,
      };
    };
    setPrimitives((current: BgPrimitive[]) => current.map(apply) as BgPrimitive[]);
    setCustomModels((current: BgCustomModelInstance[]) => current.map(apply) as BgCustomModelInstance[]);
  }
  h.reparentSceneEntity = reparentSceneEntity;
  function bakeCustomModelRigConstraints(id: string): void {
    if (
      blockStageHeldArtwork(h, id) || hasStageHeldProp(physicsRuntimeSourceRef.current.customModels, id) ||
      captureInFlightRef.current || isCapturing || isRestoringScene ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    ) return;
    const model = customModels.find((candidate: BgCustomModelInstance) => candidate.id === id);
    const hasEffectiveConstraint = Boolean(
      model?.constraints?.enabled && (
        model.constraints.aims.some((aim: { weight: number }) => aim.weight > 0) ||
        model.constraints.twoBoneIks.some((ik: { weight: number }) => ik.weight > 0)
      )
    );
    if (!model || !hasEffectiveConstraint) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.enableConstraintFirst", "굽기 전에 강도가 0보다 큰 IK 또는 에임 제약을 켜 주세요."));
      return;
    }
    const snapshot = modelRigBakeReadersRef.current.get(id)?.() ?? null;
    if (!snapshot) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.rigFixFailed", "현재 리그 결과를 안전하게 고정할 수 없어요. 조인트 계층·크기 변환과 모델 준비 상태를 확인해 주세요."));
      return;
    }
    const transition = createStudioBg3dRigPoseBakeHistoryTransition(model.animation, snapshot);
    if (!transition) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.frameNormalizeFailed", "현재 표시 프레임을 정적 포즈로 정규화하지 못했어요."));
      return;
    }
    const beforeCustomModels = customModels.map((candidate: BgCustomModelInstance) => {
      if (!candidate.animation) return candidate;
      const animation = candidate.id === id
        ? transition.beforeAnimation
        : snapshotStudioBg3dLiveAnimationPlayback(
            candidate.animation,
            modelAnimationTimeReadersRef.current.get(candidate.id)?.(),
          );
      return animation ? { ...candidate, animation } : candidate;
    });
    const nextCustomModels = beforeCustomModels.map((candidate: BgCustomModelInstance) => candidate.id === id
      ? { ...candidate, ...transition.patch }
      : candidate
    );
    commitImmediateHistoryTransition(
      primitives,
      nextCustomModels,
      sceneBaseDocument,
      createStudioBg3dHistorySnapshot({
        primitives,
        customModels: beforeCustomModels,
        document: sceneBaseDocument,
      }),
    );
    setError(null);
    setCustomModels(nextCustomModels);
  }
  h.bakeCustomModelRigConstraints = bakeCustomModelRigConstraints;
  const updateColor = (id: string, color: string) => {
    setPrimitives((prev: BgPrimitive[]) => prev.map((p: BgPrimitive) => (p.id === id ? { ...p, color } : p)));
  };
  h.updateColor = updateColor;
  const applySurfacePreset = (id: string, presetId: string | null) => {
    setPrimitives((prev: BgPrimitive[]) =>
      prev.map((p: BgPrimitive) =>
        p.id === id
          ? {
              ...p,
              materialOverride:
                presetId === null ? undefined : buildStudioBg3dSurfacePresetOverride(presetId) ?? undefined,
            }
          : p,
      ),
    );
  };
  h.applySurfacePreset = applySurfacePreset;
  function togglePrimitiveFlag(id: string, flag: "visible" | "locked") {
    setPrimitives((prev: BgPrimitive[]) =>
      prev.map((p: BgPrimitive) => {
        if (p.id !== id) return p;
        if (flag === "visible") return { ...p, visible: !isBgObjectVisible(p) };
        return { ...p, locked: !isBgObjectLocked(p) };
      })
    );
  }
  h.togglePrimitiveFlag = togglePrimitiveFlag;
  function toggleCustomModelFlag(id: string, flag: "visible" | "locked") {
    if (blockStageHeldArtwork(h, id)) return;
    setCustomModels((prev: BgCustomModelInstance[]) =>
      prev.map((m: BgCustomModelInstance) => {
        if (m.id !== id) return m;
        if (flag === "visible") return { ...m, visible: !isBgObjectVisible(m) };
        return { ...m, locked: !isBgObjectLocked(m) };
      })
    );
  }
  h.toggleCustomModelFlag = toggleCustomModelFlag;
  function renameBgObject(id: string, kind: "primitive" | "model") {
    const item = kind === "primitive" ? primitives.find((p: BgPrimitive) => p.id === id) : customModels.find((m: BgCustomModelInstance) => m.id === id);
    if (!item) return;
    const currentName = item.name || (kind === "primitive" ? PRIMITIVE_DEFS[(item as BgPrimitive).kind].label : "3D 모델");
    let newName: string | null;
    try { newName = window.prompt("새 이름을 입력하세요", currentName); } catch { return; }
    if (newName === null) return;
    const trimmed = newName.trim();
    if (kind === "primitive") setPrimitives((prev: BgPrimitive[]) => prev.map((p: BgPrimitive) => p.id === id ? { ...p, name: trimmed || undefined } : p));
    else setCustomModels((prev: BgCustomModelInstance[]) => prev.map((m: BgCustomModelInstance) => m.id === id ? { ...m, name: trimmed || undefined } : m));
  }
  h.renameBgObject = renameBgObject;
  const groundChecks = {
    effectivelyVisibleLayerIds: h.effectivelyVisibleLayerIds,
    isSupportModel: (model: BgCustomModelInstance) => isStageSupportModel(h, model),
  };
  h.hasGroundTarget = !isStageHeldArtwork(h, selectedIds) && Boolean(h.selectedEntities?.some(entity => !studioBg3dGroundBlockReason(entity, groundChecks)));
  function groundSelectedEntity(): StudioBg3dGroundResult {
    if (!canEditRig() || stageTransformBlocked() || h.isCapturing || h.isBatchRenderingShots
      || h.sectionAuthoring?.active || h.sectionAuthoring?.busy) return { status: "busy" };
    const targets = selectedIdsRef.current;
    if (!targets.size) return { status: "empty" };
    if (blockStageHeldArtwork(h, targets)) return { status: "unavailable" };
    const live = physicsRuntimeSourceRef.current;
    // 받침대와 바닥도 접지 높이에 영향을 준다.
    restoreSceneObjectPreviews(primitiveObjectsRef);
    const tabletopSupports = stageTabletopContacts(h, live.customModels, live.primitives, targets);
    if (typeof tabletopSupports === "string") return { status: "unavailable" };
    const plan = planStudioBg3dGroundSelection({
      ...groundChecks,
      tabletopSupports,
      selectedIds: targets,
      primitives: live.primitives,
      customModels: live.customModels,
      findSupportY: (foot, excluded) => findStageSupportY(h, foot, excluded),
      readSceneObject: (id: string) => primitiveObjectsRef.current.get(id),
    });
    if (!plan.changed) return plan.result;
    commitImmediateHistoryTransition(
      plan.primitives,
      plan.customModels,
      live.document,
      createStudioBg3dHistorySnapshot(live),
      { commandId: "studio.bg3d.transform.ground", label: "바닥에 접지", source: "inspector" },
    );
    replaceCanonicalDocumentState({
      primitives: plan.primitives,
      customModels: plan.customModels,
    });
    return plan.result;
  }
  h.groundSelectedEntity = groundSelectedEntity;
  function placeSelectedModelRecipe() {
    if (physicsInteractionLocked) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.physicsLocked", "물리 미리보기 중에는 장면 변형 도구를 잠가요."));
      return;
    }
    if (!canEditRig() || stageTransformBlocked() || h.isCapturing || h.isBatchRenderingShots) return;
    const selectedIds = selectedIdsRef.current;
    const { primitives, customModels, document: sceneBaseDocument } = physicsRuntimeSourceRef.current;
    if (blockStageHeldArtwork(h, selectedIds)) return;
    if (selectedIds.size === 0) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.selectCustomModel", "배치 정리할 커스텀 모델을 선택해 주세요."));
      return;
    }
    if (selectedIds.size > STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.arrangeMaxInputs", { max: STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS }, `배치 정리는 한 번에 최대 ${STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS}개까지 지원해요.`));
      return;
    }

    // 배역과 일반 물체를 함께 고르면 각각 맞춘 뒤 한 번에 기록한다.
    const models: BgCustomModelInstance[] = [];
    for (const id of selectedIds) {
      const model = customModels.find((candidate: BgCustomModelInstance) => candidate.id === id);
      if (!model) {
        setError(frozenStatus6Text("studio.frozenStatus6.transform.customModelOnly", "배치 정리는 커스텀 모델에만 사용할 수 있어요."));
        return;
      }
      models.push(model);
    }
    if (models.every((model) => isBgObjectTransformBlocked(model))) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.unlockObjectFirst", "선택한 객체의 잠금을 먼저 해제해 주세요."));
      return;
    }

    const transformById = new Map<string, Pick<BgCustomModelInstance, "position" | "rotation" | "scale">>();
    let successCount = 0;
    let skippedActor = false;
    let firstFailure: string | null = null;
    for (const model of models) {
      if (transformById.size >= STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS) break;
      if (isBgObjectTransformBlocked(model)) continue;
      const source = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, model.modelId, h.engineRuntime?.plan?.backend);
      const position = arrangeStageActor(h, model, source);
      if (position === null) {
        skippedActor = true;
        continue;
      }
      if (position) {
        if (Math.abs(position[1] - model.position[1]) > 1e-7) {
          transformById.set(model.id, { position, rotation: model.rotation, scale: model.scale });
        }
        successCount += 1;
        continue;
      }
      const root = source?.root;
      const boundingSize = root
        ? measureBg3dObjectSize(root)
        : ([2, 2, 2] as [number, number, number]);
      const result = planStudioBg3dModelPlacementRecipe({
        position: model.position,
        rotation: model.rotation,
        scale: model.scale,
        boundingSize,
        autoFitTargetSize: 2,
        groundY: 0,
        yawDegrees: 0,
      });
      if (!result.ok) {
        firstFailure ??= result.reason;
        continue;
      }
      successCount += 1;
      transformById.set(model.id, {
        position: [...result.position] as [number, number, number],
        rotation: [...result.rotation] as [number, number, number],
        scale: [...result.scale] as [number, number, number],
      });
    }

    if (successCount === 0) {
      setSurfaceSnapStatus(null);
      setError(skippedActor ? stageArrangeActorNotice() : firstFailure ?? frozenStatus6Text("studio.frozenStatus6.transform.arrangeFailed", "배치 정리를 적용할 수 없어요."));
      return;
    }

    if (transformById.size) {
      const nextCustomModels = customModels.map(model => {
        const next = transformById.get(model.id);
        return next ? { ...model, ...next } : model;
      });
      commitImmediateHistoryTransition(primitives, nextCustomModels, sceneBaseDocument);
      setCustomModels(nextCustomModels);
    }
    setError(null);
    setSurfaceSnapStatus({
      tone: skippedActor ? "info" : "success",
      message: `${successCount}개 배치를 정리했어요` + (skippedActor ? ". " + stageArrangeActorNotice() : ""),
    });
  }
  h.placeSelectedModelRecipe = placeSelectedModelRecipe;
  function centerAndGroundSelectedEntity() {
    if (selectedIds.size !== 1 || isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return;
    const id = selectedIds.values().next().value;
    if (typeof id !== "string" || blockStageHeldArtwork(h, id)) return;
    const primitive = primitives.find((candidate: BgPrimitive) => candidate.id === id);
    const model = customModels.find((candidate: BgCustomModelInstance) => candidate.id === id);
    const entity = primitive ?? model;
    if (!entity || isBgObjectTransformBlocked(entity)) return;

    const object = primitiveObjectsRef.current.get(id);
    if (!object) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.geometryNotReady", "선택한 객체의 지오메트리를 아직 준비하지 못했어요. 모델이 표시된 뒤 다시 시도해 주세요."));
      return;
    }

    restoreSceneObjectPreviews(primitiveObjectsRef);
    const nextLocalPosition = resolveStudioBg3dThreeCenterGroundLocalPosition(object);
    if (!nextLocalPosition) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.geometryBoundsInvalid", "선택한 객체의 지오메트리 경계가 올바르지 않아 원점 정렬을 취소했어요."));
      return;
    }

    const currentPosition = entity.position;
    if (currentPosition.every(
      (value: number, index: number) => Math.abs(value - nextLocalPosition[index]) <= 1e-6
    )) {
      setError(null);
      return;
    }

    const nextPrimitives = primitive
      ? primitives.map((candidate: BgPrimitive) => candidate.id === id
        ? { ...candidate, position: nextLocalPosition }
        : candidate)
      : primitives;
    const nextCustomModels = model
      ? customModels.map((candidate: BgCustomModelInstance) => candidate.id === id
        ? { ...candidate, position: nextLocalPosition }
        : candidate)
      : customModels;

    // Explicit editor commands enter history immediately, avoiding the normal 400 ms debounce and
    // guaranteeing one-step undo even when the user invokes another command right away.
    commitImmediateHistoryTransition(nextPrimitives, nextCustomModels, sceneBaseDocument);
    setPrimitives(nextPrimitives);
    setCustomModels(nextCustomModels);
    setError(null);
  }
  h.centerAndGroundSelectedEntity = centerAndGroundSelectedEntity;
  function commitCameraViewCommand(
    beforeView: StudioBg3dCameraSettings,
    nextView: StudioBg3dCameraSettings,
    dialogue?: NonNullable<ReturnType<typeof planStageDialogueFrame>>,
  ): boolean {
    const viewport = viewportApiRef.current;
    const source = dialogue?.live.document ?? sceneBaseDocument;
    const beforeDocument = canonicalSceneDocument({ ...source, camera: beforeView });
    const nextDocument = canonicalSceneDocument({ ...source, camera: nextView });
    if (!viewport || !beforeDocument || !nextDocument) {
      viewport?.applyView(beforeView);
      setError(frozenStatus6Text("studio.frozenStatus6.transform.cameraViewUnsafe", "카메라 구도를 안전한 장면 상태로 만들지 못해 명령을 취소했어요."));
      return false;
    }
    const moving = dialogue && dialogue.models !== dialogue.live.customModels;
    if (!moving && JSON.stringify(beforeDocument.camera) === JSON.stringify(nextDocument.camera)) {
      setError(null);
      return true;
    }
    if (!viewport.applyView(nextDocument.camera)) {
      viewport.applyView(beforeDocument.camera);
      setError(frozenStatus6Text("studio.frozenStatus6.transform.projectionNotReady", "현재 카메라 투영이 아직 준비되지 않아 구도를 변경하지 않았어요."));
      return false;
    }
    const target = nextDocument.camera.target;
    const position = nextDocument.camera.position;
    const radius = Math.hypot(
      position[0] - target[0],
      position[1] - target[1],
      position[2] - target[2],
    ) || 1;
    const yaw = Math.atan2(position[0] - target[0], position[2] - target[2]);
    const pitch = Math.asin(Math.max(-1, Math.min(1, (position[1] - target[1]) / radius)));
    if (!h.gradeHistoryRef) h.gradeHistoryRef = { current: null };
    const grade = ensureStudio3dGradeHistory(h.gradeHistoryRef.current, beforeDocument);
    const graded = pushStudio3dGradeCommand(grade, {
      id: "set-camera",
      yaw,
      pitch,
      fov: nextDocument.camera.fovDegrees,
    });
    h.gradeHistoryRef.current = graded;
    // Keep the production camera write (lens/up/near) but share the offered command path + plates.
    void captureStudio3dPlatesFromAdapter(graded.scene, 48, 27, captureRef?.current?.adapter ?? null);
    const prior = dialogue?.live ?? { primitives, customModels };
    const nextModels = dialogue?.models ?? prior.customModels;
    commitImmediateHistoryTransition(
      prior.primitives,
      nextModels,
      nextDocument,
      createStudioBg3dHistorySnapshot({ ...prior, document: beforeDocument }),
      dialogue
        ? { preserveBeforeCamera: true, commandId: "studio.bg3d.pair.frame", label: "두 사람 대화 구도" }
        : { preserveBeforeCamera: true },
    );
    if (moving) replaceCanonicalDocumentState({ customModels: [...nextModels], document: nextDocument });
    else setSceneBaseDocument(nextDocument);
    setViewportHinted(true);
    setError(null);
    return true;
  }
  h.commitCameraViewCommand = commitCameraViewCommand;
  h.commitStageDialogueFrame = request => {
    if (!canEditRig() || stageTransformBlocked() || h.cameraFrameLocked || h.sharedCharacters?.length) return false;
    restoreSceneObjectPreviews(primitiveObjectsRef);
    const frame = viewportApiRef.current?.readFramingState();
    const plan = frame && planStageDialogueFrame(h, request, frame, h.engineRuntime?.plan?.backend);
    return Boolean(frame && plan && commitCameraViewCommand(frame.view, plan.view, plan));
  };
  function zoomCameraBy(distanceFactor: number): void {
    if (
      isCapturing || isBatchRenderingShots || isRestoringScene ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    ) return;
    const viewport = viewportApiRef.current;
    if (!viewport) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.cameraNotReady", "카메라가 아직 준비되지 않았어요. 잠시 후 다시 시도해 주세요."));
      return;
    }
    const beforeView = viewport.readView();
    if (!viewport.zoomBy(distanceFactor)) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.zoomLimit", "현재 카메라에서는 더 확대하거나 축소할 수 없어요."));
      return;
    }
    const nextView = viewport.readView();
    commitCameraViewCommand(beforeView, nextView);
  }
  h.zoomCameraBy = zoomCameraBy;
  function applyCameraPreset(presetId: string): void {
    if (
      isCapturing || isBatchRenderingShots || isRestoringScene ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    ) return;
    const viewport = viewportApiRef.current;
    if (!viewport) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.cameraNotReady", "카메라가 아직 준비되지 않았어요. 잠시 후 다시 시도해 주세요."));
      return;
    }
    const beforeView = viewport.readView();
    if (!viewport.applyPreset(presetId)) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.presetApplyFailed", "선택한 카메라 프리셋을 적용하지 못했어요."));
      return;
    }
    commitCameraViewCommand(beforeView, viewport.readView());
  }
  h.applyCameraPreset = applyCameraPreset;
  function focusSelectedEntity() {
    if (captureInFlightRef.current || h.focusSelectionDisabledReason) {
      setError(h.focusSelectionDisabledReason ?? frozenStatus6Text("studio.frozenStatus6.transform.fitAfterCapture", "3D 장면 캡처가 끝난 뒤 화면 맞춤을 사용해 주세요."));
      return;
    }
    restoreSceneObjectPreviews(primitiveObjectsRef);
    const bounds = readStudioBg3dSelectionBounds(h.focusSelectionIds, (id: string) => (
      readStudioBg3dObjectWorldBounds(primitiveObjectsRef.current.get(id), { visibleOnly: true })
    ));
    const framing = viewportApiRef.current?.readFramingState() ?? null;
    if (!bounds || !framing) {
      setError(frozenStatus6Text("studio.frozenStatus6.transform.boundsNotReady", "선택한 객체의 실제 경계 또는 카메라 화면을 아직 준비하지 못했어요. 모델이 표시된 뒤 다시 시도해 주세요."));
      return;
    }
    const nextView = fitStudioBg3dCameraToBounds({
      camera: framing.view,
      bounds,
      viewportAspect: framing.viewportAspect,
      exportAspectRatio: sceneBaseDocument.output.exportAspectRatio,
      ...(framing.orthographicFrustumAtZoomOne
        ? { orthographicFrustumAtZoomOne: framing.orthographicFrustumAtZoomOne }
        : {}),
    });
    if (!nextView || !commitCameraViewCommand(framing.view, nextView)) {
      if (!nextView) {
        setError(frozenStatus6Text("studio.frozenStatus6.transform.fitOutOfRange", "선택한 객체를 현재 카메라 투영과 렌즈 이동 범위 안에 맞출 수 없어 구도를 유지했어요."));
      }
      return;
    }
  }
  h.focusSelectedEntity = focusSelectedEntity;
  h.registerPrimitiveRef = useStudioBg3dOutputObjectRegistry(primitiveObjectsRef, setRefTick);
}
