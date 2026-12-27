import { useState } from "react";

import { publishStudioExportResolutionDpi } from "../render/studio-raster-resolution-metadata";
import type { ExportFormat } from "./studio-export";
import {
  resolveStudioExportDestinationPatch,
  type StudioExportDestinationId,
} from "./studio-export-destinations";
import { writeStudioExportGeometryDraft } from "./studio-export-geometry-draft";
import {
  studioExportGeometryPreset,
  type StudioExportGeometryPresetId,
} from "./studio-export-package-preflight";

export interface UseStudioExportBasicOptionsStateParams {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly exportFormat: ExportFormat;
  readonly exportPresetId: string | null;
  readonly geometryPresetId?: StudioExportGeometryPresetId | null;
  readonly geometryDpi?: number;
  readonly locked: boolean;
  readonly setExportFormat: (format: ExportFormat) => void;
  readonly setExportPresetId: (presetId: string | null) => void;
  readonly setExportScale: (scale: number) => void;
  readonly onApplyGeometryPreset?: (id: StudioExportGeometryPresetId) => void;
}

/** 내보내기 투고처·해상도·수동 조정 상태를 외부 prop과 동기화해 관리한다. */
export function useStudioExportBasicOptionsState({
  canvasWidth,
  canvasHeight,
  exportFormat,
  exportPresetId,
  geometryPresetId,
  geometryDpi,
  locked,
  setExportFormat,
  setExportPresetId,
  setExportScale,
  onApplyGeometryPreset,
}: UseStudioExportBasicOptionsStateParams) {
  const [destination, setDestination] = useState<StudioExportDestinationId | null>(null);
  const [manualOverride, setManualOverride] = useState(false);
  const [localGeometryPresetId, setLocalGeometryPresetId] = useState<StudioExportGeometryPresetId | null>(null);
  const [localDpi, setLocalDpi] = useState<number>(72);
  const [lastFormat, setLastFormat] = useState<ExportFormat>(exportFormat);
  if (exportFormat !== lastFormat) {
    setLastFormat(exportFormat);
    if (exportFormat === "webp") setDestination(null);
  }
  const effectiveGeometryPresetId = geometryPresetId !== undefined ? geometryPresetId : localGeometryPresetId;
  const effectiveDpi = geometryDpi ?? localDpi;
  const [lastPresetId, setLastPresetId] = useState<string | null | undefined>(exportPresetId);
  if (exportPresetId !== lastPresetId) {
    setLastPresetId(exportPresetId);
    if (exportPresetId === null && (destination === "webtoon" || destination === "sns")) {
      setDestination(null);
    } else if (exportPresetId !== null) {
      setManualOverride(false);
    }
  }
  const [lastDpi, setLastDpi] = useState<number>(effectiveDpi);
  if (effectiveDpi !== lastDpi) {
    setLastDpi(effectiveDpi);
    if ((destination === "print" && effectiveDpi < 300) || ((destination === "webtoon" || destination === "sns") && effectiveDpi >= 300)) {
      setDestination(null);
    }
    if (effectiveDpi >= 300) setManualOverride(false);
  }
  const [lastGeometryPresetId, setLastGeometryPresetId] = useState<StudioExportGeometryPresetId | null | undefined>(effectiveGeometryPresetId);
  if (effectiveGeometryPresetId !== lastGeometryPresetId) {
    setLastGeometryPresetId(effectiveGeometryPresetId);
    if (destination === "print" && effectiveGeometryPresetId !== "print300-b6" && effectiveGeometryPresetId !== "print300-a4") {
      setDestination(null);
    }
    if (effectiveGeometryPresetId === "print300-b6" || effectiveGeometryPresetId === "print300-a4") {
      setManualOverride(false);
    }
  }
  const applyGeometry = (presetId: StudioExportGeometryPresetId) => {
    if (onApplyGeometryPreset) { onApplyGeometryPreset(presetId); return; }
    const spec = studioExportGeometryPreset(presetId);
    setLocalGeometryPresetId(presetId);
    setLocalDpi(spec.dpi);
    writeStudioExportGeometryDraft({ dpi: spec.dpi, trimWidthMm: spec.trimWidthMm ?? null, trimHeightMm: spec.trimHeightMm ?? null, bleedMm: spec.bleedMm ?? null, presetId });
    publishStudioExportResolutionDpi(spec.dpi);
  };
  const selectDestination = (next: StudioExportDestinationId) => {
    if (locked) return;
    const patch = resolveStudioExportDestinationPatch(next, canvasWidth, canvasHeight);
    setManualOverride(false);
    setDestination(next);
    setExportFormat(patch.exportFormat);
    setExportPresetId(patch.exportPresetId);
    setExportScale(patch.exportScale);
    applyGeometry(patch.geometryPresetId);
  };
  return { destination, setDestination, manualOverride, setManualOverride, effectiveGeometryPresetId, effectiveDpi, applyGeometry, selectDestination };
}
