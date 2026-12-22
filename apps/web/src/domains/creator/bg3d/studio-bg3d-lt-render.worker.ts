/// <reference lib="webworker" />

import {
  getReadyScene3dWasmKernel,
  preloadScene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import { renderStudioBg3dLtLayers } from "./studio-bg3d-lt-render";
import {
  STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
  isStudioBg3dLtRenderWorkerRequest,
  isStudioBg3dLtRenderWorkerSharedRequest,
  studioBg3dLtRenderWorkerResponseTransfers,
  type StudioBg3dLtRenderWorkerResponse,
  type StudioBg3dLtRenderWorkerSharedResponse,
} from "./studio-bg3d-lt-render-worker-protocol";

const scope = self as unknown as DedicatedWorkerGlobalScope;
let consumed = false;
let busy = false;
let wasmWarmupPromise: Promise<unknown> | null = null;

function ensureWorkerWasmKernelWarmed(): Promise<unknown> {
  if (getReadyScene3dWasmKernel()) return Promise.resolve();
  if (!wasmWarmupPromise) {
    wasmWarmupPromise = preloadScene3dWasmKernel().catch(() => null);
  }
  return wasmWarmupPromise;
}

function requestIdFrom(value: unknown): number | null {
  try {
    if (typeof value !== "object" || value === null) return null;
    const requestId = Reflect.get(value, "requestId");
    return typeof requestId === "number" && Number.isSafeInteger(requestId) && requestId > 0
      ? requestId
      : null;
  } catch {
    return null;
  }
}

function post(response: StudioBg3dLtRenderWorkerResponse): void {
  scope.postMessage(response, studioBg3dLtRenderWorkerResponseTransfers(response));
}

function postShared(response: StudioBg3dLtRenderWorkerSharedResponse): void {
  scope.postMessage(response, []);
}

function isSharedKind(value: unknown): boolean {
  try {
    return typeof value === "object" && value !== null && Reflect.get(value, "kind") === "render-shared";
  } catch {
    return false;
  }
}

scope.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (consumed) return;
  const rawRequestId = requestIdFrom(event.data);
  if (busy) {
    consumed = true;
    if (rawRequestId !== null) {
      post({
        version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
        kind: "error",
        requestId: rawRequestId,
        code: "protocol",
      });
    }
    return;
  }

  if (isSharedKind(event.data)) {
    if (!isStudioBg3dLtRenderWorkerSharedRequest(event.data)) {
      consumed = true;
      if (rawRequestId !== null) {
        postShared({
          version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
          kind: "error",
          requestId: rawRequestId,
          code: "protocol",
        });
      }
      return;
    }
    const request = event.data;
    const keepAlive = request.keepAlive === true;
    if (!keepAlive) consumed = true;
    busy = true;

    void (async () => {
      try {
        if (!getReadyScene3dWasmKernel()) {
          await ensureWorkerWasmKernelWarmed();
        }
        if (keepAlive && consumed) return;
        const { shared } = request;
        const pixelCount = shared.width * shared.height;
        const result = renderStudioBg3dLtLayers({
          ...(shared.depthProjection ? { depthProjection: shared.depthProjection } : {}),
          width: shared.width,
          height: shared.height,
          rgba: new Uint8Array(shared.buffer, shared.rgba.byteOffset, shared.rgba.byteLength),
          ...(shared.flatColor
            ? { flatColorRgba: new Uint8Array(shared.buffer, shared.flatColor.byteOffset, shared.flatColor.byteLength) }
            : {}),
          ...(shared.shadow
            ? { shadowRgba: new Uint8Array(shared.buffer, shared.shadow.byteOffset, shared.shadow.byteLength) }
            : {}),
          ...(shared.linearDepth
            ? {
                linearDepth: new Float32Array(shared.buffer, shared.linearDepth.byteOffset, pixelCount),
                linearDepthNearMeters: shared.linearDepthNearMeters,
                linearDepthFarMeters: shared.linearDepthFarMeters,
              }
            : {}),
          ...(shared.normal
            ? { normalRgba: new Uint8Array(shared.buffer, shared.normal.byteOffset, shared.normal.byteLength) }
            : {}),
          ...(shared.depth
            ? { depth: new Float32Array(shared.buffer, shared.depth.byteOffset, pixelCount) }
            : {}),
        }, request.settings);
        if (result.layers.length > shared.outputSlots.length) {
          throw new RangeError("LT shared output slot count exceeded.");
        }
        const layers = result.layers.map((layer, slotIndex) => {
          const slot = shared.outputSlots[slotIndex]!;
          if (layer.data.byteLength !== slot.byteLength) {
            throw new RangeError("LT shared output slot byte length mismatch.");
          }
          new Uint8Array(shared.buffer, slot.byteOffset, slot.byteLength).set(layer.data);
          return {
            role: layer.role,
            width: layer.width,
            height: layer.height,
            slotIndex,
            byteOffset: slot.byteOffset,
            byteLength: slot.byteLength,
            ...(layer.blendMode !== undefined ? { blendMode: layer.blendMode } : {}),
            ...(layer.opacity !== undefined ? { opacity: layer.opacity } : {}),
            ...(layer.visible !== undefined ? { visible: layer.visible } : {}),
          };
        });
        postShared({
          version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
          kind: "result-shared",
          requestId: request.requestId,
          width: result.width,
          height: result.height,
          ...(result.sixPassLtVersion ? { sixPassLtVersion: result.sixPassLtVersion } : {}),
          layers,
        });
      } catch {
        consumed = true;
        postShared({
          version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
          kind: "error",
          requestId: request.requestId,
          code: "render-failed",
        });
      } finally {
        busy = false;
      }
    })();
    return;
  }

  if (!isStudioBg3dLtRenderWorkerRequest(event.data)) {
    consumed = true;
    if (rawRequestId !== null) {
      post({
        version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
        kind: "error",
        requestId: rawRequestId,
        code: "protocol",
      });
    }
    return;
  }

  const request = event.data;
  const keepAlive = request.keepAlive === true;
  if (!keepAlive) {
    consumed = true;
  }
  busy = true;

  void (async () => {
    try {
      if (!getReadyScene3dWasmKernel()) {
        await ensureWorkerWasmKernelWarmed();
      }
      if (keepAlive && consumed) return;
      const result = renderStudioBg3dLtLayers({
        ...(request.input.depthProjection ? { depthProjection: request.input.depthProjection } : {}),
        width: request.input.width,
        height: request.input.height,
        rgba: new Uint8Array(request.input.rgbaBuffer),
        ...(request.input.flatColorBuffer ? { flatColorRgba: new Uint8Array(request.input.flatColorBuffer) } : {}),
        ...(request.input.shadowBuffer ? { shadowRgba: new Uint8Array(request.input.shadowBuffer) } : {}),
        ...(request.input.linearDepthBuffer ? {
          linearDepth: new Float32Array(request.input.linearDepthBuffer),
          linearDepthNearMeters: request.input.linearDepthNearMeters,
          linearDepthFarMeters: request.input.linearDepthFarMeters,
        } : {}),
        ...(request.input.normalBuffer ? { normalRgba: new Uint8Array(request.input.normalBuffer) } : {}),
        ...(request.input.depthBuffer
          ? { depth: new Float32Array(request.input.depthBuffer) }
          : {}),
      }, request.settings);
      const response: StudioBg3dLtRenderWorkerResponse = {
        version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
        kind: "result",
        requestId: request.requestId,
        width: result.width,
        height: result.height,
        ...(result.sixPassLtVersion ? { sixPassLtVersion: result.sixPassLtVersion } : {}),
        layers: result.layers.map((layer) => ({
          role: layer.role,
          width: layer.width,
          height: layer.height,
          dataBuffer: layer.data.buffer as ArrayBuffer,
          ...(layer.blendMode !== undefined ? { blendMode: layer.blendMode } : {}),
          ...(layer.opacity !== undefined ? { opacity: layer.opacity } : {}),
          ...(layer.visible !== undefined ? { visible: layer.visible } : {}),
        })),
      };
      post(response);
    } catch {
      consumed = true;
      post({
        version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
        kind: "error",
        requestId: request.requestId,
        code: "render-failed",
      });
    } finally {
      busy = false;
    }
  })();
});

export {};
