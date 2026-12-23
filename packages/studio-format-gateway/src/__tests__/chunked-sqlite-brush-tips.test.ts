import { describe, expect, it } from "vitest";

import { CLIP_BRUSH_TIP_FLIP, CLIP_BRUSH_TIP_ORDER, clipBrushTipRatio, createClipBrushTipPicker, isClipSolidBrushTip, type ClipBrushTipImage, type ClipBrushTips } from "../chunked-sqlite-brush-tips";
import { CLIP_BRUSH_INTEGER_DEFAULTS } from "../chunked-sqlite-document";
import { halveClipPicture, type ClipPicture } from "../chunked-sqlite-picture";

const { repeat, bounce, holdLast, random, once, shuffledOnce } = CLIP_BRUSH_TIP_ORDER;
const { always, random: byChance, returning, verticalShift } = CLIP_BRUSH_TIP_FLIP;

const blank = (id: number): ClipBrushTipImage => ({ id, width: 1, height: 1, data: Uint8Array.of(0, 0, 0, 255), isColored: false });
/** 번호가 0부터 `count` 미만인 그림의 묶음. */
const tipsOf = (count: number, order: number, flips = 0): ClipBrushTips => ({ id: 1, order, flips, images: Array.from({ length: count }, (_value, id) => blank(id)) });

/** 씨앗에서 이어지는 난수(0 이상 32768 미만). 모듈과 따로 적은 식이다. */
function draws(seed: number, count: number): number[] {
  let state = seed;
  return Array.from({ length: count }, () => {
    state = (Math.imul(state, 0x41c64e6d) + 0x12d687) >>> 0;
    return (state >>> 16) & 0x7fff;
  });
}

/** 그림을 `count`번 고른 번호. 더 고를 그림이 없으면 "끝"이다. */
function picks(tips: ClipBrushTips, count: number, state = { state: 7 }): (number | "끝" | undefined)[] {
  const pick = createClipBrushTipPicker(tips, state);
  return Array.from({ length: count }, () => {
    const { image, end } = pick(state, true);
    return end ? "끝" : image?.id;
  });
}

