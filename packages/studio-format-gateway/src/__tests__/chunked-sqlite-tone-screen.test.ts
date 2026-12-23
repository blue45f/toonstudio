/** 레이어 효과 '톤'의 망점. 문턱은 모양을 한 걸음씩 키우며 화소를 세는, 모듈과 따로 만든 계산과 견준다. */
import { describe, expect, it } from "vitest";

import { CLIP_TONE_LEVELS, createClipToneLattice, type ClipToneGrid, type ClipToneLattice, type ClipToneValues } from "../chunked-sqlite-tone-screen";

const SHAPE = { circle: 1, square: 2, rhombus: 3, line: 4, cross: 5, ellipse: 6, heart: 22 } as const;
type ShapeName = "circle" | "square" | "rhombus" | "line" | "cross" | "ellipse";

/** 간격이 `spacing`px인 망점. */
const screenOf = (spacing: number, angle: number, shape: keyof typeof SHAPE = "circle", overrides: Partial<ClipToneGrid> = {}): ClipToneLattice =>
  createClipToneLattice({ resolution: spacing * 50, frequency: 50, angle, dotShape: SHAPE[shape], calculation: 200, ...overrides })!;

/** 화소 하나의 값. */
const valueAt = (values: ClipToneValues, x: number, y: number): number => {
  const row = new Int16Array(1);
  values.readRow(x, y, row);
  return row[0]!;
};
/** 왼쪽 위가 (−20, −20)인 `edge`px 네모의 값. */
const patchOf = (values: ClipToneValues, edge = 60): readonly number[] =>
  Array.from({ length: edge }, (_value, y) => {
    const row = new Int16Array(edge);
    values.readRow(-20, y - 20, row);
    return [...row];
  }).flat();

/** 0.5를 올리는 반올림. */
const half = (value: number): number => Math.floor(value + 0.5);
const sidesOf = (spacing: number, angle: number): readonly [w: number, h: number] => {
  const turn = ((angle % 90) * Math.PI) / 180;
  return [half(spacing * Math.cos(turn)), half(spacing * Math.sin(turn))];
};

interface CellPixel {
  readonly x: number;
  readonly y: number;
  /** 칸의 가운데에서 잰 자리. */
  readonly cx: number;
  readonly cy: number;
}

/** 꼭짓점이 (0, 0), (w, h), (w − h, w + h), (−h, w)인 칸의 화소. 위쪽과 왼쪽 변에 걸린 것은 넣고 맞은편 변에 걸린 것은 뺀다. */
function cellPixels(w: number, h: number): readonly CellPixel[] {
  const pixels: CellPixel[] = [];
  for (let y = 0; y < w + h; y += 1) {
    for (let x = -h; x < w; x += 1) {
      const isInside = h === 0 || w === 0 ? true : h * x <= w * y && h * (x - w + h) > w * (y - w - h) && -w * x <= h * y && -w * (x - w + h) > h * (y - w - h);
      if (isInside) pixels.push({ x, y, cx: x - (w - h) / 2, cy: y - (w + h) / 2 });
    }
  }
  return pixels;
}

/** 네 변의 가운데를 이은 네모에 드는지. 가장 높은 점에서 내려오는 두 변에 걸린 것만 넣는다. */
function isInner({ cx, cy }: CellPixel, w: number, h: number): boolean {
  const middles = [[h, -w], [w, h], [-h, w], [-w, -h]].map(([mx, my]) => [mx! / 2, my! / 2] as const).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const [top, bottom] = [middles[0]!, middles[3]!];
  if (w === h) return top[0] <= cx && cx < bottom[0] && top[1] <= cy && cy < bottom[1];
  const slope = (w + h) / (w - h);
  return [slope, -1 / slope].every((s) => s * (cx - top[0]) + top[1] <= cy + 1e-9 && cy < s * (cx - bottom[0]) + bottom[1] - 1e-9);
}

