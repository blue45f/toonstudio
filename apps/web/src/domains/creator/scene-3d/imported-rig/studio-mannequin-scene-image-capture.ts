import { resolveStudioMannequinCaptureResult } from ".././studio-mannequin-capture-result";
import { readStudioMannequinCaptureCamera } from ".././studio-mannequin-capture-camera";
import { captureStudioVrmRgba, encodeStudioVrmCapturePngDataUrl } from "../../vrm/studio-vrm-raster-capture";
import { readStudioMannequinLightingSnapshot } from ".././studio-mannequin-scene-lighting";
import type * as THREE from "three";

import type { StudioMannequinCaptureResult } from "../studio-mannequin-capture-result";
import type { StudioMannequinJointId } from "../studio-mannequin-model";
import type { StudioMannequinSceneFigure } from "../studio-mannequin-scene-figure";

interface StudioMannequinSceneImageContext {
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
  const { clampCaptureDimensions, viewWidth, viewHeight, fullBodyFramed, lightingGroup, activeCamera, applySelectionTint, helpers, rangeArcGroup, proOverlays, allFigures, renderer, scene, applyHandleVisibility, invalidate } = input;
    if (input.getDisposed()) throw new Error("이미 정리된 3D 데생 인형 씬이에요.");
    const { width, height } = clampCaptureDimensions(scale);
    const displayWidth = viewWidth;
    const displayHeight = viewHeight;
    const lighting = readStudioMannequinLightingSnapshot(lightingGroup);
    const camera = readStudioMannequinCaptureCamera(activeCamera, fullBodyFramed);

    const previousSelection = input.selectedJointId;
    input.selectedJointId = null;
    applySelectionTint();
    helpers.visible = false;
    rangeArcGroup.visible = false;
    proOverlays.setCaptureHidden(true);
    for (const figure of allFigures()) figure.setHandlesVisible(false);
    let rgba: Uint8ClampedArray;
    try {
      rgba = captureStudioVrmRgba(renderer, scene, activeCamera, { width, height });
    } finally {
      helpers.visible = true;
      proOverlays.setCaptureHidden(false);
      applyHandleVisibility();
      input.selectedJointId = previousSelection;
      applySelectionTint();
      invalidate();
    }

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
