import { assertStudioBg3dCaptureEnvironmentCurrent, inheritStudioBg3dCaptureEnvironmentReceipt } from "./studio-bg3d-capture-environment-receipt";
import { selectStudioBg3dShotPassLayers } from "./studio-bg3d-shot-pass-layers";
import { studioBg3dLtInputFromCapture } from "./studio-bg3d-lt-capture-input";
/**
 * Batch-only artifact production for one frozen 3D shot.
 *
 * The interactive editor owns applying the shot, capturing renderer pixels, recovery authorization,
 * and publishing committed artifacts. This module owns the deterministic captured-pixels ->
 * LT/pass PNG/optional PSD staging contract and remains behind the shot-batch runtime boundary.
 */

import { createStudioBg3dDepthRasterLayer } from "./studio-bg3d-depth-pass";
import {
  isStudioBg3dLtRenderWorkerRequestEnvelope,
  STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
} from "./studio-bg3d-lt-render-worker-protocol";
import { renderStudioBg3dLtLayersPooled } from "./studio-bg3d-lt-worker-pool";
import { createStudioBg3dNormalRasterLayer } from "./studio-bg3d-normal-pass";
import {
  STUDIO_BG3D_SHOT_BATCH_MAX_IMAGE_BYTES,
  STUDIO_BG3D_SHOT_BATCH_MAX_TOTAL_BYTES,
} from "./studio-bg3d-shot-batch";
import { studioBg3dShotBatchNeedsDepth } from "./studio-bg3d-shot-batch-pass-catalog";
import { encodeStudioBg3dShotPngInWorker } from "./studio-bg3d-shot-png-worker-client";
import {
  admitStudioBg3dShotPsdLayers,
  type StudioBg3dShotPsdAdmission,
} from "./studio-bg3d-shot-psd-contract";
import { buildStudioBg3dShotLayeredPsdInWorker } from "./studio-bg3d-shot-psd-worker-client";

import type { StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";
import type {
  StudioBg3dLtRasterInput,
  StudioBg3dLtRasterLayer,
  StudioBg3dLtRenderResult,
  StudioBg3dLtRenderSettings,
} from "./studio-bg3d-lt-render";
import type {
  StudioBg3dShotBatchImage,
  StudioBg3dShotBatchLayeredPsd,
  StudioBg3dShotBatchPsdFallback,
  StudioBg3dShotBatchSkippedArtifact,
} from "./studio-bg3d-shot-batch";
import type {
  StudioBg3dShotBatchPass,
  StudioBg3dShotBatchPlannedShot,
} from "./studio-bg3d-shot-batch-plan";

export interface StudioBg3dShotArtifactPipelineInput {
  readonly shot: StudioBg3dShotBatchPlannedShot;
  readonly captured: StudioBg3dCapturedRaster;
  readonly settings: StudioBg3dLtRenderSettings;
  readonly passes: readonly StudioBg3dShotBatchPass[];
  readonly includeLayeredPsd: boolean;
  /** Bytes already committed by earlier shots in this recovery session. */
  readonly committedArtifactBytes: number;
  readonly signal?: AbortSignal;
}

export interface StudioBg3dShotArtifactPipelineResult {
  readonly images: readonly StudioBg3dShotBatchImage[];
  readonly skippedArtifacts: readonly StudioBg3dShotBatchSkippedArtifact[];
  readonly layeredPsds: readonly StudioBg3dShotBatchLayeredPsd[];
  readonly psdFallbacks: readonly StudioBg3dShotBatchPsdFallback[];
  /** Bytes staged by this shot only. */
  readonly artifactBytes: number;
}

export interface StudioBg3dShotArtifactPipelineDependencies {
  readonly renderLtInWorker: (
    input: StudioBg3dLtRasterInput,
    settings: StudioBg3dLtRenderSettings,
    options: { readonly signal?: AbortSignal },
  ) => Promise<StudioBg3dLtRenderResult>;
  readonly createDepthLayer: (
    width: number,
    height: number,
    depth: Float32Array,
  ) => StudioBg3dLtRasterLayer;
  readonly createNormalLayer: (
    width: number,
    height: number,
    normalRgba: Uint8Array | Uint8ClampedArray,
  ) => StudioBg3dLtRasterLayer;
  /** 인코더가 호출 즉시 전용 버퍼에 복사하면 4K 원본을 넘기기 전 32MiB를 한 번 더 복사하지 않는다. */
  readonly pngSnapshotOwner?: "encoder";
  readonly encodePngInWorker: (
    layers: readonly StudioBg3dLtRasterLayer[],
    options: { readonly signal?: AbortSignal; readonly timeoutMs?: number },
  ) => Promise<Blob>;
  readonly admitPsdLayers: (
    layers: readonly StudioBg3dLtRasterLayer[],
  ) => StudioBg3dShotPsdAdmission;
  readonly buildLayeredPsdInWorker: (
    layers: readonly StudioBg3dLtRasterLayer[],
    options: { readonly signal?: AbortSignal; readonly timeoutMs?: number },
  ) => Promise<Blob>;
  readonly workersAvailable: () => boolean;
  readonly maxImageBytes: number;
  readonly maxTotalBytes: number;
}

const DEFAULT_DEPENDENCIES: StudioBg3dShotArtifactPipelineDependencies = {
  renderLtInWorker: renderStudioBg3dLtLayersPooled,
  createDepthLayer: createStudioBg3dDepthRasterLayer,
  createNormalLayer: createStudioBg3dNormalRasterLayer,
  pngSnapshotOwner: "encoder",
  encodePngInWorker: (layers, options) => encodeStudioBg3dShotPngInWorker(layers, { ...options, shareStartupBudget: true }),
  admitPsdLayers: admitStudioBg3dShotPsdLayers,
  buildLayeredPsdInWorker: buildStudioBg3dShotLayeredPsdInWorker,
  workersAvailable: () => typeof Worker === "function",
  maxImageBytes: STUDIO_BG3D_SHOT_BATCH_MAX_IMAGE_BYTES,
  maxTotalBytes: STUDIO_BG3D_SHOT_BATCH_MAX_TOTAL_BYTES,
};

export function assertStudioBg3dShotArtifactActive(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw Object.assign(new Error("컷 출력 artifact 생성을 취소했어요."), { name: "AbortError" });
  }
}

