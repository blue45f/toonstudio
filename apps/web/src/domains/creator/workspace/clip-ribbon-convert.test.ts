import { describe, expect, it, vi } from "vitest";
import { CLIP_PLAIN_PAINT, clipBrushStyle, clipRibbonStyle, clipStroke, clipTipImage, clipTipPictures } from "./clip-convert-test-kit";
import type { ClipPagePicture } from "./clip-page-picture";
import { clipRibbonPicture, type ClipRibbonContext } from "./clip-ribbon-convert";

/** 폭 4, 길이 10인 검은 그림. 반지름 2로 그으면 그림의 화소 하나가 캔버스 1px이다. */
const TALL = clipTipPictures(clipTipImage(4, 10));
const contextOf = (overrides: Partial<ClipRibbonContext> = {}): ClipRibbonContext => ({
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  ...CLIP_PLAIN_PAINT,
  brushPictures: TALL,
  budget: { pixels: 1_000_000 },
  pace: async () => {},
  ...overrides,
});
/** 캔버스에서 (`x`, 0)부터 아래로 40px 가는 획. */
const down = (x: number, brushSize = 2) => clipStroke([{ x, y: 0 }, { x, y: 40 }], brushSize);
const pictureOf = async (...parameters: Parameters<typeof clipRibbonPicture>): Promise<ClipPagePicture> => {
  const picture = await clipRibbonPicture(...parameters);
  if (picture === null || picture === "empty") throw new Error(`그림이 없다: ${picture}`);
  return picture;
};

describe("clipRibbonPicture", () => {
  it("캔버스 해상도로 칠해 페이지의 제자리에 놓는다", async () => {
    const context = contextOf({ scale: 0.5, offsetX: 10, offsetY: 20 });
    const picture = await pictureOf(down(10), clipRibbonStyle(), context);
    // 마지막으로 찍는 자리는 38px이다.
    expect(picture).toMatchObject({ x: 9, y: 10, pixel: 0.5, width: 4, height: 38 });
    expect(picture.data).toEqual(clipTipImage(4, 38).data);
    expect(context.budget.pixels).toBe(1_000_000 - 4 * 38);
  });

  it("그림의 검은 곳은 획의 주색, 흰 곳은 보조색이고, 그 위에 레이어의 색을 입힌다", async () => {
    const object = { ...down(10), mainColor: { r: 200, g: 0, b: 0 }, subColor: { r: 0, g: 100, b: 0 } };
    const recolor = vi.fn((pixels: Uint8Array) => void (pixels[2] = 77));
    const picture = await pictureOf(object, clipRibbonStyle(), contextOf({ brushPictures: clipTipPictures(clipTipImage(4, 10, [51, 255])), recolor }));
    expect([...picture.data.subarray(0, 8)]).toEqual([160, 20, 77, 255, 160, 20, 0, 255]);
    expect(recolor.mock.calls).toEqual([[picture.data]]);
  });

  it("모노크롬 레이어에서는 반투명한 가장자리가 없고, 색 하나만 담는 레이어에서는 밝은 곳이 옅다", async () => {
    const edges = async (isAliased: boolean) => [...(await pictureOf(down(10.5), clipRibbonStyle(), contextOf({ isAliased }))).data].flatMap((value, index) => (index < 20 && index % 4 === 3 ? [value] : []));
    expect(await edges(false)).toEqual([128, 255, 255, 255, 128]);
    expect(await edges(true)).toEqual([255, 255, 255, 255, 0]);
    const faint = await pictureOf(down(10), clipRibbonStyle(), contextOf({ isCoverageOnly: true, brushPictures: clipTipPictures(clipTipImage(4, 10, [51, 255])) }));
    expect([...faint.data.subarray(0, 4)]).toEqual([0, 0, 0, 204]);
  });

  it("그려지는 것이 없는 획은 empty다", async () => {
    expect(await clipRibbonPicture(clipStroke([{ x: 3, y: 3 }], 2), clipRibbonStyle(), contextOf())).toBe("empty");
    expect(await clipRibbonPicture(down(10), clipRibbonStyle(), contextOf({ brushPictures: clipTipPictures(clipTipImage(4, 10, [0, 0])) }))).toBe("empty");
  });

  it.each([
    { name: "설정이 없으면", style: null, context: {} },
    { name: "리본이 아니면", style: clipBrushStyle({ StyleFlag: 0x10, PatternStyle: 1 }), context: {} },
    { name: "끝 모양을 읽지 않았으면", style: clipRibbonStyle(), context: { brushPictures: null } },
    { name: "묶음을 찾지 못했으면", style: clipRibbonStyle({ PatternStyle: 2 }), context: {} },
    { name: "그림이 모두 비었으면", style: clipRibbonStyle(), context: { brushPictures: clipTipPictures(null, null) } },
    { name: "그림이 하나도 없으면", style: clipRibbonStyle(), context: { brushPictures: clipTipPictures() } },
    { name: "화소의 한도를 다 썼으면", style: clipRibbonStyle(), context: { budget: { pixels: 0 } } },
    { name: "폭이 유한하지 않으면", style: clipRibbonStyle(), context: {}, size: Number.POSITIVE_INFINITY },
  ])("$name null이라 선으로 옮긴다", async ({ style, context, size }) => {
    expect(await clipRibbonPicture(down(10, size), style, contextOf(context))).toBeNull();
  });

  it("획의 씨앗으로 그림을 고른다", async () => {
    const tips = new Map([[1, { id: 1, order: 3, flips: 0, images: [clipTipImage(4, 10), clipTipImage(4, 10, [100, 255]), clipTipImage(4, 10, [200, 255])] }]]);
    const graysWith = async (seed: number | null) => {
      const { data, width, height } = await pictureOf({ ...down(10), seed }, clipRibbonStyle(), contextOf({ brushPictures: { tips, textures: new Map() } }));
      return Array.from({ length: Math.ceil(height / 10) }, (_value, index) => data[index * 10 * width * 4]);
    };
    expect(await graysWith(3)).toEqual(await graysWith(3));
    expect(await graysWith(null)).toEqual(await graysWith(0));
    const seen = new Set((await Promise.all([1, 2, 3, 4, 5, 6].map(graysWith))).map(String));
    expect(seen.size).toBeGreaterThan(2);
  });
});
