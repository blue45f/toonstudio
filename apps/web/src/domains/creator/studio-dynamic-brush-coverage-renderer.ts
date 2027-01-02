/**
 * Bounded stroke-local coverage renderer for versioned dynamic brushes.
 *
 * Dynamic dabs are flattened into deterministic ellipse, analytic-falloff or full alpha-texture
 * primitives. The coverage pass bins those marks into world-aligned tiles, renders every tile
 * completely off destination, then applies element opacity once while compositing the tiles. This
 * avoids both historical per-dab opacity darkening and a canvas-sized offscreen allocation.
 */

import {
  studioBrushTipUsesAnalyticSoftFalloff,
  studioDynamicBrushUsesFullTextureAuthority,
} from "./brush/studio-brush-antigrid-parity";
import {
  isStudioDynamicBrushCausalDepositPipeline,
  isStudioSoftFalloffLinearAccumulationProgramPin,
  type StudioDynamicBrushDab,
} from "./brush/studio-brush-dynamics";
import {
  createStudioBrushFootprintGrainKernel,
  evaluateStudioBrushFootprintGrainKernel,
  retargetStudioBrushFootprintGrainKernel,
} from "./brush/studio-brush-footprint-grain-kernel";
import { resolveStudioBrushGrainTileTexels } from "./brush/studio-brush-grain-tile";
import {
  resolveNormalizedStudioBrushDabColor,
  studioBrushNormalizedColorDynamicsIsActive,
} from "./brush/studio-brush-material-dynamics";
import { resolveStudioBrushR8GrainSampler } from "./brush/studio-brush-r8-grain-runtime";
import { planStudioDynamicBrushRenderBudget } from "./brush/studio-brush-render-budget";
import {
  STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE,
  type StudioBrushSoftFalloffStampTone,
} from "./brush/studio-brush-soft-falloff-stamp";
import { createStudioBrushDabGrainResolver } from "./brush/studio-brush-texture-pen-depth";
import {
  composeNormalizedStudioBrushTipLayerDab,
  composeStudioBrushDualTipAlphaMap,
  studioBrushDualBrushIsActive,
  studioBrushDualTipUsesSolidEllipse,
} from "./brush/studio-brush-tip-composition";
import {
  buildStudioBrushTipAlphaMap,
  studioBrushTipUsesSolidEllipse,
  type NormalizedStudioBrushTipSettings,
  type StudioBrushTipAlphaMap,
} from "./brush/studio-brush-tip-stamp";
import {
  bridgeStudioDynamicDabVariationToDryMediaV1,
  createStudioDryMediaMutableDabScratch,
  streamStudioDryMediaVariationDabsV1,
} from "./brush/studio-dry-media-dynamic-bridge";
import { studioDryMediaKernelDabPathOwnsMaterial } from "./brush/studio-dry-media-kernel-tip";
import { studioDryMediaUnionRibbonCarrierOwnsMaterial } from "./brush/studio-dry-media-union-ribbon-carrier";
import {
  getPhysicalMediaBridgeRuntime,
  isPhysicalMediaBridgePin,
  preloadPhysicalMediaBridgeRuntime,
  resolveRecommendedEnhancementsForBrushId,
} from "./brush/studio-watercolor-and-bristle-enhancements";
import { studioFlatNibRibbonCarrierOwnsMaterial } from "./workspace/flat-nib-ribbon-carrier";
import {
  planStudioSplatterOriginAnchorDab,
  studioSplatterOriginAnchorMarkCount,
} from "./workspace/splatter-origin-anchor";
import {
  ANALYTIC_FALLOFF_EXPONENT_MAX,
  ANALYTIC_FALLOFF_EXPONENT_MIN,
  STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET,
  clampAlpha,
  finitePositive,
  proceduralSoftTipFalloffExponent,
  studioDynamicBrushDabSegments,
  studioDynamicBrushDabVariationCount,
  studioDynamicBrushDabVariationFirst,
  studioDynamicBrushDabVariationPrefix,
  type StudioDynamicBrushCoverageAndLegacyMarkPlan,
  type StudioDynamicBrushCoverageMark,
  type StudioDynamicBrushCoverageMarkPlan,
  type StudioDynamicBrushCoverageMarkPlanInput,
  type StudioDynamicBrushDabVariation,
} from "./brush/dynamic-brush-coverage/contracts";
import {
  STUDIO_KERNEL_TIP_MIN_VISIBLE_SIZE,
  STUDIO_PAPER_MIN_FOOTPRINT_TEXELS,
  appendCoverageTipDab,
  createCoveragePaperContext,
  type DecomposedLegacyScreenDual,
  type VariationTipDabContext,
} from "./brush/dynamic-brush-coverage/paper-grain-context";
import {
  applyVariationRibbonCarriers,
  resolveStudioDynamicBrushCoverageBudgetContract,
} from "./brush/dynamic-brush-coverage/ribbon-carrier-planning";

