import { describe, expect, it } from "vitest";

import { graphWith, manual, NO_EFFECT } from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { CLIP_BRUSH_TIP_ORDER, type ClipBrushTipImage, type ClipBrushTips } from "../chunked-sqlite-brush-tips";
import {
  CLIP_BRUSH_EFFECTOR_COLUMNS,
  CLIP_BRUSH_INTEGER_DEFAULTS,
  CLIP_BRUSH_VALUE_DEFAULTS,
  type ClipBrushEffector,
  type ClipBrushEffectorColumn,
  type ClipBrushIntegerColumn,
  type ClipBrushStyle,
  type ClipBrushValueColumn,
} from "../chunked-sqlite-document";
import { clipRibbon, clipRibbonSides, isClipRibbonStyle, type ClipRibbon, type ClipRibbonStroke } from "../chunked-sqlite-ribbon";
import { type ClipPenPath } from "../chunked-sqlite-vector-pen";
import { CLIP_VECTOR_POINT_FLAG as FLAG, CLIP_VECTOR_POINT_VALUE } from "../chunked-sqlite-vector-types";

interface PointSpec {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
  readonly width?: number;
  readonly opacity?: number;
  readonly flags?: number;
}

function strokeOf(points: readonly PointSpec[], closed = false): ClipPenPath {
  const { stride, width, opacity, fade } = CLIP_VECTOR_POINT_VALUE;
  const values = new Float32Array(points.length * stride);
  points.forEach((point, index) => {
    values[index * stride + width] = point.width ?? 1;
    values[index * stride + opacity] = point.opacity ?? 1;
    values[index * stride + fade] = 1;
  });
  return {
    curve: "polyline",
    closed,
    points: {
      count: points.length,
      x: Float64Array.from(points, ({ x }) => x),
      y: Float64Array.from(points, ({ y }) => y),
      flags: Uint32Array.from(points, ({ flags }) => flags ?? 0),
      pressure: Float32Array.from(points, ({ pressure }) => pressure ?? 1),
      controls: null,
      details: { values, segmentBounds: new Int32Array(points.length * 4), randomState: new Uint32Array(points.length), tipCounter: new Int32Array(points.length) },
    },
  };
}

/** 가로로 `length`px 가는 획. */
const across = (length: number, start: Partial<PointSpec> = {}, end: Partial<PointSpec> = {}): ClipPenPath => strokeOf([{ x: 0, y: 0, ...start }, { x: length, y: 0, ...end }]);

/** 효과가 없는 리본 설정. */
function styleOf(
  integers: Partial<Record<ClipBrushIntegerColumn, number>> = {},
  values: Partial<Record<ClipBrushValueColumn, number>> = {},
  effectors: Partial<Record<ClipBrushEffectorColumn, ClipBrushEffector | null>> = {},
): ClipBrushStyle {
  const none = {} as Record<ClipBrushEffectorColumn, ClipBrushEffector | null>;
  for (const name of CLIP_BRUSH_EFFECTOR_COLUMNS) none[name] = NO_EFFECT;
  return {
    id: 1,
    effectors: { ...none, ...effectors },
    values: { ...CLIP_BRUSH_VALUE_DEFAULTS, RotationBase: 0, ...values },
    integers: { ...CLIP_BRUSH_INTEGER_DEFAULTS, StyleFlag: 0x30, AntiAlias: 1, ...integers },
    dualStyleId: 0,
    dualStyle: null,
  };
}

const image = (id: number, width: number, height: number): ClipBrushTipImage => ({ id, width, height, data: new Uint8Array(width * height * 4), isColored: false });
const tipsOf = (images: readonly (ClipBrushTipImage | null)[], order: number = CLIP_BRUSH_TIP_ORDER.repeat, flips = 0): ClipBrushTips => ({ id: 1, order, flips, images });

/** 폭 4, 길이 10인 그림. 크기 2로 찍으면 그림의 화소 하나가 1px이다. */
const TALL = tipsOf([image(1, 4, 10)]);

