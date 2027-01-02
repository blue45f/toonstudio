import {
  planNormalizedStudioDynamicBrushDabs,
  studioDynamicBrushDepositPipelineUsesContinuation,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "../../brush/studio-brush-dynamics";
import {
  planStudioDynamicBrushRenderBudget,
  selectStudioDynamicBrushCausalStampGrid,
  STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_MARK_BUDGET,
  STUDIO_DYNAMIC_BRUSH_CAUSAL_MARK_BUDGET,
  STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET,
  STUDIO_DYNAMIC_BRUSH_LIVE_MARK_BUDGET,
  studioDynamicBrushCausalStampGridRuleOf,
  type StudioDynamicBrushRenderStampGrid,
} from "../../brush/studio-brush-render-budget";
import {
  studioDynamicBrushDabVariationsFromTransforms,
  type StudioBrushSymmetryTransform,
} from "../../brush/studio-brush-symmetry";
import {
  planStudioDynamicBrushCoverageMarks,
  resolveStudioDynamicBrushCoverageBudgetContract,
  type StudioDynamicBrushCoverageMark,
  type StudioDynamicBrushCoverageMarkPlan,
  type StudioDynamicBrushCoverageMarkPlanInput,
  type StudioDynamicBrushSegmentedDabVariation,
} from "../../studio-dynamic-brush-coverage-renderer";
import {
  planStudioCausalDynamicBrushDepositSegmentsV3,
  planStudioCausalDynamicBrushDepositsV2,
  STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS,
} from "../../workspace/causal-dynamic-brush-deposit";
import { studioSplatterOriginAnchorMarkCount } from "../../workspace/splatter-origin-anchor";
import {
  planStudioWebDrawingKitOwnedDabs,
  recommendStudioWebDrawingLiveMaxDabs,
  sliceStudioDynamicDabsForLiveFrame,
  studioWebDrawingKitOwnsStrokeGeometry,
} from "../../workspace/web-drawing-stroke-bridge";
import {
  clamp,
  MAX_COORDINATE_ABS,
  MAX_LEGACY_LIVE_DABS,
  type DetachedDynamicStrokeStyle,
  type DryMediaUnionAccumulator,
  type DryMediaUnionAccumulatorEntry,
  type DynamicStrokeSource,
  type ExactDynamicPlan,
} from "./contracts";
import {
  liveUsesCausalDepositPipeline,
  plansFromWholePath,
  wholePathInput,
} from "./stroke-style-and-source";

function segmentedDabCount(
  segments: readonly (readonly StudioDynamicBrushDab[])[],
): number {
  return segments.reduce((count, segment) => count + segment.length, 0);
}

function lastSegmentedDab(
  segments: readonly (readonly StudioDynamicBrushDab[])[],
): StudioDynamicBrushDab | undefined {
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const last = segments[index]?.at(-1);
    if (last) return last;
  }
  return undefined;
}

function segmentedDabPrefix(segments: readonly (readonly StudioDynamicBrushDab[])[], maximumDabs: number): readonly (readonly StudioDynamicBrushDab[])[] {
  const accepted: Array<readonly StudioDynamicBrushDab[]> = [];
  let remaining = Math.max(0, Math.floor(maximumDabs));
  for (const segment of segments) {
    if (remaining <= 0) break;
    if (segment.length <= remaining) { accepted.push(segment); remaining -= segment.length; continue; }
    accepted.push(segment.slice(0, remaining));
    remaining = 0;
  }
  return accepted;
}

function segmentedDabVariations(segments: readonly (readonly StudioDynamicBrushDab[])[], transforms: readonly StudioBrushSymmetryTransform[]): readonly StudioDynamicBrushSegmentedDabVariation[] {
  const variationSegments = transforms.map(() => [] as Array<readonly StudioDynamicBrushDab[]>);
  for (const segment of segments) {
    const transformed = studioDynamicBrushDabVariationsFromTransforms(segment, transforms);
    for (let i = 0; i < transformed.length; i += 1) variationSegments[i]!.push(transformed[i]!);
  }
  return variationSegments.map((segmentsForVariation) => ({ kind: "studio-dynamic-brush-segmented-dab-variation", segments: segmentsForVariation }));
}

