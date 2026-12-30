/**
 * 캐릭터와 3D 배경, 소품을 하나의 공간 트리로 관리하고
 * 바닥 착지 · 나란히 정렬 · 마주 보기 · 겹침 분리 · 카메라 프레이밍 · 소켓 부착을 수행한다.
 */
import { isStageHeldArtwork } from "./studio-stage-held-artwork-edit";
import { commitStageFormationOnHost } from "./studio-stage-formation";
import { isStageSupportModel } from "./studio-stage-support-surface";
import { arrangeSceneNodes, sceneArrangementOptions, type SceneArrangementOptions } from "./studio-unified-scene-layout";
import { readSceneSeparation, type SceneSeparation } from "./studio-unified-scene-separation";
import { calculateStudioBg3dThreeReparentTransform } from "./studio-bg3d-three-hierarchy";
import { createStageModelResolver, supportsStageHandGrip } from "./studio-stage-model-identity";
import { isStudioBg3dSceneEditReady } from "./studio-bg3d-scene-edit-readiness";
import {
  addActorToEnsembleStage,
  attachPropToActorJoint,
  buildEnsembleComicLighting,
  createEmptyEnsembleStage,
  evaluateEnsemblePropTransforms,
  type EnsemblePropJointSlot,
  type ResolvedEnsembleComicLighting,
} from "../scene-3d/studio-3d-multi-actor-ensemble";
import { STUDIO_STAGE_CATALOG_PROPS, type StudioStagePropSocketSlot } from "./studio-stage-mcp-prop-catalog";
import { isStageHandProp } from "./studio-stage-grip-shapes";
import { isStageArtworkGripId, isStageArtworkReleaseId } from "./studio-stage-artwork-grip";
import type { StageHandPropRequest } from "./studio-stage-hand-prop";
import { applyStagePose } from "./studio-stage-character-controls";
import { resolveStageHumanoidJointMap, stageEulerDegreesToQuaternion } from "./studio-stage-pose-presets";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type UnifiedSceneNodeKind = "root" | "group" | "environment" | "character" | "prop";
export type UnifiedSceneLayoutAction = "ground-floor" | "side-by-side" | "face-each-other" | "bounding-separation" | "camera-fit";
export type Vec3 = readonly [number, number, number];
export interface UnifiedSceneSocketBinding { readonly actorId: string; readonly socketSlot: StudioStagePropSocketSlot; readonly propAssetId?: string; readonly localOffsetMeters: Vec3; }
export interface UnifiedSceneGraphNode {
  readonly id: string; readonly parentId: string | null; readonly kind: UnifiedSceneNodeKind; readonly label: string;
  readonly sourceType: "virtual" | "primitive" | "customModel" | "sharedCharacter";
  readonly position: Vec3; readonly rotationY: number; readonly scale: Vec3; readonly halfExtents: Vec3;
  readonly locked?: boolean; readonly visible?: boolean;
  readonly contentHash?: string | null;
  readonly releaseAssetId?: string;
  readonly gripSide?: "left" | "right";
  readonly propAssetId?: string; readonly socketBinding?: UnifiedSceneSocketBinding; readonly childIds: readonly string[];
}
export interface UnifiedSceneGraphTree {
  readonly rootId: "stage-root"; readonly nodes: Readonly<Record<string, UnifiedSceneGraphNode>>;
  readonly environmentIds: readonly string[]; readonly characterIds: readonly string[]; readonly propIds: readonly string[];
  readonly propCatalogCount: number; readonly overlapCount: number;
  readonly separation?: SceneSeparation;
}
export interface UnifiedSceneLayoutPatch { readonly nodeId: string; readonly sourceType: "customModel" | "sharedCharacter"; readonly position: Vec3; readonly rotationY?: number; }
export interface UnifiedSceneLayoutResult {
  readonly ok: boolean; readonly action: UnifiedSceneLayoutAction; readonly patches: readonly UnifiedSceneLayoutPatch[];
  readonly cameraFit?: { readonly target: Vec3; readonly position: Vec3; readonly fovDegrees: number; readonly orthoHalfHeight: number; readonly cameraPresetId: "front" | "threeQuarter" };
  readonly lighting?: ResolvedEnsembleComicLighting; readonly overlapCountAfter: number; readonly summaryKo: string; readonly summaryEn: string;
}

const r3 = (v: number): number => Math.round((Number.isFinite(v) ? v : 0) * 1000) / 1000;
const propCatalog = new Map(STUDIO_STAGE_CATALOG_PROPS.map((entry) => [entry.id, entry]));

function validPosition(value: Vec3) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

function editingBlocked(host: StudioUnifiedStageHostLike) {
  return !isStudioBg3dSceneEditReady({
    open: host.open ?? true,
    modelRenderer: "modelRenderer" in host ? host.modelRenderer : true,
    isRestoringScene: host.isRestoringScene ?? false,
    dollyZoom: host.dollyZoom,
  }) || !!(host.isCapturing || host.captureInFlightRef?.current || host.isBatchRenderingShots
    || host.physicsInteractionLocked || host.isTransforming || host.isUploadingModel
    || host.applyingTemplateId || host.deletingModelId);
}

