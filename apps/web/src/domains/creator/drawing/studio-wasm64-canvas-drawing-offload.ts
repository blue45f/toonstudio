/**
 * 캔버스 드로잉 패널·필터·브러시·채우기 도구가 메인 스레드 연산 점유 시간 `0 ms`로
 * `"canvas-drawing"` 전용 WASM64 Web Worker 레인을 호출할 수 있도록 연결하는 고수준 어댑터.
 */

import {
  DRAWING_TILE_BLEND_MODE,
  type StudioWasm64DrawingEngineSources,
  type WasmCompositeTileDirtyRectOutput,
  type WasmGaussianBlurOutput,
  type WasmSdfGapCloseFloodFillOutput,
  type WasmTactileBristleStampOutput,
} from "../wasm64/core-runtime/studio-wasm64-drawing-worker-engine";
import { STUDIO_WASM64_WORKER_PROTOCOL_VERSION } from "../wasm64/core-runtime/studio-wasm64-offload.worker";
import {
  getSharedStudioWasm64SabPixelSlab,
  isSabPixelSlabSupported,
  type SabPixelFenceRef,
  type SabPixelSlabLease,
  type StudioWasm64SabPixelSlab,
} from "../wasm64/core-runtime/studio-wasm64-sab-pixel-slab";
import {
  getSharedStudioWasm64WorkerCoordinator,
  type StudioWasm64WorkerCoordinator,
} from "../wasm64/core-runtime/studio-wasm64-worker-coordinator";

export { DRAWING_TILE_BLEND_MODE };

export interface CanvasRgbaSurfaceFrame {
  readonly data: Uint8ClampedArray | Uint8Array;
  readonly width: number;
  readonly height: number;
}

export interface CanvasWorkerOffloadOptions {
  readonly coordinator?: StudioWasm64WorkerCoordinator;
  readonly engineSources?: StudioWasm64DrawingEngineSources;
  readonly signal?: AbortSignal;
  readonly sabSlab?: StudioWasm64SabPixelSlab | null;
}

type SabBatchSpec =
  | { readonly kind: "stage"; readonly data: Uint8ClampedArray | Uint8Array }
  | { readonly kind: "output"; readonly byteLength: number };

function resolveSabSlab(
  coordinator: StudioWasm64WorkerCoordinator,
  options: CanvasWorkerOffloadOptions,
): StudioWasm64SabPixelSlab | null {
  if (typeof coordinator.dispatchSabDrawingMessage !== "function") return null;
  if (options.sabSlab === null) return null;
  if (options.sabSlab) return options.sabSlab;
  return isSabPixelSlabSupported() ? getSharedStudioWasm64SabPixelSlab() : null;
}

async function withSabPixelBatch<TResult>(
  slab: StudioWasm64SabPixelSlab,
  specs: readonly SabBatchSpec[],
  signal: AbortSignal | undefined,
  run: (sab: SharedArrayBuffer, leases: readonly SabPixelSlabLease[], fence: SabPixelFenceRef) => Promise<TResult>,
): Promise<TResult> {
  if (signal?.aborted) {
    throw typeof DOMException === "function"
      ? new DOMException("WASM64 워커 요청이 취소되었습니다.", "AbortError")
      : Object.assign(new Error("WASM64 워커 요청이 취소되었습니다."), { name: "AbortError" });
  }
  const batch = slab.allocateBatch(
    specs.map((spec) => ({
      byteLength: spec.kind === "stage" ? spec.data.byteLength : spec.byteLength,
    })),
  );
  let dispatchedToWorker = false;
  try {
    const stagedLeases = batch.leases.map((lease, idx) => {
      const spec = specs[idx]!;
      return spec.kind === "stage" ? slab.stageIntoLease(lease, spec.data) : lease;
    });
    dispatchedToWorker = true;
    return await run(batch.sab, stagedLeases, batch.fence);
  } finally {
    for (const lease of batch.leases) {
      slab.release(lease, { deferredUntilSettled: dispatchedToWorker, fence: batch.fence });
    }
  }
}

function cloneToDetachableUint8Array(data: Uint8ClampedArray | Uint8Array): Uint8Array {
  const out = new Uint8Array(data.byteLength);
  out.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  return out;
}

async function resolveDrawingCoordinator(
  options: CanvasWorkerOffloadOptions = {},
): Promise<StudioWasm64WorkerCoordinator> {
  const coordinator = options.coordinator ?? getSharedStudioWasm64WorkerCoordinator();
  if (options.engineSources && coordinator.telemetry().drawingPointerBits === null) {
    await coordinator.initDrawingLane(options.engineSources, options.signal);
  }
  return coordinator;
}

/**
 * 캔버스 타일 Dirty-Rect 합성 연산을 `"canvas-drawing"` WASM64 전용 Web Worker로 오프로딩합니다.
 */
