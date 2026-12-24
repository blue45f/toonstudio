/**
 * 컷 사이 여백을 바꿀 때 무엇이 어느 컷을 따라가는지 정한다.
 *
 * 컷만 옮기면 그 안의 선화와 색이 제자리에 남는다. 나란히 놓인 컷은 한 줄로 보고, 요소마다 따라갈 줄을 정해 통째로 옮긴다. 클리핑한 아래 그림,
 * 이어 둔 컷, 컷 폴더, 화면이 속을 자르는 컷 순서로 보고, 어느 컷에도 들지 않은 것은 덩어리로 묶어 정한다(`gutter-pieces.ts`). 숨기거나 잠근 것도
 * 그 컷의 그림이라 함께 간다.
 */
import { studioClipTree } from "@toonstudio/contracts/studio-clip-run";

import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import { isStudioElementClipped, studioCompositePathOf } from "../layer/studio-clip-base";
import { formatFrameFolderGroupName } from "../studio-frame-folder";
import { panelContainingBounds, type StudioElementBoundsRect } from "../workspace/element-geometry";
import { mapStudioTailPoints, translateStudioElementBody, type StudioPagePoint } from "../workspace/element-translate";

import { nearestRow, placeGutterPieces, type CutStroke, type GutterItem } from "./gutter-pieces";
import { resolveElementSpeakerMouthPoint } from "./studio-bubble-viewport-tail-snap";

import type { FrameEl } from "../studio-element-model";
import type { SpatialFrame } from "./studio-dialogue-batch";

/** 자리를 정할 때 보는 칸. 캔버스의 요소와 대본에서 만든 요소가 모두 이 모양이다. */
export interface CutRowElement {
  readonly id: string;
  readonly type: string;
  readonly name?: string;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly fontSize?: number;
  readonly points?: readonly number[];
  readonly hidden?: boolean;
  readonly noClip?: boolean;
  readonly clipBelow?: boolean;
  readonly clipToBelow?: boolean;
  readonly adjustmentLayer?: { readonly scope: string };
  readonly groupId?: string;
  readonly frameId?: string;
  readonly frameClipId?: string;
  readonly src?: string;
  readonly flipped?: boolean;
  readonly flippedY?: boolean;
  readonly blendMode?: string;
  readonly layerRole?: string;
  readonly fillReference?: boolean;
}

/** 그림에서 색이 있는 자리. 그림의 너비와 높이를 1로 본 값이다. */
export interface CutSheetInk {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  /** 빈 곳 없이 칠해져 있는지. 페이지를 덮는 바탕과, 컷마다 칠한 색을 가른다. */
  readonly filled: boolean;
}

export interface CutSheet {
  readonly id: string;
  readonly src: string;
}

/** 재지 못한 그림은 null, 아직 재지 않은 그림은 undefined다. */
export type CutSheetInkOf = (sheet: CutSheet) => CutSheetInk | null | undefined;

export interface CutRowMoveInput {
  readonly elements: readonly CutRowElement[];
  readonly groups: readonly LayerGroup[];
  readonly canvasW?: number;
  readonly canvasH?: number;
  /** 읽는 순서로 놓은 컷. */
  readonly cuts: readonly SpatialFrame[];
  /** 컷 아래에 둘 여백. 옮기지 않는 컷은 null이고, 그 컷부터는 모두 제자리에 둔다. */
  readonly gapAfter: (cut: SpatialFrame) => number | null;
  /** 컷이 자리를 잡은 뒤에 따로 맞추는 것. */
  readonly skipped: ReadonlySet<string>;
  readonly inkOf?: CutSheetInkOf;
}

export interface CutRowMoves {
  readonly hasMoved: boolean;
  /** 여러 컷에 걸친 그림이 있어 옮기지 않았는지. */
  readonly isHeld: boolean;
  /** 색이 있는 자리를 재야 옮길 수 있는 그림. */
  readonly unread: readonly CutSheet[];
  readonly shiftOf: (id: string) => number;
  readonly move: <E extends CutRowElement>(element: E) => E;
}

