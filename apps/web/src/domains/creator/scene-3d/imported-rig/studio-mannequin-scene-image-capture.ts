import { resolveStudioMannequinCaptureResult } from ".././studio-mannequin-capture-result";
import { readStudioMannequinCaptureCamera } from ".././studio-mannequin-capture-camera";
import { captureStudioVrmRgba, encodeStudioVrmCapturePngDataUrl } from "../../vrm/studio-vrm-raster-capture";
import { readStudioMannequinLightingSnapshot } from ".././studio-mannequin-scene-lighting";
import type * as THREE from "three";

import type { StudioMannequinCaptureResult } from "../studio-mannequin-capture-result";
import type { StudioMannequinJointId } from "../studio-mannequin-model";
import type { StudioMannequinSceneFigure } from "../studio-mannequin-scene-figure";

export interface StudioMannequinSceneImageContext {
  readonly getDisposed: () => boolean;
  readonly clampCaptureDimensions: (scale: number) => { width: number; height: number };
  readonly viewWidth: number;
  readonly viewHeight: number;
  readonly fullBodyFramed: boolean;
  readonly lightingGroup: Parameters<typeof readStudioMannequinLightingSnapshot>[0];
  readonly activeCamera: Parameters<typeof readStudioMannequinCaptureCamera>[0];
  selectedJointId: StudioMannequinJointId | null;
  readonly applySelectionTint: () => void;
  readonly helpers: THREE.Group;
  readonly rangeArcGroup: THREE.Group;
  readonly proOverlays: { setCaptureHidden(hidden: boolean): void };
  readonly allFigures: () => readonly Pick<StudioMannequinSceneFigure, "setHandlesVisible">[];
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly applyHandleVisibility: () => void;
  readonly invalidate: () => void;
  readonly timeoutMs: number;
}

/** 기존 beauty 캡처의 선택·보조선 숨김과 finally 복원을 유지하는 전용 경계다. */
export async function captureStudioMannequinSceneImage(input: StudioMannequinSceneImageContext,
    scale: number,
    captureOptions: { signal?: AbortSignal } = {},
  ): Promise<StudioMannequinCaptureResult> {
  const { clampCaptureDimensions, viewWidth, viewHeight, fullBodyFramed, lightingGroup, activeCamera } = input;
    if (input.getDisposed()) throw new Error("이미 정리된 3D 데생 인형 씬이에요.");
    const { width, height } = clampCaptureDimensions(scale);
    const displayWidth = viewWidth;
    const displayHeight = viewHeight;
    const lighting = readStudioMannequinLightingSnapshot(lightingGroup);
    const camera = readStudioMannequinCaptureCamera(activeCamera, fullBodyFramed);

    const rgba = captureStudioMannequinScenePixels(input, { width, height });

    const pngDataUrl = await encodeStudioVrmCapturePngDataUrl(
      rgba,
      { width, height },
      { signal: captureOptions.signal, timeoutMs: input.timeoutMs, shareStartupBudget: true },
    );
    return resolveStudioMannequinCaptureResult({
      pngDataUrl,
      width,
      height,
      displayWidth,
      displayHeight,
      lighting, camera,
    });
  }

/** 원래 선택·보조선·핸들을 finally에서 복원하는 동기 픽셀 캡처 경계다. */
export function captureStudioMannequinScenePixels(
  input: StudioMannequinSceneImageContext, dimensions: { width: number; height: number }, camera: THREE.Camera = input.activeCamera,
): Uint8ClampedArray {
  if (input.getDisposed()) throw new DOMException("The mannequin scene is unavailable", "AbortError");
  return withStudioMannequinCaptureAppearance(input, () => captureStudioVrmRgba(input.renderer, input.scene, camera, dimensions));
}

type CaptureAppearance = Pick<StudioMannequinSceneImageContext,
  "selectedJointId" | "helpers" | "rangeArcGroup" | "applySelectionTint" | "proOverlays" | "allFigures" | "applyHandleVisibility" | "invalidate">;

/** GPU 예외가 나더라도 원래 선택·가이드 가시성으로 복원한다. */
export function withStudioMannequinCaptureAppearance<T>(input: CaptureAppearance, capture: () => T): T {
  const selection = input.selectedJointId, helpersVisible = input.helpers.visible, rangeVisible = input.rangeArcGroup.visible;
  try {
    input.selectedJointId = null;
    input.applySelectionTint(); input.helpers.visible = false; input.rangeArcGroup.visible = false;
    input.proOverlays.setCaptureHidden(true);
    for (const figure of input.allFigures()) figure.setHandlesVisible(false);
    return capture();
  } finally {
    input.helpers.visible = helpersVisible; input.rangeArcGroup.visible = rangeVisible;
    input.proOverlays.setCaptureHidden(false); input.applyHandleVisibility();
    input.selectedJointId = selection; input.applySelectionTint(); input.invalidate();
  }
}
