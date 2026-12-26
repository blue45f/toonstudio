import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { coneGripShape, coneRadius, StageConeGrip } from "./studio-stage-cone-grip";
import type { StageGripKind as Kind } from "./studio-stage-grip-shapes";
import { handAxes, handDigits as digits, projectToHand as project, readStageGripRig, type StageGripRig as Rig } from "./studio-stage-grip-rig";
import { crossesStagePhoneFace, fitStagePhoneContact } from "./studio-stage-phone-contact";

type Side = "left" | "right";
type Axes = { forward: Vector3; across: Vector3; normal: Vector3 };
type PoseChange = StudioBg3dPoseLayer["joints"][number];
const front = new Vector3(0, 0, 1);
const up = new Vector3(0, 1, 0);

// 소품 원점에서 쥐는 지점까지의 높이와 손바닥에 닿는 두께는 원본 미터 단위다.
const bouquetRadius = 0.03;
const phoneGlass = 0.00378;
const grips = {
  phone: { height: 0.058, depth: 0.0065, reach: 1.02, bottom: 0, top: 0.155 },
  cup: { height: 0.078, depth: 0.0425, reach: 0.96, bottom: 0, top: 0.135 },
  bouquet: { height: 0.085, depth: bouquetRadius + 0.004, reach: 0.92, bottom: 0.035, top: 0.14 },
  cone: coneGripShape,
} as const;

/** 작약 포장지는 바닥에서 35~140mm 사이에 반경 28~32mm로 넓어진다. */
function handleRadius(height: number) {
  return MathUtils.clamp(bouquetRadius + (height - grips.bouquet.height) * 0.036, 0.028, 0.032);
}

function basis(forward: Vector3, normal: Vector3) {
  const x = forward.clone().normalize();
  const z = x.clone().cross(normal).normalize();
  if (z.lengthSq() < 0.99) throw new Error("손바닥 방향을 확인할 수 없어요.");
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x), z));
}

function aim(previous: Quaternion, from: Vector3, to: Vector3) {
  const current = from.clone().applyQuaternion(previous).normalize();
  return new Quaternion().setFromUnitVectors(current, to.clone().normalize()).multiply(previous);
}

function expand(v: Vector3, axes: Axes) {
  return axes.forward.clone().multiplyScalar(v.x).addScaledVector(axes.across, v.y).addScaledVector(axes.normal, v.z);
}

type Arm = Rig[Side];
type Joint = Arm["wrist"];

/** 현재 몸통의 회전은 유지한다. 손의 절대 방향을 뼈의 기준 회전에 더할 로컬 회전으로 변환한다. */
function setJoint(changes: PoseChange[], joint: Joint, delta: Quaternion) {
  const parent = joint.bone.parent;
  if (!parent) throw new Error("팔과 몸통이 연결되어 있지 않아요.");
  const local = parent.getWorldQuaternion(new Quaternion()).invert().multiply(delta).multiply(joint.rotation).normalize();
  joint.bone.quaternion.copy(local);
  changes.push({ jointKey: joint.key, rotationOffset: joint.local.clone().invert().multiply(local).normalize().toArray() });
}

function targetArm(changes: PoseChange[], arm: Arm, kind: Kind) {
  const { shoulder, elbow, wrist, sign } = arm;
  const phone = kind === "phone";
  // 꽃은 상대에게 살짝 내밀되 얼굴 앞을 가리지 않게 양손을 바깥쪽으로 벌린다.
  const axes = phone
    ? handAxes(new Vector3(-sign * 0.71, 0, 0.7), new Vector3(sign * 0.34, 0.88, 0.35), sign)
    : kind === "bouquet"
      ? handAxes(new Vector3(-sign * 0.12, -0.21, 1), new Vector3(sign * 0.17, 1, 0.23), sign)
      : handAxes(new Vector3(-sign * 0.13, 0, 1), up, sign);
  const upper = elbow.position.clone().sub(shoulder.position), lower = wrist.position.clone().sub(elbow.position);
  // 팔꿈치를 몸통 옆에 두고 전완은 앞쪽으로 뻗어 양손 소품이 가슴 중앙에서 포개지지 않게 한다.
  const upperGoal = new Vector3(sign * (kind === "bouquet" ? 0.44 : 0.34), -0.95, phone ? 0.32 : 0.23);
  const lowerGoal = phone ? new Vector3(-sign * 0.085, 0.54, 0.8)
    : kind === "bouquet" ? new Vector3(sign * 0.4, 0.22, 0.97)
      : new Vector3(sign * 0.07, kind === "cone" ? 0.52 : 0.3, 0.94);
  const shoulderTurn = basis(upperGoal, lowerGoal).multiply(basis(upper, front).invert());
  const hand = basis(axes.forward, axes.normal).multiply(basis(arm.axes.forward, arm.axes.normal).invert());
  const forearm = aim(shoulderTurn, lower, lowerGoal).slerp(aim(hand, lower, lowerGoal), 0.7);
  setJoint(changes, shoulder, shoulderTurn);
  setJoint(changes, elbow, forearm);
  setJoint(changes, wrist, hand);
  return { hand, axes };
}

/** 둥근 소품을 감쌀 때 엄지와 나머지 손가락은 반대 방향으로 굽힌다. */
function roundGripBend(start: Vector3, span: number, thumb: boolean, kind: Exclude<Kind, "phone">, scale: number, clearance: number) {
  const radius = kind === "bouquet" ? handleRadius(grips.bouquet.height + start.y / scale) * scale
    : kind === "cone" ? coneRadius(grips.cone.height + start.y / scale) * scale
      : MathUtils.clamp(0.0375 * scale + start.y * 0.09, 0.03 * scale, 0.043 * scale);
  const tangent = radius + clearance;
  const d = Math.hypot(start.x, start.z);
  const cos = (d * d + span * span - tangent * tangent - span * span * 0.25) / (2 * d * span);
  const angle = Math.atan2(-start.z, -start.x) + (thumb ? 1 : -1) * Math.acos(MathUtils.clamp(cos, -1, 1));
  return new Vector3(Math.cos(angle), 0, Math.sin(angle));
}

