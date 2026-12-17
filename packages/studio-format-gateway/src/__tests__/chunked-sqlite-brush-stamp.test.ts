import { describe, expect, it } from "vitest";

import { graphWith, manual, NO_EFFECT } from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import {
  CLIP_BRUSH_EFFECTOR_COLUMNS,
  CLIP_BRUSH_INTEGER_DEFAULTS,
  CLIP_BRUSH_VALUE_DEFAULTS,
  clipBrushLineDirection,
  clipBrushStamp,
  clipBrushUsesLineDirection,
  interpolateClipBrushPenAngle,
  nextClipBrushRandom,
  wrapClipBrushAngle,
  type ClipBrushEffector,
  type ClipBrushEffectorColumn,
  type ClipBrushIntegerColumn,
  type ClipBrushStamp,
  type ClipBrushStampOptions,
  type ClipBrushStampPoint,
  type ClipBrushStyle,
  type ClipBrushTipChoice,
  type ClipBrushValueColumn,
} from "../chunked-sqlite-document";

// 효과 BLOB·그래프·난수의 시험은 `chunked-sqlite-brush.test.ts`, 행을 읽는 시험은 `chunked-sqlite-brush-reader.test.ts`에 있다. 여기의 기대값은
// 설계 문서 3.13절의 식을 사례마다 손으로 푼 것이고, 끝의 표는 CSP의 찍기 계산을 이 모듈과 따로 옮긴 Python 배정밀도 구현으로 구했다.

type Integers = Partial<Record<ClipBrushIntegerColumn, number>>;
type Values = Partial<Record<ClipBrushValueColumn, number>>;
type Effectors = Partial<Record<ClipBrushEffectorColumn, ClipBrushEffector | null>>;

/**
 * 시험의 바탕 설정: CSP의 기본값에서 `StyleFlag`를 0으로(기본값 0x1C600에는 "센다" 표지를 보는 0x8000이 있다), `AutoIntervalType`을 4로 둔다
 * (굳은 끝이면 크기와 상관없이 간격이 1이다).
 */
function styleOf(integers: Integers = {}, values: Values = {}, effectors: Effectors = {}): ClipBrushStyle {
  const none = {} as Record<ClipBrushEffectorColumn, ClipBrushEffector | null>;
  for (const name of CLIP_BRUSH_EFFECTOR_COLUMNS) none[name] = NO_EFFECT;
  return {
    id: 1,
    effectors: { ...none, ...effectors },
    values: { ...CLIP_BRUSH_VALUE_DEFAULTS, ...values },
    integers: { ...CLIP_BRUSH_INTEGER_DEFAULTS, StyleFlag: 0, AutoIntervalType: 4, ...integers },
    dualStyleId: 0,
    dualStyle: null,
  };
}

const pointOf = (overrides: Partial<ClipBrushStampPoint> = {}): ClipBrushStampPoint => ({
  pressure: 0,
  tilt: 0,
  velocity: 0,
  fade: 1,
  angle: 0,
  direction: 0,
  width: 1,
  opacity: 1,
  directSize: false,
  directFlow: false,
  ...overrides,
});

type Stamped = ClipBrushStamp & { readonly state: number };

/** 크기 10, 난수 상태 1에서 한 번 찍는다. 결과에 계산 뒤의 난수 상태를 붙인다. */
function stampOf(style: ClipBrushStyle, point: Partial<ClipBrushStampPoint> = {}, size = 10, options: ClipBrushStampOptions = {}, state = 1): Stamped {
  const random = { state };
  const result = clipBrushStamp(style, pointOf(point), size, random, options);
  if (typeof result === "string") throw new Error(result);
  return { ...result, state: random.state };
}

const reasonOf = (style: ClipBrushStyle, options: ClipBrushStampOptions = {}): ClipBrushStamp | string => clipBrushStamp(style, pointOf(), 10, { state: 1 }, options);

/** 바탕 설정을 크기 10으로 찍은 값. */
const PLAIN: Stamped = Object.freeze({
  size: 10,
  opacity: 1,
  flow: 1,
  thickness: 1,
  rotation: 0,
  step: 1,
  antiAlias: 2,
  thicknessAxisFlag: false,
  textureDensity: 0,
  mirror: false,
  tipEnded: false,
  state: 1,
});
const plain = (changes: Partial<Stamped>): Stamped => ({ ...PLAIN, ...changes });

/** 난수 상태 `state`에서 차례로 나오는 값 `count`개와 그 뒤의 상태. */
function draws(state: number, count: number): { readonly values: readonly number[]; readonly state: number } {
  const random = { state };
  const values = Array.from({ length: count }, () => nextClipBrushRandom(random));
  return { values, state: random.state };
}
const draw = (values: readonly number[], index: number): number => values[index]!;

/** 입력을 그대로 내는 그래프(두 점 (0, 0)·(1, 1)의 직선). */
const IDENTITY = graphWith(null, [
  [0, 0],
  [1, 1],
]);
/** 그래프가 모두 `IDENTITY`인 효과. */
const effect = (flags: number, fields: Partial<ClipBrushEffector> = {}): ClipBrushEffector =>
  manual({ flags, pressureGraph: IDENTITY, tiltGraph: IDENTITY, velocityGraph: IDENTITY, ...fields });
/** 필압 0.5에서 0.625배가 되는 필압 효과(최소 0.25). */
const PRESSURE = effect(0x11, { pressureMin: 0.25 });
/** 최소 0.5인 난수 효과: 배율은 0.5 × 난수 + 0.5다. */
const RANDOM = effect(0x81, { randomMin: 0.5 });
const HALF = { pressure: 0.5 };
/** 끝 모양 고르기: 난수를 쓰지 않고 뒤집지 않는다. */
const noFlip = (): ClipBrushTipChoice => ({ flip: false });

