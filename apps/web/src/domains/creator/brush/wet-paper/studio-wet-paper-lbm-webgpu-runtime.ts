/**
 * WebGPU D2Q9 LBM 습식 수채/먹번짐 컴퓨트 런타임 (`studio-wet-paper-lbm-wgsl.ts` 커널의 준비 확인 래퍼).
 *
 * - 지연 로드 전용(`studio-eager-graph +0B`).
 * - `prepare()` 가 이 장치에서 셰이더 모듈과 계산 파이프라인(명시적 바인드 그룹 레이아웃)을 실제로 만들어 본 뒤에만
 *   `"ready"` 가 된다. 장치가 없거나, 파이프라인을 만들지 못하거나, `device.lost` 면 fail-closed로 `"cpu-fallback"` 이고
 *   기존 CPU `studio-wet-paper-host.ts` 8ms 타임슬라이스 경로가 계속 일한다.
 * - 제품의 `step()` 은 준비 상태와 작업 그룹 수만 보고한다. 작은 실험 격자는 명시적으로 `dispatchPilot()` 를
 *   호출해야 업로드·디스패치·되읽기를 한다. 제품의 물 계산과 CPU 경로는 바꾸지 않는다.
 */

import { createWetPaperKernel } from "./studio-wet-paper-kernel";
import {
  STUDIO_WET_PAPER_LBM_WGSL,
  STUDIO_WET_PAPER_LBM_WGSL_BINDINGS,
  STUDIO_WET_PAPER_LBM_WGSL_ENTRY_POINT,
  STUDIO_WET_PAPER_LBM_WGSL_FIELD_SECTIONS,
  STUDIO_WET_PAPER_LBM_WGSL_STORAGE_BUFFERS,
  STUDIO_WET_PAPER_LBM_WGSL_WORKGROUP_SIZE,
  packStudioWetPaperLbmParams,
} from "./studio-wet-paper-lbm-wgsl";
import { STUDIO_WET_PAPER_BAKE_PROGRAMS } from "./studio-wet-paper-programs";

import type { StudioWetPaperLbmKernelParams } from "./studio-wet-paper-lbm-wgsl";

export interface StudioWetPaperLbmWebGpuConfig {
  readonly width: number;
  readonly height: number;
  /** 커널 상수. 없으면 먹 번짐 확산 프로그램(moxi-sumi-dispersion)의 커널을 쓴다(CPU 물 패스와 같은 식). */
  readonly kernel?: StudioWetPaperLbmKernelParams;
}

/** `pending` 은 장치는 있으나 아직 `prepare()` 로 파이프라인을 만들어 보지 않은 상태다. */
export type StudioWetPaperLbmGpuStatus = "pending" | "ready" | "cpu-fallback" | "device-lost" | "disposed";

export interface StudioWetPaperLbmStepReport {
  readonly status: StudioWetPaperLbmGpuStatus;
  /** 이 격자 한 스텝에 필요한 작업 그룹 수(준비되지 않았으면 0). 이 보고용 메서드는 디스패치하지 않는다. */
  readonly workgroups: number;
  readonly stepIndex: number;
  readonly cells: number;
}

export interface StudioWetPaperLbmPilotInput {
  readonly fIn: Float32Array;
  readonly rhoIn: Float32Array;
  /** `packStudioWetPaperLbmFields()` 로 만든 필드 평면. */
  readonly fields: Float32Array;
  /** GPU 표준 스칼라 형식으로 올리는 벽 마스크. */
  readonly wall: Uint32Array;
}

export interface StudioWetPaperLbmPilotOutput {
  readonly fOut: Float32Array;
  readonly rhoOut: Float32Array;
  /** 셀 순서의 교차 배치 (x, y). */
  readonly velocity: Float32Array;
}

const PILOT_MAX_CELLS = 16_384;
const LBM_DIRECTIONS = 9;

/** GPUShaderStage.COMPUTE(전역 상수가 없는 환경에서도 쓰려고 값으로 둔다). */
const COMPUTE_STAGE = 0x4;

/** 커널의 바인드 그룹 레이아웃(읽기 전용 평면은 fields 하나로 묶여 저장 버퍼 7개). */
function bindGroupLayoutEntries(): GPUBindGroupLayoutEntry[] {
  const binding = STUDIO_WET_PAPER_LBM_WGSL_BINDINGS;
  const entry = (index: number, type: GPUBufferBindingType): GPUBindGroupLayoutEntry => ({
    binding: index,
    visibility: COMPUTE_STAGE,
    buffer: { type },
  });
  return [
    entry(binding.params, "uniform"),
    entry(binding.fIn, "read-only-storage"),
    entry(binding.fOut, "storage"),
    entry(binding.rhoIn, "read-only-storage"),
    entry(binding.rhoOut, "storage"),
    entry(binding.fields, "read-only-storage"),
    entry(binding.wall, "read-only-storage"),
    entry(binding.velocity, "storage"),
  ];
}

