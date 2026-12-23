/**
 * @file chunked-sqlite-ribbon-paint.ts
 * @description 리본 획의 토막(`chunked-sqlite-ribbon.ts`)을 한 장의 그림으로 칠한다(31차 개정, 설계 문서 3.19절).
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 리본의 사각형을 칠하는 코드를 정적 분석해(R1) 알아냈다. 디컴파일한 코드는 옮기지 않았고 식만 자체
 * 표현으로 적었다.
 * - 사각형을 화소의 줄마다 위쪽 가장자리와 반 화소 아래의 두 줄로 자르고, 줄마다 그림의 자리를 두 변 사이에서 고르게 나눈다. 화소 하나는 네 자리에서
 *   그림의 화소를 하나씩 뽑아 평균한다. 안티에일리어싱이 꺼져 있으면 한 줄, 한 자리다.
 * - 띠의 옆선에서는 걸친 화소까지 칠하고, 이웃한 토막과 만나는 선에서는 버림으로 나눠 안쪽 화소를 두 번 칠하지 않는다. 옆선의 화소는 토막마다 따로
 *   자르므로 만나는 선 끝에서 드물게 빠지거나 겹친다.
 * - 그림을 줄여 그릴 때는(`AntiAlias` 2·3) 반씩 줄인 단계 가운데 필요한 배율보다 작지 않은 것을 쓴다. 단계는 세 개다(R0의 끝 모양은 모두 100·50·25%).
 * - 흐름은 불투명도를 넘지 않게 쌓인다. 색은 이번 토막이 더한 몫만큼 섞인다.
 */

import { halveClipPicture, type ClipPicture } from "./chunked-sqlite-picture";
import { clipRibbonSides, type ClipRibbon, type ClipRibbonPiece, type ClipRibbonSection } from "./chunked-sqlite-ribbon";

import type { ClipRgb } from "./chunked-sqlite-layer-color";

export interface ClipRibbonColors {
  /** 획의 주색. 그림의 검은 곳이 이 색이 된다. */
  readonly main: ClipRgb;
  /** 획의 보조색. 그림의 흰 곳이 이 색이 된다. */
  readonly sub: ClipRgb;
  /** 색 없이 덮은 정도만 담는 레이어에 그리는지(검정이나 흰색 하나만 쓰는 표현색). 그림의 밝은 곳일수록 옅어지고 색은 모두 `main`이다. */
  readonly isCoverageOnly?: boolean;
}

/** 칠한 리본(직선 알파 RGBA). */
export interface ClipRibbonPicture extends ClipPicture {
  /** 왼쪽 위의 자리(획의 좌표, px). */
  readonly x: number;
  readonly y: number;
  /** 획의 1px에 든 화소의 수. 아주 큰 그림만 1보다 작다. */
  readonly scale: number;
}

/** 그림 한 장의 화소 수 한도. 넘으면 줄여 칠한다. */
const MAX_PIXELS = 2 ** 24;
/** 줄인 단계의 최대(25 %). */
const MAX_REDUCTIONS = 2;
/** 그림의 자리를 세는 고정 소수점의 단위. */
const SOURCE_UNIT = 32_768;
/** 가로로 누운 변과 겹친 자리를 가리는 여유(R1). */
const TOLERANCE = 1e-8;
/** 흐름과 불투명도를 세는 단위(R1). */
const LEVELS = 32_768;
/** 이만큼 칠할 때마다 다른 일에 차례를 넘긴다. */
const PACE_PIECES = 16;

const EDGES = [0, 1, 2, 3] as const;

const reducedPictures = new WeakMap<ClipPicture, ClipPicture>();

/** 그리는 배율보다 작지 않은 가장 작은 단계. 같은 그림의 단계는 한 번만 만든다. */
function reducedTo(image: ClipPicture, ratio: number): { readonly picture: ClipPicture; readonly share: number } {
  let picture = image;
  let share = 1;
  for (let step = 0; step < MAX_REDUCTIONS && ratio <= share / 2 && picture.width > 1 && picture.height > 1; step += 1) {
    const reduced = reducedPictures.get(picture) ?? halveClipPicture(picture);
    reducedPictures.set(picture, reduced);
    picture = reduced;
    share /= 2;
  }
  return { picture, share };
}

