/// <reference lib="webworker" />
/** 긋는 동안 픽셀 획을 계산하는 Worker. 계산은 `retouch-live-engine` 이 하고, 여기서는 그림을 펼치고 답을 보낸다. */
import { createRetouchLiveEngine } from "./retouch-live-engine";

import type { RetouchLiveWorkerRequest, RetouchLiveWorkerResponse } from "./retouch-live-protocol";

const engine = createRetouchLiveEngine();

function readPixels(bitmap: ImageBitmap): Uint8ClampedArray {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("그림의 픽셀을 읽지 못했어요.");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

function answer(response: RetouchLiveWorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(response, { transfer });
}

self.addEventListener("message", ({ data: request }: MessageEvent<RetouchLiveWorkerRequest>) => {
  try {
    const frame = engine(request.type === "open" ? { ...request, pixels: readPixels(request.pixels) } : request);
    if (frame) answer(frame, frame.data ? [frame.data.buffer] : []);
  } catch (error) {
    answer({ type: "failure", message: error instanceof Error ? error.message : "픽셀 획을 계산하지 못했어요." });
  }
});
