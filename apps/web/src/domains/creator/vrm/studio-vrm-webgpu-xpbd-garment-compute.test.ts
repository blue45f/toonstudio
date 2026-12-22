/// <reference types="node" />

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  disposeStudioWebGpuDevicePool, getStudioWebGpuDevicePoolStats,
  type StudioWebGpuPoolBufferLike, type StudioWebGpuPoolLimitsLike,
} from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  VRM_XPBD_GARMENT_CAPSULE_BYTES, VRM_XPBD_GARMENT_CSR_EDGE_BYTES, VRM_XPBD_GARMENT_EDGE_KIND,
  VRM_XPBD_GARMENT_ENTRY_POINTS, VRM_XPBD_GARMENT_ENTRY_PREDICT_AND_PIN, VRM_XPBD_GARMENT_ENTRY_SOLVE_CONSTRAINTS,
  VRM_XPBD_GARMENT_MAX_CAPSULES, VRM_XPBD_GARMENT_UNIFORM_BYTES, VRM_XPBD_GARMENT_WORKGROUP_SIZE,
  WGSL_VRM_XPBD_GARMENT_COMPUTE, buildStudioVrmXpbdGarmentCsrGraph, buildStudioVrmXpbdWaistPinTargets,
  dispatchStudioVrmXpbdGarmentWebGpu, evaluateStudioVrmXpbdGarmentCpuReference, extractStudioVrmXpbdSkirtCapsules,
  validateStudioVrmXpbdGarmentWgsl, type StudioVrmXpbdGarmentCapsule, type StudioVrmXpbdGarmentGpuDeviceLike,
  type StudioVrmXpbdGarmentSimulationInput,
} from "./studio-vrm-webgpu-xpbd-garment-compute";
import {
  createStudioVrmXpbdSkirtTopology, type StudioVrmXpbdSkirtBodyProxies, type StudioVrmXpbdSkirtCapsuleProxy,
  type StudioVrmXpbdSkirtMetrics, type StudioVrmXpbdSkirtVec3, type StudioVrmXpbdSkirtWaistFrame,
} from "./studio-vrm-xpbd-skirt";

const METRICS: StudioVrmXpbdSkirtMetrics = { totalHeight: 1.6, headUnits: 8, hipsHeight: 0.95, legLength: 0.86, shoulderSpan: 0.18 };
const REST_WAIST: StudioVrmXpbdSkirtWaistFrame = { center: [0, 0.95, 0], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1] };
const CURRENT_WAIST: StudioVrmXpbdSkirtWaistFrame = { center: [0.03, 0.98, 0.02], right: [0.98, 0, -0.2], up: [0, 1, 0], forward: [0.2, 0, 0.98] };

const capProxy = (
  restHead: StudioVrmXpbdSkirtVec3, restTail: StudioVrmXpbdSkirtVec3,
  currentHead: StudioVrmXpbdSkirtVec3, currentTail: StudioVrmXpbdSkirtVec3, radius: number,
): StudioVrmXpbdSkirtCapsuleProxy => ({ restHead, restTail, currentHead, currentTail, radius, friction: 0.4 });

function makeBodyProxies(): StudioVrmXpbdSkirtBodyProxies {
  return {
    hips: capProxy([-0.1, 0.9, 0], [0.1, 0.9, 0], [-0.07, 0.93, 0.04], [0.13, 0.93, 0.0], 0.11),
    leftThigh: capProxy([-0.08, 0.88, 0], [-0.08, 0.5, 0], [-0.05, 0.91, 0.03], [-0.22, 0.56, 0.11], 0.075),
    rightThigh: capProxy([0.08, 0.88, 0], [0.08, 0.5, 0], [0.11, 0.91, 0.01], [0.22, 0.56, -0.09], 0.075),
    leftCalf: capProxy([-0.08, 0.5, 0], [-0.08, 0.14, 0], [-0.22, 0.56, 0.11], [-0.18, 0.17, 0.18], 0.065),
    rightCalf: capProxy([0.08, 0.5, 0], [0.08, 0.14, 0], [0.22, 0.56, -0.09], [0.2, 0.17, -0.16], 0.065),
  };
}

function canExecuteNaga(bin: string): boolean {
  const probe = spawnSync(bin, ["--version"], { encoding: "utf8" });
  return !probe.error && probe.status === 0;
}

