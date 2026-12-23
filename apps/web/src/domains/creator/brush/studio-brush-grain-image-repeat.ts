/**
 * 그림이 스스로 되풀이되는 두 방향을 찾아, 사방으로 이어지는 정사각 타일로 편다.
 *
 * 천·벽돌·망점 같은 무늬를 아무 데서나 자르면 맞닿는 자리가 어긋나고, 어긋난 띠를 섞으면 두 겹이 겹쳐 뭉개진다. 그래서
 * 가로에 가까운 되풀이와 세로에 가까운 되풀이를 먼저 찾고, 둘이 만드는 평행사변형을 정사각형으로 편다. 조금 기울여 찍은
 * 사진도 이때 함께 맞는다. 되풀이가 없는 종이·돌은 되도록 길게 잘라, 같은 얼룩이 자주 보이지 않게 한다.
 *
 * 남은 차이는 띠에서 섞어 숨긴다. 닮지 않은 두 그림을 섞으면 대비가 줄어 띠가 옅어지므로, 닮은 정도만큼 되돌린다.
 */

import { averageStudioGraySquare } from "./studio-brush-grain-tile-fit";

interface Repeat {
  /** 축을 따라 되풀이되는 거리와, 그동안 반대 축으로 벗어난 거리(칸). */
  readonly length: number;
  readonly slant: number;
  /** 그만큼 옮긴 자리가 얼마나 닮았나. 1이면 같은 무늬, 0이면 남남이다. */
  readonly likeness: number;
  readonly cost: number;
}

/** 줄을 따라 한 칸, 다음 줄로 한 칸 가는 걸음. */
type Axis = readonly [along: number, across: number];

/** 맞은편 그림과 섞는 띠의 폭(타일 폭의 비율). */
const FADE = 1 / 8;
/**
 * 타일 한 장이 그림에서 차지하는 길이(그림 폭의 비율). 가장 길어도 섞을 띠와 기울기까지 그림 안에 든다. 가장 짧은 길이는
 * 가장 긴 길이의 절반보다 짧아야, 어떤 간격으로 되풀이되는 무늬든 한 번이나 두 번이 이 안에 들어온다.
 */
const LENGTH = { shortest: 0.36, longest: 0.74 } as const;
/** 타일 한 장을 지나는 동안 벗어나도 되는 거리(그림 폭의 비율). 약 5도 기울기까지 맞춘다. */
const SLANT = 0.07;
/** 편 뒤 무늬가 한쪽으로 늘어나는 비율의 한도. 가로세로 간격이 다른 무늬는 이만큼 봐줘야 양쪽이 다 맞는다. */
const SQUARENESS = 1.25;
/** 비슷하게 닮았으면 더 길고 덜 기운 쪽을 고른다. */
const PREFERENCE = { long: 0.1, straight: 0.1 } as const;
const SEARCH_SIZE = 120;
/** 이보다 작은 그림은 되풀이해 쓰려고 그린 무늬 한 장으로 본다. */
const SWATCH_SIZE = 48;
const CLEAR_LIKENESS = 0.5;

const axesOf = (size: number): readonly [Axis, Axis] => [[1, size], [size, 1]];

function varianceOf(values: Float64Array): number {
  let sum = 0, squares = 0;
  for (const value of values) {
    sum += value;
    squares += value * value;
  }
  return squares / values.length - (sum / values.length) ** 2;
}

/** 타일의 첫 띠와, 거기서 `length`·`slant`만큼 옮긴 띠가 닮은 정도. */
function likenessOf(values: Float64Array, size: number, [along, across]: Axis, length: number, slant: number, variance: number): number {
  const start = Math.round((size - (1 + FADE) * length) / 2), depth = Math.round(FADE * LENGTH.longest * size);
  const from = Math.max(0, -slant), to = size - Math.max(0, slant), shift = length * along + slant * across;
  let squares = 0;
  for (let line = from; line < to; line += 1) {
    for (let step = start; step < start + depth; step += 1) {
      const index = line * across + step * along;
      squares += (values[index]! - values[index + shift]!) ** 2;
    }
  }
  return variance > 0 ? 1 - squares / (depth * (to - from)) / (2 * variance) : 1;
}

function repeatsAlong(values: Float64Array, size: number, axis: Axis, variance: number): Repeat[] {
  const shortest = Math.ceil(LENGTH.shortest * size), longest = Math.floor(LENGTH.longest * size), reach = Math.floor(SLANT * size);
  const repeats = Array.from({ length: longest - shortest + 1 }, (_, index) => {
    let best: Repeat = { length: shortest + index, slant: 0, likeness: 0, cost: Infinity };
    for (let slant = -reach; slant <= reach; slant += 1) {
      const likeness = likenessOf(values, size, axis, best.length, slant, variance);
      const cost = 1 - likeness + PREFERENCE.straight * Math.abs(slant) / reach;
      if (cost < best.cost) best = { length: best.length, slant, likeness, cost };
    }
    return best;
  });
  // 되풀이가 뚜렷한 무늬는 그 자리를 지켜야 하고, 없는 그림은 어디서 잘라도 비슷하니 길이를 앞세운다.
  const clearest = Math.max(0, ...repeats.map(({ likeness }) => likeness)), long = PREFERENCE.long + (1 - clearest) ** 2;
  return repeats.map((repeat) => ({ ...repeat, cost: repeat.cost + long * (longest - repeat.length) / (longest - shortest) }));
}