export {
  resolveStudioDynamicCoverageCommittedCacheByteBudget,
  STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_BYTE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_COMMITTED_CACHE_MOBILE_BYTE_BUDGET,
  type StudioDynamicCoverageCommittedCacheDeviceProfile,
} from "./brush/studio-dynamic-coverage-cache-policy";
export {
  STUDIO_DYNAMIC_COVERAGE_ACTIVE_BYTE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_ACTIVE_TILE_MARK_REFERENCE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_COMMITTED_BYTE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_COMMITTED_TILE_MARK_REFERENCE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET,
  STUDIO_DYNAMIC_COVERAGE_TILE_BLEED_PIXELS,
  STUDIO_DYNAMIC_COVERAGE_TILE_PIXEL_SIZE,
  type StudioCoverageSurface,
  type StudioCoverageSurfaceContext,
  type StudioCoverageSurfaceFactory,
  type StudioDynamicBrushCoverageAndLegacyMarkPlan,
  type StudioDynamicBrushCoverageBudgetContract,
  type StudioDynamicBrushCoverageDestinationContext,
  type StudioDynamicBrushCoverageMark,
  type StudioDynamicBrushCoverageMarkPlan,
  type StudioDynamicBrushCoverageMarkPlanInput,
  type StudioDynamicBrushCoverageRenderOptions,
  type StudioDynamicBrushCoverageRenderResult,
  type StudioDynamicBrushDabVariation,
  type StudioDynamicBrushLegacyDestinationContext,
  type StudioDynamicBrushR8TextureAlphaMapReceipt,
  type StudioDynamicBrushSegmentedDabVariation,
} from "./brush/dynamic-brush-coverage/contracts";
export {
  clearStudioDynamicCoverageCommittedCache,
  disposeStudioDynamicCoverageCommittedCache,
  renderStudioDynamicBrushCoverage,
  studioDynamicCoverageCommittedCacheStats,
} from "./brush/dynamic-brush-coverage/committed-cache";
export {
  renderStudioDynamicBrushCoverageMark,
  renderStudioDynamicBrushLegacyMarks,
} from "./brush/dynamic-brush-coverage/mark-compositor";
export { resolveStudioDynamicBrushCoverageBudgetContract } from "./brush/dynamic-brush-coverage/ribbon-carrier-planning";

/**
 * Flattens the existing dynamic-tip pipeline without changing any material channel. The returned
 * alpha intentionally excludes element opacity so both the coverage and frozen legacy compositors
 * can consume the exact same marks.
 */
