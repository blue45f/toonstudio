import { Euler, MathUtils, Matrix4, Quaternion, SkinnedMesh, Vector3, type Object3D } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { solveTwoBoneTarget } from "../workspace/rig-two-bone-ik";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { cloneStudioBg3dPoseRig, stageSoleLift } from "./studio-bg3d-pose-grounding";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { planStagePairGaze } from "./studio-stage-guest-gaze";
import { stageHighFiveMotions, type StageHighFiveMotion } from "./studio-stage-high-five-motion";
import { highFiveClavicleYaw, highFivePalmYaw, highFiveShoulder, loweredHandDirection } from "./studio-stage-high-five-shoulder";
import { stageLegSupport } from "./studio-stage-leg-support";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";

export type StagePalmSide = "left" | "right";
export interface StagePalmActor {
  readonly model: BgCustomModelInstance;
  readonly root: Object3D;
  readonly contentHash?: string;
  readonly hand: StagePalmSide;
}

type Joint = { readonly key: string; readonly point: Vector3; readonly world: Quaternion };
type Changes = StudioBg3dPoseLayer["joints"][number][];
const lateral = new Vector3(1, 0, 0);
const up = new Vector3(0, 1, 0);
const forward = new Vector3(0, 0, 1);
const identity = new Quaternion();
const digits = ["Thumb", "Index", "Middle", "Ring", "Pinky"] as const;

function basis(axis: Vector3, normal: Vector3) {
  const x = axis.clone().normalize();
  const z = new Vector3().crossVectors(x, normal).normalize();
  if (z.lengthSq() < 0.99) throw new Error("팔의 방향을 확인할 수 없어요.");
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x), z));
}

function aim(parent: Quaternion, from: Vector3, to: Vector3) {
  return new Quaternion().setFromUnitVectors(from.clone().applyQuaternion(parent).normalize(), to.clone().normalize())
    .multiply(parent);
}

/** 세계 좌표에서 구한 회전을 부모의 움직임을 제외한 관절별 로컬 가산 회전으로 돌린다. */
function write(joints: Changes, joint: Joint, parent: Quaternion, delta: Quaternion) {
  const offset = joint.world.clone().invert().multiply(parent.clone().invert()).multiply(delta).multiply(joint.world).normalize();
  joints.push({ jointKey: joint.key, rotationOffset: [offset.x, offset.y, offset.z, offset.w] });
}

function collectVertices(body: SkinnedMesh) {
  const count = body.geometry.getAttribute("position")?.count;
  const indices = body.geometry.getAttribute("skinIndex"), weights = body.geometry.getAttribute("skinWeight");
  if (!count || indices?.count !== count || weights?.count !== count || indices.itemSize !== 4 || weights.itemSize !== 4) return null;
  const regions = body.skeleton.bones.map(({ name }) =>
    name.includes("LeftHand") ? "left" : name.includes("RightHand") ? "right"
      : /(?:Left|Right)(?:Foot|ToeBase|Toe_End)$/u.test(name) ? "feet" : name.endsWith("Head") ? "head" : null);
  const vertices: Record<StagePalmSide | "feet" | "head", number[]> = { left: [], right: [], feet: [], head: [] };
  for (let i = 0; i < count; i++) {
    let left = 0, right = 0, feet = 0, head = 0;
    for (let j = 0; j < 4; j++) {
      const weight = weights.getComponent(i, j);
      if (weight === 0) continue;
      const region = regions[indices.getComponent(i, j)];
      if (region === undefined || !(weight > 0 && weight <= 1)) return null;
      if (region === "left") left += weight;
      if (region === "right") right += weight;
      if (region === "feet") feet += weight;
      if (region === "head") head += weight;
    }
    if (left > 0.55) vertices.left.push(i);
    if (right > 0.55) vertices.right.push(i);
    if (feet > 0.5) vertices.feet.push(i);
    if (head > 0.5 && i % 8 === 0) vertices.head.push(i);
  }
  if (!vertices.left.length || !vertices.right.length || !vertices.feet.length) return null;
  const local = new Int32Array(count);
  vertices.left.forEach((index, i) => { local[index] = i + 1; });
  vertices.right.forEach((index, i) => { local[index] = -i - 1; });
  const faces: Record<StagePalmSide, number[]> = { left: [], right: [] };
  const index = body.geometry.index;
  for (let i = 0; i < (index?.count ?? count); i += 3) {
    const a = local[index?.getX(i) ?? i];
    if (!a) continue;
    const b = local[index?.getX(i + 1) ?? i + 1], c = local[index?.getX(i + 2) ?? i + 2];
    if (a > 0 && b > 0 && c > 0) faces.left.push(a - 1, b - 1, c - 1);
    if (a < 0 && b < 0 && c < 0) faces.right.push(-a - 1, -b - 1, -c - 1);
  }
  return { ...vertices, faces };
}

