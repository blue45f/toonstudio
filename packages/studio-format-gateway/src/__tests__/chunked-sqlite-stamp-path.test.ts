import { describe, expect, it } from "vitest";

import { graphWith, manual } from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { strokeOf, strokeStyle, type StrokePointSpec } from "../../../../tests/corpus/formats/chunked-sqlite-stroke-fixtures";
import { visitClipStamps, type ClipStampPathOptions } from "../chunked-sqlite-stamp-path";
import { CLIP_VECTOR_POINT_FLAG as FLAG } from "../chunked-sqlite-vector-types";

import type { ClipBrushStamp } from "../chunked-sqlite-brush-stamp";
import type { ClipBrushTipImage, ClipBrushTips } from "../chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "../chunked-sqlite-brush-types";
import type { ClipVectorObject } from "../chunked-sqlite-vector-types";

interface Visited {
  readonly x: number;
  readonly y: number;
  readonly value: ClipBrushStamp;
  readonly tip: ClipBrushTipImage | null;
}

const ON = manual({ flags: 1 });
/** 크기 5를 4px마다 찍는 펜(간격 = 2 × 크기 × 0.4). */
const spaced = (integers: Parameters<typeof strokeStyle>[0] = {}, values: Parameters<typeof strokeStyle>[1] = {}, effectors: Parameters<typeof strokeStyle>[2] = {}): ClipBrushStyle =>
  strokeStyle({ AutoIntervalType: 0, ...integers }, { IntervalBase: 0.4, ...values }, { IntervalEffector: ON, ...effectors });

function walk(object: ClipVectorObject, style: ClipBrushStyle = spaced(), options: Partial<ClipStampPathOptions> = {}): readonly Visited[] {
  const visited: Visited[] = [];
  const isSupported = visitClipStamps(object, style, { size: 5, tips: null, isAliased: false, ...options }, (x, y, value, tip) => visited.push({ x, y, value, tip }));
  if (!isSupported) throw new Error("찍을 수 없는 획이다");
  return visited;
}
const rounded = (value: number): number => Math.round(value * 1000) / 1000 + 0;
const places = (visited: readonly Visited[]): number[][] => visited.map(({ x, y }) => [rounded(x), rounded(y)]);
const line = (...points: readonly StrokePointSpec[]): ClipVectorObject => strokeOf(points);

/** 씨앗에서 이어지는 난수(0 이상 1 미만). 모듈과 따로 적은 식이다. */
function draws(seed: number, count: number): number[] {
  let state = seed;
  return Array.from({ length: count }, () => {
    state = (Math.imul(state, 0x41c64e6d) + 0x12d687) >>> 0;
    return ((state >>> 16) & 0x7fff) / 32_768;
  });
}

