/**
 * WCAG 2.2 / EPUB3 Media Overlays 접근성 오디오 내레이션 컴파일러 및
 * 세로 웹툰 → JIS B5 / A5 단행본 스프레드 자동 조판 엔진.
 */

import { escapeXmlEntity } from "./transmedia-ip-compiler";

// ---------------------------------------------------------------------------
// 1. WCAG 2.2 / EPUB3 구조화 접근성 오디오 내레이션 컴파일러
// ---------------------------------------------------------------------------

export interface AccessibleCharacterExpression {
  readonly characterName: string;
  readonly expression: string;
}

export interface AccessibleDialogueSpec {
  readonly id: string;
  readonly speakerName?: string;
  readonly text: string;
}

export interface AccessibleSfxSpec {
  readonly label: string;
  readonly semanticMeaning?: string;
}

export interface AccessibleCutInput {
  readonly cutId: string;
  readonly declaredReadingOrder: number;
  readonly sceneDescription: string;
  readonly characterExpressions?: readonly AccessibleCharacterExpression[];
  readonly dialogues?: readonly AccessibleDialogueSpec[];
  readonly sfxItems?: readonly AccessibleSfxSpec[];
  readonly estimatedReadMs?: number;
}

export interface AccessibleEpisodeInput {
  readonly episodeId: string;
  readonly title: string;
  readonly language: string;
  readonly chapterFileName?: string;
  readonly audioFileName?: string;
  readonly cuts: readonly AccessibleCutInput[];
}

export type WcagAuditIssueKind =
  | "missing-alt-text"
  | "missing-speaker"
  | "missing-sfx-meaning"
  | "reading-order-inversion";

export interface WcagAuditIssue {
  readonly cutId: string;
  readonly kind: WcagAuditIssueKind;
  readonly severity: "error" | "warning";
  readonly wcagCriterion: string;
  readonly messageKo: string;
}

export interface AccessibleNarrationCue {
  readonly cutId: string;
  readonly readingOrder: number;
  readonly smilParId: string;
  readonly clipBegin: string;
  readonly clipEnd: string;
  readonly durationMs: number;
  readonly narrationText: string;
}

export interface AccessibleNarrationCompileResult {
  readonly episodeId: string;
  readonly title: string;
  readonly wcagScore: number;
  readonly complianceGrade: "AAA-ready" | "AA-pass" | "needs-remediation";
  readonly issues: readonly WcagAuditIssue[];
  readonly cues: readonly AccessibleNarrationCue[];
  readonly totalDurationMs: number;
  readonly epub3SmilXml: string;
  readonly epub3AriaHtmlSnippet: string;
}

