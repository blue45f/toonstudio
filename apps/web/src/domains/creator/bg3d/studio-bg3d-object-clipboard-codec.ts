/** 창 사이에는 엄격한 정본 JSON만 전달한다. GLB·출처 권위는 수신 창에서 다시 조회한다. */
import {
  createDefaultStudioBg3dSceneDocument, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES, type StudioBg3dSceneDocument, type StudioBg3dSceneNode,
} from "./studio-bg3d-scene-document";
import { collectStudioBg3dMaterialRows, collectStudioBg3dMaterialSelection,
  type StudioBg3dMaterialSources } from "./studio-bg3d-material-editing-plan";
import { studioBg3dMaterialDocumentForNodes } from "../contracts/studio-bg3d-material-dependencies";
import { calculateStudioBg3dThreeReparentTransform } from "./studio-bg3d-three-hierarchy";
import { collectStudioBg3dEffectivelyVisibleEntityIds, readStudioBg3dHiddenTagSet } from "./studio-bg3d-hierarchy";
import { normalizedRotation } from "../contracts/studio-bg3d-scene-document-primitives";

export const STUDIO_BG3D_OBJECT_CLIPBOARD_PREFIX = "TOONSTUDIO_BG3D_OBJECTS_V1\n";
const encoder = new TextEncoder();
const MAX_TEXT_BYTES = STUDIO_BG3D_SCENE_DOCUMENT_MAX_BYTES + 64;

export function strictStudioBg3dClipboardDocument(input: StudioBg3dSceneDocument): StudioBg3dSceneDocument {
  const serialized = serializeStudioBg3dSceneDocument(input);
  const parsed = serialized === null ? null : parseStudioBg3dSceneDocument(serialized);
  if (!parsed || parsed.nodes.length !== input.nodes.length || parsed.attachments.length !== input.attachments.length
    || parsed.materialEditing?.definitions.length !== input.materialEditing?.definitions.length) {
    throw new Error("선택한 오브젝트의 계층과 재질을 손실 없이 복사할 수 없어요.");
  }
  return parsed;
}

/** 입력창의 평문·이미지는 가로채지 않는다. 우리 형식의 손상된 입력만 명시적으로 실패한다. */
export function parseStudioBg3dObjectClipboard(text: string): StudioBg3dSceneDocument | null {
  if (!text.startsWith(STUDIO_BG3D_OBJECT_CLIPBOARD_PREFIX)) return null;
  if (text.length > MAX_TEXT_BYTES || encoder.encode(text).byteLength > MAX_TEXT_BYTES) {
    throw new Error("복사한 배경 오브젝트가 클립보드 크기 한도를 넘었어요.");
  }
  const source = text.slice(STUDIO_BG3D_OBJECT_CLIPBOARD_PREFIX.length);
  const document = parseStudioBg3dSceneDocument(source);
  if (!document || !document.nodes.length || serializeStudioBg3dSceneDocument(document) !== source
    || document.shots !== undefined || document.activeShotId !== undefined || document.measurements !== undefined
    || document.pinnedVersionedCut !== undefined || document.sceneRecipe !== undefined || document.meta !== undefined) {
    throw new Error("복사한 배경 오브젝트 형식이 손상됐어요. 원본 창에서 다시 복사해 주세요.");
  }
  const referenced = new Set(document.nodes.flatMap((node) => node.materialSlots?.map((binding) => binding.materialId) ?? []));
  if (document.materialEditing?.definitions.some((definition) => !referenced.has(definition.id))) {
    throw new Error("클립보드에 연결되지 않은 공유 재질이 있어요. 원본 창에서 다시 복사해 주세요.");
  }
  return document;
}

export function serializeStudioBg3dObjectClipboard(document: StudioBg3dSceneDocument): string {
  const serialized = serializeStudioBg3dSceneDocument(document);
  if (!serialized) throw new Error("선택한 배경 오브젝트를 클립보드에 기록하지 못했어요.");
  const text = STUDIO_BG3D_OBJECT_CLIPBOARD_PREFIX + serialized;
  if (!parseStudioBg3dObjectClipboard(text)) throw new Error("복사한 배경 오브젝트를 확인하지 못했어요.");
  return text;
}

