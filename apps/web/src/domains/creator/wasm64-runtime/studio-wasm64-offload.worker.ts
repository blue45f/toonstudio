/**
 * ToonStudio 2-레인(`"canvas-drawing"` / `"story-rag"`) 전용 Web Worker 메시지 루프 런타임.
 *
 * - `"canvas-drawing"` 레인: `StudioWasm64DrawingWorkerEngine` (`drawing_core` + `fast_kernels`) 구동
 * - `"story-rag"` 레인: `StudioWasm64HybridRagBridge` (`studio_llm_hybrid_store.wasm`) 구동
 * - 모든 픽셀·마스크·임베딩 `ArrayBuffer`는 `Transferable` 소유권 이전으로 주고받아
 *   메인 스레드의 구조화 복제(Structured Clone) 비용과 연산 점유 시간을 `0 ms`로 유지합니다.
 */

import {
  detachToTightArrayBuffer,
  StudioWasm64DrawingWorkerEngine,
  type WasmDirtyRect,
  type WasmPointerBits,
} from "./studio-wasm64-drawing-worker-engine";
import {
  StudioWasm64HybridRagBridge,
  type DualTargetWasmSources,
  type WasmHybridDocumentInput,
  type WasmHybridRagQueryInput,
  type WasmHybridRagQueryResult,
  type WasmStoryGraphEdgeInput,
} from "./studio-wasm64-kernel-bridge";
import {
  readSabRegionU8,
  settleSabMessageFence,
  writeSabRegionF32,
  writeSabRegionU8,
  type SabPixelFenceRef,
  type SabPixelRegion,
} from "./studio-wasm64-sab-pixel-slab";

export const STUDIO_WASM64_WORKER_PROTOCOL_VERSION = 1 as const;
export type StudioWasm64WorkerLane = "canvas-drawing" | "story-rag";

