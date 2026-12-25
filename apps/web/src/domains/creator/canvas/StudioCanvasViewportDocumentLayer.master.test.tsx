/** 비추기만 하는 그림도 자기 마스크로 잘리는지 화소로 본다. 페이지에 깔리는 마스터 페이지와, 마스터를 고치는 동안 비추는 페이지가 그렇다. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { StudioCanvasViewportDocumentLayer, type StudioCanvasViewportDocumentLayerProps } from "./StudioCanvasViewportDocumentLayer";

import type { ImageEl } from "../studio-element-model";

const SIZE = 40;
type TestCanvas = HTMLCanvasElement & { readonly toBuffer: (type: string) => Buffer };
/** 왼쪽부터 `width`만큼 칠한 그림. */
const pictureOf = (color: string, width: number): string => {
  const canvas = studioKonvaRuntime.Util.createCanvasElement() as TestCanvas;
  [canvas.width, canvas.height] = [SIZE, SIZE];
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, width, SIZE);
  return `data:image/png;base64,${canvas.toBuffer("image/png").toString("base64")}`;
};
const logo: ImageEl = {
  id: "로고", type: "image", src: pictureOf("#ff0000", SIZE), maskSrc: pictureOf("#ffffff", SIZE / 2), x: 0, y: 0, width: SIZE, height: SIZE, rotation: 0, noClip: true,
};

beforeEach(() => {
  vi.stubGlobal("Image", function Image() { return Object.assign(studioKonvaRuntime.Util.createImageElement(), { decode: async () => undefined }); });
});
afterEach(() => { vi.unstubAllGlobals(); });

it.each<[string, Partial<Pick<StudioCanvasViewportDocumentLayerProps, "masterEditMode" | "masterRenderEls">>, readonly ImageEl[]]>([
  ["페이지에 깔리는 마스터 페이지의 그림", { masterRenderEls: [logo] }, []],
  ["마스터를 고치는 동안 비추는 페이지의 그림", { masterEditMode: true }, [logo]],
])("%s을 자기 마스크로 자른다", async (_name, partial, elements) => {
  const pixels = createStudioKonvaPixels(SIZE, SIZE);
  const nothing = new Set<string>();
  const props = {
    activePage: { id: "page", elements, groups: [], bg: "#ffffff", bgGrad: null, canvasH: SIZE, canvasW: SIZE }, animTimeline: { fps: 10, frameCount: 1, tracks: {} }, groups: [], effScale: 1,
    studioLiveGesturePreviewRenderPlan: { elements: [], previewElementIds: nothing, previewSequenceByElementId: new Map(), authoritativeHandoffToken: "[]" },
    studioWorkAssetRenderPlaceholders: [], studioWorkAssetRenderProjection: { elements }, masterRenderEls: [], marqueeIds: [], nodeEditDraft: null, selectionLockState: "unlocked", tool: "select",
    studioBlendPreview: null, studioFilterPreview: null, studioFilterPageComposite: null, advancedFillPreview: null, selectedId: null, activeGroupId: null, pagesHi: 0,
    groupMovementBlockedIds: nothing, localHiddenElementIds: nothing, studioRasterHiddenOperationIds: nothing, canonicalDryMediaHiddenElementId: null, drawingRef: { current: null },
    setElementNodeRef: () => undefined, isCanvasGroupDragActive: () => false, timelinePlayhead: 0, timelinePreviewFrame: 0, timelineOpen: false, timelinePlaying: false, ...partial,
  } as unknown as StudioCanvasViewportDocumentLayerProps;
  pixels.render(<StudioCanvasViewportDocumentLayer {...props} />);
  await vi.waitFor(() => { expect(pixels.pixel(10, 20)[3]).toBeGreaterThan(0); });
  expect(pixels.pixel(30, 20)).toEqual([0, 0, 0, 0]);
});
