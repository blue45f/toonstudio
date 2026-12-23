import { describe, expect, it } from "vitest";

import { CLIP_BRUSH_TEXTURE_FLAG as FLAG, CLIP_BRUSH_TEXTURE_MODE as MODE, clipBrushGrain, type ClipBrushTexture } from "../chunked-sqlite-brush-texture";
import { CLIP_BRUSH_INTEGER_DEFAULTS, CLIP_BRUSH_VALUE_DEFAULTS, type ClipBrushIntegerColumn, type ClipBrushStyle, type ClipBrushValueColumn } from "../chunked-sqlite-document";

type TextureStyle = Pick<ClipBrushStyle, "integers" | "values">;

/** 질감 7을 거는 설정. 뒤집지 않으므로 질감의 값은 그림의 불투명도 ÷ 255다. */
const styleOf = (integers: Partial<Record<ClipBrushIntegerColumn, number>> = {}, values: Partial<Record<ClipBrushValueColumn, number>> = {}): TextureStyle => ({
  integers: { ...CLIP_BRUSH_INTEGER_DEFAULTS, TexturePattern: 7, TextureFlag: FLAG.enabled | FLAG.reversed, ...integers },
  values: { ...CLIP_BRUSH_VALUE_DEFAULTS, ...values },
});

const texture = (width: number, alpha: readonly number[]): ClipBrushTexture => ({ id: 7, width, height: alpha.length / width, alpha: Uint8Array.from(alpha) });
const texturesOf = (image: ClipBrushTexture): ReadonlyMap<number, ClipBrushTexture> => new Map([[7, image]]);
/** 어디나 불투명도가 같은 그림. 줄이거나 늘려도 값이 같다. */
const flat = (alpha: number): ClipBrushTexture => texture(8, new Array<number>(64).fill(alpha));

/** 획에 한 번 거는 질감이 덮임 `cover`를 바꾼 값. */
function laid(style: TextureStyle, image: ClipBrushTexture, cover: number, opacity = 1): number {
  const grain = clipBrushGrain(style, texturesOf(image), opacity);
  if (grain?.per !== "stroke") throw new Error("획에 한 번 거는 질감이 아니다");
  return grain.press(cover);
}

/** 찍을 때마다 거는 질감의 식들. */
function pressed(style: TextureStyle, image: ClipBrushTexture, density: number, limit = 1): readonly ((cover: number) => number)[] {
  const grain = clipBrushGrain(style, texturesOf(image));
  if (grain?.per !== "stamp") throw new Error("찍을 때마다 거는 질감이 아니다");
  return grain.presses(density, limit);
}

describe("질감을 거는 설정", () => {
  it("설정이 없거나, 질감을 켜지 않았거나, 그림을 찾지 못하면 걸지 않는다", () => {
    const textures = texturesOf(flat(100));
    expect(clipBrushGrain(null, textures)).toBeNull();
    expect(clipBrushGrain(undefined, textures)).toBeNull();
    expect(clipBrushGrain(styleOf({ TextureFlag: FLAG.perStamp | FLAG.reversed }), textures)).toBeNull();
    expect(clipBrushGrain(styleOf({ TexturePattern: 8 }), textures)).toBeNull();
    expect(clipBrushGrain(styleOf(), null)).toBeNull();
    expect(clipBrushGrain(styleOf(), undefined)).toBeNull();
    expect(clipBrushGrain(styleOf(), texturesOf(texture(1, [])))).toBeNull();
  });

  it("TextureFlag 0x10이 있으면 찍을 때마다, 없으면 다 쌓은 획에 건다", () => {
    expect(clipBrushGrain(styleOf(), texturesOf(flat(100)))?.per).toBe("stroke");
    expect(clipBrushGrain(styleOf({ TextureFlag: FLAG.enabled | FLAG.perStamp }), texturesOf(flat(100)))?.per).toBe("stamp");
  });
});

