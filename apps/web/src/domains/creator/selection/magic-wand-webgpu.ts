/**
 * Opt-in WebGPU Magic Wand runner backed by `studio-wand.wgsl` via `StudioRasterWorkerClient`.
 *
 * Follows ADR-0018: GPU unavailability, unsupported flags (`closeGapRadius > 0`), or compute
 * failures reject visibly without falling back to the CPU worker or main thread.
 */

import { rgbaReadPitch } from "../render/studio-gpu-readback";
import { StudioRasterWorkerClient } from "../render/studio-raster-worker-client";
import { traceMaskContours, type MagicWandRegion } from "../studio-magic-wand";

import type { RasterReply, RasterRequest, SnapshotRef } from "../render/studio-raster-protocol";

const MAX_READBACK_BYTES = 4 * 1024 * 1024;
let wandRunCounter = 0;

export interface StudioMagicWandWebGpuRequest {
  readonly data: Uint8ClampedArray;
  readonly w: number;
  readonly h: number;
  readonly startX: number;
  readonly startY: number;
  readonly tolerance: number;
  readonly contiguous?: boolean;
  readonly closeGapRadius?: number;
}

export interface StudioMagicWandRasterClientLike {
  run(payload: RasterRequest, binaryBytes?: Uint8Array): Promise<RasterReply>;
  dispose(): void;
}

export interface StudioMagicWandWebGpuOptions {
  readonly signal?: AbortSignal;
  /** Test seam for injecting a mocked raster client without launching a real Worker/GPU. */
  readonly clientFactory?: () => StudioMagicWandRasterClientLike;
  /** Strip readback cap in bytes; defaults to GpuReadback's 4 MiB staging limit. */
  readonly maxReadbackBytes?: number;
}

function createAbortError(): Error {
  if (typeof DOMException === "function") {
    return new DOMException("WebGPU 마술봉 선택 계산을 취소했어요.", "AbortError");
  }
  const error = new Error("WebGPU 마술봉 선택 계산을 취소했어요.");
  error.name = "AbortError";
  return error;
}

function createWebGpuMagicWandError(message: string, cause?: unknown): Error {
  const error = new Error(message, cause === undefined ? undefined : { cause });
  error.name = "StudioMagicWandWebGpuError";
  return error;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw createAbortError();
}

function isFatalRasterClientError(error: unknown): boolean {
  if (error instanceof Error && (
    error.name === "AbortError"
    || error.name === "WorkerPoolAbortedError"
    || error.name === "StudioWorkerPoolError"
  )) {
    return true;
  }
  const text = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return text.includes("device-lost")
    || text.includes("device lost")
    || text.includes("engine-lost")
    || text.includes("raster-device-unavailable")
    || text.includes("raster-worker-unavailable")
    || text.includes("invalid-raster-reply")
    || text.includes("worker slot error")
    || text.includes("worker crashed")
    || text.includes("worker error")
    || text.includes("worker-error")
    || text.includes("워커 풀이 이미 해제됐어요")
    || text.includes("워커 풀이 종료돼")
    || text.includes("terminated")
    || text.includes("disposed");
}

function validateRequest(
  request: StudioMagicWandWebGpuRequest,
  maxReadbackBytes: number,
): number {
  const { data, w, h, startX, startY, tolerance, contiguous = true, closeGapRadius = 0 } = request;
  if (!contiguous) {
    throw new RangeError(
      "WebGPU 마술봉 윤곽 추적은 연결 영역(contiguous=true)만 지원해요.",
    );
  }
  if (closeGapRadius > 0) {
    throw createWebGpuMagicWandError(
      "WebGPU 마술봉은 끊어진 선 틈 막기(closeGapPx)를 지원하지 않아요.",
    );
  }
  if (!Number.isFinite(maxReadbackBytes) || maxReadbackBytes <= 0) {
    throw new RangeError(
      "WebGPU 마술봉 readback 제한(maxReadbackBytes)은 0보다 큰 유한한 수여야 해요.",
    );
  }
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) {
    throw new RangeError("WebGPU 마술봉 이미지 크기가 올바르지 않아요.");
  }
  if (
    !Number.isInteger(startX)
    || !Number.isInteger(startY)
    || startX < 0
    || startX >= w
    || startY < 0
    || startY >= h
  ) {
    throw new RangeError("WebGPU 마술봉 시작 좌표가 이미지 범위를 벗어났어요.");
  }
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 255) {
    throw new RangeError("WebGPU 마술봉 허용 오차는 0..255 범위여야 해요.");
  }
  if (rgbaReadPitch(w) > Math.min(maxReadbackBytes, MAX_READBACK_BYTES)) {
    throw new RangeError("WebGPU 마술봉의 한 행이 readback 크기 한도를 넘어요.");
  }
  const byteLength = w * h * 4;
  if (data.length < byteLength) {
    throw new RangeError("WebGPU 마술봉 픽셀 버퍼 크기가 부족해요.");
  }
  return byteLength;
}