/** 토막의 네 모서리(시작 오른쪽, 시작 왼쪽, 끝 왼쪽, 끝 오른쪽)와 그 모서리에 놓이는 그림의 자리. 변 i는 모서리 i에서 다음 모서리로 가고, 1과 3이 띠의 옆선이다. */
interface Quad {
  readonly x: readonly number[];
  readonly y: readonly number[];
  readonly u: readonly number[];
  readonly v: readonly number[];
}

/** 1도마다의 사인(451도까지). 90도의 배수에서는 정확히 0이거나 ±1이다. */
const SINES = Float64Array.from({ length: 452 }, (_value, degrees) => (degrees % 180 === 0 ? 0 : Math.sin((degrees * Math.PI) / 180)));

/** 각도(0~361도)의 사인. CSP는 1도마다의 값 사이를 곧게 잇는다(R1). */
function sineAt(degrees: number): number {
  const at = Math.floor(degrees);
  return SINES[at]! + (SINES[at + 1]! - SINES[at]!) * (degrees - at);
}

/** 단면에서 선의 진행 방향으로 본 오른쪽(`side` 1)과 왼쪽(−1) 끝. */
function sectionEnd({ x, y, direction, halfWidth }: ClipRibbonSection, side: 1 | -1): readonly [x: number, y: number] {
  return [x - side * halfWidth * sineAt(direction), y + side * halfWidth * sineAt(direction + 90)];
}

const cornersOf = ({ from, to }: ClipRibbonPiece): readonly (readonly [x: number, y: number])[] => [sectionEnd(from, 1), sectionEnd(from, -1), sectionEnd(to, -1), sectionEnd(to, 1)];

/** 모서리마다 그림의 자리(R1). `share`는 줄인 단계의 배율이다. */
function sourceCorners({ from, to, turn, isMirrored }: ClipRibbonPiece, { width, height }: ClipPicture, share: number): Pick<Quad, "u" | "v"> {
  const along = [from.source, from.source, to.source, to.source].map((source) => source * share);
  // 방향 0·3은 오른쪽이 그림의 처음(0)이고, 1·2는 오른쪽이 끝이다.
  const { across } = clipRibbonSides({ width, height }, turn);
  const isRightLast = (turn === 1 || turn === 2) !== isMirrored;
  const sides = [isRightLast, !isRightLast, !isRightLast, isRightLast].map((isLast) => (isLast ? across : 0));
  if (turn === 0) return { u: sides, v: along };
  if (turn === 1) return { u: along, v: sides };
  if (turn === 2) return { u: sides, v: along.map((value) => height - value) };
  return { u: along.map((value) => width - value), v: sides };
}

/** 변이 가로줄과 만난 자리와, 거기에 놓이는 그림의 자리. */
interface Crossing {
  readonly edge: number;
  readonly x: number;
  readonly u: number;
  readonly v: number;
}

type Span = readonly [left: Crossing, right: Crossing];

function meets({ y }: Quad, edge: number, row: number): boolean {
  const [start, end] = [y[edge]!, y[(edge + 1) % 4]!];
  return Math.abs(end - start) > TOLERANCE && row >= Math.min(start, end) && row <= Math.max(start, end);
}

/** 변을 잇는 직선이 가로줄 `row`와 만나는 자리. 변이 거기까지 닿지 않으면 곧게 늘인 자리다. */
function crossingAt({ x, y, u, v }: Quad, edge: number, row: number): Crossing {
  const next = (edge + 1) % 4;
  const share = (row - y[edge]!) / (y[next]! - y[edge]!);
  const at = (values: readonly number[]): number => values[edge]! + (values[next]! - values[edge]!) * share;
  return { edge, x: at(x), u: at(u), v: at(v) };
}

const isSame = (one: Crossing, other: Crossing): boolean => Math.abs(one.x - other.x) <= TOLERANCE;
const inOrder = (one: Crossing, other: Crossing): Span => (one.x <= other.x ? [one, other] : [other, one]);

/** 가로줄이 사각형 안을 지나는 구간. 꼬인 사각형이면 둘일 수 있다(R1). */
function spansAt(crossings: readonly Crossing[]): readonly Span[] {
  const [first, second, third] = crossings;
  if (first === undefined || second === undefined) return [];
  if (crossings.length < 4) return [inOrder(first, third !== undefined && isSame(first, second) ? third : second)];
  const [a, b, c, d] = crossings.toSorted((one, other) => one.x - other.x);
  if (a === undefined || b === undefined || c === undefined || d === undefined) return [];
  return isSame(a, b) && isSame(c, d) ? [[a, d]] : [[a, b], [c, d]];
}

