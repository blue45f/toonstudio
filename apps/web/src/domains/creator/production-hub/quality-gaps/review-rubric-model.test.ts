import { describe, expect, it } from "vitest";

import {
  criterionMinPassScore,
  evaluateReviewRubric,
  isValidReviewRubric,
  isSelfCheckComplete,
  summarizeReviewRubricEvaluations,
  validateReviewRubric,
  type ReviewRubric,
} from "./review-rubric-model";

const rubric: ReviewRubric = {
  id: "episode-review",
  title: { ko: "회차 검수", en: "Episode review" },
  passThresholdRatio: 0.8,
  criteria: [
    { id: "story", label: { ko: "이야기 흐름", en: "Story flow" }, weight: 3, maxScore: 10 },
    { id: "art", label: { ko: "작화 완성도", en: "Art quality" }, weight: 2, maxScore: 10, minPassScore: 6 },
    { id: "lettering", label: { ko: "식자", en: "Lettering" }, weight: 1, maxScore: 5, required: false },
  ],
};

const allChecked = rubric.criteria.map((criterion) => ({ criterionId: criterion.id, checked: true }));

describe("validateReviewRubric 루브릭 정의 검증", () => {
  it("정상 루브릭은 오류가 없고, 항목 최소 점수는 명시값 또는 전체 비율에서 유도된다", () => {
    expect(validateReviewRubric(rubric)).toEqual([]);
    expect(criterionMinPassScore(rubric, rubric.criteria[0])).toBeCloseTo(8);
    expect(criterionMinPassScore(rubric, rubric.criteria[1])).toBe(6);
  });

  it("중복 id·가중치 0·만점 0·기준 범위 이탈을 각각 잡는다", () => {
    const broken: ReviewRubric = {
      id: "broken",
      title: { ko: "깨진 루브릭", en: "Broken" },
      passThresholdRatio: 1.5,
      criteria: [
        { id: "a", label: { ko: "가", en: "A" }, weight: 0, maxScore: 10 },
        { id: "a", label: { ko: "가2", en: "A2" }, weight: 1, maxScore: 0 },
        { id: "b", label: { ko: "나", en: "B" }, weight: 1, maxScore: 10, minPassScore: 11 },
      ],
    };
    const codes = validateReviewRubric(broken).map((issue) => issue.code);
    expect(codes).toContain("threshold-out-of-range");
    expect(codes).toContain("duplicate-criterion-id");
    expect(codes).toContain("non-positive-weight");
    expect(codes).toContain("non-positive-max-score");
    expect(codes).toContain("min-pass-out-of-range");
    const duplicate = validateReviewRubric(broken).find(
      (issue) => issue.code === "duplicate-criterion-id",
    );
    expect(duplicate?.detail.ko).toContain("{criterionId}");
    expect(duplicate?.detailValues).toEqual({ criterionId: "a" });
    expect(evaluateReviewRubric(broken, {}).verdict).toBe("invalid-rubric");
  });

  it("항목이 없으면 empty-criteria이고 통과로 치지 않는다", () => {
    const empty: ReviewRubric = { ...rubric, criteria: [] };
    expect(validateReviewRubric(empty).map((issue) => issue.code)).toEqual(["empty-criteria"]);
    expect(evaluateReviewRubric(empty, {}).verdict).toBe("invalid-rubric");
  });
});

