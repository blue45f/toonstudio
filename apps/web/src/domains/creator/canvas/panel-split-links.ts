/**
 * 컷을 둘로 나누면 두 컷이 나눈 컷의 모습과 순서를 이어받고, 담겨 있던 그림은 걸친 컷마다 제 부분을 보인다.
 *
 * 그림 한 장은 한 컷에만 담긴다. 두 컷에 걸친 그림은 한 장을 더 만들어 한 컷에 하나씩 이어 둔다. 그러지 않으면 한쪽이 비거나, 담을 컷을
 * 잃은 그림이 간격과 컷 밖까지 덮는다. 자리만으로 제 컷에 담기는 그림에는 연결을 적지 않는다. 연결된 그림은 다른 컷으로 끌면 보이지 않기 때문이다.
 */
import { studioBrushSymmetryTransforms, transformStudioBrushSymmetryPoint } from "../brush/studio-brush-symmetry";
import { studioDrawReach } from "../brush/studio-draw-paint-bounds";
import { remapStudioAutoColorLayerPairCopies } from "../contracts/studio-auto-color-layer-pair-copy";
import { remapStudioBg3dLtCopiedBundles } from "../contracts/studio-bg3d-lt-copy-remap";
import { studioElementClipTree } from "../layer/studio-clip-base";
import { studioBubbleBody, studioBubblePartBox } from "../lettering/studio-bubble-body";
import { readStudioPageLayout, type StudioShownBox } from "../page/studio-page-layout";
import { studioBg3dSixPassCopyUnavailableReason } from "../studio-cuttoon-editor/runtime/bg3d-six-pass/studio-bg3d-six-pass-copy-guard";
import { createStudioPanelResolver, elBounds, elementPointOnPage } from "../workspace/element-geometry";
import { replaceStudioElementRecords, type StudioElementRecords } from "../workspace/page-element-records";
import { copyStudioSmartShapeSnapshot } from "../workspace/smart-shape-copy";
import { frameAbsolutePolygon } from "./panel-split";
import { clipStudioElementTo, findsCutByPlace, unclipStudioElement } from "./studio-keep-clips";

import type { PageState } from "../project/page-state";
import type { DrawEl, El, FrameEl } from "../studio-element-model";

type Spot = readonly [number, number];
/** 나뉜 두 컷 가운데 하나. */
type Half = 0 | 1;

type CutEl = Extract<El, { type: "frame" }>;

/** 나눈 컷 한쪽의 자리와 모양. */
export type StudioCutShape = Pick<FrameEl, "x" | "y" | "width" | "height" | "points">;

/** 나뉜 한쪽. 모서리를 다시 고치는 원본은 전체 모양을 적은 것이라 남기면 고칠 때 다시 하나로 커진다. */
export function studioSplitPanelHalf(panel: CutEl, { x, y, width, height, points }: StudioCutShape, id: string): CutEl {
  const half: CutEl = { ...panel, x, y, width, height, id };
  delete half.editableFrame;
  delete half.points;
  return points ? { ...half, points } : half;
}

/** 점에서 컷까지의 거리. 컷 안이면 0이다. */
function distanceToPanel(x: number, y: number, panel: FrameEl): number {
  const path = frameAbsolutePolygon(panel);
  let isInside = false;
  let distance = Infinity;
  for (let from = path.length - 2, to = 0; to < path.length; from = to, to += 2) {
    const ax = path[from] ?? 0, ay = path[from + 1] ?? 0, dx = (path[to] ?? 0) - ax, dy = (path[to + 1] ?? 0) - ay, by = ay + dy;
    if (ay > y !== by > y && x < ax + ((y - ay) * dx) / dy) isInside = !isInside;
    const along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    distance = Math.min(distance, Math.hypot(ax + along * dx - x, ay + along * dy - y));
  }
  return isInside ? 0 : distance;
}

