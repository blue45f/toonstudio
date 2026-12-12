import { inspectPanelSourceHeader } from "../../panel-detect/panel-source-image";
import { storyLongImageWorkerResponseSchema, validateStoryLongImageWorkerImages, validateStoryLongImageWorkerRequest, type StoryLongImageWorkerImage, type StoryLongImageWorkerRequest } from "./story-long-image-worker-protocol";

export interface StoryLongImageWorkerLike {
  postMessage(message: StoryLongImageWorkerRequest): void;
  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  addEventListener(type: "error" | "messageerror", listener: () => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: "error" | "messageerror", listener: () => void): void;
  terminate(): void;
}
export async function cropStoryLongImageInWorker(request: StoryLongImageWorkerRequest, signal: AbortSignal, workerFactory: () => StoryLongImageWorkerLike = () => new Worker(new URL("./story-long-image.worker.ts", import.meta.url), { type: "module", name: "story-long-image-crop" })): Promise<readonly StoryLongImageWorkerImage[]> {
  signal.throwIfAborted(); validateStoryLongImageWorkerRequest(request);
  return new Promise((resolve, reject) => {
    const worker = workerFactory();
    let settled = false;
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); worker.removeEventListener("message", message); worker.removeEventListener("error", failure); worker.removeEventListener("messageerror", failure); worker.terminate(); };
    const fail = (error: unknown) => { if (!settled) { settled = true; cleanup(); reject(error); } };
    const abort = () => fail(new DOMException("Aborted", "AbortError"));
    const failure = () => fail(new Error("Image crop Worker failed"));
    const message = (event: MessageEvent<unknown>) => {
      if (settled) return;
      try {
        const response = storyLongImageWorkerResponseSchema.parse(event.data);
        if (response.requestId !== request.requestId) throw new Error("Image crop Worker request mismatch");
        if (response.kind === "error") throw new Error(response.message);
        validateStoryLongImageWorkerImages(response.images, request);
        for (const image of response.images) {
          const header = inspectPanelSourceHeader(image.bytes, image.mime);
          if (header.width !== image.width || header.height !== image.height) throw new Error("Encoded crop dimensions mismatch");
        }
        settled = true; cleanup(); resolve(response.images);
      } catch (cause) { fail(cause); }
    };
    const timer = setTimeout(() => fail(new Error("Image crop Worker timed out")), 60_000);
    worker.addEventListener("message", message); worker.addEventListener("error", failure); worker.addEventListener("messageerror", failure);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    else { try { worker.postMessage(request); } catch (cause) { fail(cause); } }
  });
}
