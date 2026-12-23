import { describe, expect, it } from "vitest";

import {
  CLIP_FILL_COMPOSITE,
  clipBalloonOutline,
  clipBalloonOutlinePieces,
  clipMainBalloons,
  clipVectorFillComposite,
  clipVectorFillPaint,
  isClipBalloonStampVisible,
} from "../chunked-sqlite-vector-paint";
import { clipVectorShape, type ClipVectorPolyline } from "../chunked-sqlite-vector-path";
import { CLIP_VECTOR_BALLOON_FLAG as FLAG, type ClipVectorObject } from "../chunked-sqlite-vector-types";

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };
const RED = { r: 255, g: 0, b: 0 };
const BLUE = { r: 0, g: 0, b: 255 };

/** 꺾은선으로 닫힌 말풍선 하나. `points`의 외접 사각형보다 넉넉한 사각형을 머리에 적는다. */
function balloon(points: readonly (readonly [number, number])[], overrides: Partial<ClipVectorObject> = {}): ClipVectorObject {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    kind: "balloon",
    headerSize: 96,
    commonSize: 72,
    pointSize: 88,
    commonPointSize: 88,
    flags: 0x118,
    curve: "polyline",
    closed: true,
    bounds: { left: Math.min(...xs) - 5, top: Math.min(...ys) - 5, right: Math.max(...xs) + 5, bottom: Math.max(...ys) + 5 },
    mainColor: BLACK,
    subColor: WHITE,
    opacity: 1,
    redraw: null,
    brushStyleId: 7,
    brushSize: null,
    fillStyleId: 9,
    lineSize: 2,
    balloonFlags: FLAG.outline | FLAG.merge | 0x20,
    seed: 1,
    points: {
      count: points.length,
      x: Float64Array.from(xs),
      y: Float64Array.from(ys),
      flags: new Uint32Array(points.length),
      pressure: new Float32Array(points.length).fill(1),
      controls: null,
      details: null,
    },
    ...overrides,
  };
}

const square = (left: number, top: number, size: number, overrides: Partial<ClipVectorObject> = {}): ClipVectorObject =>
  balloon([[left, top], [left + size, top], [left + size, top + size], [left, top + size]], overrides);

/** CSP의 꼬리 도구가 만드는 꼬리: 자기 색·선 크기·설정이 없다. */
const TAIL: Partial<ClipVectorObject> = { balloonFlags: FLAG.tail | FLAG.outline | FLAG.merge, brushStyleId: 0, fillStyleId: 0, lineSize: 0, mainColor: RED, subColor: BLUE, opacity: 0.25 };

describe("주 말풍선", () => {
  it("꼬리는 앞에서 가장 가까운 꼬리 아닌 말풍선을 따르고, 나머지는 자신이다", () => {
    const [stray, first, tail, second, tailA, tailB] = [
      square(0, 0, 10, TAIL),
      square(0, 0, 10),
      square(0, 0, 10, TAIL),
      square(0, 0, 10),
      square(0, 0, 10, TAIL),
      square(0, 0, 10, { ...TAIL, balloonFlags: 0x313 }),
    ];
    expect(clipMainBalloons([stray, first, tail, second, tailA, tailB])).toEqual([stray, first, first, second, second, second]);
    expect(clipMainBalloons([stray, first, tail, second, tailA, tailB])[0]).toBe(stray);
    expect(clipMainBalloons([])).toEqual([]);
  });

  it("말풍선이 아닌 객체를 만나면 주 말풍선이 끊긴다", () => {
    const other = square(0, 0, 10, { kind: "stroke", balloonFlags: null });
    const tail = square(0, 0, 10, TAIL);
    const main = square(0, 0, 10);
    const mains = clipMainBalloons([main, other, tail]);
    expect(mains[1]).toBe(other);
    expect(mains[2]).toBe(tail);
  });
});

