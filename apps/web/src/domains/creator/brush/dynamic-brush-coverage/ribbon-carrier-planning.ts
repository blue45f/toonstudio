/**
 * Coverage budget contract and connected ribbon-carrier post-planning passes for dynamic brushes.
 */

import type {
  NormalizedStudioBrushDynamicsSettings,
  StudioDynamicBrushDab,
} from "../studio-brush-dynamics";
import {
  studioDryMediaDynamicBridgeMarkMultiplier,
  type StudioDynamicBrushMaterialIdentity,
} from "../studio-dry-media-dynamic-bridge";
import { planStudioDryMediaUnionRibbonCarrier } from "../studio-dry-media-union-ribbon-carrier";
import {
  planStudioCompetitorSpecialtyRibbonCarrier,
  studioCompetitorSpecialtyRibbonCarrierOwnsMaterial,
  studioCompetitorSpecialtyRibbonCarrierWorkMultiplier,
} from "../../workspace/competitor-specialty-ribbon-carrier";
import { planStudioFlatNibRibbonCarrier } from "../../workspace/flat-nib-ribbon-carrier";
import {
  planStudioPaintRollerRibbonCarrier,
  studioPaintRollerRibbonCarrierOwnsMaterial,
} from "../../workspace/paint-roller-ribbon-carrier";
import {
  planStudioProfessionalShelfRibbonCarrier,
  studioProfessionalShelfRibbonCarrierOwnsMaterial,
  studioProfessionalShelfRibbonCarrierWorkMultiplier,
} from "../../workspace/professional-shelf-ribbon-carrier";
import type {
  StudioDynamicBrushCoverageBudgetContract,
  StudioDynamicBrushCoverageMark,
} from "./contracts";

/**
 * Returns the command-count contract used by every live, retained and SVG budget caller.
 *
 * Professional shelf ribbons intentionally replace legacy decorative tip layers with one
 * connected multi-contour command per canonical dab. The command budget still charges every
 * physical contour, so a long fan brush cannot hide ten lanes behind one nominal fill. Keeping
 * both adjustments in the shared coverage authority prevents live input from accepting a
 * different prefix than commit/export.
 */
export function resolveStudioDynamicBrushCoverageBudgetContract(
  materialIdentity: StudioDynamicBrushMaterialIdentity | undefined,
  dynamics: NormalizedStudioBrushDynamicsSettings,
): StudioDynamicBrushCoverageBudgetContract {
  const competitorSpecialtyRibbon =
    studioCompetitorSpecialtyRibbonCarrierOwnsMaterial(
      materialIdentity,
      dynamics,
    );
  const professionalShelfRibbon =
    studioProfessionalShelfRibbonCarrierOwnsMaterial(
      materialIdentity,
      dynamics,
    );
  const paintRollerRibbon = studioPaintRollerRibbonCarrierOwnsMaterial(
    materialIdentity,
    dynamics,
  );
  const professionalContourWork =
    studioProfessionalShelfRibbonCarrierWorkMultiplier(
      materialIdentity,
      dynamics,
    );
  const competitorContourWork =
    studioCompetitorSpecialtyRibbonCarrierWorkMultiplier(
      materialIdentity,
      dynamics,
    );
  const settings = (
    professionalShelfRibbon
    || competitorSpecialtyRibbon
  ) && dynamics.tipLayers.length > 0
    ? Object.freeze({
        ...dynamics,
        tipLayers: Object.freeze([]),
      })
    : dynamics;
  return Object.freeze({
    settings,
    materialMarkMultiplier:
      competitorSpecialtyRibbon
        ? competitorContourWork
        : professionalShelfRibbon
        ? professionalContourWork
        : paintRollerRibbon
          ? 1
        : studioDryMediaDynamicBridgeMarkMultiplier(materialIdentity),
    specialistCarrier: competitorSpecialtyRibbon
      ? "competitor-specialty-ribbon"
      : professionalShelfRibbon
      ? "professional-shelf-ribbon"
      : paintRollerRibbon
        ? "paint-roller-ribbon"
        : null,
  });
}