/** 부모를 복사하면 자손도 포함한다. 독립 복사의 외부 연결만 해제하고 실제 월드 TRS를 보존한다. */
export function createStudioBg3dObjectClipboardDocument(input: {
  readonly document: StudioBg3dSceneDocument;
  readonly selectedIds: ReadonlySet<string>;
  readonly sources: StudioBg3dMaterialSources;
}): { readonly document: StudioBg3dSceneDocument; readonly nodeIds: ReadonlySet<string> } {
  const document = strictStudioBg3dClipboardDocument(input.document);
  const selected = collectStudioBg3dMaterialSelection(document, input.selectedIds);
  const byId = new Map(document.nodes.map((node) => [node.id, node]));
  const components = new Set(document.nodes.flatMap((node) => node.componentRef ? [node.componentRef.id] : []));
  if (!input.selectedIds.size || [...input.selectedIds].some((id) => !byId.has(id) && !components.has(id))) {
    throw new Error("복사할 배경 오브젝트를 먼저 선택해 주세요.");
  }
  const entities = document.nodes.map((node) => ({ id: node.id, parentId: node.parentId, ...node.transform }));
  const visible = collectStudioBg3dEffectivelyVisibleEntityIds(document.nodes, readStudioBg3dHiddenTagSet(document));
  const definitions = new Set(document.materialEditing?.definitions.map((definition) => definition.id));
  const selectedNodes = document.nodes.filter((node) => selected.has(node.id));
  const rows = definitions.size ? collectStudioBg3dMaterialRows({ ...document, nodes: selectedNodes }, input.sources) : [];
  for (const node of selectedNodes) if (node.kind === "model") {
    const attachment = document.attachments.find((entry) => entry.id === node.attachmentId);
    if (!attachment || !input.sources.has(attachment.hash)) throw new Error("선택한 모델 원본을 불러온 뒤 복사해 주세요.");
  }
  const nodes: StudioBg3dSceneNode[] = selectedNodes.map((node) => {
    const externalParent = node.parentId && !selected.has(node.parentId);
    const transform = externalParent ? calculateStudioBg3dThreeReparentTransform(entities, node.id, null) : node.transform;
    if (!transform) throw new Error("부모의 비균일 배율 때문에 선택만 분리하면 형태가 바뀌어요. 부모도 함께 복사해 주세요.");
    const { linkedSourceId, materialSlots: _bindings, ...rest } = node;
    const bindings = new Map((node.materialSlots ?? []).map((binding) => [binding.surfaceId, binding]));
    // 암시적인 source/instance 재질도 명시 연결로 만든다. 대상 장면의 같은 원본 재질을 덮지 않는다.
    for (const row of rows) if (row.nodeId === node.id && definitions.has(row.definition.id)) {
      bindings.set(row.surfaceId, { surfaceId: row.surfaceId, materialId: row.definition.id });
    }
    return { ...rest, ...(externalParent && node.kind === "model" && node.handGrip ? { handGrip: undefined } : {}),
      transform: { ...transform, rotation: normalizedRotation(transform.rotation) }, parentId: externalParent ? null : node.parentId ?? null,
      visible: visible.has(node.id),
      ...(linkedSourceId && selected.has(linkedSourceId) ? { linkedSourceId } : {}),
      ...(bindings.size ? { materialSlots: [...bindings.values()] } : {}) };
  });
  const ids = new Set(nodes.flatMap((node) => node.kind === "model" ? [node.attachmentId] : []));
  const pruned = studioBg3dMaterialDocumentForNodes(document,
    document.attachments.filter((attachment) => ids.has(attachment.id)), nodes);
  const referenced = new Set(nodes.flatMap((node) => node.materialSlots?.map((binding) => binding.materialId) ?? []));
  const materialDefinitions = pruned.materialEditing?.definitions.filter((definition) => referenced.has(definition.id)) ?? [];
  const result = strictStudioBg3dClipboardDocument({ ...createDefaultStudioBg3dSceneDocument(),
    budgets: document.budgets, quality: document.quality,
    nodes: pruned.nodes, attachments: pruned.attachments,
    ...(materialDefinitions.length ? { materialEditing: { version: 1, definitions: materialDefinitions } } : {}) });
  serializeStudioBg3dObjectClipboard(result);
  return { document: result, nodeIds: new Set(nodes.map((node) => node.id)) };
}
