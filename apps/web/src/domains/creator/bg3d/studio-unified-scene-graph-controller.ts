/**
 * 통합 3D 씬 그래프 컨트롤러: 캐릭터 · 3D 배경 · Meshy 소품 24종을 단일 공간 트리로 관리하고
 * 바닥 착지(Y=0) · 나란히 정렬 · 마주 보기 · 겹침 분리 · 카메라 프레이밍 · 소켓 부착을 수행한다.
 */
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
import { STUDIO_STAGE_PROP_GRIP_PRESETS, buildStagePropGripJointOverrides } from "./studio-stage-continuity";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export type UnifiedSceneNodeKind = "root" | "group" | "environment" | "character" | "prop";
export type UnifiedSceneLayoutAction = "ground-floor" | "side-by-side" | "face-each-other" | "bounding-separation" | "camera-fit";
export type Vec3 = readonly [number, number, number];
export interface UnifiedSceneSocketBinding { readonly actorId: string; readonly socketSlot: StudioStagePropSocketSlot; readonly meshyPropId?: string; readonly localOffsetMeters: Vec3; }
export interface UnifiedSceneGraphNode {
  readonly id: string; readonly parentId: string | null; readonly kind: UnifiedSceneNodeKind; readonly label: string;
  readonly sourceType: "virtual" | "primitive" | "customModel" | "sharedCharacter";
  readonly position: Vec3; readonly rotationY: number; readonly scale: Vec3; readonly halfExtents: Vec3;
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
  readonly cameraFit?: { readonly target: Vec3; readonly position: Vec3; readonly fovDegrees: number; readonly cameraPresetId: "front" | "threeQuarter" };
  readonly lighting?: ResolvedEnsembleComicLighting; readonly overlapCountAfter: number; readonly summaryKo: string; readonly summaryEn: string;
}

const r3 = (v: number): number => Math.round((Number.isFinite(v) ? v : 0) * 1000) / 1000;
const CHAR_RE = /루미|에리카|로버트|시온|로즈|오리온|인형|포즈|캐릭터|vrm|pose|character|avatar/iu;
const ENV_RE = /tripo-stage-|room|교실|카페|안뜰|편의점|지하철|사무실|배경|바닥|벽/iu;
const findMeshy = (modelId?: string, name?: string) =>
  STUDIO_STAGE_MESHY_PROP_PACK.find((e) => e.id === modelId || (name ? name.includes(e.labelKo) || name.includes(e.labelEn) : false));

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
    if (!a || a.socketBinding) continue;
    for (let j = i + 1; j < ids.length; j += 1) {
      const b = nodes[ids[j]!];
      if (b && !b.socketBinding && aabbOverlap(a, b)) count += 1;
    }
  }
  return count;
}