const walk = (object: ClipPenPath, style: ClipBrushStyle = styleOf(), tips: ClipBrushTips = TALL, stroke: Partial<ClipRibbonStroke> = {}): ClipRibbon => {
  const ribbon = clipRibbon(object, style, tips, { size: 2, seed: 0, ...stroke });
  if (ribbon === null) throw new Error("리본을 만들지 못했다");
  return ribbon;
};
const rounded = (value: number): number => Math.round(value * 1000) / 1000 + 0;
/** 토막마다 [시작 x, 끝 x, 그림의 시작 자리, 끝 자리]. */
const spans = ({ pieces }: ClipRibbon): number[][] => pieces.map(({ from, to }) => [from.x, to.x, from.source, to.source].map(rounded));

const LINEAR = graphWith(null, [[0, 0], [1, 1]]);
const byPressure = manual({ flags: 0x11, pressureGraph: LINEAR });
const ON = manual({ flags: 0x1 });

/** 씨앗에서 이어지는 난수(0 이상 1 미만). 모듈과 따로 적은 식이다. */
function draws(seed: number, count: number): number[] {
  let state = seed;
  return Array.from({ length: count }, () => {
    state = (Math.imul(state, 0x41c64e6d) + 0x12d687) >>> 0;
    return ((state >>> 16) & 0x7fff) / 32_768;
  });
}

describe("isClipRibbonStyle", () => {
  it("끝 모양 그림과 리본 비트가 모두 켜진 설정만 리본이다", () => {
    expect([0x30, 0x1c070, 0x10, 0x20, 0].map((StyleFlag) => isClipRibbonStyle(styleOf({ StyleFlag })))).toEqual([true, true, false, false, false]);
    expect([isClipRibbonStyle(null), isClipRibbonStyle(undefined)]).toEqual([false, false]);
  });
});