describe("createClipBrushTipPicker", () => {
  it.each([
    { name: "되풀이", order: repeat, count: 3, expected: [0, 1, 2, 0, 1, 2, 0] },
    { name: "되돌아오기", order: bounce, count: 4, expected: [0, 1, 2, 3, 2, 1, 0, 1, 2] },
    { name: "두 장 되돌아오기", order: bounce, count: 2, expected: [0, 1, 0, 1] },
    { name: "한 장 되돌아오기", order: bounce, count: 1, expected: [0, 0, 0] },
    { name: "마지막 그림 붙들기", order: holdLast, count: 3, expected: [0, 1, 2, 2, 2] },
    { name: "한 번씩", order: once, count: 3, expected: [0, 1, 2, "끝", "끝"] },
    { name: "한 장 한 번", order: once, count: 1, expected: [0, "끝"] },
    { name: "모르는 차례", order: 6, count: 3, expected: [0, 0, 0] },
    { name: "음수 차례", order: -1, count: 3, expected: [0, 0, 0] },
  ])("$name의 차례대로 고르고 난수를 쓰지 않는다", ({ order, count, expected }) => {
    const state = { state: 7 };
    expect(picks(tipsOf(count, order), expected.length, state)).toEqual(expected);
    expect(state.state).toBe(7);
  });

  it("무작위는 고를 때마다 난수 하나로 번호를 정하고, 한 장이면 난수를 쓰지 않는다", () => {
    const state = { state: 99 };
    expect(picks(tipsOf(7, random), 20, state)).toEqual(draws(99, 20).map((value) => Math.floor((value * 7) / 32_768)));
    const one = { state: 99 };
    expect([picks(tipsOf(1, random), 3, one), one.state]).toEqual([[0, 0, 0], 99]);
  });

  it("섞은 차례는 획을 시작할 때 난수를 그림 수만큼 써서 정하고, 한 번씩 쓰면 끝난다", () => {
    const state = { state: 5 };
    const expected = [0, 1, 2, 3, 4];
    for (const [at, value] of draws(5, 5).entries()) {
      const other = Math.floor((value * 5) / 32_768);
      [expected[at], expected[other]] = [expected[other]!, expected[at]!];
    }
    expect(expected).not.toEqual([0, 1, 2, 3, 4]);
    expect(picks(tipsOf(5, shuffledOnce), 7, state)).toEqual([...expected, "끝", "끝"]);
    // 고를 때는 난수를 더 쓰지 않는다.
    expect((state.state >>> 16) & 0x7fff).toBe(draws(5, 5).at(-1));

    const one = { state: 5 };
    expect([picks(tipsOf(1, shuffledOnce), 2, one), one.state]).toEqual([[0, "끝"], 5]);
  });

  it("차례를 넘기지 않고 고르면 다음에 같은 그림이 나온다", () => {
    const state = { state: 1 };
    const pick = createClipBrushTipPicker(tipsOf(3, repeat), state);
    expect([pick(state, true), pick(state, false), pick(state, false), pick(state, true), pick(state, true)].map(({ image }) => image?.id)).toEqual([0, 1, 1, 1, 2]);
  });

  it("빈자리도 차례에 들고, 그림이 없는 묶음은 바로 끝난다", () => {
    const state = { state: 1 };
    const pick = createClipBrushTipPicker({ ...tipsOf(0, repeat), images: [blank(5), null] }, state);
    expect([pick(state, true), pick(state, true), pick(state, true)]).toMatchObject([{ image: { id: 5 }, end: false }, { image: null, end: false }, { image: { id: 5 }, end: false }]);
    expect(createClipBrushTipPicker(tipsOf(0, repeat), state)(state, true)).toEqual({ image: null, flip: false, mirror: false, end: true });
  });

  it.each([
    { name: "좌우", flips: always, flip: false, mirror: true },
    { name: "상하", flips: always << verticalShift, flip: true, mirror: true },
    { name: "좌우와 상하", flips: always | (always << verticalShift), flip: true, mirror: false },
    { name: "없음", flips: 0, flip: false, mirror: false },
  ])("늘 뒤집기($name): 상하 뒤집기는 180도 회전과 좌우 뒤집기로 나눈다", ({ flips, flip, mirror }) => {
    const state = { state: 3 };
    expect(createClipBrushTipPicker(tipsOf(2, repeat, flips), state)(state, true)).toMatchObject({ flip, mirror });
    expect(state.state).toBe(3);
  });

  it("무작위 뒤집기는 번호, 좌우, 상하의 차례로 난수를 쓴다", () => {
    const state = { state: 41 };
    const pick = createClipBrushTipPicker(tipsOf(5, random, byChance | (byChance << verticalShift)), state);
    const values = draws(41, 30);
    for (let at = 0; at < values.length; at += 3) {
      const [across, down] = [values[at + 1]! < 0x4000, values[at + 2]! < 0x4000];
      expect(pick(state, true)).toMatchObject({ image: { id: Math.floor((values[at]! * 5) / 32_768) }, flip: down, mirror: across !== down });
    }
  });

  it("되돌아가는 동안만 뒤집거나, 늘 뒤집기와 함께면 나아가는 동안만 뒤집는다", () => {
    const mirrors = (flips: number, order: number = bounce): boolean[] => {
      const state = { state: 1 };
      const pick = createClipBrushTipPicker(tipsOf(3, order, flips), state);
      return Array.from({ length: 6 }, () => pick(state, true).mirror);
    };
    // 번호는 0, 1, 2, 1, 0, 1이다. 마지막 그림(2)부터 되돌아가는 것으로 친다.
    expect(mirrors(returning)).toEqual([false, false, true, true, false, false]);
    expect(mirrors(returning | always)).toEqual([true, true, false, false, true, true]);
    // 되돌아가지 않는 차례에서는 뒤집지 않는다.
    expect(mirrors(returning, repeat)).toEqual([false, false, false, false, false, false]);
  });
});