function compatibleSlot(expected?: StudioStagePropSocketSlot, requested?: StudioStagePropSocketSlot) {
  if (!expected || expected === "deskSurface" || expected === "floorSnap") return false;
  return requested === expected || (expected === "leftHand" || expected === "rightHand")
    && (requested === "leftHand" || requested === "rightHand");
}

function extentsFor(kind: UnifiedSceneNodeKind, scale: Vec3, slot?: StudioStagePropSocketSlot): Vec3 {
  if (kind === "character") return [r3(0.24 * scale[0]), r3(0.85 * scale[1]), r3(0.18 * scale[2])];
  if (kind === "environment") return [r3(0.6 * scale[0]), r3(0.5 * scale[1]), r3(0.6 * scale[2])];
  if (slot === "floorSnap" || slot === "deskSurface") return [r3(0.36 * scale[0]), r3(0.38 * scale[1]), r3(0.28 * scale[2])];
  return [r3(0.16 * scale[0]), r3(0.2 * scale[1]), r3(0.16 * scale[2])];
}
function toEnsembleSlot(slot: StudioStagePropSocketSlot): EnsemblePropJointSlot {
  if (slot === "leftHand" || slot === "leftForearm") return "leftHand";
  if (slot === "rightHand") return "rightHand";
  if (slot === "backSpine") return "back";
  return slot === "headCrown" || slot === "headForehead" ? "head" : "hips";
}
function toPropCategory(id: string): "sword" | "cup" | "phone" | "bag" | "generic" {
  if (/sword|katana|wand/iu.test(id)) return "sword";
  if (/coffee|cup|mug/iu.test(id)) return "cup";
  if (/smartphone/iu.test(id)) return "phone";
  return /backpack|guitar/iu.test(id) ? "bag" : "generic";
}
function aabbOverlap(a: UnifiedSceneGraphNode, b: UnifiedSceneGraphNode): { readonly x: number; readonly z: number } | null {
  const ox = Math.min(a.position[0] + a.halfExtents[0], b.position[0] + b.halfExtents[0]) - Math.max(a.position[0] - a.halfExtents[0], b.position[0] - b.halfExtents[0]);
  const oy = Math.min(a.position[1] + a.halfExtents[1] * 2, b.position[1] + b.halfExtents[1] * 2) - Math.max(a.position[1], b.position[1]);
  const oz = Math.min(a.position[2] + a.halfExtents[2], b.position[2] + b.halfExtents[2]) - Math.max(a.position[2] - a.halfExtents[2], b.position[2] - b.halfExtents[2]);
  return ox > 1e-4 && oy > 1e-4 && oz > 1e-4 ? { x: ox, z: oz } : null;
}
function countOverlaps(nodes: Readonly<Record<string, UnifiedSceneGraphNode>>, ids: readonly string[]): number {
  let count = 0;
  for (let i = 0; i < ids.length; i += 1) {
    const a = nodes[ids[i]!];
    if (!a || a.socketBinding || a.gripSide || a.visible === false) continue;
    for (let j = i + 1; j < ids.length; j += 1) {
      const b = nodes[ids[j]!];
      if (b && b.visible !== false && !b.socketBinding && !b.gripSide && aabbOverlap(a, b)) count += 1;
    }
  }
  return count;
}

function currentModels(host: StudioUnifiedStageHostLike) {
  return host.getCustomModels?.() ?? host.physicsRuntimeSourceRef?.current?.customModels ?? host.customModels ?? [];
}

/** 원화는 현재 장면에서 다시 확인한 해시로만 손에 연결한다. 일반 소켓의 등록 목록에는 넣지 않는다. */
export function isStageGripNode(node: Pick<UnifiedSceneGraphNode, "propAssetId" | "contentHash">): boolean {
  return isStageHandProp(node.propAssetId) || (!!node.contentHash && isStageArtworkGripId(node.propAssetId, node.contentHash));
}

export function isStageReleaseOnlyNode(node: UnifiedSceneGraphNode) {
  return node.kind === "prop" && node.sourceType === "customModel" && !node.propAssetId
    && !!node.contentHash && isStageArtworkReleaseId(node.releaseAssetId, node.contentHash);
}

