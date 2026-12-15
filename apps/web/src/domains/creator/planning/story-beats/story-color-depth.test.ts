import { afterEach, describe, expect, it, vi } from "vitest";
import { estimateStudioDepth } from "../../onnx-depth/studio-depth-worker-client";
import { STUDIO_DEPTH_ANYTHING_COMPACT_MODEL_ID, STUDIO_DEPTH_ANYTHING_SHA256 } from "../../onnx-depth/studio-onnx-depth-anything";
import { processStoryColorAiDepth } from "./story-color-depth";
import type { runStoryColorTask } from "./story-color-worker-client";
import type { StoryColorWorkerTask } from "./story-color-worker-protocol";
import { colorTestArtifact, colorTestDeferred, colorTestInput, colorTestPrepared, colorTestResult, colorTestSnapshot } from "./story-color-test-fixtures";

vi.mock("../../onnx-depth/studio-depth-worker-client", () => ({ estimateStudioDepth: vi.fn() }));
afterEach(() => vi.resetAllMocks());
async function setup(output: "base" | "composite" | "base-shadow-highlight" = "base-shadow-highlight") {
  const input = await colorTestInput("ai"), snapshot = colorTestSnapshot({ ...input, settings: { ...input.settings, aiOutput: output } }), artifact = await colorTestArtifact(snapshot);
  const task: Extract<StoryColorWorkerTask, { type: "ai-result" }> = { type: "ai-result", snapshot, artifact, prepared: colorTestPrepared(snapshot), retainedBytes: 0 };
  const rgba = new Uint8ClampedArray(392 ** 2 * 4).fill(128);
  const worker = vi.fn<typeof runStoryColorTask>(async value => value.type === "ai-depth-input" ? { id: "pixels", type: "depth-input", size: 392, rgba } : { id: "completed", type: "result", result: colorTestResult(snapshot) });
  const estimate = { depth: Float32Array.from({ length: 392 ** 2 }, (_, i) => i / (392 ** 2)), size: 392 as const, ms: 123, timings: { downloadMs: 10, sessionMs: 20, inferenceMs: 93 }, threads: 2 };
  vi.mocked(estimateStudioDepth).mockResolvedValue(estimate);
  return { task, rgba, worker, estimate };
}
describe("저장된 AI 원본의 기기 후처리 연결", () => {
  it("실제 정합 픽셀을 392 constrained 전용 세션으로 넘기고 모델·artifact 영수증을 결과 요청에 붙인다", async () => {
    const h = await setup(), signal = new AbortController().signal;
    await processStoryColorAiDepth(h.task, signal, h.worker);
    expect(h.worker.mock.calls[0]?.[0]).toMatchObject({ type: "ai-depth-input", artifact: h.task.artifact });
    expect(estimateStudioDepth).toHaveBeenCalledExactlyOnceWith({ rgba: h.rgba, size: 392, constrained: true, signal, releaseAfter: true });
    expect(h.worker.mock.calls[1]?.[0]).toMatchObject({ type: "ai-result", depth: { data: h.estimate.depth, size: 392, receipt: { provider: "toonstudio-on-device", model: STUDIO_DEPTH_ANYTHING_COMPACT_MODEL_ID, modelSha256: STUDIO_DEPTH_ANYTHING_SHA256, artifactSha256: h.task.artifact.sha256, inputSize: 392, elapsedMs: 123 } } });
  });
  it.each(["base", "composite"] as const)("%s는 depth 모델·픽셀 준비를 실행하지 않는다", async output => {
    const h = await setup(output); await processStoryColorAiDepth(h.task, new AbortController().signal, h.worker);
    expect(estimateStudioDepth).not.toHaveBeenCalled(); expect(h.worker).toHaveBeenCalledTimes(1); expect(h.worker.mock.calls[0]?.[0]).toBe(h.task);
  });
  it("픽셀 준비 뒤 취소되면 모델을 실행하지 않고 추론 뒤 취소되면 레이어를 만들지 않는다", async () => {
    const h = await setup(), before = new AbortController();
    h.worker.mockImplementationOnce(async () => { before.abort(); return { id: "late", type: "depth-input", size: 392, rgba: h.rgba }; });
    await expect(processStoryColorAiDepth(h.task, before.signal, h.worker)).rejects.toMatchObject({ name: "AbortError" }); expect(estimateStudioDepth).not.toHaveBeenCalled();
    const after = new AbortController(), gate = colorTestDeferred<typeof h.estimate>(); vi.mocked(estimateStudioDepth).mockImplementationOnce(() => gate.promise);
    const pending = processStoryColorAiDepth(h.task, after.signal, h.worker); await vi.waitFor(() => expect(estimateStudioDepth).toHaveBeenCalledTimes(1));
    after.abort(); gate.resolve(h.estimate); await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(h.worker.mock.calls.filter(([task]) => task.type === "ai-result")).toHaveLength(0);
  });
});
