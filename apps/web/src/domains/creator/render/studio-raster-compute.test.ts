import { afterEach, describe, expect, it, vi } from "vitest";

import { GpuReadback } from "./studio-gpu-readback";
import { StudioRasterCompute } from "./studio-raster-compute";
import { rasterPipeline, scheduleRasterPrewarm } from "./studio-raster-pipelines";
import { RasterSnapshots } from "./studio-raster-snapshots";

const revision = { documentId: "page", layerId: "ink", revision: "a", engineEpoch: 1 };
function harness() {
  vi.stubGlobal("GPUTextureUsage", { COPY_SRC: 1, COPY_DST: 2, STORAGE_BINDING: 8, TEXTURE_BINDING: 4 });
  vi.stubGlobal("GPUBufferUsage", { MAP_READ: 1, COPY_DST: 8, STORAGE: 128, UNIFORM: 64 });
  vi.stubGlobal("GPUMapMode", { READ: 1 });
  const idle: IdleRequestCallback[] = [];
  vi.stubGlobal("requestIdleCallback", (fn: IdleRequestCallback) => idle.push(fn));
  vi.stubGlobal("cancelIdleCallback", vi.fn());
  const { promise: lost, resolve: lose } = Promise.withResolvers<void>();
  const mapAsync = vi.fn(async () => undefined);
  const unmap = vi.fn();
  const data = new Uint8Array(512);
  data.set([1, 2, 3, 4]);
  data.set([5, 6, 7, 8], 256);
  const dispatch = vi.fn();
  const submit = vi.fn();
  const createShaderModule = vi.fn(() => ({}));
  const compile = vi.fn(async () => ({ getBindGroupLayout: () => ({}) }));
  const device = {
    limits: { maxBufferSize: 4096, maxStorageBufferBindingSize: 2048, maxTextureDimension2D: 512 },
    lost, queue: { writeBuffer: vi.fn(), writeTexture: vi.fn(), submit },
    createShaderModule, createComputePipelineAsync: compile, createRenderPipelineAsync: compile,
    createTexture: ({ size }: GPUTextureDescriptor) => ({
      ...size, usage: 1, format: "rgba8unorm", sampleCount: 1, createView: () => ({}), destroy: vi.fn(),
    }),
    createBuffer: ({ size }: GPUBufferDescriptor) => ({
      size, mapAsync, unmap, mapState: "mapped", getMappedRange: () => data.buffer, destroy: vi.fn(),
    }),
    createBindGroup: vi.fn(),
    createCommandEncoder: () => ({
      copyTextureToBuffer: vi.fn(), finish: () => ({}),
      beginComputePass: () => ({ setPipeline: vi.fn(), setBindGroup: vi.fn(), dispatchWorkgroups: dispatch, end: vi.fn() }),
    }),
  } as unknown as GPUDevice;
  return { device, idle, compile, createShaderModule, mapAsync, dispatch, lose, unmap, data, submit };
}

afterEach(() => vi.unstubAllGlobals());

describe("워커 GPU 타일", () => {
  it("유휴 시간에만 예열하며 선택 모듈과 요청 중인 PSO를 중복 생성하지 않는다", async () => {
    const { device, idle, compile, createShaderModule, lose } = harness();
    const state = scheduleRasterPrewarm(device);
    expect(scheduleRasterPrewarm(device)).toBe(state);
    expect(compile).not.toHaveBeenCalled();
    for (let step = 0; step < 8; step += 1) {
      const callback = idle.shift();
      if (!callback) throw new Error("missing-idle-callback");
      callback({ didTimeout: false, timeRemaining: () => 5 });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(state.idle.getSnapshot().readyCount).toBe(8);
    expect(createShaderModule).toHaveBeenCalledTimes(6);
    expect(await rasterPipeline(device, "composite")).toBe(await rasterPipeline(device, "composite"));
    expect(compile).toHaveBeenCalledTimes(8);
    lose();
    await Promise.resolve();
    await expect(rasterPipeline(device, "composite")).rejects.toThrow("engine-lost");
  });

  it("불변 타일은 마지막 대여권 반환 시 한 번만 해제한다", () => {
    const snapshots = new RasterSnapshots();
    const destroy = vi.fn();
    const source = snapshots.publish(revision, { destroy } as unknown as GPUTexture);
    const history = snapshots.retainReadbackSnapshot(source);
    snapshots.release(source);
    snapshots.release(source);
    expect(destroy).not.toHaveBeenCalled();
    expect(() => snapshots.resolve({ ...history, engineEpoch: 2 })).toThrow("stale-raster-snapshot");
    snapshots.release(history);
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("연속 마스크 3패스와 알파 잠금 1패스는 CPU 매핑 없이 끝나고 명시적 읽기만 매핑한다", async () => {
    const { device, dispatch, mapAsync, submit } = harness();
    const runtime = new StudioRasterCompute(device);
    const upload = await runtime.execute({ type: "upload", revision, width: 9, height: 2 }, new Uint8Array(72));
    if (upload.type !== "retained") throw new Error("missing-tile");
    const source = upload.snapshot;
    const mask = await runtime.execute({ type: "wand", source, seedX: 1, seedY: 0, tolerance: 32, contiguous: true });
    if (mask.type !== "retained") throw new Error("missing-mask");
    const result = await runtime.execute({ type: "restore-brush", current: source, source, weight: mask.snapshot,
      revision: "b", opacity: 0.5, alphaLocked: true });
    expect(result).toMatchObject({ snapshot: { revision: "b" } });
    expect(dispatch).toHaveBeenCalledTimes(4);
    expect(dispatch).toHaveBeenCalledWith(2, 1);
    expect(submit).toHaveBeenCalledTimes(2);
    expect(mapAsync).not.toHaveBeenCalled();
    await runtime.execute({ type: "read-rgba", source, rect: { x: 0, y: 0, w: 1, h: 2 } });
    expect(mapAsync).toHaveBeenCalledOnce();
    runtime.dispose();
  });

  it("행 패딩을 제거하고 매핑 수명과 독립적인 영역만 반환한다", async () => {
    const { device, data, unmap } = harness();
    const reader = new GpuReadback(device);
    const texture = device.createTexture({ size: { width: 1, height: 2 }, usage: 1, format: "rgba8unorm" });
    const signal = new AbortController().signal;
    const rect = { x: 0, y: 0, w: 1, h: 2 };
    const first = reader.readRgba(texture, rect, signal);
    await expect(reader.readRgba(texture, rect, signal)).rejects.toThrow("readback-slot-busy");
    const bytes = await first;
    data.fill(0);
    expect([...bytes]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(unmap).toHaveBeenCalledOnce();
    await expect(reader.readRgba(texture, { ...rect, x: 1 }, signal)).rejects.toThrow("invalid-readback-region");
    reader.dispose();
  });
});
