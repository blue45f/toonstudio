import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_WEBGPU_BUFFER_USAGE,
  disposeStudioWebGpuDevicePool,
  type StudioWebGpuPoolBufferLike,
} from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import {
  STUDIO_BG3D_PREFIX_SUM_BLOCK_ELEMENTS,
  STUDIO_BG3D_PREFIX_SUM_COMPACT_ENTRY_POINT,
  STUDIO_BG3D_PREFIX_SUM_INDIRECT_BYTES,
  STUDIO_BG3D_PREFIX_SUM_MAX_ELEMENTS,
  STUDIO_BG3D_PREFIX_SUM_SCAN_ENTRY_POINT,
  STUDIO_BG3D_PREFIX_SUM_WORKGROUP_SIZE,
  WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION,
  dispatchStudioBg3dPrefixSumCompactionWebGpu,
  runStudioBg3dPrefixSumCompactionCpu,
  validateStudioBg3dPrefixSumCompactionWgsl,
  type StudioBg3dPrefixSumDeviceLike,
} from "./studio-bg3d-webgpu-prefix-sum-compaction";

/** WGSL `cs_blelloch_block_scan`의 64스레드 공유 메모리 Blelloch Up-Sweep/Down-Sweep을 그대로 실행하는 참조 시뮬레이터. */
function simulateBlellochBlockScanPass(
  inFlags: Uint32Array,
  outLocalOffsets: Uint32Array,
  outBlockSums: Uint32Array,
  elementCount: number,
  blockCount: number,
  normalizeFlags: boolean,
  workgroupCountX: number,
): void {
  const shared = new Uint32Array(128);
  for (let wg = 0; wg < workgroupCountX; wg += 1) {
    shared.fill(0);
    for (let tid = 0; tid < 64; tid += 1) {
      const idx0 = wg * 128 + tid * 2;
      const idx1 = idx0 + 1;
      if (idx0 < elementCount) {
        const raw = inFlags[idx0]!;
        shared[tid * 2] = normalizeFlags ? (raw !== 0 ? 1 : 0) : raw;
      }
      if (idx1 < elementCount) {
        const raw = inFlags[idx1]!;
        shared[tid * 2 + 1] = normalizeFlags ? (raw !== 0 ? 1 : 0) : raw;
      }
    }
    let offset = 1;
    for (let d = 64; d > 0; d >>= 1) {
      for (let tid = 0; tid < d; tid += 1) {
        const ai = offset * (2 * tid + 1) - 1;
        const bi = offset * (2 * tid + 2) - 1;
        shared[bi] = (shared[bi]! + shared[ai]!) >>> 0;
      }
      offset <<= 1;
    }
    if (wg < blockCount) outBlockSums[wg] = shared[127]!;
    shared[127] = 0;
    for (let d = 1; d < 128; d <<= 1) {
      offset >>= 1;
      for (let tid = 0; tid < d; tid += 1) {
        const ai = offset * (2 * tid + 1) - 1;
        const bi = offset * (2 * tid + 2) - 1;
        const t = shared[ai]!;
        shared[ai] = shared[bi]!;
        shared[bi] = (shared[bi]! + t) >>> 0;
      }
    }
    for (let tid = 0; tid < 64; tid += 1) {
      const idx0 = wg * 128 + tid * 2;
      const idx1 = idx0 + 1;
      if (idx0 < elementCount) outLocalOffsets[idx0] = shared[tid * 2]!;
      if (idx1 < elementCount) outLocalOffsets[idx1] = shared[tid * 2 + 1]!;
    }
  }
}

