/**
 * 모바일 세로 스크롤 독자(기본 390×844) 읽기 리듬 심전도 분석 엔진.
 *
 * 컷별 여백 간격, 대사 길이(45자 초과 과밀), 720px/800px 웹툰 슬라이스 분할선 걸침 위험을
 * 계산해 스크롤 리듬 진폭(0..100)과 컷 점프 Y 좌표를 산출한다.
 */

export type ReaderRhythmStatus = "balanced" | "crowded" | "too-sparse" | "seam-risk";

export interface ReaderRhythmCutInput {
  readonly id: string;
  readonly cutNumber: number;
  readonly title?: string;
  /** 원본 세로 높이(px) */
  readonly heightPx: number;
  /** 다음 컷까지의 여백(px) */
  readonly blankSpaceAfterPx: number;
  /** 해당 컷 내 대사 전체 문자열 */
  readonly dialogueText?: string;
  /** 말풍선 개수 */
  readonly speechBubbleCount?: number;
  /** 선화/배경 시각 밀도 (0..1) */
  readonly visualDensity?: number;
  /** 원본 캔버스 폭(px). 기본 800px */
  readonly sourceWidthPx?: number;
}

export interface ReaderRhythmCutPoint {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly title: string;
  readonly pacingAmplitude: number;
  readonly status: ReaderRhythmStatus;
  readonly statusLabelKo: string;
  readonly dialogueCharCount: number;
  readonly scaledHeightPx: number;
  readonly scaledBlankAfterPx: number;
  readonly jumpYOffset: number;
  readonly crossesSeam720: boolean;
  readonly crossesSeam800: boolean;
  readonly issueReasonKo: string | null;
}

export interface MobileReaderRhythmAnalysis {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly totalScrollHeightPx: number;
  readonly estimatedReadSeconds: number;
  readonly overallScore: number;
  readonly averageAmplitude: number;
  readonly balancedCount: number;
  readonly crowdedCount: number;
  readonly tooSparseCount: number;
  readonly seamRiskCount: number;
  readonly points: readonly ReaderRhythmCutPoint[];
}

export const READER_DIALOGUE_CROWDED_CHARS = 45;
export const READER_SLICE_HEIGHT_720 = 720;
export const READER_SLICE_HEIGHT_800 = 800;

function crossesSliceBoundary(startPx: number, endPx: number, sliceHeightPx: number): boolean {
  if (endPx <= startPx || sliceHeightPx <= 0) return false;
  const startSlice = Math.floor((startPx + 8) / sliceHeightPx);
  const endSlice = Math.floor((endPx - 8) / sliceHeightPx);
  return endSlice > startSlice;
}

function statusLabel(status: ReaderRhythmStatus): string {
  switch (status) {
    case "balanced":
      return "리듬 균형";
    case "crowded":
      return "대사·여백 과밀";
    case "too-sparse":
      return "공백 과다";
    case "seam-risk":
      return "720/800px 절단선 위험";
  }
}

/**
 * 390×844 모바일 독자 뷰 기준으로 컷 배열의 스크롤 리듬 진폭, 상태, 절단선 걸침, Y 점프 좌표를 분석한다.
 */
