/**
 * 레이어를 가리는 모양(`clip-plane.ts`)에 맞춰 폭 있는 선을 자른다.
 *
 * Studio의 마스크는 이미지 요소에만 걸린다. 그래서 벡터 레이어의 획은 가려진 곳을 잘라 내고 남은 선으로 옮긴다. 선을 따라가며 수직으로 자른 단면에서
 * 모양의 값을 재고 보이는 구간만 잇는다. 새 선의 원은 가려진 곳으로 들어가지 않아 잘린 끝이 둥글다.
 *
 * 선의 진하기는 하나뿐이라, 반쯤 가리는 모양(연한 마스크, 불투명도가 낮은 기준)은 이렇게 옮긴다. 선이 지나는 곳에서 가장 잘 보이는 값의 절반보다 연한
 * 곳은 가려진 것으로 보고, 남은 곳의 평균을 선의 진하기에 곱한다.
 */
import { clipInkBounds, isClipInkPieceVisible, simplifyClipInk, type ClipInk } from "./clip-ink";
import type { ClipEraseBudget } from "./clip-ink-erase";
import { createClipInkTracks, type ClipInkSection, type ClipInkSpan } from "./clip-ink-sections";
import type { ClipCover } from "./clip-plane";

/** 가려진 곳을 잘라 낸 선들. */
export interface ClipCoveredInk {
  readonly inks: readonly ClipInk[];
  /** 남은 선의 진하기에 곱할 값(0~1). */
  readonly opacity: number;
}

/** 모양이 고른지 미리 재 두는 네모의 한 변(칸). */
const TILE = 16;
/** 단면과 단면, 단면 안의 점과 점 사이의 거리(칸). */
const SPACING = 0.5;
/** 새 선의 원이 가려진 곳에 닿는지 볼 때 둘레에서 재는 방향의 수와, 반지름을 좁히는 횟수. */
const RING = Array.from({ length: 16 }, (_value, index) => [Math.cos((index * Math.PI) / 8), Math.sin((index * Math.PI) / 8)] as const);
const FIT_ROUNDS = 5;
/** 원의 둘레가 경계에 스치는 것은 닿은 것으로 보지 않는다. */
const RING_SLACK = 0.95;
/** 남은 곳이 평균 이만큼 보이면 진하기를 바꾸지 않는다. 잘린 끝에서 잰 연한 값 때문에 선이 옅어지지 않게 한다. */
const SOLID = 0.95;
const TINY = 1e-9;

/** 단면을 고르게 나눈 점들의 값에서 보이는 구간을 찾는다. 경계는 이웃한 두 값 사이에서 곧게 나눈다. */
function visibleSpans(values: readonly number[], radius: number, threshold: number): readonly ClipInkSpan[] {
  const spans: ClipInkSpan[] = [];
  const at = (index: number): number => radius * ((2 * index) / (values.length - 1) - 1);
  let from: number | null = null;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    const before = values[index - 1];
    const edge = before === undefined || before === value ? at(index) : at(index - 1 + (threshold - before) / (value - before));
    if (value >= threshold) from ??= edge;
    else if (from !== null) {
      spans.push([from, edge]);
      from = null;
    }
  }
  if (from !== null) spans.push([from, radius]);
  return spans.filter(([low, high]) => high - low > TINY || radius <= TINY);
}

