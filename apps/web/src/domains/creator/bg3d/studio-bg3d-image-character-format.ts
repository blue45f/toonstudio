/** 이미지 판의 원본 픽셀·미터 치수·접지 기준을 GLB 안에 함께 보존한다. */
export const STUDIO_BG3D_IMAGE_CHARACTER_KEY = "toonstudioImageCharacter";
export const STUDIO_BG3D_IMAGE_CHARACTER_MAX_BYTES = 16 * 1024 * 1024;
export const STUDIO_BG3D_IMAGE_CHARACTER_MAX_EDGE = 4096;
export type StudioBg3dImageFacing = "fixed" | "upright" | "camera";
export interface StudioBg3dImageCharacterMetadata {
  readonly version: 1;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly crop: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly heightMetres: number;
  readonly facing: StudioBg3dImageFacing;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function positivePixel(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= STUDIO_BG3D_IMAGE_CHARACTER_MAX_EDGE;
}
export function readStudioBg3dImageCharacterMetadata(value: unknown): StudioBg3dImageCharacterMetadata | null {
  if (!record(value) || Object.keys(value).some((key) => !["version", "sourceWidth", "sourceHeight", "crop", "heightMetres", "facing"].includes(key))
    || value.version !== 1 || !positivePixel(value.sourceWidth) || !positivePixel(value.sourceHeight)
    || typeof value.heightMetres !== "number" || !Number.isFinite(value.heightMetres) || value.heightMetres < 0.01 || value.heightMetres > 100
    || !["fixed", "upright", "camera"].some((mode) => mode === value.facing) || !record(value.crop)) return null;
  const { x, y, width, height } = value.crop;
  if (Object.keys(value.crop).some((key) => !["x", "y", "width", "height"].includes(key))
    || typeof x !== "number" || typeof y !== "number" || !Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x < 0 || y < 0
    || !positivePixel(width) || !positivePixel(height) || x + width > value.sourceWidth || y + height > value.sourceHeight
    || (value.facing !== "fixed" && value.facing !== "upright" && value.facing !== "camera")) return null;
  const physicalWidth = value.heightMetres * width / height;
  if (physicalWidth < 0.001 || physicalWidth > 100) return null;
  return { version: 1, sourceWidth: value.sourceWidth, sourceHeight: value.sourceHeight,
    crop: { x, y, width, height }, heightMetres: value.heightMetres, facing: value.facing };
}

export function assertStudioBg3dImagePixels(width: number, height: number, byteLength: number): void {
  if (!positivePixel(width) || !positivePixel(height) || byteLength !== width * height * 4)
    throw new Error("이미지는 각 변 4096px 이하의 유효한 RGBA 픽셀이어야 해요.");
}
