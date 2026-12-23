/** 서로 닿은 말풍선을 이은 Studio 말풍선의 모양. 배율 1, 선은 필압과 상관없이 반지름 2(굵기 4)로 긋는다. */
import { describe, expect, it } from "vitest";
import type { ClipBrushStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-types";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import { clipBalloonArt } from "./clip-balloon-convert";
import { clipBalloonShapes, clipRingBounds, type ClipBalloonShape } from "./clip-balloon-shape";
import { CLIP_SIZE_BY_PRESSURE, clipBalloon, clipBox, clipBrushStyle, clipFillStyle, type ClipPointSpec } from "./clip-convert-test-kit";
import { clipHexColor } from "./clip-element-meta";
import { createClipVectorBudget } from "./clip-stroke-convert";

/** 테두리를 긋고, 다른 말풍선 안에 든 부분은 감춘다. */
const JOINED = 0x130;
const TAIL = 0x111;
const OUTLINED = 0x10;
const FILL_ONLY = 0x100;

function shapesOf(objects: readonly ClipVectorObject[], brushStyle: ClipBrushStyle = clipBrushStyle()): readonly ClipBalloonShape[] {
  const context = {
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    brushStyles: new Map([[1, brushStyle]]),
    brushPictures: null,
    fillStyles: new Map([[1, clipFillStyle()]]),
    budget: createClipVectorBudget(),
    colorOf: clipHexColor,
  };
  return clipBalloonShapes(objects, clipBalloonArt(objects, context, new Set()));
}

/** 둘레의 점들을 "x,y"로 적어 차례와 상관없이 견준다. */
const corners = ({ points }: ClipBalloonShape): readonly string[] =>
  points.flatMap((x, at) => (at % 2 === 0 ? [`${x},${points[at + 1]!}`] : [])).sort();

/** 둘레의 넓이. */
const area = ({ points }: ClipBalloonShape): number =>
  Math.abs(points.reduce((sum, x, at) => (at % 2 === 0 ? sum + x * points[(at + 3) % points.length]! - points[(at + 2) % points.length]! * points[at + 1]! : sum), 0)) / 2;

const ring = (count: number, radiusAt: (index: number) => number): readonly ClipPointSpec[] =>
  Array.from({ length: count }, (_value, index) => {
    const angle = (index / count) * 2 * Math.PI;
    return { x: 300 + radiusAt(index) * Math.cos(angle), y: 300 + radiusAt(index) * Math.sin(angle) };
  });

describe("clipBalloonShapes", () => {
  it("홀로 있는 말풍선은 제 둘레와 색, 굵기를 쓴다", () => {
    const [shape, ...others] = shapesOf([clipBalloon(clipBox(0, 0, 100, 60), OUTLINED, { mainColor: { r: 10, g: 20, b: 30 }, subColor: { r: 200, g: 210, b: 220 } })]);
    expect(others).toEqual([]);
    expect(shape).toMatchObject({ fill: "#c8d2dc", stroke: "#0a141e", strokeWidth: 4, isLeveled: false, members: [0] });
    expect(corners(shape!)).toEqual(["0,0", "0,60", "100,0", "100,60"]);
  });

  it("꼬리는 본체에 든 부분을 빼고 이어진다", () => {
    const [shape] = shapesOf([
      clipBalloon(clipBox(0, 0, 100, 60), JOINED),
      clipBalloon([{ x: 40, y: 30 }, { x: 60, y: 30 }, { x: 50, y: 90 }], TAIL),
    ]);
    // 꼬리의 두 변은 높이 60에서 본체의 아래쪽 변을 지난다.
    expect(corners(shape!)).toEqual(["0,0", "0,60", "100,0", "100,60", "45,60", "50,90", "55,60"]);
    expect(shape!.members).toEqual([0, 1]);
  });

  it("꼬리 표시가 없어도 겹쳐 둔 말풍선은 한 둘레가 된다", () => {
    const shapes = shapesOf([
      clipBalloon(clipBox(0, 0, 100, 60), JOINED),
      clipBalloon(clipBox(300, 0, 400, 60), JOINED),
      clipBalloon(clipBox(80, 40, 180, 100), JOINED),
      // 앞의 둘 사이를 잇는다.
      clipBalloon(clipBox(160, 20, 320, 50), JOINED),
    ]);
    expect(shapes.map(({ members }) => members)).toEqual([[0, 1, 2, 3]]);
    // 넓이는 넷의 합에서 겹친 곳(20×20, 20×10, 20×30)을 뺀 것이다.
    expect(area(shapes[0]!)).toBeCloseTo(6000 * 3 + 4800 - 400 - 200 - 600, 6);
  });

  it("닿지 않은 말풍선은 따로따로 바꾼다", () => {
    const shapes = shapesOf([clipBalloon(clipBox(0, 0, 40, 40), JOINED), clipBalloon(clipBox(41, 0, 80, 40), JOINED)]);
    expect(shapes.map(({ members }) => members)).toEqual([[0], [1]]);
  });

  it("다른 말풍선 안에 든 말풍선은 테두리가 보이지 않으므로 바깥 둘레만 남는다", () => {
    const shapes = shapesOf([clipBalloon(clipBox(20, 20, 40, 40), JOINED), clipBalloon(clipBox(0, 0, 100, 60), JOINED)]);
    expect(shapes.map(({ members, points }) => [members, clipRingBounds(points)])).toEqual([[[0, 1], { left: 0, top: 0, right: 100, bottom: 60 }]]);
  });

  it("안에 든 말풍선의 첫 점이 바깥 꼭짓점과 같은 높이여도 안에 든 것으로 본다", () => {
    const diamond = [{ x: 100, y: 0 }, { x: 200, y: 100 }, { x: 100, y: 200 }, { x: 0, y: 100 }];
    const shapes = shapesOf([clipBalloon(diamond, JOINED), clipBalloon(clipBox(90, 100, 110, 120), JOINED)]);
    expect(shapes.map(({ members }) => members)).toEqual([[0, 1]]);
    expect(corners(shapes[0]!)).toEqual(["0,100", "100,0", "100,200", "200,100"]);
  });

  it("겹쳤는데 테두리가 모두 보이면 한 둘레가 아니다", () => {
    expect(shapesOf([clipBalloon(clipBox(0, 0, 100, 60), OUTLINED), clipBalloon(clipBox(50, 30, 150, 90), OUTLINED)])).toEqual([]);
    // 안쪽에 든 것과, 겹친 넓이 없이 변만 가로지르는 것도 닿은 것이다.
    expect(shapesOf([clipBalloon(clipBox(20, 20, 40, 40), OUTLINED), clipBalloon(clipBox(0, 0, 100, 60), OUTLINED)])).toEqual([]);
    expect(shapesOf([clipBalloon(clipBox(0, 40, 100, 50), OUTLINED), clipBalloon(clipBox(40, 0, 50, 100), OUTLINED)])).toEqual([]);
  });

  it("고리처럼 이어져 가운데가 뚫리면 한 둘레가 아니다", () => {
    const sides = [clipBox(0, 0, 100, 20), clipBox(80, 0, 100, 100), clipBox(0, 80, 100, 100), clipBox(0, 0, 20, 100)];
    expect(shapesOf(sides.map((box, index) => clipBalloon(box.map(({ x, y }) => ({ x: x + index * 0.25, y: y + index * 0.125 })), JOINED)))).toEqual([]);
  });

  it.each([
    { name: "안쪽의 색이 다르다", second: { subColor: { r: 0, g: 0, b: 0 } } },
    { name: "테두리의 색이 다르다", second: { mainColor: { r: 255, g: 0, b: 0 } } },
    { name: "비쳐 보인다", second: { opacity: 0.5 } },
    { name: "안쪽을 칠하지 않는다", second: { fillStyleId: 9 } },
    { name: "닫히지 않았다", second: { closed: false, flags: 0x8 } },
  ])("이어진 말풍선 가운데 하나가 $name면 바꾸지 않는다", ({ second }) => {
    const pair = (own: Parameters<typeof clipBalloon>[2]): readonly ClipBalloonShape[] =>
      shapesOf([clipBalloon(clipBox(0, 0, 100, 60), JOINED), clipBalloon(clipBox(80, 40, 180, 100), JOINED, own)]);
    expect(pair({})).toHaveLength(1);
    expect(pair(second)).toEqual([]);
  });

  it("모두 칠하지 않으면 안이 비치는 말풍선이다", () => {
    expect(shapesOf([clipBalloon(clipBox(0, 0, 100, 60), JOINED, { fillStyleId: 9 })])).toMatchObject([{ fill: "transparent", stroke: "#000000" }]);
  });

  it("테두리가 없으면 하나뿐일 때만 안쪽의 둘레를 쓴다", () => {
    const [shape] = shapesOf([clipBalloon(clipBox(0, 0, 100, 60), FILL_ONLY)]);
    expect(shape).toMatchObject({ fill: "#ffffff", stroke: "transparent", strokeWidth: 0, isLeveled: false });
    expect(corners(shape!)).toEqual(["0,0", "0,60", "100,0", "100,60"]);
    expect(shapesOf([clipBalloon(clipBox(0, 0, 100, 60), FILL_ONLY), clipBalloon(clipBox(80, 40, 180, 100), FILL_ONLY)])).toEqual([]);
    // 안도 테두리도 없으면 보이는 것이 없다.
    expect(shapesOf([clipBalloon(clipBox(0, 0, 100, 60), FILL_ONLY, { fillStyleId: 9 })])).toEqual([]);
  });

  it("굵기는 길이로 고르게 나눈 평균이고, 눈에 띄게 달라지면 알리고, 붓 느낌이면 바꾸지 않는다", () => {
    const style = clipBrushStyle({}, {}, { SizeEffector: CLIP_SIZE_BY_PRESSURE });
    const pressed = (thin: number): readonly ClipBalloonShape[] =>
      shapesOf([clipBalloon(clipBox(0, 0, 100, 60).map((point, index) => ({ ...point, pressure: index % 2 === 0 ? 1 : thin })), OUTLINED)], style);
    expect(pressed(0.9)).toMatchObject([{ strokeWidth: 3.8, isLeveled: false }]);
    // 반지름이 1이 안 되는 선은 조금 더 가늘게 그어진다.
    expect(pressed(0.5)).toMatchObject([{ strokeWidth: 2.96, isLeveled: true }]);
    expect(pressed(0.2)).toEqual([]);
  });

  it("엷은 테두리는 바꾸지 않는다", () => {
    const faint = (flow: number): number => shapesOf([clipBalloon(clipBox(0, 0, 100, 60), OUTLINED)], clipBrushStyle({ StyleFlag: 0x1000 }, { FlowBase: flow }, { FlowEffector: { ...CLIP_SIZE_BY_PRESSURE, flags: 1 } })).length;
    expect(faint(0.9)).toBe(1);
    expect(faint(0.7)).toBe(0);
  });

  it("꼭짓점을 400개 안으로 줄이고, 줄일 수 없으면 바꾸지 않는다", () => {
    const [circle] = shapesOf([clipBalloon(ring(2_000, () => 250), OUTLINED)]);
    expect(circle!.points.length / 2).toBeLessThanOrEqual(400);
    expect(area(circle!)).toBeGreaterThan(Math.PI * 250 ** 2 * 0.999);
    expect(shapesOf([clipBalloon(ring(1_000, (index) => (index % 2 === 0 ? 250 : 240)), OUTLINED)])).toEqual([]);
    expect(shapesOf([clipBalloon(ring(300, (index) => (index % 2 === 0 ? 250 : 240)), OUTLINED)])).toHaveLength(1);
  });

  it("넓이가 없는 말풍선은 바꾸지 않는다", () => {
    expect(shapesOf([clipBalloon([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 0 }], FILL_ONLY)])).toEqual([]);
  });

  it("목록이 너무 길면 바꾸지 않는다", () => {
    const many = (count: number): number => shapesOf(Array.from({ length: count }, (_value, index) => clipBalloon(clipBox(index * 10, 0, index * 10 + 5, 5), OUTLINED))).length;
    expect(many(500)).toBe(500);
    expect(many(501)).toBe(0);
  });
});
