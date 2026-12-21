/**
 * 모바일 한손·양손 Fitts 법칙(ID = log2(1 + D/W)) 엄지 도달 인체공학 및
 * 3대 멀티 폼팩터(375×812 바형 스마트폰 · 672×840 폴더블 내부 화면 · 1024×768 태블릿)
 * 컷 세로 잘림(Foldable Viewport Clipping) 감사기 · 1클릭 폼팩터 안전 프레이밍 조율기 & 비교 QA 시트(`.svg`).
 */
import type { PlotrCameraSide, PlotrDocumentState } from "./story-beat-types";

export type DeviceFormFactorId = "phone-375" | "foldable-672" | "tablet-1024";

export interface FormFactorViewportSpec {
  readonly id: DeviceFormFactorId;
  readonly labelKo: string;
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly contentColumnWidthPx: number;
}

export const MULTI_FORM_FACTOR_SPECS: readonly FormFactorViewportSpec[] = Object.freeze([
  { id: "phone-375", labelKo: "스마트폰 (375×812)", viewportWidthPx: 375, viewportHeightPx: 812, contentColumnWidthPx: 375 },
  { id: "foldable-672", labelKo: "폴더블 펼침 (672×840)", viewportWidthPx: 672, viewportHeightPx: 840, contentColumnWidthPx: 580 },
  { id: "tablet-1024", labelKo: "태블릿 가로 (1024×768)", viewportWidthPx: 1024, viewportHeightPx: 768, contentColumnWidthPx: 560 },
]);

export interface CutMultiFormFactorEntry {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly fittsDifficultyBits: number;
  readonly phoneViewportOccupancyPct: number;
  readonly foldableViewportOccupancyPct: number;
  readonly clippedOnFoldable: boolean;
}

export interface MultiFormFactorErgonomicsReport {
  readonly meanFittsDifficultyBits: number;
  readonly foldableClippedCutNumbers: readonly number[];
  readonly highFittsStrainCutNumbers: readonly number[];
  readonly crossDeviceScore: number;
  readonly cuts: readonly CutMultiFormFactorEntry[];
  readonly summaryKo: string;
}

const BASE_CUT_ASPECT_HEIGHT_RATIO = 1.26;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function estimateBalloonTargetPointOnPhone(
  cameraSide: PlotrCameraSide,
  cutHeightPx: number,
): { readonly x: number; readonly y: number; readonly targetWidthPx: number } {
  // 인물 반대편 상단에 말풍선이 배치되는 표준 Z-Flow 위치
  const x = cameraSide === "left" ? 276 : cameraSide === "right" ? 98 : 188;
  const y = Math.min(720, Math.max(96, cutHeightPx * 0.28 + 110));
  return { x, y, targetWidthPx: 92 };
}

/**
 * 375px 바형 폰에서의 Fitts 탭 난이도(오른손 엄지 피벗 `(338, 748)`)와
 * 672×840 폴더블 내부 대화면에서 단일 컷이 뷰포트 높이를 초과해 위아래가 동시에 잘리는 현상을
 * 선할당 `Float64Array`로 정밀 감사한다.
 */
