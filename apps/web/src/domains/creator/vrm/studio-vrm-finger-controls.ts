import type { VRMHumanBoneName } from "@pixiv/three-vrm";

import { POSER_FINGER_BONES } from "../studio-pose-presets";

import { isStudioHumanoidBoneName } from "./humanoid-bones";
import type { StudioVrmFingerName } from "./studio-vrm-finger-curl";
import { fitStudioVrmHandPresetEdits } from "./studio-vrm-hand-preset-contact";
import {
  createStudioVrmFingerCurlPose,
  createStudioVrmHandPose,
  mergeStudioVrmFingerCurl,
  type StudioVrmHandPoseType,
} from "./studio-vrm-hand-poses";
import { clampStudioVrmJointRotation } from "./studio-vrm-joint-limits";
import type { FingerRotationMap } from "./studio-vrm-poser-utils";
import type { StudioVrmPoserAfterBroadcast, StudioVrmPoserAfterRuntimeB } from "./StudioVrmPoserHost";

type Side = "left" | "right";
type RotationLocks = Pick<StudioVrmPoserAfterRuntimeB, "lockedPoseBones" | "documentLockedBonesRef">;
type FingerHost = RotationLocks & Pick<StudioVrmPoserAfterRuntimeB,
  "vrmRef" | "poseHandPolicyRef" | "jointLimitsEnabled" | "setFingerEdits">
  & Partial<Pick<StudioVrmPoserAfterBroadcast, "commitFingerCommand">>;

/** 원고 고정점은 세션 잠금과 소유자가 다르다. 명령이 실행되는 순간의 고정점만 읽는다. */
export function studioVrmRotationLocks(h: RotationLocks): readonly VRMHumanBoneName[] {
  const fixed = h.documentLockedBonesRef?.current;
  return fixed?.length
    ? [...new Set([...h.lockedPoseBones, ...fixed.filter(isStudioHumanoidBoneName)])]
    : h.lockedPoseBones;
}

function matches(previous: FingerRotationMap, patch: FingerRotationMap, names: readonly VRMHumanBoneName[]) {
  return names.every(name => {
    const value = patch[name], start = previous[name];
    return value && start && value.every((angle, index) => Math.abs(angle - start[index]) < 1e-7);
  });
}

export function createStudioVrmFingerControls(h: FingerHost) {
  const commit = h.commitFingerCommand ?? h.setFingerEdits;

  function applyFingerPosePatch(side: Side, patch: FingerRotationMap, preset?: StudioVrmHandPoseType) {
    const source = h.vrmRef.current;
    const locked = studioVrmRotationLocks(h);
    const available = POSER_FINGER_BONES.filter(name => patch[name]
      && (!source?.humanoid || source.humanoid.getNormalizedBoneNode(name)));
    const free = available.filter(name => !locked.includes(name));
    if (!free.length) return;
    const applicable: FingerRotationMap = {};
    for (const bone of free) {
      const rotation = patch[bone];
      if (rotation) applicable[bone] = h.jointLimitsEnabled ? clampStudioVrmJointRotation(bone, rotation) : rotation;
    }
    const fitted = preset ? fitStudioVrmHandPresetEdits(source, side, preset, applicable) : undefined;
    // 일부 마디를 잠근 뒤 이미 맞춘 주먹을 다시 눌러도 손바닥 접촉 보정을 잃지 않는다.
    const complete = preset && free.length < available.length
      ? fitStudioVrmHandPresetEdits(source, side, preset, patch) : undefined;
    const hands = h.poseHandPolicyRef?.current;
    const apply = preset ? commit : h.setFingerEdits;
    apply((prev: FingerRotationMap) => {
      if (complete && matches(prev, complete, available)) return prev;
      const edits = fitted ?? mergeStudioVrmFingerCurl(prev, applicable);
      if (matches(prev, edits, free)) return prev;
      const edited = { ...prev };
      for (const bone of free) edited[bone] = edits[bone];
      hands?.recordHand(prev, edited, side);
      return edited;
    });
  }

  function resetEditableFingers(target?: VRMHumanBoneName) {
    const locked = studioVrmRotationLocks(h);
    if (target && locked.includes(target)) return;
    const hands = h.poseHandPolicyRef?.current;
    commit((previous: FingerRotationMap) => {
      let next = previous;
      for (const side of ["left", "right"] as const) {
        const free = POSER_FINGER_BONES.filter(name => (!target || name === target)
          && name.startsWith(side) && next[name] && !locked.includes(name));
        if (!free.length) continue;
        const edited = { ...next };
        for (const name of free) delete edited[name];
        hands?.recordHand(next, edited, side);
        next = edited;
      }
      return next;
    });
  }

  function updateFingerCurl(side: Side, degrees: number, finger?: StudioVrmFingerName) {
    applyFingerPosePatch(side, createStudioVrmFingerCurlPose(side, degrees, finger));
  }

  function applyHandPosePreset(side: Side, preset: StudioVrmHandPoseType, source?: "card") {
    applyFingerPosePatch(side, createStudioVrmHandPose(side, preset, source), preset);
  }

  return { updateFingerCurl, applyHandPosePreset, resetEditableFingers };
}