/** 네 손가락 끝은 휴대폰 뒷면에서 가장자리를 따라 감싸고 엄지는 화면에 둔다. */
function phoneBend(start: Vector3, span: number, thumb: boolean, scale: number, clearance: number) {
  const halfWidth = 0.036 * scale;
  const radius = 0.0036 * scale + clearance;
  if (!thumb) {
    const dx = halfWidth - start.x;
    if (start.z >= 0) return new Vector3(-0.65, 0, 1);
    if (dx < -0.004 && start.z > -0.009) return new Vector3(Math.max((dx + 0.004) / 0.012, -0.65), 0, 1);
    if (dx > 0.012) return new Vector3(dx + radius, 0, -radius - start.z);
    const slope = (dx + radius) / Math.max(0.006, -start.z);
    return new Vector3(MathUtils.clamp(slope, -0.65, 1), 0, 1);
  }
  // 엄지는 반대편 모서리를 돌아 화면 쪽으로 접힌다.
  const dx = -halfWidth - start.x;
  if (start.z >= radius || (start.z >= 0 && dx <= 0)) {
    const dz = MathUtils.clamp((radius * 0.7 - start.z) / span, -0.58, 0.9);
    return new Vector3(Math.sqrt(1 - dz * dz), 0, dz);
  }
  const distance = Math.max(0.0001, Math.hypot(dx, start.z));
  const angle = Math.atan2(-start.z, dx) + Math.asin(Math.min(1, radius / distance));
  return new Vector3(Math.cos(angle), 0, Math.sin(angle));
}

function grip(
  changes: PoseChange[], arm: Arm, hand: Quaternion, axes: Axes, center: Vector3, kind: Kind, scale: number,
  widths: readonly number[], cone?: StageConeGrip,
) {
  let indexTurn = 0;
  arm.fingers.forEach((chain, i) => {
    let parent = hand;
    const start = project(chain[0].position.clone().sub(arm.wrist.position), arm.axes).sub(center);
    for (let j = 0; j < 3; j++) {
      const source = chain[j + 1].position.clone().sub(chain[j].position);
      const width = cone ? widths[i] + (j === 1 ? 0 : 0.002) : j === 2 ? Math.min(widths[i], 0.013) : widths[i];
      const direction = kind === "phone"
        ? phoneBend(start, source.length(), i === 0, scale, widths[i])
        : roundGripBend(start, source.length(), i === 0, kind, scale, width);
      if (kind === "phone" && i === 1 && j === 1) {
        // phoneBend가 모서리를 향하던 검지를 뒷면으로 펴기 시작하는 지점의 각도 차이를 완화한다.
        const reach = 0.036 * scale - start.x;
        if (reach > 0.012 && reach < 0.014) {
          const extra = MathUtils.radToDeg(Math.atan2(direction.x, direction.z)) - 45;
          indexTurn = MathUtils.clamp(extra * 0.5, 0, 17) * (1 - MathUtils.smoothstep(reach, 0.012, 0.014));
        }
      }
      direction.normalize();
      if (cone) cone.aim(direction, i, j);
      else if (i > 0) direction.y = kind === "bouquet" ? 0.02 : (2 - i) * 0.04;
      else direction.y = j === 0 ? 0.18 : kind === "phone" ? -0.18 : -0.04;
      direction.normalize();
      const delta = aim(parent, source, expand(direction, axes));
      setJoint(changes, chain[j], delta);
      parent = delta;
      start.addScaledVector(direction, source.length());
    }
  });
  return indexTurn;
}

/** 기울인 꽃다발은 손잡이 축에서, 똑바로 든 컵과 콘은 수직축에서 손 표면까지의 거리를 잰다. */
function measureContact(
  rig: Rig, arm: Arm, axes: Axes, center: Vector3, scale: number, kind: Kind,
  surface?: number[], points?: Float64Array, cone?: StageConeGrip,
) {
  const wrist = arm.wrist.bone.getWorldPosition(new Vector3());
  const origin = wrist.add(expand(center, axes));
  const limits = new Array<number>(digits.length + 1).fill(Infinity);
  const shape = grips[kind];
  const v = new Vector3();
  let offset = 0;
  for (const { vertex, digit } of arm.vertices) {
    rig.skin.getVertexPosition(vertex, v).applyMatrix4(rig.skin.matrixWorld).sub(origin);
    if (points) {
      points[offset++] = v.dot(axes.forward) + center.x;
      points[offset++] = v.dot(axes.across) + center.y;
      points[offset++] = v.dot(axes.normal) + center.z;
    }
    const height = v.dot(axes.across) / scale + shape.height;
    if (cone && digit === 0) cone.sampleThumb(v, height, scale);
    if (height < shape.bottom || height > shape.top) continue;
    const gap = kind === "phone"
      ? Math.max(Math.abs(v.dot(axes.forward)) - 0.036 * scale, Math.abs(v.dot(axes.normal)) - 0.0036 * scale)
      : kind === "bouquet"
        ? Math.hypot(v.dot(axes.forward), v.dot(axes.normal)) - scale * handleRadius(height)
        : Math.hypot(v.x, v.z) - scale * (kind === "cone" ? coneRadius(height)
          : height < 0.04 ? 0.03 + 0.084 * height : 0.031 + 0.098 * height);
    limits[digit + 1] = Math.min(limits[digit + 1], gap);
    if (surface) {
      // 원본 단면에서 휴대폰 앞유리와 뒷면의 깊이가 다르고, 컵 뚜껑의 턱은 131mm부터 튀어나온다.
      const z = v.dot(axes.normal);
      const measured = kind === "phone"
        ? phoneSurface(v.dot(axes.forward), z, scale)
        : height < 0.131 ? gap
          : Math.hypot(v.x, v.z) - scale * (height < 0.1318 ? 0.0494 : 0.0481 - (height - 0.132) * 0.46);
      surface[digit + 1] = Math.min(surface[digit + 1], measured);
    }
  }
  return limits;
}

function phoneSurface(x: number, z: number, scale: number) {
  return Math.max(Math.abs(x) - 0.03618 * scale, z - phoneGlass * scale, -z - 0.00302 * scale);
}

const fingerGap = (gaps: number[]) => Math.max(...gaps.slice(1));
const keepsGrip = (prior: number[], next: number[]) => next.every((gap, i) =>
  gap >= Math.min(prior[i] - 0.0001, -0.00185) && gap <= Math.max(prior[i] + 0.00001, 0.0035));

