import { Group, SkinnedMesh, Vector3, Vector4, type Object3D, type Skeleton } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

import { GALLERY_CURATOR, POTTERY_MENTOR, STAR_ATLAS_KEEPER } from "../contracts/studio-bg3d-attributed-props";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import {
  collectStudioBg3dThreeJoints, collectStudioBg3dThreeMorphTargets, createStudioBg3dThreePoseController,
} from "./studio-background-3d-rig";
import type { StudioBg3dPoseLayer } from "./studio-bg3d-scene-document-types";
import { isStageFaceLayer, STAGE_HERO_FACE_TARGET_COUNT } from "./studio-stage-face-binding";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";

interface SoleProbe {
  delta(before: BgCustomModelInstance, after: BgCustomModelInstance): number;
  unitSoleY?(pose?: StudioBg3dPoseLayer): number;
}
const probes = new WeakMap<Object3D, { workshopVertices: number | undefined; probe: SoleProbe | null }>();
const affectsSole = /^mixamorig:?(Hips|(Left|Right)(UpLeg|Leg|Foot|ToeBase))$/u;
const footNames = ["LeftFoot", "LeftToeBase", "RightFoot", "RightToeBase"];

// 같은 53관절 이름을 쓰는 외부 모델도 있다. 검증된 해시와 원본별 정점 수가 모두 맞아야 한다.
const workshopVerticesByHash = new Map<string, number>([
  [POTTERY_MENTOR.sha256, 38_004], [GALLERY_CURATOR.sha256, 35_618], [STAR_ATLAS_KEEPER.sha256, 35_377],
]);

function matchesWorkshopLegs(mesh: SkinnedMesh, vertices: number) {
  const { bones } = mesh.skeleton;
  if (bones.length !== 53 || mesh.geometry.getAttribute("position")?.count !== vertices) return false;
  const named = new Map(bones.map(bone => [bone.name, bone]));
  const root = named.get("Root"), hips = named.get("Hips");
  if (named.size !== bones.length || !root || !hips || hips.parent !== root) return false;
  for (const side of ["Left", "Right"]) {
    let parent = hips;
    for (const part of ["UpLeg", "Leg", "Foot", "ToeBase"]) {
      const bone = named.get(side + part);
      if (!bone || bone.parent !== parent) return false;
      parent = bone;
    }
  }
  return true;
}

function skinnedMeshes(root: Object3D) {
  const skins: SkinnedMesh[] = [];
  root.traverse(node => { if (node instanceof SkinnedMesh) skins.push(node); });
  return skins;
}

