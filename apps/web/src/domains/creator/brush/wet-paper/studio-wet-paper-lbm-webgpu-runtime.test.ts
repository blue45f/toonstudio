import { describe, expect, it, vi } from "vitest";

import { createWetPaperKernel } from "./studio-wet-paper-kernel";
import {
  STUDIO_WET_PAPER_LBM_WGSL_FIELD_SECTIONS,
  STUDIO_WET_PAPER_LBM_WGSL_STORAGE_BUFFERS,
  packStudioWetPaperLbmParams,
} from "./studio-wet-paper-lbm-wgsl";
import { StudioWetPaperLbmWebGpuRuntime } from "./studio-wet-paper-lbm-webgpu-runtime";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./studio-wet-paper-programs";

interface MockOptions {
  /** createComputePipelineAsync 가 거부할 오류(예: 저장 버퍼 한도 초과). */
  readonly pipelineError?: Error;
  /** popErrorScope 가 돌려줄 검증 오류. */
  readonly scopeError?: { message: string };
  /** 장치의 lost 약속(없으면 영영 잃지 않는 장치). */
  readonly lost?: Promise<GPUDeviceLostInfo>;
}

/** 파이프라인 생성에 필요한 메서드만 흉내 낸 장치. 넘긴 바인드 그룹 레이아웃을 기록한다. */
function mockDevice(options: MockOptions = {}) {
  const layouts: GPUBindGroupLayoutDescriptor[] = [];
  let scopes = 0;
  const device = {
    lost: options.lost ?? new Promise<GPUDeviceLostInfo>(() => undefined),
    pushErrorScope: () => { scopes += 1; },
    popErrorScope: async () => { scopes -= 1; return options.scopeError ?? null; },
    createShaderModule: (descriptor: GPUShaderModuleDescriptor) => ({ descriptor }),
    createBindGroupLayout: (descriptor: GPUBindGroupLayoutDescriptor) => { layouts.push(descriptor); return {}; },
    createPipelineLayout: () => ({}),
    createComputePipelineAsync: async () => {
      if (options.pipelineError) throw options.pipelineError;
      return {};
    },
  };
  return { device: device as unknown as GPUDevice, layouts, openScopes: () => scopes };
}