/** 실제 Blelloch·컴팩션 패스를 실행하는 모의 WebGPU 디바이스 하네스. */
function createExecutingPrefixSumGpuHarness(options: { readonly failOnSubmit?: boolean } = {}) {
  interface BufRec { readonly label: string; readonly size: number; readonly usage: number; readonly bytes: Uint8Array; destroyed: boolean; }
  interface BgRec { readonly entries: ReadonlyMap<number, BufRec>; }
  type CmdOp =
    | { readonly kind: "dispatch"; readonly entryPoint: string; readonly bg: BgRec; readonly wgX: number }
    | { readonly kind: "copy"; readonly src: BufRec; readonly srcOff: number; readonly dst: BufRec; readonly dstOff: number; readonly size: number };

  const buffers: BufRec[] = [];
  const bufMap = new WeakMap<StudioWebGpuPoolBufferLike, BufRec>();
  const bgMap = new WeakMap<object, BgRec>();
  const pipeMap = new WeakMap<object, string>();
  const dispatches: Array<{ readonly entryPoint: string; readonly wgX: number }> = [];

  const createShaderModule = vi.fn((desc: { readonly label?: string; readonly code: string }) => ({ label: desc.label }));
  const createComputePipelineAsync = vi.fn(async (desc: { readonly label: string; readonly layout: "auto"; readonly compute: { readonly module: unknown; readonly entryPoint: string } }) => {
    const p = { label: desc.label, getBindGroupLayout: (i: number) => ({ i }) };
    pipeMap.set(p, desc.compute.entryPoint);
    return p;
  });
  const createBuffer = vi.fn((desc: { readonly label: string; readonly size: number; readonly usage: number }): StudioWebGpuPoolBufferLike => {
    const rec: BufRec = { label: desc.label, size: desc.size, usage: desc.usage, bytes: new Uint8Array(desc.size), destroyed: false };
    buffers.push(rec);
    const handle: StudioWebGpuPoolBufferLike = {
      size: desc.size,
      usage: desc.usage,
      async mapAsync() {},
      getMappedRange(offset = 0, size = rec.size - offset) { return rec.bytes.slice(offset, offset + size).buffer; },
      unmap() {},
      destroy() { rec.destroyed = true; },
    };
    bufMap.set(handle, rec);
    return handle;
  });

  const device: StudioBg3dPrefixSumDeviceLike = {
    queue: {
      writeBuffer(buffer, bufferOffset, data) {
        const rec = bufMap.get(buffer);
        const src = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        if (rec) rec.bytes.set(src.subarray(0, Math.min(src.byteLength, rec.size - bufferOffset)), bufferOffset);
      },
      submit(commandBuffers) {
        if (options.failOnSubmit) throw new Error("mock prefix-sum submit error");
        for (const cmd of commandBuffers) {
          const ops = (cmd as { readonly ops: readonly CmdOp[] }).ops;
          for (const op of ops) {
            if (op.kind === "copy") {
              op.dst.bytes.set(op.src.bytes.subarray(op.srcOff, op.srcOff + op.size), op.dstOff);
              continue;
            }
            dispatches.push({ entryPoint: op.entryPoint, wgX: op.wgX });
            const uView = new DataView(op.bg.entries.get(0)!.bytes.buffer);
            const elementCount = uView.getUint32(0, true);
            const blockCount = uView.getUint32(4, true);
            if (op.entryPoint === STUDIO_BG3D_PREFIX_SUM_SCAN_ENTRY_POINT) {
              const normalize = uView.getUint32(24, true) !== 0;
              const inFlags = new Uint32Array(op.bg.entries.get(1)!.bytes.buffer);
              const outLocal = new Uint32Array(op.bg.entries.get(2)!.bytes.buffer);
              const outBlocks = new Uint32Array(op.bg.entries.get(3)!.bytes.buffer);
              simulateBlellochBlockScanPass(inFlags, outLocal, outBlocks, elementCount, blockCount, normalize, op.wgX);
            } else if (op.entryPoint === STUDIO_BG3D_PREFIX_SUM_COMPACT_ENTRY_POINT) {
              const flags = new Uint32Array(op.bg.entries.get(1)!.bytes.buffer);
              const localOff = new Uint32Array(op.bg.entries.get(2)!.bytes.buffer);
              const inIds = new Uint32Array(op.bg.entries.get(4)!.bytes.buffer);
              const blockOff = new Uint32Array(op.bg.entries.get(5)!.bytes.buffer);
              const outIds = new Uint32Array(op.bg.entries.get(6)!.bytes.buffer);
              const outInd = new Uint32Array(op.bg.entries.get(7)!.bytes.buffer);
              let totalVisible = 0;
              if (elementCount > 0) {
                const last = elementCount - 1;
                totalVisible = (blockOff[Math.floor(last / 128)]! + localOff[last]! + (flags[last]! !== 0 ? 1 : 0)) >>> 0;
              }
              outInd[0] = uView.getUint32(8, true);
              outInd[1] = totalVisible;
              outInd[2] = uView.getUint32(12, true);
              outInd[3] = uView.getUint32(16, true);
              outInd[4] = uView.getUint32(20, true);
              for (let i = 0; i < elementCount; i += 1) {
                if (flags[i]! !== 0) outIds[blockOff[Math.floor(i / 128)]! + localOff[i]!] = inIds[i]!;
              }
            }
          }
        }
      },
    },
    createShaderModule,
    createBuffer,
    createComputePipelineAsync,
    createBindGroup(desc) {
      const entries = new Map<number, BufRec>();
      for (const e of desc.entries) {
        const rec = bufMap.get(e.resource.buffer);
        if (rec) entries.set(e.binding, rec);
      }
      const handle = { label: desc.label };
      bgMap.set(handle, { entries });
      return handle;
    },
    createCommandEncoder() {
      const ops: CmdOp[] = [];
      return {
        beginComputePass() {
          let entryPoint = "";
          let bg: BgRec | null = null;
          return {
            setPipeline(p) { entryPoint = pipeMap.get(p) ?? ""; },
            setBindGroup(_idx, bindGroup) { bg = bgMap.get(bindGroup as object) ?? null; },
            dispatchWorkgroups(x) { if (bg) ops.push({ kind: "dispatch", entryPoint, bg, wgX: x }); },
            end() {},
          };
        },
        copyBufferToBuffer(src, srcOff, dst, dstOff, size) {
          const s = bufMap.get(src); const d = bufMap.get(dst);
          if (s && d) ops.push({ kind: "copy", src: s, srcOff, dst: d, dstOff, size });
        },
        finish() { return { ops }; },
      };
    },
  };

  return { device, buffers, dispatches, createShaderModule, createComputePipelineAsync, createBuffer };
}

