/**
 * Studio Path Tracer 통합 세션 오케스트레이터 (`studio-pathtrace-session-orchestrator`).
 * - `buildStudioPathtraceBvh` 빌드 시간(`bvhBuildMs`) 측정 및 `createStudioPathtraceContext` 구성.
 * - `backend === "webgpu"`: `renderStudioPathtraceGpu` 위임(오류·중단·장치 손실 시 CPU 자동 폴백 금지, ADR-0018).
 * - `backend === "cpu"`: 명시 선택 시 타일 렌더러를 배치 양보(`setTimeout(0)`)·`signal`·`onProgress`로 비동기 실행.
 */
import { buildStudioPathtraceBvh } from "../studio-pathtrace-bvh";
import {
  STUDIO_PATHTRACE_DEFAULT_TILE_SIZE, planStudioPathtraceTiles, renderStudioPathtraceFrame,
} from "../studio-pathtrace-cpu-renderer";
import { createStudioPathtraceFilm, resolveStudioPathtraceFilm } from "../studio-pathtrace-film";
import {
  STUDIO_PATHTRACE_DEFAULT_OPTIONS, createStudioPathtraceContext, type StudioPathtraceIntegratorOptions,
} from "../studio-pathtrace-integrator";
import {
  isStudioPathtraceResolutionAllowed, validateStudioPathtraceScene,
  type StudioPathtraceCamera, type StudioPathtraceScene,
} from "../studio-pathtrace-scene";
import {
  STUDIO_PATHTRACE_GPU_DEFAULT_BATCH, STUDIO_PATHTRACE_GPU_MAX_BATCH, STUDIO_PATHTRACE_GPU_MAX_SPP,
  STUDIO_PATHTRACE_GPU_MIN_BATCH, STUDIO_PATHTRACE_GPU_MIN_SPP, renderStudioPathtraceGpu,
  type StudioPathtraceGpuWorkgroups,
} from "./studio-pathtrace-gpu-renderer";
import type { StudioPathtraceFilm, StudioPathtraceToneMap } from "../studio-pathtrace-film";
import type { StudioPathtraceGpuRuntime } from "./pathtrace-gpu-runtime";

export type StudioPathtraceSessionBackend = "webgpu" | "cpu";
export type StudioPathtraceSessionStatus = "completed" | "unavailable" | "aborted" | "device-lost";

export interface StudioPathtraceSessionOptions {
  readonly backend: StudioPathtraceSessionBackend;
  readonly width?: number;
  readonly height?: number;
  readonly samplesPerPixel?: number;
  readonly samplesPerBatch?: number;
  readonly exposure?: number;
  readonly toneMap?: StudioPathtraceToneMap;
  readonly tileSize?: number;
  readonly integratorOptions?: Partial<StudioPathtraceIntegratorOptions>;
  readonly signal?: AbortSignal;
  readonly onProgress?: (completedSpp: number, totalSpp: number) => void;
  readonly runtime?: StudioPathtraceGpuRuntime;
  readonly gpu?: GPU | null;
  readonly disposeBuffers?: boolean;
}

interface StudioPathtraceSessionBaseResult {
  readonly backend: StudioPathtraceSessionBackend;
  readonly autoFallbackOccurred: false;
  readonly samplesPerPixel: number;
  readonly completedSamples: number;
  readonly elapsedMs: number;
  readonly bvhBuildMs: number;
}

export interface StudioPathtraceSessionCompletedResult extends StudioPathtraceSessionBaseResult {
  readonly status: "completed";
  readonly film: StudioPathtraceFilm;
  readonly rgba: Uint8ClampedArray;
  readonly workgroups?: StudioPathtraceGpuWorkgroups;
  readonly tileCount?: number;
}

export interface StudioPathtraceSessionIncompleteResult extends StudioPathtraceSessionBaseResult {
  readonly status: "unavailable" | "aborted" | "device-lost";
  readonly reason: string;
}

export type StudioPathtraceSessionResult =
  | StudioPathtraceSessionCompletedResult
  | StudioPathtraceSessionIncompleteResult;

const nowMs = (): number => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
const yieldToEventLoop = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