describe("안쪽을 칠하는 값", () => {
  const main = square(0, 0, 10, { mainColor: BLACK, subColor: RED, opacity: 0.5, fillStyleId: 21 });

  it("말풍선은 주 말풍선의 보조 색·불투명도·채움 설정을 쓴다", () => {
    expect(clipVectorFillPaint(main, main)).toEqual({ color: RED, opacity: 0.5, fillStyleId: 21 });
    expect(clipVectorFillPaint(square(0, 0, 10, TAIL), main)).toEqual({ color: RED, opacity: 0.5, fillStyleId: 21 });
  });

  it("자기 채움(0x200)은 색은 그대로 두고 불투명도 1과 자기 채움 설정을 쓴다", () => {
    const own = square(0, 0, 10, { ...TAIL, balloonFlags: FLAG.tail | FLAG.ownFill, fillStyleId: 33 });
    expect(clipVectorFillPaint(own, main)).toEqual({ color: RED, opacity: 1, fillStyleId: 33 });
    expect(clipVectorFillPaint({ ...own, fillStyleId: 0 }, main)).toEqual({ color: RED, opacity: 1, fillStyleId: 0 });
  });

  it("채우지 않음(0x40)은 주 말풍선의 것만 본다", () => {
    const hollow = { ...main, balloonFlags: FLAG.outline | FLAG.noFill };
    expect(clipVectorFillPaint(hollow, hollow)).toBeNull();
    expect(clipVectorFillPaint(square(0, 0, 10, TAIL), hollow)).toBeNull();
    expect(clipVectorFillPaint(square(0, 0, 10, { balloonFlags: FLAG.tail | FLAG.ownFill }), hollow)).toBeNull();
    expect(clipVectorFillPaint(square(0, 0, 10, { balloonFlags: FLAG.tail | FLAG.noFill }), main)).not.toBeNull();
  });

  it("채움 객체는 자기 주 색과 불투명도를 쓰고, 획은 안쪽이 없다", () => {
    const fill = square(0, 0, 10, { kind: "fill", mainColor: BLUE, subColor: RED, opacity: 0.75, fillStyleId: 4, balloonFlags: null });
    expect(clipVectorFillPaint(fill, fill)).toEqual({ color: BLUE, opacity: 0.75, fillStyleId: 4 });
    expect(clipVectorFillPaint({ ...fill, fillStyleId: null }, fill)?.fillStyleId).toBe(0);
    const stroke = square(0, 0, 10, { kind: "stroke", balloonFlags: null, fillStyleId: null });
    expect(clipVectorFillPaint(stroke, stroke)).toBeNull();
    expect(clipVectorFillPaint({ ...stroke, kind: null }, stroke)).toBeNull();
  });

  it("합성 번호 0은 말풍선 비트가 있을 때만 알파 바꾸기가 된다", () => {
    expect(clipVectorFillComposite({ flags: 0x118 }, { compositeMode: 0 })).toBe(CLIP_FILL_COMPOSITE.replaceAlpha);
    expect(clipVectorFillComposite({ flags: 0x112 }, { compositeMode: 0 })).toBe(CLIP_FILL_COMPOSITE.normal);
    expect(clipVectorFillComposite({ flags: 0x118 }, { compositeMode: 27 })).toBe(CLIP_FILL_COMPOSITE.erase);
    expect(clipVectorFillComposite({ flags: 0x112 }, { compositeMode: 5 })).toBe(5);
  });
});

describe("테두리를 찍는 값", () => {
  it("주 말풍선의 주 색·선 크기·브러시 설정이다", () => {
    expect(clipBalloonOutline(square(0, 0, 10, { mainColor: RED, lineSize: 3.5, brushStyleId: 12 }))).toEqual({ color: RED, size: 3.5, brushStyleId: 12 });
  });

  it("테두리 비트, 브러시 설정, 크기 가운데 하나라도 없으면 그리지 않는다", () => {
    expect(clipBalloonOutline(square(0, 0, 10, { balloonFlags: 0x120 }))).toBeNull();
    expect(clipBalloonOutline(square(0, 0, 10, { brushStyleId: 0 }))).toBeNull();
    expect(clipBalloonOutline(square(0, 0, 10, { brushStyleId: null }))).toBeNull();
    expect(clipBalloonOutline(square(0, 0, 10, { lineSize: null }))).toBeNull();
    expect(clipBalloonOutline(square(0, 0, 10, { lineSize: 9e-9 }))).toBeNull();
    expect(clipBalloonOutline(square(0, 0, 10, { lineSize: 1e-8 }))).not.toBeNull();
  });
});

