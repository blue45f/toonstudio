import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";

import type { StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import type { StageArtworkPlate } from "./studio-stage-artwork-grip-geometry";
import type { StageGripRig } from "./studio-stage-grip-rig";

type JointChange = StudioBg3dPoseLayer["joints"][number];
type Arm = StageGripRig["left"];
type Contact = { gap: number; face: number };

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const depth = (row: Float32Array, i: number, t: number) => mix(row[i], row[i + 1], t);

/** 폭과 높이에 따라 다른 양면을 보간한다. 옆면에 닿은 엄지를 앞판에 닿은 것으로 세지 않는다. */
function samplePlate(
  plate: StageArtworkPlate, x: number, y: number, z: number, mm: number, thumb: boolean, result: Contact,
) {
  const { rows, bottom, top } = plate;
  const row = MathUtils.clamp((y - bottom) * rows.length / (top - bottom) - 0.5, 0, rows.length - 1);
  const j = Math.min(Math.floor(row), rows.length - 2), t = row - j;
  const a = rows[j], b = rows[j + 1];
  const left = mix(a.left, b.left, t), right = mix(a.right, b.right, t);
  const edge = Math.max(left - x, x - right, bottom - y, y - top) * mm;
  if (!(right > left) || edge > Math.max(result.face, result.gap)) return;
  const steps = a.front.length - 1;
  const column = MathUtils.clamp((x - left) * steps / (right - left), 0, steps);
  const i = Math.min(Math.floor(column), steps - 1), u = column - i;
  const near = mix(depth(a.front, i, u), depth(b.front, i, u), t);
  const far = mix(depth(a.back, i, u), depth(b.back, i, u), t);
  if (!(near >= far)) return;
  const front = (z - near) * mm, back = (far - z) * mm;
  result.gap = Math.min(result.gap, Math.max(edge, front, back));
  // 가로 끝으로부터 약 2mm 안쪽을 받쳐야 둥근 모서리를 넘어 실제 넓은 면을 지지한다.
  if (thumb ? front >= back : back >= front) {
    result.face = Math.min(result.face, Math.max(edge + 2, Math.abs(thumb ? front : back)));
  }
}

// 피부가 살짝 뜨는 것보다 뚫고 들어가는 것을 더 크게 벌점으로 둔다. 모든 점수는 mm 기준이다.
function pressure(gap: number) {
  return (gap - 0.4) ** 2 * (gap < 0 ? 10 : 1);
}

/** 검증한 원화 판형에만 적용한다. 손목과 팔은 기존 동작을 지키고 손바닥 위치와 손가락을 맞춘다. */
export function fitStageArtworkPlate(
  rig: StageGripRig, arm: Arm, plate: StageArtworkPlate, scale: number, height: number,
  pose: { position: Vector3; tilt: Quaternion; joints: JointChange[] },
) {
  rig.controller.applyFromRestPose({ enabled: true, weight: 1, joints: pose.joints });
  rig.copy.updateMatrixWorld(true);
  const sample = arm.sampleSurface(), p = new Vector3();
  const up = new Vector3(0, 1, 0).applyQuaternion(pose.tilt);
  const origin = pose.position.clone().addScaledVector(up, height * scale);
  const local = new Matrix4().makeRotationFromQuaternion(pose.tilt).setPosition(origin).invert();
  const points = new Float64Array(arm.vertices.length * 3);
  const read = (i: number) => sample(i, p).applyMatrix4(local).divideScalar(scale).toArray(points, 3 * i);
  for (let i = 0; i < arm.vertices.length; i++) read(i);
  const mm = scale * 1000;
  const contacts = Array.from({ length: 6 }, () => ({ gap: 24, face: 24 }));
  const add = (i: number, x: number, z: number) => {
    const digit = arm.vertices[i].digit;
    samplePlate(plate, points[3 * i] - x / mm, points[3 * i + 1], points[3 * i + 2] - z / mm,
      mm, digit === 0, contacts[digit + 1]);
  };
  // 손바닥은 펼쳐 둔 채 소품만 안팎으로 옮긴다. 손가락으로 나중에 메울 수 없는 뒷면과 모서리를 우선한다.
  const support = (x: number, z: number) => {
    for (const contact of contacts) contact.gap = contact.face = 24;
    for (let i = 0; i < arm.vertices.length; i++) add(i, x, z);
    const palm = contacts[0];
    let score = 2 * pressure(palm.gap) + palm.face ** 2 + 0.08 * (x * x + z * z);
    let back = 24;
    for (let i = 1; i < contacts.length; i++) {
      const { gap, face } = contacts[i];
      score += pressure(gap) * (gap < 0 ? 0.8 : i === 1 ? 0.03 : 0.12);
      if (i > 1) back = Math.min(back, face);
    }
    return score + back ** 2;
  };
  let dx = 0, dz = 0, best = support(dx, dz);
  for (const step of [3, 1.5, 0.75, 0.375]) {
    const sx = dx, sz = dz;
    for (const x of [sx - step, sx, sx + step]) for (const z of [sz - step, sz, sz + step]) {
      if (x === sx && z === sz || x * x + z * z > 36) continue;
      const score = support(x, z);
      if (score < best) { best = score; dx = x; dz = z; }
    }
  }
  const rotations = new Map<string, JointChange["rotationOffset"]>();
  for (let digit = 0; digit < arm.fingers.length; digit++) {
    const target = contacts[digit + 1];
    const cost = () => {
      target.gap = target.face = 24;
      for (const i of arm.touch[digit]) { read(i); add(i, dx, dz); }
      return pressure(target.gap) + (digit === 0 ? 2 * target.face ** 2 : 0);
    };
    // 네 손가락은 뿌리에서만 굽혀 마디의 방향을 지킨다. 엄지는 안쪽 살을 앞판에 대도록 두 마디에 나눈다.
    const chain = arm.fingers[digit];
    for (const joint of digit === 0 ? [chain[1], chain[0]] : [chain[0]]) {
      const initial = joint.bone.quaternion.clone();
      const axis = up.clone().applyQuaternion(joint.bone.getWorldQuaternion(new Quaternion()).invert());
      const turn = (degrees: number) => {
        joint.bone.quaternion.copy(initial).multiply(new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(degrees))).normalize();
        joint.bone.updateMatrixWorld(true);
      };
      let angle = 0, lowest = cost();
      for (const step of digit === 0 ? [8, 4, 2, 1, 0.5] : [4, 2, 1, 0.5]) {
        for (const candidate of [angle - step, angle + step]) {
          turn(candidate);
          const score = cost() + candidate ** 2 * 0.003;
          if (score < lowest) { lowest = score; angle = candidate; }
        }
      }
      turn(angle);
      if (angle) rotations.set(joint.key, joint.local.clone().invert().multiply(joint.bone.quaternion).normalize().toArray());
    }
  }
  const position = pose.position.clone().add(new Vector3(dx, 0, dz).applyQuaternion(pose.tilt).multiplyScalar(0.001));
  const joints = pose.joints.map(change => {
    const rotationOffset = rotations.get(change.jointKey);
    return rotationOffset ? { ...change, rotationOffset } : change;
  });
  return { position, tilt: pose.tilt, joints };
}