function incompleteResult(
  backend: StudioPathtraceSessionBackend,
  status: "unavailable" | "aborted" | "device-lost",
  samplesPerPixel: number,
  completedSamples: number,
  startMs: number,
  bvhBuildMs: number,
  reason: string,
): StudioPathtraceSessionIncompleteResult {
  return {
    status,
    backend,
    autoFallbackOccurred: false,
    samplesPerPixel,
    completedSamples,
    elapsedMs: Math.max(0, nowMs() - startMs),
    bvhBuildMs,
    reason,
  };
}

function resolveValidatedParams(options: StudioPathtraceSessionOptions) {
  const width = options.width ?? 64;
  const height = options.height ?? 64;
  const rawSpp = options.samplesPerPixel ?? options.integratorOptions?.samplesPerPixel ?? STUDIO_PATHTRACE_DEFAULT_OPTIONS.samplesPerPixel;
  if (!Number.isInteger(rawSpp) || rawSpp < STUDIO_PATHTRACE_GPU_MIN_SPP || rawSpp > STUDIO_PATHTRACE_GPU_MAX_SPP) {
    return { ok: false as const, samplesPerPixel: Number.isFinite(rawSpp) ? Math.trunc(rawSpp) : 0, reason: "invalid-samples-per-pixel" };
  }
  const rawBatch = options.samplesPerBatch ?? STUDIO_PATHTRACE_GPU_DEFAULT_BATCH;
  if (!Number.isInteger(rawBatch) || rawBatch < STUDIO_PATHTRACE_GPU_MIN_BATCH || rawBatch > STUDIO_PATHTRACE_GPU_MAX_BATCH) {
    return { ok: false as const, samplesPerPixel: rawSpp, reason: "invalid-samples-per-batch" };
  }
  const exposure = options.exposure ?? 1;
  if (!Number.isFinite(exposure) || exposure < 0) {
    return { ok: false as const, samplesPerPixel: rawSpp, reason: "invalid-exposure" };
  }
  const toneMap: StudioPathtraceToneMap = options.toneMap ?? "none";
  if (toneMap !== "none" && toneMap !== "reinhard" && toneMap !== "aces") {
    return { ok: false as const, samplesPerPixel: rawSpp, reason: "invalid-tone-map" };
  }
  if (!isStudioPathtraceResolutionAllowed(width, height)) {
    return { ok: false as const, samplesPerPixel: rawSpp, reason: "resolution-budget-exceeded" };
  }
  const tileSize = options.tileSize ?? STUDIO_PATHTRACE_DEFAULT_TILE_SIZE;
  if (!Number.isInteger(tileSize) || tileSize < 1) {
    return { ok: false as const, samplesPerPixel: rawSpp, reason: "invalid-tile-size" };
  }
  return { ok: true as const, width, height, samplesPerPixel: rawSpp, samplesPerBatch: rawBatch, exposure, toneMap, tileSize };
}

/**
 * 씬과 선택적 카메라 오버라이드로 BVH 빌드 + 패스트레이스 세션을 실행한다.
 * WebGPU 백엔드 실패·중단·장치 손실 시에도 CPU 자동 폴백을 수행하지 않는다.
 */
