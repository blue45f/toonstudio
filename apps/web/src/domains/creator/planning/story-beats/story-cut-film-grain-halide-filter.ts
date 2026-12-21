/**
 * 할로겐화은 셀룰로이드 필름 입자(Silver-Halide Midtone Film Grain) &
 * Hurter-Driffield(H&D) 하이라이트 소프트 숄더 롤오프(Soft-Shoulder Roll-Off) 온디바이스 RGBA 베이커.
 *
 * - 선할당 `Float32Array(256)` H&D 감광 특성 곡선 + 중간톤 가중치 $w(L) = 4L(1-L)$ 블루노이즈 공간 해시로
 *   진한 먹선(`L <= 0.18`)과 순백 말풍선 내부(`L >= 0.94`)에는 노이즈 `0`을 보장하면서
 *   중간 채색 면에만 깊이 있는 시네마틱 필름 질감을 부여한다.
 */
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";

export interface SilverHalideGrainOptions {
  readonly grainAmplitude?: number;
  readonly shoulderContrast?: number;
  readonly seed?: number;
}

export interface SilverHalideGrainReport {
  readonly buffer: KernelRgbaBuffer;
  readonly protectedInkOrPaperPixels: number;
  readonly grainedMidtonePixels: number;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function renderSilverHalideFilmGrainRgba(
  source: KernelRgbaBuffer,
  options?: SilverHalideGrainOptions,
): SilverHalideGrainReport {
  const { width: w, height: h, pixels } = source;
  const amp = Math.max(2, Math.min(36, options?.grainAmplitude ?? 14));
  const shoulder = Math.max(0.85, Math.min(1.4, options?.shoulderContrast ?? 1.08));
  const seed = (options?.seed ?? 0x9e3779b9) >>> 0;

  // 선할당 Float32Array(256 * 2): [hdToneLut(0..255), midtoneGrainMask(0..1)]
  const hdLut = new Float32Array(512);
  for (let i = 0; i < 256; i += 1) {
    const l = i / 255;
    if (l <= 0.18 || l >= 0.94) {
      hdLut[i * 2] = i;
      hdLut[i * 2 + 1] = 0;
    } else {
      // H&D 시그모이드 소프트 숄더 곡선
      const centered = (l - 0.5) * shoulder;
      const sCurve = 1 / (1 + Math.exp(-4.3 * centered));
      const normMin = 1 / (1 + Math.exp(2.15 * shoulder));
      const normMax = 1 / (1 + Math.exp(-2.15 * shoulder));
      const mapped = (sCurve - normMin) / Math.max(1e-5, normMax - normMin);
      hdLut[i * 2] = (l * 0.45 + mapped * 0.55) * 255;
      hdLut[i * 2 + 1] = 4 * l * (1 - l);
    }
  }

  const out = new Uint8Array(pixels.length);
  let protectedInkOrPaperPixels = 0;
  let grainedMidtonePixels = 0;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      const r = pixels[p] ?? 0;
      const g = pixels[p + 1] ?? 0;
      const b = pixels[p + 2] ?? 0;
      const a = pixels[p + 3] ?? 255;

      const lumaByte = Math.min(
        255,
        Math.max(0, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)),
      );
      const mask = hdLut[lumaByte * 2 + 1] ?? 0;

      if (mask <= 1e-4) {
        out[p] = r;
        out[p + 1] = g;
        out[p + 2] = b;
        out[p + 3] = a;
        protectedInkOrPaperPixels += 1;
        continue;
      }

      // 2D 결정론적 고주파 해시 그레인 [-1 .. +1]
      let hVal = (Math.imul(x + 11, 374761393) ^ Math.imul(y + 17, 668265263) ^ seed) >>> 0;
      hVal = Math.imul(hVal ^ (hVal >>> 13), 1274126177) >>> 0;
      const signedNoise = ((hVal & 0xffff) / 32767.5) - 1;
      const delta = signedNoise * amp * mask;

      const mappedR = hdLut[r * 2] ?? r;
      const mappedG = hdLut[g * 2] ?? g;
      const mappedB = hdLut[b * 2] ?? b;

      out[p] = clampByte(mappedR + delta * 1.04);
      out[p + 1] = clampByte(mappedG + delta * 0.98);
      out[p + 2] = clampByte(mappedB + delta * 0.92);
      out[p + 3] = a;
      grainedMidtonePixels += 1;
    }
  }

  return {
    buffer: { width: w, height: h, pixels: out },
    protectedInkOrPaperPixels,
    grainedMidtonePixels,
  };
}

export function bakeCutSilverHalideGrainOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: SilverHalideGrainOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const report = renderSilverHalideFilmGrainRgba(source, options);

  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    report.buffer.width,
    report.buffer.height,
    report.buffer.pixels,
  );

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: report.buffer.width,
    height: report.buffer.height,
    model: "local-silver-halide-film-grain",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[할로겐화은 필름 그레인·H&D 롤오프] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "silver-halide-film-grain",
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
