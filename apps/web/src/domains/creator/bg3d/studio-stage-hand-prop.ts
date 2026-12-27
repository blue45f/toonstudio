import type { Object3D } from "three";

import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { isFiniteVec3, isWithinWorldBounds } from "./studio-bg3d-inference-math";
import {
  readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend, type StudioBg3dModelCacheEntryIdentity,
} from "./studio-bg3d-model-material-variant";
import { resolveStudioBg3dMetricInstanceScale } from "./studio-bg3d-model-metric-policy";
import { calculateStudioBg3dThreeReparentTransform } from "./studio-bg3d-three-hierarchy";
import { planStageHandPropPose, releaseStageArm } from "./studio-stage-hand-prop-pose";
import { readStageGripRig } from "./studio-stage-grip-rig";
import { stageGripShape } from "./studio-stage-grip-shapes";
import { STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { stageLiveSelectionIssue } from "./studio-stage-selection";
import { supportsStageHandGrip } from "./studio-stage-model-identity";

export interface StageHandPropRequest {
  readonly actorId: string;
  readonly actorModelId: string;
  readonly propId: string;
  readonly propModelId: string;
  readonly assetId: string;
  readonly hand: "left" | "right";
  readonly release?: boolean;
}

export type StageGripTarget = Pick<StageHandPropRequest, "actorId" | "actorModelId" | "assetId" | "hand">;

type CacheEntry = StudioBg3dModelCacheEntryIdentity & {
  readonly record: { readonly id: string; readonly contentHash: string };
  readonly root: Object3D;
  readonly normalizationScale?: number;
};

interface HandPropHost extends Pick<StudioBg3dModelImportActionsContext, "physicsRuntimeSourceRef" | "commitImmediateHistoryTransition"> {
  readonly replaceCanonicalDocumentState: (mutation: { customModels: BgCustomModelInstance[] }) => void;
  readonly modelRootCacheRef: { readonly current: ReadonlyMap<string, CacheEntry> };
  readonly backend?: StudioBg3dMaterialBackend | "webgl2";
  readonly readyCloneIds?: ReadonlySet<string>;
  readonly failedCloneIds?: ReadonlySet<string>;
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly blocked: boolean;
}

type GripPlanHost = Omit<HandPropHost, "commitImmediateHistoryTransition" | "replaceCanonicalDocumentState">;

function editable(h: GripPlanHost, model: BgCustomModelInstance, storageId: string) {
  const { id, constraints } = model;
  if (model.modelId !== storageId || !storageId.trim() || model.parentId != null || model.linkedSourceId
    || model.animation || constraints?.enabled && (constraints.aims.length || constraints.twoBoneIks.length)
    || h.readyCloneIds?.has(id) === false || h.failedCloneIds?.has(id) || h.effectivelyVisibleLayerIds?.has(id) === false
    || !isWithinWorldBounds(model.position) || !isFiniteVec3(model.rotation) || !isFiniteVec3(model.scale)
    || !model.scale.every(value => value > 0 && Math.abs(value - model.scale[0]) < 1e-8)) return null;
  const entry = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, storageId, h.backend);
  const root = entry?.root;
  if (!root || !(root.scale.x >= 0.001 && root.scale.x <= 1000) || root.scale.x !== root.scale.y || root.scale.x !== root.scale.z
    || entry.normalizationScale !== undefined && entry.normalizationScale !== root.scale.x
    || root.position.lengthSq() > 1e-12 || Math.abs(root.quaternion.w) < 1 - 1e-8) return null;
  return entry;
}

function samePlacement(before: BgCustomModelInstance, after: BgCustomModelInstance) {
  const near = (a: readonly number[], b: readonly number[]) => a.every((value, i) => Math.abs(value - b[i]) < 1e-7);
  return (before.parentId ?? null) === (after.parentId ?? null) && before.handGrip?.side === after.handGrip?.side
    && near(before.position, after.position) && near(before.rotation, after.rotation) && near(before.scale, after.scale)
    && before.pose?.joints.length === after.pose?.joints.length && (before.pose?.joints.every((joint, i) => {
      const changed = after.pose?.joints[i];
      return changed?.jointKey === joint.jointKey && near(joint.rotationOffset, changed.rotationOffset);
    }) ?? true);
}

