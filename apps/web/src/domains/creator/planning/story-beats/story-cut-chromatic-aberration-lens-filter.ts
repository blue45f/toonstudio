/**
 * 광학 렌즈 방사형 색수차(Radial Lateral Chromatic Aberration, R/B 파장 분산) &
 * 자연 조도 코사인 4제곱 법칙($\cos^4 \theta$ Optical Vignette) 중앙 초점 보호 온디바이스 RGBA 베이커.
 *
 * - 선할당 `Float32Array` 반경 왜곡 테이블 위에서 중앙 초점 원(`rNorm <= 0.30`) 내부는
 *   색수차 변위 `0.0px`으로 인물 얼굴과 말풍선 가독성을 완벽히 보호하고,
 *   외곽 주변부로 갈수록 $r^2$에 비례해 R 채널은 바깥쪽(`+dr`), B 채널은 안쪽(`-dr`)으로 쌍선형 샘플링 분산한다.
 */
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";

export interface ChromaticLensFilterOptions {
  readonly maxLateralShiftPx?: number;
  readonly vignetteStrength?: number;
  readonly protectedCenterRadiusRatio?: number;
}

export interface ChromaticLensFilterReport {
  readonly buffer: KernelRgbaBuffer;
  readonly centerProtectedPixels: number;
  readonly dispersedEdgePixels: number;
  readonly maxAppliedShiftPx: number;
}

function sampleChannelBilinear(
  pixels: Uint8Array,
  w: number,
  h: number,
  fx: number,
  fy: number,
  channelOffset: 0 | 1 | 2,
): number {
  const cx = Math.max(0, Math.min(w - 1, fx));
  const cy = Math.max(0, Math.min(h - 1, fy));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = cx - x0;
  const ty = cy - y0;

  const v00 = pixels[(y0 * w + x0) * 4 + channelOffset] ?? 0;
  const v10 = pixels[(y0 * w + x1) * 4 + channelOffset] ?? 0;
  const v01 = pixels[(y1 * w + x0) * 4 + channelOffset] ?? 0;
  const v11 = pixels[(y1 * w + x1) * 4 + channelOffset] ?? 0;

  const top = v00 * (1 - tx) + v10 * tx;
  const bot = v01 * (1 - tx) + v11 * tx;
  return top * (1 - ty) + bot * ty;
}

export function renderRadialChromaticLensRgba(
  source: KernelRgbaBuffer,
  options?: ChromaticLensFilterOptions,
): ChromaticLensFilterReport {
  const { width: w, height: h, pixels } = source;
  const maxShift = Math.max(0.5, Math.min(8, options?.maxLateralShiftPx ?? 2.6));
  const vigStrength = Math.max(0, Math.min(0.85, options?.vignetteStrength ?? 0.34));
  const safeRadius = Math.max(0.12, Math.min(0.65, options?.protectedCenterRadiusRatio ?? 0.3));

  const halfW = Math.max(1, w * 0.5);
  const halfH = Math.max(1, h * 0.5);

  // 선할당 Float32Array(256) 방사형 분산·비네팅 룩업 테이블 [shiftScale, vignetteGain]
  const lut = new Float32Array(256 * 2);
  for (let k = 0; k < 256; k += 1) {
    const rNorm = (k / 255) * Math.SQRT2;
    const activeR = Math.max(0, (rNorm - safeRadius) / Math.max(0.1, Math.SQRT2 - safeRadius));
    const shiftScale = activeR * activeR * maxShift;
    const theta = Math.atan(rNorm * 0.62);
    const cos4 = Math.pow(Math.cos(theta), 4);
    const gain = 1 - vigStrength * (1 - cos4);
    lut[k * 2] = shiftScale;
    lut[k * 2 + 1] = gain;
  }

  const out = new Uint8Array(pixels.length);
  let centerProtectedPixels = 0;
  let dispersedEdgePixels = 0;
  let maxAppliedShiftPx = 0;

  for (let y = 0; y < h; y += 1) {
    const ny = (y - halfH) / halfH;
    for (let x = 0; x < w; x += 1) {
      const nx = (x - halfW) / halfW;
      const rNorm = Math.hypot(nx, ny);
      const p = (y * w + x) * 4;

      if (rNorm <= safeRadius) {
        out[p] = pixels[p] ?? 0;
        out[p + 1] = pixels[p + 1] ?? 0;
        out[p + 2] = pixels[p + 2] ?? 0;
        out[p + 3] = pixels[p + 3] ?? 255;
        centerProtectedPixels += 1;
        continue;
      }

      const lutIdx = Math.min(255, Math.max(0, Math.round((rNorm / Math.SQRT2) * 255)));
      const shift = lut[lutIdx * 2] ?? 0;
      const gain = lut[lutIdx * 2 + 1] ?? 1;
      if (shift > maxAppliedShiftPx) maxAppliedShiftPx = shift;

      const invR = 1 / Math.max(1e-5, rNorm);
      const ux = nx * invR;
      const uy = ny * invR;

      const rSample = sampleChannelBilinear(
        pixels,
        w,
        h,
        x + ux * shift,
        y + uy * shift,
        0,
      );
      const gSample = pixels[p + 1] ?? 0;
      const bSample = sampleChannelBilinear(
        pixels,
        w,
        h,
        x - ux * shift,
        y - uy * shift,
        2,
      );

      out[p] = Math.max(0, Math.min(255, Math.round(rSample * gain)));
      out[p + 1] = Math.max(0, Math.min(255, Math.round(gSample * gain)));
      out[p + 2] = Math.max(0, Math.min(255, Math.round(bSample * gain)));
      out[p + 3] = pixels[p + 3] ?? 255;
      dispersedEdgePixels += 1;
    }
  }

  return {
    buffer: { width: w, height: h, pixels: out },
    centerProtectedPixels,
    dispersedEdgePixels,
    maxAppliedShiftPx: Number(maxAppliedShiftPx.toFixed(3)),
  };
}

export function bakeCutChromaticLensOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: ChromaticLensFilterOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const report = renderRadialChromaticLensRgba(source, options);

  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    report.buffer.width,
    report.buffer.height,
    report.buffer.pixels,
  );

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: report.buffer.width,
    height: report.buffer.height,
    model: "local-radial-chromatic-lens",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[방사형 색수차·cos4 비네팅 렌즈] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "radial-chromatic-lens",
    }),
  });

  const prevStack = target.generatedImage
    ? target.sourceImages?.some((img) => img.dataUrl === target.generatedImage?.dataUrl)
      ? target.sourceImages
      : [...(target.sourceImages ?? []), target.generatedImage].slice(-199)
    : target.sourceImages;

  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            generatedImage: rendered,
            renderReady: true,
            ...(prevStack ? { sourceImages: prevStack } : {}),
          }
        : c,
    ),
  };
}
