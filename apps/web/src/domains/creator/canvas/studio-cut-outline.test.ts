import { isStudioFramePolygonPoints } from "@toonstudio/contracts/studio-authoring-geometry";
import { beforeAll, describe, expect, it } from "vitest";

import { generateRoughFrameOutline } from "../comic/studio-frame-polygon-author";
import { loadPolygonClipping } from "../vector/studio-polygon-union";
import { frameAbsolutePolygon, planPanelSplit, polygonAreaAbs, type FrameLikeShape, type Point } from "./panel-split";
import { joinStudioCutOutlines, studioCutRing, type StudioCutOutlineJoin, type StudioPolygonClipping } from "./studio-cut-outline";

let clipping: StudioPolygonClipping;
beforeAll(async () => { clipping = await loadPolygonClipping(); });

const box = (x: number, y: number, width: number, height: number): FrameLikeShape => ({ x, y, width, height });
const joined = (first: FrameLikeShape, second: FrameLikeShape): StudioCutOutlineJoin => {
  const result = joinStudioCutOutlines(first, second, clipping);
  if (!result.ok) throw new Error(result.reason);
  return result;
};
const reasonOf = (first: FrameLikeShape, second: FrameLikeShape) => {
  const result = joinStudioCutOutlines(first, second, clipping);
  return result.ok ? null : result.reason;
};
/** 꼭짓점을 순서와 상관없이 견준다. 저장할 때 0.01px로 반올림하므로 그만큼은 봐준다. */
const cornersOf = (shape: FrameLikeShape): string[] => {
  const flat = frameAbsolutePolygon(shape);
  return flat.flatMap((x, index) => (index % 2 === 0 ? [`${Math.round(x * 10) / 10},${Math.round(flat[index + 1]! * 10) / 10}`] : [])).toSorted();
};
const splitAcross = (frame: FrameLikeShape, a: Point, b: Point, gutterPx: number): [FrameLikeShape, FrameLikeShape] => {
  const plan = planPanelSplit({ frame, line: { a, b }, gutterPx });
  if (!plan) throw new Error("나누지 못한 줄");
  return [plan.shapeA, plan.shapeB];
};
/** 네 모서리를 반지름 `radius`로 둥글린 네모. */
const rounded = (x: number, y: number, width: number, height: number, radius: number): FrameLikeShape => {
  const centres = [[width - radius, radius, -90], [width - radius, height - radius, 0], [radius, height - radius, 90], [radius, radius, 180]] as const;
  const points = centres.flatMap(([cx, cy, start]) => Array.from({ length: 13 }, (_, step) => (start + step * 7.5) * (Math.PI / 180))
    .flatMap((angle) => [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]));
  return { x, y, width, height, points };
};

