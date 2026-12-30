import type { Object3D } from "three";

import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { isFiniteVec3, isWithinWorldBounds } from "./studio-bg3d-inference-math";
import {
  readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend, type StudioBg3dModelCacheEntryIdentity,
} from "./studio-bg3d-model-material-variant";
import { resolveStudioBg3dMetricInstanceScale } from "./studio-bg3d-model-metric-policy";
import { DEFAULT_STUDIO_BG3D_POSE_LAYER, normalizeStudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { calculateStudioBg3dThreeReparentTransform } from "./studio-bg3d-three-hierarchy";
import {
  isStageArtworkGripId, isStageArtworkReleaseId, readStageArtworkGrip, readStageArtworkRelease,
} from "./studio-stage-artwork-grip";
import { alignStageArtworkGrip } from "./studio-stage-artwork-grip-geometry";
import { stageBodyRig } from "./studio-stage-body-rig";
import { hasDrawingPalmContact } from "./studio-stage-drawing-palm-contact";
import { planStageHandPropPose, releaseStageArm } from "./studio-stage-hand-prop-pose";
import { readStageGripRig } from "./studio-stage-grip-rig";
import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
import { isStagePoseTarget, stageConstraintsBlockGrip } from "./studio-stage-grip-occupancy";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { stageLiveSelectionIssue } from "./studio-stage-selection";
import { createStageModelResolver, supportsStageHandGrip } from "./studio-stage-model-identity";
import type { StageRecastCache } from "./studio-stage-recast-target";

export interface StageHandPropRequest {
  readonly actorId: string;
  readonly actorModelId: string;
  readonly propId: string;
  readonly propModelId: string;
  readonly assetId: string;
  readonly hand: "left" | "right";
  readonly release?: boolean;
  /** 건네기 직전까지 두 배역의 장면 ID와 실제 원본을 함께 대조한다. */
  readonly passTo?: {
    readonly actorId: string;
    readonly actorModelId: string;
    readonly contentHash: string;
    readonly senderHash: string;
    readonly hand: "left" | "right";
  };
}

export type StageGripTarget = Pick<StageHandPropRequest, "actorId" | "actorModelId" | "assetId" | "hand">;

type CacheEntry = StudioBg3dModelCacheEntryIdentity & {
  readonly record: { readonly id: string; readonly contentHash: string; readonly byteSize?: number };
  readonly root: Object3D;
  readonly normalizationScale?: number;
};

type GripEditor = StageRecastCache & Pick<StudioBg3dModelImportActionsContext, "physicsRuntimeSourceRef">
  & Parameters<typeof isStagePoseTarget>[0] & Parameters<typeof hasDrawingPalmContact>[0]
  & Omit<NonNullable<Parameters<typeof readStageArtworkGrip>[0]>, "modelRootCacheRef">;

interface HandPropHost extends Pick<StudioBg3dModelImportActionsContext, "physicsRuntimeSourceRef" | "commitImmediateHistoryTransition"> {
  readonly replaceCanonicalDocumentState: (mutation: { customModels: BgCustomModelInstance[] }) => void;
  readonly modelRootCacheRef: { readonly current: ReadonlyMap<string, CacheEntry> };
  readonly backend?: StudioBg3dMaterialBackend | "webgl2";
  readonly readyCloneIds?: ReadonlySet<string>;
  readonly failedCloneIds?: ReadonlySet<string>;
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly editingHost?: GripEditor;
  readonly blocked: boolean;
}

type GripPlanHost = Omit<HandPropHost, "commitImmediateHistoryTransition" | "replaceCanonicalDocumentState">;

function editable(h: GripPlanHost, model: BgCustomModelInstance, storageId: string) {
  const { id, constraints } = model;
  if (model.modelId !== storageId || !storageId.trim() || model.parentId != null || model.linkedSourceId
    || model.animation || stageConstraintsBlockGrip(constraints)
    || h.readyCloneIds?.has(id) === false || h.failedCloneIds?.has(id) || h.effectivelyVisibleLayerIds?.has(id) === false
    || !isWithinWorldBounds(model.position) || !isFiniteVec3(model.rotation) || !isFiniteVec3(model.scale)
    || !model.scale.every(value => value > 0 && Math.abs(value - model.scale[0]) < 1e-8)) return null;
  const entry = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, storageId, h.backend);
  const root = entry?.root;
  if (!root || !(root.scale.x >= 0.001 && root.scale.x <= 1000) || root.scale.x !== root.scale.y || root.scale.x !== root.scale.z
    || entry.normalizationScale !== undefined && entry.normalizationScale !== root.scale.x
    || root.position.lengthSq() > 1e-12 || Math.abs(root.quaternion.w) < 1 - 1e-8) return null;
  if (!model.bodyProportions) return entry;
  const rig = stageBodyRig(root, entry.record.contentHash, model.bodyProportions);
  return rig ? { ...entry, root: rig } : null;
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
  return releaseGrip(h, propId, request)?.pair ?? null;
}

