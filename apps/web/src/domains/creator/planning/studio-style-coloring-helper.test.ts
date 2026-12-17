import { describe, expect, it } from "vitest";

import { buildAutoColorLayerPlan } from "./studio-auto-color-layers";
import { buildContextHelperSuggestions } from "./studio-context-helper";
import {
  buildCustomStyleTrainingPlan,
  createCustomStyleProfile,
  planCustomStyleApplication,
} from "./studio-custom-style";

const profile = () => createCustomStyleProfile({
  id: "style-1",
  nameKo: "내 화풍",
  references: [{ id: "ref-1", labelKo: "참조 1" }, { id: "ref-2", labelKo: "참조 2" }],
  palette: ["#112233", "빨강"],
});

describe("커스텀 화풍", () => {
  it("참조와 팔레트를 검증해 저장한다", () => {
    expect(profile().palette).toEqual(["#112233"]);
    expect(profile().training).toBe("not-started");
    expect(() => createCustomStyleProfile({ id: "s", nameKo: "x", references: [] }))
      .toThrow("참조 이미지");
  });

  it("전 씬 자동 적용 목록을 계산한다", () => {
    const assignments = planCustomStyleApplication(profile(), ["a", "b", "c"]);
    expect(assignments.map((item) => item.sceneId)).toEqual(["a", "b", "c"]);
    expect(assignments[0]!.summaryKo).toContain("학습이 끝나면");
    const selected = createCustomStyleProfile({
      id: "s2", nameKo: "부분", references: [{ id: "r", labelKo: "r" }],
      applyScope: "selected-scenes", training: "ready",
    });
    expect(planCustomStyleApplication(selected, ["a", "b"], ["b"]).map((item) => item.sceneId))
      .toEqual(["b"]);
  });

  it("학습 계획은 단가 없이는 견적을 지어내지 않는다", () => {
    expect(buildCustomStyleTrainingPlan(profile()).estimatedCredits).toBeNull();
    expect(buildCustomStyleTrainingPlan(profile(), 5).estimatedCredits).toBe(10);
    expect(buildCustomStyleTrainingPlan(profile()).summaryKo)
      .toContain("승인 전에는 실행하지 않아요");
  });
});

describe("자동 채색 층 분리", () => {
  it("서버 채색은 층 분리 없음으로 정직하게 표시한다", () => {
    const plan = buildAutoColorLayerPlan({ source: "cloud-flat" });
    expect(plan.summaryKo).toContain("층 분리 없음");
    expect(plan.layers.every((layer) => !layer.editable)).toBe(true);
  });

  it("기기 채색은 분리된 층만 편집 가능하게 쌓는다", () => {
    const plan = buildAutoColorLayerPlan({
      source: "on-device-split",
      separatedKinds: ["line", "shading", "flat-color"],
    });
    expect(plan.layers.map((layer) => layer.kind))
      .toEqual(["flat-color", "shading", "highlight", "line"]);
    expect(plan.layers.filter((layer) => layer.editable)).toHaveLength(3);
    expect(plan.layers.find((layer) => layer.kind === "highlight")!.editable).toBe(false);
  });
});

describe("화면 맥락 도우미", () => {
  const base = {
    stage: "planning" as const,
    hasScript: false,
    sceneCount: 0,
    cutCount: 0,
    hasSelection: false,
    pendingReviewCount: 0,
    hasCustomStyle: false,
  };

  it("빈 화면에서는 시작을 제안한다", () => {
    expect(buildContextHelperSuggestions(base)[0]!.id).toBe("start-script");
  });

  it("상태에 맞는 제안을 모은다", () => {
    const suggestions = buildContextHelperSuggestions({
      ...base, stage: "coloring", hasScript: true, sceneCount: 3, pendingReviewCount: 2,
    });
    expect(suggestions.map((item) => item.id)).toContain("custom-style");
    expect(suggestions.map((item) => item.id)).toContain("review-pending");
    expect(suggestions.map((item) => item.id)).toContain("sketch-cuts");
  });

  it("막힌 곳이 없으면 흐름 유지를 제안한다", () => {
    const suggestions = buildContextHelperSuggestions({
      ...base, hasScript: true, sceneCount: 2, cutCount: 5, hasCustomStyle: true,
    });
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]!.id).toBe("keep-going");
  });
});
