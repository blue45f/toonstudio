/** 레이어 효과 '선 추출'의 설정과, 찾은 선으로 그림을 바꾸는 식. */
import { describe, expect, it } from "vitest";

import { findClipCannyLines } from "../chunked-sqlite-line-canny";
import { clearClipLineFrame, clipLayerLine, paintClipLine, type ClipLineSite } from "../chunked-sqlite-line-paint";

import type { ClipLayerEffects } from "../chunked-sqlite-effect-types";
import type { ClipPicture } from "../chunked-sqlite-picture";

type LineSettings = NonNullable<ClipLayerEffects["line"]>;

const pace = async (): Promise<void> => {};
const LEVELS = [{ threshold: 64, density: 75 }, { threshold: 128, density: 50 }, { threshold: 192, density: 25 }];
/** CSP가 새 레이어에 적는 값에서 검게 채우기만 끈 것. */
const SETTINGS: LineSettings = {
  enabled: true, black: { enabled: false, threshold: 240 }, posterize: { enabled: false, levels: LEVELS }, smooths: false, widthTune: 0,
  algorithm: 0, threshold: 15, canny: { high: 5, low: 5 }, directions: [true, true, true, true],
};
const lineOf = (settings: Partial<LineSettings> = {}) =>
  clipLayerLine({ effects: { version: 2, enabled: ["line"], edge: null, tone: null, textureMap: null, waterEdge: null, line: { ...SETTINGS, ...settings } } });
const COLORED: ClipLineSite = { coverage: null, isBare: false, halvings: 0 };
const INK: ClipLineSite = { coverage: 0, isBare: false, halvings: 0 };

/** 줄마다 적은 진한 정도로 만든 불투명한 회색 그림. */
const grayOf = (...rows: readonly (readonly number[])[]): ClipPicture => ({
  width: rows[0]!.length, height: rows.length, data: Uint8Array.from(rows.flat().flatMap((depth) => [255 - depth, 255 - depth, 255 - depth, 255])),
});
/** 줄마다 적은 알파로 만든 검은 그림. */
const inkOf = (...rows: readonly (readonly number[])[]): ClipPicture => ({ width: rows[0]!.length, height: rows.length, data: Uint8Array.from(rows.flat().flatMap((alpha) => [0, 0, 0, alpha])) });
const channelOf = (data: Uint8Array, width: number, channel: number): readonly (readonly number[])[] =>
  Array.from({ length: data.length / 4 / width }, (_row, y) => Array.from({ length: width }, (_column, x) => data[(y * width + x) * 4 + channel]!));

/** 흰 바탕에 그은 선의 진한 정도. */
async function linesOn(picture: ClipPicture, settings: Partial<LineSettings> = {}, site: Partial<ClipLineSite> = {}): Promise<readonly (readonly number[])[]> {
  const painted = await paintClipLine(picture, lineOf(settings)!, { ...COLORED, ...site }, pace);
  return channelOf(painted, picture.width, 0).map((row) => row.map((level) => 255 - level));
}

/** 다섯 줄 가운데 `from`부터 진하기가 `depth`인 띠. */
const band = (depth: number, from: number, to = 6): ClipPicture => grayOf(...Array.from({ length: 6 }, (_row, y) => new Array<number>(4).fill(y >= from && y < to ? depth : 0)));
const only = (index: number): LineSettings["directions"] => [index === 0, index === 1, index === 2, index === 3];

