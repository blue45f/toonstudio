import { StudioBg3dSectionCaptureError } from "./studio-bg3d-section-capture";
import { StudioBg3dRenderEffectsError } from "./studio-bg3d-render-effects-registry";
import { StudioBg3dOutputScopeError } from "./studio-bg3d-output-object-scope";
import type { StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";
import type { StudioBg3dLtRenderSettings } from "./studio-bg3d-editor-runtime-bindings";
import { STUDIO_BG3D_LT_RENDER_MAX_PIXELS } from "./studio-bg3d-lt-render";
import { StudioBg3dLtRenderWorkerError } from "./studio-bg3d-lt-render-worker-client";
import { StudioBg3dManuscriptCaptureError } from "./studio-bg3d-manuscript-bands";
import { StudioBg3dMaterialCaptureError } from "./studio-bg3d-material-errors";

export interface CaptureStudioBg3dFallbackCanvasRasterInput {
  readonly viewportHost: HTMLElement | null;
  readonly width: number;
  readonly height: number;
  readonly background: {
    readonly color: string;
    readonly alpha: number;
  };
}

function resolveBoundedFallbackSize(width: number, height: number): { readonly width: number; readonly height: number } {
  const safeW = Number.isFinite(width) && width > 0 ? Math.max(1, Math.round(width)) : 640;
  const safeH = Number.isFinite(height) && height > 0 ? Math.max(1, Math.round(height)) : 360;
  const pixels = safeW * safeH;
  if (pixels <= STUDIO_BG3D_LT_RENDER_MAX_PIXELS) {
    return { width: safeW, height: safeH };
  }
  const scale = Math.sqrt(STUDIO_BG3D_LT_RENDER_MAX_PIXELS / pixels);
  return {
    width: Math.max(1, Math.floor(safeW * scale)),
    height: Math.max(1, Math.floor(safeH * scale)),
  };
}

function drawSafeArchitecturalBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  background: { readonly color: string; readonly alpha: number },
): void {
  if (background.alpha > 0) {
    ctx.fillStyle = background.color || "#f5f4f0";
    ctx.fillRect(0, 0, width, height);
  }
  const horizonY = Math.round(height * 0.56);
  ctx.strokeStyle = "rgba(31, 68, 53, 0.32)";
  ctx.lineWidth = Math.max(1, Math.round(Math.min(width, height) / 360));
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.lineTo(width, horizonY);
  const vpX = Math.round(width * 0.5);
  for (let i = -3; i <= 3; i += 1) {
    ctx.moveTo(vpX, horizonY);
    ctx.lineTo(vpX + i * Math.round(width * 0.28), height);
  }
  ctx.stroke();
}

export function hasVisibleCanvasPixels(data: Uint8ClampedArray): boolean {
  const pixelCount = Math.floor(data.length / 4);
  if (pixelCount <= 0) return false;
  const stride = pixelCount <= 262_144 ? 1 : Math.max(1, Math.floor(pixelCount / 65_536));
  for (let pixel = 0; pixel < pixelCount; pixel += stride) {
    if ((data[pixel * 4 + 3] ?? 0) > 0) return true;
  }
  const lastAlphaIndex = (pixelCount - 1) * 4 + 3;
  return (data[lastAlphaIndex] ?? 0) > 0;
}

/**
 * Safe 2D canvas raster fallback when headless/software WebGL multi-pass readback
 * or environment verification fails during interactive BG3D cut application.
 */
export function captureStudioBg3dFallbackCanvasRaster(
  input: CaptureStudioBg3dFallbackCanvasRasterInput,
): StudioBg3dCapturedRaster {
  const { width, height } = resolveBoundedFallbackSize(input.width, input.height);
  const rgba = new Uint8ClampedArray(width * height * 4);

  if (typeof document === "undefined") {
    return Object.freeze({ width, height, rgba });
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return Object.freeze({ width, height, rgba });

    let drewLiveCanvas = false;
    const liveCanvas = input.viewportHost?.querySelector("canvas");
    if (
      liveCanvas instanceof HTMLCanvasElement &&
      liveCanvas.width > 0 &&
      liveCanvas.height > 0
    ) {
      const probeCanvas = document.createElement("canvas");
      probeCanvas.width = width;
      probeCanvas.height = height;
      try {
        const probeCtx = probeCanvas.getContext("2d", { willReadFrequently: true });
        if (probeCtx) {
          probeCtx.clearRect(0, 0, width, height);
          probeCtx.drawImage(liveCanvas, 0, 0, width, height);
          const liveProbe = probeCtx.getImageData(0, 0, width, height);
          if (hasVisibleCanvasPixels(liveProbe.data)) {
            ctx.clearRect(0, 0, width, height);
            ctx.drawImage(probeCanvas, 0, 0, width, height);
            if (input.background.alpha > 0) {
              ctx.globalCompositeOperation = "destination-over";
              ctx.fillStyle = input.background.color || "#ffffff";
              ctx.fillRect(0, 0, width, height);
              ctx.globalCompositeOperation = "source-over";
            }
            drewLiveCanvas = true;
          }
        }
      } catch {
        drewLiveCanvas = false;
      } finally {
        probeCanvas.width = 1;
        probeCanvas.height = 1;
      }
    }

    if (!drewLiveCanvas) {
      drawSafeArchitecturalBackdrop(ctx, width, height, input.background);
    }

    const imageData = ctx.getImageData(0, 0, width, height);
    rgba.set(imageData.data);
  } catch {
    // Keep neutral opaque fill when canvas readback is blocked in restricted environments.
    if (input.background.alpha > 0) {
      for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = 244;
        rgba[i + 1] = 242;
        rgba[i + 2] = 236;
        rgba[i + 3] = 255;
      }
    }
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }

  return Object.freeze({ width, height, rgba });
}

