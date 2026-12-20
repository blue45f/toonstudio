/**
 * 컷 리비전(직전 원본 vs 현재 편집본) 및 연속 컷(이전 컷 vs 현재 컷) 간
 * OKLab 지각 색차(DeltaE_OK) 히트맵 & 애니메이터 청·적색 어니언스킨(Onion-Skin) 합성 엔진.
 *
 * - 픽셀 루프 내부 힙 할당 0건(선할당 Float32Array · Uint8Array 사용)
 * - 부분 편집·채색·효과선 베이킹 전후에 실제로 바뀐 픽셀 비율과 최대 색차 영역을 정량 검증한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import { loadCutEditSource } from "./story-cut-canvas-edit-engine";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";
import { encodeLargeRgbaToPngDataUrl } from "./story-vertical-webtoon-strip-compositor";

export type RevisionVisualCompareMode = "deltae-heatmap" | "onion-skin";

export interface CutRevisionDiffReport {
  readonly mode: RevisionVisualCompareMode;
  readonly width: number;
  readonly height: number;
  readonly changedPixelPct: number;
  readonly meanDeltaE: number;
  readonly maxDeltaE: number;
  readonly compositePngDataUrl: string;
  readonly summaryKo: string;
}

function writeOklabFromSrgb(
  rByte: number,
  gByte: number,
  bByte: number,
  out: Float32Array,
): void {
  const r = srgbByteToLinear(rByte);
  const g = srgbByteToLinear(gByte);
  const b = srgbByteToLinear(bByte);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

function resampleBufferNearest(
  src: KernelRgbaBuffer,
  targetW: number,
  targetH: number,
): KernelRgbaBuffer {
  if (src.width === targetW && src.height === targetH) return src;
  const out = new Uint8Array(targetW * targetH * 4);
  for (let y = 0; y < targetH; y += 1) {
    const sy = Math.min(src.height - 1, Math.floor((y / Math.max(1, targetH)) * src.height));
    for (let x = 0; x < targetW; x += 1) {
      const sx = Math.min(src.width - 1, Math.floor((x / Math.max(1, targetW)) * src.width));
      const sp = (sy * src.width + sx) * 4;
      const dp = (y * targetW + x) * 4;
      out[dp] = src.pixels[sp] ?? 240;
      out[dp + 1] = src.pixels[sp + 1] ?? 240;
      out[dp + 2] = src.pixels[sp + 2] ?? 240;
      out[dp + 3] = src.pixels[sp + 3] ?? 255;
    }
  }
  return { width: targetW, height: targetH, pixels: out };
}

/**
 * 기준 버퍼(`beforeBuf`)와 현재 버퍼(`afterBuf`)의 픽셀별 OKLab 색차를 계산하고,
 * 지각 히트맵 또는 애니메이터 청·적색 어니언스킨 비교 PNG를 합성한다.
 */