/** 볼록한 네모를 `inset`만큼 줄였을 때 컷과 겹치는 모양. 겹치지 않으면 비어 있다. */
function sharedOutline(quad: readonly Spot[], panel: FrameEl, inset = 0): Spot[] {
  const flat = frameAbsolutePolygon(panel);
  const area = quad.reduce((sum, [x, y], index) => { const [nextX, nextY] = quad[(index + 1) % quad.length] ?? [x, y]; return sum + x * nextY - nextX * y; }, 0);
  return quad.reduce<Spot[]>((path, [ax, ay], index) => {
    const [bx, by] = quad[(index + 1) % quad.length] ?? [ax, ay], length = Math.hypot(bx - ax, by - ay) || 1;
    const depthOf = ([x, y]: Spot): number => (Math.sign(area) * ((bx - ax) * (y - ay) - (by - ay) * (x - ax))) / length - inset;
    return path.flatMap((from, corner) => {
      const to = path[(corner + 1) % path.length] ?? from, [a, b] = [depthOf(from), depthOf(to)];
      const crossing: Spot[] = a >= 0 === b >= 0 ? [] : [[from[0] + ((to[0] - from[0]) * a) / (a - b), from[1] + ((to[1] - from[1]) * a) / (a - b)]];
      return [...(a >= 0 ? [from] : []), ...crossing];
    });
  }, flat.flatMap((x, index) => (index % 2 === 0 ? [[x, flat[index + 1] ?? 0] as const] : [])));
}

/** 1px 넘게 겹치는지. 변만 맞닿은 것은 걸친 것이 아니다. */
const overlapsPanel = (quad: readonly Spot[], panel: FrameEl): boolean => sharedOutline(quad, panel, 1).length > 0;

const cornersOf = ({ left, top, right, bottom }: StudioShownBox): Spot[] => [[left, top], [right, top], [right, bottom], [left, bottom]];

/** 획이 지나간 자리들. 점 사이가 멀면 그 사이를 채운다. */
function strokeSpots(points: readonly number[]): Spot[] {
  const spots: Spot[] = [];
  for (let index = 0; index + 1 < points.length; index += 2) {
    const x = points[index] ?? 0, y = points[index + 1] ?? 0;
    const [fromX, fromY] = spots.at(-1) ?? [x, y], steps = Math.max(1, Math.ceil(Math.hypot(x - fromX, y - fromY) / 4));
    for (let step = 1; step <= steps; step += 1) spots.push([fromX + ((x - fromX) * step) / steps, fromY + ((y - fromY) * step) / steps]);
  }
  return spots;
}

/** 획이 이 컷에 걸쳐 있는지. 상자가 아니라 지나간 자리로 보고, 대칭으로 그린 획은 비친 쪽까지 본다. */
function strokeTouches(stroke: DrawEl, panel: FrameEl): boolean {
  const { x, y, w, h } = elBounds(stroke), { kind = "freehand" } = stroke, reach = Math.max(1, studioDrawReach(stroke));
  const isPath = (kind === "freehand" || kind === "line" || kind === "arrow") && !stroke.fill && !stroke.gradient && !stroke.pattern;
  return studioBrushSymmetryTransforms(stroke.symmetry).some((copy) => {
    const seen = (spots: readonly Spot[]) => spots.map(([spotX, spotY]) => transformStudioBrushSymmetryPoint(spotX, spotY, copy));
    if (!overlapsPanel(seen(cornersOf({ left: x - reach, top: y - reach, right: x + w + reach, bottom: y + h + reach })), panel)) return false;
    return !isPath || seen(strokeSpots(stroke.points)).some(([spotX, spotY]) => distanceToPanel(spotX, spotY, panel) < reach);
  });
}

/** 요소의 그림이 이 컷에 걸쳐 있는지. */
function touchesPanel(element: Exclude<El, { type: "adjustment" }>, panel: FrameEl): boolean {
  if (element.type === "draw") return strokeTouches(element, panel);
  const { w, h } = elBounds(element);
  return overlapsPanel(cornersOf({ left: 0, top: 0, right: w, bottom: h }).map(([left, top]) => { const { x, y } = elementPointOnPage(element, left, top); return [x, y]; }), panel);
}