describe("clipRibbon: 선을 따라 그림을 잇기", () => {
  it("4px마다 그림을 같은 배율로 흘리고, 그림이 끝나면 그 자리에서 끊어 처음부터 다시 잇는다", () => {
    // 첫 찍기와 둘째 찍기는 같은 자리다. 10px마다 그림이 끝나고, 마지막 점에는 찍지 않는다.
    expect(spans(walk(across(20)))).toEqual([
      [0, 0, 0, 0],
      [0, 4, 0, 4],
      [4, 8, 4, 8],
      [8, 10, 8, 10],
      [10, 14, 0, 4],
      [14, 18, 4, 8],
    ]);
    expect(spans(walk(across(20.5))).at(-1)).toEqual([18, 20, 8, 10]);
  });

  it("구간이 바뀌어도 찍는 자리가 이어진다", () => {
    const bent = walk(strokeOf([{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 9 }]));
    expect(bent.pieces.map(({ to }) => [to.x, to.y, to.direction].map(rounded))).toEqual([[0, 0, 0], [4, 0, 0], [6, 2, 90], [6, 4, 90], [6, 8, 90]]);
  });

  it("굽은 획에서는 찍는 자리마다 곡선의 접선을 방향으로 쓴다", () => {
    const straight = strokeOf([{ x: 0, y: 0 }, { x: 40, y: 40 }]);
    // 조종점이 (0, 40)인 2차 베지에. x = 40t², y = 40(2t − t²)이고 접선은 (t, 1 − t) 쪽이다.
    const { pieces } = walk({ ...straight, curve: "quadratic-bezier", points: { ...straight.points, controls: Float64Array.of(0, 40, 0, 0) } });
    expect([pieces[0]!.from.x, pieces[0]!.from.y]).toEqual([0, 0]);
    expect(pieces.length).toBeGreaterThan(12);
    for (const { to } of pieces) {
      const t = Math.sqrt(to.x / 40);
      expect(to.y).toBeCloseTo(40 * (2 * t - t * t), 6);
      expect(to.direction).toBeCloseTo((Math.atan2(1 - t, t) * 180) / Math.PI, 4);
    }
  });

  it("띠의 폭과 그림의 배율은 크기를 따르고, 첫 단면의 방향은 둘째 찍기의 방향이다", () => {
    const { pieces } = walk(strokeOf([{ x: 0, y: 0 }, { x: 0, y: 30 }]), styleOf(), TALL, { size: 6 });
    // 폭 12px에 4화소가 들어 화소 하나가 3px이다.
    expect(pieces[1]).toMatchObject({ from: { y: 0, direction: 90, halfWidth: 6, source: 0 }, to: { y: 4, direction: 90, halfWidth: 6 }, flow: 1, opacity: 1 });
    expect(pieces[1]!.to.source).toBeCloseTo(4 / 3, 10);
    expect(pieces[0]!.from.direction).toBe(90);
  });

  it.each([
    { base: 0, turn: 0 },
    { base: 44.9, turn: 0 },
    { base: 45, turn: 1 },
    { base: 134.9, turn: 1 },
    { base: 135, turn: 2 },
    { base: 225, turn: 3 },
    { base: 314.9, turn: 3 },
    { base: 315, turn: 0 },
    { base: 360, turn: 0 },
    { base: 405, turn: 1 },
  ])("RotationBase $base도는 그림을 90도의 $turn배만큼 돌려 놓는다", ({ base, turn }) => {
    const ribbon = walk(across(20), styleOf({}, { RotationBase: base }));
    expect(ribbon.pieces.every((piece) => piece.turn === turn)).toBe(true);
    // 가로로 놓이면 그림의 높이 10이 폭이 되어 화소 하나가 0.4px이고, 그림의 길이는 4다.
    expect(rounded(ribbon.pieces[1]!.to.x)).toBe(turn % 2 === 0 ? 4 : 1.6);
    expect(clipRibbonSides({ width: 4, height: 10 }, turn as 0 | 1 | 2 | 3)).toEqual(turn % 2 === 0 ? { along: 10, across: 4 } : { along: 4, across: 10 });
  });

  it("좌우로 뒤집는 그림은 폭 방향으로 뒤집고, 상하로 뒤집는 그림은 180도 돌린 것을 다시 뒤집는다", () => {
    const flipped = (flips: number) => walk(across(9), styleOf(), tipsOf([image(1, 4, 10)], 0, flips)).pieces.map(({ turn, isMirrored }) => [turn, isMirrored]);
    expect(flipped(0x1)[1]).toEqual([0, true]);
    expect(flipped(0x10)[1]).toEqual([2, true]);
    expect(flipped(0x11)[1]).toEqual([2, false]);
  });

  it("그림이 끝날 때마다 다음 그림을 고르고, 토막은 바뀌기 전 그림으로 그린다", () => {
    const tips = tipsOf([image(1, 4, 6), image(2, 4, 4)]);
    const { pieces } = walk(across(20), styleOf(), tips);
    expect(pieces.map(({ image: { id }, from, to }) => [id, rounded(from.x), rounded(to.x), rounded(to.source)])).toEqual([
      [1, 0, 0, 0],
      [1, 0, 4, 4],
      [1, 4, 6, 6],
      // 길이가 4인 그림은 한 걸음에 꼭 맞는다. 자리가 길이를 넘지 않으므로 아직 끝난 것이 아니다.
      [2, 6, 10, 4],
      // 다음 걸음은 남은 길이가 0이라 같은 자리에 한 번 더 찍는다.
      [2, 10, 10, 4],
      [1, 10, 14, 4],
      [1, 14, 16, 6],
    ]);
  });

  it("더 고를 그림이 없거나 고른 자리가 비어 있으면, 그 찍기부터 그리지 않는다", () => {
    const once = walk(across(40), styleOf(), tipsOf([image(1, 4, 10)], CLIP_BRUSH_TIP_ORDER.once));
    // 그림이 10px에서 끝나고 그 찍기에서 고를 그림이 없다.
    expect(spans(once)).toEqual([[0, 0, 0, 0], [0, 4, 0, 4], [4, 8, 4, 8]]);
    expect(spans(walk(across(40), styleOf(), tipsOf([image(1, 4, 10), null])))).toEqual(spans(once));
    expect(walk(across(40), styleOf(), tipsOf([null])).pieces).toEqual([]);
    expect(walk(across(40), styleOf(), tipsOf([])).pieces).toEqual([]);
  });

  it("닫힌 획은 돌아온 첫 점에 첫 구간의 방향으로 한 번 더 찍는다", () => {
    const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    const { pieces } = walk(strokeOf(square, true));
    const last = pieces.at(-1)!;
    expect([last.to.x, last.to.y, last.to.direction].map(rounded)).toEqual([0, 0, 0]);
    // 그 찍기의 펜 값은 첫 점의 것이다.
    const narrowing = square.map((point, index) => ({ ...point, width: index === 0 ? 1 : 0.5 }));
    expect(rounded(walk(strokeOf(narrowing, true)).pieces.at(-1)!.to.halfWidth)).toBe(2);
    // 열린 획은 마지막 점에 찍지 않는다.
    expect(walk(strokeOf(square)).pieces.at(-1)!.to.y).toBe(10);
    expect(rounded(walk(strokeOf(square)).pieces.at(-1)!.to.x)).toBeGreaterThan(0);
  });

  it("점 하나로 된 획과 길이가 없는 획에는 그릴 것이 없다", () => {
    expect(walk(strokeOf([{ x: 3, y: 3 }])).pieces).toEqual([]);
    expect(walk(strokeOf([{ x: 3, y: 3 }, { x: 3, y: 3 }])).pieces).toEqual([]);
  });
});