export function initialStampGrid(style: DetachedDynamicStrokeStyle): StudioDynamicBrushRenderStampGrid {
  const coverageBudget = resolveStudioDynamicBrushCoverageBudgetContract(
    style.materialIdentity,
    style.dynamics,
  );
  if (liveUsesCausalDepositPipeline(style)) {
    // A causal stroke cannot lower its stamp lattice after marks have already been accepted:
    // doing so would require an O(N) clear/replay and would make the live prefix differ from the
    // retained result. Select the lattice from the versioned rule ONCE here — legacy snapshots
    // (no `causalStampGridRule` pin) keep the bounded three-sample lattice, rule-v2 snapshots take
    // a width-adaptive 3/5/7 grid — and reuse the same pinned grid for append, pointer-up and
    // retained replay, preserving material parity inside the live mark budget. The inputs
    // (coverage-contract settings, symmetry count) match the render-budget planner's exactly so
    // exact plans recompute the identical grid.
    return selectStudioDynamicBrushCausalStampGrid({
      rule: studioDynamicBrushCausalStampGridRuleOf(coverageBudget.settings),
      baseWidth: coverageBudget.settings.width.base,
      symmetryCount: style.transforms.length,
      activeTipLayerCount: coverageBudget.settings.tipLayers.filter(
        (layer) => layer.opacity > 0,
      ).length,
    });
  }
  return planStudioDynamicBrushRenderBudget({
    settings: coverageBudget.settings,
    dabCount: 1,
    symmetryCount: style.transforms.length,
    fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(
      style.materialIdentity,
      true,
    ),
    materialMarkMultiplier: coverageBudget.materialMarkMultiplier,
    markBudget: STUDIO_DYNAMIC_BRUSH_LIVE_MARK_BUDGET,
  }).stampGrid;
}

/** 획이 시작될 때 정한 색·재질·종이로 도장을 자국으로 바꾼다. */
export function planMarks(
  style: DetachedDynamicStrokeStyle,
  dabVariations: StudioDynamicBrushCoverageMarkPlanInput["dabVariations"],
  limits: Pick<StudioDynamicBrushCoverageMarkPlanInput, "stampGrid" | "markBudget" | "r8AlphaMapByteBudget" | "dryMediaUnionLeadingSourceDabsToSkip">,
): StudioDynamicBrushCoverageMarkPlan {
  const { strokeOrigins, dynamics, materialIdentity, erasing, paper } = style;
  return planStudioDynamicBrushCoverageMarks({
    dabVariations, strokeOrigins, dynamics, materialIdentity, erasing, ...(paper ? { paper } : {}),
    dynamicSeed: style.seed, stroke: style.color, ...limits,
  });
}

export function causalMarkBudget(
  dynamics: NormalizedStudioBrushDynamicsSettings,
): number {
  return studioDynamicBrushDepositPipelineUsesContinuation(
    dynamics.depositPipeline,
  )
    ? STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_MARK_BUDGET
    : STUDIO_DYNAMIC_BRUSH_CAUSAL_MARK_BUDGET;
}

