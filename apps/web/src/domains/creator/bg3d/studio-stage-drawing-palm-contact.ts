import { Vector3, type Object3D } from "three";

import { isFiniteVec3 } from "./studio-bg3d-inference-math";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import { normalizeStudioBg3dPoseLayer, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { stageBodyRig } from "./studio-stage-body-rig";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { createStageModelResolver, stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { stagePalmRig, type StagePalmSide } from "./studio-stage-paired-palm";
import { palmSurfaceOverlap } from "./studio-stage-palm-overlap";
import type { StageRecastCache } from "./studio-stage-recast-target";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

type Host = Parameters<typeof createStageModelResolver>[0] & Pick<StudioUnifiedStageHostLike,
  "selectedCustomModel" | "selectedModelCacheEntry" | "selectedModelJoints" | "getCustomModels"
  | "physicsRuntimeSourceRef" | "customModels" | "effectivelyVisibleLayerIds"
> & Partial<Pick<StageRecastCache, "modelRootCacheRef">>;
type Rig = NonNullable<ReturnType<typeof stagePalmRig>>;
type Actor = {
  root: Object3D;
  pose: StudioBg3dPoseLayer;
  position: Vector3;
  yaw: number;
  scale: number;
};
const up = new Vector3(0, 1, 0);

function hand(actor: Actor, rig: Rig, side: StagePalmSide) {
  const prefix = side === "left" ? "LeftHand" : "RightHand";
  const world = (p: Vector3) => p.multiplyScalar(actor.scale).applyAxisAngle(up, actor.yaw).add(actor.position);
  const point = (suffix: string) => world(rig.bone(prefix + suffix).getWorldPosition(new Vector3()));
  rig.apply(actor.pose);
  const middle = point("Middle1");
  const finger = middle.clone().sub(point(""));
  const length = finger.length();
  if (!(finger.y > 0)) return null;
  finger.normalize();
  const palm = finger.clone().cross(point("Index1").sub(point("Pinky1"))).normalize().multiplyScalar(rig[side].side);
  function surface(origin: Vector3, x: Vector3, y: Vector3, z: Vector3) {
    // 같은 원본을 두 번 놓으면 계산용 복제본도 하나다. 각 표면을 읽기 직전에 해당 자세를 적용한다.
    rig.apply(actor.pose);
    const p = new Vector3();
    const points = rig.vertices[side].map(index => {
      world(rig.skin.getVertexPosition(index, p).applyMatrix4(rig.skin.matrixWorld)).sub(origin);
      return new Vector3(p.dot(x), p.dot(y), p.dot(z));
    });
    return { points, faces: rig.vertices.faces[side] };
  }
  return { middle, finger, length, palm, surface };
}

function touching(a: Actor, b: Actor) {
  const first = stagePalmRig(a.root), second = stagePalmRig(b.root);
  if (!first || !second) return false;
  for (const [rig, actor] of [[first, a], [second, b]] as const) {
    const keys = new Set(actor.pose.joints.map(j => j.jointKey));
    if (!keys.has(rig.left.clavicle.key) || !keys.has(rig.right.clavicle.key)) return false;
  }
  for (const side of ["left", "right"] as const) {
    const one = hand(a, first, side), two = hand(b, second, side === "left" ? "right" : "left");
    if (!one || !two) continue;
    // matchDrawingPalms는 두 중지 뿌리를 접촉면의 법선 위에 맞춘다. 손목을 기울인 뒤에도
    // 두 중지는 같은 세로 평면에 있고, 두 손바닥은 엄지 쪽으로 같은 각도만큼 열린다.
    const z = two.middle.clone().sub(one.middle).normalize();
    const x = up.clone().cross(z).normalize();
    if (Math.abs(z.y) > 0.65 || one.palm.dot(z) < 0.8 || two.palm.dot(z) > -0.8
      || Math.abs(one.finger.dot(x)) > 1e-5 || Math.abs(two.finger.dot(x)) > 1e-5
      || Math.abs(one.palm.dot(x) - two.palm.dot(x)) > 1e-5) continue;
    const y = z.clone().cross(x);
    const gap = -palmSurfaceOverlap(
      one.surface(one.middle, x, y, z), two.surface(one.middle, x, y, z.clone().negate()),
    ).peak;
    // 인형을 입힐 때 허용한 간격은 더 큰 손바닥 길이의 1.05~1.95%다.
    const length = Math.max(one.length, two.length);
    if (gap >= length * 0.01 && gap <= length * 0.02) return true;
  }
  return false;
}

// 패널을 스크롤하거나 표정을 바꿀 때마다 손 메시의 삼각형을 다시 대조하지 않는다.
type Measurement = { key: string; contact: boolean };
const measurements = new WeakMap<Object3D, WeakMap<Object3D, Measurement>>();

function contact(a: Actor, b: Actor) {
  const key = JSON.stringify([a.pose, a.position, a.yaw, a.scale, b.pose, b.position, b.yaw, b.scale]);
  const entries = measurements.get(a.root) ?? new WeakMap<Object3D, Measurement>();
  const prior = entries.get(b.root);
  if (prior?.key === key) return prior.contact;
  const result = touching(a, b);
  entries.set(b.root, { key, contact: result });
  measurements.set(a.root, entries);
  return result;
}

/** 인형에 입힌 두 배역은 양쪽 쇄골을 모두 기록한다. 이력과 대화 선택에 의존하지 않고 실제 접촉을 확인한다. */
export function hasDrawingPalmContact(h: Host) {
  const selected = h.selectedCustomModel, cache = h.modelRootCacheRef?.current;
  const id = selected?.modelId;
  if (!selected || !id || !cache || !selected.pose?.enabled || selected.pose.weight !== 1 || !h.selectedModelCacheEntry) return false;
  const keys = new Set(selected.pose.joints.map(j => j.jointKey));
  if (h.selectedModelJoints?.filter(j => j.name.endsWith("Shoulder") && keys.has(j.key)).length !== 2) return false;
  const backend = (["webgl", "webgpu"] as const).find(mode =>
    readStudioBg3dModelCacheEntry(cache, id, mode) === h.selectedModelCacheEntry);
  if (!backend) return false;
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
  const identify = createStageModelResolver(h);
  const read = (model: StudioStageModel): Actor | undefined => {
    const { modelId, position, rotation, scale } = model;
    if (!modelId || !("pose" in model) || model.parentId || model.linkedSourceId || model.handGrip
      || ("animation" in model && model.animation) || ("constraints" in model && model.constraints)
      || ("billboard" in model && model.billboard)
      || h.effectivelyVisibleLayerIds?.has(model.id) === false || !isFiniteVec3(position)
      || !isFiniteVec3(rotation) || rotation[0] || rotation[2] || !isFiniteVec3(scale)
      || !(scale[0] > 0) || scale.some(v => v !== scale[0])) return;
    // 잠긴 상대도 보이는 손은 보호한다. 숨김, 권리 제한, 다른 파일과 미확인 리그는 제외한다.
    const source = identify(model.locked ? { ...model, locked: false } : model);
    const file = h.attachmentByStorageModelIdRef?.current.get(modelId);
    if (source.locked || source.kind !== "character" || !file || file.hash !== source.contentHash
      || !stageWebtoonActorForHash(file.hash)) return;
    const entry = readStudioBg3dModelCacheEntry(cache, modelId, backend);
    if (!entry || entry.record.contentHash !== file.hash || entry.record.byteSize !== file.byteSize || entry.root.parent
      || (entry.normalizationScale !== undefined && entry.normalizationScale !== entry.root.scale.y)) return;
    const pose = normalizeStudioBg3dPoseLayer(model.pose);
    if (!pose?.enabled || pose.weight !== 1) return;
    const root = stageBodyRig(entry.root, file.hash, model.bodyProportions);
    if (!root) return;
    return { root, pose, position: new Vector3(...position), yaw: rotation[1], scale: scale[0] };
  };
  const active = models.find(model => model.id === selected.id && model.modelId === id);
  const a = active && read(active);
  return !!a && models.some(model => {
    if (model.id === selected.id) return false;
    const b = read(model);
    if (!b) return false;
    try {
      return contact(a, b);
    } catch {
      // 불완전한 원본의 관절이나 스킨으로는 자동 접촉을 확정하지 않는다.
      return false;
    }
  });
}
