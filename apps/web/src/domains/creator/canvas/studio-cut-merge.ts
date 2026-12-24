/**
 * 컷 둘을 하나로 합친 페이지를 계산한다.
 *
 * 그림은 옮기거나 지우지 않는다. 합친 컷은 먼저 읽는 컷의 모습을 이어받아 두 컷 가운데 뒤쪽의 순서에 놓이고, 없어진 컷에 이어 둔 것은 모두
 * 남은 컷에 잇는다. 컷이 커지면서 새로 잘리게 되는 것은 전처럼 잘리지 않게 적어 둔다. 나눌 때 컷마다 한 장씩 둔 같은 그림은 다시 한 장으로 모은다.
 */
import { isFrameFolderGroupName, possibleFrameFolderGroupNames } from "../comic/studio-frame-folder-name";
import { studioClipNodeElements, studioCompositePathOf, studioElementClipTree } from "../layer/studio-clip-base";
import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import { readStudioPageLayout, STUDIO_PAGE_EDGE, type StudioShownBox } from "../page/studio-page-layout";
import { moveStudioJoinedComments } from "../page/studio-page-records";
import { normalizeMultiPolygon, ringSignedArea, roundRing, type StudioPathRing } from "../vector/studio-polygon-union";
import { createStudioPanelResolver } from "../workspace/element-geometry";
import { followStudioElementLinks } from "../workspace/element-links";
import { replaceStudioElementRecords } from "../workspace/page-element-records";
import { copyStudioSmartShapeSnapshot } from "../workspace/smart-shape-copy";
import { studioPageCanvasSize, type StudioPageMove } from "./studio-page-canvas-size";
import { isStudioCutElement, pickStudioCutsToMerge, type StudioCutElement, type StudioCutMergeGate } from "./studio-cut-merge-gate";
import { joinStudioCutOutlines, studioCutRing, type StudioCutOutlineBlock, type StudioPolygonClipping } from "./studio-cut-outline";
import { findStudioSplitTwins } from "./studio-cut-twins";
import { keepStudioClips } from "./studio-keep-clips";

import type { PageState } from "../project/page-state";
import type { StudioCommentThread } from "../review/comments";
import type { El } from "../studio-element-model";
import type { FrameShape } from "./panel-split";

export type StudioCutMergeBlock = StudioCutMergeGate | StudioCutOutlineBlock | "cut-between";

export interface StudioCutMergeInput {
  readonly selectedIds: readonly string[];
  /** 서버에 있어 여기서 옮기지 못하는 팀 댓글. */
  readonly teamThreads: readonly Pick<StudioCommentThread, "anchor">[];
  readonly clipping: StudioPolygonClipping;
}

export interface StudioCutMerge {
  readonly move: StudioPageMove;
  readonly cutId: string;
  readonly folders: { readonly removedIds: readonly string[]; readonly keptId: string | null };
  /** 작가에게 알릴 것. */
  readonly notes: {
    readonly gap: number;
    /** 두 컷의 테두리나 바탕이 달라, 먼저 읽는 컷의 것을 썼다. */
    readonly hasOtherLook: boolean;
    readonly hasPicture: boolean;
    /** 다시 한 장으로 모은 같은 그림의 수. */
    readonly joinedTwins: number;
    /** 컷 선에서 잘려 있다가 더 보이게 된 것. */
    readonly revealed: readonly El[];
    readonly foldersStayApart: boolean;
    /** 없어진 컷에 달려 있어 핀을 잃는 팀 댓글의 수. */
    readonly leftTeamPins: number;
  };
}

export type StudioCutMergeResult = { readonly ok: true; readonly merge: StudioCutMerge } | { readonly ok: false; readonly reason: StudioCutMergeBlock };

type CutPair = readonly [StudioCutElement, StudioCutElement];

/** 컷 한 칸의 겉모습. 그림을 담는 배경과 달리 하나만 고를 수 있다. */
const LOOK = ["bgColor", "stroke", "strokeWidth", "dashStyle", "opacity", "blendMode"] as const;
/** 배경 그림과 늘 함께 다녀야 하는 기록. */
const PICTURE = ["bg", "bundleSourceCredit", "aiProvenance"] as const;

