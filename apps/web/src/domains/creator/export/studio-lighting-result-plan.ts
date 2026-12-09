import { isStudioNormalLightingAttachment, isStudioNormalLightingDocument, type StudioNormalLightingDocument } from "@toonstudio/contracts/studio-normal-lighting";
import type { El } from "../studio-element-model";
import { StudioImageLayerExportError, type StudioExportImageLayer } from "./studio-image-layer-export-contract";

export type StudioLightingResultRole = "source" | "color" | "composite" | "normal" | "shadow" | "light" | "output";
export interface StudioLightingResultSlot {
  readonly role: StudioLightingResultRole;
  readonly layerId: string | null;
  readonly layer: StudioExportImageLayer | null;
  readonly status: "ready" | "missing" | "not-used";
}
export interface StudioLightingResultPlan {
  readonly owner: StudioExportImageLayer;
  readonly document: StudioNormalLightingDocument;
  readonly slots: readonly StudioLightingResultSlot[];
}

function mismatch(): never {
  throw new StudioImageLayerExportError("조명 결과의 소유자·역할·참조 ID가 일치하지 않아요. 연결을 확인해 주세요.");
}

/** 이름·인접 순서 대신 저장된 소유자와 역할만 사용한다. 읽기 잠금은 파일 출력을 막지 않는다. */
export function planStudioLightingResultBundle(elements: readonly El[], selectedId?: string | null): StudioLightingResultPlan {
  if (new Set(elements.map(element => element.id)).size !== elements.length) mismatch();
  const selected = elements.find(element => element.id === selectedId);
  if (selected?.type !== "image") throw new StudioImageLayerExportError("완료된 조명 결과나 해당 원본 레이어를 선택해 주세요.");
  let owner = selected;
  if (selected.normalLightingAttachment !== undefined) {
    if (selected.normalLighting !== undefined || !isStudioNormalLightingAttachment(selected.normalLightingAttachment)) mismatch();
    const candidate = elements.find(element => element.id === selected.normalLightingAttachment?.ownerId);
    if (candidate?.type !== "image") mismatch();
    owner = candidate;
  }
  if (owner.normalLightingAttachment !== undefined || !isStudioNormalLightingDocument(owner.normalLighting)) mismatch();
  const document = owner.normalLighting;
  const references = [document.sourceLayerId, ...(document.normalLayerId ? [document.normalLayerId] : []), ...document.outputLayerIds];
  if (references.includes(owner.id) || new Set(references).size !== references.length) mismatch();
  const slots: StudioLightingResultSlot[] = [];
  const append = (id: string | null, role: StudioLightingResultRole) => {
    if (id === null) { slots.push({ role, layerId: null, layer: null, status: "not-used" }); return; }
    const layer = elements.find(element => element.id === id);
    if (!layer) { slots.push({ role, layerId: id, layer: null, status: "missing" }); return; }
    if (layer.type !== "image" || layer.normalLighting !== undefined
      || !isStudioNormalLightingAttachment(layer.normalLightingAttachment)
      || layer.normalLightingAttachment.ownerId !== owner.id) mismatch();
    const actualRole = layer.normalLightingAttachment.role;
    if (role === "output" ? actualRole !== "shadow" && actualRole !== "light" : actualRole !== role) mismatch();
    const resolvedRole = role === "output" ? actualRole : role;
    if (slots.some(slot => slot.status === "ready" && slot.role === resolvedRole)) mismatch();
    slots.push({ role: resolvedRole, layerId: id, layer, status: "ready" });
  };
  append(document.sourceLayerId, "source");
  slots.push({ role: document.output === "bake" ? "composite" : "color", layerId: owner.id, layer: owner, status: "ready" });
  append(document.normalLayerId, "normal");
  for (const id of document.outputLayerIds) append(id, "output");
  if (elements.some(element => element.type === "image"
    && element.normalLightingAttachment?.ownerId === owner.id && !references.includes(element.id))) mismatch();
  return { owner, document, slots };
}
