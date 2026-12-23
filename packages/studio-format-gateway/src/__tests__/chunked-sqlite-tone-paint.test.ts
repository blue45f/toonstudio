/** 레이어 효과 '톤'을 그림에 거는 규칙. 문턱을 정해 둔 망점으로 화소마다 확인한다. */
import { describe, expect, it } from "vitest";

import { createClipToneNoise } from "../chunked-sqlite-tone-noise";
import { clipLayerTone, clipToneShare, paintClipTone, type ClipTone, type ClipToneSource } from "../chunked-sqlite-tone-paint";
import { createClipToneLattice, type ClipToneScreen, type ClipToneValues } from "../chunked-sqlite-tone-screen";

import type { ClipLayer } from "../chunked-sqlite-document-types";

const pace = async (): Promise<void> => {};

/** 한 줄에 `values`를 되풀이하는 무늬. 한 줄 내려갈 때마다 오른쪽으로 한 칸 밀린다. */
const tileOf = (values: readonly number[]): ClipToneValues => ({
  readRow: (x, y, row) => row.forEach((_value, at) => { row[at] = values[(((x + at - y) % values.length) + values.length) % values.length]!; }),
});
const THRESHOLDS = [0, 1000, 2047, 4095] as const;
/** 문턱이 0, 1000, 2047, 4095인 화소를 되풀이하는 망점. 농도가 같은 점은 농도(%)를 25로 나눈 만큼 찍는다. */
const screen: ClipToneScreen = { isSubstituted: false, thresholds: () => tileOf(THRESHOLDS), dots: (percent) => tileOf(THRESHOLDS.map((_value, at) => (at < percent / 25 ? 1 : 0))) };
const toneOf = (partial: Partial<ClipTone> = {}): ClipTone => ({ screen, density: "color", origin: { x: 0, y: 0 }, posterize: null, opacity: 1, ...partial });

type Pixel = readonly [r: number, g: number, b: number, a: number];
const gray = (value: number, alpha = 255): Pixel => [value, value, value, alpha];
/** 화소 넷을 같은 색으로 채운 그림에 톤을 걸고, 문턱이 낮은 것부터 검정 "#", 흰색 "o", 투명 "."으로 적는다. */
const paint = async (pixel: Pixel, partial: Partial<ClipTone> = {}, source: Partial<ClipToneSource> = {}): Promise<string> => {
  const painted = await paintClipTone(toneOf(partial), { extent: { x: 0, y: 0, width: 4, height: 1 }, data: Uint8Array.from([pixel, pixel, pixel, pixel].flat()), ...source }, pace);
  return Array.from({ length: painted.length / 4 }, (_value, at) => {
    const [r, g, b, a] = painted.subarray(at * 4, at * 4 + 4);
    expect([r, g, b].every((value) => value === r)).toBe(true);
    if (a === 0) return r === 0 ? "." : "?";
    return a !== 255 ? "?" : r === 0 ? "#" : r === 255 ? "o" : "?";
  }).join("");
};

