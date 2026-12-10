/** 자체 생성 벡터의 편집 원본. 임의 SVG·스크립트·외부 주소를 포함하지 않는다. */
export const STUDIO_PROCEDURAL_SVG_CAPABILITY = "procedural-svg.v1" as const;
export const STUDIO_PROCEDURAL_SVG_MAX_BYTES = 8_192;
export const STUDIO_PROCEDURAL_CHARACTER_SLOTS = ["body", "left_arm", "left_hand", "right_arm", "right_hand",
  "leg", "face_shape", "face_expression", "front_hair", "back_hair", "glasses", "beard", "wrinkle",
  "face_effect", "accessary", "accessary_head"] as const;
export type StudioProceduralCharacterSlot = typeof STUDIO_PROCEDURAL_CHARACTER_SLOTS[number];
export interface StudioProceduralBubbleParams {
  readonly shapeType: "Rectangle" | "Ellipse" | "Thought" | "Shout" | "SelfTalk" | "Squircle";
  readonly emotionType: "General" | "Daily" | "Serious" | "Action" | "Comedy" | "Fury" | "Custom";
  readonly width: number; readonly height: number;
  readonly numPoints: number; readonly sharpness: number; readonly radiusVariance: number; readonly angleVariance: number;
  readonly normalSpacing: number; readonly innerRatio: number; readonly normalLength: number;
  readonly lengthVariance: number; readonly taperWidth: number; readonly numCurves: number;
  readonly convexity: number; readonly exponent: number; readonly hasTail: boolean;
  readonly tailThickness: number; readonly tailTipOffset: readonly [number, number];
}
export interface StudioProceduralCharacterState {
  readonly characterSetId: string;
  readonly viewDirection: "front" | "side" | "back";
  readonly flipX: boolean; readonly flipY: boolean;
  readonly headAngleDeg: number; readonly bodyAngleDeg: number;
  readonly partPresets: Readonly<Record<StudioProceduralCharacterSlot, string>>;
  readonly partColorsHex: Readonly<Record<StudioProceduralCharacterSlot, string>>;
}
export type StudioProceduralSvgMatrix = readonly [number, number, number, number, number, number];
export type StudioProceduralSvgSource =
  | { readonly version: 1; readonly generatorVersion: 1; readonly kind: "bubble"; readonly params: StudioProceduralBubbleParams }
  | { readonly version: 1; readonly generatorVersion: 1; readonly kind: "merged-bubble";
      readonly parts: readonly { readonly params: StudioProceduralBubbleParams; readonly matrix: StudioProceduralSvgMatrix }[] }
  | { readonly version: 1; readonly generatorVersion: 1; readonly kind: "character"; readonly state: StudioProceduralCharacterState };

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function exact(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && actual.every((key) => keys.includes(key));
}
function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
const PARAM_KEYS = ["shapeType", "emotionType", "width", "height", "numPoints", "sharpness", "radiusVariance",
  "angleVariance", "normalSpacing", "innerRatio", "normalLength", "lengthVariance", "taperWidth", "numCurves",
  "convexity", "exponent", "hasTail", "tailThickness", "tailTipOffset"];
