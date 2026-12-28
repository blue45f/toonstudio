/**
 * 스크롤 리듬 색띠 미니맵과 효과음 리듬 색띠의 순수 시각화 모델.
 *
 * 판정 문구를 생성하지 않고 컷 길이·간격·대사 비율·구간 위치·자기 평균 대비 배율만
 * 결정론적으로 정규화해 UI 컴포넌트가 색·패턴·길이·수치 라벨을 함께 렌더링하게 한다.
 */

import {
  STUDIO_SCROLL_RHYTHM_SFX_DENSE_PER_SCREEN,
  type ScrollRhythmEpisodeReport,
  type StudioScrollRhythmAnalysis,
} from "./studio-scroll-rhythm";

export type ScrollRhythmCutBandKind = "silent" | "dialogue" | "above-average";
export type ScrollRhythmSegmentKind = "dialogue-above-average" | "empty-run";

export interface ScrollRhythmMinimapCutItem {
  readonly shotId: string;
  readonly beatId: string;
  readonly cutNumber: number;
  readonly bandKind: ScrollRhythmCutBandKind;
  readonly segmentMarker: ScrollRhythmSegmentKind | null;
  readonly dialogueRatio: number;
  readonly dialogueFillPercent: number;
  readonly dialogueRatioVsEpisodeMean: number | null;
  readonly heightPx: number;
  readonly gapAfterPx: number;
  readonly totalPx: number;
  readonly widthWeight: number;
  readonly widthSharePercent: number;
  readonly gapSharePercent: number;
  readonly showInlineCutNumber: boolean;
}

export interface ScrollRhythmJumpSegmentItem {
  readonly key: string;
  readonly kind: ScrollRhythmSegmentKind;
  readonly beatId: string;
  readonly startCutNumber: number;
  readonly endCutNumber: number;
  readonly rangeLabel: string;
  readonly cutCount: number;
  readonly totalPx: number;
  readonly widthSharePercent: number;
  readonly dialogueRatioMean: number | null;
  readonly dialogueRatioVsEpisodeMean: number | null;
}

export interface ScrollRhythmMinimapModel {
  readonly cuts: readonly ScrollRhythmMinimapCutItem[];
  readonly jumpItems: readonly ScrollRhythmJumpSegmentItem[];
  readonly totalPx: number;
}

export type ScrollRhythmSfxBandKind = "silent" | "present" | "dense";

export interface ScrollRhythmSfxMinimapItem {
  readonly pageId: string;
  readonly pageNumber: number;
  readonly bandKind: ScrollRhythmSfxBandKind;
  readonly sfxCount: number;
  readonly sfxPerScreen: number;
  readonly longestSfxGapScreens: number;
  readonly canvasHeight: number;
  readonly widthWeight: number;
  readonly widthSharePercent: number;
  readonly fillPercent: number;
  readonly showInlinePageNumber: boolean;
}

export interface ScrollRhythmSfxMinimapModel {
  readonly pages: readonly ScrollRhythmSfxMinimapItem[];
  readonly densePages: readonly ScrollRhythmSfxMinimapItem[];
  readonly totalHeightPx: number;
}

const DIALOGUE_FILL_BASELINE_MAX = 0.42;
const MIN_NONZERO_FILL_PERCENT = 12;
const MIN_SFX_NONZERO_FILL_PERCENT = 14;
const INLINE_LABEL_MIN_WIDTH_SHARE_PERCENT = 14;
const MAX_GAP_VISUAL_SHARE_PERCENT = 50;
const MIN_GAP_VISUAL_SHARE_PERCENT = 6;

export function formatScrollRhythmPercent(ratio: number | null): string {
  return ratio === null || !Number.isFinite(ratio) ? "—" : `${Math.round(ratio * 100)}%`;
}

export function formatScrollRhythmMultiplier(ratio: number | null): string {
  return ratio === null || !Number.isFinite(ratio) ? "—" : `${ratio.toFixed(1)}배`;
}

export function formatScrollRhythmPixels(px: number | null): string {
  return px === null || !Number.isFinite(px) ? "—" : `${Math.round(px).toLocaleString()}px`;
}

export function formatCutRangeLabel(startCut: number, endCut: number): string {
  return startCut === endCut ? `${startCut}컷` : `${startCut}–${endCut}컷`;
}

export function scrollRhythmBandKindLabel(kind: ScrollRhythmCutBandKind): string {
  if (kind === "silent") return "무대사";
  if (kind === "above-average") return "대사 평균 초과";
  return "대사 컷";
}

