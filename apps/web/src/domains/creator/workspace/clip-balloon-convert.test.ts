import { describe, expect, it } from "vitest";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipBalloonArt, type ClipBalloonArt, type ClipBalloonContext } from "./clip-balloon-convert";
import { CLIP_SUBTRACT_TEXTURE, clipBalloon, clipBox, clipBrushStyle, clipFaintBrushStyle, clipFillStyle, clipFlatTexture, clipTipImage, clipTipPictures } from "./clip-convert-test-kit";
import { clipHexColor } from "./clip-element-meta";
import { createClipVectorBudget } from "./clip-stroke-convert";

/** 이웃한 말풍선과 합쳐지는 주 말풍선과 그 꼬리의 플래그. */
const MERGED = 0x110;
const MERGED_TAIL = 0x111;
const TOO_MANY = "말풍선이 너무 많거나 복잡해 테두리를 가져오지 못했어요.";

function art(objects: readonly ClipVectorObject[], context: Partial<ClipBalloonContext> = {}): ClipBalloonArt & { readonly notes: readonly string[] } {
  const notes = new Set<string>();
  const result = clipBalloonArt(
    objects,
    {
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      brushStyles: new Map([[1, clipBrushStyle()]]),
      brushPictures: null,
      fillStyles: new Map([[1, clipFillStyle()]]),
      budget: createClipVectorBudget(),
      colorOf: clipHexColor,
      ...context,
    },
    notes,
  );
  return { ...result, notes: [...notes] };
}

describe("clipBalloonArt", () => {
  const box = clipBalloon(clipBox(0, 0, 100, 60), MERGED);

  it("닫힌 둘레를 주 색의 폭 있는 선으로 옮긴다", () => {
    const { outlines, fills, notes } = art([clipBalloon(clipBox(0, 0, 100, 60), MERGED, { mainColor: { r: 0, g: 0, b: 255 }, lineSize: 4 })], { scale: 0.5, offsetX: 2, offsetY: 6 });
    expect(outlines).toEqual([[{ color: "#0000ff", density: 1, ink: { x: [1, 51, 51, 1, 1], y: [3, 3, 33, 33, 3], radius: [2, 2, 2, 2, 2] } }]]);
    expect(fills[0]).toMatchObject({ color: "#ffffff", points: [1, 3, 51, 3, 51, 33, 1, 33] });
    expect(notes).toEqual([]);
  });

  it("꼬리와 이어진 자리의 테두리는 그리지 않는다", () => {
    const tail = clipBalloon([{ x: 40, y: 50 }, { x: 60, y: 50 }, { x: 50, y: 100 }], MERGED_TAIL, { lineSize: 0, brushStyleId: 0, fillStyleId: 0 });
    const { outlines, fills } = art([box, tail]);
    expect(outlines.map((lines) => lines.length)).toEqual([1, 1]);
    // 아래 변은 꼬리의 두 변과 만나는 x = 42와 58에서 끊긴다.
    const [main] = outlines[0]!;
    expect([main!.ink.x[0], main!.ink.x.at(-1)].map((value) => Math.round(value!)).sort((a, b) => a - b)).toEqual([42, 58]);
    expect(Math.max(...outlines[1]![0]!.ink.y)).toBe(100);
    expect(Math.min(...outlines[1]![0]!.ink.y)).toBeCloseTo(60, 6);
    // 꼬리도 주 말풍선의 브러시·색·굵기와 안쪽 색을 쓴다.
    expect(outlines[1]![0]).toMatchObject({ color: "#000000", density: 1 });
    expect(fills.map((shape) => shape?.color)).toEqual(["#ffffff", "#ffffff"]);
  });

  it("테두리가 없는 말풍선, 설정을 찾지 못한 테두리, 지우개 테두리는 그리지 않는다", () => {
    expect(art([clipBalloon(clipBox(0, 0, 9, 9), 0x100)]).outlines).toEqual([[]]);
    expect(art([clipBalloon(clipBox(0, 0, 9, 9), MERGED, { brushStyleId: 9 })])).toMatchObject({ outlines: [[]], notes: [] });
    expect(art([box], { brushStyles: new Map([[1, clipBrushStyle({ CompositeMode: 27 })]]) }).outlines).toEqual([[]]);
    // 설정을 읽지 않았으면 굵기만 맞춘다.
    expect(art([clipBalloon(clipBox(0, 0, 9, 9), MERGED, { brushStyleId: 9 })], { brushStyles: null }).outlines[0]).toHaveLength(1);
  });

  it("옅은 테두리의 진하기를 돌려준다", () => {
    expect(art([clipBalloon(clipBox(0, 0, 100, 60), MERGED, { lineSize: 20 })], { brushStyles: new Map([[1, clipFaintBrushStyle(0.25)]]) }).outlines[0]![0]!.density).toBeCloseTo(0.25, 2);
  });

  it("종이 질감은 테두리를 옅게 한다", () => {
    const { outlines } = art([box], { brushStyles: new Map([[1, clipBrushStyle(CLIP_SUBTRACT_TEXTURE)]]), brushPictures: clipFlatTexture(51) });
    expect(outlines[0]![0]!.density).toBeCloseTo(0.8, 6);
  });

  it("그림으로 찍는 테두리는 그림이 상자를 채우는 만큼만 굵다", () => {
    const radiusWith = (PatternStyle: number): number =>
      art([clipBalloon(clipBox(0, 0, 100, 60), MERGED, { lineSize: 20 })], {
        brushStyles: new Map([[1, clipBrushStyle({ StyleFlag: 0x10, PatternStyle })]]),
        brushPictures: clipTipPictures(clipTipImage(10, 40)),
      }).outlines[0]![0]!.ink.radius[0]!;
    // 넓이 400과 같은 원의 반지름을 긴 변의 절반 20으로 나눈 배율이다.
    expect(radiusWith(1) / radiusWith(2)).toBeCloseTo(Math.sqrt(400 / Math.PI) / 20, 2);
  });

  it("보이지 않을 만큼 가는 테두리는 뺀다", () => {
    expect(art([clipBalloon(clipBox(0, 0, 100, 60), MERGED, { lineSize: 0.01 })])).toMatchObject({ outlines: [[]], notes: [] });
  });

  it("꼭짓점 한도를 안쪽과 테두리가 함께 쓰고, 모자라면 알린다", () => {
    const budget = { ...createClipVectorBudget(), vertices: 9 };
    expect(art([box], { budget })).toMatchObject({ fills: [{}], outlines: [[{}]], notes: [] });
    expect(budget.vertices).toBe(0);
    const short = { ...createClipVectorBudget(), vertices: 8 };
    expect(art([box], { budget: short })).toMatchObject({ fills: [{}], outlines: [[]], notes: [TOO_MANY] });
    expect(short.vertices).toBe(4);
  });

  it("둘레를 한도 안에 견줄 수 없으면 테두리만 빼고 알린다", () => {
    // 서로 겹친 큰 다각형 40개: 변의 짝이 2천만을 넘는다.
    const jagged = Array.from({ length: 1_200 }, (_value, index) => ({ x: index % 2 === 0 ? index : index + 0.5, y: (index % 7) * 9 }));
    const { fills, outlines, notes } = art(Array.from({ length: 16 }, () => clipBalloon(jagged, MERGED)));
    expect(notes).toEqual([TOO_MANY]);
    expect(outlines.every((lines) => lines.length === 0)).toBe(true);
    expect(fills.every((shape) => shape !== null)).toBe(true);
  });
});
