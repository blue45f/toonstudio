import { describe, expect, it, vi } from "vitest";
import { cropStoryLongImageInWorker, type StoryLongImageWorkerLike } from "./story-long-image-worker-client";
import type { StoryLongImageWorkerRequest } from "./story-long-image-worker-protocol";
import { decodeStoryOriginalRaster } from "./story-source-archive";
import { storyProductionPng } from "./story-production-test-utils";

function setup() {
  const bytes = Uint8Array.from(decodeStoryOriginalRaster(storyProductionPng).bytes).buffer;
  let receive: ((event: MessageEvent<unknown>) => void) | undefined;
  const terminate = vi.fn(); const postMessage = vi.fn();
  const worker: StoryLongImageWorkerLike = {
    terminate, postMessage,
    addEventListener: vi.fn((type: string, listener: ((event: MessageEvent<unknown>) => void) | (() => void)) => { if (type === "message") receive = listener; }),
    removeEventListener: vi.fn(),
  };
  const request: StoryLongImageWorkerRequest = { version: 1, requestId: "crop", mode: "crop", file: new Blob([bytes], { type: "image/png" }), width: 1, height: 1, rects: [{ left: 0, top: 0, width: 1, height: 1 }] };
  const result = { kind: "result", version: 1, requestId: "crop", images: [{ rect: { width: 1, height: 1, top: 0, left: 0 }, width: 1, height: 1, mime: "image/png", bytes }] };
  return { worker, request, result, terminate, postMessage, send: (data: unknown) => receive?.({ data } as MessageEvent<unknown>) };
}
describe("실제 이미지 크롭 Worker 응답과 수명", () => {
  it("픽셀 치수·좌표·인코딩이 맞는 원본 PNG 바이트만 반환한다", async () => {
    const fake = setup(); const pending = cropStoryLongImageInWorker(fake.request, new AbortController().signal, () => fake.worker);
    fake.send(fake.result); const images = await pending;
    expect(new Uint8Array(images[0]?.bytes ?? new ArrayBuffer(0))).toEqual(decodeStoryOriginalRaster(storyProductionPng).bytes);
    expect(fake.postMessage).toHaveBeenCalledWith(fake.request); expect(fake.terminate).toHaveBeenCalledTimes(1);
  });
  it("취소 후 늦은 결과는 반환하지 않고 Worker를 정확히 한 번 종료한다", async () => {
    const fake = setup(); const controller = new AbortController(); const pending = cropStoryLongImageInWorker(fake.request, controller.signal, () => fake.worker);
    controller.abort(); fake.send(fake.result);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" }); expect(fake.terminate).toHaveBeenCalledTimes(1);
  });
  it("다른 요청 ID와 좌표·픽셀 불일치를 성공으로 받아들이지 않는다", async () => {
    for (const mutation of ["request", "coordinates", "dimensions"] as const) {
      const fake = setup(); const pending = cropStoryLongImageInWorker(fake.request, new AbortController().signal, () => fake.worker);
      const image = fake.result.images[0]; if (!image) throw new Error("fixture image");
      fake.send(mutation === "request" ? { ...fake.result, requestId: "other" } : { ...fake.result, images: [{ ...image, ...(mutation === "coordinates" ? { rect: { ...image.rect, top: 1 } } : { width: 2 }) }] });
      await expect(pending).rejects.toThrow(); expect(fake.terminate).toHaveBeenCalledTimes(1);
    }
  });
});
