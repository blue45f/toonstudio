// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureStudioBg3dShotThumbnails } from "./studio-bg3d-shot-thumbnail-capture";
import { createShotThumbnailFixture } from "./studio-bg3d-shot-thumbnail.test-fixture";
import { useStudioBg3dShotThumbnails, type StudioBg3dShotThumbnailsInput } from "./useStudioBg3dShotThumbnails";

vi.mock("./studio-bg3d-shot-thumbnail-capture", () => ({ captureStudioBg3dShotThumbnails: vi.fn() }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.mocked(captureStudioBg3dShotThumbnails).mockReset(); });
function setup() {
  const f = createShotThumbnailFixture(), urls = { create: vi.fn(() => "blob:shot"), revoke: vi.fn() };
  class MockUrl extends URL { static override createObjectURL = urls.create; static override revokeObjectURL = urls.revoke; }
  vi.stubGlobal("URL", MockUrl);
  const input: StudioBg3dShotThumbnailsInput = {
    open: true, sessionKey: "first", busy: false, quadView: false, immersive: false, document: f.original.document, revision: 1,
    sceneRef: { current: f.original }, viewportRef: { current: f.ports.readViewport() }, captureRef: { current: f.ports.readCapture() },
    sessionRef: { current: { epoch: 1 } }, captureInFlightRef: { current: false }, pendingCameraRef: { current: null },
    lineArtPreview: true, captureBackground: null, deviceSignals: f.ports.deviceSignals,
    isSessionCurrent: () => true, readCanonical: f.ports.readCanonical, replaceScene: f.ports.replaceScene,
    acquireGpuLease: f.ports.acquireGpuLease, acquireCharacterAuthority: f.ports.acquireCharacterAuthority, verifyCharacterAuthority: f.ports.verifyCharacterAuthority,
    setCapturing: vi.fn(), setLineArtPreview: vi.fn(), setCaptureBackground: vi.fn(),
  };
  let finish: () => void = () => { throw new Error("작업이 아직 시작되지 않았어요."); };
  vi.mocked(captureStudioBg3dShotThumbnails).mockImplementation(async request => {
    await new Promise<void>(resolve => { finish = resolve; });
    request.stage({ shotId: "portrait", width: 144, height: 256, blob: new Blob(["png"], { type: "image/png" }) });
    return { restoredRevision: 1, completed: 1 };
  });
  return { input, urls, finish: () => finish() };
}

describe("썸네일 hook의 게시 세대와 종료 정리", () => {
  it("원래 장면 복원이 끝난 뒤에만 URL을 게시하고 닫으면 해제한다", async () => {
    const f = setup(), hook = renderHook(useStudioBg3dShotThumbnails, { initialProps: f.input });
    act(() => hook.result.current.refresh(["portrait"])); expect(hook.result.current.status.running).toBe(true); expect(f.urls.create).not.toHaveBeenCalled();
    await act(async () => f.finish()); await waitFor(() => expect(hook.result.current.images).toHaveLength(1));
    expect(hook.result.current.images[0]?.stale).toBe(false);
    hook.rerender({ ...f.input, open: false }); expect(hook.result.current.images).toEqual([]); expect(f.urls.revoke).toHaveBeenCalledWith("blob:shot");
  });

  it.each(["cancel", "session", "revision"] as const)("인코딩 대기 중 %s 변화 뒤에는 늦은 결과를 게시하지 않는다", async kind => {
    const f = setup(), hook = renderHook(useStudioBg3dShotThumbnails, { initialProps: f.input });
    act(() => hook.result.current.refresh(["portrait"]));
    if (kind === "cancel") act(() => hook.result.current.cancel());
    else if (kind === "session") hook.rerender({ ...f.input, sessionKey: "second", sessionRef: { current: { epoch: 2 } } });
    else f.input.sceneRef.current = { ...f.input.sceneRef.current, revision: 2 };
    await act(async () => f.finish()); await waitFor(() => expect(hook.result.current.status.running).toBe(false));
    expect(hook.result.current.images).toEqual([]); expect(f.urls.create).not.toHaveBeenCalled();
    if (kind === "session") expect(hook.result.current.status.error).toBeNull();
  });
});
