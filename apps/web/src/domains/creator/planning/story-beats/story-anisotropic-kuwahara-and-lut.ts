/**
 * 구조 텐서 이방성 쿠와하라(Anisotropic Kuwahara) 수채·회화풍 배경 필터 및
 * DaVinci Resolve · Premiere · Clip Studio · Unreal 호환 `17×17×17` 3D 컬러 그레이딩 `.cube` LUT 생성기.
 *
 * - 선화 먹선(`lum <= 58`)은 100% 원본 보존하면서 배경·채색 면만 결 방향 4분면 분산 가중 평균으로 회화화한다.
 * - 픽셀 및 격자 루프 내부 힙 할당 0건(선할당 Float32Array · Uint8Array 재사용).
 */
import {
  PLOTR_LIGHTING_MOOD_PRESETS,
  inferCutLightingMood,
} from "./story-beat-visual-cut-renderer";
import type {
  PlotrCutCard,
  PlotrDocumentState,
  PlotrLightingMoodId,
  StoryCutImage,
} from "./story-beat-types";
import {
  buildSyntheticCutRgbaBuffer,
  storyCutLocalEditSource,
  type RawRgbaBuffer,
} from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import {
  encodeRgbaPixelsToPngDataUrl,
  parseOklchToSrgbBytes,
} from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";

export const CUBE_LUT_3D_SIZE = 17;

export interface AnisotropicKuwaharaOptions {
  readonly radiusPx?: number;
  readonly sharpnessPower?: number;
  readonly inkPreserveThreshold?: number;
}

function clampCoord(v: number, maxExclusive: number): number {
  return v < 0 ? 0 : v >= maxExclusive ? maxExclusive - 1 : v;
}

/**
 * 구조 텐서 주축 방향 타원형 4사분면 이방성 쿠와하라 필터를 적용해
 * 경계선 번짐(Halo) 없이 배경과 채색 면을 수채·유화 브러시 터치 질감으로 정제한다.
 */
