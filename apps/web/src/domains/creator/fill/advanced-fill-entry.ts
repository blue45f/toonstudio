/**
 * Pure, canonical entry decision for Studio Advanced Fill.
 *
 * A page may contain many ImageEl items that are not safe fill targets (hidden, locked,
 * animated, immutable, or invalid for the active reference policy). Those raw image items must
 * never suppress the non-destructive vector-line-art fallback. The caller supplies the existing
 * target policy as `getRasterUnsupportedReason`; this module evaluates it once per raster and
 * then applies one deterministic precedence shared by every Advanced Fill entry surface.
 */
import {
  planStudioAdvancedFillVectorTarget,
  type StudioAdvancedFillVectorTargetInput,
  type StudioAdvancedFillVectorTargetPlan,
  type StudioAdvancedFillVirtualTarget,
} from "../drawing/vector-fill-reference";
import { isStudioFillLayer } from "./studio-fill-layer";

export interface StudioAdvancedFillRasterCandidate {
  readonly id: string;
  /** Layer that holds this raster. */
  readonly groupId?: string;
  /** Place on the page. A raster without one is taken to cover the page. */
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
}

interface FillPageSize { readonly width: number; readonly height: number }

/**
 * The bucket makes its color layers as large as the page. One that moved with a cut, or was left
 * behind when the page grew, no longer covers the page, and nothing outside it can be filled.
 */
function isShortFillLayer({ id, x = 0, y = 0, width = Infinity, height = Infinity }: StudioAdvancedFillRasterCandidate, page: FillPageSize | undefined): boolean {
  return page !== undefined && isStudioFillLayer(id) && (x > 1 || y > 1 || x + width < page.width - 1 || y + height < page.height - 1);
}

export interface StudioAdvancedFillEntryInput<
  Raster extends StudioAdvancedFillRasterCandidate,
> {
  readonly selectedRasterId: string | null;
  readonly rasterLayers: readonly Raster[];
  readonly getRasterUnsupportedReason: (raster: Raster) => string | null;
  readonly vectorInput: StudioAdvancedFillVectorTargetInput;
  /**
   * Layer the artist chose on this page, even while it is locked or hidden. Without one (for
   * example right after a reload) the whole page is considered.
   */
  readonly layerId?: string | null;
  /** The artist picked the selected raster after choosing the layer, so it wins over the layer. */
  readonly selectedByArtist?: boolean;
  /** The tool can only change an existing raster (the lasso eraser), never start a color layer. */
  readonly existingRasterOnly?: boolean;
}

export interface StudioAdvancedFillIneligibleRaster<Raster> {
  readonly raster: Raster;
  readonly reason: string;
}

interface StudioAdvancedFillEntryDecisionBase<Raster> {
  /** Evaluated once so integration code can render useful recovery copy without rescanning. */
  readonly ineligibleRasters: readonly StudioAdvancedFillIneligibleRaster<Raster>[];
}

export type StudioAdvancedFillEntryDecision<Raster> =
  | (StudioAdvancedFillEntryDecisionBase<Raster> & {
      readonly mode: "selected-raster";
      readonly target: Raster;
    })
  | (StudioAdvancedFillEntryDecisionBase<Raster> & {
      readonly mode: "auto-select-raster";
      readonly target: Raster;
    })
  | (StudioAdvancedFillEntryDecisionBase<Raster> & {
      readonly mode: "ambiguous-raster";
      readonly candidates: readonly Raster[];
    })
  | (StudioAdvancedFillEntryDecisionBase<Raster> & {
      readonly mode: "virtual-vector-fill";
      readonly target: StudioAdvancedFillVirtualTarget;
    })
  | (StudioAdvancedFillEntryDecisionBase<Raster> & {
      readonly mode: "unavailable";
      readonly vectorFailure: Extract<StudioAdvancedFillVectorTargetPlan, { readonly ok: false }>;
    });

/** One raster is unambiguous; among several, only the single color layer the bucket itself made is. */
function pickContinuedRaster<Raster extends StudioAdvancedFillRasterCandidate>(
  rasters: readonly Raster[],
): Raster | null {
  if (rasters.length === 1) return rasters[0] ?? null;
  const fillLayers = rasters.filter(({ id }) => isStudioFillLayer(id));
  return fillLayers.length === 1 ? fillLayers[0] ?? null : null;
}

type StudioAdvancedFillPlaceInput<Raster> =
  & Pick<StudioAdvancedFillEntryInput<StudioAdvancedFillRasterCandidate>, "layerId" | "existingRasterOnly">
  & { readonly eligibleRasters: readonly Raster[]; readonly rasterLayers: readonly StudioAdvancedFillRasterCandidate[]; readonly page?: FillPageSize };