/** 현재 3D 스테이지 호스트 상태를 단일 통합 씬 그래프 트리로 투영한다. */
export function buildUnifiedSceneGraphTree(host: StudioUnifiedStageHostLike, socketBindings: Readonly<Record<string, UnifiedSceneSocketBinding>> = {}): UnifiedSceneGraphTree {
  const nodes: Record<string, UnifiedSceneGraphNode> = {};
  const [environmentIds, characterIds, propIds] = [[] as string[], [] as string[], [] as string[]];
  for (const prim of host.primitives ?? []) {
    const id = `prim:${prim.id}`;
    environmentIds.push(id);
    nodes[id] = { id, parentId: "group:environments", kind: "environment", label: prim.name || "배경 도형", sourceType: "primitive", position: [0, 0, 0], rotationY: 0, scale: [1, 1, 1], halfExtents: [0.5, 0.5, 0.5], childIds: [] };
  }
  for (const model of host.customModels ?? []) {
    const cls = model.modelId ? host.genericModelClassifications?.get(model.modelId) : undefined;
    const meshy = findMeshy(model.modelId, model.name);
    const isChar = cls === "character" || cls === "creature" || (!meshy && CHAR_RE.test(model.name ?? ""));
    const kind: UnifiedSceneNodeKind = isChar ? "character" : !meshy && ENV_RE.test(`${model.modelId ?? ""} ${model.name ?? ""}`) ? "environment" : "prop";
    const scale: Vec3 = model.scale ?? [1, 1, 1];
    const binding = socketBindings[model.id];
    const groupId = kind === "character" ? "group:characters" : kind === "environment" ? "group:environments" : "group:props";
    (kind === "character" ? characterIds : kind === "environment" ? environmentIds : propIds).push(model.id);
    nodes[model.id] = { id: model.id, parentId: binding ? binding.actorId : groupId, kind, label: model.name || meshy?.labelKo || "3D 모델", sourceType: "customModel", position: model.position ?? [0, 0, 0], rotationY: model.rotation?.[1] ?? 0, scale, halfExtents: extentsFor(kind, scale, meshy?.socketBinding?.slot), meshyAssetId: meshy?.id, socketBinding: binding, childIds: [] };
  }
  for (const sc of host.sharedCharacters ?? []) {
    characterIds.push(sc.elementId);
    const pos = sc.stageTransform?.position ?? [0, 0, 0];
    const yaw = sc.stageTransform?.rotationY ?? 0;
    nodes[sc.elementId] = { id: sc.elementId, parentId: "group:characters", kind: "character", label: sc.label || "캐릭터", sourceType: "sharedCharacter", position: pos, rotationY: yaw, scale: [1, 1, 1], halfExtents: [0.24, 0.85, 0.18], childIds: [] };
  }
  for (const node of Object.values(nodes)) {
    const parent = node.parentId ? nodes[node.parentId] : undefined;
    if (parent) nodes[parent.id] = { ...parent, childIds: [...parent.childIds, node.id] };
  }
  const makeGroup = (id: string, label: string, childIds: readonly string[]): UnifiedSceneGraphNode => ({ id, parentId: "stage-root", kind: "group", label, sourceType: "virtual", position: [0, 0, 0], rotationY: 0, scale: [1, 1, 1], halfExtents: [0, 0, 0], childIds });
  nodes["group:environments"] = makeGroup("group:environments", "3D 배경", environmentIds);
  nodes["group:characters"] = makeGroup("group:characters", "캐릭터", characterIds);
  nodes["group:props"] = makeGroup("group:props", "소품(24종)", propIds.filter((id) => !nodes[id]?.socketBinding));
  nodes["stage-root"] = { id: "stage-root", parentId: null, kind: "root", label: "통합 3D 스테이지", sourceType: "virtual", position: [0, 0, 0], rotationY: 0, scale: [1, 1, 1], halfExtents: [0, 0, 0], childIds: ["group:environments", "group:characters", "group:props"] };
  return { rootId: "stage-root", nodes, environmentIds, characterIds, propIds, meshyPropCatalogCount: STUDIO_STAGE_MESHY_PROP_PACK.length, overlapCount: countOverlaps(nodes, [...characterIds, ...propIds]) };
}

function buildEnsembleSync(tree: UnifiedSceneGraphTree, nextActors: ReadonlyMap<string, { readonly pos: Vec3; readonly yaw: number }>) {
  let stage = createEmptyEnsembleStage("drama-soft");
  for (const actorId of tree.characterIds) {
    const n = tree.nodes[actorId];
    if (!n) continue;
    const next = nextActors.get(actorId);
    const added = addActorToEnsembleStage(stage, { id: actorId, labelKo: n.label, rootPosition: next?.pos ?? n.position, yawRad: next?.yaw ?? n.rotationY, heightM: r3(n.halfExtents[1] * 2), jointWorldOffsets: {} });
    if (added.ok) stage = added.stage;
  }
  for (const propId of tree.propIds) {
    const prop = tree.nodes[propId];
    const binding = prop?.socketBinding;
    if (prop && binding) stage = attachPropToActorJoint(stage, { propId, labelKo: prop.label, actorId: binding.actorId, jointSlot: toEnsembleSlot(binding.socketSlot), localOffsetM: binding.localOffsetMeters, propCategory: toPropCategory(binding.meshyPropId ?? propId) });
  }
  const patches: UnifiedSceneLayoutPatch[] = [];
  for (const [actorId, tr] of nextActors.entries()) {
    const n = tree.nodes[actorId];
    if (n && (n.sourceType === "customModel" || n.sourceType === "sharedCharacter")) patches.push({ nodeId: actorId, sourceType: n.sourceType, position: tr.pos, rotationY: tr.yaw });
  }
  for (const p of evaluateEnsemblePropTransforms(stage)) {
    const n = tree.nodes[p.propId];
    if (n?.sourceType === "customModel") patches.push({ nodeId: p.propId, sourceType: "customModel", position: [r3(p.worldPosition[0]), r3(p.worldPosition[1]), r3(p.worldPosition[2])], rotationY: r3(p.yawRad) });
  }
  return { patches, lighting: buildEnsembleComicLighting(stage) };
}

