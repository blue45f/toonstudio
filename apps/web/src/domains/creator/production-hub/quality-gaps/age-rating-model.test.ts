import { describe, expect, it } from "vitest";

import {
  AGE_SURVEY_DIMENSIONS,
  assessAgeRating,
  decidePreviewAccess,
  prioritizeReviewQueue,
  type AgeSurveyAnswers,
  type AgeSurveyLevel,
} from "./age-rating-model";

function allAnswers(level: AgeSurveyLevel): AgeSurveyAnswers {
  return Object.fromEntries(AGE_SURVEY_DIMENSIONS.map((dimension) => [dimension, level]));
}

describe("assessAgeRating 설문 산정", () => {
  it("전부 없음이면 all-ages, 점수 0, 법적 확정 아님을 명시한다", () => {
    const result = assessAgeRating(allAnswers(0));
    expect(result.status).toBe("complete");
    expect(result.suggestedBand).toBe("all-ages");
    expect(result.reviewScore).toBe(0);
    expect(result.legalDetermination).toBe(false);
    expect(result.disclaimer.ko).toContain("법적 등급 확정이 아니");
  });

  it("최고 강도 차원이 구간을 끌어올리고 drivingDimensions에 남는다", () => {
    const result = assessAgeRating({ ...allAnswers(0), violence: 2, language: 1 });
    expect(result.suggestedBand).toBe("mature");
    expect(result.drivingDimensions).toEqual(["violence"]);
    // max=2, mean=0.5 → 100*(0.7*2/3 + 0.3*0.5/3) = 51.66… → 52
    expect(result.reviewScore).toBe(52);
  });

  it("강함(3)이 하나라도 있으면 adults-only, 전부 강함이면 점수 100", () => {
    expect(assessAgeRating({ ...allAnswers(0), horror: 3 }).suggestedBand).toBe("adults-only");
    expect(assessAgeRating(allAnswers(3)).reviewScore).toBe(100);
    expect(assessAgeRating(allAnswers(1)).suggestedBand).toBe("teen");
  });

  it("답이 빠지면 등급·점수를 확정하지 않고 잠정 구간만 준다", () => {
    const result = assessAgeRating({ violence: 3 });
    expect(result.status).toBe("incomplete");
    expect(result.suggestedBand).toBeNull();
    expect(result.provisionalBand).toBe("adults-only");
    expect(result.reviewScore).toBeNull();
    expect(result.missingDimensions).toHaveLength(AGE_SURVEY_DIMENSIONS.length - 1);
  });

  it("답이 하나도 없으면 잠정 구간도 null이다", () => {
    const result = assessAgeRating({});
    expect(result.suggestedBand).toBeNull();
    expect(result.provisionalBand).toBeNull();
    expect(result.drivingDimensions).toEqual([]);
  });

  it("정책 매핑을 교체하면 산정 규칙이 바뀐다", () => {
    const result = assessAgeRating(allAnswers(1), {
      bandByMaxLevel: { 0: "all-ages", 1: "all-ages", 2: "teen", 3: "mature" },
    });
    expect(result.suggestedBand).toBe("all-ages");
  });
});

