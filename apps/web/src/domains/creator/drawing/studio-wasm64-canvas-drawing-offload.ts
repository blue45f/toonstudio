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
      blendMode: input.blendMode ?? DRAWING_TILE_BLEND_MODE.normal,
      opacityU8: input.opacityU8 ?? 255,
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
  return coordinator.stampTactileBristle(
    {
      dstTileRgba: cloneToDetachableUint8Array(input.dstTile.data),
      tileWidth: input.dstTile.width,
      tileHeight: input.dstTile.height,
      centerX: input.centerX,
      centerY: input.centerY,
      radiusPx: input.radiusPx,
      bristleCount: input.bristleCount ?? 12,
      pressure: input.pressure ?? 0.8,
      tiltX: input.tiltX ?? 0,
      tiltY: input.tiltY ?? 0,
      directionRad: input.directionRad ?? 0,
      colorRgba: input.colorRgba,
      grainSeed: input.grainSeed ?? 1,
    },
    options.signal,
  );
}
