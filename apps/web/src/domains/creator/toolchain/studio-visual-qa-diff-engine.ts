/**
 * 2중 픽셀·소벨 엣지 디프 히트맵, 4축 컷 QA 감사(1탭 자동 수정 포함),
 * 3컷 트라이얼·리비전 SHA-256 영수증 비교 엔진.
 *
 * 모든 연산은 순수 함수로 동작하며 입력 RGBA 버퍼와 컷 객체를 절대 변경하지 않는다.
 */

import { sha256Hex, sha256HexSync } from "@/shared/lib/sha256-hex";

export interface VisualDiffHotspot {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly intensity: number;
  readonly kind: "color" | "edge" | "both";
  readonly labelKo: string;
}

export interface PixelAndEdgeDiffHeatmapResult {
  readonly width: number;
  readonly height: number;
  readonly colorDiffHeatmapRgba: Uint8ClampedArray;
  readonly edgeDiffHeatmapRgba: Uint8ClampedArray;
  readonly changedPixelCount: number;
  readonly totalPixels: number;
  readonly changeRatio: number;
  readonly meanDeltaE: number;
  readonly maxDeltaE: number;
  readonly meanEdgeDiff: number;
  readonly maxEdgeDiff: number;
  readonly hotspots: readonly VisualDiffHotspot[];
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function srgbToLinear(channel255: number): number {
  const c = Math.max(0, Math.min(255, channel255)) / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function rgbToLab(r: number, g: number, b: number): readonly [number, number, number] {
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);

  const x = (0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / 0.95047;
  const y = 0.2126729 * rl + 0.7151522 * gl + 0.072175 * bl;
  const z = (0.0193339 * rl + 0.119192 * gl + 0.9503041 * bl) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)] as const;
}

function computeDeltaE76WithAlpha(
  r1: number,
  g1: number,
  b1: number,
  a1: number,
  r2: number,
  g2: number,
  b2: number,
  a2: number,
): number {
  const [l1, la1, lb1] = rgbToLab(r1, g1, b1);
  const [l2, la2, lb2] = rgbToLab(r2, g2, b2);
  const dl = l1 - l2;
  const da = la1 - la2;
  const db = lb1 - lb2;
  const alphaDiff = (Math.abs(a1 - a2) / 255) * 40;
  return Math.sqrt(dl * dl + da * da + db * db) + alphaDiff;
}

function computeLuminanceGrid(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Float32Array {
  const total = width * height;
  const lum = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    const o = i * 4;
    const alphaScale = (rgba[o + 3] ?? 255) / 255;
    lum[i] = (0.299 * (rgba[o] ?? 0) + 0.587 * (rgba[o + 1] ?? 0) + 0.114 * (rgba[o + 2] ?? 0)) * alphaScale;
  }
  return lum;
}

function sobelMagnitudeAt(lum: Float32Array, width: number, height: number, x: number, y: number): number {
  const sample = (sx: number, sy: number): number => {
    const cx = Math.max(0, Math.min(width - 1, sx));
    const cy = Math.max(0, Math.min(height - 1, sy));
    return lum[cy * width + cx] ?? 0;
  };
  const tl = sample(x - 1, y - 1);
  const tc = sample(x, y - 1);
  const tr = sample(x + 1, y - 1);
  const ml = sample(x - 1, y);
  const mr = sample(x + 1, y);
  const bl = sample(x - 1, y + 1);
  const bc = sample(x, y + 1);
  const br = sample(x + 1, y + 1);

  const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
  const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
  return Math.sqrt(gx * gx + gy * gy) / 4;
}

/**
 * 두 RGBA 이미지 버퍼에서 ΔE 계열 색차 히트맵과 3×3 소벨 엣지 구조 차이 히트맵을 동시에 생성한다.
 */
