// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLipSyncEditor, type LipSyncEditorDeps } from "./use-lip-sync-editor";
import type { LipSyncAudio } from "./lip-sync-model";

const account = vi.hoisted(() => ({ id: "account-a", listeners: new Set<() => void>() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => account.id, listeners: account.listeners }));
const image = { dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", width: 1, height: 1 };
const wav: LipSyncAudio = { name: "actual-pcm.wav", blob: new Blob(["test file"]), sampleRate: 24000, channels: [new Float32Array(24000)], durationSec: 1 };
function deferred<T>() { let resolve: (value: T) => void = () => { throw new Error("fixture"); }; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
function harness() {
  const exportVideo = vi.fn<LipSyncEditorDeps["exportVideo"]>(async () => new Blob(["test encoder data"], { type: "video/webm" }));
  const deps: LipSyncEditorDeps = { readAudio: vi.fn(async () => wav), readImage: vi.fn(async () => image.dataUrl), decodeImage: vi.fn(async () => ({ width: 1, height: 1 })), exportVideo };
  const hook = renderHook((props: { projectId: string; readOnly: boolean }) => useLipSyncEditor({ ...props, initialImage: image, deps }), { initialProps: { projectId: "project-a", readOnly: false } });
  const ready = async () => {
    await act(() => hook.result.current.importFile("audio", new File(["audio"], "voice.wav", { type: "audio/wav" })));
    await act(() => hook.result.current.importFile("closed", new File(["png"], "closed.png", { type: "image/png" })));
    await act(() => hook.result.current.importFile("open", new File(["png"], "open.png", { type: "image/png" })));
  };
  return { ...hook, deps, exportVideo, ready };
}
afterEach(() => { cleanup(); account.id = "account-a"; });
describe("립싱크 원본·결과의 프로젝트와 계정 수명", () => {
  it("실제 입력을 분석해 내보내고 배치·입모양 수정은 이전 결과를 무효화한다", async () => {
    const h = harness(); await h.ready(); expect(h.result.current.plan?.track.frameCount).toBe(24);
    await act(() => h.result.current.exportVideo()); expect(h.result.current.currentOutput?.size).toBeGreaterThan(0);
    expect(h.exportVideo.mock.calls[0]?.[0].audio).toBe(wav); expect(h.exportVideo.mock.calls[0]?.[0].mouths.closed?.dataUrl).toBe(image.dataUrl);
    act(() => h.result.current.changePlacement({ ...h.result.current.placement, x: 42 })); expect(h.result.current.currentOutput).toBeNull();
    await act(() => h.result.current.exportVideo()); act(() => h.result.current.correctRange(0, 0.5, "A"));
    expect(h.result.current.currentOutput).toBeNull(); expect(h.result.current.plan?.corrections).toHaveLength(1);
  });
  it.each(["project", "account", "permission", "unmount"] as const)("%s 변경 뒤 도착한 완료를 표시하지 않는다", async (change) => {
    const h = harness(); await h.ready(); const pending = deferred<Blob>(); h.exportVideo.mockImplementation((request) => { request.onProgress?.(0.98); return pending.promise; });
    let done = Promise.resolve(); act(() => { done = h.result.current.exportVideo(); });
    const signal = h.exportVideo.mock.calls[0]?.[0].signal; expect(signal?.aborted).toBe(false); expect(h.result.current.progress).toBe(0.98);
    if (change === "project") h.rerender({ projectId: "project-b", readOnly: false });
    if (change === "permission") h.rerender({ projectId: "project-a", readOnly: true });
    if (change === "account") act(() => { account.id = "account-b"; for (const listener of account.listeners) listener(); });
    if (change === "unmount") h.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(new Blob(["late bytes"], { type: "video/webm" })); await done; });
    expect(h.result.current.currentOutput).toBeNull();
    if (change === "project" || change === "account") expect(h.result.current.audio).toBeNull();
  });
  it("Esc 취소 후 새 출력은 유지하고 이전 인코더의 늦은 결과를 버린다", async () => {
    const h = harness(); await h.ready(); const pending = deferred<Blob>(); h.exportVideo.mockReturnValueOnce(pending.promise);
    let old = Promise.resolve(); act(() => { old = h.result.current.exportVideo(); });
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(h.result.current.busy).toBeNull(); await act(() => h.result.current.exportVideo()); const current = h.result.current.currentOutput;
    await act(async () => { pending.resolve(new Blob(["stale"], { type: "video/webm" })); await old; }); expect(h.result.current.currentOutput).toBe(current);
  });
  it("입력 파일과 인코더 실패를 성공으로 표시하지 않고 재시도할 수 있다", async () => {
    const h = harness(); await h.ready(); h.exportVideo.mockRejectedValueOnce(new Error("Codec failed"));
    await act(() => h.result.current.exportVideo()); expect(h.result.current.currentOutput).toBeNull(); expect(h.result.current.error).toBe("Codec failed");
    await act(() => h.result.current.exportVideo()); expect(h.result.current.currentOutput).not.toBeNull();
    vi.mocked(h.deps.readAudio).mockRejectedValueOnce(new Error("Invalid audio"));
    await act(() => h.result.current.importFile("audio", new File(["bad"], "bad.wav", { type: "audio/wav" })));
    expect(h.result.current.currentOutput).toBeNull(); expect(h.result.current.audio).toBe(wav); expect(h.result.current.error).toBe("Invalid audio");
  });
});
