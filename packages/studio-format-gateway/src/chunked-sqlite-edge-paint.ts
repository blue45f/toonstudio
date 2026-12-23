/**
 * @file chunked-sqlite-edge-paint.ts
 * @description 레이어 효과 '테두리'를 CLIP STUDIO PAINT 5.1.5(macOS)가 두르는 식대로 알파 그림에 두른다(31차 개정, 설계 문서 3.11절).
 *
 * 테두리는 칠한 화소마다 둥근 무늬를 찍고 가장 진한 값을 남긴 그림이다. 색은 하나이고, CSP는 이것을 레이어의 그림보다 먼저 얹는다. 두르는 법은 둘이다.
 * - 둘레를 두르는 법: 조금이라도 칠한 화소는 모두 둘레를 갖는다. 화소의 알파는 둘레를 한 화소 안에서 안팎으로 옮길 뿐이다. 그래서 테두리의 바깥은 그림의
 *   둘레에서 `굵기 + 0.5`px 떨어진다.
 * - 불투명도를 따르는 법: 화소의 알파만큼 진한 무늬를 찍는다. 옅은 화소는 옅은 테두리를 갖는다.
 *
 * 앞의 식은 R1에서 읽어 R0의 저장된 미리보기로 확인했다. 뒤의 식은 R1에서만 읽었다(R0의 파일은 모두 앞의 법을 쓴다). 디컴파일한 코드는 옮기지 않았다.
 */

import { convertClipPreviewPixels, type ClipPreviewColor, type ClipRgb } from "./chunked-sqlite-layer-color";

import type { ClipLayer } from "./chunked-sqlite-document-types";

/** 레이어에 두를 테두리. */
export interface ClipEdge {
  /** 굵기(캔버스 px). */
  readonly width: number;
  readonly color: ClipRgb;
  /** 그림의 불투명도를 따르는지. 이때 CSP는 테두리와 그림을 한 장으로 합친 다음 얹고, 아니면 하나씩 차례로 얹는다. */
  readonly followsOpacity: boolean;
  /** 진하기를 절반에서 갈라 0이나 255로만 두는지. */
  readonly isAliased: boolean;
  /** 표현색 미리보기를 건 그림에 두르는지. 아니면 걸기 전의 그림에 두른다. */
  readonly followsPreviewColor: boolean;
}

/** 화소마다 알파 하나를 적은 그림(가로 우선). */
export interface ClipAlphaPicture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** 두른 테두리. `x`와 `y`는 받은 그림의 왼쪽 위에서 잰 자리다. */
export interface ClipEdgePicture extends ClipAlphaPicture {
  readonly x: number;
  readonly y: number;
}

/** 이보다 굵은 테두리는 이 굵기로 두른다. 무늬의 크기가 메모리와 시간을 정한다. */
export const CLIP_EDGE_MAX_WIDTH = 500;
/** 쉴지 확인하는 간격(줄). */
const PACED_ROWS = 16;

/** 표현색 미리보기는 테두리의 색도 회색이나 흑백으로 바꾼다. 검정과 흰색 가운데 무엇을 쓰는지는 보지 않는다. */
function previewedColor({ r, g, b }: ClipRgb, preview: ClipPreviewColor): ClipRgb {
  const pixel = Uint8Array.of(r, g, b, 255);
  convertClipPreviewPixels(pixel, { ...preview, black: true, white: true }, 256);
  return { r: pixel[0]!, g: pixel[1]!, b: pixel[2]! };
}

/** 레이어에 두를 테두리. 테두리 효과가 꺼져 있거나 수채 경계면 null이다. */
export function clipLayerEdge({ effects, expressionColor, previewColor }: Pick<ClipLayer, "effects" | "expressionColor" | "previewColor">): ClipEdge | null {
  const edge = effects?.edge ?? null;
  if (effects === null || edge === null || !effects.enabled.includes("edge") || !(edge.width >= 0)) return null;
  // 톤을 켠 레이어의 테두리는 망점처럼 딱 자른다.
  const isToned = effects.enabled.includes("tone");
  const isStoredMonochrome = expressionColor?.mode === "monochrome";
  const isShownMonochrome = previewColor?.mode === "monochrome";
  const followsOpacity = edge.followsOpacity && !isToned && !isStoredMonochrome && !isShownMonochrome;
  return {
    width: Math.min(CLIP_EDGE_MAX_WIDTH, edge.width),
    color: previewColor === null ? edge.color : previewedColor(edge.color, previewColor),
    followsOpacity,
    isAliased: !followsOpacity && (isToned || isStoredMonochrome || isShownMonochrome || !edge.antiAlias),
    followsPreviewColor: edge.followsPreviewColor && previewColor !== null && !isToned,
  };
}