function formatSmilClock(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const h = Math.floor(safeMs / 3_600_000);
  const m = Math.floor((safeMs % 3_600_000) / 60_000);
  const s = Math.floor((safeMs % 60_000) / 1000);
  const rem = safeMs % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(rem).padStart(3, "0")}`;
}

function sanitizeIdToken(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
}

/** WCAG 2.2 체크리스트 점검 + EPUB3 Media Overlays(SMIL 3.0) 접근성 내레이션을 컴파일한다. */
export function compileAccessibleComicNarration(input: AccessibleEpisodeInput): AccessibleNarrationCompileResult {
  const issues: WcagAuditIssue[] = [];
  const cues: AccessibleNarrationCue[] = [];
  const chapterFile = `${sanitizeIdToken(input.chapterFileName ?? "chapter", "chapter")}.xhtml`;
  const audioFile = `audio/${sanitizeIdToken(input.audioFileName ?? input.episodeId, "narration")}.mp3`;

  let prevOrder = 0;
  let clockCursorMs = 0;

  input.cuts.forEach((cut, idx) => {
    if (!Number.isFinite(cut.declaredReadingOrder) || cut.declaredReadingOrder <= prevOrder) {
      issues.push({
        cutId: cut.cutId, kind: "reading-order-inversion", severity: "error",
        wcagCriterion: "WCAG 2.2 · 1.3.2 의미 있는 순서",
        messageKo: `컷 ${cut.cutId}의 읽기 순서(${cut.declaredReadingOrder})가 직전 컷(${prevOrder})과 역전·중복되었습니다.`,
      });
    }
    if (Number.isFinite(cut.declaredReadingOrder)) prevOrder = Math.max(prevOrder, cut.declaredReadingOrder);

    const trimmedDesc = cut.sceneDescription.trim();
    if (trimmedDesc.length < 6) {
      issues.push({
        cutId: cut.cutId, kind: "missing-alt-text", severity: "error",
        wcagCriterion: "WCAG 2.2 · 1.1.1 비텍스트 콘텐츠",
        messageKo: `컷 ${cut.cutId}의 장면 대체 텍스트가 비어 있거나 너무 짧습니다(6자 이상 권장).`,
      });
    }

    const parts: string[] = [
      trimmedDesc.length > 0 ? `컷 ${idx + 1}. ${trimmedDesc}` : `컷 ${idx + 1}. (장면 설명 보완 필요)`,
    ];
    if ((cut.characterExpressions ?? []).length > 0) {
      parts.push(`${(cut.characterExpressions ?? []).map((ce) => `${ce.characterName}의 표정은 ${ce.expression}`).join(", ")}.`);
    }
    for (const dlg of cut.dialogues ?? []) {
      const speaker = dlg.speakerName?.trim() ?? "";
      if (speaker.length === 0) {
        issues.push({
          cutId: cut.cutId, kind: "missing-speaker", severity: "error",
          wcagCriterion: "WCAG 2.2 · 1.3.1 정보 및 관계",
          messageKo: `컷 ${cut.cutId} 대사(${dlg.id})에 화자 귀속이 누락되었습니다.`,
        });
        parts.push(`화자 미지정 대사: "${dlg.text.trim()}"`);
      } else {
        parts.push(`${speaker}: "${dlg.text.trim()}"`);
      }
    }
    for (const sfx of cut.sfxItems ?? []) {
      const meaning = sfx.semanticMeaning?.trim() ?? "";
      if (meaning.length === 0) {
        issues.push({
          cutId: cut.cutId, kind: "missing-sfx-meaning", severity: "warning",
          wcagCriterion: "WCAG 2.2 · 1.1.1 비텍스트 콘텐츠",
          messageKo: `컷 ${cut.cutId} 효과음 "${sfx.label}"에 의미 설명이 누락되었습니다.`,
        });
        parts.push(`효과음 ${sfx.label}.`);
      } else {
        parts.push(`효과음 ${sfx.label} (${meaning}).`);
      }
    }

    const narrationText = parts.join(" ");
    const durationMs =
      typeof cut.estimatedReadMs === "number" && Number.isFinite(cut.estimatedReadMs) && cut.estimatedReadMs >= 500
        ? Math.round(cut.estimatedReadMs)
        : Math.max(1800, narrationText.length * 95);
    const clipBegin = formatSmilClock(clockCursorMs);
    clockCursorMs += durationMs;

    cues.push({
      cutId: cut.cutId, readingOrder: idx + 1, smilParId: `par_${sanitizeIdToken(cut.cutId, `cut_${idx + 1}`)}`,
      clipBegin, clipEnd: formatSmilClock(clockCursorMs), durationMs, narrationText,
    });
  });

  const penalty = issues.reduce((sum, item) => sum + (item.severity === "error" ? 18 : 8), 0);
  const wcagScore = Math.max(0, 100 - penalty);
  const errorCount = issues.filter((i) => i.severity === "error").length;
  const complianceGrade: "AAA-ready" | "AA-pass" | "needs-remediation" =
    issues.length === 0 ? "AAA-ready" : errorCount === 0 && wcagScore >= 85 ? "AA-pass" : "needs-remediation";

  const smilLines: string[] = [
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
    "<smil xmlns=\"http://www.w3.org/ns/SMIL\" xmlns:epub=\"http://www.idpf.org/2007/ops\" version=\"3.0\">",
    "  <body>",
    `    <seq id="seq_${escapeXmlEntity(sanitizeIdToken(input.episodeId, "ep"))}" epub:textref="${escapeXmlEntity(chapterFile)}#episode" epub:type="bodymatter chapter">`,
  ];
  const htmlLines: string[] = [
    `<section id="episode" lang="${escapeXmlEntity(input.language)}" aria-label="${escapeXmlEntity(input.title)}">`,
  ];

  for (const cue of cues) {
    const safeCutRef = sanitizeIdToken(cue.cutId, "cut");
    smilLines.push(
      `      <par id="${escapeXmlEntity(cue.smilParId)}">`,
      `        <text src="${escapeXmlEntity(chapterFile)}#${escapeXmlEntity(safeCutRef)}"/>`,
      `        <audio src="${escapeXmlEntity(audioFile)}" clipBegin="${cue.clipBegin}" clipEnd="${cue.clipEnd}"/>`,
      "      </par>",
    );
    htmlLines.push(
      `  <figure id="${escapeXmlEntity(safeCutRef)}" role="group" aria-label="컷 ${cue.readingOrder}">`,
      `    <figcaption>${escapeXmlEntity(cue.narrationText)}</figcaption>`,
      "  </figure>",
    );
  }
  smilLines.push("    </seq>", "  </body>", "</smil>");
  htmlLines.push("</section>");

  return {
    episodeId: input.episodeId, title: input.title, wcagScore, complianceGrade, issues, cues,
    totalDurationMs: clockCursorMs, epub3SmilXml: smilLines.join("\n"), epub3AriaHtmlSnippet: htmlLines.join("\n"),
  };
}

// ---------------------------------------------------------------------------
// 2. 세로 웹툰 → JIS B5 / A5 단행본 스프레드 자동 조판 엔진
// ---------------------------------------------------------------------------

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
  readonly trimWidthPx: number;
  readonly trimHeightPx: number;
  readonly fullWidthWithBleedPx: number;
  readonly fullHeightWithBleedPx: number;
  readonly gutterInsideMm: number;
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

function checkSinglePageBalloons(
  pageNumber: number,
  side: TankobonPageSide,
  metrics: TankobonTrimMetrics,
  panel: PlacedTankobonPanel,
  cut: VerticalWebtoonCutForPrint,
  warnings: SpineBalloonIntrusionWarning[],
): void {
  const gutter = metrics.gutterInsideMm;
  for (const b of cut.balloons ?? []) {
    const bLeft = panel.xMm + b.normX * panel.widthMm;
    const bRight = bLeft + b.normWidth * panel.widthMm;
    const intrusion =
      side === "left"
        ? bRight - (metrics.trimWidthMm - gutter)
        : gutter - bLeft;
    if (intrusion > 0.01) {
      const intrusionMm = roundMm(intrusion);
      warnings.push({
        pageNumber, cutId: cut.cutId, balloonId: b.balloonId, textPreview: b.textPreview,
        severity: intrusionMm >= 4 ? "error" : "warning", intrusionMm,
        messageKo: `${pageNumber}쪽(${side === "left" ? "좌면" : "우면"}) 말풍선 "${b.textPreview}"이(가) 안쪽 제본 여백(${gutter}mm)을 ${intrusionMm}mm 침범했습니다.`,
      });
    }
  }
}

function checkDoubleSpreadBalloons(
  startPageNum: number,
  metrics: TankobonTrimMetrics,
  spreadWidthMm: number,
  panelXMm: number,
  panelWidthMm: number,
  cut: VerticalWebtoonCutForPrint,
  warnings: SpineBalloonIntrusionWarning[],
): void {
  const centerFold = spreadWidthMm / 2;
  const dangerStart = centerFold - metrics.gutterInsideMm;
  const dangerEnd = centerFold + metrics.gutterInsideMm;
  for (const b of cut.balloons ?? []) {
    const bLeft = panelXMm + b.normX * panelWidthMm;
    const bRight = bLeft + b.normWidth * panelWidthMm;
    const overlap = Math.min(bRight, dangerEnd) - Math.max(bLeft, dangerStart);
    if (overlap > 0.01) {
      const intrusionMm = roundMm(overlap);
      warnings.push({
        pageNumber: startPageNum, cutId: cut.cutId, balloonId: b.balloonId, textPreview: b.textPreview,
        severity: "error", intrusionMm,
        messageKo: `${startPageNum}~${startPageNum + 1}쪽 양면 스프레드 말풍선 "${b.textPreview}"이(가) 중앙 제본선(±${metrics.gutterInsideMm}mm)을 ${intrusionMm}mm 침범했습니다.`,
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
  const trimMetrics: TankobonTrimMetrics = {
    preset, trimWidthMm: dims.w, trimHeightMm: dims.h, bleedMm, fullWidthWithBleedMm, fullHeightWithBleedMm, dpi: 300,
    trimWidthPx: mmTo300DpiPx(dims.w), trimHeightPx: mmTo300DpiPx(dims.h),
    fullWidthWithBleedPx: mmTo300DpiPx(fullWidthWithBleedMm), fullHeightWithBleedPx: mmTo300DpiPx(fullHeightWithBleedMm),
    gutterInsideMm, marginOutsideMm, marginTopMm, marginBottomMm,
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
      const startSafe = computePageSafeArea(trimMetrics, startSide);
      const partnerSafe = computePageSafeArea(trimMetrics, partnerSide);
      const spreadWidthMm = roundMm(trimMetrics.trimWidthMm * 2);
      const spreadPanelX = trimMetrics.marginOutsideMm;
      const spreadPanelW = roundMm(spreadWidthMm - trimMetrics.marginOutsideMm * 2);

      checkDoubleSpreadBalloons(startNum, trimMetrics, spreadWidthMm, spreadPanelX, spreadPanelW, cut, spineIntrusionWarnings);
      pages.push(
        {
          pageNumber: startNum, side: startSide, isDoubleSpreadStart: true, isDoubleSpreadContinuation: false,
          isBlankBreathingPage: false, spreadPartnerPageNumber: partnerNum, safeAreaMm: startSafe,
          panels: [{ cutId: cut.cutId, title: `${cut.title} (양면 스프레드 1/2)`, readingSequenceOnPage: 1, xMm: spreadPanelX, yMm: startSafe.yMinMm, widthMm: spreadPanelW, heightMm: startSafe.heightMm, spansDoubleSpread: true }],
        },
        {
          pageNumber: partnerNum, side: partnerSide, isDoubleSpreadStart: false, isDoubleSpreadContinuation: true,
          isBlankBreathingPage: false, spreadPartnerPageNumber: startNum, safeAreaMm: partnerSafe,
          panels: [{ cutId: cut.cutId, title: `${cut.title} (양면 스프레드 2/2)`, readingSequenceOnPage: 1, xMm: 0, yMm: partnerSafe.yMinMm, widthMm: roundMm(trimMetrics.trimWidthMm - trimMetrics.marginOutsideMm), heightMm: partnerSafe.heightMm, spansDoubleSpread: true }],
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
