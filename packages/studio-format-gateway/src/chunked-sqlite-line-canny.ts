/**
 * @file chunked-sqlite-line-canny.ts
 * @description 선 추출의 두 번째 방법인 캐니(35차 개정, 설계 문서 3.24절).
 *
 * 캐니의 방법은 널리 알려진 것이다: 밝기의 기울기를 재고, 기울기가 양옆보다 큰 화소만 남긴 다음, 높은 문턱을 넘는 화소에서 시작해 낮은 문턱을 넘는 이웃으로
 * 선을 잇는다. CSP는 두 문턱을 기울기의 크기로 바로 정하지 않고, 남은 화소들의 크기를 세어 비율로 정한다. 이 방법은 Heath 등이 1996년에 공개한 구현과
 * 같다. 먼저 흐리지 않으므로 잔 무늬도 선이 된다.
 */
import type { ClipPicture } from "./chunked-sqlite-picture";

export interface ClipCannySearch {
  readonly kind: "canny";
  /** 남은 화소 가운데 이 비율(0~1)만큼을 뺀 나머지에서 선을 시작한다. */
  readonly high: number;
  /** 시작하는 크기의 이 비율(0~1)보다 큰 이웃으로 선을 잇는다. */
  readonly low: number;
}

/** 기울기의 크기로 나올 수 있는 가장 큰 수보다 하나 큰 수(밝기의 차 255가 두 방향에 모두 있을 때 361이다). */
const MAGNITUDES = 362;
/** 쉴지 확인하는 간격(줄). */
const PACED_ROWS = 64;
/** 양옆보다 기울기가 커서 선이 될 수 있는 화소. */
const RIDGE = 1;
const LINE = 255;

/** 진한 정도(0~255)의 판에서 찾은 선: 선이면 255, 아니면 0이다. 그림의 밖은 비어 있는 것으로 본다. */
export async function findClipCannyLines(density: Uint8Array, { width, height }: Pick<ClipPicture, "width" | "height">, { high, low }: ClipCannySearch, pace: () => Promise<void>): Promise<Uint8Array> {
  // 가장자리를 따로 다루지 않게 네 변에 빈 화소를 한 줄씩 두른다.
  const stride = width + 2;
  const framed = new Uint8Array(stride * (height + 2));
  for (let y = 0; y < height; y += 1) framed.set(density.subarray(y * width, (y + 1) * width), (y + 1) * stride + 1);

  const magnitudes = new Uint16Array(framed.length);
  for (let y = 0; y < height + 2; y += 1) {
    if (y % PACED_ROWS === 0) await pace();
    const row = y * stride;
    const above = y === 0 ? row : row - stride;
    const below = y === height + 1 ? row : row + stride;
    for (let x = 0; x < stride; x += 1) {
      const across = framed[row + (x === 0 ? x : x - 1)]! - framed[row + (x === stride - 1 ? x : x + 1)]!;
      const down = framed[above + x]! - framed[below + x]!;
      if (across !== 0 || down !== 0) magnitudes[row + x] = Math.trunc(Math.sqrt(across * across + down * down) + 0.5);
    }
  }

  /** `side`는 기울기가 큰 축으로 한 화소, `corner`는 두 축으로 한 화소 옮긴 자리다. 그 사이의 기울기가 `at`보다 크면 양수다. */
  const rise = (at: number, side: number, corner: number, major: number, minor: number): number =>
    (magnitudes[side]! - magnitudes[at]!) * major + (magnitudes[corner]! - magnitudes[side]!) * minor;
  const states = new Uint8Array(framed.length);
  const counts = new Uint32Array(MAGNITUDES);
  for (let y = 1; y <= height; y += 1) {
    if (y % PACED_ROWS === 0) await pace();
    for (let at = y * stride + 1, end = at + width; at < end; at += 1) {
      const magnitude = magnitudes[at]!;
      if (magnitude === 0) continue;
      // 밝아지는 쪽이 앞이다.
      const across = framed[at - 1]! - framed[at + 1]!;
      const down = framed[at - stride]! - framed[at + stride]!;
      const stepX = across < 0 ? -1 : 1;
      const stepY = down < 0 ? -stride : stride;
      const isWide = Math.abs(across) >= Math.abs(down);
      const side = isWide ? stepX : stepY;
      const major = Math.abs(isWide ? across : down) / magnitude;
      const minor = Math.abs(isWide ? down : across) / magnitude;
      if (rise(at, at - side, at - stepX - stepY, major, minor) > 0 || rise(at, at + side, at + stepX + stepY, major, minor) >= 0) continue;
      states[at] = RIDGE;
      counts[magnitude] = counts[magnitude]! + 1;
    }
  }

  const highest = counts.findLastIndex((count) => count > 0);
  const wanted = Math.trunc(counts.reduce((sum, count) => sum + count, 0) * high + 0.5);
  let start = 1;
  for (let seen = counts[1]!; start < highest - 1 && seen < wanted; seen += counts[start]!) start += 1;
  const reach = Math.trunc(start * low + 0.5);

  await pace();
  const pending: number[] = [];
  const mark = (at: number): void => {
    states[at] = LINE;
    pending.push(at);
  };
  for (let seed = 0; seed < states.length; seed += 1) {
    if (states[seed] !== RIDGE || magnitudes[seed]! < start) continue;
    mark(seed);
    for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
      for (let row = at - stride; row <= at + stride; row += stride) {
        for (let next = row - 1; next <= row + 1; next += 1) if (states[next] === RIDGE && magnitudes[next]! > reach) mark(next);
      }
    }
  }

  const lines = new Uint8Array(density.length);
  for (let y = 0; y < height; y += 1) {
    const row = (y + 1) * stride + 1;
    for (let x = 0; x < width; x += 1) if (states[row + x] === LINE) lines[y * width + x] = LINE;
  }
  return lines;
}