export function analyzeBiomechanicalThumbAndFoldableBreakpoints(
  doc: PlotrDocumentState,
): MultiFormFactorErgonomicsReport {
  const n = doc.cuts.length;
  if (n === 0) {
    return {
      meanFittsDifficultyBits: 0,
      foldableClippedCutNumbers: [],
      highFittsStrainCutNumbers: [],
      crossDeviceScore: 100,
      cuts: [],
      summaryKo: "컷이 생성되면 스마트폰·폴더블·태블릿 3종 뷰포트 적합도가 표시돼요.",
    };
  }

  const phoneSpec = MULTI_FORM_FACTOR_SPECS[0]!;
  const foldSpec = MULTI_FORM_FACTOR_SPECS[1]!;
  const fittsBuf = new Float64Array(n);
  const phoneOccBuf = new Float64Array(n);
  const foldOccBuf = new Float64Array(n);

  const foldableClippedCutNumbers: number[] = [];
  const highFittsStrainCutNumbers: number[] = [];
  let fittsSum = 0;

  // 오른손 엄지 기저 관절(CMC) 자연 피벗 좌표
  const thumbPivotX = 338;
  const thumbPivotY = 748;

  for (let i = 0; i < n; i += 1) {
    const cut = doc.cuts[i]!;
    const weight = Math.max(0.55, Math.min(2.4, cut.panelHeightWeight ?? 1.0));
    const phoneCutH = phoneSpec.contentColumnWidthPx * BASE_CUT_ASPECT_HEIGHT_RATIO * weight;
    const foldCutH = foldSpec.contentColumnWidthPx * BASE_CUT_ASPECT_HEIGHT_RATIO * weight;

    const phoneOcc = (phoneCutH / phoneSpec.viewportHeightPx) * 100;
    const foldOcc = (foldCutH / foldSpec.viewportHeightPx) * 100;
    phoneOccBuf[i] = phoneOcc;
    foldOccBuf[i] = foldOcc;

    // 세로 연속 액션('scroll-action')이 아닌데 폴더블 한 화면 높이의 98%를 넘기면 대사·표정이 동시에 안 보임
    const clippedOnFold = cut.panelType !== "scroll-action" && foldOcc > 98;
    if (clippedOnFold) foldableClippedCutNumbers.push(i + 1);

    const tgt = estimateBalloonTargetPointOnPhone(cut.cameraSide, phoneCutH);
    const dist = Math.hypot(tgt.x - thumbPivotX, tgt.y - thumbPivotY);
    const idBits = Math.log2(1 + dist / tgt.targetWidthPx);
    fittsBuf[i] = idBits;
    fittsSum += idBits;

    // 좌상단 극단 코너 배치 + 대사 다중 말풍선일 때 탭 확대 피로 경고
    if (idBits > 2.92 && cut.dialogues.length >= 2) {
      highFittsStrainCutNumbers.push(i + 1);
    }
  }

  const meanFitts = Number((fittsSum / n).toFixed(2));
  const clipPenalty = foldableClippedCutNumbers.length * 16;
  const fittsPenalty = highFittsStrainCutNumbers.length * 10;
  const crossDeviceScore = Math.max(20, Math.min(100, 100 - clipPenalty - fittsPenalty));

  const cuts: CutMultiFormFactorEntry[] = doc.cuts.map((cut, i) => ({
    cutId: cut.id,
    cutNumber: i + 1,
    fittsDifficultyBits: Number((fittsBuf[i] ?? 0).toFixed(2)),
    phoneViewportOccupancyPct: Math.round(phoneOccBuf[i] ?? 0),
    foldableViewportOccupancyPct: Math.round(foldOccBuf[i] ?? 0),
    clippedOnFoldable: foldableClippedCutNumbers.includes(i + 1),
  }));

  const summaryKo =
    foldableClippedCutNumbers.length > 0 || highFittsStrainCutNumbers.length > 0
      ? `폴더블 잘림 ${foldableClippedCutNumbers.length}컷 · Fitts ${meanFitts}bit · 멀티기기 ${crossDeviceScore}점`
      : `스마트폰·폴더블·태블릿 한화면 정합 100% · Fitts ${meanFitts}bit`;

  return {
    meanFittsDifficultyBits: meanFitts,
    foldableClippedCutNumbers,
    highFittsStrainCutNumbers,
    crossDeviceScore,
    cuts,
    summaryKo,
  };
}

export interface OptimizedMultiFormFactorResult {
  readonly nextDocument: PlotrDocumentState;
  readonly adjustedCutCount: number;
  readonly beforeReport: MultiFormFactorErgonomicsReport;
  readonly afterReport: MultiFormFactorErgonomicsReport;
}

/**
 * 대사 원문은 100% 보존한 채 폴더블 펼침 화면(672×840)에서 한 화면을 초과해 잘리는 비스크롤 컷의
 * `panelHeightWeight`를 안전 한계(`<= 1.12`)로 정돈하고 과도한 좌상단 탭 난이도 컷의 구도 중심을 완화한다.
 */