function applyModelPos(host: StudioUnifiedStageHostLike, id: string, pos: Vec3, yaw?: number) {
  if (typeof host.updateCustomModelTransform !== "function") return;
  host.updateCustomModelTransform(id, "position", 0, pos[0]);
  host.updateCustomModelTransform(id, "position", 1, pos[1]);
  host.updateCustomModelTransform(id, "position", 2, pos[2]);
  if (yaw !== undefined) host.updateCustomModelTransform(id, "rotation", 1, yaw);
}

function planBoundingSeparation(tree: UnifiedSceneGraphTree, movableIds: readonly string[]): UnifiedSceneLayoutResult {
  const work: Record<string, UnifiedSceneGraphNode> = { ...tree.nodes };
  const freeIds = movableIds.filter((id) => !work[id]?.socketBinding);
  for (let iter = 0; iter < 24; iter += 1) {
    let moved = false;
    for (let i = 0; i < freeIds.length; i += 1) {
      for (let j = i + 1; j < freeIds.length; j += 1) {
        const [a, b] = [work[freeIds[i]!]!, work[freeIds[j]!]!];
        const hit = aabbOverlap(a, b);
        if (!hit) continue;
        moved = true;
        const sepX = hit.x <= hit.z;
        const dir = (sepX ? b.position[0] >= a.position[0] : b.position[2] >= a.position[2]) ? 1 : -1;
        const shift = ((sepX ? hit.x : hit.z) + 0.08) * 0.5;
        work[a.id] = { ...a, position: sepX ? [r3(a.position[0] - dir * shift), 0, a.position[2]] : [a.position[0], 0, r3(a.position[2] - dir * shift)] };
        work[b.id] = { ...b, position: sepX ? [r3(b.position[0] + dir * shift), 0, b.position[2]] : [b.position[0], 0, r3(b.position[2] + dir * shift)] };
      }
    }
    if (!moved) break;
  }
  const actorMap = new Map<string, { readonly pos: Vec3; readonly yaw: number }>();
  for (const id of tree.characterIds) { const n = work[id]; if (n) actorMap.set(id, { pos: n.position, yaw: n.rotationY }); }
  const synced = buildEnsembleSync(tree, actorMap);
  const propPatches: UnifiedSceneLayoutPatch[] = freeIds.filter((id) => work[id]?.kind === "prop" && work[id]?.sourceType === "customModel").map((id) => ({ nodeId: id, sourceType: "customModel", position: work[id]!.position }));
  const overlapAfter = countOverlaps(work, freeIds);
  return { ok: true, action: "bounding-separation", patches: [...synced.patches, ...propPatches], lighting: synced.lighting, overlapCountAfter: overlapAfter, summaryKo: `겹침 충돌을 정리해 남은 겹침 ${overlapAfter}건으로 맞췄어요.`, summaryEn: `Separated overlapping bounds (${overlapAfter} remaining).` };
}