function releaseGrip(h: GripPlanHost, propId: string, request?: StageHandPropRequest) {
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
  // 새 쥐기·건네기·자세 재계산은 복원한 연결의 분리 권한을 사용할 수 없다.
  const item = isStageArtworkReleaseId(request?.assetId)
    ? request?.release && !request.passTo && object && selectedGrip(h, request)
    : heldAsset(h, prop, object);
  if (!person?.root || !supportsStageHandGrip(person.record.contentHash) || !item || request && (
    request.actorId !== actor.id || request.actorModelId !== actor.modelId || request.propId !== prop.id ||
    request.propModelId !== prop.modelId || request.assetId !== item.id || request.hand !== held.side
  )) return null;
  const world = calculateStudioBg3dThreeReparentTransform([...live.customModels, ...live.primitives], prop.id, null);
  const rig = stageBodyRig(person.root, person.record.contentHash, actor.bodyProportions);
  const empty = rig && releaseStageArm(rig, actor, held);
  if (!world || !empty || !isWithinWorldBounds(world.position) || live !== h.physicsRuntimeSourceRef.current) return null;
  const free: BgCustomModelInstance = { ...prop, ...world, parentId: null, handGrip: undefined };
  return { pair: [empty, free] as const, assetId: item.id };
}

/** 등록 소품은 기존 목록에서만 판정한다. 원화는 장면의 첨부와 실제로 쓰는 메시가 모두 필요하다. */
function heldAsset(h: GripPlanHost, model: BgCustomModelInstance, object: CacheEntry | undefined, incoming = false) {
  if (!object) return null;
  const catalog = STAGE_GRIP_CATALOG.find(item => item.hash === object.record.contentHash);
  if (catalog) return catalog.kind !== "satchel" || catalog.entry.byteLength === object.record.byteSize ? catalog : null;
  const editor = h.editingHost;
  if (incoming || !editor || editor.modelRootCacheRef?.current !== h.modelRootCacheRef.current
    || readStudioBg3dModelCacheEntry(editor.modelRootCacheRef.current, model.modelId, editor.materialBackend)?.root !== object.root) return null;
  const artwork = readStageArtworkGrip(editor, model);
  if (!artwork || artwork.hash !== object.record.contentHash || artwork.normalizationScale !== object.root.scale.x) return null;
  return { ...artwork, kind: artwork.geometry.kind };
}

/** 팔·손가락과 소품 위치를 모두 계산한 다음에만 적용한다. 새 소품은 아직 장면에 없을 수 있다. */
export function planStageHandProp(
  h: GripPlanHost, request: StageHandPropRequest, incoming?: BgCustomModelInstance,
): readonly [actor: BgCustomModelInstance, prop: BgCustomModelInstance] | null {
  if (request.passTo || h.blocked || !h.modelRootCacheRef?.current) return null;
  if ((isStageArtworkGripId(request.assetId) || isStageArtworkReleaseId(request.assetId))
    && (incoming || !selectedGrip(h, request))) return null;
  return planGrip(h, request, incoming, false);
}

