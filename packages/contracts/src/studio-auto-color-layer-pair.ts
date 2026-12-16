export interface StudioAutoColorLayerPairIds {
  readonly kind: "studio-auto-color-layer-pair";
  readonly sourceLayerId: string;
  readonly baseLayerId: string;
  readonly lineartLayerId: string;
}
export type StudioAutoColorLayerPair =
  | (StudioAutoColorLayerPairIds & { readonly version: 1; readonly role: "color" | "lineart" })
  | (StudioAutoColorLayerPairIds & {
    readonly version: 2; readonly backgroundLayerId: string; readonly role: "color" | "lineart" | "background";
  });
export type StudioAutoColorOutputRole = StudioAutoColorLayerPair["role"];

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function identifier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 160 && value.trim().length > 0
    && [...value].every(character => {
      const code = character.codePointAt(0) ?? 0;
      return code > 31 && (code < 127 || code > 159);
    });
}
/** 기존 두 출력 계약은 유지한다. 배경 출력이 있는 관계만 필수 ID 하나를 엄격히 추가한다. */
export function isStudioAutoColorLayerPair(value: unknown): value is StudioAutoColorLayerPair {
  if (!record(value) || value.kind !== "studio-auto-color-layer-pair" || (value.version !== 1 && value.version !== 2)) return false;
  const keys = ["kind", "version", "sourceLayerId", "baseLayerId", "lineartLayerId", "role",
    ...(value.version === 2 ? ["backgroundLayerId"] : [])];
  if (Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))
    || !identifier(value.sourceLayerId) || !identifier(value.baseLayerId) || !identifier(value.lineartLayerId)
    || (value.role !== "color" && value.role !== "lineart" && !(value.version === 2 && value.role === "background"))) return false;
  const ids = [value.sourceLayerId, value.baseLayerId, value.lineartLayerId];
  if (value.version === 2) {
    if (!identifier(value.backgroundLayerId)) return false;
    ids.push(value.backgroundLayerId);
  }
  return new Set(ids).size === ids.length;
}
export function studioAutoColorLayerPairOutputSlots(pair: StudioAutoColorLayerPair): ReadonlyArray<{
  readonly role: StudioAutoColorOutputRole; readonly layerId: string;
}> {
  return [
    ...(pair.version === 2 ? [{ role: "background" as const, layerId: pair.backgroundLayerId }] : []),
    { role: "color", layerId: pair.baseLayerId }, { role: "lineart", layerId: pair.lineartLayerId },
  ];
}
export function isStudioAutoColorLayerPairElement(value: unknown): boolean {
  if (!record(value) || value.type !== "image" || !isStudioAutoColorLayerPair(value.autoColorLayerPair)) return false;
  const pair = value.autoColorLayerPair;
  return studioAutoColorLayerPairOutputSlots(pair).some(slot => slot.role === pair.role && slot.layerId === value.id);
}
export function sameStudioAutoColorLayerPairTuple(left: StudioAutoColorLayerPair, right: StudioAutoColorLayerPair): boolean {
  return left.version === right.version && left.sourceLayerId === right.sourceLayerId && left.baseLayerId === right.baseLayerId
    && left.lineartLayerId === right.lineartLayerId
    && (left.version !== 2 || (right.version === 2 && left.backgroundLayerId === right.backgroundLayerId));
}
/** 저장·복구 경계에서 역할과 본인 ID를 함께 검사한다. 삭제된 상대 레이어는 내보낼 때 확인한다. */
export function assertStudioAutoColorLayerPairElement(value: unknown): void {
  if (record(value) && value.autoColorLayerPair !== undefined && !isStudioAutoColorLayerPairElement(value)) {
    throw new Error("자동채색 결과의 레이어 연결이 손상되었거나 지원하지 않는 버전이에요.");
  }
}
