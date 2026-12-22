/**
 * `.clip` 컷 틀 폴더의 틀을 Studio 컷과 테두리 선으로 바꾼다.
 *
 * CSP는 틀 목록의 안쪽을 폴더 내용을 가리는 마스크로 쓰고, 테두리는 그 위에 얹는다. 마스크는 테두리를 자르지 않고, 틀의 안쪽 색은 화면에 나오지 않는다. 틀이
 * 여럿이면 내용은 모든 틀의 안쪽에 보인다. 그래서 모든 틀을 합친 모양의 투명한 컷 하나를 만들어 내용이 `frameClipId`로 가리키게 한다. 테두리는 컷의 선으로
 * 적지 않고 내용 위에 놓을 선 요소로 만든다. Studio 컷의 선은 내용 아래에 깔리고 안쪽 절반만 보이기 때문이다.
 */
import { isStudioFramePolygonPoints, STUDIO_FRAME_MAX_POLYGON_VERTICES } from "@toonstudio/contracts/studio-authoring-geometry";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import type { El, FrameEl } from "../studio-element-model";
import { clipBalloonArt, type ClipBalloonContext, type ClipBalloonLine } from "./clip-balloon-convert";
import type { ClipElementMeta } from "./clip-element-meta";
import { CLIP_PAGE_TOLERANCE, simplifyClipInk } from "./clip-ink";

/** 컷 요소의 모양. 축에 나란한 사각형이면 `points`가 없다. */
export type ClipFrameOutline = Pick<FrameEl, "x" | "y" | "width" | "height" | "points">;

export interface ClipFrameArt {
  /** 모든 틀을 합친 둘레(페이지 px). 옮길 수 있는 틀이 없으면 null이다. */
  readonly outline: ClipFrameOutline | null;
  /** 보이는 테두리. */
  readonly borders: readonly ClipBalloonLine[];
}

/** 둘레의 꼭짓점이 컷 한도를 넘을 때 벗어나도 되는 거리의 최대(페이지 px). */
const MAX_OUTLINE_TOLERANCE = 2;

type Ring = readonly number[];

const roundToHundredth = (value: number): number => Math.round(value * 100) / 100;

/** 도는 방향을 부호로 나타낸 넓이의 두 배. */
function doubledArea(ring: Ring): number {
  let sum = 0;
  for (let index = 0; index < ring.length; index += 2) {
    const next = (index + 2) % ring.length;
    sum += ring[index]! * ring[next + 1]! - ring[next]! * ring[index + 1]!;
  }
  return sum;
}

/** 모든 둘레가 같은 쪽으로 돌게 한다. Studio는 돈 횟수로 안쪽을 정해, 방향이 다른 둘레가 겹치면 그 자리가 비기 때문이다. */
function alignRing(ring: Ring): Ring {
  if (doubledArea(ring) >= 0) return ring;
  const turned: number[] = [];
  for (let index = ring.length - 2; index >= 0; index -= 2) turned.push(ring[index]!, ring[index + 1]!);
  return turned;
}

function simplifyRing(ring: Ring, tolerance: number): Ring {
  const closed = [...ring, ring[0]!, ring[1]!];
  const pick = (from: number): number[] => closed.filter((_value, index) => index % 2 === from);
  const { x, y } = simplifyClipInk({ x: pick(0), y: pick(1), radius: new Array<number>(closed.length / 2).fill(0) }, tolerance);
  return x.slice(0, -1).flatMap((value, index) => [value, y[index]!]);
}

/** 여러 둘레를 닫힌 선 하나로 잇는다. 둘레 사이는 같은 선으로 갔다가 되돌아와 넓이가 없다. */
function joinRings(rings: readonly Ring[]): number[] {
  if (rings.length === 1) return [...rings[0]!];
  const start = (ring: Ring): number[] => [ring[0]!, ring[1]!];
  return [...rings.flatMap((ring) => [...ring, ...start(ring)]), ...rings.slice(1, -1).reverse().flatMap(start)];
}

function isUprightRectangle(points: Ring): boolean {
  if (points.length !== 8) return false;
  const differ = (from: number, to: number): boolean => points[from * 2] !== points[to * 2] && points[from * 2 + 1] !== points[to * 2 + 1];
  const values = (axis: number): number => new Set(points.filter((_value, index) => index % 2 === axis)).size;
  return values(0) === 2 && values(1) === 2 && differ(0, 2) && differ(1, 3);
}

function placeOutline(path: Ring): ClipFrameOutline | null {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let index = 0; index < path.length; index += 2) {
    left = Math.min(left, path[index]!);
    right = Math.max(right, path[index]!);
    top = Math.min(top, path[index + 1]!);
    bottom = Math.max(bottom, path[index + 1]!);
  }
  const box = { x: left, y: top, width: roundToHundredth(right - left), height: roundToHundredth(bottom - top) };
  if (!(box.width > 0 && box.height > 0)) return null;
  if (isUprightRectangle(path)) return box;
  const points = path.map((value, index) => roundToHundredth(value - (index % 2 === 0 ? left : top)));
  return isStudioFramePolygonPoints(points) ? { ...box, points } : null;
}

/** 틀들의 둘레를 컷 하나의 모양으로 합친다. */
function frameOutline(rings: readonly Ring[]): ClipFrameOutline | null {
  const solid = rings.filter((ring) => doubledArea(ring) !== 0).map(alignRing);
  if (solid.length === 0) return null;
  for (let tolerance = CLIP_PAGE_TOLERANCE; tolerance <= MAX_OUTLINE_TOLERANCE; tolerance *= 2) {
    const path = joinRings(tolerance === CLIP_PAGE_TOLERANCE ? solid : solid.map((ring) => simplifyRing(ring, tolerance)));
    if (path.length <= STUDIO_FRAME_MAX_POLYGON_VERTICES * 2) return placeOutline(path);
  }
  return null;
}

/** 틀 목록의 합친 모양과 테두리. 옮기지 못한 것이 있으면 `notes`에 이유를 더한다. */
export function clipFrameArt(objects: readonly ClipVectorObject[], context: ClipBalloonContext, notes: Set<string>): ClipFrameArt {
  const { fills, outlines } = clipBalloonArt(objects, context, notes);
  return { outline: frameOutline(fills.flatMap((fill) => (fill === null ? [] : [fill.points]))), borders: outlines.flat() };
}

/** 컷 모양의 둘레(페이지 px, x와 y가 번갈아 온다). */
export function clipFrameRing({ x, y, width, height, points }: ClipFrameOutline): readonly number[] {
  return (points ?? [0, 0, width, 0, width, height, 0, height]).map((value, index) => value + (index % 2 === 0 ? x : y));
}

/** 내용을 자르기만 하는 투명한 컷. */
export function clipFramePanel(outline: ClipFrameOutline, id: string, { name, groupId }: Pick<ClipElementMeta, "name" | "groupId">): El {
  return { id, type: "frame", ...outline, bgColor: "transparent", stroke: "transparent", strokeWidth: 0, noClip: true, name, groupId };
}