describe("질감의 값 하나가 덮임을 바꾸는 식", () => {
  /** 질감의 값 0.4(불투명도 102). */
  const image = flat(102);

  it.each([
    { name: "일반", mode: MODE.normal, density: 1, pairs: [[0.5, 0.55], [0.75, 0.825], [1, 1]] },
    { name: "농도를 반으로 낮춘 일반", mode: MODE.normal, density: 0.5, pairs: [[0.5, 0.65]] },
    { name: "곱하기", mode: MODE.multiply, density: 1, pairs: [[0.5, 0.3], [1, 0.6]] },
    { name: "빼기", mode: MODE.subtract, density: 1, pairs: [[0.5, 0.1], [0.25, 0], [1, 0.6]] },
    { name: "어둡게", mode: MODE.darken, density: 1, pairs: [[0.5, 0.5], [1, 0.6]] },
    { name: "가장자리", mode: MODE.edge, density: 1, pairs: [[0.5, 0.6], [0.125, 0], [1, 1]] },
    { name: "오버레이", mode: MODE.overlay, density: 1, pairs: [[0.25, 0.3], [0.75, 0.8], [1, 1]] },
    { name: "색상 닷지", mode: MODE.colorDodge, density: 1, pairs: [[0.25, 0.625], [0.5, 1]] },
    { name: "색상 번", mode: MODE.colorBurn, density: 1, pairs: [[0.25, 0], [0.625, 0.375], [1, 1]] },
    { name: "하드 믹스", mode: MODE.hardMix, density: 1, pairs: [[0.5, 0.6], [0.125, 0], [1, 1]] },
    { name: "높이(농도는 열 배)", mode: MODE.height, density: 0.25, pairs: [[0.5, 0.65], [0.125, 0], [1, 1]] },
    { name: "모르는 값은 그대로", mode: 10, density: 1, pairs: [[0.5, 0.5], [1, 1]] },
  ])("$name", ({ mode, density, pairs }) => {
    const style = styleOf({ TextureComposite: mode }, { TextureDensityBase: density });
    for (const [cover, expected] of pairs) expect(laid(style, image, cover!)).toBeCloseTo(expected!, 9);
    expect(laid(style, image, 0)).toBe(0);
  });

  it("질감의 값이 0이거나 1이어도 나눗셈이 깨지지 않는다", () => {
    const by = (mode: number, alpha: number): readonly number[] => [0, 0.5, 1].map((cover) => laid(styleOf({ TextureComposite: mode }), flat(alpha), cover));
    expect(by(MODE.colorDodge, 0)).toEqual([0, 1, 1]);
    expect(by(MODE.colorDodge, 255)).toEqual([0, 0.5, 1]);
    expect(by(MODE.colorBurn, 0)).toEqual([0, 0.5, 1]);
    expect(by(MODE.colorBurn, 255)).toEqual([0, 0, 1]);
  });

  it("농도 반전(0x100)이 없으면 그림의 불투명도를 뒤집는다", () => {
    expect(laid(styleOf({ TextureFlag: FLAG.enabled, TextureComposite: MODE.multiply }), image, 1)).toBeCloseTo(0.4, 9);
  });

  it("농도는 1/1024 단위로 버린다", () => {
    const by = (density: number): number => 1 - laid(styleOf({ TextureComposite: MODE.multiply }, { TextureDensityBase: density }), flat(255), 1);
    expect(by(0.6)).toBeCloseTo(614 / 1024, 12);
    expect(by(0.0009)).toBe(0);
  });

  it("다 쌓은 덮임에는 획의 불투명도를 곱해 걸고 되나눈다", () => {
    const subtract = styleOf({ TextureComposite: MODE.subtract }, { TextureDensityBase: 0.5 });
    // 51/255 = 0.2 단계의 불투명도에서 0.75 × 0.2 − 0.4 × 0.5 < 0, 153/255 = 0.6에서 (0.45 − 0.2) ÷ 0.6.
    expect(laid(subtract, image, 0.75, 0.2)).toBe(0);
    expect(laid(subtract, image, 0.75, 0.6)).toBeCloseTo(0.25 / 0.6, 9);
    expect(laid(subtract, image, 0.75)).toBeCloseTo(0.55, 9);
    // 단계보다 작은 불투명도는 가장 작은 단계로 본다.
    expect(laid(styleOf({ TextureComposite: MODE.multiply }), image, 1, 0)).toBeCloseTo(0.6, 9);
  });
});

