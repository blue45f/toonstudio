/**
 * Viénot-Brettel-Mollon LMS 이색시(적색맹 Protanopia · 녹색맹 Deuteranopia · 청황색맹 Tritanopia · 흑백 명도) 시뮬레이션 및
 * 색각 이상 독자(~8% 남성 독자층)를 위한 Okabe-Ito 등지각 축 기반 인물·배경 유니버설 안전 팔레트 보정 엔진.
 */
import { updateCharacterBibleOnAsset } from "./story-beat-character-sheet-model";
import type { RgbByte } from "./story-cut-pixel-kernels";
import { parseOklchToSrgbBytes } from "./story-local-conti-rasterizer";
import { parseOklchTokenComponents } from "./story-oklch-palette-harmony";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";
import {
  linearToSrgbByte,
  srgbByteToLinear,
} from "./story-spectral-and-spline-kernels";
import type {
  PlotrConsistencyAsset,
  PlotrDocumentState,
} from "./story-beat-types";

export type ColorVisionMode =
  | "normal"
  | "protanopia"
  | "deuteranopia"
  | "tritanopia"
  | "achromatopsia";

export interface CvdCollisionPair {
  readonly assetAId: string;
  readonly assetAName: string;
  readonly assetBId: string;
  readonly assetBName: string;
  readonly failingMode: Exclude<ColorVisionMode, "normal">;
  readonly deltaEOklab: number;
}

export interface CastCvdAccessibilityReport {
  readonly minNormalDeltaE: number;
  readonly minProtanDeltaE: number;
  readonly minDeutanDeltaE: number;
  readonly minTritanDeltaE: number;
  readonly worstOverallDeltaE: number;
  readonly collisions: readonly CvdCollisionPair[];
  readonly isUniversalSafe: boolean;
  readonly summaryKo: string;
}

/** 최소 색각 이상 지각 구분 임계치 (OKLab 유클리드 거리). */
export const MIN_CVD_SAFE_DELTA_E = 0.095;

// Okabe-Ito 색각 이상 유니버설 안전 색상환 앵커 (파랑·황금·청록·남보라·주황·밝은 하늘)
const UNIVERSAL_SAFE_HUES_DEG = new Float64Array([252, 76, 206, 42, 286, 92, 232, 58]);
const UNIVERSAL_SAFE_LIGHTNESS = new Float64Array([0.36, 0.74, 0.52, 0.64, 0.42, 0.78, 0.48, 0.69]);

/**
 * 선형 sRGB 공간에서 Hunt-Pointer-Estevez LMS 원추세포 평면 사영으로 색각 이상 지각 RGB 바이트를 무할당 계산한다.
 */
export function simulateRgbColorVisionMode(
  rgb: RgbByte,
  mode: ColorVisionMode,
  outRgb3: Uint8Array,
): void {
  if (mode === "normal") {
    outRgb3[0] = rgb.r;
    outRgb3[1] = rgb.g;
    outRgb3[2] = rgb.b;
    return;
  }

  const lr = srgbByteToLinear(rgb.r);
  const lg = srgbByteToLinear(rgb.g);
  const lb = srgbByteToLinear(rgb.b);

  if (mode === "achromatopsia") {
    const y = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    const gray = linearToSrgbByte(y);
    outRgb3[0] = gray;
    outRgb3[1] = gray;
    outRgb3[2] = gray;
    return;
  }

  // sRGB -> LMS (Viénot 1999 정준 변환)
  let lCone = 17.8824 * lr + 43.5161 * lg + 4.11935 * lb;
  let mCone = 3.45565 * lr + 27.1554 * lg + 3.86714 * lb;
  let sCone = 0.0299566 * lr + 0.184309 * lg + 1.46709 * lb;

  if (mode === "protanopia") {
    // L 원추세포 결손 -> M, S 평면 투영
    lCone = 2.02344 * mCone - 2.52581 * sCone;
  } else if (mode === "deuteranopia") {
    // M 원추세포 결손 -> L, S 평면 투영
    mCone = 0.494207 * lCone + 1.24827 * sCone;
  } else if (mode === "tritanopia") {
    // S 원추세포 결손 -> L, M 평면 투영
    sCone = -0.0122449 * lCone + 0.0720343 * mCone;
  }

  // LMS -> 선형 sRGB 역변환
  const sr = 0.0809444479 * lCone - 0.130504409 * mCone + 0.116721066 * sCone;
  const sg = -0.0102485335 * lCone + 0.0540193266 * mCone - 0.113614708 * sCone;
  const sb = -0.000365296938 * lCone - 0.00412161469 * mCone + 0.693511405 * sCone;

  outRgb3[0] = linearToSrgbByte(sr);
  outRgb3[1] = linearToSrgbByte(sg);
  outRgb3[2] = linearToSrgbByte(sb);
}