/** 현재 3D 스테이지 호스트 상태를 단일 통합 씬 그래프 트리로 투영한다. */
export function buildUnifiedSceneGraphTree(
  host: StudioUnifiedStageHostLike,
  socketBindings: Readonly<Record<string, UnifiedSceneSocketBinding>> = {},
  models = currentModels(host),
): UnifiedSceneGraphTree {
  const nodes: Record<string, UnifiedSceneGraphNode> = Object.create(null);
  const [environmentIds, characterIds, propIds] = [[] as string[], [] as string[], [] as string[]];
  const shared = host.sharedCharacters ?? [];
  const resolve = createStageModelResolver(host);
  const used = new Set(["group:characters", "group:props", "group:environments", "stage-root"]);
  const invalid = new Set<string>();
  for (const prim of host.primitives ?? []) {
    const id = `prim:${prim.id}`;
    used.add(id);
    environmentIds.push(id);
    nodes[id] = { id, parentId: "group:environments", kind: "environment", label: prim.name || "배경 도형", sourceType: "primitive", position: [0, 0, 0], rotationY: 0, scale: [1, 1, 1], halfExtents: [0.5, 0.5, 0.5], locked: true, childIds: [] };
  }
  // 같은 인스턴스 ID가 원고와 장면 양쪽에 있으면 어느 쪽도 다른 쪽으로 바꿔치기하지 않는다.
  for (const id of [...models.map((model) => model.id), ...shared.map((character) => character.elementId)]) {
    if (!id?.trim() || id !== id.trim() || used.has(id) || Object.hasOwn(Object.prototype, id)) invalid.add(id);
    used.add(id);
  }
  for (const model of models) {
    if (invalid.has(model.id)) continue;
    const identity = resolve(model);
    const kind = isStageSupportModel(host, model) ? "environment" : identity.kind;
    const propAssetId = kind === "prop" ? identity.propAssetId : undefined;
    const visible = model.visible !== false && (!(host.effectivelyVisibleLayerIds instanceof Set) || host.effectivelyVisibleLayerIds.has(model.id));
    // 일반 자식의 좌표는 부모 기준이다. 아래에서 검증하는 손 소품만 별도로 처리한다.
    const unknownParent = Boolean(model.parentId) !== Boolean(model.handGrip);
    const locked = identity.locked || kind === "environment" || !visible || unknownParent || isStageHeldArtwork(host, model.id);
    const propEntry = propAssetId ? propCatalog.get(propAssetId) : undefined;
    const scale = model.scale ?? [1, 1, 1];
    const position = model.position ?? [0, 0, 0];
    const rotationY = model.rotation?.[1] ?? 0;
    if (!validPosition(position) || !validPosition(scale) || scale.some((value) => value <= 0) || !Number.isFinite(rotationY)) continue;
    const parentId = kind === "character" ? "group:characters" : kind === "environment" ? "group:environments" : "group:props";
    (kind === "character" ? characterIds : kind === "environment" ? environmentIds : propIds).push(model.id);
    nodes[model.id] = {
      id: model.id, parentId, kind, label: model.name || propEntry?.labelKo || "3D 모델", sourceType: "customModel",
      position, rotationY, scale, locked, visible,
      halfExtents: extentsFor(kind, scale, propEntry?.socketBinding?.slot), propAssetId, contentHash: identity.contentHash, childIds: [],
      ...("releaseAssetId" in identity && { releaseAssetId: identity.releaseAssetId }),
    };
  }
  for (const sc of shared) {
    const id = sc.elementId;
    if (invalid.has(id) || !sc.stageTransform || !validPosition(sc.stageTransform.position)
      || !Number.isFinite(sc.stageTransform.rotationY)) continue;
    const status = host.sharedCharacterStatuses?.[sc.runtimeKey];
    const locked = !!(sc.locked || host.frozenCut || host.sharedStageUpdateBlockedReason
      || sc.compatibility?.previewOmissions.length || host.sharedCharacterCaptureElementIds?.includes(id) === false
      || host.sharedCharacterStatuses && status !== "ready" || !sc.runtimeKey || !sc.placementHash);
    characterIds.push(id);
    nodes[id] = {
      id, parentId: "group:characters", kind: "character", label: sc.label || "캐릭터", sourceType: "sharedCharacter",
      ...sc.stageTransform, scale: [1, 1, 1], halfExtents: [0.24, 0.85, 0.18], locked, childIds: [],
    };
  }
  // 손 소품의 원고 좌표는 부모 인물 기준이다. 화면 구도는 월드 좌표를 사용하고 정렬은 부모만 옮긴다.
  const sources = new Map(models.map(model => [model.id, model]));
  // 잠긴 소품은 인물 전체의 이동을 막지만 반대편 손의 분리까지 막아서는 안 된다.
  const pinnedActors = new Set<string>();
  for (const model of models) {
    if (!model.handGrip || !model.parentId) continue;
    const prop = nodes[model.id], actor = nodes[model.parentId];
    const parent = sources.get(model.parentId);
    if (!prop || prop.kind !== "prop" || !actor || actor.kind !== "character" || !parent
      || !(isStageGripNode(prop) || isStageReleaseOnlyNode(prop))) {
      if (prop) nodes[prop.id] = { ...prop, locked: true };
      continue;
    }
    const world = calculateStudioBg3dThreeReparentTransform([
      { ...actor, parentId: null, rotation: parent.rotation ?? [0, 0, 0] },
      { ...prop, parentId: actor.id, rotation: model.rotation ?? [0, 0, 0] },
    ], model.id, null);
    if (!world) {
      nodes[prop.id] = { ...prop, locked: true };
      continue;
    }
    nodes[prop.id] = { ...prop, parentId: actor.id, gripSide: model.handGrip.side, position: world.position,
      rotationY: world.rotation[1], scale: world.scale, visible: prop.visible !== false && actor.visible !== false,
      locked: prop.locked || actor.locked };
    if (model.locked) pinnedActors.add(actor.id);
    nodes[actor.id] = { ...actor, childIds: [...actor.childIds, prop.id] };
  }
  for (const id of pinnedActors) nodes[id] = { ...nodes[id], locked: true };
  // 다시 연 장면의 누락된 인물·교체된 소품에 이전 연결이 남지 않도록 양 끝을 확인한다.
  for (const id of propIds) {
    const prop = nodes[id];
    const binding = socketBindings[id];
    if (!prop?.propAssetId || prop.gripSide || !binding || binding.propAssetId !== prop.propAssetId) continue;
    const actor = nodes[binding.actorId];
    const socket = propCatalog.get(prop.propAssetId)?.socketBinding;
    if (actor?.kind !== "character" || !socket || !compatibleSlot(socket.slot, binding.socketSlot)
      || !validPosition(binding.localOffsetMeters)
      || socket.localOffsetMeters.some((offset, index) => offset !== binding.localOffsetMeters[index])) continue;
    nodes[id] = { ...prop, parentId: actor.id, socketBinding: binding };
    nodes[actor.id] = { ...actor, locked: actor.locked || prop.locked, childIds: [...actor.childIds, id] };
  }
  const makeGroup = (id: string, label: string, childIds: readonly string[]): UnifiedSceneGraphNode => ({ id, parentId: "stage-root", kind: "group", label, sourceType: "virtual", position: [0, 0, 0], rotationY: 0, scale: [1, 1, 1], halfExtents: [0, 0, 0], childIds });
  nodes["group:environments"] = makeGroup("group:environments", "3D 배경", environmentIds);
  nodes["group:characters"] = makeGroup("group:characters", "캐릭터", characterIds);
  nodes["group:props"] = makeGroup("group:props", "소품", propIds.filter((id) => !nodes[id]?.socketBinding && !nodes[id]?.gripSide));
  nodes["stage-root"] = { id: "stage-root", parentId: null, kind: "root", label: "통합 3D 스테이지", sourceType: "virtual", position: [0, 0, 0], rotationY: 0, scale: [1, 1, 1], halfExtents: [0, 0, 0], childIds: ["group:environments", "group:characters", "group:props"] };
  // 구도나 소켓만 읽는 작업은 좌판을 측정하지 않는다. 한 번의 분리 계산과 겹침 집계는 같은 경계를 쓴다.
  let separation: SceneSeparation | undefined;
  const spacing = () => separation ??= characterIds.length
    ? readSceneSeparation(host, models, nodes) : { bounds: {} };
  let overlaps: number | undefined;
  return {
    rootId: "stage-root", nodes, environmentIds, characterIds, propIds, propCatalogCount: STUDIO_STAGE_CATALOG_PROPS.length,
    get separation() { return spacing(); },
    get overlapCount() { return overlaps ??= countOverlaps({ ...nodes, ...spacing().bounds }, [...characterIds, ...propIds]); },
  };
}

