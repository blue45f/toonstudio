/**
 * 윤곽 보존 대칭 최근접 이웃(Symmetric Nearest Neighbor, SNN) 평탄화 +
 * 3단 웹툰 셀 셰이딩(1단 한색 암부 · 중간 본색 · 난색 스페큘러 하이라이트) 양자화 온디바이스 RGBA 베이커.
 *
 * - 선할당 `Float32Array` 버퍼 위에서 중심 화소를 기준으로 반대칭 이웃 쌍 `(-dx,-dy)` vs `(+dx,+dy)` 중
 *   색차가 작은 화소만 평균해 경계 번짐(Halo) 없이 면 내부만 매끄럽게 정돈한 뒤,
 *   먹선(`L <= 0.22`)은 100% 보존하고 채색 면만 깔끔한 3단 셀 애니메이션 명암으로 양자화한다.
 */
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { loadCutEditSource, type RawRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";

export interface AnimeCelShadeOptions {
  readonly inkLuminanceThreshold?: number;
  readonly shadowBandThreshold?: number;
  readonly highlightBandThreshold?: number;
}

export interface AnimeCelShadeReport {
  readonly buffer: KernelRgbaBuffer;
  readonly preservedInkPixels: number;
  readonly shadowBandPixels: number;
  readonly midtoneBandPixels: number;
  readonly highlightBandPixels: number;
}

const SNN_PAIRS: readonly [number, number][] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
];

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function quantizeSymmetricNearestCelShadeRgba(
  source: KernelRgbaBuffer,
  options?: AnimeCelShadeOptions,
): AnimeCelShadeReport {
  const { width: w, height: h, pixels } = source;
  const totalPx = w * h;
  const inkThresh = options?.inkLuminanceThreshold ?? 0.22;
  const shadowThresh = options?.shadowBandThreshold ?? 0.44;
  const highThresh = options?.highlightBandThreshold ?? 0.78;

  // 1단계: 선할당 Float32Array SNN 윤곽 보존 평탄화 버퍼 [r, g, b, luma]
  const snnBuf = new Float32Array(totalPx * 4);

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      const cr = pixels[p] ?? 0;
      const cg = pixels[p + 1] ?? 0;
      const cb = pixels[p + 2] ?? 0;

      let sumR = cr;
      let sumG = cg;
      let sumB = cb;
      let weight = 1;

      for (let k = 0; k < SNN_PAIRS.length; k += 1) {
        const pair = SNN_PAIRS[k]!;
        const x1 = Math.max(0, Math.min(w - 1, x + pair[0]));
        const y1 = Math.max(0, Math.min(h - 1, y + pair[1]));
        const x2 = Math.max(0, Math.min(w - 1, x - pair[0]));
        const y2 = Math.max(0, Math.min(h - 1, y - pair[1]));

        const p1 = (y1 * w + x1) * 4;
        const p2 = (y2 * w + x2) * 4;

        const r1 = pixels[p1] ?? 0;
        const g1 = pixels[p1 + 1] ?? 0;
        const b1 = pixels[p1 + 2] ?? 0;
        const r2 = pixels[p2] ?? 0;
        const g2 = pixels[p2 + 1] ?? 0;
        const b2 = pixels[p2 + 2] ?? 0;

        const d1 =
          (r1 - cr) * (r1 - cr) + (g1 - cg) * (g1 - cg) + (b1 - cb) * (b1 - cb);
        const d2 =
          (r2 - cr) * (r2 - cr) + (g2 - cg) * (g2 - cg) + (b2 - cb) * (b2 - cb);

        if (d1 <= d2) {
          sumR += r1 * 2;
          sumG += g1 * 2;
          sumB += b1 * 2;
        } else {
          sumR += r2 * 2;
          sumG += g2 * 2;
          sumB += b2 * 2;
        }
        weight += 2;
      }

      const mr = sumR / weight;
      const mg = sumG / weight;
      const mb = sumB / weight;
      const luma = (0.2126 * mr + 0.7152 * mg + 0.0722 * mb) / 255;

      snnBuf[p] = mr;
      snnBuf[p + 1] = mg;
      snnBuf[p + 2] = mb;
      snnBuf[p + 3] = luma;
    }
  }

  // 2단계: 먹선 보호 + 3단 셀 명암 양자화 (한색 1단 그림자 / 중간톤 / 난색 하이라이트)
  const out = new Uint8Array(pixels.length);
  let preservedInkPixels = 0;
  let shadowBandPixels = 0;
  let midtoneBandPixels = 0;
  let highlightBandPixels = 0;

  for (let i = 0; i < totalPx; i += 1) {
    const p = i * 4;
    const origR = pixels[p] ?? 0;
    const origG = pixels[p + 1] ?? 0;
    const origB = pixels[p + 2] ?? 0;
    const origA = pixels[p + 3] ?? 255;
    const origLuma = (0.2126 * origR + 0.7152 * origG + 0.0722 * origB) / 255;

    if (origLuma <= inkThresh) {
      out[p] = origR;
      out[p + 1] = origG;
      out[p + 2] = origB;
      out[p + 3] = origA;
      preservedInkPixels += 1;
      continue;
    }

    const r = snnBuf[p] ?? origR;
    const g = snnBuf[p + 1] ?? origG;
    const b = snnBuf[p + 2] ?? origB;
    const luma = snnBuf[p + 3] ?? origLuma;

    // 색조 정규화 기준색 추출 후 3단 명도 스텝에 매핑
    const invL = 1 / Math.max(0.18, luma);
    const baseR = r * invL;
    const baseG = g * invL;
    const baseB = b * invL;

    if (luma < shadowThresh) {
      // 1단 셀 그림자: 명도 고정 + 청보라 한색 셰도우 시프트
      const qL = 0.34;
      out[p] = clampByte(baseR * qL * 0.88);
      out[p + 1] = clampByte(baseG * qL * 0.91);
      out[p + 2] = clampByte(baseB * qL * 1.08 + 10);
      shadowBandPixels += 1;
    } else if (luma >= highThresh) {
      // 스페큘러 하이라이트 단: 밝고 따뜻한 셀 림 하이라이트
      const qL = 0.9;
      out[p] = clampByte(baseR * qL * 1.04 + 14);
      out[p + 1] = clampByte(baseG * qL * 1.02 + 10);
      out[p + 2] = clampByte(baseB * qL * 0.97 + 6);
      highlightBandPixels += 1;
    } else {
      // 중간 본색(Base Flat Cel Tone): 얼룩 없는 균일 셀 채색면
      const qL = 0.62;
      out[p] = clampByte(baseR * qL);
      out[p + 1] = clampByte(baseG * qL);
      out[p + 2] = clampByte(baseB * qL);
      midtoneBandPixels += 1;
    }
    out[p + 3] = origA;
  }

  return {
    buffer: { width: w, height: h, pixels: out },
    preservedInkPixels,
    shadowBandPixels,
    midtoneBandPixels,
    highlightBandPixels,
  };
}

export function bakeCutAnimeCelShadeOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  sourceOverride?: RawRgbaBuffer,
  options?: AnimeCelShadeOptions,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const source = sourceOverride ?? loadCutEditSource(doc, target, false);
  const report = quantizeSymmetricNearestCelShadeRgba(source, options);

  const dataUrl = encodeRgbaPixelsToPngDataUrl(
    report.buffer.width,
    report.buffer.height,
    report.buffer.pixels,
  );

  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: report.buffer.width,
    height: report.buffer.height,
    model: "local-snn-anime-cel-shade",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[SNN 윤곽보존 3단 셀 셰이딩] ${target.sceneTitle}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "snn-anime-cel-shade",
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