export function applyAnisotropicKuwaharaRgba(
  source: KernelRgbaBuffer,
  options?: AnisotropicKuwaharaOptions,
): KernelRgbaBuffer {
  const { width: w, height: h, pixels } = source;
  const count = w * h;
  const radius = Math.max(2, Math.min(5, Math.round(options?.radiusPx ?? 3)));
  const inkThresh = Math.max(24, Math.min(96, options?.inkPreserveThreshold ?? 58));

  const lum = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    lum[i] =
      (pixels[p] ?? 0) * 0.2126 +
      (pixels[p + 1] ?? 0) * 0.7152 +
      (pixels[p + 2] ?? 0) * 0.0722;
  }

  // 국소 구조 텐서 방향 cos(theta), sin(theta) 및 이방성 A in [0, 1] 계산
  const cosTheta = new Float32Array(count);
  const sinTheta = new Float32Array(count);
  const aniso = new Float32Array(count);

  for (let y = 0; y < h; y += 1) {
    const ym = clampCoord(y - 1, h) * w;
    const y0 = y * w;
    const yp = clampCoord(y + 1, h) * w;
    for (let x = 0; x < w; x += 1) {
      const xm = clampCoord(x - 1, w);
      const xp = clampCoord(x + 1, w);
      const gx =
        ((lum[ym + xp] ?? 0) - (lum[ym + xm] ?? 0) +
          2 * ((lum[y0 + xp] ?? 0) - (lum[y0 + xm] ?? 0)) +
          (lum[yp + xp] ?? 0) - (lum[yp + xm] ?? 0)) /
        255;
      const gy =
        ((lum[yp + xm] ?? 0) +
          2 * (lum[yp + x] ?? 0) +
          (lum[yp + xp] ?? 0) -
          (lum[ym + xm] ?? 0) -
          2 * (lum[ym + x] ?? 0) -
          (lum[ym + xp] ?? 0)) /
        255;
      const e = gx * gx;
      const f = gx * gy;
      const g = gy * gy;
      const disc = Math.hypot(e - g, 2 * f);
      const l1 = 0.5 * (e + g + disc);
      const l2 = 0.5 * (e + g - disc);
      const idx = y0 + x;
      aniso[idx] = l1 + l2 > 1e-6 ? (l1 - l2) / (l1 + l2) : 0;
      const angle = 0.5 * Math.atan2(2 * f, e - g) + Math.PI * 0.5;
      cosTheta[idx] = Math.cos(angle);
      sinTheta[idx] = Math.sin(angle);
    }
  }

  // 4개 사분면 누적용 고정 크기 스크래치 배열 (힙 할당 0건)
  const qSumR = new Float32Array(4);
  const qSumG = new Float32Array(4);
  const qSumB = new Float32Array(4);
  const qSumL = new Float32Array(4);
  const qSumL2 = new Float32Array(4);
  const qCnt = new Float32Array(4);
  const out = new Uint8Array(pixels);

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      if ((pixels[p + 3] ?? 255) < 32 || (lum[idx] ?? 255) <= inkThresh) {
        // 투명 픽셀 및 선화 먹선 픽셀은 100% 원본 유지
        continue;
      }

      qSumR.fill(0);
      qSumG.fill(0);
      qSumB.fill(0);
      qSumL.fill(0);
      qSumL2.fill(0);
      qCnt.fill(0);

      const ct = cosTheta[idx] ?? 1;
      const st = sinTheta[idx] ?? 0;
      const a = aniso[idx] ?? 0;
      const stretchAlong = 1 + a * 0.85;
      const shrinkAcross = 1 / stretchAlong;

      for (let dy = -radius; dy <= radius; dy += 1) {
        const sy = clampCoord(y + dy, h);
        const rowOff = sy * w;
        for (let dx = -radius; dx <= radius; dx += 1) {
          // 접선-법선 회전 좌표계(u, v) 투영
          const u = (dx * ct + dy * st) * shrinkAcross;
          const v = (-dx * st + dy * ct) * stretchAlong;
          if (u * u + v * v > (radius + 0.35) ** 2) continue;

          const sx = clampCoord(x + dx, w);
          const sIdx = rowOff + sx;
          const sLum = lum[sIdx] ?? 0;
          if (sLum <= inkThresh * 0.85) continue; // 먹선이 채색 면으로 번지는 현상 차단

          const sp = sIdx * 4;
          const sr = pixels[sp] ?? 0;
          const sg = pixels[sp + 1] ?? 0;
          const sb = pixels[sp + 2] ?? 0;
          const q = (u >= 0 ? 0 : 1) + (v >= 0 ? 0 : 2);
          qSumR[q] += sr;
          qSumG[q] += sg;
          qSumB[q] += sb;
          qSumL[q] += sLum;
          qSumL2[q] += sLum * sLum;
          qCnt[q] += 1;
        }
      }

      let wTotal = 0;
      let accR = 0;
      let accG = 0;
      let accB = 0;
      for (let q = 0; q < 4; q += 1) {
        const n = qCnt[q] ?? 0;
        if (n < 1) continue;
        const meanL = (qSumL[q] ?? 0) / n;
        const variance = Math.max(0, (qSumL2[q] ?? 0) / n - meanL * meanL);
        const denom = 1 + variance * 0.045;
        const wq = 1 / (denom * denom * denom * denom);
        wTotal += wq;
        accR += ((qSumR[q] ?? 0) / n) * wq;
        accG += ((qSumG[q] ?? 0) / n) * wq;
        accB += ((qSumB[q] ?? 0) / n) * wq;
      }

      if (wTotal > 1e-9) {
        out[p] = Math.max(0, Math.min(255, Math.round(accR / wTotal)));
        out[p + 1] = Math.max(0, Math.min(255, Math.round(accG / wTotal)));
        out[p + 2] = Math.max(0, Math.min(255, Math.round(accB / wTotal)));
      }
    }
  }

  return { width: w, height: h, pixels: out };
}

function retainHistory(cut: PlotrCutCard): readonly StoryCutImage[] | undefined {
  if (!cut.generatedImage) return cut.sourceImages;
  if (cut.sourceImages?.some((img) => img.dataUrl === cut.generatedImage?.dataUrl)) {
    return cut.sourceImages;
  }
  return [...(cut.sourceImages ?? []), cut.generatedImage].slice(-199);
}

/** 선택 컷의 먹선을 보존한 채 배경·채색 면을 이방성 쿠와하라 회화풍으로 정제한다. */
export function bakeCutAnisotropicKuwaharaOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지 형식은 온디바이스 회화풍 필터를 지원하지 않아요. 원본은 그대로 유지했어요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });
  const painted = applyAnisotropicKuwaharaRgba(source);
  const dataUrl = encodeRgbaPixelsToPngDataUrl(painted.width, painted.height, painted.pixels);
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: painted.width,
    height: painted.height,
    model: "local-anisotropic-kuwahara-painterly",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[이방성 쿠와하라 수채·회화 정제] ${target.actionSummary}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "anisotropic-kuwahara",
    }),
  });
  const retained = retainHistory(target);
  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            generatedImage: rendered,
            renderReady: true,
            ...(retained ? { sourceImages: retained } : {}),
          }
        : c,
    ),
  };
}

