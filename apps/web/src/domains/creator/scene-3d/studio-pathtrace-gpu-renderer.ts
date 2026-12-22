/**
 * Studio Path Tracer — 프로덕션 배치형 WebGPU 렌더러 & 필름 리졸버 (studio-pathtrace-gpu-renderer)
 *
 * `studio-pathtrace-wgsl.ts`의 메가커널·패커, `pathtrace-gpu-runtime.ts`의 디바이스 seam,
 * `studio-pathtrace-film.ts`의 정본 필름·톤맵 리졸버를 그대로 조합해 다중 샘플(spp)을 배치 실행한다.
 *
 * 핵심 불변식
 *  - **유니폼 덮어쓰기 해저드 0건**: 매 샘플(`sampleIndex = 0..samplesPerPixel - 1`)마다
 *    `writeUniform` 직후 단일 compute `queue.submit([cmd])`을 짝지어 제출한다.
 *  - **1회 리드백**: `readbackFloats(accumBuffer, pixelCount * 4)`는 전체 완료 후 마지막 1회만 호출한다.
 *  - **배치 양보 & 중단**: `samplesPerBatch`(1..64, 기본 8)마다 이벤트 루프 양보·`onProgress`·
 *    `signal.aborted`·`runtime.lost`를 점검한다.
 *  - **VRAM 누수 0건**: 생성한 uniform(1) + storage(8) + accum(1) = 10개 버퍼를 `finally`에서 전량
 *    `destroy()`한다(`disposeBuffers: false` 제외). 외부 `runtime`은 호출자가 수명 소유하며,
 *    `options.gpu`로 내부 독립 획득한 런타임만 `finally`에서 `dispose()`한다.
 *  - **ADR-0018 준수**: 미지원·장치 손실·중단·오류 시 CPU 자동 폴백 없이 `autoFallbackOccurred: false`를 반환한다.
 */

import { createStudioPathtraceFilm, resolveStudioPathtraceFilm } from "../studio-pathtrace-film";
import {
  isStudioPathtraceResolutionAllowed,
  validateStudioPathtraceScene,
} from "../studio-pathtrace-scene";
import {
  STUDIO_PATHTRACE_ACCUM_FLOATS_PER_PIXEL,
  STUDIO_PATHTRACE_BINDINGS,
  STUDIO_PATHTRACE_SHADER,
  STUDIO_PATHTRACE_UNIFORM_BYTES,
  mergeStudioPathtraceGpuAccum,
  packStudioPathtraceLights,
  packStudioPathtraceMaterials,
  packStudioPathtraceUniform,
  planStudioPathtraceDispatch,
} from "../studio-pathtrace-wgsl";
import {
  acquireStudioPathtraceGpuRuntime,
  studioPathtraceAccumByteLength,
} from "./pathtrace-gpu-runtime";

import type { StudioPathtraceFilm, StudioPathtraceToneMap } from "../studio-pathtrace-film";
import type { StudioPathtraceContext } from "../studio-pathtrace-integrator";
import type { StudioPathtraceUniformInput } from "../studio-pathtrace-wgsl";
import type { StudioPathtraceGpuRuntime } from "./pathtrace-gpu-runtime";

export const STUDIO_PATHTRACE_GPU_MIN_SPP = 1;
export const STUDIO_PATHTRACE_GPU_MAX_SPP = 4096;
export const STUDIO_PATHTRACE_GPU_MIN_BATCH = 1;
export const STUDIO_PATHTRACE_GPU_MAX_BATCH = 64;
export const STUDIO_PATHTRACE_GPU_DEFAULT_BATCH = 8;

export type StudioPathtraceGpuRenderStatus = "completed" | "unavailable" | "aborted" | "device-lost";

export interface StudioPathtraceGpuWorkgroups {
  readonly x: number;
  readonly y: number;
}

