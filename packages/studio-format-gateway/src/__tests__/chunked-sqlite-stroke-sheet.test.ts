import { describe, expect, it, vi } from "vitest";

import { manual } from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { seededRandom, strokeOf, strokeStyle, type StrokePointSpec } from "../../../../tests/corpus/formats/chunked-sqlite-stroke-fixtures";
import { createClipStrokeSheet, type ClipStrokeArea, type ClipStrokeSheet, type ClipStrokeSheetOptions } from "../chunked-sqlite-stroke-sheet";

import type { ClipBrushTexture } from "../chunked-sqlite-brush-texture";
import type { ClipBrushPictures, ClipBrushTipImage } from "../chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "../chunked-sqlite-brush-types";
import type { ClipVectorObject } from "../chunked-sqlite-vector-types";

const FULL = 32_768;
const ON = manual({ flags: 1 });
const RED = { r: 200, g: 20, b: 10 };
const BLUE = { r: 10, g: 40, b: 220 };

const sheetOf = (area: Partial<ClipStrokeArea> = {}, options: Partial<ClipStrokeSheetOptions> = {}): ClipStrokeSheet =>
  createClipStrokeSheet({ x: 0, y: 0, width: 32, height: 32, ...area }, {
    brushPictures: null,
    offsetX: 0,
    offsetY: 0,
    isAliased: false,
    isCoverageOnly: false,
    budget: { stampedPixels: 1e9 },
    pace: () => Promise.resolve(),
    ...options,
  });
/** 캔버스의 (x, y)에 있는 화소. */
const at = ({ area, data }: ClipStrokeSheet, x: number, y: number): number[] => [...data.subarray(((y - area.y) * area.width + x - area.x) * 4, ((y - area.y) * area.width + x - area.x) * 4 + 4)];
const dot = (x: number, y: number, overrides: Partial<ClipVectorObject> = {}, point: Partial<StrokePointSpec> = {}): ClipVectorObject => strokeOf([{ x, y, ...point }], overrides);

/** 흐름이 `flow`인 굳은 펜. */
const flowing = (flow: number, integers: Parameters<typeof strokeStyle>[0] = {}): ClipBrushStyle => strokeStyle(integers, { FlowBase: flow }, { FlowEffector: ON });
const levelOf = (value: number): number => Math.trunc(value * FULL + 0.5);
/** 찍기 하나를 쌓은 뒤의 값(0~32768). */
const piled = (before: number, amount: number, limit: number): number => before + (((limit - before) * amount) >> 15);
/** 비어 있던 화소에 얹은 불투명도. */
const alphaOf = (amount: number): number => (amount - 1) >> 7;

function tipOf(width: number, height: number, pixelAt: (x: number, y: number) => readonly [number, number, number, number], isColored = false): ClipBrushTipImage {
  const data = new Uint8Array(width * height * 4);
  for (let index = 0; index < width * height; index += 1) data.set(pixelAt(index % width, Math.floor(index / width)), index * 4);
  return { id: 1, width, height, data, isColored };
}
const picturesOf = (tips: readonly ClipBrushTipImage[], textures: readonly ClipBrushTexture[] = []): ClipBrushPictures => ({
  tips: new Map([[1, { id: 1, order: 0, flips: 0, images: tips }]]),
  textures: new Map(textures.map((texture) => [texture.id, texture])),
});
const tipStyle = (integers: Parameters<typeof strokeStyle>[0] = {}, flow = 1): ClipBrushStyle => flowing(flow, { StyleFlag: 0x10, PatternStyle: 1, ...integers });