describe("농도 강조(0x200)", () => {
  /** 값 0.2와 0.6이 반씩인 그림. 평균은 0.4다. */
  const halves = texture(8, Array.from({ length: 64 }, (_, index) => (index % 8 < 4 ? 51 : 153)));
  const stressed = (mode: number, density: number): TextureStyle => styleOf({ TextureFlag: FLAG.enabled | FLAG.reversed | FLAG.stressed, TextureComposite: mode }, { TextureDensityBase: density });

  it("농도를 열 배로 해 값을 평균에서 벌린다", () => {
    // 농도 0.125 × 10: 값은 0.4 ± 0.25다. 일반은 덮임 × (1.4 − 값).
    expect(laid(stressed(MODE.normal, 0.125), halves, 0.5)).toBeCloseTo((0.5 * (1.4 - 0.15) + 0.5 * (1.4 - 0.65)) / 2, 9);
    // 농도 0.5 × 10이면 값은 0과 1에서 잘린다.
    expect(laid(stressed(MODE.multiply, 0.5), halves, 0.5)).toBeCloseTo(0.25, 9);
  });

  it("빼기·어둡게·가장자리는 덜어 내는 양이 불투명도의 한도를 따른다", () => {
    const opacity = 0.6;
    const at = (mode: number, cover: number): number => laid(stressed(mode, 0.125), halves, cover / opacity, opacity) * opacity;
    expect(at(MODE.subtract, 0.6)).toBeCloseTo((0.6 - 0.6 * 0.15 + (0.6 - 0.6 * 0.65)) / 2, 9);
    expect(at(MODE.darken, 0.6)).toBeCloseTo((0.6 * 0.85 + 0.6 * 0.35) / 2, 9);
    expect(at(MODE.edge, 0.6)).toBeCloseTo((0.1 * 1.25 + 0.5 - 0.6 * 0.15 + (0.1 * 1.25 + 0.5 - 0.6 * 0.65)) / 2, 9);
  });

  it("평균은 가장 작은 단계에서 버림으로 구하고, 뒤집는 질감이면 함께 뒤집는다", () => {
    // 25% 단계의 네 화소는 0, 0, 0, 255이고 평균 63.75는 63이 된다.
    const corner = texture(8, Array.from({ length: 64 }, (_, index) => (index % 8 >= 4 && index >= 32 ? 255 : 0)));
    const mean = 63 / 255;
    const by = (flag: number, values: readonly number[], middle: number): number =>
      values.reduce((sum, value) => sum + 0.5 * (1 - ((value - middle) * 0.625 + middle)), 0) / 4 - laid(styleOf({ TextureFlag: flag, TextureComposite: MODE.multiply }, { TextureDensityBase: 0.0625 }), corner, 0.5);
    expect(by(FLAG.enabled | FLAG.reversed | FLAG.stressed, [0, 0, 0, 1], mean)).toBeCloseTo(0, 9);
    expect(by(FLAG.enabled | FLAG.stressed, [1, 1, 1, 0], 1 - mean)).toBeCloseTo(0, 9);
  });

  it("높이로 거는 질감은 강조하지 않는다", () => {
    expect(laid(stressed(MODE.height, 0.25), halves, 0.5)).toBeCloseTo(laid(styleOf({ TextureComposite: MODE.height }, { TextureDensityBase: 0.25 }), halves, 0.5), 12);
  });
});

