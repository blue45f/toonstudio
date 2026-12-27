/**
 * WebGPU 브러시 런타임의 타임스탬프 쿼리 수명주기와 더블 버퍼 비동기 readback 헬퍼.
 * `GPUBufferUsage.QUERY_RESOLVE` / `MAP_READ` 와 `resolveQuerySet` 이 모두 지원될 때만
 * 버퍼를 생성하고, `inFlightMap` 플래그로 이중 map 오류 및 CPU 스톨을 차단한다.
 */

export const STUDIO_WEBGPU_TIMESTAMP_QUERY_COUNT = 4;
const TIMESTAMP_BUFFER_BYTES = STUDIO_WEBGPU_TIMESTAMP_QUERY_COUNT * 8;

interface GpuUsageLike {
  readonly COPY_SRC?: number;
  readonly COPY_DST?: number;
  readonly QUERY_RESOLVE?: number;
  readonly MAP_READ?: number;
}

interface GpuMapModeLike {
  readonly READ?: number;
}

interface ReadbackSlot {
  readonly buffer: GPUBuffer;
  inFlightMap: boolean;
}

export interface WebGpuTimestampReadback {
  readonly isActive: boolean;
  readonly lastBrushPassMs: number | null;
  readonly lastPresentPassMs: number | null;
  encodeResolve(encoder: GPUCommandEncoder, includesBrushPass: boolean): boolean;
  scheduleReadback(): void;
  destroy(): void;
}

export function safeDestroyBuffer(buffer: GPUBuffer | null): void {
  if (!buffer) return;
  try {
    buffer.destroy();
  } catch {
    // Lost device has already retired the resource.
  }
}

export function safeDestroyQuerySet(querySet: GPUQuerySet | null): void {
  if (!querySet) return;
  try {
    querySet.destroy();
  } catch {
    // Lost device has already retired the resource.
  }
}

export function createWebGpuTimestampQuerySet(
  device: GPUDevice,
  enabled: boolean,
): GPUQuerySet | null {
  const maybeCreateQuerySet = (
    device as Partial<Pick<GPUDevice, "createQuerySet" | "features">>
  ).createQuerySet;
  const hasFeature =
    enabled &&
    typeof maybeCreateQuerySet === "function" &&
    typeof device.features?.has === "function" &&
    device.features.has("timestamp-query");
  if (!hasFeature) return null;
  return maybeCreateQuerySet.call(device, {
    label: "Studio Engine Worker GPU pass timestamp query set",
    type: "timestamp",
    count: STUDIO_WEBGPU_TIMESTAMP_QUERY_COUNT,
  });
}

function readGpuTimestampConstants(): {
  readonly resolveUsage: number;
  readonly readbackUsage: number;
  readonly mapModeRead: number;
} | null {
  const globals = globalThis as {
    readonly GPUBufferUsage?: GpuUsageLike;
    readonly GPUMapMode?: GpuMapModeLike;
    readonly GPUCommandEncoder?: { readonly prototype?: Partial<GPUCommandEncoder> };
  };
  if (
    globals.GPUCommandEncoder?.prototype &&
    (typeof globals.GPUCommandEncoder.prototype.resolveQuerySet !== "function" ||
      typeof globals.GPUCommandEncoder.prototype.copyBufferToBuffer !== "function")
  ) {
    return null;
  }
  const usage = globals.GPUBufferUsage;
  const mapRead = globals.GPUMapMode?.READ;
  if (
    typeof usage?.QUERY_RESOLVE !== "number" ||
    typeof usage?.COPY_SRC !== "number" ||
    typeof usage?.COPY_DST !== "number" ||
    typeof usage?.MAP_READ !== "number" ||
    typeof mapRead !== "number"
  ) {
    return null;
  }
  return {
    resolveUsage: usage.QUERY_RESOLVE | usage.COPY_SRC,
    readbackUsage: usage.COPY_DST | usage.MAP_READ,
    mapModeRead: mapRead,
  };
}

function readPassDurationMs(ticks: BigUint64Array, startIdx: number, endIdx: number): number | null {
  const start = ticks[startIdx];
  const end = ticks[endIdx];
  if (start === undefined || end === undefined || end < start) return null;
  const durationNs = Number(end - start);
  return Number.isFinite(durationNs) && durationNs >= 0 ? durationNs / 1_000_000 : null;
}