function planGrip(
  h: GripPlanHost, request: StageHandPropRequest, incoming: BgCustomModelInstance | undefined, preserveSize: boolean,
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
  if (!person || !object || !supportsStageHandGrip(person.record.contentHash)) return null;
  const entry = heldAsset(h, free, object, !!incoming);
  if (!entry || entry.id !== assetId) return null;
  const artwork = "geometry" in entry ? entry.geometry : undefined;
  const empty = held ? releaseStageArm(person.root, actor, held) : actor;
  if (!empty) return null;

  // 단독 반입 시 2m로 자동 확대된 소품만 원래 크기로 되돌린다.
  const placed = !artwork && !preserveSize && !held && free.scale[0] === 1 && object.root.scale.x > 1.35
    ? { ...free, scale: resolveStudioBg3dMetricInstanceScale("authored-metres", object) } : free;
  // 손가락은 원화의 쥐는 폭에 맞추고 실제 배율은 그대로 둔다. 부모 좌표로 바꾸기 전에 원점만 맞춘다.
  const pair = planStageHandPropPose(person.root, empty, placed, entry.kind, hand,
    object.root.scale.x * (artwork?.scale ?? 1), artwork?.plate);
  if (!pair || h.physicsRuntimeSourceRef.current !== live) return null;
  const alignment = artwork && alignStageArtworkGrip(artwork, pair[1], placed.scale[0] * object.root.scale.x);
  if (alignment === null) return null;
  const aligned = alignment ? { ...pair[1], ...alignment } : pair[1];
  if (!isWithinWorldBounds(aligned.position)) return null;
  // 장면의 부모 좌표로 보관하면 배치·이동·회전·복원에서 소품이 인물을 따라간다.
  const local = calculateStudioBg3dThreeReparentTransform([pair[0], aligned], propId, actorId);
  if (!local || !isWithinWorldBounds(local.position)) return null;
  return [pair[0], { ...aligned, ...local, parentId: actorId }];
}

type PosePlan<Command> = (models: readonly BgCustomModelInstance[]) => { customModels: BgCustomModelInstance[]; command: Command } | null;

/** 소품이 없는 팔과 시선은 쥔 팔에 영향을 주지 않는다. 저장한 손 모양과 소품 좌표를 그대로 둔다. */
function keepHeldPose(
  h: GripPlanHost, props: readonly BgCustomModelInstance[],
  before: readonly BgCustomModelInstance[], after: BgCustomModelInstance[],
) {
  const live = h.physicsRuntimeSourceRef.current;
  const index = live.customModels.findIndex(model => model.id === props[0].parentId);
  const actor = live.customModels[index];
  if (!actor?.pose?.enabled || actor.pose.weight !== 1 || actor.handGrip || actor.modelId !== after[index]?.modelId
    || before.length !== after.length || before.some((model, i) => i !== index && model !== after[i])
    || stageLiveSelectionIssue(live, new Set([actor.id]))) return null;
  const entry = editable(h, actor, actor.modelId);
  if (!entry || !supportsStageHandGrip(entry.record.contentHash)) return null;
  const independent = new Set<string>();
  try {
    const rig = readStageGripRig(entry.root);
    if (!rig) return null;
    for (const side of ["left", "right"] as const) {
      if (props.some(prop => prop.handGrip?.side === side)) continue;
      for (const key of rig[side].keys) independent.add(key);
    }
    const neck = rig.controller.joints.find(j => /^(?:mixamorig:?)?Neck$/u.test(j.name));
    const head = rig.controller.joints.find(j => /^(?:mixamorig:?)?Head$/u.test(j.name));
    const neckBone = neck && rig.skin.skeleton.bones[neck.jointIndex];
    if (neck && neckBone && head?.parentKey === neck.canonicalKey
      && !neckBone.getObjectById(rig.left.shoulder.bone.id) && !neckBone.getObjectById(rig.right.shoulder.bone.id)) {
      independent.add(neck.canonicalKey);
      independent.add(head.canonicalKey);
    }
  } catch {
    // 실제 관절 연결이 불완전하면 부분 편집으로 간주하지 않는다.
    return null;
  }
  const fixed = (model: BgCustomModelInstance) => {
    const pose = model.pose ?? DEFAULT_STUDIO_BG3D_POSE_LAYER;
    return { ...model, pose: { ...pose, joints: pose.joints.filter(j => !independent.has(j.jointKey)) } };
  };
  if (!jsonStructuresEqual(fixed(before[index]), fixed(after[index]))) return null;
  if (before === live.customModels) return after;

  // 포즈 명령은 쥐기 전의 팔에 한 번만 적용한다. 바뀐 관절만 원고 순서에 맞춰 옮긴다.
  const patch = new Map(after[index].pose?.joints.filter(j => independent.has(j.jointKey)).map(j => [j.jointKey, j] as const));
  const joints = actor.pose.joints.flatMap(joint => {
    if (!independent.has(joint.jointKey)) return [joint];
    const replacement = patch.get(joint.jointKey);
    patch.delete(joint.jointKey);
    return replacement ? [replacement] : [];
  });
  joints.push(...patch.values());
  if (joints.length > 256) return null;
  const pose = normalizeStudioBg3dPoseLayer({ ...actor.pose, joints });
  if (pose?.joints.length !== joints.length) return null;
  const updated = { ...actor, pose };
  return live.customModels.map(model => model === actor ? updated : model);
}