describe("clipRibbon: 찍는 값", () => {
  it("크기 효과와 폭 배율이 띠의 폭에 든다", () => {
    const { pieces } = walk(across(40, { pressure: 0, width: 1 }, { pressure: 1, width: 0.5 }), styleOf({}, {}, { SizeEffector: byPressure }), TALL, { size: 100 });
    // 필압이 0인 첫 점의 크기는 하한 0.1이고, 1보다 작은 크기는 1로 올려 찍는다.
    expect(pieces.length).toBeGreaterThan(5);
    for (const { to } of pieces) expect(to.halfWidth).toBeCloseTo(Math.max(1, 100 * (to.x / 40) * (1 - to.x / 80)), 4);
  });

  it("폭이 효과까지 든 값으로 저장된 구간은 크기 효과를 다시 걸지 않는다", () => {
    const flags = FLAG.directWidth;
    const { pieces } = walk(across(12, { pressure: 0.5, width: 0.25, flags }, { pressure: 0.5, width: 0.25, flags }), styleOf({}, {}, { SizeEffector: byPressure }), TALL, { size: 20 });
    expect(pieces.map(({ to }) => to.halfWidth)).toEqual(pieces.map(() => 5));
  });

  it("뾰족한 끝은 다른 끝의 폭의 0.2배이고, 흐름은 0으로 줄어든다", () => {
    const { pieces } = walk(across(16, { flags: FLAG.sharpStart }), styleOf({}, {}, { FlowEffector: ON }), TALL, { size: 10 });
    expect(pieces.map(({ from, flow }) => [from.halfWidth, flow].map(rounded))).toEqual([[2, 0], [2, 0.25], [4, 0.5], [6, 0.75]]);
  });

  it("두께는 띠의 폭에 걸리고, StyleFlag 0x40이면 그림이 흐르는 길이에 걸린다", () => {
    const thick = { ThicknessEffector: ON };
    const narrow = walk(across(20), styleOf({}, { ThicknessBase: 0.5 }, thick));
    expect(narrow.pieces[1]).toMatchObject({ to: { x: 4, halfWidth: 1, source: 4 } });
    const squeezed = walk(across(20), styleOf({ StyleFlag: 0x70 }, { ThicknessBase: 0.5 }, thick));
    // 그림의 화소 하나가 0.5px이라 4px에 8화소가 흐른다.
    expect(squeezed.pieces[1]).toMatchObject({ to: { x: 4, halfWidth: 2, source: 8 } });
    // 효과가 꺼져 있으면 두께를 보지 않는다.
    expect(walk(across(20), styleOf({}, { ThicknessBase: 0.5 })).pieces[1]!.to.halfWidth).toBe(2);
  });

  it("두께를 곱한 크기가 1보다 작으면 1이 되게 두께를 올린다", () => {
    const { pieces } = walk(across(20), styleOf({}, { ThicknessBase: 0.1 }, { ThicknessEffector: ON }), TALL, { size: 4 });
    expect(pieces[1]!.to.halfWidth).toBe(1);
  });

  it("크기가 1보다 작으면 흐름을 줄이고 크기를 1로 올린다. 안티에일리어싱이 없으면 그대로 둔다", () => {
    const thin = (integers: Partial<Record<ClipBrushIntegerColumn, number>>, size: number, isAliased = false) => {
      const piece = walk(across(9), styleOf(integers), TALL, { size, isAliased }).pieces[1]!;
      return [piece.to.halfWidth, piece.flow];
    };
    expect(thin({}, 0.4)).toEqual([1, 0.4]);
    expect(thin({ StyleFlag: 0x38 }, 0.4)).toEqual([1, 0.51]);
    expect(thin({ AntiAlias: 0 }, 0.4)).toEqual([0.4, 1]);
    expect(thin({}, 0.4, true)).toEqual([0.4, 1]);
    expect(thin({}, 0)).toEqual([1, 0.1]);
  });

  it("흐름은 켜졌을 때만 기본값과 점의 불투명도 배율을 곱하고, 불투명도 효과는 따로 싣는다", () => {
    const ends = [{ pressure: 0.5, opacity: 0.5 }, { pressure: 0.5, opacity: 0.5 }] as const;
    const inkOf = (effectors: Partial<Record<ClipBrushEffectorColumn, ClipBrushEffector>>) => {
      const { flow, opacity } = walk(across(9, ...ends), styleOf({}, { FlowBase: 0.8 }, effectors)).pieces[1]!;
      return [flow, opacity].map(rounded);
    };
    expect(inkOf({})).toEqual([1, 1]);
    expect(inkOf({ FlowEffector: ON })).toEqual([0.4, 1]);
    expect(inkOf({ FlowEffector: byPressure })).toEqual([0.2, 1]);
    expect(inkOf({ OpacityEffector: byPressure })).toEqual([1, 0.5]);
    // 비트 0x1만 켜진 불투명도 효과는 1이다.
    expect(inkOf({ OpacityEffector: ON })).toEqual([1, 1]);
  });

  it("안티에일리어싱 단계와, 겹치면 쌓이는지를 싣는다", () => {
    expect(walk(across(9), styleOf({ AntiAlias: 3 }))).toMatchObject({ antiAlias: 3, buildsUp: true });
    expect(walk(across(9), styleOf({ AntiAlias: 3, StyleFlag: 0x1030 }), TALL, { isAliased: true })).toMatchObject({ antiAlias: 0, buildsUp: false });
  });
});

