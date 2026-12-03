import { UnauthorizedException } from "@nestjs/common";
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

  it("POST /activity-reward는 비로그인 요청을 401로 차단하고, 로그인 요청의 멱등 적립을 처리한다", async () => {
    const { controller } = createController("free");

    let caught: unknown;
    try {
      await controller.activityReward(undefined, "idem-1", {
        action: "post",
        referenceId: "post-42",
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(UnauthorizedException);
    expect((caught as UnauthorizedException).getResponse()).toMatchObject({
      code: "MONTHLY_CREDITS_LOGIN_REQUIRED",
    });

    const first = await controller.activityReward("creator-1", "idem-post-42", {
      action: "post",
      referenceId: "post-42",
    });
    expect(first.granted).toBe(true);
    expect(first.creditsAwarded).toBe(15);
    expect(first.status.remainingCredits).toBe(515);

    const replay = await controller.activityReward("creator-1", "idem-post-42", {
      action: "post",
      referenceId: "post-42",
    });
    expect(replay.granted).toBe(false);
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.creditsAwarded).toBe(0);
    expect(replay.status.remainingCredits).toBe(515);
  });

  it("POST /check-gpu-budget는 사용자 잔여 크레딧과 1인 5% GPU 독점 방지 상한을 결정적으로 판정한다", async () => {
    const { controller } = createController("free");

    const guestDenied = await controller.checkGpuBudget(undefined, {
      requestedUnits: 50,
      workload: "blender-cycles-batch",
    });
    expect(guestDenied.allowed).toBe(false);
    expect(guestDenied.reasonCode).toBe("GUEST_GPU_POOL_BLOCKED");
    expect(guestDenied.fallbackLane).toBe("local-ollama");

    const allowed = await controller.checkGpuBudget("creator-2", {
      requestedUnits: 120,
      workload: "image-generation",
      consume: true,
    });
    expect(allowed.allowed).toBe(true);
    expect(allowed.consumed).toBe(true);
    expect(allowed.remainingCreditsAfter).toBe(380);

    const monopolyDenied = await controller.checkGpuBudget("creator-2", {
      requestedUnits: 700,
      workload: "lora-finetune",
    });
    expect(monopolyDenied.allowed).toBe(false);
    expect(monopolyDenied.reasonCode).toBe("SINGLE_USER_GPU_MONOPOLY_CAP_REACHED");
    expect(monopolyDenied.monopolyGuardTriggered).toBe(true);
    expect(monopolyDenied.fallbackLane).toBe("local-ollama");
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