/** 같은 구간을 반 화소 아래에서 다시 잰다. 거기까지 닿지 않는 변은 다른 변으로 잇는다(R1). */
function lowerSpan(quad: Quad, [left, right]: Span, row: number, isCrossed: boolean): Span {
  const others = EDGES.filter((edge) => edge !== left.edge && edge !== right.edge && meets(quad, edge, row))
    .map((edge) => crossingAt(quad, edge, row))
    .sort((one, other) => one.x - other.x);
  const follow = (side: Crossing, other: Crossing | undefined): Crossing => (isCrossed || meets(quad, side.edge, row) ? crossingAt(quad, side.edge, row) : (other ?? side));
  return [follow(left, others[0]), follow(right, others.at(-1))];
}

/** 줄 하나에서 칸마다 그림의 자리(고정 소수점). `du`·`dv`는 표본 하나만큼의 걸음이다. */
interface SourceRow {
  readonly u: number;
  readonly v: number;
  readonly du: number;
  readonly dv: number;
}

/** 구간의 두 끝에서 그림의 자리를 잇는다. 폭이 없는 구간이면 null이다. `samples`는 화소 하나에서 뽑는 자리의 수다. */
function sourceRow([left, right]: Span, column: number, samples: number): SourceRow | null {
  const width = right.x - left.x;
  if (!(width > 0)) return null;
  const [du, dv] = [(right.u - left.u) / width, (right.v - left.v) / width];
  const fixed = (value: number): number => Math.trunc(value * SOURCE_UNIT);
  // 안티에일리어싱이 꺼져 있으면 첫 칸이 변의 자리를 그대로 쓴다(R1).
  const shift = samples === 1 ? 0 : column - left.x;
  return { u: fixed(left.u + shift * du), v: fixed(left.v + shift * dv), du: fixed(du / samples), dv: fixed(dv / samples) };
}

const quantized = (value: number): number => Math.trunc(value * LEVELS + 0.50000001) / LEVELS;

/** 칠하는 그림. 색은 화소마다 셋씩이다. */
interface Canvas {
  readonly width: number;
  readonly height: number;
  readonly coverage: Float32Array;
  readonly colors: Uint8Array;
}

/** 토막 하나를 칠한다. `quad`는 그림의 화소 좌표다. */
function paintPiece(canvas: Canvas, quad: Quad, piece: ClipRibbonPiece, picture: ClipPicture, { antiAlias, buildsUp }: ClipRibbon, { main, sub, isCoverageOnly }: ClipRibbonColors): void {
  const { width: columns, height: rows, data } = picture;
  const isAlongX = piece.turn % 2 === 1;
  const samples = antiAlias === 0 ? 1 : 2;
  const [flow, opacity] = [quantized(piece.flow), quantized(piece.opacity)];
  const lastRow = Math.min(canvas.height, Math.ceil(Math.max(...quad.y)));
  for (let y = Math.max(0, Math.floor(Math.min(...quad.y))); y < lastRow; y += 1) {
    const crossings = EDGES.filter((edge) => meets(quad, edge, y)).map((edge) => crossingAt(quad, edge, y));
    for (const span of spansAt(crossings)) {
      const lower = samples === 1 ? span : lowerSpan(quad, span, y + 0.5, crossings.length === 4);
      const [left, right] = span;
      const isSide = ({ edge }: Crossing): boolean => samples === 2 && edge % 2 === 1;
      const from = isSide(left) ? Math.min(left.x, lower[0].x) : left.x;
      const to = isSide(right) ? Math.max(right.x, lower[1].x) : right.x;
      if (!(to > from)) continue;
      const start = Math.max(0, Math.floor(from));
      const end = Math.min(canvas.width, isSide(right) ? Math.ceil(to) : Math.floor(to));
      const still: SourceRow = { u: Math.trunc(left.u * SOURCE_UNIT), v: Math.trunc(left.v * SOURCE_UNIT), du: 0, dv: 0 };
      const upperRow = sourceRow(span, start, samples) ?? sourceRow(lower, start, samples) ?? still;
      const sources = samples === 1 ? [upperRow] : [upperRow, sourceRow(lower, start, samples) ?? upperRow];
      for (let x = start, o = y * canvas.width + start; x < end; x += 1, o += 1) {
        let hits = 0;
        let alpha = 0;
        let red = 0;
        let green = 0;
        let blue = 0;
        for (const { u, v, du, dv } of sources) {
          for (let k = (x - start) * samples, stop = k + samples; k < stop; k += 1) {
            let column = Math.floor((u + k * du) / SOURCE_UNIT);
            let row = Math.floor((v + k * dv) / SOURCE_UNIT);
            // 선을 따라가는 쪽은 그림의 끝 화소로 잇고, 폭 쪽의 바깥은 비어 있다.
            if (isAlongX) column = Math.min(columns - 1, Math.max(0, column));
            else row = Math.min(rows - 1, Math.max(0, row));
            if (column < 0 || row < 0 || column >= columns || row >= rows) continue;
            const p = (row * columns + column) * 4;
            const own = data[p + 3]!;
            if (own === 0) continue;
            hits += 1;
            alpha += own;
            red += data[p]!;
            green += data[p + 1]!;
            blue += data[p + 2]!;
          }
        }
        if (hits === 0) continue;
        let cover = (alpha / (255 * samples * samples)) * flow;
        red /= hits;
        green /= hits;
        blue /= hits;
        if (isCoverageOnly === true) {
          cover *= 1 - (0.298912 * red + 0.586611 * green + 0.114478 * blue) / 255;
          [red, green, blue] = [main.r, main.g, main.b];
        } else if (!piece.image.isColored) {
          const light = red / 255;
          red = main.r + (sub.r - main.r) * light;
          green = main.g + (sub.g - main.g) * light;
          blue = main.b + (sub.b - main.b) * light;
        }
        const before = canvas.coverage[o]!;
        const added = opacity * cover;
        const after = Math.max(before, buildsUp ? before + (opacity - before) * cover : added);
        if (!(after > 0)) continue;
        const share = Math.min(1, added / after);
        canvas.coverage[o] = after;
        const c = o * 3;
        canvas.colors[c] = Math.round(canvas.colors[c]! + (red - canvas.colors[c]!) * share);
        canvas.colors[c + 1] = Math.round(canvas.colors[c + 1]! + (green - canvas.colors[c + 1]!) * share);
        canvas.colors[c + 2] = Math.round(canvas.colors[c + 2]! + (blue - canvas.colors[c + 2]!) * share);
      }
    }
  }
}

