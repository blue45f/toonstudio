import { describe, expect, it } from "vitest";

import { disposeStudioWebGpuComputeDevicePool, type StudioWebGpuPoolBufferLike } from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  createStudioVrmXpbdGarmentTopology,
  type StudioVrmXpbdGarmentAnchorFrame,
  type StudioVrmXpbdGarmentBodyProxies,
  type StudioVrmXpbdGarmentMetrics,
} from "./studio-vrm-xpbd-garment-bake";
import { bakeStudioVrmXpbdGarmentPoseGpu } from "./studio-vrm-xpbd-garment-gpu-bake";
import type { StudioVrmXpbdGarmentGpuDeviceLike } from "./studio-vrm-webgpu-xpbd-garment-compute";

const METRICS: StudioVrmXpbdGarmentMetrics = {
  totalHeight: 1.6, headUnits: 8, hipsHeight: 0.95, legLength: 0.86, shoulderSpan: 0.18,
};
const REST_ANCHOR: StudioVrmXpbdGarmentAnchorFrame = {
  center: [0, 1.42, 0], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1],
};
const CURRENT_ANCHOR: StudioVrmXpbdGarmentAnchorFrame = {
  center: [0.02, 1.44, 0.01], right: [0.99, 0, -0.14], up: [0, 1, 0], forward: [0.14, 0, 0.99],
};
const REST_WAIST: StudioVrmXpbdGarmentAnchorFrame = {
  center: [0, 0.95, 0], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1],
};

function makeBody(): StudioVrmXpbdGarmentBodyProxies {
  return {
    torso: { restHead: [0, 1.02, 0], restTail: [0, 1.46, 0], currentHead: [0.02, 1.04, 0.01], currentTail: [0.02, 1.48, 0.01], radius: 0.11, friction: 0.35 },
    hips: { restHead: [-0.09, 0.92, 0], restTail: [0.09, 0.92, 0], currentHead: [-0.07, 0.94, 0.01], currentTail: [0.11, 0.94, 0.01], radius: 0.1, friction: 0.35 },
    leftThigh: { restHead: [-0.08, 0.88, 0], restTail: [-0.08, 0.5, 0], currentHead: [-0.06, 0.9, 0.01], currentTail: [-0.14, 0.54, 0.05], radius: 0.07, friction: 0.35 },
    rightThigh: { restHead: [0.08, 0.88, 0], restTail: [0.08, 0.5, 0], currentHead: [0.1, 0.9, 0.01], currentTail: [0.16, 0.54, -0.04], radius: 0.07, friction: 0.35 },
    leftCalf: { restHead: [-0.08, 0.5, 0], restTail: [-0.08, 0.14, 0], currentHead: [-0.14, 0.54, 0.05], currentTail: [-0.12, 0.16, 0.08], radius: 0.06, friction: 0.35 },
    rightCalf: { restHead: [0.08, 0.5, 0], restTail: [0.08, 0.14, 0], currentHead: [0.16, 0.54, -0.04], currentTail: [0.14, 0.16, -0.06], radius: 0.06, friction: 0.35 },
    leftUpperArm: { restHead: [-0.19, 1.42, 0], restTail: [-0.21, 1.16, 0], currentHead: [-0.17, 1.44, 0.01], currentTail: [-0.23, 1.18, 0.04], radius: 0.045, friction: 0.35 },
    rightUpperArm: { restHead: [0.19, 1.42, 0], restTail: [0.21, 1.16, 0], currentHead: [0.21, 1.44, 0.01], currentTail: [0.26, 1.18, -0.03], radius: 0.045, friction: 0.35 },
  };
}