/** 인스턴스가 같은 원본을 공유해도 편집 중인 스킨이나 원본 관절에 회전을 쓰지 않는다. */
function readRig(root: Object3D) {
  const rig = cloneStudioBg3dPoseRig(root);
  if (!rig) return null;
  const { copy, copies } = rig;
  // 대화 투샷의 인물은 몸·머리·옷이 나뉘어 있지만 같은 골격 하나를 쓴다.
  const skins: SkinnedMesh[] = [];
  copy.traverseVisible(node => { if (node instanceof SkinnedMesh) skins.push(node); });
  const separate = copies.length > 1 ? findStageWebtoonSkin(copy) : null;
  const skin = copies.length === 1 ? skins[0] : separate?.body;
  if (!skin?.skeleton?.bones.length || copies.some(mesh => mesh.skeleton !== skin.skeleton)) return null;
  if (separate && (skin.name !== "TS_Body" || skins.filter(mesh => mesh.name === "TS_Head").length !== 1)) return null;
  const vertices = collectVertices(skin);
  if (!vertices) return null;
  const controller = createStudioBg3dThreePoseController(copy);
  const bones = skin.skeleton.bones;
  const index = new Map(bones.map((bone, i) => [bone.name.replace(/^mixamorig:?/u, ""), i]));
  if (index.size !== bones.length || !index.has("Hips") || !index.has("LeftFoot") || !index.has("RightFoot")) return null;
  const bone = (name: string) => {
    const i = index.get(name);
    if (i === undefined || !bones[i]) throw new Error("손가락과 팔의 관절을 확인해 주세요.");
    return bones[i];
  };
  const axis = bone("LeftArm").getWorldPosition(new Vector3()).sub(bone("RightArm").getWorldPosition(new Vector3()));
  if (Math.hypot(axis.x, axis.z) < 1e-5) return null;
  const yaw = Math.atan2(axis.z, axis.x);
  const faceFront = new Quaternion().setFromAxisAngle(up, yaw);
  const joint = (name: string): Joint => {
    const node = bone(name);
    const descriptor = controller.joints[bones.indexOf(node)];
    if (descriptor?.name !== node.name) throw new Error("관절을 식별할 수 없어요.");
    return {
      key: descriptor.canonicalKey,
      point: node.getWorldPosition(new Vector3()).applyQuaternion(faceFront),
      world: faceFront.clone().multiply(node.getWorldQuaternion(new Quaternion())),
    };
  };
  function arm(prefix: "Left" | "Right") {
    const clavicle = joint(prefix + "Shoulder"), shoulder = joint(prefix + "Arm"), elbow = joint(prefix + "ForeArm"), wrist = joint(prefix + "Hand");
    if (bone(prefix + "Hand").parent !== bone(prefix + "ForeArm") || bone(prefix + "ForeArm").parent !== bone(prefix + "Arm")
      || bone(prefix + "Arm").parent !== bone(prefix + "Shoulder")) {
      throw new Error("팔 관절의 연결을 확인해 주세요.");
    }
    const side = prefix === "Left" ? 1 : -1;
    const upper = elbow.point.clone().sub(shoulder.point), lower = wrist.point.clone().sub(elbow.point);
    const fingers = digits.map(name => {
      const digit = prefix + "Hand" + name;
      return [1, 2, 3, 4].map(i => {
        const parent = i === 1 ? prefix + "Hand" : digit + (i - 1);
        if (bone(digit + i).parent !== bone(parent)) throw new Error("손가락 관절의 연결을 확인해 주세요.");
        return joint(digit + i);
      });
    });
    const middle = joint(prefix + "HandMiddle1").point.clone().sub(wrist.point);
    const across = joint(prefix + "HandIndex1").point.clone().sub(joint(prefix + "HandPinky1").point);
    const normal = middle.clone().cross(across).multiplyScalar(side);
    const palm = basis(middle, normal).invert();
    return { clavicle, shoulder, elbow, wrist, upper, lower, side, fingers, palm, middle, reach: upper.length() + lower.length() };
  }
  function apply(pose: StudioBg3dPoseLayer | undefined) {
    controller.applyFromRestPose(pose);
    copy.updateMatrixWorld(true);
  }
  const sole = (pose?: StudioBg3dPoseLayer) => {
    apply(pose);
    if (separate) return measureStageWebtoonSoleY(separate);
    let min = Infinity;
    const point = new Vector3();
    for (const i of vertices.feet) min = Math.min(min, skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld).y);
    return min;
  };
  function legs() {
    // 팔만 움직이는 경우에는 하체를 읽거나 스킨 정점을 분류하지 않는다.
    apply(undefined);
    return (["Left", "Right"] as const).map(prefix => {
      const thigh = prefix + "UpLeg", knee = prefix + "Leg", ankle = prefix + "Foot";
      if (bone(ankle).parent !== bone(knee) || bone(knee).parent !== bone(thigh)) {
        throw new Error("무릎과 발목 관절의 연결을 확인해 주세요.");
      }
      return { side: prefix === "Left" ? 1 : -1, thigh: joint(thigh), knee: joint(knee), ankle: joint(ankle), kneeName: knee };
    });
  }
  const restY = sole();
  const head = joint("Head");
  // 큰 머리와 앞머리까지 고려해 손목을 내밀 최소 거리를 정한다.
  const sample = new Vector3();
  let headFront = head.point.z;
  for (const i of vertices.head) {
    skin.getVertexPosition(i, sample).applyMatrix4(skin.matrixWorld).applyQuaternion(faceFront);
    headFront = Math.max(headFront, sample.z);
  }
  if (separate) {
    for (const mesh of skins) {
      if (mesh.name !== "TS_Head" && !mesh.name.startsWith("TS_HeroHair_")) continue;
      const count = mesh.geometry.getAttribute("position")?.count;
      if (!count) return null;
      for (let i = 0; i < count; i++) {
        mesh.getVertexPosition(i, sample).applyMatrix4(mesh.matrixWorld).applyQuaternion(faceFront);
        headFront = Math.max(headFront, sample.z);
      }
    }
  }
  if (!Number.isFinite(restY) || !Number.isFinite(headFront)) return null;
  return { left: arm("Left"), right: arm("Right"), head, headFront, yaw, faceFront, restY, sole, apply, vertices, skin, bone, legs,
    joints: controller.joints };
}

