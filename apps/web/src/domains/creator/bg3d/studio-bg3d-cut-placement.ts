/**
 * 새 3D 배경을 고른 컷에 넣는 자리와 차례.
 *
 * 컷을 빈틈없이 채우고, 컷 안에 이미 있는 그림과 말풍선 뒤에 둔다. 사선 컷은 감싸는 네모에 맞추고 남는 곳은 컷이 자른다.
 */
import { findGroup, type LayerGroup } from "../layer/layers";
import { studioCompositePathOf } from "../layer/studio-clip-base";
import { isStudioClippedElement, isStudioEraseStroke } from "../layer/studio-layer-erase-scope";
import { createCanvasImageElement, type CanvasImageElement, type CanvasImagePlacement } from "../studio-image-placement";
import { elBounds, panelContainingBounds } from "../workspace/element-geometry";
import { studioBg3dTargetCut } from "./studio-bg3d-target-cut";

import type { El, FrameEl } from "../studio-element-model";

import { translateCurrentBilingualValue } from "@/shared/lib/i18n-bilingual-copy";

interface PictureSize {
  readonly bg3dScene?: { readonly output: { readonly exportAspectRatio?: number | null } };
  readonly width: number;
  readonly height: number;
}

type PlacedStudioBg3dImage = CanvasImageElement & { readonly frameClipId?: string };

/** 새 배경을 넣을 곳. 컷을 고르지 않았으면 지금 화면에 보이는 곳에 놓는다. */
export interface StudioBg3dInsertion {
  readonly cut?: FrameEl;
  /** 다른 컷에 복제한 장면은 재촬영으로 중심이 바뀌어도 같은 컷에서만 보인다. */
  readonly bindToCut?: boolean;
  readonly placement?: CanvasImagePlacement;
  /** 넣을 차례. 없으면 맨 앞이다. */
  readonly at?: number;
}

/** 새 그림이 컷을 빈틈없이 덮게 놓는다. 컷이 저절로 자르지 않을 자리면 그 컷에 묶는다. */
function coverCut(image: CanvasImageElement, source: PictureSize, cut: FrameEl, elements: readonly El[]): PlacedStudioBg3dImage {
  const bounds = studioBg3dTargetCut(cut);
  if (!bounds) return image;
  const scale = Math.max(bounds.width / source.width, bounds.height / source.height);
  // 컷 비율에 맞춘 촬영도 픽셀 수는 정수다. 원고에서 다시 올림하면 672 × 360 컷이 361px로 늘어난다.
  // 분리 레이어의 허용 오차 안에서만 원래 테두리를 쓰고, 다른 구도는 넘치는 가장자리를 자른다.
  const match = source.bg3dScene?.output.exportAspectRatio === bounds.width / bounds.height
    && Math.abs(bounds.width * source.height / source.width - bounds.height) < 1;
  const width = match ? bounds.width : Math.ceil(source.width * scale - 1e-6);
  const height = match ? bounds.height : Math.ceil(width * (source.height / source.width) - 1e-6);
  const [x, y] = [bounds.x + (bounds.width - width) / 2, bounds.y + (bounds.height - height) / 2];
  const isClipped = panelContainingBounds({ x, y, w: width, h: height }, elements)?.id === cut.id;
  return { ...image, x, y, width, height, ...(isClipped ? {} : { frameClipId: cut.id }) };
}

/**
 * 컷 안의 그림과 말풍선 뒤에 넣을 차례. 거기에 넣으면 지금 보이는 모습이 달라질 때는 null이다.
 *
 * 폴더의 가운데를 가르거나, 아래 것에 클리핑된 요소의 기준을 바꾸거나, 전에 지운 자리에 구멍이 나는 경우다.
 */