/** 모양을 한 걸음씩 키우면서, 농도마다 목표한 수가 될 때까지 화소를 위에서부터 찍는다. */
function grownThresholds(w: number, h: number, shape: ShapeName, isAlongFirst: boolean): readonly number[] {
  const pixels = cellPixels(w, h);
  const side = w + h;
  const step = side * Math.fround(0.01);
  const length = Math.hypot(w, h);
  const [cos, sin] = [w / length, h / length];
  const levels = pixels.map(() => CLIP_TONE_LEVELS);
  const targets = Array.from({ length: CLIP_TONE_LEVELS + 1 }, (_value, level) => half((level / CLIP_TONE_LEVELS) * pixels.length));
  let count = 0;
  const grow = (from: number, to: number, start: number, change: number, isPast: (size: number) => boolean, covers: (pixel: CellPixel, size: number) => boolean): void => {
    let size = start;
    for (let level = from; level <= to; level += 1) {
      while (!isPast(size) && pixels.filter((pixel) => covers(pixel, size)).length < targets[level]!) size += change;
      if (isPast(size)) return;
      pixels.forEach((pixel, index) => {
        if (count < targets[level]! && levels[index] === CLIP_TONE_LEVELS && covers(pixel, size)) {
          levels[index] = level;
          count += 1;
        }
      });
    }
  };
  const turned = ({ cx, cy }: CellPixel, ox = 0, oy = 0): readonly [number, number] => {
    const [x, y] = [cx - 0.1 - ox, cy - 0.1 - oy];
    return [x * cos + y * sin, y * cos - x * sin];
  };
  if (shape === "circle" || shape === "ellipse") {
    const squash = shape === "ellipse" ? 0.75 : 1;
    const limit = ((side + 1) / 2) ** 2;
    const near = (pixel: CellPixel, size: number, ox = 0, oy = 0): boolean => {
      const [u, v] = turned(pixel, ox, oy);
      return (u * squash) ** 2 + v * v < size;
    };
    const corners = [[-(w - h), -side], [side, -(w - h)], [w - h, side], [-side, w - h]].map(([x, y]) => [x! / 2, y! / 2] as const);
    grow(0, 2048, 0, step, (size) => size > limit, (pixel, size) => isInner(pixel, w, h) && near(pixel, size));
    grow(2048, 4096, limit, -step, (size) => size < 0, (pixel, size) => isInner(pixel, w, h) || corners.every(([ox, oy]) => !near(pixel, size, ox, oy)));
    return levels;
  }
  const within = (value: number, size: number): boolean => -size <= value && value < size;
  grow(0, 4096, 0, step, (size) => size > side * 2, (pixel, size) => {
    const [u, v] = turned(pixel);
    if (shape === "line") return within(isAlongFirst ? v : u, size);
    if (shape === "rhombus") return within((u + v) / Math.SQRT2, size) && within((u - v) / Math.SQRT2, size);
    return within(u, size) && within(v, size);
  });
  return shape === "cross" ? levels.map((level) => CLIP_TONE_LEVELS - level) : levels;
}

/** 한 변에 묶는 칸의 수와, 묶음 안에서 칸마다 문턱을 옮기는 차례. */
const JOINED: Readonly<Record<number, readonly number[]>> = { 2: [1, 3, 4, 2], 3: [1, 9, 3, 6, 5, 7, 4, 8, 2], 4: [1, 9, 3, 11, 13, 5, 15, 7, 4, 12, 2, 10, 16, 8, 14, 6] };

/** 무늬 한 벌에서 문턱이 다른 화소. */
function strayPixels(tile: ClipToneValues, w: number, h: number, joined: number, levels: readonly number[]): readonly string[] {
  const pixels = cellPixels(w, h);
  return JOINED[joined]!.flatMap((order, cell) => {
    const [first, second] = [cell % joined, Math.floor(cell / joined)];
    const shift = half(((order - 1) * (4096 / pixels.length)) / joined ** 2);
    return pixels.flatMap(({ x, y }, index) => {
      const at = [x + first * w - second * h, y + first * h + second * w] as const;
      const [found, wanted] = [valueAt(tile, ...at), Math.min(4096, levels[index]! + shift)];
      return found === wanted ? [] : [`${at.join(",")}: ${found} ≠ ${wanted}`];
    });
  });
}

/** 농도마다 찍히는 화소를 그린 글자. */
const picture = (tile: ClipToneValues, width: number, height: number, isInked: (value: number) => boolean = (value) => value === 1): readonly string[] =>
  Array.from({ length: height }, (_row, y) => Array.from({ length: width }, (_cell, x) => (isInked(valueAt(tile, x, y)) ? "#" : ".")).join(""));