describe("clipRibbon: 난수", () => {
  /** 크기의 절반까지 줄이는 무작위 효과. */
  const byChance = manual({ flags: 0x81, randomMin: 0.5 });
  const sizeAt = (draw: number): number => 0.5 + 0.5 * draw;

  it("찍을 때마다 크기, 두께, 불투명도, 흐름의 차례로 난수를 쓰고, 첫 그림은 첫 크기 다음에 고른다", () => {
    const tips = tipsOf([image(0, 4, 5), image(1, 4, 5), image(2, 4, 5)], CLIP_BRUSH_TIP_ORDER.random);
    const style = styleOf({}, { ThicknessBase: 1, FlowBase: 1 }, { SizeEffector: byChance, ThicknessEffector: byChance, OpacityEffector: byChance, FlowEffector: byChance });
    // 크기가 100이면 그림의 화소 하나가 12px을 넘어, 한 그림이 획의 끝까지 간다.
    const { pieces } = walk(across(40), style, tips, { size: 100, seed: 1234 });
    expect(pieces.length).toBe(10);
    const values = draws(1234, 100);
    let at = 0;
    const next = (): number => values[at++]!;
    const size = 100 * sizeAt(next());
    const chosen = Math.floor(next() * 3);
    expect(pieces[0]!.from.halfWidth).toBeCloseTo(size * sizeAt(next()), 6);
    at += 2;
    for (const piece of pieces) {
      expect(piece.to.halfWidth).toBeCloseTo(100 * sizeAt(next()) * sizeAt(next()), 6);
      expect([piece.image.id, rounded(piece.opacity), rounded(piece.flow)]).toEqual([chosen, rounded(sizeAt(next())), rounded(sizeAt(next()))]);
    }
  });

  it("그림이 끝난 찍기에서는 다음 그림을 맨 뒤에 고른다", () => {
    const tips = tipsOf([image(0, 4, 4), image(1, 4, 4), image(2, 4, 4)], CLIP_BRUSH_TIP_ORDER.random);
    const { pieces } = walk(across(60), styleOf({}, { FlowBase: 1 }, { FlowEffector: byChance }), tips, { seed: 77 });
    const values = draws(77, 200);
    let at = 0;
    const next = (): number => values[at++]!;
    let chosen = Math.floor(next() * 3);
    next();
    for (const piece of pieces) {
      expect([piece.image.id, rounded(piece.flow)]).toEqual([chosen, rounded(sizeAt(next()))]);
      // 그림의 끝에 닿은 토막 다음부터 새로 고른 그림을 쓴다. 자리가 길이와 같기만 한 토막은 아직 끝이 아니다.
      if (piece.to.x === piece.from.x && piece.from.source === 4) chosen = Math.floor(next() * 3);
    }
    expect(pieces.length).toBeGreaterThan(10);
  });

  it("종이 질감의 농도가 난수를 쓰면 그 차례만 넘긴다", () => {
    const tips = tipsOf([image(0, 4, 4), image(1, 4, 4), image(2, 4, 4)], CLIP_BRUSH_TIP_ORDER.random);
    const usedBy = (TextureFlag: number): number[] =>
      walk(across(60), styleOf({ TextureFlag }, {}, { TextureDensityEffector: byChance }), tips, { seed: 5 }).pieces.filter(({ from, to }) => from.source === 0 && to.source > 0).map((piece) => piece.image.id);
    const values = draws(5, 200);
    expect(usedBy(0)).toEqual(values.map((value) => Math.floor(value * 3)).slice(0, usedBy(0).length));
    expect(usedBy(0x11)).not.toEqual(usedBy(0));
    expect(usedBy(0x31)).toEqual(usedBy(0));
  });

  it("같은 씨앗이면 같은 결과다", () => {
    const style = styleOf({}, {}, { SizeEffector: byChance });
    expect(walk(across(60), style, TALL, { seed: 9 })).toEqual(walk(across(60), style, TALL, { seed: 9 }));
    expect(walk(across(60), style, TALL, { seed: 9 })).not.toEqual(walk(across(60), style, TALL, { seed: 10 }));
  });
});

describe("clipRibbon: 그릴 수 없는 획", () => {
  it.each(["SizeEffector", "ThicknessEffector", "OpacityEffector", "FlowEffector", "TextureDensityEffector"] as const)("%s를 풀지 못한 설정이면 null이다", (column) => {
    expect(clipRibbon(across(20), styleOf({}, {}, { [column]: null }), TALL, { size: 2, seed: 0 })).toBeNull();
  });

  it("토막이 한도를 넘거나 폭이 유한하지 않으면 null이다", () => {
    expect(clipRibbon(across(20), styleOf(), TALL, { size: 2, seed: 0, maxPieces: 5 })).toBeNull();
    expect(clipRibbon(across(20), styleOf(), TALL, { size: 2, seed: 0, maxPieces: 6 })?.pieces.length).toBe(6);
    expect(clipRibbon(across(20), styleOf(), TALL, { size: Infinity, seed: 0 })).toBeNull();
  });
});
