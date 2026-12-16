/**
 * Dedicated Paint Worker: executes brush dab stamping, scanline fill, dirty-tile
 * OffscreenCanvas compositing, and 120Hz SAB ring draining off the main thread.
 */

import {
  createDirtyTileCompositor,
  type DirtyTileCompositorBackend,
  type DirtyTileRect,
} from "./dirty-tile-compositor";
import { PaintWorkerSession, scanlineFloodFillRgba, stampBrushDabRgba, type BrushStampParams, type FloodFillParams } from "./paint-worker-processor";
import { createTimeSlicedPump } from "./worker-scheduler";

export type PaintWorkerRequest =
  | { readonly id: number; readonly epoch: number; readonly type: "init-surface"; readonly width: number; readonly height: number; readonly canvas?: OffscreenCanvas; readonly sabBuffer?: SharedArrayBuffer }
  | { readonly id: number; readonly epoch: number; readonly type: "stamp"; readonly params: BrushStampParams }
  | { readonly id: number; readonly epoch: number; readonly type: "flood-fill"; readonly params: FloodFillParams }
  | { readonly id: number; readonly epoch: number; readonly type: "composite"; readonly layerRgba: Uint8Array; readonly dirtyTiles: readonly DirtyTileRect[]; readonly opacityU8: number }
  | { readonly id: number; readonly epoch: number; readonly type: "drain-sab" }
  | { readonly id: number; readonly epoch: number; readonly type: "flush-epoch"; readonly nextEpoch: number };

const session = new PaintWorkerSession();
let compositor: DirtyTileCompositorBackend | null = null;
let workerEpoch = 1;

const scope = globalThis as unknown as {
  addEventListener(type: "message", handler: (event: MessageEvent<PaintWorkerRequest>) => void): void;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

const pump = createTimeSlicedPump({
  budgetMs: 4,
  getEpoch: () => workerEpoch,
  onItem: () => {
    const res = session.drainSabCommands(64);
    return res.processed > 0;
  },
});

async function handlePaintMessage(msg: PaintWorkerRequest): Promise<void> {
  if (msg.type === "flush-epoch") {
    workerEpoch = Math.max(workerEpoch, msg.nextEpoch >>> 0);
    scope.postMessage({ id: msg.id, epoch: workerEpoch, ok: true });
    return;
  }
  if (msg.epoch < workerEpoch) {
    scope.postMessage({ id: msg.id, epoch: workerEpoch, ok: false, stale: true, error: "stale-epoch" });
    return;
  }
  try {
    if (msg.type === "init-surface") {
      compositor ??= await createDirtyTileCompositor({ preference: "auto" });
      if (msg.canvas) {
        session.bindOffscreenCanvas(msg.canvas, compositor);
      } else {
        session.width = Math.max(1, msg.width | 0);
        session.height = Math.max(1, msg.height | 0);
        session.surfaceRgba = new Uint8Array(session.width * session.height * 4);
      }
      if (msg.sabBuffer) session.attachSabRing(msg.sabBuffer);
      scope.postMessage({ id: msg.id, epoch: workerEpoch, ok: true, backend: compositor.kind });
      return;
    }
    if (msg.type === "stamp") {
      const dirty = stampBrushDabRgba(session.surfaceRgba, session.width, session.height, msg.params);
      session.flushOffscreenPresentation();
      scope.postMessage({ id: msg.id, epoch: workerEpoch, ok: true, dirty });
      return;
    }
    if (msg.type === "flood-fill") {
      const result = scanlineFloodFillRgba(session.surfaceRgba, session.width, session.height, msg.params);
      session.flushOffscreenPresentation();
      scope.postMessage({ id: msg.id, epoch: workerEpoch, ok: true, ...result });
      return;
    }
    if (msg.type === "composite") {
      const touched = await session.compositeLayer(msg.layerRgba, msg.dirtyTiles, msg.opacityU8);
      scope.postMessage({ id: msg.id, epoch: workerEpoch, ok: true, touched });
      return;
    }
    if (msg.type === "drain-sab") {
      pump.schedule(msg.epoch);
      scope.postMessage({ id: msg.id, epoch: workerEpoch, ok: true });
    }
  } catch (err) {
    scope.postMessage({
      id: msg.id,
      epoch: workerEpoch,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

if (typeof scope.addEventListener === "function") {
  scope.addEventListener("message", (event) => {
    void handlePaintMessage(event.data);
  });
}
