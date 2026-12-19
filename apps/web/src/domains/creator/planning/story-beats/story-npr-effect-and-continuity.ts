/**
 * 실픽셀 만화 NPR 효과선(집중선 · 속도선 · 낙하선 · 플래시) 온디바이스 베이킹 커널 및
 * 동일 장소 연속 컷 간 OKLab(Reinhard 색전달) 밝기·색감 연속성 자동 보정 엔진.
 */
import { PLOTR_LIGHTING_MOOD_PRESETS, inferCutLightingMood } from "./story-beat-visual-cut-renderer";
import { buildSyntheticCutRgbaBuffer, storyCutLocalEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl, parseOklchToSrgbBytes } from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";
import type {
  PlotrCutCard,
  PlotrDocumentState,
  PlotrEffectLineKind,
  StoryCutImage,
} from "./story-beat-types";

function hashSector(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967295;
}

function srgbToOklab(rByte: number, gByte: number, bByte: number, out: Float64Array, offset: number): void {
  const r = srgbByteToLinear(rByte);
  const g = srgbByteToLinear(gByte);
  const b = srgbByteToLinear(bByte);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[offset] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[offset + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[offset + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

function oklabToSrgbBytes(L: number, a: number, b: number, out: Uint8Array, offset: number): void {
  const clL = Math.max(0, Math.min(1, L));
  const l_ = clL + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = clL - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = clL - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const linR = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const linG = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const linB = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const toByte = (v: number): number => {
    const cl = Math.max(0, Math.min(1, v));
    const gm = cl <= 0.0031308 ? 12.92 * cl : 1.055 * cl ** (1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(gm * 255)));
  };
  out[offset] = toByte(linR);
  out[offset + 1] = toByte(linG);
  out[offset + 2] = toByte(linB);
}

/**
 * 선택된 만화 효과선(`focus` 집중선 · `speed` 속도선 · `fall` 낙하선 · `flash` 플래시)을
 * 피사체 중심 보호 홀(Safe Halo)을 유지한 채 RGBA 픽셀 버퍼 위에 직접 래스터 합성한다.
 */
export function compositeNprEffectLinesOnRgba(
  source: KernelRgbaBuffer,
  effectKind: Exclude<PlotrEffectLineKind, "none">,
  focalCenterNorm: { readonly x: number; readonly y: number },
  rimRgb: { readonly r: number; readonly g: number; readonly b: number },
): Uint8Array {
  const { width: w, height: h } = source;
  const out = new Uint8Array(source.pixels);
  const fx = focalCenterNorm.x * w;
  const fy = focalCenterNorm.y * h;
  const maxR = Math.hypot(w, h) * 0.62;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      const dx = x - fx;
      const dy = y - fy;
      const dist = Math.hypot(dx, dy);
      const normR = dist / Math.max(1, maxR);

      if (effectKind === "focus" || effectKind === "flash") {
        const sectors = effectKind === "flash" ? 96 : 144;
        const theta = Math.atan2(dy, dx) + Math.PI;
        const secFloat = (theta / (Math.PI * 2)) * sectors;
        const secIdx = Math.floor(secFloat);
        const secFrac = Math.abs(secFloat - (secIdx + 0.5)) * 2;
        const rnd = hashSector(secIdx * 37 + (effectKind === "flash" ? 11 : 3));
        if (rnd < 0.34) continue;
        const innerSafe = 0.34 + hashSector(secIdx * 19 + 7) * 0.22;
        if (normR <= innerSafe) continue;

        const taper = Math.min(1, (normR - innerSafe) / Math.max(0.08, 1 - innerSafe));
        const halfRayWidth = 0.16 + taper * 0.42;
        if (secFrac > halfRayWidth) continue;

        const cov = Math.max(0, Math.min(0.92, (1 - secFrac / halfRayWidth) * taper));
        const lineR = effectKind === "flash" ? Math.min(255, rimRgb.r + 75) : 18;
        const lineG = effectKind === "flash" ? Math.min(255, rimRgb.g + 75) : 22;
        const lineB = effectKind === "flash" ? Math.min(255, rimRgb.b + 75) : 34;

        out[p] = Math.round(lineR * cov + (out[p] ?? 0) * (1 - cov));
        out[p + 1] = Math.round(lineG * cov + (out[p + 1] ?? 0) * (1 - cov));
        out[p + 2] = Math.round(lineB * cov + (out[p + 2] ?? 0) * (1 - cov));
      } else if (effectKind === "speed") {
        const rowBucket = Math.floor(y / 2);
        const rnd = hashSector(rowBucket * 53 + 17);
        if (rnd < 0.58) continue;
        const edgeDistX = Math.abs(x - fx) / Math.max(1, w * 0.5);
        const clearSpan = 0.28 + hashSector(rowBucket * 29) * 0.24;
        if (edgeDistX <= clearSpan) continue;
        const cov = Math.min(0.86, ((edgeDistX - clearSpan) / (1 - clearSpan)) * 0.9);
        out[p] = Math.round(20 * cov + (out[p] ?? 0) * (1 - cov));
        out[p + 1] = Math.round(24 * cov + (out[p + 1] ?? 0) * (1 - cov));
        out[p + 2] = Math.round(36 * cov + (out[p + 2] ?? 0) * (1 - cov));
      } else if (effectKind === "fall") {
        const colBucket = Math.floor(x / 2);
        const rnd = hashSector(colBucket * 61 + 23);
        if (rnd < 0.6) continue;
        const edgeDistX = Math.abs(x - fx) / Math.max(1, w * 0.5);
        if (edgeDistX < 0.22 && y > h * 0.24 && y < h * 0.78) continue;
        const vertTaper = 0.35 + 0.65 * (1 - y / Math.max(1, h));
        const cov = Math.min(0.82, vertTaper * 0.78);
        out[p] = Math.round(22 * cov + (out[p] ?? 0) * (1 - cov));
        out[p + 1] = Math.round(26 * cov + (out[p + 1] ?? 0) * (1 - cov));
        out[p + 2] = Math.round(38 * cov + (out[p + 2] ?? 0) * (1 - cov));
      }
    }
  }
  return out;
}

