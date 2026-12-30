import { MathUtils, SkinnedMesh, Vector3, type Quaternion } from "three";

import { clampStudioVrmJointRotation } from "./studio-vrm-joint-limits";

import type { VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import type { PropAnchorDef, PropHandBone, Vec3 } from "./studio-vrm-props";
import type { VRM } from "@pixiv/three-vrm";

/** 리그를 측정할 때 손바닥의 두께만 손목~중지 거리의 비율로 보관한다. */
export function measurePalmDepth(vrm: VRM, hand: PropHandBone, wrist: Vec3, middle: Vec3, basis: Quaternion) {
  const start = new Vector3(...wrist);
  const length = start.distanceTo(new Vector3(...middle));
  if (length < 1e-4) return undefined;
  const point = new Vector3();
  const inverse = basis.clone().invert();
  const sign = hand === "rightHand" ? -1 : 1;
  const depths: number[] = [];
  try {
    const bone = vrm.humanoid.getRawBoneNode?.(hand);
    if (!bone || !vrm.scene.traverseVisible) return undefined;
    vrm.scene.traverseVisible(mesh => {
      if (!(mesh instanceof SkinnedMesh)) return;
      const handIndex = mesh.skeleton.bones.findIndex(candidate => candidate === bone);
      if (handIndex < 0) return;
      const indices = mesh.geometry.getAttribute("skinIndex");
      const weights = mesh.geometry.getAttribute("skinWeight");
      if (!indices || !weights) return;
      // 손가락·손목 의상이 아닌 손바닥 중앙의 피부를 표본으로 삼는다.
      const stride = Math.max(1, Math.ceil(indices.count / 16_384));
      for (let i = 0; i < indices.count; i += stride) {
        if (indices.getX(i) !== handIndex || weights.getX(i) < 0.5) continue;
        mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).sub(start).applyQuaternion(inverse);
        if (point.z < 0.62 * length || point.z > 1.05 * length || Math.abs(point.x) > 0.54 * length) continue;
        const depth = sign * point.y / length;
        if (depth > 0 && depth <= 0.48) depths.push(depth);
      }
    });
  } catch {
    // 피부를 읽을 수 없는 외부 리그는 관절 너비로 추정한다.
    return undefined;
  }
  if (depths.length < 8) return undefined;
  depths.sort((a, b) => a - b);
  return depths[Math.floor(depths.length * 0.98)];
}

/** 엄지는 화면 위로 넘기고 나머지 네 손가락은 뒷판을 받친다. */
export function phoneGripPose(hand: PropHandBone, strength: number): Record<string, Vec3> {
  const side = hand === "leftHand" ? "left" : "right";
  const sign = side === "left" ? -1 : 1;
  const result: Record<string, Vec3> = {};
  function set(joint: string, x: number, y: number, z: number) {
    const name = side + joint;
    const scale = MathUtils.degToRad(strength);
    result[name] = clampStudioVrmJointRotation(name, [x * scale, sign * y * scale, sign * z * scale]);
  }
  // +X는 엄지를 손바닥 쪽으로 눕힌다. 휴대폰 앞으로 넘기려면 바깥으로 젖힌다.
  set("ThumbMetacarpal", -20, 5, 45);
  set("ThumbProximal", 0, 12, -8);
  set("ThumbDistal", 0, 0, 3);
  for (const finger of ["Index", "Middle", "Ring", "Little"]) {
    set(finger + "Proximal", 0, 0, 3);
    set(finger + "Intermediate", 0, 0, 8);
    set(finger + "Distal", 0, 0, 27);
  }
  return result;
}

/** 휴대폰 뒷면을 손바닥에 대고, 긴 변을 검지에서 소지로 이어지는 마디의 기울기에 맞춘다. */
export function fitPhoneToHand(
  hand: PropHandBone, metrics: VrmPropRigMetrics, anchor: PropAnchorDef, scale: number,
  palmLength: number, offset: Vector3, x: Vector3, y: Vector3, z: Vector3,
) {
  // 장착점은 휴대폰 중앙보다 20mm 아래, 뒷면보다 1.3mm 바깥이다.
  return fitVrmPlateToHand(hand, metrics, (anchor.position[1] + 0.014) * scale,
    (0.0047 + anchor.position[2]) * scale, palmLength, offset, x, y, z);
}

/** 손의 실측 축에 맞춘 판형 소품의 방향과 손목 기준 접점. 두 오프셋은 월드 미터 단위다. */
export function fitVrmPlateToHand(
  hand: PropHandBone, metrics: VrmPropRigMetrics, along: number, fromBack: number,
  palmLength: number, offset: Vector3, x: Vector3, y: Vector3, z: Vector3,
) {
  const side = hand === "leftHand" ? "left" : "right";
  const bones = metrics.boneWorldPositions;
  const wrist = bones[hand];
  const index = bones[`${side}IndexProximal`];
  const little = bones[`${side}LittleProximal`];
  const middle = bones[`${side}MiddleProximal`];
  if (!index || !little || !wrist || !middle) return false;
  const forward = new Vector3(...middle).sub(new Vector3(...wrist));
  const length = forward.length();
  if (length < 1e-4 || palmLength < 1e-4) return false;
  forward.normalize();
  const across = new Vector3(...index).sub(new Vector3(...little));
  const slope = forward.dot(across);
  const width = across.addScaledVector(forward, -slope).length();
  if (width < 1e-4) return false;
  y.set(1, 0, Math.max(-0.2, Math.min(0.3, slope / width))).normalize();
  z.set(0, side === "right" ? -1 : 1, 0);
  x.crossVectors(y, z);

  const unitsPerMeter = palmLength / length;
  const depth = metrics.handSockets[hand].palmDepth;
  const pad = depth === undefined ? width * 0.24 : Math.max(0.14, depth + 0.01) * length;
  offset.set(0, 0, palmLength * 0.76)
    .addScaledVector(y, along * unitsPerMeter)
    .addScaledVector(z, (pad + fromBack) * unitsPerMeter);
  return true;
}

/** 원본 스마트폰의 둥근 테두리와 돌출된 카메라를 포함한 표면까지의 거리. */
export function phoneSurfaceDistance(point: Vector3, anchor: PropAnchorDef, scale: number, thumb: boolean) {
  const x = point.x + anchor.position[0] * scale;
  const y = point.y + anchor.position[1] * scale;
  const z = point.z + anchor.position[2] * scale;
  const dx = Math.abs(x) - 0.031 * scale;
  const dy = Math.abs(y) - 0.069 * scale;
  const edge = Math.hypot(Math.max(0, dx), Math.max(0, dy)) + Math.min(0, Math.max(dx, dy)) - 0.0055 * scale;
  // 반대편 면까지 통과한 손가락도 바깥으로 빠져나간 것으로 오인하지 않는다.
  const face = (thumb ? z : -z) - 0.0047 * scale;
  const frame = Math.hypot(Math.max(0, edge), Math.max(0, face)) + Math.min(0, Math.max(edge, face));
  const lens = Math.max(Math.abs(x + 0.018 * scale) - 0.0155 * scale,
    Math.abs(y - 0.051 * scale) - 0.0165 * scale, Math.abs(z + 0.007 * scale) - 0.0035 * scale);
  return Math.min(frame, lens);
}
