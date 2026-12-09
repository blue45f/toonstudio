export interface StudioAutoColorLayerPair {
  readonly kind: "studio-auto-color-layer-pair";
  readonly version: 1;
  readonly sourceLayerId: string;
  readonly baseLayerId: string;
  readonly lineartLayerId: string;
  readonly role: "color" | "lineart";
}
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
/** 결과 두 장만 보유하는 작은 관계 계약. 원본 픽셀·사용자 이름은 관계 판정에 쓰지 않는다. */
export function isStudioAutoColorLayerPair(value: unknown): value is StudioAutoColorLayerPair {
  const keys = ["kind", "version", "sourceLayerId", "baseLayerId", "lineartLayerId", "role"];
  if (!record(value) || Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))
    || value.kind !== "studio-auto-color-layer-pair" || value.version !== 1
    || !identifier(value.sourceLayerId) || !identifier(value.baseLayerId) || !identifier(value.lineartLayerId)
    || (value.role !== "color" && value.role !== "lineart")) return false;
  return new Set([value.sourceLayerId, value.baseLayerId, value.lineartLayerId]).size === 3;
}
export function isStudioAutoColorLayerPairElement(value: unknown): boolean {
  if (!record(value) || value.type !== "image" || !isStudioAutoColorLayerPair(value.autoColorLayerPair)) return false;
  const pair = value.autoColorLayerPair;
  return value.id === (pair.role === "color" ? pair.baseLayerId : pair.lineartLayerId);
}
export function sameStudioAutoColorLayerPairTuple(left: StudioAutoColorLayerPair, right: StudioAutoColorLayerPair): boolean {
  return left.sourceLayerId === right.sourceLayerId && left.baseLayerId === right.baseLayerId
    && left.lineartLayerId === right.lineartLayerId;
}
/** 저장·복구 경계에서 역할과 본인 ID를 함께 검사한다. 삭제된 상대 레이어는 내보낼 때 확인한다. */
export function assertStudioAutoColorLayerPairElement(value: unknown): void {
  if (record(value) && value.autoColorLayerPair !== undefined && !isStudioAutoColorLayerPairElement(value)) {
    throw new Error("자동채색 결과의 레이어 연결이 손상되었거나 지원하지 않는 버전이에요.");
  }
}
