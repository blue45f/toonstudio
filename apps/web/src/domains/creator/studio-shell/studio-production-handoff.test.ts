// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  STUDIO_PRODUCTION_HANDOFF_STAGES,
  buildProductionStageHref,
  clearProductionHandoffContext,
  getNextProductionStage,
  getPreviousProductionStage,
  inferProductionStageFromPath,
  readProductionHandoffContext,
  recordProductionStageJump,
} from "./studio-production-handoff";

beforeEach(() => {
  window.sessionStorage.clear();
  clearProductionHandoffContext();
});

afterEach(() => {
  window.sessionStorage.clear();
  clearProductionHandoffContext();
});

describe("studio-production-handoff", () => {
  it("defines the 6 canonical stages mapped to registered creator routes", () => {
    expect(STUDIO_PRODUCTION_HANDOFF_STAGES).toHaveLength(6);
    expect(STUDIO_PRODUCTION_HANDOFF_STAGES.map((s) => s.primaryHref)).toEqual([
      "/create?intent=my-story",
      "/studio/easy-comic",
      "/studio",
      "/studio/motion-webtoon",
      "/showcase/promo",
      "/studio/publish",
    ]);
    expect(STUDIO_PRODUCTION_HANDOFF_STAGES[1]?.secondaryHref).toBe("/studio/bg3d");
    expect(STUDIO_PRODUCTION_HANDOFF_STAGES[2]?.secondaryHref).toBe("/studio/comic");
  });

  it("preserves project/idea session context when building handoff links and recording stage jumps", () => {
    const saved = recordProductionStageJump({
      fromStageId: "plan-conti",
      toStageId: "easy-stage-3d",
      returnHref: "/create?intent=my-story&idea=sky",
      projectId: "proj-42",
      projectTitle: "옥상 시간여행",
      ideaSummary: "옥상 문을 열면 아침으로 돌아간다",
      cutCount: 6,
    });

    expect(saved.activeStageId).toBe("easy-stage-3d");
    expect(saved.previousStageId).toBe("plan-conti");
    expect(saved.returnHref).toBe("/create?intent=my-story&idea=sky");
    expect(readProductionHandoffContext()?.projectTitle).toBe("옥상 시간여행");

    const nextHref = buildProductionStageHref("main-studio", saved);
    expect(nextHref).toContain("/studio?");
    expect(nextHref).toContain("projectId=proj-42");
    expect(nextHref).toContain("fromStage=easy-stage-3d");

    const bg3dHref = buildProductionStageHref("easy-stage-3d", saved, { useSecondary: true });
    expect(bg3dHref).toContain("/studio/bg3d");
    expect(bg3dHref).toContain("projectId=proj-42");
  });

  it("rejects external or protocol-relative return URLs fail-closed", () => {
    const saved = recordProductionStageJump({
      fromStageId: "main-studio",
      toStageId: "promo-cards",
      returnHref: "//evil.example/phish",
    });
    expect(saved.returnHref).toBe("/studio");
  });

  it("infers stage and neighbor links accurately across routes", () => {
    expect(inferProductionStageFromPath("/create")).toBe("plan-conti");
    expect(inferProductionStageFromPath("/studio/bg3d")).toBe("easy-stage-3d");
    expect(inferProductionStageFromPath("/studio/comic")).toBe("main-studio");
    expect(inferProductionStageFromPath("/studio/motion-webtoon")).toBe("motion-dubbing");
    expect(inferProductionStageFromPath("/showcase/promo")).toBe("promo-cards");
    expect(inferProductionStageFromPath("/studio/publish")).toBe("publish-release");

    expect(getNextProductionStage("plan-conti")?.id).toBe("easy-stage-3d");
    expect(getNextProductionStage("publish-release")).toBeNull();
    expect(getPreviousProductionStage("plan-conti")).toBeNull();
    expect(getPreviousProductionStage("publish-release")?.id).toBe("promo-cards");
  });
});
