/**
 * 세로 웹툰 → JIS B5 / A5 300DPI 종이책 단행본 스프레드 자동 조판 엔진.
 *
 * - 한국 좌철(ko-ltr) · 일본 우철(jp-rtl) 양면 클라이맥스 스프레드의 실제 물리 좌/우 페이지를 판정해
 *   양쪽 모두 페이지 로컬 좌표와 명시적 `sourceCropNormX`(`[0, 0.5]` 좌면 / `[0.5, 1]` 우면)를 기록한다.
 * - 제본 안쪽 텍스트 안전 여백(`gutterInsideMm + 4mm`) 침범 및 비유한 말풍선 좌표를 엄격 검출한다.
 * - 300DPI 도련 픽셀을 `trimPx + 2 * bleedPx`로 대칭 계산해 1px 비대칭 오차를 제거한다.
 */

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type TankobonTrimPreset = "JIS-B5" | "A5";
export type TankobonBindingDirection = "ko-ltr" | "jp-rtl";
export type TankobonPageSide = "left" | "right";

export interface TankobonTrimMetrics {
  readonly preset: TankobonTrimPreset;
  readonly trimWidthMm: number;
  readonly trimHeightMm: number;
  readonly bleedMm: number;
  readonly fullWidthWithBleedMm: number;
  readonly fullHeightWithBleedMm: number;
  readonly dpi: 300;
  readonly bleedPx: number;
  readonly trimWidthPx: number;
  readonly trimHeightPx: number;
  readonly fullWidthWithBleedPx: number;
  readonly fullHeightWithBleedPx: number;
  readonly gutterInsideMm: number;
  readonly spineTextSafetyMarginMm: number;
  readonly marginOutsideMm: number;
  readonly marginTopMm: number;
  readonly marginBottomMm: number;
}

export interface VerticalCutBalloonBox {
  readonly balloonId: string;
  readonly textPreview: string;
  readonly normX: number;
  readonly normY: number;
  readonly normWidth: number;
  readonly normHeight: number;
}

export interface VerticalWebtoonCutForPrint {
  readonly cutId: string;
  readonly title: string;
  readonly heightRatio: number;
  readonly isClimaxSpread?: boolean;
  readonly dramaticWeight?: number;
  readonly balloons?: readonly VerticalCutBalloonBox[];
}

export interface TankobonReflowOptions {
  readonly trimPreset?: TankobonTrimPreset;
  readonly bindingDirection?: TankobonBindingDirection;
  readonly bleedMm?: number;
  readonly gutterInsideMm?: number;
  readonly marginOutsideMm?: number;
  readonly marginTopMm?: number;
  readonly marginBottomMm?: number;
  readonly maxPanelsPerPage?: number;
  readonly promoteHighDramaToSpread?: boolean;
}

export interface TankobonPageSafeAreaMm {
  readonly xMinMm: number;
  readonly xMaxMm: number;
  readonly yMinMm: number;
  readonly yMaxMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly spineEdgeXMm: number;
}

export interface PlacedTankobonPanel {
  readonly cutId: string;
  readonly title: string;
  readonly readingSequenceOnPage: number;
  readonly xMm: number;
  readonly yMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly spansDoubleSpread: boolean;
  /** 양면 스프레드 시 원본 아트워크 정규화 X 크롭 범위(좌면 [0, 0.5], 우면 [0.5, 1]) */
  readonly sourceCropNormX?: readonly [number, number];
}

export interface SpineBalloonIntrusionWarning {
  readonly pageNumber: number;
  readonly cutId: string;
  readonly balloonId: string;
  readonly textPreview: string;
  readonly severity: "error" | "warning";
  readonly intrusionMm: number;
  readonly messageKo: string;
}

export interface TankobonPageLayout {
  readonly pageNumber: number;
  readonly side: TankobonPageSide;
  readonly isDoubleSpreadStart: boolean;
  readonly isDoubleSpreadContinuation: boolean;
  readonly isBlankBreathingPage: boolean;
  readonly spreadPartnerPageNumber: number | null;
  readonly safeAreaMm: TankobonPageSafeAreaMm;
  readonly panels: readonly PlacedTankobonPanel[];
}

export interface TankobonReflowResult {
  readonly trimMetrics: TankobonTrimMetrics;
  readonly bindingDirection: TankobonBindingDirection;
  readonly pages: readonly TankobonPageLayout[];
  readonly totalPages: number;
  readonly doubleSpreadCount: number;
  readonly spineIntrusionWarnings: readonly SpineBalloonIntrusionWarning[];
  readonly printNotesKo: readonly string[];
}

