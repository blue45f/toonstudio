/**
 * 출판만화 · 흑백/레트로 웹툰 45° 무모아레 회전 AM 망점 스크린톤(Halftone Screentone Rosette) 온디바이스 베이커.
 *
 * - 선할당 `Float32Array` 휘도·에지 마스크 위에서 진한 펜선(`L <= 0.24` 또는 고에지 먹선)은 100% 솔리드 먹색으로 보호하고,
 *   순백 하이라이트(`L >= 0.88`)는 깨끗한 종이 여백으로 남기면서,
 *   중간 명암 영역(`0.24 < L < 0.88`)만 45° 회전 코사인 격자 진폭 변조(AM) 망점으로 안티앨리어싱 변환한다.
 */
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";

export interface HalftoneScreentoneOptions {
  readonly dotPitchPx?: number;
  readonly screenAngleDeg?: number;
  readonly inkPreserveThreshold?: number;
  readonly paperWhiteThreshold?: number;
  readonly colorTintStrength?: number;
}

export interface HalftoneScreentoneReport {
  readonly buffer: KernelRgbaBuffer;
  readonly dotPitchPx: number;
  readonly preservedInkPixels: number;
  readonly cleanHighlightPixels: number;
  readonly tonedMidtonePixels: number;
}

/**
 * 선할당 `Float32Array` 휘도·Sobel 먹선 보호 마스크와 45° 회전 AM 망점 격자로 스크린톤을 베이킹한다.
 */
export function renderMangaHalftoneScreentoneRgba(
  source: KernelRgbaBuffer,
  options?: HalftoneScreentoneOptions,
): HalftoneScreentoneReport {
  const { width: w, height: h, pixels } = source;
  const count = Math.max(1, w * h);
  const pitch = Math.max(3.0, Math.min(12.0, options?.dotPitchPx ?? 4.5));
  const angleRad = ((options?.screenAngleDeg ?? 45) * Math.PI) / 180;
  const inkThresh = Math.max(0.1, Math.min(0.4, options?.inkPreserveThreshold ?? 0.24));
  const whiteThresh = Math.max(0.7, Math.min(0.97, options?.paperWhiteThreshold ?? 0.88));
  const tintKeep = Math.max(0, Math.min(0.45, options?.colorTintStrength ?? 0.14));

  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const freq = (2 * Math.PI) / pitch;

  const lum = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    lum[i] =
      (0.299 * (pixels[p] ?? 255) +
        0.587 * (pixels[p + 1] ?? 255) +
        0.114 * (pixels[p + 2] ?? 255)) /
      255;
  }

  // 펜선 보호 마스크: 어두운 먹선이거나 급격한 에지 경계는 망점으로 깨뜨리지 않고 원본 먹선 유지
  const lineMask = new Uint8Array(count);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const idx = row + x;
      const l = lum[idx]!;
      if (l <= inkThresh) {
        lineMask[idx] = 1;
        continue;
      }
      if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
        const gx = Math.abs(lum[idx + 1]! - lum[idx - 1]!);
        const gy = Math.abs(lum[idx + w]! - lum[idx - w]!);
        if (gx + gy > 0.42 && l < 0.52) {
          lineMask[idx] = 1;
        }
      }
    }
  }

  const out = new Uint8Array(pixels.length);
  let preservedInkPixels = 0;
  let cleanHighlightPixels = 0;
  let tonedMidtonePixels = 0;

  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const idx = row + x;
      const p = idx * 4;
      const r0 = pixels[p] ?? 255;
      const g0 = pixels[p + 1] ?? 255;
      const b0 = pixels[p + 2] ?? 255;
      const a0 = pixels[p + 3] ?? 255;
      const l = lum[idx]!;

      if (lineMask[idx] === 1) {
        preservedInkPixels += 1;
        const deep = Math.round(l * 90);
        out[p] = deep;
        out[p + 1] = deep;
        out[p + 2] = Math.min(255, deep + 6);
        out[p + 3] = a0;
        continue;
      }

      if (l >= whiteThresh) {
        cleanHighlightPixels += 1;
        out[p] = 250;
        out[p + 1] = 250;
        out[p + 2] = 248;
        out[p + 3] = a0;
        continue;
      }

      tonedMidtonePixels += 1;
      // 45° 회전 직교 좌표계 위에서 2D 코사인 격자 함수 [-1..1] -> [0..1]
      const u = x * cosA + y * sinA;
      const v = -x * sinA + y * cosA;
      const carrier = 0.5 + 0.25 * (Math.cos(u * freq) + Math.cos(v * freq));

      // 정규화 음영 농도 darkness [0..1]와 캐리어 비교 + 부픽셀 안티앨리어싱 램프
      const normLight = (l - inkThresh) / Math.max(0.05, whiteThresh - inkThresh);
      const darkness = 1 - normLight;
      const aaBand = 0.11;
      const dotCoverage = Math.max(
        0,
        Math.min(1, (darkness - (carrier - aaBand)) / (2 * aaBand)),
      );

      const paperVal = 248;
      const inkVal = 24;
      const toneGray = paperVal * (1 - dotCoverage) + inkVal * dotCoverage;

      out[p] = Math.round(toneGray * (1 - tintKeep) + r0 * tintKeep);
      out[p + 1] = Math.round(toneGray * (1 - tintKeep) + g0 * tintKeep);
      out[p + 2] = Math.round(toneGray * (1 - tintKeep) + b0 * tintKeep);
      out[p + 3] = a0;
    }
  }

  return {
    buffer: { width: w, height: h, pixels: out },
    dotPitchPx: pitch,
    preservedInkPixels,
    cleanHighlightPixels,
    tonedMidtonePixels,
  };
}

/**
 * 선택한 컷의 먹선과 하이라이트는 보존하면서 중간 음영을 45° 무모아레 망점 스크린톤으로 베이킹하고
 * 원본 히스토리 스택(`sourceImages`)을 안전하게 보존한다.
 */
export function bakeCutHalftoneScreentoneOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: HalftoneScreentoneOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const report = renderMangaHalftoneScreentoneRgba(source, options);

  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    report.buffer.width,
    report.buffer.height,
    report.buffer.pixels,
  );

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: report.buffer.width,
    height: report.buffer.height,
    model: "local-halftone-screentone-rosette",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[45° 무모아레 망점 스크린톤 ${report.dotPitchPx}px] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "halftone-screentone-rosette",
      pitch: report.dotPitchPx,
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