describe("clipBrushTipRatio", () => {
  const image = (width: number, height: number, pixel: readonly [number, number], isColored = false): ClipBrushTipImage => ({
    id: 1,
    width,
    height,
    isColored,
    data: Uint8Array.from({ length: width * height * 4 }, (_value, at) => pixel[at % 4 === 3 ? 1 : 0]),
  });
  const styleOf = (PatternStyle: number) => ({ integers: { ...CLIP_BRUSH_INTEGER_DEFAULTS, PatternStyle } });
  const ratio = (...images: readonly (ClipBrushTipImage | null)[]): number | undefined => clipBrushTipRatio(styleOf(7), new Map([[7, { ...tipsOf(0, repeat), images }]]));

  it("칠해지는 넓이와 같은 원의 반지름을 긴 변의 절반으로 나눈다", () => {
    // 10×10이 모두 칠해지면 넓이 100, 반지름 √(100/π), 긴 변의 절반 5다.
    expect(ratio(image(10, 10, [0, 255]))).toBeCloseTo(Math.sqrt(100 / Math.PI) / 5, 10);
    expect(ratio(image(5, 20, [0, 255]))).toBeCloseTo(Math.sqrt(100 / Math.PI) / 10, 10);
    expect(ratio(image(10, 10, [0, 51]))).toBeCloseTo(Math.sqrt(20 / Math.PI) / 5, 10);
  });

  it("흰 곳은 주색으로 칠해지지 않으므로 빼고, 색이 있는 그림은 모두 센다", () => {
    expect(ratio(image(10, 10, [204, 255]))).toBeCloseTo(Math.sqrt(20 / Math.PI) / 5, 10);
    expect(ratio(image(10, 10, [204, 255], true))).toBeCloseTo(Math.sqrt(100 / Math.PI) / 5, 10);
  });

  it("그림이 여럿이면 평균이고, 칠해지는 그림이 없으면 1이다", () => {
    const [full, faint] = [Math.sqrt(100 / Math.PI) / 5, Math.sqrt(20 / Math.PI) / 5];
    expect(ratio(image(10, 10, [0, 255]), null, image(4, 4, [255, 255]), image(10, 10, [0, 51]))).toBeCloseTo((full + faint) / 2, 10);
    expect([ratio(), ratio(null), ratio(image(4, 4, [255, 255])), ratio(image(4, 4, [0, 0]))]).toEqual([1, 1, 1, 1]);
  });

  it("묶음을 읽지 않았거나 찾지 못하면 undefined다", () => {
    const tips = new Map([[7, tipsOf(1, repeat)]]);
    expect([clipBrushTipRatio(styleOf(7), null), clipBrushTipRatio(styleOf(8), tips), clipBrushTipRatio(null, tips), clipBrushTipRatio(undefined, tips)]).toEqual([undefined, undefined, undefined, undefined]);
    // 같은 묶음은 다시 재지 않아도 값이 같다.
    expect(clipBrushTipRatio(styleOf(7), tips)).toBe(clipBrushTipRatio(styleOf(7), tips));
  });
});

