import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearStudioRasterEditSurfaces,
  getStudioRasterEditSurfaceSnapshot,
  rememberStudioRasterEditSurface,
  studioRasterEditSurfaceCacheStats,
  subscribeStudioRasterEditSurfaces,
  takeStudioRasterEditSurface,
} from "./studio-raster-edit-surface-cache";

function surface(width: number, height: number): HTMLCanvasElement {
  return { width, height } as HTMLCanvasElement;
}

beforeEach(() => {
  vi.useFakeTimers();
  clearStudioRasterEditSurfaces();
});

afterEach(() => {
  clearStudioRasterEditSurfaces();
  vi.useRealTimers();
});

describe("Studio raster edit surface cache", () => {
  it("only returns a surface for its exact immutable PNG authority", () => {
    const canvas = surface(720, 1_080);
    rememberStudioRasterEditSurface("data:image/png;base64,current", canvas);

    expect(getStudioRasterEditSurfaceSnapshot("data:image/png;base64,current")).toBe(canvas);
    expect(takeStudioRasterEditSurface("data:image/png;base64,current")).toBe(canvas);
    expect(getStudioRasterEditSurfaceSnapshot("data:image/png;base64,undo")).toBeNull();
    expect(studioRasterEditSurfaceCacheStats()).toEqual({ entries: 1, pixels: 777_600 });
  });

  it("keeps only the two most recent surfaces within the aggregate pixel budget", () => {
    const first = surface(1_000, 1_000);
    const second = surface(1_000, 1_000);
    const third = surface(1_000, 1_000);
    rememberStudioRasterEditSurface("first", first);
    rememberStudioRasterEditSurface("second", second);
    expect(takeStudioRasterEditSurface("first")).toBe(first);
    rememberStudioRasterEditSurface("third", third);

    expect(getStudioRasterEditSurfaceSnapshot("first")).toBe(first);
    expect(getStudioRasterEditSurfaceSnapshot("second")).toBeNull();
    expect(getStudioRasterEditSurfaceSnapshot("third")).toBe(third);
    expect(studioRasterEditSurfaceCacheStats()).toEqual({ entries: 2, pixels: 2_000_000 });
  });

  it("releases leased surfaces after inactivity and notifies subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStudioRasterEditSurfaces(listener);
    rememberStudioRasterEditSurface("leased", surface(32, 24));
    expect(listener).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(44_999);
    expect(getStudioRasterEditSurfaceSnapshot("leased")).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(getStudioRasterEditSurfaceSnapshot("leased")).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("등록한 뒤 크기가 바뀐 캔버스는 없는 것으로 다뤄 정본 PNG 표시로 넘긴다", () => {
    const emptied = surface(64, 48);
    const kept = surface(20, 10);
    rememberStudioRasterEditSurface("emptied", emptied);
    rememberStudioRasterEditSurface("kept", kept);
    const listener = vi.fn();
    const unsubscribe = subscribeStudioRasterEditSurfaces(listener);
    emptied.width = 0;
    emptied.height = 0;

    expect(getStudioRasterEditSurfaceSnapshot("emptied")).toBeNull();
    expect(getStudioRasterEditSurfaceSnapshot("emptied")).toBeNull();
    expect(takeStudioRasterEditSurface("emptied")).toBeNull();
    expect(studioRasterEditSurfaceCacheStats()).toEqual({ entries: 1, pixels: 200 });
    // 렌더 도중 부르는 읽기이므로 구독자에게 곧바로 알리지 않는다.
    expect(listener).not.toHaveBeenCalled();
    expect(getStudioRasterEditSurfaceSnapshot("kept")).toBe(kept);
    expect(getStudioRasterEditSurfaceSnapshot("kept")).toBe(getStudioRasterEditSurfaceSnapshot("kept"));
    unsubscribe();
  });

  it("같은 캔버스를 다른 크기로 다시 등록하면 새 크기를 기준으로 삼는다", () => {
    const reused = surface(10, 10);
    rememberStudioRasterEditSurface("reused", reused);
    reused.width = 30;
    rememberStudioRasterEditSurface("reused", reused);

    expect(takeStudioRasterEditSurface("reused")).toBe(reused);
    expect(studioRasterEditSurfaceCacheStats()).toEqual({ entries: 1, pixels: 300 });
  });
});
