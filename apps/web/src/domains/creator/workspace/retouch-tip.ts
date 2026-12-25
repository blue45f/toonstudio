/**
 * 픽셀 붓(문지르기·혼색·닷지/번)이 그리기 브러시에서 빌려 쓰는 붓끝.
 *
 * 붓끝은 정사각 바이트 그림 한 장이다. 도장마다 앞 도장에서 이 도장까지 붓끝이 쓸고 간 자리의 평균 진하기를 구하고, 세 붓이 둥근 감쇠 대신 이
 * 값을 쓴다. 쓸고 간 만큼 평균내므로 도장 사이가 그대로여도 촉의 빈 골은 줄로 이어지고, 가는 촉도 도장 자국을 남기지 않는다.
 *
 * 그림을 획이 가는 쪽으로 돌려 그 쪽으로 미리 평균내 두면, 픽셀마다 한 자리만 읽으면 된다. 메인 스레드가 획을 시작할 때 만들어 Worker 에 한 번
 * 보낸다.
 */
import type { RetouchDab } from "./retouch-dab-path";

/** 붓끝 그림의 한 변(칸). 그림의 원이 붓의 원이고, 보이는 칸은 모두 그 안에 있다. */
export const RETOUCH_TIP_SIDE = 128;

/** 그림의 픽셀 (x, y)가 결의 어디인지. u = x·uX + y·uY + u0, v = x·vX + y·vY + v0. */
export interface RetouchTextureRead {
  readonly uX: number;
  readonly uY: number;
  readonly u0: number;
  readonly vX: number;
  readonly vY: number;
  readonly v0: number;
  readonly weight: number;
}

/** 문서에 붙어 있는 결 한 겹(종이, 브러시의 질감 그림). 사방으로 되풀이되는 그림을 읽어 그 자리에 남길 양으로 바꾼다. */
export interface RetouchTextureLayer {
  readonly width: number;
  readonly height: number;
  readonly texels: Uint8Array;
  /** 읽은 값(0~255)마다 남는 양(0~255). */
  readonly kept: Uint8Array;
  /** 여러 자리를 읽으면 무게대로 더한다. 무게의 합은 1이다. */
  readonly reads: readonly RetouchTextureRead[];
}

export interface RetouchTip {
  /** 칸마다의 진하기(0~255). 왼쪽 위에서 가로로 적는다. +x 가 획이 가는 쪽, y 는 아래로 자란다. */
  readonly cells: Uint8Array;
  /** 획이 가는 쪽으로 도는지. */
  readonly follows: boolean;
  /** 획을 따르지 않는 붓끝과, 톡 찍어 아직 갈 쪽이 없는 붓끝이 보는 쪽(라디안, 시계 방향). 화면의 오른쪽이 이 그림에서는 어느 쪽인지다. */
  readonly rest: number;
  /** 거기서 늘 더 돌려 두는 각도와, 도장마다 아무렇게나 더 도는 폭. */
  readonly angle: number;
  readonly wander: number;
  readonly layers: readonly RetouchTextureLayer[];
}

/** 도장 하나가 덮는 네모(그림 안쪽)와 줄마다 적은 진하기(0~1). 다음 도장을 구하면 덮어쓴다. */
export interface RetouchTipDab {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly weights: Float32Array;
  /** 도장 사이의 거리에 견준 이동(0~1). 겹쳐 쌓는 붓은 세기에 곱해, 획 끝의 짧은 도장이 끝만 진하게 만들지 않게 한다. */
  readonly travel: number;
}

export interface RetouchTipBrush {
  /**
   * 처음 찍을 도장의 차례. 아직 모르면 null 이다. 획이 이어지면 첫 자리는 건너뛰고(1) 거기서부터 쓸고 간다. 첫 자리에 따로 찍으면 획마다 촉의
   * 자국이 남는다. 톡 찍고 끝난 획만 그 자리에 찍는다(0).
   */
  readonly start: (ended: boolean) => 0 | 1 | null;
  /** 도장 차례대로 부른다. */
  readonly lay: (index: number) => RetouchTipDab;
}

