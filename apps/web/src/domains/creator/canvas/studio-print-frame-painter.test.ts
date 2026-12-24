/** 재단 안내선을 긋는 차례와 굵기: 배율, 흰 테, 없는 선, 책등에서 겹치는 도련. */
import { describe, expect, it } from "vitest";

import { drawStudioPrintFrames } from "./studio-print-frame-painter";

import type { StudioPrintFrame } from "@toonstudio/contracts/studio-print-frame";

const COLOR = "#2563eb";
const box = (x: number, width: number) => ({ x, y: 100, width, height: 800 });

/** 그은 사각형마다 색·굵기·점선·자리를 차례로 적는다. */
function strokes(frames: readonly StudioPrintFrame[], scale = 1) {
  const drawn: { readonly color: unknown; readonly width: number; readonly dash: readonly number[]; readonly box: readonly number[] }[] = [];
  let dash: readonly number[] = [];
  const context = {
    lineWidth: 0,
    strokeStyle: "" as string | CanvasGradient | CanvasPattern,
    setLineDash: (segments: readonly number[]) => { dash = segments; },
    strokeRect: (...at: readonly number[]) => { drawn.push({ color: context.strokeStyle, width: context.lineWidth, dash, box: at }); },
  };
  drawStudioPrintFrames(context, frames, { color: COLOR, scale });
  return drawn;
}
const lines = (frames: readonly StudioPrintFrame[]) => strokes(frames).filter(({ color }) => color === COLOR).map(({ dash, box: at }) => [dash.length === 0 ? "실선" : dash[0]! > 4 ? "긴 점선" : "짧은 점선", ...at]);

describe("drawStudioPrintFrames", () => {
  it("재단선은 실선, 도련선은 긴 점선, 기본 틀은 짧은 점선으로 긋는다", () => {
    expect(lines([{ trim: box(60, 600), bleed: 10, inner: box(90, 540) }])).toEqual([["긴 점선", 50, 90, 620, 820], ["짧은 점선", 90, 100, 540, 800], ["실선", 60, 100, 600, 800]]);
  });

  it("도련이나 기본 틀이 없으면 그 선을 긋지 않는다", () => {
    expect(lines([{ trim: box(60, 600), bleed: 0, inner: null }])).toEqual([["실선", 60, 100, 600, 800]]);
  });

  it("흰 테를 모두 깐 다음에 선을 긋는다", () => {
    const colors = strokes([box(60, 300), box(360, 300)].map((trim) => ({ trim, bleed: 5, inner: trim }))).map(({ color }) => color === COLOR);
    expect(colors).toEqual([...colors].sort((a, b) => Number(a) - Number(b)));
    expect(new Set(colors)).toEqual(new Set([false, true]));
  });

  it("흰 테는 같은 자리에 양쪽으로 1px씩 더 굵게 깐다", () => {
    const drawn = strokes([{ trim: box(60, 600), bleed: 10, inner: box(90, 540) }]);
    const [halos, inked] = [drawn.slice(0, 3), drawn.slice(3)];
    expect(halos).toEqual(inked.map(({ width, dash, box: at }) => ({ color: "rgba(255, 255, 255, 0.8)", width: width + 2, dash, box: at })));
  });

  it("어떤 배율에서도 화면에서의 굵기와 점선의 길이가 같다", () => {
    const frames = [{ trim: box(60, 600), bleed: 10, inner: box(90, 540) }];
    const onScreen = (scale: number) => strokes(frames, scale).map(({ width, dash }) => [width, ...dash].map((value) => Number((value * scale).toFixed(9))));
    for (const scale of [0.05, 0.37, 3, 16]) expect(onScreen(scale)).toEqual(onScreen(1));
    expect(onScreen(1).every(([width]) => width! <= 4)).toBe(true);
  });

  describe("펼침면의 도련", () => {
    const spread = (left: number, right: number, bleed: number) => [{ trim: box(left, 600), bleed, inner: null }, { trim: box(right, 600), bleed, inner: null }];
    const bleeds = (frames: readonly StudioPrintFrame[]) => lines(frames).filter(([kind]) => kind === "긴 점선").map(([, ...at]) => at);

    it("두 쪽이 떨어져 있으면 쪽마다 긋는다", () => {
      expect(bleeds(spread(60, 780, 10))).toEqual([[50, 90, 620, 820], [770, 90, 620, 820]]);
    });

    it("책등에서 맞닿거나 겹치면 둘레만 긋는다. 재단선은 쪽마다 남는다", () => {
      expect(bleeds(spread(120, 720, 10))).toEqual([[110, 90, 1220, 820]]);
      expect(bleeds(spread(125, 715, 10))).toEqual([[115, 90, 1210, 820]]);
      expect(lines(spread(120, 720, 10)).filter(([kind]) => kind === "실선")).toHaveLength(2);
      // 적힌 차례와 상관없다.
      expect(bleeds(spread(120, 720, 10).reverse())).toEqual([[110, 90, 1220, 820]]);
      expect(bleeds(spread(60, 780, 10).reverse())).toEqual([[50, 90, 620, 820], [770, 90, 620, 820]]);
      // 높이가 다른 두 쪽도 모두 감싼다.
      const [left, right] = [{ x: 100, y: 200, width: 600, height: 500 }, { x: 700, y: 100, width: 600, height: 700 }].map((trim) => ({ trim, bleed: 10, inner: null }));
      expect(bleeds([left!, right!])).toEqual([[90, 90, 1220, 720]]);
      expect(bleeds([{ ...left!, trim: { ...left!.trim, height: 900 } }, right!])).toEqual([[90, 90, 1220, 1020]]);
    });
  });
});
