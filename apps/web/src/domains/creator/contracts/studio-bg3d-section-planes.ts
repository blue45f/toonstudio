export type StudioBg3dSectionVector = readonly [number, number, number];
export interface StudioBg3dSectionPlane {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly origin: StudioBg3dSectionVector;
  /** dot(world - origin, normal) >= 0인 반공간을 남긴다. */
  readonly normal: StudioBg3dSectionVector;
  readonly fill: boolean;
  readonly color: string;
  readonly showPlane: boolean;
  /** 편집용 평면 표시를 물체 앞에 그린다. 출력에는 편집 표시가 들어가지 않는다. */
  readonly inFront: boolean;
}
export const STUDIO_BG3D_SECTION_MAX_STORED = 24;
export const STUDIO_BG3D_SECTION_MAX_ACTIVE = 3;
export const STUDIO_BG3D_SECTION_WORLD_LIMIT = 10_000;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("단면 평면 설정을 확인해 주세요.");
  const prototype: unknown = Object.getPrototypeOf(value);
  const keys = ["id", "name", "enabled", "origin", "normal", "fill", "color", "showPlane", "inFront"];
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError("단면 평면은 일반 객체여야 해요.");
  if (Reflect.ownKeys(value).length !== keys.length) throw new TypeError("단면 평면의 필드가 다르거나 빠져 있어요.");
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !("value" in descriptor)) throw new TypeError("지원하지 않는 단면 평면 필드가 있어요.");
    Object.defineProperty(result, key, { value: descriptor.value, enumerable: true });
  }
  return result;
}
function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new TypeError("단면 평면의 켜기 설정을 확인해 주세요.");
  return value;
}
export function parseStudioBg3dSectionVector(value: unknown): StudioBg3dSectionVector {
  if (!Array.isArray(value) || value.length !== 3 || Object.getPrototypeOf(value) !== Array.prototype || Reflect.ownKeys(value).length !== 4) throw new TypeError("단면 평면의 좌표가 올바르지 않아요.");
  const result: number[] = [];
  for (let i = 0; i < 3; i += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, i);
    const entry: unknown = descriptor?.enumerable && "value" in descriptor ? descriptor.value : undefined;
    if (typeof entry !== "number" || !Number.isFinite(entry) || Math.abs(entry) > STUDIO_BG3D_SECTION_WORLD_LIMIT) throw new TypeError("단면 평면의 좌표가 범위를 벗어났어요.");
    result.push(Object.is(entry, -0) ? 0 : entry);
  }
  return Object.freeze([result[0], result[1], result[2]]);
}
export function parseStudioBg3dSectionPlanes(value: unknown): readonly StudioBg3dSectionPlane[] {
  if (!Array.isArray(value) || value.length > STUDIO_BG3D_SECTION_MAX_STORED || Object.getPrototypeOf(value) !== Array.prototype || Reflect.ownKeys(value).length !== value.length + 1) throw new TypeError("단면 평면은 24개까지 저장할 수 있어요.");
  const ids = new Set<string>(), result: StudioBg3dSectionPlane[] = [];
  let enabledCount = 0;
  for (let i = 0; i < value.length; i += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, i);
    const r = record(descriptor?.enumerable && "value" in descriptor ? descriptor.value : undefined);
    if (typeof r.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/u.test(r.id) || ids.has(r.id)) throw new TypeError("단면 평면 ID가 없거나 중복되었어요.");
    if (typeof r.name !== "string" || !r.name.trim() || r.name.length > 80 || [...r.name].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) throw new TypeError("단면 이름은 1~80자로 입력해 주세요.");
    if (typeof r.color !== "string" || !/^#[0-9a-fA-F]{6}$/u.test(r.color)) throw new TypeError("단면 채움 색상을 확인해 주세요.");
    const normal = parseStudioBg3dSectionVector(r.normal), length = Math.hypot(...normal);
    if (length < 1e-8) throw new TypeError("단면 평면의 방향은 0이 될 수 없어요.");
    const unit: StudioBg3dSectionVector = Math.abs(length - 1) < 1e-12 ? normal : Object.freeze([normal[0] / length, normal[1] / length, normal[2] / length]);
    const enabled = boolean(r.enabled);
    if (enabled && ++enabledCount > STUDIO_BG3D_SECTION_MAX_ACTIVE) throw new TypeError("단면 평면은 동시에 3개까지 켤 수 있어요.");
    ids.add(r.id);
    result.push(Object.freeze({ id: r.id, name: r.name.trim(), enabled, origin: parseStudioBg3dSectionVector(r.origin), normal: unit,
      fill: boolean(r.fill), color: r.color.toLowerCase(), showPlane: boolean(r.showPlane), inFront: boolean(r.inFront) }));
  }
  return Object.freeze(result);
}

export function createStudioBg3dSectionPlane(id: string, name: string, origin: StudioBg3dSectionVector, normal: StudioBg3dSectionVector): StudioBg3dSectionPlane {
  return parseStudioBg3dSectionPlanes([{ id, name, origin, normal, enabled: true, fill: true, color: "#b0a8a0", showPlane: true, inFront: false }])[0];
}
export function studioBg3dSectionNormalFromAngles(yaw: number, pitch: number): StudioBg3dSectionVector {
  const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180;
  return [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
}
export function studioBg3dSectionPlaneFromPoints(points: readonly StudioBg3dSectionVector[]): { readonly origin: StudioBg3dSectionVector; readonly normal: StudioBg3dSectionVector } {
  if (points.length !== 3) throw new TypeError("평면 위의 세 점을 선택해 주세요.");
  const [a, b, c] = points.map(parseStudioBg3dSectionVector);
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: StudioBg3dSectionVector = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const length = Math.hypot(...n);
  if (Math.hypot(...u) < 1e-5 || Math.hypot(...v) < 1e-5 || length / (Math.hypot(...u) * Math.hypot(...v)) < 1e-5) throw new TypeError("서로 다르고 일직선 위에 있지 않은 세 점을 선택해 주세요.");
  return { origin: a, normal: [n[0] / length, n[1] / length, n[2] / length] };
}
