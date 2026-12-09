import { sampleShadingNormalField } from "../studio-shading-assist";
import { NORMAL_LIGHTING_MAX_PIXELS } from "./studio-normal-lighting";
import { NORMAL_LIGHTING_MAX_FILE_BYTES, encodeNormalLightingImage } from "./studio-normal-lighting-runtime";
import { encodeStudioShadingNormalPreview } from "./studio-shading-depth-geometry";
import { refineStudioDepthNormalField, type StudioDepthNormalRefinementOptions } from "./studio-depth-normal-refinement";

import type { StudioImageDataLike } from "../studio-filters";
import type { StudioShadingNormalField } from "../studio-shading-assist";
import type { StudioNormalMapTransferImage } from "./studio-normal-map-transfer-context";

function validSize(width: number, height: number): boolean {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width >= 1 && height >= 1
    && width <= 16_384 && height <= 16_384 && width * height <= NORMAL_LIGHTING_MAX_PIXELS;
}

/** 작업 해상도의 Y 위 법선을 원본 픽셀 중심에서 보간한다. 회색 깊이를 RGB 노멀로 오인하지 않는다. */
export async function createStudioDepthNormalRaster(
  field: StudioShadingNormalField, width: number, height: number, signal: AbortSignal,
  options?: StudioDepthNormalRefinementOptions,
): Promise<StudioImageDataLike> {
  signal.throwIfAborted();
  if (!validSize(width, height)) throw new Error("invalid-image");
  if (!validSize(field.width, field.height) || !(field.normals instanceof Float32Array)
    || field.normals.length !== field.width * field.height * 3) throw new Error("normal-vector");
  for (let offset = 0; offset < field.normals.length; offset += 3) {
    const length = Math.hypot(field.normals[offset], field.normals[offset + 1], field.normals[offset + 2]);
    if (!Number.isFinite(length) || length < 1e-6) throw new Error("normal-vector");
  }
  const prepared = options && (options.calibration || options.detail)
    ? await refineStudioDepthNormalField(field, options, signal) : field;
  signal.throwIfAborted();
  const data = new Uint8ClampedArray(width * height * 4);
  // 원본 전체 크기의 float 법선 사본을 만들지 않고 한 줄만 재사용한다.
  const row = new Float32Array(width * 3);
  const sample = new Float32Array(3);
  for (let y = 0; y < height; y += 1) {
    if (y % 32 === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
    }
    for (let x = 0; x < width; x += 1) {
      sampleShadingNormalField(prepared, (x + 0.5) * prepared.width / width - 0.5, (y + 0.5) * prepared.height / height - 0.5, sample);
      row.set(sample, x * 3);
    }
    data.set(encodeStudioShadingNormalPreview({ width, height: 1, normals: row }).data, y * width * 4);
  }
  signal.throwIfAborted();
  return { width, height, data };
}

/** 기존 PNG 인코더와 조명 입력 상한을 그대로 쓰며, 적용할 때까지 레이어를 만들지 않는다. */
export async function createStudioDepthNormalMap(
  field: StudioShadingNormalField, width: number, height: number, signal: AbortSignal,
  options?: StudioDepthNormalRefinementOptions,
): Promise<StudioNormalMapTransferImage> {
  const image = await createStudioDepthNormalRaster(field, width, height, signal, options);
  const src = encodeNormalLightingImage(image);
  signal.throwIfAborted();
  if (src.length > NORMAL_LIGHTING_MAX_FILE_BYTES * 4 / 3 + 128) throw new Error("normal-file");
  return { image, src, convention: "opengl" };
}