export function createWebGpuTimestampReadback(
  device: GPUDevice,
  querySet: GPUQuerySet | null,
): WebGpuTimestampReadback | null {
  if (!querySet || typeof device.createBuffer !== "function") return null;
  const constants = readGpuTimestampConstants();
  if (!constants) return null;

  let resolveBuffer: GPUBuffer | null = null;
  let slot0: GPUBuffer | null = null;
  let slot1: GPUBuffer | null = null;
  try {
    resolveBuffer = device.createBuffer({
      label: "Studio Engine Worker GPU timestamp resolve",
      size: TIMESTAMP_BUFFER_BYTES,
      usage: constants.resolveUsage,
    });
    slot0 = device.createBuffer({
      label: "Studio Engine Worker GPU timestamp readback 0",
      size: TIMESTAMP_BUFFER_BYTES,
      usage: constants.readbackUsage,
    });
    slot1 = device.createBuffer({
      label: "Studio Engine Worker GPU timestamp readback 1",
      size: TIMESTAMP_BUFFER_BYTES,
      usage: constants.readbackUsage,
    });
  } catch {
    safeDestroyBuffer(resolveBuffer);
    safeDestroyBuffer(slot0);
    safeDestroyBuffer(slot1);
    return null;
  }

  const slots: readonly [ReadbackSlot, ReadbackSlot] = [
    { buffer: slot0, inFlightMap: false },
    { buffer: slot1, inFlightMap: false },
  ];
  let writeSlot = 0;
  let pendingSlot: ReadbackSlot | null = null;
  let pendingIncludesBrushPass = false;
  let lastBrushPassMs: number | null = null;
  let lastPresentPassMs: number | null = null;
  let resolveSupported = true;
  let disposed = false;

  return {
    get isActive() {
      return !disposed && resolveSupported;
    },
    get lastBrushPassMs() {
      return lastBrushPassMs;
    },
    get lastPresentPassMs() {
      return lastPresentPassMs;
    },
    encodeResolve(encoder, includesBrushPass) {
      if (disposed || !resolveSupported || !resolveBuffer) return false;
      const maybeResolve = (encoder as Partial<GPUCommandEncoder>).resolveQuerySet;
      const maybeCopy = (encoder as Partial<GPUCommandEncoder>).copyBufferToBuffer;
      if (typeof maybeResolve !== "function" || typeof maybeCopy !== "function") {
        resolveSupported = false;
        return false;
      }
      const slot = slots[writeSlot]!;
      if (slot.inFlightMap) return false;
      const firstQuery = includesBrushPass ? 0 : 2;
      const queryCount = includesBrushPass ? STUDIO_WEBGPU_TIMESTAMP_QUERY_COUNT : 2;
      const dstByteOffset = firstQuery * 8;
      const byteSize = queryCount * 8;
      try {
        // WebGPU 명세상 resolveQuerySet 목적지 오프셋은 256바이트 배수여야 하므로 0으로 고정하고, dstByteOffset은 복사 단계에만 적용한다.
        maybeResolve.call(encoder, querySet, firstQuery, queryCount, resolveBuffer, 0);
        maybeCopy.call(encoder, resolveBuffer, 0, slot.buffer, dstByteOffset, byteSize);
        pendingSlot = slot;
        pendingIncludesBrushPass = includesBrushPass;
        writeSlot = writeSlot === 0 ? 1 : 0;
        return true;
      } catch {
        pendingSlot = null;
        return false;
      }
    },
    scheduleReadback() {
      if (disposed || !pendingSlot) return;
      const slot = pendingSlot;
      const includesBrush = pendingIncludesBrushPass;
      pendingSlot = null;
      if (slot.inFlightMap || typeof slot.buffer.mapAsync !== "function") return;
      slot.inFlightMap = true;
      let mapPromise: Promise<void>;
      try {
        mapPromise = slot.buffer.mapAsync(constants.mapModeRead, 0, TIMESTAMP_BUFFER_BYTES);
      } catch {
        slot.inFlightMap = false;
        return;
      }
      void mapPromise.then(
        () => {
          try {
            if (disposed) return;
            const ticks = new BigUint64Array(slot.buffer.getMappedRange(0, TIMESTAMP_BUFFER_BYTES));
            if (includesBrush) {
              const brushMs = readPassDurationMs(ticks, 0, 1);
              if (brushMs !== null) lastBrushPassMs = brushMs;
            }
            const presentMs = readPassDurationMs(ticks, 2, 3);
            if (presentMs !== null) lastPresentPassMs = presentMs;
          } catch {
            // Device loss or unmapped range aborts timing readback without failing rendering.
          } finally {
            if (!disposed) {
              try {
                slot.buffer.unmap();
              } catch {
                // Buffer may already be destroyed or unmapped after device loss.
              }
            }
            slot.inFlightMap = false;
          }
        },
        () => {
          slot.inFlightMap = false;
        },
      );
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      pendingSlot = null;
      safeDestroyBuffer(resolveBuffer);
      safeDestroyBuffer(slots[0].buffer);
      safeDestroyBuffer(slots[1].buffer);
      resolveBuffer = null;
      slots[0].inFlightMap = false;
      slots[1].inFlightMap = false;
    },
  };
}
