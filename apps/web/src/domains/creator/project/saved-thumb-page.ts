/**
 * 저장본에서 썸네일로 그릴 페이지를 꺼낸다. 작품 표지와 로비·기기 원고의 미리보기가 함께 쓴다.
 *
 * 저장본은 밖에서 온 값이므로 그릴 수 있는 것만 남긴다. 숨긴 폴더의 그림을 빼고 폴더 안의 지우개가 그 폴더만 지우려면 폴더 정보도 있어야 한다.
 */
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";

import type { LayerGroup } from "../layer/layers";
import type { StudioAutosavePayload } from "../studio-autosave";
import type { ThumbElement, ThumbPageLike } from "../studio-page-thumbs";

const recordOf = (value: unknown): Record<string, unknown> | null =>
  (value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null);
const isName = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

function elementsOf(value: unknown): ThumbElement[] {
  if (!Array.isArray(value)) return [];
  return value.filter((element): element is ThumbElement => {
    const item = recordOf(element);
    return item !== null && isName(item.id) && isName(item.type);
  });
}

function groupsOf(value: unknown): LayerGroup[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((group): LayerGroup[] => {
    const { id, name = "", hidden, compositePath } = (recordOf(group) ?? {}) as Partial<LayerGroup>;
    return typeof id === "string" ? [{ id, name: String(name), hidden: hidden === true, ...(compositePath ? { compositePath } : {}) }] : [];
  });
}

function pageOf(value: unknown, fallbackId: string): ThumbPageLike | null {
  const page = recordOf(value);
  const elements = elementsOf(page?.elements);
  if (!page || elements.length === 0) return null;
  const gradient = Array.isArray(page.bgGrad) ? page.bgGrad.filter((color): color is string => typeof color === "string") : [];
  return {
    id: isName(page.id) ? page.id : fallbackId,
    elements,
    groups: groupsOf(page.groups),
    bg: isName(page.bg) ? page.bg : "#ffffff",
    bgGrad: gradient.length >= 2 ? gradient.slice(0, 2) : null,
    ...(page.canvasW === undefined ? {} : { canvasW: studioPageCanvasWidth(page) }),
    canvasH: typeof page.canvasH === "number" && Number.isFinite(page.canvasH) && page.canvasH > 0 ? page.canvasH : 1080,
    grade: page.grade,
  };
}

/** 저장할 때 보고 있던 페이지를 먼저, 거기에 그린 것이 없으면 순서대로 요소가 있는 첫 페이지를 고른다. */
export function savedThumbPage({ currentPageId, pagesList }: StudioAutosavePayload, fallbackName: string): ThumbPageLike | null {
  const current = currentPageId ? pagesList.findIndex(({ id }) => id === currentPageId) : -1;
  const pages = current >= 0 ? [pagesList[current], ...pagesList.filter((_, index) => index !== current)] : pagesList;
  for (const [index, value] of pages.entries()) {
    const page = pageOf(value, `${fallbackName}-${index + 1}`);
    if (page) return page;
  }
  return null;
}
