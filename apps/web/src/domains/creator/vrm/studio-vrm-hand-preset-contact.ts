import { Vector3 } from "three";

import { resolveStudioVrmFistPreset } from "./studio-vrm-fist-preset";
import { createStudioVrmPoseEvaluationRig } from "./studio-vrm-pose-evaluation-rig";
import { applyFingerRotations } from "./studio-vrm-poser-utils";
import { getStudioVrmJointLimit } from "./studio-vrm-joint-limits";
import { createStudioVrmVirtualFingertipProbe, sampleStudioVrmVirtualFingertip } from "./studio-vrm-virtual-fingertip";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import type { StudioVrmHandPoseType, StudioVrmHandSide } from "./studio-vrm-hand-poses";
import type { FingerRotationMap } from "./studio-vrm-poser-utils";

const DEGREES = Math.PI / 180;
const CONTACT_AXES = [
  ["ThumbMetacarpal", "y", 32], ["ThumbMetacarpal", "z", 28], ["ThumbMetacarpal", "x", 20],
  ["ThumbProximal", "y", 26], ["ThumbProximal", "z", 20], ["ThumbDistal", "z", 15],
  ["IndexProximal", "y", 11], ["IndexProximal", "z", 16], ["IndexIntermediate", "z", 16],
] as const;

function isContactGesture(gesture: StudioVrmHandPoseType) {
  return gesture === "okSign" || gesture === "pinch" || gesture === "fingerHeart";
}