function indexBehindCutContents(cut: FrameEl, elements: readonly El[], groups: readonly LayerGroup[]): number | null {
  const at = elements.findIndex(({ id }) => id === cut.id) + 1;
  const [folder, next] = [elements[at - 1]?.groupId, elements[at]];
  if (at === 0 || (next && ((folder && next.groupId === folder) || isStudioClippedElement(next)))) return null;
  const bounds = studioBg3dTargetCut(cut);
  if (!bounds) return null;
  const erases = (element: El) => {
    if (element.type !== "draw" || !isStudioEraseStroke(element)) return false;
    const layer = findGroup(groups, element.groupId);
    if (layer && studioCompositePathOf(layer)) return false;
    const { x, y, w, h } = elBounds(element);
    const reach = element.strokeWidth;
    return x - reach < bounds.x + bounds.width && x + w + reach > bounds.x && y - reach < bounds.y + bounds.height && y + h + reach > bounds.y;
  };
  return elements.slice(at).some(erases) ? null : at;
}

export function planStudioBg3dCutPlacement(
  cut: FrameEl, elements: readonly El[], groups: readonly LayerGroup[],
): StudioBg3dInsertion | undefined {
  if (!studioBg3dTargetCut(cut)) return undefined;
  const at = indexBehindCutContents(cut, elements, groups);
  return { cut, ...(at === null ? {} : { at }) };
}

export function planStudioBg3dInsertion(
  selected: El | null, elements: readonly El[], groups: readonly LayerGroup[], visiblePlacement: () => CanvasImagePlacement,
): StudioBg3dInsertion {
  const cut = selected?.type === "frame" ? planStudioBg3dCutPlacement(selected, elements, groups) : undefined;
  return cut ?? { placement: visiblePlacement() };
}

/** 찍은 그림의 새 레이어. `insertion`이 없으면 페이지 가운데에 놓는다. */
export function placeStudioBg3dImage(
  page: { readonly id: string; readonly src: string; readonly canvasWidth: number; readonly canvasHeight: number },
  source: PictureSize, insertion: StudioBg3dInsertion | undefined, elements: readonly El[],
): PlacedStudioBg3dImage {
  const image = createCanvasImageElement({ ...page, sourceWidth: source.width, sourceHeight: source.height, placement: insertion?.placement });
  if (!insertion) return image;
  if (insertion.cut) {
    const placed = coverCut(image, source, insertion.cut, elements);
    return insertion.bindToCut ? { ...placed, frameClipId: insertion.cut.id } : placed;
  }
  // 레이어를 만드는 쪽은 그림과 같은 비율만 받는다. 세로로 긴 그림은 폭을 반올림한 만큼 높이가 어긋난다.
  return { ...image, height: Math.max(1, Math.round((image.width * source.height) / source.width)) };
}

const say = (ko: string, en: string) => translateCurrentBilingualValue("studio.bg3dInsertion", ko, en);

/** 고른 컷에 넣었을 때 어디에 놓였는지 알린다. `isInOrder`가 거짓이면 차례를 정하지 않고 맨 앞에 더한 것이다. */
export function describeStudioBg3dInsertion(insertion: StudioBg3dInsertion | undefined, isInOrder = true): string | null {
  if (!insertion?.cut) return null;
  return isInOrder && insertion.at !== undefined
    ? say("고른 컷에 맞춰 넣었어요. 컷 안의 그림과 말풍선은 그 앞에 보여요.", "Fitted to the selected cut, behind its art and balloons.")
    : say("고른 컷에 맞춰 맨 앞에 넣었어요. 가려진 것이 있으면 레이어 목록에서 순서를 바꿔 주세요.",
      "Fitted to the selected cut, in front of everything. Reorder it in the layer list if it hides something.");
}

export function describeStudioBg3dCutCopy(appended: boolean, linked: boolean) {
  const panel = appended
    ? say("원래 컷은 두고 다음 컷에 장면을 추가했어요.", "Added the scene to a new panel and kept the original.")
    : say("원래 컷은 두고 고른 빈 컷에 장면을 추가했어요.", "Filled the selected empty panel and kept the original.");
  return linked ? panel + " " + say("인물 원본은 공유하고 배치는 따로 저장했어요.", "Linked characters have separate placements.") : panel;
}
