import { describe, expect, it } from "vitest";

import { StudioAiMonthlyCreditsController } from "./studio-ai-monthly-credits.controller";
import {
  StudioAiActivityRewardSchema,
  StudioAiCheckGpuBudgetSchema,
} from "./studio-ai-monthly-credits.dto";
import { StudioAiMonthlyCreditsService } from "./studio-ai-monthly-credits.service";
import { InMemoryStudioAiMonthlyCreditsStore } from "./studio-ai-monthly-credits.store";

function createController(billingMode: "free" | "paid" = "free") {
  const service = new StudioAiMonthlyCreditsService(
    new InMemoryStudioAiMonthlyCreditsStore(),
    async () => billingMode,
  );
  const controller = new StudioAiMonthlyCreditsController(service);
  return { controller, service };
}

describe("StudioAiMonthlyCreditsController — REST 엔드포인트 및 Zod 입력 검증", () => {
  it("GET /status는 비로그인 게스트와 로그인 사용자 모두에게 유효한 원장 요약을 반환한다", async () => {
    const { controller } = createController("free");

    const guest = await controller.status(undefined);
    expect(guest.authenticated).toBe(false);
    expect(guest.singleUserMaxSharePct).toBe(5);
    expect(guest.paidBillingBlocked).toBe(true);

    const signedIn = await controller.status("creator-1");
    expect(signedIn.authenticated).toBe(true);
    expect(signedIn.baseMonthlyCredits).toBe(500);
    expect(signedIn.remainingCredits).toBe(500);
  });

  it("Zod DTO 스키마가 잘못된 action·referenceId·requestedUnits·미지 필드를 차단한다", () => {
    expect(
      StudioAiActivityRewardSchema.safeParse({
        action: "helpful-feedback",
        referenceId: "fb-2026-01",
      }).success,
    ).toBe(true);

    expect(
      StudioAiActivityRewardSchema.safeParse({
        action: "invalid-action",
        referenceId: "fb-1",
      }).success,
    ).toBe(false);

    expect(
      StudioAiActivityRewardSchema.safeParse({
        action: "post",
        referenceId: "bad id with spaces!",
      }).success,
    ).toBe(false);

    expect(
      StudioAiActivityRewardSchema.safeParse({
        action: "post",
        referenceId: "post-1",
        extraField: "injected",
      }).success,
    ).toBe(false);

    expect(
      StudioAiCheckGpuBudgetSchema.safeParse({
        requestedUnits: 0,
      }).success,
    ).toBe(false);

    expect(
      StudioAiCheckGpuBudgetSchema.safeParse({
        requestedUnits: 12.5,
      }).success,
    ).toBe(false);

    expect(
      StudioAiCheckGpuBudgetSchema.safeParse({
        requestedUnits: 15_001,
      }).success,
    ).toBe(false);

    expect(
      StudioAiCheckGpuBudgetSchema.safeParse({
        requestedUnits: 100,
        workload: "blender-cycles-batch",
        consume: false,
      }).success,
    ).toBe(true);
  });
});