/** 대사가 적힌 것. 두 번 적히거나 새 컷 선에 잘려 읽지 못하게 되면 안 된다. */
type WordsEl = Extract<El, { type: "bubble" | "text" | "sticker" }>;
const isWords = (element: El): element is WordsEl => element.type === "bubble" || element.type === "text" || element.type === "sticker";

/** 말풍선이 그려지는 칸의 네 모서리. 꼬리와 뾰족한 테두리, 직접 그린 윤곽까지 든다. 글자와 스티커는 재어 둔 칸 그대로다. */
function drawnCorners(words: WordsEl, body: StudioShownBox): readonly Spot[] {
  if (words.type !== "bubble") return cornersOf(body);
  const boxes = studioBubbleBody(words, "classic").map((part) => {
    const { x, y, width, height } = studioBubblePartBox(part), edge = part.strokeWidth / 2;
    return { left: x - edge, top: y - edge, right: x + width + edge, bottom: y + height + edge };
  });
  const box = {
    left: Math.min(...boxes.map(({ left }) => left)), top: Math.min(...boxes.map(({ top }) => top)),
    right: Math.max(...boxes.map(({ right }) => right)), bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
  };
  return cornersOf(box).map(([left, top]) => { const { x, y } = elementPointOnPage(words, left, top); return [x, y]; });
}

export interface StudioPanelSplit {
  readonly page: Pick<PageState, "elements" | "groups"> & StudioElementRecords;
  /** 먼저 읽는 쪽의 모양. 나눈 컷의 번호를 이어받아, 그 컷에 단 댓글과 기록이 떨어지지 않는다. */
  readonly first: CutEl;
  readonly second: CutEl;
  readonly makeId: () => string;
}

