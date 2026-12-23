/**
 * @file chunked-sqlite-water-edge-standard.ts
 * @description 수채 경계의 스타일 '표준'을 CLIP STUDIO PAINT 5.1.5(macOS)가 그리는 식대로 그림에 건다(33차 개정, 설계 문서 3.22절).
 *
 * 칠한 화소마다 가장 가까운 투명한 화소까지의 거리를 재고, 가까울수록 알파를 많이 더한다. 더하는 양은 둘레에서 가장 진한 화소의 알파에 비례한다. 색은 더한
 * 알파가 차지하는 비율만큼 어두워진다. 흐림 폭이 있으면 더할 것을 따로 그려 가우스 흐림을 건 뒤 겹치므로, 경계가 그림 밖으로도 번진다.
 */
import type { ClipColorPicture, ClipWaterEdgeArea, ClipWaterEdgePicture } from "./chunked-sqlite-water-edge-paint";

interface StandardWaterEdge {
  /** 경계가 닿는 거리(그림의 화소). */
  readonly radius: number;
  readonly opacity: number;
  readonly darkness: number;
  /** 흐림 폭(그림의 화소). */
  readonly blurWidth: number;
}

/** 쉴지 확인하는 간격(줄). */
const PACED_ROWS = 64;
/** 알파 255를 셈하는 값. */
const FULL = 32_768;
const LEAST_OPACITY = 0.01;
/** 투명한 화소에 붙은 화소에 더하는 배수. 안쪽은 이것보다 큰 값에서 곧게 줄어 닿는 거리에서 0이 된다. */
const RIM_GAIN = 3;
const INNER_GAIN = 10;
/** 어둡기 100%가 가장 밝은 채널에서 빼는 값(8비트). */
const DARKEST = 200;
/** 흐림의 무게는 흐림 폭에서 255분의 1이 된다. */
const BLUR_FALLOFF = Math.log(255);
const BLUR_FULL = 65_535;

/** 화소마다 더하는 양을 조금씩 달리하는 16×16 베이어 행렬(0~255). */
const GRAIN = ((): Uint8Array => {
  let rows = [[0]];
  while (rows.length < 16) {
    const quarter = (row: readonly number[], first: number, second: number): number[] => [...row.map((value) => value * 4 + first), ...row.map((value) => value * 4 + second)];
    rows = [...rows.map((row) => quarter(row, 0, 2)), ...rows.map((row) => quarter(row, 3, 1))];
  }
  return Uint8Array.from(rows.flat());
})();
const grainAt = (x: number, y: number): number => 0.95 + 0.0004 * GRAIN[((y & 15) << 4) | (x & 15)]!;

/** 8비트 알파를 15비트로 편다. */
const spreadAlpha = (alpha: number): number => ((alpha & 0xfe) << 7) | alpha;

/** 화소의 앞뒤와 위아래로 `reach`칸 안에서 가장 큰 알파. 넘긴 자리의 값은 0이다. */
function peakAlphas({ width: stride, data }: ClipColorPicture, { left, top, width, height }: ClipWaterEdgeArea, reach: number): (row: number, column: number) => number {
  // 자리마다 그 자리부터 뒤로 2 × reach + 1칸의 값을 모은다. 앞을 reach칸 비워 두면 가운데에서 본 값이 된다.
  const pitch = width + reach;
  const peaks = new Uint8Array(pitch * (height + reach));
  for (let row = 0; row < height; row += 1) {
    for (let column = 0, at = ((top + row) * stride + left) * 4 + 3, to = (row + reach) * pitch + reach; column < width; column += 1, at += 4, to += 1) peaks[to] = data[at]!;
  }
  for (let length = 1; length < 2 * reach + 1; ) {
    const step = Math.min(length, 2 * reach + 1 - length);
    for (let start = 0; start < peaks.length; start += pitch) {
      const line = peaks.subarray(start, start + pitch);
      for (let at = 0; at + step < pitch; at += 1) line[at] = Math.max(line[at]!, line[at + step]!);
    }
    for (let at = 0; at + step * pitch < peaks.length; at += 1) peaks[at] = Math.max(peaks[at]!, peaks[at + step * pitch]!);
    length += step;
  }
  return (row, column) => peaks[row * pitch + column]!;
}

