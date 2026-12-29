import { Matrix3, Raycaster, Vector3, type Box3, type Object3D } from "three";

import { stageBundleFurnitureSpots } from "./studio-stage-bundle-layout";
import { STAGE_BUNDLE_DIMENSIONS } from "./studio-stage-bundle-metrics";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { stageModelTransformCurrent } from "./studio-stage-floor-contact";
import { readStageInstanceBounds } from "./studio-stage-instanced-framing";
import { stagePackFile } from "./studio-stage-mcp-asset-packs";
import { readStageVerticalExtent } from "./studio-stage-model-contact";
import { createStageModelResolver, stageCatalogEntryForHash } from "./studio-stage-model-identity";
import { createStageSelectionCheck } from "./studio-stage-selection";
import { stageTabletop, tabletopChoices, type StageTabletop } from "./studio-stage-tabletop";
import { tableFrame, tabletopBounds } from "./studio-stage-tabletop-frame";
import type { StageTabletopHost } from "./studio-stage-tabletop-scene";

type Host = Parameters<typeof createStageModelResolver>[0] & Pick<StageTabletopHost,
  "primitiveObjectsRef" | "effectivelyVisibleLayerIds">;
type Frame = NonNullable<ReturnType<typeof tableFrame>>;

// 포차 탁자처럼 무대 묶음과 상판 도구가 같은 가구를 쓴다. 벤치에는 실측한 자리만 있다.
function furniture(hash: string) {
  const surface = stageTabletop(hash);
  const entry = stagePackFile(hash.slice(7));
  const spots = entry && stageBundleFurnitureSpots(entry);
  const size = surface?.size ?? (spots && entry && STAGE_BUNDLE_DIMENSIONS[entry.id]);
  if (!size) return null;
  return { surface, size, spots, top: surface?.top ?? 0 };
}

function independent(model: StudioStageModel) {
  return !model.parentId && !model.linkedSourceId && !model.handGrip;
}

function currentObject(h: Host, model: StudioStageModel) {
  const root = h.primitiveObjectsRef?.current.get(model.id);
  if (!root || !stageModelTransformCurrent(model, root)) return null;
  for (let parent = root.parent; parent; parent = parent.parent) if (!parent.visible) return null;
  return root;
}

/** 화면에는 선택 가능한 가구만 표시한다. 실제 접촉 여부는 버튼을 누를 때 확인한다. */
export function selectedTabletopSupport(h: StageTabletopHost) {
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  if (!ids || ids.size !== 1 || !h.setSelectedIds || h.open === false) return null;
  const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
  const model = models.find(item => ids.has(item.id));
  if (!model || !independent(model) || h.effectivelyVisibleLayerIds?.has(model.id) === false) return null;
  const { kind, locked, contentHash } = createStageModelResolver(h)(model);
  return !locked && kind === "prop" && contentHash && furniture(contentHash) ? { model, contentHash } : null;
}

function inside(surface: StageTabletop, bounds: Box3) {
  const [cx, cz] = surface.center;
  const dx = Math.max(Math.abs(bounds.min.x - cx), Math.abs(bounds.max.x - cx));
  const dz = Math.max(Math.abs(bounds.min.z - cz), Math.abs(bounds.max.z - cz));
  const edge = surface.outline;
  return typeof edge === "number" ? Math.hypot(dx, dz) <= edge : dx <= edge[0] && dz <= edge[1];
}

function contact(frame: Frame, table: NonNullable<ReturnType<typeof furniture>>, item: Object3D,
  id: string, ordinary: boolean) {
  const slot = table.spots?.[id];
  const extent = readStageVerticalExtent(item);
  if (extent) {
    const { x, y, z } = extent.base.applyMatrix4(frame.project);
    const radius = extent.radius / frame.unit;
    if (Math.abs(x) > table.size[0] / 2 + radius || Math.abs(z) > table.size[2] / 2 + radius) return false;
    if (Math.abs(y) > 0.01 && (!slot || Math.abs(y + table.top - slot[1]) > 0.01)) return false;
  }
  const { bounds } = tabletopBounds(item, frame.project);
  if (bounds.isEmpty()) return false;
  const foot = bounds.getCenter(new Vector3()).setY(bounds.min.y);
  // 교재 위 노트북처럼 기본 상판보다 높은 자리는 지정된 소품과 좌표만 허용한다.
  const fixed = slot && bounds.min.x >= -table.size[0] / 2 && bounds.max.x <= table.size[0] / 2
    && bounds.min.z >= -table.size[2] / 2 && bounds.max.z <= table.size[2] / 2
    && Math.hypot(foot.x - slot[0], foot.z - slot[2]) <= 0.015
    && Math.abs(foot.y + table.top - slot[1]) <= 0.006;
  if (!fixed && !(ordinary && table.surface && Math.abs(foot.y) <= 0.005 && inside(table.surface, bounds))) return false;
  const point = foot.applyMatrix4(frame.project.clone().invert());
  const margin = 0.007 * frame.scale.y;
  const ray = new Raycaster(point.clone().setY(point.y + margin), new Vector3(0, -1, 0), 0, 2 * margin);
  const [hit] = ray.intersectObjects(frame.meshes, false);
  if (!hit?.face) return false;
  const normal = hit.face.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(hit.object.matrixWorld));
  return Math.abs(normal.y) > 0.65;
}