describe("decidePreviewAccess 미리보기 차단", () => {
  it("등급 미산정이면 차단한다", () => {
    const decision = decidePreviewAccess({
      suggestedBand: null,
      viewer: "adult-verified",
      surface: "full",
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reasons).toEqual(["rating-incomplete"]);
    expect(decision.legalDetermination).toBe(false);
  });

  it("adults-only는 성인 인증 열람자만 본편을 볼 수 있다", () => {
    const base = { suggestedBand: "adults-only" as const, surface: "full" as const };
    expect(decidePreviewAccess({ ...base, viewer: "adult-verified" }).allowed).toBe(true);
    const unknown = decidePreviewAccess({ ...base, viewer: "unknown" });
    expect(unknown.allowed).toBe(false);
    expect(unknown.reasons).toContain("adult-verification-required");
    expect(decidePreviewAccess({ ...base, viewer: "minor" }).allowed).toBe(false);
  });

  it("public-preview에서는 성인 인증자라도 adults-only 미리보기를 가린다", () => {
    const decision = decidePreviewAccess({
      suggestedBand: "adults-only",
      viewer: "adult-verified",
      surface: "public-preview",
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reasons).toEqual(["public-preview-restricted"]);
    // 천장을 끄면 허용된다.
    expect(
      decidePreviewAccess(
        { suggestedBand: "adults-only", viewer: "adult-verified", surface: "public-preview" },
        { publicPreviewCeiling: null },
      ).allowed,
    ).toBe(true);
  });

  it("mature는 minor를 기본 차단하고 정책으로 풀 수 있으며 unknown은 허용한다", () => {
    const base = { suggestedBand: "mature" as const, surface: "full" as const };
    expect(decidePreviewAccess({ ...base, viewer: "minor" }).reasons).toEqual(["minor-blocked"]);
    expect(
      decidePreviewAccess({ ...base, viewer: "minor" }, { blockMinorForMature: false }).allowed,
    ).toBe(true);
    expect(decidePreviewAccess({ ...base, viewer: "unknown" }).allowed).toBe(true);
  });

  it("all-ages·teen은 누구나 허용한다", () => {
    for (const suggestedBand of ["all-ages", "teen"] as const) {
      expect(
        decidePreviewAccess({ suggestedBand, viewer: "minor", surface: "public-preview" }).allowed,
      ).toBe(true);
    }
  });
});

describe("prioritizeReviewQueue 검수 큐", () => {
  it("완료·기각 항목을 빼고 tier→점수→오래된 순으로 정렬한다", () => {
    const queue = prioritizeReviewQueue([
      {
        itemId: "done",
        suggestedBand: "adults-only",
        reviewScore: 100,
        submittedAt: "2026-01-01T00:00:00Z",
        status: "done",
      },
      {
        itemId: "normal",
        suggestedBand: "teen",
        reviewScore: 10,
        submittedAt: "2026-01-01T00:00:00Z",
        status: "pending",
      },
      {
        itemId: "urgent-score",
        suggestedBand: "mature",
        reviewScore: 90,
        submittedAt: "2026-01-03T00:00:00Z",
        status: "pending",
      },
      {
        itemId: "urgent-band",
        suggestedBand: "adults-only",
        reviewScore: 70,
        submittedAt: "2026-01-02T00:00:00Z",
        status: "in-review",
      },
      {
        itemId: "high",
        suggestedBand: "mature",
        reviewScore: 60,
        submittedAt: "2026-01-01T00:00:00Z",
        status: "pending",
      },
    ]);
    expect(queue.map((item) => item.itemId)).toEqual(["urgent-band", "urgent-score", "high", "normal"]);
    expect(queue.map((item) => item.tier)).toEqual(["urgent", "urgent", "high", "normal"]);
  });

  it("신고 수가 많으면 점수가 낮아도 urgent가 되고, 같은 조건이면 오래된 제출이 먼저다", () => {
    const queue = prioritizeReviewQueue([
      {
        itemId: "newer",
        suggestedBand: "teen",
        reviewScore: 20,
        reportCount: 0,
        submittedAt: "2026-01-05T00:00:00Z",
        status: "pending",
      },
      {
        itemId: "older",
        suggestedBand: "teen",
        reviewScore: 20,
        reportCount: 0,
        submittedAt: "2026-01-04T00:00:00Z",
        status: "pending",
      },
      {
        itemId: "reported",
        suggestedBand: "teen",
        reviewScore: 20,
        reportCount: 25,
        submittedAt: "2026-01-06T00:00:00Z",
        status: "pending",
      },
    ]);
    expect(queue.map((item) => item.itemId)).toEqual(["reported", "older", "newer"]);
  });

  it("입력을 바꾸지 않고, 깨진 제출 시각은 뒤로 둔다", () => {
    const items = [
      {
        itemId: "broken-date",
        suggestedBand: "teen" as const,
        reviewScore: 20,
        submittedAt: "not-a-date",
        status: "pending" as const,
      },
      {
        itemId: "dated",
        suggestedBand: "teen" as const,
        reviewScore: 20,
        submittedAt: "2026-01-01T00:00:00Z",
        status: "pending" as const,
      },
    ];
    const queue = prioritizeReviewQueue(items);
    expect(queue.map((item) => item.itemId)).toEqual(["dated", "broken-date"]);
    expect(items[0]?.itemId).toBe("broken-date");
  });
});

describe("prioritizeReviewQueue 동점 순서", () => {
  it("같은 tier에서는 등급→점수→신고 수→오래된 제출 순이고 미산정·없음은 뒤로 간다", () => {
    const base = { suggestedBand: "teen" as const, status: "pending" as const };
    const queue = prioritizeReviewQueue([
      { ...base, itemId: "score20-reports1-late", reviewScore: 20, reportCount: 1, submittedAt: "2026-01-02T00:00:00Z" },
      { ...base, itemId: "score30", reviewScore: 30, reportCount: 0, submittedAt: "2026-01-03T00:00:00Z" },
      { ...base, itemId: "score20-reports9", reviewScore: 20, reportCount: 9, submittedAt: "2026-01-04T00:00:00Z" },
      { ...base, itemId: "score20-reports1-early", reviewScore: 20, reportCount: 1, submittedAt: "2026-01-01T00:00:00Z" },
      { ...base, itemId: "no-score", reviewScore: null, reportCount: 9, submittedAt: "2025-12-31T00:00:00Z" },
      { itemId: "no-band", suggestedBand: null, reviewScore: 40, reportCount: 9, submittedAt: "2025-12-30T00:00:00Z", status: "pending" as const },
    ]);
    expect(queue.map((item) => item.itemId)).toEqual([
      "score30",
      "score20-reports9",
      "score20-reports1-early",
      "score20-reports1-late",
      "no-score",
      "no-band",
    ]);
  });
});