export type StudioWasm64WorkerRequestMessage =
  | {
      readonly type: "studio-wasm64/init-drawing";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly drawingCore: DualTargetWasmSources;
      readonly fastKernels: DualTargetWasmSources;
    }
  | {
      readonly type: "studio-wasm64/init-story-rag";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly ragSources: DualTargetWasmSources;
      readonly dimension: number;
    }
  | {
      readonly type: "studio-wasm64/cancel";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
    }
  | {
      readonly type: "studio-wasm64/drawing-gaussian-blur";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly rgbaBuffer: ArrayBuffer;
      readonly maskBuffer?: ArrayBuffer;
      readonly width: number;
      readonly height: number;
      readonly sigma: number;
    }
  | {
      readonly type: "studio-wasm64/drawing-composite-tile";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly dstRgbaBuffer: ArrayBuffer;
      readonly srcRgbaBuffer: ArrayBuffer;
      readonly tileWidth: number;
      readonly tileHeight: number;
      readonly dirtyX: number;
      readonly dirtyY: number;
      readonly dirtyWidth: number;
      readonly dirtyHeight: number;
      readonly blendMode: number;
      readonly opacityU8: number;
    }
  | {
      readonly type: "studio-wasm64/drawing-sdf-flood-fill";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly lineartBuffer: ArrayBuffer;
      readonly precomputedDistSqBuffer?: ArrayBuffer;
      readonly includeDistanceField?: boolean;
      readonly width: number;
      readonly height: number;
      readonly seedX: number;
      readonly seedY: number;
      readonly gapCloseRadiusPx: number;
    }
  | {
      readonly type: "studio-wasm64/drawing-tactile-bristle";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly dstTileRgbaBuffer: ArrayBuffer;
      readonly dstHeightBuffer?: ArrayBuffer;
      readonly tileWidth: number;
      readonly tileHeight: number;
      readonly centerX: number;
      readonly centerY: number;
      readonly radiusPx: number;
      readonly bristleCount: number;
      readonly pressure: number;
      readonly tiltX: number;
      readonly tiltY: number;
      readonly directionRad: number;
      readonly colorRgba: readonly [number, number, number, number];
      readonly paperKind?: number;
      readonly grainSeed: number;
    }
  | {
      readonly type: "studio-wasm64/rag-upsert-batch";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly items: ReadonlyArray<{
        readonly doc: WasmHybridDocumentInput;
        readonly embeddingBuffer: ArrayBuffer;
      }>;
      readonly edges?: readonly WasmStoryGraphEdgeInput[];
    }
  | {
      readonly type: "studio-wasm64/rag-query";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly query: Omit<WasmHybridRagQueryInput, "query_embedding">;
      readonly queryEmbeddingBuffer: ArrayBuffer;
    }
  | {
      readonly type: "studio-wasm64/drawing-gaussian-blur-sab";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly sab: SharedArrayBuffer;
      readonly fence?: SabPixelFenceRef;
      readonly rgbaRegion: SabPixelRegion;
      readonly maskRegion?: SabPixelRegion;
      readonly width: number;
      readonly height: number;
      readonly sigma: number;
    }
  | {
      readonly type: "studio-wasm64/drawing-composite-tile-sab";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly sab: SharedArrayBuffer;
      readonly fence?: SabPixelFenceRef;
      readonly dstRegion: SabPixelRegion;
      readonly srcRegion: SabPixelRegion;
      readonly tileWidth: number;
      readonly tileHeight: number;
      readonly dirtyX: number;
      readonly dirtyY: number;
      readonly dirtyWidth: number;
      readonly dirtyHeight: number;
      readonly blendMode: number;
      readonly opacityU8: number;
    }
  | {
      readonly type: "studio-wasm64/drawing-sdf-flood-fill-sab";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly sab: SharedArrayBuffer;
      readonly fence?: SabPixelFenceRef;
      readonly lineartRegion: SabPixelRegion;
      readonly outFillRegion: SabPixelRegion;
      readonly width: number;
      readonly height: number;
      readonly seedX: number;
      readonly seedY: number;
      readonly gapCloseRadiusPx: number;
    }
  | {
      readonly type: "studio-wasm64/drawing-tactile-bristle-sab";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly sab: SharedArrayBuffer;
      readonly fence?: SabPixelFenceRef;
      readonly dstTileRegion: SabPixelRegion;
      readonly outHeightRegion: SabPixelRegion;
      readonly tileWidth: number;
      readonly tileHeight: number;
      readonly centerX: number;
      readonly centerY: number;
      readonly radiusPx: number;
      readonly bristleCount: number;
      readonly pressure: number;
      readonly tiltX: number;
      readonly tiltY: number;
      readonly directionRad: number;
      readonly colorRgba: readonly [number, number, number, number];
      readonly paperKind?: number;
      readonly grainSeed: number;
    };

export type StudioWasm64WorkerResponsePayload =
  | {
      readonly kind: "initialized";
      readonly lane: StudioWasm64WorkerLane;
      readonly pointerBits: WasmPointerBits;
    }
  | {
      readonly kind: "gaussian-blur";
      readonly rgbaBuffer: ArrayBuffer;
      readonly width: number;
      readonly height: number;
      readonly processedPixels: number;
    }
  | {
      readonly kind: "composite-tile";
      readonly rgbaBuffer: ArrayBuffer;
      readonly tileWidth: number;
      readonly tileHeight: number;
      readonly processedPixels: number;
    }
  | {
      readonly kind: "sdf-flood-fill";
      readonly fillMaskBuffer: ArrayBuffer;
      readonly distanceSqBuffer?: ArrayBuffer;
      readonly width: number;
      readonly height: number;
      readonly filledPixels: number;
    }
  | {
      readonly kind: "tactile-bristle";
      readonly rgbaBuffer: ArrayBuffer;
      readonly heightMapBuffer: ArrayBuffer;
      readonly tileWidth: number;
      readonly tileHeight: number;
      readonly dirtyRect: WasmDirtyRect;
      readonly touchedPixels: number;
    }
  | {
      readonly kind: "rag-upsert-batch";
      readonly indexedCount: number;
      readonly edgeCount: number;
    }
  | {
      readonly kind: "rag-query";
      readonly result: WasmHybridRagQueryResult;
    }
  | {
      readonly kind: "sab-gaussian-blur";
      readonly width: number;
      readonly height: number;
      readonly processedPixels: number;
    }
  | {
      readonly kind: "sab-composite-tile";
      readonly tileWidth: number;
      readonly tileHeight: number;
      readonly processedPixels: number;
    }
  | {
      readonly kind: "sab-sdf-flood-fill";
      readonly width: number;
      readonly height: number;
      readonly filledPixels: number;
    }
  | {
      readonly kind: "sab-tactile-bristle";
      readonly tileWidth: number;
      readonly tileHeight: number;
      readonly dirtyRect: WasmDirtyRect;
      readonly touchedPixels: number;
    };

