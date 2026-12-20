"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { canEditStagePoseJoint } from "./studio-stage-grip-occupancy";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { retainSessionModelSource } from "./studio-bg3d-session-model-storage";
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import type { StudioBg3dConstraintLayer, StudioBg3dPoseLayer, StudioGeneric3dClassification, StudioGeneric3dControlMode } from "./studio-bg3d-editor-runtime-bindings";

export function attachStudioBg3dEditorGenericHost(h: StudioBg3dEditorHostBag) {
  const {
    mergeStudioGeneric3dWorkflowMaps, normalizeStudioGeneric3dClassification,
    normalizeStudioGeneric3dSourceFormat, parseStudioGeneric3dWorkflowMetadata,
    withStudioGeneric3dWorkflowMetadata, mutateStudioBg3dAimConstraint, mutateStudioBg3dPoseOverride,
    mutateStudioBg3dTwoBoneIkConstraint, operation, setTransformMode, attachmentByStorageModelIdRef,
    updateCustomModelPose, updateCustomModelConstraints, selectedCustomModel, selectedModelJoints,
    selectedGenericModelProxies, selectedPoseRigSelection, selectedIkRigSelection, genericModelSourceFormats,
    setGenericModelClassifications, setGenericModelControlMode, setGenericModelSelectedProxyId,
    setPoseJointSelection,
  } = readStudioBg3dEditorBindings(R, h);

  function changeSelectedGenericModelClassification(
    classification: StudioGeneric3dClassification,
  ): void {
    if (!selectedCustomModel) return;
    const normalized = normalizeStudioGeneric3dClassification(classification);
    if (!normalized) return;
    const storageId = selectedCustomModel.modelId;
    const existing = attachmentByStorageModelIdRef.current.get(storageId);
    if (existing) {
      const sourceFormat =
        normalizeStudioGeneric3dSourceFormat(genericModelSourceFormats.get(storageId)) ??
        parseStudioGeneric3dWorkflowMetadata(existing)?.sourceFormat ??
        null;
      attachmentByStorageModelIdRef.current.set(
        storageId,
        retainSessionModelSource(existing, withStudioGeneric3dWorkflowMetadata(existing, {
          classification: normalized,
          sourceFormat,
        })),
      );
    }
    setGenericModelClassifications((previous: ReadonlyMap<string, StudioGeneric3dClassification>) =>
      mergeStudioGeneric3dWorkflowMaps(previous, new Map([[storageId, normalized]])),
    );
  }
  h.changeSelectedGenericModelClassification = changeSelectedGenericModelClassification;
  function changeGenericModelControlMode(mode: StudioGeneric3dControlMode): void {
    setGenericModelControlMode(mode);
    if (mode === "root") setTransformMode("translate");
  }
  h.changeGenericModelControlMode = changeGenericModelControlMode;
  function selectGenericModelProxy(proxyId: string): void {
    setGenericModelSelectedProxyId(proxyId);
    const proxy = selectedGenericModelProxies.find((candidate) => candidate.id === proxyId);
    if (
      proxy?.operation === "bone-rotate"
      && proxy.targetKey
      && selectedCustomModel
    ) {
      setPoseJointSelection({ modelId: selectedCustomModel.id, key: proxy.targetKey });
    }
  }
  h.selectGenericModelProxy = selectGenericModelProxy;
  function commitSelectedPoseOverride(
    next: Omit<StudioBg3dPoseLayer["joints"][number], "jointKey"> | null,
  ): void {
    if (!selectedCustomModel || !selectedPoseRigSelection
      || !canEditStagePoseJoint(h, selectedCustomModel, selectedModelJoints, selectedPoseRigSelection)) return;
    updateCustomModelPose(selectedCustomModel.id, (current: StudioBg3dPoseLayer) => {
      const joints = mutateStudioBg3dPoseOverride({
        modelId: selectedCustomModel.id,
        descriptors: selectedModelJoints,
        selection: selectedPoseRigSelection,
        overrides: current.joints,
        next,
      });
      return joints ? { ...current, joints: [...joints] } : current;
    });
  }
  h.commitSelectedPoseOverride = commitSelectedPoseOverride;
  function commitSelectedAimConstraint(
    next: Omit<StudioBg3dConstraintLayer["aims"][number], "jointKey"> | null,
  ): void {
    if (!selectedCustomModel || !selectedPoseRigSelection) return;
    updateCustomModelConstraints(selectedCustomModel.id, (current: StudioBg3dConstraintLayer) => {
      const aims = mutateStudioBg3dAimConstraint({
        modelId: selectedCustomModel.id,
        descriptors: selectedModelJoints,
        selection: selectedPoseRigSelection,
        constraints: current.aims,
        next,
      });
      return aims ? { ...current, aims: [...aims] } : current;
    });
  }
  h.commitSelectedAimConstraint = commitSelectedAimConstraint;
  function commitSelectedTwoBoneIkConstraint(
    next: Omit<StudioBg3dConstraintLayer["twoBoneIks"][number], "endJointKey"> | null,
  ): void {
    if (!selectedCustomModel || !selectedIkRigSelection) return;
    updateCustomModelConstraints(selectedCustomModel.id, (current: StudioBg3dConstraintLayer) => {
      const twoBoneIks = mutateStudioBg3dTwoBoneIkConstraint({
        modelId: selectedCustomModel.id,
        descriptors: selectedModelJoints,
        selection: selectedIkRigSelection,
        constraints: current.twoBoneIks,
        next,
      });
      return twoBoneIks ? { ...current, twoBoneIks: [...twoBoneIks] } : current;
    });
  }
  h.commitSelectedTwoBoneIkConstraint = commitSelectedTwoBoneIkConstraint;
}
