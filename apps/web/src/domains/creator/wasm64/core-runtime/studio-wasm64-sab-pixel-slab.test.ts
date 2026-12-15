import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DRAWING_TILE_BLEND_MODE,
  offloadCanvasGaussianBlurFilter,
  offloadCanvasSdfGapCloseFill,
  offloadCanvasTactileBristleStamp,
  offloadCanvasTileDirtyRectComposite,
} from "../../drawing/studio-wasm64-canvas-drawing-offload";
import { StudioWasm64DrawingWorkerEngine } from "./studio-wasm64-drawing-worker-engine";
import {
  attachStudioWasm64OffloadWorkerHost,
  type StudioWasm64WorkerHostScope,
  type StudioWasm64WorkerResponseMessage,
} from "./studio-wasm64-offload.worker";
import {
  isSabFenceInUse,
  isSabPixelSlabSupported,
  markSabFenceInUse,
  readSabRegionU8,
  resetSharedStudioWasm64SabPixelSlabForTests,
  SAB_PIXEL_SLAB_ALIGNMENT,
  SAB_PIXEL_SLAB_HEADER_BYTES,
  settleSabFence,
  StudioWasm64SabPixelSlab,
  writeSabRegionF32,
  writeSabRegionU8,
} from "./studio-wasm64-sab-pixel-slab";
import {
  StudioWasm64WorkerCoordinator,
  type StudioWasm64WorkerLike,
} from "./studio-wasm64-worker-coordinator";

const DUMMY_SOURCES = {
  drawingCore: { wasm32Bytes: new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]) },
  fastKernels: { wasm32Bytes: new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]) },
} as const;

type MockDrawingEngine = Pick<
  StudioWasm64DrawingWorkerEngine,
  | "pointerBits"
  | "fastKernelsPointerBits"
  | "compositeTileDirtyRect"
  | "gaussianBlurRgba"
  | "sdfGapCloseFloodFill"
  | "stampTactileBristle"
  | "dispose"
>;

function createMockDrawingEngine(): StudioWasm64DrawingWorkerEngine {
  const mock: MockDrawingEngine = {
    pointerBits: 64,
    fastKernelsPointerBits: 64,
    compositeTileDirtyRect: ({ dstRgba, srcRgba, tileWidth, tileHeight, dirtyWidth, dirtyHeight, opacityU8 }) => {
      const out = new Uint8Array(dstRgba);
      for (let i = 0; i < out.length; i += 4) {
        const a = Math.round(((srcRgba[i + 3] ?? 0) * opacityU8) / 255);
        if (a > 0) {
          out[i] = srcRgba[i]!;
          out[i + 1] = srcRgba[i + 1]!;
          out[i + 2] = srcRgba[i + 2]!;
          out[i + 3] = a;
        }
      }
      return { rgba: out, tileWidth, tileHeight, processedPixels: dirtyWidth * dirtyHeight, execMs: 0.2 };
    },
    gaussianBlurRgba: ({ rgba, mask, width, height, sigma }) => {
      const out = new Uint8Array(rgba);
      const bump = Math.max(1, Math.round(sigma));
      for (let p = 0; p < width * height; p += 1) {
        if (mask && mask[p] === 0) continue;
        const idx = p * 4;
        out[idx] = Math.min(255, out[idx]! + bump);
      }
      return { rgba: out, width, height, processedPixels: width * height, execMs: 0.3 };
    },
    sdfGapCloseFloodFill: ({ lineartMask, width, height }) => {
      const fillMask = new Uint8Array(width * height);
      let filled = 0;
      for (let i = 0; i < lineartMask.length; i += 1) {
        if (lineartMask[i] === 0) {
          fillMask[i] = 255;
          filled += 1;
        }
      }
      return { fillMask, width, height, filledPixels: filled, execMs: 0.4 };
    },
    stampTactileBristle: ({ dstTileRgba, tileWidth, tileHeight, colorRgba }) => {
      const rgba = new Uint8Array(dstTileRgba);
      rgba[0] = colorRgba[0];
      rgba[1] = colorRgba[1];
      rgba[2] = colorRgba[2];
      rgba[3] = colorRgba[3];
      const heightMap = new Float32Array(tileWidth * tileHeight);
      heightMap[0] = 0.75;
      heightMap[heightMap.length - 1] = 0.25;
      return {
        rgba,
        heightMap,
        tileWidth,
        tileHeight,
        dirtyRect: { x: 0, y: 0, width: 2, height: 2 },
        touchedPixels: 4,
        execMs: 0.5,
      };
    },
    dispose: vi.fn(),
  };
  return mock as unknown as StudioWasm64DrawingWorkerEngine;
}