describe("촘촘한 망점의 문턱", () => {
  const CASES: readonly (readonly [spacing: number, angle: number, joined: number])[] = [[8, 0, 2], [10, 45, 2], [9, 30, 2], [9, 60, 2], [12, 75, 2], [16, 15, 2], [5.6, 20, 3], [5.6, 120, 3], [4, 45, 4], [4.2, 160, 4], [3, 0, 4], [12, 89, 2]];

  it.each(["circle", "square", "rhombus", "line", "cross", "ellipse"] as const)("%s: 모양을 한 걸음씩 키우며 센 것과 같고, 칸을 묶어 문턱을 조금씩 옮긴다", (shape) => {
    for (const [spacing, angle, joined] of CASES) {
      const [w, h] = sidesOf(spacing, angle);
      const levels = grownThresholds(w, h, shape, angle % 180 < 90);
      expect({ spacing, angle, stray: strayPixels(screenOf(spacing, angle, shape, { calculation: 100 }).thresholds(), w, h, joined, levels) }).toEqual({ spacing, angle, stray: [] });
    }
  });

  it("농도에 비례하는 수의 화소를 찍는다", () => {
    const tile = screenOf(20, 0).thresholds();
    const values = patchOf(tile, 40);
    const inked = (level: number): number => values.filter((value) => value < level).length / values.length;
    for (const level of [410, 1024, 2048, 3072, 3686]) expect(inked(level)).toBeCloseTo(level / 4096, 2);
  });

  it("CSP의 계산 번호가 200부터인 선은 한 걸음에 드는 화소를 한쪽 가장자리부터, 선을 따라 찍는다", () => {
    const [w, h] = sidesOf(12, 30);
    const pixels = cellPixels(w, h);
    const step = (w + h) * Math.fround(0.01);
    const length = Math.hypot(w, h);
    /** 각도마다 선을 따라가는 방향. */
    const along = { 30: [w, h], 120: [-h, w], 210: [-w, -h], 300: [h, -w] } as const;
    for (const angle of [30, 120, 210, 300] as const) {
      const [dx, dy] = along[angle];
      const ranked = pixels
        .map(({ cx, cy }, index) => ({ index, ring: Math.floor(Math.abs((cy - 0.1) * dx - (cx - 0.1) * dy) / length / step), over: cy * dx - cx * dy, on: cx * dx + cy * dy }))
        .sort((a, b) => a.ring - b.ring || a.over - b.over || a.on - b.on);
      const levels = new Array<number>(pixels.length);
      ranked.forEach(({ index }, rank) => (levels[index] = Math.ceil((4096 * (rank + 0.5)) / pixels.length)));
      expect({ angle, stray: strayPixels(screenOf(12, angle, "line").thresholds(), w, h, 2, levels) }).toEqual({ angle, stray: [] });
    }
    const linesAt = (calculation: number) => patchOf(screenOf(12, 30, "line", { calculation }).thresholds());
    expect(linesAt(199)).toEqual(linesAt(100));
    expect(linesAt(200)).not.toEqual(linesAt(199));
  });
});

