/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Studio3DSceneAutoCulling } from "../scene-3d/studio-3d-scene-auto-culling";
import { disposeStudioWebGpuDevicePool } from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import type { GiGpuDeviceLike } from "../wasm64/procedural-pbr-frustum-culler/webgpu-gi-bvh-types-wgsl";
import {
  DRAW_INDEXED_INDIRECT_BYTES,
  HI_Z_CULL_WORKGROUP_SIZE,
  HI_Z_INDIRECT_BUFFER_USAGE,
  StudioBg3dGpuVisibilityCuller,
  WGSL_HI_Z_FRUSTUM_CULL,
  buildHiZPyramid,
  createLookAtMatrix,
  createPerspectiveMatrixWebGpu,
  multiplyMat4,
  validateHiZFrustumCullWgsl,
  type StudioBg3dVisibilityObject,
} from "./studio-bg3d-gpu-visibility-culler";
import {
  STUDIO_BG3D_SKP_IDENTITY_MATRIX,
  cullStudioBg3dSkpInstancedSceneWith,
  extractStudioBg3dSkpVisibilityObjects,
  readStudioBg3dSkpInstancedScene,
} from "./studio-bg3d-skp-instanced-scene";
import { createBoxPrimitive } from "./studio-bg3d-skp.test-fixture";

const WASM64_PATH = path.resolve(process.cwd(), "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm");