describe("획 하나를 쌓아 얹기", () => {
  it("굳은 펜은 획의 색으로 다 덮고, 닿지 않은 화소는 비워 둔다", async () => {
    const sheet = sheetOf();
    expect(await sheet.stamp(dot(10, 10, { brushSize: 3, mainColor: RED }), strokeStyle())).toBe("stamped");
    expect([at(sheet, 10, 10), at(sheet, 20, 20)]).toEqual([[200, 20, 10, 255], [0, 0, 0, 0]]);
  });

  it("겹쳐 찍을수록 남은 양에 흐름을 곱한 만큼 진해지고, 다 쌓은 뒤 획의 불투명도를 곱한다", async () => {
    const flow = levelOf(0.3);
    let pile = 0;
    for (let count = 1; count <= 4; count += 1) {
      pile = piled(pile, flow, FULL);
      const sheet = sheetOf();
      // 1px마다 `count`번 찍는다. 크기가 4라 (12, 10)은 모두에 덮인다.
      await sheet.stamp(strokeOf([{ x: 10, y: 10 }, { x: 10 + count, y: 10, stampOffset: 1 }], { brushSize: 4, opacity: 0.6 }), flowing(0.3));
      expect(at(sheet, 11, 10)[3]).toBe(alphaOf((pile * levelOf(0.6)) >> 15));
    }
  });

  it("찍기의 불투명도를 넘지 않는다", async () => {
    // 필압이 0.5면 불투명도도 0.5다.
    const byPressure = manual({ flags: 0x11, pressureMin: 0.5, pressureGraph: { id: null, x: Float64Array.of(0, 1), y: Float64Array.of(0, 0) } });
    const sheet = sheetOf();
    await sheet.stamp(strokeOf([{ x: 5, y: 10 }, { x: 25, y: 10, stampOffset: 1 }], { brushSize: 4 }), strokeStyle({}, {}, { OpacityEffector: byPressure }));
    expect(at(sheet, 15, 10)[3]).toBe(alphaOf(levelOf(0.5)));
  });

  it("겹쳐 진해지지 않는 설정은 가장 진한 찍기를 남긴다", async () => {
    const sheet = sheetOf();
    await sheet.stamp(strokeOf([{ x: 5, y: 10 }, { x: 25, y: 10, stampOffset: 1 }], { brushSize: 4 }), flowing(0.3, { StyleFlag: 0x1000 }));
    expect(at(sheet, 15, 10)[3]).toBe(alphaOf(levelOf(0.3)));
  });

  it("획이 겹치면 뒤의 획을 앞의 획 위에 얹는다", async () => {
    const sheet = sheetOf();
    await sheet.stamp(dot(10, 10, { mainColor: RED, opacity: 0.5 }), strokeStyle());
    await sheet.stamp(dot(10, 10, { mainColor: BLUE, opacity: 0.25 }), strokeStyle());
    const [first, second] = [alphaOf(levelOf(0.5)), levelOf(0.25)];
    const whole = (second * 255 + (FULL - second) * first + 0x4000) >> 15;
    const share = Math.floor((second * 255) / whole);
    const mix = (under: number, over: number): number => (over * share + 0x4000 + under * (FULL - share)) >> 15;
    expect(at(sheet, 10, 10)).toEqual([mix(200, 10), mix(20, 40), mix(10, 220), whole]);
    // 불투명한 그림 위에서는 덮은 만큼만 섞인다.
    await sheet.stamp(dot(10, 10, { mainColor: RED }), strokeStyle());
    await sheet.stamp(dot(10, 10, { mainColor: BLUE, opacity: 0.25 }), strokeStyle());
    expect(at(sheet, 10, 10)).toEqual([...[[200, 10], [20, 40], [10, 220]].map(([under, over]) => (over! * second + 0x4000 + under! * (FULL - second)) >> 15), 255]);
  });

  it("앞의 획이 쌓은 것이 다음 획에 남지 않는다", async () => {
    const sheet = sheetOf();
    for (let round = 0; round < 3; round += 1) await sheet.stamp(dot(10, 10), flowing(0.5));
    let alpha = alphaOf(levelOf(0.5));
    for (let round = 1; round < 3; round += 1) alpha = (levelOf(0.5) * 255 + (FULL - levelOf(0.5)) * alpha + 0x4000) >> 15;
    expect(at(sheet, 10, 10)[3]).toBe(alpha);
  });

  it("부드러운 끝은 가운데에서 멀수록 옅다", async () => {
    const sheet = sheetOf();
    await sheet.stamp(dot(16, 16, { brushSize: 10 }), strokeStyle({}, { Hardness: 0.3 }));
    const alphas = [16, 20, 23, 26, 29].map((x) => at(sheet, x, 16)[3]!);
    expect(alphas).toEqual(alphas.toSorted((a, b) => b - a));
    expect([alphas[0]! > 240, alphas[4]! < 15]).toEqual([true, true]);
  });
});