export function assertStudioBg3dShotArtifactBudget(
  committedArtifactBytes: number,
  maxTotalBytes = STUDIO_BG3D_SHOT_BATCH_MAX_TOTAL_BYTES,
): void {
  if (!Number.isSafeInteger(committedArtifactBytes) || committedArtifactBytes < 0 ||
    committedArtifactBytes > maxTotalBytes) {
    throw new RangeError("누적 컷 artifact 크기가 브라우저 배치 메모리 예산을 벗어났어요.");
  }
}

/** 원본 렌더 한 장은 캡처 RGBA를 그대로 쓰므로 분리 레이어가 필요 없는 경우에만 LT를 생략한다. */
function canEncodeCapturedBeautyOnly(input: StudioBg3dShotArtifactPipelineInput): boolean {
  const { shot, captured, settings, passes } = input;
  if (input.includeLayeredPsd || passes.length !== 1 || passes[0] !== "beauty" ||
    shot.files.some((file) => file.pass !== "beauty") || shot.capture.includeDepth ||
    Object.keys(captured).some((field) => field !== "width" && field !== "height" && field !== "rgba")) {
    return false;
  }
  const { width, height, rgba } = captured;
  if (width !== shot.capture.width || height !== shot.capture.height ||
    !(rgba instanceof Uint8Array || rgba instanceof Uint8ClampedArray) ||
    rgba.byteLength !== rgba.buffer.byteLength) return false;

  // 전송하거나 복사하지 않고 동일한 워커 계약으로 설정·픽셀 예산·버퍼 소유권을 확인한다.
  // 부분 뷰, 추가 패스, 유효하지 않은 입력은 기존 LT 경로의 검증과 오류 처리를 따른다.
  return isStudioBg3dLtRenderWorkerRequestEnvelope({
    version: STUDIO_BG3D_LT_RENDER_WORKER_PROTOCOL_VERSION,
    kind: "render",
    requestId: 1,
    input: { width, height, rgbaBuffer: rgba.buffer },
    settings,
  }) && !studioBg3dShotBatchNeedsDepth(settings.line, passes, settings.tone);
}

function resolveShotLayers(
  input: StudioBg3dShotArtifactPipelineInput,
  dependencies: StudioBg3dShotArtifactPipelineDependencies,
): Promise<StudioBg3dLtRenderResult> {
  if (canEncodeCapturedBeautyOnly(input)) {
    return Promise.resolve({ width: input.captured.width, height: input.captured.height, layers: [] });
  }
  const ltRenderInput = studioBg3dLtInputFromCapture(input.captured);
  return dependencies.renderLtInWorker(
    ltRenderInput,
    input.settings,
    { signal: input.signal },
  );
}

/**
 * Produces one shot's artifacts without publishing them. The caller must commit the returned batch
 * to recovery storage before exposing it to the local archive accumulator.
 */
