import { Euler, MathUtils, Matrix4, Quaternion, SkinnedMesh, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";

type Kind = "phone" | "cup";
type Side = "left" | "right";
type Axes = { forward: Vector3; across: Vector3; normal: Vector3 };
type PoseChange = StudioBg3dPoseLayer["joints"][number];
const digits = ["Thumb", "Index", "Middle", "Ring", "Pinky"] as const;
const front = new Vector3(0, 0, 1);
const up = new Vector3(0, 1, 0);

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

function handAxes(forward: Vector3, across: Vector3, sign: number) {
  forward.normalize();
  const normal = forward.clone().cross(across).normalize().multiplyScalar(sign);
  return { forward, across: normal.clone().cross(forward).multiplyScalar(sign), normal };
}

function project(v: Vector3, axes: Axes) {
  return new Vector3(v.dot(axes.forward), v.dot(axes.across), v.dot(axes.normal));
}

function expand(v: Vector3, axes: Axes) {
  return axes.forward.clone().multiplyScalar(v.x).addScaledVector(axes.across, v.y).addScaledVector(axes.normal, v.z);
}

function readCharacter(root: Object3D) {
  const copy = clone(root);
  copy.scale.setScalar(1);
  const meshes: SkinnedMesh[] = [];
  copy.traverseVisible(node => { if (node instanceof SkinnedMesh) meshes.push(node); });
  const [skin] = meshes;
  if (!skin || meshes.length !== 1) return null;
  const controller = createStudioBg3dThreePoseController(copy);
  const { bones } = skin.skeleton;
  const named = new Map(controller.joints.map(joint => [joint.name.replace(/^mixamorig:?/u, ""), joint]));
  if (bones.length !== named.size || !(named.has("TS_HeadCrown") || named.has("TS_PortraitCrown"))) return null;
  const joint = (name: string, parent?: string) => {
    const entry = named.get(name);
    if (!entry || parent && named.get(parent)?.canonicalKey !== entry.parentKey) throw new Error("손가락 연결을 확인해 주세요.");
    const bone = bones[entry.jointIndex];
    if (!bone || bone.name !== entry.name) throw new Error("관절을 확인해 주세요.");
    return {
      key: entry.canonicalKey, bone, local: bone.quaternion.clone(),
      position: bone.getWorldPosition(new Vector3()), rotation: bone.getWorldQuaternion(new Quaternion()),
    };
  };
  const indices = skin.geometry.getAttribute("skinIndex"), weights = skin.geometry.getAttribute("skinWeight");
  function arm(side: Side) {
    const prefix = side === "left" ? "Left" : "Right", sign = side === "left" ? 1 : -1;
    const shoulder = joint(prefix + "Arm", prefix + "Shoulder");
    const elbow = joint(prefix + "ForeArm", prefix + "Arm");
    const hand = prefix + "Hand", wrist = joint(hand, prefix + "ForeArm");
    const fingers = digits.map(digit => [1, 2, 3, 4].map(i =>
      joint(hand + digit + i, i === 1 ? hand : hand + digit + (i - 1))));
    const origin = wrist.position;
    const axes = handAxes(fingers[2][0].position.clone().sub(origin),
      fingers[1][0].position.clone().sub(fingers[4][0].position), sign);
    const length = origin.distanceTo(fingers[2][0].position);
    const keys = new Set([shoulder, elbow, wrist, ...fingers.flat()].map(j => j.key));
    const palm: number[] = [];
    const vertices: Array<{ vertex: number; digit: number }> = [];
    const v = new Vector3();
    const parts = bones.map(bone => bone.name.includes(hand) ? digits.findIndex(digit => bone.name.includes(hand + digit)) : -2);
    const handIndex = bones.indexOf(wrist.bone);
    for (let i = 0; i < indices.count; i++) {
      let weight = 0, base = 0, strongest = 0, digit = -1;
      for (let j = 0; j < 4; j++) {
        const index = indices.getComponent(i, j);
        const value = weights.getComponent(i, j);
        if (parts[index] === -2) continue;
        weight += value;
        if (value > strongest) { strongest = value; digit = parts[index]; }
        if (index === handIndex) base += value;
      }
      if (weight < 0.5) continue;
      vertices.push({ vertex: i, digit });
      if (base < 0.6) continue;
      skin.getVertexPosition(i, v).applyMatrix4(skin.matrixWorld).sub(origin);
      const p = project(v, axes);
      if (p.x > length * 0.45 && p.x < length * 0.95 && Math.abs(p.y) < 0.026) palm.push(p.z);
    }
    if (palm.length < 5) throw new Error("손바닥 두께를 확인할 수 없어요.");
    palm.sort((a, b) => a - b);
    const pad = MathUtils.clamp(palm[Math.floor(palm.length * 0.94)], 0.014, 0.029);
    return { shoulder, elbow, wrist, fingers, length, sign, keys, vertices, axes, pad };
  }
  return { left: arm("left"), right: arm("right"), copy, skin, controller };
}

type Rig = NonNullable<ReturnType<typeof readCharacter>>;
type Arm = Rig[Side];
type Joint = Arm["wrist"];
const rigs = new WeakMap<Object3D, Rig | null>();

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
  const axes = phone
    ? handAxes(new Vector3(-sign * 0.71, 0, 0.7), new Vector3(sign * 0.34, 0.88, 0.35), sign)
    : handAxes(new Vector3(-sign * 0.13, 0, 1), up, sign);
  const upper = elbow.position.clone().sub(shoulder.position), lower = wrist.position.clone().sub(elbow.position);
  // 팔꿈치를 몸통 옆에 두고 전완은 앞쪽으로 뻗어 양손 소품이 가슴 중앙에서 포개지지 않게 한다.
  const upperGoal = new Vector3(sign * 0.34, -0.95, phone ? 0.32 : 0.23);
  const lowerGoal = phone ? new Vector3(-sign * 0.085, 0.54, 0.8) : new Vector3(sign * 0.07, 0.3, 0.94);
  const shoulderTurn = basis(upperGoal, lowerGoal).multiply(basis(upper, front).invert());
  const hand = basis(axes.forward, axes.normal).multiply(basis(arm.axes.forward, arm.axes.normal).invert());
  const forearm = aim(shoulderTurn, lower, lowerGoal).slerp(aim(hand, lower, lowerGoal), 0.7);
  setJoint(changes, shoulder, shoulderTurn);
  setJoint(changes, elbow, forearm);
  setJoint(changes, wrist, hand);
  return { hand, axes };
}

