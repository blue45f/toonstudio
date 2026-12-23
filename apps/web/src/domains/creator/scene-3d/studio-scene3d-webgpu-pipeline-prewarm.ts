/**
 * Scene3D WebGPU 컴퓨트 파이프라인 비동기 유휴 사전 컴파일러.
 *
 * - VRM XPBD 의상 2패스(`vrm_xpbd_predict_and_pin`, `vrm_xpbd_solve_constraints_and_capsules`)와
 *   패스트레이서 메가커널(`pt_main`)의 셰이더 모듈·컴퓨트 파이프라인만 사전 컴파일한다.
 * - 스토리지·유니폼 버퍼 할당 0건, 커맨드 디스패치 0건으로 VRAM 오버헤드를 0으로 유지한다.
 * - ADR-0018: 장치 누락·손실·한도 미달·드라이버 오류 시 CPU 자동 폴백 없이 `false`를 반환한다.
 */

import { STUDIO_PATHTRACE_SHADER } from "../studio-pathtrace-wgsl";
import {
  VRM_XPBD_GARMENT_ENTRY_PREDICT_AND_PIN,
  VRM_XPBD_GARMENT_ENTRY_SOLVE_CONSTRAINTS,
  VRM_XPBD_GARMENT_MIN_STORAGE_BUFFERS,
  VRM_XPBD_GARMENT_PIPELINE_CACHE_PREFIX,
  VRM_XPBD_GARMENT_SHADER_CACHE_KEY,
  WGSL_VRM_XPBD_GARMENT_COMPUTE,
} from "../vrm/studio-vrm-webgpu-xpbd-garment-compute";
import {
  getOrCreateStudioWebGpuComputeDevicePool,
  isStudioWebGpuDeviceLost,
  type StudioWebGpuComputePipelineDeviceLike,
  type StudioWebGpuDeviceComputePool,
} from "./core-runtime/studio-webgpu-compute-device-pool";
import { STUDIO_PATHTRACE_REQUIRED_STORAGE_BUFFERS_PER_STAGE } from "./pathtrace-gpu-runtime";

export interface StudioScene3dWebGpuPipelinePrewarmOptions {
  /** 영속 WebGPU 디바이스 풀 캐시 사용 여부(기본 `true`). `false`면 풀 없이 직접 컴파일한다. */
  readonly useDevicePool?: boolean;
  /** 패스트레이서 메가커널 파이프라인 예열 여부(기본 `true`). */
  readonly includePathtrace?: boolean;
  /** VRM XPBD 의상 2패스 파이프라인 예열 여부(기본 `true`). */
  readonly includeVrmXpbd?: boolean;
  /** 파이프라인 디버그 라벨 접두사. */
  readonly label?: string;
}

export interface StudioScene3dWebGpuPipelinePrewarmResult {
  readonly pathtraceWarm: boolean;
  readonly vrmXpbdWarm: boolean;
  readonly autoFallbackOccurred: false;
}

interface PipelineGroupSpec {
  readonly cachePrefix: string;
  readonly shaderKey: string;
  readonly wgsl: string;
  readonly labelScope: string;
  readonly requiredStorageBuffers: number;
  readonly entryPoints: readonly string[];
}

const COLD_RESULT: StudioScene3dWebGpuPipelinePrewarmResult = Object.freeze({
  pathtraceWarm: false,
  vrmXpbdWarm: false,
  autoFallbackOccurred: false,
});

function hasPipelineApi(device: StudioWebGpuComputePipelineDeviceLike): boolean {
  return typeof device.createShaderModule === "function"
    && (typeof device.createComputePipelineAsync === "function" || typeof device.createComputePipeline === "function");
}

function meetsStorageLimit(device: StudioWebGpuComputePipelineDeviceLike, requiredCount: number): boolean {
  const limit = device.limits?.maxStorageBuffersPerShaderStage;
  return typeof limit !== "number" || !Number.isFinite(limit) || limit >= requiredCount;
}

async function isDeviceAlreadyLost(device: StudioWebGpuComputePipelineDeviceLike): Promise<boolean> {
  if (isStudioWebGpuDeviceLost(device)) return true;
  let lostThenable: PromiseLike<unknown> | null = null;
  try {
    const lost = device.lost;
    if (lost && (typeof lost === "object" || typeof lost === "function") && typeof (lost as { readonly then?: unknown }).then === "function") {
      lostThenable = lost as PromiseLike<unknown>;
    }
  } catch {
    return true;
  }
  if (!lostThenable) return false;
  return Promise.race([
    Promise.resolve(lostThenable).then(() => true, () => true),
    Promise.resolve().then(() => Promise.resolve()).then(() => false),
  ]);
}

