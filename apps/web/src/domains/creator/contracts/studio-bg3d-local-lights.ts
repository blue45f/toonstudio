/** 위치는 장면 월드 좌표다. 장면 노드나 엔진 객체를 정본 문서에 저장하지 않는다. */
interface StudioBg3dLocalLightBase {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly color: string;
  readonly intensity: number;
  readonly position: readonly [number, number, number];
}
export type StudioBg3dLocalLight = StudioBg3dLocalLightBase & (
  | { readonly kind: "point"; readonly range: number; readonly castsShadow: boolean }
  | { readonly kind: "spot"; readonly range: number; readonly castsShadow: boolean;
      readonly target: readonly [number, number, number]; readonly angleDegrees: number; readonly penumbra: number }
  | { readonly kind: "rect"; readonly target: readonly [number, number, number]; readonly width: number;
      readonly height: number; readonly rollDegrees: number }
);

export const STUDIO_BG3D_LOCAL_LIGHT_LIMIT = 16;
export const STUDIO_BG3D_LOCAL_SHADOW_LIMIT = 4;
export const STUDIO_BG3D_LOCAL_SHADOW_MAP_LIMIT = 1024;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("지역 조명 설정이 올바르지 않아요.");
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError("지역 조명 설정은 일반 객체여야 해요.");
  const result: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !descriptor?.enumerable || !("value" in descriptor)) throw new TypeError("지역 조명 설정에 지원하지 않는 필드가 있어요.");
    Object.defineProperty(result, key, { value: descriptor.value, enumerable: true });
  }
  return result;
}
function exact(r: Record<string, unknown>, keys: readonly string[]): void {
  if (Object.keys(r).length !== keys.length || keys.some((key) => !Object.hasOwn(r, key))) throw new TypeError("지역 조명 설정의 필드가 다르거나 빠져 있어요.");
}
function number(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new TypeError("지역 조명 숫자가 허용 범위를 벗어났어요.");
  return Object.is(value, -0) ? 0 : value;
}
function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new TypeError("지역 조명 표시·그림자 설정이 올바르지 않아요.");
  return value;
}
function array(value: unknown, maximum: number): readonly unknown[] {
  if (!Array.isArray(value) || value.length > maximum) throw new TypeError("지역 조명 목록 또는 좌표의 길이가 올바르지 않아요.");
  const keys = Reflect.ownKeys(value);
  if (keys.length !== value.length + 1) throw new TypeError("지역 조명 목록에 지원하지 않는 필드가 있어요.");
  const result: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor?.enumerable || !("value" in descriptor)) throw new TypeError("지역 조명 목록은 연속된 값이어야 해요.");
    result.push(descriptor.value);
  }
  return result;
}
function vector(value: unknown): readonly [number, number, number] {
  const coordinates = array(value, 3);
  if (coordinates.length !== 3) throw new TypeError("지역 조명 좌표는 세 값이어야 해요.");
  return Object.freeze([number(coordinates[0], -10_000, 10_000), number(coordinates[1], -10_000, 10_000), number(coordinates[2], -10_000, 10_000)]);
}

export function parseStudioBg3dLocalLight(value: unknown): StudioBg3dLocalLight {
  const r = record(value);
  const fields = ["id", "name", "kind", "enabled", "color", "intensity", "position"];
  if (typeof r.id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u.test(r.id)
    || typeof r.name !== "string" || r.name.length < 1 || r.name.length > 64 || r.name !== r.name.trim()
    || [...r.name].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
    || typeof r.color !== "string" || !/^#[a-f0-9]{6}$/u.test(r.color)) {
    throw new TypeError("지역 조명 이름·식별자·색상을 확인해 주세요.");
  }
  const base: StudioBg3dLocalLightBase = { id: r.id, name: r.name, enabled: boolean(r.enabled), color: r.color,
    intensity: number(r.intensity, 0, 10_000), position: vector(r.position) };
  if (r.kind === "point") {
    exact(r, [...fields, "range", "castsShadow"]);
    return Object.freeze({ ...base, kind: r.kind, range: number(r.range, 0.1, 1000), castsShadow: boolean(r.castsShadow) });
  }
  if (r.kind !== "spot" && r.kind !== "rect") throw new TypeError("지원하지 않는 지역 조명 종류예요.");
  const target = vector(r.target);
  if (Math.hypot(target[0] - base.position[0], target[1] - base.position[1], target[2] - base.position[2]) < 0.0001) throw new TypeError("조명의 위치와 바라보는 위치를 다르게 설정해 주세요.");
  if (r.kind === "spot") {
    exact(r, [...fields, "range", "castsShadow", "target", "angleDegrees", "penumbra"]);
    return Object.freeze({ ...base, kind: r.kind, target, range: number(r.range, 0.1, 1000), castsShadow: boolean(r.castsShadow),
      angleDegrees: number(r.angleDegrees, 1, 89), penumbra: number(r.penumbra, 0, 1) });
  }
  exact(r, [...fields, "target", "width", "height", "rollDegrees"]);
  return Object.freeze({ ...base, kind: r.kind, target, width: number(r.width, 0.01, 1000), height: number(r.height, 0.01, 1000), rollDegrees: number(r.rollDegrees, -180, 180) });
}

export function parseStudioBg3dLocalLights(value: unknown): readonly StudioBg3dLocalLight[] {
  if (!Array.isArray(value) || value.length > STUDIO_BG3D_LOCAL_LIGHT_LIMIT) throw new TypeError("지역 조명은 최대 16개까지 저장할 수 있어요.");
  const lights = array(value, STUDIO_BG3D_LOCAL_LIGHT_LIMIT).map(parseStudioBg3dLocalLight);
  if (new Set(lights.map(({ id }) => id)).size !== lights.length) throw new TypeError("지역 조명 식별자가 중복됐어요.");
  if (lights.filter((light) => light.enabled && light.kind !== "rect" && light.castsShadow).length > STUDIO_BG3D_LOCAL_SHADOW_LIMIT) {
    throw new TypeError("지역 조명 그림자는 동시에 최대 4개까지 켤 수 있어요.");
  }
  return Object.freeze(lights);
}

export function createStudioBg3dLocalLight(kind: StudioBg3dLocalLight["kind"], id: string, name: string): StudioBg3dLocalLight {
  const base = { id, name, enabled: true, color: "#ffffff", intensity: 20, position: [2, 3, 2] };
  if (kind === "point") return parseStudioBg3dLocalLight({ ...base, kind, range: 20, castsShadow: false });
  if (kind === "spot") return parseStudioBg3dLocalLight({ ...base, kind, range: 20, castsShadow: false, target: [0, 0, 0], angleDegrees: 40, penumbra: 0.3 });
  return parseStudioBg3dLocalLight({ ...base, kind, target: [0, 0, 0], width: 2, height: 2, rollDegrees: 0 });
}
