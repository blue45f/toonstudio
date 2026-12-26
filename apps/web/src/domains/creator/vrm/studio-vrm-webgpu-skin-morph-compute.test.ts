/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { disposeStudioWebGpuDevicePool } from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  dispatchStudioVrmSkinMorphAcceleration,
  evaluateStudioVrmSkinMorphAccelerationSync,
} from "./studio-vrm-springbone-bridge";
import {
  VRM_SKIN_MORPH_ENTRY_POINT,
  VRM_SKIN_MORPH_WORKGROUP_SIZE,
  WGSL_VRM_SPARSE_MORPH_AND_SKIN,
  dispatchVrmSkinMorphCompute,
  evaluateVrmSkinMorphCpu,
  validateVrmSkinMorphWgsl,
  type VrmComputeGpuDeviceLike,
} from "./studio-vrm-webgpu-skin-morph-compute";

const WASM64_PATH = path.resolve(process.cwd(), "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm");

function readWasm64Bytes(): Uint8Array {
  expect(existsSync(WASM64_PATH)).toBe(true);
  const raw = readFileSync(WASM64_PATH);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function makeRigidDualQuat(
  rot: readonly [number, number, number, number],
  trans: readonly [number, number, number],
): readonly [number, number, number, number, number, number, number, number] {
  const [rx, ry, rz, rw] = rot;
  const [tx, ty, tz] = trans;
  // dual = 0.5 * (t_q * r)
  const dx = 0.5 * (tx * rw + ty * rz - tz * ry);
  const dy = 0.5 * (ty * rw + tz * rx - tx * rz);
  const dz = 0.5 * (tz * rw + tx * ry - ty * rx);
  const dw = 0.5 * (-tx * rx - ty * ry - tz * rz);
  return [rx, ry, rz, rw, dx, dy, dz, dw];
}

function makeTransformMat4(
  rot: readonly [number, number, number, number],
  trans: readonly [number, number, number],
): number[] {
  const [x, y, z, w] = rot;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    1 - (yy + zz), xy + wz, xz - wy, 0,
    xy - wz, 1 - (xx + zz), yz + wx, 0,
    xz + wy, yz - wx, 1 - (xx + yy), 0,
    trans[0], trans[1], trans[2], 1,
  ];
}

function buildMorphSkinFixture(vertexCount: number, targetCount: number, activeCount: number) {
  const basePositions = new Float32Array(vertexCount * 3);
  const baseNormals = new Float32Array(vertexCount * 3);
  const skinJoints = new Uint16Array(vertexCount * 4);
  const skinWeights = new Float32Array(vertexCount * 4);
  for (let v = 0; v < vertexCount; v += 1) {
    basePositions[v * 3] = ((v % 32) - 16) * 0.02;
    basePositions[v * 3 + 1] = Math.floor(v / 32) * 0.02;
    basePositions[v * 3 + 2] = ((v % 7) - 3) * 0.01;
    baseNormals[v * 3] = 0;
    baseNormals[v * 3 + 1] = 0;
    baseNormals[v * 3 + 2] = 1;
    skinJoints[v * 4] = 0;
    skinJoints[v * 4 + 1] = 1;
    skinJoints[v * 4 + 2] = 2;
    skinJoints[v * 4 + 3] = 3;
    skinWeights[v * 4] = 0.5;
    skinWeights[v * 4 + 1] = 0.3;
    skinWeights[v * 4 + 2] = 0.15;
    skinWeights[v * 4 + 3] = 0.05;
  }

  const morphTargetDeltas = new Float32Array(targetCount * vertexCount * 3);
  const morphWeights = new Float32Array(targetCount);
  for (let t = 0; t < targetCount; t += 1) {
    morphWeights[t] = t < activeCount ? 0.05 + ((t % 5) + 1) * 0.12 : 0;
    const base = t * vertexCount * 3;
    for (let v = 0; v < vertexCount; v += 1) {
      morphTargetDeltas[base + v * 3] = ((t + v) % 11 - 5) * 0.001;
      morphTargetDeltas[base + v * 3 + 1] = ((t * 3 + v) % 9 - 4) * 0.0012;
      morphTargetDeltas[base + v * 3 + 2] = ((t + v * 2) % 7 - 3) * 0.0008;
    }
  }

  const s45 = Math.sin(Math.PI / 8);
  const c45 = Math.cos(Math.PI / 8);
  const bones: Array<{ rot: readonly [number, number, number, number]; trans: readonly [number, number, number] }> = [
    { rot: [0, 0, 0, 1], trans: [0, 0, 0] },
    { rot: [0, s45, 0, c45], trans: [0.1, 0.2, 0] },
    { rot: [s45, 0, 0, c45], trans: [-0.05, 0.1, 0.08] },
    { rot: [0, 0, s45, c45], trans: [0, -0.05, 0.12] },
  ];
  const boneMatrices = new Float32Array(bones.flatMap((b) => makeTransformMat4(b.rot, b.trans)));
  const boneDualQuats = new Float32Array(bones.flatMap((b) => makeRigidDualQuat(b.rot, b.trans)));
  return { basePositions, baseNormals, morphTargetDeltas, morphWeights, skinJoints, skinWeights, boneMatrices, boneDualQuats };
}

