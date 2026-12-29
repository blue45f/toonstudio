import { afterEach, describe, expect, it, vi } from "vitest";

import { handleStudioStagePointerRetouchAndCursorMove } from "./studio-cuttoon-stage-pointers-move-retouch";

import type { StudioCuttoonStagePointersApi } from "./studio-cuttoon-stage-pointers-api";
import type { StudioCuttoonStagePointersHost } from "./studio-cuttoon-stage-pointers-types";
import type { PixelSelection, SelPoint } from "../studio-selection-tools";

function createQueueingRaf() {
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  const requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
    const id = nextId;
    nextId += 1;
    callbacks.set(id, cb);
    return id;
  });
  const cancelAnimationFrame = vi.fn((id: number) => {
    callbacks.delete(id);
  });
  const flush = () => {
    const batch = [...callbacks.entries()];
    callbacks.clear();
    for (const [, cb] of batch) cb(16);
  };
  return { requestAnimationFrame, cancelAnimationFrame, flush, size: () => callbacks.size };
}

function makeMoveEvent(pos: { x: number; y: number }, isConnected = true) {
  return {
    evt: { shiftKey: false, altKey: false, pointerId: 1, pointerType: "mouse", pressure: 0.5 },
    target: {
      getStage: () => ({
        getRelativePointerPosition: () => pos,
        container: () => ({ isConnected }),
      }),
    },
  } as unknown as Parameters<typeof handleStudioStagePointerRetouchAndCursorMove>[2];
}

function makeBaseSelection(): PixelSelection {
  return {
    featherPx: 0,
    invert: false,
    subpaths: [{ mode: "add", points: [{ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.1 }, { x: 0.4, y: 0.4 }, { x: 0.1, y: 0.4 }] }],
  };
}

function makeMarqueeHost(setPixelSel: ReturnType<typeof vi.fn>) {
  const baseSelection = makeBaseSelection();
  const session = {
    elId: "img-1",
    frame: { x: 0, y: 0, width: 100, height: 100, rotation: 0 },
    pointerId: 1,
    marqueeMove: { baseSelection, startNorm: { x: 0.1, y: 0.1 } },
  };
  const pixelDragRef = { current: session as typeof session | null };
  const pixelSelRef = { current: baseSelection as PixelSelection | null };
  const host = {
    pixelDragRef,
    pixelSelRef,
    setPixelSel,
    polyLassoSessionRef: { current: null },
    quickSelectDragRef: { current: null },
    smudgeDragRef: { current: null },
    dodgeBurnDragRef: { current: null },
    wetMixDragRef: { current: null },
    liquifyDragRef: { current: null },
    quickMaskDragRef: { current: null },
    layerMaskDragRef: { current: null },
    filterMaskDragRef: { current: null },
    healCloneDragRef: { current: null },
    historyBrushDragRef: { current: null },
    marqueeStartRef: { current: null },
    schedulePixelDragPreview: vi.fn(),
  } as unknown as StudioCuttoonStagePointersHost;
  return { host, pixelDragRef, pixelSelRef, session };
}

function makePolyLassoHost(setPolyLassoHover: ReturnType<typeof vi.fn>) {
  const session = { mode: "replace", vertices: [{ x: 0.1, y: 0.1 }] };
  const polyLassoSessionRef = { current: session as typeof session | null };
  const host = {
    pixelDragRef: { current: null },
    polyLassoSessionRef,
    selected: { id: "img-1", type: "image", x: 0, y: 0, width: 200, height: 100, rotation: 0 },
    pixelTool: "poly-lasso",
    setPolyLassoHover,
    quickSelectDragRef: { current: null },
    smudgeDragRef: { current: null },
    dodgeBurnDragRef: { current: null },
    wetMixDragRef: { current: null },
    liquifyDragRef: { current: null },
    quickMaskDragRef: { current: null },
    layerMaskDragRef: { current: null },
    filterMaskDragRef: { current: null },
    healCloneDragRef: { current: null },
    historyBrushDragRef: { current: null },
    marqueeStartRef: { current: null },
  } as unknown as StudioCuttoonStagePointersHost;
  return { host, polyLassoSessionRef, session };
}

