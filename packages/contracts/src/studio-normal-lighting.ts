export type NormalMapConvention = "opengl" | "directx";
export interface NormalLightingLight {
  readonly id: string;
  readonly kind: "directional" | "point" | "spot";
  readonly enabled: boolean;
  readonly color: string;
  readonly intensity: number;
  readonly azimuth: number;
  readonly elevation: number;
  readonly x: number;
  readonly y: number;
  readonly height: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly range: number;
  readonly cone: number;
  /** 누락은 0으로 읽어 기존 조명 문서를 그대로 복원한다. */
  readonly backlightStrength?: number;
  readonly rimStrength?: number;
  readonly rimPower?: number;
}
export interface NormalLightingCelSettings {
  readonly enabled: boolean;
  readonly shadowThreshold: number;
  readonly highlightThreshold: number;
  readonly smoothness: number;
  readonly cleanup: number;
  readonly shadowColor: string;
  readonly highlightColor: string;
  readonly gamma: number;
  readonly gain: number;
  readonly mix: number;
}
export interface NormalLightingSettings {
  readonly lights: readonly NormalLightingLight[];
  readonly ambient: number;
  readonly ambientColor: string;
  readonly convention: NormalMapConvention;
  readonly cel?: NormalLightingCelSettings;
}
export interface StudioNormalLightingDocument {
  readonly kind: "studio-normal-lighting";
  readonly version: 1;
  readonly settings: NormalLightingSettings;
  readonly sourceLayerId: string;
  readonly normalLayerId: string | null;
  readonly outputLayerIds: readonly string[];
  readonly output: "bake" | "layers";
}
export interface StudioNormalLightingAttachment {
  readonly ownerId: string;
  readonly role: "source" | "normal" | "shadow" | "light";
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean {
  return required.every((key) => Object.hasOwn(value, key))
    && Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
}
function number(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function id(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200;
}
function color(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/iu.test(value);
}
function light(value: unknown): value is NormalLightingLight {
  return record(value) && keys(value, ["id", "kind", "enabled", "color", "intensity", "azimuth", "elevation",
    "x", "y", "height", "targetX", "targetY", "range", "cone"], ["backlightStrength", "rimStrength", "rimPower"])
    && id(value.id) && ["directional", "point", "spot"].includes(String(value.kind))
    && typeof value.enabled === "boolean" && color(value.color) && number(value.intensity, 0, 4)
    && number(value.azimuth, 0, 360) && number(value.elevation, -90, 90)
    && number(value.x, -100, 200) && number(value.y, -100, 200) && number(value.height, -200, 200)
    && number(value.targetX, -100, 200) && number(value.targetY, -100, 200)
    && number(value.range, 1, 400) && number(value.cone, 5, 85)
    && (!Object.hasOwn(value, "backlightStrength") || number(value.backlightStrength, 0, 2))
    && (!Object.hasOwn(value, "rimStrength") || number(value.rimStrength, 0, 2))
    && (!Object.hasOwn(value, "rimPower") || number(value.rimPower, 1, 16));
}
export function isNormalLightingCelSettings(value: unknown): value is NormalLightingCelSettings {
  return record(value) && keys(value, ["enabled", "shadowThreshold", "highlightThreshold", "smoothness", "cleanup",
    "shadowColor", "highlightColor", "gamma", "gain", "mix"])
    && typeof value.enabled === "boolean" && number(value.shadowThreshold, 0, 1) && number(value.highlightThreshold, 0, 1)
    && value.shadowThreshold < value.highlightThreshold && number(value.smoothness, 0, 0.5)
    && number(value.cleanup, 0, 8) && Number.isInteger(value.cleanup)
    && color(value.shadowColor) && color(value.highlightColor)
    && number(value.gamma, 0.25, 4) && number(value.gain, 0, 4) && number(value.mix, 0, 1);
}
export function isNormalLightingSettings(value: unknown): value is NormalLightingSettings {
  return record(value) && keys(value, ["lights", "ambient", "ambientColor", "convention"], ["cel"])
    && (!Object.hasOwn(value, "cel") || isNormalLightingCelSettings(value.cel))
    && number(value.ambient, 0, 2) && color(value.ambientColor)
    && (value.convention === "opengl" || value.convention === "directx")
    && Array.isArray(value.lights) && value.lights.length <= 8 && value.lights.every(light)
    && new Set(value.lights.map((entry: NormalLightingLight) => entry.id)).size === value.lights.length;
}
export function isStudioNormalLightingDocument(value: unknown): value is StudioNormalLightingDocument {
  if (!record(value) || !keys(value, ["kind", "version", "settings", "sourceLayerId", "normalLayerId", "outputLayerIds", "output"])
    || value.kind !== "studio-normal-lighting" || value.version !== 1 || !isNormalLightingSettings(value.settings)
    || !id(value.sourceLayerId) || (value.normalLayerId !== null && !id(value.normalLayerId))
    || (value.output !== "bake" && value.output !== "layers")
    || !Array.isArray(value.outputLayerIds) || value.outputLayerIds.length > 2 || !value.outputLayerIds.every(id)) return false;
  const refs = [value.sourceLayerId, ...(value.normalLayerId === null ? [] : [value.normalLayerId]), ...value.outputLayerIds];
  return new Set(refs).size === refs.length && (value.output === "bake" ? value.outputLayerIds.length === 0 : value.outputLayerIds.length === 2);
}
export function isStudioNormalLightingAttachment(value: unknown): value is StudioNormalLightingAttachment {
  return record(value) && keys(value, ["ownerId", "role"]) && id(value.ownerId)
    && ["source", "normal", "shadow", "light"].includes(String(value.role));
}
/** 프로젝트·복구·패널 모두 같은 작은 메타데이터 계약을 검사한다. 바이너리는 기존 image src 경로에 둔다. */
export function assertStudioNormalLightingElement(value: unknown): void {
  if (!record(value)) return;
  if (value.normalLighting !== undefined && (value.type !== "image" || !isStudioNormalLightingDocument(value.normalLighting))) {
    throw new Error("노멀맵 조명 설정이 손상되었거나 지원하지 않는 버전이에요.");
  }
  if (value.normalLightingAttachment !== undefined) {
    const attachment = value.normalLightingAttachment;
    if (value.type !== "image" || !isStudioNormalLightingAttachment(attachment)) {
      throw new Error("노멀맵 조명 참조가 손상되었어요.");
    }
  }
}
