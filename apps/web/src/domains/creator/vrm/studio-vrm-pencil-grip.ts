import { MathUtils, Vector3 } from "three";

import { clampStudioVrmJointRotation } from "./studio-vrm-joint-limits";
import { PENCIL_BARREL_RADIUS, PENCIL_GRIP_Y } from "./studio-vrm-pencil";

import type { VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import type { PropHandBone, Vec3 } from "./studio-vrm-props";

/** 손목에서 중지 뿌리까지를 1로 놓고 손가락 길이, 손 폭, 엄지가 벌어진 정도를 구한다. */
function writingHand(hand: PropHandBone, metrics: VrmPropRigMetrics) {
  if (metrics.handSockets[hand].source !== "measured") return null;
  const side = hand === "leftHand" ? "left" : "right";
  const bones = metrics.boneWorldPositions;
  const wrist = bones[hand];
  const thumb = bones[`${side}ThumbDistal`];
  const index = bones[`${side}IndexProximal`];
  const little = bones[`${side}LittleProximal`];
  const middle = bones[`${side}MiddleProximal`];
  if (!wrist || !thumb || !index || !little || !middle) return null;
  const origin = new Vector3(...wrist);
  const forward = new Vector3(...middle).sub(origin);
  const length = forward.length();
  const across = new Vector3(...index).sub(new Vector3(...little));
  const width = across.length();
  forward.normalize();
  across.addScaledVector(forward, -across.dot(forward));
  if (length < 1e-4 || across.lengthSq() < 1e-8) return null;
  const thumbSpan = new Vector3(...thumb).sub(origin).dot(across.normalize()) / length;
  let fingers = 0;
  for (const digit of ["Index", "Middle"] as const) {
    const mid = bones[`${side}${digit}Intermediate`];
    const tip = bones[`${side}${digit}Distal`];
    if (!mid || !tip) return null;
    const joint = new Vector3(...mid);
    fingers += joint.distanceTo(new Vector3(...(digit === "Index" ? index : middle))) + joint.distanceTo(new Vector3(...tip));
  }
  if (fingers < 1e-4 || !Number.isFinite(fingers + thumbSpan + width)) return null;
  // 측정값이 극단적인 리그에서도 손바닥 밖으로 장착점이 튀지 않게 한다.
  return {
    reach: MathUtils.clamp((fingers / (2 * length) - 0.70) / 0.15, 0, 1),
    breadth: MathUtils.clamp((width / length - 0.71) / 0.21, 0, 1),
    spread: MathUtils.clamp((thumbSpan - 0.74) / 0.24, -1.12, 1),
  };
}

/** 엄지와 검지 사이에 뒤쪽을 기대고, 심은 중지 옆으로 빼서 필기할 수 있게 한다. */
export function fitPencilToHand(
  hand: PropHandBone, metrics: VrmPropRigMetrics, palmLength: number, extraScale: number,
  offset: Vector3, x: Vector3, y: Vector3, z: Vector3,
) {
  const dimensions = writingHand(hand, metrics);
  if (!dimensions) return false;
  const { reach, breadth, spread } = dimensions;
  const side = hand === "leftHand" ? 1 : -1;
  // 소켓 원점은 손목과 중지 뿌리의 중간이다. +Y는 연필심을 향한다.
  offset.set(
    0.17 + 0.09 * spread,
    side * (0.545 + 0.285 * reach + 0.052 * breadth),
    0.674 - reach * (0.04 + 0.032 * spread) + 0.008 * breadth,
  ).multiplyScalar(palmLength);
  y.set(
    -0.428 - 0.11 * reach - 0.10 * breadth,
    side * (0.72 - reach * (0.078 + 0.042 * spread)),
    0.56 + 0.063 * spread * reach - 0.103 * breadth,
  ).normalize();
  x.set(1, 0, 0);
  z.crossVectors(x, y).normalize();
  x.crossVectors(y, z);
  if (extraScale > 0) {
    // 굵어진 몸통을 검지 뿌리에서 살짝 들어 올리고, 뒤축이 손바닥 안으로 들어가지 않게 기울인다.
    const rise = PENCIL_BARREL_RADIUS * extraScale;
    offset.addScaledVector(x, 0.57 * rise).addScaledVector(z, -side * 0.24 * rise);
    const relative = rise / palmLength;
    y.addScaledVector(x, -0.45 * relative).addScaledVector(z, side * 0.2 * relative).normalize();
    z.crossVectors(x, y).normalize();
    x.crossVectors(y, z);
  }
  return true;
}

export function pencilGripPose(hand: PropHandBone, metrics: VrmPropRigMetrics, strength: number) {
  const dimensions = writingHand(hand, metrics);
  if (!dimensions) return null;
  const { reach, breadth, spread } = dimensions;
  const side = hand === "leftHand" ? "left" : "right";
  const sign = side === "left" ? -1 : 1;
  const result: Record<string, Vec3> = {};
  const scale = MathUtils.degToRad(strength);
  function set(joint: string, x: number, y: number, z: number) {
    const name = side + joint;
    result[name] = clampStudioVrmJointRotation(name, [x * scale, sign * y * scale, sign * z * scale]);
  }
  function bend(digit: string, splay: number, root: number, mid: number, tip: number, roll = 0) {
    set(digit + "Proximal", roll, splay, root);
    set(digit + "Intermediate", 0, 0, mid);
    set(digit + "Distal", 0, 0, tip);
  }
  set("ThumbMetacarpal", 19 + 12 * breadth - 4 * spread * reach, 24 + 3 * spread * reach - 3 * breadth, 29);
  set("ThumbProximal", 2, 21 - 5 * breadth, 16);
  set("ThumbDistal", -2, 5 - 4 * reach + 5 * breadth, 6 - 3 * reach);
  bend("Index", -1 - 2 * breadth - reach, 21 + 2 * breadth, 64, 31);
  const support = 75 - 11 * breadth - 12 * reach;
  bend("Middle", 5 + 5 * breadth + 2 * reach, 34 + 4 * breadth - 2 * reach, support, 39 - 4 * (breadth + reach));
  // 약지와 소지를 손바닥 쪽으로 차례로 말아 중지 뒤에 모은다.
  // 손가락이 긴 리그는 끝마디끼리 겹치지 않도록 안쪽 회전을 줄인다.
  bend("Ring", 10 - 3 * reach, 40 - 4 * reach, 59 - 2 * reach, 36, -10 + 6 * reach);
  bend("Little", 20 - 5 * reach, 42 - 4 * reach, Math.min(60 - 3 * reach, support - 4), 37, -17 + 6 * reach);
  return result;
}

/** 양쪽 모두 끝에서 43mm를 기준으로 집되 작은 연필은 금속 띠와 손가락 사이를 더 벌린다. */
export function pencilEraserGripY(scale: number, handSize: number) {
  return MathUtils.clamp(-0.0475 + 0.16 * handSize / scale, -0.027, -0.011);
}

/** 육각 단면의 가장 가까운 면과 깎인 부분까지의 간격. 입력은 손가락으로 쥔 중심 기준 미터다. */
export function pencilSurfaceDistance(point: Vector3, scale: number, eraserY: number | null) {
  const y = eraserY === null ? PENCIL_GRIP_Y + point.y / scale : eraserY - point.y / scale;
  const halfWidth = PENCIL_BARREL_RADIUS * Math.sqrt(3) / 2;
  const x = Math.abs(point.x), z = Math.abs(point.z);
  const hex = Math.max(z, x * Math.sqrt(3) / 2 + z / 2) - halfWidth * scale;
  if (y >= -0.0475 && y <= 0.070) return hex;
  const radius = y < 0.070 ? PENCIL_BARREL_RADIUS
    : y < 0.094 ? MathUtils.lerp(PENCIL_BARREL_RADIUS, 0.0011, (y - 0.070) / 0.024)
    : Math.max(0, 0.0011 * (0.101 - y) / 0.007);
  const side = Math.hypot(x, z) - radius * scale;
  const end = Math.max(y - 0.101, -0.070 - y) * scale;
  return Math.hypot(Math.max(0, side), Math.max(0, end)) + Math.min(0, Math.max(side, end));
}
