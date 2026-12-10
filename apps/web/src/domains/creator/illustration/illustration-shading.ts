import { buildStudioShadingGeometry } from "../shading/studio-shading-depth-geometry";
import { buildStudioShadingAssistDraft } from "../studio-shading-assist";

import type { IllustrationPixelLayer } from "./illustration-layer-separation";
import { assertIllustrationRaster, throwIfIllustrationAborted, type IllustrationRaster } from "./illustration-raster";

export interface IllustrationLightOptions {
  readonly lightAzimuth: number;
  readonly lightElevation: number;
  readonly lightStrength: number;
  readonly shadowStyle: "soft" | "cel";
}

function validateLightOptions(options: IllustrationLightOptions): void {
  if (!Number.isFinite(options.lightAzimuth) || options.lightAzimuth < 0 || options.lightAzimuth > 360
    || !Number.isFinite(options.lightElevation) || options.lightElevation < 0 || options.lightElevation > 90
    || !Number.isFinite(options.lightStrength) || options.lightStrength < 0 || options.lightStrength > 1
    || options.shadowStyle !== "soft" && options.shadowStyle !== "cel") {
    throw new RangeError("광원 조절값이 허용 범위를 벗어났어요.");
  }
}

/** 광원 조작 중에는 256px 형태 필드만 다시 계산하고 출력은 원본 해상도를 유지한다. */
function workImage(source: IllustrationRaster): IllustrationRaster {
  const scale = Math.min(1, 256 / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const sx = Math.min(source.width - 1, Math.floor((x + 0.5) * source.width / width));
    const sy = Math.min(source.height - 1, Math.floor((y + 0.5) * source.height / height));
    const from = (sy * source.width + sx) * 4;
    data.set(source.data.subarray(from, from + 4), (y * width + x) * 4);
  }
  return { width, height, data };
}

function sampleAlpha(source: IllustrationRaster, x: number, y: number, smooth: boolean): number {
  const sx = Math.max(0, Math.min(source.width - 1, x));
  const sy = Math.max(0, Math.min(source.height - 1, y));
  if (!smooth) return source.data[(Math.round(sy) * source.width + Math.round(sx)) * 4 + 3];
  const x0 = Math.floor(sx), y0 = Math.floor(sy);
  const x1 = Math.min(source.width - 1, x0 + 1), y1 = Math.min(source.height - 1, y0 + 1);
  const fx = sx - x0, fy = sy - y0;
  const top = source.data[(y0 * source.width + x0) * 4 + 3] * (1 - fx)
    + source.data[(y0 * source.width + x1) * 4 + 3] * fx;
  const bottom = source.data[(y1 * source.width + x0) * 4 + 3] * (1 - fx)
    + source.data[(y1 * source.width + x1) * 4 + 3] * fx;
  return Math.round(top * (1 - fy) + bottom * fy);
}

/** 실루엣의 2.5D 명암 초안이다. 신경망 깊이 추정이나 실제 3D 재조명으로 표시하지 않는다. */
export function shadeIllustrationPixels(
  source: IllustrationRaster,
  options: IllustrationLightOptions,
  signal?: AbortSignal,
): { readonly layers: readonly IllustrationPixelLayer[]; readonly preview: IllustrationRaster } {
  throwIfIllustrationAborted(signal);
  assertIllustrationRaster(source);
  validateLightOptions(options);
  const shadow = new Uint8ClampedArray(source.data.length);
  const light = new Uint8ClampedArray(source.data.length);
  const base = new Uint8ClampedArray(source.data);
  const preview = new Uint8ClampedArray(source.data);
  if (options.lightStrength > 0) {
    const work = workImage(source);
    const geometry = buildStudioShadingGeometry(work, null, { roundness: 1, relief: 1, smoothing: 2 });
    throwIfIllustrationAborted(signal);
    const shadowColor = [52, 47, 82] as const;
    const lightColor = [255, 248, 230] as const;
    const draft = buildStudioShadingAssistDraft(work, {
      azimuthDeg: options.lightAzimuth, elevationDeg: Math.min(85, options.lightElevation),
      strength: options.lightStrength * 100, coverage: 50,
      softness: options.shadowStyle === "cel" ? 8 : 70, toneSteps: options.shadowStyle === "cel" ? 3 : 0,
      shadowColor, blendMode: "multiply", shadingModel: "depth", lightLayer: true,
      lightStrength: options.lightStrength * 100, rimLightStrength: options.lightStrength * 22,
      rimLightWidthPx: 3, rimLightColor: lightColor,
    }, geometry);
    throwIfIllustrationAborted(signal);
    if (draft.status === "refused" && draft.reason !== "no-opaque-pixels") throw new Error(draft.detail);
    if (draft.status === "created") for (let y = 0; y < source.height; y += 1) {
      throwIfIllustrationAborted(signal);
      for (let x = 0; x < source.width; x += 1) {
        const offset = (y * source.width + x) * 4;
        // 일반 레이어의 알파를 더해도 원본 경계가 진해지지 않도록 반투명 픽셀은 유지한다.
        if (source.data[offset + 3] !== 255) continue;
        const sx = (x + 0.5) * work.width / source.width - 0.5;
        const sy = (y + 0.5) * work.height / source.height - 0.5;
        const shadowAlpha = sampleAlpha(draft.mask, sx, sy, options.shadowStyle === "soft");
        const lightAlpha = draft.light ? sampleAlpha(draft.light, sx, sy, options.shadowStyle === "soft") : 0;
        shadow[offset + 3] = shadowAlpha;
        light[offset + 3] = lightAlpha;
        for (let channel = 0; channel < 3; channel += 1) {
          shadow[offset + channel] = shadowAlpha > 0 ? shadowColor[channel] : 0;
          light[offset + channel] = lightAlpha > 0 ? lightColor[channel] : 0;
          const shaded = source.data[offset + channel] * (1 - shadowAlpha / 255 * (1 - shadowColor[channel] / 255));
          preview[offset + channel] = Math.round(shaded + (255 - shaded) * lightAlpha / 255 * lightColor[channel] / 255);
        }
      }
    }
  }
  throwIfIllustrationAborted(signal);
  const layer = (name: string, data: Uint8ClampedArray, blendMode: IllustrationPixelLayer["blendMode"]): IllustrationPixelLayer => ({
    name, data, blendMode, width: source.width, height: source.height,
  });
  return {
    layers: [layer("빛", light, "screen"), layer("그림자", shadow, "multiply"), layer("밑색 원본", base, "normal")],
    preview: { width: source.width, height: source.height, data: preview },
  };
}