/** 붓을 돌리는 데 걸리는 거리(반지름의 배). 이만큼 가면 남은 각도의 절반을 돈다. 손떨림이 붓끝을 흔들지 않는다. */
const TURN_DISTANCE = 0.25;
/** 굽은 획에서는 도장 하나를 이 각도(라디안)마다 나눠 이어 붙인다. 나누지 않으면 바깥쪽이 부챗살처럼 벌어진다. */
const PART_TURN = 0.08;
const MOST_PARTS = 4;
/** 작은 붓이 칸을 건너뛰어 읽으면 결이 점으로 깨진다. 한 픽셀에 한두 칸이 들도록, 여기까지 반씩 줄여 둔다. */
const SMALLEST_SIDE = 16;
/** 그림을 돌리는 각도와 쓸고 가는 길이를 이만큼씩 맞춘다. 곧은 획에서는 한 번 만든 것을 계속 쓴다. */
const TURN_STEPS = 128;
const LENGTH_STEPS = 8;
/** 읽을 자리를 정수로 센다(아래 16비트가 소수). 그림의 일부만 떼어 계산해도 같은 자리를 읽는다. */
const ONE = 0x1_0000;

/** 붓은 뒤로 문질러도 손안에서 뒤집히지 않는다. 반대쪽은 같은 방향으로 치고, 가까운 쪽으로만 돈다. */
function nearestTurn(turn: number): number {
  return turn - Math.round(turn / Math.PI) * Math.PI;
}

/** 획의 첫 자리와 도장 차례로 정해지는 -1~1. 첫 자리는 화소 안의 자리만 보므로, 그림의 일부만 떼어 계산해도 같다. */
function wanderAt({ x, y }: RetouchDab, index: number): number {
  let value = ((Math.round(x * 16) & 15) * 0x2c1b_3c6d) ^ ((Math.round(y * 16) & 15) * 0x297a_2d39) ^ Math.imul(index + 1, 0x9e37_79b1);
  value = Math.imul(value ^ (value >>> 16), 0x7feb_352d);
  value = Math.imul(value ^ (value >>> 15), 0x846c_a68b);
  return ((value ^ (value >>> 16)) >>> 0) / 0x8000_0000 - 1;
}

function halved(cells: Float32Array, side: number): Float32Array {
  const half = side / 2, out = new Float32Array(half * half);
  for (let row = 0; row < half; row += 1) {
    for (let column = 0; column < half; column += 1) {
      const at = (row * side + column) * 2;
      out[row * half + column] = (cells[at]! + cells[at + 1]! + cells[at + side]! + cells[at + side + 1]!) / 4;
    }
  }
  return out;
}