describe("BG3D WGSL 공유 메모리 Blelloch Prefix-Sum DrawIndexedIndirect 스트림 컴팩션", () => {
  it("WGSL 정적 계약·균일 제어 흐름 workgroupBarrier() 검증과 비균일 배리어 탐지를 확인한다", () => {
    const valid = validateStudioBg3dPrefixSumCompactionWgsl();
    expect(valid.valid).toBe(true);
    expect(valid.errors).toEqual([]);
    expect(valid.entryPoints).toEqual([STUDIO_BG3D_PREFIX_SUM_SCAN_ENTRY_POINT, STUDIO_BG3D_PREFIX_SUM_COMPACT_ENTRY_POINT]);
    expect(valid.workgroupSizes).toEqual([[STUDIO_BG3D_PREFIX_SUM_WORKGROUP_SIZE, 1, 1], [STUDIO_BG3D_PREFIX_SUM_WORKGROUP_SIZE, 1, 1]]);
    expect(valid.hasWorkgroupSharedScan).toBe(true);
    expect(valid.barrierCount).toBeGreaterThanOrEqual(4);
    expect(valid.barriersInUniformControlFlow).toBe(true);
    expect(valid.writesDrawIndexedIndirect).toBe(true);
    expect(valid.storageBufferCount).toBe(7);

    // Tint/Dawn이 거부하는 비균일 분기 내부 workgroupBarrier() 탐지
    const nonUniformBarrier = validateStudioBg3dPrefixSumCompactionWgsl(
      WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION.replace(
        "workgroupBarrier();\n    if (tid < d) {",
        "if (tid < d) {\n      workgroupBarrier();",
      ),
    );
    expect(nonUniformBarrier.valid).toBe(false);
    expect(nonUniformBarrier.barriersInUniformControlFlow).toBe(false);
    expect(nonUniformBarrier.errors.some((e) => e.includes("비균일 분기"))).toBe(true);

    // 조기 return 이후 workgroupBarrier() 탐지
    const earlyReturn = validateStudioBg3dPrefixSumCompactionWgsl(
      WGSL_STUDIO_BG3D_PREFIX_SUM_COMPACTION.replace("let tid = lid.x;", "let tid = lid.x;\n  if (tid >= 32u) { return; }"),
    );
    expect(earlyReturn.valid).toBe(false);
    expect(earlyReturn.errors.some((e) => e.includes("조기 return"))).toBe(true);
  });

  it("단일·다중 블록(0~2,049 원소)에서 WGSL Blelloch 시뮬레이션과 CPU 참조가 비트 단위로 일치한다", async () => {
    for (const n of [0, 1, 2, 63, 64, 65, 127, 128, 129, 255, 256, 257, 513, 2049]) {
      const flags = new Uint32Array(n);
      const ids = new Uint32Array(n);
      for (let i = 0; i < n; i += 1) {
        flags[i] = (i * 17 + 3) % 5 === 0 || i === n - 1 ? 2 : 0; // 비-1 양수 플래그도 1로 정규화
        ids[i] = 10_000 + i * 7;
      }
      const cpu = runStudioBg3dPrefixSumCompactionCpu({
        visibilityFlags: flags, instanceIds: ids,
        drawTemplate: { indexCount: 72, firstIndex: 12, baseVertex: -16, firstInstance: 4 },
      });

      const harness = createExecutingPrefixSumGpuHarness();
      const gpu = await dispatchStudioBg3dPrefixSumCompactionWebGpu({
        device: harness.device, visibilityFlags: flags, instanceIds: ids,
        drawTemplate: { indexCount: 72, firstIndex: 12, baseVertex: -16, firstInstance: 4 },
        readback: true, useDevicePool: false,
      });
      expect(gpu.status).toBe("dispatched");
      if (gpu.status !== "dispatched") return;
      expect(gpu.visibleCount).toBe(cpu.visibleCount);
      expect(Array.from(gpu.compactedInstanceIds ?? [])).toEqual(Array.from(cpu.compactedInstanceIds));
      expect(Array.from(gpu.indirectArgsU32 ?? [])).toEqual(Array.from(cpu.indirectArgsU32));
      expect(gpu.indirectArgsU32?.[1]).toBe(cpu.visibleCount);
      expect(new DataView(gpu.indirectArgsU32!.buffer, gpu.indirectArgsU32!.byteOffset, 20).getInt32(12, true)).toBe(-16);
      gpu.gpuCompactedIdsBuffer.destroy();
      gpu.gpuIndirectArgsBuffer.destroy();
    }
  });

  it("실행형 모의 WebGPU 디바이스로 다중 블록(310원소) 컴팩션 + 웜 프레임 createPipeline=0, createBuffer=0을 검증한다", async () => {
    const count = 310;
    const flagsFrame1 = new Uint8Array(count);
    const flagsFrame2 = new Uint8Array(count);
    const ids = new Uint32Array(count);
    for (let i = 0; i < count; i += 1) {
      ids[i] = 500 + i;
      flagsFrame1[i] = i % 3 === 0 ? 1 : 0;
      flagsFrame2[i] = i % 4 === 0 ? 1 : 0;
    }

    const harness = createExecutingPrefixSumGpuHarness();
    const cpu1 = runStudioBg3dPrefixSumCompactionCpu({ visibilityFlags: flagsFrame1, instanceIds: ids, drawTemplate: { indexCount: 36, firstIndex: 6, baseVertex: 10, firstInstance: 0 } });
    const frame1 = await dispatchStudioBg3dPrefixSumCompactionWebGpu({
      device: harness.device, visibilityFlags: flagsFrame1, instanceIds: ids,
      drawTemplate: { indexCount: 36, firstIndex: 6, baseVertex: 10, firstInstance: 0 },
      readback: true, useDevicePool: true,
    });

    expect(frame1.status).toBe("dispatched");
    if (frame1.status !== "dispatched") return;
    expect(frame1.blockCount).toBe(Math.ceil(count / STUDIO_BG3D_PREFIX_SUM_BLOCK_ELEMENTS));
    expect(frame1.warmPipelineHit).toBe(false);
    expect(frame1.pooledBuffersReused).toBe(0);
    expect(frame1.gpuIndirectArgsBuffer.usage! & STUDIO_WEBGPU_BUFFER_USAGE.INDIRECT).toBe(STUDIO_WEBGPU_BUFFER_USAGE.INDIRECT);
    expect(frame1.visibleCount).toBe(cpu1.visibleCount);
    expect(Array.from(frame1.compactedInstanceIds ?? [])).toEqual(Array.from(cpu1.compactedInstanceIds));
    expect(Array.from(frame1.indirectArgsU32 ?? [])).toEqual(Array.from(cpu1.indirectArgsU32));
    expect(harness.createShaderModule).toHaveBeenCalledTimes(1);
    expect(harness.createComputePipelineAsync).toHaveBeenCalledTimes(2);

    // 웜 프레임 2: 파이프라인·셰이더·버퍼 생성 0회!
    const shadersBefore = harness.createShaderModule.mock.calls.length;
    const pipesBefore = harness.createComputePipelineAsync.mock.calls.length;
    const bufsBefore = harness.createBuffer.mock.calls.length;
    const cpu2 = runStudioBg3dPrefixSumCompactionCpu({ visibilityFlags: flagsFrame2, instanceIds: ids, drawTemplate: { indexCount: 48, firstIndex: 0, baseVertex: -4, firstInstance: 2 } });

    const frame2 = await dispatchStudioBg3dPrefixSumCompactionWebGpu({
      device: harness.device, visibilityFlags: flagsFrame2, instanceIds: ids,
      drawTemplate: { indexCount: 48, firstIndex: 0, baseVertex: -4, firstInstance: 2 },
      readback: true, useDevicePool: true,
    });
    expect(frame2.status).toBe("dispatched");
    if (frame2.status !== "dispatched") return;
    expect(frame2.warmPipelineHit).toBe(true);
    expect(frame2.pooledBuffersReused).toBe(12);
    expect(harness.createShaderModule.mock.calls.length - shadersBefore).toBe(0);
    expect(harness.createComputePipelineAsync.mock.calls.length - pipesBefore).toBe(0);
    expect(harness.createBuffer.mock.calls.length - bufsBefore).toBe(0);
    expect(frame2.visibleCount).toBe(cpu2.visibleCount);
    expect(Array.from(frame2.compactedInstanceIds ?? [])).toEqual(Array.from(cpu2.compactedInstanceIds));
    expect(frame2.indirectArgsU32?.[0]).toBe(48);
    expect(frame2.indirectArgsU32?.[1]).toBe(cpu2.visibleCount);
    expect(frame2.indirectArgsU32?.[4]).toBe(2);

    disposeStudioWebGpuDevicePool(harness.device);
    expect(harness.buffers.every((b) => b.destroyed)).toBe(true);
  });

  it("ADR-0018: 장치 누락·원소 상한 초과·제출 오류 시 자동 폴백 없이 실패를 반환하고 대여 버퍼를 폐기한다", async () => {
    const noDev = await dispatchStudioBg3dPrefixSumCompactionWebGpu({
      device: null, visibilityFlags: new Uint8Array([1, 0]), instanceIds: new Uint32Array([1, 2]), drawTemplate: { indexCount: 36 },
    });
    expect(noDev).toMatchObject({ status: "unavailable", reason: "device-missing", autoFallbackOccurred: false });

    const harness = createExecutingPrefixSumGpuHarness({ failOnSubmit: true });
    const over = await dispatchStudioBg3dPrefixSumCompactionWebGpu({
      device: harness.device,
      visibilityFlags: new Uint8Array(STUDIO_BG3D_PREFIX_SUM_MAX_ELEMENTS + 1),
      instanceIds: new Uint32Array(STUDIO_BG3D_PREFIX_SUM_MAX_ELEMENTS + 1),
      drawTemplate: { indexCount: 36 },
    });
    expect(over).toMatchObject({ status: "unavailable", reason: "element-limit-exceeded", autoFallbackOccurred: false });

    const failed = await dispatchStudioBg3dPrefixSumCompactionWebGpu({
      device: harness.device,
      visibilityFlags: new Uint8Array([1, 0, 1]), instanceIds: new Uint32Array([10, 20, 30]),
      drawTemplate: { indexCount: 36 }, readback: false, useDevicePool: true,
    });
    expect(failed).toMatchObject({ status: "failed", reason: "dispatch-failed", autoFallbackOccurred: false });
    expect(harness.buffers.length).toBeGreaterThan(0);
    expect(harness.buffers.every((b) => b.destroyed)).toBe(true);
    expect(STUDIO_BG3D_PREFIX_SUM_INDIRECT_BYTES).toBe(20);
    disposeStudioWebGpuDevicePool(harness.device);
  });
});