/** 쥐기 전의 두 팔로 새 포즈를 계산한다. 소품 하나라도 다시 놓을 수 없으면 원래 장면을 유지한다. */
export function planStagePoseWithProps<Command>(
  h: GripPlanHost, actorId: string, apply: PosePlan<Command>,
) {
  const live = h.physicsRuntimeSourceRef.current;
  const props = live.customModels.filter(item => item.parentId === actorId && item.handGrip);
  if (!props.length) return apply(live.customModels);
  if (h.blocked || !h.modelRootCacheRef?.current || props.length > 2
    || props.some(prop => prop.linkedSourceId || (prop.handGrip?.side !== "left" && prop.handGrip?.side !== "right"))
    || new Set(props.map(prop => prop.handGrip?.side)).size !== props.length) return null;
  // 잠그거나 숨긴 소품은 잠시라도 풀지 않는다.
  const protectedGrip = props.some(prop => h.effectivelyVisibleLayerIds?.has(prop.id) === false)
    || stageLiveSelectionIssue(live, new Set(props.map(prop => prop.id)));
  let models = live.customModels;
  const working = () => ({ ...h, physicsRuntimeSourceRef: { current: { ...live, customModels: models } } });
  const put = ([actor, prop]: readonly [BgCustomModelInstance, BgCustomModelInstance]) => {
    models = models.map(item => item.id === actor.id ? actor : item.id === prop.id ? prop : item);
  };
  const requests: StageHandPropRequest[] = [];
  for (const prop of protectedGrip ? [] : props) {
    const released = releaseGrip(working(), prop.id);
    if (!released || !prop.handGrip) return null;
    const { pair, assetId } = released;
    requests.push({
      actorId, actorModelId: pair[0].modelId, propId: prop.id, propModelId: prop.modelId,
      assetId, hand: prop.handGrip.side,
    });
    put(pair);
  }
  const plan = apply(models);
  if (!plan || live !== h.physicsRuntimeSourceRef.current) return null;
  const kept = keepHeldPose(h, props, models, plan.customModels);
  if (kept) return { ...plan, customModels: kept };
  if (protectedGrip) return null;
  models = plan.customModels;
  const cast = models.filter(model => model.id === actorId);
  if (cast.length !== 1) return null;
  for (const request of requests) {
    // 배역은 같아도 의상과 골격을 제공하는 모델은 새로 바뀔 수 있다.
    const pair = planGrip(working(), { ...request, actorModelId: cast[0].modelId }, undefined, false);
    if (!pair) return null;
    put(pair);
  }
  return live === h.physicsRuntimeSourceRef.current ? { ...plan, customModels: [...models] } : null;
}

