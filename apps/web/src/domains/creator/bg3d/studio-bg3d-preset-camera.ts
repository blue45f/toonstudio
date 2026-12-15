import {
  STUDIO_BG3D_CAMERA_DEFAULT_NEAR_CLIP,
  createStudioBg3dCameraUpForDutchRoll,
} from "./studio-bg3d-camera-orientation";
import { CAMERA_PRESETS } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";

/** 뷰포트나 실행 취소 이력을 건드리지 않고 시점만 계산한다. */
export function studioBg3dCameraFromPreset(
  current: StudioBg3dCameraSettings, presetId: string,
): StudioBg3dCameraSettings | null {
  const preset = Object.hasOwn(CAMERA_PRESETS, presetId) ? CAMERA_PRESETS[presetId] : undefined;
  if (!preset) return null;
  const { position, target } = preset;
  const up = createStudioBg3dCameraUpForDutchRoll({ position, target }, preset.dutchRollDegrees ?? 0);
  if (!up) return null;
  return {
    ...current, position, target, up, twoPointLocked: false,
    ...(preset.fovDegrees !== undefined ? { fovDegrees: preset.fovDegrees } : {}),
    ...(presetId === "default" ? { nearClip: STUDIO_BG3D_CAMERA_DEFAULT_NEAR_CLIP } : {}),
  };
}
