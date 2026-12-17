/**
 * 검수 루브릭 + 작가 자기 점검 — 순수 판정 모델.
 *
 * 회차·컷 검수를 "통과/반려" 한 마디로 끝내지 않고, 항목별 점수와 가중치,
 * 항목별 최소 기준, 전체 통과 기준을 분리해 기록한다. 작가 자기 점검(제출 전
 * 스스로 확인했는지)과 검수자 평가(점수)는 서로 다른 재료라 한쪽이 다른 쪽을
 * 대신하지 않는다 — 자기 점검을 다 했어도 검수 점수가 미달이면 미달이고,
 * 검수 점수가 높아도 자기 점검 기록이 없으면 그 사실이 그대로 남는다.
 *
 * 재료가 없으면 지어내지 않는다: 점수가 없는 항목은 0점이 아니라 "미평가"로
 * 남고, 미평가 항목이 있으면 전체 판정은 통과가 아니라 보류(incomplete)다.
 * 루브릭 자체가 잘못됐으면(중복 id·가중치 0 이하·기준 범위 이탈) 판정하지
 * 않고 invalid-rubric으로 돌려준다.
 */
import type { BilingualLabel } from "../production-labels";

/** 루브릭 항목 하나. weight는 상대 가중치라 합이 1이나 100일 필요가 없다. */
export interface RubricCriterion {
  readonly id: string;
  readonly label: BilingualLabel;
  readonly description?: BilingualLabel;
  /** 상대 가중치. 0보다 커야 한다. */
  readonly weight: number;
  /** 이 항목의 만점. 0보다 커야 한다. */
  readonly maxScore: number;
  /**
   * 항목별 최소 점수. 없으면 전체 통과 비율(passThresholdRatio)을 만점에
   * 곱한 값을 이 항목의 기준으로 쓴다.
   */
  readonly minPassScore?: number;
  /**
   * 필수 항목인지. 필수 항목이 최소 기준에 미달하면 전체 가중 점수가
   * 기준을 넘어도 통과하지 못한다. 기본값은 필수(true)다.
   */
  readonly required?: boolean;
}

export interface ReviewRubric {
  readonly id: string;
  readonly title: BilingualLabel;
  readonly criteria: readonly RubricCriterion[];
  /** 전체 통과 기준: 가중 평균 비율(0 초과 1 이하). 예: 0.8이면 80%. */
  readonly passThresholdRatio: number;
}

/** 작가 자기 점검 기록. 점수가 아니라 "스스로 확인했는지"만 담는다. */
export interface AuthorSelfCheckEntry {
  readonly criterionId: string;
  readonly checked: boolean;
  readonly note?: string;
}

/** 검수자 평가 기록. score가 null이면 아직 평가하지 않은 것이다(0점 아님). */
export interface ReviewerScoreEntry {
  readonly criterionId: string;
  readonly score: number | null;
  readonly comment?: string;
}

export type RubricIssueCode =
  | "empty-criteria"
  | "duplicate-criterion-id"
  | "empty-criterion-id"
  | "non-positive-weight"
  | "non-positive-max-score"
  | "min-pass-out-of-range"
  | "threshold-out-of-range";