describe("찍기 하나를 감추는 규칙", () => {
  const visible = (objects: readonly ClipVectorObject[], index: number, x: number, y: number): boolean =>
    isClipBalloonStampVisible(objects, objects.map((object) => clipVectorShape(object, 0.1)), index, x, y);

  it("합치기(0x100)는 같은 목록의 다른 닫힌 모양 안에 들면 감춘다", () => {
    const objects = [square(0, 0, 100), square(90, 40, 40), square(300, 300, 10)];
    expect(visible(objects, 0, 100, 60)).toBe(false);
    expect(visible(objects, 0, 100, 20)).toBe(true);
    expect(visible(objects, 1, 95, 60)).toBe(false);
    expect(visible(objects, 1, 120, 60)).toBe(true);
    // 자기 안쪽은 보지 않는다.
    expect(visible(objects, 2, 305, 305)).toBe(true);
  });

  it("상대가 말풍선이 아니어도 감추지만, 닫힌 모양이 아니면 감추지 않는다", () => {
    const stroke = { kind: "stroke", balloonFlags: null } as const;
    expect(visible([square(0, 0, 100), square(90, 40, 40, stroke)], 0, 100, 60)).toBe(false);
    expect(visible([square(0, 0, 100), square(90, 40, 40, { closed: false })], 0, 100, 60)).toBe(true);
  });

  it("자기 채움(0x200)이 함께 있으면 안에 든 찍기만 보인다", () => {
    const inner = { balloonFlags: FLAG.outline | FLAG.merge | FLAG.ownFill };
    const objects = [square(0, 0, 100), square(90, 40, 40, inner)];
    expect(visible(objects, 1, 95, 60)).toBe(true);
    expect(visible(objects, 1, 120, 60)).toBe(false);
    expect(visible([square(0, 0, 100, inner)], 0, 50, 0)).toBe(false);
  });

  it("합치기가 없으면 뒤에 이어진 컷 틀(0x400)만 감춘다", () => {
    const frame = { balloonFlags: FLAG.outline | FLAG.frame };
    const plain = { balloonFlags: FLAG.outline as number };
    const objects = [square(0, 0, 100, frame), square(50, 0, 100, frame), square(0, 50, 100, plain)];
    expect(visible(objects, 0, 100, 20)).toBe(false);
    expect(visible(objects, 0, 50, 100)).toBe(true);
    expect(visible(objects, 1, 50, 20)).toBe(true);
    expect(visible(objects, 2, 50, 50)).toBe(true);
    // 말풍선이 아닌 객체에서 찾기를 멈춘다.
    const stroke = square(0, 0, 1, { kind: "stroke", balloonFlags: null });
    expect(visible([objects[0]!, stroke, objects[1]!], 0, 100, 20)).toBe(true);
    // 자기 채움은 합치기의 판정만 뒤집는다.
    expect(visible([square(0, 0, 100, { balloonFlags: FLAG.outline | FLAG.ownFill })], 0, 50, 0)).toBe(true);
  });
});

