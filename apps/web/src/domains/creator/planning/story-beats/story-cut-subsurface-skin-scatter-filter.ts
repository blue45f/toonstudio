/**
 * 서브서피스 피부·머리카락 투과광(Subsurface Skin-Scatter, SSS Terminator Warm Wrap)
 * 온디바이스 분리형 확산 RGBA 베이커.
 *
 * - 선할당 `Float32Array(w * h)` 휘도 필드와 분리형(가로→세로) 텐트 확산 스크래치 버퍼 위에서
 *   명암 경계(Terminator, `0.20 < L < 0.82`) 구간에 따뜻한 혈색 산란광(`+R`, 완만한 `+G`, 감쇠 `B`)을 부여하며,
 *   진한 먹선(`L <= 0.16`)과 말풍선 순백(`L >= 0.94`)은 무손실로 보호한다.
 */
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";

export interface SubsurfaceSkinScatterOptions {
  readonly scatterRadiusPx?: number;
  readonly warmWrapStrength?: number;
}

export interface SubsurfaceSkinScatterReport {
  readonly buffer: KernelRgbaBuffer;
  readonly protectedLineOrBalloonPixels: number;
  readonly scatteredTerminatorPixels: number;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function renderSubsurfaceSkinScatterRgba(
  source: KernelRgbaBuffer,
  options?: SubsurfaceSkinScatterOptions,
): SubsurfaceSkinScatterReport {
  const { width: w, height: h, pixels } = source;
  const radius = Math.max(1, Math.min(6, Math.round(options?.scatterRadiusPx ?? 3)));
  const strength = Math.max(0.15, Math.min(1.2, options?.warmWrapStrength ?? 0.68));
  const total = w * h;

  // 선할당 Float32Array 휘도 및 분리형 가로/세로 확산 버퍼
  const lumaBuf = new Float32Array(total);
  const horizBuf = new Float32Array(total);
  const blurBuf = new Float32Array(total);

  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    const r = pixels[p] ?? 0;
    const g = pixels[p + 1] ?? 0;
    const b = pixels[p + 2] ?? 0;
    lumaBuf[i] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }

  const invKernel = 1 / (radius * 2 + 1);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const sx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k;
        sum += lumaBuf[row + sx] ?? 0;
      }
      horizBuf[row + x] = sum * invKernel;
    }
  }

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let k = -radius; k <= radius; k += 1) {
        const sy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k;
        sum += horizBuf[sy * w + x] ?? 0;
      }
      blurBuf[y * w + x] = sum * invKernel;
    }
  }

  const out = new Uint8Array(pixels.length);
  let protectedLineOrBalloonPixels = 0;
  let scatteredTerminatorPixels = 0;

  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    const r = pixels[p] ?? 0;
    const g = pixels[p + 1] ?? 0;
    const b = pixels[p + 2] ?? 0;
    const a = pixels[p + 3] ?? 255;
    const l = lumaBuf[i] ?? 0;

    if (l <= 0.16 || l >= 0.94) {
      out[p] = r;
      out[p + 1] = g;
      out[p + 2] = b;
      out[p + 3] = a;
      protectedLineOrBalloonPixels += 1;
      continue;
    }

    const blurred = blurBuf[i] ?? l;
    const terminatorEnvelope = 4 * l * (1 - l);
    const scatterLift = Math.max(0, blurred - l * 0.92) * terminatorEnvelope * strength;

    if (scatterLift <= 0.002) {
      out[p] = r;
      out[p + 1] = g;
      out[p + 2] = b;
      out[p + 3] = a;
      continue;
    }

    // 적색 장파장 심부 산란 > 녹색 중파장 > 청색 단파장 표면 반사 물리 비대칭 계수
    out[p] = clampByte(r + scatterLift * 148);
    out[p + 1] = clampByte(g + scatterLift * 68);
    out[p + 2] = clampByte(b + scatterLift * 24);
    out[p + 3] = a;
    scatteredTerminatorPixels += 1;
  }

  return {
    buffer: { width: w, height: h, pixels: out },
    protectedLineOrBalloonPixels,
    scatteredTerminatorPixels,
  };
}

export function bakeCutSubsurfaceSkinScatterOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: SubsurfaceSkinScatterOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const report = renderSubsurfaceSkinScatterRgba(source, options);

  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    report.buffer.width,
    report.buffer.height,
    report.buffer.pixels,
  );

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: report.buffer.width,
    height: report.buffer.height,
    model: "local-subsurface-skin-scatter",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[서브서피스 피부 투과광] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "subsurface-skin-scatter",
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