export function isStudioProceduralBubbleParams(value: unknown): value is StudioProceduralBubbleParams {
  if (!object(value) || !exact(value, PARAM_KEYS)
    || !["Rectangle", "Ellipse", "Thought", "Shout", "SelfTalk", "Squircle"].includes(String(value.shapeType))
    || !["General", "Daily", "Serious", "Action", "Comedy", "Fury", "Custom"].includes(String(value.emotionType))
    || typeof value.shapeType !== "string" || typeof value.emotionType !== "string"
    || !finite(value.width, 24, 4_096) || !finite(value.height, 24, 4_096)
    || !finite(value.numPoints, 3, 256) || !Number.isInteger(value.numPoints)
    || !finite(value.numCurves, 3, 256) || !Number.isInteger(value.numCurves)
    || !finite(value.sharpness, 0.1, 16) || !finite(value.normalSpacing, 1, 1_024)
    || !finite(value.normalLength, 0, 1_024) || !finite(value.taperWidth, 0, 1_024)
    || !finite(value.exponent, 0.1, 32) || !finite(value.tailThickness, 0, 1_024)
    || typeof value.hasTail !== "boolean") return false;
  for (const key of ["radiusVariance", "angleVariance", "innerRatio", "lengthVariance", "convexity"]) {
    if (!finite(value[key], 0, 1)) return false;
  }
  return Array.isArray(value.tailTipOffset) && value.tailTipOffset.length === 2
    && value.tailTipOffset.every((item) => finite(item, -8_192, 8_192));
}
function character(value: unknown): value is StudioProceduralCharacterState {
  if (!object(value) || !exact(value, ["characterSetId", "viewDirection", "flipX", "flipY", "headAngleDeg",
    "bodyAngleDeg", "partPresets", "partColorsHex"])
    || typeof value.characterSetId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/u.test(value.characterSetId)
    || !["front", "side", "back"].includes(String(value.viewDirection)) || typeof value.viewDirection !== "string"
    || typeof value.flipX !== "boolean" || typeof value.flipY !== "boolean"
    || !finite(value.headAngleDeg, -45, 45) || !finite(value.bodyAngleDeg, -45, 45)
    || !object(value.partPresets) || !exact(value.partPresets, STUDIO_PROCEDURAL_CHARACTER_SLOTS)
    || !object(value.partColorsHex) || !exact(value.partColorsHex, STUDIO_PROCEDURAL_CHARACTER_SLOTS)) return false;
  return STUDIO_PROCEDURAL_CHARACTER_SLOTS.every((slot) => {
    const preset: unknown = Reflect.get(value.partPresets as object, slot);
    const color: unknown = Reflect.get(value.partColorsHex as object, slot);
    return typeof preset === "string" && preset.length <= 160
      && /^(?:[A-Za-z0-9_-]+-)?(?:none|0[123])$/u.test(preset)
      && typeof color === "string" && /^#[a-f0-9]{6}$/iu.test(color);
  });
}
function source(value: unknown): value is StudioProceduralSvgSource {
  if (!object(value) || value.version !== 1 || value.generatorVersion !== 1) return false;
  if (value.kind === "bubble") return exact(value, ["version", "generatorVersion", "kind", "params"])
    && isStudioProceduralBubbleParams(value.params);
  if (value.kind === "character") return exact(value, ["version", "generatorVersion", "kind", "state"]) && character(value.state);
  if (value.kind !== "merged-bubble" || !exact(value, ["version", "generatorVersion", "kind", "parts"])
    || !Array.isArray(value.parts) || value.parts.length < 2 || value.parts.length > 5) return false;
  return value.parts.every((part: unknown) => {
    if (!object(part) || !exact(part, ["params", "matrix"]) || !isStudioProceduralBubbleParams(part.params)
      || !Array.isArray(part.matrix) || part.matrix.length !== 6
      || !part.matrix.every((item: unknown) => finite(item, -100_000, 100_000))) return false;
    const determinant = Number(part.matrix[0]) * Number(part.matrix[3]) - Number(part.matrix[1]) * Number(part.matrix[2]);
    return Math.abs(determinant) >= 1e-8 && Math.abs(determinant) <= 1e8;
  });
}
export function parseStudioProceduralSvgSource(value: unknown): StudioProceduralSvgSource | null {
  if (!source(value)) return null;
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > STUDIO_PROCEDURAL_SVG_MAX_BYTES) return null;
  return structuredClone(value);
}
/** 주소는 렌더 캐시의 식별자이며 네트워크로 요청하지 않는다. */
export function studioProceduralSvgSourceUri(elementId: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/u.test(elementId)) throw new TypeError("벡터 요소 ID가 올바르지 않아요.");
  return `procedural-svg://${elementId}`;
}
export function parseStudioProceduralSvgSourceUri(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return /^procedural-svg:\/\/([A-Za-z0-9][A-Za-z0-9._~-]{0,159})$/u.exec(value)?.[1] ?? null;
}
export function isStudioProceduralSvgReference(props: Record<string, unknown>, elementId?: string): boolean {
  const id = parseStudioProceduralSvgSourceUri(props.src);
  return props.elementType === "image" && id !== null && (elementId === undefined || id === elementId)
    && parseStudioProceduralSvgSource(props.proceduralSvg) !== null
    && !["bg3dLtBundleReference", "bg3dLtBundleId", "bg3dLtRole", "bg3dLtRenderMode"].some((key) => Object.hasOwn(props, key));
}
export function studioProceduralSvgRenderUri(value: StudioProceduralSvgSource): string {
  const source = parseStudioProceduralSvgSource(value);
  if (!source) throw new TypeError("벡터 편집 원본이 올바르지 않아요.");
  return `procedural-svg:render/${encodeURIComponent(JSON.stringify(source))}`;
}
export function parseStudioProceduralSvgRenderUri(value: unknown): StudioProceduralSvgSource | null {
  if (typeof value !== "string" || !value.startsWith("procedural-svg:render/") || value.length > STUDIO_PROCEDURAL_SVG_MAX_BYTES * 3 + 32) return null;
  try { return parseStudioProceduralSvgSource(JSON.parse(decodeURIComponent(value.slice("procedural-svg:render/".length)))); }
  catch { return null; }
}