function createMockXpbdDevice(fillPositions?: (particleCount: number) => Float32Array): StudioVrmXpbdGarmentGpuDeviceLike {
  const byHandle = new WeakMap<StudioWebGpuPoolBufferLike, { label: string; size: number; data: Uint8Array }>();
  return {
    lost: new Promise(() => undefined),
    limits: {
      maxStorageBuffersPerShaderStage: 8, maxStorageBufferBindingSize: 128 * 1024 * 1024, maxBufferSize: 256 * 1024 * 1024,
      maxComputeWorkgroupSizeX: 256, maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupsPerDimension: 65_535,
    },
    queue: {
      writeBuffer(buffer, bufferOffset, data) {
        const rec = byHandle.get(buffer);
        if (!rec) return;
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        rec.data.set(bytes.subarray(0, Math.min(bytes.length, rec.size - bufferOffset)), bufferOffset);
      },
      submit() { /* noop */ },
    },
    createShaderModule: (d) => ({ label: d.label }),
    createComputePipeline: (d) => ({ label: d.label, getBindGroupLayout: () => ({}) }),
    createBuffer(d) {
      const rec = { label: d.label, size: d.size, data: new Uint8Array(d.size) };
      const handle: StudioWebGpuPoolBufferLike = {
        size: d.size,
        usage: d.usage,
        async mapAsync() { /* noop */ },
        getMappedRange(offset = 0, size = rec.size - offset) { return rec.data.slice(offset, offset + size).buffer; },
        unmap() { /* noop */ },
        destroy() { /* noop */ },
      };
      byHandle.set(handle, rec);
      return handle;
    },
    createBindGroup: (d) => ({ label: d.label }),
    createCommandEncoder() {
      return {
        beginComputePass: () => ({ setPipeline: () => undefined, setBindGroup: () => undefined, dispatchWorkgroups: () => undefined, end: () => undefined }),
        copyBufferToBuffer(src, srcOff, dst, dstOff, size) {
          const s = byHandle.get(src);
          const d = byHandle.get(dst);
          if (!s || !d) return;
          if (d.label.includes("readback-pos") && fillPositions) {
            const count = size / 16;
            const xyz = fillPositions(count);
            const vec4 = new Float32Array(count * 4);
            for (let i = 0; i < count; i += 1) {
              vec4.set([xyz[i * 3]!, xyz[i * 3 + 1]!, xyz[i * 3 + 2]!, 1], i * 4);
            }
            d.data.set(new Uint8Array(vec4.buffer).subarray(0, size), dstOff);
            return;
          }
          d.data.set(s.data.subarray(srcOff, srcOff + size), dstOff);
        },
        finish: () => ({}),
      };
    },
  };
}