function retainHistory(cut: PlotrCutCard): readonly StoryCutImage[] | undefined {
  if (!cut.generatedImage) return cut.sourceImages;
  if (cut.sourceImages?.some((img) => img.dataUrl === cut.generatedImage?.dataUrl)) {
    return cut.sourceImages;
  }
  return [...(cut.sourceImages ?? []), cut.generatedImage].slice(-199);
}

/**
 * 선택 컷의 현재 이미지(또는 구도 버퍼) 위에 만화 NPR 효과선을 실제 픽셀로 베이킹한다(직전 원본 복원 지원).
 */
export function bakeCutNprEffectLinesOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  effectOverride?: Exclude<PlotrEffectLineKind, "none">,
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const chosenEffect: Exclude<PlotrEffectLineKind, "none"> =
    effectOverride ?? (target.effectLine !== "none" ? target.effectLine : "focus");

  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지의 형식이나 크기는 로컬 편집에서 지원하지 않아요. 원본은 변경하지 않았어요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });

  const moodId = inferCutLightingMood(target, doc.helper.worldSettingNote, doc.helper.mood);
  const rim = parseOklchToSrgbBytes(PLOTR_LIGHTING_MOOD_PRESETS[moodId].rimLightOklch);
  const focalX = target.cameraSide === "left" ? 0.36 : target.cameraSide === "right" ? 0.64 : 0.5;
  const baked = compositeNprEffectLinesOnRgba(source, chosenEffect, { x: focalX, y: 0.42 }, rim);

  const dataUrl = encodeRgbaPixelsToPngDataUrl(source.width, source.height, baked);
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: source.width,
    height: source.height,
    model: `local-npr-effect-${chosenEffect}`,
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[NPR 효과선:${chosenEffect}] ${target.actionSummary}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      nprEffect: chosenEffect,
    }),
  });
  const retained = retainHistory(target);

  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            effectLine: chosenEffect,
            generatedImage: rendered,
            renderReady: true,
            ...(retained ? { sourceImages: retained } : {}),
          }
        : c,
    ),
  };
}

interface OklabBufferStats {
  readonly meanL: number;
  readonly stdL: number;
  readonly meanA: number;
  readonly meanB: number;
}

function measureMidtoneOklabStats(buf: KernelRgbaBuffer, scratchLab: Float64Array): OklabBufferStats {
  const { width, height, pixels } = buf;
  const total = width * height;
  let count = 0;
  let sumL = 0;
  let sumL2 = 0;
  let sumA = 0;
  let sumB = 0;

  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if ((pixels[p + 3] ?? 0) < 64) continue;
    const r = pixels[p] ?? 0;
    const g = pixels[p + 1] ?? 0;
    const b = pixels[p + 2] ?? 0;
    const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
    if (lum <= 64) continue; // 진한 먹선·선화는 통계에서 제외
    srgbToOklab(r, g, b, scratchLab, 0);
    const L = scratchLab[0] ?? 0.5;
    sumL += L;
    sumL2 += L * L;
    sumA += scratchLab[1] ?? 0;
    sumB += scratchLab[2] ?? 0;
    count += 1;
  }

  if (count === 0) return { meanL: 0.65, stdL: 0.12, meanA: 0, meanB: 0 };
  const meanL = sumL / count;
  const variance = Math.max(1e-4, sumL2 / count - meanL * meanL);
  return {
    meanL,
    stdL: Math.sqrt(variance),
    meanA: sumA / count,
    meanB: sumB / count,
  };
}

function statsDeltaE(a: OklabBufferStats, b: OklabBufferStats): number {
  return Math.hypot(a.meanL - b.meanL, a.meanA - b.meanA, a.meanB - b.meanB);
}

/**
 * 같은 장소(`locationName`)를 공유하는 연속 컷들의 평균 OKLab 밝기·색조 편차를 측정하고,
 * 첫 기준(Anchor) 컷 쪽으로 Reinhard-in-OKLab 색전달(먹선 픽셀 보존)을 적용해 컷 간 들쭉날쭉한 노출·색온도를 맞춘다.
 */