describe("컷 둘의 둘레를 하나로 잇기", () => {
  it.each([
    { name: "위아래로 나눈 컷", first: box(24, 24, 672, 230), second: box(24, 278, 672, 230), whole: box(24, 24, 672, 484), gap: 24 },
    { name: "양옆으로 나눈 컷", first: box(24, 24, 300, 480), second: box(344, 24, 352, 480), whole: box(24, 24, 672, 480), gap: 20 },
    { name: "간격 없이 붙은 컷", first: box(0, 0, 200, 100), second: box(0, 100, 200, 100), whole: box(0, 0, 200, 200), gap: 0 },
    { name: "겹쳐 놓은 컷", first: box(0, 0, 200, 120), second: box(0, 80, 200, 120), whole: box(0, 0, 200, 200), gap: 0 },
    { name: "멀리 떨어진 컷", first: box(24, 24, 672, 200), second: box(24, 900, 672, 200), whole: box(24, 24, 672, 1076), gap: 676 },
    { name: "1px 어긋난 컷", first: box(24, 24, 672, 230), second: box(25, 278, 671, 230), whole: box(24, 24, 672, 484), gap: 24 },
  ])("$name은 네모난 컷 하나가 된다", ({ first, second, whole, gap }) => {
    for (const join of [joined(first, second), joined(second, first)]) {
      expect(join.shape).toEqual({ ...whole, points: undefined });
      expect(join.gap).toBeCloseTo(gap, 5);
    }
  });

  it.each([
    { a: { x: 0, y: 60 }, b: { x: 720, y: 460 }, gutter: 24 },
    { a: { x: 0, y: 420 }, b: { x: 720, y: 130 }, gutter: 96 },
    { a: { x: 300, y: 0 }, b: { x: 420, y: 540 }, gutter: 40 },
    { a: { x: 100, y: 0 }, b: { x: 640, y: 540 }, gutter: 24 },
    { a: { x: 24, y: 200 }, b: { x: 200, y: 0 }, gutter: 24 },
  ])("비스듬히 나눈 컷은 나누기 전의 네모로 돌아온다 ($a.x,$a.y → $b.x,$b.y, 간격 $gutter)", ({ a, b, gutter }) => {
    const whole = box(24, 24, 672, 480);
    const join = joined(...splitAcross(whole, a, b, gutter));
    expect(join.shape).toEqual({ ...whole, points: undefined });
    expect(join.gap).toBeCloseTo(gutter, 1);
  });

  it("기운 컷과 여러 각으로 된 컷도 나누기 전의 모양으로 돌아온다", () => {
    const slanted: FrameLikeShape = { ...box(24, 24, 672, 480), points: [80, 0, 672, 0, 590, 480, 0, 480] };
    const notched: FrameLikeShape = { ...box(0, 0, 600, 400), points: [0, 0, 600, 0, 600, 300, 420, 300, 420, 400, 0, 400] };
    expect(cornersOf(joined(...splitAcross(slanted, { x: 0, y: 200 }, { x: 720, y: 260 }, 24)).shape)).toEqual(cornersOf(slanted));
    expect(cornersOf(joined(...splitAcross(notched, { x: -10, y: 150 }, { x: 610, y: 120 }, 24)).shape)).toEqual(cornersOf(notched));
  });

  it("너비가 다르면 함께 마주 보는 만큼만 메우고 두 컷의 모양은 바꾸지 않는다", () => {
    const join = joined(box(0, 0, 600, 200), box(100, 224, 300, 200));
    expect(cornersOf(join.shape)).toEqual(["0,0", "0,200", "100,200", "100,424", "400,200", "400,424", "600,0", "600,200"].toSorted());
    expect(polygonAreaAbs(frameAbsolutePolygon(join.shape))).toBeCloseTo(600 * 200 + 300 * 200 + 300 * 24, 1);
  });

  it("모서리가 둥근 컷은 맞닿는 쪽에 홈이 남지 않고 바깥 모서리만 둥글다", () => {
    const { shape } = joined(rounded(0, 0, 600, 200, 30), rounded(0, 224, 600, 200, 30));
    const whole = rounded(0, 0, 600, 424, 30);
    expect([shape.x, shape.y, shape.width, shape.height]).toEqual([0, 0, 600, 424]);
    expect(polygonAreaAbs(frameAbsolutePolygon(shape))).toBeCloseTo(polygonAreaAbs(frameAbsolutePolygon(whole)), -1);
    // 옆변 가운데에 꼭짓점이 남지 않아야 곧은 변이다.
    const flat = frameAbsolutePolygon(shape);
    expect(flat.filter((y, index) => index % 2 === 1 && y > 31 && y < 393)).toEqual([]);
  });

  it("모서리가 둥근 컷과 네모난 컷을 합쳐도 홈이 남지 않는다", () => {
    const { shape } = joined(rounded(0, 0, 600, 200, 30), box(0, 224, 600, 200));
    const flat = frameAbsolutePolygon(shape);
    expect(flat.filter((y, index) => index % 2 === 1 && y > 31 && y < 423)).toEqual([]);
  });

  it("모서리가 둥근 컷의 너비가 서로 달라도 좁은 컷의 너비만큼만 메운다", () => {
    const [narrow, wide] = [rounded(100, 100, 215, 200, 30), rounded(123, 352, 643, 200, 30)];
    const areaOf = (shape: FrameLikeShape) => polygonAreaAbs(frameAbsolutePolygon(shape));
    // 함께 마주 보는 너비 192px의 간격과, 그 안에서 메운 둥근 모서리만큼 늘어난다.
    const added = areaOf(joined(narrow, wide).shape) - areaOf(narrow) - areaOf(wide);
    expect(added).toBeGreaterThan(192 * 52);
    expect(added).toBeLessThan(192 * 52 + 900);
  });

  it("옆변이 벌어진 컷은 잘록한 모양을 지킨다", () => {
    const upper: FrameLikeShape = { ...box(0, 0, 400, 200), points: [0, 0, 400, 0, 300, 200, 100, 200] };
    const lower: FrameLikeShape = { ...box(0, 224, 400, 200), points: [100, 0, 300, 0, 400, 200, 0, 200] };
    expect(polygonAreaAbs(frameAbsolutePolygon(joined(upper, lower).shape))).toBeCloseTo(2 * 300 * 200 + 200 * 24, 1);
  });

  describe("손그림처럼 거친 테두리를 두른 컷", () => {
    const rough = (seed: string, frame: FrameLikeShape): FrameLikeShape => ({ ...frame, points: [...generateRoughFrameOutline({ id: seed, ...frame }).closedLocalPoints] });
    const upper = box(24, 24, 672, 230), lower = box(24, 278, 672, 230);

    it.each([
      { name: "둘 다 거친", first: rough("a", upper), second: rough("b", lower) },
      { name: "위만 거친", first: rough("c", upper), second: lower },
      { name: "아래만 거친", first: upper, second: rough("d", lower) },
    ])("$name 컷은 간격이 모두 메워지고 바깥 테두리는 거친 그대로다", ({ first, second }) => {
      const { shape, gap } = joined(first, second);
      expect(Math.abs(gap - 24)).toBeLessThan(6);
      const spots = studioCutRing(shape);
      for (const [x, y] of spots) if (y > 235 && y < 297) expect(Math.min(Math.abs(x - 24), Math.abs(x - 696))).toBeLessThan(6);
      expect(Math.abs(polygonAreaAbs(frameAbsolutePolygon(shape)) - 672 * 484)).toBeLessThan(672 * 6);
      expect(spots.length).toBeGreaterThan(30);
    });

    it("너비가 다르면 함께 마주 보는 만큼만 메운다", () => {
      const { shape } = joined(rough("a", upper), rough("e", box(200, 278, 300, 230)));
      expect(Math.abs(polygonAreaAbs(frameAbsolutePolygon(shape)) - (672 * 230 + 300 * 230 + 300 * 24))).toBeLessThan(672 * 6);
      const inGap = studioCutRing(shape).filter(([, y]) => y > 262 && y < 270);
      expect(inGap).toEqual([]);
    });

    it("거친 컷을 나누었다가 합치면, 간격이 삼킨 흔들림만 빼고 나누기 전의 모양이다", () => {
      const whole = rough("f", box(24, 24, 672, 480));
      const { shape } = joined(...splitAcross(whole, { x: 0, y: 200 }, { x: 720, y: 260 }, 24));
      const kept = new Set(cornersOf(shape));
      const isOutsideGap = ([x, y]: readonly [number, number]) => Math.abs(y - (200 + x / 12)) > 14;
      expect(studioCutRing(whole).filter(isOutsideGap).map(([x, y]) => `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`).filter((spot) => !kept.has(spot))).toEqual([]);
      expect(Math.abs(polygonAreaAbs(frameAbsolutePolygon(shape)) - polygonAreaAbs(frameAbsolutePolygon(whole)))).toBeLessThan(120);
    });
  });

  it("마주 보는 변 가운데에 꼭짓점이 있어도 간격을 모두 메운다", () => {
    const upper: FrameLikeShape = { ...box(0, 0, 400, 200), points: [0, 0, 400, 0, 400, 200, 250, 200, 0, 200] };
    expect(joined(upper, box(0, 224, 400, 200)).shape).toEqual({ ...box(0, 0, 400, 424), points: undefined });
  });

  it("마주 보는 변이 없으면 합치지 않는다", () => {
    expect(reasonOf(box(0, 0, 200, 200), box(260, 260, 200, 200))).toBe("apart");
    expect(reasonOf(box(0, 0, 200, 200), box(190, 260, 200, 200))).toBe("apart");
  });

  it("가운데가 비는 모양은 컷으로 저장할 수 없어 합치지 않는다", () => {
    const left: FrameLikeShape = { ...box(0, 0, 200, 400), points: [0, 0, 200, 0, 200, 100, 100, 100, 100, 300, 200, 300, 200, 400, 0, 400] };
    const right: FrameLikeShape = { ...box(220, 0, 200, 400), points: [0, 0, 200, 0, 200, 400, 0, 400, 0, 300, 100, 300, 100, 100, 0, 100] };
    expect(reasonOf(left, right)).toBe("hole");
  });

  it("꼭짓점이 저장 한도를 넘으면 합치지 않고, 넘지 않으면 저장할 수 있는 모양을 준다", () => {
    const comb = (y: number, teeth: number): FrameLikeShape => ({
      ...box(0, y, teeth * 8, 200),
      points: [0, 200, ...Array.from({ length: teeth }, (_, index) => [index * 8, 20, index * 8 + 4, 0]).flat(), teeth * 8, 20, teeth * 8, 200],
    });
    const base = (teeth: number) => box(0, 224, teeth * 8, 100);
    const { shape } = joined(comb(0, 60), base(60));
    expect(isStudioFramePolygonPoints(shape.points)).toBe(true);
    expect(reasonOf(comb(0, 130), base(130))).toBe("too-complex");
  });
});
