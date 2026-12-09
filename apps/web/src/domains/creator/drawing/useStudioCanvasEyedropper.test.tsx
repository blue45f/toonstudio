// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StudioCanvasEyedropperResult } from "./studio-canvas-eyedropper";
import type { StudioCanvasEyedropperScope } from "./studio-canvas-eyedropper-scope";
import { eyedropperSampled, eyedropperScope } from "./studio-canvas-eyedropper-test-fixture";
import { useStudioCanvasEyedropper } from "./useStudioCanvasEyedropper";

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("Deferred is not ready."); };
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function harness() {
  let scope = eyedropperScope();
  const initial = JSON.stringify(scope.page);
  const queued = deferred<StudioCanvasEyedropperResult>();
  const sample = vi.fn(async () => queued.promise);
  const host = {
    readScope: () => scope, active: true, setActive: vi.fn(), applyPrimary: vi.fn(),
    applySecondary: vi.fn(), rememberColor: vi.fn(), revokeRasterHandoff: vi.fn(),
  };
  const hook = renderHook(() => useStudioCanvasEyedropper(host, sample));
  return { ...hook, queued, sample, host, initial, changeScope: (patch: Partial<StudioCanvasEyedropperScope>) => { scope = { ...scope, ...patch }; } };
}
async function finish(h: ReturnType<typeof harness>, pending: Promise<void>, value: StudioCanvasEyedropperResult) {
  await act(async () => { h.queued.resolve(value); await pending; });
}

describe("editor-owned asynchronous eyedropper", () => {
  it("applies a successful color once, remembers it, and returns without a document mutation", async () => {
    const h = harness();
    let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }, { pointer: { clientX: 100, clientY: 200 } }); });
    expect(h.result.current.state.phase).toBe("sampling");
    await finish(h, pending, eyedropperSampled());
    expect(h.host.applyPrimary).toHaveBeenCalledExactlyOnceWith("#0044cc");
    expect(h.host.applySecondary).not.toHaveBeenCalled();
    expect(h.host.rememberColor).toHaveBeenCalledExactlyOnceWith("#0044cc");
    expect(h.host.setActive).toHaveBeenCalledExactlyOnceWith(false);
    expect(h.result.current.state).toMatchObject({ phase: "sampled", requestId: 1 });
    expect(h.result.current.preview?.pointer).toEqual({ clientX: 100, clientY: 200 });
    expect(JSON.stringify(h.host.readScope().page)).toBe(h.initial);
  });

  it("routes to the actual secondary slot and honors the persistent-tool setting", async () => {
    const h = harness();
    act(() => h.result.current.changeSettings({ ...h.result.current.settings, target: "secondary", autoReturn: false }));
    let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
    await finish(h, pending, eyedropperSampled());
    expect(h.host.applySecondary).toHaveBeenCalledExactlyOnceWith("#0044cc");
    expect(h.host.applyPrimary).not.toHaveBeenCalled();
    expect(h.host.setActive).not.toHaveBeenCalled();
  });

  it("completes and disarms even when the chosen source has no color", async () => {
    const h = harness();
    let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
    await finish(h, pending, { status: "empty", reason: "active-layer-hidden" });
    expect(h.result.current.state).toMatchObject({ phase: "empty", requestId: 1 });
    expect(h.host.applyPrimary).not.toHaveBeenCalled();
    expect(h.host.setActive).toHaveBeenCalledWith(false);
  });

  it.each(["selection", "same-id-page", "document", "permission", "color-target"] as const)(
    "aborts and discards a late result after a %s change",
    async (kind) => {
      const h = harness();
      let pending = Promise.resolve();
      act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
      const original = h.host.readScope();
      h.changeScope(kind === "selection" ? { selectedId: "bottom" }
        : kind === "same-id-page" ? { page: original.page ? { ...original.page } : undefined }
        : kind === "document" ? { scopeKey: "actor/document-b", generation: 2 }
        : kind === "permission" ? { blocked: true }
        : { inspectorTarget: (_hex: string) => undefined });
      h.rerender();
      await finish(h, pending, eyedropperSampled());
      expect(h.result.current.state.phase).toBe("cancelled");
      expect(h.host.applyPrimary).not.toHaveBeenCalled();
      expect(h.host.setActive).not.toHaveBeenCalled();
    },
  );

  it("does not overwrite a newer request when an older renderer resolves later", async () => {
    const h = harness();
    const newer = deferred<StudioCanvasEyedropperResult>();
    h.sample.mockImplementationOnce(async () => h.queued.promise).mockImplementationOnce(async () => newer.promise);
    let first = Promise.resolve();
    let second = Promise.resolve();
    act(() => { first = h.result.current.pick({ x: 20, y: 20 }); });
    act(() => { second = h.result.current.pick({ x: 30, y: 30 }); });
    await finish(h, first, eyedropperSampled());
    expect(h.result.current.state).toMatchObject({ phase: "sampling", requestId: 2 });
    expect(h.host.applyPrimary).not.toHaveBeenCalled();
    await act(async () => { newer.resolve({ status: "empty", reason: "transparent" }); await second; });
    expect(h.result.current.state).toMatchObject({ phase: "empty", requestId: 2 });
  });

  it("invalidates pending work immediately when the source settings change", async () => {
    const h = harness();
    let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
    act(() => h.result.current.changeSettings({ ...h.result.current.settings, reference: "active-layer" }));
    await finish(h, pending, eyedropperSampled());
    expect(h.result.current.state.phase).toBe("cancelled");
    expect(h.result.current.settings.reference).toBe("active-layer");
    expect(h.host.applyPrimary).not.toHaveBeenCalled();
  });

  it("discards a result after the editor unmounts", async () => {
    const h = harness();
    let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
    h.unmount();
    await finish(h, pending, eyedropperSampled());
    expect(h.host.applyPrimary).not.toHaveBeenCalled();
    expect(h.host.setActive).not.toHaveBeenCalled();
  });

  it("keeps Alt sampling temporary and reports renderer rejection without an unhandled promise", async () => {
    const h = harness();
    h.host.active = false;
    h.rerender();
    h.sample.mockRejectedValueOnce(new Error("decode failed"));
    await act(async () => { await h.result.current.pick({ x: 20, y: 20 }, { temporary: true }); });
    expect(h.result.current.state.phase).toBe("unavailable");
    expect(h.host.applyPrimary).not.toHaveBeenCalled();
    expect(h.host.setActive).not.toHaveBeenCalled();
  });

  it("selects a recent color in the configured destination and cancels older reads", async () => {
    const h = harness();
    let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
    act(() => h.result.current.pickRecentColor("#aabbcc", "secondary"));
    await finish(h, pending, eyedropperSampled());
    expect(h.host.applySecondary).toHaveBeenCalledExactlyOnceWith("#aabbcc");
    expect(h.host.applyPrimary).not.toHaveBeenCalled();
  });
});

describe("explicit inspector color destinations", () => {
  it("preserves the inspector's one-shot destination over the drawing secondary-slot preference", async () => {
    const h = harness();
    h.changeScope({ inspectorTarget: (_hex: string) => undefined });
    h.rerender();
    act(() => h.result.current.changeSettings({ ...h.result.current.settings, target: "secondary", autoReturn: false }));
    let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
    await finish(h, pending, eyedropperSampled());
    expect(h.host.applyPrimary).toHaveBeenCalledExactlyOnceWith("#0044cc");
    expect(h.host.applySecondary).not.toHaveBeenCalled();
    expect(h.host.setActive).toHaveBeenCalledExactlyOnceWith(false);
  });
});