export function planStudioDynamicBrushCoverageMarks(
  input: StudioDynamicBrushCoverageMarkPlanInput,
): StudioDynamicBrushCoverageMarkPlan {
  const { dabVariations, dynamics, dynamicSeed, markBudget, stampGrid, stroke } = input;
  const boundedMarkBudget = Number.isFinite(markBudget) ? Math.max(1, Math.floor(markBudget)) : 1;
  const boundedR8AlphaMapByteBudget = Number.isFinite(input.r8AlphaMapByteBudget)
    ? Math.max(0, Math.min(STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET, Math.floor(input.r8AlphaMapByteBudget as number)))
    : STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET;
  const r8GrainSource = dynamics.grain.amount > 0 ? dynamics.grain.source : undefined;
  const r8GrainSampler = r8GrainSource ? resolveStudioBrushR8GrainSampler(r8GrainSource) : null;
  if (r8GrainSource && !r8GrainSampler) return { ok: false, reason: "r8-grain-unavailable" };
  const grainTile = dynamics.grain.amount > 0 && dynamics.grain.tile
    ? resolveStudioBrushGrainTileTexels(dynamics.grain.tile)
    : null;
  const coverageBudgetContract = resolveStudioDynamicBrushCoverageBudgetContract(input.materialIdentity, dynamics);
  const paintRollerRibbonAuthority = coverageBudgetContract.specialistCarrier === "paint-roller-ribbon";
  const competitorSpecialtyRibbonAuthority = coverageBudgetContract.specialistCarrier === "competitor-specialty-ribbon";
  const competitorDirectFootprint = competitorSpecialtyRibbonAuthority
    && r8GrainSampler === null && grainTile === null
    && (input.materialIdentity?.brushCatalogId ?? input.materialIdentity?.brushId) === "paint-tube";
  const professionalShelfRibbonAuthority = coverageBudgetContract.specialistCarrier === "professional-shelf-ribbon";
  const dryMediaUnionRibbonAuthority = r8GrainSampler === null && grainTile === null
    && studioDryMediaUnionRibbonCarrierOwnsMaterial(input.materialIdentity, dynamics);
  const dryMediaKernelTipMaterial = r8GrainSampler === null
    ? studioDryMediaKernelDabPathOwnsMaterial(input.materialIdentity, dynamics)
    : null;
  const dryMediaUnionLeadingSourceDabsToSkip = Math.max(0, Math.floor(input.dryMediaUnionLeadingSourceDabsToSkip ?? 0));
  if (dryMediaUnionLeadingSourceDabsToSkip > 0 && !dryMediaUnionRibbonAuthority) {
    return { ok: false, reason: "dry-media-bridge" };
  }
  const causalRenderBudget = isStudioDynamicBrushCausalDepositPipeline(dynamics.depositPipeline) && dabVariations.length > 0
    ? planStudioDynamicBrushRenderBudget({
        settings: coverageBudgetContract.settings,
        dabCount: dabVariations.reduce((maximum, variation) => Math.max(maximum, studioDynamicBrushDabVariationCount(variation)), 0),
        symmetryCount: dabVariations.length,
        fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(
          input.materialIdentity,
          dabVariations.some((variation) => studioDynamicBrushDabVariationFirst(variation)?.index === 0),
        ),
        materialMarkMultiplier: coverageBudgetContract.materialMarkMultiplier,
        markBudget: boundedMarkBudget,
      })
    : null;
  const acceptedDabsPerVariation = causalRenderBudget ? causalRenderBudget.maxDabsPerVariation : Number.POSITIVE_INFINITY;
  const acceptedPrefixReceipt = causalRenderBudget?.acceptedPrefixReceipt;
  const acceptedDabVariations = acceptedPrefixReceipt
    ? dabVariations.map((variation) => studioDynamicBrushDabVariationPrefix(variation, acceptedDabsPerVariation))
    : dabVariations;
  const flatNibRibbonAuthority = studioFlatNibRibbonCarrierOwnsMaterial(input.materialIdentity, dynamics);
  const anyRibbonCarrierAuthority =
    r8GrainSampler !== null || paintRollerRibbonAuthority || competitorSpecialtyRibbonAuthority
    || professionalShelfRibbonAuthority || dryMediaUnionRibbonAuthority || flatNibRibbonAuthority;
  const streamDryMediaInPlace = !anyRibbonCarrierAuthority && input.materialIdentity !== undefined;
  let materialDabVariations = acceptedDabVariations;
  if (
    input.materialIdentity && !streamDryMediaInPlace && !paintRollerRibbonAuthority
    && !competitorSpecialtyRibbonAuthority && !professionalShelfRibbonAuthority
  ) {
    const bridgedVariations: StudioDynamicBrushDabVariation[] = [];
    for (const variation of acceptedDabVariations) {
      const bridged = bridgeStudioDynamicDabVariationToDryMediaV1({
        materialIdentity: input.materialIdentity, seed: dynamicSeed, variation,
      });
      if (!bridged.ok) return { ok: false, reason: "dry-media-bridge" };
      bridgedVariations.push(bridged.variation);
    }
    materialDabVariations = bridgedVariations;
  }
  const layerCount = dynamics.tipLayers.length;
  const tipCount = 1 + layerCount;
  const tipDefinitions: NormalizedStudioBrushTipSettings[] = new Array(tipCount);
  tipDefinitions[0] = dynamics.tip;
  for (let i = 0; i < layerCount; i += 1) tipDefinitions[i + 1] = dynamics.tipLayers[i]!.tip;
  const grainActive = dynamics.grain.amount > 0;
  const dualBrush = dynamics.dualBrush;
  const fullTextureAuthority = studioDynamicBrushUsesFullTextureAuthority(dynamics);
  const decomposedLegacyScreenDual: DecomposedLegacyScreenDual | null = !fullTextureAuthority
    && studioBrushDualBrushIsActive(dualBrush) && dualBrush?.blendMode === "screen"
    && dynamics.tip.shape === "soft" && dynamics.tip.alphaMapBase64 === null
    ? { settings: dualBrush, tip: dualBrush.tip, alphaMap: buildStudioBrushTipAlphaMap(dualBrush.tip) }
    : null;
  const softFalloffTone: StudioBrushSoftFalloffStampTone | undefined =
    isStudioSoftFalloffLinearAccumulationProgramPin(dynamics.softFalloffLinearProgram)
      ? STUDIO_BRUSH_SOFT_FALLOFF_LINEAR_ACCUMULATION_TONE
      : undefined;
  const buildValidatedAnalyticFalloff = (
    tip: NormalizedStudioBrushTipSettings,
  ): StudioDynamicBrushCoverageMark["falloff"] | null => {
    const exponent = proceduralSoftTipFalloffExponent(tip);
    if (!finitePositive(exponent) || exponent < ANALYTIC_FALLOFF_EXPONENT_MIN || exponent > ANALYTIC_FALLOFF_EXPONENT_MAX) return null;
    return softFalloffTone ? { kind: "analytic-radial", exponent, tone: softFalloffTone } : { kind: "analytic-radial", exponent };
  };
  const tipUsesAnalyticFalloff: boolean[] = new Array(tipCount);
  const tipAnalyticFalloffs: (StudioDynamicBrushCoverageMark["falloff"] | null)[] = new Array(tipCount);
  const tipUsesEllipse: boolean[] = new Array(tipCount);
  const tipAlphaMaps: (StudioBrushTipAlphaMap | null)[] = new Array(tipCount);
  for (let tipIndex = 0; tipIndex < tipCount; tipIndex += 1) {
    const tip = tipDefinitions[tipIndex]!;
    const useAnalytic = r8GrainSampler === null && grainTile === null
      && studioBrushTipUsesAnalyticSoftFalloff(tip, tipIndex === 0, dualBrush, fullTextureAuthority);
    const useEllipse = !grainActive && (tipIndex === 0 ? studioBrushDualTipUsesSolidEllipse(tip, dualBrush) : studioBrushTipUsesSolidEllipse(tip));
    tipUsesAnalyticFalloff[tipIndex] = useAnalytic;
    tipAnalyticFalloffs[tipIndex] = useAnalytic ? buildValidatedAnalyticFalloff(tip) : null;
    tipUsesEllipse[tipIndex] = useEllipse;
    tipAlphaMaps[tipIndex] = dryMediaUnionRibbonAuthority || (tipIndex === 0 && dryMediaKernelTipMaterial !== null) || useEllipse || useAnalytic
      ? null
      : tipIndex === 0 ? composeStudioBrushDualTipAlphaMap(tip, dualBrush) : buildStudioBrushTipAlphaMap(tip);
  }
  const secondaryScreenDualAnalytic = decomposedLegacyScreenDual !== null
    && studioBrushTipUsesAnalyticSoftFalloff(decomposedLegacyScreenDual.tip, false, undefined, false);
  const secondaryScreenDualFalloff = secondaryScreenDualAnalytic
    ? buildValidatedAnalyticFalloff(decomposedLegacyScreenDual.tip)
    : null;
  if (r8GrainSampler) {
    const enabledMapBytesPerDab = tipAlphaMaps.reduce((total, map, tipIndex) => {
      if (tipIndex > 0 && (dynamics.tipLayers[tipIndex - 1]?.opacity ?? 0) <= 0) return total;
      return total + (map?.alphas.byteLength ?? 0);
    }, 0);
    const acceptedDabCount = materialDabVariations.reduce((total, variation) => total + studioDynamicBrushDabVariationCount(variation), 0);
    if (
      !Number.isSafeInteger(enabledMapBytesPerDab) || !Number.isSafeInteger(acceptedDabCount)
      || enabledMapBytesPerDab <= 0
      || acceptedDabCount > Math.floor(boundedR8AlphaMapByteBudget / enabledMapBytesPerDab)
    ) {
      return { ok: false, reason: "r8-grain-memory-budget" };
    }
  }
  const marks: StudioDynamicBrushCoverageMark[] = [];
  const paper = createCoveragePaperContext(input, dryMediaKernelTipMaterial);
  const colorDynamicsActive = studioBrushNormalizedColorDynamicsIsActive(dynamics.colorDynamics);
  const footprintProceduralGrainActive = dynamics.grain.amount > 0 || dynamics.grain.texture !== undefined;
  const grainForDab = createStudioBrushDabGrainResolver(dynamics.grain, dynamicSeed);
  const physicalMediaActive = isPhysicalMediaBridgePin(input.physicalMediaProgram);
  const physicalMediaId = physicalMediaActive
    ? (input.materialIdentity?.brushCatalogId ?? input.materialIdentity?.brushId ?? "pencil-grain")
    : "";
  const physicalMediaRuntime = physicalMediaActive ? getPhysicalMediaBridgeRuntime() : null;
  if (physicalMediaActive && !physicalMediaRuntime) void preloadPhysicalMediaBridgeRuntime();
  const physicalMediaAlphaThreshold01 = physicalMediaActive && physicalMediaRuntime
    ? resolveRecommendedEnhancementsForBrushId(physicalMediaId).alphaThreshold01
    : 0;
  const strokeColorValid = typeof stroke === "string" && stroke.length > 0;
  const hasTipLayers = !professionalShelfRibbonAuthority && !competitorSpecialtyRibbonAuthority && dynamics.tipLayers.length > 0;
  const dryMediaStreamScratch = streamDryMediaInPlace ? createStudioDryMediaMutableDabScratch() : null;
  const r2OriginsByChannel = new Map<number, Float64Array>();
  const dabAnchorScratch = new Float64Array(2);
  const oddStampGrid = stampGrid % 2 === 0 ? stampGrid + 1 : stampGrid;
  const oddStampHalf = (oddStampGrid - 1) / 2;
  const antiHalfGrid = Math.max(1, (Math.max(3, stampGrid) - 1) * 0.5);
  const kernelTipVisibilityFloor = dryMediaKernelTipMaterial !== null ? STUDIO_KERNEL_TIP_MIN_VISIBLE_SIZE : null;

  for (let variationIndex = 0; variationIndex < materialDabVariations.length; variationIndex += 1) {
    const dabs = materialDabVariations[variationIndex]!;
    const variationMarksStart = marks.length;
    const visiblePrimaryDabs: StudioDynamicBrushDab[] | null = anyRibbonCarrierAuthority ? [] : null;
    const visiblePrimaryMarks: StudioDynamicBrushCoverageMark[] | null = anyRibbonCarrierAuthority ? [] : null;
    const suppliedOrigin = input.strokeOrigins?.[variationIndex];
    const firstDab = studioDynamicBrushDabVariationFirst(dabs);
    const strokeOriginX = suppliedOrigin?.x ?? firstDab?.sourceX ?? firstDab?.x ?? 0;
    const strokeOriginY = suppliedOrigin?.y ?? firstDab?.sourceY ?? firstDab?.y ?? 0;
    const footprintGrainKernel = footprintProceduralGrainActive
      ? createStudioBrushFootprintGrainKernel(strokeOriginX, strokeOriginY, dynamicSeed, dynamics.grain)
      : null;
    const grainAcrossFootprint = !footprintGrainKernel && !paper.paperTile
      ? () => 1
      : footprintGrainKernel && !paper.paperTile
        ? (x: number, y: number, radiusX: number, radiusY: number, angleRadians: number) =>
            evaluateStudioBrushFootprintGrainKernel(footprintGrainKernel, x, y, radiusX, radiusY, angleRadians)
        : !footprintGrainKernel && paper.paperTile
          ? (x: number, y: number, radiusX: number, radiusY: number, angleRadians: number) => {
              const safeAngle = Number.isFinite(angleRadians) ? angleRadians : 0;
              return paper.paperAcrossFootprintWithTrig(x, y, radiusX, radiusY, Math.cos(safeAngle), Math.sin(safeAngle));
            }
          : (x: number, y: number, radiusX: number, radiusY: number, angleRadians: number) => {
              const safeAngle = Number.isFinite(angleRadians) ? angleRadians : 0;
              const cosine = Math.cos(safeAngle);
              const sine = Math.sin(safeAngle);
              return evaluateStudioBrushFootprintGrainKernel(
                footprintGrainKernel!, x, y, radiusX, radiusY, angleRadians, 0, cosine, sine,
              ) * paper.paperAcrossFootprintWithTrig(x, y, radiusX, radiusY, cosine, sine);
            };
    const tipCtx: VariationTipDabContext = {
      marks, boundedMarkBudget, dynamics, dynamicSeed, stroke, strokeColorValid,
      erasing: input.erasing === true, strokeOriginX, strokeOriginY, fullTextureAuthority,
      dryMediaKernelTipMaterial, r8GrainSampler, grainTile, tipAlphaMaps, tipUsesEllipse,
      tipUsesAnalyticFalloff, tipAnalyticFalloffs, decomposedLegacyScreenDual,
      secondaryScreenDualAnalytic, secondaryScreenDualFalloff, paper,
      proceduralGrainActive: dynamics.grain.amount > 0, footprintGrainKernel, grainAcrossFootprint,
      physicalMediaId, physicalMediaRuntime, physicalMediaAlphaThreshold01,
      r2OriginsByChannel, dabAnchorScratch, oddStampGrid, oddStampHalf, antiHalfGrid,
      dabGrain: dynamics.grain, paperCompositionDabIndex: 0,
    };
    let firstProcessedDab: StudioDynamicBrushDab | undefined = firstDab;
    let recordedFirstProcessedDab = !streamDryMediaInPlace;
    const selectGrainOf = (dab: StudioDynamicBrushDab): void => {
      tipCtx.dabGrain = grainForDab(dab);
      if (footprintGrainKernel) retargetStudioBrushFootprintGrainKernel(footprintGrainKernel, tipCtx.dabGrain);
    };
    const processVariationDab = (dab: StudioDynamicBrushDab): "ok" | "invalid-mark" | "mark-budget" => {
      selectGrainOf(dab);
      if (!recordedFirstProcessedDab) {
        recordedFirstProcessedDab = true;
        firstProcessedDab = dab === dryMediaStreamScratch ? { ...dab } : dab;
      }
      tipCtx.paperCompositionDabIndex = dab.index;
      paper.paperContactPressure = clampAlpha(dab.opacity * dab.flow);
      const dabColor = !colorDynamicsActive && dab.subColorMix === undefined && dab.strokeColorShift === undefined
        ? stroke
        : resolveNormalizedStudioBrushDabColor(stroke, dab.index, dynamicSeed, dynamics.colorDynamics, dab);
      if (dryMediaUnionRibbonAuthority || competitorDirectFootprint) {
        const depositionAlpha = clampAlpha(dab.opacity * dab.flow);
        if (depositionAlpha <= 0) return "ok";
        const radiusX = Math.max(0.25, dab.size / 2);
        const radiusY = radiusX * dab.roundness;
        const angleRadians = dab.angle * Math.PI / 180;
        const paperWasInsideDiscardedTip = competitorDirectFootprint
          && tipAlphaMaps[0] !== null && !tipUsesEllipse[0] && !tipUsesAnalyticFalloff[0]
          && paper.paperTile !== null && 2 * Math.min(radiusX, radiusY) >= STUDIO_PAPER_MIN_FOOTPRINT_TEXELS * paper.paperScale;
        const directAlpha = clampAlpha(
          depositionAlpha * (paperWasInsideDiscardedTip
            ? (footprintGrainKernel ? evaluateStudioBrushFootprintGrainKernel(footprintGrainKernel, dab.x, dab.y, radiusX, radiusY, angleRadians) : 1)
            : grainAcrossFootprint(dab.x, dab.y, radiusX, radiusY, angleRadians)),
        );
        const directColorOk = dabColor === stroke ? strokeColorValid : typeof dabColor === "string" && dabColor.length > 0;
        if (!directColorOk || !Number.isFinite(dab.x) || !Number.isFinite(dab.y) || !finitePositive(radiusX) || !finitePositive(radiusY) || !Number.isFinite(angleRadians) || !Number.isFinite(directAlpha)) {
          return "invalid-mark";
        }
        if (competitorDirectFootprint && directAlpha <= 0) return "ok";
        const directMark: StudioDynamicBrushCoverageMark = { x: dab.x, y: dab.y, radiusX, radiusY, angleRadians, alpha: directAlpha, color: dabColor };
        if (directMark.alpha > 0) {
          if (marks.length >= boundedMarkBudget) return "mark-budget";
          marks.push(directMark);
        }
        visiblePrimaryDabs!.push(dab);
        visiblePrimaryMarks!.push(directMark);
        return "ok";
      }
      const primaryMarkStart = marks.length;
      let primaryResult: "ok" | "invalid-mark" | "mark-budget";
      if (kernelTipVisibilityFloor !== null && dab.size < kernelTipVisibilityFloor) {
        if (dab === dryMediaStreamScratch) {
          const savedSize = dab.size;
          dab.size = kernelTipVisibilityFloor;
          primaryResult = appendCoverageTipDab(tipCtx, dab, 0, dabColor);
          dab.size = savedSize;
        } else {
          primaryResult = appendCoverageTipDab(tipCtx, { ...dab, size: kernelTipVisibilityFloor }, 0, dabColor);
        }
      } else {
        primaryResult = appendCoverageTipDab(tipCtx, dab, 0, dabColor);
      }
      if (primaryResult !== "ok") return primaryResult;
      if (anyRibbonCarrierAuthority && marks.length >= primaryMarkStart + 1) {
        visiblePrimaryDabs!.push(dab);
        visiblePrimaryMarks!.push(marks[primaryMarkStart]!);
      }
      if (hasTipLayers) {
        const tipLayers = dynamics.tipLayers;
        for (let layerIndex = 0; layerIndex < tipLayers.length; layerIndex += 1) {
          const layer = tipLayers[layerIndex]!;
          const composedDab = composeNormalizedStudioBrushTipLayerDab(dab, layer);
          if (!composedDab) continue;
          const layerResult = appendCoverageTipDab(tipCtx, composedDab, layerIndex + 1, dabColor);
          if (layerResult !== "ok") return layerResult;
        }
      }
      return "ok";
    };

    if (streamDryMediaInPlace) {
      const streamed = streamStudioDryMediaVariationDabsV1(input.materialIdentity!, dynamicSeed, dabs, dryMediaStreamScratch!, processVariationDab);
      if (!streamed.ok) return { ok: false, reason: "dry-media-bridge" };
      if (streamed.stop !== "ok") {
        for (let remIdx = variationIndex + 1; remIdx < materialDabVariations.length; remIdx += 1) {
          const check = streamStudioDryMediaVariationDabsV1(input.materialIdentity!, dynamicSeed, materialDabVariations[remIdx]!, dryMediaStreamScratch!, () => "ok");
          if (!check.ok) return { ok: false, reason: "dry-media-bridge" };
        }
        return { ok: false, reason: streamed.stop };
      }
    } else {
      const dabSegments = studioDynamicBrushDabSegments(dabs);
      for (let segIdx = 0; segIdx < dabSegments.length; segIdx += 1) {
        const dabSegment = dabSegments[segIdx]!;
        for (let dabIdx = 0; dabIdx < dabSegment.length; dabIdx += 1) {
          const stepResult = processVariationDab(dabSegment[dabIdx]!);
          if (stepResult !== "ok") return { ok: false, reason: stepResult };
        }
      }
    }
    const originAnchor = planStudioSplatterOriginAnchorDab(input.materialIdentity, firstProcessedDab);
    if (originAnchor) {
      selectGrainOf(originAnchor);
      tipCtx.paperCompositionDabIndex = originAnchor.index;
      const anchorColor = resolveNormalizedStudioBrushDabColor(stroke, originAnchor.index, dynamicSeed, dynamics.colorDynamics, originAnchor);
      const anchorResult = appendCoverageTipDab(tipCtx, originAnchor, 0, anchorColor);
      if (anchorResult !== "ok") return { ok: false, reason: anchorResult };
    }
    if (!anyRibbonCarrierAuthority) continue;
    const carrierResult = applyVariationRibbonCarriers({
      marks, variationMarksStart,
      visiblePrimaryDabs: visiblePrimaryDabs!, visiblePrimaryMarks: visiblePrimaryMarks!,
      materialIdentity: input.materialIdentity, dynamics,
      competitorSpecialtyRibbonAuthority, professionalShelfRibbonAuthority,
      dryMediaUnionRibbonAuthority, dryMediaUnionLeadingSourceDabsToSkip,
    });
    if (carrierResult !== "ok") return { ok: false, reason: carrierResult };
  }
  const r8TextureAlphaMapReceipt = r8GrainSampler
    ? (() => {
        const uniqueMaps = new Set<StudioBrushTipAlphaMap>();
        let alphaMapBytes = 0;
        for (const plannedMark of marks) {
          const alphaMap = plannedMark.texture?.alphaMap;
          if (!alphaMap || uniqueMaps.has(alphaMap)) continue;
          uniqueMaps.add(alphaMap);
          alphaMapBytes += alphaMap.alphas.byteLength;
        }
        return {
          policy: "r8-texture-alpha-map-bytes-v1" as const,
          uniqueAlphaMapCount: uniqueMaps.size,
          alphaMapBytes,
          alphaMapByteBudget: boundedR8AlphaMapByteBudget,
        };
      })()
    : undefined;
  return {
    ok: true,
    marks,
    ...(acceptedPrefixReceipt ? { acceptedPrefixReceipt } : {}),
    ...(r8TextureAlphaMapReceipt ? { r8TextureAlphaMapReceipt } : {}),
  };
}

export function planStudioDynamicBrushCoverageAndLegacyMarks(
  input: StudioDynamicBrushCoverageMarkPlanInput,
): StudioDynamicBrushCoverageAndLegacyMarkPlan {
  const coveragePlan = planStudioDynamicBrushCoverageMarks(input);
  if (coveragePlan.ok) return { coveragePlan, legacyMarks: coveragePlan.marks };
  if (isStudioDynamicBrushCausalDepositPipeline(input.dynamics.depositPipeline)) {
    return { coveragePlan, legacyMarks: [] };
  }
  const legacyPlan = planStudioDynamicBrushCoverageMarks({ ...input, markBudget: Number.MAX_SAFE_INTEGER });
  return { coveragePlan, legacyMarks: legacyPlan.ok ? legacyPlan.marks : [] };
}