/** 컷 전체 RGBA 버퍼를 지정된 색각 이상 시야로 시뮬레이션 프리뷰한다. */
export function simulateRgbaBufferCvdProof(
  source: KernelRgbaBuffer,
  mode: ColorVisionMode,
): KernelRgbaBuffer {
  if (mode === "normal") {
    return { width: source.width, height: source.height, pixels: new Uint8Array(source.pixels) };
  }
  const total = source.width * source.height;
  const out = new Uint8Array(source.pixels);
  const scratch = new Uint8Array(3);

  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if ((out[p + 3] ?? 255) < 16) continue;
    simulateRgbColorVisionMode(
      { r: out[p] ?? 0, g: out[p + 1] ?? 0, b: out[p + 2] ?? 0 },
      mode,
      scratch,
    );
    out[p] = scratch[0] ?? 0;
    out[p + 1] = scratch[1] ?? 0;
    out[p + 2] = scratch[2] ?? 0;
  }
  return { width: source.width, height: source.height, pixels: out };
}

function rgbBytesToOklabDeltaE(a: Uint8Array, b: Uint8Array): number {
  const toLab = (rgb: Uint8Array): readonly [number, number, number] => {
    const lr = srgbByteToLinear(rgb[0] ?? 0);
    const lg = srgbByteToLinear(rgb[1] ?? 0);
    const lb = srgbByteToLinear(rgb[2] ?? 0);
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const [l1, a1, b1] = toLab(a);
  const [l2, a2, b2] = toLab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

function primaryAssetOklch(asset: PlotrConsistencyAsset): string {
  if (asset.category === "character" && asset.characterBible) {
    return asset.characterBible.palette.outfitOklch;
  }
  return asset.swatchOklch;
}

/**
 * 등록된 인물·배경 소재의 대표 색상이 일반 시야뿐 아니라 적색맹·녹색맹·청황색맹에서도
 * 서로 혼동되지 않는지(`ΔE_OK >= 0.095`) 전수 감사한다.
 */
export function auditCastCvdAccessibility(
  assets: readonly PlotrConsistencyAsset[],
): CastCvdAccessibilityReport {
  const targets = assets.filter(
    (a) => (a.category === "character" || a.category === "location") && a.name.trim().length > 0,
  );
  if (targets.length < 2) {
    return {
      minNormalDeltaE: 1,
      minProtanDeltaE: 1,
      minDeutanDeltaE: 1,
      minTritanDeltaE: 1,
      worstOverallDeltaE: 1,
      collisions: [],
      isUniversalSafe: true,
      summaryKo: "비교할 인물·배경 소재가 2개 이상 모이면 색각 이상 구분 안전도를 검증해요.",
    };
  }

  const rgbs = targets.map((t) => parseOklchToSrgbBytes(primaryAssetOklch(t)));
  const bufA = new Uint8Array(3);
  const bufB = new Uint8Array(3);

  let minNorm = 1;
  let minProtan = 1;
  let minDeutan = 1;
  let minTritan = 1;
  const collisions: CvdCollisionPair[] = [];

  for (let i = 0; i < targets.length; i += 1) {
    for (let j = i + 1; j < targets.length; j += 1) {
      const a = targets[i]!;
      const b = targets[j]!;
      if (a.category === "location" && b.category === "location") continue;

      simulateRgbColorVisionMode(rgbs[i]!, "normal", bufA);
      simulateRgbColorVisionMode(rgbs[j]!, "normal", bufB);
      const dNorm = rgbBytesToOklabDeltaE(bufA, bufB);
      if (dNorm < minNorm) minNorm = dNorm;

      simulateRgbColorVisionMode(rgbs[i]!, "protanopia", bufA);
      simulateRgbColorVisionMode(rgbs[j]!, "protanopia", bufB);
      const dProtan = rgbBytesToOklabDeltaE(bufA, bufB);
      if (dProtan < minProtan) minProtan = dProtan;

      simulateRgbColorVisionMode(rgbs[i]!, "deuteranopia", bufA);
      simulateRgbColorVisionMode(rgbs[j]!, "deuteranopia", bufB);
      const dDeutan = rgbBytesToOklabDeltaE(bufA, bufB);
      if (dDeutan < minDeutan) minDeutan = dDeutan;

      simulateRgbColorVisionMode(rgbs[i]!, "tritanopia", bufA);
      simulateRgbColorVisionMode(rgbs[j]!, "tritanopia", bufB);
      const dTritan = rgbBytesToOklabDeltaE(bufA, bufB);
      if (dTritan < minTritan) minTritan = dTritan;

      const modes: ReadonlyArray<readonly [Exclude<ColorVisionMode, "normal">, number]> = [
        ["protanopia", dProtan],
        ["deuteranopia", dDeutan],
        ["tritanopia", dTritan],
      ];
      let worstMode: Exclude<ColorVisionMode, "normal"> = "deuteranopia";
      let worstVal = 9;
      for (const [m, val] of modes) {
        if (val < worstVal) {
          worstVal = val;
          worstMode = m;
        }
      }

      if (worstVal < MIN_CVD_SAFE_DELTA_E) {
        collisions.push({
          assetAId: a.id,
          assetAName: a.name,
          assetBId: b.id,
          assetBName: b.name,
          failingMode: worstMode,
          deltaEOklab: Number(worstVal.toFixed(3)),
        });
      }
    }
  }

  const worstOverall = Number(Math.min(minNorm, minProtan, minDeutan, minTritan).toFixed(3));
  const isUniversalSafe = collisions.length === 0;
  const summaryKo = isUniversalSafe
    ? `적색맹·녹색맹·청황색맹 전 시야 구분 통과 (최소 ΔE_OK ${worstOverall.toFixed(2)})`
    : `색각 이상 혼동 위험 ${collisions.length}쌍 감지 (최소 ΔE_OK ${worstOverall.toFixed(2)})`;

  return {
    minNormalDeltaE: Number(minNorm.toFixed(3)),
    minProtanDeltaE: Number(minProtan.toFixed(3)),
    minDeutanDeltaE: Number(minDeutan.toFixed(3)),
    minTritanDeltaE: Number(minTritan.toFixed(3)),
    worstOverallDeltaE: worstOverall,
    collisions,
    isUniversalSafe,
    summaryKo,
  };
}

/**
 * 적록·청황 색각 이상에서 겹치는 인물·배경 대표 색상을 명도 계단(`L`) 분리 + Okabe-Ito 안전 색상 축(`Blue-Gold-Teal`)으로 재배치한다.
 */
export function harmonizeCastPaletteForColorBlindness(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: CastCvdAccessibilityReport;
  readonly afterReport: CastCvdAccessibilityReport;
  readonly adjustedCount: number;
} {
  const beforeReport = auditCastCvdAccessibility(doc.assets);
  if (beforeReport.isUniversalSafe) {
    return { nextDocument: doc, beforeReport, afterReport: beforeReport, adjustedCount: 0 };
  }

  let nextAssets = [...doc.assets];
  let slotCursor = 0;
  let adjustedCount = 0;

  for (const asset of doc.assets) {
    if (asset.category !== "character" && asset.category !== "location") continue;
    const slot = slotCursor % UNIVERSAL_SAFE_HUES_DEG.length;
    slotCursor += 1;

    const safeH = UNIVERSAL_SAFE_HUES_DEG[slot] ?? 250;
    const safeL = UNIVERSAL_SAFE_LIGHTNESS[slot] ?? 0.52;
    const curr = parseOklchTokenComponents(primaryAssetOklch(asset));
    const safeC = asset.category === "location" ? 0.08 : Math.max(0.13, Math.min(0.19, curr.C || 0.15));
    const nextSwatch = `oklch(${safeL.toFixed(2)} ${safeC.toFixed(2)} ${Math.round(safeH)})`;

    if (asset.category === "character") {
      const prevPalette = asset.characterBible?.palette;
      const hairL = safeL > 0.56 ? 0.27 : 0.72;
      const nextHair = `oklch(${hairL.toFixed(2)} 0.06 ${Math.round((safeH + 180) % 360)})`;
      const nextEye = prevPalette?.eyeOklch ?? `oklch(0.66 0.16 ${Math.round((safeH + 125) % 360)})`;
      nextAssets = [
        ...updateCharacterBibleOnAsset(nextAssets, asset.id, {
          palette: {
            hairOklch: nextHair,
            eyeOklch: nextEye,
            outfitOklch: nextSwatch,
            presetLabelKo: `${asset.name} 유니버설 색각 안전 팔레트`,
          },
        }),
      ].map((item) => (item.id === asset.id ? { ...item, swatchOklch: nextSwatch } : item));
      adjustedCount += 1;
    } else {
      nextAssets = nextAssets.map((item) =>
        item.id === asset.id ? { ...item, swatchOklch: nextSwatch } : item,
      );
      adjustedCount += 1;
    }
  }

  const nextDocument: PlotrDocumentState = { ...doc, assets: nextAssets };
  const afterReport = auditCastCvdAccessibility(nextDocument.assets);
  return {
    nextDocument,
    beforeReport,
    afterReport,
    adjustedCount,
  };
}
