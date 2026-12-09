import { describe, expect, it } from "vitest";
import { studioCleanPenImagePage, studioCleanPenImageStrokeElements } from "./studio-clean-pen-image-strokes";
import { CLEAN_PEN_TEST_PNG, CLEAN_PEN_TEST_STROKE } from "./studio-clean-pen-image-test-fixture";

describe("선 정리의 같은 궤적 지우기/그리기 순서", () => {
  it("손을 놓은 획마다 넓은 지우개와 좁은 정본 펜을 인접하게 투영한다", () => {
    const second = { ...CLEAN_PEN_TEST_STROKE, points: [30, 4, 30, 40], color: "#ff0000" };
    const page = studioCleanPenImagePage({ src: CLEAN_PEN_TEST_PNG, width: 721, height: 95 },
      [CLEAN_PEN_TEST_STROKE, second], "temporary-one");
    expect(page.elements.map(element => element.type === "draw" ? element.mode : element.type))
      .toEqual(["image", "eraser", "pen", "eraser", "pen"]);
    expect(page.elements[1]).toMatchObject({ points: CLEAN_PEN_TEST_STROKE.points, strokeWidth: 14, opacity: 1 });
    expect(page.elements[2]).toMatchObject({ points: CLEAN_PEN_TEST_STROKE.points, strokeWidth: 3,
      brush: "pen", pressureModel: "linear-residual-path-v3", paintModel: "layered-flow-v1", sampleSpacing: 0 });
    expect(page.elements[3]).toMatchObject({ points: second.points, strokeWidth: 14 });
    expect(page.elements[4]).toMatchObject({ points: second.points, strokeWidth: 3, stroke: "#ff0000" });
    expect(new Set(page.elements.map(element => element.id)).size).toBe(5);
    expect(page).toMatchObject({ canvasH: 95, hideMaster: true, paperGrainVisible: false });
  });
  it("원본 가변 포인터 배열을 임시 획과 공유하지 않는다", () => {
    const points = [10, 20, 30, 40];
    const pair = studioCleanPenImageStrokeElements({ ...CLEAN_PEN_TEST_STROKE, points }, 0);
    points[0] = 900;
    expect(pair[0].points).toEqual([10, 20, 30, 40]); expect(pair[1].points).toEqual(pair[0].points);
    expect(pair[0].pressures).toEqual([1, 1]); expect(pair[1].pressures).toEqual([1, 1]);
  });
  it.each([
    { penWidth: 14 }, { penWidth: 0 }, { eraseWidth: Number.NaN }, { color: "not-a-color" },
    { points: [1, 2, 3] }, { points: [0, 1, Number.POSITIVE_INFINITY, 2] },
  ])("잘못된 폭/색/궤적을 조용히 근사하지 않는다: %j", patch => {
    expect(() => studioCleanPenImageStrokeElements({ ...CLEAN_PEN_TEST_STROKE, ...patch }, 0)).toThrow();
  });
});