describe("isClipSolidBrushTip", () => {
  /** 화소마다 [밝기, 알파]를 주는 그림. */
  const drawn = (width: number, height: number, pixelAt: (x: number, y: number) => readonly [gray: number, alpha: number], isColored = false): ClipBrushTipImage => {
    const data = new Uint8Array(width * height * 4);
    for (let index = 0; index < width * height; index += 1) {
      const [gray, alpha] = pixelAt(index % width, Math.floor(index / width));
      data.set([gray, gray, gray, alpha], index * 4);
    }
    return { id: 1, width, height, isColored, data };
  };
  const isSolid = (...images: readonly (ClipBrushTipImage | null)[]): boolean => isClipSolidBrushTip({ ...tipsOf(0, repeat), images });
  /** 반지름이 (`a`, `b`)인 타원 안을 칠한다. 구멍의 반지름은 `hole`이다. */
  const oval = (a: number, b: number, { hole = 0, gray = 0, rim = 255 } = {}) =>
    drawn(60, 60, (x, y) => {
      const reach = Math.hypot((x + 0.5 - 30) / a, (y + 0.5 - 30) / b);
      if (reach > 1 || Math.hypot(x + 0.5 - 30, y + 0.5 - 30) < hole) return [0, 0];
      return [gray, reach > 0.9 ? rim : 255];
    });

  it("검은 원과 조금 납작한 끝은 속이 찬 끝이다", () => {
    expect([isSolid(oval(28, 28)), isSolid(oval(28, 18)), isSolid(drawn(10, 10, () => [0, 255]))]).toEqual([true, true, true]);
    // 가장자리만 옅은 것은 괜찮다.
    expect(isSolid(oval(28, 28, { rim: 90 }))).toBe(true);
  });

  it("길쭉하거나, 비었거나, 옅거나, 검지 않은 끝은 아니다", () => {
    expect([isSolid(oval(28, 16)), isSolid(oval(16, 28)), isSolid(oval(28, 28, { hole: 17 })), isSolid(oval(28, 28, { gray: 1 }))]).toEqual([false, false, false, false]);
    expect(isSolid(drawn(10, 10, () => [0, 254]))).toBe(false);
    expect(isSolid(drawn(10, 10, () => [0, 255], true))).toBe(false);
    // 칠한 넓이가 감싼 타원의 0.7배보다 작다: 대각선 아래의 삼각형에서 한 줄 더 뺀 것.
    expect([isSolid(drawn(20, 20, (x, y) => [0, x <= y + 1 ? 255 : 0])), isSolid(drawn(20, 20, (x, y) => [0, x <= y - 1 ? 255 : 0]))]).toEqual([true, false]);
  });

  it("꽉 찬 화소가 칠한 화소의 0.8배보다 적으면 아니다", () => {
    const share = (solid: number) => isSolid(drawn(10, 10, (x, y) => [0, y * 10 + x < solid ? 255 : 240]));
    expect([share(80), share(79)]).toEqual([true, false]);
  });

  it("그림이 여럿이면 모두 그래야 하고, 찾은 그림이 없으면 아니다", () => {
    expect([isSolid(oval(28, 28), null, oval(28, 20)), isSolid(oval(28, 28), oval(28, 10)), isSolid(null), isSolid(), isSolid(drawn(4, 4, () => [0, 0]))]).toEqual([true, false, false, false, false]);
    const tips = { ...tipsOf(0, repeat), images: [oval(28, 28)] };
    expect([isClipSolidBrushTip(tips), isClipSolidBrushTip(tips)]).toEqual([true, true]);
  });
});

describe("halveClipPicture", () => {
  const picture = (width: number, height: number, ...pixels: readonly (readonly [number, number, number, number])[]): ClipPicture => ({ width, height, data: Uint8Array.from(pixels.flat()) });

  it("네 화소의 알파를 평균하고, 색은 알파로 무게를 둬 평균한다", () => {
    const half = halveClipPicture(picture(2, 2, [200, 0, 10, 255], [0, 100, 10, 85], [9, 9, 9, 0], [9, 9, 9, 0]));
    // 알파 (255 + 85) ÷ 4 = 85, 색은 3 : 1로 섞인다.
    expect(half).toEqual(picture(1, 1, [150, 25, 10, 85]));
  });

  it("네 화소마다 제자리의 화소 하나가 된다", () => {
    const quads = [[8, 0, 0, 255], [0, 8, 0, 255], [0, 0, 8, 255], [8, 8, 0, 255]] as const;
    // 4 × 4 그림의 사분면마다 색이 다르다.
    const wide = Array.from({ length: 16 }, (_cell, at) => quads[(at >> 3) * 2 + ((at % 4) >> 1)]!);
    expect(halveClipPicture(picture(4, 4, ...wide))).toEqual(picture(2, 2, ...quads));
    // 네 화소의 알파를 더해 1이어도 색은 남고, 알파는 반올림해 0이 된다.
    expect(halveClipPicture(picture(2, 2, [90, 40, 20, 1], [9, 9, 9, 0], [9, 9, 9, 0], [9, 9, 9, 0]))).toEqual(picture(1, 1, [90, 40, 20, 0]));
  });

  it("홀수 변의 남는 줄은 버리고, 투명한 곳은 0으로 둔다", () => {
    const row = [[1, 1, 1, 255], [1, 1, 1, 255], [8, 8, 8, 255]] as const;
    expect(halveClipPicture(picture(3, 3, ...row, ...row, ...row))).toEqual(picture(1, 1, [1, 1, 1, 255]));
    expect(halveClipPicture(picture(2, 2, [9, 9, 9, 0], [9, 9, 9, 0], [9, 9, 9, 0], [9, 9, 9, 0]))).toEqual(picture(1, 1, [0, 0, 0, 0]));
    expect(halveClipPicture(picture(1, 2, [1, 1, 1, 255], [1, 1, 1, 255]))).toEqual({ width: 0, height: 1, data: new Uint8Array() });
  });
});
