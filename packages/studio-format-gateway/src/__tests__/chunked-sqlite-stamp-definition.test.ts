/** 획을 걷는 차례를 설계 문서 3.9·3.25절에 적은 대로 구간마다 따로 셈해, 무작위 획에서 모듈과 견준다. */
import { describe, expect, it } from "vitest";

import { graphWith, manual } from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { seededRandom, strokeOf, strokeStyle, type StrokePointSpec } from "../../../../tests/corpus/formats/chunked-sqlite-stroke-fixtures";
import { clipBrushStamp, type ClipBrushStampPoint } from "../chunked-sqlite-brush-stamp";
import { createClipBrushTipPicker, type ClipBrushTips } from "../chunked-sqlite-brush-tips";
import { visitClipStamps } from "../chunked-sqlite-stamp-path";
import { clipVectorSegmentCurve, clipVectorSegmentTangent } from "../chunked-sqlite-vector-path";
import { clipVectorPointPen, clipVectorSegmentPen } from "../chunked-sqlite-vector-pen";
import { CLIP_VECTOR_POINT_FLAG as FLAG, CLIP_VECTOR_POINT_VALUE as CELL } from "../chunked-sqlite-vector-types";

import type { ClipBrushStyle } from "../chunked-sqlite-brush-types";
import type { ClipVectorObject } from "../chunked-sqlite-vector-types";

const ON = manual({ flags: 1 });
const BY_PRESSURE = manual({ flags: 0x11, pressureMin: 0.2, pressureGraph: graphWith(null, [[0, 0], [1, 1]]) });
const RANDOM_SIZE = manual({ flags: 0x81, randomMin: 0.4 });

interface Options {
  readonly size: number;
  readonly tips: ClipBrushTips | null;
  readonly isAliased: boolean;
}

/** 찍기마다 자리, 크기, 진하기 둘, 두께, 회전, 그림 번호. */
type Row = readonly number[];

/** 곡선의 길이와, 길이 `s`에서의 t. */
function ruler(object: ClipVectorObject, segment: number): { readonly length: number; readonly at: (s: number) => number } {
  const curve = clipVectorSegmentCurve(object, segment);
  const chords = (pieces: number): number[] => {
    const stops = Array.from({ length: pieces + 1 }, (_value, index) => curve(index / pieces));
    return stops.slice(1).map((to, index) => Math.hypot(to.x - stops[index]!.x, to.y - stops[index]!.y));
  };
  const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
  if (object.curve === "polyline") {
    const length = sum(chords(1));
    return { length, at: (s) => s / length };
  }
  const guess = sum(chords(4));
  const length = guess < 20 ? guess : sum(chords(Math.min(255, Math.floor(guess / 4))));
  const table = chords(Math.min(255, Math.max(4, Math.floor(length / 4))));
  return {
    length,
    at: (s) => {
      let before = 0;
      for (const [index, chord] of table.entries()) {
        if (chord > 1e-8 && s <= before + chord) return (index + (s - before) / chord) / table.length;
        before += chord;
      }
      return 1;
    },
  };
}

function literalStamps(object: ClipVectorObject, style: ClipBrushStyle, { size, tips, isAliased }: Options): Row[] {
  const { count, x, y, flags, details } = object.points;
  if (details === null) throw new Error("점의 칸이 없다");
  const rows: Row[] = [];
  const usesTip = (style.integers.StyleFlag & 0x10) !== 0;
  // 회전에 더하지 않더라도 0x40이 있으면 선의 방향을 쓰는 설정으로 친다.
  const usesDirection = (style.integers.RotationEffector & 0x40) !== 0;
  const hardness = usesTip ? 0 : style.values.Hardness;
  // 뾰족한 끝의 진하기는 이웃한 점의 흐름 × 점의 배율 × 굳기다. 흐름에는 필압이 걸리고, 배율을 그대로 쓰는 점에는 걸리지 않는다.
  const flowAt = ({ pressure, directFlow }: ClipBrushStampPoint): number => style.values.FlowBase * (style.effectors.FlowEffector === BY_PRESSURE && !directFlow ? 0.2 + 0.8 * pressure : 1);
  const sharp = { width: (1 - hardness) * 0.2, opacity: (own: ClipBrushStampPoint): number => flowAt(own) * own.opacity * hardness };
  const cell = (index: number, column: "stampOffset" | "cornerLength" | "cornerX" | "cornerY"): number => details.values[index * CELL.stride + CELL[column]]!;

  const start = (index: number) => {
    const random = { state: details.randomState[index]! };
    const pick = tips === null || !usesTip ? null : createClipBrushTipPicker(tips, { state: details.randomState[0]! }, details.tipCounter[index]);
    let image: number | null = null;
    const chooseTip = pick === null ? undefined : (state: { state: number }, advance: boolean) => {
      const picked = pick(state, advance);
      image = picked.image?.id ?? null;
      return picked;
    };
    return (px: number, py: number, point: ClipBrushStampPoint, isDrawn: boolean): number => {
      const stamp = clipBrushStamp(style, point, size, random, { antiAliasOff: isAliased, advance: isDrawn, ...(chooseTip === undefined ? {} : { chooseTip }) });
      if (typeof stamp === "string") throw new Error(stamp);
      if (isDrawn && !stamp.tipEnded && stamp.size > 0 && stamp.flow > 0 && stamp.opacity > 0 && (!usesTip || image !== null)) rows.push([px, py, stamp.size, stamp.opacity, stamp.flow, stamp.thickness, stamp.rotation, image ?? 0]);
      return stamp.step;
    };
  };

  for (let index = 0; index < count; index += 1) {
    const length = cell(index, "cornerLength");
    if ((flags[index]! & FLAG.cornerExtension) !== 0 && length > 0) {
      const press = start(index);
      const own = clipVectorPointPen(object, index);
      const end = { width: sharp.width * own.width, opacity: sharp.opacity(own) * own.opacity };
      const isPlain = (style.integers.StyleFlag & 0x200) !== 0;
      for (let s = 0; s < length; ) {
        const u = s / length;
        const taper = (from: number, to: number): number => (isPlain ? (1 - u) * from + u * to : ((1 - u) + u * to) * from);
        s += press(x[index]! + cell(index, "cornerX") * s, y[index]! + cell(index, "cornerY") * s, { ...own, width: taper(own.width, end.width), opacity: taper(own.opacity, end.opacity) }, true);
      }
    }
    const press = start(index);
    let s = cell(index, "stampOffset");
    if (index === count - 1 && !object.closed) {
      const isOff = s > 1e-8 || (flags[index]! & FLAG.sharpEnd) !== 0 || (usesDirection && index > 0);
      if (!isOff) press(x[index]!, y[index]!, clipVectorPointPen(object, index), true);
      continue;
    }
    const { length: whole, at } = ruler(object, index);
    const [curve, tangent] = [clipVectorSegmentCurve(object, index), clipVectorSegmentTangent(object, index)];
    const pen = clipVectorSegmentPen(object, index, sharp);
    while (s < whole) {
      const t = at(s);
      const { x: dx, y: dy } = tangent(t);
      const degrees = (Math.atan2(dy, dx) * 180) / Math.PI;
      const { x: px, y: py } = curve(t);
      const isHeld = usesDirection && index === 0 && !object.closed && s === 0;
      s += press(px, py, usesDirection ? { ...pen(t), direction: degrees < 0 ? degrees + 360 : degrees } : pen(t), !isHeld);
    }
  }
  return rows;
}