function resolveNagaBinary(): { readonly path: string | null; readonly explicit: boolean } {
  const explicit = process.env.NAGA_BIN?.trim();
  if (explicit) return { path: canExecuteNaga(explicit) ? explicit : null, explicit: true };
  if (canExecuteNaga("naga")) return { path: "naga", explicit: false };
  const cargoBin = join(homedir(), ".cargo", "bin", process.platform === "win32" ? "naga.exe" : "naga");
  if (existsSync(cargoBin) && canExecuteNaga(cargoBin)) return { path: cargoBin, explicit: false };
  return { path: null, explicit: false };
}

interface MockBufRec { readonly label: string; readonly size: number; readonly usage: number; readonly data: Uint8Array; destroyed: boolean }
interface MockDeviceHarness {
  readonly device: StudioVrmXpbdGarmentGpuDeviceLike; readonly buffers: MockBufRec[]; readonly shaderModuleCount: () => number;
  readonly pipelineEntries: string[]; readonly bindGroupBindings: number[][];
  readonly dispatchedWorkgroups: (readonly [number, number, number])[]; readonly resolveLost: (reason: unknown) => void;
}

function createMockGpuDevice(opts: {
  readonly limits?: StudioWebGpuPoolLimitsLike; readonly failOnPipeline?: boolean;
  readonly failOnSubmit?: boolean; readonly seedPosVec4?: readonly [number, number, number, number];
} = {}): MockDeviceHarness {
  const buffers: MockBufRec[] = []; const byHandle = new WeakMap<StudioWebGpuPoolBufferLike, MockBufRec>();
  const pipelineEntries: string[] = []; const bindGroupBindings: number[][] = [];
  const dispatchedWorkgroups: (readonly [number, number, number])[] = [];
  let shaderCount = 0; let resolveLostFn: (reason: unknown) => void = () => undefined;
  const lost = new Promise<unknown>((resolve) => { resolveLostFn = resolve; });
  const device: StudioVrmXpbdGarmentGpuDeviceLike = {
    lost,
    limits: opts.limits ?? {
      maxStorageBuffersPerShaderStage: 8, maxStorageBufferBindingSize: 128 * 1024 * 1024, maxBufferSize: 256 * 1024 * 1024,
      maxComputeWorkgroupSizeX: 256, maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupsPerDimension: 65_535,
    },
    queue: {
      writeBuffer(buffer, bufferOffset, data) {
        const rec = byHandle.get(buffer);
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        if (rec) rec.data.set(bytes.subarray(0, Math.min(bytes.length, rec.size - bufferOffset)), bufferOffset);
      },
      submit() { if (opts.failOnSubmit) throw new Error("mock GPU submit failure"); },
    },
    createShaderModule(desc) { shaderCount += 1; return { label: desc.label }; },
    createComputePipeline(desc) {
      if (opts.failOnPipeline) throw new Error("mock WGSL pipeline compile failure");
      pipelineEntries.push(desc.compute.entryPoint);
      return { label: desc.label, getBindGroupLayout: (index) => ({ entryPoint: desc.compute.entryPoint, index }) };
    },
    createBuffer(desc) {
      const rec: MockBufRec = { label: desc.label, size: desc.size, usage: desc.usage, data: new Uint8Array(desc.size), destroyed: false };
      if (opts.seedPosVec4 && desc.label.includes("pos-b")) {
        const view = new Float32Array(rec.data.buffer);
        for (let i = 0; i + 3 < view.length; i += 4) view.set(opts.seedPosVec4, i);
      }
      buffers.push(rec);
      const handle: StudioWebGpuPoolBufferLike = {
        size: desc.size, usage: desc.usage,
        async mapAsync() { /* noop */ },
        getMappedRange(offset = 0, size = rec.size - offset) { return rec.data.slice(offset, offset + size).buffer; },
        unmap() { /* noop */ },
        destroy() { rec.destroyed = true; },
      };
      byHandle.set(handle, rec); return handle;
    },
    createBindGroup(desc) { bindGroupBindings.push(desc.entries.map((e) => e.binding)); return { label: desc.label }; },
    createCommandEncoder() {
      return {
        beginComputePass() {
          return {
            setPipeline() { /* noop */ }, setBindGroup() { /* noop */ },
            dispatchWorkgroups(x, y = 1, z = 1) { dispatchedWorkgroups.push([x, y, z] as const); }, end() { /* noop */ },
          };
        },
        copyBufferToBuffer(src, srcOff, dst, dstOff, size) {
          const s = byHandle.get(src); const d = byHandle.get(dst);
          if (s && d) d.data.set(s.data.subarray(srcOff, srcOff + size), dstOff);
        },
        finish() { return { kind: "mock-xpbd-cmd" }; },
      };
    },
  };
  return { device, buffers, shaderModuleCount: () => shaderCount, pipelineEntries, bindGroupBindings, dispatchedWorkgroups, resolveLost: resolveLostFn };
}