/** 소품 ID에 실제로 닿은 가구 ID를 대응시킨다. 배치/저장 문서에는 연결 관계를 추가하지 않는다. */
export function stageTabletopContacts(h: Host, models: readonly StudioStageModel[],
  primitives: readonly Pick<StudioStageModel, "id" | "parentId">[], scope: ReadonlySet<string> | string) {
  const links = new Map<string, string>();
  const selection = typeof scope === "string" ? null : scope;
  if (models.length < 2 || (selection && selection.size < 2)) return links;
  const nodes = [...models, ...primitives];
  const check = createStageSelectionCheck(nodes, h.effectivelyVisibleLayerIds);
  const parents = new Set(nodes.map(node => node.parentId));
  const resolve = createStageModelResolver(h);
  const entries = models.flatMap(model => {
    if ((selection && !selection.has(model.id)) || !independent(model) || parents.has(model.id)) return [];
    const issue = check(model.id);
    if (issue && !(selection && issue === "locked")) return [];
    const { contentHash, kind, locked } = resolve(model);
    if (!contentHash || kind !== "prop" || (locked && !selection)) return [];
    // 상판에서 따로 고른 공방 소품도 묶음 소품과 같은 검증된 해시로 찾는다.
    const entry = stageCatalogEntryForHash(contentHash);
    return [{ model, entry, locked, table: furniture(contentHash) }];
  });
  const props = entries.flatMap(({ model, entry, locked }) => entry ? [{ model, entry, locked }] : []);
  // 직접 선택할 때는 기준 가구부터 검사한 뒤 그 소품과 겹칠 수 있는 다른 받침만 비교한다.
  if (typeof scope === "string") entries.sort((a, b) => Number(b.model.id === scope) - Number(a.model.id === scope));
  for (const { model, table, locked } of entries) {
    if (!table) continue;
    const other = typeof scope === "string" && model.id !== scope;
    if (other && !links.size) break;
    const choices = new Set(table.surface && tabletopChoices(table.surface).map(item => item.entry.sha256));
    const candidates = props.filter(prop => (!other || links.has(prop.model.id))
      && (choices.has(prop.entry.sha256) || table.spots?.[prop.entry.id]));
    if (!candidates.length) continue;
    // 기준 가구와 변환 대상은 편집용 개체가 있어야 한다. 다른 받침의 중복 접촉만 인스턴스로 대조한다.
    const root = other && !h.primitiveObjectsRef?.current.has(model.id)
      ? readStageInstanceBounds(h.primitiveObjectsRef, model)?.contactSurface() : currentObject(h, model);
    if (!root) return "unavailable";
    const frame = tableFrame(root, table);
    if (!frame) return "unavailable";
    for (const { model: prop, entry, locked: propLocked } of candidates) {
      let object = currentObject(h, prop);
      if (!selection && !h.primitiveObjectsRef?.current.has(prop.id)) {
        const instance = readStageInstanceBounds(h.primitiveObjectsRef, prop, frame.project);
        if (!instance) return "unavailable";
        const { min, max } = instance.bounds;
        const [width, , depth] = table.size;
        if (min.x > width / 2 || max.x < -width / 2 || min.z > depth / 2 || max.z < -depth / 2) continue;
        object = instance.contactSurface();
      }
      if (!object) return "unavailable";
      if (!contact(frame, table, object, entry.id, choices.has(entry.sha256))) continue;
      if (locked || propLocked) return "unavailable";
      if (links.has(prop.id)) return "ambiguous";
      links.set(prop.id, model.id);
    }
  }
  return links;
}

export function planTabletopSelection(h: StageTabletopHost, anchor: NonNullable<ReturnType<typeof selectedTabletopSupport>>) {
  if (h.frozenCut || h.isTransforming || h.isRestoringScene || h.physicsInteractionLocked || h.immersiveSceneActive
    || h.captureInFlightRef?.current || h.isCapturing || h.isBatchRenderingShots || h.placementActive
    || h.placementSession?.phase === "preview") return "unavailable";
  const current = selectedTabletopSupport(h);
  const id = anchor.model.id;
  if (!current || current.model.id !== id || current.contentHash !== anchor.contentHash
    || h.selectedIds && (h.selectedIds.size !== 1 || !h.selectedIds.has(id))) return "unavailable";
  const live = h.physicsRuntimeSourceRef?.current;
  const links = stageTabletopContacts(h, h.getCustomModels?.() ?? live?.customModels ?? h.customModels ?? [],
    live?.primitives ?? h.primitives ?? [], id);
  if (typeof links === "string") return links;
  const ids = new Set([id]);
  for (const [prop, host] of links) if (host === id) ids.add(prop);
  return ids.size > 1 ? ids : "empty";
}