export async function offloadCanvasTileDirtyRectComposite(
  input: {
    readonly dstTile: CanvasRgbaSurfaceFrame;
    readonly srcTile: CanvasRgbaSurfaceFrame;
    readonly dirtyX: number;
    readonly dirtyY: number;
    readonly dirtyWidth: number;
    readonly dirtyHeight: number;
    readonly blendMode?: number;
    readonly opacityU8?: number;
  },
  options: CanvasWorkerOffloadOptions = {},
): Promise<WasmCompositeTileDirtyRectOutput> {
  const coordinator = await resolveDrawingCoordinator(options);
  const blendMode = input.blendMode ?? DRAWING_TILE_BLEND_MODE.normal;
  const opacityU8 = input.opacityU8 ?? 255;
  const sabSlab = resolveSabSlab(coordinator, options);
  if (sabSlab) {
    return withSabPixelBatch(
      sabSlab,
      [{ kind: "stage", data: input.dstTile.data }, { kind: "stage", data: input.srcTile.data }],
      options.signal,
      async (sab, [dstLease, srcLease], fence) => {
        const res = await coordinator.dispatchSabDrawingMessage(
          (requestId) => ({
            type: "studio-wasm64/drawing-composite-tile-sab",
            version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
            requestId,
            sab,
            fence,
            dstRegion: dstLease!.region,
            srcRegion: srcLease!.region,
            tileWidth: input.dstTile.width,
            tileHeight: input.dstTile.height,
            dirtyX: input.dirtyX,
            dirtyY: input.dirtyY,
            dirtyWidth: input.dirtyWidth,
            dirtyHeight: input.dirtyHeight,
            blendMode,
            opacityU8,
          }),
          "sab-composite-tile",
          options.signal,
        );
        return {
          rgba: sabSlab.readOutputU8(dstLease!),
          tileWidth: res.payload.tileWidth,
          tileHeight: res.payload.tileHeight,
          processedPixels: res.payload.processedPixels,
          execMs: res.workerExecMs,
        };
      },
    );
  }
  return coordinator.compositeTileDirtyRect(
    {
      dstRgba: cloneToDetachableUint8Array(input.dstTile.data),
      srcRgba: cloneToDetachableUint8Array(input.srcTile.data),
      tileWidth: input.dstTile.width,
      tileHeight: input.dstTile.height,
      dirtyX: input.dirtyX,
      dirtyY: input.dirtyY,
      dirtyWidth: input.dirtyWidth,
      dirtyHeight: input.dirtyHeight,
      blendMode,
      opacityU8,
    },
    options.signal,
  );
}

/**
 * 캔버스 가우시안 블러 필터를 `"canvas-drawing"` WASM64 전용 Web Worker로 오프로딩합니다.
 */
export async function offloadCanvasGaussianBlurFilter(
  input: {
    readonly frame: CanvasRgbaSurfaceFrame;
    readonly sigma: number;
    readonly selectionMask?: Uint8Array;
  },
  options: CanvasWorkerOffloadOptions = {},
): Promise<WasmGaussianBlurOutput> {
  const coordinator = await resolveDrawingCoordinator(options);
  const sabSlab = resolveSabSlab(coordinator, options);
  if (sabSlab) {
    const specs: SabBatchSpec[] = [{ kind: "stage", data: input.frame.data }];
    if (input.selectionMask) specs.push({ kind: "stage", data: input.selectionMask });
    return withSabPixelBatch(sabSlab, specs, options.signal, async (sab, [rgbaLease, maskLease], fence) => {
      const res = await coordinator.dispatchSabDrawingMessage(
        (requestId) => ({
          type: "studio-wasm64/drawing-gaussian-blur-sab",
          version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
          requestId,
          sab,
          fence,
          rgbaRegion: rgbaLease!.region,
          ...(maskLease ? { maskRegion: maskLease.region } : {}),
          width: input.frame.width,
          height: input.frame.height,
          sigma: input.sigma,
        }),
        "sab-gaussian-blur",
        options.signal,
      );
      return {
        rgba: sabSlab.readOutputU8(rgbaLease!),
        width: res.payload.width,
        height: res.payload.height,
        processedPixels: res.payload.processedPixels,
        execMs: res.workerExecMs,
      };
    });
  }
  return coordinator.gaussianBlurRgba(
    {
      rgba: cloneToDetachableUint8Array(input.frame.data),
      ...(input.selectionMask
        ? { mask: cloneToDetachableUint8Array(input.selectionMask) }
        : {}),
      width: input.frame.width,
      height: input.frame.height,
      sigma: input.sigma,
    },
    options.signal,
  );
}

/**
 * 캔버스 선화 틈새 봉합 채우기(Meijster 2D EDT + SDF Flood Fill)를 `"canvas-drawing"` WASM64 전용 Web Worker로 오프로딩합니다.
 */