/** Rasters the tool may continue, and whether a new color layer should be tried before them. */
function planFillPlace<Raster extends StudioAdvancedFillRasterCandidate>(
  { eligibleRasters, rasterLayers, layerId = null, existingRasterOnly = false, page }: StudioAdvancedFillPlaceInput<Raster>,
): { readonly candidates: readonly Raster[]; readonly newColorFirst: boolean } {
  const short = existingRasterOnly ? [] : eligibleRasters.filter((raster) => isShortFillLayer(raster, page));
  if (short.length > 0) {
    const whole = planFillPlace({
      layerId, page,
      eligibleRasters: eligibleRasters.filter((raster) => !short.includes(raster)),
      rasterLayers: rasterLayers.filter((raster) => !isShortFillLayer(raster, page)),
    });
    // A color layer that still covers the page is continued. Otherwise a new one comes before any other image.
    return whole.candidates.some(({ id }) => isStudioFillLayer(id)) ? whole : { candidates: short, newColorFirst: true };
  }
  if (layerId !== null) {
    const here = eligibleRasters.filter((raster) => raster.groupId === layerId);
    if (here.length > 0) return { candidates: here, newColorFirst: false };
    const colorElsewhere = rasterLayers.some(({ id, groupId }) => groupId !== layerId && isStudioFillLayer(id));
    return { candidates: eligibleRasters, newColorFirst: !existingRasterOnly && colorElsewhere };
  }
  // Each layer can own a color layer, and no layer is chosen right after a reload. The topmost color
  // is continued then, like a single one is, because a color below it could stay out of sight.
  // Several colors in one place were put there by the artist, so those still need a choice.
  const colors = eligibleRasters.filter(({ id }) => isStudioFillLayer(id));
  const onePerLayer = colors.length > 1 && new Set(colors.map(({ groupId }) => groupId)).size === colors.length;
  return { candidates: onePerLayer && !existingRasterOnly ? colors.slice(-1) : eligibleRasters, newColorFirst: false };
}

/**
 * How many rasters the tool would weigh when it starts: 0 starts a new color layer, 1 continues that
 * raster, more means the artist has to choose first.
 */
export function countStudioFillRasterChoices<Raster extends StudioAdvancedFillRasterCandidate>(
  input: StudioAdvancedFillPlaceInput<Raster>,
): number {
  const { candidates, newColorFirst } = planFillPlace(input);
  if (newColorFirst) return 0;
  return pickContinuedRaster(candidates) ? 1 : candidates.length;
}

/**
 * Resolve Advanced Fill entry without mutating selection, history, or tool state.
 *
 * Precedence is intentionally strict:
 * 1. A selected eligible raster wins. The exception is a color layer the bucket made that sits in a
 *    layer other than the chosen one or no longer covers the page, unless the artist picked it after
 *    choosing the layer or the tool can only change an existing raster.
 * 2. When the chosen layer holds eligible rasters, only those are considered.
 * 3. When it holds none but the bucket already made a color layer elsewhere on the page, a new
 *    virtual vector target is planned so the color stays in the chosen layer.
 * 4. Otherwise the whole page decides: a unique eligible raster is auto-selected; among several,
 *    the one color layer the bucket made is continued, or the topmost when no layer is chosen
 *    and each layer has its own (never for a tool that only changes existing rasters); any other
 *    set requires an explicit choice;
 *    zero eligible rasters fall back to a planned virtual vector target.
 */
export function resolveStudioAdvancedFillEntry<
  Raster extends StudioAdvancedFillRasterCandidate,
>(input: StudioAdvancedFillEntryInput<Raster>): StudioAdvancedFillEntryDecision<Raster> {
  const eligibleRasters: Raster[] = [];
  const ineligibleRasters: StudioAdvancedFillIneligibleRaster<Raster>[] = [];

  for (const raster of input.rasterLayers) {
    const reason = input.getRasterUnsupportedReason(raster);
    if (reason === null) eligibleRasters.push(raster);
    else ineligibleRasters.push({ raster, reason });
  }

  const layerId = input.layerId ?? null;
  const page = { width: input.vectorInput.width, height: input.vectorInput.height };
  const isLeftoverSelection = (raster: Raster) =>
    !input.selectedByArtist && !input.existingRasterOnly && isStudioFillLayer(raster.id)
    && ((layerId !== null && raster.groupId !== layerId) || isShortFillLayer(raster, page));
  const selectedRaster = input.selectedRasterId === null
    ? null
    : eligibleRasters.find((raster) => raster.id === input.selectedRasterId) ?? null;
  if (selectedRaster && !isLeftoverSelection(selectedRaster)) {
    return { mode: "selected-raster", target: selectedRaster, ineligibleRasters };
  }

  const { candidates, newColorFirst } = planFillPlace({ ...input, eligibleRasters, page });
  let vectorPlan: StudioAdvancedFillVectorTargetPlan | null = null;
  if (newColorFirst) {
    vectorPlan = planStudioAdvancedFillVectorTarget(input.vectorInput);
    if (vectorPlan.ok) {
      return { mode: "virtual-vector-fill", target: vectorPlan.target, ineligibleRasters };
    }
  }

  // No separate target could be made, so the color layer that is already selected is continued.
  if (newColorFirst && selectedRaster) {
    return { mode: "selected-raster", target: selectedRaster, ineligibleRasters };
  }

  const continued = pickContinuedRaster(candidates);
  if (continued) {
    return { mode: "auto-select-raster", target: continued, ineligibleRasters };
  }
  if (candidates.length > 1) {
    return { mode: "ambiguous-raster", candidates, ineligibleRasters };
  }

  if (vectorPlan === null) vectorPlan = planStudioAdvancedFillVectorTarget(input.vectorInput);
  if (vectorPlan.ok) {
    return { mode: "virtual-vector-fill", target: vectorPlan.target, ineligibleRasters };
  }
  return { mode: "unavailable", vectorFailure: vectorPlan, ineligibleRasters };
}