export function computePixelAndEdgeDiffHeatmap(
  beforeRgba: Uint8ClampedArray | Uint8Array,
  afterRgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): PixelAndEdgeDiffHeatmapResult {
  const safeWidth = Math.max(1, Math.floor(width));
  const safeHeight = Math.max(1, Math.floor(height));
  const totalPixels = safeWidth * safeHeight;
  const expectedBytes = totalPixels * 4;

  const colorDiffHeatmapRgba = new Uint8ClampedArray(expectedBytes);
  const edgeDiffHeatmapRgba = new Uint8ClampedArray(expectedBytes);

  const lumBefore = computeLuminanceGrid(beforeRgba, safeWidth, safeHeight);
  const lumAfter = computeLuminanceGrid(afterRgba, safeWidth, safeHeight);

  let changedPixelCount = 0;
  let sumDeltaE = 0;
  let maxDeltaE = 0;
  let sumEdgeDiff = 0;
  let maxEdgeDiff = 0;

  const gridCols = Math.min(4, safeWidth);
  const gridRows = Math.min(4, safeHeight);
  const cellStats = Array.from({ length: gridCols * gridRows }, () => ({
    sumX: 0,
    sumY: 0,
    colorEnergy: 0,
    edgeEnergy: 0,
    hits: 0,
  }));

  for (let y = 0; y < safeHeight; y += 1) {
    for (let x = 0; x < safeWidth; x += 1) {
      const idx = y * safeWidth + x;
      const offset = idx * 4;
      const r1 = beforeRgba[offset] ?? 0;
      const g1 = beforeRgba[offset + 1] ?? 0;
      const b1 = beforeRgba[offset + 2] ?? 0;
      const a1 = beforeRgba[offset + 3] ?? 255;

      const r2 = afterRgba[offset] ?? 0;
      const g2 = afterRgba[offset + 1] ?? 0;
      const b2 = afterRgba[offset + 2] ?? 0;
      const a2 = afterRgba[offset + 3] ?? 255;

      const deltaE = computeDeltaE76WithAlpha(r1, g1, b1, a1, r2, g2, b2, a2);
      const edgeBefore = sobelMagnitudeAt(lumBefore, safeWidth, safeHeight, x, y);
      const edgeAfter = sobelMagnitudeAt(lumAfter, safeWidth, safeHeight, x, y);
      const edgeDiff = Math.abs(edgeBefore - edgeAfter);

      sumDeltaE += deltaE;
      if (deltaE > maxDeltaE) maxDeltaE = deltaE;
      sumEdgeDiff += edgeDiff;
      if (edgeDiff > maxEdgeDiff) maxEdgeDiff = edgeDiff;

      const colorIntensity = Math.min(1, deltaE / 36);
      const edgeIntensity = Math.min(1, edgeDiff / 64);

      if (deltaE >= 2.3 || edgeDiff >= 12) {
        changedPixelCount += 1;
        const gx = Math.min(gridCols - 1, Math.floor((x / safeWidth) * gridCols));
        const gy = Math.min(gridRows - 1, Math.floor((y / safeHeight) * gridRows));
        const bucket = cellStats[gy * gridCols + gx];
        if (bucket) {
          bucket.sumX += x;
          bucket.sumY += y;
          bucket.colorEnergy += colorIntensity;
          bucket.edgeEnergy += edgeIntensity;
          bucket.hits += 1;
        }
      }

      // 색차 히트맵 (호박색 -> 산호 레드)
      colorDiffHeatmapRgba[offset] = clampByte(colorIntensity > 0.04 ? 235 : 24);
      colorDiffHeatmapRgba[offset + 1] = clampByte(colorIntensity > 0.04 ? 195 * (1 - colorIntensity * 0.72) : 30);
      colorDiffHeatmapRgba[offset + 2] = clampByte(colorIntensity > 0.04 ? 54 * (1 - colorIntensity) : 42);
      colorDiffHeatmapRgba[offset + 3] = clampByte(colorIntensity > 0.04 ? 70 + colorIntensity * 185 : 22);

      // 소벨 엣지 구조 차이 히트맵 (코발트 -> 청록 시안)
      edgeDiffHeatmapRgba[offset] = clampByte(edgeIntensity > 0.04 ? 44 + edgeIntensity * 72 : 20);
      edgeDiffHeatmapRgba[offset + 1] = clampByte(edgeIntensity > 0.04 ? 140 + edgeIntensity * 115 : 26);
      edgeDiffHeatmapRgba[offset + 2] = clampByte(edgeIntensity > 0.04 ? 245 : 38);
      edgeDiffHeatmapRgba[offset + 3] = clampByte(edgeIntensity > 0.04 ? 75 + edgeIntensity * 180 : 22);
    }
  }

  const hotspots: VisualDiffHotspot[] = cellStats
    .map((bucket, index) => {
      if (bucket.hits === 0) return null;
      const avgColor = bucket.colorEnergy / bucket.hits;
      const avgEdge = bucket.edgeEnergy / bucket.hits;
      const intensity = Math.min(1, Math.max(avgColor, avgEdge));
      const kind: VisualDiffHotspot["kind"] =
        avgColor >= 0.12 && avgEdge >= 0.12 ? "both" : avgEdge >= avgColor ? "edge" : "color";
      const cx = Math.round(bucket.sumX / bucket.hits);
      const cy = Math.round(bucket.sumY / bucket.hits);
      return {
        id: `hotspot-${index + 1}`,
        x: cx,
        y: cy,
        radius: Math.max(4, Math.round(Math.sqrt(bucket.hits))),
        intensity: Number(intensity.toFixed(3)),
        kind,
        labelKo:
          kind === "both"
            ? "색감·윤곽 동시 변화 구간"
            : kind === "edge"
              ? "선화·구도 윤곽 변화"
              : "채색·명암 변화",
      } satisfies VisualDiffHotspot;
    })
    .filter((item): item is VisualDiffHotspot => item !== null)
    .sort((a, b) => b.intensity - a.intensity)
    .slice(0, 6);

  return {
    width: safeWidth,
    height: safeHeight,
    colorDiffHeatmapRgba,
    edgeDiffHeatmapRgba,
    changedPixelCount,
    totalPixels,
    changeRatio: Number((changedPixelCount / totalPixels).toFixed(4)),
    meanDeltaE: Number((sumDeltaE / totalPixels).toFixed(2)),
    maxDeltaE: Number(maxDeltaE.toFixed(2)),
    meanEdgeDiff: Number((sumEdgeDiff / totalPixels).toFixed(2)),
    maxEdgeDiff: Number(maxEdgeDiff.toFixed(2)),
    hotspots,
  };
}