/** 칠한 화소 하나가 둘레에 남기는 무늬. 화소의 알파가 a면 자리의 값은 `(low·a + high·(255 − a) + bias) ÷ 255`(버림)이다. */
interface EdgeStamp {
  /** 무늬의 반지름(px). 줄은 `−reach`부터 `reach`까지다. */
  readonly reach: number;
  /** 줄마다 무늬가 닿는 반폭. */
  readonly touched: Int32Array;
  /** 줄마다, 알파가 얼마든 다 칠하는 반폭과 불투명한 화소가 다 칠하는 반폭. 없으면 −1이다. */
  readonly filledByAny: Int32Array;
  readonly filledBySolid: Int32Array;
  /** 줄마다, 화소의 알파를 그대로 남기는 반폭. 없으면 −1이다. */
  readonly copied: Int32Array;
  /** 그 밖의 자리. 진한 것부터 온다. */
  readonly rest: { readonly dx: Int32Array; readonly dy: Int32Array; readonly low: Uint8Array; readonly high: Uint8Array };
  readonly bias: number;
}

/** 줄마다 반폭을 받아 무늬를 만든다. `valueAt`은 가운데에서 잰 거리로 불투명한 화소와 투명에 가까운 화소의 값을 준다. */
function edgeStamp(touched: Int32Array, bias: number, valueAt: (distance: number) => readonly [low: number, high: number]): EdgeStamp {
  const reach = (touched.length - 1) / 2;
  const filledByAny = new Int32Array(touched.length).fill(-1);
  const filledBySolid = new Int32Array(touched.length).fill(-1);
  const copied = new Int32Array(touched.length).fill(-1);
  const rest: { readonly dx: number; readonly dy: number; readonly low: number; readonly high: number }[] = [];
  touched.forEach((half, row) => {
    for (let dx = 0; dx <= half; dx += 1) {
      const dy = row - reach;
      const [low, high] = valueAt(Math.sqrt(dx * dx + dy * dy));
      if (low === 255) filledBySolid[row] = dx;
      if (high === 255) filledByAny[row] = dx;
      else if (low === 255 && high === 0) copied[row] = dx;
      else if (low > 0) rest.push({ dx, dy, low, high }, ...(dx > 0 ? [{ dx: -dx, dy, low, high }] : []));
    }
  });
  rest.sort((a, b) => b.low - a.low);
  return {
    reach,
    touched,
    filledByAny,
    filledBySolid,
    copied,
    rest: { dx: Int32Array.from(rest, ({ dx }) => dx), dy: Int32Array.from(rest, ({ dy }) => dy), low: Uint8Array.from(rest, ({ low }) => low), high: Uint8Array.from(rest, ({ high }) => high) },
    bias,
  };
}

/** 정수로 그린 원의 줄마다 반폭. CSP는 둘레를 두르는 무늬를 이 원으로 자른다. */
function integerDisc(radius: number): Int32Array {
  const half = new Int32Array(2 * radius + 1);
  const widen = (row: number, value: number): void => {
    half[radius - row] = Math.max(half[radius - row]!, value);
    half[radius + row] = half[radius - row]!;
  };
  let y = radius;
  let error = radius;
  for (let x = 0; ; x += 1) {
    widen(x, y);
    widen(y, x);
    const isLast = x >= y;
    error += 1 - 2 * x;
    if (error < 0) {
      error += 2 * y - 2;
      y -= 1;
    }
    if (isLast) return half;
  }
}

const toByte = (share: number): number => Math.trunc(share * 65_535) >> 8;

