import { isStudioAutoColorLayerPair, isStudioAutoColorLayerPairElement, sameStudioAutoColorLayerPairTuple, studioAutoColorLayerPairOutputSlots } from "@toonstudio/contracts/studio-auto-color-layer-pair";
import type { El } from "../studio-element-model";
import type { StudioAutoColorLayerPairOutput } from "./studio-auto-color-layer-pair";
import { studioAutoColorPairCopy } from "./studio-auto-color-layer-pair-copy";

export type StudioAutoColorPairImage = Extract<El, { type: "image" }>;

/** src 픽셀만으로 재현할 수 없는 상태는 조용히 버리지 않고 명시적으로 거절한다. */
export function studioAutoColorLayerPairUnsupportedReason(source: StudioAutoColorPairImage, hasActiveFilters: boolean): string | null {
  if (![source.x, source.y, source.width, source.height, source.rotation ?? 0, source.skewX ?? 0, source.skewY ?? 0].every(Number.isFinite)
    || source.width <= 0 || source.height <= 0) return studioAutoColorPairCopy("geometry");
  if ((source.opacity ?? 1) !== 1) return studioAutoColorPairCopy("opacity");
  if (source.blendMode && !["normal", "source-over"].includes(source.blendMode)) return studioAutoColorPairCopy("blend");
  if (source.clipBelow || (source.maskSrc && source.maskEnabled !== false)
    || ((source.filterMaskSrc || source.filterMaskSurfaceId) && source.filterMaskEnabled !== false)
    || (source.colorizeMask && source.colorizeMaskEnabled !== false)) return studioAutoColorPairCopy("mask");
  if (hasActiveFilters || source.normalLighting || source.normalLightingAttachment || source.filterPageComposite
    || source.adjustmentLayer || source.borderEffect || (source.cornerRadius ?? 0) !== 0
    || ((source.shadowOpacity ?? 0) > 0 && source.shadowColor)) return studioAutoColorPairCopy("effects");
  if (source.frames?.length || source.isAnimatedGif || /^data:image\/gif[;,]/i.test(source.src)) return studioAutoColorPairCopy("animated");
  return null;
}

function matchingReplacement(
  elements: readonly El[], source: StudioAutoColorPairImage, replacement: readonly StudioAutoColorPairImage[],
): boolean {
  if (replacement.length === 0) return true;
  const pair = replacement[0]?.autoColorLayerPair;
  if (!isStudioAutoColorLayerPair(pair) || pair.sourceLayerId !== source.id) return false;
  const slots = studioAutoColorLayerPairOutputSlots(pair), index = elements.indexOf(source);
  return slots.length === replacement.length && slots.every((slot, at) => {
    const image = replacement[at];
    return image !== undefined && elements[index + 1 + at] === image && image.id === slot.layerId
      && isStudioAutoColorLayerPairElement(image) && isStudioAutoColorLayerPair(image.autoColorLayerPair)
      && image.autoColorLayerPair.role === slot.role && sameStudioAutoColorLayerPairTuple(pair, image.autoColorLayerPair);
  });
}