const dummyApi = {} as StudioCuttoonStagePointersApi;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("handleStudioStagePointerRetouchAndCursorMove rAF coalescing", () => {
  it("coalesces marqueeMove setPixelSel commits to once per frame while updating pixelSelRef immediately", () => {
    const raf = createQueueingRaf();
    vi.stubGlobal("requestAnimationFrame", raf.requestAnimationFrame);
    vi.stubGlobal("cancelAnimationFrame", raf.cancelAnimationFrame);

    const setPixelSel = vi.fn();
    const { host, pixelSelRef } = makeMarqueeHost(setPixelSel);

    expect(handleStudioStagePointerRetouchAndCursorMove(host, dummyApi, makeMoveEvent({ x: 20, y: 20 }))).toBe(true);
    const afterFirst = pixelSelRef.current;
    expect(handleStudioStagePointerRetouchAndCursorMove(host, dummyApi, makeMoveEvent({ x: 35, y: 25 }))).toBe(true);
    const afterSecond = pixelSelRef.current;
    expect(handleStudioStagePointerRetouchAndCursorMove(host, dummyApi, makeMoveEvent({ x: 50, y: 40 }))).toBe(true);
    const afterThird = pixelSelRef.current;

    expect(afterSecond).not.toBe(afterFirst);
    expect(afterThird).not.toBe(afterSecond);
    expect(setPixelSel).not.toHaveBeenCalled();
    expect(raf.requestAnimationFrame).toHaveBeenCalledTimes(1);

    raf.flush();
    expect(setPixelSel).toHaveBeenCalledTimes(1);
    expect(setPixelSel).toHaveBeenCalledWith(afterThird);
  });

  it("drops stale marqueeMove commit after pointerup/cancel clears pixelDragRef or stage disconnects", () => {
    const raf = createQueueingRaf();
    vi.stubGlobal("requestAnimationFrame", raf.requestAnimationFrame);

    const setPixelSel = vi.fn();
    const { host, pixelDragRef } = makeMarqueeHost(setPixelSel);

    handleStudioStagePointerRetouchAndCursorMove(host, dummyApi, makeMoveEvent({ x: 30, y: 30 }));
    pixelDragRef.current = null;
    raf.flush();
    expect(setPixelSel).not.toHaveBeenCalled();

    const disconnected = makeMarqueeHost(setPixelSel);
    handleStudioStagePointerRetouchAndCursorMove(disconnected.host, dummyApi, makeMoveEvent({ x: 40, y: 40 }, false));
    raf.flush();
    expect(setPixelSel).not.toHaveBeenCalled();
  });

  it("coalesces poly-lasso hover commits and drops stale frames when session changes or closes", () => {
    const raf = createQueueingRaf();
    vi.stubGlobal("requestAnimationFrame", raf.requestAnimationFrame);

    const setPolyLassoHover = vi.fn<(pt: SelPoint | null) => void>();
    const { host, polyLassoSessionRef, session } = makePolyLassoHost(setPolyLassoHover);

    expect(handleStudioStagePointerRetouchAndCursorMove(host, dummyApi, makeMoveEvent({ x: 20, y: 25 }))).toBe(true);
    expect(handleStudioStagePointerRetouchAndCursorMove(host, dummyApi, makeMoveEvent({ x: 100, y: 50 }))).toBe(true);
    expect(raf.requestAnimationFrame).toHaveBeenCalledTimes(1);
    expect(setPolyLassoHover).not.toHaveBeenCalled();

    raf.flush();
    expect(setPolyLassoHover).toHaveBeenCalledTimes(1);
    expect(setPolyLassoHover).toHaveBeenCalledWith({ x: 0.5, y: 0.5 });

    setPolyLassoHover.mockClear();
    handleStudioStagePointerRetouchAndCursorMove(host, dummyApi, makeMoveEvent({ x: 160, y: 80 }));
    polyLassoSessionRef.current = { ...session, vertices: [...session.vertices, { x: 0.5, y: 0.5 }] };
    raf.flush();
    expect(setPolyLassoHover).not.toHaveBeenCalled();

    handleStudioStagePointerRetouchAndCursorMove(host, dummyApi, makeMoveEvent({ x: 180, y: 90 }));
    polyLassoSessionRef.current = null;
    raf.flush();
    expect(setPolyLassoHover).not.toHaveBeenCalled();
  });

  it("falls back to synchronous commits when requestAnimationFrame is unavailable and handles sync rAF stubs", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    const setPixelSel = vi.fn();
    const setPolyLassoHover = vi.fn();
    const marquee = makeMarqueeHost(setPixelSel);
    const lasso = makePolyLassoHost(setPolyLassoHover);

    handleStudioStagePointerRetouchAndCursorMove(marquee.host, dummyApi, makeMoveEvent({ x: 25, y: 25 }));
    handleStudioStagePointerRetouchAndCursorMove(lasso.host, dummyApi, makeMoveEvent({ x: 100, y: 50 }));
    expect(setPixelSel).toHaveBeenCalledTimes(1);
    expect(setPolyLassoHover).toHaveBeenCalledWith({ x: 0.5, y: 0.5 });

    setPixelSel.mockClear();
    setPolyLassoHover.mockClear();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    handleStudioStagePointerRetouchAndCursorMove(marquee.host, dummyApi, makeMoveEvent({ x: 40, y: 30 }));
    handleStudioStagePointerRetouchAndCursorMove(lasso.host, dummyApi, makeMoveEvent({ x: 50, y: 25 }));
    expect(setPixelSel).toHaveBeenCalledTimes(1);
    expect(setPolyLassoHover).toHaveBeenCalledWith({ x: 0.25, y: 0.25 });
  });
});