/** 손바닥과 엄지·검지가 함께 움직이는 부분은 손목을 조금 돌려 기기 가장자리에서 빼낸다. */
function placeWrist(
  arm: Arm, axes: Axes, center: Vector3, scale: number, joints: PoseChange[],
  contact: { surface: number[]; base: number[]; points: Float64Array | undefined },
) {
  const { surface, base, points } = contact;
  if (!points || !surface.every(Number.isFinite) || Math.min(...surface) >= -0.002 || Math.min(...base) >= -0.0018) return joints;
  const v = new Vector3();
  // 한 번 변형한 피부를 손목 기준으로 돌려 비교한다. 기기의 위치와 화면 방향은 그대로다.
  for (let spread = 3; spread >= 1; spread--) for (const pitch of [0, -0.5]) {
    const axis = new Vector3(-2, pitch, spread);
    const radians = MathUtils.degToRad(axis.length());
    const turn = new Quaternion().setFromAxisAngle(axis.normalize(), radians);
    const measured = new Array<number>(surface.length).fill(Infinity);
    const gaps = new Array<number>(base.length).fill(Infinity);
    for (let i = 0; i < arm.vertices.length; i++) {
      v.fromArray(points, i * 3).applyQuaternion(turn).sub(center);
      const height = v.y / scale + grips.phone.height;
      if (height < 0 || height > grips.phone.top) continue;
      const index = arm.vertices[i].digit + 1;
      const gap = Math.max(Math.abs(v.x) - 0.036 * scale, Math.abs(v.z) - 0.0036 * scale);
      gaps[index] = Math.min(gaps[index], gap);
      measured[index] = Math.min(measured[index], phoneSurface(v.x, v.z, scale));
    }
    if (!keepsGrip(surface, measured) || !keepsGrip(base, gaps)
      || Math.min(...measured) < Math.min(...surface) + 0.00025 || Math.min(...gaps) < Math.min(...base) + 0.00025
      || fingerGap(measured) > fingerGap(surface) - 0.00015 || fingerGap(gaps) > fingerGap(base) + 0.00001) continue;
    const { wrist } = arm;
    const localAxis = expand(axis, axes).multiplyScalar(arm.sign)
      .applyQuaternion(wrist.bone.getWorldQuaternion(new Quaternion()).invert());
    const offset = wrist.local.clone().invert().multiply(wrist.bone.quaternion)
      .multiply(turn.setFromAxisAngle(localAxis, radians)).normalize();
    return joints.map<PoseChange>(change => change.jointKey === wrist.key ? { ...change, rotationOffset: offset.toArray() } : change);
  }
  return joints;
}

/** 가장 깊게 눌린 정점이 어느 쪽에 있는지 확인한다. 손목 쪽이 엄지 방향이다. */
function touchesPhoneSide(
  arm: Arm, points: Float64Array, surface: number[], center: Vector3, scale: number, digit: number, direction: 1 | -1, inset: number,
) {
  return arm.vertices.some((part, i) => {
    if (part.digit !== digit) return false;
    const height = (points[3 * i + 1] - center.y) / scale + grips.phone.height;
    if (height < 0 || height > grips.phone.top) return false;
    const x = points[3 * i] - center.x, z = points[3 * i + 2] - center.z;
    return direction * x > inset * scale && phoneSurface(x, z, scale) <= surface[digit + 1] + 1e-8;
  });
}

type PalmTurn = readonly [number, number, number];
type GripAdjustment = {
  readonly turns: ReadonlyArray<readonly [Joint, number | PalmTurn]>;
  readonly tilt: PalmTurn;
  readonly gap: number;
};

/** 검지 뿌리가 엄지 쪽에서 눌리면 두 마디에 걸친 피부를 위아래로 풀고 기기 모서리를 다시 받친다. */
function webAdjustments(arm: Arm, surface: number[], first: GripAdjustment | null) {
  const [thumb, index, middle, ring] = arm.fingers;
  // 손바닥 축으로 정한 회전이 중복되지 않도록 끝에 가까운 관절부터 움직인다.
  const bend = (
    tilt: PalmTurn, base: PalmTurn, curl: PalmTurn, fore: PalmTurn, ...support: GripAdjustment["turns"]
  ): GripAdjustment => ({
    turns: [...support, [thumb[1], curl], [thumb[0], base], [index[0], fore]],
    tilt, gap: 0.003,
  });
  // 새끼손가락은 떠 있고 약지에 여유가 있으면 중지 끝의 굽힘을 나누고 엄지 끝으로 화면을 받친다.
  const reach: GripAdjustment[] = [];
  if (surface[1] < -0.001 && surface[4] > -0.0005 && surface[5] > 0.0005) {
    const curl = surface[1] < -0.0015 && surface[3] > -0.0005 ? -5.5 : 0;
    reach.push(bend([-4, 1, 9], [-22, 4, -0.5], [-16.5, 20, 7.5], [2.5, -10.5, -2],
      [thumb[2], [0, 0, -21.5]], [middle[2], 18], [middle[1], 6], [middle[0], curl], [ring[0], -1]));
  }
  if (first) return [first, ...reach];
  // 약지와 새끼손가락 중 한쪽만 뜨면 약지로 옆면을 받치고 엄지 끝이 검지에 닿지 않게 한다.
  const ringRaised = surface[4] > 0 && surface[5] < 0;
  const thumbRelease: GripAdjustment["turns"] = ringRaised ? [[thumb[2], -2]] : [];
  const cradle = surface[1] < 0 && (ringRaised || surface[4] < 0 && surface[5] > 0)
    ? [bend([-6, -1.5, 6], [14.5, -0.5, 1], [8, -5, 4.5], [-3, -0.5, 2],
      ...thumbRelease, [middle[0], -1], [ring[0], ringRaised ? 1 : -0.5])]
    : [];
  // 엄지도 함께 눌리면 첫 마디를 세워 폭을 확보하고 검지를 옆면에 붙인다.
  if (surface[1] < -0.0015) {
    // 엄지가 눌린 깊이보다 새끼손가락 쪽 틈이 크면 엄지 끝을 화면으로 모으고 약지로 뒷면을 받친다.
    const across = surface[5] > -surface[1]
      ? [bend([-0.5, -4.5, 8.5], [-20, 13, 3], [-18.5, 16.5, 11], [1.5, -11.5, 6],
        [thumb[2], [3.5, -8.5, -26.5]], [ring[0], -1.5])]
      : [];
    return [
      ...across,
      bend([-4, -1, 7], [-19, -6, 19], [-11, 16, 10], [6, -9, 5]),
      bend([-2, -2, 2], [-14, 7, 21], [-4, 9, 13], [-1, -9, 0]),
      ...cradle, ...reach,
    ];
  }
  // 약지 끝이 모서리를 지나며 뜨거나 눌리면 손끝 각도를 맞추고 엄지를 화면 위에 놓는다.
  if (Math.abs(surface[4]) > 0.002) {
    const pinched = surface[1] < 0 && surface[4] < 0;
    return [bend([-4, -5, 7.5], [-24.5, 1, 13], [pinched ? -15.5 : -11.5, 22, -5], [-5, 0, -3],
      [thumb[2], [4, 0, -28]], [middle[2], 6], [middle[0], pinched ? -0.5 : 0], [ring[2], surface[4] < 0 ? 18 : -8])];
  }
  const hold = bend([-4, -1, 8], [-7, 5, 8], [-7, 4, 6], [-6, 0, 1]);
  const options = [
    hold,
    bend([-4.5, -2, 5], [18, 0, 9], [3, -2, 11], [4, 1, 2]),
    bend([-5, -5, 7], [-13, 4, 13], [-13, 4, 13], [-3, -2, -4]),
    bend([-4, 0, 8], [-18, 5, 7], [-14, 8, 14], [-2, -10, 4], [middle[2], 3], [middle[0], 6], [ring[0], -3]),
    // 검지 뿌리가 깊게 눌리면 엄지를 화면 안쪽으로 뻗고, 뒤에서 접힌 중지와 약지 끝을 편다.
    surface[2] < -0.0029
      ? bend([-4, -5, 7.5], [-23.5, 3.5, 12], [-5.5, 15, -2], [-4, 1, 1],
        [thumb[2], [2, 0, -28]], [middle[2], 5], [ring[2], 20], [ring[0], 1])
      : bend([-5, -1, 8.5], [-15, 4, 7], [-6.5, 8, -5], [-9.5, -3, -1.5]),
    ...cradle, ...reach,
  ];
  // 손끝에 0.25mm도 움직일 여유가 없으면 손가락을 더 꺾지 않고 기기만 살짝 기울인다.
  if (fingerGap(surface) < 0.00025) options.push({ ...hold, tilt: [-4, -1, 7.75] });
  return options;
}

