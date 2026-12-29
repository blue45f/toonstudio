import {
  getSkyPreset,
  normalizePanoramaRotationDegrees,
} from "../workspace/background-3d-sky";

import {
  resolveStudioBg3dInsertBackgroundFromDocument,
  toStudioBg3dInsertCaptureBackground,
} from "./studio-bg3d-insert-background-mode";

import type { StudioBg3dInsertBackgroundPlan } from "./studio-bg3d-insert-background-mode";
import type {
  StudioBg3dBackgroundSettings,
  StudioBg3dSkyPresetId,
} from "./studio-bg3d-scene-document";

/** Immutable intent shared by the persisted document, R3F scene, and raster request of one capture. */
export interface StudioBg3dCaptureBackgroundSnapshot {
  readonly background: StudioBg3dBackgroundSettings;
  readonly clearColor: string;
  readonly panoramaRotation: number;
  readonly skyPresetId: StudioBg3dSkyPresetId;
  readonly transparent: boolean;
  /** Portable insert plan (alpha / scene-background suppression) frozen with this snapshot. */
  readonly insertPlan: StudioBg3dInsertBackgroundPlan;
}

export function createStudioBg3dCaptureBackgroundSnapshot(input: {
  readonly background: StudioBg3dBackgroundSettings;
  readonly transparent: boolean;
}): StudioBg3dCaptureBackgroundSnapshot {
  // 컷은 배경과 출력 설정을 따로 덮어쓴다. 둘 중 하나만 투명해도 원고와 같은 알파로 촬영한다.
  const modeResult = resolveStudioBg3dInsertBackgroundFromDocument({
    // 문서에서는 생략할 수 있는 플래그도 촬영 요청에서는 필수다.
    transparentBackground: input.transparent ?? null,
    backgroundMode: input.background.mode,
    ...(input.background.mode === "color" ? { clearColor: input.background.color } : {}),
  });
  if (!modeResult.ok) {
    // Callers pass a typed boolean; failure here is a programmer contract break, not user input.
    throw new TypeError(modeResult.reason);
  }
  const insertPlan = modeResult.plan;
  const preset = getSkyPreset(input.background.skyPresetId);
  const clearColor = input.background.backplate?.enabled ? input.background.color : insertPlan.clearColor ?? preset.clearColor;
  const panoramaRotation = normalizePanoramaRotationDegrees(input.background.panoramaRotation);
  const background = Object.freeze({
    ...input.background,
    mode: insertPlan.documentBackgroundMode,
    color: clearColor,
    skyPresetId: preset.id,
    panoramaRotation,
  });
  return Object.freeze({
    background,
    clearColor,
    panoramaRotation,
    skyPresetId: preset.id,
    transparent: insertPlan.transparent,
    insertPlan,
  });
}

/** Capture-request `{ color, alpha }` derived from a frozen background snapshot. */
export function studioBg3dCaptureBackgroundRequestFromSnapshot(
  snapshot: StudioBg3dCaptureBackgroundSnapshot,
): { readonly color: string; readonly alpha: 0 | 1 } {
  return toStudioBg3dInsertCaptureBackground(snapshot.insertPlan, snapshot.clearColor);
}
