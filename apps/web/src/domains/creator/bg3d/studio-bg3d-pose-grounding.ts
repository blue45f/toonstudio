import { Group, SkinnedMesh, Vector3, Vector4, type Object3D, type Skeleton } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { isStageFaceLayer } from "./studio-stage-face-binding";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";

type SoleDelta = (before: BgCustomModelInstance, after: BgCustomModelInstance) => number;
const probes = new WeakMap<Object3D, SoleDelta | null>();
const footNames = ["LeftFoot", "LeftToeBase", "RightFoot", "RightToeBase"];

function skinnedMeshes(root: Object3D) {
  const skins: SkinnedMesh[] = [];
  root.traverse(node => { if (node instanceof SkinnedMesh) skins.push(node); });
  return skins;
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
    // 분리형과 인터리브형 속성 모두 정규화와 정점 간격을 반영한 성분을 읽는다.
    joints.set(indices.getX(index), indices.getY(index), indices.getZ(index), indices.getW(index));
    blend.set(weights.getX(index), weights.getY(index), weights.getZ(index), weights.getW(index));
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

function createSoleHeightProbe(root: Object3D): SoleDelta | null {
  const skins = skinnedMeshes(root);
  const skin = skins.length === 1 ? skins[0] : undefined;
  // 일체형 일러스트 인물은 걷기부터 착석까지 실제 밑창 높이가 변한다.
  if (skin && findStageWebtoonSkin(root)) return createPoseDelta(root, skins);
  if (skin) {
    if (skin.skeleton.bones.length !== 24) return null;
    const names = new Set(skin.skeleton.bones.map(bone => bone.name));
    if (!["Hips", "Spine02", "headfront", "LeftLeg", "RightLeg", ...footNames].every(name => names.has(name))) return null;
    return createPoseDelta(root, skins);
  }
  if (!findStageWebtoonSkin(root)) return null;
  // 포즈 ID는 원고에 남지 않는다. 좌우 허벅지와 무릎의 꺾임으로 착석 진입·해제를 구분한다.
  const legs = new Map<string, string>();
  for (const { key, name } of collectStudioBg3dThreeJoints(root)) {
    if (/^mixamorig:?(Left|Right)(UpLeg|Leg)$/u.test(name)) legs.set(key, name);
  }
  const seated = ({ pose }: BgCustomModelInstance) => {
    if (!pose?.enabled || pose.weight <= 0) return false;
    const bent = new Set<string>();
    for (const { jointKey, rotationOffset: [x, , , w] } of pose.joints) {
      const name = legs.get(jointKey);
      if (!name) continue;
      // q와 -q는 같은 회전이다. X축 기준 약 45° 이상 접힌 양쪽 다리만 받는다.
      const sign = name.endsWith("UpLeg") ? -1 : 1;
      if (2 * x * w * sign > Math.SQRT1_2) bent.add(name);
    }
    return bent.size === 4;
  };
  // 서기·표정·손가락 작업에는 복제본을 만들지 않는다.
  let measure: SoleDelta | null | undefined;
  return (before, after) => {
    if (!seated(before) && !seated(after)) return 0;
    if (measure === undefined) measure = createPoseDelta(root, skins);
    return measure?.(before, after) ?? 0;
  };
}

/** 렌더링 중인 복제본이나 여러 인물이 공유하는 원본에 시험 포즈를 적용하지 않는다. */
export function cloneStudioBg3dPoseRig(root: Object3D, skins: readonly SkinnedMesh[] = skinnedMeshes(root)) {
  const copy = clone(root);
  const copies = skinnedMeshes(copy);
  if (copies.length !== skins.length) return null;
  // SkeletonUtils는 옷마다 뼈대를 복제한다. 원래 공유하던 뼈대끼리만 묶어 관절 키와 순서를 유지한다.
  const skeletons = new Map<Skeleton, Skeleton>();
  for (const [index, target] of copies.entries()) {
    const source = skins[index]?.skeleton;
    if (!source) return null;
    const shared = skeletons.get(source);
    if (shared) target.skeleton = shared;
    else skeletons.set(source, target.skeleton);
  }
  return { copy, copies };
}

function createPoseDelta(root: Object3D, skins: readonly SkinnedMesh[]): SoleDelta | null {
  const rig = cloneStudioBg3dPoseRig(root, skins);
  if (!rig) return null;
  const { copy, copies } = rig;
  const webtoon = findStageWebtoonSkin(copy);
  const mesh = skins.length === 1 && !webtoon ? copies[0] : null;
  const soles = mesh && collectSoleVertices(mesh);
  if (!soles && !webtoon) return null;
  const controller = createStudioBg3dThreePoseController(copy);
  const keys = new Set<string>();
  for (const { key, jointIndex, name } of controller.joints) {
    if (webtoon) {
      if (/^mixamorig:?(Hips|(Left|Right)(UpLeg|Leg|Foot|ToeBase))$/u.test(name)) keys.add(key);
    } else {
      const bone = mesh?.skeleton.bones[jointIndex];
      if (bone && soles?.influences.has(bone)) keys.add(key);
    }
  }
  const frame = new Group().add(copy);
  const vertex = new Vector3();
  const heights = new Map<string, number>();
  const measure = ({ rotation, scale, pose }: BgCustomModelInstance) => {
    const active = pose?.enabled && pose.weight > 0 ? pose.joints.filter(joint => keys.has(joint.jointKey)) : [];
    const key = JSON.stringify([rotation, scale, active.length ? pose?.weight : 0, active]);
    const cached = heights.get(key);
    if (cached !== undefined) return cached;
    frame.rotation.set(...rotation);
    frame.scale.set(...scale);
    controller.applyFromRestPose(pose);
    frame.updateMatrixWorld(true);
    let min = webtoon ? measureStageWebtoonSoleY(webtoon) : Infinity;
    if (mesh && soles) {
      for (const index of soles.vertices) {
        mesh.getVertexPosition(index, vertex);
        min = Math.min(min, vertex.applyMatrix4(mesh.matrixWorld).y);
      }
    }
    // 손·얼굴만 편집하거나 프리셋을 다시 선택할 때는 스키닝을 반복하지 않는다.
    if (heights.size >= 24) heights.delete(heights.keys().next().value ?? "");
    if (Number.isFinite(min)) heights.set(key, min);
    return min;
  };
  return (before, after) => measure(before) - measure(after);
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
    || (morph?.enabled && morph.targets.length && !isStageFaceLayer(root, morph))
    || (next.morph !== morph && next.morph?.enabled && next.morph.targets.length && !isStageFaceLayer(root, next.morph))) return next;
  try {
    let measure = probes.get(root);
    if (measure === undefined) {
      measure = createSoleHeightProbe(root);
      probes.set(root, measure);
    }
    if (!measure) return next;
    const delta = measure(previous, next);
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