describe("지우개와 알파 바꾸기", () => {
  it("지우개는 색을 두고 불투명도만 줄인다", async () => {
    const sheet = sheetOf();
    await sheet.stamp(dot(10, 10, { mainColor: RED }), strokeStyle());
    await sheet.stamp(dot(10, 10, { opacity: 0.25, brushSize: 2 }), strokeStyle({ CompositeMode: 27 }));
    expect(at(sheet, 10, 10)).toEqual([200, 20, 10, ((FULL - levelOf(0.25)) * 255 + 0x4000) >> 15]);
    expect(at(sheet, 13, 10)[3]).toBe(255);
    await sheet.stamp(dot(10, 10), strokeStyle({ CompositeMode: 27 }));
    expect(at(sheet, 10, 10)[3]).toBe(0);
  });

  it("알파 바꾸기는 레이어의 불투명도를 획의 불투명도로 바꾼다", async () => {
    const sheet = sheetOf();
    const replace = strokeStyle({ CompositeMode: 31 });
    await sheet.stamp(dot(10, 10, { mainColor: RED }), strokeStyle());
    await sheet.stamp(dot(10, 10, { mainColor: BLUE, opacity: 0.5 }), replace);
    expect(at(sheet, 10, 10)).toEqual([10, 40, 220, alphaOf(levelOf(0.5))]);
    // 옅게 덮은 화소는 덮은 만큼만 옮긴다.
    const soft = sheetOf();
    await soft.stamp(dot(10, 10, { mainColor: RED }), strokeStyle());
    await soft.stamp(dot(10, 10, { mainColor: BLUE, opacity: 0.5 }), flowing(0.25, { CompositeMode: 31 }));
    const [target, cover] = [alphaOf(levelOf(0.5)), levelOf(0.25)];
    const whole = (target * cover + (FULL - cover) * 255 + 0x4000) >> 15;
    const share = Math.floor((target * cover) / whole);
    expect(at(soft, 10, 10)).toEqual([...[[200, 10], [20, 40], [10, 220]].map(([under, over]) => (over! * share + 0x4000 + under! * (FULL - share)) >> 15), whole]);
    // 비어 있던 화소에는 획의 색이 그대로 들어간다.
    const blank = sheetOf();
    await blank.stamp(dot(10, 10, { mainColor: BLUE, opacity: 0.5 }), flowing(0.25, { CompositeMode: 31 }));
    expect(at(blank, 10, 10)).toEqual([10, 40, 220, (target * cover + 0x4000) >> 15]);
  });

  it("불투명도가 거의 0인 알파 바꾸기는 색을 두고 지운다", async () => {
    const sheet = sheetOf();
    await sheet.stamp(dot(10, 10, { mainColor: RED }), strokeStyle());
    await sheet.stamp(dot(10, 10, { mainColor: BLUE, opacity: 0.001 }), flowing(0.5, { CompositeMode: 31 }));
    expect(at(sheet, 10, 10)).toEqual([200, 20, 10, ((FULL - levelOf(0.5)) * 255 + 0x4000) >> 15]);
  });
});

