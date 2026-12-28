import { useState } from "react";
import { collectDeviceSignals } from "./studio-bg3d-browser-device-signals";
import { resolveStudioBg3dDeviceQuality, type StudioBg3dDeviceSignals } from "./studio-bg3d-device-quality";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

/** 관측 신호는 원본 그대로 보관하고 세션 복구 상한은 렌더 품질 계산에만 적용한다. */
export function useStudioBg3dViewportQuality(input: {
  readonly document: StudioBg3dSceneDocument;
  readonly isCapturing: boolean;
  readonly recoveryCeiling: boolean;
}) {
  const [deviceSignals, setDeviceSignals] = useState<StudioBg3dDeviceSignals>(() => collectDeviceSignals());
  const deviceQuality = resolveStudioBg3dDeviceQuality({ document: input.document, mode: input.isCapturing ? "capture" : "edit",
    signals: deviceSignals, recoveryCeiling: input.recoveryCeiling });
  return { deviceSignals, setDeviceSignals, deviceQuality };
}
