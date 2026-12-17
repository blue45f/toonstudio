import { describe, expect, it } from "vitest";
import {
  appendSketchCutsToStoryMap,
  buildSketchServerAnalysisPlan,
  detectSketchCuts,
  mergeSketchCuts,
  moveSketchCut,
  removeSketchCut,
  resizeSketchCutEdge,
  sketchCutsToSceneCards,
  splitSketchCut,
  type SketchGrayGrid,
} from "./studio-sketch-storyboard";
import { mergeSceneCards } from "./studio-structure-scene-cards";

/** 흰 바탕에 검은 사각 테두리 칸들을 그린 격자를 만든다. */
function gridWithPanels(
  width: number,
  height: number,
  panels: readonly { x: number; y: number; w: number; h: number }[],
): SketchGrayGrid {
  const data = new Uint8ClampedArray(width * height).fill(255);
  for (const panel of panels) {
    for (let x = panel.x; x < panel.x + panel.w; x += 1) {
      data[panel.y * width + x] = 0;
      data[(panel.y + panel.h - 1) * width + x] = 0;
    }
    for (let y = panel.y; y < panel.y + panel.h; y += 1) {
      data[y * width + panel.x] = 0;
      data[y * width + panel.x + panel.w - 1] = 0;
      // 칸 안쪽에 그림 획을 흉내 낸다.
      if (y > panel.y + 4 && y < panel.y + panel.h - 5) {
        data[y * width + panel.x + Math.floor(panel.w / 2)] = 30;
      }
    }
  }
  return { width, height, data };
}

describe("detectSketchCuts", () => {
  it("여백으로 나뉜 2×2 칸을 읽는 순서대로 찾는다", () => {
    const grid = gridWithPanels(200, 200, [
      { x: 10, y: 10, w: 80, h: 80 },
      { x: 110, y: 10, w: 80, h: 80 },
      { x: 10, y: 110, w: 80, h: 80 },
      { x: 110, y: 110, w: 80, h: 80 },
    ]);
    const result = detectSketchCuts(grid);
    expect(result.cuts).toHaveLength(4);
    expect(result.cuts.map((cut) => cut.order)).toEqual([0, 1, 2, 3]);
    expect(result.cuts[0]?.rect.x).toBeCloseTo(0.05, 2);
    expect(result.cuts[1]?.rect.x).toBeCloseTo(0.55, 2);
    expect(result.cuts[2]?.rect.y).toBeCloseTo(0.55, 2);
    expect(result.inkRatio).toBeGreaterThan(0);
  });

  it("세로로 긴 웹툰 칸은 위에서 아래로 나눈다", () => {
    const grid = gridWithPanels(160, 480, [
      { x: 10, y: 10, w: 140, h: 130 },
      { x: 10, y: 170, w: 140, h: 130 },
      { x: 10, y: 330, w: 140, h: 130 },
    ]);
    const result = detectSketchCuts(grid);
    expect(result.cuts).toHaveLength(3);
    expect(result.cuts[0]?.rect.y).toBeLessThan(result.cuts[1]?.rect.y ?? 0);
    expect(result.cuts[1]?.rect.y).toBeLessThan(result.cuts[2]?.rect.y ?? 0);
  });

  it("빈 종이와 빈 격자에서는 후보를 지어내지 않는다", () => {
    const blank: SketchGrayGrid = {
      width: 100,
      height: 100,
      data: new Uint8ClampedArray(10000).fill(255),
    };
    expect(detectSketchCuts(blank).cuts).toHaveLength(0);
    expect(
      detectSketchCuts({ width: 0, height: 0, data: [] }).cuts,
    ).toHaveLength(0);
  });

  it("여백 없는 한 장 그림은 컷 하나로 둔다", () => {
    const grid = gridWithPanels(120, 120, [{ x: 5, y: 5, w: 110, h: 110 }]);
    expect(detectSketchCuts(grid).cuts).toHaveLength(1);
  });
});

describe("컷 조정", () => {
  const grid = gridWithPanels(200, 100, [
    { x: 10, y: 10, w: 80, h: 80 },
    { x: 110, y: 10, w: 80, h: 80 },
  ]);
  const detected = detectSketchCuts(grid).cuts;

  it("나누기·합치기·지우기·순서 바꾸기가 순서를 다시 매긴다", () => {
    expect(detected).toHaveLength(2);
    const split = splitSketchCut(detected, detected[0]?.id ?? "", "horizontal");
    expect(split).toHaveLength(3);
    expect(split.map((cut) => cut.order)).toEqual([0, 1, 2]);
    expect(split[0]?.source).toBe("manual");

    const merged = mergeSketchCuts(detected, detected.map((cut) => cut.id));
    expect(merged).toHaveLength(1);
    expect(merged[0]?.rect.width).toBeGreaterThan(0.8);

    const moved = moveSketchCut(detected, detected[1]?.id ?? "", -1);
    expect(moved[0]?.id).toBe(detected[1]?.id);

    const removed = removeSketchCut(detected, detected[0]?.id ?? "");
    expect(removed).toHaveLength(1);
    expect(removed[0]?.order).toBe(0);
  });

  it("변 조정은 이미지 경계와 최소 크기를 지킨다", () => {
    const resized = resizeSketchCutEdge(
      detected,
      detected[1]?.id ?? "",
      "right",
      0.5,
    );
    const cut = resized[1];
    expect((cut?.rect.x ?? 0) + (cut?.rect.width ?? 0)).toBeLessThanOrEqual(1);
    const shrunk = resizeSketchCutEdge(detected, detected[0]?.id ?? "", "bottom", -1);
    expect(shrunk[0]?.rect.height).toBeGreaterThanOrEqual(0.01);
  });
});

describe("장면 카드·구조 지도 변환", () => {
  const grid = gridWithPanels(200, 200, [
    { x: 10, y: 10, w: 80, h: 80 },
    { x: 110, y: 110, w: 80, h: 80 },
  ]);
  const cuts = detectSketchCuts(grid).cuts;

  it("장면 카드는 빈 슬롯으로 시작하고 안내에 위치 실측만 적는다", () => {
    const cards = sketchCutsToSceneCards(cuts, { idPrefix: "sketch-a" });
    expect(cards).toHaveLength(2);
    expect(cards[0]?.title).toBe("손그림 컷 1");
    expect(cards[0]?.goal).toBe("");
    expect(cards[0]?.guide).toContain("손그림 콘티에서 나눈 컷");
    // 같은 이미지를 다시 넣으면 기존 병합 규칙이 중복을 막는다.
    expect(mergeSceneCards(cards, cards)).toHaveLength(2);
  });

  it("구조 지도가 없으면 골격을 만들고, 다시 넣어도 노드가 겹치지 않는다", () => {
    const map = appendSketchCutsToStoryMap(null, cuts, {
      idPrefix: "sketch-a",
      workTitle: "내 작품",
    });
    const scenes = map.nodes.filter((node) => node.kind === "scene");
    // 골격의 첫 장면 + 손그림 컷 2개
    expect(scenes).toHaveLength(3);
    const again = appendSketchCutsToStoryMap(map, cuts, {
      idPrefix: "sketch-a",
    });
    expect(again.nodes).toHaveLength(map.nodes.length);
  });

  it("서버 분석 계획은 연결 안 됨을 그대로 밝힌다", () => {
    const plan = buildSketchServerAnalysisPlan({
      imageRef: "sketch-a",
      cuts,
    });
    expect(plan.status).toBe("not-connected");
    expect(plan.request.cuts).toHaveLength(cuts.length);
    expect(plan.steps.every((step) => step.needsServer)).toBe(true);
  });
});
