import { Box3, Matrix4, Vector3, type Object3D } from "three";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import { resolveStudioBg3dHierarchy } from "./studio-bg3d-hierarchy";
import { collectStudioBg3dSurfaceSelectionSubtreeIds, collectStudioBg3dSurfaceTargetPathIds } from "./studio-bg3d-surface-snap";
import { calculateStudioBg3dThreeWorldDeltaTransform, calculateStudioBg3dThreeWorldMatrix, type StudioBg3dThreeLocalTransform } from "./studio-bg3d-three-hierarchy";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import type { StudioBg3dSmartPlacementBounds, StudioBg3dSmartPlacementTransform } from "./studio-bg3d-smart-placement-types";

export interface StudioBg3dSmartPlacementSelection {
  readonly rootIds: readonly string[];
  readonly subtreeIds: readonly string[];
  readonly sources: readonly Object3D[];
  readonly bounds: StudioBg3dSmartPlacementBounds;
  plan(transform: StudioBg3dSmartPlacementTransform): ReadonlyMap<string, StudioBg3dThreeLocalTransform> | null;
}

/** 선택한 부모와 자식에 델타를 두 번 적용하지 않고 모든 루트를 한 번에 검증한다. */
export function prepareStudioBg3dSmartPlacementSelection(document: StudioBg3dSceneDocument, selectedIds: ReadonlySet<string>, objects: ReadonlyMap<string, Object3D>): StudioBg3dSmartPlacementSelection {
  if (selectedIds.size === 0 || selectedIds.size > 64) throw new Error("스마트 배치는 장면 객체를 1개부터 64개까지 선택해 주세요.");
  const nodeById = new Map(document.nodes.map(node => [node.id, node])), hierarchy = resolveStudioBg3dHierarchy(document.nodes);
  const rootIds: string[] = [], subtreeIds = new Set<string>(), sources: Object3D[] = [], bounds = new Box3();
  const entities = document.nodes.map(node => ({ id: node.id, parentId: node.parentId, ...node.transform }));
  const initial = new Map<string, { readonly world: Matrix4; readonly parent: Matrix4 | null }>();
  for (const id of selectedIds) {
    const path = collectStudioBg3dSurfaceTargetPathIds(id, hierarchy.parentById);
    if (!path || !nodeById.has(id)) throw new Error("선택한 객체의 계층을 찾지 못했어요.");
    if (path.slice(1).some(parent => selectedIds.has(parent))) continue;
    if (path.some(parent => nodeById.get(parent)?.locked)) throw new Error("선택한 객체와 부모의 잠금을 먼저 해제해 주세요.");
    const subtree = collectStudioBg3dSurfaceSelectionSubtreeIds(id, hierarchy.childrenByParent);
    if (!subtree || subtree.some(child => nodeById.get(child)?.locked)) throw new Error("잠긴 자식 객체를 포함한 계층은 스마트 배치하지 않았어요.");
    const object = objects.get(id); let visible = object !== undefined;
    for (let ancestor = object; ancestor; ancestor = ancestor.parent ?? undefined) if (!ancestor.visible) visible = false;
    const objectBounds = visible && object ? readStudioBg3dObjectWorldBounds(object, { visibleOnly: true }) : null;
    if (!object || !objectBounds) throw new Error("선택한 객체의 보이는 지오메트리가 준비되면 배치할 수 있어요.");
    const world = calculateStudioBg3dThreeWorldMatrix(entities, id), parentId = hierarchy.parentById.get(id);
    const parent = parentId ? calculateStudioBg3dThreeWorldMatrix(entities, parentId) : null;
    if (!world || (parentId && !parent)) throw new Error("선택한 객체의 월드 변환을 읽지 못했어요.");
    rootIds.push(id); sources.push(object); for (const child of subtree) subtreeIds.add(child);
    bounds.expandByPoint(new Vector3(...objectBounds.min)); bounds.expandByPoint(new Vector3(...objectBounds.max)); initial.set(id, { world, parent });
  }
  if (!rootIds.length || bounds.isEmpty()) throw new Error("배치할 수 있는 선택 객체가 없어요.");
  return {
    rootIds, subtreeIds: [...subtreeIds], sources,
    bounds: { min: [bounds.min.x, bounds.min.y, bounds.min.z], max: [bounds.max.x, bounds.max.y, bounds.max.z] },
    plan(transform) {
      const delta = new Matrix4().fromArray(transform.worldDelta), result = new Map<string, StudioBg3dThreeLocalTransform>();
      for (const [id, source] of initial) {
        const next = calculateStudioBg3dThreeWorldDeltaTransform({ initialDriverWorldMatrix: new Matrix4(), currentDriverWorldMatrix: delta,
          initialTargetWorldMatrix: source.world, targetParentWorldMatrix: source.parent });
        if (!next || next.position.some(value => Math.abs(value) > 10_000) || next.scale.some(value => value < 0.001 || value > 1_000)) return null;
        result.set(id, next);
      }
      return result;
    },
  };
}

/** 직렬화 경계를 통과한 정본과 런타임을 함께 반환한다. 미리보기에서는 호출하지 않는다. */
export function applyStudioBg3dSmartPlacementSelection(snapshot: StudioBg3dCanonicalDocumentSnapshot, canonical: StudioBg3dSceneDocument,
  transforms: ReadonlyMap<string, StudioBg3dThreeLocalTransform>): Omit<StudioBg3dCanonicalDocumentSnapshot, "revision"> | null {
  const nodes = canonical.nodes.map(node => { const transform = transforms.get(node.id); return transform ? { ...node, transform } : node; });
  const serialized = serializeStudioBg3dSceneDocument({ ...canonical, nodes });
  const document = serialized === null ? null : parseStudioBg3dSceneDocument(serialized); if (!document) return null;
  for (const [id, expected] of transforms) {
    const actual = document.nodes.find(node => node.id === id)?.transform;
    if (!actual || (["position", "rotation", "scale"] as const)
      .some(key => expected[key].some((value, i) => Math.abs(value - actual[key][i]) > 1e-8))) return null;
  }
  return { document,
    primitives: snapshot.primitives.map(primitive => { const transform = transforms.get(primitive.id); return transform ? { ...primitive, ...transform } : primitive; }),
    customModels: snapshot.customModels.map(model => { const transform = transforms.get(model.id); return transform ? { ...model, ...transform } : model; }),
  };
}
