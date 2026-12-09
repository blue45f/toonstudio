import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../studio-layers";

import { planStudioFreeLayerEditNewLayer } from "./studio-free-image-layer-edit-plan";

import type { El, ImageEl } from "../studio-element-model";
import type { StudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";

export type StudioFreeImageRelightInsertion =
  | { readonly ok: true; readonly elements: El[] }
  | { readonly ok: false; readonly reason: "changed" | "locked" | "clipped" };

/** 새 조명 결과를 넣고 원본과 그 원본에 속한 조명 출력만 숨기는 단일 문서 변경이다. */
export function planStudioFreeImageRelightInsertion(input: {
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly snapshot: ImageEl;
  readonly id: string;
  readonly src: string;
  readonly name: string;
  readonly provenance: StudioAiGeneratedAssetProvenance;
}): StudioFreeImageRelightInsertion {
  const current = input.elements.find((element) => element.id === input.snapshot.id);
  if (!current || current.type !== "image" || current.src !== input.snapshot.src
    || input.elements.some((element) => element.id === input.id)) return { ok: false, reason: "changed" };
  if (isEffectivelyLocked(current, [...input.groups]) || isEffectivelyHidden(current, [...input.groups])) return { ok: false, reason: "locked" };
  if (current.clipBelow) return { ok: false, reason: "clipped" };
  const hideIds = new Set([current.id]);
  for (const id of current.normalLighting?.outputLayerIds ?? []) {
    const output = input.elements.find((element) => element.id === id);
    if (!output || output.type !== "image" || output.normalLightingAttachment?.ownerId !== current.id
      || !["shadow", "light"].includes(output.normalLightingAttachment.role)) return { ok: false, reason: "changed" };
    if (isEffectivelyLocked(output, [...input.groups])) return { ok: false, reason: "locked" };
    hideIds.add(id);
  }
  const { normalLighting: _lighting, normalLightingAttachment: _attachment, ...snapshot } = current;
  const inserted = planStudioFreeLayerEditNewLayer({
    elements: input.elements, groups: input.groups, targetId: current.id, snapshot,
    src: input.src, id: input.id, name: input.name, provenance: input.provenance,
  });
  return { ok: true, elements: inserted.map((element) => hideIds.has(element.id) ? { ...element, hidden: true } : element) };
}