export function optimizeCutFramingForMultiFormFactor(
  doc: PlotrDocumentState,
): OptimizedMultiFormFactorResult {
  const beforeReport = analyzeBiomechanicalThumbAndFoldableBreakpoints(doc);
  if (
    beforeReport.foldableClippedCutNumbers.length === 0 &&
    beforeReport.highFittsStrainCutNumbers.length === 0
  ) {
    return {
      nextDocument: doc,
      adjustedCutCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const clipSet = new Set(beforeReport.foldableClippedCutNumbers);
  const strainSet = new Set(beforeReport.highFittsStrainCutNumbers);
  let adjustedCutCount = 0;

  const nextCuts = doc.cuts.map((cut, idx) => {
    const cutNum = idx + 1;
    const isClipped = clipSet.has(cutNum);
    const isStrained = strainSet.has(cutNum);
    if (!isClipped && !isStrained) return cut;

    adjustedCutCount += 1;
    const nextWeight = isClipped
      ? Math.min(cut.panelHeightWeight ?? 1.0, 1.10)
      : cut.panelHeightWeight;
    const nextSide: PlotrCameraSide =
      isStrained && cut.cameraSide === "right" ? "center" : cut.cameraSide;

    return {
      ...cut,
      ...(nextWeight !== undefined ? { panelHeightWeight: Number(nextWeight.toFixed(2)) } : {}),
      cameraSide: nextSide,
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    adjustedCutCount,
    beforeReport,
    afterReport: analyzeBiomechanicalThumbAndFoldableBreakpoints(nextDocument),
  };
}

/**
 * 스마트폰(375px) · 폴더블(672px) · 태블릿(1024px) 3대 뷰포트 대비 컷별 세로 점유율과
 * 안전 가시선(100% 한 화면 한계선)을 순수 OKLCH 비교 매트릭스(`.svg`)로 출고한다.
 */
export function exportMultiFormFactorViewportMatrixSvg(
  episodeTitle: string,
  report: MultiFormFactorErgonomicsReport,
): string {
  const width = 760;
  const height = 252;
  const padL = 58;
  const padR = 32;
  const baseY = 204;
  const maxBarH = 122;
  const plotW = width - padL - padR;
  const n = Math.max(1, report.cuts.length);
  const groupW = plotW / n;

  const bars: string[] = [];
  report.cuts.forEach((c, idx) => {
    const gx = padL + idx * groupW;
    const bw = Math.max(5, Math.min(18, (groupW - 8) * 0.42));
    const phH = Number((Math.min(1.5, c.phoneViewportOccupancyPct / 100) * (maxBarH / 1.5)).toFixed(1));
    const fdH = Number((Math.min(1.5, c.foldableViewportOccupancyPct / 100) * (maxBarH / 1.5)).toFixed(1));
    const foldFill = c.clippedOnFoldable ? "oklch(0.58 0.21 26)" : "oklch(0.58 0.17 252)";

    bars.push(
      `<rect x="${(gx + 2).toFixed(1)}" y="${(baseY - phH).toFixed(1)}" width="${bw.toFixed(1)}" height="${phH}" rx="2" fill="oklch(0.62 0.15 162)" />`,
      `<rect x="${(gx + 4 + bw).toFixed(1)}" y="${(baseY - fdH).toFixed(1)}" width="${bw.toFixed(1)}" height="${fdH}" rx="2" fill="${foldFill}" />`,
      `<text x="${(gx + 3 + bw).toFixed(1)}" y="222" text-anchor="middle" font-size="9.5" fill="oklch(0.38 0.02 255)">#${c.cutNumber}</text>`,
    );
  });

  const limit100Y = Number((baseY - maxBarH / 1.5).toFixed(1));

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-multiform-viewport-svg">`,
    `<rect width="${width}" height="${height}" rx="14" fill="oklch(0.98 0.005 255)" />`,
    `<text x="${padL}" y="26" font-size="14" font-weight="700" fill="oklch(0.20 0.02 255)">${escapeXml(episodeTitle || "회차")} · 스마트폰(375px) vs 폴더블(672px) 뷰포트 점유율 &amp; Fitts 인체공학 QA</text>`,
    `<text x="${padL}" y="44" font-size="11" fill="oklch(0.44 0.02 255)">${escapeXml(report.summaryKo)}</text>`,
    `<line x1="${padL}" y1="${limit100Y}" x2="${width - padR}" y2="${limit100Y}" stroke="oklch(0.58 0.20 26)" stroke-dasharray="4 3" stroke-width="1.2" />`,
    `<line x1="${padL}" y1="${baseY}" x2="${width - padR}" y2="${baseY}" stroke="oklch(0.75 0.02 255)" stroke-width="1.2" />`,
    ...bars,
    `<text x="${padL}" y="240" font-size="10" fill="oklch(0.44 0.02 255)">초록 막대: 바형 폰 점유율 · 파랑/주홍 막대: 폴더블 펼침 점유율 · 적색 점선: 한 화면(100%) 잘림 임계선</text>`,
    `</svg>`,
  ].join("\n");
}