describe("끝 모양 그림", () => {
  /** 4×4 그림을 크기 2로 찍어 화소를 하나씩 옮긴다. */
  const once = async (tip: ClipBrushTipImage, style: ClipBrushStyle, options: Partial<ClipStrokeSheetOptions> = {}, overrides: Partial<ClipVectorObject> = {}): Promise<ClipStrokeSheet> => {
    const sheet = sheetOf({}, { brushPictures: picturesOf([tip]), ...options });
    expect(await sheet.stamp(dot(10, 10, { brushSize: 2, mainColor: RED, subColor: BLUE, ...overrides }), style)).toBe("stamped");
    return sheet;
  };

  it("검은 그림은 불투명도에 흐름을 곱한 만큼 주색을 칠한다", async () => {
    const tip = tipOf(4, 4, (x, y) => [0, 0, 0, x * 60 + y * 10]);
    const sheet = await once(tip, tipStyle({}, 0.5));
    for (const [x, y] of [[0, 0], [1, 0], [3, 2], [2, 3]] as const) {
      const amount = Math.floor(((x * 60 + y * 10) * levelOf(0.5)) / 255);
      expect(at(sheet, 8 + x, 8 + y)).toEqual(amount === 0 ? [0, 0, 0, 0] : [200, 20, 10, alphaOf(amount)]);
    }
  });

  it("그림의 흰 곳은 보조색이 되고 사이는 섞는다", async () => {
    const tip = tipOf(4, 4, (x) => [x * 85, x * 85, x * 85, 255]);
    const sheet = await once(tip, tipStyle());
    const mix = (main: number, sub: number, gray: number): number => {
      const light = (gray * 257 + 1) >> 1;
      return (sub * light + 0x4000 + main * (FULL - light)) >> 15;
    };
    for (const x of [0, 1, 2, 3]) expect(at(sheet, 8 + x, 9)).toEqual([mix(200, 10, x * 85), mix(20, 40, x * 85), mix(10, 220, x * 85), 255]);
  });

  it("색이 있는 그림은 그 색을 쓴다", async () => {
    const sheet = await once(tipOf(4, 4, (x, y) => [x * 50, y * 50, 90, 255], true), tipStyle());
    expect(at(sheet, 9, 10)).toEqual([50, 100, 90, 255]);
  });

  it("안티에일리어싱이 켜져 있으면 네 자리를 평균한다. 빈 화소의 색은 세지 않는다", async () => {
    const tip = tipOf(8, 8, (x) => (x < 4 ? [100, 0, 0, 200] : [0, 0, 0, 0]), true);
    const sheet = await once(tip, tipStyle({ AntiAlias: 1 }), {}, { brushSize: 4 });
    // 왼쪽 위와 반 칸 옆에서 뽑으므로 x = 9의 두 표본은 그림의 3과 3.5다.
    expect([at(sheet, 9, 9), at(sheet, 10, 9)]).toEqual([[100, 0, 0, alphaOf(Math.floor((800 * FULL) / 1020))], [0, 0, 0, 0]]);
    const half = await once(tipOf(8, 8, (x) => (x < 4 ? [100, 0, 0, 200] : [0, 0, 0, 0]), true), tipStyle({ AntiAlias: 1 }), {}, { brushSize: 2 });
    // 배율 0.5: 화소 하나에 그림의 이웃한 두 열이 든다.
    expect(at(half, 9, 9)).toEqual([100, 0, 0, alphaOf(Math.floor((800 * FULL) / 1020))]);
  });

  it("같은 획에서 겹친 색은 이번 찍기가 차지하는 몫만큼 섞인다", async () => {
    const tips = [tipOf(4, 4, () => [255, 255, 255, 255]), tipOf(4, 4, () => [0, 0, 0, 255])];
    const sheet = sheetOf({}, { brushPictures: picturesOf(tips) });
    // 두 번 찍는다: 보조색, 주색. (10, 10)은 둘 다에 덮인다.
    await sheet.stamp(strokeOf([{ x: 10, y: 10 }, { x: 12, y: 10, stampOffset: 1 }], { brushSize: 2, mainColor: RED, subColor: BLUE }), tipStyle({}, 0.5));
    const flow = levelOf(0.5);
    const pile = piled(flow, flow, FULL);
    const share = Math.floor((FULL * flow) / pile);
    expect(at(sheet, 10, 10)).toEqual([...[[10, 200], [40, 20], [220, 10]].map(([under, over]) => (over! * share + 0x4000 + under! * (FULL - share)) >> 15), alphaOf(pile)]);
  });

  it("덮은 정도만 남는 레이어에서는 밝은 곳일수록 옅다", async () => {
    const gray = await once(tipOf(4, 4, (x) => [x * 85, x * 85, x * 85, 255]), tipStyle(), { isCoverageOnly: true });
    expect([0, 1, 2, 3].map((x) => at(gray, 8 + x, 9))).toEqual([255, 170, 85, 0].map((value) => (value === 0 ? [0, 0, 0, 0] : [200, 20, 10, alphaOf(Math.floor((value * FULL) / 255))])));
    const colored = await once(tipOf(4, 4, () => [255, 0, 0, 255], true), tipStyle(), { isCoverageOnly: true });
    expect(at(colored, 9, 9)[3]).toBe(alphaOf(Math.floor(((4_211_070 - 255 * 4_936) * FULL) / 4_211_070)));
  });
});