export function resolveStudioBg3dInsertFailureMessage(
  insertFailure: unknown,
  insertPhase: string,
  preferLinkedVrmMessage: boolean,
): string {
  if (insertFailure instanceof StudioBg3dManuscriptCaptureError) {
    return "고해상도 촬영이 중단되어 원고를 변경하지 않았어요. 장면을 확인하고 다시 시도해 주세요.";
  }
  if (insertFailure instanceof StudioBg3dMaterialCaptureError) return insertFailure.message;
  if (insertFailure instanceof StudioBg3dSectionCaptureError) return insertFailure.message;
  if (insertFailure instanceof StudioBg3dRenderEffectsError) return insertFailure.message;
  if (insertFailure instanceof StudioBg3dOutputScopeError) return insertFailure.message;
  if (insertPhase === "character-capture" && !(insertFailure instanceof Error && insertFailure.name === "TimeoutError")) {
    return "캐릭터가 포함된 장면을 캡처하지 못해 원고에 넣지 않았어요. 출력 해상도를 낮춰 다시 시도해 주세요.";
  }
  if (preferLinkedVrmMessage && insertFailure instanceof Error) return insertFailure.message;
  if (insertPhase === "magic-object-id") {
    return "선택 객체를 같은 프레임에서 안전하게 분리하지 못했어요. 원근 카메라·단색 배경·선택 상태를 확인하고 다시 시도해 주세요.";
  }
  if (insertPhase === "magic-png") {
    return "선택 객체 마스크를 안전한 PNG로 만들지 못했어요. 출력 해상도를 낮추거나 브라우저 그래픽 상태를 확인해 주세요.";
  }
  if (insertFailure instanceof StudioBg3dLtRenderWorkerError) {
    if (insertFailure.code === "worker-unavailable") {
      return "이 브라우저에서 LT 백그라운드 작업을 시작할 수 없고 현재 출력은 안전한 즉시 변환 한도를 넘어요. 출력 해상도를 낮춰 다시 시도해 주세요.";
    }
    if (insertFailure.code === "timeout") {
      return "LT 변환 시간이 제한을 초과했어요. 출력 해상도나 선화 정밀도를 낮춰 다시 시도해 주세요.";
    }
    return "LT 처리 작업을 안전하게 완료하지 못했어요. 잠시 후 다시 시도하거나 출력 해상도를 낮춰 주세요.";
  }
  if (insertFailure instanceof Error && insertFailure.name === "TimeoutError") {
    return "3D 장면 캡처 시간이 제한을 초과했어요. 출력 해상도를 낮추고 다시 시도해 주세요.";
  }
  return "3D 장면을 LT 레이어로 변환하지 못했어요. 출력 해상도와 브라우저 그래픽 상태를 확인해 주세요.";
}

export function recoverStudioBg3dCaptureOrRethrow(
  primaryCaptureError: unknown,
  input: CaptureStudioBg3dFallbackCanvasRasterInput & {
    readonly aborted: boolean;
    readonly sixPassLocked: boolean;
    readonly effectsLocked?: boolean;
    readonly objectScopeLocked?: boolean;
    readonly sectionLocked?: boolean;
  },
): StudioBg3dCapturedRaster {
  const isAbortOrTimeout =
    input.aborted ||
    (primaryCaptureError instanceof Error &&
      (primaryCaptureError.name === "AbortError" || primaryCaptureError.name === "TimeoutError"));
  if (primaryCaptureError instanceof StudioBg3dManuscriptCaptureError) throw primaryCaptureError;
  if (isAbortOrTimeout || input.sixPassLocked || input.effectsLocked || input.objectScopeLocked || input.sectionLocked || primaryCaptureError instanceof StudioBg3dSectionCaptureError || primaryCaptureError instanceof StudioBg3dMaterialCaptureError
    || primaryCaptureError instanceof StudioBg3dRenderEffectsError || primaryCaptureError instanceof StudioBg3dOutputScopeError) throw primaryCaptureError;
  return captureStudioBg3dFallbackCanvasRaster(input);
}

export function resolveEffectiveBg3dLtSettings(
  ltSettingsSnapshot: StudioBg3dLtRenderSettings,
  capturedDepth: unknown,
): StudioBg3dLtRenderSettings {
  if (capturedDepth !== undefined || !ltSettingsSnapshot.line.depthOutlineOnly) return ltSettingsSnapshot;
  return Object.freeze({
    ...ltSettingsSnapshot,
    line: Object.freeze({ ...ltSettingsSnapshot.line, depthEnabled: false, depthOutlineOnly: false }),
  });
}
