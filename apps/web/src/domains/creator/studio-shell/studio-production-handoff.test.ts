// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  STUDIO_PRODUCTION_HANDOFF_STAGES,
  STUDIO_PRODUCTION_HANDOFF_STORAGE_KEY,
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
  it("도구 두 가지를 따로 두고 소개와 같은 일곱 단계로 작업한다", () => {
    expect(STUDIO_PRODUCTION_HANDOFF_STAGES.map(({ stageKey }) => stageKey)).toEqual([
      "plan", "world", "script", "art", "review", "save", "release",
    ]);
    expect(STUDIO_PRODUCTION_HANDOFF_STAGES.map((s) => s.primaryHref)).toEqual([
      "/story-lab", "/studio/assets/characters/new", "/studio/comic",
      "/studio", "/home", "/studio/publish", "/production",
    ]);
    expect(STUDIO_PRODUCTION_HANDOFF_STAGES[2]?.secondaryHref).toBe("/studio/easy-comic");
    expect(STUDIO_PRODUCTION_HANDOFF_STAGES[4]?.secondaryHref).toBe("/production/projects/sample-project/review");
  });

  it("탭에는 복귀 위치만 남기고 제목과 아이디어는 현재 화면에서만 쓴다", () => {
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
    expect(saved.returnHref).toBe("/create?intent=my-story");
    expect(saved.ideaSummary).toBe("옥상 문을 열면 아침으로 돌아간다");
    expect(saved.projectTitle).toBe("옥상 시간여행");
    expect(readProductionHandoffContext()).toMatchObject({
      projectId: "proj-42", returnHref: "/create?intent=my-story",
      projectTitle: null, ideaSummary: null, cutCount: null,
    });
    const raw = window.sessionStorage.getItem(STUDIO_PRODUCTION_HANDOFF_STORAGE_KEY);
    expect(raw).toBeTruthy();
    expect(raw).not.toMatch(/옥상|ideaSummary|projectTitle|cutCount|idea=sky/u);
    window.sessionStorage.setItem(STUDIO_PRODUCTION_HANDOFF_STORAGE_KEY, JSON.stringify(saved));
    expect(readProductionHandoffContext()?.ideaSummary).toBeNull();

    const nextHref = buildProductionStageHref("main-studio", saved);
    expect(nextHref).toContain("/studio?");
    expect(nextHref).toContain("projectId=proj-42");
    expect(nextHref).toContain("fromStage=easy-stage-3d");

    const easy = buildProductionStageHref("easy-stage-3d", saved, { useSecondary: true });
    expect(easy).toContain("/studio/easy-comic");
    expect(easy).toContain("projectId=proj-42");
    expect(buildProductionStageHref("plan-conti", saved, { useSecondary: true })).toBe("/create?intent=my-story");
    expect(buildProductionStageHref("team-review", saved, { useSecondary: true })).toBe("/production/projects/sample-project/review");
    expect(buildProductionStageHref("series-management", saved)).toBe("/production");
    expect(buildProductionStageHref("team-review", saved)).toBe("/studio/p/proj-42/review?view=inbox");
    expect(buildProductionStageHref("publish-release", saved)).toBe("/studio/p/proj-42/export?view=preflight");
    expect(buildProductionStageHref("publish-release", { projectId: ".." })).toBe("/studio/publish");
    expect(buildProductionStageHref("team-review", { projectId: " " })).toBe("/home");
    expect(buildProductionStageHref("publish-release", saved, { useSecondary: true })).toBe("/publish");
  });

  it("다른 작품으로 옮길 때 이전 작품 제목과 대본을 재사용하지 않는다", () => {
    recordProductionStageJump({
      fromStageId: "plan-conti", toStageId: "main-studio", projectId: "old",
      projectTitle: "저녁 항구", ideaSummary: "갈매기가 종이를 물었다", cutCount: 8,
    });
    const changed = recordProductionStageJump({
      fromStageId: "main-studio", toStageId: "team-review", projectId: "new",
    });
    expect(changed).toMatchObject({ projectId: "new", projectTitle: null, ideaSummary: null, cutCount: null });
  });

  it("작품을 고르지 않았다고 명시한 화면에서는 기존 원고 번호도 넘기지 않는다", () => {
    recordProductionStageJump({ fromStageId: "plan-conti", toStageId: "main-studio", projectId: "old" });
    const result = recordProductionStageJump({ fromStageId: "main-studio", toStageId: "team-review", projectId: null });
    expect(result.projectId).toBeNull();
    expect(buildProductionStageHref("publish-release", result)).toBe("/studio/publish");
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
    expect(inferProductionStageFromPath("/studio/comic")).toBe("easy-stage-3d");
    expect(inferProductionStageFromPath("/studio/p/demo/review")).toBe("team-review");
    expect(inferProductionStageFromPath("/production/projects/demo/review")).toBe("team-review");
    expect(inferProductionStageFromPath("/production/projects/demo")).toBe("series-management");
    expect(inferProductionStageFromPath("/studio/p/demo/export")).toBe("publish-release");
    expect(inferProductionStageFromPath("/studio/motion-webtoon")).toBe("motion-dubbing");
    expect(inferProductionStageFromPath("/showcase/promo")).toBe("promo-cards");
    expect(inferProductionStageFromPath("/studio/publish")).toBe("publish-release");

    expect(getNextProductionStage("plan-conti")?.id).toBe("character-world");
    expect(getNextProductionStage("main-studio")?.id).toBe("team-review");
    expect(getNextProductionStage("publish-release")?.id).toBe("series-management");
    expect(getNextProductionStage("series-management")).toBeNull();
    expect(getPreviousProductionStage("plan-conti")).toBeNull();
    expect(getPreviousProductionStage("publish-release")?.id).toBe("team-review");
  });
});
