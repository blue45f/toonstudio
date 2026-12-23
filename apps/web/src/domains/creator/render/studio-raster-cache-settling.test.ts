import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioRasterCacheSettling } from "./studio-raster-cache-settling";

import type Konva from "konva";

interface FakeShape { readonly kind: string; image?: unknown }

function group(shapes: FakeShape[], isCached = () => true) {
  const nodes = () => shapes.map((shape) => ({ nodeType: "Shape", getClassName: () => shape.kind, getAttr: (name: string) => (name === "image" ? shape.image : undefined) }));
  return { isCached, find: (test: (node: unknown) => boolean) => [{ nodeType: "Group" }, ...nodes()].filter(test) } as unknown as Konva.Group;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("캐시한 묶음을 잠시 뒤에 다시 만드는 때", () => {
  it("그림만 든 묶음은 그림이 그대로면 다시 만들지 않는다", () => {
    const settling = createStudioRasterCacheSettling(group([{ kind: "Image", image: "가" }, { kind: "Image", image: "나" }]));
    const refresh = vi.fn();
    settling.remember();
    settling.start(refresh);
    vi.advanceTimersByTime(5000);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("같은 그림이라도 아직 캐시를 만들지 못했으면 다시 시도한다", () => {
    let cached = false;
    const settling = createStudioRasterCacheSettling(group([{ kind: "Image", image: "가" }], () => cached));
    const refresh = vi.fn(() => { cached = true; settling.remember(); });
    settling.remember();
    settling.start(refresh);
    vi.advanceTimersByTime(120);
    expect(refresh).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(5000);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("그림이 바뀌거나 늘면 다시 만들고, 만든 뒤에는 쉰다", () => {
    const shapes: FakeShape[] = [{ kind: "Image", image: "가" }];
    const settling = createStudioRasterCacheSettling(group(shapes));
    const refresh = vi.fn(() => { settling.remember(); });
    settling.remember();
    settling.start(refresh);
    shapes[0]!.image = "나";
    vi.advanceTimersByTime(120);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(230);
    expect(refresh).toHaveBeenCalledTimes(1);
    shapes.push({ kind: "Image", image: "다" });
    vi.advanceTimersByTime(350);
    expect(refresh).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("그림이 아닌 것이 있으면 네 번 다시 만든다", () => {
    const settling = createStudioRasterCacheSettling(group([{ kind: "Image", image: "가" }, { kind: "Text" }]));
    const refresh = vi.fn(() => { settling.remember(); });
    settling.remember();
    settling.start(refresh);
    for (const [ms, times] of [[119, 0], [1, 1], [230, 2], [350, 3], [500, 4], [5000, 4]] as const) {
      vi.advanceTimersByTime(ms);
      expect(refresh).toHaveBeenCalledTimes(times);
    }
  });

  it("캐시한 적이 없거나 비어 있다가 다른 것이 들어오면 다시 만든다", () => {
    const refresh = vi.fn();
    createStudioRasterCacheSettling(group([{ kind: "Image", image: "가" }])).start(refresh);
    vi.advanceTimersByTime(120);
    expect(refresh).toHaveBeenCalledTimes(1);

    const shapes: FakeShape[] = [];
    const settling = createStudioRasterCacheSettling(group(shapes));
    const later = vi.fn();
    settling.remember();
    settling.start(later);
    vi.advanceTimersByTime(120);
    expect(later).not.toHaveBeenCalled();
    shapes.push({ kind: "Shape" });
    vi.advanceTimersByTime(230);
    expect(later).toHaveBeenCalledTimes(1);
  });

  it("멈추면 더 부르지 않는다", () => {
    const refresh = vi.fn();
    const stop = createStudioRasterCacheSettling(group([{ kind: "Text" }])).start(refresh);
    vi.advanceTimersByTime(120);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
