/**
 * @file chunked-sqlite-tone-screen.ts
 * @description 레이어 효과 '톤'의 망점을 CLIP STUDIO PAINT 5.1.5(macOS)가 찍는 식대로 만든다(32차 개정, 설계 문서 3.21절).
 *
 * 망점은 비스듬한 네모 칸을 되풀이한 것이다. 칸의 한 변은 해상도 ÷ 선 수이고, 각도만큼 돌린 두 변을 정수로 반올림해 화소에 맞춘다. 그래서 칸마다 같은
 * 화소가 찍힌다. 농도를 그림에서 가져오면 칸의 화소마다 «농도가 이보다 크면 찍는다»는 문턱을 두고, 농도를 하나로 정해 두면 칸에 점 하나를 그린다.
 *
 * - 촘촘한 망점의 문턱은 모양을 키우면서 화소가 드는 차례로 정한다. 농도만큼의 화소가 정확히 찍힌다. 화소가 적은 칸은 여러 칸을 묶어 칸마다 문턱을 조금씩
 *   옮긴다. 농도가 더 잘게 나뉘고, 이웃한 칸이 한꺼번에 커지지 않는다.
 * - 성긴 망점의 문턱은 화소가 모양에 들기 시작하는 농도를 식에서 바로 구한다.
 *
 * 사실의 출처는 CSP가 망점을 만드는 코드의 정적 분석(R1)이고, 제3자가 CSP의 출력과 화소를 견주어 적은 규칙(S1의 검증 기록 V6 6장)과 맞춰 보았다. 표본
 * 파일에는 켜진 톤이 없다. 디컴파일한 코드는 옮기지 않았다.
 */

/** 농도의 단계 수. 0이면 찍지 않고 4096이면 모두 찍는다. */
export const CLIP_TONE_LEVELS = 4096;
const HALF_LEVEL = CLIP_TONE_LEVELS / 2;
/** 이보다 촘촘한 망점은 이 간격(px)으로 찍는다. */
const MIN_PITCH = 3;
/** 이보다 성긴 망점은 화소의 차례가 아니라 모양의 식으로 정한다. */
const MAX_RANKED_PITCH = 20;
/** 화소의 자리를 왼쪽 위로 조금 당겨, 가운데에서 같은 거리에 있는 화소가 한꺼번에 들지 않게 한다. */
const NUDGE = 0.1;
/** 모양을 키우는 걸음(칸을 담는 네모의 한 변에 대한 비율. CSP는 단정도 상수를 쓴다). */
const GROWTH = Math.fround(0.01);
/** 성긴 모양의 변에 두는 여유(px). */
const EDGE = 1e-7;
/** 타원은 긴 축으로 이만큼 줄여 원으로 잰다. */
const ELLIPSE_SQUASH = 0.75;

export type ClipToneShape = "circle" | "square" | "rhombus" | "line" | "cross" | "ellipse";

/** 모양의 번호. 7은 노이즈(`chunked-sqlite-tone-noise.ts`)이고, 8부터는 꽃·하트 같은 그림이다. */
const SHAPES: Readonly<Record<number, ClipToneShape>> = { 1: "circle", 2: "square", 3: "rhombus", 4: "line", 5: "cross", 6: "ellipse" };
/** 이 계산 번호부터 선은 양쪽 가장자리를 한쪽씩 번갈아 키운다. */
const SORTED_LINE_CALCULATION = 200;

/** 한 변에 묶는 칸의 수와, 묶은 칸의 문턱을 옮기는 차례. 첫 칸부터 첫째 변을 따라 읽는다. */
const CELL_ORDERS = {
  1: [1],
  2: [1, 3, 4, 2],
  3: [1, 9, 3, 6, 5, 7, 4, 8, 2],
  4: [1, 9, 3, 11, 13, 5, 15, 7, 4, 12, 2, 10, 16, 8, 14, 6],
} as const;

