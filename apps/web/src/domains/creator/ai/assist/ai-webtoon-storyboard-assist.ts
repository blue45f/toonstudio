/** AI 아트 디렉터와 번역이 준 결과를 화면에 덧붙일 정보로 바꾼다. AI를 부르지 않는다. */
import type { ArtDirectorReview } from "./assist-art-director";
import type { LocalizeResultView } from "./assist-localize";

export interface ArtDirectorLayerActionItem {
  readonly issueId: string;
  readonly targetLayerId: "background-3d" | "base-flat-color" | "cel-shading-light" | "line-art-ink";
  readonly targetLayerLabelKo: string;
  readonly actionSummaryKo: string;
}

/**
 * AI 아트 디렉터(`ArtDirectorReview`)의 이슈 목록을 리얼드로우(RealDraw) 4레이어 공정별 수정 지시로 매핑한다.
 */
export function mapArtDirectorIssuesToProductionLayers(
  review: Pick<ArtDirectorReview, "issues">,
): readonly ArtDirectorLayerActionItem[] {
  return Object.freeze(
    review.issues.map((issue): ArtDirectorLayerActionItem => {
      if (
        issue.category === "perspective" ||
        issue.category === "composition" ||
        issue.category === "pacing"
      ) {
        return {
          issueId: issue.id,
          targetLayerId: "background-3d",
          targetLayerLabelKo: "L1. 3D·배경 카메라 레이어",
          actionSummaryKo: `[${issue.title}] ${issue.fix}`,
        };
      }
      if (issue.category === "color") {
        return {
          issueId: issue.id,
          targetLayerId: "base-flat-color",
          targetLayerLabelKo: "L2. 밑색 분리 레이어 (Flat ID)",
          actionSummaryKo: `[${issue.title}] ${issue.fix}`,
        };
      }
      if (issue.category === "contrast") {
        return {
          issueId: issue.id,
          targetLayerId: "cel-shading-light",
          targetLayerLabelKo: "L3. 명암·조명 레이어 (Shading & Rim)",
          actionSummaryKo: `[${issue.title}] ${issue.fix}`,
        };
      }
      return {
        issueId: issue.id,
        targetLayerId: "line-art-ink",
        targetLayerLabelKo: "L4. 마스터 선화·식자 레이어",
        actionSummaryKo: `[${issue.title}] ${issue.fix}`,
      };
    }),
  );
}

export interface LocalizeWebtoonBubbleHealth {
  readonly totalLines: number;
  readonly mobileSafeLineCount: number;
  readonly mobileOverflowLineIndices: readonly number[];
  readonly readinessScore: number;
}

/**
 * AI 번역·현지화(`LocalizeResultView`) 결과가 모바일 말풍선 가독성 기준(1말풍선 표시폭 56칸 이내)에 적합한지 평가한다.
 */
export function evaluateLocalizeWebtoonBubbleHealth(
  view: Pick<LocalizeResultView, "lines">,
): LocalizeWebtoonBubbleHealth {
  const totalLines = view.lines.length;
  if (totalLines === 0) {
    return Object.freeze({
      totalLines: 0,
      mobileSafeLineCount: 0,
      mobileOverflowLineIndices: Object.freeze([]),
      readinessScore: 100,
    });
  }
  const mobileOverflowLineIndices: number[] = [];
  for (const line of view.lines) {
    const candidate = line.shorter ?? line.translation;
    if ([...candidate].length > 42) {
      mobileOverflowLineIndices.push(line.index);
    }
  }
  const mobileSafeLineCount = totalLines - mobileOverflowLineIndices.length;
  const readinessScore = Math.max(
    0,
    Math.min(100, Math.round((mobileSafeLineCount / totalLines) * 100)),
  );
  return Object.freeze({
    totalLines,
    mobileSafeLineCount,
    mobileOverflowLineIndices: Object.freeze(mobileOverflowLineIndices),
    readinessScore,
  });
}