/** 숨긴 입력, 배경(있을 때), 밑색, 투명 선화를 한 문서 commit으로 적용한다. */
export function buildStudioAutoColorLayerPairCommit(input: {
  readonly elements: readonly El[];
  readonly source: StudioAutoColorPairImage;
  readonly output: StudioAutoColorLayerPairOutput;
  readonly makeId: () => string;
  readonly hintSources?: readonly StudioAutoColorPairImage[];
  /** host가 exact snapshot으로 검증한, 이 세션의 이전 출력만 전달한다. */
  readonly replacement?: readonly StudioAutoColorPairImage[];
}): { elements: El[]; selectedId: string; inputs: StudioAutoColorPairImage[]; outputs: StudioAutoColorPairImage[] } | null {
  const { elements, source, output, makeId, hintSources = [], replacement = [] } = input;
  const index = elements.findIndex(element => element === source), inputIds = new Set([source.id, ...hintSources.map(hint => hint.id)]);
  const png = (value: string) => /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value);
  if (index < 0 || new Set(elements.map(element => element.id)).size !== elements.length
    || inputIds.size !== hintSources.length + 1 || studioAutoColorLayerPairUnsupportedReason(source, false)
    || elements[index + 1]?.clipBelow || !matchingReplacement(elements, source, replacement)
    || hintSources.some(hint => !elements.includes(hint) || studioAutoColorLayerPairUnsupportedReason(hint, false)
      || elements[elements.indexOf(hint) + 1]?.clipBelow || replacement.some(image => image.id === hint.id))
    || !Number.isInteger(output.width) || !Number.isInteger(output.height) || output.width < 1 || output.height < 1
    || !png(output.baseDataUrl) || !png(output.lineDataUrl)
    || (output.backgroundDataUrl !== undefined && !png(output.backgroundDataUrl))) return null;
  const oldPair = replacement[0]?.autoColorLayerPair;
  const baseId = oldPair?.baseLayerId ?? makeId(), lineId = oldPair?.lineartLayerId ?? makeId();
  const backgroundId = output.backgroundDataUrl === undefined ? undefined
    : oldPair?.version === 2 ? oldPair.backgroundLayerId : makeId();
  const outputIds = [baseId, lineId, ...(backgroundId === undefined ? [] : [backgroundId])];
  const replaceIds = new Set(replacement.map(image => image.id));
  if (new Set(outputIds).size !== outputIds.length || outputIds.some(id => !id || inputIds.has(id)
    || elements.some(element => element.id === id && !replaceIds.has(id)))) return null;
  const ids = { kind: "studio-auto-color-layer-pair" as const, sourceLayerId: source.id, baseLayerId: baseId, lineartLayerId: lineId };
  const pair = backgroundId === undefined
    ? { ...ids, version: 1 as const }
    : { ...ids, version: 2 as const, backgroundLayerId: backgroundId };
  const colorPair = { ...pair, role: "color" as const };
  if (!isStudioAutoColorLayerPair(colorPair)) return null;
  const geometry = {
    type: "image" as const, x: source.x, y: source.y, width: source.width, height: source.height, rotation: source.rotation ?? 0,
    flipped: source.flipped, flippedY: source.flippedY, skewX: source.skewX, skewY: source.skewY,
    opacity: 1, blendMode: "source-over", frameClipId: source.frameClipId,
    // The canonical document omits groupId for root layers. Create the
    // receipt against that same shape instead of adding an undefined key.
    ...(source.groupId === undefined ? {} : { groupId: source.groupId }),
    noClip: source.noClip, lockAspect: source.lockAspect, layerColor: source.layerColor,
    psdGroupId: source.psdGroupId, psdFolderPath: source.psdFolderPath,
    sourceRights: source.sourceRights, aiProvenance: source.aiProvenance,
    stockImageCredit: source.stockImageCredit, communityAssetCredit: source.communityAssetCredit,
    bundleSourceCredit: source.bundleSourceCredit,
  };
  const prefix = source.name ? source.name + " · " : "";
  const base: StudioAutoColorPairImage = { ...geometry, id: baseId, src: output.baseDataUrl,
    name: prefix + studioAutoColorPairCopy("baseName"), layerRole: "color", autoColorLayerPair: colorPair };
  const line: StudioAutoColorPairImage = { ...geometry, id: lineId, src: output.lineDataUrl,
    name: prefix + studioAutoColorPairCopy("lineName"), layerRole: "lineart", fillReference: true, autoColorLayerPair: { ...pair, role: "lineart" } };
  const outputs: StudioAutoColorPairImage[] = [base, line];
  if (pair.version === 2 && output.backgroundDataUrl !== undefined) {
    outputs.unshift({ ...geometry, id: pair.backgroundLayerId, src: output.backgroundDataUrl,
      name: prefix + studioAutoColorPairCopy("backgroundName"), layerRole: "color", autoColorLayerPair: { ...pair, role: "background" } });
  }
  const inputs = [source, ...hintSources].map(image => ({ ...image, hidden: true }));
  const byInput = new Map(inputs.map(image => [image.id, image]));
  const next = elements.filter(element => !replaceIds.has(element.id)).map(element => byInput.get(element.id) ?? element);
  next.splice(next.findIndex(element => element.id === source.id) + 1, 0, ...outputs);
  return { elements: next, selectedId: baseId, inputs, outputs };
}
