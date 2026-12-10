// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureStudioBg3dOutputPreview } from "./studio-bg3d-output-preview-capture";
import { createShotThumbnailFixture } from "./studio-bg3d-shot-thumbnail.test-fixture";
import { useStudioBg3dOutputPreview, type StudioBg3dOutputPreviewInput } from "./useStudioBg3dOutputPreview";
import type { StudioBg3dOutputPreviewResult } from "./studio-bg3d-output-preview";
import type { StudioBg3dOutputPreviewCapturePorts } from "./studio-bg3d-output-preview-capture";

vi.mock("./studio-bg3d-output-preview-capture", () => ({ captureStudioBg3dOutputPreview: vi.fn(),
  studioBg3dOutputPreviewAborted: () => Object.assign(new Error("취소"), { name: "AbortError" }),
}));
afterEach(() => { cleanup(); vi.mocked(captureStudioBg3dOutputPreview).mockReset(); });

function setup() {
  const f = createShotThumbnailFixture();
  const input: StudioBg3dOutputPreviewInput = {
    open: true, sessionKey: "first", busy: false, sceneReady: true, quadView: false, immersive: false, document: f.original.document, revision: 1,
    sceneRef: { current: f.original }, viewportRef: { current: f.ports.readViewport() }, captureRef: { current: f.ports.readCapture() },
    sessionRef: { current: { epoch: 1 } }, captureInFlightRef: { current: false }, lineArtPreview: true, captureBackground: null,
    deviceSignals: f.ports.deviceSignals, isSessionCurrent: () => true, isAvailable: () => true,
    readCanonical: f.ports.readCanonical, acquireGpuLease: f.ports.acquireGpuLease,
    acquireCharacterAuthority: f.ports.acquireCharacterAuthority, verifyCharacterAuthority: f.ports.verifyCharacterAuthority,
    setCapturing: vi.fn(), setLineArtPreview: vi.fn(), setCaptureBackground: vi.fn(),
  };
  let current = true;
  const result: StudioBg3dOutputPreviewResult = { width: 256, height: 144, passes: new Map(), isCurrent: () => current };
  let finish: () => void = () => { throw new Error("캡처 요청이 아직 없어요."); };
  vi.mocked(captureStudioBg3dOutputPreview).mockImplementation(async () => {
    await new Promise<void>(resolve => { finish = resolve; }); return result;
  });
  return { input, result, finish: () => finish(), invalidate: () => { current = false; } };
}