/** 둘레를 두르는 무늬. 가늘면(1.5px 미만) 옅은 화소의 둘레가 옅어진다. */
function outlineStamp(width: number, scale: number): EdgeStamp {
  const radius = (width + 0.5) * scale;
  const fade = Math.min(1, radius);
  const strength = Math.min(1, width - 0.5);
  return edgeStamp(integerDisc(Math.ceil(radius)), 0, (distance) => [
    distance <= radius ? 255 : distance < radius + 1 ? toByte(radius - distance + 1) : 0,
    strength <= 0 || distance >= radius ? 0 : distance <= radius - fade ? toByte(strength) : toByte((1 - (distance - (radius - fade)) / fade) * strength),
  ]);
}

/**
 * 불투명도를 따르는 무늬. 안쪽은 화소의 알파 그대로이고 마지막 1px에서 옅어진다. CSP는 줄여서 볼 때 반지름에 배율만 곱해 테두리가 가늘어 보이는데,
 * 여기서는 줄인 그림에서도 100%로 볼 때와 굵기가 같게 한다.
 */
function opacityStamp(width: number, scale: number): EdgeStamp {
  const radius = (width - 0.5) * scale + 1;
  const reach = Math.max(0, Math.ceil(radius - 1));
  const half = Int32Array.from({ length: 2 * reach + 1 }, (_value, row) => Math.min(reach, Math.trunc(Math.sqrt(radius * radius - (row - reach) ** 2))));
  return edgeStamp(half, 127, (distance) => [distance <= radius - 1 ? 255 : distance < radius ? Math.trunc((radius - distance) * 255) : 0, 0]);
}

/** 칠한 화소를 모두 감싼 네모. 없으면 null이다. */
function paintedBounds({ width, height, data }: ClipAlphaPicture): { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } | null {
  let [left, top, right, bottom] = [width, -1, -1, -1];
  for (let y = 0, start = 0; y < height; y += 1, start += width) {
    let first = 0;
    while (first < width && data[start + first] === 0) first += 1;
    if (first === width) continue;
    let last = width - 1;
    while (data[start + last] === 0) last -= 1;
    left = Math.min(left, first);
    right = Math.max(right, last);
    if (top < 0) top = y;
    bottom = y;
  }
  return top < 0 ? null : { left, top, right, bottom };
}

/** 가까운 줄들에서 구간의 가장 큰 알파를 찾는다. 줄마다 길이가 2의 거듭제곱인 구간의 값을 미리 구해 둔다. */
function createRowPeaks({ width, height, data }: ClipAlphaPicture, reach: number): (row: number, from: number, to: number) => number {
  const levels = 32 - Math.clz32(2 * reach + 1);
  const kept = Array.from({ length: 2 * reach + 1 }, () => ({ row: -1, table: new Uint8Array(0) }));
  const tableOf = (row: number): Uint8Array => {
    const slot = kept[row % kept.length]!;
    if (slot.row === row) return slot.table;
    if (slot.table.length === 0) slot.table = new Uint8Array(levels * width);
    slot.row = row;
    const { table } = slot;
    table.set(data.subarray(row * width, (row + 1) * width));
    for (let level = 1; level < levels; level += 1) {
      const [at, below, step] = [level * width, (level - 1) * width, 1 << (level - 1)];
      for (let x = 0; x + 2 * step <= width; x += 1) table[at + x] = Math.max(table[below + x]!, table[below + x + step]!);
    }
    return table;
  };
  return (row, from, to) => {
    if (row < 0 || row >= height) return 0;
    const [first, last] = [Math.max(0, from), Math.min(width - 1, to)];
    if (first > last) return 0;
    const table = tableOf(row);
    const level = 31 - Math.clz32(last - first + 1);
    return Math.max(table[level * width + first]!, table[level * width + last + 1 - (1 << level)]!);
  };
}

/**
 * 알파 그림에 테두리를 두른다. `scale`은 캔버스 1px이 그림에서 차지하는 화소 수다. 결과는 칠한 곳을 감싼 네모를 무늬의 반지름만큼 사방으로 넓힌 그림이고,
 * 칠한 화소가 없거나 테두리가 화소보다 가늘어 보이지 않으면 null이다.
 */