/** 명시적으로 고른 접촉 제스처를 이미 보정된 모델 축 위에서 맞춘다. 일반 컬·추적 입력에는 적용하지 않는다. */
export function fitStudioVrmHandPresetContact(
  vrm: VRM, side: StudioVrmHandSide, gesture: StudioVrmHandPoseType, authored: FingerRotationMap,
  source: VRM = vrm,
): FingerRotationMap {
  if (gesture === "fist") {
    // 격리 뼈대에는 바디가 없다. 원본에서 체형만 읽고 선택한 한 손만 다시 적용한다.
    const hand = resolveStudioVrmFistPreset(source, side, authored);
    if (!hand) return authored;
    applyFingerRotations(vrm, hand);
    return { ...authored, ...hand };
  }
  if (!isContactGesture(gesture)) return authored;
  const bone = (name: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(name);
  const wrist = bone(`${side}Hand`), middleBase = bone(`${side}MiddleProximal`);
  const indexDistal = bone(`${side}IndexDistal`), indexPip = bone(`${side}IndexIntermediate`);
  const thumbDistal = bone(`${side}ThumbDistal`), thumbMcp = bone(`${side}ThumbProximal`);
  // 제외된 손이나 잠긴 마디가 있으면 사용자가 편집한 관절을 기준으로 새 접촉을 강요하지 않는다.
  if (!wrist || !middleBase || !indexDistal || !indexPip || !thumbDistal || !thumbMcp
    || !authored[`${side}IndexDistal`] || CONTACT_AXES.some(([name]) => !authored[`${side}${name}`])) return authored;
  const a = new Vector3(), b = new Vector3();
  const size = wrist.getWorldPosition(a).distanceTo(middleBase.getWorldPosition(b));
  const thumbTip = createStudioVrmVirtualFingertipProbe({
    distal: thumbDistal, previousJoint: thumbMcp, handSize: size, lengthRatio: 0.82, distalFrame: "normalizedRest",
  });
  const indexTip = createStudioVrmVirtualFingertipProbe({
    distal: indexDistal, previousJoint: indexPip, handSize: size, lengthRatio: 0.72, distalFrame: "normalizedRest",
  });
  if (!thumbTip || !indexTip) return authored;
  // 집기와 달리 손가락 하트에서는 두 끝마디가 접점 너머로 갈라져야 한다.
  // 엄지 끝마디의 밑부분이 검지 중간 마디의 옆면과 만나도록 한다.
  const heart = gesture === "fingerHeart";
  const indexPad = { ...indexTip, localTip: new Vector3(...indexTip.localTip).multiplyScalar(0.87).toArray() };
  const previousJoint = new Vector3();
  const padDistance = size * (heart ? 0.14 : 0.06);
  // 손바닥에 비해 엄지가 짧을수록 검지 첫 관절을 더 굽혀야 두 손가락이 교차한다.
  const thumbRoot = heart ? bone(`${side}ThumbMetacarpal`) : null;
  const reach = thumbRoot
    ? (thumbRoot.getWorldPosition(a).distanceTo(thumbMcp.getWorldPosition(b)) + thumbTip.sourceSegmentWorldLength) / size
    : 1;
  if (!Number.isFinite(reach)) return authored;
  const shortfall = Math.min(1, Math.max(0, (1.12 - reach) / 0.45));
  const axes = CONTACT_AXES.flatMap(([name, axis, excursion]) => {
    const id = `${side}${name}` as const;
    const node = bone(id), rotation = authored[id];
    if (!node || !rotation) return [];
    const component = axis === "x" ? 0 : axis === "y" ? 1 : 2;
    const authoredAngle = rotation[component];
    const original = node.rotation[axis];
    if (Math.abs(authoredAngle) < 1e-7) return [];
    const sign = Math.sign(original / authoredAngle);
    if (!sign) return [];
    const limits = getStudioVrmJointLimit(id)[axis];
    const initial = heart && name === "IndexProximal" && axis === "z"
      ? Math.sign(original) * (46 + 46 * shortfall) * DEGREES : original;
    const min = Math.max(initial - excursion * DEGREES, Math.min(sign * limits.hardMin, sign * limits.hardMax));
    const max = Math.min(initial + excursion * DEGREES, Math.max(sign * limits.hardMin, sign * limits.hardMax));
    return [{ id, node, axis, component, sign, initial, original, min, max }];
  });
  if (heart) {
    for (const { node, axis, initial, min, max } of axes) node.rotation[axis] = Math.max(min, Math.min(max, initial));
  }
  const score = () => {
    if (heart) {
      thumbDistal.getWorldPosition(a).lerp(thumbMcp.getWorldPosition(previousJoint), 0.05);
      indexDistal.getWorldPosition(b).lerp(indexPip.getWorldPosition(previousJoint), 0.31);
    } else if (!sampleStudioVrmVirtualFingertip(thumbTip, a) || !sampleStudioVrmVirtualFingertip(indexPad, b)) {
      return Infinity;
    }
    const distance = a.distanceTo(b) - padDistance;
    const deviation = axes.reduce((sum, { node, axis, initial }) => sum + (node.rotation[axis] - initial) ** 2, 0);
    return (distance / size) ** 2 + deviation * 0.0004;
  };
  let best = score();
  if (!Number.isFinite(best)) {
    for (const { node, axis, original } of axes) node.rotation[axis] = original;
    return authored;
  }
  if (!heart && best < 0.0004) return authored;
  // 작은 손가락 체인만 유한 횟수 탐색한다. 같은 점수나 실패에서는 원래 각도가 유지된다.
  for (const step of [12, 8, 5, 3, 2, 1]) {
    for (const { node, axis, min, max } of axes) {
      const previous = node.rotation[axis];
      let chosen = previous;
      for (const direction of [-1, 1]) {
        const candidate = Math.min(max, Math.max(min, previous + direction * step * DEGREES));
        node.rotation[axis] = candidate;
        const value = score();
        if (value < best) { best = value; chosen = candidate; }
      }
      node.rotation[axis] = chosen;
    }
  }
  // 독립 포저의 저장 형식은 저작 축 Euler다. V3와 같은 관절 해를 해당 축으로 되돌린다.
  const fitted = { ...authored };
  for (const { id, node, axis, component, sign, original } of axes) {
    const rotation = fitted[id];
    if (!rotation || node.rotation[axis] === original) continue;
    const next: [number, number, number] = [...rotation];
    next[component] = sign * node.rotation[axis];
    fitted[id] = next;
  }
  return fitted;
}

/** 독립 포저에서도 확정 전 화면의 스켈레톤과 잠긴 관절에는 쓰지 않는다. */
export function fitStudioVrmHandPresetEdits(
  source: VRM | null, side: StudioVrmHandSide, gesture: StudioVrmHandPoseType, authored: FingerRotationMap,
): FingerRotationMap {
  if (!source?.humanoid?.normalizedRestPose) return authored;
  if (gesture === "fist") {
    const hand = resolveStudioVrmFistPreset(source, side, authored);
    return hand ? { ...authored, ...hand } : authored;
  }
  if (!isContactGesture(gesture)) return authored;
  const isolated = createStudioVrmPoseEvaluationRig(source);
  applyFingerRotations(isolated, authored);
  return fitStudioVrmHandPresetContact(isolated, side, gesture, authored);
}