export interface ClipToneGrid {
  /** 선 수의 기준 해상도(dpi)와 선 수(선/인치). */
  readonly resolution: number;
  readonly frequency: number;
  /** 각도(도). 시계 방향이다. */
  readonly angle: number;
  /** 모양의 번호. */
  readonly dotShape: number;
  /** CSP가 망점을 계산하는 방법의 번호. */
  readonly calculation: number;
}

/** 망점이 화소마다 내는 값. */
export interface ClipToneValues {
  /** (x, y)에서 오른쪽으로 이어지는 화소들의 값을 `row`에 채운다. 자리는 망점의 원점에서 잰다(px). */
  readonly readRow: (x: number, y: number, row: Int16Array) => void;
}

export interface ClipToneScreen {
  /** 옮기지 못하는 모양을 원으로 바꿨는지. */
  readonly isSubstituted: boolean;
  /** 화소마다의 문턱. 농도(0~4096)가 이보다 크면 찍는다. 농도가 4096이면 문턱과 상관없이 찍는다. */
  readonly thresholds: () => ClipToneValues;
  /** 농도(%)가 어디서나 같은 망점. 찍는 화소가 1이다. */
  readonly dots: (percent: number) => ClipToneValues;
}

/** 네모 칸을 되풀이하는 망점. 농도가 같은 망점의 원은 커져도 이웃한 원 사이가 구멍 모양이 되지 않는다. */
export interface ClipToneLattice extends ClipToneScreen {
  /** 망점의 간격(px). */
  readonly pitch: number;
  readonly shape: ClipToneShape;
}

/** 0.5를 0에서 먼 쪽으로 올리는 반올림. */
const round = (value: number): number => Math.trunc(value + (value < 0 ? -0.5 : 0.5));
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const modulo = (value: number, count: number): number => ((value % count) + count) % count;

/** 칸의 두 변은 (along, across)와 (−across, along)이다. */
interface ToneCell {
  readonly along: number;
  readonly across: number;
  /** 두 변의 길이. 넓이는 화소의 수와 같다. */
  readonly pitch: number;
  /** 위에서 아래로, 왼쪽에서 오른쪽으로 늘어놓은 칸의 화소. */
  readonly pixels: readonly CellPixel[];
}

type Point = readonly [u: number, v: number];

interface CellPixel {
  /** 칸의 첫 꼭짓점에서 잰 자리(px). */
  readonly x: number;
  readonly y: number;
  /** 네 변의 가운데를 이은 안쪽 네모에 드는지. 아니면 네 귀퉁이다. */
  readonly isInner: boolean;
  /** 칸의 가운데에서 두 변을 따라 잰 자리(px). */
  readonly place: Point;
  /** 왼쪽 위로 당긴 자리. */
  readonly nudged: Point;
}

/** 왼쪽 위 점이 칸에 드는 화소를 모은다. 위와 왼쪽 변에 걸린 것만 넣어 칸이 빈틈없이 이어진다. */
function cellOf(along: number, across: number): ToneCell {
  const area = along * along + across * across;
  const pitch = Math.sqrt(area);
  const pull: Point = [(NUDGE * (along + across)) / pitch, (NUDGE * (along - across)) / pitch];
  const pixels: CellPixel[] = [];
  for (let y = 0; y < along + across; y += 1) {
    for (let x = -across; x < along; x += 1) {
      // 두 변을 따라 잰 거리에 변의 길이를 곱한 값. 정수여서 어긋나지 않는다.
      const [first, second] = [x * along + y * across, y * along - x * across];
      if (first < 0 || first >= area) continue;
      // 첫째 변이 화소의 세로줄과 나란하면 가로로 훑는 범위가 곧 칸의 너비다.
      if (along > 0 && (second < 0 || second >= area)) continue;
      const [sum, difference] = [2 * (first + second), 2 * (along > across ? first - second : second - first)];
      const place: Point = [(first - area / 2) / pitch, (second - area / 2) / pitch];
      pixels.push({ x, y, isInner: sum >= area && sum < 3 * area && difference <= area && -difference < area, place, nudged: [place[0] - pull[0], place[1] - pull[1]] });
    }
  }
  return { along, across, pitch, pixels };
}