let defaultKernel: StudioWetPaperLbmKernelParams | null = null;

function defaultLbmKernel(): StudioWetPaperLbmKernelParams {
  defaultKernel ??= createWetPaperKernel(STUDIO_WET_PAPER_BAKE_PROGRAMS["moxi-sumi-dispersion"]);
  return defaultKernel;
}

export class StudioWetPaperLbmWebGpuRuntime {
  private readonly device: GPUDevice | null;
  private readonly width: number;
  private readonly height: number;
  private readonly cells: number;
  private readonly uniformData: ArrayBuffer;
  private status: StudioWetPaperLbmGpuStatus;
  private pipeline: GPUComputePipeline | null = null;
  private preparing: Promise<StudioWetPaperLbmGpuStatus> | null = null;
  private stepCount = 0;
  private pilotInFlight = false;

  constructor(device: GPUDevice | null, config: StudioWetPaperLbmWebGpuConfig) {
    this.device = device;
    this.width = Math.max(8, Math.floor(config.width));
    this.height = Math.max(8, Math.floor(config.height));
    this.cells = this.width * this.height;
    this.uniformData = packStudioWetPaperLbmParams(this.width, this.height, config.kernel ?? defaultLbmKernel());
    this.status = device ? "pending" : "cpu-fallback";
    // 잃은(파괴된) 장치에서도 createComputePipelineAsync 는 resolve 되고 오류 범위도 비어 있어(SwiftShader 실측),
    // 파이프라인 생성만으로는 분실을 알 수 없다. 장치의 lost 약속을 직접 구독한다. 이미 잃은 장치라면 이 콜백이
    // prepare() 의 비동기 단계보다 먼저 실행돼 ready 가 되지 않는다.
    void device?.lost?.then(() => {
      if (this.status !== "disposed") this.markDeviceLost();
    });
  }

  getStatus(): StudioWetPaperLbmGpuStatus {
    return this.status;
  }

  getShaderSource(): string {
    return STUDIO_WET_PAPER_LBM_WGSL;
  }

  getEntryPoint(): string {
    return STUDIO_WET_PAPER_LBM_WGSL_ENTRY_POINT;
  }

  /** 균일 버퍼 바이트 사본(64 B, 제품 CPU 물 패스와 같은 커널 상수). */
  getUniformBytes(): ArrayBuffer {
    return this.uniformData.slice(0);
  }

  /** 이 장치에서 계산 파이프라인을 실제로 만들어 본다. 성공해야 `"ready"`, 실패하면 `"cpu-fallback"` 이다. */
  prepare(): Promise<StudioWetPaperLbmGpuStatus> {
    this.preparing ??= this.createPipeline();
    return this.preparing;
  }

  private async createPipeline(): Promise<StudioWetPaperLbmGpuStatus> {
    const device = this.device;
    if (this.status !== "pending" || !device) return this.status;
    let pipeline: GPUComputePipeline | null = null;
    let failed = false;
    try {
      device.pushErrorScope("validation");
      try {
        const module = device.createShaderModule({ code: STUDIO_WET_PAPER_LBM_WGSL });
        const layout = device.createPipelineLayout({
          bindGroupLayouts: [device.createBindGroupLayout({ entries: bindGroupLayoutEntries() })],
        });
        pipeline = await device.createComputePipelineAsync({
          layout,
          compute: { module, entryPoint: STUDIO_WET_PAPER_LBM_WGSL_ENTRY_POINT },
        });
      } catch {
        failed = true;
      } finally {
        if (await device.popErrorScope()) failed = true;
      }
    } catch {
      failed = true;
    }
    // 준비하는 동안 장치를 잃었거나 해제됐으면 그 상태를 지킨다.
    if (this.status !== "pending") return this.status;
    this.pipeline = failed ? null : pipeline;
    this.status = this.pipeline ? "ready" : "cpu-fallback";
    return this.status;
  }

  markDeviceLost(): void {
    this.pipeline = null;
    this.status = "device-lost";
  }

  step(): StudioWetPaperLbmStepReport {
    if (this.status !== "ready" || !this.pipeline) {
      return { status: this.status, workgroups: 0, stepIndex: this.stepCount, cells: this.cells };
    }
    this.stepCount += 1;
    return {
      status: "ready",
      workgroups: Math.ceil(this.cells / STUDIO_WET_PAPER_LBM_WGSL_WORKGROUP_SIZE),
      stepIndex: this.stepCount,
      cells: this.cells,
    };
  }