describe("밝기와 대비", () => {
  /** 곱하기로 건 결과에서 되돌린 질감의 값. */
  const valueOf = (alpha: number, values: Partial<Record<ClipBrushValueColumn, number>>, flag: number = FLAG.enabled | FLAG.reversed): number =>
    1 - laid(styleOf({ TextureFlag: flag, TextureComposite: MODE.multiply }, values), flat(alpha), 1);

  it.each([
    { name: "밝기는 절반만큼 값을 낮춘다", alpha: 102, values: { TextureBrightness: 0.2 }, expected: 0.3 },
    { name: "대비가 양수면 가운데 구간을 늘린다", alpha: 102, values: { TextureContrast: 0.5 }, expected: 0.3 },
    { name: "늘린 구간 아래는 0이다", alpha: 51, values: { TextureContrast: 0.5 }, expected: 0 },
    { name: "늘린 구간 위는 1이다", alpha: 204, values: { TextureContrast: 0.5 }, expected: 1 },
    { name: "대비가 음수면 값을 가운데로 모은다", alpha: 102, values: { TextureContrast: -0.5 }, expected: 0.45 },
    { name: "둘을 함께 건다", alpha: 153, values: { TextureBrightness: 0.2, TextureContrast: 0.5 }, expected: 0.5 },
    { name: "대비 1은 둘로 가른다(아래)", alpha: 102, values: { TextureContrast: 1 }, expected: 0 },
    { name: "대비 1은 둘로 가른다(위)", alpha: 153, values: { TextureContrast: 1 }, expected: 1 },
    { name: "1e-8 이하는 걸지 않는다", alpha: 102, values: { TextureBrightness: 1e-8, TextureContrast: -1e-8 }, expected: 0.4 },
  ])("$name", ({ alpha, values, expected }) => {
    expect(valueOf(alpha, values)).toBeCloseTo(expected, 9);
  });

  it("뒤집는 질감에는 밝기를 거꾸로 건다", () => {
    expect(valueOf(102, { TextureBrightness: 0.2 }, FLAG.enabled)).toBeCloseTo(0.7, 9);
  });
});

describe("배율과 단계", () => {
  /** 빼기로 걸면 값이 0.5 아래인 화소만 남으므로, 줄이거나 이어서 값이 고르게 되면 결과가 달라진다. */
  const subtractAt = (image: ClipBrushTexture, scale: number, cover = 0.5): number => laid(styleOf({ TextureComposite: MODE.subtract }, { TextureScale: scale }), image, cover);
  const checker = texture(8, Array.from({ length: 64 }, (_, index) => ((index + (index >> 3)) % 2 === 0 ? 0 : 255)));

  it("배율보다 작지 않은 가장 작은 단계의 화소를 하나씩 뽑는다", () => {
    expect(subtractAt(checker, 1)).toBeCloseTo(0.25, 9);
    expect(subtractAt(checker, 0.51)).toBeCloseTo(0.25, 9);
    // 반으로 줄이면 모든 화소가 128이다.
    expect(subtractAt(checker, 0.5, 0.75)).toBeCloseTo(0.75 - 128 / 255, 9);
  });

  it("25% 아래로는 줄이지 않는다", () => {
    const blocks = texture(16, Array.from({ length: 256 }, (_, index) => ((((index % 16) >> 2) + (index >> 6)) % 2 === 0 ? 0 : 255)));
    // 4화소짜리 칸은 25% 단계에서도 갈라져 있고, 한 번 더 줄이면 고르게 된다.
    for (const scale of [0.25, 0.12, 0.01, 0, -1]) expect(subtractAt(blocks, scale)).toBeCloseTo(0.25, 9);
  });

  it("한 변이 1인 그림은 줄이지 않는다", () => {
    expect(subtractAt(texture(1, [0, 255]), 0.25)).toBeCloseTo(0.25, 9);
    expect(subtractAt(texture(2, [0, 255]), 0.25)).toBeCloseTo(0.25, 9);
  });

  it("1보다 크게 깔면 이웃한 화소를 이어 값이 고르게 퍼진다", () => {
    // 0과 255가 번갈아 놓인 줄을 이으면 값이 0~1에 고르게 퍼지고, 빼기의 평균은 0.5²/2다. 끝에서는 처음으로 돌아가 잇는다.
    expect(subtractAt(texture(2, [0, 255]), 64)).toBeCloseTo(0.125, 2);
    expect(subtractAt(texture(1, [0, 255]), 64)).toBeCloseTo(0.125, 2);
    expect(subtractAt(texture(2, [0, 255]), 1)).toBeCloseTo(0.25, 9);
  });
});

