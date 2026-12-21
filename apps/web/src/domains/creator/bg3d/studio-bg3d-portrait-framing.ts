import type { VRM } from "@pixiv/three-vrm";
import type { Object3D, SkinnedMesh } from "three";
import type { StudioBg3dWorldBounds } from "./studio-bg3d-camera-application";
import { resolveStageHumanoidJointMap } from "./studio-stage-pose-presets";

type Vec3 = StudioBg3dWorldBounds["min"];
type Rig = Pick<VRM["humanoid"], "getRawBoneNode">;
const rigs = new WeakMap<Object3D, Rig>();

/** 원고와 내보내기에는 런타임의 뼈 참조를 넣지 않는다. */
export function rememberStagePortraitRig(root: Object3D, rig: Rig) {
  rigs.set(root, rig);
}

/** 밑창 측정은 현재 렌더러가 등록한 원고 골격만 사용한다. */
export function readStagePortraitRig(root: Object3D) {
  return rigs.get(root);
}

type Landmark = "head" | "neck" | "chest" | "hips" | "leftHand" | "rightHand" | "leftEye" | "rightEye";
const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Little"] as const;

function boneLookup(root: Object3D) {
  const rig = rigs.get(root);
  if (rig?.getRawBoneNode) return (slot: Landmark) => rig.getRawBoneNode(slot);
  const bones: Object3D[] = [];
  const skinned = new Set<Object3D>();
  root.traverseVisible(node => {
    if ("isBone" in node && node.isBone) bones.push(node);
    if ("isSkinnedMesh" in node && node.isSkinnedMesh) {
      for (const bone of (node as SkinnedMesh).skeleton?.bones ?? []) skinned.add(bone);
    }
  });
  // 골격을 복제한 모델에서는 실제로 피부를 움직이는 관절을 우선한다.
  const candidates = skinned.size ? [...skinned] : bones;
  let slots: ReturnType<typeof resolveStageHumanoidJointMap> | undefined;
  return (slot: Landmark) => {
    if (slot === "leftEye" || slot === "rightEye") {
      // GLTFLoader가 TS_Eye.L을 TS_EyeL로 정리한다. 눈썹·눈꺼풀이나 메시는 고르지 않는다.
      const pattern = slot === "leftEye"
        ? /^(?:(?:ts)?eyel|(?:mixamorig)?lefteye|j(?:adj|bip)l(?:face)?eye)$/iu
        : /^(?:(?:ts)?eyer|(?:mixamorig)?righteye|j(?:adj|bip)r(?:face)?eye)$/iu;
      return candidates.find(node => pattern.test(node.name.replace(/[_.:\s-]/gu, "")));
    }
    slots ??= resolveStageHumanoidJointMap(candidates.map(node => ({ key: node.uuid, name: node.name })));
    const key = slots.get(slot)?.key;
    return key ? candidates.find(node => node.uuid === key) : undefined;
  };
}

function eyeCenter(left: Vec3 | undefined, right: Vec3 | undefined): Vec3 | undefined {
  if (!left || !right) return undefined;
  const gap = Math.hypot(left[0] - right[0], left[1] - right[1], left[2] - right[2]);
  if (gap > 1e-6 && Number.isFinite(gap)) {
    return [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2, (left[2] + right[2]) / 2];
  }
  return undefined;
}

// 눈높이 표시에는 정점 전체를 훑지 않고 실제로 움직이는 관절의 월드 좌표만 읽는다.
export function readStageEyeAnchor(root: Object3D): Vec3 | undefined {
  const bone = boneLookup(root);
  const point = (slot: Landmark): Vec3 | undefined => {
    const node = bone(slot);
    if (!node) return undefined;
    node.updateWorldMatrix(true, false);
    const matrix = node.matrixWorld.elements;
    const xyz: Vec3 = [matrix[12], matrix[13], matrix[14]];
    return xyz.every(Number.isFinite) ? xyz : undefined;
  };
  const eyes = eyeCenter(point("leftEye"), point("rightEye"));
  if (eyes) return eyes;
  // 한쪽 눈만 있으면 고개가 그쪽으로 쏠리므로 머리 중심을 쓴다.
  const head = point("head");
  if (head) return head;
  const neck = point("neck"), hips = point("hips");
  if (!neck || !hips) return undefined;
  // 머리가 없는 단순 리그에서 손을 들어도 시선이 손끝을 따라가지 않도록 상체를 기준으로 삼는다.
  const axis = (i: number) => neck[i] + (neck[i] - hips[i]) * 0.3;
  return [axis(0), axis(1), axis(2)];
}

