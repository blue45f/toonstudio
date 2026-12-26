/// <reference lib="webworker" />

import {
  STUDIO_BG3D_SHOT_PNG_WORKER_MAX_OUTPUT_BYTES,
  STUDIO_BG3D_SHOT_PNG_WORKER_PROTOCOL_VERSION,
  isStudioBg3dShotPngWorkerRequest,
  type StudioBg3dShotPngWorkerRequest,
  type StudioBg3dShotPngWorkerResponse,
} from "./studio-bg3d-shot-png-worker-protocol";

const scope = self as DedicatedWorkerGlobalScope;
let consumed = false;

function post(response: StudioBg3dShotPngWorkerResponse): void {
  scope.postMessage(response);
}

function requestIdFrom(value: unknown): number {
  try {
    if (typeof value !== "object" || value === null) return 1;
    const requestId = Reflect.get(value, "requestId");
    return typeof requestId === "number" && Number.isSafeInteger(requestId) && requestId > 0
      ? requestId
      : 1;
  } catch {
    return 1;
  }
}

function supportsOffscreenCanvas2d(): boolean {
  try {
    if (typeof OffscreenCanvas !== "function" || typeof ImageData !== "function") return false;
    const canvas = new OffscreenCanvas(1, 1);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const supported = context !== null && typeof canvas.convertToBlob === "function";
    canvas.width = 1;
    canvas.height = 1;
    return supported;
  } catch {
    return false;
  }
}

async function encodePng(request: StudioBg3dShotPngWorkerRequest): Promise<Blob> {
  const compositeCanvas = new OffscreenCanvas(request.width, request.height);
  let layerCanvas: OffscreenCanvas | undefined;
  try {
    // 원본 한 장은 GPU 대기 없이 변환한다. 여러 장은 기존 합성 방식과 알파 반올림을 그대로 쓴다.
    const single = request.layers.length === 1;
    const composite = single ? compositeCanvas.getContext("2d", { willReadFrequently: true })
      : compositeCanvas.getContext("2d");
    if (!composite) throw new Error("2D context unavailable");
    const pixels = (data: ArrayBuffer) => new ImageData(new Uint8ClampedArray(data), request.width, request.height);
    if (single) {
      composite.putImageData(pixels(request.layers[0]!.dataBuffer), 0, 0);
    } else {
      layerCanvas = new OffscreenCanvas(request.width, request.height);
      const overlay = layerCanvas.getContext("2d");
      if (!overlay) throw new Error("2D context unavailable");
      for (const layer of request.layers) {
        overlay.clearRect(0, 0, request.width, request.height);
        overlay.putImageData(pixels(layer.dataBuffer), 0, 0);
        composite.drawImage(layerCanvas, 0, 0);
      }
    }
    const png = await compositeCanvas.convertToBlob({ type: "image/png" });
    if (
      png.type !== "image/png" || png.size < 24 ||
      png.size > STUDIO_BG3D_SHOT_PNG_WORKER_MAX_OUTPUT_BYTES
    ) throw new Error("invalid PNG result");
    return png;
  } finally {
    if (layerCanvas) {
      layerCanvas.width = 1;
      layerCanvas.height = 1;
    }
    compositeCanvas.width = 1;
    compositeCanvas.height = 1;
  }
}

if (!supportsOffscreenCanvas2d()) {
  post({
    version: STUDIO_BG3D_SHOT_PNG_WORKER_PROTOCOL_VERSION,
    kind: "unavailable",
    code: "offscreen-canvas",
  });
} else {
  scope.addEventListener("message", (event: MessageEvent<unknown>) => {
    if (consumed) return;
    consumed = true;
    const requestId = requestIdFrom(event.data);
    if (!isStudioBg3dShotPngWorkerRequest(event.data)) {
      post({
        version: STUDIO_BG3D_SHOT_PNG_WORKER_PROTOCOL_VERSION,
        kind: "error",
        requestId,
        code: "protocol",
      });
      return;
    }
    const request = event.data;
    void encodePng(request).then((png) => post({
      version: STUDIO_BG3D_SHOT_PNG_WORKER_PROTOCOL_VERSION,
      kind: "result",
      requestId: request.requestId,
      width: request.width,
      height: request.height,
      png,
    })).catch(() => post({
      version: STUDIO_BG3D_SHOT_PNG_WORKER_PROTOCOL_VERSION,
      kind: "error",
      requestId: request.requestId,
      code: "encode-failed",
    }));
  });

  post({
    version: STUDIO_BG3D_SHOT_PNG_WORKER_PROTOCOL_VERSION,
    kind: "ready",
  });
}

export {};