/** 완성된 획의 도장 자리와 격자. 키트 브러시만 작은 예산을 쓰고, 나머지는 문서에 남는 획과 같다. */
export function planWholePathStamps(style: DetachedDynamicStrokeStyle, source: DynamicStrokeSource): {
  readonly dabs: readonly StudioDynamicBrushDab[];
  readonly stampGrid: StudioDynamicBrushRenderStampGrid;
  readonly markBudget: number;
} {
  const planInput = wholePathInput(style, source);
  const markBudget = plansFromWholePath(style) ? STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET : STUDIO_DYNAMIC_BRUSH_LIVE_MARK_BUDGET;
  const planWebDabs = (maxDabs: number): StudioDynamicBrushDab[] | null => {
    return planStudioWebDrawingKitOwnedDabs(
      {
        brushId: style.brushId,
        points: planInput.points,
        pressures: planInput.pressures,
        baseWidth: planInput.baseWidth,
        baseOpacity: planInput.baseOpacity,
        seed: planInput.seed,
        maxDabs,
        centerX: style.symmetry.centerX,
        centerY: style.symmetry.centerY,
      },
      style.dynamics,
    );
  };
  // Web kits can explode sample counts (swarm/kaleido). Cap the first live plan to the
  // mark budget before render-budget planning so pointer frames stay allocation-light.
  const webLiveCap = studioWebDrawingKitOwnsStrokeGeometry(style.brushId)
    ? recommendStudioWebDrawingLiveMaxDabs({
        brushId: style.brushId,
        points: planInput.points,
        pressures: planInput.pressures,
        baseWidth: planInput.baseWidth,
        seed: planInput.seed,
        markBudget: STUDIO_DYNAMIC_BRUSH_LIVE_MARK_BUDGET,
        maxDabs: MAX_LEGACY_LIVE_DABS,
      }).maxDabs
    : MAX_LEGACY_LIVE_DABS;
  const initialLiveMaxDabs = Math.min(MAX_LEGACY_LIVE_DABS, webLiveCap);
  let dabs = planWebDabs(initialLiveMaxDabs)
    ?? planNormalizedStudioDynamicBrushDabs(
      { ...planInput, maxDabs: initialLiveMaxDabs },
      style.dynamics,
    );
  const coverageBudget = resolveStudioDynamicBrushCoverageBudgetContract(
    style.materialIdentity,
    style.dynamics,
  );
  const renderBudget = planStudioDynamicBrushRenderBudget({
    settings: coverageBudget.settings,
    dabCount: dabs.length,
    symmetryCount: style.transforms.length,
    fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(
      style.materialIdentity,
      dabs.some((dab) => dab.index === 0),
    ),
    materialMarkMultiplier: coverageBudget.materialMarkMultiplier,
    markBudget,
  });
  if (renderBudget.maxDabsPerVariation < dabs.length) {
    dabs = planWebDabs(renderBudget.maxDabsPerVariation)
      ?? planNormalizedStudioDynamicBrushDabs(
        { ...planInput, maxDabs: renderBudget.maxDabsPerVariation },
        style.dynamics,
      );
  }
  // Final hard slice if planner still overshoots (defensive; avoids multi-frame freezes).
  return {
    dabs: sliceStudioDynamicDabsForLiveFrame(dabs, renderBudget.maxDabsPerVariation).dabs,
    stampGrid: renderBudget.stampGrid,
    markBudget,
  };
}