export interface StudioPathtraceGpuRenderOptions {
  /** 픽셀당 샘플 수(1..4096). 생략 시 `ctx.options.samplesPerPixel` 사용. */
  readonly samplesPerPixel?: number;
  /** 이벤트 루프 양보·진행 보고 단위(1..64, 기본 8). */
  readonly samplesPerBatch?: number;
  /** 필름 리졸브 선형 노출 배율(기본 1). */
  readonly exposure?: number;
  /** 필름 리졸브 톤맵(기본 `"none"`). */
  readonly toneMap?: StudioPathtraceToneMap;
  /** 렌더 중단 신호. */
  readonly signal?: AbortSignal;
  /** 배치 완료 시 호출되는 진행률 콜백. */
  readonly onProgress?: (completedSpp: number, totalSpp: number) => void;
  /** 외부에서 수명을 관리하는 WebGPU 런타임(전달 시 이 함수가 dispose 하지 않는다). */
  readonly runtime?: StudioPathtraceGpuRuntime;
  /** 테스트·하니스용 WebGPU 어댑터 오버라이드(`null`은 미지원 강제). */
  readonly gpu?: GPU | null;
  /** 이 호출이 생성한 버퍼를 `finally`에서 파기할지 여부(기본 `true`). */
  readonly disposeBuffers?: boolean;
}

interface StudioPathtraceGpuRenderBaseResult {
  readonly autoFallbackOccurred: false;
  readonly samplesPerPixel: number;
  readonly completedSamples: number;
  readonly elapsedMs: number;
}

export interface StudioPathtraceGpuCompletedResult extends StudioPathtraceGpuRenderBaseResult {
  readonly status: "completed";
  readonly film: StudioPathtraceFilm;
  readonly rgba: Uint8ClampedArray;
  readonly workgroups: StudioPathtraceGpuWorkgroups;
}

export interface StudioPathtraceGpuIncompleteResult extends StudioPathtraceGpuRenderBaseResult {
  readonly status: "unavailable" | "aborted" | "device-lost";
  readonly reason: string;
}

export type StudioPathtraceGpuRenderResult =
  | StudioPathtraceGpuCompletedResult
  | StudioPathtraceGpuIncompleteResult;

interface ValidatedRenderParams {
  readonly samplesPerPixel: number;
  readonly samplesPerBatch: number;
  readonly exposure: number;
  readonly toneMap: StudioPathtraceToneMap;
  readonly accumByteLength: number;
  readonly pixelCount: number;
}

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function safeDestroyBuffer(buffer: GPUBuffer): void {
  try {
    buffer.destroy();
  } catch {
    // 이미 파기됐거나 device lost 된 버퍼 정리 실패는 무시한다.
  }
}

function safeDisposeRuntime(runtime: StudioPathtraceGpuRuntime): void {
  try {
    runtime.dispose();
  } catch {
    // 폐기 경로의 예외는 밖으로 흘리지 않는다.
  }
}

function incompleteResult(
  status: "unavailable" | "aborted" | "device-lost",
  samplesPerPixel: number,
  completedSamples: number,
  startMs: number,
  reason: string,
): StudioPathtraceGpuIncompleteResult {
  return {
    status,
    autoFallbackOccurred: false,
    samplesPerPixel,
    completedSamples,
    elapsedMs: Math.max(0, nowMs() - startMs),
    reason,
  };
}

function formatErrorReason(prefix: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  return detail ? `${prefix}:${detail}` : prefix;
}

function buildBaseUniformInput(
  ctx: StudioPathtraceContext,
  samplesPerPixel: number,
): Omit<StudioPathtraceUniformInput, "sampleIndex"> {
  return {
    camPos: [ctx.camPos[0], ctx.camPos[1], ctx.camPos[2]],
    camRight: [ctx.camRight[0], ctx.camRight[1], ctx.camRight[2]],
    camUp: [ctx.camUp[0], ctx.camUp[1], ctx.camUp[2]],
    camForward: [ctx.camForward[0], ctx.camForward[1], ctx.camForward[2]],
    width: ctx.width,
    height: ctx.height,
    seed: ctx.options.seed,
    tanHalfFovY: ctx.tanHalfFovY,
    aspect: ctx.aspect,
    maxBounces: ctx.options.maxBounces,
    rrStartBounce: ctx.options.rrStartBounce,
    rrEnabled: ctx.options.russianRoulette,
    lightCount: ctx.scene.lights.length,
    materialCount: ctx.scene.materials.length,
    mode: ctx.options.mode,
    samplesPerPixel,
    clampIndirect: ctx.options.clampIndirect,
    environment: ctx.scene.environment,
  };
}

