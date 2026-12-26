import { isStudioCanvasHeight, isStudioCanvasWidth } from "@toonstudio/contracts/studio-authoring-geometry";

import { studioDrawReach } from "../brush/studio-draw-paint-bounds";
import { unnamedFrameLabel } from "../comic/studio-frame-folder-name";
import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import { studioBubbleBody, studioBubblePartBox } from "../lettering/studio-bubble-body";
import { readStudioPageLayout, type StudioShownBox } from "../page/studio-page-layout";
import { createFrameFolderGroupForNewFrame } from "../studio-frame-folder";
import { elBounds, elementPointOnPage, panelContainingBounds } from "../workspace/element-geometry";
import { uid } from "../workspace/studio-id";
import { studioBg3dTargetCut } from "./studio-bg3d-target-cut";

import type { El, FrameEl } from "../studio-element-model";

interface NextFrameInput {
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly anchor?: El;
  readonly canvasW: number;
  readonly canvasH: number;
  readonly width: number;
  readonly height: number;
}

interface VerticalSpan {
  readonly top: number;
  readonly bottom: number;
}

// 원고에서 직접 컷을 더할 때와 같은 좌우 여백과 컷 간격이다.
const MARGIN = 24;

/** 대사 상자 밖의 꼬리와 윤곽, 그림자, 굵은 붓끝까지 새 컷과 빈 컷에서 똑같이 보존한다. */
export function studioBg3dPaintedBox(element: El, box: StudioShownBox): StudioShownBox {
  let { left, top, right, bottom } = box;
  if (element.type === "bubble") {
    for (const part of studioBubbleBody(element, "classic")) {
      const { x, y, width, height } = studioBubblePartBox(part);
      const edge = part.strokeWidth / 2 + (part.shadow?.blur ?? 0);
      const offsetX = part.shadow?.offsetX ?? 0, offsetY = part.shadow?.offsetY ?? 0;
      for (const across of [x, x + width]) {
        for (const up of [y, y + height]) {
          const point = elementPointOnPage(element, across, up);
          left = Math.min(left, point.x - edge + Math.min(0, offsetX));
          right = Math.max(right, point.x + edge + Math.max(0, offsetX));
          top = Math.min(top, point.y - edge + Math.min(0, offsetY));
          bottom = Math.max(bottom, point.y + edge + Math.max(0, offsetY));
        }
      }
    }
    return { left, top, right, bottom };
  }
  const stroke = element.type === "draw" ? studioDrawReach(element) - element.strokeWidth / 2
    : "strokeWidth" in element ? (element.strokeWidth ?? 0) / 2 : 0;
  const shadow = element.type === "text" || element.type === "image" ? element : undefined;
  const pad = Math.max(0, stroke) + Math.max(0, shadow?.shadowBlur ?? 0);
  const offsetX = shadow?.shadowOffsetX ?? 0, offsetY = shadow?.shadowOffsetY ?? 0;
  return {
    left: left - pad + Math.min(0, offsetX), right: right + pad + Math.max(0, offsetX),
    top: top - pad + Math.min(0, offsetY), bottom: bottom + pad + Math.max(0, offsetY),
  };
}

/** 촬영 전에도 높이 한도를 안내할 수 있도록 식별자나 폴더를 만들지 않고 필요한 대지 높이까지 잰다. */
export function measureStudioBg3dNextFrame({ elements, groups, anchor, canvasW, canvasH, width, height }: NextFrameInput) {
  if (!isStudioCanvasWidth(canvasW) || !isStudioCanvasHeight(canvasH)
    || !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return null;
  const cutWidth = canvasW - 2 * MARGIN;
  const cutHeight = cutWidth * height / width;
  if (!Number.isFinite(cutHeight) || cutHeight <= 0) return null;

  if (new Set(elements.map(el => el.id)).size !== elements.length
    || new Set(groups.map(group => group.id)).size !== groups.length) return null;
  const frames = elements.filter(element => element.type === "frame");
  let y = MARGIN;
  for (const frame of frames) {
    const box = studioBg3dTargetCut(frame);
    if (!box || box.width <= 0 || box.height <= 0) return null;
    // 사선 컷의 꼭짓점과 자동 자르기가 참조하는 네모가 서로 다를 수 있다.
    y = Math.max(y, Math.max(frame.y + frame.height, box.y + box.height) + MARGIN);
  }

  const visible = frames.filter(frame => !isEffectivelyHidden(frame, groups));
  const frameIds = new Set(frames.map(frame => frame.id));
  const { paintedBox } = readStudioPageLayout(elements, groups);
  const occupied: VerticalSpan[] = [];
  for (const element of elements) {
    // 컷 안에서 잘린 큰 그림은 원래 컷의 자리만 차지한다. 숨겨 둔 그림도 다시 켤 수 있게 자리를 남긴다.
    if (element.type === "frame") continue;
    const bounds = elBounds(element);
    if (![bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite)) return null;
    if (!element.noClip && (element.frameClipId === undefined
      ? panelContainingBounds(bounds, visible) : frameIds.has(element.frameClipId))) continue;
    const box = paintedBox(element);
    if (!box) continue;
    const span = studioBg3dPaintedBox(element, box);
    // 돌린 그림의 실제 위치와 컷을 고르는 중심점은 다르다. 둘 다 비워야 원래 그림이 새 컷에 잘리지 않는다.
    const center = bounds.y + bounds.h / 2;
    if (![span.top, span.bottom, center].every(Number.isFinite)) return null;
    const bottom = Math.max(span.bottom, center);
    // 프레임 없이 놓은 원본보다 위쪽의 빈 공간은 다음 컷으로 쓰지 않는다.
    if (element.id === anchor?.id) y = Math.max(y, bottom + MARGIN);
    else occupied.push({ top: Math.min(span.top, center), bottom });
  }
  // 아래쪽에 따로 둔 원고가 멀리 있으면 그 앞의 빈자리를 먼저 쓴다.
  for (const { top, bottom } of occupied.sort((a, b) => a.top - b.top)) {
    if (y + cutHeight + MARGIN <= top) break;
    y = Math.max(y, bottom + MARGIN);
  }
  return { x: MARGIN, y, width: cutWidth, height: cutHeight, canvasH: Math.ceil(Math.max(canvasH, y + cutHeight + MARGIN)) };
}

/** 원고에 쓰는 일은 배경과 인물 연결까지 준비된 뒤 한 번에 한다. */
export function planStudioBg3dNextFrame(input: NextFrameInput): {
  elements: El[]; groups: LayerGroup[]; canvasH: number; cut: FrameEl;
} | null {
  const size = measureStudioBg3dNextFrame(input);
  if (!size || !isStudioCanvasHeight(size.canvasH)) return null;
  const { elements, groups } = input;
  const { canvasH, ...bounds } = size;
  const id = uid(), groupId = uid();
  if (id === groupId || elements.some(el => el.id === id || el.frameClipId === id || el.groupId === groupId)
    || groups.some(group => group.id === groupId)) return null;
  const cut: FrameEl = { id, type: "frame", ...bounds };
  const folder = createFrameFolderGroupForNewFrame({ frameLabel: unnamedFrameLabel(), groupId });
  if (!folder) return null;
  return { elements: [...elements, cut], groups: [...groups, folder], canvasH, cut };
}