export function scrollRhythmSfxBandKindLabel(kind: ScrollRhythmSfxBandKind): string {
  if (kind === "silent") return "효과음 없음";
  if (kind === "dense") return `화면당 ${STUDIO_SCROLL_RHYTHM_SFX_DENSE_PER_SCREEN}개 초과`;
  return "효과음 있음";
}

export function buildScrollRhythmMinimap(
  episode: ScrollRhythmEpisodeReport,
): ScrollRhythmMinimapModel {
  if (episode.shots.length === 0) {
    return {
      cuts: Object.freeze([]),
      jumpItems: Object.freeze([]),
      totalPx: 0,
    };
  }

  const firstShot = episode.shots[0];
  const minOrder = episode.shots.reduce(
    (min, shot) => Math.min(min, shot.order),
    firstShot ? firstShot.order : 0,
  );
  const orderOffset = minOrder <= 0 ? 1 - minOrder : 0;

  const totalWeight = episode.shots.reduce(
    (sum, shot) => sum + Math.max(1, Math.max(0, shot.totalPx)),
    0,
  );
  const totalPx = episode.shots.reduce((sum, shot) => sum + Math.max(0, shot.totalPx), 0);
  const maxDialogueRatio = episode.shots.reduce(
    (max, shot) => Math.max(max, Math.max(0, shot.dialogueRatio)),
    0,
  );
  const fillCeiling = Math.max(DIALOGUE_FILL_BASELINE_MAX, maxDialogueRatio);
  const meanDialogueRatio = episode.meanDialogueRatio;

  const aboveAverageSegments = episode.segments.filter((segment) =>
    segment.markers.includes("dialogue-above-average"),
  );

  const cuts: ScrollRhythmMinimapCutItem[] = episode.shots.map((shot) => {
    const safeHeightPx = Math.max(0, shot.heightPx);
    const safeGapPx = Math.max(0, shot.gapAfterPx);
    const safeTotalPx = Math.max(0, shot.totalPx);
    const widthWeight = Math.max(1, safeTotalPx);
    const widthSharePercent = totalWeight > 0 ? Math.round((widthWeight / totalWeight) * 100) : 0;
    const gapSharePercent =
      safeTotalPx > 0 && safeGapPx > 0
        ? Math.min(
            MAX_GAP_VISUAL_SHARE_PERCENT,
            Math.max(MIN_GAP_VISUAL_SHARE_PERCENT, Math.round((safeGapPx / safeTotalPx) * 100)),
          )
        : 0;

    const inAboveAverageSegment = aboveAverageSegments.some(
      (segment) => shot.order >= segment.startOrder && shot.order <= segment.endOrder,
    );
    const inEmptyRun = episode.emptyRuns.some(
      (run) => shot.order >= run.startOrder && shot.order <= run.endOrder,
    );
    const segmentMarker: ScrollRhythmSegmentKind | null = inAboveAverageSegment
      ? "dialogue-above-average"
      : inEmptyRun
        ? "empty-run"
        : null;

    const isAboveAverage =
      !shot.emptyCut &&
      (inAboveAverageSegment ||
        (meanDialogueRatio !== null &&
          meanDialogueRatio > 0 &&
          shot.dialogueRatio > meanDialogueRatio));

    const bandKind: ScrollRhythmCutBandKind = shot.emptyCut
      ? "silent"
      : isAboveAverage
        ? "above-average"
        : "dialogue";

    const safeDialogueRatio = Math.max(0, shot.dialogueRatio);
    const dialogueFillPercent =
      shot.emptyCut || safeDialogueRatio <= 0
        ? 0
        : Math.max(
            MIN_NONZERO_FILL_PERCENT,
            Math.min(100, Math.round((safeDialogueRatio / fillCeiling) * 100)),
          );

    const dialogueRatioVsEpisodeMean =
      meanDialogueRatio !== null && meanDialogueRatio > 0
        ? safeDialogueRatio / meanDialogueRatio
        : null;

    return Object.freeze({
      shotId: shot.shotId,
      beatId: shot.beatId,
      cutNumber: shot.order + orderOffset,
      bandKind,
      segmentMarker,
      dialogueRatio: safeDialogueRatio,
      dialogueFillPercent,
      dialogueRatioVsEpisodeMean,
      heightPx: safeHeightPx,
      gapAfterPx: safeGapPx,
      totalPx: safeTotalPx,
      widthWeight,
      widthSharePercent,
      gapSharePercent,
      showInlineCutNumber: widthSharePercent >= INLINE_LABEL_MIN_WIDTH_SHARE_PERCENT,
    });
  });

  const jumpItems: ScrollRhythmJumpSegmentItem[] = [];

  for (const segment of aboveAverageSegments) {
    const firstBeatId = segment.beatIds[0];
    if (!firstBeatId) continue;
    const startCutNumber = segment.startOrder + orderOffset;
    const endCutNumber = segment.endOrder + orderOffset;
    const safeTotalPx = Math.max(0, segment.totalPx);
    jumpItems.push(
      Object.freeze({
        key: `dialogue:${segment.id}`,
        kind: "dialogue-above-average" as const,
        beatId: firstBeatId,
        startCutNumber,
        endCutNumber,
        rangeLabel: formatCutRangeLabel(startCutNumber, endCutNumber),
        cutCount: segment.beatIds.length,
        totalPx: safeTotalPx,
        widthSharePercent: totalPx > 0 ? Math.round((safeTotalPx / totalPx) * 100) : 0,
        dialogueRatioMean: segment.dialogueRatioMean,
        dialogueRatioVsEpisodeMean: segment.dialogueRatioVsEpisodeMean,
      }),
    );
  }

  for (const run of episode.emptyRuns) {
    const firstBeatId = run.beatIds[0];
    if (!firstBeatId) continue;
    const startCutNumber = run.startOrder + orderOffset;
    const endCutNumber = run.endOrder + orderOffset;
    const runTotalPx = episode.shots
      .filter((shot) => shot.order >= run.startOrder && shot.order <= run.endOrder)
      .reduce((sum, shot) => sum + Math.max(0, shot.totalPx), 0);
    jumpItems.push(
      Object.freeze({
        key: `empty:${run.startOrder}`,
        kind: "empty-run" as const,
        beatId: firstBeatId,
        startCutNumber,
        endCutNumber,
        rangeLabel: formatCutRangeLabel(startCutNumber, endCutNumber),
        cutCount: run.length,
        totalPx: runTotalPx,
        widthSharePercent: totalPx > 0 ? Math.round((runTotalPx / totalPx) * 100) : 0,
        dialogueRatioMean: null,
        dialogueRatioVsEpisodeMean: null,
      }),
    );
  }

  jumpItems.sort(
    (left, right) =>
      left.startCutNumber - right.startCutNumber || left.endCutNumber - right.endCutNumber,
  );

  return {
    cuts: Object.freeze(cuts),
    jumpItems: Object.freeze(jumpItems),
    totalPx,
  };
}