describe("그림의 색에서 농도를 가져오는 톤", () => {
  it("불투명한 곳에는 진한 만큼 검은 점을 찍고 나머지를 흰색으로 채운다", async () => {
    expect(await paint(gray(255))).toBe("oooo");
    // 밝기 128의 농도는 4096 − ⌊128 × 4096 ÷ 255⌋ = 2040, 127의 농도는 2057이다.
    expect(await paint(gray(128))).toBe("##oo");
    expect(await paint(gray(127))).toBe("###o");
    expect(await paint(gray(254))).toBe("#ooo");
    // 문턱이 가장 높은 화소는 완전한 검정에서만 찍힌다.
    expect(await paint(gray(1))).toBe("###o");
    expect(await paint(gray(0))).toBe("####");
  });

  it("옅은 곳은 불투명한 만큼만 칠한다. 검은 점은 불투명도를 곱한 농도만큼이다", async () => {
    expect(await paint(gray(0, 128))).toBe("###.");
    expect(await paint(gray(128, 128))).toBe("##o.");
    expect(await paint(gray(255, 128))).toBe("ooo.");
    expect(await paint(gray(0, 62))).toBe("#...");
    expect(await paint(gray(255, 254))).toBe("ooo.");
    expect(await paint(gray(0, 0))).toBe("....");
  });

  it("농도가 문턱과 같으면 찍지 않는다. 불투명도를 곱한 농도는 소수를 버린다", async () => {
    // 불투명도 128의 농도는 4096 × 128 ÷ 255 = 2056.03이다.
    const near: ClipToneScreen = { ...screen, thresholds: () => tileOf([2039, 2040, 2055, 2056]) };
    expect(await paint(gray(0, 128), { screen: near })).toBe("###.");
    expect(await paint(gray(255, 128), { screen: near })).toBe("ooo.");
    expect(await paint(gray(128), { screen: near })).toBe("#ooo");
  });

  it("농도의 무게는 빨강 28, 초록 77, 파랑 151(÷256)이다", async () => {
    // 빨강을 다 빼면 28/256만큼, 파랑을 다 빼면 151/256만큼 진하다.
    const thresholds = [0, (28 * 4096) / 256 - 1, (77 * 4096) / 256 - 1, (151 * 4096) / 256 - 1];
    const weighed: ClipToneScreen = { ...screen, thresholds: () => tileOf(thresholds) };
    expect(await paint([0, 255, 255, 255], { screen: weighed })).toBe("##oo");
    expect(await paint([255, 0, 255, 255], { screen: weighed })).toBe("###o");
    expect(await paint([255, 255, 0, 255], { screen: weighed })).toBe("####");
    const above: ClipToneScreen = { ...screen, thresholds: () => tileOf(thresholds.map((value) => value + 1)) };
    expect([await paint([0, 255, 255, 255], { screen: above }), await paint([255, 0, 255, 255], { screen: above }), await paint([255, 255, 0, 255], { screen: above })]).toEqual(["#ooo", "##oo", "###o"]);
  });
});

describe("그림의 밝기에서 농도를 가져오는 톤", () => {
  it("검은 점만 찍고 사이는 비운다", async () => {
    expect(await paint(gray(128), { density: "brightness" })).toBe("##..");
    expect(await paint(gray(127), { density: "brightness" })).toBe("###.");
    expect(await paint(gray(0), { density: "brightness" })).toBe("####");
    expect(await paint(gray(255), { density: "brightness" })).toBe("....");
    expect(await paint(gray(0, 128), { density: "brightness" })).toBe("###.");
    expect(await paint(gray(128, 128), { density: "brightness" })).toBe("##..");
  });
});

describe("여러 줄인 그림", () => {
  it("줄마다 제 화소에만 칠한다. 한 줄의 끝이 다음 줄로 넘어가지 않는다", async () => {
    const painted = await paintClipTone(toneOf({ density: "brightness" }), { extent: { x: 0, y: 0, width: 4, height: 3 }, data: Uint8Array.from({ length: 48 }, (_value, at) => (at % 4 === 3 ? 255 : 127)) }, pace);
    const rows = [0, 1, 2].map((y) => [0, 1, 2, 3].map((x) => (painted[(y * 4 + x) * 4 + 3] === 255 ? "#" : ".")).join(""));
    expect(rows).toEqual(["###.", ".###", "#.##"]);
  });
});