/** 먼저 읽는 컷부터. 높이가 절반 넘게 겹치면 양옆에 놓인 것이라 왼쪽이 먼저다. */
function inReadingOrder([a, b]: CutPair): CutPair {
  const shared = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return (shared > Math.min(a.height, b.height) / 2 ? a.x <= b.x : a.y <= b.y) ? [a, b] : [b, a];
}

function joinStoryBeats({ storyBeat: a }: StudioCutElement, { storyBeat: b }: StudioCutElement): StudioCutElement["storyBeat"] {
  if (!a || !b || JSON.stringify(a) === JSON.stringify(b)) return a ?? b;
  const textAiProvenance = a.textAiProvenance ?? b.textAiProvenance;
  return { ...a, summary: [a.summary, b.summary].filter(Boolean).join("\n"), ...(textAiProvenance ? { textAiProvenance } : {}) };
}

function mergedCut([first, second]: CutPair, { points, ...box }: FrameShape, id: string, groupId: string | undefined): StudioCutElement {
  const cut: StudioCutElement = { ...first, ...box, id };
  // 꼭짓점을 다시 고치는 원본은 나뉜 한쪽의 모양이라 합친 컷에는 맞지 않는다.
  delete cut.editableFrame;
  delete cut.points;
  if (points) cut.points = points;
  delete cut.groupId;
  if (groupId !== undefined) cut.groupId = groupId;
  if (!first.bg && second.bg) for (const key of PICTURE) Object.assign(cut, { [key]: second[key] });
  const name = first.name ?? second.name, storyBeat = joinStoryBeats(first, second);
  if (name !== undefined) cut.name = name;
  if (storyBeat) cut.storyBeat = storyBeat;
  return cut;
}

const holds = (outer: StudioCutElement, inner: StudioCutElement): boolean =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height;

const boundsOf = (ring: StudioPathRing): StudioShownBox => {
  const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
};
const crosses = (a: StudioShownBox, b: StudioShownBox): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** 메울 자리에 다른 컷이 놓여 있는지. 두 컷을 모두 품은 큰 컷은 밑에 깔린 것이다. */
function isBetween(other: StudioCutElement, [first, second]: CutPair, filled: StudioPathRing, clipping: StudioPolygonClipping): boolean {
  if (holds(other, first) && holds(other, second)) return false;
  const ring = studioCutRing(other);
  if (!crosses(boundsOf(ring), boundsOf(filled))) return false;
  try {
    const shared = normalizeMultiPolygon(clipping.intersection([roundRing(ring)], [roundRing(filled)]));
    return shared.reduce((sum, [outline]) => sum + Math.abs(outline ? ringSignedArea(outline) : 0), 0) > 4;
  } catch {
    // 계산이 실패하면 다른 컷을 덮는 대신 합치지 않는다.
    return true;
  }
}

/** 아래 레이어에 클리핑한 것이 무엇에 잘리는지. */
const clipBases = (elements: readonly El[], groups: readonly LayerGroup[]): string => JSON.stringify(studioElementClipTree(elements, groups).items
  .map(({ index, base }) => [elements[index]?.id ?? "", base ? studioClipNodeElements(base, elements).map(({ id }) => id) : null] as const)
  .filter(([, base]) => base !== null).toSorted(([a], [b]) => (a < b ? -1 : 1)));