export function readStagePortraitAnchors(root: Object3D, bounds: StudioBg3dWorldBounds, includeHands = false, includeEyes = false) {
  const bone = boneLookup(root);
  const point = (node: Object3D | null | undefined): Vec3 | undefined => {
    const matrix = node?.matrixWorld.elements;
    if (!matrix) return undefined;
    const xyz: Vec3 = [matrix[12], matrix[13], matrix[14]];
    return xyz.every((v, i) => v >= bounds.min[i] && v <= bounds.max[i]) ? xyz : undefined;
  };
  const hand = (side: "left" | "right") => {
    if (!includeHands) return undefined;
    const wrist = point(bone(`${side}Hand`));
    if (!wrist) return undefined;
    const rig = rigs.get(root);
    const tips: Vec3[] = [];
    if (rig?.getRawBoneNode) {
      for (const finger of FINGERS) {
        const tip = point(rig.getRawBoneNode(`${side}${finger}Distal`));
        if (tip) tips.push(tip);
      }
    }
    return { wrist, tips };
  };
  return {
    head: point(bone("head")), chest: point(bone("chest")), hips: point(bone("hips")),
    eyes: includeEyes ? eyeCenter(point(bone("leftEye")), point(bone("rightEye"))) : undefined,
    leftHand: hand("left"), rightHand: hand("right"),
  };
}

export type StagePortraitShot = "headshot" | "waistUp" | "figure";

type Body = {
  bounds: StudioBg3dWorldBounds;
  base: Vec3;
  height: number;
  anchors?: ReturnType<typeof readStagePortraitAnchors> | undefined;
};

/** 손을 높이 들어도 얼굴이 화면 아래로 밀리지 않게 머리와 골반 사이의 길이로 상체를 잰다. */
export function portraitBounds({ bounds, height, base, anchors }: Body, shot: StagePortraitShot): StudioBg3dWorldBounds {
  if (shot === "figure") return bounds;
  const { head, chest, hips } = anchors ?? {};
  const spine = head && hips && Math.hypot(head[0] - hips[0], head[1] - hips[1], head[2] - hips[2]);
  const scale = spine ? Math.min(height * 1.2, Math.max(height * 0.6, spine * 2.6)) : height;
  const top = head ? Math.min(bounds.max[1], head[1] + scale * 0.2) : bounds.max[1];
  const face = shot === "headshot";
  const bottom = Math.min(top - scale * (face ? 0.226 : 0.54), head ? head[1] - scale * 0.055 : top);
  const half = face ? Math.max(0.084 * scale, (top - bottom) * 0.34) : 0.19 * scale;
  const center = (axis: 0 | 2) => {
    const focus = head?.[axis] ?? base[axis];
    return face ? focus : focus * 0.55 + (chest ?? hips ?? base)[axis] * 0.45;
  };
  const x = center(0), z = center(2);
  return { min: [x - half, bottom, z - half], max: [x + half, top + 0.018 * scale, z + half] };
}

/** 관절 위치를 확인할 수 없는 쪽이 있으면 호출자가 보이는 모델 전체를 담는다. */
export function faceAndHandsBounds(subject: Body, lookingToward?: Vec3): StudioBg3dWorldBounds | null {
  const { head, leftHand, rightHand } = subject.anchors ?? {};
  if (!head || !leftHand || !rightHand) return null;
  const { bounds, height } = subject;
  const torso = portraitBounds(subject, "waistUp");
  const min: [number, number, number] = [...torso.min];
  const max: [number, number, number] = [...torso.max];
  const include = (point: Vec3, radius: number) => {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], Math.max(bounds.min[i], point[i] - radius));
      max[i] = Math.max(max[i], Math.min(bounds.max[i], point[i] + radius));
    }
  };
  include(head, height * 0.12);
  for (const hand of [leftHand, rightHand]) {
    // 손가락 관절이 없는 24관절 인형은 손목에서 손끝까지의 여유를 둔다.
    include(hand.wrist, height * (hand.tips.length === FINGERS.length ? 0.065 : 0.13));
    for (const tip of hand.tips) include(tip, height * 0.04);
  }
  if (lookingToward) {
    // 양손을 위한 공간은 그대로 두고 상대가 있는 쪽으로만 시선 여백을 더한다.
    for (const axis of [0, 2]) {
      const extra = lookingToward[axis] * height * 0.08;
      min[axis] += Math.min(0, extra);
      max[axis] += Math.max(0, extra);
    }
  }
  return { min, max };
}