export interface VariationRibbonCarrierInput {
  readonly marks: StudioDynamicBrushCoverageMark[];
  readonly variationMarksStart: number;
  readonly visiblePrimaryDabs: StudioDynamicBrushDab[];
  readonly visiblePrimaryMarks: StudioDynamicBrushCoverageMark[];
  readonly materialIdentity: StudioDynamicBrushMaterialIdentity | undefined;
  readonly dynamics: NormalizedStudioBrushDynamicsSettings;
  readonly competitorSpecialtyRibbonAuthority: boolean;
  readonly professionalShelfRibbonAuthority: boolean;
  readonly dryMediaUnionRibbonAuthority: boolean;
  readonly dryMediaUnionLeadingSourceDabsToSkip: number;
}

export type VariationRibbonCarrierResult =
  | "ok"
  | "competitor-specialty-carrier"
  | "professional-shelf-carrier"
  | "dry-media-bridge";

/**
 * Replaces a variation's raw dab marks with the highest-priority connected ribbon carrier that
 * owns the material, preserving exact legacy precedence and fail-closed rejection reasons.
 */
export function applyVariationRibbonCarriers(
  input: VariationRibbonCarrierInput,
): VariationRibbonCarrierResult {
  const {
    marks,
    variationMarksStart,
    visiblePrimaryDabs,
    visiblePrimaryMarks,
    materialIdentity,
    dynamics,
    competitorSpecialtyRibbonAuthority,
    professionalShelfRibbonAuthority,
    dryMediaUnionRibbonAuthority,
    dryMediaUnionLeadingSourceDabsToSkip,
  } = input;
  const variationMarks = marks.slice(variationMarksStart);
  const competitorSpecialtyRibbonPlan =
    planStudioCompetitorSpecialtyRibbonCarrier({
      dabs: visiblePrimaryDabs,
      marks: visiblePrimaryMarks,
      materialIdentity,
      dynamics,
    });
  if (competitorSpecialtyRibbonPlan.applied) {
    marks.splice(
      variationMarksStart,
      variationMarks.length,
      ...competitorSpecialtyRibbonPlan.marks,
    );
    return "ok";
  }
  if (competitorSpecialtyRibbonAuthority) {
    return "competitor-specialty-carrier";
  }
  const professionalShelfRibbonPlan =
    planStudioProfessionalShelfRibbonCarrier({
      dabs: visiblePrimaryDabs,
      marks: visiblePrimaryMarks,
      materialIdentity,
      dynamics,
    });
  if (professionalShelfRibbonPlan.applied) {
    marks.splice(
      variationMarksStart,
      variationMarks.length,
      ...professionalShelfRibbonPlan.marks,
    );
    return "ok";
  }
  if (professionalShelfRibbonAuthority) {
    return "professional-shelf-carrier";
  }
  const dryMediaRibbonPlan = planStudioDryMediaUnionRibbonCarrier({
    dabs: visiblePrimaryDabs,
    marks: variationMarks,
    materialIdentity,
    dynamics,
    ...(dryMediaUnionLeadingSourceDabsToSkip > 0
      ? {
          skipLeadingMarks:
            dryMediaUnionLeadingSourceDabsToSkip
            * studioDryMediaDynamicBridgeMarkMultiplier(
              materialIdentity,
            ),
        }
      : {}),
  });
  if (dryMediaRibbonPlan.applied) {
    marks.splice(
      variationMarksStart,
      variationMarks.length,
      ...dryMediaRibbonPlan.marks,
    );
    return "ok";
  }
  if (dryMediaUnionRibbonAuthority) {
    return "dry-media-bridge";
  }
  const ribbonPlan = planStudioFlatNibRibbonCarrier({
    dabs: visiblePrimaryDabs,
    marks: variationMarks,
    materialIdentity,
    dynamics,
  });
  if (ribbonPlan.applied) {
    marks.splice(
      variationMarksStart,
      variationMarks.length,
      ...ribbonPlan.marks,
    );
    return "ok";
  }
  const paintRollerPlan = planStudioPaintRollerRibbonCarrier({
    dabs: visiblePrimaryDabs,
    marks: variationMarks,
    materialIdentity,
    dynamics,
  });
  if (paintRollerPlan.applied) {
    marks.splice(
      variationMarksStart,
      variationMarks.length,
      ...paintRollerPlan.marks,
    );
  }
  return "ok";
}