/** 이력이나 대화 상대가 바뀌어도 손맞춤 중인 팔을 소품으로 덮지 않는다. */
function passArmAvailable(h: GripPlanHost, actor: BgCustomModelInstance, root: Object3D) {
  const pose = actor.pose;
  if (!pose) return true;
  if (!pose.enabled || pose.weight !== 1) return false;
  if (!pose.joints.length) return true;
  try {
    const joints = collectStudioBg3dThreeJoints(root);
    const keys = new Set(joints.map(j => j.key));
    if (pose.joints.some(j => !keys.has(j.jointKey)) || highFiveShoulder(joints, pose.joints)) return false;
    const saved = new Set(pose.joints.map(j => j.jointKey));
    if (joints.filter(j => j.name.endsWith("Shoulder") && saved.has(j.key)).length !== 2) return true;
    const editor = h.editingHost;
    const entry = editor && readStudioBg3dModelCacheEntry(editor.modelRootCacheRef.current, actor.modelId, h.backend);
    return !!editor && !!entry && !!editor.attachmentByStorageModelIdRef?.current.get(actor.modelId)
      && !hasDrawingPalmContact({ ...editor, selectedCustomModel: actor, selectedModelCacheEntry: entry, selectedModelJoints: joints });
  } catch {
    // 불완전한 관절 정보로는 두 사람의 손이 떨어져 있는지 확인할 수 없다.
    return false;
  }
}

/** 분리한 중간 상태는 편집기와 이력에 노출하지 않는다. 반대 손과 장면 순서도 유지한다. */
function planPass(h: GripPlanHost, request: StageHandPropRequest) {
  const target = request.passTo;
  if (!target || request.release || h.blocked || target.actorId === request.actorId || target.actorId === request.propId
    || !h.modelRootCacheRef?.current) return null;
  const live = h.physicsRuntimeSourceRef.current;
  const sender = live.customModels.find(model => model.id === request.actorId);
  const receiver = live.customModels.find(model => model.id === target.actorId);
  const item = live.customModels.find(model => model.id === request.propId);
  if (!sender?.pose || !receiver || !item || item.parentId !== sender.id || item.handGrip?.side !== request.hand
    || sender.billboard || receiver.billboard || item.billboard || sender.rotation[0] || sender.rotation[2]
    || stageLiveSelectionIssue(live, new Set([sender.id, receiver.id, item.id]))) return null;
  const editor = h.editingHost;
  if (editor) {
    if (editor.physicsRuntimeSourceRef.current !== live || !isStagePoseTarget(editor, sender)) return null;
    const resolve = createStageModelResolver(editor);
    const a = resolve(sender), b = resolve(receiver), prop = resolve(item);
    if (a.locked || b.locked || prop.locked || a.kind !== "character" || b.kind !== "character"
      || a.contentHash !== target.senderHash || b.contentHash !== target.contentHash
      || prop.propAssetId !== request.assetId
      || prop.contentHash !== readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, item.modelId, h.backend)?.record.contentHash) return null;
  }
  const a = editable(h, sender, request.actorModelId), b = editable(h, receiver, target.actorModelId);
  if (!a || !b || a.record.contentHash !== target.senderHash || b.record.contentHash !== target.contentHash
    || !supportsStageHandGrip(target.senderHash) || !supportsStageHandGrip(target.contentHash)) return null;
  for (const actor of [sender, receiver]) {
    const children = live.customModels.filter(child => child.parentId === actor.id);
    if (live.primitives.some(node => node.parentId === actor.id)
      || children.some(child => !child.handGrip || child.linkedSourceId)
      || new Set(children.map(child => child.handGrip?.side)).size !== children.length) return null;
  }
  if (live.customModels.some(model => model.parentId === receiver.id && model.handGrip?.side === target.hand)
    || !passArmAvailable(h, sender, a.root) || !passArmAvailable(h, receiver, b.root)) return null;
  const released = planStageGripRelease(h, item.id, request);
  if (!released) return null;
  const [empty, free] = released;
  const customModels = live.customModels.map(model => model === sender ? empty : model === item ? free : model);
  const working = { ...h, physicsRuntimeSourceRef: { current: { ...live, customModels } } };
  const pair = planGrip(working, {
    actorId: receiver.id, actorModelId: receiver.modelId, hand: target.hand,
    propId: item.id, propModelId: item.modelId, assetId: request.assetId,
  }, undefined, true);
  return pair && [pair[0], pair[1], empty] as const;
}