type Rig = NonNullable<ReturnType<typeof readRig>>;
const rigs = new WeakMap<Object3D, Rig | null>();

export { basis as stageArmBasis, write as writeStageArmOffset, aim as aimStageBone };

export function stagePalmRig(root: Object3D) {
  if (!rigs.has(root)) rigs.set(root, readRig(root));
  return rigs.get(root);
}

/** 접촉하지 않는 손은 끝마디까지 유지한다. 새 포즈의 가중치가 1이므로 현재 보이는 회전을 옮긴다. */
function keepPose(rig: Rig, rest: Rig["left"], pose: StudioBg3dPoseLayer | undefined): Changes {
  if (!pose?.enabled || pose.weight <= 0) return [];
  const keys = new Set(rest.fingers.flat().map(joint => joint.key));
  // 인형에 배역을 입히면 돌리지 않은 쇄골도 양쪽 모두 기록된다. 한쪽이라도 조절했으면 그대로 쓴다.
  const shoulders = pose.joints.filter(({ jointKey }) => jointKey === rig.left.clavicle.key || jointKey === rig.right.clavicle.key);
  const neutral = shoulders.length === 2 && shoulders.every(({ rotationOffset: [x, y, z, w] }) =>
    Math.hypot(x, y, z) < 1e-12 && Math.abs(Math.abs(w) - 1) < 1e-12);
  if (!neutral) {
    const previous = highFiveShoulder(rig.joints, pose.joints);
    for (const joint of shoulders) if (joint.jointKey !== previous?.key) keys.add(joint.jointKey);
  }
  return pose.joints.filter(joint => keys.has(joint.jointKey)).map(joint => pose.weight === 1 ? joint : {
    jointKey: joint.jointKey,
    rotationOffset: new Quaternion(...joint.rotationOffset).normalize().slerp(identity, 1 - pose.weight).normalize().toArray(),
  });
}

