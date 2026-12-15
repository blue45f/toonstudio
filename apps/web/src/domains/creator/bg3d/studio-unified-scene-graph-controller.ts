/**
 * 통합 3D 씬 그래프 컨트롤러: 캐릭터 · 3D 배경 · Meshy 소품 24종을 단일 공간 트리로 관리하고
 * 바닥 착지(Y=0) · 나란히 정렬 · 마주 보기 · 겹침 분리 · 카메라 프레이밍 · 소켓 부착을 수행한다.
 */
import { commitStageFormationOnHost } from "./studio-stage-formation";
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
import { STUDIO_STAGE_MESHY_PROP_PACK, type StudioStagePropSocketSlot } from "./studio-stage-mcp-prop-catalog";
import { applyStagePose } from "./studio-stage-character-controls";
import { resolveStageHumanoidJointMap, stageEulerDegreesToQuaternion } from "./studio-stage-pose-presets";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export type UnifiedSceneNodeKind = "root" | "group" | "environment" | "character" | "prop";
export type UnifiedSceneLayoutAction = "ground-floor" | "side-by-side" | "face-each-other" | "bounding-separation" | "camera-fit";
export type Vec3 = readonly [number, number, number];
export interface UnifiedSceneSocketBinding { readonly actorId: string; readonly socketSlot: StudioStagePropSocketSlot; readonly meshyPropId?: string; readonly localOffsetMeters: Vec3; }
export interface UnifiedSceneGraphNode {
  readonly id: string; readonly parentId: string | null; readonly kind: UnifiedSceneNodeKind; readonly label: string;
  readonly sourceType: "virtual" | "primitive" | "customModel" | "sharedCharacter";
  readonly position: Vec3; readonly rotationY: number; readonly scale: Vec3; readonly halfExtents: Vec3;
  readonly locked?: boolean; readonly visible?: boolean;
  readonly gripSide?: "left" | "right";
  readonly meshyAssetId?: string; readonly socketBinding?: UnifiedSceneSocketBinding; readonly childIds: readonly string[];
}
export interface UnifiedSceneGraphTree {
  readonly rootId: "stage-root"; readonly nodes: Readonly<Record<string, UnifiedSceneGraphNode>>;
  readonly environmentIds: readonly string[]; readonly characterIds: readonly string[]; readonly propIds: readonly string[];
  readonly meshyPropCatalogCount: number; readonly overlapCount: number;
}
export interface UnifiedSceneLayoutPatch { readonly nodeId: string; readonly sourceType: "customModel" | "sharedCharacter"; readonly position: Vec3; readonly rotationY?: number; }
export interface UnifiedSceneLayoutResult {
  readonly ok: boolean; readonly action: UnifiedSceneLayoutAction; readonly patches: readonly UnifiedSceneLayoutPatch[];
  readonly cameraFit?: { readonly target: Vec3; readonly position: Vec3; readonly fovDegrees: number; readonly orthoHalfHeight: number; readonly cameraPresetId: "front" | "threeQuarter" };
  readonly lighting?: ResolvedEnsembleComicLighting; readonly overlapCountAfter: number; readonly summaryKo: string; readonly summaryEn: string;
}