describe("종이 질감", () => {
  const texture: ClipBrushTexture = { id: 7, width: 2, height: 1, alpha: Uint8Array.of(0, 153) };
  const textured = (TextureFlag: number, flow = 1): ClipBrushStyle => strokeStyle({ TexturePattern: 7, TextureFlag: 0x101 | TextureFlag, TextureComposite: 1 }, { FlowBase: flow, TextureScale: 1 }, { FlowEffector: ON });
  const shade = (153 * 257 + 1) >> 1;
  const dimmed = (amount: number): number => Math.floor((amount * (FULL - shade)) / FULL);

  it("획에 한 번 거는 질감은 다 쌓은 획에, 찍을 때마다 거는 질감은 찍기마다 걸린다", async () => {
    const stroke = strokeOf([{ x: 10, y: 10 }, { x: 12, y: 10, stampOffset: 1 }], { brushSize: 4, opacity: 0.5 });
    const [flow, strength] = [levelOf(0.5), levelOf(0.5)];
    const perStroke = sheetOf({}, { brushPictures: picturesOf([], [texture]) });
    await perStroke.stamp(stroke, textured(0, 0.5));
    expect([10, 11].map((x) => at(perStroke, x, 10)[3])).toEqual([alphaOf((piled(flow, flow, FULL) * strength) >> 15), alphaOf(dimmed((piled(flow, flow, FULL) * strength) >> 15))]);
    const perStamp = sheetOf({}, { brushPictures: picturesOf([], [texture]) });
    await perStamp.stamp(stroke, textured(0x10, 0.5));
    expect(at(perStamp, 11, 10)[3]).toBe(alphaOf((piled(dimmed(flow), dimmed(flow), FULL) * strength) >> 15));
  });

  it("질감은 레이어를 따라 움직인다", async () => {
    const shadesOf = async (offsetX: number): Promise<readonly number[]> => {
      const sheet = sheetOf({}, { brushPictures: picturesOf([], [texture]), offsetX });
      await sheet.stamp(dot(10 - offsetX, 10), textured(0));
      return [9, 10, 11].map((x) => at(sheet, x, 10)[3]!);
    };
    const dim = alphaOf(dimmed(FULL));
    expect(await shadesOf(0)).toEqual([dim, 255, dim]);
    expect(await shadesOf(1)).toEqual([255, dim, 255]);
    expect(await shadesOf(2)).toEqual([dim, 255, dim]);
  });

  it("끝 모양 그림에도 걸린다", async () => {
    const sheet = sheetOf({}, { brushPictures: picturesOf([tipOf(4, 4, () => [0, 0, 0, 255])], [texture]) });
    const { integers, values } = textured(0x10);
    await sheet.stamp(dot(10, 10, { brushSize: 2 }), strokeStyle({ ...integers, StyleFlag: 0x10, PatternStyle: 1 }, values));
    expect([10, 11].map((x) => at(sheet, x, 10)[3])).toEqual([255, alphaOf(dimmed(FULL))]);
  });
});