function createInProcessHarness() {
  const capturedTransfers: Transferable[][] = [];
  const coordinator = new StudioWasm64WorkerCoordinator({
    workerFactory: () => {
      const scope: StudioWasm64WorkerHostScope = {
        onmessage: null,
        postMessage(message: StudioWasm64WorkerResponseMessage) {
          queueMicrotask(() => {
            worker.onmessage?.({ data: message });
          });
        },
      };
      const host = attachStudioWasm64OffloadWorkerHost(scope);
      const worker: StudioWasm64WorkerLike = {
        onmessage: null,
        onerror: null,
        postMessage(message, transfer) {
          capturedTransfers.push([...transfer]);
          queueMicrotask(() => {
            scope.onmessage?.({ data: message });
          });
        },
        terminate() {
          host.dispose();
        },
      };
      return worker;
    },
  });
  return { coordinator, capturedTransfers };
}

describe("isSabPixelSlabSupported", () => {
  it("requires crossOriginIsolated === true, SharedArrayBuffer, and Atomics", () => {
    expect(isSabPixelSlabSupported({ crossOriginIsolated: false, sharedArrayBuffer: SharedArrayBuffer, atomics: Atomics })).toBe(false);
    expect(isSabPixelSlabSupported({ crossOriginIsolated: undefined, sharedArrayBuffer: SharedArrayBuffer, atomics: Atomics })).toBe(false);
    expect(isSabPixelSlabSupported({ crossOriginIsolated: true, sharedArrayBuffer: undefined, atomics: Atomics })).toBe(false);
    expect(isSabPixelSlabSupported({ crossOriginIsolated: true, sharedArrayBuffer: SharedArrayBuffer, atomics: null })).toBe(false);
    expect(isSabPixelSlabSupported({ crossOriginIsolated: true, sharedArrayBuffer: SharedArrayBuffer, atomics: Atomics })).toBe(true);
  });
});