describe("StudioWetPaperLbmWebGpuRuntime", () => {
  it("WebGPU 장치가 없으면 cpu-fallback 이고 작업 그룹을 내지 않는다", async () => {
    const fallback = new StudioWetPaperLbmWebGpuRuntime(null, { width: 64, height: 64 });
    expect(fallback.getStatus()).toBe("cpu-fallback");
    expect(await fallback.prepare()).toBe("cpu-fallback");
    expect(fallback.step().workgroups).toBe(0);
    await expect(fallback.dispatchPilot({
      fIn: new Float32Array(0), rhoIn: new Float32Array(0),
      fields: new Float32Array(0), wall: new Uint32Array(0),
    })).rejects.toThrow("준비된 WebGPU 계산 장치");
  });

  it("장치가 있어도 파이프라인을 만들어 보기 전에는 ready 가 아니고, 만든 뒤에만 작업 그룹을 낸다", async () => {
    const { device, layouts, openScopes } = mockDevice();
    const gpu = new StudioWetPaperLbmWebGpuRuntime(device, { width: 64, height: 64 });
    expect(gpu.getStatus()).toBe("pending");
    expect(gpu.step().workgroups).toBe(0);
    expect(await gpu.prepare()).toBe("ready");
    expect(openScopes()).toBe(0);
    expect(gpu.getEntryPoint()).toBe("wet_paper_lbm_step");
    expect(gpu.getShaderSource()).toContain("@compute @workgroup_size(64)");
    const step1 = gpu.step();
    expect(step1.workgroups).toBe(64);
    expect(step1.stepIndex).toBe(1);
    // 명시적 레이아웃: 균일 버퍼 1개 + 저장 버퍼 7개(WebGPU 기본 한도 8 이하).
    const entries = [...(layouts[0]?.entries ?? [])];
    expect(entries.map((entry) => entry.binding)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const storage = entries.filter((entry) => entry.buffer?.type === "storage" || entry.buffer?.type === "read-only-storage");
    expect(storage).toHaveLength(STUDIO_WET_PAPER_LBM_WGSL_STORAGE_BUFFERS);
    expect(storage.length).toBeLessThanOrEqual(8);
    gpu.markDeviceLost();
    expect(gpu.step().status).toBe("device-lost");
    gpu.dispose();
    expect(gpu.getStatus()).toBe("disposed");
  });

  it("파이프라인 생성이 거부되거나 검증 오류가 나면 cpu-fallback 이다(오류 범위는 늘 닫는다)", async () => {
    for (const options of [
      { pipelineError: new Error("The number of storage buffers (11) in the Compute stage exceeds the maximum per-stage limit (8).") },
      { scopeError: { message: "validation" } },
    ]) {
      const { device, openScopes } = mockDevice(options);
      const gpu = new StudioWetPaperLbmWebGpuRuntime(device, { width: 32, height: 32 });
      expect(await gpu.prepare()).toBe("cpu-fallback");
      expect(openScopes()).toBe(0);
      expect(gpu.step().workgroups).toBe(0);
    }
  });

  it("준비하는 동안 장치를 잃으면 ready 로 바뀌지 않는다", async () => {
    const { device } = mockDevice();
    const gpu = new StudioWetPaperLbmWebGpuRuntime(device, { width: 32, height: 32 });
    const preparing = gpu.prepare();
    gpu.markDeviceLost();
    expect(await preparing).toBe("device-lost");
  });

  it("이미 잃은 장치는 파이프라인이 만들어져도 ready 가 아니고, 나중에 잃으면 작업 그룹을 내지 않는다", async () => {
    const lostInfo = { reason: "destroyed", message: "destroyed" } as unknown as GPUDeviceLostInfo;
    // 잃은 장치에서도 createComputePipelineAsync 가 resolve 되는 경우(SwiftShader 실측)를 흉내 낸다.
    const already = mockDevice({ lost: Promise.resolve(lostInfo) });
    const stale = new StudioWetPaperLbmWebGpuRuntime(already.device, { width: 32, height: 32 });
    expect(await stale.prepare()).toBe("device-lost");
    expect(already.openScopes()).toBe(0);
    expect(stale.step().workgroups).toBe(0);

    let loseLater: (info: GPUDeviceLostInfo) => void = () => undefined;
    const later = mockDevice({ lost: new Promise<GPUDeviceLostInfo>((resolve) => { loseLater = resolve; }) });
    const gpu = new StudioWetPaperLbmWebGpuRuntime(later.device, { width: 32, height: 32 });
    expect(await gpu.prepare()).toBe("ready");
    expect(gpu.step().workgroups).toBe(16);
    loseLater(lostInfo);
    await Promise.resolve();
    expect(gpu.getStatus()).toBe("device-lost");
    expect(gpu.step().workgroups).toBe(0);

    // 해제한 런타임은 나중에 장치를 잃어도 disposed 로 남는다.
    let loseDisposed: (info: GPUDeviceLostInfo) => void = () => undefined;
    const disposedDevice = mockDevice({ lost: new Promise<GPUDeviceLostInfo>((resolve) => { loseDisposed = resolve; }) });
    const disposed = new StudioWetPaperLbmWebGpuRuntime(disposedDevice.device, { width: 32, height: 32 });
    disposed.dispose();
    loseDisposed(lostInfo);
    await Promise.resolve();
    expect(disposed.getStatus()).toBe("disposed");
  });

  it("균일 버퍼는 제품 CPU 물 패스와 같은 커널 상수로 채운다(기본은 먹 번짐 확산 프로그램)", () => {
    const { device } = mockDevice();
    const kernel = createWetPaperKernel(STUDIO_WET_PAPER_BAKE_PROGRAMS["moxi-sumi-dispersion"]);
    const runtime = new StudioWetPaperLbmWebGpuRuntime(device, { width: 40, height: 24 });
    expect(new Uint8Array(runtime.getUniformBytes())).toEqual(new Uint8Array(packStudioWetPaperLbmParams(40, 24, kernel)));
    const other = createWetPaperKernel(STUDIO_WET_PAPER_BAKE_PROGRAMS["chu-tai-dry-brush"]);
    const custom = new StudioWetPaperLbmWebGpuRuntime(device, { width: 40, height: 24, kernel: other });
    expect(new Uint8Array(custom.getUniformBytes())).toEqual(new Uint8Array(packStudioWetPaperLbmParams(40, 24, other)));
  });

  it("dispatchPilot readback copies fOut, rhoOut, velocity into one Float32Array surviving unmap without ArrayBuffer.prototype.slice", async () => {
    vi.stubGlobal("GPUBufferUsage", { UNIFORM: 64, STORAGE: 128, COPY_SRC: 4, COPY_DST: 8, MAP_READ: 1 });
    vi.stubGlobal("GPUMapMode", { READ: 1 });
    const cells = 64;
    const totalFloats = (9 + 1 + 2) * cells;
    const stagingRef: { floats: Float32Array | null } = { floats: null };
    const device = {
      lost: new Promise<GPUDeviceLostInfo>(() => undefined),
      limits: {
        maxStorageBuffersPerShaderStage: 8,
        maxStorageBufferBindingSize: 1_048_576,
        maxBufferSize: 1_048_576,
        maxComputeWorkgroupsPerDimension: 65_535,
      },
      pushErrorScope: vi.fn(),
      popErrorScope: vi.fn(async () => null),
      createShaderModule: vi.fn(() => ({})),
      createBindGroupLayout: vi.fn(() => ({})),
      createPipelineLayout: vi.fn(() => ({})),
      createComputePipelineAsync: vi.fn(async () => ({ getBindGroupLayout: vi.fn(() => ({})) })),
      createBindGroup: vi.fn(() => ({})),
      createBuffer: vi.fn((descriptor: GPUBufferDescriptor) => {
        const storage = new ArrayBuffer(Number(descriptor.size));
        const isStaging = descriptor.usage === (8 | 1);
        const floats = new Float32Array(storage);
        if (isStaging) {
          floats[0] = 1.25;
          floats[9 * cells] = 2.5;
          floats[10 * cells] = 3.75;
          stagingRef.floats = floats;
        }
        return {
          size: descriptor.size,
          mapAsync: vi.fn(async () => undefined),
          getMappedRange: vi.fn(() => storage),
          unmap: vi.fn(() => { if (isStaging) floats.fill(-99); }),
          destroy: vi.fn(),
        };
      }),
      createCommandEncoder: vi.fn(() => ({
        beginComputePass: vi.fn(() => ({
          setPipeline: vi.fn(),
          setBindGroup: vi.fn(),
          dispatchWorkgroups: vi.fn(),
          end: vi.fn(),
        })),
        copyBufferToBuffer: vi.fn(),
        finish: vi.fn(() => ({})),
      })),
      queue: { submit: vi.fn() },
    } as unknown as GPUDevice;
    const sliceSpy = vi.spyOn(ArrayBuffer.prototype, "slice");
    try {
      const runtime = new StudioWetPaperLbmWebGpuRuntime(device, { width: 8, height: 8 });
      expect(await runtime.prepare()).toBe("ready");
      const out = await runtime.dispatchPilot({
        fIn: new Float32Array(9 * cells),
        rhoIn: new Float32Array(cells),
        fields: new Float32Array(STUDIO_WET_PAPER_LBM_WGSL_FIELD_SECTIONS.total * cells),
        wall: new Uint32Array(cells),
      });
      expect(sliceSpy).not.toHaveBeenCalled();
      expect(out.fOut.buffer).toBe(out.rhoOut.buffer);
      expect(out.fOut.buffer).toBe(out.velocity.buffer);
      expect(out.fOut.buffer.byteLength).toBe(totalFloats * 4);
      expect(out.fOut.buffer).not.toBe(stagingRef.floats?.buffer);
      expect(out.fOut[0]).toBe(1.25);
      expect(out.rhoOut[0]).toBe(2.5);
      expect(out.velocity[0]).toBe(3.75);
      runtime.dispose();
    } finally {
      sliceSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