/** 두 폴더의 레이어를 한자리에 모은다. 사이에 낀 레이어와 겹쳐 앞뒤가 바뀌면 null이다. */
function gatherFolder(elements: readonly El[], groups: readonly LayerGroup[], keptId: string, goneId: string): El[] | null {
  const isMember = ({ groupId }: El): boolean => groupId === keptId || groupId === goneId;
  const start = elements.findIndex(isMember), end = elements.findLastIndex(isMember) + 1;
  const run = elements.slice(start, end), members = run.filter(isMember), between = run.filter((element) => !isMember(element));
  const { boxOf } = readStudioPageLayout(elements, groups);
  const isInBack = ({ groupId }: El): boolean => groupId === run[0]?.groupId;
  const passesOver = (moving: readonly El[]): boolean => between.some((element) => moving.some((member) => crosses(boxOf(element), boxOf(member))));
  const gathered = members.map((member): El => (member.groupId === goneId ? { ...member, groupId: keptId } : member));
  const place = (middle: readonly El[]): El[] => [...elements.slice(0, start), ...middle, ...elements.slice(end)];
  // 앞쪽 폴더를 뒤로 내리거나, 뒤쪽 폴더를 앞으로 올린다.
  return [
    { moving: members.filter((member) => !isInBack(member)), order: place([...gathered, ...between]) },
    { moving: members.filter(isInBack), order: place([...between, ...gathered]) },
  ].find(({ moving, order }) => !passesOver(moving) && clipBases(order, groups) === clipBases(elements, groups))?.order ?? null;
}

interface CutFolders {
  readonly elements: El[];
  readonly groups: LayerGroup[];
  readonly removedIds: readonly string[];
  readonly keptId: string | null;
  readonly stayApart: boolean;
}

/** 두 컷의 컷 폴더를 하나로 모으고, 컷보다 많이 남은 빈 컷 폴더를 거둔다. 작가가 따로 만든 폴더는 건드리지 않는다. */
function gatherCutFolders(page: PageState, merged: readonly El[], [first, second]: CutPair): CutFolders {
  const panelOf = createStudioPanelResolver(page.elements);
  const groupsBefore = page.groups ?? [];
  const isPlain = (group: LayerGroup): boolean => !studioCompositePathOf(group) && !group.hidden && !group.locked;
  const ownFolders = (cut: StudioCutElement): LayerGroup[] => groupsBefore.filter((group) => {
    const members = page.elements.filter((element) => element.groupId === group.id && !isStudioCutElement(element));
    return isFrameFolderGroupName(group.name) && members.length > 0 && members.every((member) => panelOf(member)?.id === cut.id);
  });
  const [[own, ...ownMore], [other, ...otherMore]] = [ownFolders(first), ownFolders(second)];
  let elements = [...merged], groups = [...groupsBefore], stayApart = false;
  const removedIds: string[] = [];
  if (own && other && ownMore.length === 0 && otherMore.length === 0) {
    // 숨김, 잠금, 한 장으로 합치는 방법이 다른 폴더를 모으면 보이는 모습이 달라진다.
    const gathered = isPlain(own) && isPlain(other) ? gatherFolder(elements, groups, own.id, other.id) : null;
    stayApart = gathered === null;
    if (gathered) {
      elements = gathered;
      removedIds.push(other.id);
    }
  }
  // 이름을 짓지 않은 컷의 폴더는 화면 언어에 따라 «컷»이나 «Cut»으로 지어져 있다.
  const names = new Set([first, second].flatMap(({ id, name }) => [id, name?.trim() || "컷", "컷", "Cut"]).flatMap(possibleFrameFolderGroupNames));
  const empties = groups.filter((group) => names.has(group.name) && isPlain(group) && !elements.some(({ groupId }) => groupId === group.id) && !removedIds.includes(group.id));
  const extra = groups.filter(({ id, name }) => isFrameFolderGroupName(name) && !removedIds.includes(id)).length - elements.filter(isStudioCutElement).length;
  if (extra > 0) removedIds.push(...empties.slice(-extra).map(({ id }) => id));
  if (removedIds.length > 0) groups = groups.filter(({ id }) => !removedIds.includes(id));
  const keptId = own?.id ?? other?.id ?? empties.find(({ id }) => !removedIds.includes(id))?.id ?? null;
  return { elements, groups, removedIds, keptId, stayApart };
}