function savedClavicle(arm: Rig["left"], kept: Changes) {
  const { key, world } = arm.clavicle;
  const saved = kept.find(joint => joint.jointKey === key);
  return saved && world.clone().multiply(new Quaternion(...saved.rotationOffset)).multiply(world.clone().invert());
}

function measure({ root, model, hand }: StagePalmActor) {
  const rig = stagePalmRig(root);
  if (!rig) return null;
  const arm = rig[hand];
  const scale = model.scale[0];
  if (!(scale > 0) || !Number.isFinite(scale) || model.scale.some(v => v !== scale)) return null;
  const floor = model.position[1] - stageSoleLift(model) + (model.pose?.enabled ? rig.sole(model.pose) : rig.restY) * scale;
  const y = floor - rig.restY * scale;
  const height = y + arm.shoulder.point.y * scale;
  const length = arm.reach * scale;
  const lift = arm.middle.length() * 0.68 * scale;
  const rest = rig[hand === "left" ? "right" : "left"];
  const kept = keepPose(rig, rest, model.pose);
  return { rig, model, hand, arm, rest, kept, scale, y, height, length, lift, floor, soleLift: 0 };
}
type Actor = NonNullable<ReturnType<typeof measure>>;

/** 손목과 손가락에 공통인 접촉면 기울기는 로컬 회전에서 상쇄된다. 내린 손에도 같은 벌림을 재현한다. */
export function stageHighFiveFingers(arm: Rig["left"]) {
  const joints: Changes = [];
  const palm = basis(up, forward).multiply(arm.palm);
  const fan = [-1.05, -0.15, -0.015, 0.12, 0.27];
  arm.fingers.forEach((chain, i) => {
    let parent = palm;
    chain.forEach((joint, k) => {
      const next = chain[k + 1];
      if (!next) return;
      const target = new Vector3(arm.side * (fan[i] ?? 0), 1, i === 0 ? -0.14 : -0.06 + 0.075 * k);
      const delta = aim(parent, next.point.clone().sub(joint.point), target);
      write(joints, joint, parent, delta);
      parent = delta;
    });
  });
  return joints;
}

function setArm(joints: Changes, arm: Rig["left"], upper: Vector3, lower: Vector3, palm: Quaternion, clavicle = identity) {
  const shoulder = basis(upper, lower).multiply(basis(arm.upper, forward).invert());
  // 회내·회외 움직임을 아래팔과 손목에 나눠 손목 한 곳에 비틀림이 몰리지 않게 한다.
  const elbow = aim(shoulder, arm.lower, lower).slerp(aim(palm, arm.lower, lower), 0.67);
  write(joints, arm.shoulder, clavicle, shoulder);
  write(joints, arm.elbow, shoulder, elbow);
  write(joints, arm.wrist, elbow, palm);
}

const gridSize = 144;

/** 두 손을 공유 평면에 투영한다. 같은 위치의 피부끼리만 비교해서 엄지와 손끝 사이에 틈이 뜨지 않게 한다. */
function palmSurface(actor: Actor, wrist: Vector3, lift: number, cell: number, sign: number) {
  const { rig, hand, scale } = actor;
  const size = gridSize;
  const grid = new Float32Array(size * size).fill(-Infinity);
  const vertices = rig.vertices[hand], faces = rig.vertices.faces[hand];
  const points = new Float32Array(vertices.length * 3);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i < vertices.length; i++) {
    rig.skin.getVertexPosition(vertices[i], a).applyMatrix4(rig.skin.matrixWorld)
      .applyQuaternion(rig.faceFront).sub(wrist).multiplyScalar(scale);
    points[i * 3] = size / 2 + sign * a.x / cell;
    points[i * 3 + 1] = size / 2 + (a.y - lift) / cell;
    points[i * 3 + 2] = a.z;
  }
  // 손목 뼈의 가중치에는 두꺼운 소맷단도 섞여 있다. 손바닥 아래쪽부터 접촉을 판정한다.
  const minY = Math.max(0, Math.ceil(size / 2 - 0.72 * lift / cell));
  for (let i = 0; i < faces.length; i += 3) {
    a.fromArray(points, faces[i] * 3);
    b.fromArray(points, faces[i + 1] * 3);
    c.fromArray(points, faces[i + 2] * 3);
    const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
    const area = bx * cy - by * cx;
    if (Math.abs(area) < 1e-8) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))), x1 = Math.min(size - 1, Math.max(a.x, b.x, c.x));
    const y0 = Math.max(minY, Math.ceil(Math.min(a.y, b.y, c.y))), y1 = Math.min(size - 1, Math.max(a.y, b.y, c.y));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = ((x - a.x) * cy - (y - a.y) * cx) / area;
        const v = ((y - a.y) * bx - (x - a.x) * by) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const k = x + y * size;
        grid[k] = Math.max(grid[k], a.z + u * (b.z - a.z) + v * (c.z - a.z));
      }
    }
  }
  return grid;
}