interface CutRow {
  readonly cuts: readonly SpatialFrame[];
  readonly top: number;
  readonly bottom: number;
}

interface Place {
  /** 따라가는 줄. 비어 있으면 제자리에 두고, 여럿이면 그 줄이 모두 같은 만큼 옮겨 갈 때만 따라간다. */
  readonly rows: readonly number[];
  /** 컷 밖에서도 보이는 자리. 여백이 줄어도 가려지지 않게 한다. */
  readonly outside?: StudioElementBoundsRect;
  readonly unread?: CutSheet;
}

/** 얇은 테두리와 소수 차이는 이만큼까지 걸친 것으로 보지 않는다. */
const EDGE = 2;
/** 컷 안에 앉는 것이 아니라 그 자체가 말인 것. */
const WORDS: ReadonlySet<string> = new Set(["bubble", "text"]);
/** 여백에 놓인 대사와 다음 컷 사이에 남기는 틈. */
const BREATH = 24;
const STAYS: Place = { rows: [] };

/** 요소 하나만 보고 안 것. 여백의 것은 곁의 것과 함께 봐야 하고, 클리핑한 것은 아래 그림의 자리를 따른다. */
type Spot = { readonly place: Place } | { readonly loose: StudioElementBoundsRect } | { readonly led: number };

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** 화면이 속을 자를 컷을 고를 때 쓰는 칸과 같다. */
function boxOf(element: CutRowElement): StudioElementBoundsRect | null {
  const { type, points, x, y, width = 0, height = 0, fontSize = 0 } = element;
  if (type === "draw" && points && points.length >= 2) {
    const xs = points.filter((_, index) => index % 2 === 0), ys = points.filter((_, index) => index % 2 === 1);
    const left = xs.reduce((least, value) => Math.min(least, value), Infinity), top = ys.reduce((least, value) => Math.min(least, value), Infinity);
    return { x: left, y: top, w: xs.reduce((most, value) => Math.max(most, value), left) - left, h: ys.reduce((most, value) => Math.max(most, value), top) - top };
  }
  if (!isNumber(x) || !isNumber(y)) return null;
  if (type === "sticker") return { x, y, w: fontSize, h: fontSize };
  return { x, y, w: width, h: type === "text" ? fontSize * 1.4 : height };
}

/** 말풍선 꼬리가 이 요소를 가리킬 때 겨누는 점. */
export function cutRowElementAim(element: CutRowElement): StudioPagePoint | undefined {
  const box = boxOf(element);
  return box ? resolveElementSpeakerMouthPoint(box, element.type) : undefined;
}

export function cutRowElementBottom(element: CutRowElement): number {
  const box = boxOf(element);
  return box ? box.y + box.h : 0;
}

/** 높이가 절반 넘게 겹치면 옆에 놓였거나 큰 컷 안에 든 것이다. */
function isBeside(a: SpatialFrame, b: SpatialFrame): boolean {
  return Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > Math.min(a.height, b.height) / 2;
}

function groupCutRows(cuts: readonly SpatialFrame[]): readonly CutRow[] {
  const rows: SpatialFrame[][] = [];
  for (const cut of cuts) {
    const row = rows.at(-1);
    if (row?.some((other) => isBeside(other, cut))) row.push(cut);
    else rows.push([cut]);
  }
  return rows.map((row) => ({ cuts: row, top: Math.min(...row.map(({ y }) => y)), bottom: Math.max(...row.map(({ y, height }) => y + height)) }));
}

const crosses = (box: StudioElementBoundsRect, { x, y, width, height }: SpatialFrame): boolean =>
  Math.min(box.x + box.w, x + width) - Math.max(box.x, x) > EDGE && Math.min(box.y + box.h, y + height) - Math.max(box.y, y) > EDGE;