describe("visitClipStamps: 찍는 자리", () => {
  it("점에 저장된 자리에서 시작해 간격마다 찍고, 구간의 길이에 닿으면 멈춘다", () => {
    expect(places(walk(line({ x: 0, y: 0 }, { x: 10, y: 0, stampOffset: 2 })))).toEqual([[0, 0], [4, 0], [8, 0]]);
    expect(places(walk(line({ x: 0, y: 0, stampOffset: 1 }, { x: 10, y: 0, stampOffset: 3 })))).toEqual([[1, 0], [5, 0], [9, 0]]);
    // 길이와 같은 자리에는 찍지 않는다.
    expect(places(walk(line({ x: 0, y: 0 }, { x: 8, y: 0, stampOffset: 1 })))).toEqual([[0, 0], [4, 0]]);
  });

  it("구간마다 그 점에 저장된 자리에서 다시 시작한다", () => {
    expect(places(walk(line({ x: 0, y: 0 }, { x: 10, y: 0, stampOffset: 1 }, { x: 10, y: 6, stampOffset: 3 })))).toEqual([[0, 0], [4, 0], [8, 0], [10, 1], [10, 5]]);
  });

  it("열린 획의 마지막 점은 남은 간격이 0일 때만 찍고, 뾰족한 끝이면 찍지 않는다", () => {
    expect(places(walk(line({ x: 0, y: 0 }, { x: 8, y: 0 })))).toEqual([[0, 0], [4, 0], [8, 0]]);
    const sharp = places(walk(line({ x: 0, y: 0 }, { x: 8, y: 0, flags: FLAG.sharpEnd })));
    expect([sharp.slice(0, 2), sharp.some(([x]) => x === 8)]).toEqual([[[0, 0], [4, 0]], false]);
    expect(places(walk(line({ x: 3, y: 7 })))).toEqual([[3, 7]]);
    expect(places(walk(line({ x: 3, y: 7, stampOffset: 0.5 })))).toEqual([]);
    expect(places(walk(line()))).toEqual([]);
  });

  it("닫힌 획은 첫 점으로 돌아가는 구간까지 찍고, 끝 점을 따로 찍지 않는다", () => {
    const square = strokeOf([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }], { closed: true });
    expect(places(walk(square))).toEqual([[0, 0], [4, 0], [4, 4], [0, 4]]);
  });

  it("길이가 없는 구간은 찍지 않는다", () => {
    expect(places(walk(line({ x: 1, y: 1 }, { x: 1, y: 1, stampOffset: 2 })))).toEqual([]);
  });

  it.each([
    { name: "스플라인", object: strokeOf([{ x: 0, y: 0 }, { x: 80, y: 60 }, { x: 160, y: 0 }, { x: 200, y: 90 }], { curve: "spline" }) },
    { name: "2차 베지에", object: strokeOf([{ x: 0, y: 0 }, { x: 120, y: 0 }], { curve: "quadratic-bezier", controls: [60, 120, 0, 0] }) },
    { name: "3차 베지에", object: strokeOf([{ x: 0, y: 0 }, { x: 120, y: 40 }], { curve: "cubic-bezier", controls: [0, 90, 120, -70, 0, 0, 0, 0] }) },
  ])("$name을 따라 고른 간격으로 찍는다", ({ object }) => {
    const visited = walk(object);
    // 구간마다 처음부터 다시 세므로, 한 구간 안에서 이웃한 찍기만 본다.
    const gaps = visited.slice(1).map(({ x, y }, index) => Math.hypot(x - visited[index]!.x, y - visited[index]!.y));
    const steady = gaps.filter((gap) => Math.abs(gap - 4) < 0.12);
    expect(visited.length).toBeGreaterThan(25);
    expect(gaps.length - steady.length).toBeLessThanOrEqual(object.points.count);
  });

  it("짧은 곡선은 네 토막으로 어림한 길이를 쓰고, 긴 곡선은 4px쯤마다 나눈 길이를 쓴다", () => {
    const hump = (width: number, height: number): ClipVectorObject => strokeOf([{ x: 0, y: 0 }, { x: width, y: 0, stampOffset: 1 }], { curve: "quadratic-bezier", controls: [width / 2, height, 0, 0] });
    /** 같은 t 간격으로 나눈 현의 합. */
    const chords = (width: number, height: number, pieces: number): number => {
      const at = (t: number): readonly [number, number] => [width * t, 2 * (1 - t) * t * height];
      return Array.from({ length: pieces }, (_value, index) => Math.hypot(at((index + 1) / pieces)[0] - at(index / pieces)[0], at((index + 1) / pieces)[1] - at(index / pieces)[1])).reduce((sum, value) => sum + value, 0);
    };
    const count = (width: number, height: number): number => walk(hump(width, height), strokeStyle({}, {}, {})).length;
    // 1px마다 찍으므로 찍은 수는 길이를 올린 것이다.
    expect(count(12, 12)).toBe(Math.ceil(chords(12, 12, 4)));
    expect(count(60, 80)).toBe(Math.ceil(chords(60, 80, Math.trunc(chords(60, 80, 4) / 4))));
  });

  it("보이지 않는 찍기는 넘기지 않지만 간격은 이어 간다", () => {
    const fading = line({ x: 0, y: 0, pressure: 0 }, { x: 10, y: 0, pressure: 1, stampOffset: 2 });
    const byPressure = manual({ flags: 0x11, pressureGraph: graphWith(null, [[0, 0], [1, 1]]) });
    // 필압이 0인 첫 찍기는 흐름이 0이다.
    expect(places(walk(fading, spaced({}, { FlowBase: 1 }, { FlowEffector: byPressure })))).toEqual([[4, 0], [8, 0]]);
  });
});