describe("성긴 망점의 문턱", () => {
  /** 농도 `level`에서 가운데를 기준으로 돌린 자리 (u, v)를 찍는지. `near`는 왼쪽 위로 당긴 자리다. */
  const DRAWN: Readonly<Record<ShapeName, (level: number, at: readonly [number, number], near: readonly [number, number], pitch: number) => boolean>> = {
    square: (level, [u, v], _near, pitch) => Math.max(Math.abs(u), Math.abs(v)) < (Math.sqrt(level / 4096) * pitch) / 2 + 1e-7,
    cross: (level, [u, v], _near, pitch) => Math.max(Math.abs(u), Math.abs(v)) >= (Math.sqrt((4096 - level) / 4096) * pitch) / 2 + 1e-7,
    rhombus: (level, [u, v], _near, pitch) => Math.abs(u) + Math.abs(v) < (level / 4096) * pitch + 1e-7,
    line: (level, [, v], _near, pitch) => Math.abs(v) < ((level / 4096) * pitch) / 2 + 1e-7,
    circle: (level, _at, near, pitch) => isRoundDrawn(level, near, pitch, 1, 4094),
    ellipse: (level, _at, near, pitch) => isRoundDrawn(level, near, pitch, 0.75, 4096),
  };
  /** 절반까지는 가운데의 원이고, 그 뒤로는 네 꼭짓점에 구멍이 남는다. 원이 안쪽 네모를 넘으면 잘라 낸다. */
  const isRoundDrawn = (level: number, [u, v]: readonly [number, number], pitch: number, squash: number, levels: number): boolean => {
    const area = (count: number): number => (pitch * pitch * squash * count) / (levels * Math.PI);
    const isWithin = Math.abs(u) + Math.abs(v) < pitch / 2;
    if (level < 2048) return isWithin && (u * squash) ** 2 + v * v < area(level);
    return isWithin || [-1, 1].every((a) => [-1, 1].every((b) => ((u - (a * pitch) / 2) * squash) ** 2 + (v - (b * pitch) / 2) ** 2 >= area(4095 - level)));
  };

  it.each(["circle", "square", "rhombus", "line", "cross", "ellipse"] as const)("%s: 화소가 모양에 드는 가장 낮은 농도부터 찍는다", (shape) => {
    for (const [spacing, angle] of [[24, 0], [30, 45], [27, 30], [40, 70]] as const) {
      const [w, h] = sidesOf(spacing, angle);
      const pitch = Math.hypot(w, h);
      const tile = screenOf(spacing, angle, shape, { calculation: 100 }).thresholds();
      const turned = (x: number, y: number): readonly [number, number] => [(x * w + y * h) / pitch, (y * w - x * h) / pitch];
      const stray = cellPixels(w, h).flatMap(({ x, y, cx, cy }) => {
        const threshold = valueAt(tile, x, y);
        const drawnAt = (level: number): boolean => DRAWN[shape](level, turned(cx, cy), turned(cx - 0.1, cy - 0.1), pitch);
        const isRight = (threshold === 0 || !drawnAt(threshold)) && (threshold === 4095 || drawnAt(threshold + 1));
        return isRight ? [] : [`${x},${y}: ${threshold}`];
      });
      expect({ spacing, angle, stray }).toEqual({ spacing, angle, stray: [] });
      // 성긴 망점은 칸을 묶지 않는다. 옆 칸의 문턱이 같다.
      expect(cellPixels(w, h).every(({ x, y }) => valueAt(tile, x + w, y + h) === valueAt(tile, x, y))).toBe(true);
    }
  });

  it("각도가 90°를 넘는 선은 다른 변을 따라간다", () => {
    const levels = [0, 90, 135, 180, 270].map((angle) => screenOf(24, angle, "line", { calculation: 100 }).thresholds());
    const isSame = (tile: ClipToneValues, dx: number, dy: number): boolean => Array.from({ length: 40 }, (_value, x) => x).every((x) => valueAt(tile, x, 3 * x) === valueAt(tile, x + dx, 3 * x + dy));
    expect(levels.map((tile) => [isSame(tile, 1, 0), isSame(tile, 0, 1), isSame(tile, -1, 1), isSame(tile, 1, 1)])).toEqual([
      [true, false, false, false],
      [false, true, false, false],
      [false, false, true, false],
      [true, false, false, false],
      [false, true, false, false],
    ]);
  });

  it("CSP의 계산 번호가 200부터인 선은 한쪽 가장자리를 먼저 굵게 하고, 문턱을 16 단위로 맞춘다", () => {
    const rowsOf = (angle: number): readonly number[] => {
      const tile = screenOf(24, angle, "line").thresholds();
      return Array.from({ length: 24 }, (_value, at) => valueAt(tile, angle % 180 === 0 ? 5 : at, angle % 180 === 0 ? at : 5));
    };
    // 24줄을 가운데에서 두 줄씩 굵게 한다. 한 번에 341씩 진해지고, 그 절반(170 → 160)만큼 다른 쪽이 늦다.
    const near = Array.from({ length: 12 }, (_value, ring) => Math.floor(Math.trunc((ring * 2 * 4096) / 24) / 16) * 16 + 15);
    const far = near.map((level) => level + 160);
    expect(rowsOf(0)).toEqual([...[...far].reverse(), ...near]);
    expect(rowsOf(180)).toEqual([...[...near].reverse(), ...far]);
    expect(rowsOf(90)).toEqual([...[...near].reverse(), ...far]);
    expect(rowsOf(270)).toEqual([...[...far].reverse(), ...near]);
  });

  it("비스듬한 성긴 선도 0.2px씩 굵어지는 띠를 한쪽부터 찍는다", () => {
    const down = (level: number): number => Math.floor(level / 16) * 16;
    for (const [spacing, angle] of [[24, 30], [31, 200], [23, 107], [40, 315]] as const) {
      const [w, h] = sidesOf(spacing, angle);
      const pixels = cellPixels(w, h);
      const [dx, dy] = ([[w, h], [-h, w], [-w, -h], [h, -w]] as const)[Math.floor(angle / 90)]!;
      // 화소의 가운데에서 선까지의 거리. 먼저 찍는 쪽이 0 이상이다.
      const overs = pixels.map(({ cx, cy }) => ((cy + 0.5) * dx - (cx + 0.5) * dy) / Math.hypot(w, h));
      const bandOf = (over: number): number => Math.floor(Math.abs(over) / 0.2);
      const levelAt = (count: number): number => Math.trunc((count * 4096) / pixels.length);
      const wanted = overs.map((over) => {
        const [low, high] = [levelAt(overs.filter((other) => bandOf(other) < bandOf(over)).length), levelAt(overs.filter((other) => bandOf(other) <= bandOf(over)).length)];
        const middle = Math.trunc((high - low) / 2);
        const levels = high - low < 34 ? [down(low + middle), down(high)] : [down(low), down(low) + down(middle)];
        return Math.min(4096, levels[over < 0 ? 1 : 0]! + 15);
      });
      const tile = screenOf(spacing, angle, "line").thresholds();
      expect({ spacing, angle, found: pixels.map(({ x, y }) => valueAt(tile, x, y)) }).toEqual({ spacing, angle, found: wanted });
    }
  });

  it("한 번에 조금씩 진해지는 성긴 선은 두 쪽의 문턱을 따로 올림한다", () => {
    // 간격 120px: 두 줄마다 68씩 진해지므로 절반(34)을 16 단위로 내린다. 간격이 240px이면 두 줄마다 34나 35라 역시 나눠 내리고, 250px이면 32나 33이라 가운데 값을 바로 맞춘다.
    const thresholdsAt = (spacing: number): readonly number[] => {
      const tile = createClipToneLattice({ resolution: spacing * 5, frequency: 5, angle: 0, dotShape: SHAPE.line, calculation: 200 })!.thresholds();
      return [0, 1, 2, 3].flatMap((ring) => [valueAt(tile, 0, spacing / 2 + ring), valueAt(tile, 0, spacing / 2 - 1 - ring)]);
    };
    expect(thresholdsAt(120)).toEqual([0, 68, 136, 204].flatMap((low) => [Math.floor(low / 16) * 16 + 15, Math.floor(low / 16) * 16 + 32 + 15]));
    for (const spacing of [240, 250]) expect(thresholdsAt(spacing)).toEqual([0, 1, 2, 3].flatMap((ring) => {
      const [low, high] = [ring, ring + 1].map((count) => Math.trunc((count * 2 * 4096) / spacing)) as [number, number];
      return high - low < 34 ? [Math.floor((low + Math.trunc((high - low) / 2)) / 16) * 16 + 15, Math.floor(high / 16) * 16 + 15] : [Math.floor(low / 16) * 16 + 15, Math.floor(low / 16) * 16 + 16 + 15];
    }));
  });
});

