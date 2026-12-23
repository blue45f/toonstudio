/**
 * 그림이 스스로 되풀이되는 두 방향을 찾아, 사방으로 이어지는 타일을 잘라 낸다.
 *
 * 천·벽돌·망점 같은 무늬를 아무 데서나 자르면 맞닿는 자리가 어긋나고, 어긋난 띠를 섞으면 두 겹이 겹쳐 뭉개진다. 그래서
 * 가로에 가까운 되풀이와 세로에 가까운 되풀이를 먼저 찾아 타일의 폭과 높이로 쓴다. 칸의 크기는 그림과 같아 무늬가 늘어나지
 * 않는다. 조금 기울여 찍은 사진은 기운 만큼만 밀어 맞춘다. 되풀이가 없는 종이·돌은 되도록 길게 잘라, 같은 얼룩이 자주
 * 보이지 않게 한다.
 *
 * 남은 차이는 띠에서 섞어 숨긴다. 닮지 않은 두 그림을 섞으면 대비가 줄어 띠가 옅어지므로, 닮은 정도만큼 되돌린다.
 */

import { averageStudioGray } from "./studio-brush-grain-tile-fit";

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

/** 되풀이를 찾는 정사각 그림. 칸마다의 밝기와 그 분산이다. */
interface Picture { readonly size: number; readonly values: Float64Array; readonly variance: number }

/** 맞은편 그림과 섞는 띠의 폭(타일 폭의 비율). */
const FADE = 1 / 8;
/**
 * 타일 한 장이 그림에서 차지하는 길이(그림 폭의 비율). 가장 길어도 섞을 띠와 기울기까지 그림 안에 든다. 가장 짧은 길이는
 * 가장 긴 길이의 절반보다 짧아야, 어떤 간격으로 되풀이되는 무늬든 한 번이나 두 번이 이 안에 들어온다.
 */
const LENGTH = { shortest: 0.36, longest: 0.74 } as const;
/** 타일 한 장을 지나는 동안 벗어나도 되는 거리(그림 폭의 비율). 약 5도 기울기까지 맞춘다. */
const SLANT = 0.07;
/** 긴 변이 짧은 변의 몇 배까지 되나. 우연히 닮은 자리에서 한쪽만 짧게 자르면 같은 얼룩이 줄지어 보인다. */
const SQUARENESS = 1.25;
/** 비슷하게 닮았으면 더 길고 덜 기운 쪽을 고른다. */
const PREFERENCE = { long: 0.1, straight: 0.1 } as const;
const SEARCH_SIZE = 120;
/** 이보다 작은 그림은 되풀이해 쓰려고 그린 무늬 한 장으로 본다. */
const SWATCH_SIZE = 48;
const CLEAR_LIKENESS = 0.5;

/** 타일 한 장의 가장 긴 변. */
export const STUDIO_GRAIN_LARGEST_TILE = 256;
/** 타일을 자를 그림의 한 변. 이보다 크면 가장 긴 타일이 위의 한도를 넘는다. */
export const STUDIO_GRAIN_PICTURE_SIZE = Math.floor(STUDIO_GRAIN_LARGEST_TILE / LENGTH.longest);

const axesOf = (size: number): readonly [Axis, Axis] => [[1, size], [size, 1]];

function varianceOf(values: Float64Array): number {
  let sum = 0, squares = 0;
  for (const value of values) {
    sum += value;
    squares += value * value;
  }
  return squares / values.length - (sum / values.length) ** 2;
}

/** 그림과, `length`·`slant`만큼 옮긴 그림이 닮은 정도. 축을 따라 `start`부터 `depth`칸만 견준다. */
function likenessOf(picture: Picture, [along, across]: Axis, length: number, slant: number, start: number, depth: number): number {
  const { size, values, variance } = picture, shift = length * along + slant * across;
  const from = Math.max(0, -slant), to = size - Math.max(0, slant);
  let squares = 0;
  for (let line = from; line < to; line += 1) {
    for (let step = start; step < start + depth; step += 1) {
      const index = line * across + step * along;
      squares += (values[index]! - values[index + shift]!) ** 2;
    }
  }
  return variance > 0 ? 1 - squares / (depth * (to - from)) / (2 * variance) : 1;
}

/** 타일의 첫 띠가 맞은편에서 넘어올 그림과 닮은 정도. */
function seamLikeness(picture: Picture, axis: Axis, length: number, slant: number): number {
  const start = Math.round((picture.size - (1 + FADE) * length) / 2);
  return likenessOf(picture, axis, length, slant, start, Math.round(FADE * LENGTH.longest * picture.size));
}