/** 한쪽이 눌리고 다른 쪽이 뜨면 두 마디를 반대 방향으로 움직여 기기를 받친다. */
function phoneAdjustment(arm: Arm, surface: number[], spread: boolean): GripAdjustment | null {
  const [thumb, index, middle, ring] = arm.fingers;
  if (spread) return {
    turns: [[thumb[0], -7], [index[0], 3], [index[2], 4]], tilt: [0, -6, 0], gap: 0.0004,
  };
  const [, , fore, mid, fourth, little] = surface;
  if (fore < -0.002 && mid > 0.0015) return {
    turns: [[index[1], 7], [middle[1], -7]], tilt: [0, -2, 0], gap: 0.002,
  };
  if (mid < -0.002 && fore > 0.0015) return {
    turns: [[index[1], -7], [middle[1], 7]], tilt: [0, -4, 8], gap: 0.002,
  };
  // 검지·중지가 함께 눌리면서 바깥 두 손가락이 뜨면 중지 양옆의 검지를 펴고 약지를 감싼다.
  if (mid < -0.002 && fore < -0.001 && fourth > 0 && little > 0) return {
    turns: [[index[0], 4], [ring[0], -3]], tilt: [-1, -4, 2], gap: 0.00125,
  };
  return null;
}

function adjustPhoneGrip(axes: Axes, sign: number, pose: PoseChange[], turns: GripAdjustment["turns"]) {
  const rotations = new Map<string, PoseChange["rotationOffset"]>();
  for (const [joint, degrees] of turns) {
    const parent = joint.bone.parent;
    if (!parent) throw new Error("손가락 관절이 연결되어 있지 않아요.");
    const axis = typeof degrees === "number" ? axes.across.clone() : expand(new Vector3(...degrees), axes).normalize();
    const angle = typeof degrees === "number" ? degrees : Math.hypot(...degrees);
    axis.applyQuaternion(parent.getWorldQuaternion(new Quaternion()).invert());
    const delta = new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(sign * angle));
    joint.bone.quaternion.premultiply(delta).normalize();
    rotations.set(joint.key, joint.local.clone().invert().multiply(joint.bone.quaternion).normalize().toArray());
  }
  return pose.map<PoseChange>(change => {
    const rotationOffset = rotations.get(change.jointKey);
    return rotationOffset ? { ...change, rotationOffset } : change;
  });
}

