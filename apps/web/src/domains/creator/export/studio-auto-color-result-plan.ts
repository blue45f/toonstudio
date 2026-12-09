import {
  isStudioAutoColorLayerPair, isStudioAutoColorLayerPairElement, sameStudioAutoColorLayerPairTuple,
  studioAutoColorLayerPairOutputSlots, type StudioAutoColorLayerPair, type StudioAutoColorOutputRole,
} from "@toonstudio/contracts/studio-auto-color-layer-pair";
import type { El } from "../studio-element-model";
import { studioAutoColorPairCopy } from "../fill/studio-auto-color-layer-pair-copy";
import { StudioImageLayerExportError, type StudioExportImageLayer } from "./studio-image-layer-export-contract";

export interface StudioAutoColorResultPlan {
  readonly pair: StudioAutoColorLayerPair;
  readonly slots: readonly { readonly role: "source" | StudioAutoColorOutputRole; readonly layer: StudioExportImageLayer }[];
}
function mismatch(): never {
  throw new StudioImageLayerExportError(studioAutoColorPairCopy("exportMismatch"));
}
/** 결과의 상호 참조만 사용한다. 원본 선택·이름·순서로 묶음을 추론하지 않는다. */
export function planStudioAutoColorResultBundle(elements: readonly El[], selectedId?: string | null): StudioAutoColorResultPlan {
  if (new Set(elements.map(element => element.id)).size !== elements.length) mismatch();
  const selected = elements.find(element => element.id === selectedId);
  if (selected?.type !== "image" || selected.autoColorLayerPair === undefined) {
    throw new StudioImageLayerExportError(studioAutoColorPairCopy("exportSelection"));
  }
  const pair = selected.autoColorLayerPair;
  if (!isStudioAutoColorLayerPair(pair) || !isStudioAutoColorLayerPairElement(selected)) mismatch();
  const source = elements.find(element => element.id === pair.sourceLayerId);
  if (source?.type !== "image") mismatch();
  const slots: Array<{ role: "source" | StudioAutoColorOutputRole; layer: StudioExportImageLayer }> = [{ role: "source", layer: source }];
  for (const slot of studioAutoColorLayerPairOutputSlots(pair)) {
    const layer = elements.find(element => element.id === slot.layerId);
    if (layer?.type !== "image" || !isStudioAutoColorLayerPairElement(layer)
      || !isStudioAutoColorLayerPair(layer.autoColorLayerPair) || layer.autoColorLayerPair.role !== slot.role
      || !sameStudioAutoColorLayerPairTuple(pair, layer.autoColorLayerPair)) mismatch();
    slots.push({ role: slot.role, layer });
  }
  return { pair, slots };
}
