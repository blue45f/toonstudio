import {
  isStudioAutoColorLayerPair, isStudioAutoColorLayerPairElement, sameStudioAutoColorLayerPairTuple,
  type StudioAutoColorLayerPair,
} from "@toonstudio/contracts/studio-auto-color-layer-pair";
import type { El } from "../studio-element-model";
import { studioAutoColorPairCopy } from "../fill/studio-auto-color-layer-pair-copy";
import { StudioImageLayerExportError, type StudioExportImageLayer } from "./studio-image-layer-export-contract";

export interface StudioAutoColorResultPlan {
  readonly pair: StudioAutoColorLayerPair;
  readonly slots: readonly { readonly role: "source" | "color" | "lineart"; readonly layer: StudioExportImageLayer }[];
}
function mismatch(): never {
  throw new StudioImageLayerExportError(studioAutoColorPairCopy("exportMismatch"));
}
/** 결과 레이어의 상호 참조만 사용한다. 원본 선택·이름·순서로 묶음을 추론하지 않는다. */
export function planStudioAutoColorResultBundle(elements: readonly El[], selectedId?: string | null): StudioAutoColorResultPlan {
  if (new Set(elements.map(element => element.id)).size !== elements.length) mismatch();
  const selected = elements.find(element => element.id === selectedId);
  if (selected?.type !== "image" || selected.autoColorLayerPair === undefined) {
    throw new StudioImageLayerExportError(studioAutoColorPairCopy("exportSelection"));
  }
  const pair = selected.autoColorLayerPair;
  if (!isStudioAutoColorLayerPair(pair) || !isStudioAutoColorLayerPairElement(selected)) mismatch();
  const source = elements.find(element => element.id === pair.sourceLayerId);
  const base = elements.find(element => element.id === pair.baseLayerId);
  const line = elements.find(element => element.id === pair.lineartLayerId);
  if (source?.type !== "image" || base?.type !== "image" || line?.type !== "image"
    || !isStudioAutoColorLayerPairElement(base) || !isStudioAutoColorLayerPairElement(line)
    || !isStudioAutoColorLayerPair(base.autoColorLayerPair) || base.autoColorLayerPair.role !== "color"
    || !isStudioAutoColorLayerPair(line.autoColorLayerPair) || line.autoColorLayerPair.role !== "lineart"
    || !sameStudioAutoColorLayerPairTuple(pair, base.autoColorLayerPair)
    || !sameStudioAutoColorLayerPairTuple(pair, line.autoColorLayerPair)) mismatch();
  return { pair, slots: [{ role: "source", layer: source }, { role: "color", layer: base }, { role: "lineart", layer: line }] };
}
