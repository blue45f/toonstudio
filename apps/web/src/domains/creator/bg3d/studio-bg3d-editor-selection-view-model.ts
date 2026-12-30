"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { Object3D } from "three";
import { collectStudioBg3dThreeJoints, type StudioBg3dThreeJointDescriptor } from "./studio-background-3d-rig";
import { isStageHeldArtwork, stageHeldArtworkNotice } from "./studio-stage-held-artwork-edit";
import { stageBodyRig } from "./studio-stage-body-rig";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import type {
  BgCustomModelInstance,
  BgPrimitive,
  StudioBg3dConstraintLayer,
} from "./studio-bg3d-editor-runtime-bindings";

// 원본 캐시의 신원과 재질·표정 키는 유지하고 체형에 따라 달라진 관절 위치만 다시 읽는다.
const bodyJoints = new WeakMap<Object3D, readonly StudioBg3dThreeJointDescriptor[]>();
function readBodyJoints(root: Object3D) {
  const cached = bodyJoints.get(root);
  if (cached) return cached;
  const joints = collectStudioBg3dThreeJoints(root);
  bodyJoints.set(root, joints);
  return joints;
}

export function bindStudioBg3dEditorSelectionViewModel(h: StudioBg3dEditorHostBag) {
  const {
    isStudioBg3dThreeTwoBoneIkChainSupported, createStudioGeneric3dRightsFromAttachment,
    createStudioGeneric3dVerifiedManifest, createStudioGeneric3dPoseProxies, createTwoBoneDefaultPoleTarget,
    quaternionToEulerDegrees, isBgObjectTransformBlocked, resolveStudioBg3dRigSelection,
    STUDIO_BG3D_MAX_TWO_BONE_IK_CONSTRAINTS, createStudioBg3dSemanticRenderPassPlan,
    STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS, calculateStudioBg3dThreeWorldMatrix,
    EMPTY_THREE_ANIMATION_CLIPS, EMPTY_THREE_JOINTS, EMPTY_THREE_MORPH_TARGETS, primitives, selectedIds,
    isCapturing, customModels, ikEndJointSelection, morphTargetSelection, isRestoringScene, failedCloneIds,
    readyCloneIds, primitiveObjectsRef, modelRootCacheRef, deviceQuality, physicsInteractionLocked,
    genericModelClassifications, genericModelSelectedProxyId, genericModelSourceFormats, poseJointSelection,
  } = readStudioBg3dEditorBindings(R, h);


  const firstSelectedId = Array.from(selectedIds)[0] as string | undefined;
  const selectedPrimitive = firstSelectedId ? (primitives.find((p: BgPrimitive) => p.id === firstSelectedId) ?? null) : null;
  const selectedCustomModel = firstSelectedId ? (customModels.find((m: BgCustomModelInstance) => m.id === firstSelectedId) ?? null) : null;
  const selectedEntity = selectedPrimitive ?? selectedCustomModel;
  const selectedModelCacheEntry = selectedCustomModel
    ? R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, selectedCustomModel.modelId, h.engineRuntime?.plan?.backend) ?? null
    : null;
  const selectedSemanticMaterials = selectedModelCacheEntry?.semanticMaterials ?? null;
  const selectedSemanticAssignments = selectedSemanticMaterials?.ok
    ? selectedSemanticMaterials.assignments
    : [];
  const selectedCharacterPassPlan = selectedSemanticMaterials?.ok
    ? createStudioBg3dSemanticRenderPassPlan(
        selectedSemanticMaterials.assignments,
        "character-only",
      )
    : null;
  const selectedBackgroundPassPlan = selectedSemanticMaterials?.ok
    ? createStudioBg3dSemanticRenderPassPlan(
        selectedSemanticMaterials.assignments,
        "background-only",
      )
    : null;
  const selectedModelAnimations = selectedModelCacheEntry?.animations ?? EMPTY_THREE_ANIMATION_CLIPS;
  const selectedIkSourceRoot = selectedCustomModel?.bodyProportions && selectedModelCacheEntry
    ? stageBodyRig(selectedModelCacheEntry.root, selectedModelCacheEntry.record.contentHash, selectedCustomModel.bodyProportions) ?? undefined
    : selectedModelCacheEntry?.root;
  const selectedModelJoints = !selectedModelCacheEntry || !selectedIkSourceRoot ? EMPTY_THREE_JOINTS
    : selectedIkSourceRoot === selectedModelCacheEntry.root ? selectedModelCacheEntry.joints
    : readBodyJoints(selectedIkSourceRoot);
  const selectedGenericModelManifest = selectedCustomModel && selectedModelCacheEntry
    ? createStudioGeneric3dVerifiedManifest({
        name: selectedModelCacheEntry.record.name,
        sourceFormat: genericModelSourceFormats.get(selectedCustomModel.modelId) ?? "glb",
        profile: deviceQuality.profile,
        contentHash: selectedModelCacheEntry.record.contentHash,
        metrics: selectedModelCacheEntry.record.validatorMetrics,
        rights: createStudioGeneric3dRightsFromAttachment(selectedModelCacheEntry.record.rights),
        classification: genericModelClassifications.get(selectedCustomModel.modelId),
        ...selectedModelCacheEntry.genericHints,
      })
    : null;
  const selectedGenericModelProxies = selectedGenericModelManifest
    ? createStudioGeneric3dPoseProxies({
        manifest: selectedGenericModelManifest,
        nodes: selectedModelJoints.map((joint) => ({
          key: joint.key,
          name: joint.name,
          parentKey: joint.parentKey,
          isBone: true,
        })),
      })
    : [];
  const effectiveGenericModelProxyId = selectedGenericModelProxies.some(
    (proxy) => proxy.id === genericModelSelectedProxyId,
  )
    ? genericModelSelectedProxyId
    : selectedGenericModelProxies[0]?.id ?? null;

  const selectedJointByKey = new Map<string, StudioBg3dThreeJointDescriptor>(selectedModelJoints.map((joint) => [joint.key, joint] as const));
  const selectedPoseRigSelection = selectedCustomModel
    ? resolveStudioBg3dRigSelection({
        modelId: selectedCustomModel.id,
        descriptors: selectedModelJoints,
        selection: poseJointSelection,
      })
    : null;
  const selectedPoseJointKey = selectedPoseRigSelection?.key ?? "";
  const selectedPoseCanonicalKey = selectedPoseRigSelection?.canonicalKey ?? "";
  const selectedPoseJoint = selectedCustomModel?.pose?.joints.find(
    (joint) => (
      selectedJointByKey.get(joint.jointKey)?.canonicalKey ?? joint.jointKey
    ) === selectedPoseCanonicalKey,
  );
  const selectedAimConstraints: StudioBg3dConstraintLayer["aims"] =
    Array.isArray(selectedCustomModel?.constraints?.aims)
    ? selectedCustomModel.constraints.aims
    : [];
  const selectedTwoBoneIkConstraints: StudioBg3dConstraintLayer["twoBoneIks"] =
    Array.isArray(selectedCustomModel?.constraints?.twoBoneIks)
    ? selectedCustomModel.constraints.twoBoneIks
    : [];
  const selectedHasEffectiveRigConstraint = Boolean(
    selectedCustomModel?.constraints?.enabled && (
      selectedAimConstraints.some((constraint) => constraint.weight > 0) ||
      selectedTwoBoneIkConstraints.some((constraint) => constraint.weight > 0)
    )
  );
  const selectedRigBakeDisabledReason = !selectedCustomModel
    ? "포즈로 구울 3D 모델을 먼저 선택해 주세요."
    : !selectedHasEffectiveRigConstraint
      ? "강도가 0보다 큰 IK 또는 에임 제약을 켜야 포즈로 구울 수 있어요."
      : failedCloneIds.has(selectedCustomModel.id)
        ? "모델 리그를 불러오지 못해 포즈로 구울 수 없어요. 모델 파일 상태를 확인해 주세요."
        : !readyCloneIds.has(selectedCustomModel.id)
          ? "모델 리그를 준비하는 중이에요. 준비가 끝나면 포즈로 구울 수 있어요."
          : isCapturing
            ? "3D 장면을 캡처하는 중에는 포즈로 구울 수 없어요. 캡처가 끝난 뒤 다시 시도해 주세요."
            : isRestoringScene
              ? "3D 장면을 복원하는 중에는 포즈로 구울 수 없어요. 복원이 끝난 뒤 다시 시도해 주세요."
              : physicsInteractionLocked
                ? "물리 미리보기 중에는 포즈로 구울 수 없어요. 현재 자세를 적용하거나 미리보기를 초기화해 주세요."
                : null;
  const selectedAimConstraint = selectedAimConstraints.find(
    (constraint) => (
      selectedJointByKey.get(constraint.jointKey)?.canonicalKey ?? constraint.jointKey
    ) === selectedPoseCanonicalKey,
  );
  const selectedIkProtectedJointKeys = new Set<string>();
  for (const constraint of selectedTwoBoneIkConstraints) {
    const middle = selectedJointByKey.get(constraint.middleJointKey);
    if (middle) selectedIkProtectedJointKeys.add(middle.canonicalKey);
    let ancestor = selectedJointByKey.get(constraint.upperJointKey);
    while (ancestor) {
      selectedIkProtectedJointKeys.add(ancestor.canonicalKey);
      ancestor = ancestor.parentKey ? selectedJointByKey.get(ancestor.parentKey) : undefined;
    }
  }
  const selectedAimSuppressedByIk = selectedIkProtectedJointKeys.has(
    selectedJointByKey.get(selectedPoseJointKey)?.canonicalKey ?? selectedPoseJointKey,
  );
  const selectedIkEndCandidates = selectedModelJoints.filter((end) => {
    const middle = end.parentKey ? selectedJointByKey.get(end.parentKey) : undefined;
    const upper = middle?.parentKey ? selectedJointByKey.get(middle.parentKey) : undefined;
    const upperLength = middle && upper
      ? Math.hypot(
          middle.restPosition[0] - upper.restPosition[0],
          middle.restPosition[1] - upper.restPosition[1],
          middle.restPosition[2] - upper.restPosition[2],
        )
      : 0;
    const lowerLength = middle
      ? Math.hypot(
          end.restPosition[0] - middle.restPosition[0],
          end.restPosition[1] - middle.restPosition[1],
          end.restPosition[2] - middle.restPosition[2],
        )
      : 0;
    return Boolean(
      middle && upper &&
      middle.skinIndex === end.skinIndex && upper.skinIndex === end.skinIndex &&
      upperLength > 1e-6 && lowerLength > 1e-6,
    );
  });
  const savedIkEndJointKey = selectedTwoBoneIkConstraints.find((constraint) =>
    selectedIkEndCandidates.some((joint) => joint.key === constraint.endJointKey)
  )?.endJointKey;
  const requestedIkEndJointKey = ikEndJointSelection &&
    ikEndJointSelection.modelId === selectedCustomModel?.id
    ? ikEndJointSelection.jointKey
    : "";
  const selectedIkEndJointKey = selectedIkEndCandidates.some(
    (joint) => joint.key === requestedIkEndJointKey,
  )
    ? requestedIkEndJointKey
    : (savedIkEndJointKey ?? selectedIkEndCandidates[0]?.key ?? "");
  const selectedIkRigSelection = selectedCustomModel && selectedIkEndJointKey
    ? { modelId: selectedCustomModel.id, key: selectedIkEndJointKey }
    : null;
  const selectedIkEndJoint = selectedJointByKey.get(selectedIkEndJointKey);
  const selectedIkMiddleJoint = selectedIkEndJoint?.parentKey
    ? selectedJointByKey.get(selectedIkEndJoint.parentKey)
    : undefined;
  const selectedIkUpperJoint = selectedIkMiddleJoint?.parentKey
    ? selectedJointByKey.get(selectedIkMiddleJoint.parentKey)
    : undefined;
  const selectedTwoBoneIkConstraint = selectedTwoBoneIkConstraints.find(
    (constraint) => (
      selectedJointByKey.get(constraint.endJointKey)?.canonicalKey ?? constraint.endJointKey
    ) === selectedIkEndJoint?.canonicalKey,
  );
  const selectedIkChainKeys = new Set([
    selectedIkUpperJoint?.canonicalKey,
    selectedIkMiddleJoint?.canonicalKey,
    selectedIkEndJoint?.canonicalKey,
  ].filter((key): key is string => Boolean(key)));
  const selectedIkHasOverlap = selectedTwoBoneIkConstraints.some(
    (constraint) => constraint !== selectedTwoBoneIkConstraint && [
      constraint.upperJointKey,
      constraint.middleJointKey,
      constraint.endJointKey,
    ].some((key) => selectedIkChainKeys.has(
      selectedJointByKey.get(key)?.canonicalKey ?? key,
    )),
  );
  const selectedIkLimitReached = selectedTwoBoneIkConstraints.length >=
    STUDIO_BG3D_MAX_TWO_BONE_IK_CONSTRAINTS;
  const selectedIkWorldMatrix = selectedCustomModel
    ? calculateStudioBg3dThreeWorldMatrix(
        [...primitives, ...customModels],
        selectedCustomModel.id,
      )
    : null;
  const selectedIkTransformSupported = !(
    selectedIkSourceRoot && selectedIkWorldMatrix &&
    selectedIkUpperJoint && selectedIkMiddleJoint && selectedIkEndJoint
  ) || isStudioBg3dThreeTwoBoneIkChainSupported({
    root: selectedIkSourceRoot,
    instanceWorldMatrix: selectedIkWorldMatrix,
    upperJointKey: selectedIkUpperJoint.key,
    middleJointKey: selectedIkMiddleJoint.key,
    endJointKey: selectedIkEndJoint.key,
  });
  const selectedIkDefaultTarget: [number, number, number] = selectedIkEndJoint
    ? [...selectedIkEndJoint.restPosition] as [number, number, number]
    : [0, 1, 0];
  const selectedIkDefaultPole: [number, number, number] =
    selectedIkUpperJoint && selectedIkMiddleJoint && selectedIkEndJoint
    ? createTwoBoneDefaultPoleTarget(
        selectedIkUpperJoint.restPosition,
        selectedIkMiddleJoint.restPosition,
        selectedIkEndJoint.restPosition,
      )
    : [0, 0, 1];
  const selectedPoseEulerDegrees = quaternionToEulerDegrees(
    selectedPoseJoint?.rotationOffset ?? [0, 0, 0, 1],
  );
  const selectedModelMorphTargets = selectedModelCacheEntry?.morphTargets ?? EMPTY_THREE_MORPH_TARGETS;
  const selectedMorphTargetCandidateKey = morphTargetSelection !== null &&
    morphTargetSelection.modelId === selectedCustomModel?.id
    ? morphTargetSelection.key
    : null;
  const selectedMorphTargetKey = selectedMorphTargetCandidateKey !== null &&
    selectedModelMorphTargets.some((target) => target.key === selectedMorphTargetCandidateKey)
    ? selectedMorphTargetCandidateKey
    : (selectedModelMorphTargets[0]?.key ?? "");
  const selectedMorphOverride = selectedCustomModel?.morph?.targets.find(
    (target) => target.targetKey === selectedMorphTargetKey,
  );
  const selectedAnimationClip = selectedCustomModel?.animation
    ? (selectedModelAnimations[selectedCustomModel.animation.clipIndex] ?? selectedModelAnimations[0])
    : undefined;
  const selectedAnimationDuration = Math.max(
    0.01,
    Number.isFinite(selectedAnimationClip?.duration) ? selectedAnimationClip?.duration ?? 0.01 : 0.01,
  );

  const hasHeldArtwork = isStageHeldArtwork(h, selectedIds);
  const selectedIsLocked = hasHeldArtwork || isBgObjectTransformBlocked(selectedEntity);
  const selectedEntities = (Array.from(selectedIds) as string[]).reduce<Array<BgPrimitive | BgCustomModelInstance>>(
    (entities, id) => {
      const entity = primitives.find((primitive: BgPrimitive) => primitive.id === id) ?? customModels.find((model: BgCustomModelInstance) => model.id === id);
      if (entity) entities.push(entity);
      return entities;
    },
    []
  );
  const canGroundSelection = !hasHeldArtwork && selectedEntities.some((entity) => !isBgObjectTransformBlocked(entity));
  const selectedPlaceableModels = selectedEntities.filter(
    (entity): entity is BgCustomModelInstance =>
      customModels.some((model: BgCustomModelInstance) => model.id === entity.id),
  );
  // Placement recipe is custom-model only; multi is allowed when every selection is a model and at
  // least one is unlocked (locked siblings are skipped inside the command).
  const canPlaceSelectedModelRecipe =
    !hasHeldArtwork && !physicsInteractionLocked &&
    selectedIds.size > 0 &&
    selectedIds.size <= STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS &&
    selectedEntities.length === selectedIds.size &&
    selectedPlaceableModels.length === selectedEntities.length &&
    selectedPlaceableModels.some((model) => !isBgObjectTransformBlocked(model));
  const groundSelectionDisabledReason = hasHeldArtwork ? stageHeldArtworkNotice() :
    physicsInteractionLocked
      ? "물리 미리보기 중에는 장면 변형 도구를 잠가요."
      : selectedEntities.length === 0
      ? "도형 또는 3D 모델을 먼저 선택하세요."
      : !canGroundSelection
        ? "선택한 객체의 잠금을 해제하세요."
        : undefined;
  const centerGroundSelectionDisabledReason = hasHeldArtwork ? stageHeldArtworkNotice() :
    physicsInteractionLocked
      ? "물리 미리보기 중에는 장면 변형 도구를 잠가요."
      : selectedEntities.length === 0
        ? "도형 또는 3D 모델을 먼저 선택하세요."
        : selectedEntities.length > 1
          ? "원점에 객체가 겹치지 않도록 한 번에 하나만 선택하세요."
          : selectedIsLocked
            ? "선택한 객체의 잠금을 해제하세요."
            : selectedCustomModel && !readyCloneIds.has(selectedCustomModel.id)
              ? failedCloneIds.has(selectedCustomModel.id)
                ? "모델 지오메트리를 불러오지 못해 정렬할 수 없어요."
                : "모델 지오메트리를 준비하는 중이에요."
              : !selectedEntity || !primitiveObjectsRef.current.has(selectedEntity.id)
                ? "선택한 객체의 지오메트리를 준비하는 중이에요."
                : undefined;
  Object.assign(h, {
    firstSelectedId, selectedPrimitive, selectedCustomModel, selectedEntity,
    selectedModelCacheEntry, selectedSemanticMaterials, selectedSemanticAssignments,
    selectedCharacterPassPlan, selectedBackgroundPassPlan, selectedModelAnimations,
    selectedModelJoints, selectedGenericModelManifest, selectedGenericModelProxies,
    effectiveGenericModelProxyId, selectedJointByKey, selectedPoseRigSelection,
    selectedPoseJointKey, selectedPoseCanonicalKey, selectedPoseJoint,
    selectedAimConstraints, selectedTwoBoneIkConstraints, selectedHasEffectiveRigConstraint,
    selectedRigBakeDisabledReason, selectedAimConstraint, selectedIkProtectedJointKeys,
    selectedAimSuppressedByIk, selectedIkEndCandidates, savedIkEndJointKey,
    requestedIkEndJointKey, selectedIkEndJointKey, selectedIkRigSelection, selectedIkEndJoint,
    selectedIkMiddleJoint, selectedIkUpperJoint, selectedTwoBoneIkConstraint,
    selectedIkChainKeys, selectedIkHasOverlap, selectedIkLimitReached, selectedIkWorldMatrix,
    selectedIkSourceRoot, selectedIkTransformSupported, selectedIkDefaultTarget,
    selectedIkDefaultPole, selectedPoseEulerDegrees, selectedModelMorphTargets,
    selectedMorphTargetCandidateKey, selectedMorphTargetKey, selectedMorphOverride,
    selectedAnimationClip, selectedAnimationDuration, selectedIsLocked, selectedEntities,
    canGroundSelection, selectedPlaceableModels, canPlaceSelectedModelRecipe,
    groundSelectionDisabledReason, centerGroundSelectionDisabledReason,
  });
}
