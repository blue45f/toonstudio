import { describe, expect, it, vi } from "vitest";

import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";
import type { ImageEl } from "../studio-element-model";

import { createStudioLayerOperations, type StudioLayerOperationsContext } from "./studio-layer-operations";

vi.mock("../studio-legacy-editor-runtime-helpers", () => ({
  createStudioPixelEditCanvas: () => ({
    canvas: {},
    ctx: {
      globalAlpha: 1,
      clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
      translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), drawImage: vi.fn(),
      getImageData: () => ({ width: 1, height: 1, data: new Uint8ClampedArray([80, 80, 80, 128]) }),
      createImageData: () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) }),
      putImageData: vi.fn(),
    },
  }),
  loadStudioPixelEditImage: async () => ({}),
  encodeStudioPixelEditResultPng: async () => "data:image/png;base64,bWVyZ2Vk",
  yieldStudioPixelEditMainThread: async () => undefined,
}));

function context() {
  const elements: ImageEl[] = ["base", "top"].map((id) => ({
    id, type: "image", src: "data:image/png;base64," + id,
    x: 0, y: 0, width: 1, height: 1, rotation: 0, opacity: 1,
  }));
  return {
    markStudioDocumentChanged: vi.fn(() => true),
    elements, groups: [], elementById: new Map(elements.map((element) => [element.id, element])),
    selected: elements[1]!, selectedId: "top",
    activePage: { id: "page", elements, bg: "#ffffff", bgGrad: null, canvasH: 1 },
    animTimeline: createEmptyAnimationTimelineDoc(),
    masterEditMode: false, pageEditLocked: false, activeSurfaceReviewLocked: false,
    layerMergeBusy: false, extendedBlendMode: "marker", extendedBlendOpacity: 1,
    coalesceKeyRef: { current: null }, activeGroupIdRef: { current: null }, marqueeIdsRef: { current: [] },
    currentCanvasSelectionIds: () => ["top"],
    beginLiveResourceEditAsync: vi.fn(async () => true), endLiveResourceEdit: vi.fn(),
    commit: vi.fn<StudioLayerOperationsContext["commit"]>(() => true), updateActivePage: vi.fn(), patchLayerItems: vi.fn(),
    moveLayer: vi.fn(), applyGroupSelectionState: vi.fn(), setError: vi.fn(),
    setLayerMergeBusy: vi.fn(), setSelectedId: vi.fn(), setMarqueeIds: vi.fn(),
    setActiveGroupId: vi.fn(), announceDrawingShortcut: vi.fn(),
  } satisfies StudioLayerOperationsContext;
}

describe("extended blend commits retain save and selection authority", () => {
  it("marks a successful marker merge dirty and records a single image commit", async () => {
    const ctx = context();
    await createStudioLayerOperations(ctx).applyExtendedBlendMergeDown();
    expect(ctx.markStudioDocumentChanged).toHaveBeenCalledOnce();
    expect(ctx.commit).toHaveBeenCalledOnce();
    expect(ctx.markStudioDocumentChanged.mock.invocationCallOrder[0]).toBeLessThan(ctx.commit.mock.invocationCallOrder[0]!);
    const next = ctx.commit.mock.calls[0]?.[0];
    expect(next).toHaveLength(1);
    expect(ctx.setSelectedId).toHaveBeenCalledWith(next?.[0]?.id);
    expect(ctx.endLiveResourceEdit).toHaveBeenCalledOnce();
    expect(ctx.setLayerMergeBusy).toHaveBeenLastCalledWith(false);
  });

  it("does not commit or change the selection when mutation authority rejects the finished bake", async () => {
    const ctx = context();
    ctx.markStudioDocumentChanged.mockReturnValue(false);
    await createStudioLayerOperations(ctx).applyExtendedBlendMergeDown();
    expect(ctx.commit).not.toHaveBeenCalled();
    expect(ctx.setSelectedId).not.toHaveBeenCalled();
    expect(ctx.setMarqueeIds).not.toHaveBeenCalled();
    expect(ctx.endLiveResourceEdit).toHaveBeenCalledOnce();
    expect(ctx.setLayerMergeBusy).toHaveBeenLastCalledWith(false);
  });

  it("does not select an image that the history commit rejected or clear the rejection message", async () => {
    const ctx = context();
    ctx.commit.mockReturnValue(false);
    await createStudioLayerOperations(ctx).applyExtendedBlendMergeDown();
    expect(ctx.commit).toHaveBeenCalledOnce();
    expect(ctx.setSelectedId).not.toHaveBeenCalled();
    expect(ctx.setMarqueeIds).not.toHaveBeenCalled();
    expect(ctx.setError).not.toHaveBeenCalledWith(null);
    expect(ctx.endLiveResourceEdit).toHaveBeenCalledOnce();
    expect(ctx.setLayerMergeBusy).toHaveBeenLastCalledWith(false);
  });
});
