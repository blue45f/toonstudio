import { describe, expect, it } from "vitest";
import type { ClipBrushStyle, ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document";
import { CLIP_SIZE_BY_PRESSURE, clipBrushStyle, clipFaintBrushStyle, clipStroke, type ClipPointSpec } from "./clip-convert-test-kit";
import { convertClipStrokes, createClipVectorBudget, type ClipConvertedStrokes, type ClipStrokeContext } from "./clip-stroke-convert";

const ERASER = 27;
const TEXTURE = "브러시 질감은 복원되지 않고 일반 선으로 가져왔어요.";
const ERASED = "지우개로 지운 자리는 앞선 획을 잘라서 가져왔어요.";

const line = (fromX: number, fromY: number, toX: number, toY: number): readonly ClipPointSpec[] => [{ x: fromX, y: fromY }, { x: toX, y: toY }];

/** 브러시 번호마다 쓸 설정. 1번은 굳은 불투명 펜, 2번은 지우개다. */
const styles = (...more: readonly (readonly [number, ClipBrushStyle])[]): ReadonlyMap<number, ClipBrushStyle> =>
  new Map([[1, clipBrushStyle()], [2, clipBrushStyle({ CompositeMode: ERASER })], ...more]);

const convert = (objects: readonly ClipVectorObject[], context: Partial<ClipStrokeContext> = {}): Promise<ClipConvertedStrokes> =>
  convertClipStrokes(objects, { scale: 1, offsetX: 0, offsetY: 0, brushStyles: styles(), budget: createClipVectorBudget(), pace: async () => {}, ...context });

/** 선마다 양 끝의 x와 가장 굵은 반지름. */
const extents = ({ strokes }: ClipConvertedStrokes): number[][] =>
  strokes.map(({ ink }) => [Math.round(ink.x[0]!), Math.round(ink.x.at(-1)!), Math.max(...ink.radius)]);

describe("convertClipStrokes", () => {
  it("획을 페이지 좌표의 폭 있는 선으로 옮긴다", async () => {
    const object = clipStroke(line(0, 0, 100, 40), 12);
    const { strokes, notes, hasEraser } = await convert([object], { scale: 0.5, offsetX: 10, offsetY: 20 });
    expect(strokes).toEqual([{ object, density: 1, ink: { x: [5, 55], y: [10, 30], radius: [6, 6] } }]);
    expect(notes).toEqual([]);
    expect(hasEraser).toBe(false);
  });

  it("필압과 폭 배율이 브러시 설정대로 폭에 든다", async () => {
    const points = [{ x: 0, y: 0, pressure: 0.25 }, { x: 100, y: 0, pressure: 1, width: 0.5 }];
    const radiusEnds = async (brushStyles: ReadonlyMap<number, ClipBrushStyle> | null): Promise<number[]> => {
      const [stroke] = (await convert([clipStroke(points, 40)], { brushStyles })).strokes;
      return [stroke!.ink.radius[0]!, stroke!.ink.radius.at(-1)!].map((value) => Math.round(value * 100) / 100);
    };
    expect(await radiusEnds(styles([1, clipBrushStyle({}, {}, { SizeEffector: CLIP_SIZE_BY_PRESSURE })]))).toEqual([10, 20]);
    // 필압 효과가 없는 설정과 읽지 않은 설정은 배율만 곱한다.
    expect(await radiusEnds(styles())).toEqual([40, 20]);
    expect(await radiusEnds(null)).toEqual([40, 20]);
  });

  it("점이 하나인 획도 점으로 옮긴다", async () => {
    expect((await convert([clipStroke([{ x: 7, y: 8 }], 3)])).strokes.map(({ ink }) => ink)).toEqual([{ x: [7], y: [8], radius: [3] }]);
  });

  it("옅은 브러시의 진하기를 돌려준다", async () => {
    const { strokes } = await convert([clipStroke(line(0, 0, 100, 0), 20)], { brushStyles: styles([1, clipFaintBrushStyle(0.25)]) });
    expect(strokes[0]!.density).toBeCloseTo(0.25, 2);
  });

  it("지우개 획은 선으로 남기지 않고 앞선 획만 자른다", async () => {
    const converted = await convert([
      clipStroke(line(0, 0, 100, 0), 2),
      clipStroke(line(50, -20, 50, 20), 10, { brushStyleId: 2 }),
      clipStroke(line(0, 0, 90, 0), 2),
    ]);
    expect(extents(converted)).toEqual([[0, 40, 2], [60, 100, 2], [0, 90, 2]]);
    expect(converted.notes).toEqual([ERASED]);
    expect(converted.hasEraser).toBe(true);
  });

  it("지우개가 아무것도 지우지 않으면 안내하지 않는다", async () => {
    const converted = await convert([clipStroke(line(0, 0, 100, 0), 2), clipStroke(line(0, 50, 100, 50), 10, { brushStyleId: 2 })]);
    expect(extents(converted)).toEqual([[0, 100, 2]]);
    expect(converted).toMatchObject({ notes: [], hasEraser: true });
  });

  it("지우개 여러 개가 같은 획을 거듭 자르고, 모두 지워진 획은 사라진다", async () => {
    const converted = await convert([
      clipStroke(line(0, 0, 100, 0), 2),
      clipStroke(line(20, 0, 30, 0), 2),
      clipStroke(line(25, -20, 25, 20), 10, { brushStyleId: 2 }),
      clipStroke(line(75, -20, 75, 20), 10, { brushStyleId: 2 }),
    ]);
    // 둘째 획은 x가 18에서 32까지라 첫 지우개(15~35)에 모두 덮인다.
    expect(extents(converted)).toEqual([[0, 15, 2], [35, 65, 2], [85, 100, 2]]);
  });

  it("보이지 않을 만큼 작은 조각은 버린다", async () => {
    // 왼쪽에는 길이 0.03px쯤의 조각만 남는다.
    const converted = await convert([clipStroke(line(0, 0, 100, 0), 2), clipStroke(line(8.03, -20, 8.03, 20), 10, { brushStyleId: 2 })]);
    expect(extents(converted)).toEqual([[18, 100, 2]]);
  });

  it("진하기가 절반이 안 되는 지우개는 적용하지 않고 알린다", async () => {
    const faint = "연한 지우개 획은 적용하지 못해 원본보다 진하게 보일 수 있어요.";
    const withEraser = (flow: number, opacity = 1): Promise<ClipConvertedStrokes> =>
      convert([clipStroke(line(0, 0, 100, 0), 2), clipStroke(line(50, -20, 50, 20), 10, { brushStyleId: 2, opacity })], {
        brushStyles: styles([2, clipFaintBrushStyle(flow, { CompositeMode: ERASER })]),
      });
    expect(await withEraser(0.45)).toMatchObject({ strokes: [{}], notes: [faint], hasEraser: true });
    expect(await withEraser(0.55)).toMatchObject({ strokes: [{}, {}], notes: [ERASED] });
    // 객체의 불투명도도 지우는 세기에 든다.
    expect(await withEraser(1, 0.45)).toMatchObject({ strokes: [{}], notes: [faint] });
  });

  it("지우개 계산이 한도를 넘으면 그 뒤의 지우개를 적용하지 않고 한 번 알린다", async () => {
    const budget = { vertices: 1_000, erase: { checks: 5 } };
    const eraser = (x: number) => clipStroke(line(x, -20, x, 20), 10, { brushStyleId: 2 });
    const converted = await convert([clipStroke(line(0, 0, 100, 0), 2), eraser(50), eraser(20)], { budget });
    expect(extents(converted)).toEqual([[0, 100, 2]]);
    expect(converted.notes).toEqual(["지우개 획이 너무 많아 일부는 적용하지 못했어요."]);
  });

  it("보이지 않는 획은 조용히 뺀다", async () => {
    const converted = await convert([clipStroke(line(0, 0, 9, 0), 2, { opacity: 0 }), clipStroke(line(0, 0, 9, 0), 0), clipStroke([], 2)]);
    expect(converted).toMatchObject({ strokes: [], notes: [] });
  });

  it("투명한 지우개는 아무것도 지우지 않고, 지우개로 세지도 않는다", async () => {
    const converted = await convert([clipStroke(line(0, 0, 100, 0), 2), clipStroke(line(50, -20, 50, 20), 10, { brushStyleId: 2, opacity: 0 })]);
    expect(converted).toMatchObject({ strokes: [{}], notes: [], hasEraser: false });
  });

  it("좌표가 유한하지 않거나 페이지 밖으로 너무 먼 획은 빼고 한 번 알린다", async () => {
    const converted = await convert([clipStroke(line(0, 0, Number.NaN, 0)), clipStroke(line(0, 0, 10_000_000, 0), 5), clipStroke(line(-10_000_000, 0, 0, 0), 5), clipStroke(line(0, 0, 9_999_000, 0), 5)]);
    expect(extents(converted)).toEqual([[0, 9_999_000, 5]]);
    expect(converted.notes).toEqual(["좌표가 잘못된 획은 가져오지 못했어요."]);
  });

  it("꼭짓점 한도를 문서 전체에서 함께 쓰고, 넘는 획은 빼고 알린다", async () => {
    const budget = { ...createClipVectorBudget(), vertices: 5 };
    const objects = [clipStroke(line(0, 0, 9, 0)), clipStroke([...line(0, 0, 9, 0), { x: 9, y: 9 }, { x: 0, y: 9 }]), clipStroke(line(0, 5, 9, 5))];
    const converted = await convert(objects, { budget });
    expect(converted.strokes.map(({ object }) => objects.indexOf(object))).toEqual([0, 2]);
    expect(converted.notes).toEqual(["획이 너무 많거나 복잡해 일부를 가져오지 못했어요."]);
    expect(budget.vertices).toBe(1);
  });

  it.each([
    { name: "끝 모양 그림", style: clipBrushStyle({ StyleFlag: 0x10 }) },
    { name: "리본", style: clipBrushStyle({ StyleFlag: 0x20 }) },
    { name: "종이 질감", style: clipBrushStyle({ TexturePattern: 7 }) },
    { name: "분사", style: clipBrushStyle({ SprayFlag: 1 }) },
    { name: "부드러운 끝", style: clipBrushStyle({}, { Hardness: 0.5 }) },
    { name: "이중 브러시", style: { ...clipBrushStyle(), dualStyleId: 9, dualStyle: clipBrushStyle() } },
  ])("$name이 있는 브러시는 질감이 빠진다고 알린다", async ({ style }) => {
    expect((await convert([clipStroke(line(0, 0, 100, 0))], { brushStyles: styles([1, style]) })).notes).toEqual([TEXTURE]);
  });

  it("설정을 읽지 않았으면 질감을, 찾지 못했으면 설정을 안내한다", async () => {
    const objects = [clipStroke(line(0, 0, 100, 0), 5, { brushStyleId: 77 }), clipStroke(line(0, 0, 100, 0), 5, { brushStyleId: null })];
    expect((await convert(objects, { brushStyles: null })).notes).toEqual([TEXTURE]);
    expect((await convert(objects)).notes).toEqual(["브러시 설정을 찾지 못한 획은 굵기만 맞춰 가져왔어요."]);
  });

  it("일반과 알파 바꾸기가 아닌 브러시 합성 모드는 일반으로 바꿨다고 알린다", async () => {
    const notesFor = async (CompositeMode: number): Promise<readonly string[]> =>
      (await convert([clipStroke(line(0, 0, 100, 0))], { brushStyles: styles([1, clipBrushStyle({ CompositeMode })]) })).notes;
    expect(await notesFor(0)).toEqual([]);
    expect(await notesFor(31)).toEqual([]);
    expect(await notesFor(2)).toEqual(["브러시의 합성 모드는 Studio 획에 없어 일반 합성으로 가져왔어요."]);
  });

  it("객체마다 쉬고, 쉬다가 던진 오류를 그대로 넘긴다", async () => {
    let rests = 0;
    const objects = Array.from({ length: 4 }, () => clipStroke(line(0, 0, 9, 0)));
    await convert(objects, { pace: async () => void (rests += 1) });
    expect(rests).toBe(4);
    const stopped = new Error("취소");
    await expect(convert(objects, { pace: () => Promise.reject(stopped) })).rejects.toBe(stopped);
  });
});