/** 붓끝을 획이 가는 쪽이 +x 가 되게 돌리고, 지나온 쪽으로 length 칸을 쓸고 온 평균을 낸다. */
function createSweep(cells: Uint8Array) {
  const levels: Float32Array[] = [Float32Array.from(cells, (value) => value / 255)];
  for (let side = RETOUCH_TIP_SIDE; side > SMALLEST_SIDE; side /= 2) levels.push(halved(levels.at(-1)!, side));
  const swept = { map: new Float32Array(0), across: 0, down: 0, side: 0, lead: 0 };
  let line = new Float32Array(0);
  let made = "";

  return {
    /** 반지름이 radius 인 도장이 읽을 그림의 단계와, 한 픽셀에 드는 칸 수. */
    level(radius: number): { readonly level: number; readonly scale: number } {
      const level = Math.min(levels.length - 1, Math.max(0, Math.floor(Math.log2(RETOUCH_TIP_SIDE / 2 / radius))));
      return { level, scale: (RETOUCH_TIP_SIDE >> level) / 2 / radius };
    },
    sweep(level: number, turn: number, length: number): typeof swept {
      const turned = Math.round(turn * TURN_STEPS) / TURN_STEPS, long = Math.round(length * LENGTH_STEPS) / LENGTH_STEPS;
      const name = `${level}|${turned}|${long}`;
      if (name === made) return swept;
      made = name;
      const from = levels[level]!, side = RETOUCH_TIP_SIDE >> level, middle = (side - 1) / 2;
      const cosine = Math.cos(turned), sine = Math.sin(turned), whole = Math.floor(long), rest = long - whole, tail = whole + 1;
      // 둘레에 빈 칸을 두르면 가장자리를 읽을 때 따로 살피지 않아도 된다.
      swept.side = side;
      swept.lead = tail + 1;
      swept.across = side + tail + 2;
      swept.down = side + 2;
      const count = swept.across * swept.down;
      if (swept.map.length < count) swept.map = new Float32Array(count);
      else swept.map.fill(0, 0, count);
      if (line.length < side + 2 * tail + 1) line = new Float32Array(side + 2 * tail + 1);
      else line.fill(0);
      const at = (column: number, row: number) => (column >= 0 && row >= 0 && column < side && row < side ? from[row * side + column]! : 0);
      for (let row = 0; row < side; row += 1) {
        const b = row - middle;
        for (let column = 0; column < side; column += 1) {
          const a = column - middle, u = middle + a * cosine - b * sine, v = middle + a * sine + b * cosine;
          const left = Math.floor(u), top = Math.floor(v), tx = u - left, ty = v - top;
          const upper = at(left, top) * (1 - tx) + at(left + 1, top) * tx, lower = at(left, top + 1) * (1 - tx) + at(left + 1, top + 1) * tx;
          line[column + tail] = upper * (1 - ty) + lower * ty;
        }
        const to = (row + 1) * swept.across + swept.lead;
        if (long < 1) {
          for (let column = 0; column < side; column += 1) swept.map[to + column] = line[column + tail]!;
          continue;
        }
        // 이 칸은 붓끝이 지나오며 만난 앞쪽 칸들의 평균이다. 창을 한 칸씩 밀며 더하고 뺀다.
        let sum = 0;
        for (let ahead = 0; ahead < whole; ahead += 1) sum += line[ahead]!;
        for (let column = 0; column < side + tail; column += 1) {
          swept.map[to + column - tail] = (sum + rest * line[column + whole]!) / long;
          sum += line[column + whole]! - line[column]!;
        }
      }
      return swept;
    },
  };
}

/** 결을 기억하는 네모의 한 변(px, 2의 거듭제곱). */
const TILE_BITS = 6;
const TILE = 1 << TILE_BITS;

/** 도장 네모의 진하기에 결을 입히는 함수. 이웃한 도장들이 같은 자리를 되풀이해 지나므로, 결은 자리마다 처음 닿을 때 한 번만 읽어 기억한다. */
function openTexture(layers: readonly RetouchTextureLayer[]): ((weights: Float32Array, minX: number, minY: number, maxX: number, maxY: number) => void) | null {
  if (layers.length === 0) return null;
  const wrap = (at: number, period: number) => (at < 0 ? (at % period + period) % period : at % period);
  // 자리를 1/256칸으로 센다. 그림의 일부만 떼면 소수의 끝자리가 달라져, 두 칸의 꼭 가운데를 읽는 자리에서 반올림이 갈린다.
  const read = (x: number, y: number): number => {
    let share = 1;
    for (const { width, height, texels, kept, reads } of layers) {
      let sum = 0;
      for (const { uX, uY, u0, vX, vY, v0, weight } of reads) {
        const u = Math.round((x * uX + y * uY + u0) * 256) | 0, v = Math.round((x * vX + y * vY + v0) * 256) | 0, tx = (u & 255) / 256, ty = (v & 255) / 256;
        const a = wrap(u >> 8, width), b = a + 1 === width ? 0 : a + 1, top = wrap(v >> 8, height);
        const upper = top * width, lower = top + 1 === height ? 0 : upper + width;
        const above = texels[upper + a]! * (1 - tx) + texels[upper + b]! * tx, below = texels[lower + a]! * (1 - tx) + texels[lower + b]! * tx;
        sum += (above * (1 - ty) + below * ty) * weight;
      }
      share *= kept[Math.min(255, Math.round(sum))]! / 255;
    }
    return share;
  };
  const tiles = new Map<number, Float32Array>();
  const tileAt = (x: number, y: number): Float32Array => {
    const name = (y >> TILE_BITS) * ONE + (x >> TILE_BITS), known = tiles.get(name);
    if (known) return known;
    const tile = new Float32Array(TILE * TILE).fill(-1);
    tiles.set(name, tile);
    return tile;
  };
  return (weights, minX, minY, maxX, maxY) => {
    let at = 0;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX;) {
        // 한 네모 안에서는 줄을 이어 읽는다.
        const tile = tileAt(x, y), last = Math.min(maxX, x | (TILE - 1));
        for (let from = (y & (TILE - 1)) * TILE + (x & (TILE - 1)); x <= last; x += 1, at += 1, from += 1) {
          if (weights[at] === 0) continue;
          if (tile[from]! < 0) tile[from] = read(x + 0.5, y + 0.5);
          weights[at]! *= tile[from]!;
        }
      }
    }
  };
}