/** 신발의 실제 정점과 그 정점에 영향을 주는 뼈를 원본마다 한 번만 찾는다. */
function collectSoleVertices(mesh: SkinnedMesh, minimumWeight: number) {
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
    let footWeight = 0;
    for (let slot = 0; slot < 4; slot++) {
      const weight = blend.getComponent(slot);
      if (weight > 0 && feet.has(joints.getComponent(slot))) footWeight += weight;
    }
    if (!footWeight || footWeight < minimumWeight) continue;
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

function createSoleHeightProbe(root: Object3D, workshopVertices?: number): SoleProbe | null {
  const skins = skinnedMeshes(root);
  const skin = skins.length === 1 ? skins[0] : undefined;
  if (workshopVertices !== undefined) {
    // 옷과 신발이 하나의 메시다. 발목·발끝이 절반 이상 움직이는 정점만 신발로 본다.
    return skin && matchesWorkshopLegs(skin, workshopVertices) ? createPoseDelta(root, skins, 0.5) : null;
  }
  // 일체형 일러스트 인물은 걷기부터 착석까지 실제 밑창 높이가 변한다.
  if (skin && findStageWebtoonSkin(root)) return createPoseDelta(root, skins);
  if (skin) {
    if (skin.skeleton.bones.length !== 24) return null;
    const names = new Set(skin.skeleton.bones.map(bone => bone.name));
    if (!["Hips", "Spine02", "headfront", "LeftLeg", "RightLeg", ...footNames].every(name => names.has(name))) return null;
    return createPoseDelta(root, skins);
  }
  const body = findStageWebtoonSkin(root)?.body;
  if (!body || skins.some(item => item.skeleton !== body.skeleton)) return null;
  // 한쪽 발만 앞으로 내딛거나 뒤로 물러설 때도 밑창 높이가 변한다. 하체를 쓰지 않는 원고는 복제하지 않는다.
  const keys = new Set(collectStudioBg3dThreeJoints(root).filter(joint => affectsSole.test(joint.name)).map(joint => joint.key));
  const moved = ({ pose }: BgCustomModelInstance) => pose?.enabled && pose.weight > 0
    && pose.joints.some(({ jointKey, rotationOffset: [x, y, z] }) => keys.has(jointKey) && (x !== 0 || y !== 0 || z !== 0));
  let probe: SoleProbe | null | undefined;
  return {
    delta(before, after) {
      if (!moved(before) && !moved(after)) return 0;
      if (probe === undefined) probe = createPoseDelta(root, skins);
      return probe?.delta(before, after) ?? 0;
    },
  };
}

function soleProbe(root: Object3D, workshopVertices?: number) {
  let cached = probes.get(root);
  if (!cached || cached.workshopVertices !== workshopVertices) {
    cached = { workshopVertices, probe: createSoleHeightProbe(root, workshopVertices) };
    probes.set(root, cached);
  }
  return cached.probe;
}

/** 원고의 현재 자세를 읽는다. 수평 회전과 배율을 제외하면 키를 연속으로 바꿔도 같은 밑창 측정값을 쓴다. */
export function workshopUnitSoleY(root: Object3D, verifiedHash: string, pose?: StudioBg3dPoseLayer) {
  const vertices = workshopVerticesByHash.get(verifiedHash);
  return vertices === undefined ? undefined : soleProbe(root, vertices)?.unitSoleY?.(pose);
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

function createPoseDelta(root: Object3D, skins: readonly SkinnedMesh[], minimumFootWeight = 0): SoleProbe | null {
  const rig = cloneStudioBg3dPoseRig(root, skins);
  if (!rig) return null;
  const { copy, copies } = rig;
  const webtoon = findStageWebtoonSkin(copy);
  const mesh = skins.length === 1 && !webtoon ? copies[0] : null;
  const soles = mesh && collectSoleVertices(mesh, minimumFootWeight);
  if (!soles && !webtoon) return null;
  const controller = createStudioBg3dThreePoseController(copy);
  const keys = new Set<string>();
  for (const { key, jointIndex, name } of controller.joints) {
    if (webtoon) {
      if (affectsSole.test(name)) keys.add(key);
    } else {
      const bone = mesh?.skeleton.bones[jointIndex];
      if (bone && soles?.influences.has(bone)) keys.add(key);
    }
  }
  const frame = new Group().add(copy);
  const vertex = new Vector3();
  const heights = new Map<string, number>();
  const measure = ({ rotation, scale, pose }: Pick<BgCustomModelInstance, "rotation" | "scale" | "pose">) => {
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
  return {
    delta: (before, after) => measure(before) - measure(after),
    unitSoleY: pose => measure({ rotation: [0, 0, 0], scale: [1, 1, 1], pose }),
  };
}

/** 기본 인물은 얼굴과 몸·신발이 별도 메시다. 밑창에 변위가 있거나 출처를 모르는 키가 섞이면 보정하지 않는다. */
function canMeasureSole(root: Object3D, morph: BgCustomModelInstance["morph"]) {
  if (!morph?.enabled || !morph.targets.length || isStageFaceLayer(root, morph)) return true;
  const skin = findStageWebtoonSkin(root);
  if (skin?.body.name !== "TS_Body" || [skin.body, ...skin.soles].some(mesh =>
    mesh.geometry.morphAttributes.position?.length)) return false;
  const targets = collectStudioBg3dThreeMorphTargets(root);
  if (targets.length !== STAGE_HERO_FACE_TARGET_COUNT) return false;
  const face = new Set(targets.filter(target => target.name.startsWith("facs:")).map(target => target.key));
  return morph.targets.every(target => face.has(target.targetKey));
}

/** 위치에 이미 반영된 점프 높이를 장면 단위로 읽는다. */
export function stageSoleLift(model: {
  readonly pose?: StudioBg3dPoseLayer;
  readonly scale: readonly [number, number, number];
}): number {
  const { pose, scale } = model;
  return pose?.enabled && pose.soleLift ? pose.soleLift * pose.weight * scale[1] : 0;
}

/** 원고의 높이를 덮어쓰지 않고 자세가 바꾼 발바닥 높이만 같은 편집에서 상쇄한다. */
export function groundBgCustomModelPose(
  previous: BgCustomModelInstance,
  next: BgCustomModelInstance,
  root?: Object3D,
  verifiedHash?: string,
): BgCustomModelInstance {
  const { constraints, morph } = previous;
  if (!root || previous.parentId || previous.linkedSourceId || previous.locked || previous.animation
    || (constraints?.enabled && (constraints.aims.length || constraints.twoBoneIks.length))) return next;
  const workshopVertices = verifiedHash ? workshopVerticesByHash.get(verifiedHash) : undefined;
  try {
    if (!canMeasureSole(root, morph) || (next.morph !== morph && !canMeasureSole(root, next.morph))) return next;
    const probe = soleProbe(root, workshopVertices);
    if (!probe) return next;
    // 다리를 그대로 둬도 강도·활성화에 따라 점프 높이는 달라진다. 밑창 측정 캐시와 분리한다.
    const delta = probe.delta(previous, next) + (stageSoleLift(next) - stageSoleLift(previous));
    const [x, y, z] = next.position;
    const height = y + delta;
    if (!Number.isFinite(height) || Math.abs(height) > 10_000 || Math.abs(delta) < 1e-9) return next;
    return { ...next, position: [x, height, z] };
  } catch {
    // 외부 모델의 손상된 스킨은 해당 원본에서만 자동 접지를 끄고 포즈 편집은 보존한다.
    probes.set(root, { workshopVertices, probe: null });
    return next;
  }
}