describe("visitClipStamps: 찍기 값", () => {
  it("폭 배율을 구간 안에서 곧게 잇고, 가늘어진 만큼 촘촘히 찍는다", () => {
    const tapered = line({ x: 0, y: 0, width: 1 }, { x: 10, y: 0, width: 0.5, stampOffset: 2 });
    expect(walk(tapered, strokeStyle()).map(({ x, value }) => [x, rounded(value.size)])).toEqual(Array.from({ length: 10 }, (_value, x) => [x, rounded(5 - x / 4)]));
    // 간격은 그 자리의 크기 × 0.8이다: 4, 3.2, 2.56.
    expect(places(walk(tapered))).toEqual([[0, 0], [4, 0], [7.2, 0], [9.76, 0]]);
  });

  it("구간마다 그 점에 저장된 난수 상태에서 이어 간다", () => {
    const style = spaced({ RotationEffector: 0x81 }, { RotationBase: 0, RotationRandom: 1 });
    const turn = (draw: number): number => rounded(((draw - 0.5) * 360 + 360) % 360);
    const rotations = walk(line({ x: 0, y: 0, randomState: 11 }, { x: 8, y: 0, randomState: 500 }, { x: 16, y: 0, stampOffset: 1 }), style).map(({ value }) => rounded(value.rotation));
    expect(rotations).toEqual([...draws(11, 2), ...draws(500, 2)].map(turn));
  });

  it("선의 방향을 쓰는 획은 열린 획의 첫 자리에 찍지 않고, 접선의 방향으로 돌린다", () => {
    const style = spaced({ RotationEffector: 0x41 }, { RotationBase: 0 });
    const open = walk(line({ x: 0, y: 0 }, { x: 0, y: 12, stampOffset: 1 }), style);
    expect(places(open)).toEqual([[0, 4], [0, 8]]);
    expect(open.map(({ value }) => rounded(value.rotation))).toEqual([90, 90]);
    // 첫 자리가 획의 처음이 아니면 찍는다.
    expect(places(walk(line({ x: 0, y: 0, stampOffset: 2 }, { x: 0, y: 8, stampOffset: 1 }), style))).toEqual([[0, 2], [0, 6]]);
    // 마지막 점은 방향이 없어 찍지 않는다.
    expect(places(walk(line({ x: 0, y: 0 }, { x: 0, y: 8 }), style))).toEqual([[0, 4]]);
    // 닫힌 획은 첫 자리에도 찍는다.
    expect(places(walk(strokeOf([{ x: 0, y: 0 }, { x: 4, y: 0 }], { closed: true }), style))).toEqual([[0, 0], [4, 0]]);
  });

  it("흑백으로만 칠하는 레이어에서는 안티에일리어싱을 끈다", () => {
    const smooth = spaced({ AntiAlias: 2 });
    const once = line({ x: 0, y: 0 });
    expect(walk(once, smooth)[0]!.value.antiAlias).toBe(2);
    expect(walk(once, smooth, { isAliased: true })[0]!.value.antiAlias).toBe(0);
  });

  it("뾰족한 끝으로 갈수록 (1 − 굳기) × 0.2배까지 가늘어지고, 진하기는 흐름 × 굳기배가 된다", () => {
    const toPoint = line({ x: 0, y: 0 }, { x: 100, y: 0, flags: FLAG.sharpEnd });
    const values = (Hardness: number, FlowBase = 1): readonly (readonly number[])[] =>
      walk(toPoint, strokeStyle({}, { Hardness, FlowBase }, { FlowEffector: ON })).flatMap(({ x, value }) => (x === 0 || x === 50 ? [[x, value.size, value.flow].map(rounded)] : []));
    // 굳은 끝은 폭이 0까지 준다. 1px마다 찍는다.
    expect(values(1)).toEqual([[0, 5, 1], [50, 2.5, 1]]);
    // 굳기 0.5: 끝의 폭은 0.1배, 진하기는 0.8 × 0.5 = 0.4배. 부드러운 끝은 1.25배로 커진다.
    expect(values(0.5, 0.8)).toEqual([[0, 6.25, 0.8], [50, rounded(6.25 * 0.55), rounded(0.8 * 0.7)]]);
  });
});

describe("visitClipStamps: 모서리 연장", () => {
  const cornered = (flags: number, more: Partial<StrokePointSpec> = {}): ClipVectorObject =>
    line({ x: 0, y: 0 }, { x: 8, y: 0, corner: [10, 1, 0], flags, randomState: 77, stampOffset: 0, ...more }, { x: 8, y: 6, stampOffset: 2 });

  it("구간보다 먼저, 점에서 연장의 끝으로 가며 가늘어진다", () => {
    const visited = walk(cornered(FLAG.cornerExtension));
    // 굳은 끝은 크기가 끝에서 0이 된다. 간격은 크기를 따라 줄어든다(4, 2.4, …).
    expect(places(visited).slice(0, 4)).toEqual([[0, 0], [4, 0], [8, 0], [12, 0]]);
    expect(visited.slice(2, 5).map(({ value }) => rounded(value.size))).toEqual([5, 3, 1.8]);
    expect(places(visited).slice(-2)).toEqual([[8, 0], [8, 4]]);
  });

  it("표지가 없거나 길이가 0이면 연장하지 않는다", () => {
    expect(places(walk(cornered(0)))).toEqual([[0, 0], [4, 0], [8, 0], [8, 4]]);
    expect(places(walk(cornered(FLAG.cornerExtension, { corner: [0, 0, 0] })))).toEqual([[0, 0], [4, 0], [8, 0], [8, 4]]);
  });

  it("`StyleFlag` 0x200이면 폭 배율을 끝의 배율과 곧게 잇고, 아니면 한 번 더 곱한다", () => {
    const wide = cornered(FLAG.cornerExtension, { width: 2 });
    const secondSize = (StyleFlag: number): number => rounded(walk(wide, spaced({ StyleFlag }, { Hardness: 0.5 }))[3]!.value.size);
    // 배율 2, 끝의 배율 0.1 × 2. 부드러운 끝이라 크기가 1.25배다. 첫 간격은 2 × 10 × 0.4 = 8px이라 몫은 0.8이다.
    expect(secondSize(0)).toBe(rounded(5 * 1.25 * (0.8 * 0.2 + 0.2) * 2));
    expect(secondSize(0x200)).toBe(rounded(5 * 1.25 * (0.8 * 0.2 + 0.2 * 2)));
  });

  it("연장과 구간이 같은 난수 상태에서 따로 시작한다", () => {
    const style = spaced({ RotationEffector: 0x81 }, { RotationBase: 0, RotationRandom: 1 });
    const visited = walk(cornered(FLAG.cornerExtension), style);
    const last = visited.findLastIndex(({ x, y }) => x === 8 && y === 0);
    expect(visited[2]!.value.rotation).toBe(visited[last]!.value.rotation);
  });
});