describe("농도를 정해 둔 톤", () => {
  it("그림이 있는 곳이면 색과 옅기를 보지 않고 같은 점을 찍는다", async () => {
    const density = { percent: 50 };
    expect(await paint(gray(255), { density })).toBe("##..");
    expect(await paint(gray(0, 1), { density })).toBe("##..");
    expect(await paint(gray(0, 0), { density })).toBe("....");
  });

  it("톤보다 먼저 거는 마스크가 있으면 마스크만큼 옅은 검정으로 보고 찍는다", async () => {
    const [density, mask] = [{ percent: 50 }, (value: number) => new Uint8Array(4).fill(value)];
    // 50% = 127, 문턱 2047은 127 × 4096 ÷ 255 = 2039를 넘는다.
    expect(await paint(gray(255), { density }, { mask: mask(255) })).toBe("##..");
    expect(await paint(gray(255), { density }, { mask: mask(100) })).toBe("#...");
    expect(await paint(gray(255), { density }, { mask: mask(0) })).toBe("....");
    expect(await paint(gray(255, 0), { density }, { mask: mask(255) })).toBe("....");
    expect(await paint(gray(255), { density: { percent: 100 } }, { mask: mask(255) })).toBe("####");
  });
});

describe("톤에 넣는 것", () => {
  it("먼저 거는 마스크는 불투명도에 곱한다", async () => {
    const mask = Uint8Array.of(255, 128, 128, 0);
    expect(await paint(gray(0), {}, { mask })).toBe("###.");
    // 알파 62의 농도는 995, 63은 1011이다.
    expect(await paint(gray(0), {}, { mask: Uint8Array.of(0, 62, 128, 255) })).toBe("..##");
    expect(await paint(gray(0), {}, { mask: Uint8Array.of(0, 63, 128, 255) })).toBe(".###");
    expect(await paint(gray(255), { density: "brightness" }, { mask })).toBe("....");
  });

  it("레이어의 불투명도를 농도에 곱한다", async () => {
    expect(await paint(gray(0), { opacity: 0.5 })).toBe("##..");
    expect(await paint(gray(255), { opacity: 0.5 })).toBe("oo..");
    expect(await paint(gray(0), { opacity: 0.502 })).toBe("###.");
    expect(await paint(gray(255), { density: { percent: 50 }, opacity: 0.5 })).toBe("#...");
    expect(await paint(gray(0), { opacity: 0 })).toBe("....");
  });

  it("포스터화는 불투명도와 밝기를 따로 표로 바꾼다. 밝기만 쓰는 톤은 둘을 곱한 것을 바꾼다", async () => {
    // 어두운 정도가 100을 넘으면 128로, 아니면 0으로 바꾼다.
    const posterize = Uint8Array.from({ length: 256 }, (_value, dark) => (dark === 255 ? 255 : dark > 100 ? 128 : 0));
    expect(await paint(gray(155), { posterize })).toBe("oooo");
    expect(await paint(gray(154), { posterize })).toBe("###o");
    expect(await paint(gray(0), { posterize })).toBe("####");
    expect(await paint(gray(0, 101), { posterize })).toBe("###.");
    expect(await paint(gray(0, 100), { posterize })).toBe("....");
    expect(await paint(gray(154), { posterize, density: "brightness" })).toBe("###.");
    expect(await paint(gray(154, 254), { posterize, density: "brightness" })).toBe("....");
    expect(await paint(gray(0, 101), { posterize, density: "brightness" })).toBe("###.");
    expect(await paint(gray(255), { posterize, density: { percent: 40 } }, { mask: new Uint8Array(4).fill(255) })).toBe("###.");
    expect(await paint(gray(0), { posterize, density: { percent: 39 } }, { mask: new Uint8Array(4).fill(255) })).toBe("....");
    // 밝기의 무게는 빨강 0.299, 초록 0.587, 파랑 0.114다. 어두운 정도가 101이면 바뀐다.
    const edge = (dark: number): Uint8Array => Uint8Array.from({ length: 256 }, (_value, at) => (at >= dark ? 255 : 0));
    expect([await paint([0, 255, 255, 255], { posterize: edge(77) }), await paint([0, 255, 255, 255], { posterize: edge(78) })]).toEqual(["####", "oooo"]);
    expect([await paint([255, 0, 255, 255], { posterize: edge(150) }), await paint([255, 0, 255, 255], { posterize: edge(151) })]).toEqual(["####", "oooo"]);
    expect([await paint([255, 255, 0, 255], { posterize: edge(30) }), await paint([255, 255, 0, 255], { posterize: edge(31) })]).toEqual(["####", "oooo"]);
  });
});

