/**
 * 375px 모바일 웹툰 가독성 프리플라이트(WCAG 2.1 AAA 명암비 >= 7.0 · 대사 글자 수 · 예상 열람 시간) ·
 * 스마트 세로 원고 여백 안전 분할(컷·말풍선 관통 0건 보장) · 상업 출고 Rights BOM 검증 엔진.
 */
import type { RgbByte } from "./story-cut-pixel-kernels";
import type { PlotrCutCard, PlotrCutDialogue, PlotrDocumentState } from "./story-beat-types";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";

export const WEBTOON_STRIP_WIDTH_PX = 690;
export const MOBILE_BUBBLE_OPTIMAL_MAX_CHARS = 44;

export interface WebtoonStripPanelSpan {
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly topY: number;
  readonly bottomY: number;
  readonly heightPx: number;
}

export interface WebtoonSmartSliceChunk {
  readonly sliceIndex: number;
  readonly startY: number;
  readonly endY: number;
  readonly heightPx: number;
  readonly cutIds: readonly string[];
}

export interface DenseBubbleWarning {
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly dialogueId: string;
  readonly charCount: number;
}

export interface WebtoonMobilePreflightReport {
  readonly stripWidthPx: number;
  readonly totalStripHeightPx: number;
  readonly gutterPx: number;
  readonly bubbleContrastRatio: number;
  readonly wcagAaaPassed: boolean;
  readonly denseBubbles: readonly DenseBubbleWarning[];
  readonly estimatedReadTimeSec: number;
  readonly panelSpans: readonly WebtoonStripPanelSpan[];
  readonly slices: readonly WebtoonSmartSliceChunk[];
  readonly midPanelViolationCount: number;
  readonly rightsBomClean: boolean;
  readonly rightsBomIssues: readonly string[];
  readonly summaryKo: string;
}

