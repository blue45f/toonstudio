/**
 * 페이지 중간에 세로 여백을 넣거나 뺀다.
 *
 * 기준선 아래의 것은 통째로 내려가거나 올라온다. 기준선에 걸친 컷은 그만큼 길어지고, 걸친 그림·획·글자·말풍선은 늘리거나 자르지 않는다.
 * 뺄 때는 아무것도 지우지 않으므로 구간이 비어 있어야 한다. 숨기거나 잠근 것도 원고의 그림이라 함께 옮긴다.
 *
 * 페이지 전체를 덮는 것은 바탕으로 본다. 네모난 단색 도형과 보정은 늘려도 모양이 같으므로 페이지에 맞춘다. 그림은 늘리면 찌그러지고
 * 내리면 맨 위가 비므로 제자리에 둔다.
 */
import { STUDIO_CANVAS_MAX_HEIGHT, STUDIO_CANVAS_MIN_HEIGHT } from "@toonstudio/contracts/studio-authoring-geometry";

import { studioPageCanvasSize, studioPageCanvasWidth, type StudioPageMove } from "../canvas/studio-page-canvas-size";
import { isStudioEraseStroke } from "../layer/studio-layer-erase-scope";
import { buildStudioEditableFrame } from "../lettering/studio-editable-frame-builder";
import { FRAME_FOLDER_MIN_SIDE_PX } from "../studio-frame-folder";
import { elBounds } from "../workspace/element-geometry";
import { mapStudioTailPoints, translateStudioElementBody } from "../workspace/element-translate";
import { isStudioAdjustmentLayer, readStudioPageLayout, type StudioImageInk } from "./studio-page-layout";
import { createStudioPlacesMove, moveStudioPageRecords, type StudioPagePointMap, type StudioPageRecords } from "./studio-page-records";

import type { PageState } from "../project/page-state";
import type { El, FrameEl, ImageEl } from "../studio-element-model";

export type StudioVerticalSpaceOperation = "insertion" | "deletion";

export interface StudioVerticalSpaceRequest {
  readonly operation: StudioVerticalSpaceOperation;
  readonly baseline: number;
  readonly amount: number;
}

export type StudioVerticalSpacePage = Pick<PageState, "elements" | "canvasH"> & Partial<Pick<PageState, "groups" | "canvasW" | "drawingAssist" | "drawingPractice">>;

export interface StudioVerticalSpacePlan {
  /** 페이지 안의 정수로 맞춘 요청. */
  readonly request: StudioVerticalSpaceRequest;
  readonly ok: boolean;
  /** 이 기준선에서 넣거나 뺄 수 있는 가장 큰 높이. */
  readonly limit: number;
  readonly canvasH: number;
  readonly elements: El[];
  readonly records: StudioPageRecords;
  /** 통째로 옮기는 요소. */
  readonly moved: readonly El[];
  /** 길이가 바뀌는 컷. */
  readonly stretched: readonly El[];
  /** 기준선에 걸쳤지만 늘리지 않는 요소. 넓힌 자리의 위나 아래에 그대로 남는다. */
  readonly crossing: readonly El[];
  /** 페이지를 덮어 페이지에 맞추는 도형과 보정. */
  readonly fitted: readonly El[];
  /** 페이지를 덮지만 제자리에 두는 그림. */
  readonly backdrops: readonly El[];
  /** 뺄 구간에 걸치거나 든 요소. */
  readonly blockers: readonly El[];
  /** 기준선 아래의 빈 구간. 뺄 때는 청한 높이가 들어가는 첫 구간이고, 없으면 가장 높은 구간이다. */
  readonly gap: { readonly top: number; readonly bottom: number } | null;
  readonly map: StudioPagePointMap;
  readonly unmap: StudioPagePointMap;
}

type Step = "stay" | "move" | "resize" | "fit";

/** 기준선은 정수고 컷의 변은 소수다. 이만큼 어긋난 것과 얇은 테두리는 걸친 것으로 보지 않는다. */
const EDGE = 2;
/** 이보다 낮은 틈은 빈 구간으로 권하지 않는다. */
const GAP_MIN = 8;