/** dabs 는 획의 도장들(뒤에 더해지는 그 배열), radius 는 필압으로 줄이지 않은 반지름, gap 은 도장 사이의 거리, width·height 는 그림의 크기다. */
export function openRetouchTip(
  tip: RetouchTip, dabs: readonly RetouchDab[], { radius: fullRadius, gap, width, height }: { readonly radius: number; readonly gap: number; readonly width: number; readonly height: number },
): RetouchTipBrush {
  const { level: levelFor, sweep } = createSweep(tip.cells);
  const texture = openTexture(tip.layers);
  let heading: number | null = null;
  let weights = new Float32Array(0);

  return {
    start: (ended) => (dabs.length > 1 ? 1 : ended ? 0 : null),
    lay(index) {
      const to = dabs[index]!, from = dabs[index - 1] ?? to, radius = Math.max(1, fullRadius * to.size);
      const moveX = to.x - from.x, moveY = to.y - from.y, moved = Math.hypot(moveX, moveY), step = Math.max(1e-6, gap * to.size);
      const along = moved > 0 ? Math.atan2(moveY, moveX) : 0;
      const before = heading;
      if (tip.follows && heading !== null) heading += nearestTurn(along - heading) * (moved > 0 ? 1 - 2 ** (-moved / (TURN_DISTANCE * fullRadius)) : 0);
      // 톡 찍으며 조금 흔들린 것은 방향이 아니다. 그때는 브러시에 적힌 각도 그대로 둔다.
      else if (tip.follows && moved >= step / 2) heading = along;
      const own = tip.angle + (tip.wander > 0 ? tip.wander * wanderAt(dabs[0]!, index) : 0);
      const last = own + (heading ?? tip.rest), first = own + (before ?? heading ?? tip.rest);

      const minX = Math.max(0, Math.floor(Math.min(from.x, to.x) - radius)), maxX = Math.min(width - 1, Math.ceil(Math.max(from.x, to.x) + radius));
      const minY = Math.max(0, Math.floor(Math.min(from.y, to.y) - radius)), maxY = Math.min(height - 1, Math.ceil(Math.max(from.y, to.y) + radius));
      const columns = Math.max(0, maxX - minX + 1), count = columns * Math.max(0, maxY - minY + 1);
      if (weights.length < count) weights = new Float32Array(count);
      else weights.fill(0, 0, count);

      const { level, scale } = levelFor(radius);
      const parts = count === 0 ? 0 : Math.min(MOST_PARTS, Math.max(1, Math.ceil(Math.abs(last - first) / PART_TURN)));
      const cosine = Math.cos(along) * scale, sine = Math.sin(along) * scale, stepU = Math.round(cosine * ONE), stepV = Math.round(-sine * ONE);
      for (let part = 1; part <= parts; part += 1) {
        const x = from.x + (moveX * part) / parts, y = from.y + (moveY * part) / parts;
        const lie = parts === 1 ? last : first + ((last - first) * (part - 0.5)) / parts;
        const { map, across, down, side, lead } = sweep(level, along - lie, (moved * scale) / parts);
        const middleU = (side - 1) / 2 + lead, middleV = (side - 1) / 2 + 1, farU = (across - 1) * ONE, farV = (down - 1) * ONE, share = 1 / parts;
        for (let row = minY; row <= maxY; row += 1) {
          const dy = row - y;
          let u = Math.round((middleU + (minX - x) * cosine + dy * sine) * ONE), v = Math.round((middleV + dy * cosine - (minX - x) * sine) * ONE);
          for (let at = (row - minY) * columns, end = at + columns; at < end; at += 1, u += stepU, v += stepV) {
            if (u >>> 0 >= farU || v >>> 0 >= farV) continue; // 음수는 아주 큰 수가 되어 함께 걸러진다.
            const cell = (v >> 16) * across + (u >> 16), tx = (u & 0xffff) / ONE, ty = (v & 0xffff) / ONE;
            const upper = map[cell]! + (map[cell + 1]! - map[cell]!) * tx, lower = map[cell + across]! + (map[cell + across + 1]! - map[cell + across]!) * tx;
            weights[at]! += (upper + (lower - upper) * ty) * share;
          }
        }
      }
      texture?.(weights, minX, minY, maxX, maxY);
      // 톡 찍은 획과 그보다 조금 움직인 획의 하나뿐인 도장은 온전히 찍는다.
      return { minX, minY, maxX, maxY, weights, travel: index < 2 ? 1 : Math.min(1, moved / step) };
    },
  };
}

