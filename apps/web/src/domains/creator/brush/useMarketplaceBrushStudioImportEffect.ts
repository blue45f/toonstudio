import { useEffect } from "react";

import {
  MARKETPLACE_BRUSH_STUDIO_IMPORT_EVENT,
  MARKETPLACE_BRUSH_STUDIO_IMPORT_STORAGE_KEY,
} from "../assets/MarketplaceBrushStudioBridge";
import { broadcastStudioExclusiveSurfaceOpen } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import {
  normalizeStudioBrushDynamicsSettings,
  type NormalizedStudioBrushDynamicsSettings,
} from "./studio-brush-dynamics";
import type { StudioBrushEngineProgramSet } from "./studio-brush-engine-program-set";

export interface MarketplaceBrushStudioImportHandlers {
  readonly onSettingsChange: (settings: NormalizedStudioBrushDynamicsSettings) => void;
  readonly onUseVelocityPressureChange: (enabled: boolean) => void;
  readonly onVelocitySensitivityChange: (value: number) => void;
  readonly onPressureCurveChange: (value: number) => void;
  readonly onPressureMinSizeChange?: (value: number) => void;
  readonly onTiltEnabledChange: (enabled: boolean) => void;
  readonly onTipAngleChange: (value: number) => void;
  readonly onTipRoundnessChange: (value: number) => void;
  readonly onEngineProgramsChange?: (programs: StudioBrushEngineProgramSet | null) => void;
  readonly onOpen: () => void;
}

export function useMarketplaceBrushStudioImportEffect({
  onSettingsChange,
  onUseVelocityPressureChange,
  onVelocitySensitivityChange,
  onPressureCurveChange,
  onPressureMinSizeChange,
  onTiltEnabledChange,
  onTipAngleChange,
  onTipRoundnessChange,
  onEngineProgramsChange,
  onOpen,
}: MarketplaceBrushStudioImportHandlers): void {
  useEffect(() => {
    const applyImportedSnapshot = (raw: unknown): void => {
      if (!raw || typeof raw !== "object") return;
      const snap = raw as Record<string, unknown>;
      if (snap.brushDynamics && typeof snap.brushDynamics === "object") {
        onSettingsChange(normalizeStudioBrushDynamicsSettings(snap.brushDynamics));
      }
      if (typeof snap.useVelocityPressure === "boolean") onUseVelocityPressureChange(snap.useVelocityPressure);
      if (typeof snap.velocitySensitivity === "number" && Number.isFinite(snap.velocitySensitivity)) onVelocitySensitivityChange(snap.velocitySensitivity);
      if (typeof snap.pressureCurve === "number" && Number.isFinite(snap.pressureCurve)) onPressureCurveChange(snap.pressureCurve);
      if (typeof snap.pressureMinSize === "number" && Number.isFinite(snap.pressureMinSize)) onPressureMinSizeChange?.(snap.pressureMinSize);
      if (typeof snap.tiltEnabled === "boolean") onTiltEnabledChange(snap.tiltEnabled);
      if (typeof snap.tipAngle === "number" && Number.isFinite(snap.tipAngle)) onTipAngleChange(snap.tipAngle);
      if (typeof snap.tipRoundness === "number" && Number.isFinite(snap.tipRoundness)) onTipRoundnessChange(snap.tipRoundness);
      if (snap.enginePrograms === null) {
        onEngineProgramsChange?.(null);
      } else if (
        snap.enginePrograms
        && typeof snap.enginePrograms === "object"
        && !Array.isArray(snap.enginePrograms)
      ) {
        onEngineProgramsChange?.(snap.enginePrograms as StudioBrushEngineProgramSet);
      }
      broadcastStudioExclusiveSurfaceOpen("brush-studio");
      onOpen();
    };
    const onImportEvent = (event: Event): void => {
      if (!(event instanceof CustomEvent)) return;
      const detail = event.detail as { snapshot?: unknown } | null;
      applyImportedSnapshot(detail?.snapshot);
    };
    window.addEventListener(MARKETPLACE_BRUSH_STUDIO_IMPORT_EVENT, onImportEvent);
    try {
      const stored = window.sessionStorage.getItem(MARKETPLACE_BRUSH_STUDIO_IMPORT_STORAGE_KEY);
      if (stored) {
        window.sessionStorage.removeItem(MARKETPLACE_BRUSH_STUDIO_IMPORT_STORAGE_KEY);
        applyImportedSnapshot(JSON.parse(stored));
      }
    } catch {
      // Malformed or blocked sessionStorage falls back to live event delivery only.
    }
    return () => window.removeEventListener(MARKETPLACE_BRUSH_STUDIO_IMPORT_EVENT, onImportEvent);
  }, [
    onEngineProgramsChange,
    onOpen,
    onPressureCurveChange,
    onPressureMinSizeChange,
    onSettingsChange,
    onTiltEnabledChange,
    onTipAngleChange,
    onTipRoundnessChange,
    onUseVelocityPressureChange,
    onVelocitySensitivityChange,
  ]);
}