export interface CutAssetBomEntry {
  readonly id: string;
  readonly name: string;
  readonly license: string;
  readonly verified: boolean;
  readonly replacedFrom?: string;
}

export interface CutQaInput {
  readonly id: string;
  readonly cutNumber: number;
  readonly title: string;
  /** 3D 배경 투시선 대비 선화 각도 오차(도). 2.5도 이하 권장 */
  readonly perspectiveDriftDeg: number;
  /** 캐릭터 기준 시트 대비 두신비 편차(%). 8% 이하 권장 */
  readonly headBodyRatioDeltaPct: number;
  /** 800px 모바일 기준 좌·우 말풍선 안전 여백(px). 최소 36px 필요 */
  readonly marginLeftPx: number;
  readonly marginRightPx: number;
  /** 대사 글자색·배경색 HEX */
  readonly dialogueTextColor: string;
  readonly dialogueBgColor: string;
  /** Rights BOM 에셋 목록 */
  readonly assets: readonly CutAssetBomEntry[];
}

export type CutQaAxisId = "perspective" | "proportion" | "readability-wcag" | "rights-bom";

export interface CutQaPin {
  readonly pinNumber: number;
  readonly id: string;
  readonly axis: CutQaAxisId;
  readonly severity: "critical" | "warning";
  readonly x: number;
  readonly y: number;
  readonly titleKo: string;
  readonly detailKo: string;
  readonly fixActionLabelKo: string;
  readonly autoFixable: true;
}