/** 그림의 일부만 떼어 계산할 때, 뗀 네모의 왼쪽 위(left, top)에서도 결이 제자리에 남게 옮긴다. */
export function cropRetouchTip(tip: RetouchTip, left: number, top: number): RetouchTip {
  if (tip.layers.length === 0) return tip;
  return {
    ...tip,
    layers: tip.layers.map((layer) => ({
      ...layer,
      reads: layer.reads.map((read) => ({
        ...read, u0: read.u0 + left * read.uX + top * read.uY, v0: read.v0 + left * read.vX + top * read.vY,
      })),
    })),
  };
}

const READ_NUMBERS = ["uX", "uY", "u0", "vX", "vY", "v0", "weight"] as const;
const LARGEST_TEXTURE = 65_536;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null;
}

function isLayer(value: unknown): value is RetouchTextureLayer {
  if (!isRecord(value)) return false;
  const { width, height, texels, kept, reads } = value;
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && Number(width) > 0 && Number(height) > 0
    && Number(width) * Number(height) <= LARGEST_TEXTURE
    && texels instanceof Uint8Array && texels.length === Number(width) * Number(height)
    && kept instanceof Uint8Array && kept.length === 256
    && Array.isArray(reads) && reads.length > 0 && reads.length <= 4
    && reads.every((read) => isRecord(read) && READ_NUMBERS.every((key) => Number.isFinite(read[key])));
}

/** Worker 로 보내기 전에 붓끝이 온전한지 본다. 칸 수가 어긋나면 빈 칸을 읽어 투명한 구멍이 찍힌다. */
export function isRetouchTip(value: unknown): value is RetouchTip {
  if (!isRecord(value)) return false;
  const { cells, follows, rest, angle, wander, layers } = value;
  return cells instanceof Uint8Array && cells.length === RETOUCH_TIP_SIDE ** 2 && typeof follows === "boolean"
    && Number.isFinite(rest) && Number.isFinite(angle) && Number.isFinite(wander) && Number(wander) >= 0
    && Array.isArray(layers) && layers.length <= 2 && layers.every(isLayer);
}