const TRIM_MM: Readonly<Record<TankobonTrimPreset, { readonly w: number; readonly h: number }>> = Object.freeze({
  "JIS-B5": { w: 182, h: 257 },
  A5: { w: 148, h: 210 },
});
const MIN_INSIDE_GUTTER_MM = 18;
export const SPINE_TEXT_SAFETY_BUFFER_MM = 4;
const PANEL_GAP_MM = 4;

function mmTo300DpiPx(mm: number): number {
  return Math.round((mm / 25.4) * 300);
}

function roundMm(val: number): number {
  return Number(val.toFixed(2));
}

function clampSafeNum(value: number | undefined, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function getPageSide(pageNumber: number, dir: TankobonBindingDirection): TankobonPageSide {
  const isOdd = pageNumber % 2 === 1;
  return dir === "ko-ltr" ? (isOdd ? "right" : "left") : (isOdd ? "left" : "right");
}

function computePageSafeArea(metrics: TankobonTrimMetrics, side: TankobonPageSide): TankobonPageSafeAreaMm {
  const yMinMm = metrics.marginTopMm;
  const yMaxMm = roundMm(metrics.trimHeightMm - metrics.marginBottomMm);
  const heightMm = roundMm(yMaxMm - yMinMm);
  if (side === "left") {
    const xMinMm = metrics.marginOutsideMm;
    const xMaxMm = roundMm(metrics.trimWidthMm - metrics.gutterInsideMm);
    return { xMinMm, xMaxMm, yMinMm, yMaxMm, widthMm: roundMm(xMaxMm - xMinMm), heightMm, spineEdgeXMm: metrics.trimWidthMm };
  }
  const xMinMm = metrics.gutterInsideMm;
  const xMaxMm = roundMm(metrics.trimWidthMm - metrics.marginOutsideMm);
  return { xMinMm, xMaxMm, yMinMm, yMaxMm, widthMm: roundMm(xMaxMm - xMinMm), heightMm, spineEdgeXMm: 0 };
}

function isValidBalloonBox(b: VerticalCutBalloonBox): boolean {
  return (
    Number.isFinite(b.normX) &&
    Number.isFinite(b.normY) &&
    Number.isFinite(b.normWidth) &&
    Number.isFinite(b.normHeight) &&
    b.normWidth >= 0 &&
    b.normHeight >= 0
  );
}

function checkSinglePageBalloons(
  pageNumber: number,
  side: TankobonPageSide,
  metrics: TankobonTrimMetrics,
  panel: PlacedTankobonPanel,
  cut: VerticalWebtoonCutForPrint,
  warnings: SpineBalloonIntrusionWarning[],
): void {
  // 제본 안쪽 텍스트 안전 여백(gutter + 4mm) 기준으로 실제 판독 위험 영역 검사
  const safeSpineLimit = metrics.spineTextSafetyMarginMm;
  for (const b of cut.balloons ?? []) {
    if (!isValidBalloonBox(b)) {
      warnings.push({
        pageNumber, cutId: cut.cutId, balloonId: b.balloonId, textPreview: b.textPreview,
        severity: "error", intrusionMm: safeSpineLimit,
        messageKo: `${pageNumber}쪽 말풍선 "${b.textPreview}" 좌표에 비유한(NaN/Infinity) 또는 음수 크기가 포함되어 제본선 안전 검증을 통과할 수 없습니다.`,
      });
      continue;
    }

    const bLeft = panel.xMm + b.normX * panel.widthMm;
    const bRight = bLeft + b.normWidth * panel.widthMm;
    const intrusion =
      side === "left"
        ? bRight - (metrics.trimWidthMm - safeSpineLimit)
        : safeSpineLimit - bLeft;
    if (intrusion > 0.01) {
      const intrusionMm = roundMm(intrusion);
      warnings.push({
        pageNumber, cutId: cut.cutId, balloonId: b.balloonId, textPreview: b.textPreview,
        severity: intrusionMm >= 4 ? "error" : "warning", intrusionMm,
        messageKo: resolveJosa(`${pageNumber}쪽(${side === "left" ? "좌면" : "우면"}) 말풍선 "${b.textPreview}"이(가) 제본 안쪽 텍스트 안전 여백(${safeSpineLimit}mm)을 ${intrusionMm}mm 침범했습니다.`),
      });
    }
  }
}

function checkDoubleSpreadBalloons(
  leftPageNum: number,
  rightPageNum: number,
  metrics: TankobonTrimMetrics,
  spreadWidthMm: number,
  spreadPanelXMm: number,
  spreadPanelWidthMm: number,
  cut: VerticalWebtoonCutForPrint,
  warnings: SpineBalloonIntrusionWarning[],
): void {
  const centerFold = spreadWidthMm / 2;
  const dangerHalfZone = metrics.gutterInsideMm;
  const dangerStart = centerFold - dangerHalfZone;
  const dangerEnd = centerFold + dangerHalfZone;

  for (const b of cut.balloons ?? []) {
    if (!isValidBalloonBox(b)) {
      warnings.push({
        pageNumber: leftPageNum, cutId: cut.cutId, balloonId: b.balloonId, textPreview: b.textPreview,
        severity: "error", intrusionMm: dangerHalfZone,
        messageKo: `${leftPageNum}/${rightPageNum}쪽 양면 스프레드 말풍선 "${b.textPreview}" 좌표가 비유한(NaN/Infinity)이거나 음수 크기입니다.`,
      });
      continue;
    }

    const bLeft = spreadPanelXMm + b.normX * spreadPanelWidthMm;
    const bRight = bLeft + b.normWidth * spreadPanelWidthMm;
    const overlap = Math.min(bRight, dangerEnd) - Math.max(bLeft, dangerStart);
    if (overlap > 0.01) {
      const bCenter = (bLeft + bRight) / 2;
      const ownerPageNum = bCenter <= centerFold ? leftPageNum : rightPageNum;
      const sideLabel = bCenter <= centerFold ? "좌면" : "우면";
      const intrusionMm = roundMm(overlap);
      warnings.push({
        pageNumber: ownerPageNum, cutId: cut.cutId, balloonId: b.balloonId, textPreview: b.textPreview,
        severity: "error", intrusionMm,
        messageKo: resolveJosa(`${ownerPageNum}쪽(${sideLabel}, 스프레드 ${leftPageNum}↔${rightPageNum}) 말풍선 "${b.textPreview}"이(가) 중앙 제본선(±${dangerHalfZone}mm)을 ${intrusionMm}mm 침범했습니다.`),
      });
    }
  }
}

function layoutNormalPageCuts(
  cuts: readonly VerticalWebtoonCutForPrint[],
  safe: TankobonPageSafeAreaMm,
  dir: TankobonBindingDirection,
): PlacedTankobonPanel[] {
  if (cuts.length === 0) return [];
  if (cuts.length === 1) {
    return [{ cutId: cuts[0].cutId, title: cuts[0].title, readingSequenceOnPage: 1, xMm: safe.xMinMm, yMm: safe.yMinMm, widthMm: safe.widthMm, heightMm: safe.heightMm, spansDoubleSpread: false }];
  }
  if (cuts.length === 2) {
    const w0 = clampSafeNum(cuts[0].heightRatio, 1, 0.5, 2.2);
    const w1 = clampSafeNum(cuts[1].heightRatio, 1, 0.5, 2.2);
    const usableH = safe.heightMm - PANEL_GAP_MM;
    const h0 = roundMm((usableH * w0) / (w0 + w1));
    return [
      { cutId: cuts[0].cutId, title: cuts[0].title, readingSequenceOnPage: 1, xMm: safe.xMinMm, yMm: safe.yMinMm, widthMm: safe.widthMm, heightMm: h0, spansDoubleSpread: false },
      { cutId: cuts[1].cutId, title: cuts[1].title, readingSequenceOnPage: 2, xMm: safe.xMinMm, yMm: roundMm(safe.yMinMm + h0 + PANEL_GAP_MM), widthMm: safe.widthMm, heightMm: roundMm(usableH - h0), spansDoubleSpread: false },
    ];
  }
  const colW = roundMm((safe.widthMm - PANEL_GAP_MM) / 2);
  const rowH = roundMm((safe.heightMm - PANEL_GAP_MM) / 2);
  const firstX = dir === "ko-ltr" ? safe.xMinMm : roundMm(safe.xMinMm + colW + PANEL_GAP_MM);
  const secondX = dir === "ko-ltr" ? roundMm(safe.xMinMm + colW + PANEL_GAP_MM) : safe.xMinMm;
  if (cuts.length === 3) {
    return [
      { cutId: cuts[0].cutId, title: cuts[0].title, readingSequenceOnPage: 1, xMm: firstX, yMm: safe.yMinMm, widthMm: colW, heightMm: rowH, spansDoubleSpread: false },
      { cutId: cuts[1].cutId, title: cuts[1].title, readingSequenceOnPage: 2, xMm: secondX, yMm: safe.yMinMm, widthMm: colW, heightMm: rowH, spansDoubleSpread: false },
      { cutId: cuts[2].cutId, title: cuts[2].title, readingSequenceOnPage: 3, xMm: safe.xMinMm, yMm: roundMm(safe.yMinMm + rowH + PANEL_GAP_MM), widthMm: safe.widthMm, heightMm: rowH, spansDoubleSpread: false },
    ];
  }
  return cuts.slice(0, 4).map((cut, idx) => ({
    cutId: cut.cutId, title: cut.title, readingSequenceOnPage: idx + 1,
    xMm: idx % 2 === 0 ? firstX : secondX,
    yMm: roundMm(safe.yMinMm + Math.floor(idx / 2) * (rowH + PANEL_GAP_MM)),
    widthMm: colW, heightMm: rowH, spansDoubleSpread: false,
  }));
}

function buildSpreadPagePanel(
  cut: VerticalWebtoonCutForPrint,
  side: TankobonPageSide,
  metrics: TankobonTrimMetrics,
  safe: TankobonPageSafeAreaMm,
  partLabel: string,
): PlacedTankobonPanel {
  const halfWidthMm = roundMm(metrics.trimWidthMm - metrics.marginOutsideMm);
  if (side === "left") {
    return {
      cutId: cut.cutId,
      title: `${cut.title} (${partLabel})`,
      readingSequenceOnPage: 1,
      xMm: metrics.marginOutsideMm,
      yMm: safe.yMinMm,
      widthMm: halfWidthMm,
      heightMm: safe.heightMm,
      spansDoubleSpread: true,
      sourceCropNormX: [0, 0.5] as const,
    };
  }
  return {
    cutId: cut.cutId,
    title: `${cut.title} (${partLabel})`,
    readingSequenceOnPage: 1,
    xMm: 0,
    yMm: safe.yMinMm,
    widthMm: halfWidthMm,
    heightMm: safe.heightMm,
    spansDoubleSpread: true,
    sourceCropNormX: [0.5, 1] as const,
  };
}

/** 세로 스크롤 웹툰을 JIS B5/A5 300DPI 종이책 단행본 스프레드로 자동 조판한다. */
export function reflowVerticalWebtoonToTankobon(
  cuts: readonly VerticalWebtoonCutForPrint[],
  options: TankobonReflowOptions = {},
): TankobonReflowResult {
  const preset: TankobonTrimPreset = options.trimPreset ?? "JIS-B5";
  const bindingDirection: TankobonBindingDirection = options.bindingDirection ?? "ko-ltr";
  const dims = TRIM_MM[preset];
  const printNotesKo: string[] = [];

  const bleedMm = clampSafeNum(options.bleedMm, 3, 0, 10);
  if (bleedMm < 3) printNotesKo.push(`재단 여백(${bleedMm}mm)이 인쇄 권장 기준(3mm)보다 작습니다.`);

  let gutterInsideMm = clampSafeNum(options.gutterInsideMm, 20, 0, 40);
  if (gutterInsideMm < MIN_INSIDE_GUTTER_MM) {
    printNotesKo.push(`안쪽 제본 여백(${gutterInsideMm}mm)이 최소 기준(${MIN_INSIDE_GUTTER_MM}mm) 미만이어서 ${MIN_INSIDE_GUTTER_MM}mm로 자동 보정했습니다.`);
    gutterInsideMm = MIN_INSIDE_GUTTER_MM;
  }

  const marginOutsideMm = clampSafeNum(options.marginOutsideMm, 12, 6, 30);
  const marginTopMm = clampSafeNum(options.marginTopMm, 15, 8, 35);
  const marginBottomMm = clampSafeNum(options.marginBottomMm, 16, 8, 35);
  const maxPanelsPerPage = Math.round(clampSafeNum(options.maxPanelsPerPage, 3, 1, 4));
  const promoteHighDrama = options.promoteHighDramaToSpread !== false;

  const fullWidthWithBleedMm = roundMm(dims.w + bleedMm * 2);
  const fullHeightWithBleedMm = roundMm(dims.h + bleedMm * 2);
  const bleedPx = mmTo300DpiPx(bleedMm);
  const trimWidthPx = mmTo300DpiPx(dims.w);
  const trimHeightPx = mmTo300DpiPx(dims.h);

  const trimMetrics: TankobonTrimMetrics = {
    preset, trimWidthMm: dims.w, trimHeightMm: dims.h, bleedMm, fullWidthWithBleedMm, fullHeightWithBleedMm, dpi: 300,
    bleedPx, trimWidthPx, trimHeightPx,
    fullWidthWithBleedPx: trimWidthPx + 2 * bleedPx,
    fullHeightWithBleedPx: trimHeightPx + 2 * bleedPx,
    gutterInsideMm,
    spineTextSafetyMarginMm: roundMm(gutterInsideMm + SPINE_TEXT_SAFETY_BUFFER_MM),
    marginOutsideMm, marginTopMm, marginBottomMm,
  };

  const pages: TankobonPageLayout[] = [];
  const spineIntrusionWarnings: SpineBalloonIntrusionWarning[] = [];
  let doubleSpreadCount = 0;
  let pending: VerticalWebtoonCutForPrint[] = [];

  const flushNormalPage = (): void => {
    if (pending.length === 0) return;
    const pageNumber = pages.length + 1;
    const side = getPageSide(pageNumber, bindingDirection);
    const safeAreaMm = computePageSafeArea(trimMetrics, side);
    const panels = layoutNormalPageCuts(pending, safeAreaMm, bindingDirection);
    panels.forEach((p, idx) => {
      const cut = pending[idx];
      if (cut) checkSinglePageBalloons(pageNumber, side, trimMetrics, p, cut, spineIntrusionWarnings);
    });
    pages.push({
      pageNumber, side, isDoubleSpreadStart: false, isDoubleSpreadContinuation: false,
      isBlankBreathingPage: false, spreadPartnerPageNumber: null, safeAreaMm, panels,
    });
    pending = [];
  };

  for (const cut of cuts) {
    const isClimax = cut.isClimaxSpread === true || (promoteHighDrama && (cut.dramaticWeight ?? 0) >= 0.9);
    if (isClimax) {
      flushNormalPage();
      const nextNum = pages.length + 1;
      if (nextNum % 2 === 1) {
        const fillerSide = getPageSide(nextNum, bindingDirection);
        pages.push({
          pageNumber: nextNum, side: fillerSide, isDoubleSpreadStart: false, isDoubleSpreadContinuation: false,
          isBlankBreathingPage: true, spreadPartnerPageNumber: null, safeAreaMm: computePageSafeArea(trimMetrics, fillerSide), panels: [],
        });
        printNotesKo.push(`클라이맥스 컷(${cut.cutId}) 양면 스프레드 정렬을 위해 ${nextNum}쪽에 여백 호흡 페이지를 삽입했습니다.`);
      }

      const startNum = pages.length + 1;
      const partnerNum = startNum + 1;
      const startSide = getPageSide(startNum, bindingDirection);
      const partnerSide = getPageSide(partnerNum, bindingDirection);
      const leftPageNum = startSide === "left" ? startNum : partnerNum;
      const rightPageNum = startSide === "left" ? partnerNum : startNum;

      const startSafe = computePageSafeArea(trimMetrics, startSide);
      const partnerSafe = computePageSafeArea(trimMetrics, partnerSide);
      const spreadWidthMm = roundMm(trimMetrics.trimWidthMm * 2);
      const spreadPanelX = trimMetrics.marginOutsideMm;
      const spreadPanelW = roundMm(spreadWidthMm - trimMetrics.marginOutsideMm * 2);

      checkDoubleSpreadBalloons(leftPageNum, rightPageNum, trimMetrics, spreadWidthMm, spreadPanelX, spreadPanelW, cut, spineIntrusionWarnings);

      pages.push(
        {
          pageNumber: startNum,
          side: startSide,
          isDoubleSpreadStart: true,
          isDoubleSpreadContinuation: false,
          isBlankBreathingPage: false,
          spreadPartnerPageNumber: partnerNum,
          safeAreaMm: startSafe,
          panels: [buildSpreadPagePanel(cut, startSide, trimMetrics, startSafe, "양면 스프레드 1/2")],
        },
        {
          pageNumber: partnerNum,
          side: partnerSide,
          isDoubleSpreadStart: false,
          isDoubleSpreadContinuation: true,
          isBlankBreathingPage: false,
          spreadPartnerPageNumber: startNum,
          safeAreaMm: partnerSafe,
          panels: [buildSpreadPagePanel(cut, partnerSide, trimMetrics, partnerSafe, "양면 스프레드 2/2")],
        },
      );
      doubleSpreadCount += 1;
      continue;
    }
    pending.push(cut);
    if (pending.length >= maxPanelsPerPage) flushNormalPage();
  }
  flushNormalPage();

  return { trimMetrics, bindingDirection, pages, totalPages: pages.length, doubleSpreadCount, spineIntrusionWarnings, printNotesKo };
}
