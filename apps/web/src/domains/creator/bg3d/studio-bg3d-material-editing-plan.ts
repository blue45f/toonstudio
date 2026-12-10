/** 공유 재질 편집·칠하기·표면 고유화는 정본 전체를 검사한 뒤 한 번에 커밋할 계획으로 반환한다. */
import * as THREE from "three";
import { createStudioBg3dImplicitMaterialDefinition, studioBg3dImplicitMaterialId, type StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { collectStudioBg3dMaterialSlots, isStudioBg3dEditableMaterial, type StudioBg3dMaterialSlot } from "./studio-bg3d-material-slots";
import { assertStudioBg3dMaterialSurfaceCompatibility } from "./studio-bg3d-material-compatibility";
import type { StudioBg3dModelNode, StudioBg3dSceneDocument, StudioBg3dSceneNode } from "./studio-bg3d-scene-document-types";

export interface StudioBg3dMaterialTarget { readonly nodeId: string; readonly surfaceId: string }
export interface StudioBg3dMaterialRow extends StudioBg3dMaterialTarget {
  readonly key: string;
  readonly node: StudioBg3dModelNode;
  readonly slot: StudioBg3dMaterialSlot;
  readonly definition: StudioBg3dMaterialDefinition;
  readonly editable: boolean;
  readonly supportsOpacity: boolean;
  readonly supportsPbr: boolean;
  readonly supportsEmission: boolean;
}
export type StudioBg3dMaterialSources = ReadonlyMap<string, THREE.Object3D>;
export type StudioBg3dMaterialAction =
  | { readonly type: "edit"; readonly target: StudioBg3dMaterialTarget; readonly definition: StudioBg3dMaterialDefinition }
  | { readonly type: "unique"; readonly target: StudioBg3dMaterialTarget }
  | { readonly type: "paint"; readonly target: StudioBg3dMaterialTarget; readonly material: StudioBg3dMaterialDefinition }
  | { readonly type: "paint-selection"; readonly nodeIds: readonly string[]; readonly material: StudioBg3dMaterialDefinition };
export interface StudioBg3dMaterialPlan {
  readonly document: StudioBg3dSceneDocument;
  readonly affectedNodeIds: readonly string[];
  readonly selectedMaterialId: string;
  readonly label: string;
}
export function studioBg3dMaterialTargetKey(target: StudioBg3dMaterialTarget): string {
  return JSON.stringify([target.nodeId, target.surfaceId]);
}
export function resolveStudioBg3dSourceMaterial(definition: StudioBg3dMaterialDefinition, sources: StudioBg3dMaterialSources): THREE.Material | null {
  const root = sources.get(definition.source.attachmentHash);
  return root ? collectStudioBg3dMaterialSlots(root).find((slot) => slot.materialKey === definition.source.materialKey)?.material ?? null : null;
}
export function collectStudioBg3dMaterialRows(document: StudioBg3dSceneDocument, sources: StudioBg3dMaterialSources): readonly StudioBg3dMaterialRow[] {
  const definitions = new Map(document.materialEditing?.definitions.map((definition) => [definition.id, definition]));
  const attachments = new Map(document.attachments.map((attachment) => [attachment.id, attachment]));
  const rows: StudioBg3dMaterialRow[] = [];
  for (const node of document.nodes) {
    if (node.kind !== "model") continue;
    const attachment = attachments.get(node.attachmentId), root = attachment ? sources.get(attachment.hash) : undefined;
    if (!attachment || !root) continue;
    const slots = collectStudioBg3dMaterialSlots(root);
    if (node.materialSlots?.some((binding) => !slots.some((slot) => slot.surfaceId === binding.surfaceId))) {
      throw new Error("저장한 재질 표면을 원본 모델에서 찾을 수 없어요.");
    }
    for (const slot of slots) {
      const source = { attachmentHash: attachment.hash, materialKey: slot.materialKey };
      const binding = node.materialSlots?.find(({ surfaceId }) => surfaceId === slot.surfaceId);
      if (binding && !definitions.has(binding.materialId)) throw new Error("표면에 연결된 공유 재질이 없어요.");
      const definition = definitions.get(binding?.materialId ?? studioBg3dImplicitMaterialId(source, node)) ?? createStudioBg3dImplicitMaterialDefinition(source, node);
      const material = resolveStudioBg3dSourceMaterial(definition, sources);
      if (rows.length >= 65_536) throw new Error("한 번에 편집할 수 있는 표면 수를 넘었어요.");
      rows.push({ key: studioBg3dMaterialTargetKey({ nodeId: node.id, surfaceId: slot.surfaceId }), nodeId: node.id,
        surfaceId: slot.surfaceId, node, slot, definition,
        editable: definition.settings.surfaceMaterialId === undefined && material !== null && isStudioBg3dEditableMaterial(material) && isStudioBg3dEditableMaterial(slot.material),
        supportsOpacity: material !== null && (material.transparent || material.opacity < 1 || material.alphaTest > 0 || definition.image !== undefined || definition.settings.opacityMultiplier < 1),
        supportsPbr: material instanceof THREE.MeshStandardMaterial,
        supportsEmission: material !== null && "emissive" in material && material.emissive instanceof THREE.Color });
    }
  }
  return rows;
}

export function collectStudioBg3dMaterialSelection(document: StudioBg3dSceneDocument, selectedIds: ReadonlySet<string>): ReadonlySet<string> {
  const selected = new Set(selectedIds);
  for (const node of document.nodes) if (node.componentRef && selectedIds.has(node.componentRef.id)) selected.add(node.id);
  for (let pass = 0; pass < document.nodes.length; pass += 1) {
    let changed = false;
    for (const node of document.nodes) if (!selected.has(node.id) && node.parentId && selected.has(node.parentId)) {
      selected.add(node.id); changed = true;
    }
    if (!changed) break;
  }
  return selected;
}
function locked(nodes: ReadonlyMap<string, StudioBg3dSceneNode>, nodeId: string): boolean {
  const visited = new Set<string>();
  let node = nodes.get(nodeId);
  while (node) {
    if (visited.has(node.id) || node.locked) return true;
    visited.add(node.id);
    node = node.parentId ? nodes.get(node.parentId) : undefined;
  }
  return false;
}
function uniqueId(definitions: readonly StudioBg3dMaterialDefinition[]): string {
  const ids = new Set(definitions.map(({ id }) => id));
  let ordinal = 1;
  while (ids.has(`local:${ordinal}`)) ordinal += 1;
  return `local:${ordinal}`;
}
function assertEditableDefinition(definition: StudioBg3dMaterialDefinition, sources: StudioBg3dMaterialSources, previous: StudioBg3dMaterialDefinition): void {
  const source = resolveStudioBg3dSourceMaterial(definition, sources);
  if (!source || !isStudioBg3dEditableMaterial(source)) throw new Error("이 재질은 아직 표면 편집을 지원하지 않아요.");
  if (!source.transparent && source.opacity === 1 && source.alphaTest === 0 && !definition.image
    && previous.settings.opacityMultiplier === 1 && definition.settings.opacityMultiplier !== 1) {
    throw new Error("원본에 투명도가 있는 재질만 투명도를 조절할 수 있어요.");
  }
  if (!(source instanceof THREE.MeshStandardMaterial) && (definition.settings.roughness !== null || definition.settings.metalness !== null)) {
    throw new Error("반사 설정은 PBR 재질에서 사용할 수 있어요.");
  }
  if (!("emissive" in source && source.emissive instanceof THREE.Color) && definition.settings.emissiveIntensity !== null) {
    throw new Error("발광은 원본이 발광 채널을 지원하는 재질에서 사용할 수 있어요.");
  }
}

export function planStudioBg3dMaterialEdit(document: StudioBg3dSceneDocument, sources: StudioBg3dMaterialSources, action: StudioBg3dMaterialAction): StudioBg3dMaterialPlan {
  const rows = collectStudioBg3dMaterialRows(document, sources);
  const selection = action.type === "paint-selection" ? collectStudioBg3dMaterialSelection(document, new Set(action.nodeIds)) : null;
  const target = action.type === "paint-selection" ? rows.find(row => selection?.has(row.nodeId))
    : rows.find((row) => row.key === studioBg3dMaterialTargetKey(action.target));
  if (!target?.editable) throw new Error("편집할 모델 표면을 먼저 선택해 주세요.");
  const definitions = [...(document.materialEditing?.definitions ?? [])];
  let definition = target.definition;
  let previous = definition;
  if (action.type === "edit") {
    if (action.definition.id !== definition.id || action.definition.source.attachmentHash !== definition.source.attachmentHash
      || action.definition.source.materialKey !== definition.source.materialKey) throw new Error("편집 중인 재질 원본이 바뀌었어요.");
    definition = action.definition;
  } else if (action.type === "unique") definition = { ...definition, id: uniqueId(definitions) };
  else {
    definition = definitions.find(({ id }) => id === action.material.id) ?? rows.find((row) => row.definition.id === action.material.id)?.definition ?? action.material;
    previous = definition;
    if (definition.source.attachmentHash !== action.material.source.attachmentHash || definition.source.materialKey !== action.material.source.materialKey) {
      throw new Error("추출한 재질의 원본이 바뀌었어요. 다시 추출해 주세요.");
    }
    if (definition.id.startsWith("local:") && JSON.stringify(definition) !== JSON.stringify(action.material)) throw new Error("추출한 고유 재질이 변경됐어요. 다시 추출해 주세요.");
  }
  assertEditableDefinition(definition, sources, previous);
  const affected = selection ? rows.filter(row => selection.has(row.nodeId))
    : action.type === "edit" ? rows.filter((row) => row.definition.id === definition.id) : [target];
  const affectedByNode = new Map<string, StudioBg3dMaterialRow[]>(), nodeIndex = new Map(document.nodes.map(node => [node.id, node]));
  for (const row of affected) { const group = affectedByNode.get(row.nodeId) ?? []; group.push(row); affectedByNode.set(row.nodeId, group); }
  if (affected.some(row => !row.editable) || [...affectedByNode.keys()].some(id => locked(nodeIndex, id)))
    throw new Error("공유하는 표면 또는 부모가 잠겨 있어 재질을 변경하지 않았어요.");
  const source = resolveStudioBg3dSourceMaterial(definition, sources);
  if (!source) throw new Error("공유 재질 원본을 불러온 뒤 변경해 주세요.");
  const attachmentHashes = new Map(document.attachments.map((attachment) => [attachment.id, attachment.hash]));
  for (const row of affected) {
    // 같은 GLTF 재질도 메시의 정점 색상 유무에 따라 parser가 재질 변형을 만든다.
    const variant = attachmentHashes.get(row.node.attachmentId) === definition.source.attachmentHash
      && row.slot.materialKey === definition.source.materialKey ? row.slot.material : source;
    assertStudioBg3dMaterialSurfaceCompatibility(row.slot, variant, definition);
  }
  const index = definitions.findIndex(({ id }) => id === definition.id);
  if (index >= 0) definitions[index] = definition; else definitions.push(definition);
  const nodes = document.nodes.map((node) => {
    if (node.kind !== "model" || action.type === "edit") return node;
    const surfaces = affectedByNode.get(node.id);
    if (!surfaces?.length) return node;
    const surfaceIds = new Set(surfaces.map(row => row.surfaceId));
    const bindings = (node.materialSlots ?? []).filter(({ surfaceId }) => !surfaceIds.has(surfaceId));
    return { ...node, materialSlots: [...bindings, ...surfaces.map(row => ({ surfaceId: row.surfaceId, materialId: definition.id }))] };
  });
  const candidate: StudioBg3dSceneDocument = { ...document, nodes, materialEditing: { version: 1, definitions } };
  const serialized = serializeStudioBg3dSceneDocument(candidate);
  const parsed = serialized ? parseStudioBg3dSceneDocument(serialized) : null;
  if (!parsed) throw new Error("재질 값이나 이미지가 장면 저장 한도를 넘어 변경하지 않았어요.");
  return { document: parsed, affectedNodeIds: [...affectedByNode.keys()], selectedMaterialId: definition.id,
    label: action.type === "edit" ? "공유 재질 편집" : action.type === "unique" ? "선택 표면 재질 고유화"
      : action.type === "paint-selection" ? "선택 모델 전체 재질 교체" : "표면에 재질 칠하기" };
}