describe("칠하는 칸", () => {
  it("칸 밖을 잘라 내고, 조각의 경계를 넘는 획도 끊기지 않는다", async () => {
    const whole = sheetOf({ width: 600, height: 300 });
    const line = strokeOf([{ x: 200, y: 240 }, { x: 560, y: 270, stampOffset: 1 }], { brushSize: 9 });
    await whole.stamp(line, strokeStyle({ AntiAlias: 1 }));
    const part = sheetOf({ x: 250, y: 245, width: 300, height: 20 });
    await part.stamp(line, strokeStyle({ AntiAlias: 1 }));
    for (let y = 245; y < 265; y += 1) for (let x = 250; x < 550; x += 7) expect(at(part, x, y)).toEqual(at(whole, x, y));
    expect(whole.data.filter((value, index) => index % 4 === 3 && value === 255).length).toBeGreaterThan(16 * 340);
  });

  it("레이어 오프셋만큼 옮겨 칠한다", async () => {
    const sheet = sheetOf({}, { offsetX: 6, offsetY: -3 });
    await sheet.stamp(dot(4, 20, { brushSize: 1.5 }), strokeStyle());
    expect([at(sheet, 10, 17)[3], at(sheet, 4, 20)[3]]).toEqual([255, 0]);
  });

  it("외곽선으로 그리는 펜은 지나간 자리를 채운다", async () => {
    const outlined = strokeStyle({ StyleFlag: 0x4000 });
    const sheet = sheetOf({}, { offsetX: 2 });
    await sheet.stamp(strokeOf([{ x: 5, y: 10.5 }, { x: 25, y: 10.5 }], { brushSize: 2, opacity: 0.5, mainColor: RED }), outlined);
    // y는 8.5에서 12.5까지, x는 끝의 원까지 5에서 29까지다. 화소의 (0.501, 0.501) 자리로 가른다.
    expect([7, 8, 9, 10, 11, 12].map((y) => at(sheet, 15, y)[3])).toEqual([0, 127, 127, 127, 127, 0]);
    expect([4, 5, 28, 29].map((x) => at(sheet, x, 10)[3])).toEqual([0, 127, 127, 0]);
    expect(at(sheet, 15, 10)).toEqual([200, 20, 10, 127]);
    // 화소 하나만 덮는 점도 칠한다.
    const single = sheetOf();
    await single.stamp(dot(10.5, 10.5, { brushSize: 0.3, mainColor: RED }), outlined);
    expect([at(single, 10, 10), single.data.filter((value, index) => index % 4 === 3 && value > 0).length]).toEqual([[200, 20, 10, 255], 1]);
    // 채운 줄의 왼쪽에 다음 획을 그려도 앞의 획이 남긴 것이 없다.
    await sheet.stamp(dot(2, 10, { brushSize: 2 }), flowing(0.5));
    expect(at(sheet, 2, 10)[3]).toBe(alphaOf(levelOf(0.5)));
    await sheet.stamp(dot(2, 10, { brushSize: 3 }), strokeStyle({ CompositeMode: 27 }));
    // 찍어서 그리면 지우개도 같은 자리를 지운다.
    await sheet.stamp(strokeOf([{ x: 5, y: 10.5 }, { x: 25, y: 10.5 }], { brushSize: 2 }), strokeStyle({ StyleFlag: 0x4000, CompositeMode: 27 }));
    expect(sheet.data.some((value, index) => index % 4 === 3 && value > 0)).toBe(false);
  });
});