/** 물체를 분리할 때는 새로 쥘 수 있는 자세인지와 무관하게 원래 팔만 복원한다. */
export function planStageGripRelease(h: GripPlanHost, propId: string, request?: StageHandPropRequest) {
  if (h.blocked || !h.modelRootCacheRef?.current) return null;
  const live = h.physicsRuntimeSourceRef.current;
  const prop = live.customModels.find(item => item.id === propId);
  const held = prop?.handGrip;
  if (!prop || !held || !prop.parentId) return null;
  const actor = live.customModels.find(item => item.id === prop.parentId);
  if (!actor || actor.id === prop.id || actor.handGrip || [actor, prop].some(model => !model.modelId || model.linkedSourceId
    || h.effectivelyVisibleLayerIds?.has(model.id) === false || h.readyCloneIds?.has(model.id) === false || h.failedCloneIds?.has(model.id))
    || stageLiveSelectionIssue(live, new Set([actor.id, prop.id]))) return null;
  const person = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, actor.modelId, h.backend);
  const object = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, prop.modelId, h.backend);
  const item = heldAsset(object?.record.contentHash);
  if (!person?.root || !supportsStageHandGrip(person.record.contentHash) || !item || request && (
    request.actorId !== actor.id || request.actorModelId !== actor.modelId || request.propId !== prop.id ||
    request.propModelId !== prop.modelId || request.assetId !== item.id || request.hand !== held.side
  )) return null;
  const world = calculateStudioBg3dThreeReparentTransform([...live.customModels, ...live.primitives], prop.id, null);
  const empty = releaseStageArm(person.root, actor, held);
  if (!world || !empty || !isWithinWorldBounds(world.position) || live !== h.physicsRuntimeSourceRef.current) return null;
  const free: BgCustomModelInstance = { ...prop, ...world, parentId: null, handGrip: undefined };
  return [empty, free] as const;
}

// 새로 쥐기와 포즈 변경·배역 교체·분리가 같은 원본과 손 모양을 사용한다.
const handProps = STUDIO_STAGE_VERIFIED_PROP_PACK.flatMap(asset => {
  const shape = stageGripShape(asset.id);
  return shape ? [{ ...shape, hash: "sha256:" + asset.sha256 }] : [];
});

function heldAsset(hash: string | undefined) {
  return handProps.find(item => item.hash === hash);
}

/** 팔·손가락과 소품 위치를 모두 계산한 다음에만 적용한다. 새 소품은 아직 장면에 없을 수 있다. */
export function planStageHandProp(
  h: GripPlanHost, request: StageHandPropRequest, incoming?: BgCustomModelInstance,
): readonly [actor: BgCustomModelInstance, prop: BgCustomModelInstance] | null {
  const { actorId, actorModelId, propId, propModelId, assetId, hand, release } = request;
  if (release) return incoming ? null : planStageGripRelease(h, propId, request);
  if (h.blocked || actorId === propId || (hand !== "left" && hand !== "right") || !h.modelRootCacheRef?.current) return null;
  const live = h.physicsRuntimeSourceRef.current;
  const nodes = [...live.customModels, ...live.primitives];
  if (incoming && (incoming.id !== propId || incoming.handGrip || incoming.parentId
    || nodes.some(model => model.id === propId))) return null;
  if (stageLiveSelectionIssue(live, new Set(incoming ? [actorId] : [actorId, propId]))) return null;
  const actor = live.customModels.find(model => model.id === actorId);
  const prop = incoming ?? live.customModels.find(model => model.id === propId);
  if (!actor || !prop || actor.handGrip || actor.rotation[0] !== 0 || actor.rotation[2] !== 0
    || actor.pose && (!actor.pose.enabled || actor.pose.weight !== 1)) return null;
  // 직접 묶은 그룹에는 손대지 않는다. 두 손에 서로 다른 소품을 들 수 있다.
  for (const node of nodes) {
    if (node.parentId === propId) return null;
    if (node.parentId !== actorId || node.id === propId) continue;
    if (!("handGrip" in node) || !node.handGrip || node.handGrip.side === hand) return null;
  }
  const held = prop.handGrip;
  if (held ? prop.parentId !== actor.id : prop.parentId != null) return null;
  const world = held ? calculateStudioBg3dThreeReparentTransform([actor, prop], prop.id, null) : null;
  if (held && !world) return null;
  const free = world ? { ...prop, ...world, parentId: null, handGrip: undefined } : prop;
  const person = editable(h, actor, actorModelId);
  const object = editable(h, free, propModelId);
  const entry = heldAsset(object?.record.contentHash);
  if (!person || !object || !entry || entry.id !== assetId || !supportsStageHandGrip(person.record.contentHash)) return null;
  const empty = held ? releaseStageArm(person.root, actor, held) : actor;
  if (!empty) return null;

  // 단독 반입 시 2m로 자동 확대된 소품만 원래 크기로 되돌린다.
  const placed = !held && free.scale[0] === 1 && object.root.scale.x > 1.35
    ? { ...free, scale: resolveStudioBg3dMetricInstanceScale("authored-metres", object) } : free;
  const pair = planStageHandPropPose(person.root, empty, placed, entry.kind, hand, object.root.scale.x);
  if (!pair || !isWithinWorldBounds(pair[1].position) || h.physicsRuntimeSourceRef.current !== live) return null;
  // 장면의 부모 좌표로 보관하면 배치·이동·회전·복원에서 소품이 인물을 따라간다.
  const local = calculateStudioBg3dThreeReparentTransform(pair, propId, actorId);
  if (!local || !isWithinWorldBounds(local.position)) return null;
  return [pair[0], { ...pair[1], ...local, parentId: actorId }];
}

type PosePlan<Command> = (models: readonly BgCustomModelInstance[]) => { customModels: BgCustomModelInstance[]; command: Command } | null;