interface ActorPlacement { readonly pos: Vec3; readonly yaw: number }

function actorPose(actor: UnifiedSceneGraphNode, next?: ActorPlacement) {
  return {
    id: actor.id, labelKo: actor.label, rootPosition: next?.pos ?? actor.position,
    yawRad: next?.yaw ?? actor.rotationY, heightM: r3(actor.halfExtents[1] * 2), jointWorldOffsets: {},
  };
}

/** 개별 캐릭터의 연결은 조명 미리보기 인원 제한과 무관하게 계산한다. */
function attachedPosition(
  actor: UnifiedSceneGraphNode, prop: UnifiedSceneGraphNode, binding: UnifiedSceneSocketBinding, next?: ActorPlacement,
): Vec3 | null {
  const added = addActorToEnsembleStage(createEmptyEnsembleStage(), actorPose(actor, next));
  if (!added.ok) return null;
  const stage = attachPropToActorJoint(added.stage, {
    propId: prop.id, actorId: actor.id, labelKo: prop.label, jointSlot: toEnsembleSlot(binding.socketSlot),
    localOffsetM: binding.localOffsetMeters, propCategory: toPropCategory(binding.propAssetId ?? prop.id),
  });
  const pos = evaluateEnsemblePropTransforms(stage)[0]?.worldPosition;
  return pos && validPosition(pos) ? [r3(pos[0]), r3(pos[1]), r3(pos[2])] : null;
}

/** 두 사람만 돌리는 정밀 편집도 연결한 가방과 소품을 같은 이력으로 옮긴다. */
export function stageDialogueHostWithAccessories(
  host: StudioUnifiedStageHostLike, bindings: Readonly<Record<string, UnifiedSceneSocketBinding>>,
): StudioUnifiedStageHostLike {
  if (!Object.keys(bindings).length) return host;
  return {
    ...host,
    withStageAccessories(placements, models) {
      const tree = buildUnifiedSceneGraphTree(host, bindings, models);
      const result = [...placements];
      for (const patch of placements) {
        const actor = tree.nodes[patch.nodeId];
        if (actor?.kind !== "character") continue;
        if (actor.locked || actor.visible === false || actor.sourceType !== patch.sourceType) return null;
        const next = { pos: patch.position, yaw: patch.rotationY ?? actor.rotationY };
        for (const id of actor.childIds) {
          const prop = tree.nodes[id];
          if (!prop?.socketBinding) continue;
          if (prop.locked || prop.visible === false) return null;
          const position = attachedPosition(actor, prop, prop.socketBinding, next);
          if (!position) return null;
          result.push({ nodeId: id, sourceType: "customModel", position, rotationY: next.yaw });
        }
      }
      return result;
    },
  };
}