/**
 * 칸마다의 값을 네모난 표로 옮긴다. 표를 되풀이하면 캔버스가 채워지는데, 격자가 비스듬하므로 `rows`줄 아래로 가면 무늬가 옆으로 밀린다.
 * 한 변에 `joined`개씩 묶은 칸이 한 벌이고, `valueOf`는 묶음의 몇째 칸인지도 받는다.
 */
function tileOf({ along, across, pixels }: ToneCell, joined: number, valueOf: (pixel: number, cell: number) => number): ClipToneValues {
  const [w, h] = [along * joined, across * joined];
  const rows = gcd(w, h);
  const columns = (w * w + h * h) / rows;
  // 격자를 `rows`줄 내려가는 걸음이 옆으로 가는 거리.
  let slide = 0;
  for (let up = 0; up < columns; up += 1) {
    const rest = rows - up * h;
    if (w === 0 ? rest !== 0 : rest % w !== 0) continue;
    slide = modulo(up * w - (w === 0 ? 0 : (rest / w) * h), columns);
    break;
  }
  /** 줄 `y`의 값이 시작하는 자리와, `x = 0`인 화소가 거기서 떨어진 거리. */
  const lineAt = (y: number): { readonly start: number; readonly phase: number } => {
    const turns = Math.floor(y / rows);
    return { start: (y - turns * rows) * columns, phase: modulo(-turns * slide, columns) };
  };
  const values = new Int16Array(rows * columns);
  for (let cell = 0; cell < joined * joined; cell += 1) {
    const [first, second] = [cell % joined, Math.floor(cell / joined)];
    pixels.forEach(({ x, y }, pixel) => {
      const { start, phase } = lineAt(y + first * across + second * along);
      values[start + modulo(phase + x + first * along - second * across, columns)] = valueOf(pixel, cell);
    });
  }
  return {
    readRow: (x, y, row) => {
      const { start, phase } = lineAt(y);
      let column = modulo(phase + x, columns);
      for (let at = 0; at < row.length; at += 1) {
        row[at] = values[start + column]!;
        column = column + 1 === columns ? 0 : column + 1;
      }
    },
  };
}

/** 자리가 가운데에서 큰 모양까지의 어디쯤에 있는지. 원과 타원은 거리의 제곱이고, 나머지는 거리다. */
type Reach = (place: Point) => number;

/** 선은 두 변 가운데 각도(0~359)에 가까운 쪽을 따라간다. */
const followsFirstSide = (angle: number): boolean => angle % 180 < 90;

function reachOf(shape: ClipToneShape, angle: number): Reach {
  switch (shape) {
    case "circle":
      return ([u, v]) => u * u + v * v;
    case "ellipse":
      return ([u, v]) => (u * ELLIPSE_SQUASH) ** 2 + v * v;
    case "rhombus":
      return ([u, v]) => (Math.abs(u) + Math.abs(v)) * Math.SQRT1_2;
    case "line":
      return followsFirstSide(angle) ? ([, v]) => Math.abs(v) : ([u]) => Math.abs(u);
    default:
      return ([u, v]) => Math.max(Math.abs(u), Math.abs(v));
  }
}

const isRound = (shape: ClipToneShape): boolean => shape === "circle" || shape === "ellipse";

/** 네 꼭짓점 가운데 가장 가까운 것까지의 거리(`reach`로 잰 것). 절반보다 진한 망점은 꼭짓점의 구멍이 작아진 모양이다. */
function cornerReach(reach: Reach, pitch: number): Reach {
  const half = pitch / 2;
  return ([u, v]) => Math.min(reach([u - half, v - half]), reach([u - half, v + half]), reach([u + half, v - half]), reach([u + half, v + half]));
}

