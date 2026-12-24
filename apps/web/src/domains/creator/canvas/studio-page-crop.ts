/**
 * 페이지를 어느 쪽으로든 늘리거나 자른다.
 *
 * 요소를 지우거나 줄이지 않는다. 새 페이지의 왼쪽 위가 될 점만큼 모두 옮길 뿐이라, 페이지 밖으로 나간 것도 원고에 남아 다시 늘리면 보인다.
 * 페이지 전체를 덮던 단색 도형과 보정은 새 페이지를 덮도록 맞춘다.
 */
import { fitStudioElementToPage, followsStudioPageSize, readStudioPageLayout } from "../page/studio-page-layout";
import { createStudioPlacesMove, moveStudioPageRecords, placedStudioCommentAnchor } from "../page/studio-page-records";
import { translateStudioElement } from "../workspace/element-translate";
import { keepStudioClips } from "./studio-keep-clips";
import { studioPageCanvasSize, type StudioPageCanvasSize, type StudioPageMove } from "./studio-page-canvas-size";

import type { PageState } from "../project/page-state";
import type { StudioCommentThread } from "../review/comments";
import type { El } from "../studio-element-model";

/** 지금 그림이 새 페이지에서 붙어 있을 자리. 0은 왼쪽이나 위, 1은 오른쪽이나 아래다. */
export interface StudioPageAnchor {
  readonly x: 0 | 0.5 | 1;
  readonly y: 0 | 0.5 | 1;
}

/** 새 페이지의 칸. 지금 페이지의 좌표로 적는다. */
export interface StudioPageCrop extends StudioPageCanvasSize {
  readonly x: number;
  readonly y: number;
}

type CroppablePage = Pick<PageState, "elements" | "canvasH"> & Partial<Pick<PageState, "groups" | "canvasW">>;

const whole = (value: number): number => Math.round(value) || 0;

export function anchorStudioPageCrop(from: StudioPageCanvasSize, to: StudioPageCanvasSize, anchor: StudioPageAnchor): StudioPageCrop {
  return { ...to, x: whole((from.width - to.width) * anchor.x), y: whole((from.height - to.height) * anchor.y) };
}

/** 고른 요소가 눈에 보이는 칸. 고른 것이 없거나 자기 그림이 없는 것뿐이면 null이다. */
export function studioSelectionCrop({ elements, groups = [] }: CroppablePage, selectedIds: readonly string[]): StudioPageCrop | null {
  if (selectedIds.length === 0) return null;
  const { shownBox } = readStudioPageLayout(elements, groups);
  const chosen = new Set(selectedIds);
  const boxes = elements.filter(({ id }) => chosen.has(id)).flatMap((element) => shownBox(element) ?? []);
  if (boxes.length === 0) return null;
  const x = whole(Math.floor(Math.min(...boxes.map(({ left }) => left)))), y = whole(Math.floor(Math.min(...boxes.map(({ top }) => top))));
  return { x, y, width: Math.ceil(Math.max(...boxes.map(({ right }) => right))) - x, height: Math.ceil(Math.max(...boxes.map(({ bottom }) => bottom))) - y };
}

/** 지금은 페이지에 조금이라도 보이지만 새 페이지에서는 모두 밖으로 나가는 요소. */
export function studioElementsLeavingPage(page: CroppablePage, crop: StudioPageCrop): El[] {
  const { shownBox } = readStudioPageLayout(page.elements, page.groups ?? []);
  const { width, height } = studioPageCanvasSize(page);
  const seenIn = (frame: StudioPageCrop, element: El): boolean => {
    const box = shownBox(element);
    return box !== null && box.right > frame.x && box.left < frame.x + frame.width && box.bottom > frame.y && box.top < frame.y + frame.height;
  };
  return page.elements.filter((element) => seenIn({ x: 0, y: 0, width, height }, element) && !seenIn(crop, element));
}

/** 새 페이지에 다 들지 못하는 댓글 핀의 수. 핀의 자리는 페이지에 대한 비율이라 페이지 밖에는 적을 수 없다. 해결한 댓글은 핀이 없다. */
export function countStudioPinsLeavingPage(
  threads: readonly Pick<StudioCommentThread, "anchor" | "resolved">[], pageId: string, { width, height }: StudioPageCanvasSize, crop: StudioPageCrop,
): number {
  return threads.filter((thread) => {
    const anchor = thread.resolved ? null : placedStudioCommentAnchor(thread, pageId);
    if (!anchor) return false;
    const { x, y } = anchor, [across, down] = anchor.type === "region" ? [anchor.width, anchor.height] : [0, 0];
    return x * width < crop.x || y * height < crop.y || (x + across) * width > crop.x + crop.width || (y + down) * height > crop.y + crop.height;
  }).length;
}

export function planStudioPageCrop(page: PageState, crop: StudioPageCrop): StudioPageMove {
  const from = studioPageCanvasSize(page), size = { width: crop.width, height: crop.height };
  const { covers } = readStudioPageLayout(page.elements, page.groups ?? []);
  const place = (sign: 1 | -1) => ({ x, y }: { readonly x: number; readonly y: number }) => ({ x: x - sign * crop.x, y: y - sign * crop.y });
  return {
    size,
    // 페이지를 줄이면 바탕색까지 컷과 비슷한 크기가 되어 컷 안으로 잘린다.
    elements: keepStudioClips(page.elements, page.elements.map((element) => (followsStudioPageSize(element) && covers(element, from.width, from.height)
      ? fitStudioElementToPage(element, size.width - from.width, size.height - from.height)
      : translateStudioElement(element, -crop.x, -crop.y)))),
    records: moveStudioPageRecords(page, place(1)),
    places: createStudioPlacesMove({ pageId: page.id, from, to: size, map: place(1), unmap: place(-1) }),
  };
}
