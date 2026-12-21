/**
 * 만화·웹툰 클라이맥스 베타플래시(Beta-Flash: 외곽 먹 베타 + 중심 방사형 백색 플래시 침선)
 * 온디바이스 RGBA 베이커.
 *
 * - 선할당 `Float32Array(720 * 2)` 각도별 침선 도달 반경·선폭 LUT 위에서
 *   피사체 중앙 초점 타원(`normR <= innerCoreRatio`), 기존 진한 먹선(`L <= 0.16`),
 *   말풍선 순백 영역(`L >= 0.94`)을 보호하면서 외곽 여백에 깊은 먹 베타와
 *   G펜 필압 테이퍼링 백색 플래시 침선을 결정론적으로 합성한다.
 */
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";

export interface MangaBetaFlashOptions {
  readonly innerCoreRatio?: number;
  readonly outerBetaRatio?: number;
  readonly needleDensity?: number;
  readonly seed?: number;
}

export interface MangaBetaFlashReport {
  readonly buffer: KernelRgbaBuffer;
  readonly protectedCorePixels: number;
  readonly betaInkPixels: number;
  readonly whiteFlashNeedlePixels: number;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function renderMangaBetaFlashRgba(
  source: KernelRgbaBuffer,
  options?: MangaBetaFlashOptions,
): MangaBetaFlashReport {
  const { width: w, height: h, pixels } = source;
  const innerCore = Math.max(0.28, Math.min(0.68, options?.innerCoreRatio ?? 0.44));
  const outerBeta = Math.max(innerCore + 0.18, Math.min(1.18, options?.outerBetaRatio ?? 0.88));
  const density = Math.max(24, Math.min(180, Math.round(options?.needleDensity ?? 84)));
  const seed = (options?.seed ?? 0x517cc1b7) >>> 0;

  // 선할당 Float32Array(720 * 2): [needleTipRadius, flashIntensity]
  const angularBins = 720;
  const radialLut = new Float32Array(angularBins * 2);
  const stepBins = Math.max(2, Math.floor(angularBins / density));

  for (let b = 0; b < angularBins; b += 1) {
    let hv = (Math.imul(b + 19, 2246822519) ^ seed) >>> 0;
    hv = Math.imul(hv ^ (hv >>> 15), 3266489917) >>> 0;
    const rand01 = (hv & 0xffff) / 65535;
    const isNeedleCenter = b % stepBins === 0 || (b + 1) % stepBins === 0;
    const tipRadius = innerCore + (outerBeta - innerCore) * (0.35 + 0.65 * rand01);
    radialLut[b * 2] = tipRadius;
    radialLut[b * 2 + 1] = isNeedleCenter ? 0.92 + 0.08 * rand01 : 0;
  }

  const out = new Uint8Array(pixels.length);
  const cx = w * 0.5;
  const cy = h * 0.46;
  const invRx = 1 / Math.max(1, w * 0.5);
  const invRy = 1 / Math.max(1, h * 0.52);
  const twoPi = Math.PI * 2;

  let protectedCorePixels = 0;
  let betaInkPixels = 0;
  let whiteFlashNeedlePixels = 0;

  for (let y = 0; y < h; y += 1) {
    const dy = (y - cy) * invRy;
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      const r = pixels[p] ?? 0;
      const g = pixels[p + 1] ?? 0;
      const b = pixels[p + 2] ?? 0;
      const a = pixels[p + 3] ?? 255;

      const dx = (x - cx) * invRx;
      const normR = Math.hypot(dx, dy);
      const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

      // 피사체 중앙 타원, 기존 먹선, 내부 말풍선 순백 보호
      if (normR <= innerCore || luma <= 0.16 || (luma >= 0.94 && normR <= 0.78)) {
        out[p] = r;
        out[p + 1] = g;
        out[p + 2] = b;
        out[p + 3] = a;
        protectedCorePixels += 1;
        continue;
      }

      const angle = Math.atan2(dy, dx);
      const normAngle = angle < 0 ? angle + twoPi : angle;
      const bin = Math.min(angularBins - 1, Math.floor((normAngle / twoPi) * angularBins));
      const tipRadius = radialLut[bin * 2] ?? outerBeta;
      const needleStrength = radialLut[bin * 2 + 1] ?? 0;

      if (needleStrength > 0 && normR <= tipRadius + 0.14) {
        const taper = Math.max(0, 1 - (normR - innerCore) / Math.max(0.08, tipRadius + 0.14 - innerCore));
        const flashMix = Math.min(1, needleStrength * (0.45 + 0.55 * taper));
        out[p] = clampByte(r + (250 - r) * flashMix);
        out[p + 1] = clampByte(g + (250 - g) * flashMix);
        out[p + 2] = clampByte(b + (252 - b) * flashMix);
        out[p + 3] = a;
        whiteFlashNeedlePixels += 1;
      } else {
        const betaMix = Math.min(
          0.94,
          Math.max(0, (normR - tipRadius * 0.88) / Math.max(0.12, outerBeta - innerCore)),
        );
        out[p] = clampByte(r * (1 - betaMix) + 14 * betaMix);
        out[p + 1] = clampByte(g * (1 - betaMix) + 15 * betaMix);
        out[p + 2] = clampByte(b * (1 - betaMix) + 20 * betaMix);
        out[p + 3] = a;
        betaInkPixels += 1;
      }
    }
  }

  return {
    buffer: { width: w, height: h, pixels: out },
    protectedCorePixels,
    betaInkPixels,
    whiteFlashNeedlePixels,
  };
}

export function bakeCutMangaBetaFlashOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: MangaBetaFlashOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const report = renderMangaBetaFlashRgba(source, options);

  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    report.buffer.width,
    report.buffer.height,
    report.buffer.pixels,
  );

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: report.buffer.width,
    height: report.buffer.height,
    model: "local-manga-beta-flash",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[베타플래시 먹선 클라이맥스] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "manga-beta-flash",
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