function bendLeg(side: number, angle: number, yaw: number, direction?: Vector3) {
  const turn = new Quaternion().setFromAxisAngle(up, side * yaw).multiply(new Quaternion().setFromAxisAngle(lateral, angle));
  return direction ? turn.multiply(new Quaternion().setFromUnitVectors(direction.normalize(), new Vector3(0, -1, 0))) : turn;
}

/** 올린 손과 반대편 무릎은 앞으로, 나머지 발끝은 뒤로 차서 공중 동작의 방향을 드러낸다. */
function jumpToReach(actor: Actor, taller: Actor): Actor | null {
  const { rig, scale, height, arm } = actor;
  const joints: Changes = [];
  for (const { side, thigh, knee, ankle } of rig.legs()) {
    const high = side !== arm.side;
    const hip = high ? bendLeg(side, -0.82, 0.19) : bendLeg(side, 0.22, 0.35);
    const shin = high ? bendLeg(side, 0.56, 0.16) : bendLeg(side, 1.37, 0.06);
    const foot = high ? bendLeg(side, 0.92, 0.2) : bendLeg(side, 1.92, 0.06);
    write(joints, thigh, identity, hip);
    write(joints, knee, hip, shin);
    write(joints, ankle, shin, foot);
  }
  // 팔이 완전히 펴지기 전에 맞댈 수 있을 만큼만 뛴다. 각자의 바닥에서 재서 반복 실행 시 높이가 쌓이지 않는다.
  const target = taller.height - taller.floor + taller.lift - 0.33 * taller.length;
  const offset = target - (height - actor.floor + actor.lift + 0.6 * actor.length);
  const soleLift = rig.sole({ enabled: true, weight: 1, joints }) - rig.restY + offset / scale;
  if (!(offset > 0 && soleLift > 0 && soleLift < 1.5)) return null;
  return { ...actor, y: actor.y + offset, height: height + offset, kept: [...actor.kept, ...joints], soleLift };
}

/** 앞발·뒷발 끝·무릎의 실제 표면을 같은 바닥에 맞춘다. 관절 중심은 신발 높이와 무릎 두께만큼 떠 있다. */
function kneelToReach(actor: Actor, shorter: Actor): Actor | null {
  const { rig, scale, height, arm } = actor;
  const legs = rig.legs();
  const front = legs.find(leg => leg.side === arm.side);
  const rear = legs.find(leg => leg !== front);
  if (!front || !rear) return null;
  const high = shorter.height + Math.min(0.26, shorter.lift + shorter.length * 0.69 + actor.length * 0.37 - actor.lift);
  const thighLength = rear.knee.point.distanceTo(rear.thigh.point);
  const shin = rear.knee.point.distanceTo(rear.ankle.point);
  if (!(thighLength > 0 && shin > 0)) return null;
  // 뒷다리를 곧게 내릴 때도 무릎 표면이 닿을 만큼 골반을 낮춘 뒤 남은 차이를 관절 회전으로 흡수한다.
  const drop = Math.max(rear.thigh.point.y - rig.restY - 1.042 * thighLength, (height - high) / scale);
  let frontFloor = front.ankle.point.y - rig.restY;
  let rearFloor = 0.17 / scale;
  let contact = 0.062 / scale;
  for (let i = 0; i < 5; i++) {
    const joints: Changes = [];
    for (const leg of legs) {
      const { side, thigh, knee, ankle } = leg;
      const upper = knee.point.clone().sub(thigh.point);
      const lower = ankle.point.clone().sub(knee.point);
      const first = leg === front;
      const hip = thigh.point.y - rig.restY - drop;
      const kneeHeight = first ? frontFloor + lower.length() * Math.cos(0.36) : contact;
      const tilt = Math.acos(MathUtils.clamp((hip - kneeHeight) / upper.length(), -0.6, 0.9999));
      const bend = first ? 0.36 : Math.acos(MathUtils.clamp((kneeHeight - rearFloor) / lower.length(), -0.6, 1));
      const hipTurn = bendLeg(side, -tilt, first ? 0.46 : 0.18, upper);
      const kneeTurn = bendLeg(side, bend, first ? 0.36 : -0.05, lower);
      write(joints, thigh, identity, hipTurn);
      write(joints, knee, hipTurn, kneeTurn);
      write(joints, ankle, kneeTurn, bendLeg(side, first ? 0 : 1.92, first ? 0.32 : 0));
    }
    const pose = { enabled: true, weight: 1, joints };
    rig.apply(pose);
    const expected = rig.restY + drop;
    const center = rig.bone(rear.kneeName).getWorldPosition(new Vector3());
    const toe = expected - stageLegSupport(rig.skin, front.side);
    const heel = expected - stageLegSupport(rig.skin, rear.side);
    const knee = expected - stageLegSupport(rig.skin, rear.side, { center, shin });
    const error = Math.max(Math.abs(toe), Math.abs(heel), Math.abs(knee)) * scale;
    if (!Number.isFinite(error)) return null;
    if (error < 0.0006) {
      const offset = scale * (rig.restY - rig.sole(pose));
      if (Math.abs(offset + drop * scale) > 0.002) return null;
      return { ...actor, y: actor.y + offset, height: height + offset, kept: [...actor.kept, ...joints] };
    }
    frontFloor += toe;
    rearFloor += heel;
    contact += knee;
  }
  return null;
}