describe("evaluateReviewRubric 검수 판정", () => {
  it("전 항목 평가 + 가중 평균 기준 이상 + 필수 미달 없음이면 pass", () => {
    const result = evaluateReviewRubric(rubric, {
      selfChecks: allChecked,
      reviewerScores: [
        { criterionId: "story", score: 9 },
        { criterionId: "art", score: 8 },
        { criterionId: "lettering", score: 5 },
      ],
    });
    expect(result.verdict).toBe("pass");
    expect(result.meetsOverallThreshold).toBe(true);
    expect(result.weightedScoreRatio).toBeCloseTo((0.9 * 3 + 0.8 * 2 + 1 * 1) / 6);
    expect(result.belowMinimumItems).toEqual([]);
    expect(result.selfCheckComplete).toBe(true);
    // 정규화 가중치 합은 1이다.
    expect(result.criteria.reduce((sum, item) => sum + item.normalizedWeight, 0)).toBeCloseTo(1);
  });

  it("필수 항목이 최소 기준에 미달하면 가중 평균이 높아도 fail이고 미달 목록에 남는다", () => {
    const result = evaluateReviewRubric(rubric, {
      reviewerScores: [
        { criterionId: "story", score: 7 }, // 기준 8 미달, 필수
        { criterionId: "art", score: 10 },
        { criterionId: "lettering", score: 5 },
      ],
    });
    expect(result.verdict).toBe("fail");
    expect(result.belowMinimumItems.map((item) => item.criterionId)).toEqual(["story"]);
    expect(result.blockingBelowMinimumItems.map((item) => item.criterionId)).toEqual(["story"]);
    expect(result.belowMinimumItems[0].shortfall).toBeCloseTo(1);
  });

  it("선택 항목 미달은 목록에 남지만 그 자체로 통과를 막지 않는다", () => {
    const result = evaluateReviewRubric(rubric, {
      reviewerScores: [
        { criterionId: "story", score: 10 },
        { criterionId: "art", score: 10 },
        { criterionId: "lettering", score: 2 }, // 기준 4 미달, 선택
      ],
    });
    expect(result.belowMinimumItems.map((item) => item.criterionId)).toEqual(["lettering"]);
    expect(result.blockingBelowMinimumItems).toEqual([]);
    expect(result.verdict).toBe("pass");
  });

  it("가중 평균이 전체 기준에 못 미치면 항목 미달이 없어도 fail", () => {
    const flat: ReviewRubric = {
      id: "flat",
      title: { ko: "균일", en: "Flat" },
      passThresholdRatio: 0.8,
      criteria: [
        { id: "a", label: { ko: "가", en: "A" }, weight: 1, maxScore: 10, minPassScore: 5 },
        { id: "b", label: { ko: "나", en: "B" }, weight: 1, maxScore: 10, minPassScore: 5 },
      ],
    };
    const result = evaluateReviewRubric(flat, {
      reviewerScores: [
        { criterionId: "a", score: 7 },
        { criterionId: "b", score: 7 },
      ],
    });
    expect(result.belowMinimumItems).toEqual([]);
    expect(result.meetsOverallThreshold).toBe(false);
    expect(result.verdict).toBe("fail");
  });

  it("점수가 없는 항목은 0점이 아니라 미평가이며 판정은 incomplete로 보류된다", () => {
    const result = evaluateReviewRubric(rubric, {
      reviewerScores: [{ criterionId: "story", score: 10 }],
    });
    expect(result.verdict).toBe("incomplete");
    expect(result.unscoredCriterionIds).toEqual(["art", "lettering"]);
    expect(result.meetsOverallThreshold).toBeNull();
    const art = result.criteria.find((item) => item.criterionId === "art");
    expect(art?.reviewerScore).toBeNull();
    expect(art?.meetsMinimum).toBeNull();
    // 평가된 항목만의 가중 평균은 참고값으로 남는다.
    expect(result.weightedScoreRatio).toBeCloseTo(1);
  });

  it("score=null은 미평가, 범위 밖 점수는 미평가로 떨어지고 따로 기록된다", () => {
    const result = evaluateReviewRubric(rubric, {
      reviewerScores: [
        { criterionId: "story", score: null },
        { criterionId: "art", score: 99 },
        { criterionId: "lettering", score: -1 },
      ],
    });
    expect(result.verdict).toBe("incomplete");
    expect(result.unscoredCriterionIds).toEqual(["story", "art", "lettering"]);
    expect(result.outOfRangeScoreCriterionIds).toEqual(["art", "lettering"]);
    expect(result.weightedScoreRatio).toBeNull();
  });
});