/**
 * 리본 획을 칠한다. 그림의 칸은 획의 좌표에서 정수 자리에 맞춘다(줄여 칠할 때는 줄인 좌표의 정수 자리). 칠할 것이 없으면 null이다. `pace`는 토막 몇
 * 개마다 부른다(이벤트 루프 양보와 중단 확인).
 */
export async function paintClipRibbon(ribbon: ClipRibbon, colors: ClipRibbonColors, pace: () => Promise<void>): Promise<ClipRibbonPicture | null> {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const piece of ribbon.pieces) {
    for (const [x, y] of cornersOf(piece)) {
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (!(right > left) || !(bottom > top)) return null;
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / ((right - left) * (bottom - top))));
  const [originX, originY] = [Math.floor(left * scale), Math.floor(top * scale)];
  const [width, height] = [Math.max(1, Math.ceil(right * scale) - originX), Math.max(1, Math.ceil(bottom * scale) - originY)];
  const canvas: Canvas = { width, height, coverage: new Float32Array(width * height), colors: new Uint8Array(width * height * 3) };
  let painted = 0;
  for (const piece of ribbon.pieces) {
    if (painted % PACE_PIECES === 0) await pace();
    painted += 1;
    const { across } = clipRibbonSides(piece.image, piece.turn);
    const ratio = (2 * Math.max(piece.from.halfWidth, piece.to.halfWidth) * scale) / across;
    const { picture, share } = ribbon.antiAlias < 2 ? { picture: piece.image, share: 1 } : reducedTo(piece.image, ribbon.antiAlias === 3 ? ratio / 2 : ratio);
    const corners = cornersOf(piece);
    const quad: Quad = { x: corners.map(([x]) => x * scale - originX), y: corners.map(([, y]) => y * scale - originY), ...sourceCorners(piece, picture, share) };
    paintPiece(canvas, quad, piece, picture, ribbon, colors);
  }
  const data = new Uint8Array(width * height * 4);
  let isEmpty = true;
  for (let o = 0; o < canvas.coverage.length; o += 1) {
    const alpha = Math.round(canvas.coverage[o]! * 255);
    if (alpha === 0) continue;
    isEmpty = false;
    data.set(canvas.colors.subarray(o * 3, o * 3 + 3), o * 4);
    data[o * 4 + 3] = alpha;
  }
  return isEmpty ? null : { x: originX / scale, y: originY / scale, scale, width, height, data };
}