function createMockVrmGpuDevice(options: { readonly failPipeline?: boolean } = {}) {
  const buffers: Array<{ readonly label?: string; readonly size: number; destroyed: boolean }> = [];
  const dispatches: Array<readonly [number, number, number]> = [];
  let entryPointSeen: string | null = null;
  let submits = 0;
  let pipelineCreates = 0;

  const device: VrmComputeGpuDeviceLike = {
    queue: {
      writeBuffer() {},
      submit(cmds) { submits += cmds.length; },
    },
    createShaderModule: vi.fn((desc) => ({ label: desc.label })),
    createBuffer(desc) {
      const rec = { label: desc.label, size: desc.size, destroyed: false };
      buffers.push(rec);
      return {
        size: desc.size,
        usage: desc.usage,
        destroy() { rec.destroyed = true; },
      };
    },
    async createComputePipelineAsync(desc) {
      pipelineCreates += 1;
      entryPointSeen = desc.compute.entryPoint;
      if (options.failPipeline) throw new Error("mock vrm compute error");
      return {
        label: desc.label,
        getBindGroupLayout: () => ({ label: "vrm-layout" }),
      };
    },
    createBindGroup: vi.fn((desc) => ({ label: desc.label })),
    createCommandEncoder() {
      return {
        beginComputePass() {
          return {
            setPipeline() {},
            setBindGroup() {},
            dispatchWorkgroups(x, y = 1, z = 1) { dispatches.push([x, y, z]); },
            end() {},
          };
        },
        finish(desc) { return { label: desc?.label }; },
      };
    },
  };
  return { device, buffers, dispatches, getEntryPoint: () => entryPointSeen, getSubmits: () => submits, getPipelineCreates: () => pipelineCreates };
}