describe("StudioWasm64SabPixelSlab", () => {
  afterEach(() => {
    resetSharedStudioWasm64SabPixelSlabForTests();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("allocates 16-byte aligned regions, reuses freed slots, and tracks Atomics fences", () => {
    const slab = new StudioWasm64SabPixelSlab(128);
    const leaseA = slab.stageBytes(new Uint8Array([10, 20, 30, 40, 50]));
    const leaseB = slab.acquire(20);
    expect(leaseA.region.offset).toBe(SAB_PIXEL_SLAB_HEADER_BYTES);
    expect(leaseA.alignedLength).toBe(SAB_PIXEL_SLAB_ALIGNMENT);
    expect(leaseB.region.offset).toBe(SAB_PIXEL_SLAB_HEADER_BYTES + SAB_PIXEL_SLAB_ALIGNMENT);
    expect(leaseB.alignedLength).toBe(32);
    expect(Array.from(readSabRegionU8(leaseA.sab, leaseA.region))).toEqual([10, 20, 30, 40, 50]);

    writeSabRegionU8(leaseA.sab, leaseA.region, new Uint8Array([99, 88, 77, 66, 55]));
    writeSabRegionF32(leaseB.sab, leaseB.region, new Float32Array([1.5, -2.25]));
    expect(Array.from(slab.readOutputU8(leaseA))).toEqual([99, 88, 77, 66, 55]);
    expect(Array.from(slab.readOutputF32(leaseB).subarray(0, 2))).toEqual([1.5, -2.25]);
    expect(slab.telemetry()).toMatchObject({ activeLeaseCount: 2, leasedBytes: 48, reallocations: 0, hostSeq: 1, workerSeq: 2 });

    slab.release(leaseA);
    const reused = slab.acquire(12);
    expect(reused.region.offset).toBe(SAB_PIXEL_SLAB_HEADER_BYTES);
    slab.release(leaseB);
    slab.release(reused);
    expect(slab.telemetry().activeLeaseCount).toBe(0);
  });

  it("grows into a larger slab on overflow without corrupting existing active leases", () => {
    const slab = new StudioWasm64SabPixelSlab(64);
    const oldLease = slab.stageBytes(new Uint8Array(64).fill(7));
    const grownLease = slab.stageBytes(new Uint8Array(80).fill(9));

    expect(grownLease.sab).not.toBe(oldLease.sab);
    expect(slab.telemetry().reallocations).toBe(1);
    expect(slab.readOutputU8(oldLease)[0]).toBe(7);
    expect(slab.readOutputU8(grownLease)[79]).toBe(9);

    slab.release(oldLease);
    slab.release(grownLease);
    expect(slab.telemetry().activeLeaseCount).toBe(0);
  });

  it("rejects out-of-bounds regions, oversized writes, and corrupted magic headers", () => {
    expect(() => new StudioWasm64SabPixelSlab(32)).toThrow(RangeError);
    const slab = new StudioWasm64SabPixelSlab(64);
    const lease = slab.acquire(8);
    expect(() => writeSabRegionU8(lease.sab, lease.region, new Uint8Array(9))).toThrow(RangeError);
    expect(() => readSabRegionU8(lease.sab, { offset: 0, byteLength: 4 })).toThrow(RangeError);
    const rogue = new SharedArrayBuffer(128);
    expect(() => readSabRegionU8(rogue, { offset: SAB_PIXEL_SLAB_HEADER_BYTES, byteLength: 8 })).toThrow(/매직\/버전/);
    slab.release(lease);
  });

  it("guarantees a single SharedArrayBuffer across 8 -> 16 -> 32 MiB multi-buffer growth and rolls back invalid batches", () => {
    const mib = 1024 * 1024;
    const slab = new StudioWasm64SabPixelSlab(8 * mib);

    const batch8 = slab.allocateBatch([{ byteLength: 3 * mib }, { byteLength: 3 * mib }, { byteLength: mib }]);
    expect(batch8.leases.every((lease) => lease.sab === batch8.sab)).toBe(true);
    expect(slab.telemetry().capacityBytes).toBe(8 * mib);

    const batch16 = slab.allocateBatch([{ byteLength: 4 * mib }, { byteLength: 4 * mib }, { byteLength: 2 * mib }]);
    expect(batch16.sab).not.toBe(batch8.sab);
    expect(batch16.leases.every((lease) => lease.sab === batch16.sab)).toBe(true);
    expect(slab.telemetry()).toMatchObject({ capacityBytes: 16 * mib, reallocations: 1 });

    const batch32 = slab.allocateBatch([{ byteLength: 8 * mib }, { byteLength: 8 * mib }, { byteLength: 4 * mib }]);
    expect(batch32.sab).not.toBe(batch16.sab);
    expect(batch32.leases.every((lease) => lease.sab === batch32.sab)).toBe(true);
    expect(slab.telemetry()).toMatchObject({ capacityBytes: 32 * mib, reallocations: 2, activeLeaseCount: 3 });

    expect(() => slab.allocateBatch([{ byteLength: 64 }, { byteLength: -1 }])).toThrow(RangeError);
    expect(slab.telemetry().activeLeaseCount).toBe(3);

    for (const lease of [...batch8.leases, ...batch16.leases, ...batch32.leases]) slab.release(lease);
    expect(slab.telemetry().activeLeaseCount).toBe(0);
  });

  it("ignores duplicate release of stale lease tokens so reused slots stay owned by the newer lease", () => {
    const slab = new StudioWasm64SabPixelSlab(128);
    const lease1 = slab.acquire(32);
    slab.release(lease1);

    const lease2 = slab.acquire(32);
    expect(lease2.region.offset).toBe(lease1.region.offset);
    expect(lease2.token).toBeGreaterThan(lease1.token);

    slab.release(lease1);
    expect(slab.telemetry().activeLeaseCount).toBe(1);

    const lease3 = slab.acquire(32);
    expect(lease3.region.offset).toBeGreaterThanOrEqual(lease2.region.offset + lease2.alignedLength);
    slab.release(lease2);
    slab.release(lease3);
    expect(slab.telemetry().activeLeaseCount).toBe(0);
  });

  it("quarantines deferred leases while fence is IN_USE and reclaims only after worker settles fence", () => {
    const slab = new StudioWasm64SabPixelSlab(256);
    const batch1 = slab.allocateBatch([{ byteLength: 64 }, { byteLength: 64 }]);
    markSabFenceInUse(batch1.fence);
    for (const lease of batch1.leases) {
      slab.release(lease, { deferredUntilSettled: true });
    }
    expect(slab.telemetry()).toMatchObject({ activeLeaseCount: 0, quarantinedLeaseCount: 2, quarantinedBytes: 128 });

    const batch2 = slab.allocateBatch([{ byteLength: 64 }, { byteLength: 64 }]);
    expect(batch2.leases[0]!.region.offset).toBeGreaterThanOrEqual(SAB_PIXEL_SLAB_HEADER_BYTES + 128);
    writeSabRegionU8(batch1.sab, batch1.leases[0]!.region, new Uint8Array(64).fill(0xab));
    expect(slab.readOutputU8(batch2.leases[0]!)[0]).toBe(0);

    settleSabFence(batch1.fence);
    expect(slab.reclaimQuarantined()).toBe(2);
    expect(slab.telemetry().quarantinedLeaseCount).toBe(0);

    const batch3 = slab.allocateBatch([{ byteLength: 64 }]);
    expect(batch3.leases[0]!.region.offset).toBe(SAB_PIXEL_SLAB_HEADER_BYTES);
    expect(isSabFenceInUse(batch1.fence)).toBe(false);
    for (const lease of [...batch2.leases, ...batch3.leases]) slab.release(lease);
  });
});

describe("canvas drawing offload SAB fast path and Transferable fallback", () => {
  afterEach(() => {
    resetSharedStudioWasm64SabPixelSlabForTests();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("executes all 4 drawing offload ops zero-copy via SAB when crossOriginIsolated === true and matches Transferable fallback", async () => {
    vi.spyOn(StudioWasm64DrawingWorkerEngine, "create").mockResolvedValue(createMockDrawingEngine());
    vi.stubGlobal("crossOriginIsolated", true);

    const sabHarness = createInProcessHarness();
    const xferHarness = createInProcessHarness();
    const dstData = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 0, 0, 0, 0, 0, 0, 0, 0]);
    const srcData = new Uint8ClampedArray([200, 100, 50, 255, 0, 0, 0, 0, 120, 130, 140, 200, 1, 2, 3, 255]);
    const blurMask = new Uint8Array([1, 0, 1, 1]);
    const lineartMask = new Uint8Array([255, 0, 0, 255]);

    const sabSlab = new StudioWasm64SabPixelSlab(64);
    const sabComposite = await offloadCanvasTileDirtyRectComposite(
      {
        dstTile: { data: dstData, width: 2, height: 2 },
        srcTile: { data: srcData, width: 2, height: 2 },
        dirtyX: 0,
        dirtyY: 0,
        dirtyWidth: 2,
        dirtyHeight: 2,
        blendMode: DRAWING_TILE_BLEND_MODE.normal,
        opacityU8: 255,
      },
      { coordinator: sabHarness.coordinator, engineSources: DUMMY_SOURCES, sabSlab },
    );
    const sabBlur = await offloadCanvasGaussianBlurFilter(
      { frame: { data: dstData, width: 2, height: 2 }, sigma: 3, selectionMask: blurMask },
      { coordinator: sabHarness.coordinator, engineSources: DUMMY_SOURCES, sabSlab },
    );
    const sabFlood = await offloadCanvasSdfGapCloseFill(
      { lineartMask, width: 2, height: 2, seedX: 1, seedY: 0, gapCloseRadiusPx: 2 },
      { coordinator: sabHarness.coordinator, engineSources: DUMMY_SOURCES, sabSlab },
    );
    const sabBristle = await offloadCanvasTactileBristleStamp(
      {
        dstTile: { data: dstData, width: 2, height: 2 },
        centerX: 1,
        centerY: 1,
        radiusPx: 4,
        colorRgba: [210, 45, 90, 255],
      },
      { coordinator: sabHarness.coordinator, engineSources: DUMMY_SOURCES, sabSlab },
    );

    const xferComposite = await offloadCanvasTileDirtyRectComposite(
      {
        dstTile: { data: dstData, width: 2, height: 2 },
        srcTile: { data: srcData, width: 2, height: 2 },
        dirtyX: 0,
        dirtyY: 0,
        dirtyWidth: 2,
        dirtyHeight: 2,
        blendMode: DRAWING_TILE_BLEND_MODE.normal,
        opacityU8: 255,
      },
      { coordinator: xferHarness.coordinator, engineSources: DUMMY_SOURCES, sabSlab: null },
    );
    const xferBlur = await offloadCanvasGaussianBlurFilter(
      { frame: { data: dstData, width: 2, height: 2 }, sigma: 3, selectionMask: blurMask },
      { coordinator: xferHarness.coordinator, engineSources: DUMMY_SOURCES, sabSlab: null },
    );
    const xferFlood = await offloadCanvasSdfGapCloseFill(
      { lineartMask, width: 2, height: 2, seedX: 1, seedY: 0, gapCloseRadiusPx: 2 },
      { coordinator: xferHarness.coordinator, engineSources: DUMMY_SOURCES, sabSlab: null },
    );
    const xferBristle = await offloadCanvasTactileBristleStamp(
      {
        dstTile: { data: dstData, width: 2, height: 2 },
        centerX: 1,
        centerY: 1,
        radiusPx: 4,
        colorRgba: [210, 45, 90, 255],
      },
      { coordinator: xferHarness.coordinator, engineSources: DUMMY_SOURCES, sabSlab: null },
    );

    expect(Array.from(sabComposite.rgba)).toEqual(Array.from(xferComposite.rgba));
    expect(Array.from(sabBlur.rgba)).toEqual(Array.from(xferBlur.rgba));
    expect(Array.from(sabFlood.fillMask)).toEqual(Array.from(xferFlood.fillMask));
    expect(Array.from(sabBristle.rgba)).toEqual(Array.from(xferBristle.rgba));
    expect(Array.from(sabBristle.heightMap)).toEqual(Array.from(xferBristle.heightMap));
    expect(sabBristle.dirtyRect).toEqual(xferBristle.dirtyRect);

    expect(sabHarness.capturedTransfers.every((list) => list.length === 0)).toBe(true);
    expect(sabHarness.coordinator.telemetry().transferredBytesTotal).toBe(0);
    expect(sabHarness.coordinator.telemetry().completedDrawingOps).toBe(4);
    expect(sabSlab.telemetry().activeLeaseCount).toBe(0);
    expect(sabSlab.telemetry().hostSeq).toBeGreaterThanOrEqual(4);
    expect(sabSlab.telemetry().workerSeq).toBeGreaterThanOrEqual(5);

    expect(xferHarness.capturedTransfers.some((list) => list.length > 0)).toBe(true);
    expect(xferHarness.coordinator.telemetry().transferredBytesTotal).toBeGreaterThan(0);

    await sabHarness.coordinator.dispose();
    await xferHarness.coordinator.dispose();
  });

  it("automatically falls back to Transferable messages when crossOriginIsolated is false", async () => {
    vi.spyOn(StudioWasm64DrawingWorkerEngine, "create").mockResolvedValue(createMockDrawingEngine());
    vi.stubGlobal("crossOriginIsolated", false);

    const harness = createInProcessHarness();
    const result = await offloadCanvasGaussianBlurFilter(
      { frame: { data: new Uint8ClampedArray([10, 20, 30, 255]), width: 1, height: 1 }, sigma: 2 },
      { coordinator: harness.coordinator, engineSources: DUMMY_SOURCES },
    );

    expect(result.rgba[0]).toBe(12);
    expect(harness.capturedTransfers.some((list) => list.length > 0)).toBe(true);
    expect(harness.coordinator.telemetry().transferredBytesTotal).toBeGreaterThan(0);

    await harness.coordinator.dispose();
  });

  it("quarantines aborted worker SAB batches until worker finishes, then reclaims cleanly", async () => {
    vi.spyOn(StudioWasm64DrawingWorkerEngine, "create").mockResolvedValue(createMockDrawingEngine());
    vi.stubGlobal("crossOriginIsolated", true);

    const deferredMailboxes: Array<() => void> = [];
    const dispatchedFences: Array<{ readonly fenceSab: SharedArrayBuffer; readonly fenceSlot: number }> = [];
    const observedOffsets: number[] = [];
    const coordinator = new StudioWasm64WorkerCoordinator({
      workerFactory: () => {
        const scope: StudioWasm64WorkerHostScope = {
          onmessage: null,
          postMessage(message: StudioWasm64WorkerResponseMessage) {
            queueMicrotask(() => worker.onmessage?.({ data: message }));
          },
        };
        const host = attachStudioWasm64OffloadWorkerHost(scope);
        const worker: StudioWasm64WorkerLike = {
          onmessage: null,
          onerror: null,
          postMessage(message) {
            if ("fence" in message && message.fence) dispatchedFences.push(message.fence);
            if ("rgbaRegion" in message) observedOffsets.push(message.rgbaRegion.offset);
            if ("dstRegion" in message) observedOffsets.push(message.dstRegion.offset);
            if (message.type === "studio-wasm64/init-drawing") {
              queueMicrotask(() => scope.onmessage?.({ data: message }));
              return;
            }
            deferredMailboxes.push(() => scope.onmessage?.({ data: message }));
          },
          terminate() {
            host.dispose();
          },
        };
        return worker;
      },
    });

    const sabSlab = new StudioWasm64SabPixelSlab(4096);
    await coordinator.initDrawingLane(DUMMY_SOURCES);
    const ac = new AbortController();
    const abortedPromise = offloadCanvasGaussianBlurFilter(
      { frame: { data: new Uint8ClampedArray(64).fill(1), width: 4, height: 4 }, sigma: 1 },
      { coordinator, signal: ac.signal, sabSlab },
    );
    await vi.waitFor(() => expect(deferredMailboxes.length).toBeGreaterThanOrEqual(1));
    ac.abort();
    await expect(abortedPromise).rejects.toThrow();
    expect(sabSlab.telemetry().quarantinedLeaseCount).toBe(1);
    expect(isSabFenceInUse(dispatchedFences[0])).toBe(true);

    const secondPromise = offloadCanvasTileDirtyRectComposite(
      {
        dstTile: { data: new Uint8ClampedArray(64).fill(2), width: 4, height: 4 },
        srcTile: { data: new Uint8ClampedArray(64).fill(3), width: 4, height: 4 },
        dirtyX: 0,
        dirtyY: 0,
        dirtyWidth: 4,
        dirtyHeight: 4,
      },
      { coordinator, sabSlab },
    );
    await vi.waitFor(() => expect(observedOffsets.length).toBe(2));
    expect(observedOffsets[1]).toBeGreaterThanOrEqual(observedOffsets[0]! + 64);

    while (deferredMailboxes.length > 0) deferredMailboxes.shift()?.();
    await secondPromise;
    await vi.waitFor(() => expect(isSabFenceInUse(dispatchedFences[0])).toBe(false));
    expect(sabSlab.reclaimQuarantined()).toBe(1);
    expect(sabSlab.telemetry().quarantinedLeaseCount).toBe(0);
    await coordinator.dispose();
  });

  it("settles SAB fence immediately when worker postMessage throws before execution", async () => {
    vi.stubGlobal("crossOriginIsolated", true);
    let dispatchedFence: { readonly fenceSab: SharedArrayBuffer; readonly fenceSlot: number } | undefined;
    const coordinator = new StudioWasm64WorkerCoordinator({
      workerFactory: () => {
        const worker: StudioWasm64WorkerLike = {
          onmessage: null,
          onerror: null,
          postMessage(message) {
            if ("fence" in message && message.fence) dispatchedFence = message.fence;
            throw new Error("worker channel broken");
          },
          terminate() {},
        };
        queueMicrotask(() => {
          worker.onmessage?.({ data: { type: "studio-wasm64/ready", version: 1 } });
        });
        return worker;
      },
    });
    const sabSlab = new StudioWasm64SabPixelSlab(1024);
    await expect(
      offloadCanvasGaussianBlurFilter(
        { frame: { data: new Uint8ClampedArray(16).fill(5), width: 2, height: 2 }, sigma: 1 },
        { coordinator, sabSlab },
      ),
    ).rejects.toThrow("worker channel broken");

    expect(dispatchedFence).toBeDefined();
    expect(isSabFenceInUse(dispatchedFence)).toBe(false);
    expect(sabSlab.telemetry().quarantinedLeaseCount).toBe(0);
    expect(sabSlab.telemetry().activeLeaseCount).toBe(0);
    await coordinator.dispose();
  });
});