describe("자기 점검과 검수 평가의 분리", () => {
  it("자기 점검을 다 해도 검수 미달이면 fail이고, 인식 차이 항목이 드러난다", () => {
    const result = evaluateReviewRubric(rubric, {
      selfChecks: allChecked,
      reviewerScores: [
        { criterionId: "story", score: 5 },
        { criterionId: "art", score: 9 },
        { criterionId: "lettering", score: 5 },
      ],
    });
    expect(result.selfCheckComplete).toBe(true);
    expect(result.verdict).toBe("fail");
    expect(result.selfCheckedButBelowMinimumIds).toEqual(["story"]);
  });

  it("검수 점수가 만점이어도 자기 점검 기록이 없으면 그 사실이 남는다", () => {
    const result = evaluateReviewRubric(rubric, {
      reviewerScores: rubric.criteria.map((criterion) => ({
        criterionId: criterion.id,
        score: criterion.maxScore,
      })),
    });
    expect(result.verdict).toBe("pass");
    expect(result.selfCheckComplete).toBe(false);
    expect(result.uncheckedSelfCheckIds).toEqual(["story", "art", "lettering"]);
    // 기록이 없는 것과 안 했다고 체크한 것은 구분된다.
    expect(result.criteria[0].selfChecked).toBeNull();
  });

  it("checked=false는 미점검으로 세고, isSelfCheckComplete는 점수를 보지 않는다", () => {
    const partial = [
      { criterionId: "story", checked: true },
      { criterionId: "art", checked: false },
      { criterionId: "lettering", checked: true },
    ];
    expect(isSelfCheckComplete(rubric, partial)).toBe(false);
    expect(isSelfCheckComplete(rubric, allChecked)).toBe(true);
  });

  it("모르는 항목 id와 중복 입력은 버려지되 기록으로 남는다", () => {
    const result = evaluateReviewRubric(rubric, {
      selfChecks: [...allChecked, { criterionId: "ghost", checked: true }],
      reviewerScores: [
        { criterionId: "story", score: 9 },
        { criterionId: "story", score: 1 },
        { criterionId: "art", score: 9 },
        { criterionId: "lettering", score: 5 },
      ],
    });
    expect(result.unknownCriterionIds).toEqual(["ghost"]);
    expect(result.duplicateInputCriterionIds).toEqual(["story"]);
    // 첫 기록(9점)이 쓰인다.
    expect(result.criteria.find((item) => item.criterionId === "story")?.reviewerScore).toBe(9);
    expect(result.verdict).toBe("pass");
  });
});

describe("summarizeReviewRubricEvaluations 집계", () => {
  it("판정별 개수와 항목별 미달 횟수를 센다", () => {
    const pass = evaluateReviewRubric(rubric, {
      selfChecks: allChecked,
      reviewerScores: [
        { criterionId: "story", score: 9 },
        { criterionId: "art", score: 9 },
        { criterionId: "lettering", score: 5 },
      ],
    });
    const fail = evaluateReviewRubric(rubric, {
      reviewerScores: [
        { criterionId: "story", score: 5 },
        { criterionId: "art", score: 5 },
        { criterionId: "lettering", score: 5 },
      ],
    });
    const incomplete = evaluateReviewRubric(rubric, {});
    const summary = summarizeReviewRubricEvaluations([pass, fail, incomplete]);
    expect(summary.total).toBe(3);
    expect(summary.passCount).toBe(1);
    expect(summary.failCount).toBe(1);
    expect(summary.incompleteCount).toBe(1);
    expect(summary.selfCheckCompleteCount).toBe(1);
    expect(summary.belowMinimumCountByCriterion).toEqual({ story: 1, art: 1 });
  });
});

describe("review-rubric-model 빈 항목 id와 잘못된 가중치", () => {
  it("빈 항목 id를 잡고 isValidReviewRubric이 유효 여부를 그대로 돌려준다", () => {
    const broken: ReviewRubric = {
      ...rubric,
      criteria: [{ id: "  ", label: { ko: "빈 id", en: "Empty id" }, weight: 1, maxScore: 10 }],
    };
    expect(validateReviewRubric(broken).map((issue) => issue.code)).toEqual([
      "empty-criterion-id",
    ]);
    expect(isValidReviewRubric(broken)).toBe(false);
    expect(isValidReviewRubric(rubric)).toBe(true);
  });

  it("음수 가중치 항목의 정규화 가중치는 0~1 범위를 벗어나지 않는다", () => {
    const broken: ReviewRubric = {
      ...rubric,
      criteria: [
        { id: "a", label: { ko: "가", en: "A" }, weight: -2, maxScore: 10 },
        { id: "b", label: { ko: "나", en: "B" }, weight: 1, maxScore: 10 },
      ],
    };
    const evaluation = evaluateReviewRubric(broken, {});
    expect(evaluation.verdict).toBe("invalid-rubric");
    expect(evaluation.criteria.map((criterion) => criterion.normalizedWeight)).toEqual([0, 1]);
  });
});
