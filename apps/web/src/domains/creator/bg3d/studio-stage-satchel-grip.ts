import { MathUtils, Quaternion, Vector3 } from "three";

import type { StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { aim, basis, expand, handAxes, projectToHand, setJoint, type StageGripRig } from "./studio-stage-grip-rig";

type Arm = StageGripRig["left"];
type PoseChange = StudioBg3dPoseLayer["joints"][number];
const handle = new Vector3(0, 0.2560005, -0.0018135);
const front = new Vector3(0, 0, 1);
const up = new Vector3(0, 1, 0);

// 가죽 손잡이의 중앙에서 양옆 고리 쪽으로 갈수록 내려가는 높이. 원본 단위는 미터다.
function drop(t: number) {
  return 0.009 * t ** 2 + 0.03275 * t ** 4;
}

/** 치맛자락이나 긴 외투가 가방 위치까지 나온 경우에만 팔을 더 벌린다. */
function clearClothes(
  rig: StageGripRig, arm: Arm, scale: number, axes: Arm["axes"], tilt: Quaternion,
  center: Vector3, upper: Vector3, lower: Vector3,
) {
  rig.copy.updateMatrixWorld(true);
  const reach = upper.clone().normalize().multiplyScalar(arm.shoulder.position.distanceTo(arm.elbow.position))
    .addScaledVector(lower.clone().normalize(), arm.elbow.position.distanceTo(arm.wrist.position));
  const origin = arm.shoulder.bone.getWorldPosition(new Vector3()).add(reach)
    .add(expand(center, axes)).addScaledVector(handle.clone().applyQuaternion(tilt), -scale);
  const inverse = tilt.clone().invert();
  const point = new Vector3();
  const { skin } = rig;
  const indices = skin.geometry.getAttribute("skinIndex");
  const moving = skin.skeleton.bones.map(bone => /Arm|Hand/u.test(bone.name));
  let shift = 0;
  // 본체 반폭 157.4mm, 반깊이 61.4mm. 듬성듬성 잰 옷과 굽힌 손의 오차를 양쪽에 더한다.
  for (let i = 0; i < indices.count; i += 9) {
    if (moving[indices.getX(i)]) continue;
    skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld).sub(origin).applyQuaternion(inverse);
    if (point.y < -0.02 || point.y > scale * 0.2 + 0.13 || Math.abs(point.x) > 0.158 * scale + 0.02) continue;
    shift = Math.max(shift, point.z + scale * 0.062 + 0.025);
  }
  if (shift <= 0) return;
  const outside = front.clone().applyQuaternion(tilt);
  const axis = outside.clone().cross(up);
  const angle = Math.atan2(reach.dot(outside), -reach.y);
  const span = Math.hypot(reach.dot(outside), reach.y);
  const turn = Math.min(0.48, Math.asin(Math.min(1, (reach.dot(outside) + shift) / span)) - angle);
  upper.applyAxisAngle(axis, turn);
  lower.applyAxisAngle(axis, turn);
}

function carryingArm(rig: StageGripRig, arm: Arm, scale: number, center: Vector3, changes: PoseChange[]) {
  const { sign, shoulder, elbow, wrist } = arm;
  // 가방의 긴 변은 다리와 거의 나란히 놓고, 버클은 몸 바깥쪽을 보인다.
  const tilt = new Quaternion().setFromAxisAngle(up, sign * 1.19);
  const forward = front.clone().applyQuaternion(tilt).multiplyScalar(0.24).sub(up);
  const axes = handAxes(forward, new Vector3(-sign, 0, 0).applyQuaternion(tilt), sign);
  const upper = elbow.position.clone().sub(shoulder.position);
  const lower = wrist.position.clone().sub(elbow.position);
  const upperGoal = new Vector3(sign * 0.44, -0.9, 0.05);
  const lowerGoal = new Vector3(sign * 0.31, -0.92, 0.35);
  clearClothes(rig, arm, scale, axes, tilt, center, upperGoal, lowerGoal);
  const shoulderTurn = basis(upperGoal, lowerGoal).multiply(basis(upper, front).invert());
  const hand = basis(axes.forward, axes.normal).multiply(basis(arm.axes.forward, arm.axes.normal).invert());
  const forearm = aim(shoulderTurn, lower, lowerGoal).slerp(aim(hand, lower, lowerGoal), 0.8);
  setJoint(changes, shoulder, shoulderTurn);
  setJoint(changes, elbow, forearm);
  setJoint(changes, wrist, hand);
  return { axes, hand, tilt };
}