function buildEnsembleSync(tree: UnifiedSceneGraphTree, nextActors: ReadonlyMap<string, ActorPlacement>) {
  let stage = createEmptyEnsembleStage("drama-soft");
  const patches: UnifiedSceneLayoutPatch[] = [];
  for (const actorId of tree.characterIds) {
    const actor = tree.nodes[actorId];
    if (!actor || actor.visible === false) continue;
    const next = nextActors.get(actorId);
    const added = addActorToEnsembleStage(stage, actorPose(actor, next));
    if (added.ok) stage = added.stage;
    if (actor.locked || !next || (actor.sourceType !== "customModel" && actor.sourceType !== "sharedCharacter")) continue;
    patches.push({ nodeId: actorId, sourceType: actor.sourceType, position: next.pos, rotationY: next.yaw });
    for (const id of actor.childIds) {
      const prop = tree.nodes[id];
      if (!prop?.socketBinding || prop.locked || prop.sourceType !== "customModel") continue;
      const position = attachedPosition(actor, prop, prop.socketBinding, next);
      if (position) patches.push({ nodeId: id, sourceType: "customModel", position, rotationY: next.yaw });
    }
  }
  return { patches, lighting: buildEnsembleComicLighting(stage) };
}

function applyModelPos(host: StudioUnifiedStageHostLike, id: string, pos: Vec3, yaw?: number, before?: UnifiedSceneGraphNode): boolean {
  const update = host.updateCustomModelTransform;
  if (!update) return false;
  for (const axis of [0, 1, 2] as const) {
    if (before?.position[axis] === pos[axis]) continue;
    const accepted: unknown = update(id, "position", axis, pos[axis]);
    if (accepted === false) return false;
  }
  const rotated: unknown = yaw === undefined || before?.rotationY === yaw || update(id, "rotation", 1, yaw);
  return rotated !== false;
}

function projectedOverlaps(tree: UnifiedSceneGraphTree, patches: readonly UnifiedSceneLayoutPatch[]) {
  const bounds = tree.separation?.bounds;
  const nodes = { ...tree.nodes, ...(patches.some(patch => bounds?.[patch.nodeId]) ? {} : bounds) };
  for (const patch of patches) {
    const before = nodes[patch.nodeId];
    if (before) nodes[patch.nodeId] = { ...before, position: patch.position };
  }
  return countOverlaps(nodes, [...tree.characterIds, ...tree.propIds]);
}

function noLayout(tree: UnifiedSceneGraphTree, action: UnifiedSceneLayoutAction, summaryKo: string, summaryEn: string): UnifiedSceneLayoutResult {
  return { ok: false, action, patches: [], overlapCountAfter: tree.overlapCount, summaryKo, summaryEn };
}

function planBoundingSeparation(tree: UnifiedSceneGraphTree, visibleIds: readonly string[]): UnifiedSceneLayoutResult {
  const issue = tree.separation?.issue;
  if (issue) return noLayout(tree, "bounding-separation", issue.ko, issue.en);
  const work = { ...tree.nodes, ...tree.separation?.bounds };
  const freeIds = visibleIds.filter((id) => work[id]?.visible !== false && !work[id]?.socketBinding && !work[id]?.gripSide);
  function shift(node: UnifiedSceneGraphNode, axis: 0 | 2, offset: number) {
    if (node.locked) return;
    const position: [number, number, number] = [...node.position];
    position[axis] = r3(position[axis] + offset);
    work[node.id] = { ...node, position };
  }
  for (let iter = 0; iter < 24; iter += 1) {
    let moved = false;
    for (let i = 0; i < freeIds.length; i += 1) {
      for (let j = i + 1; j < freeIds.length; j += 1) {
        const [a, b] = [work[freeIds[i]!]!, work[freeIds[j]!]!];
        if (a.locked && b.locked) continue;
        const hit = aabbOverlap(a, b);
        if (!hit) continue;
        moved = true;
        const axis = hit.x <= hit.z ? 0 : 2;
        const delta = b.position[axis] - a.position[axis];
        const distance = a.halfExtents[axis] + b.halfExtents[axis] + 0.08 - Math.abs(delta);
        const offset = (delta >= 0 ? distance : -distance) / (a.locked || b.locked ? 1 : 2);
        shift(a, axis, -offset);
        shift(b, axis, offset);
      }
    }
    if (!moved) break;
  }
  const actorMap = new Map<string, ActorPlacement>();
  const propPatches: UnifiedSceneLayoutPatch[] = [];
  for (const id of freeIds) {
    const node = work[id];
    if (!node || node.locked || node === tree.nodes[id]) continue;
    if (node.kind === "character") actorMap.set(id, { pos: node.position, yaw: node.rotationY });
    else propPatches.push({ nodeId: id, sourceType: "customModel", position: node.position });
  }
  const synced = buildEnsembleSync(tree, actorMap);
  const patches = [...synced.patches, ...propPatches];
  const overlapCountAfter = projectedOverlaps(tree, patches);
  if (!patches.length && !overlapCountAfter) return {
    ok: true, action: "bounding-separation", patches, lighting: synced.lighting, overlapCountAfter,
    summaryKo: "띄워야 할 겹침이 없어요.", summaryEn: "No overlapping objects need to move.",
  };
  if (!patches.length && overlapCountAfter) return noLayout(tree, "bounding-separation",
    "잠긴 개체끼리 겹쳐 있어요. 한쪽의 잠금을 풀어 주세요.", "Unlock one of the overlapping objects first.");
  return {
    ok: true, action: "bounding-separation", patches, lighting: synced.lighting, overlapCountAfter,
    summaryKo: `겹침을 정리했어요. 남은 겹침은 ${overlapCountAfter}건이에요.`,
    summaryEn: `Separated overlapping bounds (${overlapCountAfter} remaining).`,
  };
}

