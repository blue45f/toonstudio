// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLipSyncEditor, type LipSyncEditorDeps } from "./use-lip-sync-editor";
import type { LipSyncAudio, LipSyncRaster } from "./lip-sync-model";

const account = vi.hoisted(() => ({ id: "account-a", revision: 1, listeners: new Set<() => void>() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => account.id, getAuthSessionRevision: () => account.revision, listeners: account.listeners }));
const image = { dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", width: 1, height: 1 };
const wav: LipSyncAudio = { name: "actual-pcm.wav", blob: new Blob(["test file"]), sampleRate: 24000, channels: [new Float32Array(24000)], durationSec: 1 };
function deferred<T>() { let resolve: (value: T) => void = () => { throw new Error("fixture"); }; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
interface HarnessProps { projectId: string; readOnly: boolean; initialImage?: LipSyncRaster }
function harness(initialImage: LipSyncRaster = image) {
  const exportVideo = vi.fn<LipSyncEditorDeps["exportVideo"]>(async () => new Blob(["test encoder data"], { type: "video/webm" }));
  const deps: LipSyncEditorDeps = { readAudio: vi.fn(async () => wav), readImage: vi.fn(async () => image.dataUrl), decodeImage: vi.fn(async () => ({ width: 1, height: 1 })), exportVideo };
  const initialProps: HarnessProps = { projectId: "project-a", readOnly: false };
  const hook = renderHook((props: HarnessProps) => useLipSyncEditor({ ...props, initialImage: props.initialImage ?? initialImage, deps }), { initialProps });
  const ready = async () => {
    await act(() => hook.result.current.importFile("audio", new File(["audio"], "voice.wav", { type: "audio/wav" })));
    await act(() => hook.result.current.importFile("closed", new File(["png"], "closed.png", { type: "image/png" })));
    await act(() => hook.result.current.importFile("open", new File(["png"], "open.png", { type: "image/png" })));
  };
  return { ...hook, deps, exportVideo, ready };
}
afterEach(() => { cleanup(); account.id = "account-a"; account.revision = 1; });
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
  it("실제 생성 기준컷과 같은 바이트를 직접 첨부한 파일의 출처를 구분한다", async () => {
    const known: LipSyncRaster = { ...image, provenance: { schemaVersion: 1, origin: "ai-generated", model: "fixture" } };
    const h = harness(known); await h.ready(); await act(() => h.result.current.exportVideo());
    expect(h.result.current.currentDisclosure?.base.provenance.origin).toBe("ai-generated");
    expect(h.result.current.currentDisclosure?.visibleLabel).toBe("AI GENERATED");
    await act(() => h.result.current.importFile("base", new File(["explicit raster fixture"], "uploaded.png", { type: "image/png" })));
    expect(h.result.current.base?.dataUrl).toBe(known.dataUrl); expect(h.result.current.base?.provenance).toBeUndefined();
    expect(h.result.current.currentDisclosure).toBeNull(); await act(() => h.result.current.exportVideo());
    expect(h.result.current.currentDisclosure?.base.provenance.origin).toBe("unknown");
    expect(h.result.current.currentDisclosure?.visibleLabel).toBeNull(); expect(known.provenance?.origin).toBe("ai-generated");
  });
  it.each(["cancel", "provenance"] as const)("결과 해시를 읽는 동안 %s 변경이 생기면 늦은 영상·기록을 표시하지 않는다", async change => {
    const h = harness(); await h.ready(); const pending = deferred<ArrayBuffer>();
    const output = new Blob(["test encoded bytes"], { type: "video/webm" }); const chunk = output.slice();
    const read = vi.spyOn(chunk, "arrayBuffer").mockReturnValue(pending.promise); vi.spyOn(output, "slice").mockReturnValue(chunk);
    h.exportVideo.mockResolvedValueOnce(output); let done = Promise.resolve();
    act(() => { done = h.result.current.exportVideo(); }); await waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(h.result.current.currentOutput).toBeNull(); expect(h.result.current.busy).toBe("exporting");
    if (change === "cancel") act(() => h.result.current.cancel());
    else h.rerender({ projectId: "project-a", readOnly: false, initialImage: { ...image, provenance: { schemaVersion: 1, origin: "ai-generated", model: "new-history" } } });
    await act(async () => { pending.resolve(new TextEncoder().encode("test encoded bytes").buffer); await done; });
    expect(h.result.current.currentOutput).toBeNull(); expect(h.result.current.currentDisclosure).toBeNull();
    expect(h.result.current.busy).toBeNull(); if (change === "provenance") expect(h.result.current.audio).toBeNull();
  });
  it.each(["export", "hash"] as const)("%s 대기 중 렌더 전 A→B→A 전환을 즉시 중지하고 이전 완료를 거부한다", async phase => {
    const h = harness(); await h.ready(); const rendered = deferred<Blob>(); const hashed = deferred<ArrayBuffer>();
    const output = new Blob(["previous session encoded bytes"], { type: "video/webm" }); const chunk = output.slice();
    const read = vi.spyOn(chunk, "arrayBuffer").mockReturnValue(hashed.promise); vi.spyOn(output, "slice").mockReturnValue(chunk);
    if (phase === "export") h.exportVideo.mockReturnValueOnce(rendered.promise); else h.exportVideo.mockResolvedValueOnce(output);
    let done = Promise.resolve(); act(() => { done = h.result.current.exportVideo(); });
    if (phase === "hash") await waitFor(() => expect(read).toHaveBeenCalledOnce());
    const signal = h.exportVideo.mock.calls[0]?.[0].signal; expect(signal?.aborted).toBe(false);
    act(() => {
      account.id = "account-b"; account.revision++; for (const listener of account.listeners) listener();
      // act가 렌더를 flush하기 전에 이미 원래 인코더/해시 signal을 중지해야 한다.
      expect(signal?.aborted).toBe(true);
      account.id = "account-a"; account.revision++; for (const listener of account.listeners) listener();
    });
    await act(async () => { rendered.resolve(output); hashed.resolve(new TextEncoder().encode("previous session encoded bytes").buffer); await done; });
    expect(h.result.current.currentOutput).toBeNull(); expect(h.result.current.currentDisclosure).toBeNull(); expect(h.result.current.audio).toBeNull();
    await h.ready(); await act(() => h.result.current.exportVideo()); expect(h.result.current.currentOutput).not.toBeNull();
  });
});
