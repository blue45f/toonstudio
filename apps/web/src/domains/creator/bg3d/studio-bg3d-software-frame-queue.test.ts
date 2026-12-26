import { WebGLRenderTarget } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deferBusyStageDisplay, limitStageSoftwareFrames } from "./studio-bg3d-software-frame-queue";

function fixture() {
  let target: WebGLRenderTarget | null = null;
  const renderer = { getRenderTarget: () => target };
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117, TIMEOUT_EXPIRED: 0x911b, WAIT_FAILED: 0x911d,
    fenceSync: vi.fn((): WebGLSync | null => ({})), flush: vi.fn(),
    clientWaitSync: vi.fn(() => 0x911c), deleteSync: vi.fn(), isContextLost: vi.fn(() => false),
  } as const;
  const invalidate = vi.fn();
  const release = limitStageSoftwareFrames(renderer, gl, invalidate);
  const deferred = () => deferBusyStageDisplay(renderer);
  return { renderer, gl, invalidate, release, deferred, setTarget: (next: WebGLRenderTarget | null) => { target = next; } };
}

describe("소프트웨어 렌더러의 편집 프레임", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }); });
  afterEach(() => { vi.useRealTimers(); });

  it("지우기와 네 시점은 함께 내보내고 대기 중인 편집은 마지막 상태로 한 번만 그린다", async () => {
    const f = fixture();
    f.gl.clientWaitSync.mockReturnValueOnce(f.gl.TIMEOUT_EXPIRED);
    for (let i = 0; i < 5; i++) expect(f.deferred()).toBe(false);
    await Promise.resolve();
    expect(f.gl.fenceSync).toHaveBeenCalledTimes(1);
    expect(f.gl.flush).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 24; i++) expect(f.deferred()).toBe(true);
    vi.advanceTimersByTime(16);
    expect(f.invalidate).not.toHaveBeenCalled();
    expect(f.gl.clientWaitSync).toHaveBeenCalledWith(f.gl.fenceSync.mock.results[0].value, 0, 0);
    vi.advanceTimersByTime(16);
    expect(f.invalidate).toHaveBeenCalledTimes(1);
    expect(f.gl.deleteSync).toHaveBeenCalledTimes(1);
    expect(f.deferred()).toBe(false);
    await Promise.resolve();
    vi.advanceTimersByTime(16);
    expect(f.invalidate).toHaveBeenCalledTimes(1);
    f.release();
  });

  it("별도 타깃의 원고와 깊이 촬영은 제출을 미루지 않고 다음 편집도 예약하지 않는다", async () => {
    const f = fixture();
    f.deferred();
    await Promise.resolve();
    const pixels = new WebGLRenderTarget();
    f.setTarget(pixels);
    expect(f.deferred()).toBe(false);
    expect(f.deferred()).toBe(false);
    vi.advanceTimersByTime(16);
    expect(f.invalidate).not.toHaveBeenCalled();
    f.release();
    pixels.dispose();
  });

  it("세션이 끝나면 대기 중인 신호와 늦은 제출을 정리한다", async () => {
    const f = fixture();
    f.deferred();
    await Promise.resolve();
    expect(f.deferred()).toBe(true);
    f.release();
    f.release();
    expect(f.gl.deleteSync).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    const release = limitStageSoftwareFrames(f.renderer, f.gl, f.invalidate);
    expect(f.deferred()).toBe(false);
    release();
    await Promise.resolve();
    expect(f.gl.fenceSync).toHaveBeenCalledTimes(1);
    expect(f.invalidate).not.toHaveBeenCalled();
  });

  it("응답이 끝없이 늦어져도 구도 사진 대기 기한 전에 마지막 편집을 다시 그린다", async () => {
    const f = fixture();
    f.gl.clientWaitSync.mockReturnValue(f.gl.TIMEOUT_EXPIRED);
    expect(f.deferred()).toBe(false);
    await Promise.resolve();
    vi.advanceTimersByTime(3_000);
    expect(f.deferred()).toBe(true);
    expect(f.invalidate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(f.invalidate).toHaveBeenCalledOnce();
    expect(f.gl.deleteSync).toHaveBeenCalledOnce();
    expect(f.deferred()).toBe(false);
    await Promise.resolve();
    // 시간이 오래 걸린 프레임 하나 때문에 이후의 모든 조작이 한꺼번에 쌓이면 안 된다.
    expect(f.gl.fenceSync).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 120; i++) expect(f.deferred()).toBe(true);
    vi.advanceTimersByTime(4_000);
    expect(f.invalidate).toHaveBeenCalledTimes(2);
    expect(f.gl.deleteSync).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    f.gl.clientWaitSync.mockReturnValue(0x911c);
    expect(f.deferred()).toBe(false);
    await Promise.resolve();
    expect(f.deferred()).toBe(true);
    vi.advanceTimersByTime(16);
    expect(f.invalidate).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
    f.release();
  });

  it.each(["fenceSync", "flush", "clientWaitSync", "deleteSync"] as const)(
    "%s 예외가 나도 마지막 편집을 버리거나 동기화 대기를 남기지 않는다", async method => {
      const f = fixture();
      f.gl[method].mockImplementationOnce(() => { throw new Error(method); });
      expect(f.deferred()).toBe(false);
      await Promise.resolve();
      const pending = method === "clientWaitSync" || method === "deleteSync";
      expect(f.deferred()).toBe(pending);
      vi.advanceTimersByTime(16);
      expect(f.invalidate).toHaveBeenCalledTimes(pending ? 1 : 0);
      expect(f.deferred()).toBe(false);
      await Promise.resolve();
      f.release();
      expect(f.gl.fenceSync).toHaveBeenCalledOnce();
      expect(f.gl.deleteSync).toHaveBeenCalledTimes(method === "fenceSync" ? 0 : 1);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each(["context", "wait", "fence"])("동기화를 지원하지 않아도 마지막 편집이 멈추지 않는다 (%s)", async fault => {
    const f = fixture();
    if (fault === "fence") f.gl.fenceSync.mockReturnValue(null);
    f.deferred();
    await Promise.resolve();
    if (fault === "context") f.gl.isContextLost.mockReturnValue(true);
    if (fault === "wait") f.gl.clientWaitSync.mockReturnValue(f.gl.WAIT_FAILED);
    expect(f.deferred()).toBe(fault !== "fence");
    vi.advanceTimersByTime(16);
    expect(f.invalidate).toHaveBeenCalledTimes(fault === "fence" ? 0 : 1);
    expect(f.deferred()).toBe(false);
    await Promise.resolve();
    expect(f.gl.fenceSync).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    f.release();
  });
});
