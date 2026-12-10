/** 칠하기로 남은 원본 재질의 GLB를 장면에서 마지막 원본 물체가 지워진 뒤에도 보존한다. */
import type { StudioBg3dModelAttachment, StudioBg3dSceneDocument, StudioBg3dSceneNode } from "../bg3d/studio-bg3d-scene-document-types";
import { studioBg3dImplicitMaterialId, type StudioBg3dMaterialEditing, type StudioBg3dMaterialInstance } from "./studio-bg3d-material-editing";

export function usesStudioBg3dSurfaceMaterialEditing(editing: StudioBg3dMaterialEditing | undefined,
  model: StudioBg3dMaterialInstance & { readonly materialSlots?: readonly unknown[] }, attachmentHash: string): boolean {
  return Boolean(model.materialSlots?.length || editing?.definitions.some((definition) => definition.source.attachmentHash === attachmentHash
    && definition.id === studioBg3dImplicitMaterialId(definition.source, model)));
}

export function studioBg3dMaterialDocumentForNodes(
  base: StudioBg3dSceneDocument,
  attachments: readonly StudioBg3dModelAttachment[],
  nodes: readonly StudioBg3dSceneNode[],
): StudioBg3dSceneDocument {
  if (!base.materialEditing) return { ...base, attachments, nodes };
  const referenced = new Set(nodes.flatMap((node) => (node.materialSlots ?? []).map((binding) => binding.materialId)));
  const nodeAttachmentIds = new Set(nodes.flatMap((node) => node.kind === "model" ? [node.attachmentId] : []));
  const nodeHashes = new Set(attachments.filter((attachment) => nodeAttachmentIds.has(attachment.id)).map((attachment) => attachment.hash));
  const attachmentHashes = new Map(attachments.map((attachment) => [attachment.id, attachment.hash]));
  const definitions = base.materialEditing.definitions.filter((definition) => referenced.has(definition.id)
    || (definition.id.startsWith("source:") && nodeHashes.has(definition.source.attachmentHash))
    || (definition.id.startsWith("instance:") && nodes.some((node) => node.kind === "model"
      && attachmentHashes.get(node.attachmentId) === definition.source.attachmentHash
      && definition.id === studioBg3dImplicitMaterialId(definition.source, node))));
  const { materialEditing: _previous, ...withoutEditing } = base;
  if (!definitions.length) return { ...withoutEditing, attachments, nodes };
  const hashes = new Set(definitions.map((definition) => definition.source.attachmentHash));
  const retained = [...attachments];
  for (const attachment of base.attachments) {
    if (hashes.has(attachment.hash) && !retained.some(({ hash }) => hash === attachment.hash)) retained.push(attachment);
  }
  return { ...base, attachments: retained, nodes, materialEditing: { version: 1, definitions } };
}