describe("보이는 테두리", () => {
  const corners = (line: ClipVectorPolyline): number[][] => Array.from(line.x, (x, at) => [x, line.y[at]!]);
  const places = (line: ClipVectorPolyline): number[][] => Array.from(line.segment, (segment, at) => [segment, line.t[at]!]);

  it("겹치지 않으면 둘레 전체가 한 줄이고 처음과 끝의 자리가 같다", () => {
    const pieces = clipBalloonOutlinePieces([square(0, 0, 10), square(100, 100, 10)], { tolerance: 0.1 })!;
    expect(pieces.map((lines) => lines.map(corners))).toEqual([
      [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]],
      [[[100, 100], [110, 100], [110, 110], [100, 110], [100, 100]]],
    ]);
    expect(places(pieces[0]![0]!)).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [3, 1]]);
  });

  it("주 말풍선과 꼬리는 서로의 안쪽에서 끊기고, 시작점을 지나는 줄은 하나로 잇는다", () => {
    // 꼬리는 주 말풍선의 오른쪽 변을 (100, 40)과 (100, 60)에서 가로지른다.
    const tail = balloon([[80, 40], [140, 40], [140, 60], [80, 60]], TAIL);
    const pieces = clipBalloonOutlinePieces([square(0, 0, 100), tail], { tolerance: 0.1 })!;
    expect(pieces[0]!.map(corners)).toEqual([[[100, 60], [100, 100], [0, 100], [0, 0], [100, 0], [100, 40]]]);
    expect(places(pieces[0]![0]!)).toEqual([[1, 0.6], [2, 0], [3, 0], [0, 0], [1, 0], [1, 0.4]]);
    expect(pieces[1]!.map(corners)).toEqual([[[100, 40], [140, 40], [140, 60], [100, 60]]]);
    expect(places(pieces[1]![0]!)).toEqual([[0, 1 / 3], [1, 0], [2, 0], [2, 2 / 3]].map(([segment, t]) => [segment, expect.closeTo(t!, 12)]));
  });

  it("한 꼭짓점만 다른 말풍선 안으로 들어가도 끊는다", () => {
    const pieces = clipBalloonOutlinePieces([balloon([[0, 0], [60, 30], [0, 60]]), square(50, 20, 30)], { tolerance: 0.1 })!;
    expect(pieces[0]!.map(corners)).toEqual([[[50, expect.closeTo(35, 12)], [0, 60], [0, 0], [50, expect.closeTo(25, 12)]]]);
  });

  it("다른 말풍선 안에 든 테두리는 모두 감추고, 테두리가 없는 객체는 비운다", () => {
    const pieces = clipBalloonOutlinePieces([square(0, 0, 100), square(20, 20, 10), square(200, 0, 10, { balloonFlags: 0x120 })], { tolerance: 0.1 })!;
    expect(pieces.map((lines) => lines.length)).toEqual([1, 0, 0]);
    const inverted = clipBalloonOutlinePieces([square(0, 0, 100, { balloonFlags: 0x310 })], { tolerance: 0.1 })!;
    expect(inverted).toEqual([[]]);
  });

  it("여러 번 끊기면 줄이 여럿이고, 열린 모양은 시작점에서 잇지 않는다", () => {
    const bar = balloon([[-20, 40], [120, 40], [120, 60], [-20, 60]]);
    const pieces = clipBalloonOutlinePieces([square(0, 0, 100), bar], { tolerance: 0.1 })!;
    expect(pieces[0]!.map(corners)).toEqual([
      [[0, 40], [0, 0], [100, 0], [100, 40]],
      [[100, 60], [100, 100], [0, 100], [0, 60]],
    ]);
    expect(pieces[1]!.map(corners)).toEqual([
      [[0, 60], [-20, 60], [-20, 40], [0, 40]],
      [[100, 40], [120, 40], [120, 60], [100, 60]],
    ]);
    const open = balloon([[0, 0], [100, 0], [100, 100], [0, 100], [0, 1]], { closed: false });
    const cut = clipBalloonOutlinePieces([open, balloon([[80, 40], [140, 40], [140, 60], [80, 60]], TAIL)], { tolerance: 0.1 })!;
    expect(cut[0]!.map(corners)).toEqual([[[0, 0], [100, 0], [100, 40]], [[100, 60], [100, 100], [0, 100], [0, 1]]]);
  });

  it("곡선 둘레도 끊고, 자리의 구간과 t를 곡선에서 고른다", () => {
    const round = square(0, 0, 100, { curve: "spline" });
    const bar = balloon([[40, 40], [200, 40], [200, 60], [40, 60]]);
    const [lines] = clipBalloonOutlinePieces([round, bar], { tolerance: 0.05 })!;
    expect(lines).toHaveLength(1);
    const line = lines![0]!;
    expect(line.y[0]).toBeCloseTo(60, 9);
    expect(line.y.at(-1)).toBeCloseTo(40, 9);
    expect(line.x[0]).toBeGreaterThan(100);
    expect([line.segment[0], line.segment.at(-1)]).toEqual([1, 1]);
    // 오른쪽 구간은 (100, 0)에서 (100, 100)으로 가며 위아래로 대칭이다.
    expect(line.t[0]! + line.t.at(-1)!).toBeCloseTo(1, 6);
    expect(line.t[0]).toBeGreaterThan(0.5);
  });

  it("컷 틀은 뒤의 컷 틀이 앞의 테두리를 가린다", () => {
    const frame = { balloonFlags: FLAG.outline | FLAG.frame };
    const pieces = clipBalloonOutlinePieces([square(0, 0, 100, frame), square(50, -50, 100, frame)], { tolerance: 0.1 })!;
    expect(pieces[0]!.map(corners)).toEqual([[[100, 50], [100, 100], [0, 100], [0, 0], [50, 0]]]);
    expect(pieces[1]!.map(corners)).toEqual([[[50, -50], [150, -50], [150, 50], [50, 50], [50, -50]]]);
  });

  it("꼭짓점이나 견줄 짝이 한도를 넘으면 null이다", () => {
    const objects = [square(0, 0, 100), square(90, 40, 40)];
    // 꼭짓점은 5개씩 10개, 짝은 객체마다 2 + 5 × 5다.
    expect(clipBalloonOutlinePieces(objects, { tolerance: 0.1, maxVertices: 10, maxComparisons: 54 })).not.toBeNull();
    expect(clipBalloonOutlinePieces(objects, { tolerance: 0.1, maxVertices: 9 })).toBeNull();
    expect(clipBalloonOutlinePieces(objects, { tolerance: 0.1, maxComparisons: 53 })).toBeNull();
    expect(clipBalloonOutlinePieces([square(0, 0, 10), square(500, 0, 10)], { tolerance: 0.1, maxComparisons: 4 })).not.toBeNull();
    expect(clipBalloonOutlinePieces([square(0, 0, 10), square(500, 0, 10)], { tolerance: 0.1, maxComparisons: 3 })).toBeNull();
  });

  /** 줄의 변마다 덮는 자리(구간 번호 + t)의 범위. 다른 구간으로 가는 변은 그 구간의 시작에서 끝난다. */
  const spans = (line: ClipVectorPolyline): [number, number][] =>
    Array.from({ length: line.x.length - 1 }, (_, edge): [number, number] => {
      const segment = line.segment[edge]!;
      return [segment + line.t[edge]!, segment + (line.segment[edge + 1] === segment ? line.t[edge + 1]! : 1)];
    });

  it("무작위 모양에서도 둘레의 자리마다 찍기 하나의 규칙과 답이 같다", () => {
    let state = 20260;
    const random = (): number => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return state / 2 ** 32;
    };
    const flags = [0x130, 0x111, 0x410, 0x10, 0x330, 0x130];
    let checked = 0;
    let hidden = 0;
    for (let round = 0; round < 60; round += 1) {
      const objects = Array.from({ length: 2 + Math.floor(random() * 4) }, () => {
        const [cx, cy, size] = [random() * 200, random() * 200, 40 + random() * 120];
        const count = 3 + Math.floor(random() * 6);
        const points = Array.from({ length: count }, (_, at): [number, number] => {
          const angle = (at / count) * 2 * Math.PI;
          const reach = size * (0.4 + 0.6 * random());
          return [cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach];
        });
        const curve = random() < 0.5 ? "polyline" : "spline";
        const bounds = { left: -400, top: -400, right: 800, bottom: 800 };
        return balloon(points, { curve, bounds, balloonFlags: flags[Math.floor(random() * flags.length)]!, brushStyleId: 7, lineSize: 2 });
      });
      const shapes = objects.map((object) => clipVectorShape(object, 0.1));
      const pieces = clipBalloonOutlinePieces(objects, { tolerance: 0.1 })!;
      objects.forEach((_, index) => {
        const outline = shapes[index]!.outline;
        for (let at = 1; at < outline.x.length; at += 1) {
          const u = random();
          const x = outline.x[at - 1]! + (outline.x[at]! - outline.x[at - 1]!) * u;
          const y = outline.y[at - 1]! + (outline.y[at]! - outline.y[at - 1]!) * u;
          const place = outline.segment[at - 1]! + outline.t[at - 1]! + u * ((outline.segment[at] === outline.segment[at - 1] ? outline.t[at]! : 1) - outline.t[at - 1]!);
          const covered = pieces[index]!.some((line) => spans(line).some(([from, to]) => place >= from && place <= to));
          const visible = isClipBalloonStampVisible(objects, shapes, index, x, y);
          checked += 1;
          if (!visible) hidden += 1;
          expect(covered).toBe(visible);
        }
      });
    }
    expect(checked).toBeGreaterThan(5_000);
    expect(hidden).toBeGreaterThan(checked / 5);
    expect(hidden).toBeLessThan((checked * 4) / 5);
  });
});
