import { describe, expect, it } from "vitest";

import {
  CREDIT_PLAYBOOK_ANCHOR,
  CREDIT_PLAYBOOK_CATEGORIES,
  CREDIT_PLAYBOOK_RECIPES,
  PLAYBOOK_ZERO_OVERAGE_POLICY,
  SUBSCRIPTION_BENEFIT_LANES,
  assertAllPlaybookRecipesZeroBilling,
  countPlaybookRecipesByCategory,
  filterCreditPlaybookRecipes,
  getPlaybookRecipeStepProgress,
  makePlaybookStepKey,
  summarizeCreditPlaybookSelection,
  togglePlaybookChecklistStep,
  type CreditPlaybookCategoryId,
} from "./credit-utilization-playbook";

const EXPECTED_CATEGORIES: readonly CreditPlaybookCategoryId[] = [
  "continuity",
  "vision-qa",
  "3d-staging",
  "semantic-index",
  "promo-video",
  "design-voice",
];

const VALID_STUDIO_ROUTES = new Set([
  "/studio/generate",
  "/showcase/promo",
  "/studio/bg3d",
  "/studio/easy-comic",
  "/studio/motion-webtoon",
]);

describe("credit-utilization-playbook", () => {
  it("6개 검증된 크레딧·무료 풀 카테고리와 ₩0 추가 과금 차단 정책을 모두 포함한다", () => {
    expect(CREDIT_PLAYBOOK_ANCHOR).toBe("ai-credit-playbook");
    expect(PLAYBOOK_ZERO_OVERAGE_POLICY.additionalPaidBillingKrw).toBe(0);
    expect(PLAYBOOK_ZERO_OVERAGE_POLICY.autoReloadAllowed).toBe(false);
    expect(PLAYBOOK_ZERO_OVERAGE_POLICY.paidTopUpAllowed).toBe(false);
    expect(assertAllPlaybookRecipesZeroBilling(CREDIT_PLAYBOOK_RECIPES)).toBe(true);

    expect(CREDIT_PLAYBOOK_CATEGORIES.map((item) => item.id)).toEqual([
      "all",
      ...EXPECTED_CATEGORIES,
    ]);
    expect(CREDIT_PLAYBOOK_RECIPES.map((recipe) => recipe.category)).toEqual(
      EXPECTED_CATEGORIES,
    );
  });

  it("검증된 단위·모델·연동 사실만 사용하고 임의의 달러 잔액 숫자를 꾸며내지 않는다", () => {
    const serialized = JSON.stringify(CREDIT_PLAYBOOK_RECIPES);

    expect(serialized).toContain("13,000 RPM");
    expect(serialized).toContain("gemini-3.8-flash");
    expect(serialized).toContain("gemini-3.8-flash-tts");
    expect(serialized).toContain("glbforge 100/100");
    expect(serialized).toContain("10,000 Neurons");
    expect(serialized).toContain("bge-m3");
    expect(serialized).toContain("whisper");
    expect(serialized).toContain("gflow-cli");
    expect(serialized).toContain("Veo 3.1 Fast");
    expect(serialized).toContain("샷당 10크레딧 기준");
    expect(serialized).toContain("Canva");
    expect(serialized).toContain("Figma");
    expect(serialized).toContain("ElevenLabs");
    expect(serialized).toContain("GitHub Models");
    expect(serialized).toContain("보유 잔액 확인 후 사용");

    // 변동 가능한 실시간 달러($) 잔액이나 허구 수치를 박아 넣지 않는다.
    expect(serialized).not.toMatch(/\$\s?\d+/u);
    expect(serialized).not.toMatch(/극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우/u);

    for (const recipe of CREDIT_PLAYBOOK_RECIPES) {
      for (const route of recipe.routes) {
        expect(VALID_STUDIO_ROUTES.has(route.href)).toBe(true);
      }
    }
  });

  it("카테고리 필터링·건수 집계·체크리스트 토글과 진행 요약이 결정론적으로 동작한다", () => {
    const counts = countPlaybookRecipesByCategory();
    expect(counts.all).toBe(6);
    for (const category of EXPECTED_CATEGORIES) {
      expect(counts[category]).toBe(1);
      const filtered = filterCreditPlaybookRecipes(category);
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.category).toBe(category);
    }

    const firstRecipe = CREDIT_PLAYBOOK_RECIPES[0]!;
    const key1 = makePlaybookStepKey(firstRecipe.id, firstRecipe.steps[0]!.id);
    const key2 = makePlaybookStepKey(firstRecipe.id, firstRecipe.steps[1]!.id);

    let checked = togglePlaybookChecklistStep({}, key1);
    checked = togglePlaybookChecklistStep(checked, key2);
    expect(getPlaybookRecipeStepProgress(firstRecipe, checked)).toEqual({
      completed: 2,
      total: 3,
      allDone: false,
    });

    const summary = summarizeCreditPlaybookSelection("continuity", checked);
    expect(summary).toEqual({
      category: "continuity",
      totalRecipes: 6,
      visibleRecipes: 1,
      totalSteps: 18,
      completedSteps: 2,
      zeroAdditionalBillingKrw: 0,
    });

    checked = togglePlaybookChecklistStep(checked, key1);
    expect(getPlaybookRecipeStepProgress(firstRecipe, checked).completed).toBe(1);
  });

  it("Google AI·Claude·ChatGPT/Codex·Grok/xAI·로컬 WASM64 구독 혜택 분배표가 허구 수치·과장 번역투 없이 포함된다", () => {
    const serialized = JSON.stringify(SUBSCRIPTION_BENEFIT_LANES);
    expect(SUBSCRIPTION_BENEFIT_LANES).toHaveLength(5);
    expect(serialized).toContain("Google AI Pro / Ultra");
    expect(serialized).toContain("Claude Pro / Max");
    expect(serialized).toContain("ChatGPT Plus / Pro");
    expect(serialized).toContain("Grok / xAI");
    expect(serialized).toContain("Deepgram");
    expect(serialized).toContain("WASM64");
    expect(serialized).not.toMatch(/\$\s?\d+/u);
    expect(serialized).not.toMatch(/극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우/u);
  });
});
