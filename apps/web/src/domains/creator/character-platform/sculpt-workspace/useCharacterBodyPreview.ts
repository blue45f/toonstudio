import { Matrix3, Matrix4, Vector3 } from "three";
import { useCallback, useEffect, useRef } from "react";

import { STUDIO_VRM_BODY_SHAPE_KEYS } from "../../vrm/studio-vrm-body-shape-core";
import { STUDIO_VRM_PROPORTION_KEYS, resolveVrmProportionBoneTargets, type StudioVrmBoneHierarchySnapshot, type StudioVrmProportions } from "../../vrm/studio-vrm-proportion-core";

import type { CharacterShaperBinding, CharacterShaperPrecisionGesture } from "./character-sculpt-ui-contract";
import type { AvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import type { VRM } from "@pixiv/three-vrm";
import type { StudioVrmProportionRigReceipt, StudioVrmProportionRigRuntime } from "../../vrm/studio-vrm-proportion-rig-runtime";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

/** 드래그 중에는 현재 자세에서 관절 간격·말단 크기와 몸 메시 둘레를 미리 본다. 의상 맞춤과 리그 재구축은 확정 때 실행한다. */
export function createCharacterBodyPreview(vrm: VRM, snapshot: StudioVrmBoneHierarchySnapshot, receipt: StudioVrmProportionRigReceipt, previewBodyShape?: StudioVrmProportionRigRuntime["previewBodyShape"]) {
  vrm.scene.updateMatrixWorld(true);
  const committed = new Map(receipt.targets.map(target => [target.boneName, target]));
  const bones = snapshot.bones.flatMap(bone => {
    const node = vrm.humanoid.getRawBoneNode(bone.name);
    const frame = bone.parent ? vrm.humanoid.getRawBoneNode(bone.parent) : vrm.scene;
    const target = committed.get(bone.name);
    if (!node?.parent || !frame || !target) return [];
    const convert = (parent: typeof frame) => new Matrix3().setFromMatrix4(
      new Matrix4().copy(parent.matrixWorld).invert().multiply(frame.matrixWorld),
    );
    const normalized = bone.name === "hips" ? vrm.humanoid.getNormalizedBoneNode("hips") : null;
    return [{ node, target, origin: new Vector3(...target.position), position: node.position.clone(), scale: node.scale.clone(), local: convert(node.parent),
      hips: normalized?.parent ? { node: normalized, position: normalized.position.clone(), local: convert(normalized.parent) } : null }];
  });
  const delta = new Vector3();
  const originalShape = receipt.runtimeProportions?.bodyShape;
  let displayedShape = originalShape;
  let displayedJoints = receipt.runtimeProportions;
  let jointsPreviewed = false;
  return {
    show(proportions: StudioVrmProportions) {
      const shape = proportions.bodyShape;
      if (STUDIO_VRM_BODY_SHAPE_KEYS.some(key => displayedShape?.[key] !== shape?.[key]) && previewBodyShape?.(shape)) {
        displayedShape = shape;
      }
      if (displayedJoints && STUDIO_VRM_PROPORTION_KEYS.every(key => displayedJoints[key] === proportions[key])) return;
      displayedJoints = proportions;
      jointsPreviewed = true;
      const targets = new Map(resolveVrmProportionBoneTargets(proportions, snapshot).map(target => [target.boneName, target]));
      for (const bone of bones) {
        const next = targets.get(bone.target.boneName);
        if (!next) continue;
        delta.fromArray(next.position).sub(bone.origin);
        if (bone.hips) bone.hips.node.position.copy(delta).applyMatrix3(bone.hips.local).add(bone.hips.position);
        bone.node.position.copy(delta).applyMatrix3(bone.local).add(bone.position);
        bone.node.scale.copy(bone.scale).multiplyScalar(next.scale / bone.target.scale);
      }
      vrm.scene.updateMatrixWorld(true);
    },
    restore() {
      if (displayedShape !== originalShape) previewBodyShape?.(originalShape);
      if (!jointsPreviewed) return;
      for (const bone of bones) {
        bone.node.position.copy(bone.position);
        bone.node.scale.copy(bone.scale);
        if (bone.hips) bone.hips.node.position.copy(bone.hips.position);
      }
      vrm.scene.updateMatrixWorld(true);
    },
  };
}

export function useCharacterBodyPreview(h: StudioVrmPoserHost, binding: CharacterShaperBinding) {
  const gesture = useRef<CharacterShaperPrecisionGesture<AvatarForgeState> | null>(null);
  const control = useRef<string | null>(null);
  const active = useRef<ReturnType<typeof createCharacterBodyPreview> | null>(null);
  const queued = useRef<StudioVrmProportions | null>(null);
  const frame = useRef<number | null>(null);
  const runtime = h.proportionRigRuntimeRef?.current;
  const receipt = h.proportionRigReceipt as StudioVrmProportionRigReceipt | undefined;
  const vrm = h.vrm as VRM | undefined;
  const receiptRef = h.proportionRigReceiptRef;
  const invalidate = useRef(h.invalidateViewport);
  useEffect(() => { invalidate.current = h.invalidateViewport; }, [h.invalidateViewport]);
  const restore = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    queued.current = null;
    if (receiptRef?.current === receipt) active.current?.restore();
    active.current = null;
    invalidate.current?.();
  }, [receiptRef, receipt]);
  const clear = useCallback(() => {
    restore();
    gesture.current?.cancel();
    gesture.current = null;
    control.current = null;
  }, [restore]);
  useEffect(() => clear, [vrm, clear, binding.precisionEditor?.owner]);
  const preview = (forge: AvatarForgeState, key: string) => {
    if (control.current !== null && key !== control.current) return;
    if (!vrm?.humanoid || !runtime?.snapshot || !receipt || runtime.disposed) return;
    if (binding.startBodyGesture && !gesture.current) {
      const lease = binding.startBodyGesture();
      if (!lease?.preview(forge)) return;
      gesture.current = lease;
      control.current = key;
    }
    if (gesture.current && !gesture.current.valid()) return;
    queued.current = forge.proportions;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if ((gesture.current && !gesture.current.valid()) || h.proportionRigReceiptRef?.current !== receipt || h.vrmRef?.current !== vrm || !queued.current) return;
      active.current ??= createCharacterBodyPreview(vrm, runtime.snapshot, receipt, runtime.previewBodyShape);
      active.current.show(queued.current);
      h.invalidateViewport?.();
    });
  };
  const commit = (forge: AvatarForgeState) => {
    const lease = gesture.current;
    restore();
    gesture.current = null;
    control.current = null;
    if (lease) {
      if (!lease.valid()) return false;
      lease.commit(forge);
    } else if (binding.commitBodyShape) binding.commitBodyShape(forge, "체형 비율 조절");
    else if (h.handleAvatarForgeChange) h.handleAvatarForgeChange(forge);
    else return false;
    return true;
  };
  const owns = Boolean(gesture.current && gesture.current.id === binding.previewEntryId && gesture.current.valid());
  return { clear, preview, commit, activeControl: owns ? control.current : null };
}
