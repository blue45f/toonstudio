import { describe, expect, it, vi } from "vitest";
import {
  PACKED_DAB_STRIDE_F32,
  StudioPackedDabPipeline,
  StudioPackedDabSpscRing,
  probeStudioWasmCapabilities,
} from "./studio-packed-dab-spsc-ring";
import { createStudioWebGpuMediaDabBackend } from "./studio-webgpu-media-dab-wgsl";

describe("studio-packed-dab-spsc-ring", () => {
  it("probes real V8 WASM SIMD128 and Memory64 capabilities and keeps wasm32-simd128 as hot-path default", () => {
    const caps = probeStudioWasmCapabilities();
    expect(caps.wasm).toBe(true);
    expect(caps.simd128).toBe(true);
    expect(caps.recommendedHotPathTarget).toBe("wasm32-simd128");
    expect(typeof caps.memory64).toBe("boolean");
  });

  it("handles SPSC ring push, wrap-around, zero-copy peekContiguousSubarray, drainInto, and overflow drops", () => {
    const ring = new StudioPackedDabSpscRing(4, true); // power-of-2 capacity = 4
    expect(ring.capacityDabs).toBe(4);
    expect(ring.pushDab(1, 2, 3, 0.5, 0.1, -0.1, 0.25, 10)).toBe(true);
    expect(ring.pushDab(10, 20, 4, 0.6, 0.2, -0.2, 0.5, 11)).toBe(true);
    expect(ring.pushDab(100, 200, 5, 0.7, 0.3, -0.3, 0.75, 12)).toBe(true);
    expect(ring.pushDab(1000, 2000, 6, 0.8, 0.4, -0.4, 1.0, 13)).toBe(true);
    expect(ring.pushDab(9, 9, 9, 0.9, 0, 0, 0, 14)).toBe(false);
    expect(ring.getStats().droppedDabs).toBe(1);

    const out = new Float32Array(2 * PACKED_DAB_STRIDE_F32);
    expect(ring.drainInto(out, 2)).toBe(2);
    expect(out[0]).toBe(1);
    expect(out[PACKED_DAB_STRIDE_F32]).toBe(10);

    // Push 2 more to force wrap-around across the ring boundary
    expect(ring.pushDab(50, 60, 7, 0.9, 0, 0, 0.1, 15)).toBe(true);
    expect(ring.pushDab(70, 80, 8, 1.0, 0, 0, 0.2, 16)).toBe(true);
    expect(ring.available()).toBe(4);

    // First contiguous slice ends at slot 3 (count=2), second wraps to slot 0 (count=2)
    const first = ring.peekContiguousSubarray();
    expect(first.count).toBe(2);
    expect(first.slice[0]).toBe(100);
    ring.consume(first.count);

    const second = ring.peekContiguousSubarray();
    expect(second.count).toBe(2);
    expect(second.slice[0]).toBe(50);
    ring.consume(second.count);
    expect(ring.available()).toBe(0);

    ring.reset();
    expect(ring.getStats().droppedDabs).toBe(0);
  });

  it("filters jitter via isotropic 1-Euro, emits spaced packed dabs, and tracks sparse 256x256 dirty tiles", () => {
    const ring = new StudioPackedDabSpscRing(1024);
    const pipeline = new StudioPackedDabPipeline({
      baseRadius: 10,
      spacingRatio: 0.25,
      subdivisionsPerSpan: 4,
    });
    pipeline.reset();

    let rawEnergy = 0;
    let prevRawY = 128;
    for (let i = 0; i < 64; i += 1) {
      const jitter = i % 2 === 0 ? 2.0 : -2.0;
      const rx = 32 + i * 8;
      const ry = 128 + jitter;
      if (i > 0) rawEnergy += Math.abs(ry - prevRawY);
      prevRawY = ry;
      pipeline.pushPoint(rx, ry, 0.4 + 0.008 * i, 0.1, -0.1, 0.004, ring);
    }

    const totalDabs = ring.available();
    expect(totalDabs).toBeGreaterThan(20);
    expect(pipeline.dirty.hasDirty).toBe(true);
    expect(pipeline.dirty.minTx).toBe(0);
    expect(pipeline.dirty.maxTx).toBeGreaterThanOrEqual(1);
    expect(pipeline.dirty.dirtyCount).toBeGreaterThanOrEqual(2);

    const drained = new Float32Array(totalDabs * PACKED_DAB_STRIDE_F32);
    expect(ring.drainInto(drained, totalDabs)).toBe(totalDabs);
    let filtEnergy = 0;
    for (let i = 1; i < totalDabs; i += 1) {
      const dy = drained[i * PACKED_DAB_STRIDE_F32 + 1] - drained[(i - 1) * PACKED_DAB_STRIDE_F32 + 1];
      filtEnergy += Math.abs(dy);
    }
    expect(filtEnergy).toBeLessThan(rawEnergy * 0.45);
  });

  it("flushes SPSC ring straight to WebGPU queue.writeBuffer with zero buffer churn and clean dispose", () => {
    const destroy = vi.fn();
    const writeBuffer = vi.fn();
    const createBuffer = vi.fn(() => ({ destroy }));
    const mockDevice = {
      createShaderModule: vi.fn(() => ({})),
      createRenderPipeline: vi.fn(() => ({})),
      createBuffer,
      queue: { writeBuffer },
    } as unknown as GPUDevice;

    const backend = createStudioWebGpuMediaDabBackend(mockDevice, "rgba16float");
    const ring = new StudioPackedDabSpscRing(16, true);
    const pipeline = new StudioPackedDabPipeline({ baseRadius: 12, spacingRatio: 0.25 });
    pipeline.reset();
    for (let i = 0; i < 8; i += 1) {
      pipeline.pushPoint(i * 20, 100 + i * 2, 0.8, 0.1, 0, 0.008, ring);
    }

    const expectedDabs = ring.available();
    expect(expectedDabs).toBeGreaterThan(0);

    const flushed = backend.flushPackedDabRing("oil-impasto", ring, 1024, 1024, 1, 1, 77);
    expect(flushed).toBe(expectedDabs);
    expect(backend.lastUploadedDabCount).toBe(expectedDabs);
    expect(ring.available()).toBe(0);
    expect(createBuffer).toHaveBeenCalledTimes(1);
    expect(writeBuffer).toHaveBeenCalledTimes(1);
    expect(writeBuffer.mock.calls[0]?.[4]).toBe(expectedDabs * PACKED_DAB_STRIDE_F32 * 4);

    // Second flush reuses the exact same GPU storage buffer (0 new allocations).
    pipeline.pushPoint(200, 140, 0.9, 0.1, 0, 0.008, ring);
    const flushed2 = backend.flushPackedDabRing("oil-impasto", ring, 1024, 1024, 1, 1, 77);
    expect(flushed2).toBeGreaterThan(0);
    expect(createBuffer).toHaveBeenCalledTimes(1);

    backend.dispose();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(backend.active).toBe(false);
  });
});