describe("clipLayerLine", () => {
  it("파일의 값을 찾는 법으로 바꾼다", () => {
    expect(lineOf()).toEqual({ posterize: null, blackFrom: null, widen: 0, search: { kind: "steps", threshold: 15, directions: [true, true, true, true] } });
    expect(lineOf({ black: { enabled: true, threshold: 240 }, widthTune: -3 })).toMatchObject({ blackFrom: 240, widen: -3 });
    expect(lineOf({ algorithm: 1, canny: { high: 4, low: 2.5 } })?.search).toEqual({ kind: "canny", high: 0.4, low: 0.25 });
  });

  it("꺼져 있거나 설정을 읽지 못했으면 null이다", () => {
    expect(lineOf({ enabled: false })).toBeNull();
    expect(clipLayerLine({ effects: null })).toBeNull();
    expect(clipLayerLine({ effects: { version: 2, enabled: ["line"], edge: null, tone: null, textureMap: null, waterEdge: null, line: null } })).toBeNull();
  });

  it("벗어난 값은 한계에 맞춘다. 문턱이 0이어도 빈 곳은 검게 칠하지 않는다", () => {
    expect(lineOf({ black: { enabled: true, threshold: 0 }, widthTune: 1000 })).toMatchObject({ blackFrom: 1, widen: 32 });
    expect(lineOf({ widthTune: -1000 })?.widen).toBe(-32);
    expect(lineOf({ algorithm: 2, canny: { high: 30, low: Number.NaN } })?.search).toEqual({ kind: "canny", high: 1, low: 0 });
    expect(lineOf({ algorithm: -1, canny: { high: 0.5, low: -2 } })?.search).toEqual({ kind: "canny", high: 0.05, low: 0 });
  });
});