const isCut = (element: El): element is FrameEl & El => element.type === "frame";
const whole = (value: number): number => (Number.isFinite(value) ? Math.round(value) : 0);

/** 원고의 점 하나가 옮겨 가는 곳. */
function pointMap({ operation, baseline, amount }: StudioVerticalSpaceRequest, canvasH: number): StudioPagePointMap {
  if (operation === "deletion") {
    const end = baseline + amount;
    return ({ x, y }) => ({ x, y: y >= end ? y - amount : Math.min(y, baseline) });
  }
  const line = insertionLine(baseline, canvasH);
  return ({ x, y }) => ({ x, y: y >= line ? y + amount : y });
}

/** 페이지의 맨 위나 맨 아래에 넣을 때는 끝을 넘친 요소도 걸친 것이 아니다. */
function insertionLine(baseline: number, canvasH: number): number {
  return baseline <= 0 ? -Infinity : baseline >= canvasH ? Infinity : baseline;
}

/** 컷에서 `from`부터 아래에 있는 꼭짓점을 `delta`만큼 민다. */
function resizeCut(cut: FrameEl & El, from: number, delta: number): El {
  const push = (y: number): number => (y >= from - cut.y - EDGE ? y + delta : y);
  const resized = { ...cut, height: cut.height + delta };
  if (cut.points) resized.points = cut.points.map((value, index) => (index % 2 === 0 ? value : push(value)));
  if (!cut.editableFrame) return resized;
  const source = { ...cut.editableFrame, vertices: cut.editableFrame.vertices.map((vertex) => ({ ...vertex, y: push(vertex.y) })) };
  // 둥근 모서리는 점 여러 개로 그려져 있다. 점을 밀지 않고 새 꼭짓점에서 다시 만든다.
  const built = buildStudioEditableFrame({ id: cut.id, source, x: cut.x, y: cut.y });
  return { ...resized, editableFrame: source, ...(built.ok ? { points: built.frame.points, editableFrame: built.source } : {}) };
}

/** 페이지를 덮은 도형과 보정을 페이지의 새 높이에 맞춘다. */
function fitToPage(element: El, delta: number): El {
  if (element.type !== "draw") return { ...element, height: (element as { height: number }).height + delta } as El;
  const lowest = Math.max(...element.points.filter((_, index) => index % 2 === 1));
  return { ...element, points: element.points.map((value, index) => (index % 2 === 1 && value === lowest ? value + delta : value)) };
}