/** 손바닥의 길이·두께와 각 마디 길이에 맞춰 컵 둘레를 감싼다. 엄지와 나머지 손가락의 진행 방향은 반대다. */
function cupBend(start: Vector3, span: number, thumb: boolean, scale: number, clearance: number) {
  const radius = MathUtils.clamp(0.0375 * scale + start.y * 0.09, 0.03 * scale, 0.043 * scale);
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

function grip(changes: PoseChange[], arm: Arm, hand: Quaternion, axes: Axes, center: Vector3, kind: Kind, scale: number, widths: readonly number[]) {
  arm.fingers.forEach((chain, i) => {
    let parent = hand;
    const start = project(chain[0].position.clone().sub(arm.wrist.position), arm.axes).sub(center);
    for (let j = 0; j < 3; j++) {
      const source = chain[j + 1].position.clone().sub(chain[j].position);
      // 손끝이 첫마디만큼 굵지는 않아 컵 둘레를 따라 더 가깝게 붙일 수 있다.
      const direction = kind === "cup"
        ? cupBend(start, source.length(), i === 0, scale, j === 2 ? Math.min(widths[i], 0.013) : widths[i])
        : phoneBend(start, source.length(), i === 0, scale, widths[i]);
      direction.normalize();
      if (i > 0) direction.y = (2 - i) * 0.04;
      else direction.y = j === 0 ? 0.18 : kind === "cup" ? -0.04 : -0.18;
      direction.normalize();
      const delta = aim(parent, source, expand(direction, axes));
      setJoint(changes, chain[j], delta);
      parent = delta;
      start.addScaledVector(direction, source.length());
    }
  });
}

/** 컵의 실제 홀더는 높이 4~10cm 구간에서 반지름이 35~40mm로 넓어진다. */
function measureContact(rig: Rig, arm: Arm, axes: Axes, center: Vector3, scale: number, phone: boolean) {
  const wrist = arm.wrist.bone.getWorldPosition(new Vector3());
  const origin = wrist.add(expand(center, axes));
  const limits = new Array<number>(digits.length + 1).fill(Infinity);
  const v = new Vector3();
  for (const { vertex, digit } of arm.vertices) {
    rig.skin.getVertexPosition(vertex, v).applyMatrix4(rig.skin.matrixWorld).sub(origin);
    const height = v.dot(axes.across) / scale + (phone ? 0.058 : 0.078);
    if (height < 0 || height > (phone ? 0.155 : 0.135)) continue;
    const gap = phone
      ? Math.max(Math.abs(v.dot(axes.forward)) - 0.036 * scale, Math.abs(v.dot(axes.normal)) - 0.0036 * scale)
      : Math.hypot(v.x, v.z) - scale * (height < 0.04 ? 0.03 + 0.084 * height : 0.031 + 0.098 * height);
    limits[digit + 1] = Math.min(limits[digit + 1], gap);
  }
  return limits;
}

/** 다른 손으로 옮길 때 빈 팔만 되돌린다. 외부 원고도 이 손의 관절 밖을 수정할 수 없다. */
export function releaseStageArm(root: Object3D, actor: BgCustomModelInstance, grip: NonNullable<BgCustomModelInstance["handGrip"]>) {
  try {
    if (!rigs.has(root)) rigs.set(root, readCharacter(root));
    const keys = rigs.get(root)?.[grip.side]?.keys;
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

/** 피벗이 바닥인 카탈로그 소품을 선택한 손에 맞춘다. 캐시와 원고의 원본은 변경하지 않는다. */
export function planStageHandPropPose(
  root: Object3D, actor: BgCustomModelInstance, prop: BgCustomModelInstance, kind: Kind, side: Side, propNormalization = 1,
): readonly [BgCustomModelInstance, BgCustomModelInstance] | null {
  try {
    if (!rigs.has(root)) rigs.set(root, readCharacter(root));
    const rig = rigs.get(root);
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
    const center = new Vector3(arm.length * (phone ? 1.02 : 0.96), 0, arm.pad + scale * (phone ? 0.0065 : 0.0425));
    const widths = [0.015, 0.01, 0.009, 0.009, 0.008];
    const fingers: PoseChange[] = [];
    const pose = { enabled: true, weight: 1, joints: [...kept, ...changes] };
    // 실제로 변형된 손과 소품 표면의 간격으로 손가락마다 감싸는 반경을 보정한다.
    for (let pass = 0; pass < 4; pass++) {
      fingers.length = 0;
      grip(fingers, arm, hand, axes, center, kind, scale, widths);
      pose.joints = [...kept, ...changes, ...fingers];
      rig.controller.applyFromRestPose(pose);
      rig.copy.updateMatrixWorld(true);
      if (pass === 3) break;
      const gaps = measureContact(rig, arm, axes, center, scale, phone);
      if (gaps.every(d => d > -0.0015 && d < 0.004)) break;
      const minGap = Math.min(...gaps);
      // 컵이 엄지와 검지의 뿌리에 파고들 때는 손바닥에서 최대 8mm까지 떨어질 수 있다.
      const palmGap = phone ? gaps[0] : Math.min(gaps[0], Math.max(minGap + 0.0012, gaps[0] - 0.008));
      center.z -= MathUtils.clamp(palmGap, -0.006, 0.003) * 0.8;
      widths.forEach((width, i) => {
        widths[i] = MathUtils.clamp(width - MathUtils.clamp(gaps[i + 1], -0.005, 0.003) * 0.8, 0.005, 0.022);
      });
    }
    const wrist = arm.wrist.bone.getWorldPosition(new Vector3());
    const yaw = new Quaternion().setFromAxisAngle(up, actor.rotation[1]);
    const screen = new Matrix4().makeBasis(axes.forward.clone().multiplyScalar(arm.sign), axes.across, axes.normal);
    const tilt = phone ? yaw.clone().multiply(new Quaternion().setFromRotationMatrix(screen)) : yaw;
    const angles = new Euler().setFromQuaternion(tilt);
    const position = wrist.add(expand(center, axes)).multiplyScalar(actorScale).applyQuaternion(yaw)
      .add(new Vector3(...actor.position)).addScaledVector(up.clone().applyQuaternion(tilt), -propScale * (phone ? 0.058 : 0.078));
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