const r3 = (v: number): number => Math.round((Number.isFinite(v) ? v : 0) * 1000) / 1000;
const propCatalog = new Map(STUDIO_STAGE_MESHY_PROP_PACK.map((entry) => [entry.id, entry]));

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
    const { kind, locked, meshyAssetId } = resolve(model);
    const meshy = meshyAssetId ? propCatalog.get(meshyAssetId) : undefined;
    const scale = model.scale ?? [1, 1, 1];
    const position = model.position ?? [0, 0, 0];
    const rotationY = model.rotation?.[1] ?? 0;
    if (!validPosition(position) || !validPosition(scale) || scale.some((value) => value <= 0) || !Number.isFinite(rotationY)) continue;
    const parentId = kind === "character" ? "group:characters" : kind === "environment" ? "group:environments" : "group:props";
    (kind === "character" ? characterIds : kind === "environment" ? environmentIds : propIds).push(model.id);
    nodes[model.id] = {
      id: model.id, parentId, kind, label: model.name || meshy?.labelKo || "3D 모델", sourceType: "customModel",
      position, rotationY, scale, locked, visible: model.visible !== false,
      halfExtents: extentsFor(kind, scale, meshy?.socketBinding?.slot), meshyAssetId, childIds: [],
    };
  }
  for (const sc of shared) {
    const id = sc.elementId;
    if (invalid.has(id) || !sc.stageTransform || !validPosition(sc.stageTransform.position)
      || !Number.isFinite(sc.stageTransform.rotationY)) continue;
    const status = host.sharedCharacterStatuses?.[sc.runtimeKey] ?? host.sharedCharacterStatuses?.[id];
    const locked = !!(sc.locked || host.frozenCut || host.sharedStageUpdateBlockedReason
      || status && status !== "ready" || !sc.runtimeKey || !sc.placementHash);
    characterIds.push(id);
    nodes[id] = {
      id, parentId: "group:characters", kind: "character", label: sc.label || "캐릭터", sourceType: "sharedCharacter",
      ...sc.stageTransform, scale: [1, 1, 1], halfExtents: [0.24, 0.85, 0.18], locked, childIds: [],
    };
  }
  // 손 소품의 원고 좌표는 부모 인물 기준이다. 화면 구도는 월드 좌표를 사용하고 정렬은 부모만 옮긴다.
  const sources = new Map(models.map(model => [model.id, model]));
  for (const model of models) {
    if (!model.handGrip || !model.parentId) continue;
    const prop = nodes[model.id], actor = nodes[model.parentId];
    const parent = sources.get(model.parentId);
    if (!prop || prop.kind !== "prop" || !actor || actor.kind !== "character" || !parent || !isStageHandProp(prop.meshyAssetId)) continue;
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
    nodes[actor.id] = { ...actor, childIds: [...actor.childIds, prop.id] };
  }
  // 다시 연 장면의 누락된 인물·교체된 소품에 이전 연결이 남지 않도록 양 끝을 확인한다.
  for (const id of propIds) {
    const prop = nodes[id];
    const binding = socketBindings[id];
    if (!prop?.meshyAssetId || prop.gripSide || !binding || binding.meshyPropId !== prop.meshyAssetId) continue;
    const actor = nodes[binding.actorId];
    const socket = propCatalog.get(prop.meshyAssetId)?.socketBinding;
    if (actor?.kind !== "character" || !socket || !compatibleSlot(socket.slot, binding.socketSlot)
      || !validPosition(binding.localOffsetMeters)
      || socket.localOffsetMeters.some((offset, index) => offset !== binding.localOffsetMeters[index])) continue;
    nodes[id] = { ...prop, parentId: actor.id, socketBinding: binding };
    nodes[actor.id] = { ...actor, childIds: [...actor.childIds, id] };
  }
  const makeGroup = (id: string, label: string, childIds: readonly string[]): UnifiedSceneGraphNode => ({ id, parentId: "stage-root", kind: "group", label, sourceType: "virtual", position: [0, 0, 0], rotationY: 0, scale: [1, 1, 1], halfExtents: [0, 0, 0], childIds });
  nodes["group:environments"] = makeGroup("group:environments", "3D 배경", environmentIds);
  nodes["group:characters"] = makeGroup("group:characters", "캐릭터", characterIds);
  nodes["group:props"] = makeGroup("group:props", "소품", propIds.filter((id) => !nodes[id]?.socketBinding && !nodes[id]?.gripSide));
  nodes["stage-root"] = { id: "stage-root", parentId: null, kind: "root", label: "통합 3D 스테이지", sourceType: "virtual", position: [0, 0, 0], rotationY: 0, scale: [1, 1, 1], halfExtents: [0, 0, 0], childIds: ["group:environments", "group:characters", "group:props"] };
  return { rootId: "stage-root", nodes, environmentIds, characterIds, propIds, meshyPropCatalogCount: STUDIO_STAGE_MESHY_PROP_PACK.length, overlapCount: countOverlaps(nodes, [...characterIds, ...propIds]) };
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
    localOffsetM: binding.localOffsetMeters, propCategory: toPropCategory(binding.meshyPropId ?? prop.id),
  });
  const pos = evaluateEnsemblePropTransforms(stage)[0]?.worldPosition;
  return pos && validPosition(pos) ? [r3(pos[0]), r3(pos[1]), r3(pos[2])] : null;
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

function applyModelPos(host: StudioUnifiedStageHostLike, id: string, pos: Vec3, yaw?: number): boolean {
  const update = host.updateCustomModelTransform;
  if (!update) return false;
  for (const axis of [0, 1, 2] as const) {
    const accepted: unknown = update(id, "position", axis, pos[axis]);
    if (accepted === false) return false;
  }
  const rotated: unknown = yaw === undefined || update(id, "rotation", 1, yaw);
  return rotated !== false;
}