function repeatsAlong(picture: Picture, axis: Axis): Repeat[] {
  const { size } = picture;
  const shortest = Math.ceil(LENGTH.shortest * size), longest = Math.floor(LENGTH.longest * size), reach = Math.floor(SLANT * size);
  const repeats = Array.from({ length: longest - shortest + 1 }, (_, index) => {
    let best: Repeat = { length: shortest + index, slant: 0, likeness: 0, cost: Infinity };
    for (let slant = -reach; slant <= reach; slant += 1) {
      const likeness = seamLikeness(picture, axis, best.length, slant);
      const cost = 1 - likeness + PREFERENCE.straight * Math.abs(slant) / reach;
      if (cost < best.cost) best = { length: best.length, slant, likeness, cost };
    }
    return best;
  });
  // 되풀이가 뚜렷한 무늬는 그 자리를 지켜야 하고, 없는 그림은 어디서 잘라도 비슷하니 길이를 앞세운다. 얼룩이 큰 그림은
  // 좁은 띠끼리 우연히 닮기도 해서, 되풀이인지는 겹치는 곳 전체로 가린다.
  const clearest = Math.max(0, ...repeats.map(({ length, slant }) => likenessOf(picture, axis, length, slant, 0, size - length)));
  const long = PREFERENCE.long + (1 - clearest) ** 2;
  return repeats.map((repeat) => ({ ...repeat, cost: repeat.cost + long * (longest - repeat.length) / (longest - shortest) }));
}

const pictureOf = (values: Float64Array, size: number): Picture => ({ size, values, variance: varianceOf(values) });

/** 되풀이는 작게 줄인 그림에서 찾는다. */
function smallPictureOf(values: Float64Array, size: number): Picture {
  const small = Math.min(size, SEARCH_SIZE);
  return pictureOf(averageStudioGray(values, size, size, small, small), small);
}

function findRepeats(picture: Picture): readonly [wide: Repeat, tall: Repeat] {
  const [wides, talls] = axesOf(picture.size).map((axis) => repeatsAlong(picture, axis)) as [Repeat[], Repeat[]];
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

/** 작은 그림에서 찾은 되풀이를 원래 칸으로 옮긴다. 작은 그림의 한 칸 안에서 가장 닮은 자리로 맞춘다. */
function refineRepeat(picture: Picture, axis: Axis, found: Repeat, scale: number): Repeat {
  const { size } = picture, reach = Math.ceil(scale), furthest = Math.floor(SLANT * size);
  const shortest = Math.ceil(LENGTH.shortest * size), longest = Math.floor(LENGTH.longest * size);
  const length = Math.round(found.length * scale), slant = Math.round(found.slant * scale);
  let best: Repeat = { ...found, length, slant, likeness: -Infinity };
  for (let along = Math.max(shortest, length - reach); along <= Math.min(longest, length + reach); along += 1) {
    for (let across = Math.max(-furthest, slant - reach); across <= Math.min(furthest, slant + reach); across += 1) {
      const likeness = seamLikeness(picture, axis, along, across);
      if (likeness > best.likeness) best = { ...found, length: along, slant: across, likeness };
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
  const small = smallPictureOf(values, size), axes = axesOf(small.size);
  return findRepeats(small).every(({ length, slant, likeness }, index) => (
    likeness < CLEAR_LIKENESS || seamLikeness(small, axes[index]!, small.size - length, -slant) > likeness - 0.15
  ));
}

/** `position`은 타일 안의 자리(0..1). 첫 띠에서는 끝 너머의 그림(`sample(1)`)이 이 자리의 그림으로 넘어간다. */
function crossFade(position: number, likeness: number, sample: (beyond: 0 | 1) => number): number {
  if (position >= FADE) return sample(0);
  const ramp = position / FADE, here = ramp * ramp * (3 - 2 * ramp), there = 1 - here;
  return (sample(0) * here + sample(1) * there) / Math.sqrt(here * here + there * there + 2 * Math.max(0, likeness) * here * there);
}

/** 이어지지 않는 그림에서 되풀이되는 네모를 잘라 만든, 사방으로 이어지는 타일. 칸의 크기는 그림과 같다. */
export function tileStudioGrainPicture(values: Float64Array, size: number): { width: number; height: number; values: Float64Array } {
  const small = smallPictureOf(values, size), found = findRepeats(small), whole = pictureOf(values, size);
  const [wide, tall] = axesOf(size).map((axis, index) => refineRepeat(whole, axis, found[index]!, size / small.size)) as [Repeat, Repeat];
  const width = wide.length, height = tall.length;
  const left = Math.round((size - (1 + FADE) * width) / 2), top = Math.round((size - (1 + FADE) * height) / 2);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;

  /** 타일의 칸(끝 너머까지)에 놓일 그림(평균과의 차이). 기울지 않은 그림은 칸을 그대로 옮겨 흐려지지 않는다. */
  const picture = (column: number, row: number) => {
    const x = Math.min(size - 1, Math.max(0, left + column + row * tall.slant / height));
    const y = Math.min(size - 1, Math.max(0, top + row + column * wide.slant / width));
    const x0 = Math.floor(x), y0 = Math.floor(y), a = x - x0, b = y - y0;
    const index = y0 * size + x0, right = a ? 1 : 0, below = b ? size : 0;
    return (values[index]! * (1 - a) + values[index + right]! * a) * (1 - b)
      + (values[index + below]! * (1 - a) + values[index + below + right]! * a) * b - mean;
  };
  const joinedAcross = (column: number, row: number) => (
    crossFade((column + 0.5) / width, wide.likeness, (beyond) => picture(column + beyond * width, row))
  );
  const tile = new Float64Array(width * height);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      tile[row * width + column] = mean
        + crossFade((row + 0.5) / height, tall.likeness, (beyond) => joinedAcross(column, row + beyond * height));
    }
  }
  return { width, height, values: tile };
}