describe("VRM WebGPU Compute 희소 모프 + 4-bone LBS/DQS 스키닝 및 WASM64 SIMD128 브리지", () => {
  let kernel64: Scene3dWasmKernel;

  beforeAll(async () => {
    kernel64 = await loadScene3dWasmKernelFromBytes(readWasm64Bytes(), {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
    });
  });

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  afterAll(() => {
    kernel64.dispose();
  });

  it("1. WGSL cs_vrm_sparse_morph_and_skin 정적 검증 및 WebGPU Compute 디스패치를 확인한다", async () => {
    const val = validateVrmSkinMorphWgsl(WGSL_VRM_SPARSE_MORPH_AND_SKIN);
    expect(val.valid).toBe(true);
    expect(val.entryPoint).toBe(VRM_SKIN_MORPH_ENTRY_POINT);
    expect(val.workgroupSize).toBe(VRM_SKIN_MORPH_WORKGROUP_SIZE);
    expect(val.storageBufferCount).toBeLessThanOrEqual(8);
    expect(val.hasSparseMorphLoop).toBe(true);
    expect(val.hasLbsSkinning).toBe(true);
    expect(val.hasDqsSkinning).toBe(true);
    expect(val.hasHemisphereAlign).toBe(true);

    const fixture = buildMorphSkinFixture(257, 100, 36);
    const mock = createMockVrmGpuDevice();
    const res = await dispatchStudioVrmSkinMorphAcceleration({
      ...fixture,
      skinMode: "dqs",
      requestedBackend: "webgpu-compute",
      device: mock.device,
    });

    expect(res.backend).toBe("webgpu-compute");
    expect(res.status).toBe("ok");
    expect(res.activeMorphTargets).toBe(36);
    expect(res.totalMorphTargets).toBe(100);
    expect(res.workgroupCountX).toBe(Math.ceil(257 / VRM_SKIN_MORPH_WORKGROUP_SIZE));
    expect(mock.getEntryPoint()).toBe(VRM_SKIN_MORPH_ENTRY_POINT);
    expect(mock.dispatches).toEqual([[5, 1, 1]]);
    expect(mock.getSubmits()).toBe(1);
    expect(res.gpuOutputBuffer).not.toBeNull();
    res.gpuOutputBuffer?.destroy();
  });

  it("2. ADR-0018: webgpu-compute 실패·미지원 시 은밀한 CPU 폴백 없이 실패 상태를 반환한다", async () => {
    const fixture = buildMorphSkinFixture(16, 24, 12);
    const unavailable = await dispatchVrmSkinMorphCompute({
      ...fixture,
      requestedBackend: "webgpu-compute",
      device: null,
    });
    expect(unavailable.backend).toBe("webgpu-compute");
    expect(unavailable.status).toBe("unavailable");
    expect(unavailable.positions).toBeNull();

    const broken = createMockVrmGpuDevice({ failPipeline: true });
    const failed = await dispatchVrmSkinMorphCompute({
      ...fixture,
      requestedBackend: "webgpu-compute",
      device: broken.device,
    });
    expect(failed.backend).toBe("webgpu-compute");
    expect(failed.status).toBe("failed");
    expect(failed.gpuOutputBuffer).toBeNull();
    expect(broken.buffers.every((b) => b.destroyed)).toBe(true);
  });

  it("3. 100개 모프 타깃(36개 활성)에서 WASM64 SIMD128과 TS 레퍼런스의 LBS·DQS 패리티(<1e-5) 및 DQS 반구 정렬을 검증한다", () => {
    const fixture = buildMorphSkinFixture(512, 100, 36);

    for (const skinMode of ["lbs", "dqs"] as const) {
      const wasmRes = evaluateStudioVrmSkinMorphAccelerationSync({
        ...fixture,
        skinMode,
        requestedBackend: "wasm64-simd",
        kernel: kernel64,
      });
      const tsRes = evaluateVrmSkinMorphCpu({
        ...fixture,
        skinMode,
        requestedBackend: "ts-reference",
      });

      expect(wasmRes.backend).toBe("wasm64-simd");
      expect(wasmRes.wasmAddressBits).toBe(64);
      expect(wasmRes.activeMorphTargets).toBe(36);
      expect(tsRes.activeMorphTargets).toBe(36);

      let maxPosErr = 0;
      let maxNrmErr = 0;
      for (let i = 0; i < wasmRes.positions!.length; i += 1) {
        maxPosErr = Math.max(maxPosErr, Math.abs(wasmRes.positions![i]! - tsRes.positions![i]!));
        maxNrmErr = Math.max(maxNrmErr, Math.abs(wasmRes.normals![i]! - tsRes.normals![i]!));
      }
      expect(maxPosErr).toBeLessThan(1e-5);
      expect(maxNrmErr).toBeLessThan(1e-5);
    }

    // DQS 반구 대척점 부호 정렬(bone1 = -bone0) 시 정점 붕괴가 일어나지 않아야 한다
    const antipodalDqs = new Float32Array([
      ...makeRigidDualQuat([0, 0, 0, 1], [1, 2, 3]),
      ...makeRigidDualQuat([0, 0, 0, -1], [1, 2, 3]),
    ]);
    const antiRes = evaluateVrmSkinMorphCpu({
      basePositions: new Float32Array([0.5, 0.25, -0.5]),
      baseNormals: new Float32Array([0, 1, 0]),
      morphTargetDeltas: new Float32Array(0),
      morphWeights: new Float32Array(0),
      skinJoints: new Uint16Array([0, 1, 0, 0]),
      skinWeights: new Float32Array([0.5, 0.5, 0, 0]),
      boneDualQuats: antipodalDqs,
      skinMode: "dqs",
      requestedBackend: "wasm64-simd",
      kernel: kernel64,
    });
    expect(antiRes.positions![0]).toBeCloseTo(1.5, 5);
    expect(antiRes.positions![1]).toBeCloseTo(2.25, 5);
    expect(antiRes.positions![2]).toBeCloseTo(2.5, 5);
  });

  it("4. 8,192정점 × 100모프(32활성) 희소 모프 누적 WASM64 SIMD128 vs JS 벤치마크를 측정한다", () => {
    const fixture = buildMorphSkinFixture(8_192, 100, 32);

    // 워밍업
    kernel64.accumulateSparseMorphTargets(fixture.basePositions, fixture.morphTargetDeltas, fixture.morphWeights, 1e-5);

    const t0 = performance.now();
    const wasmMorph = kernel64.accumulateSparseMorphTargets(
      fixture.basePositions,
      fixture.morphTargetDeltas,
      fixture.morphWeights,
      1e-5,
    );
    const wasmMs = performance.now() - t0;

    const t1 = performance.now();
    const outJs = fixture.basePositions.slice();
    const coords = fixture.basePositions.length;
    for (let t = 0; t < fixture.morphWeights.length; t += 1) {
      const w = fixture.morphWeights[t]!;
      if (Math.abs(w) <= 1e-5) continue;
      const off = t * coords;
      for (let i = 0; i < coords; i += 1) outJs[i] = outJs[i]! + fixture.morphTargetDeltas[off + i]! * w;
    }
    const jsMs = performance.now() - t1;

    expect(wasmMorph.activeTargets).toBe(32);
    let maxErr = 0;
    for (let i = 0; i < coords; i += 1) maxErr = Math.max(maxErr, Math.abs(wasmMorph.positions[i]! - outJs[i]!));
    expect(maxErr).toBeLessThan(1e-5);

    console.info(
      `[BENCH][vrm-sparse-morph] 8192v×100t(32active) wasm64-simd=${wasmMs.toFixed(2)}ms js=${jsMs.toFixed(2)}ms speedup=${(jsMs / Math.max(0.01, wasmMs)).toFixed(2)}x maxErr=${maxErr.toExponential(2)}`,
    );
  });

  it("5. 영속 디바이스 풀 웜 프레임에서 VRM 스키닝·모프 createPipeline=0, createBuffer=0 및 안전한 자원 정리를 검증한다", async () => {
    const fixture = buildMorphSkinFixture(257, 40, 18);
    const mock = createMockVrmGpuDevice();

    const frame1 = await dispatchVrmSkinMorphCompute({
      ...fixture,
      skinMode: "dqs",
      requestedBackend: "webgpu-compute",
      device: mock.device,
    });
    expect(frame1.status).toBe("ok");
    expect(frame1.warmPipelineHit).toBe(false);
    expect(frame1.pooledBuffersReused).toBe(0);
    expect(mock.getPipelineCreates()).toBe(1);
    const bufsAfterFrame1 = mock.buffers.length;
    expect(bufsAfterFrame1).toBe(8);

    const frame2 = await dispatchVrmSkinMorphCompute({
      ...fixture,
      skinMode: "lbs",
      requestedBackend: "webgpu-compute",
      device: mock.device,
    });
    expect(frame2.status).toBe("ok");
    expect(frame2.warmPipelineHit).toBe(true);
    expect(frame2.pooledBuffersReused).toBe(8);
    expect(frame2.gpuOutputBuffer).toBe(frame1.gpuOutputBuffer);
    expect(mock.getPipelineCreates()).toBe(1);
    expect(mock.buffers.length - bufsAfterFrame1).toBe(0);

    disposeStudioWebGpuDevicePool(mock.device);
    expect(mock.buffers.every((b) => b.destroyed)).toBe(true);

    // useDevicePool=false 경로는 임시 버퍼 7개를 즉시 파괴하고 호출자 소유 출력 버퍼를 반환한다
    const unpooledMock = createMockVrmGpuDevice();
    const unpooled = await dispatchVrmSkinMorphCompute({
      ...fixture,
      skinMode: "dqs",
      requestedBackend: "webgpu-compute",
      device: unpooledMock.device,
      useDevicePool: false,
    });
    expect(unpooled.status).toBe("ok");
    expect(unpooled.warmPipelineHit).toBe(false);
    expect(unpooled.pooledBuffersReused).toBe(0);
    expect(unpooledMock.buffers.filter((b) => b.destroyed)).toHaveLength(7);
    unpooled.gpuOutputBuffer?.destroy();
    expect(unpooledMock.buffers.every((b) => b.destroyed)).toBe(true);
  });

  it("6. 희소 모프 상주 아레나 캐시는 커널당 8개 LRU 상한을 지키며 퇴거 시 4개 슬롯을 모두 해제한다", async () => {
    const baseKernel = await loadScene3dWasmKernelFromBytes(readWasm64Bytes(), {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
    });
    const baseRaw = baseKernel.getRawAccess();
    const liveAllocs = new Map<string, number>();
    let allocCalls = 0;
    let freeCalls = 0;
    const trackedRaw = Object.freeze({
      ...baseRaw,
      alloc(bytesLen: number, align = 16) {
        const ptr = baseRaw.alloc(bytesLen, align);
        allocCalls += 1;
        liveAllocs.set(`${String(ptr)}:${bytesLen}:${Math.max(16, align)}`, bytesLen);
        return ptr;
      },
      free(ptr: number | bigint, bytesLen: number, align = 16) {
        freeCalls += 1;
        liveAllocs.delete(`${String(ptr)}:${bytesLen}:${Math.max(16, align)}`);
        baseRaw.free(ptr, bytesLen, align);
      },
    });
    const trackedKernel: Scene3dWasmKernel = { ...baseKernel, getRawAccess: () => trackedRaw };
    const fixtures = Array.from({ length: 9 }, () => buildMorphSkinFixture(16, 4, 2));

    for (let i = 0; i < 8; i += 1) {
      const res = evaluateVrmSkinMorphCpu({ ...fixtures[i]!, requestedBackend: "wasm64-simd", kernel: trackedKernel });
      expect(res.status).toBe("ok");
    }
    expect(freeCalls).toBe(0);

    // 0번 재조회로 LRU 갱신 후 9번째(8번) 추가 시 1번의 4개 슬롯이 퇴거된다.
    const allocsBeforeTouch = allocCalls;
    evaluateVrmSkinMorphCpu({ ...fixtures[0]!, requestedBackend: "wasm64-simd", kernel: trackedKernel });
    expect(allocCalls).toBe(allocsBeforeTouch);

    evaluateVrmSkinMorphCpu({ ...fixtures[8]!, requestedBackend: "wasm64-simd", kernel: trackedKernel });
    expect(freeCalls).toBe(4);

    // 0번은 상주 유지, 퇴거된 1번 재실행 시 4개 슬롯 재할당 + 2번(4개) 추가 퇴거
    const allocsAfterEvict = allocCalls;
    evaluateVrmSkinMorphCpu({ ...fixtures[0]!, requestedBackend: "wasm64-simd", kernel: trackedKernel });
    expect(allocCalls).toBe(allocsAfterEvict);
    evaluateVrmSkinMorphCpu({ ...fixtures[1]!, requestedBackend: "wasm64-simd", kernel: trackedKernel });
    expect(allocCalls - allocsAfterEvict).toBe(4);
    expect(freeCalls).toBe(8);

    trackedKernel.dispose();
    expect(liveAllocs.size).toBe(0);
  });
});