/** 합친 뒤에 더 보이게 된 것. 한 장으로 모은 그림은 두 장이 보이던 자리를 함께 본다. */
function revealedBy(page: PageState, elements: readonly El[], groups: readonly LayerGroup[], joined: ReadonlyMap<string, string>): El[] {
  const was = readStudioPageLayout(page.elements, page.groups ?? []).shownBox, is = readStudioPageLayout(elements, groups).shownBox;
  const seen = new Map<string, StudioShownBox | null>();
  for (const element of page.elements) {
    const id = joined.get(element.id) ?? element.id, box = was(element), other = seen.get(id);
    seen.set(id, box && other ? { left: Math.min(box.left, other.left), top: Math.min(box.top, other.top), right: Math.max(box.right, other.right), bottom: Math.max(box.bottom, other.bottom) } : box ?? other ?? null);
  }
  return elements.filter((element) => {
    if (isStudioCutElement(element) || isEffectivelyHidden(element, groups)) return false;
    const before = seen.get(element.id) ?? null, after = is(element);
    return after !== null && (before === null || before.left - after.left > STUDIO_PAGE_EDGE || before.top - after.top > STUDIO_PAGE_EDGE
      || after.right - before.right > STUDIO_PAGE_EDGE || after.bottom - before.bottom > STUDIO_PAGE_EDGE);
  });
}

export function planStudioCutMerge(page: PageState, { selectedIds, teamThreads, clipping }: StudioCutMergeInput): StudioCutMergeResult {
  const picked = pickStudioCutsToMerge(page.elements, page.groups ?? [], selectedIds);
  if (typeof picked === "string") return { ok: false, reason: picked };
  const pair = inReadingOrder(picked), [first, second] = pair;
  const joined = joinStudioCutOutlines(first, second, clipping);
  if (!joined.ok) return joined;
  const { filled } = joined, groupsBefore = page.groups ?? [];
  const isBlocked = filled !== null && page.elements.filter(isStudioCutElement)
    .some((cut) => cut !== first && cut !== second && !isEffectivelyHidden(cut, groupsBefore) && isBetween(cut, pair, filled, clipping));
  if (isBlocked) return { ok: false, reason: "cut-between" };

  // 팀 댓글은 옮길 수 없으므로, 없앨 쪽에만 달렸으면 그쪽의 번호를 남긴다.
  const teamPinsOn = (id: string): number => teamThreads.filter(({ anchor }) => (anchor.type === "frame" || anchor.type === "element")
    && anchor.pageId === page.id && (anchor.type === "frame" ? anchor.frameId : anchor.elementId) === id).length;
  const [kept, gone] = teamPinsOn(second.id) > 0 && teamPinsOn(first.id) === 0 ? [second, first] : [first, second];
  const twins = findStudioSplitTwins(page, first, second);
  const links = new Map([[gone.id, kept.id]]), renamed = new Map<string, string>();
  for (const [extra, original] of twins) {
    const keepsExtraId = teamPinsOn(extra) > 0 && teamPinsOn(original) === 0;
    links.set(keepsExtraId ? original : extra, keepsExtraId ? extra : original);
    if (keepsExtraId) renamed.set(original, extra);
  }
  const slot = page.elements.findIndex((element) => element === first || element === second);
  const cut = mergedCut(pair, joined.shape, kept.id, page.elements[slot]?.groupId);
  const replaced = page.elements.flatMap((element, index): El[] => {
    if (index === slot) return [cut];
    if (element === first || element === second || twins.has(element.id)) return [];
    const linked = followStudioElementLinks(element, links, true), id = renamed.get(element.id) ?? element.id;
    return [linked === element && id === element.id ? element : copyStudioSmartShapeSnapshot(element, { ...linked, id })];
  });
  const { elements, groups, removedIds, keptId, stayApart } = gatherCutFolders(page, keepStudioClips(page.elements, replaced, links), pair);
  return {
    ok: true,
    merge: {
      cutId: kept.id,
      move: {
        size: studioPageCanvasSize(page), elements, places: moveStudioJoinedComments(page.id, links),
        records: { groups, ...replaceStudioElementRecords(page, [], new Set(links.keys()), () => "") },
      },
      folders: { removedIds, keptId },
      notes: {
        gap: Math.round(joined.gap), hasPicture: Boolean(cut.bg), joinedTwins: twins.size, foldersStayApart: stayApart,
        leftTeamPins: [...links.keys()].reduce((sum, id) => sum + teamPinsOn(id), 0),
        hasOtherLook: LOOK.some((key) => first[key] !== second[key]),
        revealed: revealedBy(page, elements, groups, links),
      },
    },
  };
}
