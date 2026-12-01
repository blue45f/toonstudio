/**
 * WebGPU D2Q9 LBM 습식 수채/먹번짐 컴퓨트 런타임 (`studio-wet-paper-lbm-wgsl.ts` 커널의 준비 확인 래퍼).
 *
 * - 지연 로드 전용(`studio-eager-graph +0B`).
 * - `prepare()` 가 이 장치에서 셰이더 모듈과 계산 파이프라인(명시적 바인드 그룹 레이아웃)을 실제로 만들어 본 뒤에만
 *   `"ready"` 가 된다. 장치가 없거나, 파이프라인을 만들지 못하거나, `device.lost` 면 fail-closed로 `"cpu-fallback"` 이고
 *   기존 CPU `studio-wet-paper-host.ts` 8ms 타임슬라이스 경로가 계속 일한다.
 * - 아직 버퍼 업로드·디스패치·되읽기는 하지 않는다. `step()` 은 한 스텝에 필요한 작업 그룹 수만 알려 준다(CPU 물 패스가
 *   실제 계산을 맡는다). 균일 버퍼 바이트는 제품 CPU 물 패스와 같은 커널 상수로 채운다.
 */

import { createWetPaperKernel } from "./studio-wet-paper-kernel";
import {
  STUDIO_WET_PAPER_LBM_WGSL,
  STUDIO_WET_PAPER_LBM_WGSL_BINDINGS,
  STUDIO_WET_PAPER_LBM_WGSL_ENTRY_POINT,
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
  /** 이 격자 한 스텝에 필요한 작업 그룹 수(준비되지 않았으면 0). 이 런타임은 아직 디스패치하지 않는다. */
  readonly workgroups: number;
  readonly stepIndex: number;
  readonly cells: number;
}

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

  dispose(): void {
    this.pipeline = null;
    this.status = "disposed";
  }
}