function contactHeight(a: Actor, b: Actor) {
  const desired = (a.height + b.height) / 2 + 0.39 * (a.length + b.length) / 2;
  const target = Math.min(desired, a.height + a.lift + a.length * 0.72, b.height + b.lift + b.length * 0.72);
  return target < Math.max(a.height + a.lift - 0.42 * a.length, b.height + b.lift - 0.42 * b.length) ? null : target;
}

function alignHeight(
  actors: readonly [StagePalmActor, StagePalmActor], first: Actor, second: Actor, motion?: StageHighFiveMotion,
) {
  const standing = contactHeight(first, second);
  if (standing !== null && !motion) return { a: first, b: second, contactY: standing };
  // 높이가 다른 단이나 별도 받침 위에 선 배역은 바닥을 임의로 옮기지 않는다.
  if (Math.abs(first.floor - second.floor) > 0.02) return null;
  const options = stageHighFiveMotions(...actors);
  if (!options || (motion && !options[motion])) return null;
  const [tall, short] = options.firstTaller ? [first, second] : [second, first];
  if (tall.height <= short.height) return null;
  const lowered = options.kneel && motion !== "jump" ? kneelToReach(tall, short) : null;
  if (lowered) {
    const contactY = contactHeight(lowered, short);
    if (contactY !== null) return options.firstTaller ? { a: lowered, b: short, contactY } : { a: short, b: lowered, contactY };
  }
  if (motion === "kneel" || !options.jump) return null;
  const lifted = jumpToReach(short, tall);
  if (!lifted) return null;
  const contactY = contactHeight(tall, lifted);
  if (contactY === null) return null;
  return options.firstTaller ? { a: tall, b: lifted, contactY } : { a: lifted, b: tall, contactY };
}