export function planStudioVerticalSpace(
  page: StudioVerticalSpacePage,
  asked: StudioVerticalSpaceRequest,
  inkOf?: (image: ImageEl) => StudioImageInk | null | undefined,
): StudioVerticalSpacePlan {
  const { elements, groups = [], canvasH } = page;
  const inserting = asked.operation === "insertion";
  const baseline = Math.min(canvasH, Math.max(0, whole(asked.baseline)));
  const amount = Math.max(0, whole(asked.amount));
  const request = { operation: asked.operation, baseline, amount };
  const delta = inserting ? amount : -amount;
  const line = insertionLine(baseline, canvasH);
  const layout = readStudioPageLayout(elements, groups, inkOf);
  const pageWidth = studioPageCanvasWidth(page);

  const boxOf = (element: El) => {
    const shown = layout.shownBox(element);
    if (shown) return shown;
    const { x, y, w, h } = elBounds(element);
    return { left: x, top: y, right: x + w, bottom: y + h };
  };
  const covers = (element: El, height: number): boolean => {
    const { left, top, right, bottom } = boxOf(element);
    return !isCut(element) && left <= EDGE && top <= EDGE && right >= pageWidth - EDGE && bottom >= height - EDGE;
  };
  const isFlatFill = (element: El): boolean => element.type === "draw" && element.kind === "rect" && !isStudioEraseStroke(element);

  /** 바탕이면 어떻게 할지, 아니면 null. */
  function backdropStep(element: El): Step | null {
    if (isStudioAdjustmentLayer(element)) return covers(element, canvasH) && !element.maskSrc ? "fit" : "stay";
    if (covers(element, canvasH)) return isFlatFill(element) ? "fit" : "stay";
    return !inserting && covers(element, canvasH - amount) ? "stay" : null;
  }

  /** 이 요소를 건드리지 않고 기준선 아래로 뺄 수 있는 높이. */
  function roomBelow(element: El): number {
    if (backdropStep(element)) return Infinity;
    const { top, bottom } = boxOf(element);
    if (bottom <= baseline + EDGE) return Infinity;
    if (!isCut(element)) return Math.max(0, top - baseline);
    const corners = [top, bottom, ...(element.points ?? []).filter((_, index) => index % 2 === 1).map((y) => element.y + y)];
    const nearest = Math.min(...corners.filter((y) => y > baseline + EDGE)) - baseline;
    // 구간이 컷 안이면 컷을 줄인다. 너무 작아지지는 않게 한다.
    return top > baseline + EDGE ? nearest : Math.min(nearest, element.height - FRAME_FOLDER_MIN_SIDE_PX);
  }

  /** 다른 것을 따르지 않을 때, 놓인 자리로 정한 답. */
  function ownStep(element: El): Step {
    const { top, bottom } = boxOf(element);
    if (!inserting) return top >= baseline + amount - EDGE ? "move" : bottom > baseline + EDGE && isCut(element) ? "resize" : "stay";
    if (!isCut(element)) return (top + bottom) / 2 >= line ? "move" : "stay";
    if (top >= line - EDGE) return "move";
    return bottom <= line + EDGE ? "stay" : "resize";
  }

  const steps = new Map<El, Step>();
  const alone = new Set<El>();
  function stepOf(element: El): Step {
    const known = steps.get(element);
    if (known) return known;
    const own = ownStep(element);
    // 서로 물린 연결이 있어도 끝나게, 놓인 자리로 정한 답을 먼저 적어 둔다.
    steps.set(element, own);
    const led = backdropStep(element) ?? ledStep(element);
    if (!led) alone.add(element);
    steps.set(element, led ?? own);
    return led ?? own;
  }

  /** 따라다니는 요소가 모두 같은 쪽이면 그쪽. 길이가 바뀌는 컷과 바탕은 어느 쪽도 아니다. */
  function ledStep(element: El): Step | null {
    for (const group of layout.leaders(element)) {
      const sides = new Set(group.map(stepOf).filter((step) => step === "stay" || step === "move"));
      const [side] = sides;
      if (side && sides.size === 1) return side;
    }
    return null;
  }

  const pageRoom = inserting ? STUDIO_CANVAS_MAX_HEIGHT - canvasH : Math.min(canvasH - baseline, canvasH - STUDIO_CANVAS_MIN_HEIGHT);
  const rooms = inserting ? [] : elements.map(roomBelow);
  const blockers = elements.filter((_, index) => (rooms[index] ?? Infinity) < amount - EDGE);
  const limit = Math.max(0, Math.floor(rooms.reduce((least, room) => Math.min(least, room), pageRoom)));
  const ok = amount > 0 && amount <= pageRoom && blockers.length === 0;
  const map = pointMap(request, canvasH);
  const by = (step: Step): El[] => elements.filter((element) => stepOf(element) === step);

  const place = (element: El): El => {
    const step = stepOf(element);
    const body = step === "move" ? translateStudioElementBody(element, 0, delta)
      : step === "fit" ? fitToPage(element, delta)
        : step === "resize" && isCut(element) ? resizeCut(element, inserting ? line : baseline + amount, delta) : element;
    return mapStudioTailPoints(body, map);
  };

  /** 컷과 그 밖에 놓인 것 사이의 빈 구간. 컷 안의 빈 곳은 권하지 않는다. */
  function gapBelow(): StudioVerticalSpacePlan["gap"] {
    const taken = elements.filter((element) => !backdropStep(element)).map(boxOf)
      .filter(({ top, bottom }) => top > EDGE || bottom < canvasH - EDGE).sort((a, b) => a.top - b.top);
    const gaps: { readonly top: number; readonly bottom: number }[] = [];
    let cursor = 0;
    for (const { top, bottom } of [...taken, { top: canvasH, bottom: canvasH }]) {
      const gap = { top: Math.ceil(cursor), bottom: Math.floor(Math.min(canvasH, top)) };
      if (gap.bottom - gap.top >= GAP_MIN && gap.bottom > baseline + EDGE) gaps.push(gap);
      cursor = Math.max(cursor, bottom);
    }
    const height = (gap: { readonly top: number; readonly bottom: number }) => gap.bottom - gap.top;
    const roomy = gaps.find((gap) => inserting || height(gap) >= amount);
    return roomy ?? gaps.reduce<StudioVerticalSpacePlan["gap"]>((best, gap) => (best && height(best) >= height(gap) ? best : gap), null);
  }

  const moved = by("move"), stayed = by("stay");
  return {
    request, ok, limit, blockers, map, moved,
    unmap: pointMap({ operation: inserting ? "deletion" : "insertion", baseline, amount }, canvasH + delta),
    canvasH: ok ? canvasH + delta : canvasH,
    elements: ok ? elements.map(place) : [...elements],
    records: ok ? moveStudioPageRecords(page, map) : {},
    stretched: by("resize"),
    fitted: by("fit"),
    backdrops: stayed.filter((element) => backdropStep(element) !== null && !isStudioAdjustmentLayer(element)),
    crossing: elements.filter((element) => {
      const { top, bottom } = boxOf(element);
      return inserting && alone.has(element) && !isCut(element) && top < line - EDGE && bottom > line + EDGE;
    }),
    gap: gapBelow(),
  };
}