describe("studio-vrm-xpbd-garment-gpu-bake", () => {
  it("WebGPU 장치 누락·스테일 펜스 시 CPU 폴백 없이 fail-closed 반환한다(ADR-0018)", async () => {
    const body = makeBody();
    const built = createStudioVrmXpbdGarmentTopology({ kind: "top", metrics: METRICS, restAnchor: REST_ANCHOR, restBody: body, segmentCount: 16, ringCount: 4 });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const missing = await bakeStudioVrmXpbdGarmentPoseGpu(built.topology, {
      expectedPoseGeneration: 1, poseGeneration: 1, expectedTopologySha256: built.topology.topologySha256,
      currentAnchor: CURRENT_ANCHOR, body, restToPoseSteps: 4, solverIterations: 4,
    }, { device: null });
    expect(missing.ok).toBe(false);
    expect(missing.status).toBe("unavailable");
    expect(missing.autoFallbackOccurred).toBe(false);

    const stale = await bakeStudioVrmXpbdGarmentPoseGpu(built.topology, {
      expectedPoseGeneration: 1, poseGeneration: 2, expectedTopologySha256: built.topology.topologySha256,
      currentAnchor: CURRENT_ANCHOR, body,
    }, { device: null });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.code).toBe("stale-input");
    expect(stale.autoFallbackOccurred).toBe(false);
  });

  it("동일 풀 디바이스에서 2회 베이크 시 웜 할당 0건·SHA-256 영수증·비관통 검증을 통과한다", async () => {
    const body = makeBody();
    const built = createStudioVrmXpbdGarmentTopology({ kind: "top", metrics: METRICS, restAnchor: REST_ANCHOR, restBody: body, segmentCount: 16, ringCount: 4 });
    if (!built.ok) throw new Error(built.detail);
    const safePositions = (n: number) => {
      const out = new Float32Array(n * 3);
      for (let i = 0; i < n; i += 1) out.set([2.0 + i * 0.001, 1.4, 2.0], i * 3);
      return out;
    };
    const device = createMockXpbdDevice(safePositions);
    const input = {
      expectedPoseGeneration: 3, poseGeneration: 3, expectedTopologySha256: built.topology.topologySha256,
      currentAnchor: CURRENT_ANCHOR, body, restToPoseSteps: 4, solverIterations: 4,
    };

    const first = await bakeStudioVrmXpbdGarmentPoseGpu(built.topology, input, { device });
    const second = await bakeStudioVrmXpbdGarmentPoseGpu(built.topology, input, { device });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.autoFallbackOccurred).toBe(false);
    expect(first.warmBufferAllocations).toBeGreaterThan(0);
    expect(second.warmBufferAllocations).toBe(0);
    expect(second.penetrationCount).toBe(0);
    expect(second.mesh.receipt.receiptSha256).toMatch(/^[\da-f]{64}$/u);
    expect(second.mesh.receipt.backend).toBe("webgpu-compute");
    expect(second.mesh.receipt.diagnostics.nonFiniteCount).toBe(0);
    disposeStudioWebGpuComputeDevicePool(device);
  });

  it("캡슐 관통 정점과 비유한 좌표(NaN)를 fail-closed로 차단하고 하의(bottom-pants)도 지원한다", async () => {
    const body = makeBody();
    const topBuilt = createStudioVrmXpbdGarmentTopology({ kind: "top", metrics: METRICS, restAnchor: REST_ANCHOR, restBody: body, segmentCount: 16, ringCount: 4 });
    const pantsBuilt = createStudioVrmXpbdGarmentTopology({ kind: "bottom-pants", metrics: METRICS, restAnchor: REST_WAIST, restBody: body, segmentCount: 12, ringCount: 4 });
    if (!topBuilt.ok || !pantsBuilt.ok) throw new Error("topology build failed");

    const penDevice = createMockXpbdDevice((n) => {
      const out = new Float32Array(n * 3);
      for (let i = 0; i < n; i += 1) out.set([0.02, 1.25, 0.01], i * 3);
      return out;
    });
    const penRes = await bakeStudioVrmXpbdGarmentPoseGpu(topBuilt.topology, {
      expectedPoseGeneration: 1, poseGeneration: 1, expectedTopologySha256: topBuilt.topology.topologySha256,
      currentAnchor: CURRENT_ANCHOR, body, restToPoseSteps: 2, solverIterations: 2,
    }, { device: penDevice });
    expect(penRes.ok).toBe(false);
    if (!penRes.ok) expect(penRes.code).toBe("collision-unresolved");
    expect(penRes.penetrationCount).toBeGreaterThan(0);
    expect(penRes.autoFallbackOccurred).toBe(false);
    disposeStudioWebGpuComputeDevicePool(penDevice);

    const nanDevice = createMockXpbdDevice((n) => new Float32Array(n * 3).fill(Number.NaN));
    const nanRes = await bakeStudioVrmXpbdGarmentPoseGpu(topBuilt.topology, {
      expectedPoseGeneration: 1, poseGeneration: 1, expectedTopologySha256: topBuilt.topology.topologySha256,
      currentAnchor: CURRENT_ANCHOR, body, restToPoseSteps: 2, solverIterations: 2,
    }, { device: nanDevice });
    expect(nanRes.ok).toBe(false);
    if (!nanRes.ok) expect(nanRes.code).toBe("numerical-failure");
    disposeStudioWebGpuComputeDevicePool(nanDevice);

    const pantsDevice = createMockXpbdDevice((n) => {
      const out = new Float32Array(n * 3);
      for (let i = 0; i < n; i += 1) out.set([2.5, 0.8, 2.5], i * 3);
      return out;
    });
    const pantsRes = await bakeStudioVrmXpbdGarmentPoseGpu(pantsBuilt.topology, {
      expectedPoseGeneration: 1, poseGeneration: 1, expectedTopologySha256: pantsBuilt.topology.topologySha256,
      currentAnchor: REST_WAIST, body, restToPoseSteps: 2, solverIterations: 2,
    }, { device: pantsDevice });
    expect(pantsRes.ok).toBe(true);
    disposeStudioWebGpuComputeDevicePool(pantsDevice);
  });
});