describe("남은 양과 쉬기", () => {
  it("외곽선 획도 예산을 사용하고 한도를 넘으면 부분 그림을 남기지 않는다", async () => {
    const budget = { stampedPixels: 25 };
    const sheet = sheetOf({}, { budget });
    const outlined = strokeStyle({ StyleFlag: 0x4000 });
    const wide = strokeOf([{ x: 5, y: 10.5 }, { x: 25, y: 10.5 }], { brushSize: 2 });
    expect(await sheet.stamp(wide, outlined)).toBe("over-budget");
    expect(sheet.data.every((value) => value === 0)).toBe(true);
    expect(budget.stampedPixels).toBeLessThan(25);
    budget.stampedPixels = 1000;
    expect(await sheet.stamp(dot(20.5, 25.5, { brushSize: 2 }), outlined)).toBe("stamped");
    expect(at(sheet, 10, 10)[3]).toBe(0);
    expect(at(sheet, 20, 25)[3]).toBe(255);
    expect(budget.stampedPixels).toBeLessThan(1000);
  });

  it("찍을 수 없는 획은 아무것도 얹지 않는다", async () => {
    const sheet = sheetOf();
    expect(await sheet.stamp(dot(10, 10), strokeStyle({ SprayFlag: 1 }))).toBe("unsupported");
    expect(sheet.data.every((value) => value === 0)).toBe(true);
  });

  it("찍을 화소가 남은 양보다 많으면 시작하지 않고, 찍은 만큼 뺀다", async () => {
    const budget = { stampedPixels: 400 };
    const sheet = sheetOf({}, { budget });
    expect(await sheet.stamp(dot(16, 16, { brushSize: 8 }), strokeStyle())).toBe("over-budget");
    expect([budget.stampedPixels, sheet.data.every((value) => value === 0)]).toEqual([400, true]);
    // 한 변이 2 × (4 × 1.415 + 1)인 네모로 센다.
    expect(await sheet.stamp(dot(16, 16, { brushSize: 4 }), strokeStyle())).toBe("stamped");
    expect(budget.stampedPixels).toBeCloseTo(400 - (2 * (4 * 1.415 + 1)) ** 2, 6);
    // 두꺼운 끝은 두께만큼 더 넓게 센다: 2 × (4 × 2 × 1.415 + 1)이 칸 32보다 작다.
    const thick = { stampedPixels: 1_000 };
    await sheetOf({}, { budget: thick }).stamp(dot(16, 16, { brushSize: 4 }), strokeStyle({}, { ThicknessBase: 2 }, { ThicknessEffector: ON }));
    expect(thick.stampedPixels).toBeCloseTo(1_000 - (2 * (4 * 2 * 1.415 + 1)) ** 2, 6);
    // 칸 밖에 찍는 것은 세지 않는다.
    expect(await sheet.stamp(dot(500, 500, { brushSize: 400 }), strokeStyle())).toBe("over-budget");
    expect(await sheet.stamp(dot(500, 500, { brushSize: 40 }), strokeStyle())).toBe("stamped");
  });

  it("많이 찍으면 이따금 쉬고, 쉬다가 던진 오류를 넘긴다", async () => {
    const pace = vi.fn(() => Promise.resolve());
    const wide = strokeOf([{ x: 0, y: 0 }, { x: 40, y: 0, stampOffset: 1 }], { brushSize: 300 });
    const area = { width: 600, height: 600 };
    await sheetOf(area, { pace }).stamp(dot(300, 300, { brushSize: 300 }), strokeStyle());
    expect(pace).not.toHaveBeenCalled();
    await sheetOf(area, { pace }).stamp(wide, strokeStyle());
    expect(pace.mock.calls.length).toBeGreaterThan(0);
    const stopped = new Error("취소");
    await expect(sheetOf(area, { pace: () => Promise.reject(stopped) }).stamp(wide, strokeStyle())).rejects.toBe(stopped);
  });
});