  /** 격리가 확인된 소형 테스트 격자에서 흐름층 셰이더 한 스텝만 실행한다. */
  async dispatchPilot(input: StudioWetPaperLbmPilotInput): Promise<StudioWetPaperLbmPilotOutput> {
    if (this.pilotInFlight) throw new Error("습식 흐름층 검증을 이미 실행 중입니다.");
    const { device, cells } = this;
    const pipeline = this.pipeline;
    if (!device || this.status !== "ready" || !pipeline || typeof GPUBufferUsage === "undefined"
      || typeof GPUMapMode === "undefined") {
      throw new Error("준비된 WebGPU 계산 장치가 필요합니다.");
    }
    if (!Number.isSafeInteger(cells) || cells > PILOT_MAX_CELLS
      || input.fIn.length !== LBM_DIRECTIONS * cells || input.rhoIn.length !== cells
      || input.fields.length !== STUDIO_WET_PAPER_LBM_WGSL_FIELD_SECTIONS.total * cells
      || input.wall.length !== cells) {
      throw new RangeError("습식 흐름층 검증 격자 크기 또는 입력 평면이 맞지 않습니다.");
    }
    const workgroups = Math.ceil(cells / STUDIO_WET_PAPER_LBM_WGSL_WORKGROUP_SIZE);
    const flowBytes = input.fIn.byteLength;
    const densityBytes = input.rhoIn.byteLength;
    const velocityBytes = 2 * densityBytes;
    const readbackBytes = flowBytes + densityBytes + velocityBytes;
    if (device.limits.maxStorageBuffersPerShaderStage < STUDIO_WET_PAPER_LBM_WGSL_STORAGE_BUFFERS
      || flowBytes > device.limits.maxStorageBufferBindingSize
      || readbackBytes > device.limits.maxBufferSize
      || workgroups > device.limits.maxComputeWorkgroupsPerDimension) {
      throw new RangeError("장치의 WebGPU 계산 버퍼 또는 작업 그룹 한도를 초과했습니다.");
    }

    this.pilotInFlight = true;
    const buffers: GPUBuffer[] = [];
    const allocate = (size: number, usage: GPUBufferUsageFlags, bytes?: Uint8Array): GPUBuffer => {
      const buffer = device.createBuffer({ size, usage, mappedAtCreation: bytes !== undefined });
      buffers.push(buffer);
      if (bytes) {
        new Uint8Array(buffer.getMappedRange()).set(bytes);
        buffer.unmap();
      }
      return buffer;
    };
    const upload = (value: Float32Array | Uint32Array): GPUBuffer =>
      allocate(value.byteLength, GPUBufferUsage.STORAGE, new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    try {
      device.pushErrorScope("validation");
      let staging: GPUBuffer;
      let scopeError: GPUError | null = null;
      try {
        const storageOut = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC;
        const params = allocate(this.uniformData.byteLength, GPUBufferUsage.UNIFORM, new Uint8Array(this.uniformData));
        const fOut = allocate(flowBytes, storageOut);
        const rhoOut = allocate(densityBytes, storageOut);
        const velocity = allocate(velocityBytes, storageOut);
        staging = allocate(readbackBytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const binding = STUDIO_WET_PAPER_LBM_WGSL_BINDINGS;
        const group = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: binding.params, resource: { buffer: params } },
            { binding: binding.fIn, resource: { buffer: upload(input.fIn) } },
            { binding: binding.fOut, resource: { buffer: fOut } },
            { binding: binding.rhoIn, resource: { buffer: upload(input.rhoIn) } },
            { binding: binding.rhoOut, resource: { buffer: rhoOut } },
            { binding: binding.fields, resource: { buffer: upload(input.fields) } },
            { binding: binding.wall, resource: { buffer: upload(input.wall) } },
            { binding: binding.velocity, resource: { buffer: velocity } },
          ],
        });
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(workgroups);
        pass.end();
        encoder.copyBufferToBuffer(fOut, 0, staging, 0, flowBytes);
        encoder.copyBufferToBuffer(rhoOut, 0, staging, flowBytes, densityBytes);
        encoder.copyBufferToBuffer(velocity, 0, staging, flowBytes + densityBytes, velocityBytes);
        device.queue.submit([encoder.finish()]);
      } finally {
        scopeError = await device.popErrorScope();
      }
      if (scopeError) throw new Error(`WebGPU 흐름층 검증 실패: ${scopeError.message}`);
      await staging.mapAsync(GPUMapMode.READ);
      const mapped = new Float32Array(staging.getMappedRange());
      const copy = new Float32Array(mapped.length);
      copy.set(mapped);
      staging.unmap();
      if (this.getStatus() !== "ready") throw new Error("흐름층 검증 중 장치가 종료됐습니다.");
      return {
        fOut: new Float32Array(copy.buffer, 0, LBM_DIRECTIONS * cells),
        rhoOut: new Float32Array(copy.buffer, flowBytes, cells),
        velocity: new Float32Array(copy.buffer, flowBytes + densityBytes, 2 * cells),
      };
    } finally {
      for (const buffer of buffers) buffer.destroy();
      this.pilotInFlight = false;
    }
  }

  dispose(): void {
    this.pipeline = null;
    this.status = "disposed";
  }
}
