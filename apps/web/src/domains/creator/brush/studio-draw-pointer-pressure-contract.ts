/**
 * Pure pressure-related capture policy for a new Studio draw element.
 *
 * The pointer-start planner owns when this snapshot is taken. This leaf keeps the family/material
 * lookup and dynamics normalization together so the planner remains a small orchestration boundary.
 */

import { resolveStudioHybridPressureProfile } from "../contracts/studio-hybrid-pressure-profile";
import { isStudioFxPressureBrushId } from "../workspace/fx-brush";
import {
  STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1,
  snapshotStudioMaterialMinimumDiameterRatio,
} from "./material-pressure-model";
import { resolveStudioRetainedMediaPressureProfileId } from "../workspace/retained-media-pressure";

import {
  normalizeStudioBrushDynamicsSettings,
} from "./studio-brush-dynamics";

export interface StudioDrawPointerPressureContractInput {
  readonly drawMode: string;
  readonly brush: string;
  readonly brushDynamics?: unknown;
  readonly pressureMinSize?: unknown;
  readonly strokeWidth: number;
}

/** Captures persisted material and dynamic geometry floors without altering pigment pressure. */
export function captureStudioDrawPointerPressureContract(
  input: StudioDrawPointerPressureContractInput,
  capturePointerDynamics: boolean,
) {
  const familyMinimum = resolveStudioHybridPressureProfile(input.brush)?.minimumWidthRatio;
  const materialPressureModel = input.drawMode === "pen"
    && (
      isStudioFxPressureBrushId(input.brush)
      || resolveStudioRetainedMediaPressureProfileId(input.brush) !== null
    )
    ? STUDIO_MATERIAL_PRESSURE_MODEL_CANONICAL_V1
    : undefined;
  const materialMinimumDiameterRatio = materialPressureModel
    ? snapshotStudioMaterialMinimumDiameterRatio(input.pressureMinSize, familyMinimum)
    : undefined;
  const normalizedBrushDynamics = capturePointerDynamics
    ? normalizeStudioBrushDynamicsSettings(input.brushDynamics)
    : undefined;
  const brushDynamics = normalizedBrushDynamics
    ? normalizeStudioBrushDynamicsSettings({
        ...normalizedBrushDynamics,
        // Replay receives only this snapshot, so capture toolbar geometry at pointer start.
        width: { ...normalizedBrushDynamics.width, base: input.strokeWidth },
        // 브러시에 적힌 최소 굵기는 계열의 기본값을 대신한다. 작가가 정한 최소 굵기는 언제나 함께 지킨다.
        minimumDiameterRatio: snapshotStudioMaterialMinimumDiameterRatio(
          input.pressureMinSize,
          normalizedBrushDynamics.minimumDiameterRatio ?? familyMinimum,
        ),
      })
    : undefined;

  return {
    materialPressureModel,
    materialMinimumDiameterRatio,
    brushDynamics,
  };
}
