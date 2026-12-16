import { describe, expect, it } from "vitest";

import {
  createGenerationCutPlan,
  decideGenerationApproval,
  estimateGeneration,
  generationCutPlanEstimate,
  transitionGenerationCutPlan,
  GENERATION_REFUND_NOTICE_KO,
} from "./studio-generation-approval";

describe("estimateGeneration", () => {
  it("작업 종류 기본 크레딧으로 견적을 계산하고 예정 단가로 환산한다", () => {
    const estimate = estimateGeneration({ kind: "image-fill", cutCount: 6 });
    expect(estimate.labelKo).toBe("영역 채우기");
    expect(estimate.creditsPerCut).toBe(2);
    expect(estimate.totalCredits).toBe(12);
    expect(estimate.totalKrw).toBe(120);
    expect(estimate.refundNoticeKo).toBe(GENERATION_REFUND_NOTICE_KO);
  });

  it("컷당 크레딧을 직접 주면 그 값을 쓴다", () => {
    const estimate = estimateGeneration({ kind: "flat-color", cutCount: 10, creditsPerCut: 3 });
    expect(estimate.totalCredits).toBe(30);
    expect(estimate.totalKrw).toBe(300);
  });

  it("음수·소수 컷 수와 크레딧은 거부한다", () => {
    expect(() => estimateGeneration({ kind: "flat-color", cutCount: -1 })).toThrow();
    expect(() => estimateGeneration({ kind: "flat-color", cutCount: 1.5 })).toThrow();
    expect(() => estimateGeneration({ kind: "flat-color", creditsPerCut: -2 })).toThrow();
  });
});

describe("decideGenerationApproval", () => {
  it("임계값 이하의 작은 작업은 바로 생성한다", () => {
    expect(decideGenerationApproval({ cutCount: 8, totalCredits: 20 }).decision).toBe("run-now");
    expect(decideGenerationApproval({ cutCount: 1, totalCredits: 0 }).decision).toBe("run-now");
  });

  it("크레딧이 임계값을 넘으면 승인이 필요하다", () => {
    const judgement = decideGenerationApproval({ cutCount: 4, totalCredits: 21 });
    expect(judgement.decision).toBe("needs-approval");
    expect(judgement.reasons).toEqual(["credits-over-threshold"]);
  });

  it("컷 수가 임계값을 넘으면 승인이 필요하다", () => {
    const judgement = decideGenerationApproval({ cutCount: 9, totalCredits: 9 });
    expect(judgement.decision).toBe("needs-approval");
    expect(judgement.reasons).toEqual(["cuts-over-threshold"]);
  });

  it("정책 값을 바꾸면 판정도 바뀐다", () => {
    const policy = { maxCreditsWithoutApproval: 100, maxCutsWithoutApproval: 30 };
    expect(decideGenerationApproval({ cutCount: 20, totalCredits: 60 }, policy).decision).toBe(
      "run-now",
    );
  });
});

function makePlan(cutCount: number, creditsPerCut = 2) {
  return createGenerationCutPlan({
    id: "plan-1",
    kind: "image-fill",
    creditsPerCut,
    items: Array.from({ length: cutCount }, (_, index) => ({
      id: `cut-${index + 1}`,
      summary: `${index + 1}컷 장면`,
    })),
  });
}

describe("generation cut plan flow", () => {
  it("제시 → 제외·수정 → 견적 재계산 → 승인 → 생성 → 완료로 흐른다", () => {
    let plan = makePlan(12);
    expect(generationCutPlanEstimate(plan).totalCredits).toBe(24);

    plan = transitionGenerationCutPlan(plan, { type: "toggle-cut", cutId: "cut-12", included: false });
    plan = transitionGenerationCutPlan(plan, {
      type: "edit-cut",
      cutId: "cut-1",
      summary: "주인공 클로즈업",
    });
    expect(plan.items[0].summary).toBe("주인공 클로즈업");
    expect(generationCutPlanEstimate(plan).cutCount).toBe(11);
    expect(generationCutPlanEstimate(plan).totalCredits).toBe(22);

    plan = transitionGenerationCutPlan(plan, { type: "approve" });
    expect(plan.status).toBe("approved");
    expect(plan.approvedTotalCredits).toBe(22);

    plan = transitionGenerationCutPlan(plan, { type: "start" });
    expect(plan.status).toBe("generating");
    plan = transitionGenerationCutPlan(plan, { type: "complete" });
    expect(plan.status).toBe("done");
  });

  it("큰 작업은 승인 없이 시작할 수 없다", () => {
    const plan = makePlan(12);
    expect(() => transitionGenerationCutPlan(plan, { type: "start" })).toThrow(/approval/);
  });

  it("작은 작업은 제시 상태에서 바로 시작한다", () => {
    const plan = makePlan(3, 1);
    expect(transitionGenerationCutPlan(plan, { type: "start" }).status).toBe("generating");
  });

  it("컷을 제외해 임계값 아래로 내리면 바로 시작할 수 있다", () => {
    let plan = makePlan(9, 1);
    expect(() => transitionGenerationCutPlan(plan, { type: "start" })).toThrow();
    plan = transitionGenerationCutPlan(plan, { type: "toggle-cut", cutId: "cut-9", included: false });
    expect(transitionGenerationCutPlan(plan, { type: "start" }).status).toBe("generating");
  });

  it("포함된 컷이 없으면 승인도 시작도 할 수 없다", () => {
    let plan = makePlan(1, 1);
    plan = transitionGenerationCutPlan(plan, { type: "toggle-cut", cutId: "cut-1", included: false });
    expect(() => transitionGenerationCutPlan(plan, { type: "approve" })).toThrow();
    expect(() => transitionGenerationCutPlan(plan, { type: "start" })).toThrow();
  });

  it("승인 뒤에는 수정·제외할 수 없고, 다시 열면 수정할 수 있다", () => {
    let plan = transitionGenerationCutPlan(makePlan(12), { type: "approve" });
    expect(() =>
      transitionGenerationCutPlan(plan, { type: "toggle-cut", cutId: "cut-1", included: false }),
    ).toThrow();
    plan = transitionGenerationCutPlan(plan, { type: "reopen" });
    expect(plan.status).toBe("proposed");
    expect(plan.approvedTotalCredits).toBeUndefined();
  });

  it("실패하면 사유를 남기고 다시 열 수 있다", () => {
    let plan = transitionGenerationCutPlan(makePlan(2, 1), { type: "start" });
    plan = transitionGenerationCutPlan(plan, { type: "fail", message: "생성 서버 오류" });
    expect(plan.status).toBe("failed");
    expect(plan.failureMessage).toBe("생성 서버 오류");
    expect(transitionGenerationCutPlan(plan, { type: "reopen" }).status).toBe("proposed");
  });

  it("빈 계획·중복 컷·빈 요약을 거부한다", () => {
    expect(() => createGenerationCutPlan({ id: "p", kind: "flat-color", items: [] })).toThrow();
    expect(() =>
      createGenerationCutPlan({
        id: "p",
        kind: "flat-color",
        items: [
          { id: "a", summary: "하나" },
          { id: "a", summary: "둘" },
        ],
      }),
    ).toThrow();
    expect(() =>
      createGenerationCutPlan({ id: "p", kind: "flat-color", items: [{ id: "a", summary: " " }] }),
    ).toThrow();
  });
});
