// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StudioCanvasEyedropperResult } from "./studio-canvas-eyedropper";
import { eyedropperSampled, eyedropperScope } from "./studio-canvas-eyedropper-test-fixture";
import { eyedropperSurface } from "./studio-canvas-eyedropper-surface-test-fixture";
import { useStudioCanvasEyedropper } from "./useStudioCanvasEyedropper";

function harness() {
  const scope = eyedropperScope();
  let resolve: (value: StudioCanvasEyedropperResult) => void = () => { throw new Error("not ready"); };
  const queued = new Promise<StudioCanvasEyedropperResult>(done => { resolve = done; });
  const sample = vi.fn(async () => queued);
  const host = { readScope: () => scope, active: true, setActive: vi.fn(), applyPrimary: vi.fn(),
    applySecondary: vi.fn(), rememberColor: vi.fn(), revokeRasterHandoff: vi.fn() };
  const hook = renderHook(() => useStudioCanvasEyedropper(host, sample));
  const registry = hook.result.current.surfaceRegistry;
  if (!registry) throw new Error("The editor must expose its viewport registry.");
  const owner = {};
  const surface = eyedropperSurface();
  act(() => registry.publishSurface(owner, surface));
  return { ...hook, registry, owner, surface, host, sample, resolve };
}

describe("현재 표시 투영의 요청 수명", () => {
  it("내용이 같은 화면 스냅샷 재등록으로 정상 채집을 취소하지 않는다", async () => {
    const h = harness(); let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
    act(() => h.registry.publishSurface(h.owner, { ...h.surface, projectionRevision: [...h.surface.projectionRevision] }));
    await act(async () => { h.resolve(eyedropperSampled()); await pending; });
    expect(h.result.current.state.phase).toBe("sampled");
    expect(h.host.applyPrimary).toHaveBeenCalledExactlyOnceWith("#0044cc");
  });
  it.each(["frame", "owner", "source"] as const)("%s 변경 뒤 늦은 색은 적용하지 않는다", async kind => {
    const h = harness(); let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
    const next = kind === "frame" ? { ...h.surface, projectionRevision: ["frame", 1] }
      : kind === "owner" ? { ...h.surface, compatibilityReason: "gpu-document-owner" }
      : { ...h.surface, unavailableReason: "source-not-ready" };
    act(() => h.registry.publishSurface(h.owner, next));
    await act(async () => { h.resolve(eyedropperSampled()); await pending; });
    expect(h.result.current.state.phase).toBe("cancelled");
    expect(h.host.applyPrimary).not.toHaveBeenCalled();
    expect(h.host.setActive).not.toHaveBeenCalled();
  });
  it("해당 viewport가 해제되면 대기 요청을 취소한다", async () => {
    const h = harness(); let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
    act(() => h.registry.releaseSurface(h.owner));
    await act(async () => { h.resolve(eyedropperSampled()); await pending; });
    expect(h.result.current.state.phase).toBe("cancelled");
    expect(h.host.applyPrimary).not.toHaveBeenCalled();
  });
  it("이전 viewport 정리는 새 viewport의 요청을 취소하지 않는다", async () => {
    const h = harness(); const newOwner = {};
    act(() => h.registry.publishSurface(newOwner, h.surface));
    let pending = Promise.resolve();
    act(() => { pending = h.result.current.pick({ x: 20, y: 20 }); });
    act(() => h.registry.releaseSurface(h.owner));
    await act(async () => { h.resolve(eyedropperSampled()); await pending; });
    expect(h.result.current.state.phase).toBe("sampled");
    expect(h.host.applyPrimary).toHaveBeenCalledOnce();
  });
});
