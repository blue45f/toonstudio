/** 손으로 그린 길 안에 든 요소를 고른다. 길은 놓은 자리에서 시작한 자리까지 곧게 이어 닫는다. */
import { studioOutlineBounds, type StudioElementOutline } from "./studio-element-outline";
import { isMeaningfulMarquee } from "./studio-object-selection-marquee";
import { rectsIntersect, type Rect } from "./studio-object-selection-geometry";

/** `[x, y, x, y, …]`. 끄는 동안 뒤에 이어 붙인다. */
export type StudioLassoPath = number[];

/** 이보다 가까운 점은 모양을 바꾸지 않는다. */
const NEAREST_PX = 0.75;
const MOST_POINTS = 2_000;
/** 획 하나에서 살펴보는 점의 수. */
const PATH_SAMPLES = 64;
/** 네모의 한 변에서 살펴보는 점의 수. */
const BOX_SAMPLES = 16;
/** 이보다 많이 둘러싸여야 고른다. 살짝 걸친 옆 요소는 고르지 않는다. */
const ENOUGH = 0.5;

export const startStudioLasso = (x: number, y: number): StudioLassoPath => [x, y];

export function extendStudioLasso(path: StudioLassoPath, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (Math.hypot(x - path.at(-2)!, y - path.at(-1)!) < NEAREST_PX) return;
  path.push(x, y);
  if (path.length <= MOST_POINTS * 2) return;
  // 아주 오래 그린 길은 길이로 고르게 다시 찍어 절반으로 줄인다. 시작한 점과 지금 점은 남는다.
  path.splice(2, path.length - 2, ...evenlyAlong(path, MOST_POINTS / 2 - 2), x, y);
}

export const studioLassoBounds = (path: StudioLassoPath): Rect => studioOutlineBounds({ kind: "path", points: path });

/** 길이 점을 몇 바퀴 도는지. 0이 아니면 안이다. 엇갈리거나 겹쳐 그려도 둘러싼 곳에 구멍이 생기지 않는다. */
function surrounds(path: StudioLassoPath, x: number, y: number): boolean {
  let turns = 0;
  let [ax, ay] = [path.at(-2)!, path.at(-1)!];
  for (let index = 0; index < path.length; index += 2) {
    const [bx, by] = [path[index]!, path[index + 1]!];
    const side = (bx - ax) * (y - ay) - (x - ax) * (by - ay);
    if (ay <= y && by > y && side > 0) turns += 1;
    else if (ay > y && by <= y && side < 0) turns -= 1;
    [ax, ay] = [bx, by];
  }
  return turns !== 0;
}

/** 선을 길이로 고르게 나눈 점. 점이 몰린 곳을 더 세지 않는다. */
function evenlyAlong(points: readonly number[], count: number): number[] {
  const lengths: number[] = [];
  for (let index = 2; index + 1 < points.length; index += 2) lengths.push(Math.hypot(points[index]! - points[index - 2]!, points[index + 1]! - points[index - 1]!));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total === 0) return points.slice(0, 2);
  const samples: number[] = [];
  let [segment, before] = [0, 0];
  for (let index = 0; index < count; index += 1) {
    const at = total * (index + 0.5) / count;
    while (segment < lengths.length - 1 && before + lengths[segment]! < at) {
      before += lengths[segment]!;
      segment += 1;
    }
    const ratio = lengths[segment]! === 0 ? 0 : (at - before) / lengths[segment]!, from = segment * 2;
    samples.push(points[from]! + (points[from + 2]! - points[from]!) * ratio, points[from + 1]! + (points[from + 3]! - points[from + 1]!) * ratio);
  }
  return samples;
}

/** 네모 안을 고르게 나눈 점. */
function acrossBox(corners: readonly number[]): number[] {
  const [x, y, rightX, rightY, , , downX, downY] = corners as readonly [number, number, number, number, number, number, number, number];
  const samples: number[] = [];
  for (let row = 0; row < BOX_SAMPLES; row += 1) {
    for (let column = 0; column < BOX_SAMPLES; column += 1) {
      const [across, down] = [(column + 0.5) / BOX_SAMPLES, (row + 0.5) / BOX_SAMPLES];
      samples.push(x + (rightX - x) * across + (downX - x) * down, y + (rightY - y) * across + (downY - y) * down);
    }
  }
  return samples;
}

/** 요소가 길 안에 얼마나 들었는지. 선은 길이로, 나머지는 넓이로 0에서 1까지 잰다. */
function surroundedShare(outline: StudioElementOutline, path: StudioLassoPath): number {
  const samples = outline.kind === "path" ? evenlyAlong(outline.points, PATH_SAMPLES) : acrossBox(outline.points);
  let inside = 0;
  for (let index = 0; index + 1 < samples.length; index += 2) if (surrounds(path, samples[index]!, samples[index + 1]!)) inside += 1;
  return samples.length === 0 ? 0 : inside / (samples.length / 2);
}

export function selectIdsByLasso<T extends { readonly id: string }>(
  items: readonly T[], outlineOf: (item: T) => StudioElementOutline, path: StudioLassoPath, include: (item: T) => boolean = () => true,
): string[] {
  const bounds = studioLassoBounds(path);
  if (!isMeaningfulMarquee(bounds)) return [];
  return items.filter((item) => {
    if (!include(item)) return false;
    const outline = outlineOf(item);
    return rectsIntersect(bounds, studioOutlineBounds(outline)) && surroundedShare(outline, path) > ENOUGH;
  }).map(({ id }) => id);
}