/** 선에서 화소를 고르는 차례: 선의 폭 방향으로 한쪽에서 다른 쪽으로, 같은 줄에서는 선을 따라. */
function lineOrder({ along, across, pixels }: ToneCell, angle: number): (a: number, b: number) => number {
  const sign = angle < 180 ? 1 : -1;
  const keys = pixels.map(({ x, y }) => {
    const [u, v] = [x * along + y * across, y * along - x * across];
    return followsFirstSide(angle) ? { over: v * sign, on: u * sign } : { over: -u * sign, on: v * sign };
  });
  return (a, b) => keys[a]!.over - keys[b]!.over || keys[a]!.on - keys[b]!.on;
}

/** 촘촘한 망점의 문턱. 농도 i에서는 칸의 화소 `round(i ÷ 4096 × 화소 수)`개를 찍는다. */
function rankedThresholds(cell: ToneCell, shape: ClipToneShape, { angle, calculation }: ClipToneGrid): Int16Array {
  const { along, across, pitch, pixels } = cell;
  const count = pixels.length;
  const side = along + across;
  const step = side * GROWTH;
  const indices = pixels.map((_pixel, index) => index);
  const thresholds = new Int16Array(count).fill(CLIP_TONE_LEVELS);
  /** 차례대로 문턱을 준다. `from`째부터 센다. */
  const assign = (order: readonly number[], from: number, lowest: number): void => {
    order.forEach((pixel, index) => {
      thresholds[pixel] = Math.max(lowest, Math.ceil(((2 * (from + index) + 1) * HALF_LEVEL) / count));
    });
  };
  const reach = reachOf(shape, angle);
  /** 모양을 몇 걸음 키웠을 때 드는지. */
  const steps = pixels.map(({ nudged }) => Math.floor(reach(nudged) / step));
  if (isRound(shape)) {
    // 농도가 절반이 될 때까지는 안쪽 네모에서 원이 커지고, 그 뒤로는 안쪽 네모를 채운 다음 꼭짓점의 구멍이 작아진다.
    const centre = indices.filter((index) => pixels[index]!.isInner).sort((a, b) => steps[a]! - steps[b]!).slice(0, round(count / 2));
    const limit = ((side + 1) / 2) ** 2;
    const toCorner = cornerReach(reach, pitch);
    const holes = pixels.map(({ isInner, nudged }) => (isInner ? 0 : Math.ceil((limit - toCorner(nudged)) / step)));
    const taken = new Set(centre);
    assign(centre, 0, 0);
    // 구멍이 다 작아져도 들지 않는 화소는 가장 진할 때만 찍힌다.
    assign(indices.filter((index) => !taken.has(index) && holes[index]! * step <= limit).sort((a, b) => holes[a]! - holes[b]!), centre.length, HALF_LEVEL);
    return thresholds;
  }
  const isSorted = shape === "line" && calculation >= SORTED_LINE_CALCULATION;
  const within = isSorted ? lineOrder(cell, angle) : (a: number, b: number): number => a - b;
  assign([...indices].sort((a, b) => steps[a]! - steps[b]! || within(a, b)), 0, 0);
  // 십자는 사각형을 뒤집은 것이다.
  return shape === "cross" ? thresholds.map((level) => CLIP_TONE_LEVELS - level) : thresholds;
}

/** 원의 넓이를 정하는 나눗수. 한가운데의 두 단계는 넓이가 같다. */
const CIRCLE_LEVELS = CLIP_TONE_LEVELS - 2;
/** 성긴 선이 한 번에 굵어지는 폭(px)과, 문턱을 맞추는 단위, 한 번에 이만큼 진해지면 단위로 나눠 맞춘다. */
const LINE_RING = 0.2;
const LINE_UNIT = 16;
const LINE_JUMP = 34;