function validateRenderParams(
  ctx: StudioPathtraceContext,
  options: StudioPathtraceGpuRenderOptions,
):
  | { readonly ok: true; readonly params: ValidatedRenderParams }
  | { readonly ok: false; readonly samplesPerPixel: number; readonly reason: string } {
  const rawSpp = options.samplesPerPixel ?? ctx.options.samplesPerPixel;
  if (!Number.isInteger(rawSpp) || rawSpp < STUDIO_PATHTRACE_GPU_MIN_SPP || rawSpp > STUDIO_PATHTRACE_GPU_MAX_SPP) {
    return { ok: false, samplesPerPixel: Number.isFinite(rawSpp) ? Math.trunc(rawSpp) : 0, reason: "invalid-samples-per-pixel" };
  }
  const rawBatch = options.samplesPerBatch ?? STUDIO_PATHTRACE_GPU_DEFAULT_BATCH;
  if (!Number.isInteger(rawBatch) || rawBatch < STUDIO_PATHTRACE_GPU_MIN_BATCH || rawBatch > STUDIO_PATHTRACE_GPU_MAX_BATCH) {
    return { ok: false, samplesPerPixel: rawSpp, reason: "invalid-samples-per-batch" };
  }
  const exposure = options.exposure ?? 1;
  if (!Number.isFinite(exposure) || exposure < 0) {
    return { ok: false, samplesPerPixel: rawSpp, reason: "invalid-exposure" };
  }
  const toneMap: StudioPathtraceToneMap = options.toneMap ?? "none";
  if (toneMap !== "none" && toneMap !== "reinhard" && toneMap !== "aces") {
    return { ok: false, samplesPerPixel: rawSpp, reason: "invalid-tone-map" };
  }
  if (!isStudioPathtraceResolutionAllowed(ctx.width, ctx.height)) {
    return { ok: false, samplesPerPixel: rawSpp, reason: "resolution-budget-exceeded" };
  }
  const accumByteLength = studioPathtraceAccumByteLength(ctx.width, ctx.height);
  if (accumByteLength === 0) {
    return { ok: false, samplesPerPixel: rawSpp, reason: "accum-budget-exceeded" };
  }
  const sceneCheck = validateStudioPathtraceScene(ctx.scene);
  if (!sceneCheck.ok) {
    return { ok: false, samplesPerPixel: rawSpp, reason: `invalid-scene:${sceneCheck.code}` };
  }
  if (
    ctx.bvh.triangleCount !== ctx.scene.triangleCount
    || ctx.bvh.nodeBounds.length === 0
    || ctx.bvh.nodeMeta.length === 0
    || ctx.bvh.triIndex.length === 0
  ) {
    return { ok: false, samplesPerPixel: rawSpp, reason: "invalid-bvh" };
  }
  return {
    ok: true,
    params: {
      samplesPerPixel: rawSpp,
      samplesPerBatch: rawBatch,
      exposure,
      toneMap,
      accumByteLength,
      pixelCount: ctx.width * ctx.height,
    },
  };
}

/**
 * GPU 누적 버퍼(`pt_accum`: 픽셀당 `vec4<f32>` = `[sumR, sumG, sumB, sampleCount]`)를
 * 정본 `StudioPathtraceFilm`(`accum: Float32Array(3*N)`, `sampleCount: Uint32Array(N)`)으로 언팩한다.
 */
export function unpackStudioPathtraceGpuAccumToFilm(
  accum: Float32Array,
  width: number,
  height: number,
): StudioPathtraceFilm {
  const film = createStudioPathtraceFilm(width, height);
  const pixelCount = width * height;
  const expectedLength = pixelCount * STUDIO_PATHTRACE_ACCUM_FLOATS_PER_PIXEL;
  if (accum.length < expectedLength) {
    throw new RangeError(`GPU 누적 버퍼 길이가 부족해요 (${accum.length} < ${expectedLength}).`);
  }
  mergeStudioPathtraceGpuAccum(accum, film.accum, film.sampleCount);
  for (let p = 0; p < pixelCount; p += 1) {
    const rgbBase = p * 3;
    if (!Number.isFinite(film.accum[rgbBase])) film.accum[rgbBase] = 0;
    if (!Number.isFinite(film.accum[rgbBase + 1])) film.accum[rgbBase + 1] = 0;
    if (!Number.isFinite(film.accum[rgbBase + 2])) film.accum[rgbBase + 2] = 0;
    const rawCount = accum[p * STUDIO_PATHTRACE_ACCUM_FLOATS_PER_PIXEL + 3];
    if (!Number.isFinite(rawCount) || rawCount < 0) film.sampleCount[p] = 0;
  }
  return film;
}

