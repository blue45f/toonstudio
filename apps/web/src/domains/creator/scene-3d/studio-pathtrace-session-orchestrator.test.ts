import { describe, expect, it } from "vitest";

import { createAreaLightScene } from "./pathtrace-test-scenes";
import { runStudioPathtraceSession } from "./studio-pathtrace-session-orchestrator";
import type { StudioPathtraceGpuRuntime } from "./pathtrace-gpu-runtime";

function createMockPathtraceRuntime(options: { readonly lost?: boolean } = {}): {
  readonly runtime: StudioPathtraceGpuRuntime;
  readonly destroyedBuffers: number[];
  readonly submitCount: () => number;
} {
  let submits = 0;
  let nextBufferId = 1;
  const destroyedBuffers: number[] = [];
  const makeBuffer = (size: number) => {
    const id = nextBufferId++;
    const buf = {
      size,
      destroy: () => { destroyedBuffers.push(id); },
    };
    return buf as unknown as GPUBuffer;
  };
  const runtime: StudioPathtraceGpuRuntime = {
    lost: options.lost === true,
    device: {
      createBindGroup: () => ({} as GPUBindGroup),
      createCommandEncoder: () => ({
        beginComputePass: () => ({
          setPipeline: () => undefined,
          setBindGroup: () => undefined,
          dispatchWorkgroups: () => undefined,
          end: () => undefined,
        }),
        finish: () => ({} as GPUCommandBuffer),
      }),
      queue: {
        submit: () => { submits += 1; },
      },
    } as unknown as GPUDevice,
    getComputePipeline: () => ({ getBindGroupLayout: () => ({} as GPUBindGroupLayout) } as unknown as GPUComputePipeline),
    createStorageBuffer: (data) => makeBuffer(Math.max(4, data.byteLength)),
    createAccumBuffer: (byteLength) => makeBuffer(byteLength),
    createUniformBuffer: (uniform) => makeBuffer(uniform.byteLength),
    writeUniform: () => undefined,
    readbackFloats: async (_source, floatCount) => {
      const out = new Float32Array(floatCount);
      for (let i = 0; i + 3 < floatCount; i += 4) {
        out[i] = 0.8;
        out[i + 1] = 0.6;
        out[i + 2] = 0.4;
        out[i + 3] = 2;
      }
      return out;
    },
    dispose: () => undefined,
  };
  return { runtime, destroyedBuffers, submitCount: () => submits };
}

describe("studio-pathtrace-session-orchestrator", () => {
  it("CPU 백엔드는 배치 양보·진행률·BVH 시간 측정·카메라 오버라이드와 함께 완주한다", async () => {
    const { scene } = createAreaLightScene();
    const originalCamPos = [...scene.camera.position];
    const progress: Array<readonly [number, number]> = [];
    const customCamera = {
      ...scene.camera,
      position: [0, 1.8, 3.8] as const,
    };

    const result = await runStudioPathtraceSession(scene, customCamera, {
      backend: "cpu",
      width: 8,
      height: 8,
      samplesPerPixel: 4,
      samplesPerBatch: 2,
      tileSize: 4,
      toneMap: "aces",
      exposure: 1.1,
      onProgress: (done, total) => progress.push([done, total]),
    });

    expect(result.status).toBe("completed");
    if (result.status !== "completed") return;
    expect(result.backend).toBe("cpu");
    expect(result.autoFallbackOccurred).toBe(false);
    expect(result.samplesPerPixel).toBe(4);
    expect(result.completedSamples).toBe(4);
    expect(result.bvhBuildMs).toBeGreaterThanOrEqual(0);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(result.tileCount).toBe(4);
    expect(result.rgba).toHaveLength(8 * 8 * 4);
    expect(progress).toEqual([[2, 4], [4, 4]]);
    expect(scene.camera.position).toEqual(originalCamPos);
  });

  it("CPU 백엔드는 AbortSignal 중단을 즉시 반영하고 autoFallbackOccurred=false를 유지한다", async () => {
    const { scene } = createAreaLightScene();
    const controller = new AbortController();

    const result = await runStudioPathtraceSession(scene, scene.camera, {
      backend: "cpu",
      width: 8,
      height: 8,
      samplesPerPixel: 4,
      samplesPerBatch: 1,
      signal: controller.signal,
      onProgress: (done) => {
        if (done === 2) controller.abort();
      },
    });

    expect(result.status).toBe("aborted");
    expect(result.backend).toBe("cpu");
    expect(result.completedSamples).toBe(2);
    expect(result.autoFallbackOccurred).toBe(false);
  });

  it("WebGPU 백엔드는 외부 런타임으로 완주하고 버퍼 10개를 회수한다", async () => {
    const { scene } = createAreaLightScene();
    const mock = createMockPathtraceRuntime();

    const result = await runStudioPathtraceSession(scene, scene.camera, {
      backend: "webgpu",
      width: 4,
      height: 4,
      samplesPerPixel: 2,
      samplesPerBatch: 2,
      runtime: mock.runtime,
      toneMap: "reinhard",
    });

    expect(result.status).toBe("completed");
    if (result.status !== "completed") return;
    expect(result.backend).toBe("webgpu");
    expect(result.autoFallbackOccurred).toBe(false);
    expect(result.bvhBuildMs).toBeGreaterThanOrEqual(0);
    expect(result.workgroups?.x).toBeGreaterThan(0);
    expect(mock.submitCount()).toBe(2);
    expect(mock.destroyedBuffers).toHaveLength(10);
    expect(result.rgba).toHaveLength(4 * 4 * 4);
  });

  it("WebGPU 미지원 또는 device-lost 시 CPU 자동 폴백 없이 실패를 반환한다(ADR-0018)", async () => {
    const { scene } = createAreaLightScene();

    const unavailable = await runStudioPathtraceSession(scene, scene.camera, {
      backend: "webgpu",
      width: 4,
      height: 4,
      samplesPerPixel: 2,
      gpu: null,
    });
    expect(unavailable.status).toBe("unavailable");
    expect(unavailable.backend).toBe("webgpu");
    expect(unavailable.autoFallbackOccurred).toBe(false);
    expect(unavailable.completedSamples).toBe(0);

    const lostRuntime = createMockPathtraceRuntime({ lost: true });
    const lost = await runStudioPathtraceSession(scene, scene.camera, {
      backend: "webgpu",
      width: 4,
      height: 4,
      samplesPerPixel: 2,
      runtime: lostRuntime.runtime,
    });
    expect(lost.status).toBe("device-lost");
    expect(lost.backend).toBe("webgpu");
    expect(lost.autoFallbackOccurred).toBe(false);
  });
});