/** 성긴 망점의 문턱. 화소가 모양에 드는 가장 낮은 농도의 바로 앞이다. */
function drawnThresholds(cell: ToneCell, shape: ClipToneShape, grid: ClipToneGrid): Int16Array {
  const { pitch, pixels } = cell;
  if (shape === "line" && grid.calculation >= SORTED_LINE_CALCULATION) return ringThresholds(cell, grid.angle);
  const reach = reachOf(shape, grid.angle);
  /** 곧은 변의 모양에서, 자리가 칸의 끝까지 가는 길의 어디쯤인지(0~1). */
  const share = (place: Point): number => (Math.max(0, reach(place) * (shape === "rhombus" ? Math.SQRT2 / 2 : 1) - EDGE) * 2) / pitch;
  const level = ({ place, nudged }: CellPixel): number => {
    switch (shape) {
      case "square":
        return CLIP_TONE_LEVELS * share(place) ** 2;
      case "cross":
        return Math.ceil(CLIP_TONE_LEVELS * (1 - share(place) ** 2)) - 1;
      case "rhombus":
      case "line":
        return CLIP_TONE_LEVELS * share(place);
      default: {
        const perArea = (shape === "ellipse" ? CLIP_TONE_LEVELS / ELLIPSE_SQUASH : CIRCLE_LEVELS) * Math.PI;
        const levelOf = (square: number): number => (square * perArea) / (pitch * pitch);
        const isInner = Math.abs(nudged[0]) + Math.abs(nudged[1]) < pitch / 2;
        if (isInner) return Math.min(HALF_LEVEL - 1, levelOf(reach(nudged)));
        return Math.max(HALF_LEVEL - 1, Math.ceil(CLIP_TONE_LEVELS - 1 - levelOf(cornerReach(reach, pitch)(nudged))) - 1);
      }
    }
  };
  return Int16Array.from(pixels, (pixel) => Math.min(CLIP_TONE_LEVELS - 1, Math.max(0, Math.floor(level(pixel)))));
}

/** 성긴 선의 문턱. 선을 양쪽으로 조금씩 굵게 하면서, 한쪽 가장자리를 먼저 찍고 다른 쪽을 나중에 찍는다. */
function ringThresholds({ along, across, pitch, pixels }: ToneCell, angle: number): Int16Array {
  const sign = angle < 180 ? 1 : -1;
  /** 화소의 가운데가 선의 한가운데에서 떨어진 거리(부호로 어느 쪽인지 가린다). */
  const overs = pixels.map(({ place: [u, v] }) => (followsFirstSide(angle) ? (v + (along - across) / 2 / pitch) * sign : -(u + (along + across) / 2 / pitch) * sign));
  const thresholds = new Int16Array(pixels.length).fill(CLIP_TONE_LEVELS);
  const down = (level: number): number => Math.floor(level / LINE_UNIT) * LINE_UNIT;
  const last = Math.ceil((along + across) / 2) + 0.5;
  let waiting = pixels.map((_pixel, index) => index);
  for (let width = LINE_RING; width < last && waiting.length > 0; width += LINE_RING) {
    const ring = waiting.filter((index) => Math.abs(overs[index]!) < width);
    if (ring.length === 0) continue;
    const done = pixels.length - waiting.length;
    const [low, high] = [done, done + ring.length].map((count) => Math.trunc((count * CLIP_TONE_LEVELS) / pixels.length)) as [number, number];
    const half = Math.trunc((high - low) / 2);
    const isJump = high - low >= LINE_JUMP;
    const near = down(isJump ? low : low + half) + LINE_UNIT;
    const far = (isJump ? down(low) + down(half) : down(high)) + LINE_UNIT;
    for (const index of ring) thresholds[index] = Math.min(CLIP_TONE_LEVELS, (overs[index]! < 0 ? far : near) - 1);
    waiting = waiting.filter((index) => Math.abs(overs[index]!) >= width);
  }
  return thresholds;
}