export type StudioWasm64WorkerResponseMessage =
  | {
      readonly type: "studio-wasm64/ready";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
    }
  | {
      readonly type: "studio-wasm64/ok";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly pointerBits: WasmPointerBits;
      readonly workerExecMs: number;
      readonly payload: StudioWasm64WorkerResponsePayload;
    }
  | {
      readonly type: "studio-wasm64/cancelled";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
    }
  | {
      readonly type: "studio-wasm64/error";
      readonly version: typeof STUDIO_WASM64_WORKER_PROTOCOL_VERSION;
      readonly requestId: number;
      readonly error: { readonly name: string; readonly message: string };
    };

export interface StudioWasm64WorkerHostScope {
  onmessage: ((event: { readonly data: StudioWasm64WorkerRequestMessage }) => void) | null;
  postMessage(message: StudioWasm64WorkerResponseMessage, transfer: Transferable[]): void;
}

function nowMs(): number {
  return globalThis.performance?.now() ?? Date.now();
}

export function attachStudioWasm64OffloadWorkerHost(
  scope: StudioWasm64WorkerHostScope,
): { readonly dispose: () => void } {
  let drawingEngine: StudioWasm64DrawingWorkerEngine | null = null;
  let ragBridge: StudioWasm64HybridRagBridge | null = null;
  const cancelledIds = new Set<number>();
  const queue: Array<StudioWasm64WorkerRequestMessage | undefined> = [];
  let queueHead = 0;
  let draining = false;

  const postOk = (
    requestId: number,
    pointerBits: WasmPointerBits,
    workerExecMs: number,
    payload: StudioWasm64WorkerResponsePayload,
    transfers: Transferable[],
  ) => {
    scope.postMessage(
      {
        type: "studio-wasm64/ok",
        version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
        requestId,
        pointerBits,
        workerExecMs,
        payload,
      },
      transfers,
    );
  };

  const handleSingle = async (msg: StudioWasm64WorkerRequestMessage): Promise<void> => {
    try {
      if (cancelledIds.delete(msg.requestId)) {
        scope.postMessage(
          {
            type: "studio-wasm64/cancelled",
            version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
            requestId: msg.requestId,
          },
          [],
        );
        return;
      }

      const startedAt = nowMs();
      try {
      switch (msg.type) {
        case "studio-wasm64/init-drawing": {
          drawingEngine?.dispose();
          drawingEngine = await StudioWasm64DrawingWorkerEngine.create({
            drawingCore: msg.drawingCore,
            fastKernels: msg.fastKernels,
          });
          postOk(
            msg.requestId,
            drawingEngine.pointerBits,
            nowMs() - startedAt,
            { kind: "initialized", lane: "canvas-drawing", pointerBits: drawingEngine.pointerBits },
            [],
          );
          return;
        }
        case "studio-wasm64/init-story-rag": {
          ragBridge?.dispose();
          ragBridge = await StudioWasm64HybridRagBridge.create(msg.ragSources, msg.dimension);
          postOk(
            msg.requestId,
            ragBridge.pointerBits,
            nowMs() - startedAt,
            { kind: "initialized", lane: "story-rag", pointerBits: ragBridge.pointerBits },
            [],
          );
          return;
        }
        case "studio-wasm64/drawing-gaussian-blur": {
          if (!drawingEngine) throw new Error("드로잉 WASM64 워커가 초기화되지 않았습니다.");
          const out = drawingEngine.gaussianBlurRgba({
            rgba: new Uint8Array(msg.rgbaBuffer),
            ...(msg.maskBuffer ? { mask: new Uint8Array(msg.maskBuffer) } : {}),
            width: msg.width,
            height: msg.height,
            sigma: msg.sigma,
          });
          const buf = detachToTightArrayBuffer(out.rgba);
          postOk(
            msg.requestId,
            drawingEngine.pointerBits,
            out.execMs,
            {
              kind: "gaussian-blur",
              rgbaBuffer: buf,
              width: out.width,
              height: out.height,
              processedPixels: out.processedPixels,
            },
            [buf],
          );
          return;
        }
        case "studio-wasm64/drawing-composite-tile": {
          if (!drawingEngine) throw new Error("드로잉 WASM64 워커가 초기화되지 않았습니다.");
          const out = drawingEngine.compositeTileDirtyRect({
            dstRgba: new Uint8Array(msg.dstRgbaBuffer),
            srcRgba: new Uint8Array(msg.srcRgbaBuffer),
            tileWidth: msg.tileWidth,
            tileHeight: msg.tileHeight,
            dirtyX: msg.dirtyX,
            dirtyY: msg.dirtyY,
            dirtyWidth: msg.dirtyWidth,
            dirtyHeight: msg.dirtyHeight,
            blendMode: msg.blendMode,
            opacityU8: msg.opacityU8,
          });
          const buf = detachToTightArrayBuffer(out.rgba);
          postOk(
            msg.requestId,
            drawingEngine.pointerBits,
            out.execMs,
            {
              kind: "composite-tile",
              rgbaBuffer: buf,
              tileWidth: out.tileWidth,
              tileHeight: out.tileHeight,
              processedPixels: out.processedPixels,
            },
            [buf],
          );
          return;
        }
        case "studio-wasm64/drawing-sdf-flood-fill": {
          if (!drawingEngine) throw new Error("드로잉 WASM64 워커가 초기화되지 않았습니다.");
          const out = drawingEngine.sdfGapCloseFloodFill({
            lineartMask: new Uint8Array(msg.lineartBuffer),
            ...(msg.precomputedDistSqBuffer
              ? { precomputedDistanceSq: new Float32Array(msg.precomputedDistSqBuffer) }
              : {}),
            ...(msg.includeDistanceField !== undefined
              ? { includeDistanceField: msg.includeDistanceField }
              : {}),
            width: msg.width,
            height: msg.height,
            seedX: msg.seedX,
            seedY: msg.seedY,
            gapCloseRadiusPx: msg.gapCloseRadiusPx,
          });
          const claimed = new Set<ArrayBuffer>();
          const fillBuf = detachToTightArrayBuffer(out.fillMask, claimed);
          const transfers: Transferable[] = [fillBuf];
          let distBuf: ArrayBuffer | undefined;
          if (out.distanceSq) {
            distBuf = detachToTightArrayBuffer(out.distanceSq, claimed);
            transfers.push(distBuf);
          }
          postOk(
            msg.requestId,
            drawingEngine.fastKernelsPointerBits,
            out.execMs,
            {
              kind: "sdf-flood-fill",
              fillMaskBuffer: fillBuf,
              ...(distBuf ? { distanceSqBuffer: distBuf } : {}),
              width: out.width,
              height: out.height,
              filledPixels: out.filledPixels,
            },
            transfers,
          );
          return;
        }
        case "studio-wasm64/drawing-tactile-bristle": {
          if (!drawingEngine) throw new Error("드로잉 WASM64 워커가 초기화되지 않았습니다.");
          const out = drawingEngine.stampTactileBristle({
            dstTileRgba: new Uint8Array(msg.dstTileRgbaBuffer),
            ...(msg.dstHeightBuffer
              ? { dstHeightMap: new Float32Array(msg.dstHeightBuffer) }
              : {}),
            tileWidth: msg.tileWidth,
            tileHeight: msg.tileHeight,
            centerX: msg.centerX,
            centerY: msg.centerY,
            radiusPx: msg.radiusPx,
            bristleCount: msg.bristleCount,
            pressure: msg.pressure,
            tiltX: msg.tiltX,
            tiltY: msg.tiltY,
            directionRad: msg.directionRad,
            colorRgba: msg.colorRgba,
            ...(msg.paperKind !== undefined ? { paperKind: msg.paperKind } : {}),
            grainSeed: msg.grainSeed,
          });
          const claimed = new Set<ArrayBuffer>();
          const rgbaBuf = detachToTightArrayBuffer(out.rgba, claimed);
          const heightBuf = detachToTightArrayBuffer(out.heightMap, claimed);
          postOk(
            msg.requestId,
            drawingEngine.pointerBits,
            out.execMs,
            {
              kind: "tactile-bristle",
              rgbaBuffer: rgbaBuf,
              heightMapBuffer: heightBuf,
              tileWidth: out.tileWidth,
              tileHeight: out.tileHeight,
              dirtyRect: out.dirtyRect,
              touchedPixels: out.touchedPixels,
            },
            [rgbaBuf, heightBuf],
          );
          return;
        }
        case "studio-wasm64/rag-upsert-batch": {
          if (!ragBridge) throw new Error("스토리 RAG WASM64 워커가 초기화되지 않았습니다.");
          let latestCount = 0;
          for (const item of msg.items) {
            latestCount = ragBridge.upsertDocument(
              item.doc,
              new Float32Array(item.embeddingBuffer),
            );
          }
          const edges = msg.edges ?? [];
          for (const edge of edges) {
            ragBridge.addGraphEdge(edge);
          }
          postOk(
            msg.requestId,
            ragBridge.pointerBits,
            nowMs() - startedAt,
            { kind: "rag-upsert-batch", indexedCount: latestCount, edgeCount: edges.length },
            [],
          );
          return;
        }
        case "studio-wasm64/rag-query": {
          if (!ragBridge) throw new Error("스토리 RAG WASM64 워커가 초기화되지 않았습니다.");
          const f32 = new Float32Array(msg.queryEmbeddingBuffer);
          const queryEmbedding = new Array<number>(f32.length);
          for (let i = 0; i < f32.length; i += 1) queryEmbedding[i] = f32[i]!;
          const result = ragBridge.queryHybridRag({
            ...msg.query,
            query_embedding: queryEmbedding,
          });
          postOk(
            msg.requestId,
            ragBridge.pointerBits,
            nowMs() - startedAt,
            { kind: "rag-query", result },
            [],
          );
          return;
        }
        case "studio-wasm64/drawing-gaussian-blur-sab": {
          if (!drawingEngine) throw new Error("드로잉 WASM64 워커가 초기화되지 않았습니다.");
          const out = drawingEngine.gaussianBlurRgba({
            rgba: readSabRegionU8(msg.sab, msg.rgbaRegion),
            ...(msg.maskRegion ? { mask: readSabRegionU8(msg.sab, msg.maskRegion) } : {}),
            width: msg.width,
            height: msg.height,
            sigma: msg.sigma,
          });
          writeSabRegionU8(msg.sab, msg.rgbaRegion, out.rgba);
          settleSabMessageFence(msg);
          postOk(msg.requestId, drawingEngine.pointerBits, out.execMs, {
            kind: "sab-gaussian-blur",
            width: out.width,
            height: out.height,
            processedPixels: out.processedPixels,
          }, []);
          return;
        }
        case "studio-wasm64/drawing-composite-tile-sab": {
          if (!drawingEngine) throw new Error("드로잉 WASM64 워커가 초기화되지 않았습니다.");
          const out = drawingEngine.compositeTileDirtyRect({
            dstRgba: readSabRegionU8(msg.sab, msg.dstRegion),
            srcRgba: readSabRegionU8(msg.sab, msg.srcRegion),
            tileWidth: msg.tileWidth,
            tileHeight: msg.tileHeight,
            dirtyX: msg.dirtyX,
            dirtyY: msg.dirtyY,
            dirtyWidth: msg.dirtyWidth,
            dirtyHeight: msg.dirtyHeight,
            blendMode: msg.blendMode,
            opacityU8: msg.opacityU8,
          });
          writeSabRegionU8(msg.sab, msg.dstRegion, out.rgba);
          settleSabMessageFence(msg);
          postOk(msg.requestId, drawingEngine.pointerBits, out.execMs, {
            kind: "sab-composite-tile",
            tileWidth: out.tileWidth,
            tileHeight: out.tileHeight,
            processedPixels: out.processedPixels,
          }, []);
          return;
        }
        case "studio-wasm64/drawing-sdf-flood-fill-sab": {
          if (!drawingEngine) throw new Error("드로잉 WASM64 워커가 초기화되지 않았습니다.");
          const out = drawingEngine.sdfGapCloseFloodFill({
            lineartMask: readSabRegionU8(msg.sab, msg.lineartRegion),
            width: msg.width,
            height: msg.height,
            seedX: msg.seedX,
            seedY: msg.seedY,
            gapCloseRadiusPx: msg.gapCloseRadiusPx,
          });
          writeSabRegionU8(msg.sab, msg.outFillRegion, out.fillMask);
          settleSabMessageFence(msg);
          postOk(msg.requestId, drawingEngine.fastKernelsPointerBits, out.execMs, {
            kind: "sab-sdf-flood-fill",
            width: out.width,
            height: out.height,
            filledPixels: out.filledPixels,
          }, []);
          return;
        }
        case "studio-wasm64/drawing-tactile-bristle-sab": {
          if (!drawingEngine) throw new Error("드로잉 WASM64 워커가 초기화되지 않았습니다.");
          const out = drawingEngine.stampTactileBristle({
            dstTileRgba: readSabRegionU8(msg.sab, msg.dstTileRegion),
            tileWidth: msg.tileWidth,
            tileHeight: msg.tileHeight,
            centerX: msg.centerX,
            centerY: msg.centerY,
            radiusPx: msg.radiusPx,
            bristleCount: msg.bristleCount,
            pressure: msg.pressure,
            tiltX: msg.tiltX,
            tiltY: msg.tiltY,
            directionRad: msg.directionRad,
            colorRgba: msg.colorRgba,
            ...(msg.paperKind !== undefined ? { paperKind: msg.paperKind } : {}),
            grainSeed: msg.grainSeed,
          });
          writeSabRegionU8(msg.sab, msg.dstTileRegion, out.rgba);
          writeSabRegionF32(msg.sab, msg.outHeightRegion, out.heightMap);
          settleSabMessageFence(msg);
          postOk(msg.requestId, drawingEngine.pointerBits, out.execMs, {
            kind: "sab-tactile-bristle",
            tileWidth: out.tileWidth,
            tileHeight: out.tileHeight,
            dirtyRect: out.dirtyRect,
            touchedPixels: out.touchedPixels,
          }, []);
          return;
        }
        case "studio-wasm64/cancel":
          return;
      }
      } catch (error) {
        scope.postMessage(
          {
            type: "studio-wasm64/error",
            version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
            requestId: msg.requestId,
            error: {
              name: error instanceof Error ? error.name : "Error",
              message: error instanceof Error ? error.message : "WASM64 워커 실행 오류",
            },
          },
          [],
        );
      }
    } finally {
      settleSabMessageFence(msg);
    }
  };

  const drainQueue = async (): Promise<void> => {
    if (draining) return;
    draining = true;
    try {
      while (queueHead < queue.length) {
        const next = queue[queueHead];
        queue[queueHead] = undefined;
        queueHead += 1;
        if (next) await handleSingle(next);
      }
      queue.length = 0;
      queueHead = 0;
    } finally {
      draining = false;
    }
  };

  scope.onmessage = (event) => {
    const msg = event.data;
    if (!msg || msg.version !== STUDIO_WASM64_WORKER_PROTOCOL_VERSION) return;
    if (msg.type === "studio-wasm64/cancel") {
      cancelledIds.add(msg.requestId);
      return;
    }
    queue.push(msg);
    void drainQueue();
  };

  scope.postMessage(
    {
      type: "studio-wasm64/ready",
      version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
    },
    [],
  );

  return {
    dispose: () => {
      scope.onmessage = null;
      queue.length = 0;
      queueHead = 0;
      drawingEngine?.dispose();
      ragBridge?.dispose();
      drawingEngine = null;
      ragBridge = null;
    },
  };
}

const isDedicatedBrowserWorker =
  typeof globalThis !== "undefined"
  && "WorkerGlobalScope" in globalThis
  && typeof (globalThis as unknown as { postMessage?: unknown }).postMessage === "function";

if (isDedicatedBrowserWorker) {
  attachStudioWasm64OffloadWorkerHost(globalThis as unknown as StudioWasm64WorkerHostScope);
}