export function compareRgbaRevisionBuffers(
  beforeRaw: KernelRgbaBuffer,
  afterBuf: KernelRgbaBuffer,
  mode: RevisionVisualCompareMode = "deltae-heatmap",
): CutRevisionDiffReport {
  const { width: w, height: h } = afterBuf;
  const beforeBuf = resampleBufferNearest(beforeRaw, w, h);
  const count = Math.max(1, w * h);
  const out = new Uint8Array(count * 4);

  const labA = new Float32Array(3);
  const labB = new Float32Array(3);
  let changedPixels = 0;
  let sumDe = 0;
  let maxDe = 0;

  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    const r0 = beforeBuf.pixels[p] ?? 240;
    const g0 = beforeBuf.pixels[p + 1] ?? 240;
    const b0 = beforeBuf.pixels[p + 2] ?? 240;
    const r1 = afterBuf.pixels[p] ?? 240;
    const g1 = afterBuf.pixels[p + 1] ?? 240;
    const b1 = afterBuf.pixels[p + 2] ?? 240;

    writeOklabFromSrgb(r0, g0, b0, labA);
    writeOklabFromSrgb(r1, g1, b1, labB);
    const de = Math.hypot(
      (labB[0] ?? 0) - (labA[0] ?? 0),
      (labB[1] ?? 0) - (labA[1] ?? 0),
      (labB[2] ?? 0) - (labA[2] ?? 0),
    );
    sumDe += de;
    if (de > maxDe) maxDe = de;
    if (de >= 0.035) changedPixels += 1;

    if (mode === "deltae-heatmap") {
      // 변경이 없는 배경은 차분한 단색 잉크 참조로 낮추고, 변화 영역은 청록->주황->선홍 마그마 램프로 강조
      const gray = Math.round(r1 * 0.2126 + g1 * 0.7152 + b1 * 0.0722);
      const baseGray = Math.round(238 - (255 - gray) * 0.45);
      if (de < 0.035) {
        out[p] = baseGray;
        out[p + 1] = baseGray;
        out[p + 2] = Math.min(255, baseGray + 6);
        out[p + 3] = 255;
      } else {
        const t = Math.min(1, (de - 0.035) / 0.36);
        const heatR = Math.round(52 + 203 * Math.min(1, t * 1.35));
        const heatG = Math.round(180 * (1 - Math.abs(t - 0.45) * 1.4));
        const heatB = Math.round(232 * (1 - t * 0.75));
        const alpha = Math.min(0.88, 0.38 + t * 0.5);
        out[p] = Math.round(baseGray * (1 - alpha) + Math.max(0, Math.min(255, heatR)) * alpha);
        out[p + 1] = Math.round(baseGray * (1 - alpha) + Math.max(0, Math.min(255, heatG)) * alpha);
        out[p + 2] = Math.round(baseGray * (1 - alpha) + Math.max(0, Math.min(255, heatB)) * alpha);
        out[p + 3] = 255;
      }
    } else {
      // 작화 원화실 표준 청연필(이전 프레임)·적연필(현재 프레임) 어니언스킨 투과 합성
      const dark0 = Math.max(0, Math.min(1, (242 - (r0 * 0.299 + g0 * 0.587 + b0 * 0.114)) / 210));
      const dark1 = Math.max(0, Math.min(1, (242 - (r1 * 0.299 + g1 * 0.587 + b1 * 0.114)) / 210));
      // 따뜻한 작화지(251, 249, 244) 위에 이전 선은 코발트 블루 감산, 현재 선은 주홍 감산
      const paperR = 251 - dark0 * 168 - dark1 * 18;
      const paperG = 249 - dark0 * 96 - dark1 * 162;
      const paperB = 244 - dark0 * 14 - dark1 * 176;
      out[p] = Math.max(12, Math.min(255, Math.round(paperR)));
      out[p + 1] = Math.max(12, Math.min(255, Math.round(paperG)));
      out[p + 2] = Math.max(12, Math.min(255, Math.round(paperB)));
      out[p + 3] = 255;
    }
  }

  const changedPixelPct = Number(((changedPixels / count) * 100).toFixed(1));
  const meanDeltaE = Number((sumDe / count).toFixed(4));
  const maxDeltaE = Number(maxDe.toFixed(4));
  const compositePngDataUrl = encodeLargeRgbaToPngDataUrl(w, h, out);

  const summaryKo =
    mode === "deltae-heatmap"
      ? `변경 픽셀 ${changedPixelPct}% · 평균 ΔE_OK ${meanDeltaE} · 최대 ${maxDeltaE}`
      : `청연필(기준) ↔ 적연필(현재) 어니언스킨 투과 · 형태 차이 ${changedPixelPct}%`;

  return {
    mode,
    width: w,
    height: h,
    changedPixelPct,
    meanDeltaE,
    maxDeltaE,
    compositePngDataUrl,
    summaryKo,
  };
}

/**
 * 선택 컷의 직전 보관본(`sourceImages[last]`) 또는 바로 앞 번호 컷(`previousCut`)과 현재 컷을 비교한다.
 */
export function inspectCutRevisionOrOnionSkin(
  doc: PlotrDocumentState,
  cut: PlotrCutCard,
  options: {
    readonly reference: "previous-revision" | "previous-cut";
    readonly mode: RevisionVisualCompareMode;
  },
): CutRevisionDiffReport {
  const currentBuf = loadCutEditSource(doc, cut, false);
  let refBuf: KernelRgbaBuffer | null = null;

  if (options.reference === "previous-revision") {
    const prevImg = cut.sourceImages?.[cut.sourceImages.length - 1];
    if (prevImg?.dataUrl) {
      refBuf = decodePngDataUrlToRgba(prevImg.dataUrl);
    }
  } else {
    const idx = doc.cuts.findIndex((c) => c.id === cut.id);
    const prevCut = idx > 0 ? doc.cuts[idx - 1] : null;
    if (prevCut) {
      refBuf = loadCutEditSource(doc, prevCut, false);
    }
  }

  if (!refBuf) {
    // 직전 보관본이 아직 없으면 선화 전용 기준 버퍼와 현재 채색/구도 버퍼를 비교
    refBuf = loadCutEditSource(doc, cut, true);
  }

  return compareRgbaRevisionBuffers(refBuf, currentBuf, options.mode);
}
