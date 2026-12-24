import { describe, expect, it } from "vitest";

import { createStudioTestCanvas, readStudioTestCanvas, studioRandomBytes, studioTestPaint, studioTestPicture } from "../__fixtures__/studio-page-pixels.test-support";
import {
  cutStudioSheet, fillStudioPaper, invertStudioPaper, layStudioBlendedSheet, mixStudioClipRun, type StudioPagePaper, type StudioSheetBlend,
} from "./studio-blend-sheet";

import type { StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";

const SIZE = 4;
const fill = (color: StudioPixel) => studioTestPicture(SIZE, SIZE, () => color);
const pixel = (canvas: HTMLCanvasElement, x: number, y: number) => [...studioTestPaint(canvas).getImageData(x, y, 1, 1).data];

/** 캔버스는 곱셈을 어림하므로 한 단계까지는 어긋난다. */
function near(actual: readonly number[], wanted: readonly number[]) {
  wanted.forEach((value, channel) => expect(Math.abs((actual[channel] ?? NaN) - value), `${actual.join()} ≠ ${wanted.join()}`).toBeLessThanOrEqual(1));
}

/** `under` 위에 `over`를 얹고 (1, 1)의 색을 읽는다. */
function laid(under: StudioPixel, over: StudioPixel, blend: StudioSheetBlend) {
  const [below, sheet] = [fill(under), fill(over)];
  layStudioBlendedSheet(studioTestPaint(below), studioTestPaint(sheet), blend);
  return pixel(below, 1, 1);
}

describe("layStudioBlendedSheet", () => {
  const [under, over]: readonly StudioPixel[] = [[200, 100, 50, 255], [100, 200, 255, 255]];

  it("모드가 없거나 캔버스가 모르는 이름이면 보통으로 얹는다", () => {
    for (const mode of [undefined, "source-over", "no-such-mode"]) expect(laid(under!, over!, { mode })).toEqual(over);
    expect(laid(under!, [0, 0, 0, 0], {})).toEqual(under);
  });

  it("캔버스에 있는 모드는 캔버스가, 없는 모드와 마커는 병합 엔진이 섞는다", () => {
    near(laid(under!, over!, { mode: "multiply" }), [78, 78, 50, 255]);
    near(laid(under!, over!, { mode: "linear-burn" }), [45, 45, 50, 255]);
    // 더하기(발광)은 색에 알파를 먼저 곱해 더하고, 선형 닷지는 더한 색을 알파만큼 섞는다.
    near(laid(under!, [100, 200, 255, 128], { mode: "lighter" }), [250, 200, 178, 255]);
    near(laid(under!, [100, 200, 255, 128], { mode: "linear-dodge" }), [228, 178, 153, 255]);
    // 마커는 불투명도가 더 진한 쪽을 넘지 않는다.
    expect(laid([0, 0, 0, 128], [255, 255, 255, 128], { mode: "marker" })[3]).toBe(128);
    expect(laid([0, 0, 0, 128], [255, 255, 255, 128], {})[3]).toBe(192);
  });

  it("얹는 불투명도를 두 가지 모드에 똑같이 건다", () => {
    for (const mode of ["multiply", "linear-burn"]) {
      const full = laid(under!, over!, { mode });
      near(laid(under!, over!, { mode, opacity: 0.5 }), under!.map((value, channel) => (value + full[channel]!) / 2));
    }
  });

  it("바탕의 변환과 상관없이 장을 제자리에 얹고, 바탕의 설정을 되돌려 놓는다", () => {
    for (const mode of ["multiply", "linear-burn"]) {
      const below = studioTestPaint(fill(under!));
      below.scale(0.5, 0.5);
      below.globalAlpha = 0.25;
      layStudioBlendedSheet(below, studioTestPaint(fill(over!)), { mode });
      expect(pixel(below.canvas, SIZE - 1, SIZE - 1)).toEqual(laid(under!, over!, { mode }));
      expect([below.getTransform().a, below.globalAlpha, below.globalCompositeOperation]).toEqual([0.5, 0.25, "source-over"]);
    }
  });

  it("작은 장은 정한 자리에만 얹고, 그 자리의 종이를 뒤집는다", () => {
    const paper = studioTestPicture(SIZE, SIZE, (x, y) => [x * 20, y * 20, 0, 255]);
    for (const mode of ["source-over", "multiply", "linear-burn", "invert"]) {
      const below = fill(mode === "invert" ? [0, 0, 0, 0] : under!);
      const before = pixel(below, 0, 0);
      const small = studioTestPicture(2, 1, () => over!);
      layStudioBlendedSheet(studioTestPaint(below), studioTestPaint(small), { mode, x: 1, y: 2, invertedPaper: paper });
      const changed = Array.from({ length: SIZE * SIZE }, (_, index) => pixel(below, index % SIZE, Math.floor(index / SIZE)).join() !== before.join());
      expect(changed.flatMap((isChanged, index) => (isChanged ? [index] : []))).toEqual([9, 10]);
      expect(pixel(below, 1, 2)).toEqual(mode === "invert" ? [20, 40, 0, 255] : laid(under!, over!, { mode }));
    }
  });
});

describe("클리핑", () => {
  it("cutStudioSheet는 그림을 다른 장의 모양 안에만 남긴다", () => {
    const sheet = fill([200, 100, 50, 255]);
    cutStudioSheet(studioTestPaint(sheet), studioTestPaint(studioTestPicture(SIZE, SIZE, (x) => [9, 9, 9, x * 80])));
    expect([0, 1, 2].map((x) => pixel(sheet, x, 1)[3])).toEqual([0, 80, 160]);
    near(pixel(sheet, 3, 1), [200, 100, 50, 240]);
  });

  it("mixStudioClipRun은 반투명한 기준의 색과 그대로 섞고, 기준의 투명도를 남긴다", () => {
    const run = studioTestPicture(SIZE, SIZE, (x) => [200, 100, 50, [255, 128, 64, 0][x] ?? 0]);
    const paint = studioTestPaint(run);
    paint.scale(0.5, 0.5);
    mixStudioClipRun(paint, () => layStudioBlendedSheet(paint, studioTestPaint(fill([100, 200, 255, 255])), { mode: "multiply" }));
    // 반투명한 기준에 바로 얹으면 얹는 색이 그만큼 그대로 드러난다.
    for (const [x, alpha] of [255, 128, 64].entries()) {
      const [red, green, blue, kept] = pixel(run, x, 3);
      // 옅을수록 캔버스가 색을 성기게 쥔다.
      [red! - 78, green! - 78, blue! - 50].forEach((gap) => expect(Math.abs(gap)).toBeLessThanOrEqual(Math.ceil(255 / alpha)));
      expect(kept).toBe(alpha);
    }
    expect(pixel(run, 3, 3)[3]).toBe(0);
  });
});

describe("fillStudioPaper", () => {
  const painted = (paper: Omit<StudioPagePaper, "width" | "height">) => {
    const sheet = studioTestPaint(createStudioTestCanvas(4, 100));
    fillStudioPaper(sheet, { width: 3, height: 100, ...paper });
    return sheet.canvas;
  };

  it("단색이거나, 위에서 아래로 번지는 색을 종이만큼만 칠한다", () => {
    expect(pixel(painted({ bg: "#204060" }), 1, 90)).toEqual([32, 64, 96, 255]);
    expect(pixel(painted({ bg: "#204060", bgGrad: ["#ff0000"] }), 1, 90)).toEqual([255, 0, 0, 255]);
    const gradient = painted({ bg: "#204060", bgGrad: ["#000000", "#ffffff", "#000000"] });
    near(pixel(gradient, 0, 0), [2.55, 2.55, 2.55, 255]);
    near(pixel(gradient, 2, 25), [130, 130, 130, 255]);
    near(pixel(gradient, 2, 49), [252.5, 252.5, 252.5, 255]);
    expect(pixel(gradient, 3, 25)).toEqual([0, 0, 0, 0]);
  });
});

describe("반전", () => {
  /** 위에서 아래로 번져, 어긋나게 칠하면 드러난다. 장은 페이지의 (5, 3)부터고, 오른쪽 끝은 종이 밖이다. */
  const PAPER: StudioPagePaper = { width: 24, height: 40, bg: "#ffffff", bgGrad: ["#f0c878", "#2850b4"] };
  const [WIDTH, HEIGHT, LEFT, TOP] = [24, 16, 5, 3];
  const paperAt = (index: number) => {
    const [x, y] = [(index % WIDTH) + LEFT, Math.floor(index / WIDTH) + TOP];
    const down = (y + 0.5) / PAPER.height;
    return x < PAPER.width ? [240 - 200 * down, 200 - 120 * down, 120 + 60 * down] : [0, 0, 0];
  };

  it("칠한 자리에 보이던 색을 알파만큼 뒤집는다. 빈 자리에서는 종이의 색이 뒤집힌다", () => {
    const byte = studioRandomBytes(23);
    const mixed = (): StudioPixel => [byte(), byte(), byte(), [255, 0, byte(), byte()][byte() & 3] ?? 0];
    const [under, over] = [studioTestPicture(WIDTH, HEIGHT, mixed), studioTestPicture(WIDTH, HEIGHT, mixed)];
    const [below, above] = [readStudioTestCanvas(under), readStudioTestCanvas(over)];

    const paperSheet = studioTestPaint(createStudioTestCanvas(WIDTH, HEIGHT));
    paperSheet.translate(-LEFT, -TOP);
    layStudioBlendedSheet(studioTestPaint(under), studioTestPaint(over), { mode: "invert", invertedPaper: invertStudioPaper(paperSheet, PAPER) });

    const result = readStudioTestCanvas(under);
    const errors = Array.from({ length: WIDTH * HEIGHT }, (_, index) => {
      const paper = paperAt(index);
      const overPaper = (data: Uint8ClampedArray, channel: number) => {
        const alpha = data[index * 4 + 3]! / 255;
        return data[index * 4 + channel]! * alpha + paper[channel]! * (1 - alpha);
      };
      const strength = above[index * 4 + 3]! / 255;
      return Math.max(...[0, 1, 2].map((channel) => {
        const seen = overPaper(below, channel);
        return Math.abs(overPaper(result, channel) - (strength * (255 - seen) + (1 - strength) * seen));
      }));
    });
    expect(Math.max(...errors)).toBeLessThanOrEqual(2);
  });

  it("종이가 비치지 않는 장에서는 빈 자리가 흰색이 되고, 얹는 불투명도가 세기를 정한다", () => {
    expect(laid([0, 0, 0, 0], [12, 34, 56, 255], { mode: "invert" })).toEqual([255, 255, 255, 255]);
    near(laid([200, 100, 50, 255], [12, 34, 56, 255], { mode: "invert" }), [55, 155, 205, 255]);
    near(laid([200, 100, 50, 255], [12, 34, 56, 255], { mode: "invert", opacity: 0.25 }), [164, 114, 89, 255]);
  });

  it("종이가 닿지 않는 곳은 검은 바탕으로 보고 흰색으로 뒤집는다", () => {
    const invertedPaper = (bg: string) => invertStudioPaper(studioTestPaint(createStudioTestCanvas(SIZE, SIZE)), { width: 2, height: SIZE, bg });
    expect(pixel(invertedPaper("rgb(255,200,0)"), 1, 1)).toEqual([0, 55, 255, 255]);
    expect(pixel(invertedPaper("rgb(255,200,0)"), 3, 1)).toEqual([255, 255, 255, 255]);
    near(pixel(invertedPaper("rgba(255,200,0,0.5)"), 1, 1), [127.5, 155, 255, 255]);
  });
});