/** 나눈 컷이 있던 순서에 두 컷을 넣고, 담겨 있던 그림을 걸친 컷에 나누어 담는다. 맨 앞에 넣으면 새 컷의 바탕이 안의 그림을 가린다. */
export function replaceStudioSplitPanel({ page, first, second, makeId }: StudioPanelSplit): {
  readonly elements: El[];
  readonly records: StudioElementRecords;
  /** 한 장 더 만든 그림. 원래 번호마다 사본의 번호다. */
  readonly copies: ReadonlyMap<string, string>;
} {
  const { elements } = page, halves = [first, second] as const, panelId = first.id;
  const was = createStudioPanelResolver(elements);
  const is = createStudioPanelResolver(elements.flatMap((element) => (element.id === panelId ? [first, second] : [element])));
  const clips = studioElementClipTree(elements, page.groups ?? []).items, { paintedBox } = readStudioPageLayout(elements, page.groups ?? []);
  const panel = elements.find((element): element is CutEl => element.id === panelId && element.type === "frame");
  const copies: El[] = [], copyIds = new Map<string, string>();

  const isLinked = (element: El): boolean => element.frameClipId === panelId;
  const isHeld = (element: El): boolean => isLinked(element) || (findsCutByPlace(element) && was(element)?.id === panelId);
  /** 놓인 자리로 담기는 컷. 앞 컷이 번호를 이어받으므로, 이어 둔 것은 연결을 빼고 본다. */
  const clippedTo = (element: El): Half | null => {
    const id = is(isLinked(element) ? { ...element, frameClipId: undefined } : element)?.id;
    return id === first.id ? 0 : id === second.id ? 1 : null;
  };
  const nearest = (element: El): Half => {
    const { x, y, w, h } = elBounds(element);
    return distanceToPanel(x + w / 2, y + h / 2, second) < distanceToPanel(x + w / 2, y + h / 2, first) ? 1 : 0;
  };
  const put = (element: El, half: Half): El => (isHeld(element) && (isLinked(element) || clippedTo(element) !== half) ? clipStudioElementTo(element, halves[half].id) : element);
  const copyInto = (element: El, half: Half): El => {
    const copy = copyStudioSmartShapeSnapshot(element, { ...put(element, half), id: makeId() });
    copies.push(copy);
    copyIds.set(element.id, copy.id);
    return copy;
  };
  /** 이 그림을 둘 컷과, 한 장 더 둘 컷. 간격에만 놓인 것도 가까운 컷에 두어, 걸친 그림의 그 부분처럼 가린다. */
  const shareOf = (element: El): { readonly own: Half; readonly copy: Half | null } => {
    if (element.type === "adjustment") return { own: 0, copy: 1 };
    const [onFirst, onSecond] = halves.map((half) => touchesPanel(element, half));
    const own = onFirst === onSecond ? clippedTo(element) ?? nearest(element) : onFirst ? 0 : 1;
    // 봉인된 3D 묶음은 복제할 수 없다.
    const canCopy = !isWords(element) && (element.type !== "image" || studioBg3dSixPassCopyUnavailableReason([element]) === null);
    return { own, copy: !(onFirst && onSecond && canCopy) ? null : own === 0 ? 1 : 0 };
  };
  /** 보이던 부분이 한쪽에 다 들어가면 그 컷에 두고, 새 컷 선에 잘리게 되면 어느 컷에도 두지 않는다. 전부터 잘려 있던 대사는 드러내지 않는다. */
  const homeOf = (words: WordsEl): Half | null => {
    const body = paintedBox(words);
    if (!panel || !body) return nearest(words);
    const seen = sharedOutline(drawnCorners(words, body), panel);
    const home = halves.findIndex((half) => seen.every(([x, y]) => distanceToPanel(x, y, half) <= 1));
    if (home === 0 || home === 1) return home;
    return cornersOf(body).every(([x, y]) => distanceToPanel(x, y, panel) <= 1) ? null : nearest(words);
  };
  const showWhole = (element: El): El => {
    if (!isHeld(element) || (!isLinked(element) && !is(element))) return element;
    return unclipStudioElement(isLinked(element) ? clipStudioElementTo(element, halves[nearest(element)].id) : element);
  };
  /** 이 요소의 알파로 잘리는 것들. 바로 위에 잇달아 놓여 있다. */
  const clippedOnto = (index: number): El[] => {
    const base = clips[index];
    let end = index + 1;
    while (base !== undefined && clips[end]?.base === base) end += 1;
    return elements.slice(index + 1, end);
  };

  const next: El[] = [];
  for (let index = 0; index < elements.length; index += 1) {
    const element = elements[index]!;
    if (element.id === panelId) { next.push(first, second); continue; }
    if (!isHeld(element)) {
      const held = findsCutByPlace(element) ? was(element) : null;
      next.push(held && is(element) !== held ? clipStudioElementTo(element, held.id) : element);
      continue;
    }
    if (isWords(element)) {
      const home = homeOf(element), onto = clippedOnto(index);
      next.push(...[element, ...onto].map((member) => (home === null ? showWhole(member) : put(member, home))));
      index += onto.length;
      continue;
    }
    const { own, copy } = shareOf(element);
    if (copy === null || element.noClip) { next.push(put(element, own)); continue; }
    // 그림에 클리핑한 것은 바로 아래 그림에 잘리므로, 저마다 제 컷에 둔 그림의 바로 위에 있어야 한다.
    const here = [put(element, own)], there = [copyInto(element, copy)], onto = clippedOnto(index);
    for (const member of onto) {
      const share = shareOf(member);
      (share.own === own ? here : there).push(put(member, share.own));
      if (share.copy !== null) (share.copy === own ? here : there).push(copyInto(member, share.copy));
    }
    index += onto.length;
    next.push(...here, ...there);
  }
  const renewed = new Map(remapStudioBg3dLtCopiedBundles(remapStudioAutoColorLayerPairCopies(copies, copyIds), false, copyIds).map((copy) => [copy.id, copy]));
  return {
    elements: next.map((element) => renewed.get(element.id) ?? element),
    records: replaceStudioElementRecords(page, [[panelId, second.id], ...copyIds], new Set(), makeId),
    copies: copyIds,
  };
}