describe("출력 미리보기 묶음의 재사용과 async 소유권", () => {
  it("pending 표시와 실제 GPU 임대를 구별하고 취소 후 정리까지 임대 소유권을 유지한다", async () => {
    const f = setup();
    let ports: StudioBg3dOutputPreviewCapturePorts | null = null;
    let complete: (() => void) | null = null;
    vi.mocked(captureStudioBg3dOutputPreview).mockImplementation(async input => {
      ports = input.ports; await new Promise<void>(resolve => { complete = resolve; }); return f.result;
    });
    const hook = renderHook(useStudioBg3dOutputPreview, { initialProps: f.input });
    act(() => hook.result.current.request());
    expect(hook.result.current.snapshot.phase).toBe("pending"); expect(hook.result.current.isCaptureOwner?.()).toBe(false);
    await waitFor(() => expect(captureStudioBg3dOutputPreview).toHaveBeenCalledOnce());
    // 제어한 async 캡처가 실제 host의 acquireGpuLease 경계를 호출한다.
    const acquired = (ports as StudioBg3dOutputPreviewCapturePorts | null)?.acquireGpuLease();
    if (!acquired) throw new Error("미리보기 GPU 임대가 필요해요.");
    expect(hook.result.current.isCaptureOwner?.()).toBe(true);
    act(() => hook.result.current.clear());
    expect(hook.result.current.snapshot.phase).toBe("idle"); expect(hook.result.current.isCaptureOwner?.()).toBe(true);
    acquired.release(); expect(hook.result.current.isCaptureOwner?.()).toBe(false);
    await act(async () => { (complete as (() => void) | null)?.(); });
  });

  it("다른 세션에서는 늦은 임대가 남아 있어도 입력 잠금의 예외를 열지 않는다", async () => {
    const f = setup();
    const hook = renderHook(useStudioBg3dOutputPreview, { initialProps: f.input });
    act(() => hook.result.current.request());
    await waitFor(() => expect(captureStudioBg3dOutputPreview).toHaveBeenCalledOnce());
    const ports = vi.mocked(captureStudioBg3dOutputPreview).mock.calls[0]?.[0].ports;
    const lease = ports?.acquireGpuLease(); if (!lease) throw new Error("미리보기 GPU 임대가 필요해요.");
    expect(hook.result.current.isCaptureOwner?.()).toBe(true);
    hook.rerender({ ...f.input, sessionKey: "second", sessionRef: { current: { epoch: 2 } } });
    expect(hook.result.current.isCaptureOwner?.()).toBe(false);
    lease.release(); await act(async () => f.finish());
  });

  it("완성된 한 묶음을 다음 hover에서 재사용하고 문서·revision을 변경하지 않는다", async () => {
    const f = setup(), hook = renderHook(useStudioBg3dOutputPreview, { initialProps: f.input });
    act(() => hook.result.current.request());
    await waitFor(() => expect(captureStudioBg3dOutputPreview).toHaveBeenCalledOnce());
    await act(async () => f.finish());
    expect(hook.result.current.snapshot.phase).toBe("ready");
    act(() => { hook.result.current.request(); hook.result.current.request(); });
    expect(captureStudioBg3dOutputPreview).toHaveBeenCalledOnce();
    expect(f.input.sceneRef.current.document).toBe(f.input.document); expect(f.input.sceneRef.current.revision).toBe(1);
    act(() => hook.result.current.request(true));
    await waitFor(() => expect(captureStudioBg3dOutputPreview).toHaveBeenCalledTimes(2));
    await act(async () => f.finish());
  });

  it("취소된 GPU 요청이 정리될 때까지 새 요청을 시작하지 않는다", async () => {
    const f = setup(), hook = renderHook(useStudioBg3dOutputPreview, { initialProps: f.input });
    act(() => hook.result.current.request()); await waitFor(() => expect(captureStudioBg3dOutputPreview).toHaveBeenCalledOnce());
    act(() => { hook.result.current.cancel(); hook.result.current.request(); });
    expect(vi.mocked(captureStudioBg3dOutputPreview).mock.calls[0]?.[0].signal.aborted).toBe(true);
    expect(captureStudioBg3dOutputPreview).toHaveBeenCalledOnce();
    await act(async () => f.finish()); expect(hook.result.current.snapshot.result).toBeNull();
    act(() => hook.result.current.request()); await waitFor(() => expect(captureStudioBg3dOutputPreview).toHaveBeenCalledTimes(2));
    await act(async () => f.finish()); expect(hook.result.current.snapshot.phase).toBe("ready");
  });

  it("자기 캡처가 켠 일반 busy 상태를 외부 소유자로 오인하지 않는다", async () => {
    const f = setup(), hook = renderHook(useStudioBg3dOutputPreview, { initialProps: f.input });
    act(() => hook.result.current.request()); await waitFor(() => expect(captureStudioBg3dOutputPreview).toHaveBeenCalledOnce());
    hook.rerender({ ...f.input, busy: true });
    expect(hook.result.current.unavailable).toBeNull();
    expect(vi.mocked(captureStudioBg3dOutputPreview).mock.calls[0]?.[0].signal.aborted).toBe(false);
    await act(async () => f.finish()); expect(hook.result.current.snapshot.phase).toBe("ready");
  });

  it.each(["session", "revision", "close"] as const)("%s 전환 뒤 이전 요청은 새 미리보기를 게시하지 않는다", async change => {
    const f = setup(), hook = renderHook(useStudioBg3dOutputPreview, { initialProps: f.input });
    act(() => hook.result.current.request()); await waitFor(() => expect(captureStudioBg3dOutputPreview).toHaveBeenCalledOnce());
    hook.rerender({ ...f.input, ...(change === "session" ? { sessionKey: "second", sessionRef: { current: { epoch: 2 } } }
      : change === "revision" ? { revision: 2 } : { open: false }) });
    await act(async () => f.finish());
    expect(hook.result.current.snapshot.result).toBeNull(); expect(hook.result.current.snapshot.error).toBeNull();
  });

  it("카메라·환경의 guard가 stale이면 화면 결과를 제거하고 명시 갱신을 기다린다", async () => {
    const f = setup(), hook = renderHook(useStudioBg3dOutputPreview, { initialProps: f.input });
    act(() => hook.result.current.request()); await waitFor(() => expect(captureStudioBg3dOutputPreview).toHaveBeenCalledOnce());
    await act(async () => f.finish()); f.invalidate();
    await waitFor(() => expect(hook.result.current.snapshot.phase).toBe("stale"));
    expect(hook.result.current.snapshot.result).toBeNull(); expect(captureStudioBg3dOutputPreview).toHaveBeenCalledOnce();
  });

  it("외부 촬영·배치·사분할·XR·미지원 엔진에는 새 캡처를 제출하지 않는다", () => {
    const f = setup(), hook = renderHook(useStudioBg3dOutputPreview, { initialProps: { ...f.input, busy: true } });
    act(() => hook.result.current.request()); expect(hook.result.current.unavailable).toBe("busy");
    hook.rerender({ ...f.input, quadView: true }); act(() => hook.result.current.request()); expect(hook.result.current.unavailable).toBe("quad");
    hook.rerender({ ...f.input, immersive: true }); act(() => hook.result.current.request()); expect(hook.result.current.unavailable).toBe("immersive");
    const adapter = f.input.captureRef.current.adapter;
    if (!adapter) throw new Error("회귀 adapter가 없어요.");
    f.input.captureRef.current = { ...f.input.captureRef.current, adapter: { ...adapter, backend: "three-webgpu", graphicsApi: "webgpu" } };
    hook.rerender(f.input); act(() => hook.result.current.request()); expect(hook.result.current.unavailable).toBe("engine");
    expect(captureStudioBg3dOutputPreview).not.toHaveBeenCalled();
  });
});