/** 통합 3D 씬 그래프의 공간 배치와 프레이밍을 계획한다. */
export function planUnifiedSceneLayoutAction(
  tree: UnifiedSceneGraphTree, action: UnifiedSceneLayoutAction,
  options: SceneArrangementOptions & { readonly currentFovDeg?: number; readonly aspectRatio?: number } = {},
): UnifiedSceneLayoutResult {
  const visibleIds = [...tree.characterIds, ...tree.propIds].filter(id => tree.nodes[id]?.visible !== false);
  const movable = (id: string) => !tree.nodes[id]?.locked && tree.nodes[id]?.visible !== false;
  const actorIds = tree.characterIds.filter(movable);
  const freeProps = tree.propIds.filter((id) => movable(id) && !tree.nodes[id]?.socketBinding && !tree.nodes[id]?.gripSide);
  if (action !== "camera-fit" && !actorIds.length && !freeProps.length) {
    return noLayout(tree, action, "편집할 수 있는 인물이나 소품을 먼저 배치하거나 잠금을 풀어 주세요.",
      "Place or unlock a visible character or prop first.");
  }
  if (action === "ground-floor" || action === "side-by-side" || action === "face-each-other") {
    if (action === "face-each-other" && actorIds.length < 2) return noLayout(tree, action,
      "마주 보게 정렬하려면 잠금이 풀린 인물이 2명 이상 필요해요.", "Place at least 2 unlocked characters to align face-to-face.");
    const placements = arrangeSceneNodes(actorIds.map(id => tree.nodes[id]), freeProps.map(id => tree.nodes[id]), action, options);
    if (!placements) return noLayout(tree, action,
      "현재 위치를 확인할 수 없어요. 장면이 준비된 뒤 다시 시도해 주세요.", "Wait for the scene to finish loading and try again.");
    const synced = buildEnsembleSync(tree, placements);
    const patches = [...synced.patches];
    for (const id of freeProps) {
      const next = placements.get(id);
      if (next) patches.push({ nodeId: id, sourceType: "customModel", position: next.pos, rotationY: next.yaw });
    }
    const count = placements.size;
    const result = { ok: true, action, patches, lighting: synced.lighting, overlapCountAfter: projectedOverlaps(tree, patches) };
    if (action === "ground-floor") return {
      ...result,
      summaryKo: count ? `${count}개 개체를 바닥에 놓았어요.` : "이미 모두 바닥에 닿아 있어요.",
      summaryEn: count ? `Grounded ${count} objects.` : "All objects are already on the floor.",
    };
    if (action === "face-each-other") return {
      ...result,
      summaryKo: `인물 ${count}명이 마주 보도록 배치했어요.`, summaryEn: `Arranged ${count} characters face-to-face.`,
    };
    return {
      ...result,
      summaryKo: `인물 ${actorIds.length}명과 소품 ${freeProps.length}개를 나란히 정렬했어요.`,
      summaryEn: `Aligned ${actorIds.length} characters and ${freeProps.length} props.`,
    };
  }
  if (action === "bounding-separation") return planBoundingSeparation(tree, visibleIds);
  const active = visibleIds.map((id) => tree.nodes[id]).filter((n): n is UnifiedSceneGraphNode => Boolean(n));
  if (!active.length) return noLayout(tree, action, "화면에 맞출 인물이나 소품이 없어요.", "There are no visible characters or props to frame.");
  const minX = Math.min(...active.map((n) => n.position[0] - n.halfExtents[0]));
  const maxX = Math.max(...active.map((n) => n.position[0] + n.halfExtents[0]));
  const minY = Math.min(...active.map((n) => n.position[1]));
  const maxY = Math.max(...active.map((n) => n.position[1] + n.halfExtents[1] * 2));
  const minZ = Math.min(...active.map((n) => n.position[2] - n.halfExtents[2]));
  const maxZ = Math.max(...active.map((n) => n.position[2] + n.halfExtents[2]));
  const target: Vec3 = [r3((minX + maxX) / 2), r3((minY + maxY) / 2), r3((minZ + maxZ) / 2)];
  const aspect = Math.max(0.1, options.aspectRatio ?? 1);
  const halfHeight = Math.max(0.35, (maxX - minX) / aspect, maxY - minY) * 0.6;
  const fov = Math.max(28, Math.min(54, options.currentFovDeg ?? 42));
  const dist = halfHeight / Math.tan((fov * Math.PI) / 360);
  return {
    ok: true, action, patches: [], overlapCountAfter: tree.overlapCount,
    cameraFit: {
      target, position: [target[0], target[1], r3(maxZ + dist)],
      fovDegrees: fov, orthoHalfHeight: r3(halfHeight), cameraPresetId: "front",
    },
    summaryKo: `인물과 소품 ${active.length}개에 맞춰 화면을 조정했어요.`,
    summaryEn: `Framed ${active.length} visible characters and props.`,
  };
}