function createSceneBindGroupResources(
  runtime: StudioPathtraceGpuRuntime,
  pipeline: GPUComputePipeline,
  ctx: StudioPathtraceContext,
  accumByteLength: number,
  trackBuffer: (buffer: GPUBuffer) => GPUBuffer,
): { readonly uniformBuffer: GPUBuffer; readonly accumBuffer: GPUBuffer; readonly bindGroup: GPUBindGroup } {
  const b = STUDIO_PATHTRACE_BINDINGS;
  const uniformBuffer = trackBuffer(
    runtime.createUniformBuffer(new ArrayBuffer(STUDIO_PATHTRACE_UNIFORM_BYTES), "studio-pathtrace-uniform"),
  );
  const positionsBuffer = trackBuffer(runtime.createStorageBuffer(ctx.scene.positions, "studio-pathtrace-positions"));
  const indicesBuffer = trackBuffer(runtime.createStorageBuffer(ctx.scene.indices, "studio-pathtrace-indices"));
  const triMaterialBuffer = trackBuffer(runtime.createStorageBuffer(ctx.scene.triMaterial, "studio-pathtrace-tri-material"));
  const nodeBoundsBuffer = trackBuffer(runtime.createStorageBuffer(ctx.bvh.nodeBounds, "studio-pathtrace-node-bounds"));
  const nodeMetaBuffer = trackBuffer(runtime.createStorageBuffer(ctx.bvh.nodeMeta, "studio-pathtrace-node-meta"));
  const triIndexBuffer = trackBuffer(runtime.createStorageBuffer(ctx.bvh.triIndex, "studio-pathtrace-tri-index"));
  const materialsBuffer = trackBuffer(
    runtime.createStorageBuffer(packStudioPathtraceMaterials(ctx.scene.materials), "studio-pathtrace-materials"),
  );
  const lightsBuffer = trackBuffer(
    runtime.createStorageBuffer(packStudioPathtraceLights(ctx.scene.lights), "studio-pathtrace-lights"),
  );
  const accumBuffer = trackBuffer(runtime.createAccumBuffer(accumByteLength, "studio-pathtrace-accum"));

  const bindGroup = runtime.device.createBindGroup({
    label: "studio-pathtrace-bind-group",
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: b.uniform, resource: { buffer: uniformBuffer } },
      { binding: b.positions, resource: { buffer: positionsBuffer } },
      { binding: b.indices, resource: { buffer: indicesBuffer } },
      { binding: b.triMaterial, resource: { buffer: triMaterialBuffer } },
      { binding: b.nodeBounds, resource: { buffer: nodeBoundsBuffer } },
      { binding: b.nodeMeta, resource: { buffer: nodeMetaBuffer } },
      { binding: b.triIndex, resource: { buffer: triIndexBuffer } },
      { binding: b.materials, resource: { buffer: materialsBuffer } },
      { binding: b.lights, resource: { buffer: lightsBuffer } },
      { binding: b.accum, resource: { buffer: accumBuffer } },
    ],
  });
  return { uniformBuffer, accumBuffer, bindGroup };
}