describe("찍을 때마다 거는 질감", () => {
  /** 불투명도 0~255가 하나씩 있는 그림. */
  const ramp = texture(16, Array.from({ length: 256 }, (_, index) => index));
  const perStamp = (integers: Partial<Record<ClipBrushIntegerColumn, number>> = {}): TextureStyle => styleOf({ TextureFlag: FLAG.enabled | FLAG.perStamp | FLAG.reversed, TextureComposite: MODE.multiply, ...integers });
  const values = (presses: readonly ((cover: number) => number)[]): readonly number[] => presses.map((press) => 1 - press(1));

  it("값을 작은 것부터 같은 몫의 여덟 묶음으로 나눠 묶음마다 평균한다", () => {
    const means = Array.from({ length: 8 }, (_, group) => (32 * group + 15.5) / 255);
    values(pressed(perStamp(), ramp, 1)).forEach((value, group) => expect(value).toBeCloseTo(means[group]!, 9));
    values(pressed(perStamp({ TextureFlag: FLAG.enabled | FLAG.perStamp }), ramp, 1)).forEach((value, group) => expect(value).toBeCloseTo(means[group]!, 9));
    expect(values(pressed(perStamp(), ramp, 1))).toHaveLength(8);
  });

  it("한 값이 여러 묶음에 걸치면 나눠 담는다", () => {
    const thirds = values(pressed(perStamp(), texture(3, [0, 102, 255]), 1));
    [0, 0, 0.4 / 3, 0.4, 0.4, 0.8, 1, 1].forEach((value, group) => expect(thirds[group]).toBeCloseTo(value, 9));
  });

  it("농도와 불투명도의 한도는 찍기마다 다르다", () => {
    const [first] = pressed(perStamp(), flat(255), 0.5);
    expect(first!(0.5)).toBeCloseTo(0.25, 9);
    const height = perStamp({ TextureComposite: MODE.height });
    // 높이: 덮임 × 농도 × 10에서 (1 − 값) × 한도를 빼고 한도에서 자른다.
    expect(pressed(height, flat(102), 0.1, 0.5)[0]!(0.5)).toBeCloseTo(0.5 - 0.6 * 0.5, 9);
    expect(pressed(height, flat(102), 0.5, 0.5)[0]!(1)).toBe(0.5);
  });
});

describe("미리 재 둔 값", () => {
  it("같은 설정이라도 그림이 바뀌면 다시 잰다", () => {
    const style = styleOf({ TextureComposite: MODE.multiply });
    expect(laid(style, flat(102), 1)).toBeCloseTo(0.6, 9);
    expect(laid(style, flat(204), 1)).toBeCloseTo(0.2, 9);
    expect(laid(style, flat(102), 1)).toBeCloseTo(0.6, 9);
  });

  it("덮임이 0~1을 벗어나면 끝 값이다", () => {
    const style = styleOf({ TextureComposite: MODE.multiply });
    expect([-0.5, 0, 1, 1.5].map((cover) => laid(style, flat(0), cover))).toEqual([0, 0, 1, 1]);
  });
});