/** 원고의 배치 권한을 먼저 확인하고 거절되면 그 인물의 소품이나 다른 모델을 이동하지 않는다. */
export function applyUnifiedSceneLayoutAction(host: StudioUnifiedStageHostLike, action: UnifiedSceneLayoutAction, socketBindings: Readonly<Record<string, UnifiedSceneSocketBinding>> = {}): UnifiedSceneLayoutResult {
  const models = currentModels(host);
  const tree = buildUnifiedSceneGraphTree(host, socketBindings, models);
  if (editingBlocked(host) || (action !== "camera-fit" && (host.frozenCut || host.placementActive || host.immersiveSceneActive))) {
    return noLayout(tree, action, "잠금과 진행 중인 장면 작업을 확인해 주세요.", "Check scene locks and active operations.");
  }
  let result: UnifiedSceneLayoutResult;
  try {
    result = planUnifiedSceneLayoutAction(tree, action, action === "camera-fit" || action === "bounding-separation" ? {
      currentFovDeg: host.sceneBaseDocument?.camera?.fovDegrees,
      aspectRatio: host.sceneBaseDocument?.output?.exportAspectRatio ?? undefined,
    } : sceneArrangementOptions(host, tree, action, models));
  } catch {
    return noLayout(tree, action, "현재 장면을 확인할 수 없어요. 다시 시도해 주세요.", "Could not read the current scene. Try again.");
  }
  if (!result.ok) return result;
  const applied: UnifiedSceneLayoutPatch[] = [];
  const interrupted = (message?: string): UnifiedSceneLayoutResult => ({
    ok: false, action, patches: applied, overlapCountAfter: projectedOverlaps(tree, applied),
    summaryKo: [applied.length ? `${applied.length}개 개체를 배치한 뒤 중단했어요.` : "", message ?? "장면을 변경할 수 없어요. 잠금과 편집 상태를 확인해 주세요."].filter(Boolean).join(" "),
    summaryEn: `The scene update stopped after ${applied.length} objects. Check edit access and locks.`,
  });
  const shared = result.patches.filter((patch) => patch.sourceType === "sharedCharacter");
  const local = result.patches.filter((patch) => patch.sourceType === "customModel");
  try {
    if (action === "face-each-other" || (action === "bounding-separation" && result.patches.length >= 2)
      || (host.commitStageFormation && result.patches.length >= 2 && (action === "ground-floor" || action === "side-by-side"))) {
      return commitStageFormationOnHost(host, result.patches, models) ? result : interrupted();
    }
    if ((shared.length && !host.commitSharedCharacterTransform) || (local.length && !host.updateCustomModelTransform)) return interrupted();
    if (result.cameraFit) {
      const fit = result.cameraFit;
      if (!host.updateCameraLens || host.updateCameraLens((prev) => ({
        ...prev, position: fit.position, target: fit.target,
        ...(prev.projection === "orthographic" ? { orthoHalfHeight: fit.orthoHalfHeight } : { fovDegrees: fit.fovDegrees }),
      })) === false) return interrupted("카메라 구도를 적용할 수 없어요. 카메라 잠금을 확인해 주세요.");
      return result;
    }
    const sharedMap = new Map((host.sharedCharacters ?? []).map((sc) => [sc.elementId, sc]));
    for (const patch of shared) {
      const sc = sharedMap.get(patch.nodeId);
      if (!sc) return interrupted();
      const committed = host.commitSharedCharacterTransform?.({
        elementId: sc.elementId, expectedRuntimeKey: sc.runtimeKey, expectedPlacementHash: sc.placementHash,
        transform: { position: patch.position, rotationY: patch.rotationY ?? sc.stageTransform.rotationY },
      });
      if (!committed?.ok) return interrupted(committed?.message);
      applied.push(patch);
    }
    for (const patch of local) {
      if (!applyModelPos(host, patch.nodeId, patch.position, patch.rotationY, tree.nodes[patch.nodeId])) return interrupted();
      applied.push(patch);
    }
  } catch {
    return interrupted();
  }
  return result;
}

/** 손에 쥔 소품은 현재 컷의 포즈와 함께 저장한다. 키로 위치를 추정하는 임시 소켓을 만들지 않는다. */
export function gripStageHandProp(
  host: StudioUnifiedStageHostLike, actorId: string, propId: string, assetId: string, hand: "left" | "right", release = false,
  passTo?: StageHandPropRequest["passTo"],
) {
  const releaseOnly = release && !passTo && isStageArtworkReleaseId(assetId);
  if (!host.commitStageHandProp || (!isStageHandProp(assetId) && !isStageArtworkGripId(assetId) && !releaseOnly)
    || editingBlocked(host) || host.frozenCut) return false;
  const models = currentModels(host);
  const tree = buildUnifiedSceneGraphTree(host, {}, models);
  const actor = tree.nodes[actorId], prop = tree.nodes[propId];
  const selected = host.getSelectedCustomModel ? host.getSelectedCustomModel() : host.selectedCustomModel;
  const person = models.find(model => model.id === actorId);
  const item = models.find(model => model.id === propId);
  const shown = host.customModels?.find(model => model.id === propId);
  if (actor?.sourceType !== "customModel" || actor.kind !== "character"
    || prop?.kind !== "prop" || prop.locked
    || (releaseOnly ? prop.releaseAssetId !== assetId || !isStageReleaseOnlyNode(prop)
      : prop.propAssetId !== assetId || !isStageGripNode(prop))
    || (release || passTo ? prop.parentId !== actorId || prop.gripSide !== hand : actor.locked)
    || !person?.modelId || selected?.id !== actorId || person.modelId !== selected.modelId
    || host.selectedIdsRef?.current.has(actorId) === false || host.selectedCustomModel?.modelId !== selected.modelId
    || !item?.modelId || shown?.modelId !== item.modelId) return false;
  if (passTo) {
    const target = tree.nodes[passTo.actorId];
    if (release || target?.sourceType !== "customModel" || target.kind !== "character" || target.id === actorId
      || !models.some(model => model.id === target.id && model.modelId === passTo.actorModelId)) return false;
  }
  return host.commitStageHandProp({
    actorId, actorModelId: person.modelId, propId, propModelId: item.modelId, assetId, hand, ...(release ? { release } : {}),
    ...(passTo ? { passTo } : {}),
  });
}

