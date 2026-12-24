/**
 * 컷에 들지 않은 것이 어느 줄을 따라갈지 덩어리째 정한다.
 *
 * 효과음이나 컷에서 튀어나온 인물은 획 여러 개로 그린다. 획마다 가까운 컷을 고르면 여백이 바뀔 때 그림이 둘로 갈라진다. 그래서 곁에 있는 것을 한
 * 덩어리로 묶고, 그 덩어리가 닿은 컷의 그림을 먼저 본다.
 */
import type { StudioElementBoundsRect } from "../workspace/element-geometry";

export interface GutterItem {
  readonly id: string;
  readonly box: StudioElementBoundsRect;
  /** 획과 그림이면 true, 글과 말풍선이면 false. */
  readonly isArt: boolean;
}

/** 나란한 컷을 묶은 한 줄이 차지하는 높이. */
export interface GutterRow {
  readonly top: number;
  readonly bottom: number;
}

/** 컷 안에 그린 획. 컷 밖으로 이어 그린 부분도 점에 남아 있다. */
export interface CutStroke {
  readonly row: number;
  readonly points: readonly number[];
}

/** 컷에 살짝 닿기만 한 것은 걸친 것으로 보지 않는다. */
const EDGE = 2;
/** 이만큼까지 붙어 있으면 한 덩어리로 본다. */
const NEAR = 24;
/** 겹치지 않아도 이만큼 가까운 획은 이어 그린 것으로 본다. */
const TOUCH = 12;

const isWithin = (a: StudioElementBoundsRect, b: StudioElementBoundsRect, distance: number): boolean =>
  Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w) <= distance && Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h) <= distance;

/** 크게 쓴 효과음은 글자 사이도 넓다. 옆으로 나란한 그림은 작은 쪽 크기만큼 벌어져도 이어진 것으로 본다. 위아래로 떨어진 것은 다른 컷의 것일 수 있다. */
function isJoined({ box: a, isArt }: GutterItem, { box: b, isArt: isArtToo }: GutterItem): boolean {
  if (isWithin(a, b, NEAR)) return true;
  const beside = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) >= Math.min(a.h, b.h) / 2;
  return isArt && isArtToo && beside && Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w) <= Math.min(Math.max(a.w, a.h), Math.max(b.w, b.h));
}

function joinPieces(items: readonly GutterItem[]): readonly (readonly GutterItem[])[] {
  const leaders = new Map<GutterItem, GutterItem>();
  const leaderOf = (item: GutterItem): GutterItem => {
    let leader = item;
    for (let next = leaders.get(leader); next; next = leaders.get(leader)) leader = next;
    return leader;
  };
  let open: readonly GutterItem[] = [];
  for (const item of [...items].sort((a, b) => a.box.y - b.box.y)) {
    open = open.filter(({ box }) => box.y + box.h + NEAR >= item.box.y);
    for (const other of open) {
      const [mine, theirs] = [leaderOf(item), leaderOf(other)];
      if (mine !== theirs && isJoined(item, other)) leaders.set(mine, theirs);
    }
    open = [...open, item];
  }
  const pieces = new Map<GutterItem, GutterItem[]>();
  for (const item of items) pieces.set(leaderOf(item), [...(pieces.get(leaderOf(item)) ?? []), item]);
  return [...pieces.values()];
}

function passesNear(points: readonly number[], box: StudioElementBoundsRect, distance: number): boolean {
  for (let at = 0; at + 3 < points.length; at += 2) {
    const [fromX = 0, fromY = 0, toX = 0, toY = 0] = points.slice(at, at + 4);
    if (isWithin({ x: Math.min(fromX, toX), y: Math.min(fromY, toY), w: Math.abs(toX - fromX), h: Math.abs(toY - fromY) }, box, distance)) return true;
  }
  return false;
}

export function nearestRow(rows: readonly GutterRow[], y: number): number {
  const distances = rows.map(({ top, bottom }) => Math.max(top - y, y - bottom, 0));
  return distances.indexOf(Math.min(...distances));
}

/** 덩어리가 따라갈 줄. 두 줄의 그림에 걸쳤으면 둘 다 돌려주고, 부르는 쪽은 그 줄이 같은 만큼 갈 때만 옮긴다. */
function rowsOfPiece(piece: readonly GutterItem[], rows: readonly GutterRow[], strokes: readonly CutStroke[]): readonly number[] {
  const art = piece.filter(({ isArt }) => isArt).map(({ box }) => box);
  const overlaps = rows.map(({ top, bottom }) => art.some(({ y, h }) => Math.min(y + h, bottom) - Math.max(y, top) > EDGE));
  const reached = (distance: number): number[] => {
    const near = new Set(strokes.filter(({ points }) => art.some((box) => passesNear(points, box, distance))).map(({ row }) => row));
    return rows.flatMap((_, row) => (overlaps[row] || near.has(row) ? [row] : []));
  };
  const crossed = reached(0);
  if (crossed.length > 0) return crossed;
  const touched = reached(TOUCH);
  if (touched.length === 1) return touched;
  const top = Math.min(...piece.map(({ box }) => box.y)), bottom = Math.max(...piece.map(({ box }) => box.y + box.h));
  return [nearestRow(rows, (top + bottom) / 2)];
}

/** 여백의 것마다 따라갈 줄. 한 덩어리는 모두 같은 줄을 받는다. */
export function placeGutterPieces(items: readonly GutterItem[], rows: readonly GutterRow[], strokes: readonly CutStroke[]): ReadonlyMap<string, readonly number[]> {
  return new Map(joinPieces(items).flatMap((piece) => {
    const led = rowsOfPiece(piece, rows, strokes);
    return piece.map(({ id }) => [id, led] as const);
  }));
}
