/**
 * 요소가 아닌데도 원고의 자리를 적어 둔 것을 페이지의 내용과 함께 옮긴다.
 *
 * 페이지 안에는 자와 재단선, 따라 그리기 그림이 있고, 페이지 밖에는 안내선, 댓글 핀, 대칭 축이 있다. 페이지 밖의 것은 원고의 기록에 들지 않으므로
 * 되돌리기를 따라가도록 되돌리는 함수를 함께 만든다. 서버에 있는 팀 댓글은 옮기지 못한다.
 */
import { areStudioDrawingAssistDocumentsEqual, type StudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import { STUDIO_COMMENT_REGION_MIN_SIZE } from "../contracts/studio-comments-primitives";
import { isDistantVanishingPoint } from "../studio-perspective-guide";
import { moveStudioPrintFrames } from "./studio-page-print-frames";

import type { StudioPageCanvasSize } from "../canvas/studio-page-canvas-size";
import type { PageState } from "../project/page-state";
import type { StudioCommentAnchor, StudioCommentThread } from "../review/comments";
import type { StudioOffPagePlaces, StudioPlacesMove } from "../studio-history-journal";
import type { StudioAdvancedRuler } from "../workspace/advanced-ruler-document";
import type { StudioPagePoint } from "../workspace/element-translate";

export type StudioPagePointMap = (point: StudioPagePoint) => StudioPagePoint;
type PlacedAnchor = Extract<StudioCommentAnchor, { type: "point" | "region" }>;

/** 여러 점으로 된 자는 모양이 바뀌지 않게, 가운데가 옮겨 간 만큼 통째로 민다. */
function shiftAt(points: readonly StudioPagePoint[], map: StudioPagePointMap): StudioPagePointMap {
  const centre = {
    x: points.reduce((sum, { x }) => sum + x, 0) / Math.max(1, points.length),
    y: points.reduce((sum, { y }) => sum + y, 0) / Math.max(1, points.length),
  };
  const next = map(centre), dx = next.x - centre.x, dy = next.y - centre.y;
  return ({ x, y }) => ({ x: x + dx, y: y + dy });
}

function moveRuler(ruler: StudioAdvancedRuler, map: StudioPagePointMap): StudioAdvancedRuler {
  if (ruler.type === "curve") {
    const { p0, p1, p2, p3 } = ruler;
    const shift = shiftAt([p0, p1, p2, p3], map);
    return { ...ruler, p0: shift(p0), p1: shift(p1), p2: shift(p2), p3: shift(p3) };
  }
  if (ruler.type === "parallel") {
    const { x, y } = map({ x: ruler.originX, y: ruler.originY });
    return { ...ruler, originX: x, originY: y };
  }
  const { x, y } = map({ x: ruler.centerX, y: ruler.centerY });
  return { ...ruler, centerX: x, centerY: y };
}

function moveDrawingAssist(document: StudioDrawingAssistDocument, map: StudioPagePointMap): StudioDrawingAssistDocument {
  const { perspective, isometric, advanced } = document;
  const { points, eyeLevelY } = perspective;
  // 아주 먼 소실점은 자리가 아니라 방향이다. 옮기면 그쪽으로 가는 나란한 선이 기울어진다.
  const placed = points.filter((point) => !isDistantVanishingPoint(point)), [first] = placed;
  // 소실점은 대개 페이지 밖에 있다. 눈높이가 적혀 있으면 그 높이가 그림이 놓인 자리다.
  const shift = shiftAt(eyeLevelY === null ? placed : [{ x: first?.x ?? 0, y: eyeLevelY }], map);
  const origin = map({ x: isometric.originX, y: isometric.originY });
  return {
    ...document,
    perspective: {
      ...perspective,
      points: points.map((point) => (isDistantVanishingPoint(point) ? point : { ...point, ...shift(point) })),
      eyeLevelY: eyeLevelY === null ? null : shift({ x: 0, y: eyeLevelY }).y,
    },
    isometric: { ...isometric, originX: origin.x, originY: origin.y },
    advanced: { ...advanced, rulers: advanced.rulers.map((ruler) => moveRuler(ruler, map)) },
  };
}

export type StudioPageRecords = Partial<Pick<PageState, "drawingAssist" | "drawingPractice" | "printFrames">>;

/** 달라진 기록만 돌려준다. */
export function moveStudioPageRecords({ drawingAssist, drawingPractice, printFrames }: StudioPageRecords, map: StudioPagePointMap): StudioPageRecords {
  const records: StudioPageRecords = {};
  if (drawingAssist) {
    const next = moveDrawingAssist(drawingAssist, map);
    if (!areStudioDrawingAssistDocumentsEqual(drawingAssist, next)) records.drawingAssist = next;
  }
  if (drawingPractice) {
    const { centerX, centerY } = drawingPractice.view;
    const { x, y } = map({ x: centerX, y: centerY });
    if (x !== centerX || y !== centerY) records.drawingPractice = { ...drawingPractice, view: { ...drawingPractice.view, centerX: x, centerY: y } };
  }
  const frames = moveStudioPrintFrames(printFrames, map);
  if (frames && JSON.stringify(frames) !== JSON.stringify(printFrames)) records.printFrames = frames;
  return records;
}

export interface StudioPlacesMoveInput {
  readonly pageId: string;
  /** 댓글의 자리는 페이지 크기에 대한 비율이라, 크기만 바뀌어도 다시 적어야 한다. */
  readonly from: StudioPageCanvasSize;
  readonly to: StudioPageCanvasSize;
  readonly map: StudioPagePointMap;
  /** 옮긴 뒤에 새로 놓은 것을 되돌릴 때 쓴다. */
  readonly unmap: StudioPagePointMap;
}

const ratio = (value: number, size: number): number => Math.min(1, Math.max(0, value / size));

function moveAnchor(anchor: PlacedAnchor, map: StudioPagePointMap, from: StudioPageCanvasSize, to: StudioPageCanvasSize): PlacedAnchor {
  const place = (x: number, y: number): StudioPagePoint => {
    const next = map({ x: x * from.width, y: y * from.height });
    return { x: ratio(next.x, to.width), y: ratio(next.y, to.height) };
  };
  const start = place(anchor.x, anchor.y);
  if (anchor.type === "point") return { ...anchor, ...start };
  const end = place(anchor.x + anchor.width, anchor.y + anchor.height);
  const width = Math.max(STUDIO_COMMENT_REGION_MIN_SIZE, end.x - start.x), height = Math.max(STUDIO_COMMENT_REGION_MIN_SIZE, end.y - start.y);
  return { ...anchor, x: Math.min(start.x, 1 - width), y: Math.min(start.y, 1 - height), width, height };
}

export function placedStudioCommentAnchor({ anchor }: Pick<StudioCommentThread, "anchor">, pageId: string): PlacedAnchor | null {
  return (anchor.type === "point" || anchor.type === "region") && anchor.pageId === pageId ? anchor : null;
}

const sameAnchor = (a: PlacedAnchor, b: PlacedAnchor): boolean => a.type === b.type && a.x === b.x && a.y === b.y
  && (a.type !== "region" || (b.type === "region" && a.width === b.width && a.height === b.height));

function movePlaces(places: StudioOffPagePlaces, pageId: string, map: StudioPagePointMap, from: StudioPageCanvasSize, to: StudioPageCanvasSize): StudioOffPagePlaces {
  const { guides, comments, symmetryCentre } = places;
  const pinned = comments.threads.some((thread) => placedStudioCommentAnchor(thread, pageId));
  return {
    guides: guides.map((guide) => ({ ...guide, pos: guide.type === "v" ? map({ x: guide.pos, y: 0 }).x : map({ x: 0, y: guide.pos }).y })),
    comments: pinned ? {
      ...comments,
      threads: comments.threads.map((thread) => {
        const anchor = placedStudioCommentAnchor(thread, pageId);
        return anchor ? { ...thread, anchor: moveAnchor(anchor, map, from, to) } : thread;
      }),
    } : comments,
    symmetryCentre: map(symmetryCentre),
  };
}

/** 페이지 밖의 자리를 옮기고, 되돌리는 함수를 함께 준다. 그 사이에 손대지 않은 것은 원래 자리로 정확히 돌아간다. */
export function createStudioPlacesMove({ pageId, from, to, map, unmap }: StudioPlacesMoveInput): StudioPlacesMove {
  return (before) => {
    const after = movePlaces(before, pageId, map, from, to);
    const back = (later: StudioOffPagePlaces): StudioOffPagePlaces => {
      const undone = movePlaces(later, pageId, unmap, to, from);
      const oldGuides = new Map(before.guides.map((guide, index) => [guide.id, { was: guide, moved: after.guides[index] }]));
      const oldThreads = new Map(before.comments.threads.map((thread, index) => [thread.id, { was: thread, moved: after.comments.threads[index] }]));
      return {
        guides: later.guides.map((guide, index) => {
          const old = oldGuides.get(guide.id);
          return old?.moved?.pos === guide.pos ? old.was : (undone.guides[index] ?? guide);
        }),
        comments: later.comments === after.comments ? before.comments : {
          ...later.comments,
          threads: later.comments.threads.map((thread, index) => {
            const old = oldThreads.get(thread.id);
            const now = placedStudioCommentAnchor(thread, pageId), moved = old?.moved ? placedStudioCommentAnchor(old.moved, pageId) : null;
            return old && now && moved && sameAnchor(now, moved) ? { ...thread, anchor: old.was.anchor } : (undone.comments.threads[index] ?? thread);
          }),
        },
        symmetryCentre: later.symmetryCentre.x === after.symmetryCentre.x && later.symmetryCentre.y === after.symmetryCentre.y
          ? before.symmetryCentre : undone.symmetryCentre,
      };
    };
    return { next: after, back };
  };
}

/** 댓글이 없어진 것을 가리키면 대신 남은 것을 가리키게 한다. 아니면 받은 것을 그대로 준다. */
function followJoined(anchor: StudioCommentAnchor, pageId: string, joined: ReadonlyMap<string, string>): StudioCommentAnchor {
  if ((anchor.type !== "frame" && anchor.type !== "element") || anchor.pageId !== pageId) return anchor;
  const cut = anchor.frameId === undefined ? undefined : joined.get(anchor.frameId);
  if (anchor.type === "frame") return cut === undefined ? anchor : { ...anchor, frameId: cut };
  const element = joined.get(anchor.elementId);
  return cut === undefined && element === undefined ? anchor : { ...anchor, elementId: element ?? anchor.elementId, ...(cut === undefined ? {} : { frameId: cut }) };
}

/** 하나로 합쳐져 없어진 것에 단 이 원고의 댓글을 남은 것으로 옮긴다. 옮긴 뒤에 작가가 다시 옮겨 단 것은 되돌릴 때 건드리지 않는다. */
export function moveStudioJoinedComments(pageId: string, joined: ReadonlyMap<string, string>): StudioPlacesMove {
  return (before) => {
    const moved = new Map<string, { readonly was: StudioCommentAnchor; readonly now: StudioCommentAnchor }>();
    const threads = before.comments.threads.map((thread) => {
      const now = followJoined(thread.anchor, pageId, joined);
      if (now === thread.anchor) return thread;
      moved.set(thread.id, { was: thread.anchor, now });
      return { ...thread, anchor: now };
    });
    if (moved.size === 0) return { next: before, back: (later) => later };
    const back = (later: StudioOffPagePlaces): StudioOffPagePlaces => ({
      ...later,
      comments: {
        ...later.comments,
        threads: later.comments.threads.map((thread) => {
          const old = moved.get(thread.id);
          return old && JSON.stringify(thread.anchor) === JSON.stringify(old.now) ? { ...thread, anchor: old.was } : thread;
        }),
      },
    });
    return { next: { ...before, comments: { ...before.comments, threads } }, back };
  };
}
