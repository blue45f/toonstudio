import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

import type { CompositionCameraSnapshot } from "../ai/studio-composition-generation-brief";
import type { StudioMannequinVec3 } from "./studio-mannequin-model";
import { dialogueCameraAngle, type StudioMannequinCameraOrbit, type StudioMannequinCameraPreset } from "./perspective/studio-mannequin-camera-presets";
import { QUICK_CAMERA_LENS_PRESETS, type QuickCameraLensPresetId } from "./studio-3d-tactile-pose-controls";
import type { StudioMannequinCameraReading, StudioMannequinCameraRequest } from "./studio-mannequin-poser-panel-contract";
import { clampStudioMannequinFovDeg } from "./studio-mannequin-quad-view";
import type { StudioMannequinSceneHandle } from "./studio-mannequin-scene";

export type MannequinCameraSelection = Exclude<StudioMannequinCameraPreset, "home"> | StudioMannequinCameraOrbit | null;

interface MannequinCameraOptions {
  readonly scene: StudioMannequinSceneHandle | null;
  readonly request?: StudioMannequinCameraRequest;
  readonly captured: CompositionCameraSnapshot | null;
  readonly fovDeg: number;
  readonly partnerOffset?: StudioMannequinVec3 | undefined;
  readonly onCameraChange?: (reading: StudioMannequinCameraReading) => void;
  readonly commitFov: (fovDeg: number) => void;
  readonly selectAngle: (selection: MannequinCameraSelection) => void;
}

export function useStudioMannequinCamera({
  scene, request, captured, fovDeg, partnerOffset, onCameraChange, commitFov, selectAngle,
}: MannequinCameraOptions) {
  const [activeQuickLens, setActiveQuickLens] = useState<QuickCameraLensPresetId>("low-18mm");
  const lastRequest = useRef(0);
  const handleCameraFovChange = useCallback((value: number, orbit?: StudioMannequinCameraOrbit) => {
    const next = clampStudioMannequinFovDeg(value);
    commitFov(next);
    if (orbit) {
      selectAngle(orbit);
      scene?.setCameraFovDeg?.(next, orbit);
    } else {
      scene?.setCameraFovDeg?.(next);
    }
  }, [commitFov, scene, selectAngle]);

  const handleQuickApplyLens = useCallback((id: QuickCameraLensPresetId) => {
    const lens = QUICK_CAMERA_LENS_PRESETS.find(item => item.id === id);
    if (!lens) return;
    setActiveQuickLens(id);
    handleCameraFovChange(lens.fovDeg);
    const angle = id === "dialogue-35mm" ? dialogueCameraAngle(partnerOffset) : lens.cameraPreset;
    selectAngle(angle);
    scene?.setCameraPreset(angle);
  }, [handleCameraFovChange, partnerOffset, scene, selectAngle]);

  // 포즈가 먼저 적용된 뒤 경계를 한 번만 맞춘다. 이미 처리한 카드가 수동 시점을 덮지 않게 한다.
  useEffect(() => {
    if (!scene || !request || request.nonce <= lastRequest.current) return;
    lastRequest.current = request.nonce;
    if (request.quickLensId) setActiveQuickLens(request.quickLensId);
    handleCameraFovChange(request.fovDeg, request.orbit);
  }, [handleCameraFovChange, request, scene]);

  // 드래그한 뒤 한 축만 조절해도 다른 축은 실제로 보던 시점에 남긴다.
  const report = useEffectEvent((camera: CompositionCameraSnapshot) => {
    const { azimuthDegrees, elevationDegrees } = camera;
    onCameraChange?.({
      cameraXDeg: elevationDegrees,
      cameraYDeg: azimuthDegrees > 180 ? azimuthDegrees - 360 : azimuthDegrees,
      fovDeg: camera.fovDegrees ?? fovDeg,
    });
  });
  useEffect(() => {
    if (captured) report(captured);
  }, [captured]);

  return { activeQuickLens, handleQuickApplyLens, handleCameraFovChange };
}