function placeInk(box: StudioElementBoundsRect, { flipped, flippedY }: CutRowElement, ink: CutSheetInk): StudioElementBoundsRect {
  const left = flipped ? 1 - ink.right : ink.left, top = flippedY ? 1 - ink.bottom : ink.top;
  return { x: box.x + left * box.w, y: box.y + top * box.h, w: (ink.right - ink.left) * box.w, h: (ink.bottom - ink.top) * box.h };
}

const DRAWN_ROLES: ReadonlySet<string> = new Set(["storyboard", "rough", "lineart"]);

/** 빈 곳 없이 칠해진 그림이 바탕인지. 곱하기로 얹은 원고 스캔이나 선화·밑그림은 흰 종이까지 칠해져 있어도 컷에 맞춰 그린 그림이다. */
const isGround = ({ blendMode = "normal", layerRole = "", fillReference }: CutRowElement): boolean =>
  ["normal", "source-over"].includes(blendMode) && !DRAWN_ROLES.has(layerRole) && !fillReference;

/** 컷 폴더마다 그 컷. 컷과 폴더를 잇는 값은 없어 이름으로 찾고, 컷의 이름을 바꿨으면 폴더에 든 것이 가장 많이 놓인 컷으로 본다. */
function readCutFolders(
  cuts: readonly CutRowElement[], elements: readonly CutRowElement[], groups: readonly LayerGroup[], cutOf: (element: CutRowElement) => string | null,
): ReadonlyMap<string, string> {
  const folders = groups.filter(({ name }) => name.startsWith(formatFrameFolderGroupName("")));
  return new Map(folders.flatMap(({ id: folder, name }) => {
    const held = elements.filter(({ groupId, type }) => groupId === folder && type !== "frame").flatMap((element) => cutOf(element) ?? []);
    const named = cuts.filter((cut) => [cut.id, cut.name ?? ""].some((label) => label.trim() !== "" && formatFrameFolderGroupName(label) === name)).map(({ id }) => id);
    const counted = (named.length > 0 ? named : [...new Set(held)]).map((cut) => ({ cut, count: held.filter((id) => id === cut).length })).sort((a, b) => b.count - a.count);
    const [first, second] = counted;
    // 두 컷의 것이 똑같이 들어 있으면 누구의 폴더인지 알 수 없다.
    return first && first.count !== second?.count ? [[folder, first.cut] as const] : [];
  }));
}

/** 줄마다 세로로 옮기는 거리. 첫 줄은 움직이지 않는다. */
function shiftRows(rows: readonly CutRow[], gaps: readonly (number | null)[]): number[] {
  const shifts = rows.map(() => 0);
  const wall = gaps.indexOf(null), end = wall < 0 ? rows.length : wall;
  let cursor = 0;
  for (let index = 0; index < end; index += 1) {
    const { top, bottom } = rows[index]!;
    if (index > 0) shifts[index] = Math.round(cursor) - top;
    cursor = bottom + shifts[index]! + (gaps[index] ?? 0);
  }
  // 제자리에 두는 컷 앞에 여백이 다 들어가지 않으면 앞의 컷이 그 컷에 달라붙거나 그 컷을 덮는다.
  return wall > 0 && shifts[wall - 1]! > 0 && cursor > rows[wall]!.top ? rows.map(() => 0) : shifts;
}

