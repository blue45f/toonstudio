import { describe, expect, it, vi } from "vitest";

import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";
import type { ImageEl } from "../studio-element-model";

import { planStudioLayerMergeDown } from "./studio-layer-merge";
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
// 그림을 실제로 겹쳐 그리는 일만 대신한다.
vi.mock("./studio-layer-merge-bake", async (original) => ({
  ...(await original<typeof import("./studio-layer-merge-bake")>()),
  bakeStudioMergeComposite: async ({ newId }: { newId: string }) => ({
    ok: true, mode: "raster", composite: { id: newId, type: "image", src: "data:image/png;base64,bWVyZ2Vk", x: 0, y: 0, width: 1, height: 1, rotation: 0, name: "합침", opacity: 1 },
  }),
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

describe("합친 레이어의 밑그림 표시", () => {
  const draft = { layerRole: "rough" as const };
  const merged = async (patches: readonly Partial<ImageEl>[], extended: boolean) => {
    const base = context();
    const elements = base.elements.map((element, index) => ({ ...element, ...patches[index] }));
    const ctx = { ...base, elements, groups: [{ id: "folder", name: "밑그림 (인쇄 제외)" }], elementById: new Map(elements.map((element) => [element.id, element])), selected: elements[1]! };
    const operations = createStudioLayerOperations(ctx);
    if (extended) await operations.applyExtendedBlendMergeDown();
    else await operations.commitLayerMergePlan(planStudioLayerMergeDown({ items: elements, groups: ctx.groups, selectedId: "top" }));
    const next = ctx.commit.mock.calls[0]?.[0];
    expect(next).toHaveLength(1);
    return next![0]!.layerRole;
  };

  it.each([["합치기", false], ["확장 블렌드 합치기", true]])("%s: 밑그림끼리 합친 그림은 밑그림으로 남고, 섞이면 역할을 정하지 않는다", async (_name, extended) => {
    expect(await merged([draft, draft], extended)).toBe("rough");
    expect(await merged([draft, { layerRole: "storyboard" }], extended)).toBe("storyboard");
    expect(await merged([{ groupId: "folder" }, { groupId: "folder" }], extended)).toBe("rough");
    expect(await merged([draft, {}], extended)).toBeUndefined();
    expect(await merged([draft, { layerRole: "lineart" }], extended)).toBeUndefined();
  });

  it("획처럼 폴더로 묶어 합치는 것도, 밑그림 폴더에서 나오면서 밑그림 표시를 잃지 않는다", async () => {
    const stroke = (id: string, extra: object = {}) => ({ id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 2, groupId: "folder", ...extra }) as unknown as ImageEl;
    const elements = [stroke("one"), stroke("two", { layerRole: "lineart" })];
    const ctx = { ...context(), elements, groups: [{ id: "folder", name: "Rough (not printed)" }], elementById: new Map(elements.map((element) => [element.id, element])), selected: elements[1]!, selectedId: "two" };
    await createStudioLayerOperations(ctx).commitLayerMergePlan(planStudioLayerMergeDown({ items: elements, groups: ctx.groups, selectedId: "two" }));
    const next = ctx.updateActivePage.mock.calls[0]?.[0] as { elements: ImageEl[] };
    expect(next.elements.map(({ groupId, layerRole }) => [groupId === "folder", layerRole])).toEqual([[false, "rough"], [false, "lineart"]]);
  });
});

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
