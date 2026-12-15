import { assertStoryColorActive } from "./story-color-model";
import { storyColorAiOutput, storyColorNeedsDepth } from "./story-color-output";
import type { StoryColorWorkerTask, StoryColorWorkerReply } from "./story-color-worker-protocol";
import type { runStoryColorTask } from "./story-color-worker-client";
import { STORY_COLOR_ERROR_KEYS } from "./story-color-errors";

/** 저장이 확인된 공급자 기본색만 받는다. 이 후처리에는 API client나 생성 POST가 없다. */
export async function processStoryColorAiDepth(
  task: Extract<StoryColorWorkerTask, { type: "ai-result" }>, signal: AbortSignal, worker: typeof runStoryColorTask,
): Promise<StoryColorWorkerReply> {
  assertStoryColorActive(signal);
  if (!storyColorNeedsDepth(storyColorAiOutput(task.snapshot.settings))) return worker(task, signal);
  const input = await worker({ type: "ai-depth-input", snapshot: task.snapshot, artifact: task.artifact, prepared: task.prepared, retainedBytes: task.retainedBytes }, signal);
  assertStoryColorActive(signal);
  if (input.type !== "depth-input") throw new Error(STORY_COLOR_ERROR_KEYS.depthInput);
  // ORT와 모델은 이 명시 실행 이후 전용 WASM Worker에서만 불러온다.
  const [client, model] = await Promise.all([
    import("../../onnx-depth/studio-depth-worker-client"), import("../../onnx-depth/studio-onnx-depth-anything"),
  ]);
  assertStoryColorActive(signal);
  const estimate = await client.estimateStudioDepth({ rgba: input.rgba, size: 392, constrained: true, signal, releaseAfter: true }).catch((cause: unknown) => {
    if (cause instanceof Error && cause.name === "StudioDepthError") throw new Error(STORY_COLOR_ERROR_KEYS.depthFailed, { cause });
    throw cause;
  });
  assertStoryColorActive(signal);
  return worker({ ...task, depth: { data: Float32Array.from(estimate.depth), size: 392, receipt: {
    provider: "toonstudio-on-device", model: model.STUDIO_DEPTH_ANYTHING_COMPACT_MODEL_ID, modelSha256: model.STUDIO_DEPTH_ANYTHING_SHA256,
    artifactSha256: task.artifact.sha256, inputSize: 392, elapsedMs: estimate.ms,
  } } }, signal);
}