/** 줄마다, 화소에 더할 알파(0~32768의 배수)를 구한다. 위에서 아래로 한 줄씩 부른다. */
function createRimMeter(picture: ClipColorPicture, area: ClipWaterEdgeArea, { radius, opacity }: StandardWaterEdge): (row: number, rims: Float64Array) => void {
  const { width: stride, data } = picture;
  const { left, top, width, height, origin, room } = area;
  const reach = Math.ceil(radius);
  const span = radius + 1;
  const amount = Math.max(LEAST_OPACITY, opacity);
  const peakAt = peakAlphas(picture, area, reach);
  const far = reach + 1;
  /** 칸마다 위와 아래로 가장 가까운 투명한 화소의 줄. */
  const above = new Int32Array(width).fill(room.top > 0 ? -1 : -far - 1);
  const below = new Int32Array(width);
  /** 칸마다 위아래로 잰 거리. 닿지 않으면 `far`다. */
  const gaps = new Int32Array(width);
  const isEmpty = (row: number, column: number): boolean => data[((top + row) * stride + left + column) * 4 + 3] === 0;

  const measure = (row: number): void => {
    for (let column = 0; column < width; column += 1) {
      if (isEmpty(row, column)) above[column] = row;
      let next = Math.max(row, below[column]!);
      while (next < height && next <= row + reach && !isEmpty(next, column)) next += 1;
      below[column] = next;
      const down = next < height || room.bottom > 0 ? next - row : far;
      gaps[column] = Math.min(far, row - above[column]!, down);
    }
  };

  return (row, rims) => {
    measure(row);
    let near = 0;
    for (let column = 0; column < Math.min(reach, width); column += 1) if (gaps[column]! < far) near += 1;
    for (let column = 0; column < width; column += 1) {
      if (column + reach < width && gaps[column + reach]! < far) near += 1;
      if (column > reach && gaps[column - reach - 1]! < far) near -= 1;
      rims[column] = 0;
      if (gaps[column] === 0) continue;
      let closest = gaps[column]! ** 2;
      if (room.left > 0) closest = Math.min(closest, (column + 1) ** 2);
      if (room.right > 0) closest = Math.min(closest, (width - column) ** 2);
      if (near === 0 && closest >= far * far) continue;
      for (let offset = 1; offset <= reach && offset * offset < closest; offset += 1) {
        const [before, after] = [column - offset, column + offset];
        if (before >= 0) closest = Math.min(closest, offset * offset + gaps[before]! ** 2);
        if (after < width) closest = Math.min(closest, offset * offset + gaps[after]! ** 2);
      }
      const gap = Math.sqrt(closest);
      if (gap > span) continue;
      const gain = gap <= 1 ? RIM_GAIN * amount : ((span - gap) * INNER_GAIN * amount) / span;
      rims[column] = spreadAlpha(peakAt(row, column)) * gain * grainAt(origin.x + column, origin.y + row);
    }
  };
}

/** 가장 밝은 채널이 `amount`만큼 어두워지게 하는 비율. */
const dimming = (brightest: number, amount: number): number => (brightest > amount ? (brightest - amount) / brightest : 0);

/** 반올림. CSP처럼 아주 조금 더해, 절반인 값이 계산 오차로 내려가지 않게 한다. */
const round = (value: number): number => Math.floor(value + 0.5 + 1e-8);

/** 8비트 알파로 적은 값. */
const toAlpha = (value: number): number => (Math.min(FULL, value) - 1) >> 7;

