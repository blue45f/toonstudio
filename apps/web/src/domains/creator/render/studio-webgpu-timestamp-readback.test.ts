import { afterEach, describe, expect, it, vi } from "vitest";

import {
  adaptLoweredStudioCanonicalBrushWebGpuDabs,
  createStudioEngineWebGpuBrushRuntime,
  type StudioEngineWebGpuBrushFrame,
} from "./studio-engine-webgpu-brush-runtime";

interface Deferred<Value> {
  readonly promise: Promise<Value>;
  readonly resolve: (value: Value) => void;
  readonly reject: (reason?: unknown) => void;
}

function deferred<Value>(): Deferred<Value> {
  let resolve!: (value: Value) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<Value>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeFrame(seq: number, mode: "rebuild" | "append"): StudioEngineWebGpuBrushFrame {
  const adapted = adaptLoweredStudioCanonicalBrushWebGpuDabs(mode, {
    status: "lowered",
    version: 1,
    strokeId: "stroke-ts-1",
    dabs: [
      {
        index: 0,
        stationX: 8,
        stationY: 8,
        x: 8,
        y: 8,
        pressure: 0.7,
        diameter: 4,
        opacity: 0.9,
        flow: 0.8,
        color: { space: "linear-srgb", alphaMode: "straight", components: [0.2, 0.4, 0.8, 1] },
        composite: { porterDuff: "source-over", blendMode: "normal" },
        tip: {
          shape: "ellipse",
          hardness: 0.8,
          edgeSoftness: 0.2,
          roundness: 1,
          angleRadians: 0,
          localToDocument: [2, 0, 0, 2],
        },
      },
    ],
    batches: [
      {
        composite: { porterDuff: "source-over", blendMode: "normal" },
        colorSpace: "linear-srgb",
        firstInstance: 0,
        instanceCount: 1,
      },
    ],
  });
  if (adapted.status !== "ready") throw new Error("plan adaptation failed");
  return {
    requestSequence: seq,
    resizeEpoch: 1,
    rasterRect: { x: 0, y: 0, width: 64, height: 32 },
    update: adapted.plan,
  };
}

interface FakeTsBuffer {
  readonly descriptor: GPUBufferDescriptor;
  readonly destroy: ReturnType<typeof vi.fn>;
  readonly mapAsync: ReturnType<typeof vi.fn>;
  readonly getMappedRange: ReturnType<typeof vi.fn>;
  readonly unmap: ReturnType<typeof vi.fn>;
  pendingMap: Deferred<void> | null;
  ticks: BigUint64Array;
}

function installFakeGpuGlobals(): () => void {
  const prevUsage = Object.getOwnPropertyDescriptor(globalThis, "GPUBufferUsage");
  const prevMapMode = Object.getOwnPropertyDescriptor(globalThis, "GPUMapMode");
  Object.defineProperty(globalThis, "GPUBufferUsage", {
    configurable: true,
    value: { COPY_SRC: 0x04, COPY_DST: 0x08, MAP_READ: 0x01, QUERY_RESOLVE: 0x200 },
  });
  Object.defineProperty(globalThis, "GPUMapMode", {
    configurable: true,
    value: { READ: 0x01 },
  });
  return () => {
    if (prevUsage) Object.defineProperty(globalThis, "GPUBufferUsage", prevUsage);
    else Reflect.deleteProperty(globalThis, "GPUBufferUsage");
    if (prevMapMode) Object.defineProperty(globalThis, "GPUMapMode", prevMapMode);
    else Reflect.deleteProperty(globalThis, "GPUMapMode");
  };
}

function createTimestampHarness(options: {
  readonly includeResolveQuerySet?: boolean;
  readonly fence?: () => Promise<void>;
} = {}) {
  const lost = deferred<GPUDeviceLostInfo>();
  const querySetDestroy = vi.fn();
  const buffers: FakeTsBuffer[] = [];
  const resolveCalls: Array<[GPUQuerySet, number, number, GPUBuffer, number]> = [];
  const copyCalls: Array<[GPUBuffer, number, GPUBuffer, number, number]> = [];
  const context = {
    configure: vi.fn(),
    unconfigure: vi.fn(),
    getCurrentTexture: vi.fn(() => ({ createView: vi.fn(() => ({ canvas: true })) })),
  } as unknown as GPUCanvasContext;
  const surface = {
    width: 64,
    height: 32,
    getContext: vi.fn(() => context),
  };
  const device = {
    lost: lost.promise,
    features: new Set(["timestamp-query"]),
    limits: { maxTextureDimension2D: 8_192 },
    queue: {
      writeBuffer: vi.fn(),
      submit: vi.fn(),
      onSubmittedWorkDone: vi.fn(options.fence ?? (async () => undefined)),
    },
    createQuerySet: vi.fn(() => ({ destroy: querySetDestroy })),
    createShaderModule: vi.fn(() => ({})),
    createBindGroupLayout: vi.fn(() => ({})),
    createPipelineLayout: vi.fn(() => ({})),
    createRenderPipeline: vi.fn(() => ({})),
    createBindGroup: vi.fn(() => ({})),
    createTexture: vi.fn(() => ({
      createView: vi.fn(() => ({})),
      destroy: vi.fn(),
    })),
    createBuffer: vi.fn((descriptor: GPUBufferDescriptor) => {
      const record: FakeTsBuffer = {
        descriptor,
        destroy: vi.fn(),
        ticks: new BigUint64Array(4),
        pendingMap: null,
        mapAsync: vi.fn(() => {
          const d = deferred<void>();
          record.pendingMap = d;
          return d.promise;
        }),
        getMappedRange: vi.fn(() => record.ticks.buffer.slice(0)),
        unmap: vi.fn(),
      };
      buffers.push(record);
      return record as unknown as GPUBuffer;
    }),
    createCommandEncoder: vi.fn(() => {
      const encoder: Record<string, unknown> = {
        beginRenderPass: vi.fn(() => ({
          setPipeline: vi.fn(),
          setVertexBuffer: vi.fn(),
          setBindGroup: vi.fn(),
          draw: vi.fn(),
          end: vi.fn(),
        })),
        finish: vi.fn(() => ({})),
      };
      if (options.includeResolveQuerySet !== false) {
        encoder["resolveQuerySet"] = vi.fn(
          (qs: GPUQuerySet, first: number, count: number, dest: GPUBuffer, offset: number) => {
            if (offset % 256 !== 0) {
              throw new Error(`resolveQuerySet destinationOffset must be 256-byte aligned: ${offset}`);
            }
            resolveCalls.push([qs, first, count, dest, offset]);
          },
        );
        encoder["copyBufferToBuffer"] = vi.fn(
          (src: GPUBuffer, srcOff: number, dst: GPUBuffer, dstOff: number, size: number) => {
            if (srcOff % 4 !== 0 || dstOff % 4 !== 0 || size % 4 !== 0) {
              throw new Error(`copyBufferToBuffer alignment violation: ${srcOff}, ${dstOff}, ${size}`);
            }
            copyCalls.push([src, srcOff, dst, dstOff, size]);
          },
        );
      }
      return encoder;
    }),
    destroy: vi.fn(),
  } as unknown as GPUDevice;

  return { device, context, surface, lost, querySetDestroy, buffers, resolveCalls, copyCalls };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("WebGPU timestamp query lifecycle and double-buffered readback", () => {
  let restoreGlobals: (() => void) | null = null;

  afterEach(() => {
    restoreGlobals?.();
    restoreGlobals = null;
    vi.restoreAllMocks();
  });

  it("destroys timestampQuerySet and readback buffers once on device loss without double-destroy", async () => {
    restoreGlobals = installFakeGpuGlobals();
    const h = createTimestampHarness();
    const created = await createStudioEngineWebGpuBrushRuntime({
      surface: h.surface,
      boundary: { device: h.device, context: h.context, canvasFormat: "bgra8unorm" },
      enableTimestampQuery: true,
    });
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;
    const runtime = created.runtime;

    expect(runtime.stats().timestampQueryActive).toBe(true);
    expect(h.buffers).toHaveLength(3); // 1 resolve + 2 readback slots

    h.lost.resolve({ reason: "unknown", message: "gpu reset" } as GPUDeviceLostInfo);
    await h.lost.promise;
    await flushMicrotasks();

    expect(runtime.stats().status).toBe("device-lost");
    expect(runtime.stats().timestampQueryActive).toBe(false);
    expect(h.querySetDestroy).toHaveBeenCalledTimes(1);
    for (const buf of h.buffers) expect(buf.destroy).toHaveBeenCalledTimes(1);

    runtime.dispose();
    expect(h.querySetDestroy).toHaveBeenCalledTimes(1);
    for (const buf of h.buffers) expect(buf.destroy).toHaveBeenCalledTimes(1);
  });

  it("destroys timestampQuerySet and readback buffers on failClosed()", async () => {
    restoreGlobals = installFakeGpuGlobals();
    const h = createTimestampHarness({
      fence: async () => {
        throw new Error("queue fault");
      },
    });
    const created = await createStudioEngineWebGpuBrushRuntime({
      surface: h.surface,
      boundary: { device: h.device, context: h.context, canvasFormat: "bgra8unorm" },
      enableTimestampQuery: true,
    });
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;
    const runtime = created.runtime;

    await runtime.execute(makeFrame(1, "rebuild"));
    await flushMicrotasks();

    expect(runtime.stats().status).toBe("failed");
    expect(runtime.stats().timestampQueryActive).toBe(false);
    expect(h.querySetDestroy).toHaveBeenCalledTimes(1);
    expect(h.buffers.slice(0, 3).every((buf) => buf.destroy.mock.calls.length === 1)).toBe(true);
  });

  it("double-buffers async pass timings, avoids double-mapping, and handles present-only resolve", async () => {
    restoreGlobals = installFakeGpuGlobals();
    const h = createTimestampHarness();
    const created = await createStudioEngineWebGpuBrushRuntime({
      surface: h.surface,
      boundary: { device: h.device, context: h.context, canvasFormat: "bgra8unorm" },
      maxInFlightSubmissions: 8,
      enableTimestampQuery: true,
    });
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;
    const runtime = created.runtime;

    const readback0 = h.buffers[1]!;
    const readback1 = h.buffers[2]!;
    expect(readback0.descriptor.size).toBe(32);
    expect(readback1.descriptor.size).toBe(32);
    expect(runtime.stats()).toMatchObject({
      lastBrushPassMs: null,
      lastPresentPassMs: null,
    });

    await runtime.execute(makeFrame(1, "rebuild"));
    await runtime.execute(makeFrame(2, "append"));
    // Both ring slots are now in-flight; frame 3 must skip resolve instead of double-mapping.
    await runtime.execute(makeFrame(3, "append"));
    expect(readback0.mapAsync).toHaveBeenCalledTimes(1);
    expect(readback1.mapAsync).toHaveBeenCalledTimes(1);
    expect(h.resolveCalls).toHaveLength(2);

    readback0.ticks.set([BigInt(1_000_000), BigInt(2_500_000), BigInt(3_000_000), BigInt(3_250_000)]);
    readback0.pendingMap!.resolve();
    await flushMicrotasks();

    expect(readback0.unmap).toHaveBeenCalledTimes(1);
    expect(runtime.stats()).toMatchObject({
      lastBrushPassMs: 1.5,
      lastPresentPassMs: 0.25,
    });

    // Trigger a present-only restore pass via predicted scratch discard.
    await runtime.executePredictedScratch(makeFrame(4, "append"));
    expect(h.resolveCalls).toHaveLength(3);
    expect(runtime.discardPredictedScratch()).toBe(true);
    // Slot 1 is still in flight, so discard skips safely until slot 1 settles.
    expect(h.resolveCalls).toHaveLength(3);

    readback1.ticks.set([BigInt(2_000_000), BigInt(3_500_000), BigInt(5_000_000), BigInt(5_750_000)]);
    readback1.pendingMap!.resolve();
    await flushMicrotasks();

    expect(runtime.stats()).toMatchObject({
      lastBrushPassMs: 1.5,
      lastPresentPassMs: 0.75,
    });

    await runtime.executePredictedScratch(makeFrame(5, "append"));
    expect(h.resolveCalls).toHaveLength(4);
    // Slot 0 (written by frame 4) settles before discardPredictedScratch uses slot 0.
    readback0.ticks.set([BigInt(2_000_000), BigInt(3_500_000), BigInt(5_000_000), BigInt(5_250_000)]);
    readback0.pendingMap!.resolve();
    await flushMicrotasks();

    expect(runtime.discardPredictedScratch()).toBe(true);
    expect(h.resolveCalls).toHaveLength(5);
    expect(h.resolveCalls[4]!.slice(1, 3)).toEqual([2, 2]);
    expect(h.resolveCalls[4]![4]).toBe(0);
    expect(h.copyCalls[4]).toEqual([h.buffers[0], 0, readback0, 16, 16]);

    // Present-only resolve must update lastPresentPassMs without clobbering lastBrushPassMs.
    readback0.ticks.set([BigInt(0), BigInt(0), BigInt(6_000_000), BigInt(6_500_000)]);
    readback0.pendingMap!.resolve();
    await flushMicrotasks();
    expect(runtime.stats()).toMatchObject({
      lastBrushPassMs: 1.5,
      lastPresentPassMs: 0.5,
    });

    runtime.dispose();
  });

  it("omits pass timing stats when resolveQuerySet is unavailable on the encoder", async () => {
    restoreGlobals = installFakeGpuGlobals();
    const h = createTimestampHarness({ includeResolveQuerySet: false });
    const created = await createStudioEngineWebGpuBrushRuntime({
      surface: h.surface,
      boundary: { device: h.device, context: h.context, canvasFormat: "bgra8unorm" },
      enableTimestampQuery: true,
    });
    expect(created.status).toBe("ready");
    if (created.status !== "ready") return;
    const runtime = created.runtime;

    await expect(runtime.execute(makeFrame(1, "rebuild"))).resolves.toMatchObject({
      status: "presented",
    });
    const stats = runtime.stats();
    expect("lastBrushPassMs" in stats).toBe(false);
    expect("lastPresentPassMs" in stats).toBe(false);
    runtime.dispose();
  });
});