/** 통합 3D 씬 그래프의 5가지 원클릭 공간 배치·프레이밍 연산을 계획한다. */
export function planUnifiedSceneLayoutAction(tree: UnifiedSceneGraphTree, action: UnifiedSceneLayoutAction, options: { readonly spacingMeters?: number; readonly dialogueDistanceMeters?: number; readonly currentFovDeg?: number } = {}): UnifiedSceneLayoutResult {
  const actorMap = new Map<string, { readonly pos: Vec3; readonly yaw: number }>();
  const movableIds = [...tree.characterIds, ...tree.propIds];
  if (action === "ground-floor") {
    const merged = new Map<string, UnifiedSceneLayoutPatch>();
    for (const id of movableIds) {
      const n = tree.nodes[id];
      if (!n || n.socketBinding || (n.sourceType !== "customModel" && n.sourceType !== "sharedCharacter")) continue;
      const pos: Vec3 = [r3(n.position[0]), 0, r3(n.position[2])];
      merged.set(id, { nodeId: id, sourceType: n.sourceType, position: pos });
      if (n.kind === "character") actorMap.set(id, { pos, yaw: n.rotationY });
    }
    const synced = buildEnsembleSync(tree, actorMap);
    for (const p of synced.patches) merged.set(p.nodeId, p);
    return { ok: merged.size > 0, action, patches: [...merged.values()], lighting: synced.lighting, overlapCountAfter: tree.overlapCount, summaryKo: `${merged.size}개 노드를 바닥(Y=0)에 착지했어요.`, summaryEn: `Grounded ${merged.size} node(s) to Y=0.` };
  }
  if (action === "side-by-side") {
    const spacing = Math.max(0.55, options.spacingMeters ?? 0.95);
    tree.characterIds.forEach((id, i) => actorMap.set(id, { pos: [r3((i - (tree.characterIds.length - 1) / 2) * spacing), 0, 0], yaw: 0 }));
    const freeProps = tree.propIds.filter((id) => !tree.nodes[id]?.socketBinding);
    const propPatches: UnifiedSceneLayoutPatch[] = freeProps.map((id, i) => ({ nodeId: id, sourceType: "customModel", position: [r3((i - (freeProps.length - 1) / 2) * 0.8), 0, -0.85], rotationY: 0 }));
    const synced = buildEnsembleSync(tree, actorMap);
    return { ok: synced.patches.length + propPatches.length > 0, action, patches: [...synced.patches, ...propPatches], lighting: synced.lighting, overlapCountAfter: 0, summaryKo: `캐릭터 ${tree.characterIds.length}명과 소품을 나란히 정렬했어요.`, summaryEn: `Aligned ${tree.characterIds.length} character(s) and props side-by-side.` };
  }
  if (action === "face-each-other") {
    const dist = Math.max(0.7, Math.min(3.6, options.dialogueDistanceMeters ?? 1.3));
    const count = tree.characterIds.length;
    if (count < 2) return { ok: false, action, patches: [], overlapCountAfter: tree.overlapCount, summaryKo: "마주 보게 정렬하려면 캐릭터가 2명 이상 필요해요.", summaryEn: "Place at least 2 characters to align face-to-face." };
    if (count === 2) {
      actorMap.set(tree.characterIds[0]!, { pos: [r3(-dist / 2), 0, 0], yaw: r3(Math.PI / 2) });
      actorMap.set(tree.characterIds[1]!, { pos: [r3(dist / 2), 0, 0], yaw: r3(-Math.PI / 2) });
    } else {
      const radius = Math.max(0.9, dist * 0.85);
      tree.characterIds.forEach((id, i) => {
        const theta = (i / Math.max(1, count - 1)) * Math.PI - Math.PI / 2;
        const [x, z] = [r3(Math.sin(theta) * radius), r3(Math.cos(theta) * radius * 0.65)];
        actorMap.set(id, { pos: [x, 0, z], yaw: r3(Math.atan2(-x, -z)) });
      });
    }
    const synced = buildEnsembleSync(tree, actorMap);
    return { ok: true, action, patches: synced.patches, lighting: synced.lighting, overlapCountAfter: 0, summaryKo: `${count}명 앙상블을 마주 보기 구도로 배치했어요.`, summaryEn: `Arranged ${count}-actor ensemble face-to-face.` };
  }
  if (action === "bounding-separation") return planBoundingSeparation(tree, movableIds);
  const active = movableIds.map((id) => tree.nodes[id]).filter((n): n is UnifiedSceneGraphNode => Boolean(n));
  const minX = active.length ? Math.min(...active.map((n) => n.position[0] - n.halfExtents[0])) : -0.8;
  const maxX = active.length ? Math.max(...active.map((n) => n.position[0] + n.halfExtents[0])) : 0.8;
  const maxY = active.length ? Math.max(...active.map((n) => n.position[1] + n.halfExtents[1] * 2)) : 1.7;
  const cz = active.length ? active.reduce((s, n) => s + n.position[2], 0) / active.length : 0;
  const span = Math.max(1.4, maxX - minX, maxY);
  const fov = Math.max(28, Math.min(54, options.currentFovDeg ?? 42));
  const dist = r3((span * 0.65) / Math.tan((fov * Math.PI) / 360) + 0.9);
  return { ok: true, action, patches: [], overlapCountAfter: tree.overlapCount, cameraFit: { target: [r3((minX + maxX) * 0.5), r3(maxY * 0.52), r3(cz)], position: [r3((minX + maxX) * 0.5 + span * 0.2), r3(maxY * 0.62), r3(cz + dist)], fovDegrees: fov, cameraPresetId: active.length >= 2 ? "threeQuarter" : "front" }, summaryKo: `전체 ${active.length}개 노드에 맞춰 카메라 프레임을 계산했어요.`, summaryEn: `Framed camera across ${active.length} active node(s).` };
}