function poseActor(actor: Actor, other: Actor, contactY: number, yaw: number, cell: number, sign: number, closing = 0) {
  const { rig, arm, rest, kept, scale, hand, height, lift, length, y } = actor;
  // 키가 작은 쪽은 쇄골도 들어 올리고, 큰 쪽은 손목을 살짝 앞으로 숙인다.
  const difference = (height - other.height) / (length + other.length);
  const tilt = closing + Math.max(-0.17, Math.min(0.17, difference * 0.36));
  const rise = Math.max(-0.12, Math.min(0.32, 0.07 - difference * 0.65));
  // 직접 조절한 쇄골이 있으면 그 위치에서 팔을 푼다. 반전해도 두 쇄골을 서로 덮어쓰지 않는다.
  const saved = savedClavicle(arm, kept), opposite = savedClavicle(rest, kept);
  const clavicle = saved ?? (opposite ? identity : new Quaternion().setFromAxisAngle(up, highFiveClavicleYaw(arm.side))
    .multiply(new Quaternion().setFromAxisAngle(forward, rise * arm.side)));
  const shift = arm.shoulder.point.clone().sub(arm.clavicle.point).applyQuaternion(clavicle)
    .add(arm.clavicle.point).sub(arm.shoulder.point);
  const liftY = lift * Math.cos(tilt);
  const dy = contactY - height - liftY - shift.y * scale;
  const radius = length * Math.min(0.8, 0.79 + 0.32 * dy / length);
  const clearance = (rig.headFront - arm.shoulder.point.z) * scale + 0.12 * length;
  const outside = Math.max(0, clearance - 0.6 * length);
  const reach = (0.975 * length) ** 2 - dy ** 2 - (outside / 2) ** 2;
  if (!(reach > 0)) return null;
  const depth = Math.sqrt(Math.min(reach, Math.max((0.61 * length) ** 2, clearance ** 2, radius ** 2 - dy ** 2)));
  const wrist = arm.shoulder.point.clone().add(new Vector3(0.5 * outside * arm.side / scale, dy / scale, depth / scale));
  const pole = arm.shoulder.point.clone().add(new Vector3((0.22 + 2 * outside / length) * arm.side, -1, 0));
  const solution = solveTwoBoneTarget(arm.shoulder.point, arm.elbow.point, arm.wrist.point, wrist, pole);
  if (!solution?.reachable) return null;
  const joints = [...kept];
  // 양쪽 엄지가 같은 방향이면 손바닥을 조금 열어 엄지끼리만 닿는 것을 피한다.
  const turn = new Quaternion().setFromAxisAngle(lateral, tilt);
  if (hand !== other.hand) turn.multiply(new Quaternion().setFromAxisAngle(up, highFivePalmYaw(arm.side)));
  const palm = turn.clone().multiply(basis(up, forward)).multiply(arm.palm);
  if (!saved && !opposite) write(joints, arm.clavicle, identity, clavicle);
  joints.push(...stageHighFiveFingers(arm));
  setArm(joints, arm, solution.elbow.clone().sub(arm.shoulder.point), wrist.clone().sub(solution.elbow), palm, clavicle);
  const down = loweredHandDirection(rest.side);
  setArm(joints, rest, new Vector3(0.24 * rest.side, -1, -0.05), down,
    basis(down, new Vector3(-rest.side, 0, 0)).multiply(rest.palm), opposite);
  const pose = normalizeStudioBg3dPoseLayer({ enabled: true, weight: 1, joints, soleLift: actor.soleLift });
  if (!pose || pose.joints.length !== joints.length) return null;
  rig.apply(pose);
  wrist.add(shift);
  const grid = palmSurface(actor, wrist, liftY, cell, sign);
  const anchor = wrist.multiplyScalar(scale).applyAxisAngle(up, yaw);
  const rawYaw = yaw + rig.yaw;
  const rotation: BgCustomModelInstance["rotation"] = [0, Math.atan2(Math.sin(rawYaw), Math.cos(rawYaw)), 0];
  return { grid, anchor, pose, rotation, y };
}

/** 홍채를 측정할 수 없는 개별 모델은 최종 머리 위치를 기준으로 상대를 본다. */
function facingPartner(actor: Actor, model: BgCustomModelInstance, delta: Vector3) {
  const { head, yaw } = actor.rig;
  const target = delta.clone().applyAxisAngle(up, yaw - model.rotation[1]);
  const pitch = -Math.atan2(target.y, Math.hypot(target.x, target.z));
  const turn = new Euler(
    MathUtils.clamp(pitch, -MathUtils.degToRad(38), MathUtils.degToRad(38)),
    MathUtils.clamp(Math.atan2(target.x, target.z), -MathUtils.degToRad(65), MathUtils.degToRad(65)), 0, "YXZ",
  );
  const joints = [...(model.pose?.joints ?? [])];
  write(joints, head, identity, new Quaternion().setFromEuler(turn));
  const pose = normalizeStudioBg3dPoseLayer({ enabled: true, weight: 1, joints, soleLift: actor.soleLift });
  return pose?.joints.length === joints.length ? { ...model, pose } : null;
}

/** 손바닥 아래가 두꺼운 모델도 손끝이 벌어지지 않도록 두 피부가 가장 가까운 줄을 기준으로 기울인다. */
function closingAngle(a: Float32Array, b: Float32Array, cell: number) {
  const rows = new Float32Array(gridSize).fill(-Infinity);
  for (let i = 0; i < a.length; i++) {
    const row = Math.floor(i / gridSize);
    rows[row] = Math.max(rows[row], a[i] + b[i]);
  }
  let low = 0, high = 0.21;
  for (let i = 0; i < 7; i++) {
    const slope = 2 * Math.tan((low + high) / 2);
    let best = -Infinity, contact = 0;
    rows.forEach((value, y) => {
      const height = value + slope * y * cell;
      if (height > best) { best = height; contact = y; }
    });
    if (contact < gridSize / 2 + 4) low = (low + high) / 2;
    else high = (low + high) / 2;
  }
  // 손끝만 먼저 부딪히지 않게 기울기를 조금 줄인다.
  return low * 0.93;
}

