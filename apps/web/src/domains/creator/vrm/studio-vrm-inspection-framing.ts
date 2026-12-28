/** Conservative pose-aware regions for inspecting clothing, shoes and contact points. */
import type { StudioVrmPortraitBounds, StudioVrmPortraitLandmarks } from "./studio-vrm-portrait-framing";

type Vec3 = readonly [number, number, number];
export const STUDIO_VRM_FINGER_DISTALS = ["ThumbDistal", "IndexDistal", "MiddleDistal", "RingDistal", "LittleDistal"] as const;
export const STUDIO_VRM_FINGER_BASES = ["IndexProximal", "MiddleProximal", "RingProximal", "LittleProximal"] as const;
type FingerJoint = typeof STUDIO_VRM_FINGER_BASES[number] | typeof STUDIO_VRM_FINGER_DISTALS[number];
type FingerLandmarks = Partial<Record<`${"left" | "right"}${FingerJoint}`, Vec3>>;
export interface StudioVrmInspectionLandmarks extends StudioVrmPortraitLandmarks, Readonly<FingerLandmarks> {
  readonly hips?: Vec3;
  readonly spine?: Vec3;
  readonly leftHand?: Vec3;
  readonly rightHand?: Vec3;
  readonly leftLowerArm?: Vec3;
  readonly rightLowerArm?: Vec3;
  readonly leftLowerLeg?: Vec3;
  readonly rightLowerLeg?: Vec3;
  readonly leftFoot?: Vec3;
  readonly rightFoot?: Vec3;
  readonly leftToes?: Vec3;
  readonly rightToes?: Vec3;
}
export const STUDIO_VRM_INSPECTION_VIEWS = [
  { id: "profile", label: "측면" },
  { id: "profileReverse", label: "반대 측면" },
  { id: "back", label: "후면" },
  { id: "inspectTorso", label: "상의·허리 확대" },
  { id: "inspectTorsoBack", label: "등·착장 확대" },
  { id: "inspectLowerBody", label: "하의 확대" },
  { id: "inspectFeet", label: "신발·접지 확대" },
  { id: "inspectLeftHand", label: "왼손·그립 확대" },
  { id: "inspectRightHand", label: "오른손·그립 확대" },
] as const;

export function studioVrmInspectionHand(presetId: string): "left" | "right" | null {
  return presetId === "inspectLeftHand" ? "left" : presetId === "inspectRightHand" ? "right" : null;
}

export type StudioVrmPropInspectionPreset =
  | "closeup"
  | "inspectLeftHand"
  | "inspectRightHand"
  | "inspectTorso"
  | "fullBody";

/** Chooses the closest useful WYSIWYG inspection crop for a prop's attachment point. */
export function resolveStudioVrmPropInspectionPreset(
  bone: string | null | undefined,
): StudioVrmPropInspectionPreset {
  if (bone === "leftHand") return "inspectLeftHand";
  if (bone === "rightHand") return "inspectRightHand";
  if (bone === "head" || bone === "neck") return "closeup";
  if (bone === "chest" || bone === "spine" || bone === "hips") return "inspectTorso";
  return "fullBody";
}

const finite = (value: Vec3 | undefined): value is Vec3 => (
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
);
const distance = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function resolveStudioVrmInspectionBounds(
  presetId: string,
  body: StudioVrmPortraitBounds,
  landmarks: StudioVrmInspectionLandmarks,
): StudioVrmPortraitBounds | null {
  if (!presetId.startsWith("inspect") || !finite(body.min) || !finite(body.max)) return null;
  const dimensions = body.max.map((value, axis) => value - body.min[axis]);
  const size = Math.max(...dimensions);
  if (dimensions.some((value) => value < 0) || size < 0.05 || size > 100) return null;
  const valid = (point: Vec3 | undefined): point is Vec3 => finite(point) && point.every((value, axis) => (
    value >= body.min[axis] - size * 0.05 && value <= body.max[axis] + size * 0.05
  ));
  const points: Vec3[] = [];
  const collect = (...keys: (keyof StudioVrmInspectionLandmarks)[]) => {
    for (const key of keys) {
      const point = landmarks[key];
      if (valid(point)) points.push(point);
    }
  };
  let padding = size * 0.045;
  switch (presetId) {
    case "inspectTorso":
    case "inspectTorsoBack":
      if (!valid(landmarks.hips) || !valid(landmarks.leftUpperArm) || !valid(landmarks.rightUpperArm)) return null;
      collect("hips", "spine", "chest", "neck", "leftUpperArm", "rightUpperArm");
      padding = Math.max(padding, distance(landmarks.leftUpperArm, landmarks.rightUpperArm) * 0.17);
      break;
    case "inspectLowerBody":
      if (!valid(landmarks.hips) || !valid(landmarks.leftFoot) || !valid(landmarks.rightFoot)) return null;
      collect("hips", "leftLowerLeg", "rightLowerLeg", "leftFoot", "rightFoot", "leftToes", "rightToes");
      padding = size * 0.07;
      break;
    case "inspectFeet":
      if (!valid(landmarks.leftFoot) || !valid(landmarks.rightFoot)) return null;
      collect("leftFoot", "rightFoot", "leftToes", "rightToes");
      padding = size * 0.055;
      break;
    case "inspectLeftHand":
    case "inspectRightHand": {
      const side = presetId === "inspectLeftHand" ? "left" : "right";
      const hand = landmarks[`${side}Hand`];
      if (!valid(hand)) return null;
      points.push(hand);
      const bases = STUDIO_VRM_FINGER_BASES
        .map((joint) => landmarks[`${side}${joint}`])
        .filter((point): point is Vec3 => valid(point) && distance(hand, point) < size * 0.12);
      points.push(...bases);
      // 쥔 손에서 시작해도 펼친 손끝이 보이도록 손목에서 손허리 관절 중심까지의 길이를 한 번 더 확보한다.
      if (bases.length >= 2) {
        const reach = (axis: number) => 2 * bases.reduce((sum, base) => sum + base[axis], 0) / bases.length - hand[axis];
        const open: Vec3 = [reach(0), reach(1), reach(2)];
        if (distance(hand, open) < size * 0.14) points.push(open);
      }
      const tips = STUDIO_VRM_FINGER_DISTALS
        .map((joint) => landmarks[`${side}${joint}`])
        .filter((point): point is Vec3 => valid(point) && distance(hand, point) < size * 0.19);
      points.push(...tips);
      // 말단 본 뒤의 손톱·손가락 끝 여백을 남긴다. 손목만 있는 리그에는 기존 여유 폭을 쓴다.
      padding = size * (tips.length >= 3 ? 0.024 : 0.045);
      break;
    }
    default: return null;
  }
  if (points.length === 0) return null;
  return {
    min: [0, 1, 2].map((axis) => Math.min(...points.map((point) => point[axis])) - padding) as [number, number, number],
    max: [0, 1, 2].map((axis) => Math.max(...points.map((point) => point[axis])) + padding) as [number, number, number],
  };
}