/** 깊이 파고든 손가락의 첫 마디를 손바닥 평면에서 미세 조정한다. */
function refineContact(
  rig: Rig, arm: Arm, axes: Axes, center: Vector3, scale: number, kind: "cup" | "phone", joints: PoseChange[], screen: Quaternion,
  indexTurn: number,
) {
  const sample = () => {
    const surface = new Array<number>(digits.length + 1).fill(Infinity);
    const points = kind === "phone" ? new Float64Array(arm.vertices.length * 3) : undefined;
    const base = measureContact(rig, arm, axes, center, scale, kind, surface, points);
    return { surface, base, points };
  };
  const before = sample();
  const phone = kind === "phone";
  const fitPhone = (result: PoseChange[], contact: typeof before, canSpread: boolean) => {
    // 측면 정점이 얕아도 두께 기준을 넘으면 그 사이의 면이 몸체 안쪽을 지날 수 있다.
    const depth = Math.min(...contact.surface), nominal = Math.min(...contact.base);
    if (contact.points && depth < -0.00065 && nominal < -0.00085) {
      const request = { vertices: arm.vertices, sign: arm.sign, edges: arm.phoneEdges(), points: contact.points, center, scale };
      const pressed = depth < -0.002 && nominal < -0.0018 || nominal < -0.002 && depth < -0.0015;
      // 모서리에서 멀어진 손가락이 있으면 얕은 접촉만으로 기기를 옮기지 않는다.
      if (!pressed && (fingerGap(contact.base) > 0.006 && depth > -0.0015 || !crossesStagePhoneFace(request))) return null;
      let fit = fitStagePhoneContact({ ...request, surfaceOnly: !pressed });
      if (!fit && pressed) {
        const { points, surface, base } = contact;
        const onSide = (digit: number, direction: 1 | -1, inset = 0.018) =>
          touchesPhoneSide(arm, points, surface, center, scale, digit, direction, inset);
        const spread = canSpread && result === joints && onSide(0, -1) && onSide(1, 1);
        const move = phoneAdjustment(arm, surface, spread);
        const pinched = surface[2] < -0.002 && onSide(1, -1, 0);
        const options = pinched ? webAdjustments(arm, surface, move) : move ? [move] : [];
        // 검지 뿌리와 끝이 양쪽 모서리에 걸리면 가장 깊게 눌린 점이 바뀐다.
        // 엄지 뿌리만 닿고 끝마디 전체가 화면에서 3cm 넘게 뜰 때 새끼손가락으로 아래쪽 모서리를 받친다.
        if (surface[1] < 0 && Math.min(surface[2], base[2]) < -0.002 && surface[3] > 0 && surface[4] < 0 && surface[5] > 0
          && arm.thumbPad.length > 0 && arm.thumbPad.every(i => points[3 * i + 2] - center.z > phoneGlass * scale + 0.03)) {
          const [thumb, index, middle, ring, pinky] = arm.fingers;
          options.unshift({
            turns: [[thumb[2], [5.5, 0, -26]], [thumb[1], [-12.5, 24, 3]], [thumb[0], [-24.5, -3, 13]],
              [index[0], [2, 1, -2]], [middle[2], 5], [middle[0], 2.5], [ring[0], 1], [pinky[0], 2.5]],
            tilt: [-4, -5, 7.5], gap: 0.003,
          });
        }
        // 검지까지 눌리면 둘째 마디를 펴고, 검지가 뜨면 중지를 더 펴서 아래쪽 모서리를 받친다.
        const crowded = surface[1] < -0.0025 && surface[2] < -0.0015 && surface[3] < -0.001 && surface[5] > 0.001;
        if (crowded || surface[1] < -0.003 && surface[3] < -0.003 && surface[2] > 0.001) {
          const [thumb, index, middle, ring, pinky] = arm.fingers;
          const unfold: GripAdjustment["turns"] = crowded ? [[index[1], 25]] : [];
          options.push({
            turns: [[thumb[2], [4, -31, 5]], [thumb[1], [-3, 26, -9]], [thumb[0], [-24, -10, 9]],
              ...unfold, [index[0], [0, -5, 6]], [middle[0], crowded ? 7 : 12],
              [ring[0], -1], [pinky[0], -2.5]],
            tilt: [-2, -4, 8], gap: 0.003,
          });
        }
        for (const { turns, tilt, gap } of options) {
          rig.controller.applyFromRestPose({ enabled: true, weight: 1, joints: result });
          const trial = adjustPhoneGrip(axes, arm.sign, result, turns);
          rig.copy.updateMatrixWorld(true);
          const adjusted = sample();
          if (!adjusted.points) continue;
          fit = fitStagePhoneContact({ ...request, points: adjusted.points, regrip: { surface, base, tilt, gap } });
          if (fit) { result = trial; break; }
        }
        if (!fit && options.length) rig.controller.applyFromRestPose({ enabled: true, weight: 1, joints: result });
      }
      if (fit) {
        center.add(fit.shift);
        screen.copy(fit.rotation);
        return result;
      }
    }
    return null;
  };
  // 기기는 그대로 두고 옆면에 깊이 닿은 손가락만 둘째 마디와 끝마디를 나누어 편다.
  const easeRim = (pose: PoseChange[], contact: typeof before) => {
    const { points, surface } = contact;
    if (!points || Math.min(...surface.slice(2)) >= -0.002) return pose;
    const pressed = arm.fingers.flatMap(([, joint, tip], i) =>
      i > 0 && surface[i + 1] < -0.002 && touchesPhoneSide(arm, points, surface, center, scale, i, 1, 0.018)
        ? [{ joint, tip, digit: i + 1 }]
        : []);
    if (!pressed.length) return pose;
    rig.controller.applyFromRestPose({ enabled: true, weight: 1, joints: pose });
    const wrist = arm.wrist.bone.getWorldPosition(new Vector3());
    const turns: [Joint, number][] = [];
    for (const { joint, tip, digit } of pressed) {
      // 회전축에서 기기까지의 거리로 필요한 각도를 추정하고, 눌리는 깊이가 0.5mm 정도 남도록 한다.
      const depth = center.z - joint.bone.getWorldPosition(new Vector3()).sub(wrist).dot(axes.normal);
      if (depth <= 0.01) return pose;
      const degrees = MathUtils.radToDeg(Math.min(0.12, (-surface[digit] - 0.0005) / depth));
      turns.push([tip, degrees * 0.5], [joint, degrees * 0.85]);
    }
    const trial = adjustPhoneGrip(axes, arm.sign, pose, turns);
    rig.copy.updateMatrixWorld(true);
    const after = new Array<number>(surface.length).fill(Infinity);
    const base = measureContact(rig, arm, axes, center, scale, kind, after);
    return keepsGrip(surface, after) && keepsGrip(contact.base, base)
      && pressed.every(({ digit }) => after[digit] > -0.0019) ? trial : pose;
  };
  // 엄지와 검지 사이가 옆면에 파고들면 기기를 옮기지 않고 손가락을 조정한다.
  const easeWeb = (pose: PoseChange[], contact: typeof before) => {
    const result = easeRim(pose, contact);
    const { points, surface } = contact;
    if (!points || !arm.thumbPad.length) return result;
    let tip = 3 * arm.thumbPad[0];
    for (const i of arm.thumbPad) if (points[3 * i + 2] < points[tip + 2]) tip = 3 * i;
    const glass = center.z + phoneGlass * scale;
    const pad = points[tip + 2] - glass;
    // 검지 뿌리가 닿고 다른 손가락도 안정적일 때만, 기존 접점을 바꾸지 않는 범위로 끝을 감싼다.
    if (indexTurn > 0 && result === pose && surface[2] < 0 && fingerGap(surface) < 0.004
      && Math.min(...surface, ...contact.base) > -0.002) {
      const [, bend, indexTip] = arm.fingers[1];
      const turn = indexTurn * MathUtils.smoothstep(-surface[2], 0, 0.0005);
      rig.controller.applyFromRestPose({ enabled: true, weight: 1, joints: pose });
      const turns: [Joint, number][] = [[indexTip, turn / 3], [bend, -turn]];
      // 엄지 끝이 옆면을 넘어 들릴 때 두 손가락 뿌리가 함께 받치는 만큼만 다시 내린다.
      const support = MathUtils.smoothstep(-Math.max(surface[1], surface[2]), 0, 0.00038);
      const thumbTurn = 17 * support * MathUtils.smoothstep(pad, 0.008, 0.011);
      if (thumbTurn > 0) turns.push([arm.fingers[0][2], thumbTurn]);
      const trial = adjustPhoneGrip(axes, arm.sign, pose, turns);
      rig.copy.updateMatrixWorld(true);
      const after = new Array<number>(surface.length).fill(Infinity);
      const base = measureContact(rig, arm, axes, center, scale, kind, after);
      return surface.every((gap, i) => Math.abs(gap - after[i]) < 1e-8
        && Math.abs(contact.base[i] - base[i]) < 1e-8) ? trial : pose;
    }
    // 검지 뿌리만 눌렸을 때는 끝이 1cm 이상 뜬 엄지를 함께 내릴 여유가 있다.
    const indexPressed = result === pose && surface[2] < -0.0024 && surface[1] > -0.002 && surface[1] < 0;
    const pinched = indexPressed && surface[1] > -0.0015
      && touchesPhoneSide(arm, points, surface, center, scale, 1, -1, 0.018);
    const wrapped = indexPressed && !pinched
      && touchesPhoneSide(arm, points, surface, center, scale, 1, 1, 0.018);
    if (!pinched && !wrapped && (surface[1] >= -0.002 || surface[1] >= contact.base[1]
      || !touchesPhoneSide(arm, points, surface, center, scale, 0, -1, 0.018))) return result;
    if (pinched ? pad < 0.01 : pad <= 0.0015 || pad >= 0.0145) return result;
    rig.controller.applyFromRestPose({ enabled: true, weight: 1, joints: result });
    const [root, joint, hinge, end] = arm.fingers[0];
    const pivot = joint.bone.getWorldPosition(new Vector3());
    const angle = (v: Vector3) => Math.atan2(v.dot(axes.forward), v.dot(axes.normal));
    const knuckle = hinge.bone.getWorldPosition(new Vector3());
    const distal = angle(end.bone.getWorldPosition(new Vector3()).sub(knuckle));
    const middle = angle(knuckle.sub(pivot));
    const curl = middle - angle(pivot.clone().sub(root.bone.getWorldPosition(new Vector3())));
    const relieve = (turns: GripAdjustment["turns"]) => {
      const trial = adjustPhoneGrip(axes, arm.sign, result, turns);
      rig.copy.updateMatrixWorld(true);
      const after = new Array<number>(surface.length).fill(Infinity);
      const baseAfter = measureContact(rig, arm, axes, center, scale, kind, after);
      // 검지만 조정할 때 이미 눌린 다른 세 손가락은 압력이 그대로이거나 줄었을 때만 허용한다.
      const clear = (next: number[], prior: number[], limit: number) => next.every((gap, i) =>
        gap > -limit || wrapped && i > 2 && gap >= prior[i]);
      if (pinched || wrapped) {
        if (after[2] <= surface[2] + 0.0005 || !clear(baseAfter, contact.base, 0.00195)) return result;
      } else if (after[1] <= surface[1] + 0.00025) return result;
      return keepsGrip(surface, after) && keepsGrip(contact.base, baseAfter)
        && clear(after, surface, 0.002) ? trial : result;
    };
    if (wrapped) {
      // 휴대폰을 깊이 감쌌을 때는 끝마디를 더 접지 않고 검지의 첫 두 마디만 바깥쪽으로 기울인다.
      if (curl < MathUtils.degToRad(70) || curl > MathUtils.degToRad(105) || pad >= 0.01) return result;
      const [indexRoot, indexBend] = arm.fingers[1];
      // 엄지가 직각에 가까워질수록 검지를 받치는 방향도 연속해서 바꾼다.
      const turn = MathUtils.smoothstep(MathUtils.radToDeg(curl), 85, 90);
      return relieve([
        [indexBend, [4, 9.5 - 2.5 * turn, 4 * turn - 4]],
        [indexRoot, [-6, 4 * turn - 2.5, 2 - 4 * turn]],
      ]);
    }
    if (pinched) {
      // 엄지가 거의 곧게 펴졌을 때만 검지와의 사이를 넓히고, 두 손끝은 반대로 돌려 이동 폭을 줄인다.
      if (curl < MathUtils.degToRad(-2) || curl > MathUtils.degToRad(20)) return result;
      const [indexRoot, indexBend, indexTip] = arm.fingers[1];
      return relieve([
        [hinge, -4.5], [joint, [8.5, 0, -6]], [root, [1, 3, 5]],
        [indexTip, -1], [indexBend, [3.5, 9, 0]], [indexRoot, [-8, -6, -5.5]],
      ]);
    }
    const room = MathUtils.degToRad(70) - curl;
    if (curl < MathUtils.degToRad(45) || room <= 0) return result;
    // 엄지와 검지가 양쪽 모서리에 걸리면 첫 마디와 끝마디가 가운데 마디의 회전을 절반씩 상쇄한다.
    if (result === pose && room >= MathUtils.degToRad(8) && surface[2] < -0.002
      && touchesPhoneSide(arm, points, surface, center, scale, 1, 1, 0.018)) {
      const [indexRoot, indexBend, indexTip] = arm.fingers[1];
      return relieve([[hinge, -4], [joint, 8], [root, -4], [indexTip, -1], [indexBend, 2], [indexRoot, -1]]);
    }
    const base = pivot.sub(arm.wrist.bone.getWorldPosition(new Vector3()));
    const x = points[tip] - base.dot(axes.forward);
    if (x <= 0.015) return result;
    const target = Math.atan2(pad - 0.0015, x);
    if (target > MathUtils.degToRad(12)) return result;
    const degrees = MathUtils.radToDeg(Math.min(room, target));
    // 끝마디가 42도보다 깊이 굽었으면 덜어 내어 엄지 끝이 화면 쪽으로 튀지 않게 한다.
    const release = MathUtils.clamp(MathUtils.radToDeg(distal - middle) - 42, 0, Math.min(6, degrees));
    return relieve([[hinge, -release], [joint, degrees]]);
  };
  const finish = (pose: PoseChange[], measured: typeof before, canSpread = false) => {
    if (!phone) return pose;
    const wristPose = arm.canTiltWrist ? placeWrist(arm, axes, center, scale, pose, measured) : pose;
    if (wristPose === pose) return fitPhone(pose, measured, canSpread) ?? easeWeb(pose, measured);
    // 손목을 실제로 돌리면 일부 정점은 팔뚝의 영향도 받으므로 최종 자세에서 다시 잰다.
    rig.controller.applyFromRestPose({ enabled: true, weight: 1, joints: wristPose });
    rig.copy.updateMatrixWorld(true);
    const turned = sample();
    const fitted = fitPhone(wristPose, turned, canSpread);
    if (fitted) return fitted;
    // 손목을 돌려도 검지가 눌리고 다섯 손가락이 모두 파고들면 원래 손목 각도에서도 확인한다.
    if (turned.surface[2] < -0.0018 && fingerGap(turned.surface) <= 0) {
      const fixed = fitPhone(pose, measured, canSpread);
      if (fixed) return fixed;
    }
    return easeWeb(wristPose, turned);
  };
  // 이미 한 손가락이 모서리에서 6mm 넘게 떨어진 자세는 다른 마디를 더 펼칠 여유가 없다.
  if (Math.min(...before.surface) >= -0.002 || phone && Math.min(...before.base) >= -0.0018) return finish(joints, before);
  if (fingerGap(before.surface) > 0.006) return finish(joints, before);
  const turns = arm.fingers.flatMap(([joint], i) => {
    const gap = before.surface[i + 1];
    if (gap >= -0.00155 || phone && before.base[i + 1] >= -0.0016) return [];
    // 휴대폰 모서리는 첫 마디 근처에서, 뚜껑은 손가락 끝에서 닿는다. 회전은 약 7.5도로 제한한다.
    const angle = Math.min(0.132, phone ? (0.0005 - gap) / 0.03 : -gap / 0.08);
    return [{ joint, start: joint.bone.quaternion.clone(), turn: angle * (i === 0 ? -1 : 1) * arm.sign }];
  });
  if (!turns.length) return finish(joints, before);
  const axis = axes.across.clone().applyQuaternion(arm.wrist.bone.getWorldQuaternion(new Quaternion()).invert());
  // 모서리를 이미 넘어선 마디는 반대 방향으로 조금 접어야 한다. 매번 원래 각도에서 시도한다.
  for (const fraction of [1, 0.5, -0.45]) {
    for (const { joint, start, turn } of turns) {
      joint.bone.quaternion.setFromAxisAngle(axis, turn * fraction).multiply(start).normalize();
    }
    rig.copy.updateMatrixWorld(true);
    const after = sample();
    if (!keepsGrip(before.surface, after.surface) || !keepsGrip(before.base, after.base)
      || Math.min(...after.surface) <= Math.min(...before.surface) + 0.00035
      || fingerGap(after.surface) > Math.max(0.003, fingerGap(before.surface))
      || phone && Math.min(...after.base) <= Math.min(...before.base) + 0.00025) continue;
    const adjusted = joints.map<PoseChange>(change => {
      const joint = turns.find(item => item.joint.key === change.jointKey)?.joint;
      return joint ? {
        jointKey: joint.key, rotationOffset: joint.local.clone().invert().multiply(joint.bone.quaternion).normalize().toArray(),
      } : change;
    });
    return finish(adjusted, after);
  }
  for (const { joint, start } of turns) joint.bone.quaternion.copy(start);
  // 손바닥과 나머지 세 손가락이 안정적으로 닿고 엄지·검지만 눌렸을 때 한 번 더 맞춰 본다.
  const canSpread = phone && turns.length === 2 && turns[0].joint === arm.fingers[0][0] && turns[1].joint === arm.fingers[1][0]
    && before.surface.every((gap, i) => i === 1 || i === 2 || Math.abs(gap) <= 0.00155);
  return finish(joints, before, canSpread);
}