describe("칠해 둔 그림을 얹기", () => {
  const picture = { x: 4, y: 6, pixel: 1, width: 2, height: 2, data: Uint8Array.from([200, 20, 10, 255, 200, 20, 10, 128, 0, 0, 0, 0, 200, 20, 10, 255]) };

  it("그림의 불투명도에 획의 불투명도를 곱해 얹고, 지우개면 그만큼 지운다", () => {
    const sheet = sheetOf();
    sheet.lay(picture, 0.5, false);
    expect([at(sheet, 4, 6), at(sheet, 5, 6), at(sheet, 4, 7)]).toEqual([[200, 20, 10, alphaOf(levelOf(0.5))], [200, 20, 10, alphaOf(Math.round((128 * levelOf(0.5)) / 255))], [0, 0, 0, 0]]);
    const erased = sheetOf();
    erased.lay(picture, 1, false);
    erased.lay(picture, 0.5, true);
    expect(at(erased, 4, 6)).toEqual([200, 20, 10, (levelOf(0.5) * 255 + 0x4000) >> 15]);
  });

  it("불투명도를 0~32768로 세어 남는 몫을 버린다", () => {
    const alphaWith = (amount: number): number => {
      const sheet = sheetOf();
      sheet.lay(picture, amount / FULL, false);
      return at(sheet, 4, 6)[3]!;
    };
    expect([0, 1, 128, 129, 32_640, 32_641, FULL].map(alphaWith)).toEqual([0, 0, 0, 1, 254, 255, 255]);
  });

  it("화소가 큰 그림은 화소를 되풀이해 늘린다", () => {
    const random = seededRandom(14);
    for (let round = 0; round < 30; round += 1) {
      const [x, y, pixel, width, height] = [random() * 20 - 4, random() * 20 - 4, 1 + random() * 3, 1 + Math.floor(random() * 6), 1 + Math.floor(random() * 6)];
      const data = Uint8Array.from({ length: width * height * 4 }, (_value, index) => (index % 4 === 3 ? 255 : 1 + Math.floor(random() * 255)));
      const sheet = sheetOf({ x: 2, y: 3, width: 20, height: 18 });
      sheet.lay({ x, y, pixel, width, height, data }, 1, false);
      for (let row = 3; row < 21; row += 1) {
        for (let column = 2; column < 22; column += 1) {
          // 화소에 조금이라도 걸치면 칠하고, 색은 화소의 가운데가 놓이는 칸에서 읽는다.
          const isTouched = column + 1 > x && column < x + width * pixel && row + 1 > y && row < y + height * pixel;
          const [u, v] = [Math.floor((column + 0.5 - x) / pixel), Math.floor((row + 0.5 - y) / pixel)].map((cell, axis) => Math.min((axis === 0 ? width : height) - 1, Math.max(0, cell))) as [number, number];
          expect(at(sheet, column, row)).toEqual(isTouched ? [...data.subarray((v * width + u) * 4, (v * width + u) * 4 + 4)] : [0, 0, 0, 0]);
        }
      }
    }
  });

  it("칸을 벗어난 곳은 버린다", () => {
    const sheet = sheetOf({ x: 5, y: 0, width: 4, height: 7 });
    sheet.lay(picture, 1, false);
    expect(sheet.data.filter((value, index) => index % 4 === 3 && value > 0).length).toBe(1);
    expect(at(sheet, 5, 6)[3]).toBe(alphaOf(Math.round((128 * FULL) / 255)));
  });
});

describe("무작위 획", () => {
  it("화소마다 식을 따로 셈한 값과 같다", async () => {
    const random = seededRandom(77);
    for (let round = 0; round < 30; round += 1) {
      const flow = 0.05 + random() * 0.95;
      const opacity = 0.05 + random() * 0.95;
      const buildsUp = round % 3 !== 0;
      const [startX, startY, endX, endY, size] = [6 + random() * 20, 6 + random() * 20, 6 + random() * 20, 6 + random() * 20, 1.2 + random() * 5];
      const length = Math.hypot(endX - startX, endY - startY);
      const sheet = sheetOf();
      const style = flowing(flow, { StyleFlag: buildsUp ? 0 : 0x1000, AntiAlias: 1 });
      await sheet.stamp(strokeOf([{ x: startX, y: startY }, { x: endX, y: endY, stampOffset: 0.5 }], { brushSize: size, opacity, mainColor: RED }), style);
      const edge = Math.min(size, 1.5);
      for (let cell = 0; cell < 32 * 32; cell += 5) {
        const [x, y] = [cell % 32, Math.floor(cell / 32)];
        let pile = 0;
        for (let passed = 0; passed < length; passed += 1) {
          const share = (size - Math.hypot(x + 0.5 - startX - ((endX - startX) * passed) / length, y + 0.5 - startY - ((endY - startY) * passed) / length)) / edge;
          const cover = share >= 1 ? FULL : share > 0 ? Math.trunc(share * FULL) : 0;
          const amount = (cover * levelOf(flow)) >> 15;
          pile = buildsUp ? piled(pile, amount, FULL) : Math.max(pile, amount);
        }
        const laid = Math.floor((pile * levelOf(opacity)) / FULL);
        expect(Math.abs(at(sheet, x, y)[3]! - (laid === 0 ? 0 : alphaOf(laid)))).toBeLessThanOrEqual(1);
      }
    }
  });
});
