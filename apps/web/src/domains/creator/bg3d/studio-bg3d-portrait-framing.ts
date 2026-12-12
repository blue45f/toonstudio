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

type Landmark = "head" | "chest" | "hips";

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
  const slots = resolveStageHumanoidJointMap(candidates.map(node => ({ key: node.uuid, name: node.name })));
  return (slot: Landmark) => {
    const key = slots.get(slot)?.key;
    return key ? candidates.find(node => node.uuid === key) : undefined;
  };
}

export function readStagePortraitAnchors(root: Object3D, bounds: StudioBg3dWorldBounds) {
  const bone = boneLookup(root);
  const point = (slot: Landmark): Vec3 | undefined => {
    const matrix = bone(slot)?.matrixWorld.elements;
    if (!matrix) return undefined;
    const xyz: Vec3 = [matrix[12], matrix[13], matrix[14]];
    return xyz.every((v, i) => v >= bounds.min[i] && v <= bounds.max[i]) ? xyz : undefined;
  };
  return { head: point("head"), chest: point("chest"), hips: point("hips") };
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
