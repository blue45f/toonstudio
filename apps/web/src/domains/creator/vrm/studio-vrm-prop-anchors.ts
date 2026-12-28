import { isStudioVrmHairClip } from "./studio-vrm-hair-clips";
import type { PropAnchorDef, PropAnchorRole, PropDef, PropInstance, Vec3 } from "./studio-vrm-props";

const FORWARD: Vec3 = [0, 0, 1];
const UP: Vec3 = [0, 1, 0];

/** 얼굴 정면을 +Z로 맞추면 인물의 왼쪽이 +X다. 기존 접점과 저장된 보정값을 그대로 쓴다. */
export const HAIR_CLIP_ANCHORS = Object.freeze({ left: "surface", right: "right-temple" } as const);
export type HairClipSide = keyof typeof HAIR_CLIP_ANCHORS;

export function hairClipSide(item: PropInstance): HairClipSide | null {
  if (!isStudioVrmHairClip(item.propId) || item.bone !== "head" || !item.rig) return null;
  return item.rig.anchorId === HAIR_CLIP_ANCHORS.right ? "right" : "left";
}

export function anchor(id: string, role: PropAnchorRole, position: Vec3, forward: Vec3 = FORWARD, up: Vec3 = UP): PropAnchorDef {
  return { id, role, position, forward, up };
}

export function handAnchor(
  id: string,
  role: "primary" | "secondary",
  position: Vec3,
  gripRadius: number,
  forward: Vec3 = FORWARD,
  up: Vec3 = UP,
): PropAnchorDef {
  return { ...anchor(id, role, position, forward, up), gripRadius };
}

export function primaryPropAnchor(def: PropDef, requestedId?: string, repairId?: string): PropAnchorDef {
  const lookup = (id?: string) => id && def.anchors.find(item => item.id === id && item.role !== "secondary");
  return lookup(requestedId) || lookup(repairId)
    || def.anchors.find(item => item.role === "primary" || item.role === "surface") || def.anchors[0];
}

/** 자동 굽힘은 손에 지정한 실제 기본 접점에서만 계산한다. */
export function primaryGripAnchor(definition: PropDef, item: PropInstance): PropAnchorDef | null {
  const rig = item.rig;
  if (
    !rig
    || rig.version !== 2
    || typeof rig.anchorId !== "string"
    || !Array.isArray(definition.anchors)
  ) {
    return null;
  }
  return definition.anchors.find((anchor) => (
    anchor.id === rig.anchorId && anchor.role === "primary"
  )) ?? null;
}