/** 흐리지 않는 수채 경계. */
async function paintSharp(picture: ClipColorPicture, area: ClipWaterEdgeArea, edge: StandardWaterEdge, pace: () => Promise<void>): Promise<ClipWaterEdgePicture> {
  const data = picture.data.slice();
  const measure = createRimMeter(picture, area, edge);
  const rims = new Float64Array(area.width);
  const dark = Math.round(edge.darkness * DARKEST);
  for (let row = 0; row < area.height; row += 1) {
    if (row % PACED_ROWS === 0) await pace();
    measure(row, rims);
    for (let column = 0, at = ((area.top + row) * picture.width + area.left) * 4; column < area.width; column += 1, at += 4) {
      const rim = rims[column]!;
      if (rim === 0) continue;
      const whole = spreadAlpha(data[at + 3]!) + rim;
      const kept = dimming(Math.max(data[at]!, data[at + 1]!, data[at + 2]!), (dark * rim) / whole);
      for (let channel = at; channel < at + 3; channel += 1) data[channel] = round(data[channel]! * kept);
      data[at + 3] = toAlpha(round(whole));
    }
  }
  return { x: 0, y: 0, width: picture.width, height: picture.height, data };
}

/** 가우스 흐림의 무게. 정수로 적는다. */
function blurWeights(blurWidth: number): Float64Array {
  return Float64Array.from({ length: Math.floor(blurWidth) + 1 }, (_value, offset) => Math.floor(BLUR_FULL * Math.exp((-offset * offset * BLUR_FALLOFF) / (blurWidth * blurWidth))));
}

/** 자리마다 쓴 무게의 합. 캔버스를 벗어난 곳의 무게는 넣지 않는다. `count`칸의 앞뒤로 캔버스가 `before`칸과 `after`칸 더 있다. */
function weightSums(weights: Float64Array, count: number, before: number, after: number): Float64Array {
  return Float64Array.from({ length: count }, (_value, at) =>
    weights.reduce((sum, weight, offset) => sum + (offset === 0 ? weight : (at + before >= offset ? weight : 0) + (count - 1 - at + after >= offset ? weight : 0)), 0));
}

/** 화소 여럿을 무게를 주어 섞는다. 색에는 알파만큼 무게를 더 준다. */
function createMixer(width: number): {
  /** `source`의 화소 `from`을 `to`번째 자리에 더한다. */
  readonly add: (to: number, source: Uint8Array, from: number, weight: number) => void;
  /** 더한 것을 `wholes`로 나눠 `target`에 적고 비운다. */
  readonly settle: (target: Uint8Array, wholes: (at: number) => number) => void;
} {
  const sums = new Float64Array(width * 4);
  return {
    add: (to, source, from, weight) => {
      const share = weight * source[from + 3]!;
      const at = to * 4;
      sums[at] = sums[at]! + share * source[from]!;
      sums[at + 1] = sums[at + 1]! + share * source[from + 1]!;
      sums[at + 2] = sums[at + 2]! + share * source[from + 2]!;
      sums[at + 3] = sums[at + 3]! + share;
    },
    settle: (target, wholes) => {
      target.fill(0);
      for (let at = 0; at < sums.length; at += 4) {
        const share = sums[at + 3]!;
        if (share === 0) continue;
        for (let channel = at; channel < at + 3; channel += 1) target[channel] = Math.floor(sums[channel]! / share);
        target[at + 3] = Math.floor(share / wholes(at / 4));
      }
      sums.fill(0);
    },
  };
}