export function computeExactDynamicPlan(
  style: DetachedDynamicStrokeStyle,
  source: DynamicStrokeSource,
): ExactDynamicPlan | null {
  if (liveUsesCausalDepositPipeline(style)) {
    const causalInput = {
      points: source.points,
      pressures: source.pressures,
      tangentialPressures: source.tangentialPressures,
      speeds: source.speeds,
      tiltXs: source.tiltXs,
      tiltYs: source.tiltYs,
      twists: source.twists,
      settings: style.dynamics,
    };
    const causal = studioDynamicBrushDepositPipelineUsesContinuation(
      style.dynamics.depositPipeline,
    )
      ? planStudioCausalDynamicBrushDepositSegmentsV3(causalInput)
      : planStudioCausalDynamicBrushDepositsV2({
          ...causalInput,
          maximumDabs: STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS,
        });
    if (!causal.ok) return null;
    const causalSegments = "segments" in causal
      ? causal.segments.map((segment) => segment.dabs)
      : null;
    const causalDabs = "dabs" in causal ? causal.dabs : null;
    const causalDabCount = causalSegments
      ? segmentedDabCount(causalSegments)
      : causalDabs!.length;
    const stampGrid = initialStampGrid(style);
    const coverageBudget = resolveStudioDynamicBrushCoverageBudgetContract(
      style.materialIdentity,
      style.dynamics,
    );
    const renderBudget = planStudioDynamicBrushRenderBudget({
      settings: coverageBudget.settings,
      dabCount: causalDabCount,
      symmetryCount: style.transforms.length,
      fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(
        style.materialIdentity,
        causalDabCount > 0,
      ),
      materialMarkMultiplier: coverageBudget.materialMarkMultiplier,
      markBudget: causalMarkBudget(style.dynamics),
    });
    const acceptedDabCount = renderBudget.acceptedPrefixReceipt
      ? renderBudget.acceptedPrefixReceipt.acceptedDabsPerVariation
      : causalDabCount;
    const acceptedSegments = causalSegments
      ? segmentedDabPrefix(causalSegments, acceptedDabCount)
      : null;
    const acceptedDabs = acceptedSegments
      ? null
      : causalDabs!.slice(0, acceptedDabCount);
    const dabVariations = acceptedSegments
      ? segmentedDabVariations(acceptedSegments, style.transforms)
      : studioDynamicBrushDabVariationsFromTransforms(
          acceptedDabs!,
          style.transforms,
        );
    const marks = planMarks(style, dabVariations, { stampGrid, markBudget: causalMarkBudget(style.dynamics) });
    if (!marks.ok) return null;
    const lastDab = acceptedSegments
      ? lastSegmentedDab(acceptedSegments)
      : acceptedDabs?.at(-1);
    return {
      dabCount: acceptedDabCount,
      ...(lastDab ? { lastDab } : {}),
      marks: marks.marks,
      stampGrid,
      r8AlphaMapBytes:
        marks.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0,
      ...(renderBudget.acceptedPrefixReceipt
        ? { acceptedPrefixReceipt: renderBudget.acceptedPrefixReceipt }
        : {}),
    };
  }
  const { dabs, stampGrid, markBudget } = planWholePathStamps(style, source);
  const marks = planMarks(style, studioDynamicBrushDabVariationsFromTransforms(dabs, style.transforms), { stampGrid, markBudget });
  if (!marks.ok) return null;
  return {
    dabCount: dabs.length,
    ...(dabs.at(-1) ? { lastDab: dabs.at(-1) } : {}),
    marks: marks.marks,
    stampGrid,
    r8AlphaMapBytes: marks.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0,
  };
}

function dryMediaUnionPolygonBounds(
  polygons: readonly (readonly number[])[],
): Readonly<{ minimumX: number; minimumY: number; maximumX: number; maximumY: number }> | null {
  let minimumX = Number.POSITIVE_INFINITY, minimumY = Number.POSITIVE_INFINITY;
  let maximumX = Number.NEGATIVE_INFINITY, maximumY = Number.NEGATIVE_INFINITY;
  for (const polygon of polygons) {
    const len = polygon.length;
    if (len < 6 || len % 2 !== 0) return null;
    for (let index = 0; index < len; index += 2) {
      const x = polygon[index]!, y = polygon[index + 1]!;
      if (x < minimumX) minimumX = x;
      if (x > maximumX) maximumX = x;
      if (y < minimumY) minimumY = y;
      if (y > maximumY) maximumY = y;
    }
  }
  return maximumX > minimumX && maximumY > minimumY
    ? { minimumX, minimumY, maximumX, maximumY }
    : null;
}

function quantizeDryMediaUnionCoordinate(value: number): number {
  return Math.round(clamp(value, -MAX_COORDINATE_ABS, MAX_COORDINATE_ABS) * 10_000) / 10_000;
}