function selectedGrip(h: GripPlanHost, request: StageHandPropRequest) {
  const catalog = STAGE_GRIP_CATALOG.find(item => item.id === request.assetId);
  if (catalog) return catalog;
  const editor = h.editingHost;
  const live = h.physicsRuntimeSourceRef.current;
  const releaseOnly = isStageArtworkReleaseId(request.assetId);
  if (!editor || editor.physicsRuntimeSourceRef.current !== live
    || (releaseOnly ? !request.release || !!request.passTo || editor.modelRootCacheRef.current !== h.modelRootCacheRef.current
      : !isStageArtworkGripId(request.assetId))) return null;
  const prop = live.customModels.find(model => model.id === request.propId && model.modelId === request.propModelId);
  if (!prop || prop.billboard) return null;
  // 건네기는 planPass에서 두 배역과 선택을 함께 대조한다.
  if (!request.passTo) {
    const actor = live.customModels.find(model => model.id === request.actorId && model.modelId === request.actorModelId);
    if (!actor || actor.billboard || !isStagePoseTarget(editor, actor)) return null;
    const resolve = createStageModelResolver(editor);
    const person = resolve(actor), item = resolve(prop);
    const rig = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, actor.modelId, h.backend);
    if (!rig || person.locked || person.kind !== "character" || person.contentHash !== rig.record.contentHash
      || item.locked || item.kind !== "prop" || !item.contentHash
      || (releaseOnly ? !("releaseAssetId" in item) || item.releaseAssetId !== request.assetId
        || !isStageArtworkReleaseId(request.assetId, item.contentHash)
        : item.propAssetId !== request.assetId || !isStageArtworkGripId(request.assetId, item.contentHash))
      || !request.release && !passArmAvailable(h, actor, rig.root)) return null;
    if (releaseOnly) {
      const object = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, prop.modelId, h.backend);
      if (!object || object.record.contentHash !== item.contentHash
        || object.root !== readStudioBg3dModelCacheEntry(editor.modelRootCacheRef.current, prop.modelId, editor.materialBackend)?.root) return null;
      return readStageArtworkRelease(editor, prop);
    }
  }
  const artwork = readStageArtworkGrip(editor, prop);
  return artwork?.id === request.assetId ? artwork : null;
}

export function commitStageHandProp(h: HandPropHost, request: StageHandPropRequest): boolean {
  if (h.blocked || !h.modelRootCacheRef?.current || !h.commitImmediateHistoryTransition || !h.replaceCanonicalDocumentState) return false;
  const live = h.physicsRuntimeSourceRef.current;
  const entry = selectedGrip(h, request);
  if (!entry || live !== h.physicsRuntimeSourceRef.current) return false;
  const pair = request.passTo ? planPass(h, request) : planGrip(h, request, undefined, false);
  if (!pair || h.physicsRuntimeSourceRef.current !== live) return false;
  const [actor, prop, sender] = pair;
  if (h.editingHost && (sender || "geometry" in entry || isStageArtworkReleaseId(entry.id))
    && !isStagePoseTarget(h.editingHost, sender ?? actor)) return false;
  if (!sender && live.customModels.every(model => model.id === actor.id ? samePlacement(model, actor)
    : model.id !== prop.id || samePlacement(model, prop))) return true;
  const next = live.customModels.map(model => model.id === actor.id ? actor : model.id === prop.id ? prop
    : sender && model.id === sender.id ? sender : model);
  h.commitImmediateHistoryTransition(live.primitives, next, live.document, createStudioBg3dHistorySnapshot(live), {
    commandId: "studio.bg3d.hand.prop",
    label: sender ? "소품 건네기" : request.release ? "손에서 소품 분리" : entry.label,
  });
  h.replaceCanonicalDocumentState({ customModels: next });
  return true;
}