describe("농도가 어디서나 같은 망점", () => {
  /** 칸 하나에서 찍는 화소의 수. */
  const countOf = (tile: ClipToneValues, w: number, h: number): number => cellPixels(w, h).reduce((sum, { x, y }) => sum + valueAt(tile, x, y), 0);

  /** 가운데에서 잰 자리가 모양에 들려면 모양이 얼마나 커야 하는지. */
  const SIZES = {
    circle: (u: number, v: number) => Math.hypot(u, v),
    ellipse: (u: number, v: number) => Math.hypot(u * 0.75, v),
    square: (u: number, v: number) => Math.max(Math.abs(u), Math.abs(v)),
    rhombus: (u: number, v: number) => (Math.abs(u) + Math.abs(v)) / Math.SQRT2,
  } as const;

  /** 선의 굵기를 반씩 좁힌다. 같은 수가 네 번째로 거듭 넘치면 그대로 두고, 아니면 21번째의 굵기를 쓴다. */
  function fittedLine(sizes: readonly number[], target: number, start: number): readonly boolean[] {
    let [size, step] = [start, start];
    const counts: number[] = [];
    for (;;) {
      const inked = sizes.map((own) => own < size);
      const count = inked.filter(Boolean).length;
      counts.push(count);
      const repeats = counts.filter((value, turn) => turn > 0 && value > target && value === counts[turn - 1]).length;
      if (count === target || (repeats === 4 && count > target && count === counts.at(-2)) || counts.length === 21) return inked;
      step /= 2;
      size += count < target ? step : -step;
    }
  }

  it("선: 줄을 끊지 않고 굵기를 반씩 좁힌다", () => {
    for (const [spacing, angle] of [[30, 45], [12, 0], [17, 30], [8, 100], [21, 250]] as const) {
      const [w, h] = sidesOf(spacing, angle);
      const pitch = Math.hypot(w, h);
      const pixels = cellPixels(w, h);
      const sizes = pixels.map(({ cx, cy }) => Math.abs(angle % 180 < 90 ? (cy - 0.1) * w - (cx - 0.1) * h : (cx - 0.1) * w + (cy - 0.1) * h) / pitch);
      // 45°에서는 화소 한 줄이 칸의 변에 꼭 걸려, 그 줄만 남는 97% 위에서는 소수 계산의 끝자리가 결과를 정한다.
      for (let percent = 1; percent < 97; percent += 7) {
        const wanted = fittedLine(sizes, half((percent / 100) * pixels.length), pitch / 2);
        const tile = screenOf(spacing, angle, "line").dots(percent);
        expect({ spacing, angle, percent, stray: pixels.filter(({ x, y }, index) => (valueAt(tile, x, y) === 1) !== wanted[index]).length }).toEqual({ spacing, angle, percent, stray: 0 });
      }
    }
  });

  /** 크기를 반씩 좁히며 목표한 수를 찾는다. 같은 수가 거듭 넘치면 그 크기로 위에서부터 목표한 수만 찍고 멈춘다. */
  function fittedDot(sizes: readonly number[], target: number, start: number): readonly boolean[] {
    let [size, step, before] = [start, start, 0];
    let isLimited = false;
    let inked: boolean[] = [];
    for (let turn = 0; turn < 20; turn += 1) {
      let count = 0;
      inked = sizes.map((own) => {
        const isIn = own < size && !(isLimited && count >= target);
        count += isIn ? 1 : 0;
        return isIn;
      });
      if (isLimited || count === target) break;
      isLimited = count === before && count > target;
      if (isLimited) continue;
      step /= 2;
      size += count < target ? step : -step;
      before = count;
    }
    return inked;
  }

  it.each(["circle", "ellipse", "square", "rhombus"] as const)("%s: 크기를 반씩 좁혀 농도만큼의 화소를 덮는다", (shape) => {
    for (const [spacing, angle] of [[30, 45], [12, 0], [17, 30], [8, 100]] as const) {
      const [w, h] = sidesOf(spacing, angle);
      const pitch = Math.hypot(w, h);
      const pixels = cellPixels(w, h);
      const sizes = pixels.map(({ cx, cy }) => SIZES[shape](((cx - 0.1) * w + (cy - 0.1) * h) / pitch, ((cy - 0.1) * w - (cx - 0.1) * h) / pitch));
      for (const percent of [0, 1, 5, 20, 37, 51, 66, 80, 99, 100]) {
        const target = half((percent / 100) * pixels.length);
        const wanted = fittedDot(sizes, target, shape === "square" ? pitch / 2 : pitch);
        const tile = screenOf(spacing, angle, shape).dots(percent);
        const stray = pixels.filter(({ x, y }, index) => (valueAt(tile, x, y) === 1) !== wanted[index]).length;
        expect({ spacing, angle, percent, stray }).toEqual({ spacing, angle, percent, stray: 0 });
        // 둥근 모양에서는 같은 크기에 드는 화소가 넷을 넘지 않는다. 사각형은 한 줄이 한꺼번에 든다.
        if (shape === "circle" || shape === "ellipse") expect(Math.abs(countOf(tile, w, h) - target)).toBeLessThanOrEqual(3);
      }
    }
  });

  it("원은 절반을 넘어도 구멍 모양이 되지 않고 커진다", () => {
    // 29개를 딱 맞게 덮는 크기가 없어, 넘치는 만큼을 맨 아랫줄에서 뺀다.
    expect(picture(screenOf(12, 0).dots(20), 12, 12)).toEqual(["............", "............", "............", "............", "....#####...", "....#####...", "....######..", "....######..", "....#####...", "......##....", "............", "............"]);
    const wide = picture(screenOf(12, 0).dots(70), 12, 12);
    expect(wide[6]).toBe(".###########");
    expect([wide[0]!.startsWith("..."), wide[0]!.endsWith("...")]).toEqual([true, true]);
  });

  it("십자는 나머지 농도의 사각형을 뒤집은 것이다", () => {
    const [cross, square] = [screenOf(24, 30, "cross").dots(30), screenOf(24, 30, "square").dots(70)];
    expect(patchOf(cross)).toEqual(patchOf(square).map((value) => 1 - value));
  });

  it("선은 화소의 줄을 나누지 않고, 농도를 넘는 가장 가는 굵기로 둔다", () => {
    expect(picture(screenOf(10, 0, "line").dots(25), 3, 10)).toEqual(["...", "...", "...", "...", "###", "###", "###", "...", "...", "..."]);
    expect(picture(screenOf(10, 90, "line").dots(30), 10, 2)).toEqual(["....###...", "....###..."]);
    expect(countOf(screenOf(10, 0, "line").dots(0), 10, 0)).toBe(0);
    expect(countOf(screenOf(10, 0, "line").dots(100), 10, 0)).toBe(100);
  });

  it("농도는 0~100%로 자른다", () => {
    expect(countOf(screenOf(10, 0).dots(-5), 10, 0)).toBe(0);
    expect(countOf(screenOf(10, 0).dots(140), 10, 0)).toBe(100);
  });
});

