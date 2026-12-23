/**
 * @file chunked-sqlite-stamp-round.ts
 * @description 둥근 끝으로 한 번 찍을 때 덮이는 화소를 CSP와 같게 구한다(36차 개정, 설계 문서 3.25절): 원, 납작한 타원, 가는 타원, 부드러운 끝의 분포.
 *
 * 사실의 출처: CLIP STUDIO PAINT 5.1.5(macOS)가 둥근 끝을 화소로 바꾸는 코드를 정적 분석해(R1) 식과 상수를 알아냈다. 디컴파일한 코드는 옮기지 않았고 식만
 * 자체 표현으로 적었다. 덮임은 0~32768로 센다. 분포와 겹치는 식은 부르는 쪽이 건다.
 */

import { CLIP_SINES } from "./chunked-sqlite-degree-sine";
import { scanClipQuad, type ClipQuad } from "./chunked-sqlite-quad-rows";

import type { ClipBrushStamp } from "./chunked-sqlite-brush-stamp";

/** 덮임과 흐름을 세는 단위(R1). */
export const CLIP_STAMP_FULL = 32_768;

/** 칠할 수 있는 화소의 범위. 오른쪽과 아래는 포함하지 않는다. */
export interface ClipStampClip {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** 한 줄에서 `from`부터 `to`까지(둘 다 포함) 같은 덮임으로 칠한다. */
export type ClipStampRow = (from: number, to: number, y: number, cover: number) => void;

/** 찍는 둥근 끝의 모양. 짧은 축은 (cos, sin) 방향이고 반지름이 `size` × `ratio`다. */
export interface ClipRoundTip {
  readonly x: number;
  readonly y: number;
  /** 긴 반지름(px). */
  readonly size: number;
  /** 짧은 반지름 ÷ 긴 반지름. 1이면 원이다. */
  readonly ratio: number;
  readonly sin: number;
  readonly cos: number;
  readonly antiAlias: number;
}

/** 안티에일리어싱 단계(1~3)마다 가장자리가 옅어지는 폭(px). */
const EDGE_WIDTH = [0, 1.5, 2.5, 3.5] as const;
/** 두께가 1과 이만큼 안쪽이면 원이고, 이보다 작으면 찍지 않는다. */
const EPSILON = 1e-8;
/** 화소의 자리로 자르기 전에 더하는 여유. */
const PIXEL_EPSILON = 1e-8;

const coverOf = (share: number): number => (share >= 1 ? CLIP_STAMP_FULL : Math.trunc(share * CLIP_STAMP_FULL));
const roundAway = (value: number): number => Math.trunc(value + (value < 0 ? -0.50000001 : 0.50000001));

/** 찍기 값에서 둥근 끝의 모양을 구한다. 두께가 거의 0이라 찍지 않으면 null이다. */
export function clipRoundTip(x: number, y: number, { size, thickness, rotation, antiAlias, thicknessAxisFlag }: Pick<ClipBrushStamp, "size" | "thickness" | "rotation" | "antiAlias" | "thicknessAxisFlag">): ClipRoundTip | null {
  const isWide = thickness > 1 + EPSILON;
  const ratio = isWide ? 1 / thickness : thickness;
  const long = isWide ? size * thickness : size;
  if (Math.abs(ratio - 1) <= EPSILON) return { x, y, size: long, ratio: 1, sin: 0, cos: 1, antiAlias };
  if (ratio < EPSILON) return null;
  // 두께가 1보다 크면 긴 축과 짧은 축이 바뀐다. 회전은 1도 단위로만 쓴다.
  const degrees = roundAway(rotation);
  const angle = thicknessAxisFlag === isWide ? degrees : degrees + (degrees >= 271 ? -270 : 90);
  return { x, y, size: long, ratio, sin: CLIP_SINES[angle]!, cos: CLIP_SINES[angle + 90]!, antiAlias };
}

const edgeWidth = (antiAlias: number, short: number): number => Math.min(short, EDGE_WIDTH[antiAlias] ?? 0);

function layHardDisc({ x, y, size }: ClipRoundTip, clip: ClipStampClip, row: ClipStampRow): void {
  for (let line = Math.max(clip.top, Math.floor(y - size) - 1); line < Math.min(clip.bottom, Math.ceil(y + size) + 1); line += 1) {
    const down = line - (y - 0.5);
    const room = size * size - down * down;
    if (!(room > 0)) continue;
    const half = Math.max(0, Math.sqrt(room) - 0.4);
    row(Math.max(clip.left, Math.trunc(x - half)), Math.min(clip.right - 1, Math.trunc(x + half)), line, CLIP_STAMP_FULL);
  }
}

function laySmoothDisc({ x, y, size, antiAlias }: ClipRoundTip, clip: ClipStampClip, row: ClipStampRow): void {
  const edge = edgeWidth(antiAlias, size);
  const inner = Math.max(0, size - edge);
  /** 가운데에서 잰 거리로 옅어지는 화소들. */
  const fade = (from: number, to: number, line: number, down: number): void => {
    for (let column = from; column < to; column += 1) {
      const across = column - (x - 0.5);
      const share = (size - Math.sqrt(across * across + down * down)) / edge;
      if (share > 0) row(column, column, line, coverOf(share));
    }
  };
  for (let line = Math.max(clip.top, Math.floor(y - size) - 1); line < Math.min(clip.bottom, Math.ceil(y + size) + 1); line += 1) {
    const down = line - (y - 0.5);
    const room = size * size - down * down;
    if (!(room > 0)) continue;
    const half = Math.sqrt(room);
    const from = Math.max(clip.left, Math.trunc(x - half) - 1);
    const to = Math.min(clip.right, Math.trunc(x + half) + 1);
    // 안쪽은 다 덮인다. 양옆의 화소는 가운데에서 잰 거리로 옅어진다.
    const innerRoom = inner * inner - down * down;
    const innerHalf = innerRoom > 0 ? Math.sqrt(innerRoom) : 0;
    const solidFrom = innerRoom > 0 ? Math.min(to, Math.max(from, Math.trunc(x - innerHalf) + 1)) : to;
    const solidTo = innerRoom > 0 ? Math.min(to, Math.max(solidFrom, Math.trunc(x + innerHalf))) : to;
    fade(from, solidFrom, line, down);
    if (solidTo > solidFrom) row(solidFrom, solidTo - 1, line, CLIP_STAMP_FULL);
    fade(solidTo, to, line, down);
  }
}

/** 타원과 가로줄이 만나는 자리의 식: 가운데에서 `down`만큼 떨어진 줄에서 (−비스듬함 × down ± √판별식) ÷ 가로다. */
interface EllipseRows {
  readonly across: number;
  readonly slant: number;
  readonly along: number;
  readonly room: number;
}

function ellipseRows(short: number, long: number, sin: number, cos: number): EllipseRows {
  const [m, b] = [short * short, long * long];
  return { across: b * cos * cos + m * sin * sin, slant: (b - m) * sin * cos, along: b * sin * sin + m * cos * cos, room: m * b };
}

const discriminant = ({ across, slant, along, room }: EllipseRows, down: number): number => (slant * down) ** 2 + across * (room - along * down * down);

function layHardEllipse({ x, y, size, ratio, sin, cos }: ClipRoundTip, clip: ClipStampClip, row: ClipStampRow): void {
  const outer = ellipseRows(size * ratio, size, sin, cos);
  const reach = Math.sqrt(outer.across);
  for (let line = Math.max(clip.top, Math.floor(y - reach) - 1); line < Math.min(clip.bottom, Math.ceil(y + reach) + 1); line += 1) {
    const down = line - y + 0.5;
    const room = discriminant(outer, down);
    if (!(room > 0)) continue;
    const root = Math.sqrt(room);
    const from = x - (outer.slant * down + root) / outer.across;
    const to = x - (outer.slant * down - root) / outer.across - 1.001;
    row(clip.left < from ? Math.trunc(from) : clip.left, clip.right - 1 <= to ? clip.right - 1 : Math.trunc(to), line, CLIP_STAMP_FULL);
  }
}

/** 타원의 가장자리는 줄마다 바깥 타원에서 안쪽 타원까지 고르게 진해진다. 안쪽 타원이 지나지 않는 줄은 꼭대기까지의 거리만큼만 진하다. */
function laySmoothEllipse({ x, y, size, ratio, sin, cos }: ClipRoundTip, edge: number, clip: ClipStampClip, row: ClipStampRow): void {
  const short = size * ratio;
  const outer = ellipseRows(short, size, sin, cos);
  // 짧은 반지름이 가장자리 폭의 절반 + 2보다 크므로 안쪽 타원은 늘 있다.
  const inner = ellipseRows(short - edge, size - edge, sin, cos);
  const innerRate = 1 / inner.across;
  const reach = Math.sqrt(outer.across);
  const middle = y - 0.5;
  for (let line = Math.max(clip.top, Math.floor(middle - reach) - 1); line < Math.min(clip.bottom, Math.ceil(middle + reach) + 1); line += 1) {
    const down = line - middle;
    const room = discriminant(outer, down);
    if (!(room > 0)) continue;
    const root = Math.sqrt(room);
    const left = x - (outer.slant * down + root) / outer.across + 0.5;
    const right = x - (outer.slant * down - root) / outer.across + 0.4999;
    const from = left <= clip.left ? clip.left : Math.trunc(left);
    const to = right >= clip.right ? clip.right : Math.trunc(right);
    if (from >= to) continue;
    const [quarter, threeQuarters] = [left + (right - left) * 0.25, left + (right - left) * 0.75];
    const innerRoom = discriminant(inner, down);
    let peak = 1;
    let solidLeft: number;
    let solidRight: number;
    if (innerRoom <= 1) {
      const depth = (line < y ? line - (middle - reach) + 0.5 : middle + reach - line - 0.5) / edge;
      if (depth < 0) continue;
      peak = Math.min(1, depth);
      solidLeft = Math.trunc(Math.min(threeQuarters, Math.max(quarter, x - inner.slant * down * innerRate + 0.5)));
      solidRight = solidLeft;
    } else {
      const innerRoot = Math.sqrt(innerRoom);
      solidLeft = x - (inner.slant * down + innerRoot) * innerRate + 0.5;
      solidRight = x - (inner.slant * down - innerRoot) * innerRate + 0.4999;
      // 안쪽 타원이 한쪽으로 쏠리면 폭을 둔 채 가운데 절반 쪽으로 옮긴다.
      const width = solidRight - solidLeft;
      if (solidRight < quarter) [solidLeft, solidRight] = [quarter - width, quarter];
      else if (solidLeft > threeQuarters) [solidLeft, solidRight] = [threeQuarters, threeQuarters + width];
    }
    const solidFrom = Math.min(clip.right, solidLeft <= clip.left ? clip.left : Math.trunc(solidLeft));
    const solidTo = Math.max(clip.left, solidRight >= clip.right ? clip.right : Math.trunc(solidRight));
    const rise = peak / (solidLeft - left + 1);
    let column = from;
    for (; column < solidFrom; column += 1) {
      const share = (column + 1 - left) * rise;
      if (share > 0) row(column, column, line, coverOf(share));
    }
    if (solidFrom < solidTo) {
      row(solidFrom, solidTo - 1, line, CLIP_STAMP_FULL);
      column = solidTo;
    }
    const fall = peak / (right - solidRight + 1);
    for (; column < to; column += 1) {
      const share = (right - column - 1) * fall;
      if (share > 0) row(column, column, line, coverOf(share));
    }
  }
}

/** 아주 납작한 타원은 돌린 직사각형으로 찍는다. 긴 쪽의 두 끝만 `fade`만큼 옅어지고, 옆은 걸친 화소를 비율대로 덮는다. */
function layThinEllipse({ x, y, sin, cos, antiAlias }: ClipRoundTip, short: number, long: number, fade: number, clip: ClipStampClip, row: ClipStampRow): void {
  const middle = y - 0.5;
  const quad: ClipQuad = {
    x: [x + cos * short - long * sin, x + cos * short + long * sin, x - cos * short + long * sin, x - cos * short - long * sin],
    y: [middle + sin * short + long * cos, middle + sin * short - long * cos, middle - sin * short - long * cos, middle - sin * short + long * cos],
    u: [0, 0, 0, 0],
    v: [0, 0, 0, 0],
  };
  const scan = scanClipQuad(quad);
  const pixelOf = (value: number): number => Math.trunc(value + (value < 0 ? PIXEL_EPSILON - 1 : PIXEL_EPSILON));
  for (let line = Math.max(clip.top, Math.floor(Math.min(...quad.y))); line < Math.min(clip.bottom, Math.ceil(Math.max(...quad.y)) + 1); line += 1) {
    const span = scan.spansAt(line)[0];
    if (span === undefined) continue;
    const left = span[0].x;
    const right = antiAlias === 0 ? span[1].x - 1 : span[1].x;
    const start = Math.max(clip.left, left);
    const isCut = clip.right <= right;
    const end = isCut ? clip.right - 1 : right;
    const [first, last] = [pixelOf(start), pixelOf(end)];
    if (first > last) continue;
    if (antiAlias === 0) {
      row(first, last, line, CLIP_STAMP_FULL);
      continue;
    }
    for (let column = first; column <= last; column += 1) {
      const along = Math.abs((line - middle) * cos - (column - x) * sin);
      if (!(along < long)) continue;
      let share = long - fade < along ? (long - along) / fade : 1;
      if (column === first && left >= clip.left) share *= first + 1 - start;
      if (column === last && !isCut) share *= end - last;
      const cover = Math.trunc(share * CLIP_STAMP_FULL);
      if (cover !== 0) row(column, column, line, cover);
    }
  }
}

/** 둥근 끝 하나가 덮는 화소를 줄마다 `row`에 넘긴다(R1). */
export function layClipRoundTip(tip: ClipRoundTip, clip: ClipStampClip, row: ClipStampRow): void {
  const { size, ratio, antiAlias } = tip;
  if (ratio === 1) {
    if (antiAlias === 0) layHardDisc(tip, clip, row);
    else laySmoothDisc(tip, clip, row);
    return;
  }
  const short = size * ratio;
  const edge = edgeWidth(antiAlias, short);
  if (edge / 2 + 2 > short) {
    const long = Math.max(size - 0.8, size * 0.8);
    const fade = edge > 0 ? Math.min(edge + 1.5, Math.max(0, long - 0.75)) : 0;
    layThinEllipse(tip, Math.max(short - 0.5, short / 2), long, fade, clip, row);
    return;
  }
  if (antiAlias === 0) layHardEllipse(tip, clip, row);
  else laySmoothEllipse(tip, edge, clip, row);
}

/** 부드러운 끝의 분포를 재는 표의 한 변(R1). */
const PROFILE_SIDE = 1_024;
/** 표의 자리를 세는 고정 소수점의 단위. */
const PROFILE_UNIT = 256;

const profiles = new Map<number, Uint16Array>();

/** 가운데에서 잰 거리의 제곱(표의 칸 단위)마다 덮임(0~32768). */
function profileOf(hardness: number): Uint16Array {
  const known = profiles.get(hardness);
  if (known !== undefined) return known;
  const cells = PROFILE_SIDE * PROFILE_SIDE;
  const flat = hardness * 1.3 - 0.3;
  const table = Uint16Array.from({ length: cells }, (_value, index) => {
    const square = index / cells;
    if (square < (flat > 0 ? flat * flat : 0)) return CLIP_STAMP_FULL;
    const distance = Math.sqrt(square);
    const share = (distance - flat) * (1 / (1 - flat));
    return Math.trunc((distance >= 1 - (1 - flat) / 2 ? 2 * (1 - share) ** 2 : 1 - 2 * share * share) * CLIP_STAMP_FULL);
  });
  if (profiles.size >= 16) profiles.clear();
  profiles.set(hardness, table);
  return table;
}

/** `line`줄의 `from`부터 `to`까지(둘 다 포함) 덮임에 곱하는 값(0~32768)을 `values`의 처음부터 적는다. */
export type ClipSoftTipProfile = (from: number, to: number, line: number, values: Uint16Array) => void;

/** 부드러운 끝 하나의 분포. 굳은 끝이면 null이다. */
export function clipSoftTipProfile({ x, y, size, ratio, sin, cos, antiAlias }: ClipRoundTip, hardness: number): ClipSoftTipProfile | null {
  if (!(0.99999999 > hardness)) return null;
  const table = profileOf(hardness);
  const rate = roundAway((PROFILE_SIDE * PROFILE_UNIT) / size);
  // 안티에일리어싱이 켜져 있으면 화소의 가운데에서, 아니면 화소의 왼쪽 위에서 잰다.
  const shift = antiAlias === 0 ? 0 : 0.5;
  const [left, top] = [roundAway((x - shift) * rate), roundAway((y - shift) * rate)];
  const [xx, xy, yx, yy] = [roundAway((cos * PROFILE_UNIT) / ratio), roundAway((sin * PROFILE_UNIT) / ratio), roundAway(-sin * PROFILE_UNIT), roundAway(cos * PROFILE_UNIT)];
  return (from, to, line, values) => {
    const down = Math.floor((line * rate - top) / PROFILE_UNIT);
    for (let column = from, place = from * rate - left; column <= to; column += 1, place += rate) {
      const across = Math.floor(place / PROFILE_UNIT);
      const [u, v] = [Math.abs(xx * across + xy * down) >> 8, Math.abs(yx * across + yy * down) >> 8];
      values[column - from] = table[u * u + v * v] ?? 0;
    }
  };
}
