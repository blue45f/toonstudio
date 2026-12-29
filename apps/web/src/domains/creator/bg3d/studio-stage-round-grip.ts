import { MathUtils, Quaternion, Vector3 } from "three";

import type { StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { coneGripShape, coneRadius } from "./studio-stage-cone-grip";
import { expand, type StageGripRig } from "./studio-stage-grip-rig";

type Arm = StageGripRig["left"];
type Axes = Arm["axes"];
type Joint = Arm["wrist"];
type PoseChange = StudioBg3dPoseLayer["joints"][number];
const up = new Vector3(0, 1, 0);
const bouquetRadius = 0.03;
export const stageRoundGrips = {
  cup: { height: 0.078, depth: 0.0425, reach: 0.96, bottom: 0, top: 0.135 },
  bouquet: { height: 0.094, depth: bouquetRadius + 0.004, reach: 0.92, bottom: 0.035, top: 0.14 },
  cone: coneGripShape,
} as const;

/** 손잡이가 짧을 때만 약지·새끼손가락을 모으고 리본 위로 올라갈 엄지는 아래로 기울인다. */
export function bouquetFingerSlopes(arm: Arm, scale: number) {
  const { across } = arm.axes;
  const [thumb, , , ring, little] = arm.fingers;
  const spread = ring[0].position.clone().sub(little[0].position).dot(across);
  // 두 뿌리가 18.8mm보다 가까운 손은 오므리면 마디가 서로 겹친다.
  const gather = MathUtils.smoothstep(spread, 0.0188, 0.02) * (1 - MathUtils.smoothstep(scale, 0.78, 0.96));
  const first = thumb[0].position.distanceTo(thumb[1].position);
  const rest = thumb[1].position.distanceTo(thumb[2].position) + thumb[2].position.distanceTo(thumb[3].position);
  // 기본 엄지 기울기에서 예상한 끝 높이를 포장지 끝 5mm 아래까지로 제한한다.
  const reach = thumb[0].position.clone().sub(arm.wrist.position).dot(across) + 0.177 * first - 0.04 * rest;
  const limit = (stageRoundGrips.bouquet.top - stageRoundGrips.bouquet.height - 0.005) * scale;
  const drop = MathUtils.clamp((reach - limit) / (first + rest) * 1.22, 0, 0.17);
  return [-drop, 0, 0, 0.025 * gather, 0.06 * gather] as const;
}

/** 작약 포장지는 바닥에서 35~140mm 사이에 반경 28~32mm로 넓어진다. */
function handleRadius(height: number) {
  return MathUtils.clamp(bouquetRadius + (height - 0.085) * 0.036, 0.028, 0.032);
}

/** 둥근 소품을 감쌀 때 엄지와 나머지 손가락은 반대 방향으로 굽힌다. */
export function roundGripBend(start: Vector3, span: number, thumb: boolean, kind: RoundShape, scale: number, clearance: number) {
  const radius = kind === "bouquet" ? handleRadius(stageRoundGrips.bouquet.height + start.y / scale) * scale
    : kind === "cone" ? coneRadius(stageRoundGrips.cone.height + start.y / scale) * scale
      : MathUtils.clamp(0.0375 * scale + start.y * 0.09, 0.03 * scale, 0.043 * scale);
  const tangent = radius + clearance;
  const d = Math.hypot(start.x, start.z);
  const cos = (d * d + span * span - tangent * tangent - span * span * 0.25) / (2 * d * span);
  const angle = Math.atan2(-start.z, -start.x) + (thumb ? 1 : -1) * Math.acos(MathUtils.clamp(cos, -1, 1));
  return new Vector3(Math.cos(angle), 0, Math.sin(angle));
}

export type FingerSegment = { direction: Vector3; source: Vector3 };

/** 짧은 마디가 접선 안쪽을 향하면서 다음 마디가 뒤로 꺾이면 세 마디에 굽힘을 나눈다. */
export function wrapFinger([first, middle, tip]: FingerSegment[], gripTurn: number) {
  const bend = (a: Vector3, b: Vector3) =>
    Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z);
  const knuckle = bend(first.direction, middle.direction);
  const nail = bend(middle.direction, tip.direction);
  const pip = Math.max(0, MathUtils.degToRad(12) - knuckle);
  const dip = Math.max(0, MathUtils.degToRad(7) - nail);
  if (!pip && !dip && !gripTurn) return;
  // 마디 길이를 가중치로 사용해 손끝 방향의 변화가 작아지도록 뿌리를 함께 편다.
  const baseLength = first.source.length(), middleLength = middle.source.length(), tipLength = tip.source.length();
  const root = gripTurn - (middleLength * pip + tipLength * (pip + dip)) / (baseLength + middleLength + tipLength);
  first.direction.applyAxisAngle(up, -root);
  middle.direction.applyAxisAngle(up, -(root + pip));
  tip.direction.applyAxisAngle(up, -(root + pip + dip));
}