describe("visitClipStamps: 끝 모양 그림", () => {
  const image = (id: number): ClipBrushTipImage => ({ id, width: 2, height: 2, data: new Uint8Array(16).fill(255), isColored: false });
  const tipsOf = (images: readonly (ClipBrushTipImage | null)[], order = 0): ClipBrushTips => ({ id: 1, order, flips: 0, images });
  const stamped = (object: ClipVectorObject, tips: ClipBrushTips): (number | undefined)[] => walk(object, spaced({ StyleFlag: 0x10 }), { tips }).map(({ tip }) => tip?.id);

  it("점에 저장된 차례에서 그림을 이어 고른다", () => {
    const object = line({ x: 0, y: 0 }, { x: 8, y: 0, tipCounter: 2 }, { x: 16, y: 0, stampOffset: 1 });
    expect(stamped(object, tipsOf([image(1), image(2), image(3)]))).toEqual([1, 2, 3, 1]);
  });

  it("그림이 빠진 차례에는 찍지 않고 넘어가고, 다 쓴 뒤에는 찍지 않는다", () => {
    const object = line({ x: 0, y: 0 }, { x: 16, y: 0, stampOffset: 1 });
    expect(stamped(object, tipsOf([image(1), null]))).toEqual([1, 1]);
    // 한 번씩만 쓰는 차례.
    expect(stamped(object, tipsOf([image(1), image(2)], 4))).toEqual([1, 2]);
  });

  it("둥근 끝이면 묶음을 주어도 그림을 넘기지 않는다", () => {
    expect(walk(line({ x: 0, y: 0 }), spaced(), { tips: tipsOf([image(1)]) }).map(({ tip }) => tip)).toEqual([null]);
  });
});

describe("visitClipStamps: 찍을 수 없는 획", () => {
  const plain = strokeOf([{ x: 0, y: 0 }, { x: 10, y: 0 }]);
  const tried = (object: ClipVectorObject, style: ClipBrushStyle): readonly [boolean, number] => {
    let count = 0;
    return [visitClipStamps(object, style, { size: 5, tips: null, isAliased: false }, () => void (count += 1)), count];
  };

  it.each([
    { name: "리본", style: spaced({ StyleFlag: 0x20 }) },
    { name: "구간마다 찍는 설정", style: spaced({ StyleFlag: 0x2 }) },
    { name: "분사", style: spaced({ SprayFlag: 1 }) },
    { name: "묶음을 모르는 끝 모양 그림", style: spaced({ StyleFlag: 0x10 }) },
    { name: "이중 브러시", style: { ...spaced(), dualStyleId: 2, dualStyle: spaced() } },
    { name: "풀지 못한 효과 칸", style: spaced({}, {}, { SizeEffector: null }) },
  ])("$name은 찍지 않고 거짓을 돌려준다", ({ style }) => {
    expect(tried(plain, style)).toEqual([false, 0]);
  });

  it("모서리 연장에서 계산하지 못해도 거짓이다", () => {
    const cornered = strokeOf([{ x: 0, y: 0, corner: [10, 1, 0], flags: FLAG.cornerExtension }, { x: 10, y: 0 }]);
    expect(tried(cornered, spaced({}, {}, { SizeEffector: null }))).toEqual([false, 0]);
  });

  it("점의 난수 상태를 읽지 않은 획도 거짓이다", () => {
    expect(tried({ ...plain, points: { ...plain.points, details: null } }, spaced())).toEqual([false, 0]);
  });

  it("끝없이 많이 찍어야 하는 획은 그만둔다", () => {
    expect(visitClipStamps(strokeOf([{ x: 0, y: 0 }, { x: 600_000, y: 0 }]), strokeStyle(), { size: 1, tips: null, isAliased: false }, () => {})).toBe(false);
  });
});
