import { MathUtils, Matrix4, Quaternion, SkinnedMesh, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

import type { StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { collectStageHandEdges } from "./studio-stage-phone-contact";

type Side = "left" | "right";
type Axes = { forward: Vector3; across: Vector3; normal: Vector3 };
export const handDigits = ["Thumb", "Index", "Middle", "Ring", "Pinky"] as const;

export function handAxes(forward: Vector3, across: Vector3, sign: number) {
  forward.normalize();
  const normal = forward.clone().cross(across).normalize().multiplyScalar(sign);
  return { forward, across: normal.clone().cross(forward).multiplyScalar(sign), normal };
}

export function projectToHand(v: Vector3, axes: Axes) {
  return new Vector3(v.dot(axes.forward), v.dot(axes.across), v.dot(axes.normal));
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
    const fingers = handDigits.map(digit => [1, 2, 3, 4].map(i =>
      joint(hand + digit + i, i === 1 ? hand : hand + digit + (i - 1))));
    const origin = wrist.position;
    const axes = handAxes(fingers[2][0].position.clone().sub(origin),
      fingers[1][0].position.clone().sub(fingers[4][0].position), sign);
    const length = origin.distanceTo(fingers[2][0].position);
    const keys = new Set([shoulder, elbow, wrist, ...fingers.flat()].map(j => j.key));
    const palm: number[] = [];
    let canTiltWrist = true;
    const vertices: Array<{ vertex: number; digit: number }> = [];
    const v = new Vector3();
    const parts = bones.map(bone => bone.name.includes(hand) ? handDigits.findIndex(digit => bone.name.includes(hand + digit)) : -2);
    const handIndex = bones.indexOf(wrist.bone), thumbTip = bones.indexOf(fingers[0][2].bone);
    const thumbPad: number[] = [];
    for (let i = 0; i < indices.count; i++) {
      let weight = 0, base = 0, strongest = 0, primary = -1;
      for (let j = 0; j < 4; j++) {
        const index = indices.getComponent(i, j);
        const value = weights.getComponent(i, j);
        if (parts[index] === -2) continue;
        weight += value;
        if (value > strongest) { strongest = value; primary = index; }
        if (index === handIndex) base += value;
      }
      if (weight < 0.5) continue;
      if (primary === thumbTip) thumbPad.push(vertices.length);
      vertices.push({ vertex: i, digit: parts[primary] });
      if (base < 0.6 && (!canTiltWrist || weight > 0.999)) continue;
      skin.getVertexPosition(i, v).applyMatrix4(skin.matrixWorld).sub(origin);
      const p = projectToHand(v, axes);
      // 손목에서 손바닥 길이의 20%를 지나서도 팔뚝이 피부를 끌면 손 전체를 한 덩어리로 돌릴 수 없다.
      // 최대 회전 3.64도에서 손 외부 관절의 영향으로 0.64mm 이상 어긋날 수 있는 손은 제외한다.
      if (p.x > length * 0.2 && p.length() * (1 - weight) > 0.01) canTiltWrist = false;
      if (base >= 0.6 && p.x > length * 0.45 && p.x < length * 0.95 && Math.abs(p.y) < 0.026) palm.push(p.z);
    }
    if (palm.length < 5) throw new Error("손바닥 두께를 확인할 수 없어요.");
    palm.sort((a, b) => a - b);
    const pad = MathUtils.clamp(palm[Math.floor(palm.length * 0.94)], 0.014, 0.029);
    // 손목에서 중지 뿌리까지의 길이와 손바닥 두께를 같은 손의 기준점으로 함께 보관한다.
    const palmAnchor = new Vector3(length, 0, pad);
    // 엄지 끝의 관절과 실제 살집이 크게 어긋난 손은 피부 중심을 기준으로 검지와 거리를 맞춘다.
    const thumbCenter = fingers[0][2].position.clone().lerp(fingers[0][3].position, 0.5);
    let thumbOffset = 0;
    for (const i of thumbPad) {
      skin.getVertexPosition(vertices[i].vertex, v).applyMatrix4(skin.matrixWorld).sub(thumbCenter);
      thumbOffset += v.dot(axes.across) / thumbPad.length;
    }
    let edges: Uint32Array | undefined;
    const phoneEdges = () => {
      edges ??= collectStageHandEdges(skin.geometry, vertices);
      return edges;
    };
    return { shoulder, elbow, wrist, fingers, sign, keys, vertices, thumbPad, thumbOffset, axes, palmAnchor, canTiltWrist, phoneEdges };
  }
  return { left: arm("left"), right: arm("right"), copy, skin, controller };
}

export type StageGripRig = NonNullable<ReturnType<typeof readCharacter>>;

const rigs = new WeakMap<Object3D, StageGripRig | null>();

/** 정점과 본을 복제한 뒤 같은 손의 연기·소품 교체에 재사용한다. 원고에 보이는 몸은 바꾸지 않는다. */
export function readStageGripRig(root: Object3D) {
  if (!rigs.has(root)) rigs.set(root, readCharacter(root));
  return rigs.get(root);
}

export function basis(forward: Vector3, normal: Vector3) {
  const x = forward.clone().normalize();
  const z = x.clone().cross(normal).normalize();
  if (z.lengthSq() < 0.99) throw new Error("손바닥 방향을 확인할 수 없어요.");
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x), z));
}

export function aim(previous: Quaternion, from: Vector3, to: Vector3) {
  const current = from.clone().applyQuaternion(previous).normalize();
  return new Quaternion().setFromUnitVectors(current, to.clone().normalize()).multiply(previous);
}

export function expand(v: Vector3, axes: Axes) {
  return axes.forward.clone().multiplyScalar(v.x).addScaledVector(axes.across, v.y).addScaledVector(axes.normal, v.z);
}

/** 현재 몸통의 회전은 유지한다. 손의 절대 방향을 뼈의 기준 회전에 더할 로컬 회전으로 변환한다. */
export function setJoint(changes: StudioBg3dPoseLayer["joints"][number][], joint: StageGripRig["left"]["wrist"], delta: Quaternion) {
  const parent = joint.bone.parent;
  if (!parent) throw new Error("팔과 몸통이 연결되어 있지 않아요.");
  const local = parent.getWorldQuaternion(new Quaternion()).invert().multiply(delta).multiply(joint.rotation).normalize();
  joint.bone.quaternion.copy(local);
  changes.push({ jointKey: joint.key, rotationOffset: joint.local.clone().invert().multiply(local).normalize().toArray() });
}