function readWasm64Bytes(): Uint8Array {
  expect(existsSync(WASM64_PATH)).toBe(true);
  const raw = readFileSync(WASM64_PATH);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function createMockWebGpuDevice(options: { readonly failPipeline?: boolean } = {}) {
  const createdBuffers: Array<{ readonly label?: string; readonly size: number; readonly usage: number; destroyed: boolean }> = [];
  const writes: Array<{ readonly byteLength: number }> = [];
  const dispatches: Array<readonly [number, number, number]> = [];
  let submitted = 0;
  let pipelineCreations = 0;

  const device: GiGpuDeviceLike = {
    queue: {
      writeBuffer(_buf, _offset, data) {
        const byteLength = data instanceof ArrayBuffer ? data.byteLength : data.byteLength;
        writes.push({ byteLength });
      },
      submit(cmds) {
        submitted += cmds.length;
      },
    },
    createShaderModule: vi.fn((desc) => ({ label: desc.label })),
    createBuffer(desc) {
      const record = { label: desc.label, size: desc.size, usage: desc.usage, destroyed: false };
      createdBuffers.push(record);
      return {
        size: desc.size,
        usage: desc.usage,
        destroy() {
          record.destroyed = true;
        },
      };
    },
    async createComputePipelineAsync(desc) {
      pipelineCreations += 1;
      if (options.failPipeline) throw new Error("mock pipeline compilation error");
      return {
        label: desc.label,
        getBindGroupLayout: () => ({ label: "layout-0" }),
      };
    },
    createBindGroup: vi.fn((desc) => ({ label: desc.label })),
    createCommandEncoder() {
      return {
        beginComputePass() {
          return {
            setPipeline() {},
            setBindGroup() {},
            dispatchWorkgroups(x, y = 1, z = 1) {
              dispatches.push([x, y, z]);
            },
            end() {},
          };
        },
        finish(desc) {
          return { label: desc?.label };
        },
      };
    },
  };

  return { device, createdBuffers, writes, dispatches, getSubmitted: () => submitted, getPipelineCreations: () => pipelineCreations };
}

function makeSceneObjects(count: number): StudioBg3dVisibilityObject[] {
  const objects: StudioBg3dVisibilityObject[] = [];
  for (let i = 0; i < count; i += 1) {
    const gx = (i % 25) * 2 - 24;
    const gz = -Math.floor(i / 25) * 2 - 2;
    objects.push({
      id: `obj-${i}`,
      instanceId: i,
      boundsMin: [gx - 0.5, 0, gz - 0.5],
      boundsMax: [gx + 0.5, 2, gz + 0.5],
      normal: [0, 0, 1],
      archRole: i === 0 ? "ceiling" : i === 1 ? "wall-front" : "generic",
      materialGroupId: i % 4,
      indexCount: 36 + (i % 3) * 12,
      instanceCount: 1,
      firstIndex: (i % 4) * 36,
      baseVertex: i * 8,
      firstInstance: i,
    });
  }
  return objects;
}

describe("BG3D WebGPU Compute Hi-Z/Frustum + Rust WASM64 SAH Flat-BVH 가시성 컬링기", () => {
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

  it("1. WGSL_HI_Z_FRUSTUM_CULL 셰이더 정적 검증과 WebGPU Compute 20B Indirect 디스패치를 검증한다", async () => {
    const validation = validateHiZFrustumCullWgsl(WGSL_HI_Z_FRUSTUM_CULL);
    expect(validation.valid).toBe(true);
    expect(WGSL_HI_Z_FRUSTUM_CULL).not.toMatch(/\blet\s+meta\b/u);
    expect(validation.workgroupSize).toBe(HI_Z_CULL_WORKGROUP_SIZE);
    expect(validation.hasDrawIndirectStruct).toBe(true);

    const mock = createMockWebGpuDevice();
    const viewProj = multiplyMat4(
      createPerspectiveMatrixWebGpu(Math.PI / 3, 16 / 9, 0.1, 200),
      createLookAtMatrix([0, 4, 12], [0, 1, -10]),
    );
    const hiz = buildHiZPyramid(new Float32Array(16).fill(0.95), 4, 4);
    const culler = new StudioBg3dGpuVisibilityCuller();
    const objects = makeSceneObjects(130);

    const result = await culler.cullAsync(objects, {
      viewProjectionMatrix: viewProj,
      cameraPosition: [0, 4, 12],
      targetPosition: [0, 1, -10],
      hiZPyramid: hiz,
      requestedBackend: "webgpu-compute",
      device: mock.device,
    });

    expect(result.backend).toBe("webgpu-compute");
    expect(result.status).toBe("ok");
    expect(result.workgroupCountX).toBe(Math.ceil(130 / HI_Z_CULL_WORKGROUP_SIZE));
    expect(result.gpuIndirectBuffer).not.toBeNull();
    expect(result.gpuIndirectBuffer!.usage & HI_Z_INDIRECT_BUFFER_USAGE.INDIRECT).toBe(HI_Z_INDIRECT_BUFFER_USAGE.INDIRECT);
    expect(result.indirectDraws.byteLength).toBe(4 * DRAW_INDEXED_INDIRECT_BYTES);
    expect(mock.dispatches).toEqual([[3, 1, 1]]);
    expect(mock.getSubmitted()).toBe(1);
    result.gpuIndirectBuffer?.destroy();
  });

  it("2. ADR-0018: webgpu-compute 또는 wasm64-bvh 명시 선택 실패 시 은밀한 자동 폴백을 금지한다", async () => {
    const culler = new StudioBg3dGpuVisibilityCuller();
    const objects = makeSceneObjects(8);
    const vp = new Float32Array([0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 1]);

    const noDevice = await culler.cullAsync(objects, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 2, 10],
      targetPosition: [0, 1, 0],
      requestedBackend: "webgpu-compute",
      device: null,
    });
    expect(noDevice.backend).toBe("webgpu-compute");
    expect(noDevice.status).toBe("unavailable");
    expect(noDevice.gpuIndirectBuffer).toBeNull();
    expect(noDevice.visibleDrawCount).toBe(0);

    const broken = createMockWebGpuDevice({ failPipeline: true });
    const failed = await culler.cullAsync(objects, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 2, 10],
      targetPosition: [0, 1, 0],
      requestedBackend: "webgpu-compute",
      device: broken.device,
    });
    expect(failed.backend).toBe("webgpu-compute");
    expect(failed.status).toBe("failed");
    expect(failed.gpuIndirectBuffer).toBeNull();
    expect(broken.createdBuffers.every((b) => b.destroyed)).toBe(true);

    const noWasm = culler.cullSync(objects, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 2, 10],
      targetPosition: [0, 1, 0],
      requestedBackend: "wasm64-bvh",
      kernel: null,
    });
    expect(noWasm.backend).toBe("wasm64-bvh");
    expect(noWasm.status).toBe("unavailable");
  });

  it("3. 실물 WASM64와 TS 레퍼런스 간 절두체·Cutaway·4단 LOD·Indirect 패킹 및 Flat-BVH 레이캐스트 패리티를 검증한다", () => {
    const culler = new StudioBg3dGpuVisibilityCuller();
    const vp = multiplyMat4(
      createPerspectiveMatrixWebGpu(Math.PI / 3, 16 / 9, 0.1, 120),
      createLookAtMatrix([0, 4.5, 6], [0, 1, -4]),
    );
    const objects: StudioBg3dVisibilityObject[] = [
      { id: "ceil", boundsMin: [-4, 2.8, -6], boundsMax: [4, 3.0, 2], normal: [0, -1, 0], archRole: "ceiling", materialGroupId: 2, indexCount: 12 },
      { id: "front-wall", boundsMin: [-4, 0, 1.8], boundsMax: [4, 3, 2.2], normal: [0, 0, -1], archRole: "wall-front", materialGroupId: 2, indexCount: 24 },
      { id: "floor", boundsMin: [-4, -0.1, -6], boundsMax: [4, 0.1, 2], normal: [0, 1, 0], archRole: "floor", materialGroupId: 0, indexCount: 36 },
      { id: "prop-near", boundsMin: [-1, 0, -3], boundsMax: [1, 1.5, -1], normal: [0, 1, 0], archRole: "generic", materialGroupId: 1, indexCount: 48 },
      { id: "prop-far", boundsMin: [-1, 0, -45], boundsMax: [1, 2, -43], normal: [0, 1, 0], archRole: "generic", materialGroupId: 1, indexCount: 60 },
      { id: "behind-cam", boundsMin: [-1, 0, 20], boundsMax: [1, 2, 22], normal: [0, 1, 0], archRole: "generic", materialGroupId: 0, indexCount: 18 },
    ];

    const wasmRes = culler.cullSync(objects, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 4.5, 6],
      targetPosition: [0, 1, -4],
      lodDistancesMeters: [12, 30, 60],
      cutawayOpacity: 0.25,
      ndcDepthZeroToOne: true,
      requestedBackend: "wasm64-bvh",
      kernel: kernel64,
    });
    const tsRes = culler.cullSync(objects, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 4.5, 6],
      targetPosition: [0, 1, -4],
      lodDistancesMeters: [12, 30, 60],
      cutawayOpacity: 0.25,
      ndcDepthZeroToOne: true,
      requestedBackend: "ts-reference",
    });

    expect(wasmRes.backend).toBe("wasm64-bvh");
    expect(wasmRes.wasmAddressBits).toBe(64);
    expect(wasmRes.cutawayCount).toBe(2);
    expect(wasmRes.visibleDrawCount).toBe(tsRes.visibleDrawCount);
    expect(Array.from(wasmRes.visibility)).toEqual(Array.from(tsRes.visibility));
    expect(Array.from(wasmRes.lodTiers)).toEqual(Array.from(tsRes.lodTiers));
    expect(Array.from(wasmRes.indirectDraws)).toEqual(Array.from(tsRes.indirectDraws));
    expect(Array.from(wasmRes.groupSpans)).toEqual(Array.from(tsRes.groupSpans));
    expect(wasmRes.visibilityById.get("ceil")?.cutaway).toBe(true);
    expect(wasmRes.visibilityById.get("behind-cam")?.isVisible).toBe(false);

    // Zero-GC 슬랩 재사용 검증
    const capBefore = culler.getAllocatedCapacity();
    culler.cullSync(objects, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 4.5, 6],
      targetPosition: [0, 1, -4],
      requestedBackend: "wasm64-bvh",
      kernel: kernel64,
    });
    expect(culler.getAllocatedCapacity()).toBe(capBefore);

    // 3D SAH Flat-BVH 구축 & 레이캐스트 패리티
    const bvhWasm = culler.buildSceneBvh(objects, { requestedBackend: "wasm64-bvh", kernel: kernel64 });
    const bvhTs = culler.buildSceneBvh(objects, { requestedBackend: "ts-reference" });
    const hitWasm = culler.raycastSceneBvh(bvhWasm, [0, 0.75, 5], [0, 0, -1], { tMin: 0, tMax: 100, kernel: kernel64 });
    const hitTs = culler.raycastSceneBvh(bvhTs, [0, 0.75, 5], [0, 0, -1], { tMin: 0, tMax: 100 });
    expect(hitWasm.backend).toBe("wasm64-bvh");
    expect(new Set(hitWasm.hits.map((h) => h.objectId))).toEqual(new Set(hitTs.hits.map((h) => h.objectId)));
    expect(hitWasm.hits.map((h) => h.objectId)).toContain("prop-near");
    expect(hitWasm.hits.map((h) => h.objectId)).toContain("prop-far");
  });

  it("4. Studio3DSceneAutoCulling 및 OpenSKP 인스턴스 장면 배선과 대량 오브젝트 벤치마크를 검증한다", () => {
    resetScene3dWasmKernelCache(kernel64);

    // Studio3DSceneAutoCulling 실서비스 배선
    const autoCull = new Studio3DSceneAutoCulling();
    autoCull.registerElement({
      id: "ceil-1",
      role: "ceiling",
      boundingBox: { min: [-5, 2.8, -5], max: [5, 3.0, 5] },
      normal: [0, -1, 0],
    });
    autoCull.registerElement({
      id: "floor-1",
      role: "floor",
      boundingBox: { min: [-5, -0.1, -5], max: [5, 0.1, 5] },
      normal: [0, 1, 0],
    });
    const vis = autoCull.evaluateComponentVisibility([0, 4.5, 5], [0, 1.0, 0]);
    expect(vis.get("ceil-1")?.isVisible).toBe(false);
    expect(vis.get("floor-1")?.isVisible).toBe(true);

    const bvhHit = autoCull.raycastElementsBvh([0, 4, 0], [0, -1, 0]);
    expect(bvhHit.backend).toBe("wasm64-bvh");
    expect(bvhHit.hits.map((h) => h.objectId)).toContain("ceil-1");
    expect(bvhHit.hits.map((h) => h.objectId)).toContain("floor-1");

    // OpenSKP 계층 인스턴스 장면 배선
    const translateFar = [...STUDIO_BG3D_SKP_IDENTITY_MATRIX];
    translateFar[14] = 80;
    const translateNear = [...STUDIO_BG3D_SKP_IDENTITY_MATRIX];
    translateNear[14] = -5;
    const scene = readStudioBg3dSkpInstancedScene({
      sceneHierarchy: {
        name: "root",
        definitionName: "room",
        matrix: [...STUDIO_BG3D_SKP_IDENTITY_MATRIX],
        layer: "Untagged",
        children: [
          { name: "near-floor", definitionName: "바닥", matrix: translateNear, layer: "floor", meshResourceId: "box", children: [] },
          { name: "behind-box", definitionName: "소품", matrix: translateFar, layer: "Untagged", meshResourceId: "box", children: [] },
          { name: "hidden-box", definitionName: "숨김", matrix: translateNear, layer: "Untagged", hidden: true, meshResourceId: "box", children: [] },
        ],
      },
      layerHidden: {},
      meshResources: [{ id: "box", definitionName: "box", primitives: [createBoxPrimitive()] }],
    });
    const extracted = extractStudioBg3dSkpVisibilityObjects(scene);
    expect(extracted).toHaveLength(2);
    expect(extracted[0]?.archRole).toBe("floor");

    const culler = new StudioBg3dGpuVisibilityCuller();
    const vp = multiplyMat4(
      createPerspectiveMatrixWebGpu(Math.PI / 3, 16 / 9, 0.1, 100),
      createLookAtMatrix([0, 2, 4], [0, 0, -5]),
    );
    const skpCull = cullStudioBg3dSkpInstancedSceneWith(scene, culler, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 2, 4],
      targetPosition: [0, 0, -5],
      ndcDepthZeroToOne: true,
    });
    expect(skpCull.backend).toBe("wasm64-bvh");
    expect(skpCull.visibleDrawCount).toBe(1);

    // 대량 5,000 오브젝트 컬링(워밍업 포함) + 2,000 AABB BVH 벤치마크
    const benchObjects = makeSceneObjects(5_000);
    culler.cullSync(benchObjects, {
      viewProjectionMatrix: vp, cameraPosition: [0, 2, 4], targetPosition: [0, 0, -20],
      ndcDepthZeroToOne: true, requestedBackend: "wasm64-bvh", kernel: kernel64,
    });
    culler.cullSync(benchObjects, {
      viewProjectionMatrix: vp, cameraPosition: [0, 2, 4], targetPosition: [0, 0, -20],
      ndcDepthZeroToOne: true, requestedBackend: "ts-reference",
    });

    const t0 = performance.now();
    const wasmBench = culler.cullSync(benchObjects, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 2, 4],
      targetPosition: [0, 0, -20],
      ndcDepthZeroToOne: true,
      requestedBackend: "wasm64-bvh",
      kernel: kernel64,
    });
    const wasmCullMs = performance.now() - t0;

    const t1 = performance.now();
    const tsBench = culler.cullSync(benchObjects, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 2, 4],
      targetPosition: [0, 0, -20],
      ndcDepthZeroToOne: true,
      requestedBackend: "ts-reference",
    });
    const tsCullMs = performance.now() - t1;
    expect(wasmBench.visibleDrawCount).toBe(tsBench.visibleDrawCount);

    const bvhObjects = benchObjects.slice(0, 2_000);
    culler.buildSceneBvh(bvhObjects, { requestedBackend: "wasm64-bvh", kernel: kernel64 });
    culler.buildSceneBvh(bvhObjects, { requestedBackend: "ts-reference" });

    const t2 = performance.now();
    const wasmBvh = culler.buildSceneBvh(bvhObjects, { requestedBackend: "wasm64-bvh", kernel: kernel64 });
    const wasmBvhMs = performance.now() - t2;

    const t3 = performance.now();
    const tsBvh = culler.buildSceneBvh(bvhObjects, { requestedBackend: "ts-reference" });
    const tsBvhMs = performance.now() - t3;
    expect(wasmBvh.bvh.primCount).toBe(tsBvh.bvh.primCount);

    console.info(
      `[BENCH][gpu-visibility-culler] cull5k wasm64=${wasmCullMs.toFixed(2)}ms ts=${tsCullMs.toFixed(2)}ms | bvh2k wasm64=${wasmBvhMs.toFixed(2)}ms ts=${tsBvhMs.toFixed(2)}ms speedup=${(tsBvhMs / Math.max(0.01, wasmBvhMs)).toFixed(2)}x`,
    );
  });

  it("5. 영속 디바이스 풀 웜 히트(createPipeline=0, createBuffer=0)와 Blelloch Prefix-Sum 스트림 컴팩션 실연결을 검증한다", async () => {
    const mock = createMockWebGpuDevice();
    const vp = multiplyMat4(
      createPerspectiveMatrixWebGpu(Math.PI / 3, 16 / 9, 0.1, 200),
      createLookAtMatrix([0, 4, 12], [0, 1, -10]),
    );
    const hiz = buildHiZPyramid(new Float32Array(16).fill(0.95), 4, 4);
    const culler = new StudioBg3dGpuVisibilityCuller();
    const objects = makeSceneObjects(160);

    // 콜드 프레임 1 (Hi-Z + Blelloch Prefix-Sum 컴팩션 통합)
    const cold = await culler.cullAsync(objects, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 4, 12],
      targetPosition: [0, 1, -10],
      hiZPyramid: hiz,
      requestedBackend: "webgpu-compute",
      device: mock.device,
      usePrefixSumCompaction: true,
    });
    expect(cold.status).toBe("ok");
    expect(cold.warmPipelineHit).toBe(false);
    expect(cold.gpuIndirectBuffer).not.toBeNull();
    expect(cold.gpuCompactedIdsBuffer).not.toBeNull();
    expect(cold.gpuIndirectBuffer!.usage & HI_Z_INDIRECT_BUFFER_USAGE.INDIRECT).toBe(HI_Z_INDIRECT_BUFFER_USAGE.INDIRECT);

    const pipesAfterCold = mock.getPipelineCreations();
    const bufsAfterCold = mock.createdBuffers.length;

    // 웜 프레임 2: Hi-Z + Blelloch Prefix-Sum 모두 파이프라인·버퍼 생성 0회!
    const warm = await culler.cullAsync(objects, {
      viewProjectionMatrix: vp,
      cameraPosition: [0, 4, 12],
      targetPosition: [0, 1, -10],
      hiZPyramid: hiz,
      requestedBackend: "webgpu-compute",
      device: mock.device,
      usePrefixSumCompaction: true,
    });
    expect(warm.status).toBe("ok");
    expect(warm.warmPipelineHit).toBe(true);
    expect(warm.pooledBuffersReused).toBeGreaterThanOrEqual(17);
    expect(mock.getPipelineCreations() - pipesAfterCold).toBe(0);
    expect(mock.createdBuffers.length - bufsAfterCold).toBe(0);
    expect(warm.gpuIndirectBuffer).toBe(cold.gpuIndirectBuffer);
    expect(warm.gpuCompactedIdsBuffer).toBe(cold.gpuCompactedIdsBuffer);

    // 직접 노출된 CPU/WebGPU 컴팩션 메서드 연결 확인
    const cpuCompact = culler.compactVisibleStreamCpu(new Uint8Array([1, 0, 1, 1]), new Uint32Array([10, 20, 30, 40]), { indexCount: 36 });
    expect(Array.from(cpuCompact.compactedInstanceIds)).toEqual([10, 30, 40]);
    expect(cpuCompact.indirectArgsU32[1]).toBe(3);

    const gpuCompact = await culler.compactVisibleStreamWebGpu(null, new Uint8Array([1, 0]), new Uint32Array([1, 2]), { indexCount: 36 });
    expect(gpuCompact).toMatchObject({ status: "unavailable", reason: "device-missing", autoFallbackOccurred: false });

    disposeStudioWebGpuDevicePool(mock.device);
    expect(mock.createdBuffers.every((b) => b.destroyed)).toBe(true);
  });

  it("6. Flat-BVH 상주 아레나 캐시는 커널당 16개 LRU 상한을 지키며 퇴거 시 5개 슬롯을 모두 해제한다", async () => {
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
    const culler = new StudioBg3dGpuVisibilityCuller();
    const handles = Array.from({ length: 17 }, (_, i) =>
      culler.buildSceneBvh(
        [{ id: `bvh-${i}`, boundsMin: [0, 0, -1], boundsMax: [1, 1, 1] }],
        { requestedBackend: "wasm64-bvh", kernel: trackedKernel },
      ),
    );

    // 16개까지 채우는 동안 퇴거가 일어나지 않는다.
    for (let i = 0; i < 16; i += 1) {
      expect(culler.raycastSceneBvh(handles[i]!, [0.5, 0.5, -5], [0, 0, 1], { kernel: trackedKernel }).hitCount).toBe(1);
    }
    expect(freeCalls).toBe(0);

    // 0번을 재사용해 MRU로 올린 뒤 17번째(16번)를 넣으면 1번의 5개 슬롯이 퇴거된다.
    const allocsBeforeTouch = allocCalls;
    culler.raycastSceneBvh(handles[0]!, [0.5, 0.5, -5], [0, 0, 1], { kernel: trackedKernel });
    expect(allocCalls).toBe(allocsBeforeTouch);

    culler.raycastSceneBvh(handles[16]!, [0.5, 0.5, -5], [0, 0, 1], { kernel: trackedKernel });
    expect(freeCalls).toBe(5);

    // 0번은 여전히 상주 중(재할당 0회), 퇴거된 1번 재조회 시 5개 슬롯 재할당 + 2번(5개) 추가 퇴거
    const allocsAfterEvict = allocCalls;
    culler.raycastSceneBvh(handles[0]!, [0.5, 0.5, -5], [0, 0, 1], { kernel: trackedKernel });
    expect(allocCalls).toBe(allocsAfterEvict);
    expect(freeCalls).toBe(5);

    culler.raycastSceneBvh(handles[1]!, [0.5, 0.5, -5], [0, 0, 1], { kernel: trackedKernel });
    expect(allocCalls - allocsAfterEvict).toBe(5);
    expect(freeCalls).toBe(10);

    trackedKernel.dispose();
    expect(liveAllocs.size).toBe(0);
  });
});