export function harmonizeSceneCutColorContinuity(
  doc: PlotrDocumentState,
  blendStrength = 0.68,
): {
  readonly nextDocument: PlotrDocumentState;
  readonly harmonizedCutCount: number;
  readonly beforeMeanDeltaE: number;
  readonly afterMeanDeltaE: number;
} {
  const blend = Math.max(0.15, Math.min(1, blendStrength));
  const scratchLab = new Float64Array(3);
  const scratchRgb = new Uint8Array(3);

  const decodedByCutId = new Map<string, KernelRgbaBuffer>();
  const statsByCutId = new Map<string, OklabBufferStats>();
  for (const cut of doc.cuts) {
    if (cut.isFlashback) continue;
    const dec =
      decodePngDataUrlToRgba(cut.generatedImage?.dataUrl) ??
      decodePngDataUrlToRgba(cut.contiSketchDataUrl);
    if (!dec) continue;
    decodedByCutId.set(cut.id, dec);
    statsByCutId.set(cut.id, measureMidtoneOklabStats(dec, scratchLab));
  }

  const anchorStatsByLocation = new Map<string, OklabBufferStats>();
  let pairCount = 0;
  let beforeDeltaSum = 0;
  let afterDeltaSum = 0;
  let harmonizedCutCount = 0;

  const nextCuts = doc.cuts.map((cut) => {
    const locKey = (cut.locationName || cut.productionSceneId || "default").trim();
    const dec = decodedByCutId.get(cut.id);
    const curStats = statsByCutId.get(cut.id);
    if (!dec || !curStats || cut.isFlashback) return cut;

    const anchor = anchorStatsByLocation.get(locKey);
    if (!anchor) {
      anchorStatsByLocation.set(locKey, curStats);
      return cut;
    }

    const beforeDe = statsDeltaE(curStats, anchor);
    pairCount += 1;
    beforeDeltaSum += beforeDe;
    if (beforeDe < 0.012) {
      afterDeltaSum += beforeDe;
      return cut;
    }

    const outPixels = new Uint8Array(dec.pixels);
    const scaleL = Math.max(0.65, Math.min(1.45, anchor.stdL / Math.max(0.04, curStats.stdL)));
    const total = dec.width * dec.height;
    for (let i = 0; i < total; i += 1) {
      const p = i * 4;
      if ((outPixels[p + 3] ?? 0) < 64) continue;
      const r = outPixels[p] ?? 0;
      const g = outPixels[p + 1] ?? 0;
      const b = outPixels[p + 2] ?? 0;
      const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
      if (lum <= 64) continue; // 선화 먹선은 원본 그대로 보존

      srgbToOklab(r, g, b, scratchLab, 0);
      const srcL = scratchLab[0] ?? 0.5;
      const srcA = scratchLab[1] ?? 0;
      const srcB = scratchLab[2] ?? 0;

      const targetL = (srcL - curStats.meanL) * scaleL + anchor.meanL;
      const targetA = srcA + (anchor.meanA - curStats.meanA);
      const targetB = srcB + (anchor.meanB - curStats.meanB);

      oklabToSrgbBytes(
        srcL + (targetL - srcL) * blend,
        srcA + (targetA - srcA) * blend,
        srcB + (targetB - srcB) * blend,
        scratchRgb,
        0,
      );
      outPixels[p] = scratchRgb[0] ?? r;
      outPixels[p + 1] = scratchRgb[1] ?? g;
      outPixels[p + 2] = scratchRgb[2] ?? b;
    }

    const afterStats = measureMidtoneOklabStats(
      { width: dec.width, height: dec.height, pixels: outPixels },
      scratchLab,
    );
    afterDeltaSum += statsDeltaE(afterStats, anchor);
    harmonizedCutCount += 1;

    const dataUrl = encodeRgbaPixelsToPngDataUrl(dec.width, dec.height, outPixels);
    const rendered: StoryCutImage = Object.freeze({
      dataUrl,
      width: dec.width,
      height: dec.height,
      model: "local-oklab-continuity-harmonizer",
      provider: "on-device-canvas",
      origin: "rendered",
      prompt: `[장소 색감 연속성 보정] ${cut.actionSummary}`,
      createdAtIso: new Date().toISOString(),
      inputFingerprint: storyImageFingerprint({
        projectId: doc.projectId,
        cutId: cut.id,
        op: "continuity-harmonize",
        locKey,
      }),
    });
    const retained = retainHistory(cut);
    return {
      ...cut,
      generatedImage: rendered,
      renderReady: true,
      ...(retained ? { sourceImages: retained } : {}),
    };
  });

  return {
    nextDocument: harmonizedCutCount > 0 ? { ...doc, cuts: nextCuts } : doc,
    harmonizedCutCount,
    beforeMeanDeltaE: pairCount > 0 ? Number((beforeDeltaSum / pairCount).toFixed(4)) : 0,
    afterMeanDeltaE: pairCount > 0 ? Number((afterDeltaSum / pairCount).toFixed(4)) : 0,
  };
}