export function planCutRowMoves({ elements, groups, canvasW = Infinity, canvasH = Infinity, cuts, gapAfter, skipped, inkOf }: CutRowMoveInput): CutRowMoves {
  const rows = groupCutRows(cuts);
  const rowOfCut = new Map(rows.flatMap((row, index) => row.cuts.map(({ id }) => [id, index] as const)));
  const cutElements = elements.filter(({ type, id }) => type === "frame" && rowOfCut.has(id));
  const hiddenCuts = new Set(cutElements.filter((cut) => isEffectivelyHidden(cut, groups)).map(({ id }) => id));
  const panelOf = ({ id, x, y, width, height }: SpatialFrame): FrameEl => ({ id, type: "frame", x, y, width, height });
  const shownPanels = cuts.filter(({ id }) => !hiddenCuts.has(id)).map(panelOf), hiddenPanels = cuts.filter(({ id }) => hiddenCuts.has(id)).map(panelOf);
  const cutAt = (box: StudioElementBoundsRect): string | null => (panelContainingBounds(box, shownPanels) ?? panelContainingBounds(box, hiddenPanels))?.id ?? null;

  const linkedCut = ({ frameId, frameClipId }: CutRowElement): string | null =>
    [frameId, frameClipId].find((id) => id !== undefined && rowOfCut.has(id)) ?? null;
  const folders = readCutFolders(cutElements, elements, groups, (element) => {
    const box = boxOf(element);
    return linkedCut(element) ?? (box && cutAt(box));
  });
  const paths = new Map(groups.map((group) => [group.id, studioCompositePathOf(group)]));
  const clipItems = studioClipTree(elements.map((element) => ({
    clipped: isStudioElementClipped(element), groupId: element.groupId ?? null, folders: element.groupId === undefined ? undefined : paths.get(element.groupId),
  }))).items;

  const rowAt = (box: StudioElementBoundsRect): number => rowOfCut.get(cutAt(box) ?? "") ?? nearestRow(rows, box.y + box.h / 2);
  const rowsUnder = (box: StudioElementBoundsRect): number[] => rows.flatMap((row, index) => (row.cuts.some((cut) => crosses(box, cut)) ? [index] : []));
  /** 페이지 뒤에 깔린 바탕. 이 도구가 페이지를 늘려도 바탕은 그대로 남으므로, 맨 위에서 시작해 너비를 다 덮으면 페이지보다 짧아도 바탕으로 본다. */
  const isBackdrop = ({ x, y, w, h }: StudioElementBoundsRect): boolean => y <= EDGE && (y + h >= canvasH - EDGE || (x <= EDGE && x + w >= canvasW - EDGE));

  /** 어느 컷에도 들지 않은 그림. 채우기와 번짐은 한 컷에만 칠해도 페이지만 한 그림으로 저장되므로 색이 있는 자리를 본다. */
  function sheetSpot(element: CutRowElement, box: StudioElementBoundsRect): Spot {
    const under = rowsUnder(box);
    if (under.length < 2 || element.src === undefined) return isBackdrop(box) ? { place: STAYS } : { loose: box };
    const sheet = { id: element.id, src: element.src }, ink = inkOf?.(sheet);
    if (!ink) return { place: { rows: under, ...(ink === undefined ? { unread: sheet } : {}) } };
    if (ink.right <= ink.left || (ink.filled && isBackdrop(box) && isGround(element))) return { place: STAYS };
    const painted = placeInk(box, element, ink), crossed = rowsUnder(painted), cut = cutAt(painted);
    // 긴 컷의 1.4배 안에 드는 색도 아래의 짧은 컷까지 칠했을 수 있다. 화면이 자르는 컷보다 닿은 컷을 먼저 본다.
    if (crossed.length > 1) return { place: { rows: crossed } };
    return cut === null ? { loose: painted } : { place: { rows: [rowOfCut.get(cut)!], outside: painted } };
  }

  const spots = new Map<number, Spot>();
  function spotOf(index: number): Spot {
    const spot = spots.get(index) ?? findSpot(elements[index]!, index);
    spots.set(index, spot);
    return spot;
  }
  function findSpot(element: CutRowElement, index: number): Spot {
    if (element.type === "frame") return { place: { rows: [rowOfCut.get(element.id)].filter(isNumber) } };
    if (skipped.has(element.id)) return { place: STAYS };
    const base = clipItems[index]?.base;
    if (base) {
      const [first, last] = base.kind === "item" ? [base.index, base.index] : [base.first, base.last];
      for (let at = first; at <= last; at += 1) {
        const under = spotOf(at);
        if (!("place" in under) || under.place.rows.length > 0) return { led: at };
      }
    }
    const owner = linkedCut(element) ?? folders.get(element.groupId ?? "") ?? null, box = boxOf(element);
    if (owner !== null) return { place: { rows: [rowOfCut.get(owner)!] } };
    if (!box) return { place: STAYS };
    // 컷에 잘리지 않고 페이지를 덮는 것은 큰 컷 가운데에 놓였어도 그 컷의 것이 아니다.
    const cut = element.noClip && isBackdrop(box) ? null : cutAt(box);
    if (cut !== null) return { place: { rows: [rowOfCut.get(cut)!], ...(element.noClip ? { outside: box } : {}) } };
    if (element.type === "adjustment" || element.adjustmentLayer) return { place: STAYS };
    if (element.type === "image") return sheetSpot(element, box);
    return isBackdrop(box) ? { place: STAYS } : { loose: box };
  }
  const loose: GutterItem[] = [], strokes: CutStroke[] = [];
  elements.forEach(({ id, type, points }, index) => {
    const spot = spotOf(index);
    if ("loose" in spot) loose.push({ id, box: spot.loose, isArt: !WORDS.has(type) });
    else if ("place" in spot && type === "draw" && points && spot.place.rows.length === 1) strokes.push({ row: spot.place.rows[0]!, points });
  });
  const looseRows = placeGutterPieces(loose, rows, strokes);
  const placeAt = (index: number): Place => {
    const spot = spotOf(index);
    if ("place" in spot) return spot.place;
    if ("led" in spot) return { rows: placeAt(spot.led).rows };
    const led = looseRows.get(elements[index]!.id) ?? [];
    return { rows: led, ...(led.length === 1 ? { outside: spot.loose } : {}) };
  };
  const placed = elements.map((_, index) => placeAt(index));

  const gaps = rows.map((row, index) => {
    const asked = row.cuts.map(gapAfter), next = rows[index + 1];
    if (asked.includes(null)) return null;
    const gap = Math.max(...asked.filter(isNumber));
    if (!next) return gap;
    const reach = (at: number, how: (box: StudioElementBoundsRect) => number): number =>
      placed.reduce((most, { rows: led, outside }) => (outside && led[0] === at ? Math.max(most, how(outside)) : most), 0);
    const taken = reach(index, ({ y, h }) => y + h - row.bottom) + reach(index + 1, ({ y }) => next.top - y);
    return taken > 0 ? Math.max(gap, Math.min(next.top - row.bottom, taken + BREATH)) : gap;
  });
  const planned = shiftRows(rows, gaps);
  const torn = placed.filter(({ rows: led }) => led.some((row) => planned[row] !== planned[led[0]!]));
  const shifts = torn.length > 0 ? rows.map(() => 0) : planned;

  const rowOf = new Map(elements.map(({ id }, index) => [id, placed[index]!.rows[0] ?? -1] as const));
  const shiftOf = (id: string): number => shifts[rowOf.get(id) ?? -1] ?? 0;
  const follow = ({ x, y }: StudioPagePoint): StudioPagePoint => ({ x, y: y + shifts[rowAt({ x, y, w: 0, h: 0 })]! });
  return {
    hasMoved: shifts.some((shift) => shift !== 0),
    isHeld: torn.length > 0,
    unread: torn.flatMap(({ unread }) => unread ?? []),
    shiftOf,
    move: (element) => {
      const shift = shiftOf(element.id), body = translateStudioElementBody(element, 0, shift);
      // 대본에서 만든 네모 획에는 점과 함께 자리도 적혀 있다.
      const moved = body !== element && element.type === "draw" && element.points && isNumber(element.y) ? { ...body, y: element.y + shift } : body;
      return mapStudioTailPoints(moved, follow);
    },
  };
}
