import { afterEach, describe, expect, it, vi } from "vitest";
import { createStoryColorWorkerClient, type StoryColorWorkerPort } from "./story-color-worker-client";
import type { StoryColorWorkerRequest } from "./story-color-worker-protocol";
import { colorTestInput, colorTestResult, colorTestSnapshot } from "./story-color-test-fixtures";

function port() {
  const posted: StoryColorWorkerRequest[] = [];
  const worker: StoryColorWorkerPort = { onmessage: null, onerror: null, postMessage: request => { posted.push(request); }, terminate: vi.fn() };
  const reply = (data: unknown) => worker.onmessage?.(new MessageEvent("message", { data }));
  return { worker, posted, reply, run: createStoryColorWorkerClient(() => worker) };
}
afterEach(() => vi.useRealTimers());
describe("채색 Worker의 취소·응답 정합성", () => {
  it("다른 작업 ID의 실제 형태 응답도 채택하지 않고 Worker를 종료한다", async () => {
    const h = port(), snapshot = colorTestSnapshot(await colorTestInput()); const task = h.run({ type: "local", snapshot, retainedBytes: 0 });
    h.reply({ id: crypto.randomUUID(), type: "result", result: colorTestResult(snapshot) });
    await expect(task).rejects.toThrow(/다른 채색/u); expect(h.worker.terminate).toHaveBeenCalledTimes(1);
  });
  it("실제 결과가 없는 응답을 완료로 채택하지 않는다", async () => {
    const h = port(), snapshot = colorTestSnapshot(await colorTestInput()); const task = h.run({ type: "local", snapshot, retainedBytes: 0 });
    h.reply({ id: h.posted[0]?.id, type: "result", result: { mode: "local", width: 160, height: 80 } });
    await expect(task).rejects.toThrow(/응답 형식/u); expect(h.worker.terminate).toHaveBeenCalledTimes(1);
  });
  it("취소 뒤 늦은 완성 응답은 파일 다운로드로 이어지지 않는다", async () => {
    const h = port(), snapshot = colorTestSnapshot(await colorTestInput()), controller = new AbortController();
    const task = h.run({ type: "local", snapshot, retainedBytes: 0 }, controller.signal); const queued = h.worker.onmessage;
    const rejected = expect(task).rejects.toMatchObject({ name: "AbortError" }); controller.abort(); await rejected;
    queued?.(new MessageEvent("message", { data: { id: h.posted[0]?.id, type: "result", result: colorTestResult(snapshot) } }));
    expect(h.worker.terminate).toHaveBeenCalledTimes(1); expect(h.worker.onmessage).toBeNull();
  });
  it("2분 무응답을 실제 terminate하며 원본 Blob은 그대로 남는다", async () => {
    const h = port(), snapshot = colorTestSnapshot(await colorTestInput()); const blob = snapshot.source.blob; vi.useFakeTimers();
    const task = h.run({ type: "local", snapshot, retainedBytes: 0 }); const rejected = expect(task).rejects.toThrow(/2분/u);
    await vi.advanceTimersByTimeAsync(120_000); await rejected; expect(h.worker.terminate).toHaveBeenCalledTimes(1); expect(snapshot.source.blob).toBe(blob);
  });
  it("일치하는 완료만 한 번 반환하고 Worker 자원을 반환한다", async () => {
    const h = port(), snapshot = colorTestSnapshot(await colorTestInput()); const result = colorTestResult(snapshot); const task = h.run({ type: "local", snapshot, retainedBytes: 0 });
    h.reply({ id: h.posted[0]?.id, type: "result", result }); expect(await task).toMatchObject({ type: "result", result }); expect(h.worker.terminate).toHaveBeenCalledTimes(1);
  });
});