/** 계산된 씬 그래프 배치 패치와 카메라·관절 변경을 호스트에 즉시 적용한다. */
export function applyUnifiedSceneLayoutAction(host: StudioUnifiedStageHostLike, action: UnifiedSceneLayoutAction, socketBindings: Readonly<Record<string, UnifiedSceneSocketBinding>> = {}): UnifiedSceneLayoutResult {
  const tree = buildUnifiedSceneGraphTree(host, socketBindings);
  const fov = typeof host.sceneBaseDocument?.camera?.fovDegrees === "number" ? host.sceneBaseDocument.camera.fovDegrees : 42;
  const result = planUnifiedSceneLayoutAction(tree, action, { currentFovDeg: fov });
  const sharedMap = new Map((host.sharedCharacters ?? []).map((sc) => [sc.elementId, sc]));
  for (const patch of result.patches) {
    if (patch.sourceType === "customModel") applyModelPos(host, patch.nodeId, patch.position, patch.rotationY);
    else {
      const sc = sharedMap.get(patch.nodeId);
      if (sc) host.commitSharedCharacterTransform?.({ elementId: sc.elementId, expectedRuntimeKey: sc.runtimeKey, expectedPlacementHash: sc.placementHash, transform: { position: patch.position, rotationY: patch.rotationY ?? sc.stageTransform.rotationY } });
    }
  }
  if (action === "ground-floor") host.groundSelectedEntity?.();
  if (result.cameraFit) {
    host.applyCameraPreset?.(result.cameraFit.cameraPresetId);
    host.updateCameraLens?.((prev) => ({ ...prev, fovDegrees: result.cameraFit!.fovDegrees, position: result.cameraFit!.position, target: result.cameraFit!.target }));
    host.focusSelectedEntity?.();
  }
  return result;
}

/** Meshy 소품 24종을 특정 캐릭터의 손/등 소켓에 부착하고 권장 파지 관절을 적용한다. */
export function bindMeshyPropToCharacterSocket(host: StudioUnifiedStageHostLike, meshyPropId: string, actorId: string, overrideSlot?: StudioStagePropSocketSlot) {
  const entry = STUDIO_STAGE_MESHY_PROP_PACK.find((item) => item.id === meshyPropId);
  if (!entry) return { ok: false as const, summaryKo: "선택한 Meshy 소품을 24종 카탈로그에서 찾지 못했어요." };
  const actorNode = buildUnifiedSceneGraphTree(host).nodes[actorId];
  if (!actorNode || actorNode.kind !== "character") return { ok: false as const, summaryKo: "소품을 부착할 캐릭터를 먼저 배치해 주세요." };
  const socketSlot = overrideSlot ?? entry.socketBinding?.slot ?? "rightHand";
  const localOffsetMeters = entry.socketBinding?.localOffsetMeters ?? [0, 0.04, 0.02];
  let ensemble = createEmptyEnsembleStage();
  const added = addActorToEnsembleStage(ensemble, { id: actorNode.id, labelKo: actorNode.label, rootPosition: actorNode.position, yawRad: actorNode.rotationY, heightM: r3(actorNode.halfExtents[1] * 2), jointWorldOffsets: {} });
  if (added.ok) ensemble = attachPropToActorJoint(added.stage, { propId: entry.id, labelKo: entry.labelKo, actorId: actorNode.id, jointSlot: toEnsembleSlot(socketSlot), localOffsetM: localOffsetMeters, propCategory: toPropCategory(entry.id) });
  const rawPos = evaluateEnsemblePropTransforms(ensemble)[0]?.worldPosition;
  const worldPosition: Vec3 = rawPos ? [r3(rawPos[0]), r3(rawPos[1]), r3(rawPos[2])] : actorNode.position;
  const propModel = (host.customModels ?? []).find((m) => m.modelId === entry.id || m.name === entry.labelKo);
  if (propModel) applyModelPos(host, propModel.id, worldPosition, actorNode.rotationY);
  if (host.selectedCustomModel?.id === actorNode.id && (host.selectedModelJoints?.length ?? 0) > 0 && typeof host.updateCustomModelPose === "function") {
    const gripPreset = STUDIO_STAGE_PROP_GRIP_PRESETS.find((p) => p.id === (socketSlot === "leftForearm" ? "grip-left-heater-shield" : socketSlot === "deskSurface" ? "grip-both-desk-laptop" : "grip-right-sword-wand"));
    const overrides = gripPreset ? buildStagePropGripJointOverrides(host.selectedModelJoints ?? [], gripPreset) : [];
    if (overrides.length > 0) {
      const keys = new Set(overrides.map((o) => o.jointKey));
      host.updateCustomModelPose(actorNode.id, (cur) => ({ ...cur, joints: [...(cur?.joints ?? []).filter((j) => !keys.has(j.jointKey)), ...overrides] }));
    }
  }
  return { ok: true as const, binding: { actorId, socketSlot, meshyPropId: entry.id, localOffsetMeters } as UnifiedSceneSocketBinding, worldPosition, summaryKo: `“${entry.labelKo}”을(를) ${actorNode.label}의 ${socketSlot} 소켓에 연동했어요.` };
}