/** 크기를 반씩 좁혀 가며 점의 크기를 찾는 횟수. */
const FIT_ROUNDS = 20;
/** 선은 넘치는 크기에 이만큼 거듭 머무르면 그 굵기로 둔다. */
const LINE_STAYS = 3;

/** 칸의 화소 `target`개를 덮는 점. 크기로 딱 맞출 수 없으면 넘치는 만큼을 아래쪽 화소에서 뺀다. 선은 빼지 않는다. */
function fittedDot(reaches: readonly number[], target: number, start: number, isLine: boolean): Uint8Array {
  let [size, step, last, stays] = [start, start, 0, 0];
  let dot = new Uint8Array(reaches.length);
  for (let turn = 0; turn < FIT_ROUNDS + (isLine ? 1 : 0); turn += 1) {
    dot = Uint8Array.from(reaches, (reach) => (reach < size ? 1 : 0));
    const count = dot.reduce((sum, value) => sum + value, 0);
    if (count === target) break;
    if (count > target && count === last) {
      if (!isLine) {
        let left = target;
        return dot.map((value) => (value === 1 && (left -= 1) >= 0 ? 1 : 0));
      }
      if (stays === LINE_STAYS) break;
      stays += 1;
    }
    step /= 2;
    size += count < target ? step : -step;
    last = count;
  }
  return dot;
}

function fixedDots(cell: ToneCell, shape: ClipToneShape, angle: number, percent: number): Uint8Array {
  const { pitch, pixels } = cell;
  const density = Math.min(100, Math.max(0, percent)) / 100;
  if (shape === "cross") return fixedDots(cell, "square", angle, 100 - density * 100).map((value) => 1 - value);
  const reach = reachOf(shape, angle);
  const reaches = pixels.map(({ nudged }) => (isRound(shape) ? Math.sqrt(reach(nudged)) : reach(nudged)));
  return fittedDot(reaches, round(density * pixels.length), shape === "square" || shape === "line" ? pitch / 2 : pitch, shape === "line");
}

/** 간격마다 한 변에 묶는 칸의 수. */
const joinedCells = (pitch: number): keyof typeof CELL_ORDERS => (pitch > MAX_RANKED_PITCH ? 1 : pitch > 6 ? 2 : pitch > 5 ? 3 : 4);

/** 네모 칸을 되풀이하는 망점을 찍을 준비를 한다. 간격을 정할 수 없으면 null이다. */
export function createClipToneLattice(grid: ClipToneGrid): ClipToneLattice | null {
  // CSP는 선 수를 5~85로, 각도를 0~359도로 자른다.
  const spacing = Math.max(MIN_PITCH, grid.resolution / Math.min(85, Math.max(5, grid.frequency)));
  const angle = Math.min(359, Math.max(0, grid.angle));
  if (!Number.isFinite(spacing) || !Number.isFinite(angle)) return null;
  const turn = ((angle % 90) * Math.PI) / 180;
  const cell = cellOf(round(Math.cos(turn) * spacing), round(Math.sin(turn) * spacing));
  const shape = SHAPES[grid.dotShape] ?? "circle";
  const joined = joinedCells(cell.pitch);
  const thresholds = (): ClipToneValues => {
    const levels = (cell.pitch > MAX_RANKED_PITCH ? drawnThresholds : rankedThresholds)(cell, shape, { ...grid, angle });
    const shifts = CELL_ORDERS[joined].map((order) => round(((order - 1) * (CLIP_TONE_LEVELS / cell.pixels.length)) / (joined * joined)));
    return tileOf(cell, joined, (pixel, index) => Math.min(CLIP_TONE_LEVELS, levels[pixel]! + shifts[index]!));
  };
  return {
    pitch: cell.pitch,
    shape,
    isSubstituted: SHAPES[grid.dotShape] === undefined,
    thresholds,
    dots: (percent) => {
      const dot = fixedDots(cell, shape, angle, percent);
      return tileOf(cell, 1, (pixel) => dot[pixel]!);
    },
  };
}
