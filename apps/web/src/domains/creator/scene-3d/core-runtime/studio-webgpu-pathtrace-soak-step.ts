import { buildStudioPathtraceBvh } from "../../studio-pathtrace-bvh";
import { createStudioPathtraceContext } from "../../studio-pathtrace-integrator";
import {
  appendStudioPathtraceTriangles, createStudioPathtraceMaterial, createStudioPathtraceSceneBuilder, finalizeStudioPathtraceScene,
} from "../../studio-pathtrace-scene";
import { STUDIO_PATHTRACE_SHADER } from "../../studio-pathtrace-wgsl";
import { renderStudioPathtraceGpu } from "../studio-pathtrace-gpu-renderer";
import {
  getOrCreateStudioWebGpuComputeDevicePool, isStudioWebGpuDeviceLost,
  readbackWebGpuBufferBytes, resolveStudioWebGpuBufferUsage, writeAlignedWebGpuBuffer,
  type StudioWebGpuPoolBufferLike, type StudioWebGpuPooledBufferLease,
} from "./studio-webgpu-compute-device-pool";

import type {
  StudioWebGpuPathtraceSoakOptions, StudioWebGpuSoakBufferLike, StudioWebGpuSoakFrameStep,
} from "./studio-webgpu-soak-and-loss-harness";

/** 장면과 BVH는 한 번 만들고 프레임마다 현재 디바이스의 풀에서 버퍼를 빌린다. */
export function buildPathtraceSoakStep(options: StudioWebGpuPathtraceSoakOptions): StudioWebGpuSoakFrameStep {
  const width = options.width ?? 16;
  const height = options.height ?? 16;
  const samplesPerPixel = options.samplesPerPixel ?? 2;
  const samplesPerBatch = options.samplesPerBatch ?? samplesPerPixel;
  const builder = createStudioPathtraceSceneBuilder();
  appendStudioPathtraceTriangles(
    builder,
    [-2, 0, -2, 2, 0, -2, 2, 0, 2, -2, 0, 2],
    [0, 1, 2, 0, 2, 3],
    0,
  );
  const scene = finalizeStudioPathtraceScene(builder, {
    materials: [createStudioPathtraceMaterial({ baseColorLinear: [0.75, 0.75, 0.75], roughness: 1, metallic: 0, ior: 1 })],
    lights: [{ kind: "point", positionWorld: [0, 2, 0], intensityLinear: [8, 8, 8], radius: 0 }],
    environment: { kind: "constant", radianceLinear: [0.2, 0.2, 0.2] },
    camera: { position: [0, 1.5, 3], target: [0, 0, 0], up: [0, 1, 0], fovYRadians: Math.PI / 4 },
  });
  const bvh = buildStudioPathtraceBvh(scene.positions, scene.indices);
  const ctx = createStudioPathtraceContext({ scene, bvh, width, height, options: { samplesPerPixel } });
  const usage = resolveStudioWebGpuBufferUsage();
  const shader = STUDIO_PATHTRACE_SHADER;

  return {
    name: `pathtrace-${width}x${height}-${samplesPerPixel}spp`,
    async run({ device }) {
      const pool = getOrCreateStudioWebGpuComputeDevicePool(device);
      const leases: StudioWebGpuPooledBufferLease<StudioWebGpuPoolBufferLike>[] = [];
      const track = (lease: StudioWebGpuPooledBufferLease<StudioWebGpuPoolBufferLike>): GPUBuffer => {
        leases.push(lease);
        return lease.buffer as unknown as GPUBuffer;
      };
      const acquired = await pool.acquirePipeline(device, `${shader.shaderId}::${shader.entryPoint}`, {
        wgsl: shader.wgsl,
        entryPoint: shader.entryPoint,
        label: "soak-pathtrace",
        shaderKey: shader.shaderId,
      });
      const runtime = {
        device: device as unknown as GPUDevice,
        get lost() { return isStudioWebGpuDeviceLost(device); },
        getComputePipeline: () => acquired.pipeline as unknown as GPUComputePipeline,
        createStorageBuffer(data: ArrayBufferView, label?: string) {
          const lease = pool.acquireBuffer(device, usage.STORAGE | usage.COPY_DST, Math.max(4, data.byteLength), label ?? "pt-storage");
          writeAlignedWebGpuBuffer(device.queue as unknown as Parameters<typeof writeAlignedWebGpuBuffer>[0], lease.buffer, data);
          return track(lease);
        },
        createAccumBuffer(byteLength: number, label?: string) {
          return track(pool.acquireBuffer(device, usage.STORAGE | usage.COPY_SRC | usage.COPY_DST, Math.max(4, byteLength), label ?? "pt-accum"));
        },
        createUniformBuffer(uniform: ArrayBuffer, label?: string) {
          const lease = pool.acquireBuffer(device, usage.UNIFORM | usage.COPY_DST, Math.max(16, uniform.byteLength), label ?? "pt-uniform");
          writeAlignedWebGpuBuffer(device.queue as unknown as Parameters<typeof writeAlignedWebGpuBuffer>[0], lease.buffer, uniform);
          return track(lease);
        },
        writeUniform(target: GPUBuffer, uniform: ArrayBuffer) {
          writeAlignedWebGpuBuffer(device.queue as unknown as Parameters<typeof writeAlignedWebGpuBuffer>[0], target as unknown as StudioWebGpuPoolBufferLike, uniform);
        },
        async readbackFloats(source: GPUBuffer, floatCount: number) {
          const byteLength = Math.max(4, floatCount * 4);
          const staging = pool.acquireBuffer(device, usage.MAP_READ | usage.COPY_DST, byteLength, "pt-readback");
          try {
            const encoder = device.createCommandEncoder({ label: "soak-pt-readback" });
            encoder.copyBufferToBuffer(source as unknown as StudioWebGpuSoakBufferLike, 0, staging.buffer as StudioWebGpuSoakBufferLike, 0, byteLength);
            device.queue.submit([encoder.finish()]);
            const raw = await readbackWebGpuBufferBytes(staging.buffer, byteLength, usage.MAP_MODE_READ);
            return new Float32Array(raw.buffer, raw.byteOffset, floatCount);
          } finally {
            staging.release(isStudioWebGpuDeviceLost(device));
          }
        },
        dispose() { /* 풀과 디바이스 수명은 하네스가 소유한다. */ },
      };
      let failed = false;
      try {
        const res = await renderStudioPathtraceGpu(ctx, {
          runtime,
          samplesPerPixel,
          samplesPerBatch,
          disposeBuffers: false,
        });
        if (res.status !== "completed") throw new Error(`pathtrace 실패: ${res.reason}`);
        if (res.autoFallbackOccurred) throw new Error("pathtrace ADR-0018 자동 폴백 위반");
      } catch (err) {
        failed = true;
        throw err;
      } finally {
        for (const lease of leases) lease.release(failed || isStudioWebGpuDeviceLost(device));
      }
    },
  };
}
