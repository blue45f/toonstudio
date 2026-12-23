import { describe, expect, it } from "vitest";

import { manual } from "../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { seededRandom, strokeOf, strokeStyle } from "../../../../tests/corpus/formats/chunked-sqlite-stroke-fixtures";
import { isClipOutlinedStroke, layClipOutline } from "../chunked-sqlite-stroke-outline";
import { CLIP_VECTOR_POINT_FLAG as FLAG } from "../chunked-sqlite-vector-types";

import type { ClipStampClip } from "../chunked-sqlite-stamp-round";

const SIDE = 40;
const CLIP: ClipStampClip = { left: 0, top: 0, right: SIDE, bottom: SIDE };

describe("isClipOutlinedStroke", () => {
  const plain = strokeOf([{ x: 0, y: 0 }, { x: 9, y: 0 }]);
  const ON = manual({ flags: 1 });
  const byPressure = manual({ flags: 0x11 });
  type StyleArgs = Parameters<typeof strokeStyle>;
  const outlined = (integers: StyleArgs[0] = {}, values: StyleArgs[1] = {}, effectors: StyleArgs[2] = {}, isAliased = false): boolean =>
    isClipOutlinedStroke(plain, strokeStyle({ StyleFlag: 0x4000, ...integers }, values, effectors), isAliased);

  it("가장자리를 옅게 하지 않는 굳은 둥근 펜은 외곽선으로 그린다", () => {
    expect([outlined(), outlined({ StyleFlag: 0x4001 }), outlined({ StyleFlag: 0x1c608 })]).toEqual([true, true, true]);
    // 켜져 있어도 입력을 쓰지 않는 효과와, 필압으로 바뀌는 크기는 막지 않는다.
    expect(outlined({}, {}, { FlowEffector: ON, OpacityEffector: ON, SizeEffector: byPressure, ThicknessEffector: ON })).toBe(true);
  });

  it.each<{ name: string; args: Parameters<typeof outlined> }>([
    { name: "외곽선 표지가 없음", args: [{ StyleFlag: 0 }] },
    { name: "끝 모양 그림", args: [{ StyleFlag: 0x4010 }] },
    { name: "구간마다 찍기", args: [{ StyleFlag: 0x4002 }] },
    { name: "작은 찍기를 옅게 하기", args: [{ StyleFlag: 0x4004 }] },
    { name: "안티에일리어싱", args: [{ AntiAlias: 1 }] },
    { name: "크기와 상관없는 간격", args: [{ AutoIntervalType: 0 }] },
    { name: "종이 질감", args: [{ TextureFlag: 1 }] },
    { name: "분사", args: [{ SprayFlag: 1 }] },
    { name: "무작위 회전", args: [{ RotationEffector: 0x81 }] },
    { name: "옅은 흐름", args: [{}, { FlowBase: 0.9 }] },
    { name: "부드러운 끝", args: [{}, { Hardness: 0.9 }] },
    { name: "필압으로 바뀌는 흐름", args: [{}, {}, { FlowEffector: byPressure }] },
    { name: "필압으로 바뀌는 불투명도", args: [{}, {}, { OpacityEffector: byPressure }] },
    { name: "무작위 크기", args: [{}, {}, { SizeEffector: manual({ flags: 0x81 }) }] },
    { name: "납작한 펜", args: [{}, { ThicknessBase: 0.5 }, { ThicknessEffector: ON }] },
    { name: "필압으로 바뀌는 두께", args: [{}, {}, { ThicknessEffector: byPressure }] },
    { name: "풀지 못한 효과 칸", args: [{}, {}, { SizeEffector: null }] },
  ])("$name: 찍어서 그린다", ({ args }) => {
    expect(outlined(...args)).toBe(false);
  });

  it("흑백으로만 칠하는 레이어에서는 안티에일리어싱을 켠 펜도 외곽선으로 그린다", () => {
    expect(outlined({ AntiAlias: 2 }, {}, {}, true)).toBe(true);
    expect(outlined({ StyleFlag: 0x4004 }, {}, {}, true)).toBe(true);
    expect(outlined({ StyleFlag: 0x4010 }, {}, {}, true)).toBe(false);
  });

  it("처음이나 끝이 뾰족한 획과 이중 브러시는 찍어서 그린다", () => {
    const style = strokeStyle({ StyleFlag: 0x4000 });
    const ends = (start: number, end: number): boolean => isClipOutlinedStroke(strokeOf([{ x: 0, y: 0, flags: start }, { x: 9, y: 0, flags: end }]), style, false);
    expect([ends(0, 0), ends(FLAG.sharpStart, 0), ends(0, FLAG.sharpEnd), ends(FLAG.sharpEnd, FLAG.sharpStart)]).toEqual([true, false, false, true]);
    expect(isClipOutlinedStroke(plain, { ...style, dualStyle: style }, false)).toBe(false);
    expect(isClipOutlinedStroke(strokeOf([]), style, false)).toBe(false);
  });
});

describe("layClipOutline", () => {
  const covered = (x: readonly number[], y: readonly number[], radius: readonly number[], clip = CLIP): Set<number> => {
    const cells = new Set<number>();
    layClipOutline({ x: Float64Array.from(x), y: Float64Array.from(y), radius: Float64Array.from(radius) }, clip, (from, to, row) => {
      for (let column = from; column <= to; column += 1) cells.add(row * SIDE + column);
    });
    return cells;
  };

  it("화소의 (0.501, 0.501) 자리가 지나간 곳의 안에 있으면 덮는다", () => {
    const random = seededRandom(4);
    for (let round = 0; round < 40; round += 1) {
      const count = 1 + Math.floor(random() * 4);
      const [x, y, radius] = [30, 30, 7].map((most) => Array.from({ length: count }, () => (most === 7 ? 0.2 : 5) + random() * most)) as [number[], number[], number[]];
      const expected = new Set<number>();
      for (let cell = 0; cell < SIDE * SIDE; cell += 1) {
        const [px, py] = [(cell % SIDE) + 0.501, Math.floor(cell / SIDE) + 0.501];
        const isInside = x.some((startX, index) => {
          const next = Math.min(count - 1, index + 1);
          const [dx, dy] = [x[next]! - startX, y[next]! - y[index]!];
          const square = dx * dx + dy * dy;
          const along = square > 0 ? ((px - startX) * dx + (py - y[index]!) * dy) / square : -1;
          if (Math.hypot(px - startX, py - y[index]!) <= radius[index]!) return true;
          if (along < 0 || along > 1) return false;
          return Math.hypot(px - startX - dx * along, py - y[index]! - dy * along) <= radius[index]! + (radius[next]! - radius[index]!) * along;
        });
        if (isInside) expected.add(cell);
      }
      expect([...covered(x, y, radius)].toSorted((a, b) => a - b)).toEqual([...expected]);
    }
  });

  it("칠할 범위 안만 넘기고, 점이나 폭이 없으면 덮지 않는다", () => {
    const clip = { left: 8, top: 10, right: 20, bottom: 13 };
    const cells = covered([5, 30], [10, 14], [4, 4], clip);
    expect(cells.size).toBe(36);
    expect([...cells].every((cell) => cell % SIDE >= 8 && cell % SIDE < 20 && cell >= 10 * SIDE && cell < 13 * SIDE)).toBe(true);
    expect([covered([], [], []).size, covered([5, 30], [10, 14], [0, 0]).size]).toEqual([0, 0]);
  });
});
