import { describe, expect, it } from "vitest";

import { STUDIO_FORBIDDEN_DEFAULT_UI_TERMS } from "../workspace/product-ia";
import {
  STUDIO_QUICK_INTENT_CHIPS,
  STUDIO_WORKFLOW_CANONICAL_ROUTES,
  STUDIO_WORKFLOW_LENSES,
  STUDIO_WORKFLOW_STAGES,
  filterWorkflowByIntent,
  getWorkflowLensDefinition,
  isRegisteredWorkflowHref,
  normalizeWorkflowIntentQuery,
  type StudioWorkflowLensId,
  type StudioWorkflowStageId,
} from "./studio-intuitive-workflow-map";

describe("studio-intuitive-workflow-map", () => {
  it("defines 5 canonical stages mapped exclusively to real registered routes", () => {
    expect(STUDIO_WORKFLOW_STAGES).toHaveLength(5);
    expect(STUDIO_WORKFLOW_STAGES.map((stage) => stage.stepNumber)).toEqual([1, 2, 3, 4, 5]);

    const expectedPrimaryRoutes: Readonly<Record<StudioWorkflowStageId, string>> = {
      "easy-comic": "/studio/easy-comic",
      "character-poser": "/studio/poser",
      "free-ai-runtime": "/studio/ai-lab",
      "reader-growth": "/studio/growth",
      "promo-motion": "/showcase/promo",
    };

    for (const stage of STUDIO_WORKFLOW_STAGES) {
      expect(stage.primaryRoute.href).toBe(expectedPrimaryRoutes[stage.id]);
      expect(isRegisteredWorkflowHref(stage.primaryRoute.href)).toBe(true);
      expect(stage.estimatedMinutes).toBeGreaterThan(0);
      if (stage.secondaryRoute) {
        expect(isRegisteredWorkflowHref(stage.secondaryRoute.href)).toBe(true);
      }
    }

    const promoStage = STUDIO_WORKFLOW_STAGES.find((stage) => stage.id === "promo-motion");
    expect(promoStage?.secondaryRoute?.href).toBe("/studio/motion-webtoon");
    expect(STUDIO_WORKFLOW_CANONICAL_ROUTES).toContain("/studio/motion-webtoon");
    expect(isRegisteredWorkflowHref("/studio/not-a-real-route")).toBe(false);
  });

  it("defines 3 experience lenses that cover all 5 stages without omitting any capability", () => {
    expect(STUDIO_WORKFLOW_LENSES.map((lens) => lens.id)).toEqual(["beginner", "fast", "pro"]);

    const allStageIds = new Set(STUDIO_WORKFLOW_STAGES.map((stage) => stage.id));
    for (const lens of STUDIO_WORKFLOW_LENSES) {
      expect(lens.stageOrder).toHaveLength(5);
      expect(new Set(lens.stageOrder)).toEqual(allStageIds);
      expect(lens.highlightedStageIds.length).toBeGreaterThan(0);
      for (const highlighted of lens.highlightedStageIds) {
        expect(allStageIds.has(highlighted)).toBe(true);
      }
    }

    expect(getWorkflowLensDefinition("beginner").defaultVisibleCount).toBe(3);
    expect(getWorkflowLensDefinition("fast").defaultVisibleCount).toBe(3);
    expect(getWorkflowLensDefinition("pro").defaultVisibleCount).toBe(5);
  });

  it("prioritizes stage ordering per lens when no intent query is entered", () => {
    const beginner = filterWorkflowByIntent("", "beginner");
    expect(beginner.hasIntentQuery).toBe(false);
    expect(beginner.matches).toHaveLength(5);
    expect(beginner.topMatch?.stage.id).toBe("easy-comic");
    expect(beginner.matches[0]?.isRecommendedForLens).toBe(true);

    const fast = filterWorkflowByIntent("   ", "fast");
    expect(fast.hasIntentQuery).toBe(false);
    expect(fast.matches.map((entry) => entry.stage.id).slice(0, 3)).toEqual([
      "free-ai-runtime",
      "character-poser",
      "easy-comic",
    ]);
    expect(fast.topMatch?.stage.id).toBe("free-ai-runtime");

    const pro = filterWorkflowByIntent("···", "pro");
    expect(pro.hasIntentQuery).toBe(false);
    expect(pro.matches).toHaveLength(5);
    expect(pro.lens.defaultVisibleCount).toBe(5);
  });

  it.each([
    ["그림 없이 시작", "easy-comic", "/studio/easy-comic"],
    ["말풍선", "easy-comic", "/studio/easy-comic"],
    ["포즈 잡기", "character-poser", "/studio/poser"],
    ["포즈잡기", "character-poser", "/studio/poser"],
    ["스프링 물리 조명 동기화", "character-poser", "/studio/poser"],
    ["무료 AI", "free-ai-runtime", "/studio/ai-lab"],
    ["  로컬   GPU!! ", "free-ai-runtime", "/studio/ai-lab"],
    ["채팅 대본", "reader-growth", "/studio/growth"],
    ["완독 유지율", "reader-growth", "/studio/growth"],
    ["예고편", "promo-motion", "/showcase/promo"],
    ["Google Flow", "promo-motion", "/showcase/promo"],
    ["다국어 더빙 분기 플롯", "promo-motion", "/showcase/promo"],
  ] as const)(
    'matches plain intent "%s" to stage %s (%s)',
    (query, expectedStageId, expectedHref) => {
      for (const lens of ["beginner", "fast", "pro"] as readonly StudioWorkflowLensId[]) {
        const result = filterWorkflowByIntent(query, lens);
        expect(result.hasIntentQuery).toBe(true);
        expect(result.topMatch?.stage.id).toBe(expectedStageId);
        expect(result.topMatch?.stage.primaryRoute.href).toBe(expectedHref);
        expect(result.topMatch?.score).toBeGreaterThan(0);
      }
    },
  );

  it("maps every quick-intent chip to its target stage as the #1 match", () => {
    expect(STUDIO_QUICK_INTENT_CHIPS).toHaveLength(5);
    for (const chip of STUDIO_QUICK_INTENT_CHIPS) {
      const result = filterWorkflowByIntent(chip.query, "beginner");
      expect(result.topMatch?.stage.id).toBe(chip.targetStageId);
    }
  });

  it("returns an empty match list with null topMatch when no stage matches", () => {
    const result = filterWorkflowByIntent("일치하지않는임의문자열999", "pro");
    expect(result.hasIntentQuery).toBe(true);
    expect(result.matches).toEqual([]);
    expect(result.topMatch).toBeNull();
  });

  it("normalizes punctuation, casing, and whitespace consistently", () => {
    expect(normalizeWorkflowIntentQuery("  무료·AI! (로컬) ")).toBe("무료 ai 로컬");
    expect(normalizeWorkflowIntentQuery("...!!")).toBe("");
  });

  it("keeps all user-facing labels free of forbidden internal jargon", () => {
    const allCopy = [
      ...STUDIO_WORKFLOW_LENSES.flatMap((lens) => [
        lens.labelKo,
        lens.labelEn,
        lens.summaryKo,
        lens.summaryEn,
      ]),
      ...STUDIO_WORKFLOW_STAGES.flatMap((stage) => [
        stage.titleKo,
        stage.titleEn,
        stage.goalKo,
        stage.goalEn,
        stage.primaryRoute.labelKo,
        stage.primaryRoute.labelEn,
        ...(stage.secondaryRoute
          ? [stage.secondaryRoute.labelKo, stage.secondaryRoute.labelEn]
          : []),
        ...stage.capabilityChipsKo,
        ...stage.capabilityChipsEn,
        stage.lensNote.beginner.ko,
        stage.lensNote.fast.ko,
        stage.lensNote.pro.ko,
      ]),
      ...STUDIO_QUICK_INTENT_CHIPS.flatMap((chip) => [chip.labelKo, chip.labelEn]),
    ];

    for (const copy of allCopy) {
      const lowered = copy.toLowerCase();
      for (const forbidden of STUDIO_FORBIDDEN_DEFAULT_UI_TERMS) {
        expect(lowered, `"${copy}" must not contain "${forbidden}"`).not.toContain(
          forbidden.toLowerCase(),
        );
      }
      expect(copy).not.toMatch(/초보 모드|전문가 모드|OPFS|SQLite/u);
    }
  });
});