describe("망점이 놓이는 자리", () => {
  it("격자는 캔버스의 정해진 자리에서 시작한다. 그림의 칸이 달라져도 망점은 그대로다", async () => {
    const wide = await paintClipTone(toneOf(), { extent: { x: -3, y: -2, width: 11, height: 6 }, data: new Uint8Array(11 * 6 * 4).fill(128).map((value, at) => (at % 4 === 3 ? 255 : value)), }, pace);
    const part = await paintClipTone(toneOf(), { extent: { x: 2, y: 1, width: 5, height: 2 }, data: new Uint8Array(5 * 2 * 4).fill(128).map((value, at) => (at % 4 === 3 ? 255 : value)) }, pace);
    for (let y = 0; y < 2; y += 1) for (let x = 0; x < 5; x += 1) expect(part[(y * 5 + x) * 4]).toBe(wide[((y + 3) * 11 + x + 5) * 4]);
    expect(await paint(gray(127), { origin: { x: 1, y: 0 } })).toBe("o###");
    expect(await paint(gray(127), { origin: { x: -1, y: 0 } })).toBe("##o#");
    expect(await paint(gray(127), { origin: { x: 0, y: 1 } })).toBe("##o#");
    expect(await paint(gray(127), {}, { extent: { x: 5, y: 0, width: 4, height: 1 } })).toBe("##o#");
  });

  it("긴 그림에서는 쉬어 가며 칠한다", async () => {
    let rests = 0;
    await paintClipTone(toneOf(), { extent: { x: 0, y: 0, width: 1, height: 129 }, data: new Uint8Array(129 * 4) }, async () => { rests += 1; });
    expect(rests).toBe(3);
  });
});