describe("격자", () => {
  it("칸의 두 변만큼 옮기면 같은 무늬이고, 첫 칸의 꼭짓점은 (0, 0)이다", () => {
    for (const [spacing, angle] of [[30, 30], [21.5, 45], [14, 0], [14, 89], [9, 63]] as const) {
      const [w, h] = sidesOf(spacing, angle);
      const tile = screenOf(spacing, angle).dots(30);
      for (const [x, y] of [[0, 0], [-7, 5], [13, -11], [40, 3]] as const) {
        const value = valueAt(tile, x, y);
        expect([valueAt(tile, x + w, y + h), valueAt(tile, x - h, y + w), valueAt(tile, x - 5 * w + 3 * h, y - 5 * h - 3 * w)]).toEqual([value, value, value]);
      }
      // 점의 가운데는 칸의 가운데이고, 꼭짓점은 비어 있다.
      expect(valueAt(tile, Math.round((w - h) / 2), Math.round((w + h) / 2))).toBe(1);
      expect([valueAt(tile, 0, 0), valueAt(tile, w, h), valueAt(tile, -h, w)]).toEqual([0, 0, 0]);
    }
  });

  it("선 수는 5~85로, 각도는 0~359°로 자르고, 간격은 3px보다 좁히지 않는다", () => {
    const pitchOf = (overrides: Partial<ClipToneGrid>): number => createClipToneLattice({ resolution: 600, frequency: 60, angle: 0, dotShape: 1, calculation: 200, ...overrides })!.pitch;
    expect(pitchOf({})).toBe(10);
    expect(pitchOf({ frequency: 1 })).toBe(120);
    expect(pitchOf({ resolution: 850, frequency: 300 })).toBe(10);
    expect(pitchOf({ resolution: 72, frequency: 60 })).toBe(3);
    expect(pitchOf({ angle: 45 })).toBeCloseTo(Math.hypot(7, 7), 9);
    expect(pitchOf({ angle: -45 })).toBe(10);
    expect(patchOf(screenOf(24, 720, "line").thresholds())).toEqual(patchOf(screenOf(24, 359, "line").thresholds()));
  });

  it("그림으로 된 모양은 원으로 바꾸고, 간격을 정할 수 없는 망점은 만들지 않는다", () => {
    expect(screenOf(24, 45, "heart")).toMatchObject({ shape: "circle", isSubstituted: true });
    expect(patchOf(screenOf(24, 45, "heart").thresholds())).toEqual(patchOf(screenOf(24, 45).thresholds()));
    for (const shape of ["circle", "square", "rhombus", "line", "cross", "ellipse"] as const) expect(screenOf(24, 45, shape)).toMatchObject({ shape, isSubstituted: false });
    for (const broken of [{ resolution: Number.NaN }, { frequency: Number.NaN }, { angle: Number.NaN }, { resolution: Infinity }]) {
      expect(createClipToneLattice({ resolution: 600, frequency: 60, angle: 0, dotShape: 1, calculation: 200, ...broken })).toBeNull();
    }
  });
});