describe("방향마다 찾는 선", () => {
  it("경계의 두 쪽에 1px씩, 진한 쪽을 보는 방향에서만 찾는다", async () => {
    const lit = (lines: readonly (readonly number[])[]): string => lines.map((row) => (row[1]! > 0 ? "#" : ".")).join("");
    const step = band(200, 3);
    // 아래가 진한 경계는 아래를 보는 방향이 찾는다. 나머지 방향은 진해지는 곳을 만나지 않는다.
    expect(lit(await linesOn(step, { directions: only(0) }))).toBe("..##..");
    expect(lit(await linesOn(step, { directions: only(1) }))).toBe("......");
    const back = band(200, 0, 3);
    expect(lit(await linesOn(back, { directions: only(0) }))).toBe("......");
    expect(lit(await linesOn(back, { directions: only(1) }))).toBe("..##..");
  });

  it("오른쪽과 왼쪽은 세로 경계를 찾는다", async () => {
    const step = grayOf(...Array.from({ length: 4 }, () => [0, 0, 0, 200, 200, 200]));
    const back = grayOf(...Array.from({ length: 4 }, () => [200, 200, 200, 0, 0, 0]));
    const columns = async (picture: ClipPicture, index: number): Promise<readonly number[]> => (await linesOn(picture, { directions: only(index) }))[1]!;
    expect(await columns(step, 2)).toEqual([0, 0, 255, 255, 0, 0]);
    expect(await columns(step, 3)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(await columns(back, 2)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(await columns(back, 3)).toEqual([0, 0, 255, 255, 0, 0]);
  });

  it("차이만큼 진한 선이 되고, 문턱을 넘지 못한 차이는 남지 않는다", async () => {
    // 진한 정도 20의 경계: 밝은 쪽은 이웃 셋의 합인 60, 진한 쪽도 셋의 합 60이다.
    const edge = async (depth: number, threshold: number) => (await linesOn(band(depth, 3), { directions: only(0), threshold })).map((row) => row[1]);
    expect(await edge(20, 15)).toEqual([0, 0, 60, 60, 0, 0]);
    expect(await edge(20, 59)).toEqual([0, 0, 60, 60, 0, 0]);
    expect(await edge(20, 60)).toEqual([0, 0, 0, 0, 0, 0]);
    // 차이는 255에서 자르고 견준다.
    expect(await edge(200, 254)).toEqual([0, 0, 255, 255, 0, 0]);
    expect(await edge(200, 255)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("뒤의 방향으로 갈수록 앞에서 찾은 것까지 다시 겹쳐 진해진다", async () => {
    const at = async (directions: LineSettings["directions"]) => (await linesOn(band(20, 3), { directions }))[2]![1];
    const lay = (under: number, over: number): number => under + Math.floor(((255 - under) * over + 127) / 255);
    // 아래 방향만 60을 찾는다. 그 뒤의 켜진 방향마다 60을 한 번씩 더 겹친다.
    expect(await at([true, false, false, false])).toBe(60);
    expect(await at([true, true, false, false])).toBe(lay(60, 60));
    expect(await at([true, true, true, true])).toBe(lay(lay(lay(60, 60), 60), 60));
    expect(await at([false, true, true, true])).toBe(0);
  });

  it("굵기 1px의 선도 찾고, 그림의 가장자리는 선이 아니다", async () => {
    const dot = grayOf([0, 0, 0], [0, 100, 0], [0, 0, 0]);
    const lines = await linesOn(dot, { directions: only(0) });
    // 점의 자리는 양옆보다 200 진하고, 점의 위는 아래가 100 진하다. 점의 양옆은 진한 이웃 때문에 0보다 작다.
    expect(lines).toEqual([[100, 100, 100], [0, 200, 0], [0, 0, 0]]);
    expect(await linesOn(grayOf([90, 90], [90, 90]))).toEqual([[0, 0], [0, 0]]);
  });

  it("줄인 그림에서는 찾은 선이 줄인 만큼 옅다", async () => {
    const at = async (halvings: number) => (await linesOn(band(200, 3), { directions: only(0) }, { halvings }))[2]![1];
    expect([await at(0), await at(1), await at(2)]).toEqual([255, 127, 63]);
  });

  it("64줄마다, 굵기는 한 단계마다 쉬어 간다", async () => {
    const restsOf = async (height: number, settings: Partial<LineSettings>): Promise<number> => {
      let rests = 0;
      await paintClipLine({ width: 1, height, data: new Uint8Array(height * 4) }, lineOf(settings)!, COLORED, async () => { rests += 1; });
      return rests;
    };
    expect([await restsOf(128, {}), await restsOf(129, {}), await restsOf(1, { widthTune: 3 })]).toEqual([2, 3, 4]);
    // 캐니는 둘레까지 기울기를 재고, 남길 화소를 고르고, 선을 잇기 전에 한 번 더 쉰다.
    expect([await restsOf(62, { algorithm: 1 }), await restsOf(63, { algorithm: 1 }), await restsOf(64, { algorithm: 1 })]).toEqual([2, 3, 4]);
  });
});

describe("paintClipLine", () => {
  it("그림이 있던 곳은 그림의 불투명도를 따르는 흰 바탕이 되고, 빈 곳에는 선도 그리지 않는다", async () => {
    // 왼쪽부터 빈 화소, 옅은 회색(알파 128), 불투명한 흰색, 불투명한 검정.
    const picture = { width: 4, height: 1, data: Uint8Array.of(0, 0, 0, 0, 100, 100, 100, 128, 255, 255, 255, 255, 0, 0, 0, 255) };
    const painted = await paintClipLine(picture, lineOf({ directions: only(2), threshold: 254 })!, COLORED, pace);
    expect(channelOf(painted, 4, 3)).toEqual([[0, 128, 255, 255]]);
    // 흰 화소는 오른쪽이 255만큼 진해 선이 되고, 검은 화소도 왼쪽보다 진해 선이 된다. 옅은 화소는 문턱을 넘지 못한다.
    expect(channelOf(painted, 4, 0)).toEqual([[0, 255, 0, 0]]);
  });

  it("투명한 만큼 옅은 것으로 보고 찾는다", async () => {
    const half = { width: 1, height: 2, data: Uint8Array.of(255, 255, 255, 255, 0, 0, 0, 51) };
    // 검정의 알파 51은 진한 정도 51이다. 세 이웃의 합은 153이다.
    expect((await linesOn(half, { directions: only(0) })).map((row) => row[0])).toEqual([153, 153]);
  });

  it("바탕 없이 그리면 선만 남는다", async () => {
    const picture = { width: 1, height: 2, data: Uint8Array.of(255, 255, 255, 255, 0, 0, 0, 51) };
    const painted = await paintClipLine(picture, lineOf({ directions: only(0) })!, { ...COLORED, isBare: true }, pace);
    expect(painted).toEqual(Uint8Array.of(0, 0, 0, 153, 0, 0, 0, Math.round((51 * 153) / 255)));
  });

  it("색이 없는 그림은 알파에서 찾고, 그림 밖으로 나온 선까지 그 색으로 남긴다", async () => {
    const picture = inkOf([0, 0], [0, 0], [40, 40]);
    expect(await paintClipLine(picture, lineOf({ directions: only(0) })!, INK, pace)).toEqual(Uint8Array.from([0, 0, 120, 120, 120, 120].flatMap((alpha) => [0, 0, 0, alpha])));
    const white = await paintClipLine(picture, lineOf({ directions: only(0) })!, { ...INK, coverage: 255 }, pace);
    expect([...white.subarray(8, 12)]).toEqual([255, 255, 255, 120]);
    expect([...white.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
  });

  it("정한 만큼 진한 곳부터 검게 칠한다", async () => {
    const picture = grayOf([239, 240, 241]);
    expect(await linesOn(picture, { black: { enabled: true, threshold: 240 }, directions: [false, false, false, false] })).toEqual([[0, 255, 255]]);
    expect(await linesOn(picture, { directions: [false, false, false, false] })).toEqual([[0, 0, 0]]);
  });

  it("먼저 포스터화하면 단계가 바뀌는 곳에서만 선을 찾고, 바탕의 불투명도도 단계로 나뉜다", async () => {
    // 밝기 128보다 어두우면 50%(127), 192보다 어두우면 25%(63)다.
    const steps = grayOf([100, 110, 120, 130, 140, 150]);
    expect((await linesOn(steps, { directions: only(2), threshold: 60, posterize: { enabled: true, levels: LEVELS } }))[0]).toEqual([0, 0, 192, 192, 0, 0]);
    expect((await linesOn(steps, { directions: only(2), threshold: 60 }))[0]).toEqual([0, 0, 0, 0, 0, 0]);
    const faint = await paintClipLine({ width: 1, height: 1, data: Uint8Array.of(9, 9, 9, 150) }, lineOf({ posterize: { enabled: true, levels: LEVELS } })!, COLORED, pace);
    expect([...faint]).toEqual([255, 255, 255, 127]);
  });
});

describe("선의 굵기", () => {
  const DOT = inkOf(...Array.from({ length: 5 }, (_row, y) => Array.from({ length: 5 }, (_column, x) => (x === 2 && y === 2 ? 255 : 0))));
  const NOWHERE: LineSettings["directions"] = [false, false, false, false];
  /** 가운데 점을 검게 칠한 다음 굵기를 바꾼 모양. */
  const shapeOf = async (picture: ClipPicture, widthTune: number, halvings = 0): Promise<readonly string[]> => {
    const painted = await paintClipLine(picture, lineOf({ black: { enabled: true, threshold: 240 }, directions: NOWHERE, widthTune })!, { ...INK, halvings }, pace);
    return channelOf(painted, picture.width, 3).map((row) => row.map((alpha) => (alpha === 0 ? "." : alpha === 255 ? "#" : "+")).join(""));
  };

  it("한 단계에 한 이웃씩 오른쪽, 아래, 왼쪽, 위, 네 귀퉁이의 차례로 늘어난다", async () => {
    expect(await shapeOf(DOT, 1)).toEqual([".....", ".....", "..##.", ".....", "....."]);
    expect(await shapeOf(DOT, 2)).toEqual([".....", ".....", "..##.", "..#..", "....."]);
    expect(await shapeOf(DOT, 4)).toEqual([".....", "..#..", ".###.", "..#..", "....."]);
    expect(await shapeOf(DOT, 5)).toEqual([".....", "..#..", ".###.", ".##..", "....."]);
    expect(await shapeOf(DOT, 6)).toEqual([".....", "..#..", ".###.", ".###.", "....."]);
    expect(await shapeOf(DOT, 7)).toEqual([".....", "..##.", ".###.", ".###.", "....."]);
    expect(await shapeOf(DOT, 8)).toEqual([".....", ".###.", ".###.", ".###.", "....."]);
    expect(await shapeOf(DOT, 20)).toEqual(await shapeOf(DOT, 8));
  });

  it("줄이면 옮긴 자리와 겹치는 곳이 지워진다", async () => {
    const block = inkOf([0, 0, 0, 0, 0], [0, 255, 255, 255, 0], [0, 255, 255, 255, 0], [0, 0, 0, 0, 0]);
    expect(await shapeOf(block, -1)).toEqual([".....", ".#...", ".#...", "....."]);
    expect(await shapeOf(block, -2)).toEqual([".....", ".#...", ".....", "....."]);
  });

  it("줄인 그림에서는 단계의 수도 반이 되고, 남은 반 단계는 반만큼 옅다", async () => {
    expect(await shapeOf(DOT, 4, 1)).toEqual(await shapeOf(DOT, 2));
    const half = await paintClipLine(DOT, lineOf({ black: { enabled: true, threshold: 240 }, directions: NOWHERE, widthTune: 1 })!, { ...INK, halvings: 1 }, pace);
    expect(half[(2 * 5 + 3) * 4 + 3]).toBe(127);
  });
});

describe("findClipCannyLines", () => {
  const find = async (rows: readonly (readonly number[])[], high = 0.5, low = 0.5): Promise<readonly string[]> => {
    const [width, height] = [rows[0]!.length, rows.length];
    const lines = await findClipCannyLines(Uint8Array.from(rows.flat()), { width, height }, { kind: "canny", high, low }, pace);
    return Array.from({ length: height }, (_row, y) => [...lines.subarray(y * width, (y + 1) * width)].map((value) => (value === 255 ? "#" : value === 0 ? "." : "?")).join(""));
  };

  it("경계마다 굵기 1px의 선을 밝은 쪽에 남긴다", async () => {
    // 그림의 밖은 비어 있다. 그림의 변에서는 밝은 쪽이 그림 밖이라 선이 남지 않는다.
    const step = Array.from({ length: 5 }, () => [0, 0, 0, 200, 200, 200, 200]);
    expect((await find(step))[2]).toBe("..#....");
    const back = Array.from({ length: 5 }, () => [200, 200, 200, 0, 0, 0, 0]);
    expect((await find(back))[2]).toBe("...#...");
    const above = [[0, 0, 0], [0, 0, 0], [200, 200, 200], [200, 200, 200]];
    expect((await find(above)).map((row) => row[1])).toEqual([".", "#", ".", "."]);
  });

  it("고르게 옅어지는 곳에는 선이 없다", async () => {
    expect(await find([[0, 0, 0], [0, 0, 0]])).toEqual(["...", "..."]);
  });

  it("높은 문턱은 남은 화소들의 기울기를 세어 정하고, 낮은 문턱을 넘는 이웃으로 선을 잇는다", async () => {
    // 진한 쪽이 아래로 갈수록 10씩 옅어지는 경계. 기울기의 크기는 위에서부터 304, 211, 201, 191, 181, 171, 161, 151, 141, 191이다. 두 끝은 그림의 밖과도 다르다.
    const fading = Array.from({ length: 10 }, (_row, y) => [0, 0, 0, 0, 220 - y * 10, 220 - y * 10, 220 - y * 10, 220 - y * 10]);
    const rowsOf = async (high: number, low: number): Promise<string> => (await find(fading, high, low)).map((row) => row[4]).join("");
    expect(await rowsOf(0, 1)).toBe("##########");
    // 작은 것부터 다섯째인 181에서 시작한다. 낮은 문턱이 같으면 더 이어지지 않는다.
    expect(await rowsOf(0.5, 1)).toBe("#####....#");
    // 181 × 0.85 = 154보다 큰 이웃까지, 181 × 0.5 = 91보다 큰 이웃까지 잇는다.
    expect(await rowsOf(0.5, 0.85)).toBe("#######..#");
    expect(await rowsOf(0.5, 0.5)).toBe("##########");
  });

  it("선 추출의 두 번째 방법으로 쓰이고, 선은 불투명하다", async () => {
    const step = grayOf(...Array.from({ length: 5 }, () => [0, 0, 0, 200, 200, 200, 200]));
    expect((await linesOn(step, { algorithm: 1 }))[2]).toEqual([0, 0, 255, 0, 0, 0, 0]);
    // 선은 진하기를 줄이지 않는다.
    expect((await linesOn(step, { algorithm: 1 }, { halvings: 1 }))[2]).toEqual([0, 0, 255, 0, 0, 0, 0]);
  });
});

describe("clearClipLineFrame", () => {
  const filled = (width: number, height: number): ClipPicture => ({ width, height, data: new Uint8Array(width * height * 4).fill(255) });
  const kept = ({ data, width }: ClipPicture): readonly string[] => channelOf(data, width, 3).map((row) => row.map((alpha) => (alpha === 0 ? "." : "#")).join(""));

  it("바로 놓은 그림은 네 변에서 3px씩 지운다", () => {
    const picture = filled(10, 9);
    clearClipLineFrame(picture, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 9 }, { x: 0, y: 9 }], 0);
    expect(kept(picture)).toEqual(["..........", "..........", "..........", "...####...", "...####...", "...####...", "..........", "..........", ".........."]);
    // 색은 그대로 둔다.
    expect(picture.data.filter((_value, at) => at % 4 !== 3).every((value) => value === 255)).toBe(true);
  });

  it("귀퉁이의 자리는 반올림하고, 줄인 그림에서는 2px씩 지운다", () => {
    const picture = filled(8, 8);
    clearClipLineFrame(picture, [{ x: -0.4, y: 0.4 }, { x: 16.4, y: 0 }, { x: 16, y: 15.6 }, { x: 0, y: 16 }], 1);
    expect(kept(picture)).toEqual(["........", "........", "........", "...###..", "...###..", "...###..", "........", "........"]);
  });

  it("그림 밖에서 들어오는 변도 끝까지 지우고, 오른쪽으로 벗어난 것은 다음 줄에 남지 않는다", () => {
    const partly = filled(12, 12);
    clearClipLineFrame(partly, [{ x: -6, y: -6 }, { x: 6, y: -6 }, { x: 6, y: 6 }, { x: -6, y: 6 }], 0);
    const [beside, below] = ["###......###", "............"];
    expect(kept(partly)).toEqual([beside, beside, beside, ...new Array<string>(6).fill(".........###"), "############", "############", "############"]);
    expect(kept(partly)).not.toContain(below);
    const flush = filled(12, 9);
    clearClipLineFrame(flush, [{ x: -20, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 9 }, { x: -20, y: 9 }], 0);
    expect(kept(flush)).toEqual([below, below, below, "#########...", "#########...", "#########...", below, below, below]);
  });

  it("귀퉁이의 자리는 0에서 먼 쪽으로 반올림한다", () => {
    const edgeOf = (x: number): string => {
      const picture = filled(12, 12);
      clearClipLineFrame(picture, [{ x, y: -20 }, { x: 40, y: -20 }, { x: 40, y: 40 }, { x, y: 40 }], 0);
      return kept(picture)[5]!;
    };
    // 변이 x에 있으면 x − 3부터 x + 2까지 지운다.
    expect([edgeOf(5.4), edgeOf(5.5), edgeOf(0.6), edgeOf(0.4), edgeOf(-0.4), edgeOf(-0.6)]).toEqual(["##......####", "###......###", "....########", "...#########", "...#########", "..##########"]);
  });

  it("돌린 그림은 변을 따라 지운다", () => {
    const picture = filled(21, 21);
    clearClipLineFrame(picture, [{ x: 10, y: 0 }, { x: 20, y: 10 }, { x: 10, y: 20 }, { x: 0, y: 10 }], 0);
    const rows = kept(picture);
    expect(rows[10]![10]).toBe("#");
    for (const [x, y] of [[5, 5], [15, 5], [15, 15], [5, 15], [10, 0], [0, 10]] as const) expect(rows[y]![x]).toBe(".");
    expect(rows[0]![0]).toBe("#");
    // 기울기가 반인 변의 자리는 가까운 화소로 반올림한다: x = 23에서 y = 9.5는 10이고, 그 아래로 2px까지 지운다.
    const slanted = filled(40, 40);
    clearClipLineFrame(slanted, [{ x: 10, y: 3 }, { x: 30, y: 13 }], 0);
    expect([11, 12, 13].map((y) => kept(slanted)[y]![20])).toEqual([".", ".", "#"]);
    const steep = filled(40, 40);
    clearClipLineFrame(steep, [{ x: 3, y: 10 }, { x: 13, y: 30 }], 0);
    expect(kept(steep)[20]!.slice(11, 14)).toBe("..#");
  });
});
