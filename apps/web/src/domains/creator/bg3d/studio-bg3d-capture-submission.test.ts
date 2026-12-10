import { afterEach, describe, expect, it, vi } from "vitest";
import { captureStudioBg3dRaster, STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1 } from "./studio-bg3d-capture-adapter";
import { assertStudioBg3dCaptureEnvironmentCurrent } from "./studio-bg3d-capture-environment-receipt";
import { captureStudioBg3dRasterSettled, observeStudioBg3dCaptureSettlement, observeStudioBg3dCaptureSubmission } from "./studio-bg3d-capture-submission";
import { deferredCapture, installCaptureSubmissionEnvironment } from "./studio-bg3d-capture-submission.test-fixture";
import type { StudioBg3dCaptureAdapter, StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";

afterEach(() => vi.useRealTimers());

function fixture(environment = true) {
  const raster: StudioBg3dCapturedRaster = { width: 2, height: 2, rgba: new Uint8Array(16).fill(42) };
  const capture = vi.fn<StudioBg3dCaptureAdapter["capture"]>().mockResolvedValue(raster);
  const adapter: StudioBg3dCaptureAdapter = {
    backend: "three-webgl", engineId: "three", engineVersion: "184", implementationRevision: "capture-submission-test",
    graphicsApi: "webgl2", profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1,
    getSourceSize: () => ({ width: 2, height: 2 }), capture,
  };
  const authority = environment ? installCaptureSubmissionEnvironment(adapter) : null;
  const request = { width: 2, height: 2, includeDepth: false, background: { color: "#ffffff", alpha: 1 } };
  return { raster, adapter, capture, request, authority };
}

describe("캡처 제출 정착과 host 자원 수명", () => {
  it.each(["abort", "timeout"] as const)("%s 통지 뒤 늦은 GPU 성공 전까지 host 정리를 보류한다", async mode => {
    vi.useFakeTimers();
    const f = fixture(), submitted = deferredCapture<StudioBg3dCapturedRaster>(), controller = new AbortController();
    const release = vi.fn(), completed = vi.fn();
    f.capture.mockReturnValue(submitted.promise);
    const job = captureStudioBg3dRasterSettled(f.adapter, f.request, { signal: controller.signal, timeoutMs: 250 }).finally(release);
    const rejected = expect(job).rejects.toMatchObject({ name: mode === "abort" ? "AbortError" : "TimeoutError" });
    void job.then(completed, completed);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.capture).toHaveBeenCalledOnce();
    if (mode === "abort") controller.abort();
    await vi.advanceTimersByTimeAsync(mode === "timeout" ? 251 : 0);
    expect(completed).not.toHaveBeenCalled(); expect(release).not.toHaveBeenCalled();
    submitted.resolve(f.raster);
    await rejected;
    expect(release).toHaveBeenCalledOnce(); expect(f.capture).toHaveBeenCalledOnce();
    f.authority?.dispose();
  });

  it.each(["abort", "timeout"] as const)("%s 뒤 GPU가 실패해도 최초 중단 사유를 유지하고 정착 후 정리한다", async mode => {
    vi.useFakeTimers();
    const f = fixture(), submitted = deferredCapture<StudioBg3dCapturedRaster>(), controller = new AbortController(), release = vi.fn();
    f.capture.mockReturnValue(submitted.promise);
    const job = captureStudioBg3dRasterSettled(f.adapter, f.request, { signal: controller.signal, timeoutMs: 250 }).finally(release);
    const rejected = expect(job).rejects.toMatchObject({ name: mode === "abort" ? "AbortError" : "TimeoutError" });
    await vi.advanceTimersByTimeAsync(0);
    if (mode === "abort") controller.abort();
    await vi.advanceTimersByTimeAsync(mode === "timeout" ? 251 : 0);
    expect(release).not.toHaveBeenCalled();
    submitted.reject(new Error("late GPU failure"));
    await rejected;
    expect(release).toHaveBeenCalledOnce(); f.authority?.dispose();
  });

  it("환경 영수증과 방어 복사한 raster를 그대로 반환한다", async () => {
    const f = fixture();
    const captured = await captureStudioBg3dRasterSettled(f.adapter, f.request, {
      expectedEnvironmentFingerprint: f.authority?.fingerprint,
    });
    expect(captured.rgba).not.toBe(f.raster.rgba); expect(captured.rgba).toEqual(new Uint8ClampedArray(f.raster.rgba));
    expect(() => assertStudioBg3dCaptureEnvironmentCurrent(captured, f.authority?.fingerprint)).not.toThrow();
    f.authority?.dispose();
  });

  it("환경 권위가 없는 원본 adapter는 GPU 제출 전에 거부한다", async () => {
    const f = fixture(false);
    await expect(captureStudioBg3dRasterSettled(f.adapter, f.request)).rejects.toMatchObject({ code: "missing" });
    expect(f.capture).not.toHaveBeenCalled();
  });

  it("정본 fingerprint가 다르면 제출하지 않는다", async () => {
    const f = fixture();
    await expect(captureStudioBg3dRasterSettled(f.adapter, f.request, { expectedEnvironmentFingerprint: "other" })).rejects.toThrow();
    expect(f.capture).not.toHaveBeenCalled(); f.authority?.dispose();
  });

  it("GPU 작업 중 환경 세대가 바뀌면 정착 뒤에도 결과를 인계하지 않는다", async () => {
    const f = fixture(), submitted = deferredCapture<StudioBg3dCapturedRaster>();
    f.capture.mockReturnValue(submitted.promise);
    const job = captureStudioBg3dRasterSettled(f.adapter, f.request), rejected = expect(job).rejects.toThrow();
    await vi.waitFor(() => expect(f.capture).toHaveBeenCalledOnce());
    const replacement = f.authority?.publish();
    submitted.resolve(f.raster); await rejected;
    replacement?.dispose(); f.authority?.dispose();
  });

  it("이미 취소된 요청은 제출하지 않고 host 정리를 지연하지 않는다", async () => {
    const f = fixture(), controller = new AbortController(), release = vi.fn(); controller.abort();
    await expect(captureStudioBg3dRasterSettled(f.adapter, f.request, { signal: controller.signal }).finally(release))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(f.capture).not.toHaveBeenCalled(); expect(release).toHaveBeenCalledOnce(); f.authority?.dispose();
  });

  it.each([false, true])("GPU 실패(sync=%s)는 정리 후 원래 오류를 유지한다", async synchronous => {
    const f = fixture(), error = new Error("GPU failure"), release = vi.fn();
    if (synchronous) f.capture.mockImplementation(() => { throw error; });
    else f.capture.mockRejectedValue(error);
    await expect(captureStudioBg3dRasterSettled(f.adapter, f.request).finally(release)).rejects.toBe(error);
    expect(release).toHaveBeenCalledOnce(); f.authority?.dispose();
  });

  it("원래 raw API의 빠른 취소와 제출 관측 대기는 서로 독립적이다", async () => {
    const f = fixture(), submitted = deferredCapture<StudioBg3dCapturedRaster>(), controller = new AbortController();
    f.capture.mockReturnValue(submitted.promise);
    const observed = observeStudioBg3dCaptureSettlement(f.adapter);
    const raw = captureStudioBg3dRaster(observed.adapter, f.request, { signal: controller.signal });
    const rejected = expect(raw).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(f.capture).toHaveBeenCalledOnce());
    controller.abort(); await rejected;
    const settled = vi.fn(), wait = observed.wait().then(settled);
    await Promise.resolve(); expect(settled).not.toHaveBeenCalled();
    submitted.resolve(f.raster); await wait;
    expect(settled).toHaveBeenCalledOnce(); f.authority?.dispose();
  });

  it("나중 제출이 먼저 끝나도 진행 중인 이전 제출을 모두 기다린다", async () => {
    const f = fixture(false), first = deferredCapture<StudioBg3dCapturedRaster>(), second = deferredCapture<StudioBg3dCapturedRaster>();
    f.capture.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const observed = observeStudioBg3dCaptureSubmission(f.capture), settled = vi.fn();
    const firstResult = observed.capture(f.request), secondResult = observed.capture(f.request);
    const waiting = observed.wait().then(settled);
    second.resolve(f.raster); await secondResult; await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    first.resolve(f.raster); await firstResult; await waiting;
    expect(settled).toHaveBeenCalledOnce();
  });
});