/** 더할 것을 따로 그려 흐린 뒤 겹치는 수채 경계. */
async function paintBlurred(picture: ClipColorPicture, area: ClipWaterEdgeArea, edge: StandardWaterEdge, pace: () => Promise<void>): Promise<ClipWaterEdgePicture> {
  const { room } = area;
  const weights = blurWeights(edge.blurWidth);
  const reach = weights.length - 1;
  /** 흐린 경계가 번지는 칸 수. 캔버스의 밖으로는 번지지 않는다. */
  const [padLeft, padTop, padRight, padBottom] = [room.left, room.top, room.right, room.bottom].map((cells) => Math.min(reach, cells)) as [number, number, number, number];
  const [spanX, spanY] = [area.width + padLeft + padRight, area.height + padTop + padBottom];
  const [wholeX, wholeY] = [weightSums(weights, spanX, room.left - padLeft, room.right - padRight), weightSums(weights, spanY, room.top - padTop, room.bottom - padBottom)];

  const [x, y] = [Math.min(0, area.left - padLeft), Math.min(0, area.top - padTop)];
  const width = Math.max(picture.width, area.left + area.width + padRight) - x;
  const height = Math.max(picture.height, area.top + area.height + padBottom) - y;
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < picture.height; row += 1) data.set(picture.data.subarray(row * picture.width * 4, (row + 1) * picture.width * 4), ((row - y) * width - x) * 4);

  const measure = createRimMeter(picture, area, edge);
  const rims = new Float64Array(area.width);
  const dark = Math.round(edge.darkness * DARKEST);
  const mixer = createMixer(spanX);
  const rim = new Uint8Array(area.width * 4);
  /** 가로로 흐린 줄. 세로로 닿는 만큼만 들고 있는다. */
  const kept = Array.from({ length: 2 * reach + 1 }, () => ({ isEmpty: true, line: new Uint8Array(spanX * 4) }));
  const blurred = new Uint8Array(spanX * 4);

  /** `row`번째 줄에 더할 것을 그려 가로로 흐린다. */
  const prepare = (row: number): void => {
    measure(row, rims);
    const slot = kept[row % kept.length]!;
    slot.isEmpty = true;
    for (let column = 0, at = 0, from = ((area.top + row) * picture.width + area.left) * 4; column < area.width; column += 1, at += 4, from += 4) {
      const alpha = Math.min(255, round((rims[column]! * 255) / FULL));
      if (alpha === 0) continue;
      slot.isEmpty = false;
      const share = dimming(Math.max(picture.data[from]!, picture.data[from + 1]!, picture.data[from + 2]!), dark);
      for (let channel = 0; channel < 3; channel += 1) rim[at + channel] = round(picture.data[from + channel]! * share);
      rim[at + 3] = alpha;
      const center = column + padLeft;
      for (let to = Math.max(0, center - reach); to <= Math.min(spanX - 1, center + reach); to += 1) mixer.add(to, rim, at, weights[Math.abs(to - center)]!);
    }
    if (!slot.isEmpty) mixer.settle(slot.line, (at) => wholeX[at]!);
  };

  let prepared = 0;
  for (let row = -padTop; row < area.height + padBottom; row += 1) {
    if ((row + padTop) % PACED_ROWS === 0) await pace();
    for (; prepared <= Math.min(area.height - 1, row + reach); prepared += 1) prepare(prepared);
    for (let from = Math.max(0, row - reach); from <= Math.min(area.height - 1, row + reach); from += 1) {
      const slot = kept[from % kept.length]!;
      if (slot.isEmpty) continue;
      for (let at = 0; at < spanX; at += 1) if (slot.line[at * 4 + 3] !== 0) mixer.add(at, slot.line, at * 4, weights[Math.abs(from - row)]!);
    }
    mixer.settle(blurred, () => wholeY[row + padTop]!);
    for (let at = 0, to = ((area.top + row - y) * width + area.left - padLeft - x) * 4; at < blurred.length; at += 4, to += 4) {
      const added = (blurred[at + 3]! * 257 + 1) >> 1;
      if (added === 0) continue;
      const stored = data[to + 3]!;
      const whole = added + spreadAlpha(stored);
      const share = added / whole;
      for (let channel = 0; channel < 3; channel += 1) data[to + channel] = round(data[to + channel]! * (1 - share) + blurred[at + channel]! * share);
      data[to + 3] = toAlpha(whole);
    }
  }
  return { x, y, width, height, data };
}

/** 그림에 표준 수채 경계를 건 새 그림. */
export function paintStandardWaterEdge(picture: ClipColorPicture, area: ClipWaterEdgeArea, edge: StandardWaterEdge, pace: () => Promise<void>): Promise<ClipWaterEdgePicture> {
  return edge.blurWidth < 1 ? paintSharp(picture, area, edge, pace) : paintBlurred(picture, area, edge, pace);
}