/** 3D 씬 컨텍스트를 WebGPU 메가커널로 배치 패스트레이싱하고 필름·RGBA8로 리졸브한다. */
export async function renderStudioPathtraceGpu(
  ctx: StudioPathtraceContext,
  options: StudioPathtraceGpuRenderOptions = {},
): Promise<StudioPathtraceGpuRenderResult> {
  const startMs = nowMs();
  const validated = validateRenderParams(ctx, options);
  if (!validated.ok) {
    return incompleteResult("unavailable", validated.samplesPerPixel, 0, startMs, validated.reason);
  }
  const { samplesPerPixel, samplesPerBatch, exposure, toneMap, accumByteLength, pixelCount } = validated.params;
  const { signal, onProgress } = options;
  const shouldDisposeBuffers = options.disposeBuffers !== false;

  if (signal?.aborted) {
    return incompleteResult("aborted", samplesPerPixel, 0, startMs, "render-aborted");
  }

  let runtime: StudioPathtraceGpuRuntime | null;
  let ownsRuntime = false;
  if (options.runtime) {
    runtime = options.runtime;
  } else if ("gpu" in options) {
    runtime = await acquireStudioPathtraceGpuRuntime({ gpu: options.gpu ?? null });
    ownsRuntime = runtime !== null;
  } else {
    runtime = await acquireStudioPathtraceGpuRuntime();
  }
  if (!runtime) {
    return incompleteResult("unavailable", samplesPerPixel, 0, startMs, "webgpu-runtime-unavailable");
  }

  const createdBuffers: GPUBuffer[] = [];
  const trackBuffer = (buffer: GPUBuffer): GPUBuffer => {
    createdBuffers.push(buffer);
    return buffer;
  };
  let completedSamples = 0;
  const activeRuntime = runtime;
  const checkStopped = (): StudioPathtraceGpuIncompleteResult | null => {
    if (activeRuntime.lost) return incompleteResult("device-lost", samplesPerPixel, completedSamples, startMs, "webgpu-device-lost");
    if (signal?.aborted) return incompleteResult("aborted", samplesPerPixel, completedSamples, startMs, "render-aborted");
    return null;
  };

  try {
    const initialStop = checkStopped();
    if (initialStop) return initialStop;

    const pipeline = activeRuntime.getComputePipeline(
      STUDIO_PATHTRACE_SHADER.shaderId,
      STUDIO_PATHTRACE_SHADER.wgsl,
      STUDIO_PATHTRACE_SHADER.entryPoint,
    );
    const { uniformBuffer, accumBuffer, bindGroup } = createSceneBindGroupResources(
      activeRuntime,
      pipeline,
      ctx,
      accumByteLength,
      trackBuffer,
    );
    const workgroups: StudioPathtraceGpuWorkgroups = planStudioPathtraceDispatch(pixelCount);
    const baseUniformInput = buildBaseUniformInput(ctx, samplesPerPixel);

    for (let batchStart = 0; batchStart < samplesPerPixel; batchStart += samplesPerBatch) {
      const preBatchStop = checkStopped();
      if (preBatchStop) return preBatchStop;

      const batchEnd = Math.min(samplesPerPixel, batchStart + samplesPerBatch);
      for (let sampleIndex = batchStart; sampleIndex < batchEnd; sampleIndex += 1) {
        const preSampleStop = checkStopped();
        if (preSampleStop) return preSampleStop;

        // 치명적 해저드 방지: 매 샘플마다 writeUniform 직후 단일 submit 을 짝지어 제출한다.
        activeRuntime.writeUniform(uniformBuffer, packStudioPathtraceUniform({ ...baseUniformInput, sampleIndex }));
        const encoder = activeRuntime.device.createCommandEncoder({ label: `studio-pathtrace-sample-${sampleIndex}` });
        const pass = encoder.beginComputePass({ label: `studio-pathtrace-pass-${sampleIndex}` });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.dispatchWorkgroups(workgroups.x, workgroups.y, 1);
        pass.end();
        activeRuntime.device.queue.submit([encoder.finish()]);
        completedSamples = sampleIndex + 1;
      }

      onProgress?.(completedSamples, samplesPerPixel);
      if (completedSamples < samplesPerPixel) await yieldToEventLoop();
      else await flushMicrotasks();

      const postBatchStop = checkStopped();
      if (postBatchStop) return postBatchStop;
    }

    // 전체 샘플 완료 후 readbackFloats 는 단 1회만 수행한다.
    const rawAccum = await activeRuntime.readbackFloats(accumBuffer, pixelCount * STUDIO_PATHTRACE_ACCUM_FLOATS_PER_PIXEL);
    const postReadbackStop = checkStopped();
    if (postReadbackStop) return postReadbackStop;

    const film = unpackStudioPathtraceGpuAccumToFilm(rawAccum, ctx.width, ctx.height);
    const rgba = resolveStudioPathtraceFilm(film, { exposure, toneMap });
    return {
      status: "completed",
      autoFallbackOccurred: false,
      samplesPerPixel,
      completedSamples,
      elapsedMs: Math.max(0, nowMs() - startMs),
      film,
      rgba,
      workgroups,
    };
  } catch (error) {
    await flushMicrotasks();
    if (activeRuntime.lost) {
      return incompleteResult("device-lost", samplesPerPixel, completedSamples, startMs, formatErrorReason("webgpu-device-lost", error));
    }
    if (signal?.aborted) {
      return incompleteResult("aborted", samplesPerPixel, completedSamples, startMs, "render-aborted");
    }
    return incompleteResult("unavailable", samplesPerPixel, completedSamples, startMs, formatErrorReason("webgpu-dispatch-failed", error));
  } finally {
    if (shouldDisposeBuffers) {
      for (const buffer of createdBuffers) safeDestroyBuffer(buffer);
    }
    if (ownsRuntime) safeDisposeRuntime(activeRuntime);
  }
}