describe("clipLayerTone", () => {
  type Tone = NonNullable<NonNullable<ClipLayer["effects"]>["tone"]>;
  const SETTINGS: Tone = { enabled: true, resolution: 600, dotShape: 1, densitySource: 0, fixedDensity: 30, frequency: 60, angle: 45, noise: { size: 40, stretch: 25 }, offset: { x: 0, y: 0 }, calculation: 200, reflectLayerOpacity: null, posterize: null };
  const layerOf = (tone: Partial<Tone> | null, partial: Partial<Pick<ClipLayer, "opacity" | "placement">> = {}): Parameters<typeof clipLayerTone>[0] => ({
    effects: { version: 2, enabled: ["tone"], edge: null, tone: tone === null ? null : { ...SETTINGS, ...tone }, textureMap: null, waterEdge: null, line: null },
    opacity: 0.5,
    placement: { layerOffsetX: 10, layerOffsetY: 20, renderOffsetX: 3, renderOffsetY: 4, maskOffsetX: 900, maskOffsetY: 900, maskRenderOffsetX: 900, maskRenderOffsetY: 900, drawToRenderOffscreenType: null },
    ...partial,
  });

  /** 망점의 문턱 한 줄. */
  const rowOf = (made: ClipToneScreen | null | undefined): Int16Array => {
    const row = new Int16Array(300);
    made!.thresholds().readRow(-7, 11, row);
    return row;
  };

  it("켜진 톤만 걸고, 망점은 설정대로 만든다", () => {
    expect(clipLayerTone({ ...layerOf(null), effects: null })).toBeNull();
    expect([layerOf(null), layerOf({ enabled: false }), layerOf({ resolution: Number.NaN })].map(clipLayerTone)).toEqual([null, null, null]);
    const lines = clipLayerTone(layerOf({ angle: 30, dotShape: 4, calculation: 100 }));
    expect(rowOf(lines?.screen)).toEqual(rowOf(createClipToneLattice({ resolution: 600, frequency: 60, angle: 30, dotShape: 4, calculation: 100 })));
  });

  it("모양이 노이즈면 해상도와 선 수를 보지 않고 노이즈 망점을 만든다", () => {
    const noise = { dotShape: 7, angle: 30, calculation: 200, offset: { x: 5, y: -6 } };
    const wanted = rowOf(createClipToneNoise({ noise: { size: 40, stretch: 25 }, angle: 30, calculation: 200, offset: { x: 5, y: -6 } }));
    expect(rowOf(clipLayerTone(layerOf(noise))?.screen)).toEqual(wanted);
    expect(rowOf(clipLayerTone(layerOf({ ...noise, resolution: Number.NaN, frequency: 5 }))?.screen)).toEqual(wanted);
  });

  it("농도는 그림의 색, 그림의 밝기, 정해 둔 값 가운데 하나에서 가져온다", () => {
    expect([0, 1, 2, 9].map((densitySource) => clipLayerTone(layerOf({ densitySource }))?.density)).toEqual(["color", "brightness", { percent: 30 }, "color"]);
    expect(clipLayerTone(layerOf({ densitySource: 2, fixedDensity: 250 }))?.density).toEqual({ percent: 100 });
  });

  it("격자는 레이어의 그림 칸에서 시작하고, 설정한 만큼 옮긴다", () => {
    expect(clipLayerTone(layerOf({}))?.origin).toEqual({ x: 13, y: 24 });
    expect(clipLayerTone(layerOf({ offset: { x: -5, y: 7 } }))?.origin).toEqual({ x: 8, y: 31 });
  });

  it("레이어의 불투명도는 설정이 켜져 있을 때만 톤에 넣는다", () => {
    expect([true, false, null].map((reflectLayerOpacity) => clipLayerTone(layerOf({ reflectLayerOpacity }))?.opacity)).toEqual([0.5, 1, 1]);
  });

  it("포스터화의 표: 문턱보다 어두우면 그 농도이고, 여럿이 맞으면 가장 진한 것이다", () => {
    const tableOf = (levels: readonly { readonly threshold: number; readonly density: number }[], enabled = true) => clipLayerTone(layerOf({ posterize: { enabled, levels } }))!.posterize;
    expect(tableOf([{ threshold: 60, density: 50 }], false)).toBeNull();
    const table = tableOf([{ threshold: 60, density: 50 }, { threshold: 120, density: 30 }])!;
    // 밝기 119까지 30%(76), 59까지 50%(127). 자리는 255에서 밝기를 뺀 것이다.
    expect([255, 254, 255 - 59, 255 - 60, 255 - 119, 255 - 120, 1, 0].map((dark) => table[dark])).toEqual([255, 127, 127, 76, 76, 0, 0, 0]);
    expect(tableOf([{ threshold: 60, density: 20 }, { threshold: 120, density: 30 }])![254]).toBe(76);
    const extreme = tableOf([{ threshold: 400, density: 180 }, { threshold: 10, density: -4 }])!;
    expect([extreme[0], extreme[1], extreme[254]]).toEqual([0, 255, 255]);
    expect([...tableOf([])!].filter((value) => value > 0)).toEqual([255]);
  });

  it("점이 그림의 모양을 채우는 비율은 정해 둔 농도와 톤에 넣은 불투명도를 곱한 것이다", () => {
    expect(clipToneShare(toneOf({ density: { percent: 40 }, opacity: 0.5 }))).toBeCloseTo(0.2, 12);
    expect(clipToneShare(toneOf({ density: "color", opacity: 0.5 }))).toBe(0.5);
    expect(clipToneShare(toneOf({ density: "brightness" }))).toBe(1);
  });
});