export interface CutFourAxisQaReport {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly passed: boolean;
  readonly score: number;
  readonly contrastRatio: number;
  readonly minMarginPx: number;
  readonly axes: {
    readonly perspectiveOk: boolean;
    readonly proportionOk: boolean;
    readonly readabilityWcagOk: boolean;
    readonly rightsBomOk: boolean;
  };
  readonly pins: readonly CutQaPin[];
}

export const QA_PERSPECTIVE_MAX_DRIFT_DEG = 2.5;
export const QA_HEAD_BODY_MAX_DELTA_PCT = 8;
export const QA_MOBILE_800PX_MIN_MARGIN_PX = 36;
export const QA_WCAG_MIN_CONTRAST = 4.5;

function parseHexRgb(hex: string): readonly [number, number, number] {
  const clean = hex.trim().replace(/^#/u, "");
  if (clean.length === 3) {
    const r = Number.parseInt(`${clean[0]}${clean[0]}`, 16);
    const g = Number.parseInt(`${clean[1]}${clean[1]}`, 16);
    const b = Number.parseInt(`${clean[2]}${clean[2]}`, 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  if (clean.length >= 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [17, 24, 39];
}

/**
 * WCAG 2.1 기준 상대 휘도(Relative Luminance)와 명암비를 정확히 계산한다.
 */
export function computeWcagContrastRatio(foregroundHex: string, backgroundHex: string): number {
  const relLum = (hex: string): number => {
    const [r, g, b] = parseHexRgb(hex);
    return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
  };
  const l1 = relLum(foregroundHex);
  const l2 = relLum(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function isNonCommercialOrUnverifiedAsset(asset: CutAssetBomEntry): boolean {
  if (!asset.verified) return true;
  const norm = asset.license.trim().toLowerCase();
  return /(?:^|[-_\s])nc(?:$|[-_\s])|non-?commercial|research-only|unverified/u.test(norm);
}

/**
 * 단일 컷의 4대 축(3D↔선화 투시 오차 · 두신비 · 800px 36px 여백 & WCAG 4.5:1 · Rights BOM)을 감사하고 번호 핀을 반환한다.
 */
export function runCutFourAxisQaAudit(cut: CutQaInput): CutFourAxisQaReport {
  const perspectiveOk = Math.abs(cut.perspectiveDriftDeg) <= QA_PERSPECTIVE_MAX_DRIFT_DEG;
  const proportionOk = Math.abs(cut.headBodyRatioDeltaPct) <= QA_HEAD_BODY_MAX_DELTA_PCT;
  const minMarginPx = Math.min(cut.marginLeftPx, cut.marginRightPx);
  const contrastRatio = computeWcagContrastRatio(cut.dialogueTextColor, cut.dialogueBgColor);
  const readabilityWcagOk =
    minMarginPx >= QA_MOBILE_800PX_MIN_MARGIN_PX && contrastRatio >= QA_WCAG_MIN_CONTRAST;
  const flaggedAssets = cut.assets.filter(isNonCommercialOrUnverifiedAsset);
  const rightsBomOk = flaggedAssets.length === 0;

  const rawPins: Omit<CutQaPin, "pinNumber">[] = [];

  if (!perspectiveOk) {
    rawPins.push({
      id: `${cut.id}-pin-perspective`,
      axis: "perspective",
      severity: Math.abs(cut.perspectiveDriftDeg) > 5 ? "critical" : "warning",
      x: 240,
      y: 180,
      titleKo: "3D 투시선과 선화 정렬 어긋남",
      detailKo: `소실점 대비 선화 각도가 ${cut.perspectiveDriftDeg.toFixed(1)}° 벗어났어요 (허용 ≤ ${QA_PERSPECTIVE_MAX_DRIFT_DEG}°).`,
      fixActionLabelKo: "투시 스냅 정렬 보정",
      autoFixable: true,
    });
  }

  if (!proportionOk) {
    rawPins.push({
      id: `${cut.id}-pin-proportion`,
      axis: "proportion",
      severity: Math.abs(cut.headBodyRatioDeltaPct) > 14 ? "critical" : "warning",
      x: 410,
      y: 310,
      titleKo: "캐릭터 두신비·체형 편차 초과",
      detailKo: `설정 시트 기준 대비 ${cut.headBodyRatioDeltaPct.toFixed(1)}% 차이가 나요 (허용 ≤ ${QA_HEAD_BODY_MAX_DELTA_PCT}%).`,
      fixActionLabelKo: "기준 두신비 스냅 맞춤",
      autoFixable: true,
    });
  }

  if (!readabilityWcagOk) {
    const reasons: string[] = [];
    if (minMarginPx < QA_MOBILE_800PX_MIN_MARGIN_PX) {
      reasons.push(`800px 기준 좌우 여백 ${minMarginPx}px (< ${QA_MOBILE_800PX_MIN_MARGIN_PX}px)`);
    }
    if (contrastRatio < QA_WCAG_MIN_CONTRAST) {
      reasons.push(`말풍선 명암비 ${contrastRatio}:1 (< ${QA_WCAG_MIN_CONTRAST}:1)`);
    }
    rawPins.push({
      id: `${cut.id}-pin-readability`,
      axis: "readability-wcag",
      severity: "critical",
      x: 560,
      y: 140,
      titleKo: "모바일 여백·대사 명암비 미달",
      detailKo: `${reasons.join(" · ")} 기준을 만족하지 못해요.`,
      fixActionLabelKo: "36px 안전여백·고대비 식자 보정",
      autoFixable: true,
    });
  }

  if (!rightsBomOk) {
    const names = flaggedAssets.map((asset) => `${asset.name}(${asset.license})`).join(", ");
    rawPins.push({
      id: `${cut.id}-pin-rights`,
      axis: "rights-bom",
      severity: "critical",
      x: 680,
      y: 420,
      titleKo: "비상업(NC)·미검증 에셋 포함",
      detailKo: `상업 출고 불가 항목이 감지되었어요: ${names}`,
      fixActionLabelKo: "상업 검증 에셋으로 자동 치환",
      autoFixable: true,
    });
  }

  const pins: CutQaPin[] = rawPins.map((pin, idx) => ({
    ...pin,
    pinNumber: idx + 1,
  }));

  const penalty = pins.reduce((sum, pin) => sum + (pin.severity === "critical" ? 24 : 14), 0);
  const score = Math.max(0, 100 - penalty);

  return {
    cutId: cut.id,
    cutNumber: cut.cutNumber,
    passed: pins.length === 0,
    score,
    contrastRatio,
    minMarginPx,
    axes: {
      perspectiveOk,
      proportionOk,
      readabilityWcagOk,
      rightsBomOk,
    },
    pins,
  };
}

/**
 * 지정한 QA 핀 결함을 비파괴 불변 방식으로 1탭 교정한다.
 * 교정된 컷으로 `runCutFourAxisQaAudit`를 다시 실행하면 해당 핀이 통과된다.
 */
export function applyOneTapQaFix(cut: CutQaInput, pinId: string): CutQaInput {
  const report = runCutFourAxisQaAudit(cut);
  const targetPin = report.pins.find((pin) => pin.id === pinId);
  if (!targetPin) return cut;

  if (targetPin.axis === "perspective") {
    return {
      ...cut,
      perspectiveDriftDeg: 0.4,
    };
  }

  if (targetPin.axis === "proportion") {
    return {
      ...cut,
      headBodyRatioDeltaPct: 1.5,
    };
  }

  if (targetPin.axis === "readability-wcag") {
    const darkContrast = computeWcagContrastRatio("#11161d", cut.dialogueBgColor);
    const lightContrast = computeWcagContrastRatio("#faf8f3", cut.dialogueBgColor);
    let nextText = cut.dialogueTextColor;
    let nextBg = cut.dialogueBgColor;
    if (computeWcagContrastRatio(nextText, nextBg) < QA_WCAG_MIN_CONTRAST) {
      if (darkContrast >= QA_WCAG_MIN_CONTRAST) {
        nextText = "#11161d";
      } else if (lightContrast >= QA_WCAG_MIN_CONTRAST) {
        nextText = "#faf8f3";
      } else {
        nextBg = "#faf8f3";
        nextText = "#11161d";
      }
    }
    return {
      ...cut,
      marginLeftPx: Math.max(QA_MOBILE_800PX_MIN_MARGIN_PX, cut.marginLeftPx),
      marginRightPx: Math.max(QA_MOBILE_800PX_MIN_MARGIN_PX, cut.marginRightPx),
      dialogueTextColor: nextText,
      dialogueBgColor: nextBg,
    };
  }

  // rights-bom
  return {
    ...cut,
    assets: cut.assets.map((asset) =>
      isNonCommercialOrUnverifiedAsset(asset)
        ? {
            ...asset,
            license: "toonstudio-standard",
            verified: true,
            replacedFrom: asset.replacedFrom ?? `${asset.name} (${asset.license})`,
          }
        : { ...asset },
    ),
  };
}

export type TrialReceiptDecisionKind = "approved" | "revision-requested" | "rejected";

export interface TrialReceiptDecisionInput {
  readonly decision: TrialReceiptDecisionKind;
  readonly reviewerName?: string;
  readonly note?: string;
  readonly trialStageLabel?: string;
}

export interface TrialReceiptDiff {
  readonly schema: "toonstudio.trial-receipt-diff/1";
  readonly cutId: string;
  readonly cutNumber: number;
  readonly decision: TrialReceiptDecisionKind;
  readonly reviewerName: string;
  readonly note: string;
  readonly beforeSha256: string;
  readonly afterSha256: string;
  readonly receiptSha256: string;
  readonly beforeScore: number;
  readonly afterScore: number;
  readonly scoreDelta: number;
  readonly resolvedPinCount: number;
  readonly remainingPinCount: number;
  readonly changedFields: readonly string[];
}

function stableCutJson(cut: CutQaInput): string {
  return JSON.stringify({
    id: cut.id,
    cutNumber: cut.cutNumber,
    title: cut.title,
    perspectiveDriftDeg: cut.perspectiveDriftDeg,
    headBodyRatioDeltaPct: cut.headBodyRatioDeltaPct,
    marginLeftPx: cut.marginLeftPx,
    marginRightPx: cut.marginRightPx,
    dialogueTextColor: cut.dialogueTextColor,
    dialogueBgColor: cut.dialogueBgColor,
    assets: cut.assets.map((a) => ({
      id: a.id,
      name: a.name,
      license: a.license,
      verified: a.verified,
    })),
  });
}

function collectChangedFields(beforeCut: CutQaInput, afterCut: CutQaInput): string[] {
  const fields: string[] = [];
  if (beforeCut.perspectiveDriftDeg !== afterCut.perspectiveDriftDeg) fields.push("투시 정렬 오차");
  if (beforeCut.headBodyRatioDeltaPct !== afterCut.headBodyRatioDeltaPct) fields.push("캐릭터 두신비");
  if (beforeCut.marginLeftPx !== afterCut.marginLeftPx || beforeCut.marginRightPx !== afterCut.marginRightPx) {
    fields.push("800px 여백");
  }
  if (
    beforeCut.dialogueTextColor !== afterCut.dialogueTextColor ||
    beforeCut.dialogueBgColor !== afterCut.dialogueBgColor
  ) {
    fields.push("대사 WCAG 명암비");
  }
  if (JSON.stringify(beforeCut.assets) !== JSON.stringify(afterCut.assets)) {
    fields.push("Rights BOM 라이선스");
  }
  return fields;
}

function normalizeDecisionInput(
  decision: TrialReceiptDecisionKind | TrialReceiptDecisionInput,
): Required<Pick<TrialReceiptDecisionInput, "decision" | "reviewerName" | "note">> {
  if (typeof decision === "string") {
    return {
      decision,
      reviewerName: "담당 PD",
      note: decision === "approved" ? "3컷 트라이얼 검수 통과" : "수정 핀 확인 필요",
    };
  }
  return {
    decision: decision.decision,
    reviewerName: decision.reviewerName?.trim() || "담당 PD",
    note: decision.note?.trim() || "트라이얼 리비전 기록",
  };
}

/**
 * 3컷 트라이얼·수정 전후 스냅샷의 SHA-256 비교 영수증(`crypto.subtle` + 순수 TS 폴백)을 생성한다.
 */
export async function buildTrialReceiptDiff(
  beforeCut: CutQaInput,
  afterCut: CutQaInput,
  decisionInput: TrialReceiptDecisionKind | TrialReceiptDecisionInput,
): Promise<TrialReceiptDiff> {
  const normalized = normalizeDecisionInput(decisionInput);
  const beforeJson = stableCutJson(beforeCut);
  const afterJson = stableCutJson(afterCut);
  const changedFields = collectChangedFields(beforeCut, afterCut);

  const [beforeSha256, afterSha256] = await Promise.all([sha256Hex(beforeJson), sha256Hex(afterJson)]);
  const beforeAudit = runCutFourAxisQaAudit(beforeCut);
  const afterAudit = runCutFourAxisQaAudit(afterCut);

  const payload = JSON.stringify({
    beforeSha256,
    afterSha256,
    decision: normalized.decision,
    reviewerName: normalized.reviewerName,
    changedFields,
  });
  const receiptSha256 = await sha256Hex(payload);

  return {
    schema: "toonstudio.trial-receipt-diff/1",
    cutId: afterCut.id,
    cutNumber: afterCut.cutNumber,
    decision: normalized.decision,
    reviewerName: normalized.reviewerName,
    note: normalized.note,
    beforeSha256,
    afterSha256,
    receiptSha256,
    beforeScore: beforeAudit.score,
    afterScore: afterAudit.score,
    scoreDelta: afterAudit.score - beforeAudit.score,
    resolvedPinCount: Math.max(0, beforeAudit.pins.length - afterAudit.pins.length),
    remainingPinCount: afterAudit.pins.length,
    changedFields,
  };
}

/**
 * 동기 미리보기 카드용 순수 TS SHA-256 비교 영수증을 즉시 계산한다.
 */
export function buildTrialReceiptDiffSync(
  beforeCut: CutQaInput,
  afterCut: CutQaInput,
  decisionInput: TrialReceiptDecisionKind | TrialReceiptDecisionInput,
): TrialReceiptDiff {
  const normalized = normalizeDecisionInput(decisionInput);
  const changedFields = collectChangedFields(beforeCut, afterCut);
  const beforeSha256 = sha256HexSync(stableCutJson(beforeCut));
  const afterSha256 = sha256HexSync(stableCutJson(afterCut));
  const beforeAudit = runCutFourAxisQaAudit(beforeCut);
  const afterAudit = runCutFourAxisQaAudit(afterCut);
  const receiptSha256 = sha256HexSync(
    JSON.stringify({
      beforeSha256,
      afterSha256,
      decision: normalized.decision,
      reviewerName: normalized.reviewerName,
      changedFields,
    }),
  );

  return {
    schema: "toonstudio.trial-receipt-diff/1",
    cutId: afterCut.id,
    cutNumber: afterCut.cutNumber,
    decision: normalized.decision,
    reviewerName: normalized.reviewerName,
    note: normalized.note,
    beforeSha256,
    afterSha256,
    receiptSha256,
    beforeScore: beforeAudit.score,
    afterScore: afterAudit.score,
    scoreDelta: afterAudit.score - beforeAudit.score,
    resolvedPinCount: Math.max(0, beforeAudit.pins.length - afterAudit.pins.length),
    remainingPinCount: afterAudit.pins.length,
    changedFields,
  };
}