export function buildScrollRhythmSfxMinimap(
  analysis: StudioScrollRhythmAnalysis,
): ScrollRhythmSfxMinimapModel {
  if (analysis.pages.length === 0) {
    return {
      pages: Object.freeze([]),
      densePages: Object.freeze([]),
      totalHeightPx: 0,
    };
  }

  const totalWeight = analysis.pages.reduce(
    (sum, page) => sum + Math.max(1, Math.max(0, page.canvasHeight)),
    0,
  );
  const totalHeightPx = analysis.pages.reduce(
    (sum, page) => sum + Math.max(0, page.canvasHeight),
    0,
  );
  const maxSfxPerScreen = analysis.pages.reduce(
    (max, page) => Math.max(max, Math.max(0, page.sfxPerScreen)),
    0,
  );

  const pages: ScrollRhythmSfxMinimapItem[] = analysis.pages.map((page, index) => {
    const safeHeight = Math.max(0, page.canvasHeight);
    const widthWeight = Math.max(1, safeHeight);
    const widthSharePercent = totalWeight > 0 ? Math.round((widthWeight / totalWeight) * 100) : 0;
    const bandKind: ScrollRhythmSfxBandKind =
      page.sfxCount <= 0
        ? "silent"
        : page.sfxPerScreen > STUDIO_SCROLL_RHYTHM_SFX_DENSE_PER_SCREEN
          ? "dense"
          : "present";
    const fillPercent =
      page.sfxCount > 0 && maxSfxPerScreen > 0
        ? Math.max(
            MIN_SFX_NONZERO_FILL_PERCENT,
            Math.min(100, Math.round((page.sfxPerScreen / maxSfxPerScreen) * 100)),
          )
        : 0;

    return Object.freeze({
      pageId: page.pageId,
      pageNumber: index + 1,
      bandKind,
      sfxCount: page.sfxCount,
      sfxPerScreen: page.sfxPerScreen,
      longestSfxGapScreens: page.longestSfxGapScreens,
      canvasHeight: safeHeight,
      widthWeight,
      widthSharePercent,
      fillPercent,
      showInlinePageNumber: widthSharePercent >= INLINE_LABEL_MIN_WIDTH_SHARE_PERCENT,
    });
  });

  const densePages = pages.filter((page) => page.bandKind === "dense");

  return {
    pages: Object.freeze(pages),
    densePages: Object.freeze(densePages),
    totalHeightPx,
  };
}
