/** 캔버스의 문서 레이어를 제품과 같은 부품으로 그려 화소를 읽는다. 시험은 Node 환경에서 돌린다. */
import { createElement } from "react";

import { StudioCanvasViewportDocumentLayer } from "../canvas/StudioCanvasViewportDocumentLayer";
import { createStudioKonvaPixels } from "./studio-konva-pixels.test-support";

import type { StudioCanvasViewportDocumentLayerProps } from "../canvas/StudioCanvasViewportTypes";
import type { El } from "../studio-element-model";

export type StudioDocumentLayerExtras = Partial<StudioCanvasViewportDocumentLayerProps>;

/** 도구와 창을 모두 닫고 페이지만 보는 상태의 값. 다르게 볼 것만 `extra`로 준다. */
export function studioDocumentLayerProps(
  { width, height }: { readonly width: number; readonly height: number }, elements: El[], extra: StudioDocumentLayerExtras = {},
): StudioCanvasViewportDocumentLayerProps {
  const nothing = () => {};
  return {
    activePage: { id: "page", elements, canvasH: height, canvasW: width, bg: "#ffffff" }, groups: [], tool: "draw", effScale: 1, webtoonTheme: "classic",
    localHiddenElementIds: new Set<string>(), groupMovementBlockedIds: new Set<string>(), studioRasterHiddenOperationIds: new Set<string>(),
    marqueeIds: [], masterRenderEls: [], studioWorkAssetRenderPlaceholders: [], studioWorkAssetRenderProjection: { elements },
    studioFilterPreview: null, studioBlendPreview: null, studioFilterPageComposite: null, nodeEditDraft: null, bubbleShapeDraft: null, eraseScope: null,
    studioLiveGesturePreviewRenderPlan: { elements, previewElementIds: new Set<string>(), previewSequenceByElementId: new Map<string, number>() },
    setElementNodeRef: nothing, selectElementFromCanvas: nothing, nodeInteractionBegin: () => true, endLiveResourceEdit: nothing, ...extra,
  } as unknown as StudioCanvasViewportDocumentLayerProps;
}

export function drawStudioPage(size: { readonly width: number; readonly height: number }, elements: El[], extra?: StudioDocumentLayerExtras) {
  const pixels = createStudioKonvaPixels(size.width, size.height);
  pixels.render(createElement(StudioCanvasViewportDocumentLayer, studioDocumentLayerProps(size, elements, extra)));
  return pixels;
}
