/**
 * 손으로 그은 획을 다듬는다.
 *
 * 그은 획은 점이 2~3px마다 있어서, 점을 모두 지나는 곡선으로 바꾸면 손떨림과 꺾임이 그대로 남는다. 그래서 점마다
 * 앞뒤 길이의 가우시안 평균을 낸다. 평균만 내면 동그라미와 굽이가 줄어들므로, 한 번 더 평균해 줄어든 만큼을
 * 되돌린다(2G − G²). 점의 개수와 순서, 양 끝은 그대로여서 점마다 적힌 필압과 기울기도 그대로 이어진다.
 */

/** 강도 1에서 한 점이 함께 보는 길이(표준편차, px). */
const FULL_STRENGTH_SIGMA_PX = 16;
/** 짧은 획의 모양까지 펴지 않도록, 함께 보는 길이는 획 길이의 이 비율을 넘지 않는다. */
const MAX_SIGMA_LENGTH_RATIO = 1 / 16;
/** 가우시안에서 이보다 먼 점의 몫은 무시할 만하다. */
const WINDOW_SIGMAS = 3;

function cumulativeLengths(points: readonly number[], count: number): number[] {
  const lengths = [0];
  for (let index = 1; index < count; index += 1) {
    const at = index * 2;
    lengths.push(lengths[index - 1]! + Math.hypot(points[at]! - points[at - 2]!, points[at + 1]! - points[at - 1]!));
  }
  return lengths;
}

/** 가우시안 평균 한 번. 양 끝 너머는 끝점을 기준으로 뒤집은 획으로 보아, 끝점이 안으로 끌려오지 않게 한다. */
function averageAlongLength(points: readonly number[], lengths: readonly number[], sigma: number): number[] {
  const count = lengths.length, last = count - 1, total = lengths[last]!, reach = sigma * WINDOW_SIGMAS;
  const spanOf = (index: number) => (lengths[Math.min(last, index + 1)]! - lengths[Math.max(0, index - 1)]!) / 2;
  const averaged = [...points];
  let first = 0;
  for (let index = 1; index < last; index += 1) {
    const here = lengths[index]!;
    while (lengths[first]! < here - reach) first += 1;
    let weight = 0, x = 0, y = 0;
    const add = (distance: number, span: number, px: number, py: number) => {
      const share = Math.exp(-(distance * distance) / (2 * sigma * sigma)) * span;
      weight += share; x += share * px; y += share * py;
    };
    for (let other = first; other <= last && lengths[other]! <= here + reach; other += 1) {
      add(lengths[other]! - here, spanOf(other), points[other * 2]!, points[other * 2 + 1]!);
    }
    for (let other = 0; other <= last && here + lengths[other]! <= reach; other += 1) {
      add(here + lengths[other]!, spanOf(other), 2 * points[0]! - points[other * 2]!, 2 * points[1]! - points[other * 2 + 1]!);
    }
    for (let other = last; other >= 0 && 2 * total - lengths[other]! - here <= reach; other -= 1) {
      add(2 * total - lengths[other]! - here, spanOf(other),
        2 * points[last * 2]! - points[other * 2]!, 2 * points[last * 2 + 1]! - points[other * 2 + 1]!);
    }
    if (weight > 0) { averaged[index * 2] = x / weight; averaged[index * 2 + 1] = y / weight; }
  }
  return averaged;
}

/** 강도(0~1)만큼 다듬은 점. 점이 셋보다 적거나 길이가 없으면 받은 점을 그대로 돌려준다. */
export function smoothStudioFreehandPoints(points: readonly number[], strength: number): number[] {
  const count = Math.floor(points.length / 2);
  if (count < 3 || !(strength > 0)) return [...points];
  const lengths = cumulativeLengths(points, count);
  const sigma = Math.min(Math.min(1, strength) * FULL_STRENGTH_SIGMA_PX, lengths[count - 1]! * MAX_SIGMA_LENGTH_RATIO);
  if (!(sigma > 0) || !Number.isFinite(sigma)) return [...points];
  const once = averageAlongLength(points, lengths, sigma);
  const twice = averageAlongLength(once, lengths, sigma);
  return once.map((value, index) => 2 * value - twice[index]!);
}