function bindFailure(summaryKo: string, summaryEn: string) {
  return { ok: false as const, summaryKo, summaryEn };
}

/** 같은 파일의 복제본이 여러 개면 선택한 장면 인스턴스만 연결한다. */
export function bindStagePropToCharacterSocket(
  host: StudioUnifiedStageHostLike, propAssetId: string, actorId: string,
  overrideSlot?: StudioStagePropSocketSlot, propModelId?: string,
) {
  const subject = isStageHandProp(propAssetId) && currentModels(host).find(model => model.id === actorId);
  if (subject && supportsStageHandGrip(createStageModelResolver(host)(subject).contentHash)) {
    return bindFailure("소품을 들 손을 선택해 주세요.", "Choose which hand will hold the prop.");
  }
  const entry = propCatalog.get(propAssetId);
  const socketSlot = overrideSlot ?? entry?.socketBinding?.slot;
  if (!entry?.socketBinding || !socketSlot || !compatibleSlot(entry.socketBinding.slot, socketSlot)) {
    return bindFailure("이 소품은 해당 위치에 연결할 수 없어요.", "This prop does not support this attachment point.");
  }
  if (editingBlocked(host) || !host.updateCustomModelTransform) {
    return bindFailure("장면을 편집할 수 있을 때 다시 시도해 주세요.", "Try again when the scene is editable.");
  }
  const tree = buildUnifiedSceneGraphTree(host);
  const actorNode = tree.nodes[actorId];
  if (actorNode?.kind !== "character" || actorNode.locked) {
    return bindFailure("장면에서 잠금이 풀린 인물을 선택해 주세요.", "Select an unlocked character in this scene.");
  }
  const matching = tree.propIds.filter((id) => !tree.nodes[id]?.gripSide && tree.nodes[id]?.propAssetId === entry.id
    && (propModelId === undefined || id === propModelId));
  if (matching.length > 1) return bindFailure("같은 소품이 여러 개예요. 연결할 소품 하나를 선택해 주세요.", "Select one of the matching prop instances.");
  const prop = matching.length === 1 ? tree.nodes[matching[0]!] : undefined;
  if (!prop) return bindFailure(resolveJosa`장면에 ‘${entry.labelKo}’을(를) 먼저 배치해 주세요.`, `Place “${entry.labelEn}” in this scene first.`);
  if (prop.locked) return bindFailure("소품의 잠금과 표시 상태를 확인해 주세요.", "Check this prop’s lock and visibility.");
  const binding: UnifiedSceneSocketBinding = { actorId, socketSlot, propAssetId: entry.id, localOffsetMeters: entry.socketBinding.localOffsetMeters };
  const worldPosition = attachedPosition(actorNode, prop, binding);
  const failed = () => bindFailure("소품을 이동하지 못했어요. 장면을 확인하고 다시 시도해 주세요.", "Could not place this prop. Check the scene and try again.");
  if (!worldPosition) return failed();
  try {
    if (!applyModelPos(host, prop.id, worldPosition, actorNode.rotationY)) return failed();
  } catch {
    return failed();
  }
  // 휴대품에 맞춰 지정한 손목만 조절한다. 반대 손과 별도로 다듬은 손가락은 보존한다.
  const handheld = entry.id === "meshy-prop-clear-umbrella";
  if (handheld && actorNode.sourceType === "customModel" && (socketSlot === "leftHand" || socketSlot === "rightHand")) {
    const wrist = resolveStageHumanoidJointMap(host.selectedModelJoints ?? []).get(socketSlot);
    if (wrist) {
      const pitch = Math.max(-35, Math.min(35, entry.socketBinding.gripPitchDeg));
      const rotation = stageEulerDegreesToQuaternion(pitch, 0, 0);
      applyStagePose(host, actorNode.id, current => ({
        joints: [...current.joints.filter(item => item.jointKey !== wrist.key), { jointKey: wrist.key, rotation }],
      }));
    }
  }
  return {
    ok: true as const, propModelId: prop.id, binding, worldPosition,
    summaryKo: `${actorNode.label} · ${prop.label} 연결을 완료했어요.`,
    summaryEn: `Attached ${entry.labelEn} to ${actorNode.label}.`,
  };
}