export function analyzeMobileReaderRhythm(
  cuts: readonly ReaderRhythmCutInput[],
  viewportWidth = 390,
  viewportHeight = 844,
): MobileReaderRhythmAnalysis {
  const safeWidth = Math.max(240, Math.round(viewportWidth));
  const safeHeight = Math.max(480, Math.round(viewportHeight));

  let cursorMobileY = 0;
  let cursorSourceY = 0;
  let balancedCount = 0;
  let crowdedCount = 0;
  let tooSparseCount = 0;
  let seamRiskCount = 0;

  const points: ReaderRhythmCutPoint[] = cuts.map((cut) => {
    const sourceWidth = Math.max(320, cut.sourceWidthPx ?? 800);
    const scale = safeWidth / sourceWidth;
    const rawHeight = Math.max(120, cut.heightPx);
    const rawBlank = Math.max(0, cut.blankSpaceAfterPx);
    const scaledHeightPx = Math.round(rawHeight * scale);
    const scaledBlankAfterPx = Math.round(rawBlank * scale);

    const dialogue = (cut.dialogueText ?? "").trim();
    const dialogueCharCount = dialogue.length;
    const bubbleCount = Math.max(0, cut.speechBubbleCount ?? (dialogueCharCount > 0 ? 1 : 0));
    const density = Math.max(0.05, Math.min(1, cut.visualDensity ?? 0.52));

    const sourceStart = cursorSourceY;
    const sourceEnd = sourceStart + rawHeight;
    // 말풍선·주피사체 중심이 720px 또는 800px 웹툰 슬라이스 절단선을 통과할 때 seam-risk 판정
    const crossesSeam720 =
      crossesSliceBoundary(sourceStart, sourceEnd, READER_SLICE_HEIGHT_720) &&
      (dialogueCharCount > 0 || rawHeight < READER_SLICE_HEIGHT_720);
    const crossesSeam800 =
      crossesSliceBoundary(sourceStart, sourceEnd, READER_SLICE_HEIGHT_800) &&
      (dialogueCharCount > 0 || rawHeight < READER_SLICE_HEIGHT_800);

    const isCrowded =
      dialogueCharCount > READER_DIALOGUE_CROWDED_CHARS ||
      rawBlank < 70 ||
      (bubbleCount >= 3 && scaledHeightPx < safeHeight * 0.48);
    const isTooSparse =
      rawBlank > 520 ||
      (scaledBlankAfterPx > safeHeight * 0.72 && dialogueCharCount === 0);

    let status: ReaderRhythmStatus = "balanced";
    let issueReasonKo: string | null = null;

    if (crossesSeam720 || crossesSeam800) {
      status = "seam-risk";
      seamRiskCount += 1;
      const seams = [
        crossesSeam720 ? "720px" : null,
        crossesSeam800 ? "800px" : null,
      ]
        .filter(Boolean)
        .join("·");
      issueReasonKo = `${seams} 세로 슬라이스 절단선과 대사·초점이 겹쳐요.`;
    } else if (isCrowded) {
      status = "crowded";
      crowdedCount += 1;
      issueReasonKo =
        dialogueCharCount > READER_DIALOGUE_CROWDED_CHARS
          ? `대사 ${dialogueCharCount}자로 45자 권장 한도를 넘었어요.`
          : `컷 여백(${rawBlank}px)이 좁아 시선이 답답해요.`;
    } else if (isTooSparse) {
      status = "too-sparse";
      tooSparseCount += 1;
      issueReasonKo = `다음 컷까지 여백(${rawBlank}px)이 길어 몰입이 끊길 수 있어요.`;
    } else {
      balancedCount += 1;
    }

    const dialogueLoad = Math.min(1, dialogueCharCount / 55);
    const spacingRelief = Math.min(1, rawBlank / 320);
    const rawAmplitude =
      26 +
      density * 34 +
      dialogueLoad * 28 -
      spacingRelief * 16 +
      (status === "crowded" ? 18 : status === "too-sparse" ? -14 : 0);
    const pacingAmplitude = Math.max(8, Math.min(100, Math.round(rawAmplitude)));

    const jumpYOffset = cursorMobileY;
    cursorMobileY += scaledHeightPx + scaledBlankAfterPx;
    cursorSourceY += rawHeight + rawBlank;

    return {
      cutId: cut.id,
      cutNumber: cut.cutNumber,
      title: cut.title?.trim() || `${cut.cutNumber}컷`,
      pacingAmplitude,
      status,
      statusLabelKo: statusLabel(status),
      dialogueCharCount,
      scaledHeightPx,
      scaledBlankAfterPx,
      jumpYOffset,
      crossesSeam720,
      crossesSeam800,
      issueReasonKo,
    };
  });

  const total = Math.max(1, points.length);
  const averageAmplitude = Math.round(
    points.reduce((sum, p) => sum + p.pacingAmplitude, 0) / total,
  );
  const penalty = crowdedCount * 9 + tooSparseCount * 7 + seamRiskCount * 12;
  const overallScore = points.length === 0 ? 100 : Math.max(12, 100 - Math.round((penalty / total) * 4));
  const totalScrollHeightPx = cursorMobileY;
  const totalDialogueChars = points.reduce((sum, p) => sum + p.dialogueCharCount, 0);
  const estimatedReadSeconds = Math.max(
    5,
    Math.round(totalScrollHeightPx / 340 + totalDialogueChars / 14),
  );

  return {
    viewportWidth: safeWidth,
    viewportHeight: safeHeight,
    totalScrollHeightPx,
    estimatedReadSeconds,
    overallScore,
    averageAmplitude,
    balancedCount,
    crowdedCount,
    tooSparseCount,
    seamRiskCount,
    points,
  };
}