/** 그림 셋을 차례 `order`로 고르는 끝 모양. 5는 획마다 섞은 차례로 한 번씩 쓴다. */
const tipsWith = (order: number): ClipBrushTips => ({ id: 1, order, flips: 0, images: [3, 5, 9].map((id) => ({ id, width: 2, height: 2, isColored: false, data: new Uint8Array(16).fill(255) })) });

describe("visitClipStamps: 정의대로 셈한 값", () => {
  it.each(["polyline", "spline", "quadratic-bezier", "cubic-bezier"] as const)("%s 획을 무작위로 만들어 견준다", (curve) => {
    const random = seededRandom(curve.length * 7);
    let compared = 0;
    for (let round = 0; round < 70; round += 1) {
      const chance = (share: number): boolean => random() < share;
      const count = 1 + Math.floor(random() * 5);
      // 짧은 것, 보통, 255조각을 넘는 긴 것을 섞는다.
      const reach = round % 10 === 0 ? 1_800 : round % 3 === 0 ? 12 : 90;
      const place = (): number => random() * reach;
      const points: StrokePointSpec[] = Array.from({ length: count }, () => ({
        x: place(),
        y: place(),
        pressure: random(),
        width: 0.4 + random(),
        opacity: 0.4 + random() * 0.6,
        angle: random() * 360,
        flags: (chance(0.2) ? FLAG.cornerExtension : 0) | (chance(0.2) ? FLAG.directWidth : 0) | (chance(0.2) ? FLAG.directOpacity : 0) | (chance(0.15) ? FLAG.sharpStart : 0) | (chance(0.15) ? FLAG.sharpEnd : 0),
        stampOffset: chance(0.4) ? 0 : random() * 4,
        randomState: Math.floor(random() * 2 ** 32),
        tipCounter: Math.floor(random() * 9),
        corner: [random() * 12, 0.6, -0.8],
      }));
      const inner = curve === "cubic-bezier" ? 2 : curve === "quadratic-bezier" ? 1 : 0;
      const object = strokeOf(points, { curve, closed: chance(0.3), ...(inner === 0 ? {} : { controls: Array.from({ length: count * inner * 2 }, place) }) });
      const usesTip = chance(0.3);
      const style = strokeStyle(
        { AutoIntervalType: 0, StyleFlag: (usesTip ? 0x10 : 0) | (chance(0.5) ? 0x200 : 0), RotationEffector: [0, 0x41, 0x81, 0xc1, 0x51][Math.floor(random() * 5)]!, AntiAlias: 1 },
        { IntervalBase: 0.2 + random() * 0.4, Hardness: chance(0.5) ? 1 : 0.6, FlowBase: 0.3 + random() * 0.7, RotationRandom: random(), RotationBase: 10 },
        { IntervalEffector: ON, FlowEffector: chance(0.5) ? BY_PRESSURE : ON, SizeEffector: chance(0.5) ? BY_PRESSURE : RANDOM_SIZE, OpacityEffector: chance(0.5) ? BY_PRESSURE : ON },
      );
      const options: Options = { size: 2 + random() * 6, tips: usesTip ? tipsWith([0, 1, 3, 5][round % 4]!) : null, isAliased: chance(0.2) };
      const rows: Row[] = [];
      expect(visitClipStamps(object, style, options, (x, y, { size, opacity, flow, thickness, rotation }, tip) => rows.push([x, y, size, opacity, flow, thickness, rotation, tip?.id ?? 0]))).toBe(true);
      const expected = literalStamps(object, style, options);
      expect(rows.length).toBe(expected.length);
      rows.forEach((row, at) => row.forEach((value, column) => expect(Math.abs(value - expected[at]![column]!)).toBeLessThan(1e-5)));
      compared += rows.length;
    }
    expect(compared).toBeGreaterThan(3_000);
  });
});