function findRepeats(values: Float64Array, size: number): readonly [wide: Repeat, tall: Repeat] {
  const variance = varianceOf(values);
  const [wides, talls] = axesOf(size).map((axis) => repeatsAlong(values, size, axis, variance)) as [Repeat[], Repeat[]];
  let best: readonly [Repeat, Repeat] = [wides[0]!, talls[0]!], lowest = Infinity;
  for (const wide of wides) {
    for (const tall of talls) {
      const cost = wide.cost + tall.cost;
      if (cost >= lowest || Math.max(wide.length, tall.length) > Math.min(wide.length, tall.length) * SQUARENESS) continue;
      best = [wide, tall];
      lowest = cost;
    }
  }
  return best;
}

/** 맞닿는 가장자리의 차이가 그림 안의 가장 뚜렷한 선보다 크지 않은가. 벽돌·바둑판의 선은 이음매가 아니다. */
function edgesContinue(values: Float64Array, size: number): boolean {
  return axesOf(size).every(([along, across]) => {
    const differences = Array.from({ length: size }, (_, step) => {
      let sum = 0;
      for (let line = 0; line < size; line += 1) {
        sum += Math.abs(values[line * across + step * along]! - values[line * across + ((step + 1) % size) * along]!);
      }
      return sum / size;
    });
    return differences.pop()! <= Math.max(...differences) * 1.05 + 0.5;
  });
}

/** 그림 한 장이 이미 사방으로 이어지나. 무늬 한 장을 정확히 잘라 온 그림은 손대지 않는다. */
export function studioGrainPictureTiles(values: Float64Array, size: number): boolean {
  if (size < SWATCH_SIZE) return true;
  if (!edgesContinue(values, size)) return false;
  // 어긋나게 잘린 무늬도 가장자리의 차이는 무늬의 선만큼이다. 되풀이가 뚜렷하면 그림의 폭도 그 되풀이에 맞아야 한다.
  const variance = varianceOf(values), axes = axesOf(size);
  return findRepeats(values, size).every(({ length, slant, likeness }, index) => (
    likeness < CLEAR_LIKENESS || likenessOf(values, size, axes[index]!, size - length, -slant, variance) > likeness - 0.15
  ));
}

/** `position`은 타일 안의 자리(0..1). 첫 띠에서는 끝 너머의 그림(`sample(1)`)이 이 자리의 그림으로 넘어간다. */
function crossFade(position: number, likeness: number, sample: (beyond: 0 | 1) => number): number {
  if (position >= FADE) return sample(0);
  const ramp = position / FADE, here = ramp * ramp * (3 - 2 * ramp), there = 1 - here;
  return (sample(0) * here + sample(1) * there) / Math.sqrt(here * here + there * there + 2 * Math.max(0, likeness) * here * there);
}

/** 이어지지 않는 그림에서 되풀이되는 네모를 펴 만든, 사방으로 이어지는 타일. */
export function tileStudioGrainPicture(values: Float64Array, size: number, largestTile: number): { size: number; values: Float64Array } {
  const searchSize = Math.min(size, SEARCH_SIZE), scale = size / searchSize;
  const [wide, tall] = findRepeats(averageStudioGraySquare(values, size, searchSize), searchSize);
  const left = (size - (1 + FADE) * wide.length * scale) / 2, top = (size - (1 + FADE) * tall.length * scale) / 2;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;

  /** 그림의 한 점(평균과의 차이). `u`·`v`는 두 되풀이를 따라 잰 자리다. */
  const picture = (u: number, v: number) => {
    const x = Math.min(size - 1.001, Math.max(0, left + (u * wide.length + v * tall.slant) * scale));
    const y = Math.min(size - 1.001, Math.max(0, top + (u * wide.slant + v * tall.length) * scale));
    const column = Math.floor(x), row = Math.floor(y), a = x - column, b = y - row, index = row * size + column;
    return (values[index]! * (1 - a) + values[index + 1]! * a) * (1 - b)
      + (values[index + size]! * (1 - a) + values[index + size + 1]! * a) * b - mean;
  };
  const joinedAcross = (u: number, v: number) => crossFade(u, wide.likeness, (beyond) => picture(u + beyond, v));
  const joined = (u: number, v: number) => crossFade(v, tall.likeness, (beyond) => joinedAcross(u, v + beyond));

  const tile = Math.floor(Math.min(largestTile, Math.max(wide.length, tall.length) * scale) / 2) * 2;
  return {
    size: tile,
    values: Float64Array.from({ length: tile * tile }, (_, index) => {
      const x = index % tile, y = Math.floor(index / tile);
      return mean + (joined((x + 0.25) / tile, (y + 0.25) / tile) + joined((x + 0.75) / tile, (y + 0.25) / tile)
        + joined((x + 0.25) / tile, (y + 0.75) / tile) + joined((x + 0.75) / tile, (y + 0.75) / tile)) / 4;
    }),
  };
}
