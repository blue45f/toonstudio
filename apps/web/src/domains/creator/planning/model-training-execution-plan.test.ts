import { describe, expect, it } from "vitest";

import {
  buildModelTrainingDeletionPolicy,
  buildModelTrainingExecutionPlan,
} from "./model-training-execution-plan";

describe("모델 학습 실행 골격", () => {
  it("권리·삭제 정책·단가·승인이 없으면 계획 단계에 머문다", () => {
    const plan = buildModelTrainingExecutionPlan({
      target: "character",
      referenceCount: 12,
      rightsConfirmed: false,
      deletionPolicy: buildModelTrainingDeletionPolicy({}),
    });
    expect(plan.stage).toBe("plan");
    expect(plan.estimatedCredits).toBeNull();
    expect(plan.blockersKo).toContain("참조 자료 권리 확인");
    expect(plan.blockersKo).toContain("실행 승인");
  });

  it("조건이 갖춰지면 대기 단계까지만 가고 견적을 계산한다", () => {
    const plan = buildModelTrainingExecutionPlan({
      target: "style",
      referenceCount: 10,
      rightsConfirmed: true,
      deletionPolicy: buildModelTrainingDeletionPolicy({
        trainingDataRetentionDays: 30,
        deleteModelOnRequest: true,
        deleteTrainingDataOnRequest: true,
      }),
      unitCreditPerReference: 5,
      approved: true,
    });
    expect(plan.stage).toBe("queued");
    expect(plan.estimatedCredits).toBe(50);
    expect(plan.summaryKo).toContain("승인 게이트 뒤");
  });
});