/** 같은 높이의 손바닥을 마주 보게 한 뒤 두 배역의 중심만 원래 장면 중심에 맞춘다. */
export function planStagePairedPalms(
  actors: readonly [StagePalmActor, StagePalmActor],
  center: readonly [number, number],
  yaw: number,
  motion?: StageHighFiveMotion,
): readonly [BgCustomModelInstance, BgCustomModelInstance] | null {
  try {
    const onePose = measure(actors[0]), otherPose = measure(actors[1]);
    if (!onePose || !otherPose || !Number.isFinite(yaw) || !center.every(Number.isFinite)) return null;
    const alignedHeight = alignHeight(actors, onePose, otherPose, motion);
    if (!alignedHeight) return null;
    const { a, b, contactY } = alignedHeight;
    const cell = Math.max(a.lift, b.lift) / 24;
    // 원고의 위치·방향은 마지막에 적용해 같은 포즈를 다시 풀 때 시선에 미세한 오차가 쌓이지 않게 한다.
    let left = poseActor(a, b, contactY, 0, cell, 1), right = poseActor(b, a, contactY, Math.PI, cell, -1);
    if (!left || !right) return null;
    const closing = closingAngle(left.grid, right.grid, cell);
    if (closing > 0.005) {
      left = poseActor(a, b, contactY, 0, cell, 1, closing);
      right = poseActor(b, a, contactY, Math.PI, cell, -1, closing);
      if (!left || !right) return null;
    }
    let spacing = -Infinity;
    for (let i = 0; i < left.grid.length; i++) spacing = Math.max(spacing, left.grid[i] + right.grid[i]);
    if (!Number.isFinite(spacing)) return null;
    const offset = right.anchor.clone().sub(left.anchor).addScaledVector(forward, -spacing).multiplyScalar(0.5);
    const result = [
      { ...a.model, rotation: left.rotation, pose: left.pose, position: [offset.x, left.y, offset.z] },
      { ...b.model, rotation: right.rotation, pose: right.pose, position: [-offset.x, right.y, -offset.z] },
    ] satisfies [BgCustomModelInstance, BgCustomModelInstance];
    if (!result.every(model => model.position.every(Number.isFinite) && model.rotation.every(Number.isFinite)
      && model.pose.joints.every(joint => joint.rotationOffset.every(Number.isFinite)))) return null;

    const place = (model: BgCustomModelInstance): BgCustomModelInstance => {
      const point = new Vector3(...model.position).applyAxisAngle(up, yaw);
      const rotation = model.rotation[1] + yaw;
      return { ...model, position: [center[0] + point.x, model.position[1], center[1] + point.z],
        rotation: [0, Math.atan2(Math.sin(rotation), Math.cos(rotation)), 0] };
    };
    // 같은 쪽 손끼리 맞대면 두 사람이 옆으로 비껴선다. 손을 고정한 다음 실제 눈 사이를 잇는다.
    const [first, second] = actors;
    if (first.contentHash && second.contentHash) {
      const aligned = planStagePairGaze(
        { model: result[0], root: first.root, joints: a.rig.joints, contentHash: first.contentHash },
        { model: result[1], root: second.root, joints: b.rig.joints, contentHash: second.contentHash }, "gaze",
      );
      if (typeof aligned !== "string") return [place(aligned[0]), place(aligned[1])];
    }
    const headAt = (actor: Actor, model: BgCustomModelInstance) => actor.rig.head.point.clone().multiplyScalar(actor.scale)
      .applyAxisAngle(up, model.rotation[1] - actor.rig.yaw).add(new Vector3(...model.position));
    const delta = headAt(b, result[1]).sub(headAt(a, result[0]));
    const one = facingPartner(a, result[0], delta), two = facingPartner(b, result[1], delta.negate());
    return one && two ? [place(one), place(two)] : null;
  } catch {
    // 가져온 스킨의 뼈 또는 바인드 행렬이 불완전하면 둘 다 그대로 둔다.
    return null;
  }
}