export async function runStudioPathtraceSession(
  scene: StudioPathtraceScene,
  camera: StudioPathtraceCamera | null | undefined,
  options: StudioPathtraceSessionOptions,
): Promise<StudioPathtraceSessionResult> {
  const startMs = nowMs();
  const backend: StudioPathtraceSessionBackend = options.backend === "cpu" ? "cpu" : "webgpu";
  const params = resolveValidatedParams(options);
  if (!params.ok) return incompleteResult(backend, "unavailable", params.samplesPerPixel, 0, startMs, 0, params.reason);
  if (options.backend !== "webgpu" && options.backend !== "cpu") {
    return incompleteResult(backend, "unavailable", params.samplesPerPixel, 0, startMs, 0, "invalid-backend");
  }
  if (options.signal?.aborted) return incompleteResult(backend, "aborted", params.samplesPerPixel, 0, startMs, 0, "render-aborted");

  const effectiveScene: StudioPathtraceScene = camera ? { ...scene, camera } : scene;
  const sceneCheck = validateStudioPathtraceScene(effectiveScene);
  if (!sceneCheck.ok) {
    return incompleteResult(backend, "unavailable", params.samplesPerPixel, 0, startMs, 0, `invalid-scene:${sceneCheck.code}`);
  }

  let bvhBuildMs = 0;
  let completedSamples = 0;
  try {
    const bvhStartMs = nowMs();
    const bvh = buildStudioPathtraceBvh(effectiveScene.positions, effectiveScene.indices);
    bvhBuildMs = Math.max(0, nowMs() - bvhStartMs);
    if (options.signal?.aborted) return incompleteResult(backend, "aborted", params.samplesPerPixel, completedSamples, startMs, bvhBuildMs, "render-aborted");

    const ctx = createStudioPathtraceContext({
      scene: effectiveScene,
      bvh,
      width: params.width,
      height: params.height,
      options: { ...options.integratorOptions, samplesPerPixel: params.samplesPerPixel },
    });

    if (backend === "webgpu") {
      const gpuResult = await renderStudioPathtraceGpu(ctx, {
        samplesPerPixel: params.samplesPerPixel,
        samplesPerBatch: params.samplesPerBatch,
        exposure: params.exposure,
        toneMap: params.toneMap,
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.onProgress ? { onProgress: options.onProgress } : {}),
        ...(options.runtime ? { runtime: options.runtime } : {}),
        ...("gpu" in options ? { gpu: options.gpu ?? null } : {}),
        ...(options.disposeBuffers !== undefined ? { disposeBuffers: options.disposeBuffers } : {}),
      });
      const elapsedMs = Math.max(bvhBuildMs + gpuResult.elapsedMs, nowMs() - startMs);
      if (gpuResult.status === "completed") {
        return {
          status: "completed",
          backend: "webgpu",
          autoFallbackOccurred: false,
          samplesPerPixel: gpuResult.samplesPerPixel,
          completedSamples: gpuResult.completedSamples,
          elapsedMs,
          bvhBuildMs,
          film: gpuResult.film,
          rgba: gpuResult.rgba,
          workgroups: gpuResult.workgroups,
        };
      }
      return {
        status: gpuResult.status,
        backend: "webgpu",
        autoFallbackOccurred: false,
        samplesPerPixel: gpuResult.samplesPerPixel,
        completedSamples: gpuResult.completedSamples,
        elapsedMs,
        bvhBuildMs,
        reason: gpuResult.reason,
      };
    }

    const tiles = planStudioPathtraceTiles(ctx.width, ctx.height, params.tileSize);
    const film = createStudioPathtraceFilm(ctx.width, ctx.height);
    const abortCpu = () => incompleteResult("cpu", "aborted", params.samplesPerPixel, completedSamples, startMs, bvhBuildMs, "render-aborted");

    for (let batchStart = 0; batchStart < params.samplesPerPixel; batchStart += params.samplesPerBatch) {
      if (options.signal?.aborted) return abortCpu();
      const batchEnd = Math.min(params.samplesPerPixel, batchStart + params.samplesPerBatch);
      for (let sampleIndex = batchStart; sampleIndex < batchEnd; sampleIndex += 1) {
        if (options.signal?.aborted) return abortCpu();
        renderStudioPathtraceFrame(ctx, film, sampleIndex, tiles);
        completedSamples = sampleIndex + 1;
      }
      options.onProgress?.(completedSamples, params.samplesPerPixel);
      if (completedSamples < params.samplesPerPixel) await yieldToEventLoop();
    }
    if (options.signal?.aborted) return abortCpu();

    return {
      status: "completed",
      backend: "cpu",
      autoFallbackOccurred: false,
      samplesPerPixel: params.samplesPerPixel,
      completedSamples,
      elapsedMs: Math.max(0, nowMs() - startMs),
      bvhBuildMs,
      film,
      rgba: resolveStudioPathtraceFilm(film, { exposure: params.exposure, toneMap: params.toneMap }),
      tileCount: tiles.length,
    };
  } catch (error) {
    if (options.signal?.aborted) return incompleteResult(backend, "aborted", params.samplesPerPixel, completedSamples, startMs, bvhBuildMs, "render-aborted");
    const detail = error instanceof Error ? error.message : String(error);
    const prefix = backend === "webgpu" ? "webgpu-session-failed" : "cpu-session-failed";
    return incompleteResult(backend, "unavailable", params.samplesPerPixel, 0, startMs, bvhBuildMs, detail ? `${prefix}:${detail}` : prefix);
  }
}
