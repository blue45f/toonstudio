import { assertStoryColorActive } from "./story-color-model";
import { storyColorTaskSchema, storyColorWorkerReplySchema, type StoryColorWorkerRequest, type StoryColorWorkerReply, type StoryColorWorkerTask } from "./story-color-worker-protocol";

export interface StoryColorWorkerPort {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: StoryColorWorkerRequest): void;
  terminate(): void;
}
export function createStoryColorWorkerClient(factory: () => StoryColorWorkerPort = () => {
  if (typeof Worker !== "function") throw new Error("이 브라우저는 채색 Worker를 지원하지 않아요. 원본을 보존하고 지원 브라우저에서 열어 주세요.");
  return new Worker(new URL("./story-color.worker.ts", import.meta.url), { type: "module" });
}) {
  return (task: StoryColorWorkerTask, signal?: AbortSignal): Promise<StoryColorWorkerReply> => {
    assertStoryColorActive(signal); storyColorTaskSchema.parse(task);
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID(); const worker = factory(); let settled = false;
      const finish = (value: StoryColorWorkerReply | Error) => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener("abort", abort); worker.onmessage = null; worker.onerror = null; worker.terminate(); if (value instanceof Error) reject(value); else resolve(value); };
      const abort = () => finish(new DOMException("채색 작업을 중단했어요.", "AbortError"));
      const timer = setTimeout(() => finish(new Error("채색 Worker가 2분 안에 응답하지 않아 종료했어요. 원본은 유지했어요.")), 120_000);
      worker.onmessage = event => {
        const parsed = storyColorWorkerReplySchema.safeParse(event.data);
        if (!parsed.success) { finish(new Error("채색 Worker 응답 형식이 올바르지 않아요.")); return; }
        if (parsed.data.id !== id) { finish(new Error("다른 채색 작업의 응답을 받았어요.")); return; }
        finish(parsed.data.type === "error" ? new Error(parsed.data.message) : parsed.data);
      };
      worker.onerror = event => { event.preventDefault(); finish(new Error(event.message || "채색 Worker가 중단됐어요.")); };
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) abort(); else { try { worker.postMessage({ id, task }); } catch (cause) { finish(cause instanceof Error ? cause : new Error("채색 작업을 전달하지 못했어요.")); } }
    });
  };
}
export const runStoryColorTask = createStoryColorWorkerClient();