export interface RubricIssue {
  readonly code: RubricIssueCode;
  readonly criterionId?: string;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

function isFiniteNumber(value: number): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

/** 루브릭 정의 자체의 오류를 모은다. 빈 배열이면 판정에 쓸 수 있다. */
export function validateReviewRubric(rubric: ReviewRubric): readonly RubricIssue[] {
  const issues: RubricIssue[] = [];
  if (rubric.criteria.length === 0) {
    issues.push({
      code: "empty-criteria",
      detail: { ko: "루브릭 항목이 하나도 없어요.", en: "The rubric has no criteria." },
      detailValues: {},
    });
  }
  if (!isFiniteNumber(rubric.passThresholdRatio) || rubric.passThresholdRatio <= 0 || rubric.passThresholdRatio > 1) {
    issues.push({
      code: "threshold-out-of-range",
      detail: {
        ko: "전체 통과 비율은 0보다 크고 1 이하여야 해요.",
        en: "The pass threshold ratio must be greater than 0 and at most 1.",
      },
      detailValues: {},
    });
  }
  const seen = new Set<string>();
  for (const criterion of rubric.criteria) {
    const name = criterion.label.ko || criterion.id;
    if (!criterion.id.trim()) {
      issues.push({
        code: "empty-criterion-id",
        detail: { ko: "id가 비어 있는 항목이 있어요: {name}", en: "A criterion has an empty id: {name}" },
        detailValues: { name },
      });
    } else if (seen.has(criterion.id)) {
      issues.push({
        code: "duplicate-criterion-id",
        criterionId: criterion.id,
        detail: { ko: "항목 id가 겹쳐요: {criterionId}", en: "Duplicate criterion id: {criterionId}" },
        detailValues: { criterionId: criterion.id },
      });
    }
    seen.add(criterion.id);
    if (!isFiniteNumber(criterion.weight) || criterion.weight <= 0) {
      issues.push({
        code: "non-positive-weight",
        criterionId: criterion.id,
        detail: { ko: "가중치는 0보다 커야 해요: {name}", en: "Weight must be greater than 0: {name}" },
        detailValues: { name },
      });
    }
    if (!isFiniteNumber(criterion.maxScore) || criterion.maxScore <= 0) {
      issues.push({
        code: "non-positive-max-score",
        criterionId: criterion.id,
        detail: { ko: "만점은 0보다 커야 해요: {name}", en: "Max score must be greater than 0: {name}" },
        detailValues: { name },
      });
    } else if (
      criterion.minPassScore !== undefined &&
      (!isFiniteNumber(criterion.minPassScore) || criterion.minPassScore < 0 || criterion.minPassScore > criterion.maxScore)
    ) {
      issues.push({
        code: "min-pass-out-of-range",
        criterionId: criterion.id,
        detail: {
          ko: "항목 최소 점수가 0~만점 범위를 벗어났어요: {name}",
          en: "Minimum pass score is outside 0..max score: {name}",
        },
        detailValues: { name },
      });
    }
  }
  return issues;
}

export function isValidReviewRubric(rubric: ReviewRubric): boolean {
  return validateReviewRubric(rubric).length === 0;
}

/** 항목의 최소 기준 점수. minPassScore가 없으면 전체 통과 비율에서 유도한다. */
export function criterionMinPassScore(rubric: ReviewRubric, criterion: RubricCriterion): number {
  return criterion.minPassScore ?? rubric.passThresholdRatio * criterion.maxScore;
}

export interface RubricCriterionResult {
  readonly criterionId: string;
  readonly label: BilingualLabel;
  readonly required: boolean;
  /** 전체 가중치 합에서 이 항목이 차지하는 비율(0~1). */
  readonly normalizedWeight: number;
  readonly maxScore: number;
  readonly minPassScore: number;
  /** 작가 자기 점검. 기록 자체가 없으면 null(안 했다고 단정하지 않는다). */
  readonly selfChecked: boolean | null;
  readonly selfCheckNote?: string;
  /** 검수자 점수. 미평가면 null. */
  readonly reviewerScore: number | null;
  readonly reviewerComment?: string;
  /** 점수/만점 비율. 미평가면 null. */
  readonly scoreRatio: number | null;
  /** 최소 기준 충족 여부. 미평가면 null. */
  readonly meetsMinimum: boolean | null;
  /** 최소 기준까지 모자란 점수. 충족했거나 미평가면 0 또는 null. */
  readonly shortfall: number | null;
}

export type ReviewVerdict = "pass" | "fail" | "incomplete" | "invalid-rubric";

export interface ReviewRubricEvaluation {
  readonly rubricId: string;
  readonly verdict: ReviewVerdict;
  readonly rubricIssues: readonly RubricIssue[];
  readonly criteria: readonly RubricCriterionResult[];
  /** 평가된 항목만의 가중 평균 비율. 평가된 항목이 없으면 null. */
  readonly weightedScoreRatio: number | null;
  readonly passThresholdRatio: number;
  /** 가중 평균이 전체 기준을 넘었는지. 미평가 항목이 있으면 null(보류). */
  readonly meetsOverallThreshold: boolean | null;
  /** 점수가 최소 기준에 미달한 항목(필수·선택 모두). */
  readonly belowMinimumItems: readonly RubricCriterionResult[];
  /** 그중 통과를 막는 필수 미달 항목. */
  readonly blockingBelowMinimumItems: readonly RubricCriterionResult[];
  /** 아직 검수 점수가 없는 항목 id. */
  readonly unscoredCriterionIds: readonly string[];
  /** 자기 점검 기록이 없거나 checked=false인 항목 id. */
  readonly uncheckedSelfCheckIds: readonly string[];
  /** 자기 점검은 다 끝났는지. 검수 판정과는 별개다. */
  readonly selfCheckComplete: boolean;
  /** 자기 점검은 했다고 했지만 검수에서 미달한 항목 id — 인식 차이 신호. */
  readonly selfCheckedButBelowMinimumIds: readonly string[];
  /** 루브릭에 없는 항목을 가리키는 입력 id(자기 점검·검수 점수 합집합). */
  readonly unknownCriterionIds: readonly string[];
  /** 같은 항목에 두 번 들어온 입력 id. 첫 기록만 쓰고 나머지는 버린다. */
  readonly duplicateInputCriterionIds: readonly string[];
  /** 범위 밖 점수(음수·만점 초과·NaN)를 준 항목 id. 그 점수는 미평가로 취급한다. */
  readonly outOfRangeScoreCriterionIds: readonly string[];
}

export interface ReviewRubricInput {
  readonly selfChecks?: readonly AuthorSelfCheckEntry[];
  readonly reviewerScores?: readonly ReviewerScoreEntry[];
}

function indexEntries<T extends { readonly criterionId: string }>(
  entries: readonly T[],
  knownIds: ReadonlySet<string>,
  unknown: Set<string>,
  duplicates: Set<string>,
): Map<string, T> {
  const byId = new Map<string, T>();
  for (const entry of entries) {
    if (!knownIds.has(entry.criterionId)) {
      unknown.add(entry.criterionId);
      continue;
    }
    if (byId.has(entry.criterionId)) {
      duplicates.add(entry.criterionId);
      continue;
    }
    byId.set(entry.criterionId, entry);
  }
  return byId;
}

/**
 * 루브릭 하나로 자기 점검과 검수 점수를 함께 평가한다. 둘은 분리해서 보고한다:
 * verdict는 검수 점수만으로 정하고, selfCheckComplete는 자기 점검만으로 정한다.
 *
 * 통과 조건(전부 충족): 루브릭 유효, 모든 항목 평가 완료, 가중 평균 비율이
 * 전체 기준 이상, 필수 항목 중 최소 기준 미달 없음. 선택 항목 미달은
 * belowMinimumItems에 남지만 그 자체로 통과를 막지 않는다.
 */
export function evaluateReviewRubric(rubric: ReviewRubric, input: ReviewRubricInput): ReviewRubricEvaluation {
  const rubricIssues = validateReviewRubric(rubric);
  const knownIds = new Set(rubric.criteria.map((criterion) => criterion.id));
  const unknown = new Set<string>();
  const duplicates = new Set<string>();
  const selfCheckById = indexEntries(input.selfChecks ?? [], knownIds, unknown, duplicates);
  const scoreById = indexEntries(input.reviewerScores ?? [], knownIds, unknown, duplicates);

  const totalWeight = rubric.criteria.reduce(
    (sum, criterion) => sum + (isFiniteNumber(criterion.weight) && criterion.weight > 0 ? criterion.weight : 0),
    0,
  );
  const outOfRange: string[] = [];

  const criteria: RubricCriterionResult[] = rubric.criteria.map((criterion) => {
    const selfCheck = selfCheckById.get(criterion.id);
    const scoreEntry = scoreById.get(criterion.id);
    let reviewerScore: number | null = null;
    if (scoreEntry && scoreEntry.score !== null) {
      if (isFiniteNumber(scoreEntry.score) && scoreEntry.score >= 0 && scoreEntry.score <= criterion.maxScore) {
        reviewerScore = scoreEntry.score;
      } else {
        outOfRange.push(criterion.id);
      }
    }
    const minPassScore = criterionMinPassScore(rubric, criterion);
    const meetsMinimum = reviewerScore === null ? null : reviewerScore >= minPassScore;
    return {
      criterionId: criterion.id,
      label: criterion.label,
      required: criterion.required ?? true,
      normalizedWeight:
        totalWeight > 0 && isFiniteNumber(criterion.weight) && criterion.weight > 0
          ? criterion.weight / totalWeight
          : 0,
      maxScore: criterion.maxScore,
      minPassScore,
      selfChecked: selfCheck ? selfCheck.checked : null,
      ...(selfCheck?.note !== undefined ? { selfCheckNote: selfCheck.note } : {}),
      reviewerScore,
      ...(scoreEntry?.comment !== undefined ? { reviewerComment: scoreEntry.comment } : {}),
      scoreRatio: reviewerScore === null || criterion.maxScore <= 0 ? null : reviewerScore / criterion.maxScore,
      meetsMinimum,
      shortfall: reviewerScore === null ? null : Math.max(0, minPassScore - reviewerScore),
    };
  });

  const scored = criteria.filter((result) => result.scoreRatio !== null);
  const scoredWeight = scored.reduce((sum, result) => sum + result.normalizedWeight, 0);
  const weightedScoreRatio =
    scored.length === 0 || scoredWeight <= 0
      ? null
      : scored.reduce((sum, result) => sum + (result.scoreRatio ?? 0) * result.normalizedWeight, 0) / scoredWeight;

  const unscoredCriterionIds = criteria.filter((result) => result.reviewerScore === null).map((r) => r.criterionId);
  const belowMinimumItems = criteria.filter((result) => result.meetsMinimum === false);
  const blockingBelowMinimumItems = belowMinimumItems.filter((result) => result.required);
  const uncheckedSelfCheckIds = criteria.filter((result) => result.selfChecked !== true).map((r) => r.criterionId);

  const complete = unscoredCriterionIds.length === 0 && criteria.length > 0;
  const meetsOverallThreshold =
    !complete || weightedScoreRatio === null ? null : weightedScoreRatio >= rubric.passThresholdRatio;

  const verdict: ReviewVerdict =
    rubricIssues.length > 0
      ? "invalid-rubric"
      : !complete
        ? "incomplete"
        : meetsOverallThreshold && blockingBelowMinimumItems.length === 0
          ? "pass"
          : "fail";

  return {
    rubricId: rubric.id,
    verdict,
    rubricIssues,
    criteria,
    weightedScoreRatio,
    passThresholdRatio: rubric.passThresholdRatio,
    meetsOverallThreshold,
    belowMinimumItems,
    blockingBelowMinimumItems,
    unscoredCriterionIds,
    uncheckedSelfCheckIds,
    selfCheckComplete: criteria.length > 0 && uncheckedSelfCheckIds.length === 0,
    selfCheckedButBelowMinimumIds: belowMinimumItems
      .filter((result) => result.selfChecked === true)
      .map((result) => result.criterionId),
    unknownCriterionIds: [...unknown],
    duplicateInputCriterionIds: [...duplicates],
    outOfRangeScoreCriterionIds: outOfRange,
  };
}

/** 자기 점검만으로 제출 준비가 됐는지. 검수 점수는 보지 않는다. */
export function isSelfCheckComplete(rubric: ReviewRubric, selfChecks: readonly AuthorSelfCheckEntry[]): boolean {
  return evaluateReviewRubric(rubric, { selfChecks }).selfCheckComplete;
}

export interface ReviewRubricSummary {
  readonly total: number;
  readonly passCount: number;
  readonly failCount: number;
  readonly incompleteCount: number;
  readonly invalidRubricCount: number;
  readonly selfCheckCompleteCount: number;
  /** 항목 id별 미달 횟수(미달이 한 번이라도 있었던 항목만). */
  readonly belowMinimumCountByCriterion: Readonly<Record<string, number>>;
}

/** 여러 회차·컷의 평가를 집계한다. 입력 순서를 바꾸지 않는다. */
export function summarizeReviewRubricEvaluations(
  evaluations: readonly ReviewRubricEvaluation[],
): ReviewRubricSummary {
  const belowMinimumCountByCriterion: Record<string, number> = {};
  for (const evaluation of evaluations) {
    for (const item of evaluation.belowMinimumItems) {
      belowMinimumCountByCriterion[item.criterionId] = (belowMinimumCountByCriterion[item.criterionId] ?? 0) + 1;
    }
  }
  return {
    total: evaluations.length,
    passCount: evaluations.filter((e) => e.verdict === "pass").length,
    failCount: evaluations.filter((e) => e.verdict === "fail").length,
    incompleteCount: evaluations.filter((e) => e.verdict === "incomplete").length,
    invalidRubricCount: evaluations.filter((e) => e.verdict === "invalid-rubric").length,
    selfCheckCompleteCount: evaluations.filter((e) => e.selfCheckComplete).length,
    belowMinimumCountByCriterion,
  };
}