describe("wrapClipBrushAngle", () => {
  it("0 이상 360 이하는 그대로다(양 끝 값, −0, NaN 포함)", () => {
    for (const angle of [0, 1e-300, 90.5, 359.99999999999994, 360]) expect(wrapClipBrushAngle(angle)).toBe(angle);
    expect(wrapClipBrushAngle(-0)).toBe(-0);
    expect(wrapClipBrushAngle(Number.NaN)).toBeNaN();
  });

  it("360보다 크면 360 이하가 될 때까지 360을 뺀다(360의 배수는 360이 된다)", () => {
    expect(wrapClipBrushAngle(360.5)).toBe(0.5);
    expect(wrapClipBrushAngle(361)).toBe(1);
    expect(wrapClipBrushAngle(720)).toBe(360);
    expect(wrapClipBrushAngle(1080)).toBe(360);
    expect(wrapClipBrushAngle(1085.25)).toBe(5.25);
    expect(wrapClipBrushAngle(360.00000000000006)).toBe(360.00000000000006 - 360);
  });

  it("0보다 작으면 0 이상이 될 때까지 360을 더한다(360의 배수는 0이 되고, 아주 작은 음수는 360이 된다)", () => {
    expect(wrapClipBrushAngle(-1)).toBe(359);
    expect(wrapClipBrushAngle(-360)).toBe(0);
    expect(wrapClipBrushAngle(-720)).toBe(0);
    expect(wrapClipBrushAngle(-725.5)).toBe(354.5);
    expect(wrapClipBrushAngle(-1e-300)).toBe(360);
    expect(wrapClipBrushAngle(-Number.MIN_VALUE)).toBe(360);
  });

  it("큰 각도도 한 번씩 뺀 것과 같은 값이다(2^56보다 작으면 뺄셈이 정확하다)", () => {
    // 정수 각도의 기대값은 정수 나머지로 구한다: 양수는 (0, 360], 음수는 [0, 360).
    const turn = BigInt(360);
    const positive = (angle: number): number => Number(((BigInt(angle) - BigInt(1)) % turn) + BigInt(1));
    const negative = (angle: number): number => Number(((BigInt(angle) % turn) + turn) % turn);
    for (const angle of [1e6, 123456789, 2 ** 31 + 7, 2 ** 40 + 123, 2 ** 53 - 1, 2 ** 53 + 2, 2 ** 55 + 8, 2 ** 56 - 8, 360 * 2 ** 47, 360 * 2 ** 47 + 360, 360 * 2 ** 40 + 1]) {
      expect(wrapClipBrushAngle(angle), String(angle)).toBe(positive(angle));
      expect(wrapClipBrushAngle(-angle), String(-angle)).toBe(negative(-angle));
    }
    expect(wrapClipBrushAngle(360 * 2 ** 47)).toBe(360);
    expect(wrapClipBrushAngle(-360 * 2 ** 47)).toBe(0);
    expect(wrapClipBrushAngle(1e15 + 0.125)).toBe(Number((BigInt(1e15) - BigInt(1)) % turn) + 1 + 0.125);
  });

  it("절댓값이 2^56 이상이거나 무한대면 null이다", () => {
    for (const angle of [2 ** 56, -(2 ** 56), 2 ** 56 + 16, 1e300, -1e300, Number.MAX_VALUE, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) expect(wrapClipBrushAngle(angle)).toBeNull();
    expect(wrapClipBrushAngle(2 ** 56 - 8)).not.toBeNull();
    expect(wrapClipBrushAngle(-(2 ** 56 - 8))).not.toBeNull();
  });
});

describe("interpolateClipBrushPenAngle", () => {
  it("두 각도의 차이를 t만큼 간다", () => {
    expect(interpolateClipBrushPenAngle(10, 50, 0)).toBe(10);
    expect(interpolateClipBrushPenAngle(10, 50, 0.5)).toBe(30);
    expect(interpolateClipBrushPenAngle(10, 50, 1)).toBe(50);
    expect(interpolateClipBrushPenAngle(50, 10, 0.25)).toBe(40);
  });

  it("차이가 180보다 크면 360을 빼고 −180보다 작으면 360을 더해 가까운 쪽으로 돈다(정확히 ±180은 그대로)", () => {
    // 350 → 10: 차이 −340은 +20이 된다.
    expect(interpolateClipBrushPenAngle(350, 10, 0.25)).toBe(355);
    expect(interpolateClipBrushPenAngle(350, 10, 0.5)).toBe(360);
    expect(interpolateClipBrushPenAngle(350, 10, 0.75)).toBe(5);
    // 10 → 350: 차이 340은 −20이 된다.
    expect(interpolateClipBrushPenAngle(10, 350, 0.5)).toBe(0);
    expect(interpolateClipBrushPenAngle(10, 350, 0.75)).toBe(355);
    expect(interpolateClipBrushPenAngle(0, 180, 0.5)).toBe(90);
    expect(interpolateClipBrushPenAngle(180, 0, 0.5)).toBe(90);
    expect(interpolateClipBrushPenAngle(0, 181, 0.5)).toBe(270.5);
    expect(interpolateClipBrushPenAngle(181, 0, 0.5)).toBe(270.5);
  });

  it("결과는 감은 값이고, 감을 수 없으면 null, NaN은 NaN이다", () => {
    expect(interpolateClipBrushPenAngle(0, 90, 5)).toBe(90);
    expect(interpolateClipBrushPenAngle(0, 90, -1)).toBe(270);
    expect(interpolateClipBrushPenAngle(0, 1, 2 ** 60)).toBeNull();
    expect(interpolateClipBrushPenAngle(Number.POSITIVE_INFINITY, 0, 0.5)).toBeNaN();
    expect(interpolateClipBrushPenAngle(0, 90, Number.NaN)).toBeNaN();
  });
});

describe("clipBrushLineDirection", () => {
  it("x가 양수면 atan(y ÷ x)의 도 값이고 음수면 360을 더한다", () => {
    expect(clipBrushLineDirection(1, 0)).toBe(0);
    expect(clipBrushLineDirection(5, 5)).toBeCloseTo(45, 12);
    expect(clipBrushLineDirection(2, -2)).toBeCloseTo(315, 12);
    expect(clipBrushLineDirection(1, Math.sqrt(3))).toBeCloseTo(60, 12);
    expect(clipBrushLineDirection(1, -1e-320)).toBe(360);
    expect(clipBrushLineDirection(Number.POSITIVE_INFINITY, 1)).toBe(0);
  });

  it("x가 음수면 그 값에 180을 더한다", () => {
    expect(clipBrushLineDirection(-1, 0)).toBe(180);
    expect(clipBrushLineDirection(-3, 3)).toBeCloseTo(135, 12);
    expect(clipBrushLineDirection(-3, -3)).toBeCloseTo(225, 12);
    expect(clipBrushLineDirection(Number.NEGATIVE_INFINITY, 1)).toBe(180);
  });

  it("x가 0이나 NaN이면 y가 0 이상일 때 90, 아니면(음수·NaN) 270이다", () => {
    expect(clipBrushLineDirection(0, 1)).toBe(90);
    expect(clipBrushLineDirection(0, 0)).toBe(90);
    expect(clipBrushLineDirection(-0, 0)).toBe(90);
    expect(clipBrushLineDirection(0, -1)).toBe(270);
    expect(clipBrushLineDirection(0, Number.NaN)).toBe(270);
    expect(clipBrushLineDirection(Number.NaN, 1)).toBe(90);
    expect(clipBrushLineDirection(Number.NaN, -1)).toBe(270);
    expect(clipBrushLineDirection(Number.NaN, Number.NaN)).toBe(270);
  });

  it("x가 0이 아닌데 y가 NaN이면 NaN이다", () => {
    expect(clipBrushLineDirection(1, Number.NaN)).toBeNaN();
    expect(clipBrushLineDirection(-1, Number.NaN)).toBeNaN();
    expect(clipBrushLineDirection(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toBeNaN();
  });
});

describe("clipBrushUsesLineDirection", () => {
  const uses = (integers: Integers): boolean => clipBrushUsesLineDirection(styleOf(integers));

  it("회전 설정 어느 한쪽에 0x40이 있거나 StyleFlag에 0x10과 0x20이 모두 있을 때다", () => {
    expect(uses({})).toBe(false);
    expect(uses({ RotationEffector: 0x40 })).toBe(true);
    expect(uses({ RotationEffector: 0x41 })).toBe(true);
    expect(uses({ RotationEffectorInSpray: 0x40 })).toBe(true);
    expect(uses({ StyleFlag: 0x30 })).toBe(true);
    expect(uses({ StyleFlag: 0x1c630 })).toBe(true);
  });

  it("다른 비트만으로는 아니다", () => {
    expect(uses({ RotationEffector: 0xffffffbf | 0 })).toBe(false);
    expect(uses({ RotationEffectorInSpray: 0xbf })).toBe(false);
    expect(uses({ StyleFlag: 0x10 })).toBe(false);
    expect(uses({ StyleFlag: 0x20 })).toBe(false);
    expect(uses({ StyleFlag: 0xffffffcf | 0 })).toBe(false);
  });
});

describe("clipBrushStamp: 계산하지 않는 설정", () => {
  it("리본 설정(StyleFlag 0x20)은 이유를 돌려준다", () => {
    expect(reasonOf(styleOf({ StyleFlag: 0x20 }))).toBe("리본 설정(StyleFlag 0x20)은 CSP가 다른 계산으로 그린다");
    expect(reasonOf(styleOf({ StyleFlag: 0x1c630 }), { chooseTip: noFlip })).toBe("리본 설정(StyleFlag 0x20)은 CSP가 다른 계산으로 그린다");
  });

  it("효과 칸 열다섯 가운데 하나라도 풀지 못한 설정은 그 칸의 이름과 함께 이유를 돌려준다", () => {
    for (const name of CLIP_BRUSH_EFFECTOR_COLUMNS) expect(reasonOf(styleOf({}, {}, { [name]: null })), name).toBe(`풀지 못한 효과 칸이 있는 설정이다(${name})`);
    // 이 계산이 쓰지 않는 칸(색 효과)만 그래도 계산하지 않는다. 이름은 열의 차례대로 적는다.
    expect(reasonOf(styleOf({}, {}, { ValueChangeEffector: null, MixColorEffector: null, SizeEffector: null }))).toBe(
      "풀지 못한 효과 칸이 있는 설정이다(SizeEffector, MixColorEffector, ValueChangeEffector)",
    );
  });

  it("끝 모양 설정(StyleFlag 0x10)은 chooseTip이 없으면 계산하지 않는다(스프레이면 끝 모양을 고르지 않으므로 계산한다)", () => {
    expect(reasonOf(styleOf({ StyleFlag: 0x10 }))).toBe("끝 모양 설정(StyleFlag 0x10)은 chooseTip 없이 계산하지 않는다");
    expect(typeof reasonOf(styleOf({ StyleFlag: 0x10 }), { chooseTip: noFlip })).toBe("object");
    expect(typeof reasonOf(styleOf({ StyleFlag: 0x10, SprayFlag: 1 }))).toBe("object");
  });

  it("이유는 리본, 풀지 못한 칸, 끝 모양의 차례로 본다", () => {
    expect(reasonOf(styleOf({ StyleFlag: 0x30 }, {}, { BlurEffector: null }))).toBe("리본 설정(StyleFlag 0x20)은 CSP가 다른 계산으로 그린다");
    expect(reasonOf(styleOf({ StyleFlag: 0x10 }, {}, { BlurEffector: null }))).toBe("풀지 못한 효과 칸이 있는 설정이다(BlurEffector)");
  });

  it("감을 수 없는 회전 값은 이유를 돌려준다", () => {
    const reason = "회전 값이 너무 커서 감을 수 없다(CSP도 이 값에서는 끝나지 않는다)";
    expect(reasonOf(styleOf({ RotationEffector: 0x1 }, { RotationBase: 2 ** 56 }))).toBe(reason);
    expect(reasonOf(styleOf({ RotationEffector: 0x1 }, { RotationBase: Number.NEGATIVE_INFINITY }))).toBe(reason);
    expect(reasonOf(styleOf({ RotationEffector: 0x81 }, { RotationRandom: 1e300 }))).toBe(reason);
    // 회전을 쓰지 않는 설정(0x1 없음)은 그 값을 보지 않는다.
    expect(stampOf(styleOf({ RotationEffector: 0x80 }, { RotationBase: 2 ** 56 }))).toEqual(PLAIN);
  });
});

describe("clipBrushStamp: 크기", () => {
  it("CSP의 기본 설정(StyleFlag 0x1C600, 간격 종류 2)을 크기 10으로 찍은 값", () => {
    const style = styleOf({ StyleFlag: CLIP_BRUSH_INTEGER_DEFAULTS.StyleFlag, AutoIntervalType: CLIP_BRUSH_INTEGER_DEFAULTS.AutoIntervalType });
    expect(stampOf(style)).toEqual(plain({ step: 1.6 }));
  });

  it("효과가 없으면 획의 크기에 점의 폭 배율을 곱한다(난수를 쓰지 않는다)", () => {
    expect(stampOf(styleOf())).toEqual(PLAIN);
    expect(stampOf(styleOf(), { width: 0.5 })).toEqual(plain({ size: 5 }));
    expect(stampOf(styleOf(), { width: 3 }, 2.5)).toEqual(plain({ size: 7.5 }));
    // 크기의 상한은 없다.
    expect(stampOf(styleOf(), { width: 1e6 }, 1e6)).toEqual(plain({ size: 1e12 }));
  });

  it("SizeEffector의 비트가 0x1뿐이면 그대로, 아니면 효과를 건다(찍는 계산은 0x1을 보지 않는다)", () => {
    expect(stampOf(styleOf({}, {}, { SizeEffector: effect(0x1, { pressureMin: 0.25 }) }), HALF)).toEqual(PLAIN);
    // 비트가 0x1뿐이면 점의 폭 배율은 한 번만 곱한다. directSize여도 같다.
    expect(stampOf(styleOf({}, {}, { SizeEffector: effect(0x1, { pressureMin: 0.25 }) }), { ...HALF, width: 0.5 })).toEqual(plain({ size: 5 }));
    expect(stampOf(styleOf({}, {}, { SizeEffector: effect(0x1, { pressureMin: 0.25 }) }), { ...HALF, directSize: true, width: 0.5 })).toEqual(plain({ size: 5 }));
    expect(stampOf(styleOf({}, {}, { SizeEffector: PRESSURE }), HALF)).toEqual(plain({ size: 6.25 }));
    expect(stampOf(styleOf({}, {}, { SizeEffector: effect(0x10, { pressureMin: 0.25 }) }), HALF)).toEqual(plain({ size: 6.25 }));
    expect(stampOf(styleOf({}, {}, { SizeEffector: PRESSURE }), { ...HALF, width: 0.5 })).toEqual(plain({ size: 3.125 }));
  });

  it("필압·기울기·속도·입출을 차례로 곱한다", () => {
    const all = effect(0x171, { pressureMin: 0.25, tiltMin: 0.25, tiltMax: 0.75, velocityMin: 0.5, fadeMin: 0.5 });
    // 0.625 × (0.5 × 0.5 + 0.25) × (0.5 × 0.5 + 0.5) × (0.5 × 0.25 + 0.5)
    expect(stampOf(styleOf({}, {}, { SizeEffector: all }), { pressure: 0.5, tilt: 0.5, velocity: 0.5, fade: 0.25 })).toEqual(plain({ size: 10 * 0.625 * 0.5 * 0.75 * 0.625 }));
  });

  it("난수 효과(0x80)는 난수를 한 번 쓰고 (1 − 최소) × 난수 + 최소를 곱한다", () => {
    const { values, state } = draws(1, 1);
    expect(values).toEqual([16857 / 32768]);
    expect(stampOf(styleOf({}, {}, { SizeEffector: RANDOM }))).toEqual(plain({ size: 10 * (0.5 * draw(values, 0) + 0.5), state }));
    // 필압 뒤에 난수를 곱한다.
    const both = effect(0x91, { pressureMin: 0.25, randomMin: 0.5 });
    expect(stampOf(styleOf({}, {}, { SizeEffector: both }), HALF)).toEqual(plain({ size: 10 * 0.625 * (0.5 * draw(values, 0) + 0.5), state }));
  });

  it("점의 폭 배율을 바로 쓰는 구간(directSize)은 난수 항만 건다", () => {
    const { values, state } = draws(1, 1);
    const both = effect(0x91, { pressureMin: 0.25, randomMin: 0.5 });
    expect(stampOf(styleOf({}, {}, { SizeEffector: both }), { ...HALF, directSize: true, width: 0.5 })).toEqual(plain({ size: 10 * (0.5 * draw(values, 0) + 0.5) * 0.5, state }));
    // 난수 비트가 없으면 난수를 쓰지 않고 크기도 그대로다.
    expect(stampOf(styleOf({}, {}, { SizeEffector: PRESSURE }), { ...HALF, directSize: true })).toEqual(PLAIN);
  });

  it("스프레이 설정(SprayFlag 0x1)은 획의 크기 대신 SpraySizeBase에 SpraySizeEffector를 걸고 난수는 쓰지 않는다", () => {
    const spray = (effector: ClipBrushEffector, point: Partial<ClipBrushStampPoint> = HALF): Stamped =>
      stampOf(styleOf({ SprayFlag: 1 }, { SpraySizeBase: 4 }, { SpraySizeEffector: effector, SizeEffector: effect(0x11, { pressureMin: 0.75 }) }), point);
    expect(spray(effect(0x1, { pressureMin: 0.25 }))).toEqual(plain({ size: 4 }));
    expect(spray(NO_EFFECT)).toEqual(plain({ size: 4 }));
    expect(spray(PRESSURE)).toEqual(plain({ size: 2.5 }));
    expect(spray(effect(0x91, { pressureMin: 0.25, randomMin: 0.5 }))).toEqual(plain({ size: 2.5 }));
    // directSize는 스프레이 크기에 상관없고, 폭 배율은 곱한다.
    expect(spray(PRESSURE, { ...HALF, directSize: true, width: 2 })).toEqual(plain({ size: 5 }));
    // 0x1 비트가 없는 SprayFlag는 스프레이가 아니다.
    expect(stampOf(styleOf({ SprayFlag: 0xfffffffe | 0 }, { SpraySizeBase: 4 }))).toEqual(PLAIN);
  });
});

describe("clipBrushStamp: 끝의 굳기와 안티에일리어싱", () => {
  it("Hardness가 0.99999999보다 작으면 부드러운 끝이고 크기에 (1.5 − 0.5 × 굳기)를 곱한다", () => {
    // 간격 종류 4: 크기가 3보다 크고 (1 − 굳기) × 크기 = 5가 4보다 크므로 간격은 그 0.25배다.
    expect(stampOf(styleOf({}, { Hardness: 0.5 }))).toEqual(plain({ size: 12.5, step: 1.25 }));
    expect(stampOf(styleOf({}, { Hardness: 0 }), {}, 2)).toEqual(plain({ size: 3 }));
    const below = 0.99999999 - 2 ** -53;
    expect(below).toBeLessThan(0.99999999);
    expect(stampOf(styleOf({}, { Hardness: below }))).toEqual(plain({ size: 10 * (below * -0.5 + 1.5) }));
  });

  it("Hardness가 0.99999999 이상이거나 NaN이면 굳은 끝이다", () => {
    for (const Hardness of [0.99999999, 1, 2, Number.NaN]) expect(stampOf(styleOf({}, { Hardness })), String(Hardness)).toEqual(PLAIN);
  });

  it("끝 모양 그림(StyleFlag 0x10)이면 Hardness와 상관없이 굳은 끝이다", () => {
    expect(stampOf(styleOf({ StyleFlag: 0x10 }, { Hardness: 0.5 }), {}, 10, { chooseTip: noFlip })).toEqual(PLAIN);
    expect(stampOf(styleOf({ StyleFlag: 0x10, SprayFlag: 1 }, { Hardness: 0.5, SpraySizeBase: 10 }))).toEqual(PLAIN);
  });

  it("부드러운 끝은 크기가 3보다 크고 (1 − 굳기) × 크기가 25보다 크면 안티에일리어싱을 끈다", () => {
    expect(stampOf(styleOf({}, { Hardness: 0.5 }), {}, 50)).toEqual(plain({ size: 62.5, step: 6.25 }));
    expect(stampOf(styleOf({}, { Hardness: 0.5 }), {}, 51)).toEqual(plain({ size: 63.75, step: 6.375, antiAlias: 0 }));
    // 크기가 3 이하면 끄지 않는다.
    expect(stampOf(styleOf({}, { Hardness: -8 }), {}, 3)).toEqual(plain({ size: 16.5 }));
    expect(stampOf(styleOf({}, { Hardness: -8 }), {}, 3.5)).toEqual(plain({ size: 19.25, step: 7.875, antiAlias: 0 }));
    // 굳은 끝은 크기가 커도 끄지 않는다.
    expect(stampOf(styleOf(), {}, 1000)).toEqual(plain({ size: 1000 }));
  });

  it("antiAlias는 AntiAlias 열의 값이고 antiAliasOff면 0이다", () => {
    expect(stampOf(styleOf({ AntiAlias: 3 }))).toEqual(plain({ antiAlias: 3 }));
    expect(stampOf(styleOf({ AntiAlias: 0 }))).toEqual(plain({ antiAlias: 0 }));
    expect(stampOf(styleOf({ AntiAlias: -1 }))).toEqual(plain({ antiAlias: -1 }));
    expect(stampOf(styleOf({ AntiAlias: 3 }), {}, 10, { antiAliasOff: true })).toEqual(plain({ antiAlias: 0 }));
    expect(stampOf(styleOf({ AntiAlias: 3 }), {}, 10, { antiAliasOff: false })).toEqual(plain({ antiAlias: 3 }));
  });

  it("thicknessAxisFlag는 StyleFlag 0x40이다", () => {
    expect(stampOf(styleOf({ StyleFlag: 0x40 }))).toEqual(plain({ thicknessAxisFlag: true }));
    expect(stampOf(styleOf({ StyleFlag: 0xffff8f83 | 0 }))).toEqual(PLAIN);
  });
});

describe("clipBrushStamp: 회전", () => {
  const rotated = (RotationEffector: number, values: Values = {}, point: Partial<ClipBrushStampPoint> = {}): Stamped => stampOf(styleOf({ RotationEffector }, { RotationBase: 30, ...values }), { angle: 100, direction: 200, ...point });

  it("RotationEffector에 0x1이 없으면 0이고 난수도 쓰지 않는다", () => {
    expect(rotated(0)).toEqual(PLAIN);
    expect(rotated(0xfe)).toEqual(PLAIN);
  });

  it("0x1뿐이면 RotationBase를 감은 값이다(0과 360은 그대로)", () => {
    expect(rotated(0x1)).toEqual(plain({ rotation: 30 }));
    expect(rotated(0x1, { RotationBase: 370 })).toEqual(plain({ rotation: 10 }));
    expect(rotated(0x1, { RotationBase: -30 })).toEqual(plain({ rotation: 330 }));
    expect(rotated(0x1, { RotationBase: 360 })).toEqual(plain({ rotation: 360 }));
    expect(rotated(0x1, { RotationBase: 720 })).toEqual(plain({ rotation: 360 }));
    expect(rotated(0x1, { RotationBase: -360 })).toEqual(plain({ rotation: 0 }));
    expect(rotated(0x1, { RotationBase: Number.NaN })).toEqual(plain({ rotation: Number.NaN }));
  });

  it("0x10이나 0x20이면 펜 각도를, 그 둘이 없고 0x40이면 선의 방향을 더한다", () => {
    expect(rotated(0x11)).toEqual(plain({ rotation: 130 }));
    expect(rotated(0x21)).toEqual(plain({ rotation: 130 }));
    expect(rotated(0x31)).toEqual(plain({ rotation: 130 }));
    expect(rotated(0x41)).toEqual(plain({ rotation: 230 }));
    expect(rotated(0x51)).toEqual(plain({ rotation: 130 }));
    expect(rotated(0x61)).toEqual(plain({ rotation: 130 }));
    expect(rotated(0x11, { RotationBase: 350 })).toEqual(plain({ rotation: 90 }));
    expect(rotated(0x41, { RotationBase: 350 })).toEqual(plain({ rotation: 190 }));
    // 그 밖의 비트(0x2·0x4·0x8·0x100)는 더하는 값을 바꾸지 않는다.
    expect(rotated(0x10f)).toEqual(plain({ rotation: 30 }));
  });

  it("0x80이면 난수를 한 번 쓰고 (난수 − 0.5) × RotationRandom × 360을 더한다(스프레이에서도)", () => {
    const { values, state } = draws(1, 1);
    const turn = (draw(values, 0) - 0.5) * 0.5 * 360;
    expect(rotated(0x81, { RotationRandom: 0.5 })).toEqual(plain({ rotation: 30 + turn, state }));
    expect(rotated(0x91, { RotationRandom: 0.5 })).toEqual(plain({ rotation: 130 + turn, state }));
    // RotationRandom의 기본값은 1이다.
    expect(rotated(0x81)).toEqual(plain({ rotation: 30 + (draw(values, 0) - 0.5) * 360, state }));
    const spray = stampOf(styleOf({ RotationEffector: 0x81, SprayFlag: 1 }, { RotationBase: 30, RotationRandom: 0.5, SpraySizeBase: 10 }));
    expect(spray).toEqual(plain({ rotation: 30 + turn, state }));
  });

  it("난수로 0 아래나 360 위로 나간 값도 감는다", () => {
    // 상태 1의 첫 난수는 0.5보다 조금 크다(16857 ÷ 32768).
    const { values, state } = draws(1, 1);
    const turn = (draw(values, 0) - 0.5) * 360;
    expect(turn).toBeGreaterThan(0);
    expect(rotated(0x81, { RotationBase: 359 })).toEqual(plain({ rotation: 359 + turn - 360, state }));
    expect(rotated(0x81, { RotationBase: 359, RotationRandom: -1 })).toEqual(plain({ rotation: 359 - turn, state }));
    expect(rotated(0x81, { RotationBase: 1, RotationRandom: -1 })).toEqual(plain({ rotation: 1 - turn + 360, state }));
  });
});

describe("clipBrushStamp: 두께", () => {
  const thick = (effector: ClipBrushEffector, ThicknessBase: number, size = 10, point: Partial<ClipBrushStampPoint> = HALF): Stamped => stampOf(styleOf({}, { ThicknessBase }, { ThicknessEffector: effector }), point, size);

  it("ThicknessEffector에 0x1이 없으면 1이고 난수도 쓰지 않는다", () => {
    expect(thick(NO_EFFECT, 0.4)).toEqual(PLAIN);
    expect(thick(effect(0x90, { pressureMin: 0.25, randomMin: 0.5 }), 0.4)).toEqual(PLAIN);
  });

  it("0x1뿐이면 ThicknessBase, 아니면 효과를 건 값이다", () => {
    expect(thick(effect(0x1, { pressureMin: 0.25 }), 0.4)).toEqual(plain({ thickness: 0.4 }));
    expect(thick(PRESSURE, 0.4)).toEqual(plain({ thickness: 0.25 }));
    expect(thick(effect(0x1), 2.5)).toEqual(plain({ thickness: 2.5 }));
    const { values, state } = draws(1, 1);
    expect(thick(RANDOM, 0.4)).toEqual(plain({ thickness: 0.4 * (0.5 * draw(values, 0) + 0.5), state }));
  });

  it("스프레이 설정은 두께 효과의 난수 항을 걸지 않는다", () => {
    const spray = stampOf(styleOf({ SprayFlag: 1 }, { ThicknessBase: 0.4, SpraySizeBase: 10 }, { ThicknessEffector: effect(0x91, { pressureMin: 0.25, randomMin: 0.5 }) }), HALF);
    expect(spray).toEqual(plain({ thickness: 0.25 }));
  });

  it("크기 × 두께가 1보다 작으면 크기가 1 이상일 때 1 ÷ 크기로, 아니면 두께가 1보다 작을 때 1로 올린다", () => {
    const on = effect(0x1);
    expect(thick(on, 0.4, 2)).toEqual(plain({ size: 2, thickness: 0.5 }));
    expect(thick(on, 0.2, 4)).toEqual(plain({ size: 4, thickness: 0.25 }));
    // 크기 × 두께가 정확히 1이면 그대로다.
    expect(thick(on, 0.5, 2)).toEqual(plain({ size: 2, thickness: 0.5 }));
    expect(thick(on, 0, 1)).toEqual(plain({ size: 1, thickness: 1 }));
    // 크기가 1보다 작으면(그 크기는 뒤에서 흐름으로 바뀐다) 두께만 1로 올린다.
    expect(thick(on, 0.4, 0.5)).toEqual(plain({ size: 1, flow: 0.5, thickness: 1 }));
    expect(thick(on, 1.5, 0.5)).toEqual(plain({ size: 1, flow: 0.5, thickness: 1.5 }));
    // 하한은 폭 배율을 곱한 크기로 본다.
    expect(thick(on, 0.4, 10, { width: 0.2 })).toEqual(plain({ size: 2, thickness: 0.5 }));
    // NaN은 비교를 그대로 지나간다.
    expect(thick(on, Number.NaN, 2)).toEqual(plain({ size: 2, thickness: Number.NaN }));
  });
});

describe("clipBrushStamp: 간격", () => {
  const spaced = (AutoIntervalType: number, values: Values = {}, size = 10, effectors: Effectors = {}, options: ClipBrushStampOptions = {}, integers: Integers = {}): Stamped =>
    stampOf(styleOf({ AutoIntervalType, ...integers }, values, effectors), HALF, size, options);

  it("종류 0은 IntervalBase에 IntervalEffector를 건 값이 계수이고 거리는 2 × 크기 × 계수다", () => {
    expect(spaced(0, { IntervalBase: 0.3 })).toEqual(plain({ step: 2 * (10 * 0.3) }));
    expect(spaced(0, { IntervalBase: 0.3 }, 10, { IntervalEffector: effect(0x1, { pressureMin: 0.25 }) })).toEqual(plain({ step: 2 * (10 * 0.3) }));
    expect(spaced(0, { IntervalBase: 0.3 }, 10, { IntervalEffector: PRESSURE })).toEqual(plain({ step: 2 * (10 * (0.3 * 0.625)) }));
    const { values, state } = draws(1, 1);
    expect(spaced(0, { IntervalBase: 0.3 }, 10, { IntervalEffector: RANDOM })).toEqual(plain({ step: 2 * (10 * (0.3 * (0.5 * draw(values, 0) + 0.5))), state }));
    // 스프레이 설정은 난수 항을 걸지 않는다.
    expect(spaced(0, { IntervalBase: 0.3, SpraySizeBase: 10 }, 10, { IntervalEffector: RANDOM }, {}, { SprayFlag: 1 })).toEqual(plain({ step: 2 * (10 * 0.3) }));
  });

  it("종류 1·3·그 밖은 0.12·0.04·0.08에 굳기를 반영한 값이 계수다", () => {
    expect(spaced(1)).toEqual(plain({ step: 2 * (10 * 0.12) }));
    expect(spaced(3, {}, 20)).toEqual(plain({ size: 20, step: 2 * (20 * 0.04) }));
    for (const type of [2, 6, -1, 100]) expect(spaced(type), String(type)).toEqual(plain({ step: 2 * (10 * 0.08) }));
    // 부드러운 끝: (max(굳기, 0.2) × −2.5 + 3.5)를 곱한다. 크기는 끝에서 (1.5 − 0.5 × 굳기)배가 된다.
    expect(spaced(2, { Hardness: 0.5 })).toEqual(plain({ size: 12.5, step: 2 * (10 * (2.25 * 0.08)) }));
    expect(spaced(1, { Hardness: 0.5 })).toEqual(plain({ size: 12.5, step: 2 * (10 * (2.25 * 0.12)) }));
    expect(spaced(2, { Hardness: 0.1 })).toEqual(plain({ size: 10 * (0.1 * -0.5 + 1.5), step: 2 * (10 * ((0.2 * -2.5 + 3.5) * 0.08)) }));
    expect(spaced(2, { Hardness: -5 }, 4)).toEqual(plain({ size: 16, step: 2 * (4 * ((0.2 * -2.5 + 3.5) * 0.08)) }));
    // IntervalBase와 IntervalEffector는 종류 0에서만 쓴다.
    expect(spaced(2, { IntervalBase: 7 }, 10, { IntervalEffector: RANDOM })).toEqual(plain({ step: 2 * (10 * 0.08) }));
  });

  it("두께가 1보다 작으면 계수에 max(두께, 0.01)을 곱한다(종류 0은 아니다)", () => {
    const on = { ThicknessEffector: effect(0x1) };
    expect(spaced(2, { ThicknessBase: 0.4 }, 10, on)).toEqual(plain({ thickness: 0.4, step: 2 * (10 * (0.4 * 0.08)) }));
    expect(spaced(2, { ThicknessBase: 0.001 }, 2000, on)).toEqual(plain({ size: 2000, thickness: 0.001, step: 2 * (2000 * (0.01 * 0.08)) }));
    expect(spaced(2, { ThicknessBase: 1.5 }, 10, on)).toEqual(plain({ thickness: 1.5, step: 2 * (10 * 0.08) }));
    expect(spaced(0, { ThicknessBase: 0.4, IntervalBase: 0.3 }, 10, on)).toEqual(plain({ thickness: 0.4, step: 2 * (10 * 0.3) }));
  });

  it("거리의 바탕은 max(크기, 0.1)이다", () => {
    // 크기 0.05는 뒤에서 흐름으로 바뀐다(크기 1, 흐름 0.05).
    expect(spaced(0, { IntervalBase: 30 }, 0.05)).toEqual(plain({ size: 1, flow: 0.05, step: 2 * (0.1 * 30) }));
    expect(spaced(0, { IntervalBase: 30 }, 0.25)).toEqual(plain({ size: 1, flow: 0.25, step: 2 * (0.25 * 30) }));
  });

  it("거리의 하한은 1이고, 안티에일리어싱이 켜져 있고 두께가 1보다 작으면 max(두께, 0.5)다", () => {
    const on = { ThicknessEffector: effect(0x1) };
    expect(spaced(2, {}, 2)).toEqual(plain({ size: 2, step: 1 }));
    expect(spaced(2, {}, 6.25)).toEqual(plain({ size: 6.25, step: 1 }));
    // 두께 0.8, 종류 3, 크기 5: 2 × 5 × 0.8 × 0.04 = 0.32는 하한 0.8보다 작다.
    expect(spaced(3, { ThicknessBase: 0.8 }, 5, on)).toEqual(plain({ size: 5, thickness: 0.8, step: 0.8 }));
    // 두께 0.4면 하한은 0.5다: 2 × 3 × 0.4 × 0.08 = 0.192.
    expect(spaced(2, { ThicknessBase: 0.4 }, 3, on)).toEqual(plain({ size: 3, thickness: 0.4, step: 0.5 }));
    // 안티에일리어싱이 꺼져 있으면 하한은 두께와 상관없이 1이다.
    expect(spaced(2, { ThicknessBase: 0.4 }, 10, on, { antiAliasOff: true })).toEqual(plain({ thickness: 0.4, step: 1, antiAlias: 0 }));
    expect(spaced(2, { ThicknessBase: 0.4 }, 10, on, {}, { AntiAlias: 0 })).toEqual(plain({ thickness: 0.4, step: 1, antiAlias: 0 }));
    // 두께가 1 이상이면 하한은 1이다.
    expect(spaced(2, { ThicknessBase: 1.5 }, 2, on)).toEqual(plain({ size: 2, thickness: 1.5, step: 1 }));
  });

  it("\"센다\" 표지가 거짓이면 계수를 0.25 이하로 누른다(StyleFlag 0x8000이 있는 설정만, 종류 4·5는 아니다)", () => {
    const counted = { StyleFlag: 0x8000 };
    expect(spaced(0, { IntervalBase: 0.3 }, 10, {}, { advance: false }, counted)).toEqual(plain({ step: 2 * (10 * 0.25) }));
    expect(spaced(0, { IntervalBase: 0.3 }, 10, {}, { advance: true }, counted)).toEqual(plain({ step: 2 * (10 * 0.3) }));
    expect(spaced(0, { IntervalBase: 0.3 }, 10, {}, {}, counted)).toEqual(plain({ step: 2 * (10 * 0.3) }));
    expect(spaced(0, { IntervalBase: 0.3 }, 10, {}, { advance: false })).toEqual(plain({ step: 2 * (10 * 0.3) }));
    // 이미 0.25 이하인 계수는 그대로다.
    expect(spaced(0, { IntervalBase: 0.125 }, 10, {}, { advance: false }, counted)).toEqual(plain({ step: 2 * (10 * 0.125) }));
    expect(spaced(1, { Hardness: 0.5 }, 10, {}, { advance: false }, counted)).toEqual(plain({ size: 12.5, step: 2 * (10 * 0.25) }));
    expect(spaced(4, { Hardness: 0.5 }, 10, {}, { advance: false }, counted)).toEqual(plain({ size: 12.5, step: 1.25 }));
    expect(spaced(5, { Hardness: 0.5, IntervalBase: 9 }, 10, {}, { advance: false }, counted)).toEqual(plain({ size: 12.5, step: 1.25 }));
  });

  it("종류 4·5의 거리는 1이고, 크기가 3보다 크고 (1 − 굳기) × 크기가 4보다 크면 그 0.25배다(5는 IntervalBase를 넘지 않는다)", () => {
    for (const type of [4, 5]) {
      expect(spaced(type, { IntervalBase: 9 }, 1000), String(type)).toEqual(plain({ size: 1000 }));
      expect(spaced(type, { Hardness: 0.5, IntervalBase: 9 }), String(type)).toEqual(plain({ size: 12.5, step: 1.25 }));
      // (1 − 0.5) × 8 = 4는 4보다 크지 않다.
      expect(spaced(type, { Hardness: 0.5, IntervalBase: 9 }, 8), String(type)).toEqual(plain({ size: 10 }));
      // 크기 3은 3보다 크지 않다((1 − (−1)) × 3 = 6이어도).
      expect(spaced(type, { Hardness: -1, IntervalBase: 9 }, 3), String(type)).toEqual(plain({ size: 6 }));
      expect(spaced(type, { Hardness: -1, IntervalBase: 9 }, 3.5), String(type)).toEqual(plain({ size: 7, step: 1.75 }));
    }
    expect(spaced(4, { Hardness: 0.5, IntervalBase: 1 }, 20)).toEqual(plain({ size: 25, step: 2.5 }));
    expect(spaced(5, { Hardness: 0.5, IntervalBase: 1 }, 20)).toEqual(plain({ size: 25, step: 1 }));
    expect(spaced(5, { Hardness: 0.5, IntervalBase: 2.5 }, 20)).toEqual(plain({ size: 25, step: 2.5 }));
    expect(spaced(5, { Hardness: 0.5, IntervalBase: 0.25 }, 20)).toEqual(plain({ size: 25, step: 0.25 }));
    // 두께와 IntervalEffector는 쓰지 않는다.
    expect(spaced(4, { Hardness: 0.5, ThicknessBase: 0.4 }, 20, { ThicknessEffector: effect(0x1), IntervalEffector: RANDOM })).toEqual(plain({ size: 25, thickness: 0.4, step: 2.5 }));
  });
});

describe("clipBrushStamp: 불투명도와 흐름", () => {
  const opaque = (effector: ClipBrushEffector, point: Partial<ClipBrushStampPoint> = HALF, integers: Integers = {}): Stamped =>
    stampOf(styleOf(integers, { SpraySizeBase: 10 }, { OpacityEffector: effector }), point);
  const flowing = (effector: ClipBrushEffector, FlowBase: number, point: Partial<ClipBrushStampPoint> = HALF, integers: Integers = {}): Stamped =>
    stampOf(styleOf(integers, { FlowBase, SpraySizeBase: 10 }, { FlowEffector: effector }), point);

  it("불투명도는 OpacityEffector에 0x1이 없거나 0x1뿐이면 1, 아니면 1에 효과를 건 값이다", () => {
    expect(opaque(NO_EFFECT)).toEqual(PLAIN);
    expect(opaque(effect(0x1, { pressureMin: 0.25 }))).toEqual(PLAIN);
    expect(opaque(effect(0x90, { pressureMin: 0.25, randomMin: 0.5 }))).toEqual(PLAIN);
    expect(opaque(PRESSURE)).toEqual(plain({ opacity: 0.625 }));
    const { values, state } = draws(1, 1);
    expect(opaque(RANDOM)).toEqual(plain({ opacity: 0.5 * draw(values, 0) + 0.5, state }));
    expect(opaque(RANDOM, HALF, { SprayFlag: 1 })).toEqual(PLAIN);
    // 점의 불투명도 배율은 들어가지 않는다.
    expect(opaque(PRESSURE, { ...HALF, opacity: 0.5 })).toEqual(plain({ opacity: 0.625 }));
  });

  it("불투명도는 1보다 크면 1이고 NaN은 그대로다", () => {
    const fade = effect(0x101);
    expect(opaque(fade, { fade: 3 })).toEqual(PLAIN);
    expect(opaque(fade, { fade: 0.75 })).toEqual(plain({ opacity: 0.75 }));
    expect(opaque(fade, { fade: -2 })).toEqual(plain({ opacity: -2 }));
    expect(opaque(fade, { fade: Number.NaN })).toEqual(plain({ opacity: Number.NaN }));
  });

  it("흐름은 FlowEffector에 0x1이 없으면 1이고 점의 불투명도 배율도 곱하지 않는다", () => {
    expect(flowing(NO_EFFECT, 0.8, { opacity: 0.5 })).toEqual(PLAIN);
    expect(flowing(effect(0x90, { pressureMin: 0.25, randomMin: 0.5 }), 0.8, { ...HALF, opacity: 0.5 })).toEqual(PLAIN);
  });

  it("0x1뿐이면 FlowBase, 아니면 효과를 건 값에 점의 불투명도 배율을 곱한다", () => {
    expect(flowing(effect(0x1, { pressureMin: 0.25 }), 0.8)).toEqual(plain({ flow: 0.8 }));
    expect(flowing(effect(0x1), 0.8, { opacity: 0.5 })).toEqual(plain({ flow: 0.4 }));
    expect(flowing(PRESSURE, 0.8)).toEqual(plain({ flow: 0.5 }));
    expect(flowing(PRESSURE, 0.8, { ...HALF, opacity: 0.5 })).toEqual(plain({ flow: 0.25 }));
    const { values, state } = draws(1, 1);
    expect(flowing(RANDOM, 0.8, { opacity: 0.5 })).toEqual(plain({ flow: 0.8 * (0.5 * draw(values, 0) + 0.5) * 0.5, state }));
    expect(flowing(RANDOM, 0.8, { opacity: 0.5 }, { SprayFlag: 1 })).toEqual(plain({ flow: 0.4 }));
  });

  it("점의 불투명도 배율을 바로 쓰는 구간(directFlow)은 난수 항만 걸고, 스프레이 설정은 그것도 걸지 않는다", () => {
    const both = effect(0x91, { pressureMin: 0.25, randomMin: 0.5 });
    const { values, state } = draws(1, 1);
    expect(flowing(both, 0.8, { ...HALF, opacity: 0.5, directFlow: true })).toEqual(plain({ flow: 0.8 * (0.5 * draw(values, 0) + 0.5) * 0.5, state }));
    expect(flowing(PRESSURE, 0.8, { ...HALF, opacity: 0.5, directFlow: true })).toEqual(plain({ flow: 0.4 }));
    expect(flowing(both, 0.8, { ...HALF, opacity: 0.5, directFlow: true }, { SprayFlag: 1 })).toEqual(plain({ flow: 0.4 }));
    // 스프레이여도 directFlow가 아니면 난수 밖의 효과는 건다.
    expect(flowing(both, 0.8, { ...HALF, opacity: 0.5 }, { SprayFlag: 1 })).toEqual(plain({ flow: 0.25 }));
    // 0x1뿐이면 directFlow와 상관없이 FlowBase다.
    expect(flowing(effect(0x1), 0.8, { opacity: 0.5, directFlow: true })).toEqual(plain({ flow: 0.4 }));
  });

  it("흐름은 끝에서 1로 누른다(NaN과 음수는 그대로)", () => {
    const on = effect(0x1);
    expect(flowing(on, 3)).toEqual(PLAIN);
    expect(flowing(on, 0.8, { opacity: 5 })).toEqual(PLAIN);
    expect(flowing(on, -3)).toEqual(plain({ flow: -3 }));
    expect(flowing(on, Number.NaN)).toEqual(plain({ flow: Number.NaN }));
  });
});

describe("clipBrushStamp: 크기 하한과 흐름 보정", () => {
  it("크기가 1보다 작으면 흐름에 크기를 곱하고 크기를 1로 둔다", () => {
    expect(stampOf(styleOf(), {}, 0.4)).toEqual(plain({ size: 1, flow: 0.4 }));
    expect(stampOf(styleOf({}, { FlowBase: 0.5 }, { FlowEffector: effect(0x1) }), {}, 0.4)).toEqual(plain({ size: 1, flow: 0.2 }));
    expect(stampOf(styleOf(), { width: 0.04 })).toEqual(plain({ size: 1, flow: 0.4 }));
    // 크기가 정확히 1이거나 NaN이면 그대로다.
    expect(stampOf(styleOf(), {}, 1)).toEqual(plain({ size: 1 }));
    expect(stampOf(styleOf(), {}, Number.NaN)).toEqual(plain({ size: Number.NaN }));
    // 음수 크기도 1보다 작다.
    expect(stampOf(styleOf(), {}, -2)).toEqual(plain({ size: 1, flow: -2 }));
  });

  it("StyleFlag 0x8이면 먼저 크기를 0.51까지 올린다", () => {
    expect(stampOf(styleOf({ StyleFlag: 0x8 }), {}, 0.4)).toEqual(plain({ size: 1, flow: 0.51 }));
    expect(stampOf(styleOf({ StyleFlag: 0x8 }), {}, 0.7)).toEqual(plain({ size: 1, flow: 0.7 }));
    expect(stampOf(styleOf({ StyleFlag: 0x8 }), {}, 0.51)).toEqual(plain({ size: 1, flow: 0.51 }));
  });

  it("안티에일리어싱이 꺼져 있고 굳은 끝이면 크기를 흐름으로 바꾸지 않는다(0x8의 0.51은 건다)", () => {
    const off = { antiAliasOff: true };
    expect(stampOf(styleOf(), {}, 0.4, off)).toEqual(plain({ size: 0.4, antiAlias: 0 }));
    expect(stampOf(styleOf({ AntiAlias: 0 }), {}, 0.4)).toEqual(plain({ size: 0.4, antiAlias: 0 }));
    expect(stampOf(styleOf({ StyleFlag: 0x8 }), {}, 0.4, off)).toEqual(plain({ size: 0.51, antiAlias: 0 }));
    expect(stampOf(styleOf({ StyleFlag: 0x8 }), {}, 0.7, off)).toEqual(plain({ size: 0.7, antiAlias: 0 }));
    // 부드러운 끝은 안티에일리어싱이 꺼져 있어도 바꾼다. 그 뒤 1에 (1.5 − 0.5 × 굳기)를 곱한다.
    expect(stampOf(styleOf({}, { Hardness: 0.5 }), {}, 0.4, off)).toEqual(plain({ size: 1.25, flow: 0.4, antiAlias: 0 }));
    expect(stampOf(styleOf({ StyleFlag: 0x8 }, { Hardness: 0.5 }), {}, 0.4, off)).toEqual(plain({ size: 1.25, flow: 0.51, antiAlias: 0 }));
  });

  it("흐름 보정(StyleFlag에 0x4가 있고 0x1000이 없을 때): 간격 계수가 0.33보다 작으면 흐름에 3 × 계수를 곱한다", () => {
    const corrected = (StyleFlag: number, AutoIntervalType: number, values: Values = {}, size = 10): Stamped => stampOf(styleOf({ StyleFlag, AutoIntervalType }, values), {}, size);
    expect(corrected(0x4, 2)).toEqual(plain({ flow: 3 * 0.08 * 1, step: 2 * (10 * 0.08) }));
    expect(corrected(0x4, 1)).toEqual(plain({ flow: 3 * 0.12 * 1, step: 2 * (10 * 0.12) }));
    expect(corrected(0x4, 0, { IntervalBase: 0.32 })).toEqual(plain({ flow: 3 * 0.32 * 1, step: 2 * (10 * 0.32) }));
    // 계수가 0.33 이상이면 그대로다.
    expect(corrected(0x4, 0, { IntervalBase: 0.33 })).toEqual(plain({ step: 2 * (10 * 0.33) }));
    expect(corrected(0x4, 0, { IntervalBase: 0.5 })).toEqual(plain({ step: 10 }));
    // 0x4가 없거나 0x1000이 있으면 보정하지 않는다.
    expect(corrected(0, 2)).toEqual(plain({ step: 2 * (10 * 0.08) }));
    expect(corrected(0x1000, 2)).toEqual(plain({ step: 2 * (10 * 0.08) }));
    expect(corrected(0x1004, 2)).toEqual(plain({ step: 2 * (10 * 0.08) }));
    // 종류 4·5의 계수는 1이다.
    expect(corrected(0x4, 4)).toEqual(PLAIN);
    expect(corrected(0x4, 5, { Hardness: 0.5 })).toEqual(plain({ size: 12.5, step: 1 }));
  });

  it("거리가 하한으로 올라가면 계수도 하한 × 0.5 ÷ 크기로 바뀐다", () => {
    // 크기 2, 종류 2: 2 × 2 × 0.08 = 0.32가 하한 1로 올라가고 계수는 0.25가 된다.
    expect(stampOf(styleOf({ StyleFlag: 0x4, AutoIntervalType: 2 }), {}, 2)).toEqual(plain({ size: 2, flow: 0.75 }));
    // 크기 0.05: 바탕은 0.1이고 계수는 1 × 0.5 ÷ 0.1 = 5라 보정이 없다. 크기는 흐름으로 바뀐다.
    expect(stampOf(styleOf({ StyleFlag: 0x4, AutoIntervalType: 2 }), {}, 0.05)).toEqual(plain({ size: 1, flow: 0.05 }));
    // "센다"가 거짓이라 0.25로 눌린 계수도 보정에 쓴다.
    const counted = styleOf({ StyleFlag: 0x8004, AutoIntervalType: 0 }, { IntervalBase: 0.5 });
    expect(stampOf(counted, {}, 10, { advance: false })).toEqual(plain({ flow: 0.75, step: 5 }));
    expect(stampOf(counted)).toEqual(plain({ step: 10 }));
  });

  it("흐름 보정은 두께가 1보다 작으면 흐름을 두께로 나눈다", () => {
    const thin = (StyleFlag: number, FlowBase: number, ThicknessBase = 0.5): Stamped =>
      stampOf(styleOf({ StyleFlag, AutoIntervalType: 0 }, { FlowBase, ThicknessBase, IntervalBase: 0.5 }, { FlowEffector: effect(0x1), ThicknessEffector: effect(0x1) }));
    expect(thin(0x4, 0.3)).toEqual(plain({ flow: 0.6, thickness: 0.5, step: 10 }));
    expect(thin(0x4, 0.9)).toEqual(plain({ thickness: 0.5, step: 10 }));
    expect(thin(0x1004, 0.3)).toEqual(plain({ flow: 0.3, thickness: 0.5, step: 10 }));
    expect(thin(0x4, 0.3, 2)).toEqual(plain({ flow: 0.3, thickness: 2, step: 10 }));
    // 계수 보정과 함께: 종류 2, 두께 0.5 → 계수 0.5 × 0.08 = 0.04, 거리 0.8, 흐름 3 × 0.04 × 0.3 ÷ 0.5.
    const both = stampOf(styleOf({ StyleFlag: 0x4, AutoIntervalType: 2 }, { FlowBase: 0.3, ThicknessBase: 0.5 }, { FlowEffector: effect(0x1), ThicknessEffector: effect(0x1) }));
    expect(both).toEqual(plain({ flow: (3 * (0.5 * 0.08) * 0.3) / 0.5, thickness: 0.5, step: 2 * (10 * (0.5 * 0.08)) }));
  });

  it("크기가 1보다 작은 찍기는 흐름 보정이 걸리지 않는다(계수가 0.5보다 크고 두께가 1 이상이라서)", () => {
    // 크기 0.4, 종류 0, 계수 0.3: 거리 2 × 0.4 × 0.3 = 0.24가 하한 1로 올라가 계수는 0.5 ÷ 0.4 = 1.25가 된다. 흐름은 크기 하한의 0.4뿐이다.
    expect(stampOf(styleOf({ StyleFlag: 0x4, AutoIntervalType: 0 }, { IntervalBase: 0.3 }), {}, 0.4)).toEqual(plain({ size: 1, flow: 0.4 }));
    // 크기 0.4, 계수 30: 거리 24, 계수 그대로다.
    expect(stampOf(styleOf({ StyleFlag: 0x4, AutoIntervalType: 0 }, { IntervalBase: 30 }), {}, 0.4)).toEqual(plain({ size: 1, flow: 0.4, step: 2 * (0.4 * 30) }));
    // 크기 0.8, 종류 4(계수 1), 두께 0.5: 두께가 1로 올라가 나누지 않는다.
    const thin = stampOf(styleOf({ StyleFlag: 0x4 }, { ThicknessBase: 0.5 }, { ThicknessEffector: effect(0x1) }), {}, 0.8);
    expect(thin).toEqual(plain({ size: 1, flow: 0.8, thickness: 1 }));
  });
});

describe("clipBrushStamp: 종이 질감 농도", () => {
  const textured = (TextureFlag: number, effector: ClipBrushEffector, TextureDensityBase = 0.8, integers: Integers = {}): Stamped =>
    stampOf(styleOf({ TextureFlag, ...integers }, { TextureDensityBase, SpraySizeBase: 10 }, { TextureDensityEffector: effector }), HALF);

  it("TextureFlag에 0x1과 0x10이 모두 있을 때만 값이 있다", () => {
    for (const flag of [0, 0x1, 0x10, 0x20, 0x21, 0x30, 0xffffffee | 0]) expect(textured(flag, PRESSURE), String(flag)).toEqual(PLAIN);
    expect(textured(0x11, PRESSURE)).toEqual(plain({ textureDensity: 0.5 }));
    expect(textured(0x1f, PRESSURE)).toEqual(plain({ textureDensity: 0.5 }));
  });

  it("0x20이 있거나 효과의 비트가 0x1뿐이면 TextureDensityBase 그대로다(1로 누르지 않고 난수도 쓰지 않는다)", () => {
    expect(textured(0x31, effect(0x91, { pressureMin: 0.25, randomMin: 0.5 }))).toEqual(plain({ textureDensity: 0.8 }));
    expect(textured(0x31, PRESSURE, 1.5)).toEqual(plain({ textureDensity: 1.5 }));
    expect(textured(0x11, effect(0x1, { pressureMin: 0.25 }))).toEqual(plain({ textureDensity: 0.8 }));
    expect(textured(0x11, effect(0x1), 1.5)).toEqual(plain({ textureDensity: 1.5 }));
  });

  it("아니면 효과를 건 값을 1로 누른다(0x1을 보지 않는다. NaN은 그대로)", () => {
    expect(textured(0x11, NO_EFFECT)).toEqual(plain({ textureDensity: 0.8 }));
    expect(textured(0x11, NO_EFFECT, 1.5)).toEqual(plain({ textureDensity: 1 }));
    expect(textured(0x11, effect(0x10, { pressureMin: 0.25 }))).toEqual(plain({ textureDensity: 0.5 }));
    expect(textured(0x11, PRESSURE, 4)).toEqual(plain({ textureDensity: 1 }));
    expect(textured(0x11, PRESSURE, Number.NaN)).toEqual(plain({ textureDensity: Number.NaN }));
    const { values, state } = draws(1, 1);
    expect(textured(0x11, RANDOM)).toEqual(plain({ textureDensity: 0.8 * (0.5 * draw(values, 0) + 0.5), state }));
    expect(textured(0x11, RANDOM, 0.8, { SprayFlag: 1 })).toEqual(plain({ textureDensity: 0.8 }));
  });
});

describe("clipBrushStamp: 끝 모양 고르기", () => {
  interface Call {
    readonly state: number;
    readonly advance: boolean;
  }
  /** 부른 때의 난수 상태와 "센다" 값을 적고, 난수를 `count`번 쓴 뒤 `choice`를 돌려주는 끝 모양 고르기. */
  const chooser = (calls: Call[], choice: ClipBrushTipChoice, count = 0): NonNullable<ClipBrushStampOptions["chooseTip"]> => {
    return (random, advance) => {
      calls.push({ state: random.state, advance });
      for (let index = 0; index < count; index += 1) nextClipBrushRandom(random);
      return choice;
    };
  };
  const tipped = (integers: Integers, choice: ClipBrushTipChoice, options: ClipBrushStampOptions = {}, calls: Call[] = []): Stamped =>
    stampOf(styleOf({ StyleFlag: 0x10, RotationEffector: 0x1, ...integers }, { RotationBase: 200, SpraySizeBase: 10 }), {}, 10, { chooseTip: chooser(calls, choice), ...options });

  it("끝 모양 그림이고 스프레이가 아닐 때만 한 번 부른다", () => {
    const calls: Call[] = [];
    expect(tipped({}, { flip: false }, {}, calls)).toEqual(plain({ rotation: 200 }));
    expect(calls).toEqual([{ state: 1, advance: true }]);
    const spray: Call[] = [];
    expect(tipped({ SprayFlag: 1 }, { flip: true, mirror: true, end: true }, {}, spray)).toEqual(plain({ rotation: 200 }));
    expect(spray).toEqual([]);
    const noImage: Call[] = [];
    expect(tipped({ StyleFlag: 0 }, { flip: true, mirror: true, end: true }, {}, noImage)).toEqual(plain({ rotation: 200 }));
    expect(noImage).toEqual([]);
  });

  it("세로 뒤집기면 회전에 180을 더한다(회전을 쓰지 않는 설정은 0 그대로)", () => {
    expect(tipped({}, { flip: true })).toEqual(plain({ rotation: 20 }));
    expect(tipped({ RotationEffector: 0 }, { flip: true })).toEqual(PLAIN);
  });

  it("좌우 뒤집기(mirror)는 계산에 쓰지 않고 그대로 싣는다", () => {
    expect(tipped({}, { flip: false, mirror: true })).toEqual(plain({ rotation: 200, mirror: true }));
    expect(tipped({}, { flip: true, mirror: true })).toEqual(plain({ rotation: 20, mirror: true }));
    expect(tipped({}, { flip: true, mirror: false })).toEqual(plain({ rotation: 20 }));
  });

  it("\"끝\"이면 뒤집기를 버리고 tipEnded를 참으로 싣는다(값은 끝까지 계산한다)", () => {
    expect(tipped({}, { flip: true, mirror: true, end: true })).toEqual(plain({ rotation: 200, tipEnded: true }));
    expect(tipped({}, { flip: false, end: true })).toEqual(plain({ rotation: 200, tipEnded: true }));
    expect(tipped({}, { flip: true, mirror: true, end: false })).toEqual(plain({ rotation: 20, mirror: true }));
    // "끝"이어도 뒤의 계산은 난수를 쓴다.
    const { values, state } = draws(1, 3);
    const ended = stampOf(styleOf({ StyleFlag: 0x10, RotationEffector: 0x81 }, { RotationBase: 180 }, { OpacityEffector: RANDOM }), {}, 10, { chooseTip: chooser([], { flip: true, end: true }, 1) });
    expect(ended).toEqual(plain({ rotation: 180 + (draw(values, 1) - 0.5) * 360, opacity: 0.5 * draw(values, 2) + 0.5, tipEnded: true, state }));
  });

  it("\"센다\" 값을 넘긴다: StyleFlag 0x8000이 있는 설정만 advance를 보고, 없으면 늘 참이다", () => {
    const seen = (StyleFlag: number, options: ClipBrushStampOptions): boolean[] => {
      const calls: Call[] = [];
      tipped({ StyleFlag }, { flip: false }, options, calls);
      return calls.map((call) => call.advance);
    };
    expect(seen(0x8010, { advance: false })).toEqual([false]);
    expect(seen(0x8010, { advance: true })).toEqual([true]);
    expect(seen(0x8010, {})).toEqual([true]);
    expect(seen(0x10, { advance: false })).toEqual([true]);
    expect(seen(0x1c610, { advance: false })).toEqual([false]);
  });
});

describe("clipBrushStamp: 난수를 쓰는 차례", () => {
  const randomEffectors: Effectors = {
    SizeEffector: RANDOM,
    SpraySizeEffector: RANDOM,
    ThicknessEffector: RANDOM,
    IntervalEffector: RANDOM,
    OpacityEffector: RANDOM,
    FlowEffector: RANDOM,
    TextureDensityEffector: RANDOM,
    // 이 계산이 쓰지 않는 칸의 난수 비트는 난수를 쓰지 않는다.
    MixColorEffector: RANDOM,
    SubColorEffector: RANDOM,
    SprayDensityEffector: RANDOM,
  };
  const integers: Integers = { StyleFlag: 0x10, AutoIntervalType: 0, RotationEffector: 0x81, TextureFlag: 0x11 };

  it("크기 → 끝 모양 고르기 → 회전 → 두께 → 간격 → 불투명도 → 흐름 → 종이 질감 농도", () => {
    const { values, state } = draws(7, 8);
    const term = (index: number): number => 0.5 * draw(values, index) + 0.5;
    const seen: number[] = [];
    const chooseTip = (random: { state: number }): ClipBrushTipChoice => {
      seen.push(random.state);
      nextClipBrushRandom(random);
      return { flip: false };
    };
    const result = stampOf(styleOf(integers, { RotationBase: 180 }, randomEffectors), {}, 10, { chooseTip }, 7);
    const size = 10 * term(0);
    expect(seen).toEqual([draws(7, 1).state]);
    expect(result).toEqual(
      plain({
        size,
        rotation: 180 + (draw(values, 2) - 0.5) * 360,
        thickness: term(3),
        step: 2 * (size * term(4)),
        opacity: term(5),
        flow: term(6),
        textureDensity: term(7),
        state,
      }),
    );
  });

  it("스프레이 설정은 회전의 난수만 쓴다", () => {
    const { values, state } = draws(7, 1);
    const result = stampOf(styleOf({ ...integers, SprayFlag: 1 }, { RotationBase: 180 }, randomEffectors), {}, 10, {}, 7);
    expect(result).toEqual(plain({ size: 1, rotation: 180 + (draw(values, 0) - 0.5) * 360, step: 2, textureDensity: 1, state }));
  });

  it("난수를 쓰지 않는 설정은 상태를 바꾸지 않는다", () => {
    expect(stampOf(styleOf({ ...integers, RotationEffector: 0x1 }, {}, { SizeEffector: PRESSURE }), HALF, 10, { chooseTip: noFlip }, 0xdeadbeef).state).toBe(0xdeadbeef);
  });
});

describe("clipBrushLineDirection: 라디안을 도로 바꾸는 상수", () => {
  it("CSP의 상수 57.29577951308232를 곱한 값이 비트까지 같다", () => {
    // atan(1)은 π/4를 반올림한 0.7853981633974483이고, 상수를 곱하면 정확히 45가 된다.
    expect(clipBrushLineDirection(1, 1)).toBe(45);
    expect(clipBrushLineDirection(-1, 1)).toBe(135);
    expect(clipBrushLineDirection(-1, -1)).toBe(225);
    expect(clipBrushLineDirection(1, -1)).toBe(315);
    expect(clipBrushLineDirection(2, 1)).toBe(26.56505117707799);
    expect(clipBrushLineDirection(4, 3)).toBe(36.86989764584402);
  });
});

describe("clipBrushStamp: 점의 배율을 바로 쓰는 구간의 난수 항", () => {
  // 상태 1의 첫 난수는 16857 ÷ 32768이다.
  const first = 16857 / 32768;

  it("directSize의 난수 항은 (1 − 최소) × 난수 + 최소이고 최소는 f32로 읽은 값이다", () => {
    // 최소 0.25: 0.75 × 난수 + 0.25
    const quarter = effect(0x91, { pressureMin: 0.25, randomMin: 0.25 });
    expect(stampOf(styleOf({}, {}, { SizeEffector: quarter }), { ...HALF, directSize: true })).toEqual(plain({ size: 10 * (0.75 * first + 0.25), state: draws(1, 1).state }));
    // 최소 0.1은 f32로 0.10000000149011612다.
    const tenth = effect(0x81, { randomMin: 0.1 });
    expect(stampOf(styleOf({}, {}, { SizeEffector: tenth }), { directSize: true })).toEqual(
      plain({ size: 10 * ((1 - 0.10000000149011612) * first + 0.10000000149011612), state: draws(1, 1).state }),
    );
    // 계산 차례도 CSP와 같다. (1 − 최소) × 난수 + 최소와 (1 − 난수) × 최소 + 난수는 수학으로는 같아 대개 마지막 자리까지 같지만,
    // 최소가 아주 작으면 갈리는 값이 있다(이 난수에서 최소가 f32 1e-12 = 9.999999960041972e-13이면 갈린다).
    const tiny = effect(0x81, { randomMin: 1e-12 });
    expect(stampOf(styleOf({}, {}, { SizeEffector: tiny }), { directSize: true })).toEqual(
      plain({ size: 10 * ((1 - 9.999999960041972e-13) * first + 9.999999960041972e-13), state: draws(1, 1).state }),
    );
    expect(10 * ((1 - 9.999999960041972e-13) * first + 9.999999960041972e-13)).not.toBe(10 * ((1 - first) * 9.999999960041972e-13 + first));
  });

  it("directFlow의 난수 항도 같은 식이다", () => {
    const tenth = effect(0x81, { randomMin: 0.1 });
    const result = stampOf(styleOf({}, { FlowBase: 0.8 }, { FlowEffector: tenth }), { directFlow: true });
    expect(result).toEqual(plain({ flow: 0.8 * ((1 - 0.10000000149011612) * first + 0.10000000149011612), state: draws(1, 1).state }));
  });
});

describe("clipBrushStamp: 부드러운 끝의 안티에일리어싱 판정", () => {
  it("판정은 점의 폭 배율을 곱한 크기로 한다", () => {
    // 크기 100 × 폭 0.5 = 50: (1 − 0.5) × 50 = 25는 25보다 크지 않으므로 끄지 않는다.
    expect(stampOf(styleOf({}, { Hardness: 0.5 }), { width: 0.5 }, 100)).toEqual(plain({ size: 62.5, step: 6.25 }));
    // 크기 20 × 폭 3 = 60: (1 − 0.5) × 60 = 30은 25보다 크므로 끈다.
    expect(stampOf(styleOf({}, { Hardness: 0.5 }), { width: 3 }, 20)).toEqual(plain({ size: 75, step: 7.5, antiAlias: 0 }));
  });

  it("크기가 NaN이면 두 비교가 모두 거짓이라 끄지 않는다", () => {
    expect(stampOf(styleOf({}, { Hardness: 0.5 }), {}, Number.NaN)).toEqual(plain({ size: Number.NaN }));
  });
});

describe("clipBrushStamp: 두께와 간격의 경계", () => {
  const on = effect(0x1);
  const spacedB = (AutoIntervalType: number, values: Values = {}, size = 10, effectors: Effectors = {}, options: ClipBrushStampOptions = {}, integers: Integers = {}): Stamped =>
    stampOf(styleOf({ AutoIntervalType, ...integers }, values, effectors), HALF, size, options);

  it("0x1뿐인지는 비트 칸이 1과 같은지로 본다: 1보다 작은 수는 0x1뿐이 아니라 효과를 건다", () => {
    // −(2^32 − 0x11)은 1보다 작고, 비트를 볼 때 쓰는 낮은 32비트는 0x11(필압)이다. 필압 0.5에서 0.4 × 0.625 = 0.25.
    const signed = effect(-(2 ** 32 - 0x11), { pressureMin: 0.25 });
    expect(stampOf(styleOf({}, { ThicknessBase: 0.4 }, { ThicknessEffector: signed }), HALF)).toEqual(plain({ thickness: 0.25 }));
  });

  it("두께 하한은 크기 × 두께가 1보다 작을 때만 건다(곱이 반올림으로 정확히 1이면 두께는 그대로다)", () => {
    // 3 × 0.33333333333333337은 배정밀도로 정확히 1이다. 1 ÷ 3(0.3333333333333333)로 바꾸지 않는다.
    expect(stampOf(styleOf({}, { ThicknessBase: 0.33333333333333337 }, { ThicknessEffector: on }), {}, 3)).toEqual(plain({ size: 3, thickness: 0.33333333333333337 }));
  });

  it("종류 4·5: (1 − 굳기) × 크기가 정확히 4면 거리 1이다(5의 IntervalBase 제한도 걸지 않는다)", () => {
    expect(spacedB(4, { Hardness: 0.5 }, 8)).toEqual(plain({ size: 10 }));
    expect(spacedB(5, { Hardness: 0.5, IntervalBase: 0.5 }, 8)).toEqual(plain({ size: 10 }));
  });

  it("종류 4·5: 굳은 끝의 무한대 크기는 (1 − 1) × ∞가 NaN이라 거리 1이고, 종류 5의 IntervalBase가 NaN이면 제한하지 않는다", () => {
    expect(spacedB(4, {}, Number.POSITIVE_INFINITY)).toEqual(plain({ size: Number.POSITIVE_INFINITY }));
    expect(spacedB(5, {}, Number.POSITIVE_INFINITY)).toEqual(plain({ size: Number.POSITIVE_INFINITY }));
    // (1 − 0.5) × 10 = 5 > 4: 거리 5 × 0.25 = 1.25. NaN과의 비교는 거짓이라 그대로다.
    expect(spacedB(5, { Hardness: 0.5, IntervalBase: Number.NaN })).toEqual(plain({ size: 12.5, step: 1.25 }));
  });

  it("굳기 반영은 굳기가 0.2보다 크면 그 굳기를 쓴다(0.22)", () => {
    expect(spacedB(2, { Hardness: 0.22 })).toEqual(plain({ size: 10 * (0.22 * -0.5 + 1.5), step: 2 * (10 * ((0.22 * -2.5 + 3.5) * 0.08)) }));
  });

  it("두께가 NaN이면 계수에 두께를 반영하지 않고 거리 하한은 1이다", () => {
    const nan = { ThicknessEffector: on };
    // 계수 0.08, 거리 2 × 10 × 0.08 = 1.6.
    expect(spacedB(2, { ThicknessBase: Number.NaN }, 10, nan)).toEqual(plain({ thickness: Number.NaN, step: 2 * (10 * 0.08) }));
    // 거리 2 × 2 × 0.08 = 0.32는 하한 1로 올라간다(두께 NaN은 1보다 작지 않다).
    expect(spacedB(2, { ThicknessBase: Number.NaN }, 2, nan)).toEqual(plain({ size: 2, thickness: Number.NaN, step: 1 }));
  });

  it("간격 계수나 크기가 NaN이면 거리도 NaN이다(0.25 누르기·바탕 0.1·하한 1을 모두 그대로 지나간다)", () => {
    expect(spacedB(0, { IntervalBase: Number.NaN })).toEqual(plain({ step: Number.NaN }));
    expect(spacedB(0, { IntervalBase: Number.NaN }, 10, {}, { advance: false }, { StyleFlag: 0x8000 })).toEqual(plain({ step: Number.NaN }));
    expect(spacedB(2, {}, Number.NaN)).toEqual(plain({ size: Number.NaN, step: Number.NaN }));
  });

  it("거리가 반올림으로 정확히 하한과 같으면 계수를 다시 쓰지 않는다", () => {
    // 2 × (9 × 0.05555555555555556)은 정확히 1이다. 계수는 0.5 ÷ 9(0.05555555555555555)로 바뀌지 않고 흐름 보정에 그대로 쓰인다.
    const style = styleOf({ StyleFlag: 0x4, AutoIntervalType: 0 }, { IntervalBase: 0.05555555555555556 });
    expect(stampOf(style, {}, 9)).toEqual(plain({ size: 9, flow: 3 * 0.05555555555555556, step: 1 }));
  });

  it("계수를 다시 쓸 때는 크기가 아니라 바탕 max(크기, 0.1)로 나눈다(음수 크기)", () => {
    // 크기 −2: 바탕 0.1, 거리 2 × 0.1 × 0.08 = 0.016 → 1, 계수 1 × 0.5 ÷ 0.1 = 5라 보정이 없다. 흐름은 크기 하한에서 −2가 된다.
    expect(stampOf(styleOf({ StyleFlag: 0x4, AutoIntervalType: 2 }), {}, -2)).toEqual(plain({ size: 1, flow: -2, step: 1 }));
  });
});

// ---------------------------------------------------------------------------
// 따로 옮긴 구현과의 대조
// ---------------------------------------------------------------------------

/**
 * 효과 한 칸: [비트, 필압 최소, 기울기 최소, 기울기 최대, 속도 최소, 난수 최소, 입출 최소]. 뒤쪽의 기본값(0, 기울기 최대는 1)은 생략한다. 그래프는
 * 모두 입력을 그대로 내는 직선(`IDENTITY`)이다.
 */
type ReferenceEffect = readonly [flags: number, pressureMin?: number, tiltMin?: number, tiltMax?: number, velocityMin?: number, randomMin?: number, fadeMin?: number];

interface ReferenceCase {
  /** 정수 열과 실수 열. 적지 않은 열은 CSP의 기본값이다(`AutoIntervalType`은 2). */
  readonly i: Integers;
  readonly v: Values;
  readonly e: Partial<Record<ClipBrushEffectorColumn, ReferenceEffect>>;
  readonly p: Partial<ClipBrushStampPoint>;
  readonly size: number;
  readonly state: number;
  /** [antiAliasOff, advance, 끝 모양 고르기가 쓰는 난수 횟수, 세로 뒤집기]. */
  readonly o: readonly [number, number, number, number];
  /** [크기, 불투명도, 흐름, 두께, 회전, 거리, 안티에일리어싱, 종이 질감 농도, 계산 뒤의 난수 상태]. */
  readonly want: readonly number[];
}

/**
 * 기대값은 CSP 5.1.5의 찍기 계산을 이 모듈과 따로 옮긴 Python 배정밀도 구현으로 구했다(R1. 그 구현은 판독기 코드와 설계 문서의 식을 보지 않고
 * 만들었다). 정해 둔 값 모음에서 무작위로 만든 후보 3,000건이 모두 이 모듈과 비트까지 같았고, 그 가운데 갈래(간격 종류, 스프레이, 끝 모양, 부드러운
 * 끝, 회전 비트, 하한, 흐름 보정, 종이 질감)를 고르게 밟는 32건을 실었다.
 */
const REFERENCE: readonly ReferenceCase[] = [
  {
    i: { StyleFlag: 0x9018, AntiAlias: 2, AutoIntervalType: 1, RotationEffector: 0xf1, TextureFlag: 0x31 }, v: { Hardness: 0.5, ThicknessBase: 0.5, RotationRandom: 0.5, FlowBase: 0.5, SpraySizeBase: 40, TextureDensityBase: 0.8 },
    e: { SpraySizeEffector: [0x91, 0.5, 0, 1, 0, 0.5], ThicknessEffector: [0x1f1, 0.25, 0.5, 1, 0, 0.1], IntervalEffector: [0x1f1, 0.25, 0.5, 1, 0.5, 0.25], OpacityEffector: [0x91, 0.5, 0, 1, 0, 0.75], FlowEffector: [0x21, 0, 0.1], TextureDensityEffector: [0x1] },
    p: { pressure: 0.2, tilt: 1, velocity: 0.4, angle: 45, direction: 90, opacity: 0.5, directSize: true, directFlow: true }, size: 300, state: 3368254794, o: [0, 1, 2, 0],
    want: [300, 0.5883499145507812, 0.25, 0.019098388772708863, 343.740234375, 1.3750839916350381, 2, 0.8, 4128192365],
  },
  {
    i: { StyleFlag: 0x8004, AutoIntervalType: 0, TextureFlag: 0x11 }, v: { Hardness: 0.05, IntervalBase: 0.1, RotationRandom: 0.5, FlowBase: 1.7, TextureDensityBase: 1.4 },
    e: { SizeEffector: [0x31, 0.25, 0.1, 0.75], SpraySizeEffector: [0x11, 0.75], ThicknessEffector: [0x91, 0.25, 0, 1, 0, 0.75], IntervalEffector: [0x11], FlowEffector: [0x1f0, 0.1, 0.1, 0.5, 0.1, 0.25, 0.5], TextureDensityEffector: [0x1f0, 0.1, 0.75, 0.5, 0.5, 0.1] },
    p: { pressure: 0.9, tilt: 1, velocity: 0, fade: 0.6, angle: 45, direction: 90, directFlow: true }, size: 12.5, state: 189359125, o: [1, 0, 0, 0],
    want: [12.791015243798029, 1, 0.30621291522509686, 0.8817394256591797, 0, 1.5609374534804377, 0, 0.1903809256305098, 4286054047],
  },
  {
    i: { StyleFlag: 0x105c, AntiAlias: 1, AutoIntervalType: 3, RotationEffector: 0x41, TextureFlag: 0x1 }, v: { IntervalBase: 0.05, ThicknessBase: 0.3, RotationBase: 359.5, RotationRandom: 0.5, FlowBase: 1.7, SpraySizeBase: 0.3, TextureDensityBase: 1.4 },
    e: { SizeEffector: [0x91, 0.5, 0, 1, 0, 0.5], SpraySizeEffector: [0x80, 0, 0, 1, 0, 0.75], ThicknessEffector: [0x101], FlowEffector: [0x31, 0.75, 0.75, 0.5] },
    p: { pressure: 0.9, tilt: 0, velocity: 0.4, angle: 200, direction: 271.5, opacity: 0.2, directSize: true }, size: 40, state: 2759133683, o: [0, 1, 1, 1],
    want: [23.106689453125, 1, 0.248625, 0.3, 91, 0.554560546875, 1, 0, 1185059501],
  },
  {
    i: { StyleFlag: 0xc, AntiAlias: 1, AutoIntervalType: 5, RotationEffector: 0x81, SprayFlag: 0x1 }, v: { IntervalBase: 0.33, ThicknessBase: 0.05, RotationBase: -45, RotationRandom: 0.5, FlowBase: 0.1 },
    e: { SizeEffector: [0x1f1, 0, 0.5, 0.75, 0.5, 0.25], SpraySizeEffector: [0x31, 0.75, 0.1], ThicknessEffector: [0x31, 0.25, 0.5], OpacityEffector: [0x21, 0, 0.75, 0.5], TextureDensityEffector: [0x80, 0, 0, 1, 0, 0.25] },
    p: { pressure: 0.5, tilt: 0.6, velocity: 0, angle: 45, direction: 271.5, opacity: 0.5, directSize: true, directFlow: true }, size: 300, state: 1277073119, o: [0, 0, 2, 0],
    want: [1, 0.6, 0.5599999887868762, 1, 239.8260498046875, 1, 1, 0, 176883066],
  },
  {
    i: { StyleFlag: 0x54, AntiAlias: 1, AutoIntervalType: 2, RotationEffector: 0x81, TextureFlag: 0x31 }, v: { RotationBase: 359.5, RotationRandom: 0.5, TextureDensityBase: 1.4 },
    e: { SizeEffector: [0x101, 0, 0, 1, 0, 0, 0.75], SpraySizeEffector: [0x1f0, 0.75, 0.25, 0.5, 0.1, 0.25, 0.1], ThicknessEffector: [0x81, 0, 0, 1, 0, 0.5], OpacityEffector: [0x1f1, 0.75, 0.5, 0.5, 0.1, 0.1, 0.1] },
    p: { pressure: 0.9, tilt: 0.6, velocity: 1, direction: 90 }, size: 60, state: 1884805860, o: [1, 0, 0, 1],
    want: [60, 0.24505474130717458, 0.24000000000000002, 0.6986846923828125, 194.28759765625, 6.7073730468749995, 0, 1.4, 960870037],
  },
  {
    i: { StyleFlag: 0x48, AutoIntervalType: 5, RotationEffector: 0x21 }, v: { Hardness: 0.05, IntervalBase: 0.3, RotationBase: 1000.25, RotationRandom: 0.25, FlowBase: 1.7 },
    e: { SizeEffector: [0x101, 0, 0, 1, 0, 0, 0.1], ThicknessEffector: [0x81, 0, 0, 1, 0, 0.1], IntervalEffector: [0x41, 0, 0, 1, 0.1], OpacityEffector: [0x91, 0.75, 0, 1, 0, 0.5], TextureDensityEffector: [0x1f1, 0.1, 0, 0.75, 0, 0.1] },
    p: { pressure: 0.2, tilt: 0.6, velocity: 0, fade: 0.25, angle: 45, directSize: true }, size: 300, state: 2708064723, o: [0, 1, 1, 1],
    want: [442.5, 0.7443603515625, 1, 0.33768921008095276, 325.25, 0.3, 0, 0, 1848771981],
  },
  {
    i: { StyleFlag: 0x8008, AntiAlias: 3, AutoIntervalType: 0, RotationEffector: 0xc1, TextureFlag: 0x1 }, v: { IntervalBase: 0.3, ThicknessBase: 0.5, RotationBase: -45, RotationRandom: 0.25, TextureDensityBase: 1.4 },
    e: { ThicknessEffector: [0x21, 0, 0.75, 0.5], IntervalEffector: [0x1f1, 0, 0, 0.5, 0.25, 0.1, 0.25], OpacityEffector: [0x31, 0.75, 0, 0.5], FlowEffector: [0x91, 0.25, 0, 1, 0, 0.25] },
    p: { pressure: 0.9, tilt: 0, velocity: 0, angle: 359, direction: 90, width: 0.5, opacity: 0.2, directSize: true }, size: 8, state: 2187840442, o: [0, 0, 2, 0],
    want: [4, 0, 0.1285227203369141, 0.375, 80.29632568359375, 0.5, 3, 0, 1273374179],
  },
  {
    i: { StyleFlag: 0x800c, AutoIntervalType: 4, RotationEffector: 0x1, TextureFlag: 0x11 }, v: { IntervalBase: 0.05, RotationBase: 720, TextureDensityBase: 1.4 },
    e: { SizeEffector: [0x1f1, 0, 0.5, 0.75, 0.1], IntervalEffector: [0x1f1, 0.25, 0.25, 1, 0.5, 0.1, 0.25], OpacityEffector: [0x101, 0, 0, 1, 0, 0, 0.75], FlowEffector: [0x80, 0, 0, 1, 0, 0.75] },
    p: { pressure: 1, tilt: 1, velocity: 0, fade: 0.25, angle: 45, direction: 90, width: 2 }, size: 60, state: 2135997872, o: [1, 0, 0, 1],
    want: [0.9381637713039481, 0.8125, 1, 1, 360, 1, 0, 1, 895433335],
  },
  {
    i: { StyleFlag: 0x8014, AutoIntervalType: 4, RotationEffector: 0xc1, TextureFlag: 0x11 }, v: { IntervalBase: 2.5, ThicknessBase: 0.5, RotationBase: 359.5, RotationRandom: 0.25, FlowBase: 0.1, SpraySizeBase: 40, TextureDensityBase: 0.8 },
    e: { SizeEffector: [0x21, 0, 0.75, 0.5], SpraySizeEffector: [0x81, 0, 0, 1, 0, 0.25], ThicknessEffector: [0x11, 0.75], TextureDensityEffector: [0x101] },
    p: { pressure: 1, tilt: 0, velocity: 1, angle: 200, direction: 90, opacity: 0.2, directFlow: true }, size: 0.75, state: 3258634320, o: [0, 1, 2, 1],
    want: [1, 1, 0.5625, 1, 247.494384765625, 1, 2, 0.8, 2696186865],
  },
  {
    i: { StyleFlag: 0x1048, RotationEffector: 0x91, SprayFlag: 0x1 }, v: { Hardness: 0.2, ThicknessBase: 0.3, RotationBase: 720, RotationRandom: 0.25, FlowBase: 0.5, SpraySizeBase: 5, TextureDensityBase: 0.8 },
    e: { SizeEffector: [0x11], ThicknessEffector: [0x1f1, 0, 0.5, 0.75, 0.5, 0.1], IntervalEffector: [0x101, 0, 0, 1, 0, 0, 0.25], OpacityEffector: [0x80, 0, 0, 1, 0, 0.1], FlowEffector: [0x1] },
    p: { pressure: 0.2, tilt: 0.3, velocity: 1, angle: 45, direction: 271.5, opacity: 0.2, directFlow: true }, size: 12.5, state: 4227208134, o: [0, 1, 1, 1],
    want: [7, 1, 0.1, 0.2, 58.36761474609375, 0.5, 2, 0, 3540227541],
  },
  {
    i: { StyleFlag: 0x105c, AutoIntervalType: 1, RotationEffector: 0x11 }, v: { IntervalBase: 0.5, ThicknessBase: 0.5, RotationBase: 350, FlowBase: 0.8 },
    e: { SizeEffector: [0x1], SpraySizeEffector: [0x1], ThicknessEffector: [0x101], FlowEffector: [0x21] },
    p: { pressure: 0.9, tilt: 1, velocity: 0, direction: 271.5, width: 0.08, opacity: 0.5 }, size: 3.5, state: 599148282, o: [1, 0, 1, 1],
    want: [0.51, 1, 0.4, 1, 170, 1, 0, 0, 497761017],
  },
  {
    i: { StyleFlag: 0x1008, AntiAlias: 3, AutoIntervalType: 3, TextureFlag: 0x31 }, v: { Hardness: 0.05, RotationBase: 359.5, FlowBase: 1.7, SpraySizeBase: 5, TextureDensityBase: 1.4 },
    e: { SizeEffector: [0x101], ThicknessEffector: [0x41, 0, 0, 1, 0.25], OpacityEffector: [0x1], FlowEffector: [0x1], TextureDensityEffector: [0x1f0, 0.1, 0.25, 0.75, 0, 0.25, 0.25] },
    p: { pressure: 0.9, tilt: 0.3, velocity: 0, fade: 0, direction: 90, width: 2, directSize: true, directFlow: true }, size: 8, state: 456449145, o: [0, 1, 2, 0],
    want: [23.6, 1, 1, 0.25, 0, 0.96, 3, 1.4, 456449145],
  },
  {
    i: { StyleFlag: 0x8, AntiAlias: 2, RotationEffector: 0x80, TextureFlag: 0x11 }, v: { Hardness: 0.05, IntervalBase: 0.33, ThicknessBase: 0.8, RotationRandom: 0.5, FlowBase: 0.1, TextureDensityBase: 0.8 },
    e: { SizeEffector: [0x80, 0, 0, 1, 0, 0.25], SpraySizeEffector: [0x101], ThicknessEffector: [0x91, 0.5, 0, 1, 0, 0.25], FlowEffector: [0x1] },
    p: { pressure: 0.5, tilt: 0.6, velocity: 1, fade: 0, angle: 45, opacity: 0.2, directSize: true, directFlow: true }, size: 60, state: 1938863481, o: [0, 1, 2, 0],
    want: [72.19793701171875, 1, 0.020000000000000004, 0.5611907958984376, 0, 13.185133906602859, 0, 0.8, 4109797539],
  },
  {
    i: { StyleFlag: 0x8050, AutoIntervalType: 0, RotationEffector: 0x1, TextureFlag: 0x11 }, v: { IntervalBase: 2.5, RotationBase: 30, RotationRandom: 0.5, FlowBase: 0.5, SpraySizeBase: 40, TextureDensityBase: 1.4 },
    e: { SizeEffector: [0x31, 0.25, 0.5, 0.5], ThicknessEffector: [0x21, 0, 0.25, 0.75], IntervalEffector: [0x1], OpacityEffector: [0x91, 0.5], FlowEffector: [0x101], TextureDensityEffector: [0x1] },
    p: { pressure: 0.9, tilt: 1, velocity: 0.4, angle: 45, direction: 271.5 }, size: 3.5, state: 4020817928, o: [0, 0, 2, 0],
    want: [1.6187500000000001, 0.7430282592773437, 0.5, 0.75, 30, 0.8093750000000001, 2, 1.4, 1679653129],
  },
  {
    i: { StyleFlag: 0x4, AntiAlias: 3, AutoIntervalType: 1, RotationEffector: 0x11, TextureFlag: 0x11 }, v: { IntervalBase: 0.33, RotationBase: 350, RotationRandom: 0.25, FlowBase: 0.5 },
    e: { SizeEffector: [0x101, 0, 0, 1, 0, 0, 0.75], ThicknessEffector: [0x101, 0, 0, 1, 0, 0, 0.5], IntervalEffector: [0x80, 0, 0, 1, 0, 0.25], OpacityEffector: [0x101, 0, 0, 1, 0, 0, 0.25], TextureDensityEffector: [0x31, 0.25, 0.75] },
    p: { pressure: 0.2, tilt: 0, velocity: 0, fade: 0.25, width: 0.5, opacity: 0.5, directFlow: true }, size: 3.5, state: 2852775799, o: [0, 1, 0, 1],
    want: [1.421875, 0.4375, 1, 0.7032967032967034, 350, 0.7032967032967034, 3, 0.30000000000000004, 2852775799],
  },
  {
    i: { StyleFlag: 0, AntiAlias: 1, AutoIntervalType: 3, RotationEffector: 0x91, TextureFlag: 0x31 }, v: { ThicknessBase: 0.5, FlowBase: 0.1, SpraySizeBase: 5, TextureDensityBase: 1.4 },
    e: { SizeEffector: [0x81, 0, 0, 1, 0, 0.1], SpraySizeEffector: [0x1], IntervalEffector: [0x31, 0.75, 0.1, 0.5], OpacityEffector: [0x31, 0, 0, 0.5], TextureDensityEffector: [0x1f1, 0.1, 0.1, 0.5, 0.1, 0.25, 0.1] },
    p: { pressure: 1, tilt: 0.6, velocity: 0.4, angle: 359, direction: 90, width: 0.08, directFlow: true }, size: 2.5, state: 770874125, o: [0, 1, 0, 1],
    want: [1, 0.3, 0.09405883806603015, 1, 344.5859375, 1, 1, 1.4, 3135289943],
  },
  {
    i: { StyleFlag: 0, AntiAlias: 3, AutoIntervalType: 4, RotationEffector: 0x1, SprayFlag: 0x1, TextureFlag: 0x1 }, v: { Hardness: 0.5, ThicknessBase: 0.5, RotationBase: 350, RotationRandom: 0, SpraySizeBase: 40, TextureDensityBase: 0.3 },
    e: { ThicknessEffector: [0x91, 0, 0, 1, 0, 0.25], OpacityEffector: [0x11, 0.5], FlowEffector: [0x1f1, 0, 0.1, 0.5, 0.75, 0.75, 0.75] },
    p: { pressure: 0.5, tilt: 1, velocity: 0, opacity: 0.5, directFlow: true }, size: 12.5, state: 3381178433, o: [0, 1, 0, 0],
    want: [50, 0.75, 0.5, 0.25, 350, 5, 3, 0, 3381178433],
  },
  {
    i: { StyleFlag: 0x800c, AutoIntervalType: 3, RotationEffector: 0xc1, SprayFlag: 0x1, TextureFlag: 0x11 }, v: { Hardness: 0, IntervalBase: 0.3, ThicknessBase: 0.8, RotationBase: 350, FlowBase: 0.5, TextureDensityBase: 1.4 },
    e: { SizeEffector: [0x31, 0, 0.75, 0.5], SpraySizeEffector: [0x80], ThicknessEffector: [0x81, 0, 0, 1, 0, 0.5], IntervalEffector: [0x91, 0, 0, 1, 0, 0.25], OpacityEffector: [0x80, 0, 0, 1, 0, 0.75], FlowEffector: [0x31], TextureDensityEffector: [0x80, 0, 0, 1, 0, 0.25] },
    p: { pressure: 0.2, tilt: 0, velocity: 0.4, fade: 0.25, angle: 359, opacity: 0.2, directFlow: true }, size: 12.5, state: 352041748, o: [1, 0, 0, 1],
    want: [1.5, 1, 0.1, 1, 101.719970703125, 1, 0, 1, 1740215819],
  },
  {
    i: { StyleFlag: 0x901c, AutoIntervalType: 2, RotationEffector: 0x21, TextureFlag: 0x1 }, v: { IntervalBase: 0.05, ThicknessBase: 0.8, RotationBase: 359.5, RotationRandom: 0.25, FlowBase: 0.1, SpraySizeBase: 40, TextureDensityBase: 0.8 },
    e: { SpraySizeEffector: [0x1], ThicknessEffector: [0x81], IntervalEffector: [0x1f1, 0.1, 0.5, 0.75, 0.25, 0.5, 0.75], FlowEffector: [0x1], TextureDensityEffector: [0x1] },
    p: { pressure: 0.9, tilt: 1, velocity: 0.4, angle: 45, directFlow: true }, size: 40, state: 404433208, o: [1, 0, 1, 1],
    want: [40, 1, 0.1, 0.35151367187500004, 224.5, 2.2496875000000003, 0, 0, 3091130362],
  },
  {
    i: { StyleFlag: 0x4c, AntiAlias: 1, AutoIntervalType: 5, RotationEffector: 0xf1, TextureFlag: 0x11 }, v: { IntervalBase: 0.1, ThicknessBase: 0.8, RotationBase: 30, RotationRandom: 0.25 },
    e: { SpraySizeEffector: [0x1f1, 0.75, 0.75, 0.5, 0.5, 0.75, 0.5], ThicknessEffector: [0x21, 0, 0.75], OpacityEffector: [0x1], FlowEffector: [0x81, 0, 0, 1, 0, 0.1], TextureDensityEffector: [0x31, 0.1, 0.25, 0.75] },
    p: { pressure: 0.9, tilt: 0.6, velocity: 0, angle: 359, direction: 271.5, opacity: 0.5, directSize: true }, size: 0.4, state: 4049620199, o: [1, 1, 1, 1],
    want: [0.51, 1, 0.16182708796225143, 1, 28.41497802734375, 1, 0, 0.5005000000819564, 2681196737],
  },
  {
    i: { StyleFlag: 0x804c, AntiAlias: 1, RotationEffector: 0x41, SprayFlag: 0x1, TextureFlag: 0x31 }, v: { IntervalBase: 0.1, ThicknessBase: 1.5, RotationBase: 180, RotationRandom: 0 },
    e: { SizeEffector: [0x101, 0, 0, 1, 0, 0, 0.75], SpraySizeEffector: [0x11, 0.5], ThicknessEffector: [0x1], OpacityEffector: [0x1f1, 0.5, 0.75, 0.75, 0.25, 0.25, 0.5], FlowEffector: [0x80, 0, 0, 1, 0, 0.5] },
    p: { pressure: 0.9, tilt: 0.3, velocity: 0.4, angle: 359, direction: 271.5, width: 0.08, opacity: 0.2, directFlow: true }, size: 0.4, state: 3633834746, o: [0, 1, 0, 0],
    want: [1, 0.391875, 0.51, 1.5, 91.5, 1, 1, 1, 3633834746],
  },
  {
    i: { StyleFlag: 0x8058, AntiAlias: 1, AutoIntervalType: 0, RotationEffector: 0xf1, SprayFlag: 0x1 }, v: { Hardness: 0, RotationRandom: 0.25, FlowBase: 0.5 },
    e: { SizeEffector: [0x31, 0.1, 0.25], SpraySizeEffector: [0x80, 0, 0, 1, 0, 0.75], OpacityEffector: [0x21, 0, 0.75], FlowEffector: [0x1f1, 0.25, 0.5, 0.5, 0.1, 0.5, 0.5] },
    p: { pressure: 0.2, tilt: 0, velocity: 1, angle: 359, direction: 90 }, size: 3.5, state: 237767463, o: [0, 1, 1, 1],
    want: [1, 0.75, 0.1, 1, 40.75628662109375, 2, 1, 0, 4217600034],
  },
  {
    i: { StyleFlag: 0x8054, AntiAlias: 1, AutoIntervalType: 5 }, v: { Hardness: 0.5, RotationBase: 359.5 },
    e: { SizeEffector: [0x31, 0, 0, 0.75], SpraySizeEffector: [0x11], ThicknessEffector: [0x81, 0, 0, 1, 0, 0.25], OpacityEffector: [0x41, 0, 0, 1, 0.1], FlowEffector: [0x1f1, 0.25, 0, 0.5, 0, 0.5, 0.5], TextureDensityEffector: [0x1f1, 0.25, 0.25, 1, 0.1, 0.75, 0.25] },
    p: { pressure: 0.9, tilt: 0.3, velocity: 0.4, angle: 200, direction: 90, width: 0.5, directSize: true }, size: 300, state: 291491046, o: [0, 0, 1, 1],
    want: [150, 0.46000000089406967, 0.060658674290311465, 0.53106689453125, 0, 1, 1, 0, 345459199],
  },
  {
    i: { StyleFlag: 0x44, AntiAlias: 1, AutoIntervalType: 0, RotationEffector: 0x91, SprayFlag: 0x1, TextureFlag: 0x1 }, v: { Hardness: 0.99999999, RotationBase: 30, RotationRandom: 0, FlowBase: 0.8, TextureDensityBase: 0.3 },
    e: { IntervalEffector: [0x1f1, 0.25, 0.1, 0.5, 0.1, 0.25], FlowEffector: [0x81, 0, 0, 1, 0, 0.25], TextureDensityEffector: [0x41, 0, 0, 1, 0.75] },
    p: { pressure: 0.9, tilt: 1, velocity: 0, angle: 45, width: 0.08 }, size: 2.5, state: 3601524359, o: [1, 0, 1, 0],
    want: [0.08, 1, 0.8, 1, 75, 1, 0, 0, 209592322],
  },
  {
    i: { StyleFlag: 0x800c, AutoIntervalType: 3, RotationEffector: 0x80 }, v: { IntervalBase: 0.5, FlowBase: 0.5, TextureDensityBase: 0.8 },
    e: { SizeEffector: [0x91, 0.75, 0, 1, 0, 0.25], SpraySizeEffector: [0x81, 0, 0, 1, 0, 0.75], ThicknessEffector: [0x21, 0, 0.25, 0.5], OpacityEffector: [0x91, 0, 0, 1, 0, 0.1] },
    p: { pressure: 0.9, tilt: 0.3, velocity: 1, angle: 200, width: 2 }, size: 60, state: 1512681756, o: [0, 1, 2, 1],
    want: [61.77330780029297, 0.6230209355171837, 0.12000000000000002, 0.325, 0, 1.6061060028076173, 2, 0, 1413205118],
  },
  {
    i: { StyleFlag: 0x8000, AutoIntervalType: 1, RotationEffector: 0x11, SprayFlag: 0x1, TextureFlag: 0x31 }, v: { Hardness: 0.2, RotationRandom: 0.5, FlowBase: 1.7, SpraySizeBase: 5, TextureDensityBase: 0.3 },
    e: { SpraySizeEffector: [0x80, 0, 0, 1, 0, 0.25], ThicknessEffector: [0x91, 0.5, 0, 1, 0, 0.1], IntervalEffector: [0x91], FlowEffector: [0x1f0, 0.25, 0.5, 0.5, 0.5, 0.25, 0.5], TextureDensityEffector: [0x80] },
    p: { pressure: 0.2, tilt: 0, velocity: 0.4, angle: 200, direction: 271.5, width: 0.5, directFlow: true }, size: 8, state: 4119124100, o: [0, 0, 0, 1],
    want: [3.5, 1, 1, 0.6, 200, 1.08, 2, 0.3, 4119124100],
  },
  {
    i: { StyleFlag: 0x9014, AntiAlias: 3, AutoIntervalType: 2, RotationEffector: 0xc1 }, v: { ThicknessBase: 0.3, FlowBase: 0.5, SpraySizeBase: 40 },
    e: { SizeEffector: [0x21, 0, 0.75, 0.5], SpraySizeEffector: [0x1f0, 0.5, 0.1, 0.75, 0.1, 0, 0.1], OpacityEffector: [0x91, 0.5, 0, 1, 0, 0.5], FlowEffector: [0x1], TextureDensityEffector: [0x1f0, 0.25, 0.1, 1, 0.75, 0.5] },
    p: { pressure: 1, tilt: 0.3, velocity: 0.4, fade: 0.25, direction: 271.5, width: 0.08, opacity: 0.2 }, size: 0.4, state: 3289993265, o: [0, 0, 2, 1],
    want: [1, 0.5447998046875, 0.00216, 1, 119.042724609375, 1, 3, 0, 2339960597],
  },
  {
    i: { StyleFlag: 0x804c, AutoIntervalType: 5, RotationEffector: 0x81, TextureFlag: 0x1 }, v: { Hardness: 0.2, IntervalBase: 0.05, ThicknessBase: 0.5, SpraySizeBase: 5, TextureDensityBase: 0.3 },
    e: { SizeEffector: [0x80, 0, 0, 1, 0, 0.5], ThicknessEffector: [0x91, 0, 0, 1, 0, 0.25], IntervalEffector: [0x11, 0.25], OpacityEffector: [0x91, 0, 0, 1, 0, 0.1], TextureDensityEffector: [0x11, 0.75] },
    p: { pressure: 0.5, tilt: 0.3, velocity: 0, angle: 359, opacity: 0.2, directSize: true, directFlow: true }, size: 40, state: 1818608684, o: [0, 1, 2, 1],
    want: [31.325683593749996, 0.24676513713802706, 1, 0.08385467529296875, 276.932373046875, 0.05, 2, 0, 3086495680],
  },
  {
    i: { StyleFlag: 0x8008, AutoIntervalType: 4, RotationEffector: 0x91, TextureFlag: 0x11 }, v: { Hardness: 0.2, IntervalBase: 0.1, ThicknessBase: 0.5, RotationBase: 720, FlowBase: 0.5, TextureDensityBase: 1.4 },
    e: { SizeEffector: [0x31, 0.25], SpraySizeEffector: [0x81], TextureDensityEffector: [0x1] },
    p: { pressure: 0.2, tilt: 1, velocity: 1, fade: 0, angle: 200, width: 2 }, size: 40, state: 221560343, o: [0, 0, 0, 0],
    want: [44.8, 1, 1, 1, 60.0341796875, 6.4, 0, 1.4, 2386348114],
  },
  {
    i: { StyleFlag: 0x4, AntiAlias: 1, AutoIntervalType: 4, RotationEffector: 0x21, TextureFlag: 0x31 }, v: { IntervalBase: 0.3, RotationBase: 180, RotationRandom: 0.25, TextureDensityBase: 0.8 },
    e: { SpraySizeEffector: [0x31, 0.25, 0.75, 0.5], ThicknessEffector: [0x41, 0, 0, 1, 0.5], IntervalEffector: [0x101, 0, 0, 1, 0, 0, 0.5], FlowEffector: [0x101, 0, 0, 1, 0, 0, 0.5] },
    p: { pressure: 0.9, tilt: 0.3, velocity: 0.4, angle: 359, width: 2, opacity: 0.2, directFlow: true }, size: 0.75, state: 1694612372, o: [0, 1, 1, 0],
    want: [1.5, 1, 0.28571428571428575, 0.7, 179, 1, 1, 0.8, 1694612372],
  },
  {
    i: { StyleFlag: 0x8044, AutoIntervalType: 1, SprayFlag: 0x1, TextureFlag: 0x31 }, v: { Hardness: 0, RotationBase: 720, RotationRandom: 0.5, FlowBase: 0.5, SpraySizeBase: 40, TextureDensityBase: 0.3 },
    e: { SizeEffector: [0x41, 0, 0, 1, 0.5], ThicknessEffector: [0x31, 0.1, 0.1, 0.75] },
    p: { pressure: 0.5, tilt: 0, velocity: 0.4, angle: 45, opacity: 0.5 }, size: 8, state: 1837472078, o: [0, 1, 2, 1],
    want: [60, 1, 1, 0.05500000089406967, 0, 1.5840000257492064, 0, 0.3, 1837472078],
  },
  {
    i: { StyleFlag: 0x44, AntiAlias: 1, AutoIntervalType: 1, RotationEffector: 0x1, TextureFlag: 0x1 }, v: { Hardness: 0.9, ThicknessBase: 0.05, RotationBase: 350, RotationRandom: 0.5, FlowBase: 0.8, SpraySizeBase: 40, TextureDensityBase: 0.8 },
    e: { SpraySizeEffector: [0x1f0, 0.1, 0.5, 0.5, 0.25, 0.75], ThicknessEffector: [0x1f1, 0.1, 0, 0.75, 0.5, 0.75, 0.25], OpacityEffector: [0x41, 0, 0, 1, 0.1] },
    p: { pressure: 0.2, tilt: 1, velocity: 0, fade: 0.25, angle: 45, direction: 90, width: 0.5, directSize: true }, size: 8, state: 3724015187, o: [0, 1, 2, 1],
    want: [4.2, 0.10000000149011612, 0.75, 0.25, 350, 0.5, 1, 0, 2800091614],
  },
];

describe("clipBrushStamp: 따로 옮긴 구현과의 대조", () => {
  it("사례마다 모든 값과 계산 뒤의 난수 상태가 비트까지 같다", () => {
    expect(REFERENCE).toHaveLength(32);
    REFERENCE.forEach((item, index) => {
      const effectors: Effectors = {};
      for (const name of CLIP_BRUSH_EFFECTOR_COLUMNS) {
        const row = item.e[name];
        if (row === undefined) continue;
        const [flags, pressureMin = 0, tiltMin = 0, tiltMax = 1, velocityMin = 0, randomMin = 0, fadeMin = 0] = row;
        effectors[name] = effect(flags, { pressureMin, tiltMin, tiltMax, velocityMin, randomMin, fadeMin });
      }
      const style = styleOf({ AutoIntervalType: CLIP_BRUSH_INTEGER_DEFAULTS.AutoIntervalType, ...item.i }, item.v, effectors);
      const [antiAliasOff, advance, tipDraws, flip] = item.o;
      const chooseTip = (random: { state: number }): ClipBrushTipChoice => {
        for (let count = 0; count < tipDraws; count += 1) nextClipBrushRandom(random);
        return { flip: flip !== 0 };
      };
      const result = stampOf(style, item.p, item.size, { antiAliasOff: antiAliasOff !== 0, advance: advance !== 0, chooseTip }, item.state);
      const got = [result.size, result.opacity, result.flow, result.thickness, result.rotation, result.step, result.antiAlias, result.textureDensity, result.state];
      expect(got, `사례 ${index}`).toEqual(item.want);
      expect(result.thicknessAxisFlag, `사례 ${index}`).toBe(((item.i.StyleFlag ?? 0) & 0x40) !== 0);
    });
  });
});