async function prewarmPipelineGroup(
  device: StudioWebGpuComputePipelineDeviceLike,
  pool: StudioWebGpuDeviceComputePool | null,
  label: string,
  spec: PipelineGroupSpec,
): Promise<boolean> {
  if (!meetsStorageLimit(device, spec.requiredStorageBuffers)) return false;
  try {
    if (pool) {
      await Promise.all(spec.entryPoints.map((entryPoint) => pool.acquirePipeline(device, `${spec.cachePrefix}::${entryPoint}`, {
        wgsl: spec.wgsl,
        entryPoint,
        label: `${label}:${spec.labelScope}:${entryPoint}`,
        shaderKey: spec.shaderKey,
      })));
      return !isStudioWebGpuDeviceLost(device);
    }
    const shaderModule = device.createShaderModule({ label: `${label}:${spec.labelScope}:shader`, code: spec.wgsl });
    const compiled = await Promise.all(spec.entryPoints.map(async (entryPoint) => {
      const descriptor = { label: `${label}:${spec.labelScope}:${entryPoint}`, layout: "auto" as const, compute: { module: shaderModule, entryPoint } };
      const pipeline = typeof device.createComputePipelineAsync === "function"
        ? await device.createComputePipelineAsync(descriptor)
        : device.createComputePipeline?.(descriptor);
      return Boolean(pipeline);
    }));
    return compiled.every(Boolean) && !isStudioWebGpuDeviceLost(device);
  } catch {
    return false;
  }
}

/**
 * 전달된 WebGPU 디바이스에서 VRM XPBD와 패스트레이서 컴퓨트 파이프라인을 비동기 사전 컴파일한다.
 * 스토리지 버퍼를 일절 할당하지 않으며 실패 시 예외를 던지지 않고 `false`로 보고한다(ADR-0018).
 */
export async function prewarmStudioScene3dWebGpuPipelines(
  device: StudioWebGpuComputePipelineDeviceLike | null | undefined,
  options: StudioScene3dWebGpuPipelinePrewarmOptions = {},
): Promise<StudioScene3dWebGpuPipelinePrewarmResult> {
  if (!device || !hasPipelineApi(device) || await isDeviceAlreadyLost(device)) return COLD_RESULT;

  const usePool = options.useDevicePool !== false;
  const includePathtrace = options.includePathtrace !== false;
  const includeVrmXpbd = options.includeVrmXpbd !== false;
  const label = options.label ?? "scene3d-idle-prewarm";

  let pool: StudioWebGpuDeviceComputePool | null = null;
  if (usePool) {
    try { pool = getOrCreateStudioWebGpuComputeDevicePool(device); } catch { return COLD_RESULT; }
  }

  const [vrmXpbdWarm, pathtraceWarm] = await Promise.all([
    includeVrmXpbd ? prewarmPipelineGroup(device, pool, label, {
      cachePrefix: VRM_XPBD_GARMENT_PIPELINE_CACHE_PREFIX,
      shaderKey: VRM_XPBD_GARMENT_SHADER_CACHE_KEY,
      wgsl: WGSL_VRM_XPBD_GARMENT_COMPUTE,
      labelScope: "vrm-xpbd",
      requiredStorageBuffers: VRM_XPBD_GARMENT_MIN_STORAGE_BUFFERS,
      entryPoints: [VRM_XPBD_GARMENT_ENTRY_PREDICT_AND_PIN, VRM_XPBD_GARMENT_ENTRY_SOLVE_CONSTRAINTS],
    }) : Promise.resolve(false),
    includePathtrace ? prewarmPipelineGroup(device, pool, label, {
      cachePrefix: STUDIO_PATHTRACE_SHADER.shaderId,
      shaderKey: STUDIO_PATHTRACE_SHADER.shaderId,
      wgsl: STUDIO_PATHTRACE_SHADER.wgsl,
      labelScope: "pathtrace",
      requiredStorageBuffers: STUDIO_PATHTRACE_REQUIRED_STORAGE_BUFFERS_PER_STAGE,
      entryPoints: [STUDIO_PATHTRACE_SHADER.entryPoint],
    }) : Promise.resolve(false),
  ]);
  if (await isDeviceAlreadyLost(device)) return COLD_RESULT;
  return Object.freeze({ pathtraceWarm, vrmXpbdWarm, autoFallbackOccurred: false });
}