function buildSkirtSimulation(kind: "pleated" | "longskirt", overrides: Partial<StudioVrmXpbdGarmentSimulationInput> = {}) {
  const body = makeBodyProxies();
  const built = createStudioVrmXpbdSkirtTopology({ kind, metrics: METRICS, restWaist: REST_WAIST, restBody: body, segmentCount: 32, ringCount: 6 });
  if (!built.ok) throw new Error(`${built.code}: ${built.detail}`);
  const topology = built.topology;
  const capsules = extractStudioVrmXpbdSkirtCapsules(body, 0.002);
  const pinTargets = buildStudioVrmXpbdWaistPinTargets(topology, CURRENT_WAIST);
  const simulation: StudioVrmXpbdGarmentSimulationInput = {
    restPositions: topology.restPositions, particleRadii: topology.compiledModel.particleRadii,
    structuralPairs: topology.compiledModel.structuralPairs, structuralRestLengths: topology.compiledModel.structuralRestLengths,
    structuralCompliance: topology.compiledModel.structuralCompliance, bendPairs: topology.compiledModel.bendPairs,
    bendRestLengths: topology.compiledModel.bendRestLengths, bendCompliance: topology.compiledModel.bendCompliance,
    pinTargets, capsules, substeps: 10, iterations: 6, ...overrides,
  };
  return { topology, capsules, pinTargets, simulation };
}