function projectedOverlaps(tree: UnifiedSceneGraphTree, patches: readonly UnifiedSceneLayoutPatch[]) {
  const nodes = { ...tree.nodes };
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
  const work = { ...tree.nodes };
  const freeIds = visibleIds.filter((id) => !work[id]?.socketBinding && !work[id]?.gripSide);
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
  if (!patches.length && overlapCountAfter) return noLayout(tree, "bounding-separation",
    "잠긴 개체끼리 겹쳐 있어요. 한쪽의 잠금을 풀어 주세요.", "Unlock one of the overlapping objects first.");
  return {
    ok: true, action: "bounding-separation", patches, lighting: synced.lighting, overlapCountAfter,
    summaryKo: `겹침을 정리했어요. 남은 겹침은 ${overlapCountAfter}건이에요.`,
    summaryEn: `Separated overlapping bounds (${overlapCountAfter} remaining).`,
  };
}

/** 통합 3D 씬 그래프의 공간 배치와 프레이밍을 계획한다. */
export function planUnifiedSceneLayoutAction(tree: UnifiedSceneGraphTree, action: UnifiedSceneLayoutAction, options: { readonly spacingMeters?: number; readonly dialogueDistanceMeters?: number; readonly currentFovDeg?: number; readonly aspectRatio?: number } = {}): UnifiedSceneLayoutResult {
  const actorMap = new Map<string, ActorPlacement>();
  const visibleIds = [...tree.characterIds, ...tree.propIds].filter(id => tree.nodes[id]?.visible !== false);
  const movable = (id: string) => !tree.nodes[id]?.locked && tree.nodes[id]?.visible !== false;
  const actorIds = tree.characterIds.filter(movable);
  const freeProps = tree.propIds.filter((id) => movable(id) && !tree.nodes[id]?.socketBinding && !tree.nodes[id]?.gripSide);
  if (action !== "camera-fit" && !actorIds.length && !freeProps.length) {
    return noLayout(tree, action, "편집할 수 있는 인물이나 소품을 먼저 배치하거나 잠금을 풀어 주세요.",
      "Place or unlock a visible character or prop first.");
  }
  if (action === "ground-floor" || action === "side-by-side") {
    const ground = action === "ground-floor";
    const spacing = Math.max(0.55, options.spacingMeters ?? 0.95);
    const arrange = (id: string, i: number, count: number, width: number, z: number): ActorPlacement => {
      const node = tree.nodes[id]!;
      return ground ? { pos: [node.position[0], 0, node.position[2]], yaw: node.rotationY }
        : { pos: [r3((i - (count - 1) / 2) * width), 0, z], yaw: 0 };
    };
    actorIds.forEach((id, i) => actorMap.set(id, arrange(id, i, actorIds.length, spacing, 0)));
    const synced = buildEnsembleSync(tree, actorMap);
    const patches = [...synced.patches];
    freeProps.forEach((id, i) => {
      const { pos, yaw } = arrange(id, i, freeProps.length, 0.8, -0.85);
      patches.push({ nodeId: id, sourceType: "customModel", position: pos, rotationY: yaw });
    });
    const count = actorIds.length + freeProps.length;
    return {
      ok: true, action, patches, lighting: synced.lighting, overlapCountAfter: projectedOverlaps(tree, patches),
      summaryKo: ground ? `${count}개 개체를 바닥에 놓았어요.` : `인물 ${actorIds.length}명과 소품 ${freeProps.length}개를 나란히 정렬했어요.`,
      summaryEn: ground ? `Grounded ${count} objects.` : `Aligned ${actorIds.length} characters and ${freeProps.length} props.`,
    };
  }
  if (action === "face-each-other") {
    const dist = Math.max(0.7, Math.min(3.6, options.dialogueDistanceMeters ?? 1.3));
    const count = actorIds.length;
    if (count < 2) return noLayout(tree, action,
      "마주 보게 정렬하려면 잠금이 풀린 인물이 2명 이상 필요해요.", "Place at least 2 unlocked characters to align face-to-face.");
    if (count === 2) {
      actorMap.set(actorIds[0]!, { pos: [r3(-dist / 2), 0, 0], yaw: r3(Math.PI / 2) });
      actorMap.set(actorIds[1]!, { pos: [r3(dist / 2), 0, 0], yaw: r3(-Math.PI / 2) });
    } else {
      const radius = Math.max(0.9, dist * 0.85);
      actorIds.forEach((id, i) => {
        const theta = (i / Math.max(1, count - 1)) * Math.PI - Math.PI / 2;
        const [x, z] = [r3(Math.sin(theta) * radius), r3(Math.cos(theta) * radius * 0.65)];
        // 가운데 인물이 정면을 볼 때 π를 반올림하면 원고의 허용 각도(±π)를 벗어난다.
        actorMap.set(id, { pos: [x, 0, z], yaw: Math.atan2(-x, -z) });
      });
    }
    const synced = buildEnsembleSync(tree, actorMap);
    return {
      ok: true, action, patches: synced.patches, lighting: synced.lighting, overlapCountAfter: projectedOverlaps(tree, synced.patches),
      summaryKo: `인물 ${count}명이 마주 보도록 배치했어요.`, summaryEn: `Arranged ${count} characters face-to-face.`,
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
  if (editingBlocked(host)) return noLayout(tree, action, "진행 중인 장면 작업이 끝난 뒤 다시 시도해 주세요.", "Wait for the current scene operation to finish.");
  const result = planUnifiedSceneLayoutAction(tree, action, {
    currentFovDeg: host.sceneBaseDocument?.camera?.fovDegrees,
    aspectRatio: host.sceneBaseDocument?.output?.exportAspectRatio ?? undefined,
  });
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
    if (action === "face-each-other") return commitStageFormationOnHost(host, result.patches, models) ? result : interrupted();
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
      if (!applyModelPos(host, patch.nodeId, patch.position, patch.rotationY)) return interrupted();
      applied.push(patch);
    }
  } catch {
    return interrupted();
  }
  return result;
}