function linearToOklab(lr: number, lg: number, lb: number, out: Float64Array): void {
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  out[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

function oklabToSrgbUnit(L: number, a: number, b: number, out: Float64Array): void {
  const clL = Math.max(0, Math.min(1, L));
  // C^1 소프트 채도 무릎(Gamut Knee) 압축으로 클리핑 색상 왜곡 방지
  const chroma = Math.hypot(a, b);
  const scaleC = chroma > 0.26 ? (0.26 + 0.06 * Math.tanh((chroma - 0.26) / 0.06)) / chroma : 1;
  const ca = a * scaleC;
  const cb = b * scaleC;

  const l_ = clL + 0.3963377774 * ca + 0.2158037573 * cb;
  const m_ = clL - 0.1055613458 * ca - 0.0638541728 * cb;
  const s_ = clL - 0.0894841775 * ca - 1.291485548 * cb;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const linR = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const linG = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const linB = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const encodeGamma = (v: number): number => {
    const cl = Math.max(0, Math.min(1, v));
    return cl <= 0.0031308 ? 12.92 * cl : 1.055 * cl ** (1 / 2.4) - 0.055;
  };
  out[0] = encodeGamma(linR);
  out[1] = encodeGamma(linG);
  out[2] = encodeGamma(linB);
}

/**
 * 작품 공통 화풍(`artStyle.coloringTone`)과 조명 무드(`lightingMood`)를 결합해
 * 외부 영상·작화 툴에서 즉시 로드 가능한 표준 `LUT_3D_SIZE 17` (`4,913`행) `.cube` 3D LUT를 생성한다.
 */
export function buildEpisodeOklab3dCubeLut(
  doc: PlotrDocumentState,
  targetCut?: PlotrCutCard | null,
): string {
  const cut = targetCut ?? doc.cuts[0] ?? null;
  const moodId: PlotrLightingMoodId = cut
    ? inferCutLightingMood(cut, doc.helper.worldSettingNote, doc.helper.mood)
    : "sunset";
  const moodPreset = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
  const tintRgb = parseOklchToSrgbBytes(moodPreset.accentOklch);

  const tintLab = new Float64Array(3);
  linearToOklab(
    srgbByteToLinear(tintRgb.r),
    srgbByteToLinear(tintRgb.g),
    srgbByteToLinear(tintRgb.b),
    tintLab,
  );
  const tintA = tintLab[1] ?? 0;
  const tintB = tintLab[2] ?? 0;

  const tone = doc.artStyle.coloringTone;
  const contrastGain = tone === "cinematic" ? 1.12 : tone === "watercolor" ? 0.94 : 1.02;
  const chromaScale = tone === "monochrome" ? 0 : tone === "watercolor" ? 0.88 : 1.06;
  const moodStrength = tone === "monochrome" ? 0 : 0.16;

  const safeTitle = `${doc.title.trim() || "ToonStudio"}_${moodId}_${tone}`
    .replace(/["\r\n]+/gu, " ")
    .slice(0, 80);

  const lines: string[] = [
    `TITLE "${safeTitle}"`,
    `DOMAIN_MIN 0.0 0.0 0.0`,
    `DOMAIN_MAX 1.0 1.0 1.0`,
    `LUT_3D_SIZE ${CUBE_LUT_3D_SIZE}`,
  ];

  const lab = new Float64Array(3);
  const rgbOut = new Float64Array(3);
  const denom = CUBE_LUT_3D_SIZE - 1;

  // Adobe / Resolve 표준 .cube 순서: Red가 가장 빠르게 변하고 Blue가 가장 느리게 변함
  for (let bi = 0; bi < CUBE_LUT_3D_SIZE; bi += 1) {
    const bByte = (bi / denom) * 255;
    const lb = srgbByteToLinear(bByte);
    for (let gi = 0; gi < CUBE_LUT_3D_SIZE; gi += 1) {
      const gByte = (gi / denom) * 255;
      const lg = srgbByteToLinear(gByte);
      for (let ri = 0; ri < CUBE_LUT_3D_SIZE; ri += 1) {
        const rByte = (ri / denom) * 255;
        const lr = srgbByteToLinear(rByte);
        linearToOklab(lr, lg, lb, lab);

        const srcL = lab[0] ?? 0;
        // S-커브 명암 대비(블랙·화이트 끝점 고정: 0 -> 0, 1 -> 1)
        const centeredL = srcL - 0.5;
        const shapedL = Math.max(0, Math.min(1, 0.5 + centeredL * contrastGain));
        // 하이라이트·딥섀도 보호 가중치 4 * L * (1 - L)
        const midWeight = 4 * shapedL * (1 - shapedL);
        const nextA = (lab[1] ?? 0) * chromaScale + tintA * moodStrength * midWeight;
        const nextB = (lab[2] ?? 0) * chromaScale + tintB * moodStrength * midWeight;

        oklabToSrgbUnit(shapedL, nextA, nextB, rgbOut);
        lines.push(
          `${rgbOut[0]!.toFixed(6)} ${rgbOut[1]!.toFixed(6)} ${rgbOut[2]!.toFixed(6)}`,
        );
      }
    }
  }

  return lines.join("\n");
}
