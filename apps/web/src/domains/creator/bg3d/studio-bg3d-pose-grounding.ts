import { Group, SkinnedMesh, Vector3, Vector4, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

import type { BgCustomModelInstance } from "../studio-background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";

type SoleHeight = (model: BgCustomModelInstance) => number;
const probes = new WeakMap<Object3D, SoleHeight | null>();
const footNames = ["LeftFoot", "LeftToeBase", "RightFoot", "RightToeBase"];

function singleSkin(root: Object3D) {
  const skins: SkinnedMesh[] = [];
  root.traverse(node => { if (node instanceof SkinnedMesh) skins.push(node); });
  return skins.length === 1 ? skins[0] : undefined;
}

/** 신발의 실제 정점과 그 정점에 영향을 주는 뼈를 원본마다 한 번만 찾는다. */
function collectSoleVertices(mesh: SkinnedMesh) {
  const indices = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  const count = mesh.geometry.getAttribute("position")?.count;
  if (!count || indices?.count !== count || weights?.count !== count
    || indices.itemSize !== 4 || weights.itemSize !== 4) return null;
  const feet = new Set(mesh.skeleton.bones.flatMap((bone, index) => footNames.includes(bone.name) ? [index] : []));
  if (feet.size !== footNames.length) return null;
  const joints = new Vector4(), blend = new Vector4();
  const vertices: number[] = [];
  const influences = new Set<Object3D>();
  for (let index = 0; index < count; index++) {
    joints.fromBufferAttribute(indices, index);
    blend.fromBufferAttribute(weights, index);
    let contact = false;
    for (let slot = 0; slot < 4; slot++) {
      if (blend.getComponent(slot) > 0 && feet.has(joints.getComponent(slot))) contact = true;
    }
    if (!contact) continue;
    vertices.push(index);
    // 발목과 정강이를 섞은 정점은 양쪽 뼈와 모든 상위 관절의 영향을 받는다.
    for (let slot = 0; slot < 4; slot++) {
      if (!(blend.getComponent(slot) > 0)) continue;
      let node: Object3D | null = mesh.skeleton.bones[joints.getComponent(slot)] ?? null;
      while (node && !influences.has(node)) {
        influences.add(node);
        node = node.parent;
      }
    }
  }
  if (!["LeftFoot", "RightFoot"].every(name =>
    mesh.skeleton.bones.some(bone => bone.name === name && influences.has(bone)))) return null;
  return { vertices, influences };
}

function createSoleHeightProbe(root: Object3D): SoleHeight | null {
  const skin = singleSkin(root);
  // 발과 발끝이 별개인 24관절 인물의 접지만 보정한다. 임의 소품 리그는 건드리지 않는다.
  if (!skin || skin.skeleton.bones.length !== 24) return null;
  const names = new Set(skin.skeleton.bones.map(bone => bone.name));
  if (!["Hips", "Spine02", "headfront", "LeftLeg", "RightLeg", ...footNames].every(name => names.has(name))) return null;
  // 렌더링 중인 복제본이나 여러 인물이 공유하는 원본에 시험 포즈를 적용하지 않는다.
  const copy = clone(root);
  const mesh = singleSkin(copy);
  if (!mesh) return null;
  const soles = collectSoleVertices(mesh);
  if (!soles) return null;
  const controller = createStudioBg3dThreePoseController(copy);
  const keys = new Set(controller.joints.flatMap(joint => {
    const bone = mesh.skeleton.bones[joint.jointIndex];
    return bone && soles.influences.has(bone) ? [joint.key] : [];
  }));
  const frame = new Group().add(copy);
  const vertex = new Vector3();
  const heights = new Map<string, number>();
  return ({ rotation, scale, pose }) => {
    const active = pose?.enabled && pose.weight > 0 ? pose.joints.filter(joint => keys.has(joint.jointKey)) : [];
    const key = JSON.stringify([rotation, scale, active.length ? pose?.weight : 0, active]);
    const cached = heights.get(key);
    if (cached !== undefined) return cached;
    frame.rotation.set(...rotation);
    frame.scale.set(...scale);
    controller.applyFromRestPose(pose);
    frame.updateMatrixWorld(true);
    let min = Infinity;
    for (const index of soles.vertices) {
      mesh.getVertexPosition(index, vertex);
      min = Math.min(min, vertex.applyMatrix4(mesh.matrixWorld).y);
    }
    // 손·얼굴만 편집하거나 프리셋을 다시 선택할 때는 스키닝을 반복하지 않는다.
    if (heights.size >= 24) heights.delete(heights.keys().next().value ?? "");
    if (Number.isFinite(min)) heights.set(key, min);
    return min;
  };
}

/** 원고의 높이를 덮어쓰지 않고 자세가 바꾼 발바닥 높이만 같은 편집에서 상쇄한다. */
export function groundBgCustomModelPose(
  previous: BgCustomModelInstance,
  next: BgCustomModelInstance,
  root?: Object3D,
): BgCustomModelInstance {
  const { constraints, morph } = previous;
  if (!root || previous.parentId || previous.linkedSourceId || previous.locked || previous.animation
    || (constraints?.enabled && (constraints.aims.length || constraints.twoBoneIks.length))
    || (morph?.enabled && morph.targets.length)) return next;
  try {
    let measure = probes.get(root);
    if (measure === undefined) {
      measure = createSoleHeightProbe(root);
      probes.set(root, measure);
    }
    if (!measure) return next;
    const delta = measure(previous) - measure(next);
    const [x, y, z] = next.position;
    const height = y + delta;
    if (!Number.isFinite(height) || Math.abs(height) > 10_000 || Math.abs(delta) < 1e-9) return next;
    return { ...next, position: [x, height, z] };
  } catch {
    // 외부 모델의 손상된 스킨은 해당 원본에서만 자동 접지를 끄고 포즈 편집은 보존한다.
    probes.set(root, null);
    return next;
  }
}
