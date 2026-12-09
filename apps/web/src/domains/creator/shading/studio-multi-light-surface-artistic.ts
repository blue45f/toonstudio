/** 명시적으로 켜는 투과광·윤곽빛. 생략하거나 세기가 0이면 기존 광학 응답을 유지한다. */
export interface StudioMultiLightSurfaceArtisticResponse {
  readonly backlightStrength: number;
  readonly rimStrength: number;
  readonly rimPower: number;
}

function bounded(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

/** 공급자와 워커 메시지가 같은 범위·Float32 표현으로 검증한다. */
export function copyStudioMultiLightSurfaceArtisticResponse(value: unknown): StudioMultiLightSurfaceArtisticResponse | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const fields = ["backlightStrength", "rimStrength", "rimPower"];
  if (Object.keys(value).length !== fields.length || !fields.every((key) => Object.hasOwn(value, key))) return null;
  if (!("backlightStrength" in value) || !("rimStrength" in value) || !("rimPower" in value)
    || !bounded(value.backlightStrength, 0, 2) || !bounded(value.rimStrength, 0, 2) || !bounded(value.rimPower, 1, 16)) return null;
  return Object.freeze({ backlightStrength: Math.fround(value.backlightStrength), rimStrength: Math.fround(value.rimStrength), rimPower: Math.fround(value.rimPower) });
}
