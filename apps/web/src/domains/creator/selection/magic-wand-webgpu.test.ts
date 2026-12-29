import { afterEach, describe, expect, it, vi } from "vitest";

import { scanMagicWandRegionFromImageData } from "../studio-magic-wand";
import { scanFloodRegionMask } from "../workspace/flood-fill";
import {
  runStudioMagicWandWebGpu,
  type StudioMagicWandRasterClientLike,
} from "./magic-wand-webgpu";

import type { RasterReply, RasterRequest, SnapshotRef } from "../render/studio-raster-protocol";

function makeTestImage(): Uint8ClampedArray {
  // 8x6: left 5x6 block is light blue, right 3x6 is dark red (clear contiguous edge).
  const w = 8;
  const h = 6;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const off = (y * w + x) * 4;
      if (x < 5) {
        data[off] = 40;
        data[off + 1] = 180;
        data[off + 2] = 240;
        data[off + 3] = 255;
      } else {
        data[off] = 160;
        data[off + 1] = 20;
        data[off + 2] = 20;
        data[off + 3] = 255;
      }
    }
  }
  return data;
}

function createMockRasterClient(options?: {
  failAt?: RasterRequest["type"];
  badReplyAt?: RasterRequest["type"];
  badStripLength?: boolean;
}) {
  const calls: RasterRequest[] = [];
  let disposed = false;
  let uploadedBytes: Uint8Array<ArrayBuffer> = new Uint8Array(0);
  let width = 0;
  let height = 0;
  let mask: Uint8Array<ArrayBufferLike> = new Uint8Array(0);

  const client: StudioMagicWandRasterClientLike = {
    async run(payload: RasterRequest, binaryBytes?: Uint8Array): Promise<RasterReply> {
      calls.push(payload);
      if (options?.failAt === payload.type) {
        throw new Error(`gpu-failure-${payload.type}`);
      }
      if (options?.badReplyAt === payload.type) {
        return { type: "released" };
      }
      switch (payload.type) {
        case "upload": {
          width = payload.width;
          height = payload.height;
          uploadedBytes = binaryBytes ? new Uint8Array(binaryBytes) : new Uint8Array(0);
          const snapshot: SnapshotRef = { ...payload.revision, leaseId: "src-1" };
          return { type: "retained", snapshot };
        }
        case "wand": {
          mask = scanFloodRegionMask(
            new Uint8ClampedArray(uploadedBytes),
            width,
            height,
            payload.seedX,
            payload.seedY,
            payload.tolerance,
          );
          const snapshot: SnapshotRef = { ...payload.source, leaseId: "mask-1" };
          return { type: "retained", snapshot };
        }
        case "read-rgba": {
          const { x, y, w, h } = payload.rect;
          if (options?.badStripLength) {
            return { type: "rgba", bytes: new Uint8Array(4) };
          }
          const bytes = new Uint8Array(w * h * 4);
          for (let row = 0; row < h; row += 1) {
            for (let col = 0; col < w; col += 1) {
              const selected = mask[(y + row) * width + (x + col)] === 1 ? 255 : 0;
              const off = (row * w + col) * 4;
              bytes[off] = selected;
              bytes[off + 1] = selected;
              bytes[off + 2] = selected;
              bytes[off + 3] = selected;
            }
          }
          return { type: "rgba", bytes };
        }
        case "release":
          return { type: "released" };
        case "retain":
          return { type: "retained", snapshot: payload.source };
        case "restore-brush":
          throw new Error("unexpected-restore-brush");
      }
    },
    dispose() {
      disposed = true;
    },
  };
  return {
    client,
    calls,
    isDisposed: () => disposed,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("runStudioMagicWandWebGpu", () => {
  it("runs upload -> wand -> read-rgba -> release -> dispose and matches CPU contour output", async () => {
    const data = makeTestImage();
    const snapshot = data.slice();
    const mock = createMockRasterClient();

    const region = await runStudioMagicWandWebGpu(
      { data, w: 8, h: 6, startX: 1, startY: 2, tolerance: 16, contiguous: true },
      { clientFactory: () => mock.client },
    );

    const expected = scanMagicWandRegionFromImageData(snapshot, 8, 6, 1, 2, 16);
    expect(region).toEqual(expected);
    // Original buffer must remain untouched and undetached.
    expect(Array.from(data)).toEqual(Array.from(snapshot));
    expect(mock.calls.map((c) => c.type)).toEqual([
      "upload",
      "wand",
      "read-rgba",
      "release",
      "release",
    ]);
    expect(mock.isDisposed()).toBe(true);
  });

  it("reads oversized masks across multiple strips without losing boundary rows", async () => {
    const data = makeTestImage();
    const mock = createMockRasterClient();

    // Force 1 row per strip (pitch for width=8 is 256 bytes).
    const region = await runStudioMagicWandWebGpu(
      { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16 },
      { clientFactory: () => mock.client, maxReadbackBytes: 256 },
    );

    const readCalls = mock.calls.filter((c) => c.type === "read-rgba");
    expect(readCalls).toHaveLength(6);
    expect(region).toEqual(scanMagicWandRegionFromImageData(data, 8, 6, 0, 0, 16));
    expect(mock.isDisposed()).toBe(true);
  });

  it("rejects contiguous=false, closeGapRadius > 0, invalid maxReadbackBytes, and unavailable Worker visibly without CPU fallback", async () => {
    const data = makeTestImage();
    const factory = vi.fn(() => createMockRasterClient().client);

    await expect(runStudioMagicWandWebGpu(
      { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16, contiguous: false },
      { clientFactory: factory },
    )).rejects.toBeInstanceOf(RangeError);
    expect(factory).not.toHaveBeenCalled();

    await expect(runStudioMagicWandWebGpu(
      { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16, closeGapRadius: 2 },
      { clientFactory: factory },
    )).rejects.toMatchObject({ name: "StudioMagicWandWebGpuError" });
    expect(factory).not.toHaveBeenCalled();

    for (const badBytes of [0, -1, 255, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(runStudioMagicWandWebGpu(
        { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16 },
        { clientFactory: factory, maxReadbackBytes: badBytes },
      )).rejects.toBeInstanceOf(RangeError);
    }
    expect(factory).not.toHaveBeenCalled();

    vi.stubGlobal("Worker", undefined);
    await expect(runStudioMagicWandWebGpu(
      { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16 },
    )).rejects.toMatchObject({ name: "StudioMagicWandWebGpuError" });
  });

  it("skips release RPC on fatal worker/device-lost errors and rejects immediately on mid-flight abort", async () => {
    const data = makeTestImage();

    for (const fatalMessage of ["device-lost during wand", "Worker slot error"]) {
      const calls: RasterRequest[] = [];
      let disposed = false;
      const client: StudioMagicWandRasterClientLike = {
        async run(payload) {
          calls.push(payload);
          if (payload.type === "upload") {
            return { type: "retained", snapshot: { ...payload.revision, leaseId: "src-1" } };
          }
          throw new Error(fatalMessage);
        },
        dispose() {
          disposed = true;
        },
      };
      await expect(runStudioMagicWandWebGpu(
        { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16 },
        { clientFactory: () => client },
      )).rejects.toThrow(fatalMessage);
      expect(calls.filter((c) => c.type === "release")).toHaveLength(0);
      expect(disposed).toBe(true);
    }

    // Mid-flight AbortSignal must reject immediately and dispose without calling release.
    const controller = new AbortController();
    const calls: RasterRequest[] = [];
    let disposed = false;
    const pendingWand = new Promise<RasterReply>(() => undefined);
    const client: StudioMagicWandRasterClientLike = {
      async run(payload) {
        calls.push(payload);
        if (payload.type === "upload") {
          return { type: "retained", snapshot: { ...payload.revision, leaseId: "src-1" } };
        }
        return pendingWand;
      },
      dispose() {
        disposed = true;
      },
    };
    const runPromise = runStudioMagicWandWebGpu(
      { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16 },
      { clientFactory: () => client, signal: controller.signal },
    );
    await Promise.resolve();
    await Promise.resolve();
    controller.abort();
    await expect(runPromise).rejects.toMatchObject({ name: "AbortError" });
    expect(calls.filter((c) => c.type === "release")).toHaveLength(0);
    expect(disposed).toBe(true);
  });

  it("cancels during a pending snapshot release instead of hanging or returning an obsolete selection", async () => {
    const data = makeTestImage();
    const mock = createMockRasterClient();
    const controller = new AbortController();
    const releaseStarted = Promise.withResolvers<void>();
    let releaseCalls = 0;
    const client: StudioMagicWandRasterClientLike = {
      async run(payload, bytes) {
        if (payload.type === "release") {
          releaseCalls += 1;
          releaseStarted.resolve();
          return new Promise<RasterReply>(() => undefined);
        }
        return mock.client.run(payload, bytes);
      },
      dispose: () => mock.client.dispose(),
    };
    const pending = runStudioMagicWandWebGpu(
      { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16 },
      { clientFactory: () => client, signal: controller.signal },
    );
    await releaseStarted.promise;
    const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await rejection;
    expect(releaseCalls).toBe(1);
    expect(mock.isDisposed()).toBe(true);
  });

  it("propagates GPU compute and readback errors visibly while releasing snapshots and disposing", async () => {
    const data = makeTestImage();

    const wandFail = createMockRasterClient({ failAt: "wand" });
    await expect(runStudioMagicWandWebGpu(
      { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16 },
      { clientFactory: () => wandFail.client },
    )).rejects.toThrow("gpu-failure-wand");
    expect(wandFail.calls.filter((c) => c.type === "release")).toHaveLength(1);
    expect(wandFail.isDisposed()).toBe(true);

    const badStrip = createMockRasterClient({ badStripLength: true });
    await expect(runStudioMagicWandWebGpu(
      { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16 },
      { clientFactory: () => badStrip.client },
    )).rejects.toMatchObject({ name: "StudioMagicWandWebGpuError" });
    expect(badStrip.calls.filter((c) => c.type === "release")).toHaveLength(2);
    expect(badStrip.isDisposed()).toBe(true);

    const badReply = createMockRasterClient({ badReplyAt: "wand" });
    await expect(runStudioMagicWandWebGpu(
      { data, w: 8, h: 6, startX: 0, startY: 0, tolerance: 16 },
      { clientFactory: () => badReply.client },
    )).rejects.toMatchObject({ name: "StudioMagicWandWebGpuError" });
    expect(badReply.isDisposed()).toBe(true);
  });

  it("magicWandScanFromImage rejects contiguous=false on cpu-worker and rejects webgpu failures without calling cpu-worker", async () => {
    const runCpuWorker = vi.fn();
    vi.doMock("../workspace/flood-fill", () => ({
      loadFloodFillSourceImage: async () => ({ naturalWidth: 4, naturalHeight: 4, width: 4, height: 4 }),
    }));
    vi.doMock("./magic-wand-worker-client", () => ({
      runStudioMagicWandWorker: runCpuWorker,
    }));
    vi.doMock("./magic-wand-webgpu", () => ({
      runStudioMagicWandWebGpu: vi.fn(async () => {
        const err = new Error("webgpu-device-unavailable");
        err.name = "StudioMagicWandWebGpuError";
        throw err;
      }),
    }));

    const { magicWandScanFromImage } = await import("../studio-magic-wand-browser");
    const boundary = async () => makeTestImage().subarray(0, 4 * 4 * 4);

    await expect(magicWandScanFromImage("data:image/png;base64,xx", 0.25, 0.25, 16, {
      backend: "cpu-worker",
      contiguous: false,
      drawBoundary: boundary,
    })).rejects.toBeInstanceOf(RangeError);
    expect(runCpuWorker).not.toHaveBeenCalled();

    await expect(magicWandScanFromImage("data:image/png;base64,xx", 0.25, 0.25, 16, {
      backend: "webgpu",
      drawBoundary: boundary,
    })).rejects.toMatchObject({
      name: "StudioMagicWandWebGpuError",
      message: "webgpu-device-unavailable",
    });
    expect(runCpuWorker).not.toHaveBeenCalled();
  });
});
