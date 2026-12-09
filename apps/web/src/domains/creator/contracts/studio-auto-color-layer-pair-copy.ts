import {
  isStudioAutoColorLayerPair, isStudioAutoColorLayerPairElement, sameStudioAutoColorLayerPairTuple,
} from "@toonstudio/contracts/studio-auto-color-layer-pair";

interface CopyElement {
  readonly id: string;
  readonly type?: unknown;
  readonly autoColorLayerPair?: unknown;
}
function withoutPair<T extends CopyElement>(element: T): T {
  if (!Object.hasOwn(element, "autoColorLayerPair")) return element;
  const next = { ...element };
  Reflect.deleteProperty(next, "autoColorLayerPair");
  return next;
}
/** 세 장을 모두 복제할 때만 관계를 새 ID로 옮긴다. 부분 복사는 원본 묶음과 분리한다. */
export function remapStudioAutoColorLayerPairCopies<T extends CopyElement>(
  elements: readonly T[], idMap: ReadonlyMap<string, string>,
): T[] {
  const byId = new Map(elements.map(element => [element.id, element]));
  if (byId.size !== elements.length) return elements.map(withoutPair);
  return elements.map(element => {
    if (element.autoColorLayerPair === undefined) return element;
    const pair = element.autoColorLayerPair;
    if (element.type !== "image" || !isStudioAutoColorLayerPair(pair)) return withoutPair(element);
    const sourceId = idMap.get(pair.sourceLayerId), baseId = idMap.get(pair.baseLayerId), lineId = idMap.get(pair.lineartLayerId);
    if (!sourceId || !baseId || !lineId || new Set([sourceId, baseId, lineId]).size !== 3
      || element.id !== (pair.role === "color" ? baseId : lineId)) return withoutPair(element);
    const source = byId.get(sourceId), base = byId.get(baseId), line = byId.get(lineId);
    if (source?.type !== "image" || base?.type !== "image" || line?.type !== "image"
      || !isStudioAutoColorLayerPair(base.autoColorLayerPair) || base.autoColorLayerPair.role !== "color"
      || !isStudioAutoColorLayerPair(line.autoColorLayerPair) || line.autoColorLayerPair.role !== "lineart"
      || !sameStudioAutoColorLayerPairTuple(pair, base.autoColorLayerPair)
      || !sameStudioAutoColorLayerPairTuple(pair, line.autoColorLayerPair)) return withoutPair(element);
    const next = { ...element, autoColorLayerPair: { ...pair, sourceLayerId: sourceId, baseLayerId: baseId, lineartLayerId: lineId } };
    return isStudioAutoColorLayerPairElement(next) ? next : withoutPair(element);
  });
}