export function isStageHandProp(assetId?: string) {
  return assetId === "meshy-prop-handheld-smartphone" || assetId === "meshy-prop-iced-coffee-cup";
}

/** 손에 쥔 소품은 현재 컷의 포즈와 함께 저장한다. 키로 위치를 추정하는 임시 소켓을 만들지 않는다. */
export function gripStageHandProp(
  host: StudioUnifiedStageHostLike, actorId: string, propId: string, assetId: string, hand: "left" | "right", release = false,
) {
  if (!host.commitStageHandProp || !isStageHandProp(assetId) || editingBlocked(host) || host.frozenCut) return false;
  const models = currentModels(host);
  const tree = buildUnifiedSceneGraphTree(host, {}, models);
  const actor = tree.nodes[actorId], prop = tree.nodes[propId];
  const selected = host.getSelectedCustomModel ? host.getSelectedCustomModel() : host.selectedCustomModel;
  const person = models.find(model => model.id === actorId);
  const item = models.find(model => model.id === propId);
  const shown = host.customModels?.find(model => model.id === propId);
  if (actor?.sourceType !== "customModel" || actor.kind !== "character" || actor.locked
    || prop?.kind !== "prop" || prop.meshyAssetId !== assetId || prop.locked
    || !person?.modelId || selected?.id !== actorId || person.modelId !== selected.modelId
    || host.selectedIdsRef?.current.has(actorId) === false || host.selectedCustomModel?.modelId !== selected.modelId
    || !item?.modelId || shown?.modelId !== item.modelId) return false;
  return host.commitStageHandProp({
    actorId, actorModelId: person.modelId, propId, propModelId: item.modelId, assetId, hand, ...(release ? { release } : {}),
  });
}

function bindFailure(summaryKo: string, summaryEn: string) {
  return { ok: false as const, summaryKo, summaryEn };
}

/** 같은 파일의 복제본이 여러 개면 선택한 장면 인스턴스만 연결한다. */
export function bindMeshyPropToCharacterSocket(
  host: StudioUnifiedStageHostLike, meshyPropId: string, actorId: string,
  overrideSlot?: StudioStagePropSocketSlot, propModelId?: string,
) {
  const subject = isStageHandProp(meshyPropId) && currentModels(host).find(model => model.id === actorId);
  if (subject && supportsStageHandGrip(createStageModelResolver(host)(subject).contentHash)) {
    return bindFailure("소품을 들 손을 선택해 주세요.", "Choose which hand will hold the prop.");
  }
  const entry = propCatalog.get(meshyPropId);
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
  const matching = tree.propIds.filter((id) => !tree.nodes[id]?.gripSide && tree.nodes[id]?.meshyAssetId === entry.id
    && (propModelId === undefined || id === propModelId));
  if (matching.length > 1) return bindFailure("같은 소품이 여러 개예요. 연결할 소품 하나를 선택해 주세요.", "Select one of the matching prop instances.");
  const prop = matching.length === 1 ? tree.nodes[matching[0]!] : undefined;
  if (!prop) return bindFailure(`장면에 ‘${entry.labelKo}’을 먼저 배치해 주세요.`, `Place “${entry.labelEn}” in this scene first.`);
  if (prop.locked) return bindFailure("소품의 잠금과 표시 상태를 확인해 주세요.", "Check this prop’s lock and visibility.");
  const binding: UnifiedSceneSocketBinding = { actorId, socketSlot, meshyPropId: entry.id, localOffsetMeters: entry.socketBinding.localOffsetMeters };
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
