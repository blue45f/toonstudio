import { StudioBg3dSectionCaptureError } from "./studio-bg3d-section-capture";
import { StudioBg3dRenderEffectsError } from "./studio-bg3d-render-effects-registry";
import { StudioBg3dOutputScopeError } from "./studio-bg3d-output-object-scope";
import type { StudioBg3dCapturedRaster } from "./studio-bg3d-capture-adapter";
import { StudioBg3dCaptureEnvironmentError } from "./studio-bg3d-capture-environment-receipt";
import type { StudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { StudioBg3dCaptureFrameChangedError } from "./studio-bg3d-capture-frame-view-offset";
import type { StudioBg3dLtRenderSettings } from "./studio-bg3d-editor-runtime-bindings";
import { STUDIO_BG3D_LT_RENDER_MAX_PIXELS } from "./studio-bg3d-lt-render";
import { StudioBg3dLtRenderWorkerError } from "./studio-bg3d-lt-render-worker-client";
import { StudioBg3dManuscriptCaptureError } from "./studio-bg3d-manuscript-bands";
import { StudioBg3dMaterialCaptureError } from "./studio-bg3d-material-errors";

export interface CaptureStudioBg3dFallbackCanvasRasterInput {
  readonly viewportHost: HTMLElement | null;
  readonly frame?: StudioBg3dCaptureFrame;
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

export function hasVisibleCanvasPixels(data: Uint8ClampedArray): boolean {
  for (let alpha = 3; alpha < data.length; alpha += 4) {
    if ((data[alpha] ?? 0) > 0) return true;
  }
  return false;
}

/** GPU 읽기만 실패했을 때 같은 구도의 실제 화면을 복사한다. 빈 버퍼나 임시 배경은 원고에 넣지 않는다. */
export function captureStudioBg3dFallbackCanvasRaster(
  input: CaptureStudioBg3dFallbackCanvasRasterInput,
): StudioBg3dCapturedRaster {
  const live = input.viewportHost?.querySelector("canvas");
  if (!live || !live.width || !live.height) throw new Error("복사할 3D 화면이 없어요.");
  const frame = input.frame ?? { x: 0, y: 0, width: live.width, height: live.height };
  // 원고 프레임은 화면 중앙에 있다. 촬영 도중 원본 버퍼가 바뀌면 이전 좌표로 잘라 내지 않는다.
  if (Math.round(frame.width + 2 * frame.x) !== live.width || Math.round(frame.height + 2 * frame.y) !== live.height) {
    throw new StudioBg3dCaptureFrameChangedError();
  }
  const { width, height } = resolveBoundedFallbackSize(input.width, input.height);
  const canvas = live.ownerDocument.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("3D 화면을 복사할 수 없어요.");
    ctx.drawImage(live, frame.x, frame.y, frame.width, frame.height, 0, 0, width, height);
    let rgba = ctx.getImageData(0, 0, width, height).data;
    if (!hasVisibleCanvasPixels(rgba)) throw new Error("복사할 3D 화면에 보이는 픽셀이 없어요.");
    if (input.background.alpha > 0) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = input.background.color || "#ffffff";
      ctx.fillRect(0, 0, width, height);
      rgba = ctx.getImageData(0, 0, width, height).data;
    }
    return Object.freeze({ width, height, rgba });
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

export function resolveStudioBg3dInsertFailureMessage(
  insertFailure: unknown,
  insertPhase: string,
  preferLinkedVrmMessage: boolean,
): string {
  if (insertFailure instanceof StudioBg3dCaptureFrameChangedError) return insertFailure.message;
  if (insertFailure instanceof StudioBg3dCaptureEnvironmentError) {
    if (insertFailure.code === "timeout") return insertFailure.message;
    return "배경과 조명이 준비되지 않아 원고를 변경하지 않았어요. 설정을 확인한 뒤 다시 시도해 주세요.";
  }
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
  if (primaryCaptureError instanceof StudioBg3dManuscriptCaptureError || primaryCaptureError instanceof StudioBg3dCaptureEnvironmentError
    || primaryCaptureError instanceof StudioBg3dCaptureFrameChangedError) throw primaryCaptureError;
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