/** @internal exported for the colocated overlay contract test only. */
export function createDryMediaUnionAccumulator(
  marks: readonly StudioDynamicBrushCoverageMark[],
): DryMediaUnionAccumulator | null {
  if (marks.length === 0) return null;
  const entries: DryMediaUnionAccumulatorEntry[] = [];
  for (const mark of marks) {
    const ribbon = mark.ribbon;
    if (ribbon?.kind !== "dry-media-union-ribbon-polygon" || ribbon.role !== "stroke-union" || mark.alpha <= 0) return null;
    const bounds = dryMediaUnionPolygonBounds(ribbon.polygons);
    if (!bounds) return null;
    entries.push({ color: mark.color, alpha: mark.alpha, ribbonVersion: ribbon.version, polygons: [...ribbon.polygons], ...bounds });
  }
  return { entries };
}

/** @internal exported for the colocated overlay contract test only. */
export function appendDryMediaUnionAccumulator(
  accumulator: DryMediaUnionAccumulator,
  suffixMarks: readonly StudioDynamicBrushCoverageMark[],
): boolean {
  if (suffixMarks.length !== accumulator.entries.length) return false;
  const pending: Array<Readonly<{ polygons: readonly (readonly number[])[]; minimumX: number; minimumY: number; maximumX: number; maximumY: number }>> = [];
  for (const [index, mark] of suffixMarks.entries()) {
    const entry = accumulator.entries[index], ribbon = mark.ribbon;
    // A union stroke owns one immutable colour and one stroke-local alpha. A suffix that
    // changes either is a planner contract violation, so the caller fails closed instead of
    // recording a snapshot that would settle differently from the already-presented fills.
    if (!entry || ribbon?.kind !== "dry-media-union-ribbon-polygon" || ribbon.role !== "stroke-union"
      || ribbon.version !== entry.ribbonVersion || mark.alpha !== entry.alpha || mark.color !== entry.color) return false;
    const bounds = dryMediaUnionPolygonBounds(ribbon.polygons);
    if (!bounds) return false;
    pending.push({ polygons: ribbon.polygons, ...bounds });
  }
  for (const [index, suffix] of pending.entries()) {
    const entry = accumulator.entries[index]!;
    entry.polygons.push(...suffix.polygons);
    entry.minimumX = Math.min(entry.minimumX, suffix.minimumX);
    entry.minimumY = Math.min(entry.minimumY, suffix.minimumY);
    entry.maximumX = Math.max(entry.maximumX, suffix.maximumX);
    entry.maximumY = Math.max(entry.maximumY, suffix.maximumY);
  }
  return true;
}

/**
 * Materializes the cumulative union as canonical coverage marks.
 *
 * The polygon list is shallow-copied so a retained snapshot stays immutable while later pointer
 * frames keep appending suffix contours to the live accumulator. Incremental appends never call
 * this (they only need the entry count), so the copy runs once per stroke start and replay.
 *
 * @internal exported for the colocated overlay contract test only.
 */
export function snapshotDryMediaUnionAccumulator(
  accumulator: DryMediaUnionAccumulator,
): readonly StudioDynamicBrushCoverageMark[] {
  return accumulator.entries.map((entry) => ({
    x: quantizeDryMediaUnionCoordinate((entry.minimumX + entry.maximumX) / 2),
    y: quantizeDryMediaUnionCoordinate((entry.minimumY + entry.maximumY) / 2),
    radiusX: quantizeDryMediaUnionCoordinate(Math.max(0.25, (entry.maximumX - entry.minimumX) / 2)),
    radiusY: quantizeDryMediaUnionCoordinate(Math.max(0.25, (entry.maximumY - entry.minimumY) / 2)),
    angleRadians: 0,
    alpha: entry.alpha,
    color: entry.color,
    ribbon: { kind: "dry-media-union-ribbon-polygon", version: entry.ribbonVersion, role: "stroke-union", polygons: [...entry.polygons] },
  }));
}
