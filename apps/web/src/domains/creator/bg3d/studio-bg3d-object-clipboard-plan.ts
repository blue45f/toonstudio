/** 복사한 계층에 새 ID와 독립 재질 정의를 부여한다. 기존 장면은 계획 단계에서 변경하지 않는다. */
import * as THREE from "three";
import { canonicalizeStudioBg3dCommandState } from "./studio-bg3d-command-core";
import { strictStudioBg3dClipboardDocument } from "./studio-bg3d-object-clipboard-codec";
import { decomposeStudioBg3dThreeLocalMatrix } from "./studio-bg3d-three-hierarchy";
import type { StudioBg3dModelAttachment, StudioBg3dSceneDocument, StudioBg3dSceneNode } from "./studio-bg3d-scene-document";
import type { StudioBg3dMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import { normalizedRotation } from "../contracts/studio-bg3d-scene-document-primitives";

const ID = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,79}$/u;
function allocate(occupied: Set<string>, createId: () => string): string {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const id = createId();
    if (!ID.test(id) || ["__proto__", "constructor", "prototype"].includes(id) || occupied.has(id)) continue;
    occupied.add(id); return id;
  }
  throw new Error("붙여넣을 오브젝트의 고유 식별자를 만들지 못했어요.");
}
function compatibleAttachment(left: StudioBg3dModelAttachment, right: StudioBg3dModelAttachment): boolean {
  return left.hash === right.hash && left.byteSize === right.byteSize && left.mime === right.mime
    && canonicalizeStudioBg3dCommandState(left.rights) === canonicalizeStudioBg3dCommandState(right.rights);
}
export interface StudioBg3dObjectClipboardInsertion {
  readonly incoming: StudioBg3dSceneDocument;
  readonly combined: StudioBg3dSceneDocument;
  readonly nodeIds: readonly string[];
}

export function prepareStudioBg3dObjectClipboardInsertion(input: {
  readonly destination: StudioBg3dSceneDocument;
  readonly source: StudioBg3dSceneDocument;
  readonly createId: () => string;
}): StudioBg3dObjectClipboardInsertion {
  const destination = strictStudioBg3dClipboardDocument(input.destination), source = strictStudioBg3dClipboardDocument(input.source);
  if (!source.nodes.length || destination.nodes.length + source.nodes.length > destination.budgets.complexity.maxNodes) {
    throw new Error("현재 장면의 오브젝트 한도를 넘어서 붙여넣지 않았어요.");
  }
  const occupied = new Set([...destination.nodes, ...source.nodes].map((node) => node.id));
  const nodeIds = new Map(source.nodes.map((node) => [node.id, allocate(occupied, input.createId)]));
  const componentIds = new Map<string, string>();
  for (const node of destination.nodes) if (node.componentRef) occupied.add(node.componentRef.id);
  for (const node of source.nodes) if (node.componentRef && !componentIds.has(node.componentRef.id)) {
    componentIds.set(node.componentRef.id, allocate(occupied, input.createId));
  }
  const attachmentIds = new Map<string, string>(), attachments = [...destination.attachments];
  const occupiedAttachments = new Set([...attachments.map((entry) => entry.id), ...occupied]);
  for (const attachment of source.attachments) {
    const existing = attachments.find((entry) => entry.hash === attachment.hash);
    if (existing && !compatibleAttachment(existing, attachment)) throw new Error("같은 모델의 출처 정보가 달라 붙여넣지 않았어요.");
    const id = existing?.id ?? allocate(occupiedAttachments, input.createId);
    attachmentIds.set(attachment.id, id);
    if (!existing) attachments.push({ ...attachment, id });
  }
  const definitions = [...(destination.materialEditing?.definitions ?? [])], materialIds = new Map<string, string>();
  const incomingDefinitions: StudioBg3dMaterialDefinition[] = [];
  const occupiedMaterials = new Set(definitions.map((definition) => definition.id));
  let ordinal = 1;
  for (const definition of source.materialEditing?.definitions ?? []) {
    while (occupiedMaterials.has(`local:${ordinal}`)) ordinal += 1;
    const id = `local:${ordinal++}`; occupiedMaterials.add(id); materialIds.set(definition.id, id);
    incomingDefinitions.push({ ...definition, id });
  }
  const nodes: StudioBg3dSceneNode[] = source.nodes.map((node) => {
    const id = nodeIds.get(node.id), parentId = node.parentId ? nodeIds.get(node.parentId) : null;
    if (!id || parentId === undefined) throw new Error("복사한 오브젝트의 부모 연결을 확인하지 못했어요.");
    const { linkedSourceId, materialSlots, componentRef, ...rest } = node;
    const linked = linkedSourceId ? nodeIds.get(linkedSourceId) : undefined;
    const componentId = componentRef ? componentIds.get(componentRef.id) : undefined;
    const bindings = materialSlots?.map((binding) => {
      const materialId = materialIds.get(binding.materialId);
      if (!materialId) throw new Error("복사한 표면의 재질 정의를 확인하지 못했어요.");
      return { ...binding, materialId };
    });
    const common = { ...rest, id, parentId, ...(linked ? { linkedSourceId: linked } : {}),
      ...(componentRef && componentId ? { componentRef: { ...componentRef, id: componentId } } : {}),
      ...(bindings?.length ? { materialSlots: bindings } : {}) };
    if (node.kind === "primitive") return { ...common, kind: "primitive", primitiveKind: node.primitiveKind, color: node.color };
    const attachmentId = attachmentIds.get(node.attachmentId);
    if (!attachmentId) throw new Error("복사한 모델의 원본 연결을 확인하지 못했어요.");
    return { ...common, kind: "model", attachmentId };
  });
  const incoming = strictStudioBg3dClipboardDocument({ ...source, nodes,
    attachments: source.attachments.map((attachment) => {
      const id = attachmentIds.get(attachment.id), mapped = attachments.find((entry) => entry.id === id);
      if (!mapped) throw new Error("붙여넣을 모델의 첨부 정보가 없어요.");
      return mapped;
    }), ...(incomingDefinitions.length ? { materialEditing: { version: 1, definitions: incomingDefinitions } } : {}) });
  const allDefinitions = [...definitions, ...incomingDefinitions];
  const combined = strictStudioBg3dClipboardDocument({ ...destination, attachments, nodes: [...destination.nodes, ...nodes],
    ...(allDefinitions.length ? { materialEditing: { version: 1, definitions: allDefinitions } } : {}) });
  return { incoming, combined, nodeIds: nodes.map((node) => node.id) };
}

/** 배치 포즈의 월드 delta는 선택의 루트에만 적용한다. 자손은 원래 로컬 TRS를 유지한다. */
export function transformStudioBg3dObjectClipboard(document: StudioBg3dSceneDocument, delta: THREE.Matrix4): StudioBg3dSceneDocument {
  const ids = new Set(document.nodes.map((node) => node.id));
  if (!delta.elements.every(Number.isFinite)) throw new Error("붙여넣기 배치 위치가 올바르지 않아요.");
  const nodes = document.nodes.map((node) => {
    if (node.parentId && ids.has(node.parentId)) return node;
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(...node.transform.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...node.transform.rotation, "XYZ")), new THREE.Vector3(...node.transform.scale));
    const transform = decomposeStudioBg3dThreeLocalMatrix(delta.clone().multiply(matrix));
    if (!transform) throw new Error("배치한 계층의 형태가 바뀌므로 붙여넣기를 확정하지 않았어요.");
    return { ...node, transform: { ...transform, rotation: normalizedRotation(transform.rotation) } };
  });
  return strictStudioBg3dClipboardDocument({ ...document, nodes });
}
