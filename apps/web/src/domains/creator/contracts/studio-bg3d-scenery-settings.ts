/** 이미지 본문은 CAS에 저장하며 장면·컷에는 검증 가능한 참조만 둔다. */
export interface StudioBg3dBackplateAsset {
  readonly hash: `sha256:${string}`;
  readonly byteSize: number;
  readonly mime: "image/png" | "image/jpeg";
  readonly width: number;
  readonly height: number;
}

export interface StudioBg3dBackplateSettings {
  readonly asset: StudioBg3dBackplateAsset;
  readonly enabled: boolean;
  /** 원본 비율을 유지하며 화면에 맞춘 크기의 배수. */
  readonly scale: number;
  /** 화면 전체 폭·높이에 대한 비율. 양수는 오른쪽·위쪽이다. */
  readonly offsetX: number;
  readonly offsetY: number;
  readonly rotationDegrees: number;
  readonly flipX: boolean;
  readonly flipY: boolean;
  readonly tint: string;
  readonly tintStrength: number;
}

export interface StudioBg3dSolarSettings {
  readonly date: string;
  readonly time: string;
  /** 서머타임을 포함해 사용자가 지정한 UTC 오프셋. 호스트 시간대를 읽지 않는다. */
  readonly utcOffsetMinutes: number;
  readonly latitudeDegrees: number;
  readonly longitudeDegrees: number;
  /** +Z를 북쪽으로 할 때 시계 방향 회전. +X는 동쪽이다. */
  readonly northRotationDegrees: number;
}

export const STUDIO_BG3D_BACKPLATE_MAX_BYTES = 8 * 1024 * 1024;
export const STUDIO_BG3D_BACKPLATE_MAX_PIXELS = 16_777_216;
export const STUDIO_BG3D_BACKPLATE_MAX_SIDE = 8192;

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new TypeError("배경·태양 설정이 올바르지 않아요.");
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError("배경·태양 설정은 일반 객체여야 해요.");
  const result: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !descriptor?.enumerable || !("value" in descriptor)) throw new TypeError("배경·태양 설정에 지원하지 않는 필드가 있어요.");
    Object.defineProperty(result, key, { value: descriptor.value, enumerable: true });
  }
  return result;
}

function exact(value: Record<string, unknown>, keys: readonly string[]): void {
  if (Object.keys(value).length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) throw new TypeError("배경·태양 설정의 필드가 다르거나 빠져 있어요.");
}
function number(value: unknown, min: number, max: number, integer = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value))) throw new TypeError("배경·태양 설정의 숫자가 허용 범위를 벗어났어요.");
  return Object.is(value, -0) ? 0 : value;
}
function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new TypeError("배경 표시 설정이 올바르지 않아요.");
  return value;
}

export function parseStudioBg3dBackplateAsset(value: unknown): StudioBg3dBackplateAsset {
  const r = record(value);
  exact(r, ["hash", "byteSize", "mime", "width", "height"]);
  if (typeof r.hash !== "string" || !/^sha256:[a-f0-9]{64}$/u.test(r.hash)
    || (r.mime !== "image/png" && r.mime !== "image/jpeg")) throw new TypeError("배경 이미지의 해시 또는 형식이 올바르지 않아요.");
  const width = number(r.width, 1, STUDIO_BG3D_BACKPLATE_MAX_SIDE, true);
  const height = number(r.height, 1, STUDIO_BG3D_BACKPLATE_MAX_SIDE, true);
  if (width * height > STUDIO_BG3D_BACKPLATE_MAX_PIXELS) throw new TypeError("배경 이미지의 해상도 제한을 넘었어요.");
  return Object.freeze({ hash: r.hash as `sha256:${string}`, byteSize: number(r.byteSize, 1, STUDIO_BG3D_BACKPLATE_MAX_BYTES, true), mime: r.mime, width, height });
}

export function parseStudioBg3dBackplateSettings(value: unknown): StudioBg3dBackplateSettings | null {
  if (value === null) return null;
  const r = record(value);
  exact(r, ["asset", "enabled", "scale", "offsetX", "offsetY", "rotationDegrees", "flipX", "flipY", "tint", "tintStrength"]);
  if (typeof r.tint !== "string" || !/^#[0-9a-f]{6}$/u.test(r.tint)) throw new TypeError("배경 이미지 색상은 소문자 HEX 색이어야 해요.");
  return Object.freeze({ asset: parseStudioBg3dBackplateAsset(r.asset), enabled: boolean(r.enabled), scale: number(r.scale, 0.05, 20),
    offsetX: number(r.offsetX, -5, 5), offsetY: number(r.offsetY, -5, 5), rotationDegrees: number(r.rotationDegrees, -180, 180),
    flipX: boolean(r.flipX), flipY: boolean(r.flipY), tint: r.tint, tintStrength: number(r.tintStrength, 0, 1) });
}

export function createStudioBg3dBackplateSettings(asset: StudioBg3dBackplateAsset): StudioBg3dBackplateSettings {
  return Object.freeze({ asset: parseStudioBg3dBackplateAsset(asset), enabled: true, scale: 1, offsetX: 0, offsetY: 0,
    rotationDegrees: 0, flipX: false, flipY: false, tint: "#ffffff", tintStrength: 0 });
}

export function parseStudioBg3dSolarSettings(value: unknown): StudioBg3dSolarSettings | null {
  if (value === null) return null;
  const r = record(value);
  exact(r, ["date", "time", "utcOffsetMinutes", "latitudeDegrees", "longitudeDegrees", "northRotationDegrees"]);
  if (typeof r.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(r.date) || typeof r.time !== "string"
    || !/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/u.test(r.time)) throw new TypeError("날짜와 시각을 모두 입력해 주세요.");
  const instant = new Date(`${r.date}T00:00:00.000Z`);
  if (!Number.isFinite(instant.valueOf()) || instant.toISOString().slice(0, 10) !== r.date
    || instant.getUTCFullYear() < 1800 || instant.getUTCFullYear() > 2100) throw new TypeError("1800~2100년의 실제 날짜를 입력해 주세요.");
  return Object.freeze({ date: r.date, time: r.time, utcOffsetMinutes: number(r.utcOffsetMinutes, -840, 840, true),
    latitudeDegrees: number(r.latitudeDegrees, -90, 90), longitudeDegrees: number(r.longitudeDegrees, -180, 180),
    northRotationDegrees: number(r.northRotationDegrees, -180, 180) });
}