export async function paintClipEdge(source: ClipAlphaPicture, edge: Pick<ClipEdge, "width" | "followsOpacity" | "isAliased">, scale: number, pace: () => Promise<void>): Promise<ClipEdgePicture | null> {
  const stamp = edge.followsOpacity ? opacityStamp(edge.width, scale) : outlineStamp(edge.width, scale);
  const { reach, touched, filledByAny, filledBySolid, copied, rest, bias } = stamp;
  const bounds = reach === 0 ? null : paintedBounds(source);
  if (bounds === null) return null;
  const { left, top } = bounds;
  const width = bounds.right - left + 1 + 2 * reach;
  const height = bounds.bottom - top + 1 + 2 * reach;
  const edged = new Uint8Array(width * height);
  const rows = 2 * reach + 1;
  // 줄마다 무늬가 닿는 곳과 다 칠하는 곳을 구간의 양 끝에만 적어 두고, 그 줄을 칠할 때 왼쪽부터 더해 나간다.
  const near = Array.from({ length: rows }, () => new Int32Array(width + 1));
  const full = Array.from({ length: rows }, () => new Int32Array(width + 1));
  const mark = (marks: readonly Int32Array[], halves: Int32Array, row: number, first: number, last: number): void => {
    for (let line = 0; line < rows; line += 1) {
      const half = halves[line]!;
      if (half < 0) continue;
      const target = marks[(row + line) % rows]!;
      target[first + reach - half]! += 1;
      target[last + reach + half + 1]! -= 1;
    }
  };
  /** `row`번째 줄에서 `isPart`인 화소가 이어진 구간마다 무늬를 적는다. */
  const markRuns = (row: number, least: number, marks: readonly (readonly [readonly Int32Array[], Int32Array])[]): void => {
    const start = (top + row) * source.width + left;
    const count = width - 2 * reach;
    for (let x = 0; x < count; x += 1) {
      if (source.data[start + x]! < least) continue;
      const first = x;
      while (x + 1 < count && source.data[start + x + 1]! >= least) x += 1;
      for (const [target, halves] of marks) mark(target, halves, row, first, x);
    }
  };
  const peak = createRowPeaks(source, reach);
  const isCopying = copied.some((half) => half >= 0);
  const count = rest.dx.length;
  /** 다 칠해지지 않은 화소의 값. `x`와 `y`는 받은 그림의 자리다. */
  const valueAt = (x: number, y: number): number => {
    let best = 0;
    for (let line = 0; isCopying && line < rows; line += 1) {
      const half = copied[line]!;
      if (half >= 0) best = Math.max(best, peak(y + line - reach, x - half, x + half));
    }
    for (let index = 0; index < count && rest.low[index]! > best; index += 1) {
      const [px, py] = [x + rest.dx[index]!, y + rest.dy[index]!];
      if (px < 0 || px >= source.width || py < 0 || py >= source.height) continue;
      const alpha = source.data[py * source.width + px]!;
      if (alpha > 0) best = Math.max(best, Math.trunc((rest.low[index]! * alpha + rest.high[index]! * (255 - alpha) + bias) / 255));
    }
    return best;
  };
  for (let row = 0; row < height; row += 1) {
    if (row % PACED_ROWS === 0) await pace();
    if (row < height - 2 * reach) {
      markRuns(row, 1, [[near, touched], [full, filledByAny]]);
      markRuns(row, 255, [[full, filledBySolid]]);
    }
    const [reached, covered] = [near[row % rows]!, full[row % rows]!];
    let isNear = 0;
    let isFull = 0;
    for (let x = 0; x < width; x += 1) {
      isNear += reached[x]!;
      isFull += covered[x]!;
      if (isNear === 0) continue;
      const value = isFull > 0 ? 255 : valueAt(left + x - reach, top + row - reach);
      edged[row * width + x] = edge.isAliased ? (value >= 128 ? 255 : 0) : value;
    }
    reached.fill(0);
    covered.fill(0);
  }
  return { x: left - reach, y: top - reach, width, height, data: edged };
}