type RoundShape = keyof typeof stageRoundGrips;

export function roundSurface(kind: RoundShape, height: number, lid = false) {
  if (kind === "cone") return coneRadius(height);
  if (kind === "bouquet") return handleRadius(height);
  // 실제 컵은 47mm 지점에서 띠가 시작되고 131mm에서 뚜껑이 돌출된다.
  if (lid && height >= 0.131) return height < 0.1318 ? 0.0494 : 0.0481 - (height - 0.132) * 0.46;
  return MathUtils.lerp(0.03 + 0.084 * height, 0.031 + 0.098 * height, MathUtils.smoothstep(height, 0.046, 0.048));
}

/** 첫 마디에만 닿아 끝마디가 뜨면, 손목과 소품을 유지한 채 두 마디에 굽힘을 나눈다. */
export function fitRoundPads(
  arm: Arm, axes: Axes, center: Vector3, kind: RoundShape, scale: number, joints: PoseChange[],
) {
  // 컵 뚜껑을 피해 본 회전을 되돌린 경우 손가락 아래의 축만 갱신한다.
  if (kind === "cup") arm.wrist.bone.updateMatrixWorld(true);
  const axis = kind === "bouquet" ? axes.across : up;
  const anchor = arm.wrist.bone.getWorldPosition(new Vector3()).add(expand(center, axes));
  const shape = stageRoundGrips[kind], v = new Vector3();
  const read = arm.sampleSurface();
  const changed: Joint[] = [];
  const measure = (digit: number) => {
    let tip = Infinity, all = Infinity, pad = Infinity;
    const chain = arm.fingers[digit];
    const start = new Vector3().setFromMatrixPosition(chain[2].bone.matrixWorld).sub(anchor);
    const toward = new Vector3().setFromMatrixPosition(chain[3].bone.matrixWorld).sub(anchor).sub(start);
    const threshold = toward.lengthSq() * 0.5 + start.dot(toward);
    for (const index of arm.touch[digit]) {
      read(index, v).sub(anchor);
      const isPad = v.dot(toward) >= threshold;
      const along = v.dot(axis), height = along / scale + shape.height;
      if (height < shape.bottom || height > shape.top) continue;
      const gap = v.addScaledVector(axis, -along).length() - scale * roundSurface(kind, height, true);
      all = Math.min(all, gap);
      if (!arm.vertices[index].distal) continue;
      tip = Math.min(tip, gap);
      if (isPad) pad = Math.min(pad, gap);
    }
    return { all, tip, pad: Number.isFinite(pad) ? pad : tip };
  };
  // 가는 콘과 짧은 꽃다발은 아래쪽 마디도 따로 맞춘다.
  const count = kind === "cone" || kind === "bouquet" && scale < 1 ? arm.fingers.length : 2;
  for (let digit = 0; digit < count; digit++) {
    const before = measure(digit);
    if (!Number.isFinite(before.tip) || before.pad < (digit < 2 ? 0.00115 : 0.0025) || before.tip < 0) continue;
    const [base, joint, tip, end] = arm.fingers[digit];
    // 가는 콘을 감쌀 때 두 손끝 사이에 최소 1cm를 남긴다.
    const opposite = kind === "cone" && digit < 2
      ? new Vector3().setFromMatrixPosition(arm.fingers[1 - digit][3].bone.matrixWorld)
      : null;
    const direction = digit === 0 ? arm.sign : -arm.sign;
    const segment = (a: Joint, b: Joint) => new Vector3().setFromMatrixPosition(b.bone.matrixWorld)
      .sub(new Vector3().setFromMatrixPosition(a.bone.matrixWorld)).projectOnPlane(axis);
    const middle = segment(joint, tip), last = segment(tip, end), first = segment(base, joint);
    const bend = (a: Vector3, b: Vector3) =>
      Math.atan2(new Vector3().crossVectors(a, b).dot(axis) * direction, a.dot(b));
    const reach = Math.max(0.012, last.length() * 0.7 + middle.length() * 0.3);
    // 가는 콘을 엄지 첫 관절로만 받치면 끝마디만 굽혀 검지 쪽으로 밀리지 않게 한다.
    const wedge = digit === 0 && kind === "cone" && before.pad - before.tip > 0.003;
    const target = kind === "cup" ? -0.0003 : 0.0006;
    const roll = (before.tip - target) * 1.94 / reach + Math.min(0.16, (before.pad - before.tip) / reach);
    const goal = wedge ? 0.58 : Math.min(digit < 2 ? 0.98 : 0.56, roll);
    if (!(goal > 0)) continue;
    const opposed = digit === 0 && bend(first, middle) < -0.35;
    // 한 마디가 굽힘 한도에 닿아도 남은 마디는 움직일 수 있다.
    const proximal = Math.max(0, MathUtils.degToRad(78) - bend(first, middle));
    const limit = digit === 0 ? 69 : digit === 1 ? 60 : 76;
    const distal = Math.max(0, MathUtils.degToRad(limit) - bend(middle, last));
    const tipTurn = Math.min(distal, Math.max(goal * (opposed ? 0.94 : 0.7), goal - proximal));
    const jointTurn = wedge ? 0 : Math.min(proximal, goal * (opposed ? 0.32 : 0.46), goal - tipTurn);
    const baseTurn = opposed ? -Math.max(0, Math.min(0.057, jointTurn * 0.225 - before.all * 18)) : 0;
    const floorTip = kind === "cup" ? -0.00075 : -0.00045;
    const floor = Math.min(opposed ? -0.00115 : floorTip, before.all - 0.00009);
    const parts = [base, joint, tip].map((item, i) => {
      const parent = item.bone.parent;
      if (!parent) throw new Error("손끝 관절 연결을 확인해 주세요.");
      return { item, prior: item.bone.quaternion.clone(), angle: direction * [baseTurn, jointTurn, tipTurn][i],
        localAxis: axis.clone().applyQuaternion(parent.getWorldQuaternion(new Quaternion()).invert()) };
    });
    // 접촉이 더 깊어지면 바로 이전 자세에서 보정 각도만 줄여 다시 확인한다.
    for (const fraction of [1, 0.8, 0.61, 0.45, 0.31, 0.16, 0]) {
      for (const { item, prior, angle, localAxis } of parts) {
        item.bone.quaternion.setFromAxisAngle(localAxis, angle * fraction).multiply(prior).normalize();
      }
      base.bone.updateMatrixWorld(true);
      if (!fraction) break;
      if (opposite && v.setFromMatrixPosition(end.bone.matrixWorld).distanceToSquared(opposite) < 0.0105 ** 2) continue;
      const after = measure(digit);
      if (after.all >= floor && after.tip >= floorTip && after.pad < before.pad - 0.00018) {
        changed.push(base, joint, tip);
        break;
      }
    }
  }
  if (!changed.length) return joints;
  return joints.map<PoseChange>(change => {
    const joint = changed.find(item => item.key === change.jointKey);
    return joint ? { jointKey: joint.key, rotationOffset: joint.local.clone().invert().multiply(joint.bone.quaternion).normalize().toArray() } : change;
  });
}