/** WCAG 2.1 상대 휘도 명암비 (1.0 ~ 21.0) 계산. */
export function computeWcagContrastRatio(fg: RgbByte, bg: RgbByte): number {
  const lumA = 0.2126 * srgbByteToLinear(fg.r) + 0.7152 * srgbByteToLinear(fg.g) + 0.0722 * srgbByteToLinear(fg.b);
  const lumB = 0.2126 * srgbByteToLinear(bg.r) + 0.7152 * srgbByteToLinear(bg.g) + 0.0722 * srgbByteToLinear(bg.b);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function estimateCutStripHeightPx(cut: PlotrCutCard): number {
  if (cut.panelType === "establishing" || cut.panelType === "scroll-action") return 920;
  if (cut.panelType === "eye-closeup" || cut.framingPreset === "closeup") return 560;
  if (cut.panelType === "montage") return 840;
  return 740;
}

/**
 * 컷과 말풍선을 절대 가로지르지 않고 반드시 컷 사이 여백(Gutter) 중앙에서만 자르는
 * 스마트 세로 원고 슬라이스 좌표를 계산한다.
 */
export function computeSmartGutterSlices(
  cuts: readonly PlotrCutCard[],
  options?: { readonly gutterPx?: number; readonly targetSliceHeightPx?: number },
): {
  readonly totalStripHeightPx: number;
  readonly panelSpans: readonly WebtoonStripPanelSpan[];
  readonly slices: readonly WebtoonSmartSliceChunk[];
  readonly midPanelViolationCount: number;
} {
  const gutterPx = Math.max(32, Math.min(240, Math.round(options?.gutterPx ?? 84)));
  const targetH = Math.max(800, Math.min(4000, Math.round(options?.targetSliceHeightPx ?? 1380)));

  if (cuts.length === 0) {
    return { totalStripHeightPx: 0, panelSpans: [], slices: [], midPanelViolationCount: 0 };
  }

  const panelSpans: WebtoonStripPanelSpan[] = [];
  let cursorY = Math.round(gutterPx * 0.5);
  for (const cut of cuts) {
    const h = estimateCutStripHeightPx(cut);
    panelSpans.push({
      cutId: cut.id,
      sceneTitle: cut.sceneTitle,
      topY: cursorY,
      bottomY: cursorY + h,
      heightPx: h,
    });
    cursorY += h + gutterPx;
  }
  const totalStripHeightPx = Math.max(cursorY - Math.round(gutterPx * 0.5), 1);

  const slices: WebtoonSmartSliceChunk[] = [];
  let sliceStartY = 0;
  let currentCutIds: string[] = [];

  for (let i = 0; i < panelSpans.length; i += 1) {
    const span = panelSpans[i]!;
    const nextSpan = panelSpans[i + 1];
    currentCutIds.push(span.cutId);

    const gutterMidAfterSpan = nextSpan
      ? Math.round((span.bottomY + nextSpan.topY) * 0.5)
      : totalStripHeightPx;

    const wouldOverflowNext =
      nextSpan !== undefined && nextSpan.bottomY - sliceStartY > targetH && currentCutIds.length > 0;

    if (!nextSpan || wouldOverflowNext) {
      slices.push({
        sliceIndex: slices.length + 1,
        startY: sliceStartY,
        endY: gutterMidAfterSpan,
        heightPx: gutterMidAfterSpan - sliceStartY,
        cutIds: [...currentCutIds],
      });
      sliceStartY = gutterMidAfterSpan;
      currentCutIds = [];
    }
  }

  let midPanelViolationCount = 0;
  for (const sl of slices) {
    for (const sp of panelSpans) {
      if (sl.endY > sp.topY && sl.endY < sp.bottomY) {
        midPanelViolationCount += 1;
      }
    }
  }

  return { totalStripHeightPx, panelSpans, slices, midPanelViolationCount };
}

/**
 * 375px 모바일 웹툰 출고 전 명암비(AAA >= 7.0), 말풍선 글자 밀도, 스마트 여백 분할, Rights BOM을 전수 점검한다.
 */
export function auditWebtoonMobilePreflight(
  doc: PlotrDocumentState,
  options?: {
    readonly bubbleTextRgb?: RgbByte;
    readonly bubbleFillRgb?: RgbByte;
    readonly gutterPx?: number;
    readonly targetSliceHeightPx?: number;
  },
): WebtoonMobilePreflightReport {
  const bubbleText = options?.bubbleTextRgb ?? { r: 19, g: 22, b: 32 };
  const bubbleFill = options?.bubbleFillRgb ?? { r: 252, g: 252, b: 254 };
  const bubbleContrastRatio = computeWcagContrastRatio(bubbleText, bubbleFill);
  const wcagAaaPassed = bubbleContrastRatio >= 7.0;

  const denseBubbles: DenseBubbleWarning[] = [];
  let totalSyllables = 0;
  for (const cut of doc.cuts) {
    for (const dlg of cut.dialogues) {
      const len = dlg.text.trim().length;
      totalSyllables += len;
      if (len > MOBILE_BUBBLE_OPTIMAL_MAX_CHARS) {
        denseBubbles.push({
          cutId: cut.id,
          sceneTitle: cut.sceneTitle,
          dialogueId: dlg.id,
          charCount: len,
        });
      }
    }
  }

  const estimatedReadTimeSec = Math.max(
    1,
    Math.round(doc.cuts.length * 1.6 + totalSyllables / 7.5),
  );

  const { totalStripHeightPx, panelSpans, slices, midPanelViolationCount } = computeSmartGutterSlices(
    doc.cuts,
    options,
  );

  const rightsBomIssues: string[] = [];
  for (const cut of doc.cuts) {
    const modelTag = `${cut.generatedImage?.model ?? ""} ${cut.generatedImage?.provider ?? ""}`;
    if (/\b(?:NC|NonCommercial|GPL-3|BY-NC)\b/iu.test(modelTag)) {
      rightsBomIssues.push(`${cut.sceneTitle}: 비상업·GPL 출처 표기 감지`);
    }
  }
  for (const asset of doc.assets) {
    if (/\b(?:NC|NonCommercial|BY-NC)\b/iu.test(asset.costumeOrMaterial)) {
      rightsBomIssues.push(`${asset.name}: 소재 비상업 라이선스 주의`);
    }
  }
  const rightsBomClean = rightsBomIssues.length === 0;

  const summaryKo =
    doc.cuts.length === 0
      ? "컷을 먼저 생성하면 모바일 가독성과 안전 분할 좌표를 계산해요."
      : `모바일 ${WEBTOON_STRIP_WIDTH_PX}×${totalStripHeightPx.toLocaleString()}px (${slices.length}장 여백 분할 · 관통 ${midPanelViolationCount}건) · 명암비 ${bubbleContrastRatio}:1(${wcagAaaPassed ? "AAA 통과" : "보정 필요"}) · 긴 말풍선 ${denseBubbles.length}건`;

  return {
    stripWidthPx: WEBTOON_STRIP_WIDTH_PX,
    totalStripHeightPx,
    gutterPx: options?.gutterPx ?? 84,
    bubbleContrastRatio,
    wcagAaaPassed,
    denseBubbles,
    estimatedReadTimeSec,
    panelSpans,
    slices,
    midPanelViolationCount,
    rightsBomClean,
    rightsBomIssues,
    summaryKo,
  };
}

function splitKoreanSentenceNaturalMidpoint(text: string): readonly [string, string] | null {
  const clean = text.trim();
  if (clean.length <= MOBILE_BUBBLE_OPTIMAL_MAX_CHARS) return null;
  const mid = Math.floor(clean.length * 0.5);
  let bestPos = -1;
  let bestDist = Infinity;

  for (let i = 10; i < clean.length - 10; i += 1) {
    const ch = clean[i];
    const nextCh = clean[i + 1];
    const isPunct = (ch === "." || ch === "?" || ch === "!" || ch === "," || ch === "…") && nextCh === " ";
    const isSpace = ch === " ";
    if (isPunct || isSpace) {
      const weightDist = Math.abs(i - mid) - (isPunct ? 8 : 0);
      if (weightDist < bestDist) {
        bestDist = weightDist;
        bestPos = isPunct ? i + 1 : i;
      }
    }
  }
  if (bestPos < 0) bestPos = mid;
  const head = clean.slice(0, bestPos).trim();
  const tail = clean.slice(bestPos).trim();
  if (!head || !tail) return null;
  return [head, tail];
}

/**
 * 375px 모바일에서 한눈에 읽기 버거운 긴 말풍선(> 44자)을 한국어 어절·문장부호 호흡 단위로 2개 말풍선으로 자동 분할한다.
 * 원본 `scriptSource` 대사는 그대로 보존해 언제든 복원할 수 있다.
 */
export function autoSplitDenseCutDialoguesForMobile(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly splitCount: number;
} {
  let splitCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    let changed = false;
    const nextDialogues: PlotrCutDialogue[] = [];
    for (const dlg of cut.dialogues) {
      const pair = splitKoreanSentenceNaturalMidpoint(dlg.text);
      if (!pair) {
        nextDialogues.push(dlg);
        continue;
      }
      changed = true;
      splitCount += 1;
      nextDialogues.push(
        { ...dlg, id: `${dlg.id}-p1`, text: pair[0] },
        { ...dlg, id: `${dlg.id}-p2`, text: pair[1] },
      );
    }
    if (!changed) return cut;
    return {
      ...cut,
      scriptSource: cut.scriptSource ?? {
        actionSummary: cut.actionSummary,
        dialogues: cut.dialogues,
      },
      dialogues: nextDialogues,
    };
  });

  return {
    nextDocument: splitCount > 0 ? { ...doc, cuts: nextCuts } : doc,
    splitCount,
  };
}
