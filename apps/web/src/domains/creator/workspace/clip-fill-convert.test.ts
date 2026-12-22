import { describe, expect, it } from "vitest";
import type { ClipFillStyle, ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipBalloon, clipBox, clipFill, clipFillStyle } from "./clip-convert-test-kit";
import { clipHexColor } from "./clip-element-meta";
import { clipFillDrawFields, clipFillShape, type ClipFillContext, type ClipFillShape } from "./clip-fill-convert";
import { createClipVectorBudget } from "./clip-stroke-convert";

const ERASE_NOTE = "아래를 지우는 채움은 가져오지 못했어요.";

/** 도형과 남은 안내. `main`을 주지 않으면 자신이 주 말풍선이다. */
function fill(object: ClipVectorObject, context: Partial<ClipFillContext> = {}, main = object): { readonly shape: ClipFillShape | null; readonly notes: readonly string[] } {
  const notes = new Set<string>();
  const shape = clipFillShape(object, main, { scale: 1, offsetX: 0, offsetY: 0, fillStyles: new Map([[1, clipFillStyle()]]), budget: createClipVectorBudget(), colorOf: clipHexColor, ...context }, notes);
  return { shape, notes: [...notes] };
}
const styled = (style: Partial<ClipFillStyle>): Partial<ClipFillContext> => ({ fillStyles: new Map([[1, clipFillStyle(style)]]) });

describe("clipFillShape", () => {
  const box = clipBox(0, 0, 40, 20);

  it("채움 객체는 주 색과 불투명도로 둘레를 페이지 좌표에 옮긴다", () => {
    const object = clipFill(box, { mainColor: { r: 255, g: 128, b: 0 }, opacity: 0.5 });
    expect(fill(object, { scale: 0.5, offsetX: 10, offsetY: 4 })).toEqual({
      shape: { points: [5, 2, 25, 2, 25, 12, 5, 12], color: "#ff8000", opacity: 0.5 },
      notes: [],
    });
  });

  it("말풍선은 주 말풍선의 보조 색으로 칠하고, 칠하지 않는 말풍선은 null이다", () => {
    const main = clipBalloon(box, 0x10, { subColor: { r: 1, g: 2, b: 3 } });
    expect(fill(clipBalloon(box, 0x111, { fillStyleId: 0 }), {}, main).shape).toMatchObject({ color: "#010203", opacity: 1 });
    expect(fill(clipBalloon(box, 0x50))).toEqual({ shape: null, notes: [] });
  });

  it("투명하거나 설정을 찾지 못한 채움은 조용히 뺀다", () => {
    expect(fill(clipFill(box, { opacity: 0 }))).toEqual({ shape: null, notes: [] });
    expect(fill(clipFill(box, { fillStyleId: 9 }))).toEqual({ shape: null, notes: [] });
    // 설정을 읽지 않았으면 보통 색칠로 본다.
    expect(fill(clipFill(box, { fillStyleId: 9 }), { fillStyles: null }).shape).not.toBeNull();
  });

  it("아래를 지우는 채움은 색칠하지 않고 알린다", () => {
    expect(fill(clipFill(box), styled({ compositeMode: 27 }))).toEqual({ shape: null, notes: [ERASE_NOTE] });
    expect(fill(clipFill(box), styled({ compositeMode: 31 }))).toMatchObject({ shape: {}, notes: [] });
  });

  it("좌표가 유한하지 않으면 알린다", () => {
    expect(fill(clipFill([...box, { x: 0, y: Number.POSITIVE_INFINITY }]))).toEqual({ shape: null, notes: ["좌표가 잘못된 도형은 가져오지 못했어요."] });
  });

  it("세 점이 안 되거나 한 줄로 접힌 도형은 조용히 뺀다", () => {
    expect(fill(clipFill([]))).toEqual({ shape: null, notes: [] });
    expect(fill(clipFill([{ x: 0, y: 0 }, { x: 9, y: 9 }]))).toEqual({ shape: null, notes: [] });
    expect(fill(clipFill([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 9, y: 0 }]))).toEqual({ shape: null, notes: [] });
  });

  it("곡선은 둘레에서 거의 벗어나지 않게 나눈다", () => {
    const circle = Array.from({ length: 12 }, (_value, index) => ({ x: 50 + 40 * Math.cos((index * Math.PI) / 6), y: 50 + 40 * Math.sin((index * Math.PI) / 6) }));
    const { points } = fill(clipFill(circle, { curve: "spline" })).shape!;
    expect(points.length / 2).toBeGreaterThan(24);
    expect(points.length / 2).toBeLessThan(80);
    for (let index = 0; index < points.length; index += 2) expect(Math.abs(Math.hypot(points[index]! - 50, points[index + 1]! - 50) - 40)).toBeLessThan(0.5);
  });

  it("꼭짓점 한도를 쓰고, 모자라면 알린다", () => {
    const budget = { ...createClipVectorBudget(), vertices: 7 };
    expect(fill(clipFill(box), { budget }).shape).not.toBeNull();
    expect(budget.vertices).toBe(3);
    expect(fill(clipFill(box), { budget })).toEqual({ shape: null, notes: ["도형이 너무 많거나 복잡해 일부를 가져오지 못했어요."] });
    expect(budget.vertices).toBe(3);
  });
});

describe("clipFillDrawFields", () => {
  it("테두리 없이 안쪽만 짝홀 규칙으로 칠하는 획 칸을 만든다", () => {
    const shape: ClipFillShape = { points: [0, 0, 9, 0, 9, 9], color: "#123456", opacity: 1 };
    const fields = clipFillDrawFields(shape);
    expect(fields).toEqual({ type: "draw", mode: "pen", points: [0, 0, 9, 0, 9, 9], stroke: "transparent", strokeWidth: 1, fill: "#123456", fillRule: "evenodd", sampleSpacing: 1 });
    expect(fields.points).not.toBe(shape.points);
  });
});
