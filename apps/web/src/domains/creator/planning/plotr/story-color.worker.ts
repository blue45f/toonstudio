import { storyColorWorkerRequestSchema, type StoryColorWorkerReply } from "./story-color-worker-protocol";
import { runStoryColorWorker } from "./story-color-worker-runtime";

interface ColorWorkerGlobal {
  addEventListener(type: "message", callback: (event: MessageEvent<unknown>) => void): void;
  postMessage(message: StoryColorWorkerReply): void;
}
function isColorWorkerGlobal(value: unknown): value is ColorWorkerGlobal {
  return typeof value === "object" && value !== null && !("document" in value) && "addEventListener" in value && typeof value.addEventListener === "function" && "postMessage" in value && typeof value.postMessage === "function";
}
if (!isColorWorkerGlobal(globalThis)) throw new Error("채색 처리기는 전용 Worker에서만 실행할 수 있어요.");
const scope = globalThis;
scope.addEventListener("message", event => {
  const parsed = storyColorWorkerRequestSchema.safeParse(event.data);
  if (!parsed.success) return;
  void runStoryColorWorker(parsed.data).then(result => scope.postMessage(result)).catch((cause: unknown) => {
    scope.postMessage({ id: parsed.data.id, type: "error", message: (cause instanceof Error ? cause.message : "채색 Worker를 완료하지 못했어요.").slice(0, 2000) });
  });
});