export async function offloadCanvasSdfGapCloseFill(
  input: {
    readonly lineartMask: Uint8Array;
    readonly width: number;
    readonly height: number;
    readonly seedX: number;
    readonly seedY: number;
    readonly gapCloseRadiusPx: number;
  },
  options: CanvasWorkerOffloadOptions = {},
): Promise<WasmSdfGapCloseFloodFillOutput> {
  const coordinator = await resolveDrawingCoordinator(options);
  const sabSlab = resolveSabSlab(coordinator, options);
  if (sabSlab) {
    return withSabPixelBatch(
      sabSlab,
      [{ kind: "stage", data: input.lineartMask }, { kind: "output", byteLength: input.width * input.height }],
      options.signal,
      async (sab, [lineartLease, outFillLease], fence) => {
        const res = await coordinator.dispatchSabDrawingMessage(
          (requestId) => ({
            type: "studio-wasm64/drawing-sdf-flood-fill-sab",
            version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
            requestId,
            sab,
            fence,
            lineartRegion: lineartLease!.region,
            outFillRegion: outFillLease!.region,
            width: input.width,
            height: input.height,
            seedX: input.seedX,
            seedY: input.seedY,
            gapCloseRadiusPx: input.gapCloseRadiusPx,
          }),
          "sab-sdf-flood-fill",
          options.signal,
        );
        return {
          fillMask: sabSlab.readOutputU8(outFillLease!),
          width: res.payload.width,
          height: res.payload.height,
          filledPixels: res.payload.filledPixels,
          execMs: res.workerExecMs,
        };
      },
    );
  }
  return coordinator.sdfGapCloseFloodFill(
    {
      lineartMask: cloneToDetachableUint8Array(input.lineartMask),
      width: input.width,
      height: input.height,
      seedX: input.seedX,
      seedY: input.seedY,
      gapCloseRadiusPx: input.gapCloseRadiusPx,
    },
    options.signal,
  );
}

/**
 * 5층 물리 촉각 브리슬 브러시 스탬프를 `"canvas-drawing"` WASM64 전용 Web Worker로 오프로딩합니다.
 */
export async function offloadCanvasTactileBristleStamp(
  input: {
    readonly dstTile: CanvasRgbaSurfaceFrame;
    readonly centerX: number;
    readonly centerY: number;
    readonly radiusPx: number;
    readonly bristleCount?: number;
    readonly pressure?: number;
    readonly tiltX?: number;
    readonly tiltY?: number;
    readonly directionRad?: number;
    readonly colorRgba: readonly [number, number, number, number];
    readonly grainSeed?: number;
  },
  options: CanvasWorkerOffloadOptions = {},
): Promise<WasmTactileBristleStampOutput> {
  const coordinator = await resolveDrawingCoordinator(options);
  const bristleCount = input.bristleCount ?? 12;
  const pressure = input.pressure ?? 0.8;
  const tiltX = input.tiltX ?? 0;
  const tiltY = input.tiltY ?? 0;
  const directionRad = input.directionRad ?? 0;
  const grainSeed = input.grainSeed ?? 1;
  const sabSlab = resolveSabSlab(coordinator, options);
  if (sabSlab) {
    const heightBytes = input.dstTile.width * input.dstTile.height * Float32Array.BYTES_PER_ELEMENT;
    return withSabPixelBatch(
      sabSlab,
      [{ kind: "stage", data: input.dstTile.data }, { kind: "output", byteLength: heightBytes }],
      options.signal,
      async (sab, [tileLease, heightLease], fence) => {
        const res = await coordinator.dispatchSabDrawingMessage(
          (requestId) => ({
            type: "studio-wasm64/drawing-tactile-bristle-sab",
            version: STUDIO_WASM64_WORKER_PROTOCOL_VERSION,
            requestId,
            sab,
            fence,
            dstTileRegion: tileLease!.region,
            outHeightRegion: heightLease!.region,
            tileWidth: input.dstTile.width,
            tileHeight: input.dstTile.height,
            centerX: input.centerX,
            centerY: input.centerY,
            radiusPx: input.radiusPx,
            bristleCount,
            pressure,
            tiltX,
            tiltY,
            directionRad,
            colorRgba: input.colorRgba,
            grainSeed,
          }),
          "sab-tactile-bristle",
          options.signal,
        );
        return {
          rgba: sabSlab.readOutputU8(tileLease!),
          heightMap: sabSlab.readOutputF32(heightLease!),
          tileWidth: res.payload.tileWidth,
          tileHeight: res.payload.tileHeight,
          dirtyRect: res.payload.dirtyRect,
          touchedPixels: res.payload.touchedPixels,
          execMs: res.workerExecMs,
        };
      },
    );
  }
  return coordinator.stampTactileBristle(
    {
      dstTileRgba: cloneToDetachableUint8Array(input.dstTile.data),
      tileWidth: input.dstTile.width,
      tileHeight: input.dstTile.height,
      centerX: input.centerX,
      centerY: input.centerY,
      radiusPx: input.radiusPx,
      bristleCount,
      pressure,
      tiltX,
      tiltY,
      directionRad,
      colorRgba: input.colorRgba,
      grainSeed,
    },
    options.signal,
  );
}
