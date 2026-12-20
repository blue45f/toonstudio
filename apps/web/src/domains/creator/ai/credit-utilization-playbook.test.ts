import { describe, expect, it } from "vitest";

import { FLOW_CREDIT_SOURCE_URL, FLOW_IMAGE_SOURCE_URL, FLOW_VIDEO_PRESETS } from "../promo/video-credit-budget";

import {
  CREDIT_PLAYBOOK_ANCHOR,
  CREDIT_PLAYBOOK_CATEGORIES,
  CREDIT_PLAYBOOK_RECIPES,
  CREDIT_PLAYBOOK_STORAGE_KEY,
  PLAYBOOK_FREE_ONLY_POLICY,
  SUBSCRIPTION_BENEFIT_LANES,
  assertPlaybookRecipesAreUnverifiedPlans,
  countPlaybookRecipesByCategory,
  filterCreditPlaybookRecipes,
  formatCreditPlaybookChecklistMarkdown,
  getPlaybookRecipeStepProgress,
  makePlaybookStepKey,
  parseStoredPlaybookSteps,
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
  "/promo-library",
  "/integrations",
  "/production",
]);

describe("credit-utilization-playbook", () => {
  it("6개 제작 계획은 무료분만 사용하는 요청 조건을 가지며 계정 검증·과금 차단을 주장하지 않는다", () => {
    expect(CREDIT_PLAYBOOK_ANCHOR).toBe("ai-credit-playbook");
    expect(PLAYBOOK_FREE_ONLY_POLICY).toMatchObject({
      requestedAdditionalPaidBillingKrw: 0,
      paidBalanceUseAllowed: false,
      autoReloadAllowed: false,
      paidTopUpAllowed: false,
      accountVerified: false,
      billingGuardEnforced: false,
      executionMode: "plan-only",
    });
    expect(assertPlaybookRecipesAreUnverifiedPlans(CREDIT_PLAYBOOK_RECIPES)).toBe(true);
    for (const recipe of CREDIT_PLAYBOOK_RECIPES) {
      expect(recipe).toMatchObject({ accountVerified: false, billingGuardEnforced: false, executionMode: "plan-only", spendScope: "free-or-included" });
    }

    expect(CREDIT_PLAYBOOK_CATEGORIES.map((item) => item.id)).toEqual([
      "all",
      ...EXPECTED_CATEGORIES,
    ]);
    expect(CREDIT_PLAYBOOK_RECIPES.map((recipe) => recipe.category)).toEqual(
      EXPECTED_CATEGORIES,
    );
  });

  it("현행 Flow 모델을 공유하고 이미지 한도를 분리하며 인증·과금 성공이나 고정 영상 비용을 꾸며내지 않는다", () => {
    const serialized = JSON.stringify(CREDIT_PLAYBOOK_RECIPES);

    expect(serialized).toContain("glbforge");
    expect(serialized).toContain("10,000 Neurons");
    expect(serialized).toContain("bge-m3");
    expect(serialized).toContain("whisper");
    const flow = CREDIT_PLAYBOOK_RECIPES.find((recipe) => recipe.id === "google-flow-veo-atelier-cut");
    expect(flow?.modelsAndTools).toEqual(expect.arrayContaining(FLOW_VIDEO_PRESETS.map((preset) => preset.label)));
    expect(flow?.referenceLinks?.map((link) => link.href)).toEqual([FLOW_CREDIT_SOURCE_URL, FLOW_IMAGE_SOURCE_URL]);
    expect(flow?.workflowSummaryKo).toContain("별도 일일 이미지 한도");
    expect(flow?.balanceGuardKo).toContain("출력 수");
    expect(flow?.modelsAndTools.join(" ")).toContain("0크레딧");
    const flowStepsText = flow?.steps.map((step) => `${step.labelKo} ${step.detailKo}`).join(" ") ?? "";
    expect(flowStepsText).toContain("/image");
    expect(flowStepsText).toContain("워터마크");
    expect(flowStepsText).toContain("/animate");
    expect(flowStepsText).toContain("첫 프레임");
    expect(flowStepsText).toContain("표준 우선순위");
    expect(flowStepsText).toContain("Flow Music 별도 음악 지갑");

    const visionQa = CREDIT_PLAYBOOK_RECIPES.find((recipe) => recipe.id === "gemini-free-vision-audio-qa");
    const visionStepsText = visionQa?.steps.map((step) => `${step.labelKo} ${step.detailKo}`).join(" ") ?? "";
    expect(visionStepsText).toContain("Antigravity CLI(agy)");
    expect(visionStepsText).toContain("useG1Credits:false");
    expect(visionStepsText).toContain("NotebookLM");

    expect(serialized).not.toMatch(/gflow-cli|Veo 3\.1 Fast|Whisk|샷당 10크레딧|HTTP 200|13,000 RPM|자동 충전 꺼짐/u);
    expect(serialized).toContain("Canva");
    expect(serialized).toContain("Figma");
    expect(serialized).toContain("ElevenLabs");
    expect(serialized).toContain("GitHub Models");
    expect(serialized).toContain("무료·구독 포함분 확인 전 실행 보류");

    // 변동 가능한 실시간 달러($) 잔액이나 허구 수치를 박아 넣지 않는다.
    expect(serialized).not.toMatch(/\$\s?\d+/u);
    expect(serialized).not.toMatch(/극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우/u);

    const wiredRoutes = new Set<string>();
    for (const recipe of CREDIT_PLAYBOOK_RECIPES) {
      for (const route of recipe.routes) {
        expect(VALID_STUDIO_ROUTES.has(route.href)).toBe(true);
        wiredRoutes.add(route.href);
      }
    }
    expect(wiredRoutes.has("/promo-library")).toBe(true);
    expect(wiredRoutes.has("/integrations")).toBe(true);
    expect(wiredRoutes.has("/production")).toBe(true);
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
      totalSteps: 20,
      completedSteps: 2,
      requestedAdditionalPaidBillingKrw: 0,
    });

    checked = togglePlaybookChecklistStep(checked, key1);
    expect(getPlaybookRecipeStepProgress(firstRecipe, checked).completed).toBe(1);
  });

  it("저장된 체크 상태 파싱과 활성 체크리스트 마크다운 요약을 결정론적으로 생성한다", () => {
    expect(CREDIT_PLAYBOOK_STORAGE_KEY).toBe("toonstudio:credit-playbook-steps:v1");
    expect(parseStoredPlaybookSteps(null)).toEqual({});
    expect(parseStoredPlaybookSteps("{not-json")).toEqual({});
    expect(parseStoredPlaybookSteps("[]")).toEqual({});

    const validKey = makePlaybookStepKey("google-flow-veo-atelier-cut", "lock-atelier-keyframe");
    const parsed = parseStoredPlaybookSteps(
      JSON.stringify({
        [validKey]: true,
        "unknown:step": true,
        "claude-prompt-cache-batch:pin-bible-cache": false,
      }),
    );
    expect(parsed).toEqual({ [validKey]: true });

    const markdown = formatCreditPlaybookChecklistMarkdown("promo-video", parsed);
    expect(markdown).toContain("executionMode: plan-only");
    expect(markdown).toContain("accountVerified: false");
    expect(markdown).toContain("billingGuardEnforced: false");
    expect(markdown).toContain("예고편·16:9 표지");
    expect(markdown).toContain("- [x] Flow /image");
    expect(markdown).toContain("- [ ] Flow /animate");
    expect(markdown).toContain("- [ ] Flow Music 별도 음악 지갑");
    expect(markdown).not.toMatch(/gflow-cli|Veo 3\.1 Fast|Whisk|샷당 10크레딧|HTTP 200|13,000 RPM|자동 충전 꺼짐|\$\s?\d+|극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우/u);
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