export async function runStudioMagicWandWebGpu(
  request: StudioMagicWandWebGpuRequest,
  options: StudioMagicWandWebGpuOptions = {},
): Promise<MagicWandRegion> {
  throwIfAborted(options.signal);
  const requestedReadbackBytes = options.maxReadbackBytes ?? MAX_READBACK_BYTES;
  const byteLength = validateRequest(request, requestedReadbackBytes);
  const maxReadbackBytes = Math.min(requestedReadbackBytes, MAX_READBACK_BYTES);
  const { data, w, h, startX, startY, tolerance, contiguous = true } = request;

  let client: StudioMagicWandRasterClientLike;
  if (options.clientFactory) {
    client = options.clientFactory();
  } else {
    if (typeof Worker !== "function") {
      throw createWebGpuMagicWandError("WebGPU 마술봉을 실행할 Worker 환경이 없어요.");
    }
    client = new StudioRasterWorkerClient();
  }

  let sourceSnapshot: SnapshotRef | null = null;
  let maskSnapshot: SnapshotRef | null = null;
  let aborted = false;
  let fatalFailure = false;
  let clientDisposed = false;
  const disposeOnce = (): void => {
    if (clientDisposed) return;
    clientDisposed = true;
    client.dispose();
  };
  let rejectAbort: ((reason: Error) => void) | null = null;
  const abortPromise = options.signal
    ? new Promise<never>((_resolve, reject) => {
        rejectAbort = reject;
      })
    : null;
  const onAbort = (): void => {
    if (aborted) return;
    aborted = true;
    fatalFailure = true;
    disposeOnce();
    rejectAbort?.(createAbortError());
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  const runWithAbort = <T,>(promise: Promise<T>): Promise<T> => {
    if (!abortPromise) return promise;
    // Prevent unhandled late rejection if dispose/worker failure settles after abort wins the race.
    promise.catch(() => undefined);
    return Promise.race([promise, abortPromise]);
  };

  let region: MagicWandRegion;
  try {
    throwIfAborted(options.signal);
    const uploadBytes = new Uint8Array(byteLength);
    uploadBytes.set(data.subarray(0, byteLength));
    wandRunCounter += 1;
    const uploadReply = await runWithAbort(client.run(
      {
        type: "upload",
        revision: {
          documentId: "magic-wand",
          layerId: "selection",
          revision: `wand-${wandRunCounter}`,
          engineEpoch: 1,
        },
        width: w,
        height: h,
      },
      uploadBytes,
    ));
    if (uploadReply.type !== "retained") {
      throw createWebGpuMagicWandError("WebGPU 마술봉 원본 텍스처 업로드 응답이 올바르지 않아요.");
    }
    sourceSnapshot = uploadReply.snapshot;
    throwIfAborted(options.signal);

    const wandReply = await runWithAbort(client.run({
      type: "wand",
      source: sourceSnapshot,
      seedX: startX,
      seedY: startY,
      tolerance,
      contiguous,
    }));
    if (wandReply.type !== "retained") {
      throw createWebGpuMagicWandError("WebGPU 마술봉 커널 응답이 올바르지 않아요.");
    }
    maskSnapshot = wandReply.snapshot;
    throwIfAborted(options.signal);

    const pitch = rgbaReadPitch(w);
    const maxRowsPerStrip = Math.floor(maxReadbackBytes / pitch);
    const binaryMask = new Uint8Array(w * h);

    for (let y = 0; y < h; y += maxRowsPerStrip) {
      throwIfAborted(options.signal);
      const stripH = Math.min(maxRowsPerStrip, h - y);
      const readReply = await runWithAbort(client.run({
        type: "read-rgba",
        source: maskSnapshot,
        rect: { x: 0, y, w, h: stripH },
      }));
      if (readReply.type !== "rgba") {
        throw createWebGpuMagicWandError("WebGPU 마술봉 마스크 읽기 응답이 올바르지 않아요.");
      }
      const expectedStripBytes = w * stripH * 4;
      if (readReply.bytes.byteLength !== expectedStripBytes) {
        throw createWebGpuMagicWandError("WebGPU 마술봉 마스크 바이트 길이가 일치하지 않아요.");
      }
      const rowStart = y * w;
      const pixelCount = w * stripH;
      for (let i = 0; i < pixelCount; i += 1) {
        if (readReply.bytes[i * 4]! > 0) binaryMask[rowStart + i] = 1;
      }
    }

    region = traceMaskContours(binaryMask, w, h, startX, startY);
  } catch (error) {
    if (aborted) {
      fatalFailure = true;
      throw createAbortError();
    }
    if (isFatalRasterClientError(error)) {
      fatalFailure = true;
    }
    if (error instanceof Error && (
      error.name === "AbortError"
      || error.name === "StudioMagicWandWebGpuError"
      || error.name === "RangeError"
    )) {
      throw error;
    }
    throw createWebGpuMagicWandError(
      error instanceof Error ? error.message : String(error),
      error,
    );
  } finally {
    try {
      if (!fatalFailure) {
        const releaseSafe = async (snapshot: SnapshotRef | null): Promise<void> => {
          if (!snapshot || aborted) return;
          try {
            await runWithAbort(client.run({ type: "release", source: snapshot }));
          } catch {
            // Snapshot cleanup failure does not replace the original result; abort disposes the worker.
          }
        };
        await releaseSafe(maskSnapshot);
        await releaseSafe(sourceSnapshot);
      }
    } finally {
      options.signal?.removeEventListener("abort", onAbort);
      disposeOnce();
    }
  }
  if (aborted) throw createAbortError();
  return region;
}