/** 다른 손으로 옮길 때 빈 팔만 되돌린다. 외부 원고도 이 손의 관절 밖을 수정할 수 없다. */
export function releaseStageArm(root: Object3D, actor: BgCustomModelInstance, grip: NonNullable<BgCustomModelInstance["handGrip"]>) {
  try {
    const keys = readStageGripRig(root)?.[grip.side]?.keys;
    if (!keys || !grip.before.every(j => keys.has(j.jointKey))) return null;
    const kept = actor.pose?.joints.filter(j => !keys.has(j.jointKey)) ?? [];
    const joints = [...kept, ...grip.before];
    if (!joints.length) return { ...actor, pose: undefined };
    const pose = normalizeStudioBg3dPoseLayer({
      enabled: actor.pose?.enabled ?? true, weight: actor.pose?.weight ?? 1, joints,
    });
    return pose?.joints.length === joints.length ? { ...actor, pose } : null;
  } catch {
    return null;
  }
}

/** 엄지 끝마디만 접혀 화면 위로 들렸을 때 두 관절에 굽힘을 나눈다. */
function lowerRaisedThumb(
  rig: Rig, arm: Arm, axes: Axes, center: Vector3, scale: number, screen: Quaternion, pose: PoseChange[],
) {
  const [root, knuckle, joint, end] = arm.fingers[0];
  const glass = phoneGlass * scale;
  // 끝마디가 손바닥을 감싸거나 둘째 마디가 짧아 화면 앞으로 돌릴 여유가 없으면 원래 쥔 모양을 지킨다.
  const length = joint.position.distanceTo(end.position);
  if (!arm.thumbPad.length || length <= arm.palmAnchor.z + glass
    || knuckle.position.distanceTo(joint.position) <= length + glass) return pose;
  // 손목 후보를 평가한 뒤 선택된 자세를 다시 적용해 실제 손끝 피부까지 잰다.
  rig.controller.applyFromRestPose({ enabled: true, weight: 1, joints: pose });
  rig.copy.updateMatrixWorld(true);
  const origin = arm.wrist.bone.getWorldPosition(new Vector3()).add(expand(center, axes));
  const position = (part: Joint) => part.bone.getWorldPosition(new Vector3()).sub(origin);
  const screenAxis = (axis: Vector3) => {
    axis.applyQuaternion(screen);
    axis.x *= arm.sign;
    return expand(axis, axes);
  };
  const normal = screenAxis(front.clone()), hinge = position(joint);
  const web = position(root);
  // 뿌리가 기기 뒤에서 손바닥 두께의 절반만큼 떨어져야 검지와 연결된 피부가 눌리지 않는다.
  if (web.dot(normal) > -0.00302 * scale - arm.palmAnchor.z * 0.5 || hinge.dot(normal) <= glass + 0.03) return pose;
  const across = screenAxis(up.clone());
  const forward = across.clone().cross(normal).multiplyScalar(arm.sign);
  const base = position(knuckle), depth = base.dot(normal);
  if (base.dot(forward) > -0.036 * scale || depth < glass) return pose;

  // 화면에 수직으로 접히는 엄지에서만 실제 굽힘 축을 따라 끝마디를 편다.
  const middle = hinge.clone().sub(base), distal = position(end).sub(hinge);
  const axis = middle.clone().cross(distal).normalize();
  if (axis.dot(across) * arm.sign < 0.8) return pose;
  const angle = (v: Vector3) => Math.atan2(v.dot(forward), v.dot(normal));
  const spread = angle(middle) - angle(base.clone().sub(web));
  const fold = middle.angleTo(distal);
  const room = Math.min(fold - MathUtils.degToRad(75), MathUtils.degToRad(18) - spread);
  const available = Math.min(MathUtils.degToRad(45), room * 6);
  if (available <= 0) return pose;

  const point = new Vector3(), tip = new Vector3();
  let nearest = Infinity;
  for (const i of arm.thumbPad) {
    rig.skin.getVertexPosition(arm.vertices[i].vertex, point).applyMatrix4(rig.skin.matrixWorld).sub(origin);
    const distance = point.dot(normal);
    if (distance < nearest) {
      nearest = distance;
      tip.copy(point);
    }
  }
  const ease = MathUtils.smoothstep(nearest - glass, 0.0145, 0.0165);
  if (ease === 0) return pose;
  // 끝마디를 편 뒤 손끝 피부가 그리는 원과 유리 앞 1.6mm 평면이 만나는 각도를 구한다.
  const open = Math.min(available * 0.75, fold - MathUtils.degToRad(57));
  const reach = tip.sub(hinge).applyAxisAngle(axis, -open).add(middle);
  const x = reach.dot(forward), z = reach.dot(normal);
  const target = Math.atan2(z, x) - Math.asin(MathUtils.clamp((glass + 0.0016 - depth) / Math.hypot(x, z), -1, 1));
  if (!(target > 0)) return pose;
  const plane = { forward, across, normal };
  const release = project(axis, plane).multiplyScalar(-arm.sign * MathUtils.radToDeg(open) * ease).toArray();
  return adjustPhoneGrip(plane, arm.sign, pose, [
    [joint, release], [knuckle, MathUtils.radToDeg(Math.min(target, available)) * ease],
  ]);
}