/** 잠그거나 숨긴 소품은 잠시라도 풀지 않는다. 빈손 손가락 외에 손목·몸·배율·가중치까지 같아야 한다. */
function planFreeFingers<Command>(h: GripPlanHost, prop: BgCustomModelInstance, apply: PosePlan<Command>) {
  const live = h.physicsRuntimeSourceRef.current;
  const actor = live.customModels.find(model => model.id === prop.parentId);
  const side = prop.handGrip?.side;
  if (h.blocked || !h.modelRootCacheRef?.current || !actor?.pose?.enabled || actor.pose.weight !== 1 || actor.handGrip || prop.linkedSourceId
    || (side !== "left" && side !== "right") || stageLiveSelectionIssue(live, new Set([actor.id]))) return null;
  const entry = editable(h, actor, actor.modelId);
  if (!entry || !supportsStageHandGrip(entry.record.contentHash)) return null;
  let fingers: Set<string>;
  try {
    const arm = readStageGripRig(entry.root)?.[side === "left" ? "right" : "left"];
    if (!arm) return null;
    fingers = new Set(arm.fingers.flat().map(joint => joint.key));
  } catch {
    // 실제 관절 연결이 불완전하면 이름만으로 빈손을 추측하지 않는다.
    return null;
  }
  const fixed = (model: BgCustomModelInstance) => ({
    ...model, pose: model.pose && { ...model.pose, joints: model.pose.joints.filter(joint => !fingers.has(joint.jointKey)) },
  });
  const plan = apply(live.customModels);
  if (!plan || live !== h.physicsRuntimeSourceRef.current || plan.customModels.length !== live.customModels.length) return null;
  return live.customModels.every((model, i) => model === actor
    ? jsonStructuresEqual(fixed(actor), fixed(plan.customModels[i]))
    : model === plan.customModels[i]) ? plan : null;
}

/** 쥐기 전의 두 팔로 새 포즈를 계산한다. 소품 하나라도 다시 놓을 수 없으면 원래 장면을 유지한다. */
export function planStagePoseWithProps<Command>(
  h: GripPlanHost, actorId: string, apply: PosePlan<Command>,
) {
  const live = h.physicsRuntimeSourceRef.current;
  const props = live.customModels.filter(item => item.parentId === actorId && item.handGrip);
  if (!props.length) return apply(live.customModels);
  if (props.length > 2 || new Set(props.map(prop => prop.handGrip?.side)).size !== props.length) return null;
  if (props.length === 1 && (h.effectivelyVisibleLayerIds?.has(props[0].id) === false ||
    stageLiveSelectionIssue(live, new Set([props[0].id])))) return planFreeFingers(h, props[0], apply);
  let models = live.customModels;
  const working = () => ({ ...h, physicsRuntimeSourceRef: { current: { ...live, customModels: models } } });
  const put = ([actor, prop]: readonly [BgCustomModelInstance, BgCustomModelInstance]) => {
    models = models.map(item => item.id === actor.id ? actor : item.id === prop.id ? prop : item);
  };
  const requests: StageHandPropRequest[] = [];
  for (const prop of props) {
    const pair = planStageGripRelease(working(), prop.id);
    if (!pair || !prop.handGrip) return null;
    const asset = heldAsset(readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, prop.modelId, h.backend)?.record.contentHash);
    if (!asset) return null;
    requests.push({
      actorId, actorModelId: pair[0].modelId, propId: prop.id, propModelId: prop.modelId,
      assetId: asset.id, hand: prop.handGrip.side,
    });
    put(pair);
  }
  const plan = apply(models);
  if (!plan) return null;
  models = plan.customModels;
  const cast = models.filter(model => model.id === actorId);
  if (cast.length !== 1) return null;
  for (const request of requests) {
    // 배역은 같아도 의상과 골격을 제공하는 모델은 새로 바뀔 수 있다.
    const pair = planStageHandProp(working(), { ...request, actorModelId: cast[0].modelId });
    if (!pair) return null;
    put(pair);
  }
  return live === h.physicsRuntimeSourceRef.current ? { ...plan, customModels: [...models] } : null;
}

export function commitStageHandProp(h: HandPropHost, request: StageHandPropRequest): boolean {
  const entry = handProps.find(item => item.id === request.assetId);
  if (!entry || !h.commitImmediateHistoryTransition || !h.replaceCanonicalDocumentState) return false;
  const live = h.physicsRuntimeSourceRef.current;
  const pair = planStageHandProp(h, request);
  if (!pair || h.physicsRuntimeSourceRef.current !== live) return false;
  const [actor, prop] = pair;
  if (live.customModels.every(model => model.id === actor.id ? samePlacement(model, actor)
    : model.id !== prop.id || samePlacement(model, prop))) return true;
  const next = live.customModels.map(model => model.id === actor.id ? actor : model.id === prop.id ? prop : model);
  h.commitImmediateHistoryTransition(live.primitives, next, live.document, createStudioBg3dHistorySnapshot(live), {
    commandId: "studio.bg3d.hand.prop",
    label: request.release ? "손에서 소품 분리" : entry.label,
  });
  h.replaceCanonicalDocumentState({ customModels: next });
  return true;
}