export async function buildStudioBg3dShotArtifacts(
  input: StudioBg3dShotArtifactPipelineInput,
  dependencies: StudioBg3dShotArtifactPipelineDependencies = DEFAULT_DEPENDENCIES,
): Promise<StudioBg3dShotArtifactPipelineResult> {
  assertStudioBg3dShotArtifactActive(input.signal);
  assertStudioBg3dShotArtifactBudget(input.committedArtifactBytes, dependencies.maxTotalBytes);
  assertStudioBg3dCaptureEnvironmentCurrent(input.captured);
  const rendered = await resolveShotLayers(input, dependencies);
  assertStudioBg3dShotArtifactActive(input.signal);
  assertStudioBg3dCaptureEnvironmentCurrent(input.captured);

  const images: StudioBg3dShotBatchImage[] = [];
  const skippedArtifacts: StudioBg3dShotBatchSkippedArtifact[] = [];
  const layeredPsds: StudioBg3dShotBatchLayeredPsd[] = [];
  const psdFallbacks: StudioBg3dShotBatchPsdFallback[] = [];
  let artifactBytes = 0;

  for (const pass of input.passes) {
    assertStudioBg3dShotArtifactActive(input.signal);
    const selection = selectStudioBg3dShotPassLayers(
      pass,
      input.captured,
      rendered,
      input.settings,
      dependencies.createDepthLayer,
      dependencies.createNormalLayer,
      dependencies.pngSnapshotOwner === "encoder" ? "view" : "copy",
    );
    const passLayers = selection.layers;
    if (!passLayers) {
      skippedArtifacts.push({
        shotId: input.shot.shotId,
        shotName: input.shot.shotName,
        pass,
        reason: selection.skipReason,
      });
      continue;
    }
    const pngOptions = { signal: input.signal, timeoutMs: 20_000 } as const;
    const png = await dependencies.encodePngInWorker(passLayers, pngOptions);
    assertStudioBg3dShotArtifactActive(input.signal);
    assertStudioBg3dCaptureEnvironmentCurrent(input.captured);
    if (
      png.size > dependencies.maxImageBytes ||
      input.committedArtifactBytes + artifactBytes + png.size > dependencies.maxTotalBytes
    ) {
      throw new RangeError("컷 PNG 합계가 브라우저 배치 메모리 예산을 벗어났어요.");
    }
    artifactBytes += png.size;
    images.push({
      shotId: input.shot.shotId,
      shotName: input.shot.shotName,
      width: rendered.width,
      height: rendered.height,
      requestedHeight: input.shot.capture.requestedHeight,
      wasReduced: input.shot.capture.wasReduced,
      pass,
      png,
    });
  }

  // Required PNG passes reserve the batch budget first. PSD is optional and must degrade without
  // invalidating PNGs that are ready for the same atomic recovery checkpoint.
  if (input.includeLayeredPsd) {
    const admission = dependencies.admitPsdLayers(rendered.layers);
    if (!admission.ok) {
      psdFallbacks.push({
        shotId: input.shot.shotId,
        shotName: input.shot.shotName,
        reason: admission.reason === "empty" ? "unavailable" : "budget",
      });
    } else if (!dependencies.workersAvailable()) {
      psdFallbacks.push({
        shotId: input.shot.shotId,
        shotName: input.shot.shotName,
        reason: "unavailable",
      });
    } else {
      try {
        const psd = await dependencies.buildLayeredPsdInWorker(rendered.layers, {
          signal: input.signal,
          timeoutMs: 90_000,
        });
        assertStudioBg3dShotArtifactActive(input.signal);
        if (
          input.committedArtifactBytes + artifactBytes + psd.size > dependencies.maxTotalBytes
        ) {
          psdFallbacks.push({
            shotId: input.shot.shotId,
            shotName: input.shot.shotName,
            reason: "budget",
          });
        } else {
          artifactBytes += psd.size;
          layeredPsds.push({
            shotId: input.shot.shotId,
            shotName: input.shot.shotName,
            width: rendered.width,
            height: rendered.height,
            psd,
          });
        }
      } catch (cause) {
        if (cause instanceof Error && cause.name === "AbortError") throw cause;
        assertStudioBg3dShotArtifactActive(input.signal);
        psdFallbacks.push({
          shotId: input.shot.shotId,
          shotName: input.shot.shotName,
          reason: "worker-failed",
        });
      }
    }
  }

  assertStudioBg3dShotArtifactActive(input.signal);
  assertStudioBg3dCaptureEnvironmentCurrent(input.captured);
  const result: StudioBg3dShotArtifactPipelineResult = {
    images,
    skippedArtifacts,
    layeredPsds,
    psdFallbacks,
    artifactBytes,
  };
  inheritStudioBg3dCaptureEnvironmentReceipt(result, input.captured);
  return result;
}