/** 피벗이 바닥인 카탈로그 소품을 선택한 손에 맞춘다. 캐시와 원고의 원본은 변경하지 않는다. */
export function planStageHandPropPose(
  root: Object3D, actor: BgCustomModelInstance, prop: BgCustomModelInstance, kind: Kind, side: Side, propNormalization = 1,
): readonly [BgCustomModelInstance, BgCustomModelInstance] | null {
  try {
    const rig = readStageGripRig(root);
    if (!rig) return null;
    const arm = rig[side];
    const actorScale = actor.scale[0] * root.scale.x;
    const propScale = prop.scale[0] * propNormalization;
    const scale = propScale / actorScale;
    if (!(scale >= 0.72 && scale <= 1.35)) return null;
    const kept = actor.pose?.joints.filter(joint => !arm.keys.has(joint.jointKey)) ?? [];
    const changes: PoseChange[] = [];
    rig.controller.applyFromRestPose({ enabled: true, weight: 1, joints: kept });
    const { hand, axes } = targetArm(changes, arm, kind);
    const phone = kind === "phone";
    const shape = grips[kind];
    const center = arm.palmAnchor.clone();
    center.x *= shape.reach;
    center.z += scale * shape.depth;
    const cone = kind === "cone" ? new StageConeGrip(arm, scale, center) : undefined;
    const widths = [cone ? 0.011 : 0.015, 0.01, 0.009, 0.009, kind === "bouquet" ? 0.006 : 0.008];
    const fingers: PoseChange[] = [];
    let indexTurn = 0;
    const pose = { enabled: true, weight: 1, joints: [...kept, ...changes] };
    // 실제로 변형된 손과 소품 표면의 간격으로 손가락마다 감싸는 반경을 보정한다.
    const passes = cone ? 6 : 4;
    for (let pass = 0; pass < passes; pass++) {
      fingers.length = 0;
      indexTurn = grip(fingers, arm, hand, axes, center, kind, scale, widths, cone);
      pose.joints = [...kept, ...changes, ...fingers];
      rig.controller.applyFromRestPose(pose);
      rig.copy.updateMatrixWorld(true);
      if (pass === passes - 1) break;
      const gaps = measureContact(rig, arm, axes, center, scale, kind, undefined, undefined, cone);
      if (!cone && gaps.every(d => d > -0.0015 && d < 0.004)) break;
      // 컵이 엄지와 검지의 뿌리에 파고들 때는 손바닥에서 최대 8mm까지 떨어질 수 있다.
      const palmGap = cone ? cone.adjust(gaps, scale, center) : phone ? gaps[0]
        : Math.min(gaps[0], Math.max(Math.min(...gaps) + 0.0012, gaps[0] - 0.008));
      if (palmGap === null) break;
      center.z -= MathUtils.clamp(palmGap, -0.006, 0.003) * 0.8;
      widths.forEach((width, i) => {
        widths[i] = MathUtils.clamp(width - MathUtils.clamp(gaps[i + 1], -0.005, 0.003) * 0.8, cone && i === 0 ? 0.003 : 0.005, 0.022);
      });
    }
    const phoneTurn = new Quaternion();
    if (kind === "cup" || kind === "phone") pose.joints = refineContact(rig, arm, axes, center, scale, kind, pose.joints, phoneTurn, indexTurn);
    if (phone) pose.joints = lowerRaisedThumb(rig, arm, axes, center, scale, phoneTurn, pose.joints);
    const wrist = arm.wrist.bone.getWorldPosition(new Vector3());
    const yaw = new Quaternion().setFromAxisAngle(up, actor.rotation[1]);
    const tilt = yaw.clone();
    if (phone) {
      const screen = new Matrix4().makeBasis(axes.forward.clone().multiplyScalar(arm.sign), axes.across, axes.normal);
      tilt.multiply(new Quaternion().setFromRotationMatrix(screen)).multiply(phoneTurn);
    } else if (kind === "bouquet") {
      tilt.multiply(new Quaternion().setFromUnitVectors(up, axes.across));
    }
    const angles = new Euler().setFromQuaternion(tilt);
    const position = wrist.add(expand(center, axes)).multiplyScalar(actorScale).applyQuaternion(yaw)
      .add(new Vector3(...actor.position)).addScaledVector(up.clone().applyQuaternion(tilt), -propScale * shape.height);
    const before = actor.pose?.joints.filter(j => arm.keys.has(j.jointKey)) ?? [];
    const next = {
      ...prop, position: position.toArray(), rotation: [angles.x, angles.y, angles.z], handGrip: { side, before },
    } satisfies BgCustomModelInstance;
    // 같은 회전이라도 쿼터니언 부호가 다르면 저장 시 손실로 판정되어 인물이 빠질 수 있다.
    const canonical = normalizeStudioBg3dPoseLayer(pose);
    if (!canonical || canonical.joints.length !== pose.joints.length
      || ![...next.position, ...next.rotation].every(Number.isFinite)) return null;
    return [{ ...actor, pose: canonical }, next];
  } catch {
    // 가져오기 중 스킨이나 실제 관절을 확인하지 못한 경우에는 양쪽 모두 그대로 둔다.
    return null;
  }
}
