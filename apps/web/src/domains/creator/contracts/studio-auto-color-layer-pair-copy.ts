import {
  isStudioAutoColorLayerPair, isStudioAutoColorLayerPairElement, sameStudioAutoColorLayerPairTuple,
  studioAutoColorLayerPairOutputSlots,
} from "@toonstudio/contracts/studio-auto-color-layer-pair";

interface CopyElement {
  readonly id: string;
  readonly type?: unknown;
  readonly autoColorLayerPair?: unknown;
}
export function detachStudioAutoColorLayerPair<T extends CopyElement>(element: T): T {
  if (!Object.hasOwn(element, "autoColorLayerPair")) return element;
  const next = { ...element };
  Reflect.deleteProperty(next, "autoColorLayerPair");
  return next;
}
/** 원본과 모든 결과를 함께 복제할 때만 새 ID 관계를 만든다. 부분 복사는 원래 묶음과 분리한다. */
export function remapStudioAutoColorLayerPairCopies<T extends CopyElement>(
  elements: readonly T[], idMap: ReadonlyMap<string, string>,
): T[] {
  const byId = new Map(elements.map(element => [element.id, element]));
  if (byId.size !== elements.length) return elements.map(detachStudioAutoColorLayerPair);
  return elements.map(element => {
    if (element.autoColorLayerPair === undefined) return element;
    const pair = element.autoColorLayerPair;
    if (element.type !== "image" || !isStudioAutoColorLayerPair(pair)) return detachStudioAutoColorLayerPair(element);
    const sourceId = idMap.get(pair.sourceLayerId), baseId = idMap.get(pair.baseLayerId), lineId = idMap.get(pair.lineartLayerId);
    const backgroundId = pair.version === 2 ? idMap.get(pair.backgroundLayerId) : undefined;
    const slots = studioAutoColorLayerPairOutputSlots(pair).map(slot => ({ ...slot, mappedId: idMap.get(slot.layerId) }));
    const ids = [sourceId, ...slots.map(slot => slot.mappedId)];
    if (!sourceId || !baseId || !lineId || (pair.version === 2 && !backgroundId)
      || ids.some(id => !id) || new Set(ids).size !== ids.length || byId.get(sourceId)?.type !== "image"
      || element.id !== slots.find(slot => slot.role === pair.role)?.mappedId) return detachStudioAutoColorLayerPair(element);
    for (const slot of slots) {
      const peer = slot.mappedId ? byId.get(slot.mappedId) : undefined;
      if (peer?.type !== "image" || !isStudioAutoColorLayerPair(peer.autoColorLayerPair)
        || peer.autoColorLayerPair.role !== slot.role || !sameStudioAutoColorLayerPairTuple(pair, peer.autoColorLayerPair)) {
        return detachStudioAutoColorLayerPair(element);
      }
    }
    const remapped = pair.version === 2
      ? { ...pair, sourceLayerId: sourceId, baseLayerId: baseId, lineartLayerId: lineId, backgroundLayerId: backgroundId }
      : { ...pair, sourceLayerId: sourceId, baseLayerId: baseId, lineartLayerId: lineId };
    const next = { ...element, autoColorLayerPair: remapped };
    return isStudioAutoColorLayerPairElement(next) ? next : detachStudioAutoColorLayerPair(element);
  });
}