describe("studio-vrm-webgpu-xpbd-garment-compute (WGSL 1.0 · naga · CSR/CPU 대조 · 웜 풀링 · ADR-0018)", () => {
  it("WGSL 1.0 예약어 0건, @workgroup_size(64,1,1) 2엔트리포인트, 8바인딩(스토리지 7) 정적 계약을 검증한다", () => {
    const check = validateStudioVrmXpbdGarmentWgsl();
    expect(check.valid).toBe(true);
    expect(check.errors).toEqual([]);
    expect(check.reservedIdentifiers).toEqual([]);
    expect(check.entryPoints).toEqual([VRM_XPBD_GARMENT_ENTRY_PREDICT_AND_PIN, VRM_XPBD_GARMENT_ENTRY_SOLVE_CONSTRAINTS]);
    expect(check.workgroupSize).toEqual([VRM_XPBD_GARMENT_WORKGROUP_SIZE, 1, 1]);
    expect(check.uniformByteLength).toBe(VRM_XPBD_GARMENT_UNIFORM_BYTES);
    expect(check.uniformByteLength % 16).toBe(0);
    expect(check.storageBufferCount).toBe(7);
    expect(check.bindings).toHaveLength(8);
    expect(VRM_XPBD_GARMENT_CAPSULE_BYTES).toBe(64);
    expect(VRM_XPBD_GARMENT_CSR_EDGE_BYTES).toBe(16);

    const reservedBad = validateStudioVrmXpbdGarmentWgsl(WGSL_VRM_XPBD_GARMENT_COMPUTE.replace("let vid = gid.x;", "let target = gid.x; let vid = target;"));
    expect(reservedBad.valid).toBe(false);
    expect(reservedBad.reservedIdentifiers).toContain("target");
    expect(validateStudioVrmXpbdGarmentWgsl(WGSL_VRM_XPBD_GARMENT_COMPUTE.replace("@workgroup_size(64, 1, 1)", "@workgroup_size(32, 1, 1)")).valid).toBe(false);
    expect(validateStudioVrmXpbdGarmentWgsl(WGSL_VRM_XPBD_GARMENT_COMPUTE.replace("@group(0) @binding(7)", "@group(0) @binding(6)")).valid).toBe(false);
  });

  it("naga CLI가 존재할 때 --bulk-validate 및 MSL 2.1/SPIR-V/WGSL 로워링을 0오류로 통과한다", () => {
    const resolved = resolveNagaBinary();
    if (resolved.explicit) expect(resolved.path, `NAGA_BIN(${process.env.NAGA_BIN ?? ""}) 실행 불가`).not.toBeNull();
    if (!resolved.path) { expect(resolved.path).toBeNull(); return; }
    const dir = mkdtempSync(join(tmpdir(), "toonstudio-vrm-xpbd-naga-"));
    try {
      const [wgslPath, metalPath, spvPath, outWgslPath] = ["garment.wgsl", "garment.metal", "garment.spv", "garment.out.wgsl"].map((n) => join(dir, n)) as [string, string, string, string];
      writeFileSync(wgslPath, WGSL_VRM_XPBD_GARMENT_COMPUTE, "utf8");
      const bulk = spawnSync(resolved.path, ["--bulk-validate", wgslPath], { encoding: "utf8" });
      expect(bulk.status, `naga --bulk-validate 실패:\n${bulk.stderr}\n${bulk.stdout}`).toBe(0);
      const lowered = spawnSync(resolved.path, ["--metal-version", "2.1", wgslPath, metalPath, spvPath, outWgslPath], { encoding: "utf8" });
      expect(lowered.status, `naga MSL 2.1/SPIR-V/WGSL 로워링 실패:\n${lowered.stderr}\n${lowered.stdout}`).toBe(0);
      expect(statSync(metalPath).size).toBeGreaterThan(0);
      expect(statSync(spvPath).size).toBeGreaterThan(0);
      expect(statSync(outWgslPath).size).toBeGreaterThan(0);
      const msl = readFileSync(metalPath, "utf8");
      expect(msl).toContain(VRM_XPBD_GARMENT_ENTRY_PREDICT_AND_PIN);
      expect(msl).toContain(VRM_XPBD_GARMENT_ENTRY_SOLVE_CONSTRAINTS);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("CSR 이웃 제약 빌더와 CPU 레퍼런스 대조(캡슐 관통 0, 핀 고정 불변, 유한 좌표·결정론)를 검증한다", () => {
    const { topology, pinTargets, simulation } = buildSkirtSimulation("longskirt");
    const csr = buildStudioVrmXpbdGarmentCsrGraph({
      particleCount: topology.particleCount, structuralPairs: topology.compiledModel.structuralPairs,
      structuralRestLengths: topology.compiledModel.structuralRestLengths, bendPairs: topology.compiledModel.bendPairs,
      bendRestLengths: topology.compiledModel.bendRestLengths,
    });
    const undirected = topology.compiledModel.structuralRestLengths.length + topology.compiledModel.bendRestLengths.length;
    expect(csr.undirectedEdgeCount).toBe(undirected);
    expect(csr.directedEdgeCount).toBe(undirected * 2);
    expect(csr.offsets[topology.particleCount]).toBe(csr.directedEdgeCount);
    expect(csr.maxDegree).toBeGreaterThanOrEqual(4);
    const edgeView = new DataView(csr.packedEdges);
    expect(edgeView.getUint32(0, true)).toBe(csr.neighborIndices[0]);
    expect(edgeView.getUint32(4, true)).toBe(VRM_XPBD_GARMENT_EDGE_KIND.STRUCTURAL);
    expect(edgeView.getFloat32(8, true)).toBeCloseTo(csr.restLengths[0]!, 6);

    const extraCapsules: StudioVrmXpbdGarmentCapsule[] = [
      ...simulation.capsules!,
      { id: "upperPelvis", restHead: [0, 0.96, 0], restTail: [0, 0.86, 0], currentHead: [0.02, 0.98, 0.01], currentTail: [0.02, 0.88, 0.01], radius: 0.09, clearance: 0.002, friction: 0.3 },
      { id: "leftKnee", restHead: [-0.08, 0.52, 0], restTail: [-0.08, 0.48, 0], currentHead: [-0.22, 0.57, 0.11], currentTail: [-0.21, 0.52, 0.12], radius: 0.068, clearance: 0.002, friction: 0.4 },
      { id: "rightKnee", restHead: [0.08, 0.52, 0], restTail: [0.08, 0.48, 0], currentHead: [0.22, 0.57, -0.09], currentTail: [0.21, 0.52, -0.1], radius: 0.068, clearance: 0.002, friction: 0.4 },
    ];
    expect(extraCapsules).toHaveLength(VRM_XPBD_GARMENT_MAX_CAPSULES);

    const runA = evaluateStudioVrmXpbdGarmentCpuReference({ ...simulation, csrGraph: csr, capsules: extraCapsules, substeps: 14, iterations: 8 });
    const runB = evaluateStudioVrmXpbdGarmentCpuReference({ ...simulation, csrGraph: csr, capsules: extraCapsules, substeps: 14, iterations: 8 });
    expect(runA.nonFiniteCount).toBe(0);
    expect([...runA.positions].every(Number.isFinite)).toBe(true);
    expect([...runA.velocities].every(Number.isFinite)).toBe(true);
    expect(runA.maxCapsulePenetration).toBeLessThan(1e-4);
    expect(runA.positions).toEqual(runB.positions);
    expect(runA.velocities).toEqual(runB.velocities);
    for (const pt of pinTargets) {
      const o = pt.particle * 3;
      expect(runA.positions[o]).toBeCloseTo(pt.currentPosition[0], 5);
      expect(runA.positions[o + 1]).toBeCloseTo(pt.currentPosition[1], 5);
      expect(runA.positions[o + 2]).toBeCloseTo(pt.currentPosition[2], 5);
    }

    const staticGrid = new Float32Array([0, 1, 0, 0.2, 1, 0, 0, 0.8, 0, 0.2, 0.8, 0]);
    const staticRun = evaluateStudioVrmXpbdGarmentCpuReference({
      restPositions: staticGrid, structuralPairs: new Uint32Array([0, 1, 0, 2, 1, 3, 2, 3]), fixedParticleIndices: [0, 1],
      capsules: [{ restHead: [0.1, 0.82, -0.05], restTail: [0.1, 0.82, 0.05], currentHead: [0.1, 0.82, -0.05], currentTail: [0.1, 0.82, 0.05], radius: 0.09, clearance: 0.005 }],
      substeps: 8, iterations: 6,
    });
    expect(staticRun.nonFiniteCount).toBe(0);
    expect(staticRun.maxCapsulePenetration).toBe(0);
    expect(staticRun.positions.slice(0, 6)).toEqual(staticGrid.slice(0, 6));
  });

  it("모의 GPUDevice 5회 연속 디스패치에서 프레임 2..5 warmBufferAllocations=0, 파이프라인 재컴파일=0, leakedActiveBuffers=0 및 readback을 검증한다", async () => {
    const { topology, simulation } = buildSkirtSimulation("pleated", { substeps: 5, iterations: 4 });
    const harness = createMockGpuDevice({ seedPosVec4: [0.125, 0.75, -0.25, 1] });

    const frame1 = await dispatchStudioVrmXpbdGarmentWebGpu({ device: harness.device, simulation, readback: true });
    expect(frame1.status).toBe("dispatched");
    if (frame1.status !== "dispatched") return;
    expect(frame1.entryPoints).toEqual(VRM_XPBD_GARMENT_ENTRY_POINTS);
    expect(frame1.particleCount).toBe(topology.particleCount);
    expect(frame1.workgroupCountX).toBe(Math.ceil(topology.particleCount / VRM_XPBD_GARMENT_WORKGROUP_SIZE));
    expect(frame1.totalDispatches).toBe(5 * (1 + 4));
    expect(frame1.readbackCompleted).toBe(true);
    expect(frame1.autoFallbackOccurred).toBe(false);
    expect(frame1.positions?.length).toBe(topology.particleCount * 3);
    expect(frame1.positions?.[0]).toBeCloseTo(0.125, 5);
    expect(frame1.positions?.[1]).toBeCloseTo(0.75, 5);
    expect(frame1.positions?.[2]).toBeCloseTo(-0.25, 5);
    expect(frame1.poolStats.activeBuffers).toBe(0);
    expect(frame1.poolStats.warmPipelineHits).toBe(0);
    expect(harness.shaderModuleCount()).toBe(1);
    expect(harness.pipelineEntries).toEqual([...VRM_XPBD_GARMENT_ENTRY_POINTS]);
    expect(harness.bindGroupBindings).toEqual([[0, 1, 2, 3, 4], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7]]);
    expect(harness.dispatchedWorkgroups).toHaveLength(25);
    const warmupBufferCount = harness.buffers.length;
    expect(warmupBufferCount).toBe(10);

    let warmBufferAllocations = 0;
    for (let f = 2; f <= 5; f += 1) {
      const res = await dispatchStudioVrmXpbdGarmentWebGpu({ device: harness.device, simulation, readback: true });
      expect(res.status).toBe("dispatched");
      if (res.status !== "dispatched") return;
      warmBufferAllocations += res.poolStats.newBuffersAllocated;
      expect(res.poolStats.warmPipelineHits).toBe(2);
      expect(res.poolStats.pooledBuffersReused).toBe(10);
      expect(res.poolStats.activeBuffers).toBe(0);
      expect(res.autoFallbackOccurred).toBe(false);
    }
    const leakedActiveBuffers = getStudioWebGpuDevicePoolStats(harness.device)?.activeBuffers ?? -1;
    expect(warmBufferAllocations).toBe(0);
    expect(leakedActiveBuffers).toBe(0);
    expect(harness.buffers.length).toBe(warmupBufferCount);
    expect(harness.shaderModuleCount()).toBe(1);
    expect(harness.pipelineEntries).toHaveLength(2);
    disposeStudioWebGpuDevicePool(harness.device);
    expect(harness.buffers.every((b) => b.destroyed)).toBe(true);

    const unpooled = createMockGpuDevice();
    const noRb = await dispatchStudioVrmXpbdGarmentWebGpu({ device: unpooled.device, simulation, readback: false, useDevicePool: false });
    expect(noRb.status).toBe("dispatched");
    if (noRb.status === "dispatched") { expect(noRb.readbackCompleted).toBe(false); expect(noRb.positions).toBeNull(); }
    expect(unpooled.buffers).toHaveLength(9);
    expect(unpooled.buffers.every((b) => b.destroyed)).toBe(true);
  });

  it("ADR-0018: device===null·손실·잘못된 입력·예산 초과·한도 부족·실행 오류 시 fail-closed(autoFallbackOccurred:false)를 보장한다", async () => {
    const { simulation } = buildSkirtSimulation("pleated", { substeps: 4, iterations: 4 });
    expect(await dispatchStudioVrmXpbdGarmentWebGpu({ device: null, simulation })).toMatchObject({ status: "unavailable", backend: "webgpu-compute", reason: "device-missing", autoFallbackOccurred: false });
    expect(await dispatchStudioVrmXpbdGarmentWebGpu({ device: {} as unknown as StudioVrmXpbdGarmentGpuDeviceLike, simulation })).toMatchObject({ status: "unavailable", reason: "device-interface-incomplete", autoFallbackOccurred: false });
    expect(await dispatchStudioVrmXpbdGarmentWebGpu({ device: createMockGpuDevice().device, simulation: { ...simulation, restPositions: new Float32Array([Number.NaN, 0, 0]) } })).toMatchObject({ status: "unavailable", reason: "invalid-input", autoFallbackOccurred: false });
    expect(await dispatchStudioVrmXpbdGarmentWebGpu({ device: createMockGpuDevice().device, simulation: { ...simulation, substeps: 0 } })).toMatchObject({ status: "unavailable", reason: "invalid-input", autoFallbackOccurred: false });
    expect(await dispatchStudioVrmXpbdGarmentWebGpu({ device: createMockGpuDevice().device, simulation: { ...simulation, capsules: Array.from({ length: 9 }, () => simulation.capsules![0]!) } })).toMatchObject({ status: "unavailable", reason: "budget-exceeded", autoFallbackOccurred: false });
    expect(await dispatchStudioVrmXpbdGarmentWebGpu({ device: createMockGpuDevice({ limits: { maxStorageBuffersPerShaderStage: 4 } }).device, simulation })).toMatchObject({ status: "unavailable", reason: "capability-mismatch", autoFallbackOccurred: false });

    const lostHarness = createMockGpuDevice();
    await dispatchStudioVrmXpbdGarmentWebGpu({ device: lostHarness.device, simulation });
    lostHarness.resolveLost({ reason: "destroyed" });
    await Promise.resolve(); await Promise.resolve();
    expect(await dispatchStudioVrmXpbdGarmentWebGpu({ device: lostHarness.device, simulation })).toMatchObject({ status: "unavailable", reason: "device-lost", autoFallbackOccurred: false });

    const failing = createMockGpuDevice({ failOnSubmit: true });
    expect(await dispatchStudioVrmXpbdGarmentWebGpu({ device: failing.device, simulation })).toMatchObject({ status: "unavailable", reason: "dispatch-failed", autoFallbackOccurred: false });
    expect(failing.buffers.length).toBeGreaterThan(0);
    expect(failing.buffers.every((b) => b.destroyed)).toBe(true);
    expect(getStudioWebGpuDevicePoolStats(failing.device)?.activeBuffers).toBe(0);
    disposeStudioWebGpuDevicePool(failing.device);
  });
});
