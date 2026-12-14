import { describe, expect, it } from "vitest";
import {
  FLOW_SUBSCRIPTION_PLANS, FLOW_VIDEO_PRESETS, estimateFlowVideoCredits,
  normalizeFlowBalance, parseFlowBalanceInput, planFlowBudget,
} from "./video-credit-budget";

describe("Flow 영상 비용 경계", () => {
  it("현행 모델과 해상도별 초당 비용, 11초부터 추가되는 비용을 계산한다", () => {
    expect(FLOW_VIDEO_PRESETS.map((model) => model.id)).toEqual(["omni-flash-360p", "omni-flash-720p", "veo-lite"]);
    for (const [seconds, low, high] of [[3, 3, 9], [8, 8, 24], [10, 10, 30], [11, 12, 36], [15, 20, 60]]) {
      expect(estimateFlowVideoCredits("omni-flash-360p", seconds, "pro")?.credits).toBe(low);
      expect(estimateFlowVideoCredits("omni-flash-720p", seconds, "pro")?.credits).toBe(high);
    }
  });

  it("무료·미확인 계정의 길이, 지원 비율과 비정상 길이를 차단한다", () => {
    expect(estimateFlowVideoCredits("omni-flash-720p", 10, "free")?.credits).toBe(30);
    expect(estimateFlowVideoCredits("omni-flash-720p", 10.1, "free")).toBeNull();
    expect(estimateFlowVideoCredits("omni-flash-720p", 11, "unknown")).toBeNull();
    expect(estimateFlowVideoCredits("omni-flash-720p", 15.1, "ultra-20x")).toBeNull();
    expect(estimateFlowVideoCredits("omni-flash-720p", 4, "pro", "1:1")).toBeNull();
    for (const seconds of [0, -1, Number.NaN, Infinity]) expect(estimateFlowVideoCredits("omni-flash-360p", seconds, "pro")).toBeNull();
  });

  it("짧은 콘티는 최소 생성 길이를 따로 기록하고 Lite 참고 영상은 8초로 계산한다", () => {
    expect(estimateFlowVideoCredits("omni-flash-360p", 0.5, "free")).toMatchObject({ credits: 3, generationSeconds: 3 });
    expect(estimateFlowVideoCredits("omni-flash-720p", 3.1, "plus")).toMatchObject({ credits: 12, generationSeconds: 4 });
    for (const seconds of [0.5, 4, 6, 8]) {
      expect(estimateFlowVideoCredits("veo-lite", seconds, "pro")).toMatchObject({ credits: 10, generationSeconds: 8, outputCount: 1 });
      expect(estimateFlowVideoCredits("veo-lite", seconds, "ultra-5x")).toMatchObject({ credits: 5, generationSeconds: 8 });
      expect(estimateFlowVideoCredits("veo-lite", seconds, "ultra-20x")).toMatchObject({ credits: 5, priority: "standard" });
    }
    expect(estimateFlowVideoCredits("veo-lite", 8.1, "ultra-20x")).toBeNull();
    expect(estimateFlowVideoCredits("veo-lite", 8, "unknown")).toBeNull();
  });
});

describe("확인한 잔액에 따른 계획", () => {
  it("월 제공량을 실제 잔액으로 만들지 않으며 Ultra 5x와 20x를 구분한다", () => {
    expect(FLOW_SUBSCRIPTION_PLANS.find((plan) => plan.id === "ultra-5x")?.monthlyVideoCredits).toBe(10000);
    expect(FLOW_SUBSCRIPTION_PLANS.find((plan) => plan.id === "ultra-20x")?.monthlyVideoCredits).toBe(25000);
    for (const plan of FLOW_SUBSCRIPTION_PLANS) {
      const result = planFlowBudget({ plan: plan.id });
      expect(result.availableVideoCredits).toBeNull();
      expect(result.allocatedVideoCredits).toBeNull();
      expect(result.remainingVideoCredits).toBeNull();
      expect(result.items.every((item) => item.units === null)).toBe(true);
    }
    expect(planFlowBudget({ videoCredits: 25000 }).allocatedVideoCredits).toBeNull();
  });

  it("미확인·잘못된 값과 확인한 0을 구분하고 숫자를 반올림하거나 무한값으로 채우지 않는다", () => {
    for (const value of [undefined, null, -1, 0.1, NaN, Infinity, 1_000_001, "50"]) expect(normalizeFlowBalance(value)).toBeNull();
    for (const value of ["", " ", "-1", "1.5", "1e3", "NaN", "Infinity", "25000cr"]) expect(parseFlowBalanceInput(value)).toBeNull();
    expect(parseFlowBalanceInput("0")).toBe(0);
    expect(parseFlowBalanceInput(" 25000 ")).toBe(25000);
    expect(planFlowBudget({ plan: "ultra-20x", videoCredits: 0 })).toMatchObject({
      availableVideoCredits: 0, allocatedVideoCredits: 0, remainingVideoCredits: 0,
    });
  });

  it("이미지 일일 한도와 음악 지갑은 영상 예산에 합산하지 않는다", () => {
    const videoOnly = planFlowBudget({ plan: "ultra-20x", videoCredits: 50 });
    const all = planFlowBudget({ plan: "ultra-20x", videoCredits: 50, imageGenerations: 600, musicCredits: 30000 });
    expect(all.items).toEqual(videoOnly.items);
    expect(all.availableVideoCredits).toBe(50);
    expect(all.allocatedVideoCredits).toBe(50);
    expect(all.images).toEqual({ videoCreditCost: 0, remainingGenerations: 600 });
    expect(all.music).toEqual({ remainingCredits: 30000, creditsPerTrack: null });
    expect(all).toMatchObject({ accountVerified: false, balanceSource: "user-entered", executionMode: "plan-only", spendScope: "free-or-included" });
    expect(planFlowBudget().music.remainingCredits).toBeNull();
    expect(planFlowBudget({ musicCredits: 0 }).music.remainingCredits).toBe(0);
  });

  it("어떤 배분 방식도 입력한 잔액을 넘기지 않고 생성할 수 없는 잔액은 남긴다", () => {
    for (const plan of ["free", "plus", "pro", "ultra-5x", "ultra-20x"] as const) {
      for (const preset of ["balanced", "trailer", "motion"] as const) {
        for (const balance of [0, 1, 4, 5, 7, 8, 9, 23, 25, 49, 50, 73, 1000, 25000, 1000000]) {
          const result = planFlowBudget({ plan, videoCredits: balance }, preset);
          const spent = result.allocatedVideoCredits ?? -1;
          expect(spent).toBeGreaterThanOrEqual(0);
          expect(spent).toBeLessThanOrEqual(balance);
          expect(spent + (result.remainingVideoCredits ?? -1)).toBe(balance);
          expect(result.items.reduce((sum, item) => sum + (item.allocatedCredits ?? 0), 0)).toBe(spent);
          for (const item of result.items) expect(item.allocatedCredits).toBe((item.units ?? -1) * (item.unitCredits ?? -1));
        }
      }
    }
    expect(planFlowBudget({ plan: "ultra-20x", videoCredits: 4 }).remainingVideoCredits).toBe(4);
    expect(planFlowBudget({ plan: "free", videoCredits: 7 }).remainingVideoCredits).toBe(7);
  });
});