function wrapHandle(
  arm: Arm, changes: PoseChange[], axes: Arm["axes"], hand: Quaternion, center: Vector3,
  widths: number[], scale: number,
) {
  // 검지의 엄지 쪽으로 공간을 남겨, 두 손끝이 같은 위치에서 포개지지 않게 한다.
  const index = arm.fingers[1][0].position.clone().sub(arm.wrist.position).dot(arm.axes.across);
  const thumbTarget = index - center.y + 0.025 - MathUtils.clamp(arm.thumbOffset - 0.004, 0, 0.018);
  arm.fingers.forEach((chain, digit) => {
    const start = projectToHand(chain[0].position.clone().sub(arm.wrist.position), arm.axes).sub(center);
    let parent = hand;
    const thumb = digit === 0;
    for (let i = 0; i < 3; i++) {
      const source = chain[i + 1].position.clone().sub(chain[i].position);
      const span = source.length();
      const x = start.x - scale * drop(start.y / (0.0875 * scale));
      const d = Math.hypot(x, start.z);
      const radius = scale * 0.012 + widths[digit];
      const cos = (d * d + 0.75 * span * span - radius * radius) / (2 * d * span);
      const angle = Math.atan2(-start.z, -x) + (thumb ? 1 : -1) * Math.acos(MathUtils.clamp(cos, -1, 1));
      const slope = thumb ? MathUtils.clamp((thumbTarget - start.y) / span, -0.08, i === 0 ? 0.88 : 0.5) : (2 - digit) * 0.025;
      const direction = new Vector3(Math.cos(angle), slope, Math.sin(angle)).normalize();
      const delta = aim(parent, source, expand(direction, axes));
      setJoint(changes, chain[i], delta);
      start.addScaledVector(direction, span);
      parent = delta;
    }
  });
}

function handleGaps(rig: StageGripRig, arm: Arm, origin: Vector3, inverse: Quaternion, scale: number) {
  const gaps = new Array<number>(6).fill(Infinity);
  let bottom = Infinity;
  const p = new Vector3();
  for (const { vertex, digit } of arm.vertices) {
    rig.skin.getVertexPosition(vertex, p).applyMatrix4(rig.skin.matrixWorld);
    p.sub(origin).applyQuaternion(inverse).divideScalar(scale);
    bottom = Math.min(bottom, p.y + handle.y);
    const t = p.x / 0.0875;
    if (Math.abs(t) > 1) continue;
    const slope = (0.018 * t + 0.131 * t ** 3) / 0.0875;
    const y = (p.y + drop(t)) / Math.hypot(1, slope);
    // 단면 20×28mm인 가죽 손잡이의 둥근 모서리까지 거리를 구한다.
    const r = ((Math.abs(y) / 0.01) ** 2.82 + (Math.abs(p.z) / 0.014) ** 2.82) ** (1 / 2.82);
    gaps[digit + 1] = Math.min(gaps[digit + 1], (r - 1) * scale * 0.012);
  }
  return { gaps, bottom };
}

/** 손마다 다른 두께에 맞춰 엄지는 위에서, 네 손가락은 아래에서 손잡이를 감싼다. */
export function fitSatchelGrip(rig: StageGripRig, arm: Arm, scale: number, kept: PoseChange[]) {
  const changes = [...kept];
  const center = arm.palmAnchor.clone();
  center.x *= 0.92;
  center.z += 0.014 * scale;
  const { axes, hand, tilt } = carryingArm(rig, arm, scale, center, changes);
  const inverse = tilt.clone().invert();
  const widths = [0.013, 0.011, 0.011, 0.01, 0.009];
  let position = new Vector3();
  let joints: PoseChange[] = [];
  for (let pass = 0; pass < 8; pass++) {
    joints = [...changes];
    wrapHandle(arm, joints, axes, hand, center, widths, scale);
    rig.controller.applyFromRestPose({ enabled: true, weight: 1, joints });
    rig.copy.updateMatrixWorld(true);
    position = arm.wrist.bone.getWorldPosition(new Vector3()).add(expand(center, axes));
    const { gaps, bottom } = handleGaps(rig, arm, position, inverse, scale);
    if (pass === 7 || gaps.every(gap => gap > -0.0004 && gap < 0.002)) {
      // 작은 가방에서 손끝이 덮개를 뚫거나 손잡이를 감쌀 수 없으면 원래 장면을 유지한다.
      if (bottom < 0.2 || Math.min(...gaps) < -0.0015 || Math.max(...gaps.slice(1)) > 0.005) {
        throw new Error("이 크기에서는 가방 손잡이를 안전하게 쥘 수 없어요.");
      }
      break;
    }
    const palmGap = Math.min(gaps[0], Math.max(Math.min(...gaps) + 0.001, gaps[0] - 0.008));
    center.z -= MathUtils.clamp(palmGap - 0.0005, -0.005, 0.003) * 0.85;
    widths.forEach((width, i) => {
      // 엄지 관절이 살집 안쪽에 있으면 관절의 회전 반경은 가죽 표면보다 작아질 수 있다.
      const minimum = i === 0 ? -0.004 : 0.003;
      widths[i] = MathUtils.clamp(width - MathUtils.clamp(gaps[i + 1] - 0.0005, -0.005, 0.003) * 0.85, minimum, 0.024);
    });
  }
  position.addScaledVector(handle.clone().applyQuaternion(tilt), -scale);
  return { position, tilt, joints };
}