/** 모양 하나로 여러 선을 자르는 함수를 만든다. 남은 계산 횟수가 모자라면 null을 준다. */
export function createClipInkCutter({ grid, plane }: ClipCover, budget: ClipEraseBudget): (ink: ClipInk) => ClipCoveredInk | null {
  const { width, height, density } = grid;
  const columns = Math.ceil(width / TILE);
  const lowest = new Uint8Array(columns * Math.ceil(height / TILE)).fill(255);
  const highest = new Uint8Array(lowest.length);
  for (let index = 0; index < plane.length; index += 1) {
    const tile = Math.floor(index / width / TILE) * columns + Math.floor((index % width) / TILE);
    const value = plane[index]!;
    if (value < lowest[tile]!) lowest[tile] = value;
    if (value > highest[tile]!) highest[tile] = value;
  }
  const clamp = (value: number, count: number): number => Math.min(count - 1, Math.max(0, value));

  /** 네모(페이지 px)와 닿는 곳의 값이 모두 같으면 그 값, 아니면 null. */
  const evenValue = (left: number, top: number, right: number, bottom: number): number | null => {
    const tileOf = (at: number, count: number, side: number): number => Math.floor(clamp(Math.floor(at * density + side), count) / TILE);
    let [low, high] = [255, 0];
    for (let row = tileOf(top, height, -1); row <= tileOf(bottom, height, 1); row += 1) {
      for (let column = tileOf(left, width, -1); column <= tileOf(right, width, 1); column += 1) {
        low = Math.min(low, lowest[row * columns + column]!);
        high = Math.max(high, highest[row * columns + column]!);
        if (low !== high) return null;
      }
    }
    return low;
  };

  /** 페이지의 점에서 이웃한 네 칸을 곧게 섞은 값. */
  const valueAt = (x: number, y: number): number => {
    const u = clamp(x * density - 0.5, width);
    const v = clamp(y * density - 0.5, height);
    const column = Math.floor(u);
    const row = Math.floor(v);
    const right = clamp(column + 1, width);
    const below = clamp(row + 1, height) * width;
    const upper = plane[row * width + column]! * (1 - u + column) + plane[row * width + right]! * (u - column);
    const lower = plane[below + column]! * (1 - u + column) + plane[below + right]! * (u - column);
    return upper * (1 - v + row) + lower * (v - row);
  };

  const step = SPACING / density;

  /** 선의 단면들을 차례로 잰다. 계산 횟수가 모자라면 false다. */
  const measure = ({ x, y, radius }: ClipInk, visit: (section: ClipInkSection, radius: number, values: readonly number[]) => void): boolean => {
    const cut = (cx: number, cy: number, own: number, nx: number, ny: number, count: number): void => {
      const values = Array.from({ length: count + 1 }, (_value, index) => {
        const at = own * ((2 * index) / count - 1);
        return valueAt(cx + nx * at, cy + ny * at);
      });
      visit({ x: cx, y: cy, nx, ny }, own, values);
    };
    const last = x.length - 1;
    if (last === 0) {
      // 점 하나는 모양이 가장 가파르게 바뀌는 방향으로 자른다.
      const [cx, cy, own] = [x[0]!, y[0]!, radius[0]!];
      const across = valueAt(cx + own, cy) - valueAt(cx - own, cy);
      const down = valueAt(cx, cy + own) - valueAt(cx, cy - own);
      const steep = Math.hypot(across, down);
      cut(cx, cy, own, steep > 0 ? across / steep : 1, steep > 0 ? down / steep : 0, Math.min(256, Math.max(2, Math.ceil((2 * own) / step))));
      return true;
    }
    let dirX = 1;
    let dirY = 0;
    for (let segment = 0; segment < last; segment += 1) {
      const [x0, y0, r0] = [x[segment]!, y[segment]!, radius[segment]!];
      const [spanX, spanY, growth] = [x[segment + 1]! - x0, y[segment + 1]! - y0, radius[segment + 1]! - r0];
      const length = Math.hypot(spanX, spanY);
      if (length > 0) {
        dirX = spanX / length;
        dirY = spanY / length;
      }
      const widest = Math.max(r0, r0 + growth);
      const isEven = evenValue(Math.min(x0, x0 + spanX) - widest, Math.min(y0, y0 + spanY) - widest, Math.max(x0, x0 + spanX) + widest, Math.max(y0, y0 + spanY) + widest) !== null;
      const pieces = isEven ? 1 : Math.max(1, Math.ceil(length / step));
      const count = isEven ? 1 : Math.max(2, Math.ceil((2 * widest) / step));
      budget.checks -= pieces * count;
      if (budget.checks < 0) return false;
      for (let piece = 0; piece <= pieces; piece += 1) {
        const share = piece / pieces;
        cut(x0 + spanX * share, y0 + spanY * share, r0 + growth * share, -dirY, dirX, count);
      }
    }
    return true;
  };

  return (ink) => {
    const { left, top, right, bottom, widest } = clipInkBounds(ink);
    const even = evenValue(left, top, right, bottom);
    if (even !== null) return { inks: even > 0 ? [ink] : [], opacity: even / 255 };
    let peak = 0;
    if (!measure(ink, (_section, _radius, values) => { peak = values.reduce((most, value) => Math.max(most, value), peak); })) return null;
    if (peak <= 0) return { inks: [], opacity: 0 };
    const threshold = peak / 2;

    const tracks = createClipInkTracks();
    let touched = false;
    let sum = 0;
    let count = 0;
    const isClear = (x: number, y: number, radius: number): boolean => RING.every(([dx, dy]) => valueAt(x + dx * radius, y + dy * radius) >= threshold);
    const fit = (x: number, y: number, half: number): number => {
      sum += valueAt(x, y);
      count += 1;
      if (isClear(x, y, half * RING_SLACK)) return half;
      touched = true;
      let [low, high] = [0, half];
      for (let round = 0; round < FIT_ROUNDS; round += 1) {
        const middle = (low + high) / 2;
        if (isClear(x, y, middle)) low = middle;
        else high = middle;
      }
      return low;
    };
    const isMeasured = measure(ink, (section, radius, values) => {
      const spans = visibleSpans(values, radius, threshold);
      if (spans.length !== 1 || spans[0]![0] > -radius || spans[0]![1] < radius) touched = true;
      tracks.add(section, spans, fit);
    });
    if (!isMeasured) return null;
    const mean = count === 0 ? 0 : sum / count / 255;
    return {
      inks: touched ? tracks.inks().map((piece) => simplifyClipInk(piece)).filter((piece) => isClipInkPieceVisible(piece, widest)) : [ink],
      opacity: mean >= SOLID ? 1 : mean,
    };
  };
}