/** 원고에 넣을 결과. 넣거나 뺄 수 없으면 null이다. */
export function planStudioVerticalSpaceMove(
  page: PageState, request: StudioVerticalSpaceRequest, inkOf?: (image: ImageEl) => StudioImageInk | null | undefined,
): StudioPageMove | null {
  const { ok, elements, records, canvasH, map, unmap } = planStudioVerticalSpace(page, request, inkOf);
  if (!ok) return null;
  const from = studioPageCanvasSize(page), size = { width: from.width, height: canvasH };
  return { size, elements, records, places: createStudioPlacesMove({ pageId: page.id, from, to: size, map, unmap }) };
}

/** 색이 있는 자리를 재야 어디에 속하는지 아는 그림. 페이지 폭을 다 덮으면서 기준선이나 뺄 구간에 닿은 것이다. */
export function studioSheetsNearBaseline(page: StudioVerticalSpacePage, { operation, baseline, amount }: StudioVerticalSpaceRequest): ImageEl[] {
  const end = operation === "deletion" ? baseline + amount : baseline, pageWidth = studioPageCanvasWidth(page);
  return page.elements.filter((element): element is ImageEl & El => element.type === "image" && !isStudioAdjustmentLayer(element)
    && element.x <= EDGE && element.x + element.width >= pageWidth - EDGE && element.y < end && element.y + element.height > baseline);
}

export const STUDIO_VERTICAL_SPACE_PRESETS: readonly (Pick<StudioVerticalSpaceRequest, "operation" | "amount"> & { readonly id: string; readonly ko: string; readonly en: string })[] = [
  { id: "beat-pause", operation: "insertion", amount: 240, ko: "대사 호흡 +240px", en: "Dialogue beat +240px" },
  { id: "scene-change", operation: "insertion", amount: 600, ko: "장면 전환 +600px", en: "Scene change +600px" },
  { id: "climax-gutter", operation: "insertion", amount: 1200, ko: "클라이맥스 여백 +1200px", en: "Climax pause +1200px" },
  { id: "tighten-gap", operation: "deletion", amount: 300, ko: "과한 여백 당기기 -300px", en: "Tighten a wide gap -300px" },
];
