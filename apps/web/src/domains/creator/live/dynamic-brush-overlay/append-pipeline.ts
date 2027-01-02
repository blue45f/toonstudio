import {
  planNormalizedStudioDynamicBrushDabs,
  studioDynamicBrushDepositPipelineUsesContinuation,
  type StudioDynamicBrushDab,
} from "../../brush/studio-brush-dynamics";
import { studioBrushGrainSamplesImage } from "../../brush/studio-brush-material-dynamics";
import {
  countStudioDynamicBrushMarksPerDab,
  planStudioDynamicBrushRenderBudget,
  STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET,
} from "../../brush/studio-brush-render-budget";
import { studioDynamicBrushDabVariationsFromTransforms } from "../../brush/studio-brush-symmetry";
import { studioDryMediaDynamicBridgeMarkMultiplier } from "../../brush/studio-dry-media-dynamic-bridge";
import { studioDryMediaUnionRibbonCarrierOwnsMaterial } from "../../brush/studio-dry-media-union-ribbon-carrier";
import {
  resolveStudioDynamicBrushCoverageBudgetContract,
  STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET,
  type StudioDynamicBrushCoverageMark,
} from "../../studio-dynamic-brush-coverage-renderer";
import type { DrawEl } from "../../studio-element-model";
import {
  appendStudioCausalDynamicBrushDepositsV2,
  appendStudioCausalDynamicBrushDepositsV3,
} from "../../workspace/causal-dynamic-brush-deposit";
import { studioCompetitorSpecialtyRibbonCarrierOwnsMaterial } from "../../workspace/competitor-specialty-ribbon-carrier";
import { studioProfessionalShelfRibbonCarrierOwnsMaterial } from "../../workspace/professional-shelf-ribbon-carrier";
import { studioSplatterOriginAnchorMarkCount } from "../../workspace/splatter-origin-anchor";
import {
  commitFixedStampBatch,
  planFixedStampBatch,
} from "../studio-live-dynamic-brush-incremental";
import { createPaintTubeCacheFromMarks } from "../studio-live-paint-tube-cache";
import {
  MAX_LEGACY_LIVE_DABS,
  POINT_EPSILON,
  type ActiveDynamicStroke,
  type DynamicSourceSample,
  type SettledDynamicStroke,
  type StudioLiveDynamicBrushAppendResult,
  type StudioLiveDynamicBrushEndResult,
  type StudioLiveDynamicBrushFailureReason,
  type StudioLiveDynamicBrushOperationFailure,
} from "./contracts";
import {
  appendDryMediaUnionAccumulator,
  causalMarkBudget,
  computeExactDynamicPlan,
  createDryMediaUnionAccumulator,
  planMarks,
  planWholePathStamps,
  snapshotDryMediaUnionAccumulator,
} from "./stroke-planning";
import {
  appendSourceSample,
  detachedSource,
  dynamicSourceFromElement,
  dynamicStyleForSourceOrigin,
  growingDynamics,
  liveUsesCausalDepositPipeline,
  plansFromWholePath,
  sameStamp,
  sourceSampleAt,
  wholePathInput,
} from "./stroke-style-and-source";

export interface AppendPipelineHost {
  drawMarksToActive(
    marks: readonly StudioDynamicBrushCoverageMark[],
    presentationOpacity?: number,
    boundsMarks?: readonly StudioDynamicBrushCoverageMark[],
  ): boolean;
  drawPaintTubeDirtySuffix(
    active: ActiveDynamicStroke,
    suffixMark: StudioDynamicBrushCoverageMark,
  ): boolean;
  clearActiveRect(): void;
  updatePreviewTail(
    brushId: string,
    opacity: number,
    marks: readonly StudioDynamicBrushCoverageMark[],
  ): void;
  failActive(reason: StudioLiveDynamicBrushFailureReason): StudioLiveDynamicBrushOperationFailure;
}

export function appendDynamicBrushDabs(
  host: AppendPipelineHost,
  active: ActiveDynamicStroke,
  dabs: readonly StudioDynamicBrushDab[],
): StudioLiveDynamicBrushAppendResult {
  if (dabs.length === 0) {
    return {
      status: "noop",
      consumedSourcePoints: active.consumedSourcePoints,
      appendedDabs: 0,
      appendedMarks: 0,
    };
  }
  const causal = liveUsesCausalDepositPipeline(active.style);
  // 획 전체로 자리를 정하는 브러시는 뗄 때 완성된 획의 예산으로 다시 재므로, 여기서는 한 번에 찍는 양만 묶는다.
  const markBudget = causal ? causalMarkBudget(active.style.dynamics) : STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET;
  const coverageBudget = causal
    ? resolveStudioDynamicBrushCoverageBudgetContract(
        active.style.materialIdentity,
        active.style.dynamics,
      )
    : null;
  const causalBudget = causal
    ? planStudioDynamicBrushRenderBudget({
        settings: coverageBudget!.settings,
        dabCount: active.plannedCausalDabCount,
        symmetryCount: active.style.transforms.length,
        fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(
          active.style.materialIdentity,
          active.plannedCausalDabCount > 0,
        ),
        materialMarkMultiplier: coverageBudget!.materialMarkMultiplier,
        markBudget,
      })
    : null;
  if (causalBudget?.acceptedPrefixReceipt) {
    active.acceptedPrefixReceipt = causalBudget.acceptedPrefixReceipt;
  }
  // Consume causal slots from the global conservative receipt, not from actual visible mark
  // count. Zero-alpha/zero-flow dabs still own an immutable prefix slot; otherwise later visible
  // dabs could appear live and disappear when pointer-up replay applies the global dab ceiling.
  const acceptedDabLimit = causalBudget
    ? Math.max(
        0,
        causalBudget.maxDabsPerVariation - active.acceptedCausalDabCount,
      )
    : dabs.length;
  const acceptedDabPrefix = acceptedDabLimit < dabs.length
    ? dabs.slice(0, acceptedDabLimit)
    : dabs;
  if (acceptedDabPrefix.length === 0) {
    return {
      status: "noop",
      consumedSourcePoints: active.consumedSourcePoints,
      appendedDabs: 0,
      appendedMarks: 0,
      ...(active.acceptedPrefixReceipt
        ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
        : {}),
    };
  }
  const dryMediaIncrementalUnion = causal
    && !studioBrushGrainSamplesImage(active.style.dynamics.grain)
    && studioDryMediaUnionRibbonCarrierOwnsMaterial(
      active.style.materialIdentity,
      active.style.dynamics,
    );
  const dryMediaPredecessor = dryMediaIncrementalUnion
    && active.dryMediaUnionAccumulator
    ? active.lastAcceptedCausalDab
    : undefined;
  if (
    dryMediaIncrementalUnion
    && ((active.dryMediaUnionAccumulator === undefined)
      !== (active.lastAcceptedCausalDab === undefined))
  ) {
    return host.failActive("material-plan");
  }
  const remainingMarks = dryMediaIncrementalUnion
    ? markBudget + (
        dryMediaPredecessor
          ? studioDryMediaDynamicBridgeMarkMultiplier(
              active.style.materialIdentity,
            ) * active.style.transforms.length
          : 0
      )
    : causal ? markBudget - active.markCount : markBudget;
  if (remainingMarks <= 0) {
    return {
      status: "noop",
      consumedSourcePoints: active.consumedSourcePoints,
      appendedDabs: 0,
      appendedMarks: 0,
      ...(active.acceptedPrefixReceipt
        ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
        : {}),
    };
  }
  const planningDabPrefix = dryMediaPredecessor
    ? [dryMediaPredecessor, ...acceptedDabPrefix]
    : acceptedDabPrefix;
  const variations = studioDynamicBrushDabVariationsFromTransforms(
    planningDabPrefix,
    active.style.transforms,
  );
  const plan = planMarks(active.style, variations, {
    stampGrid: active.stampGrid,
    markBudget: remainingMarks,
    ...(dryMediaPredecessor
      ? { dryMediaUnionLeadingSourceDabsToSkip: 1 }
      : {}),
    r8AlphaMapByteBudget: Math.max(
      0,
      STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET
        - active.r8AlphaMapBytes,
    ),
  });
  if (!plan.ok) {
    return host.failActive(
      plan.reason === "mark-budget" ? "mark-budget" : "material-plan",
    );
  }
  if (dryMediaIncrementalUnion) {
    const planAcceptedDabs = plan.acceptedPrefixReceipt
      ? plan.acceptedPrefixReceipt.acceptedDabsPerVariation
      : planningDabPrefix.length;
    // Charge multi-lane expansion at admission time and degrade gracefully. A partial accepted
    // prefix is still a valid long stroke — hard-failing mid-contact turned competitive
    // frame-budget workloads into freezes and all-or-nothing mark-budget collapse.
    const admittedPlanningDabs = Math.min(
      planAcceptedDabs,
      planningDabPrefix.length,
    );
    if (admittedPlanningDabs <= 0) {
      return {
        status: "noop",
        consumedSourcePoints: active.consumedSourcePoints,
        appendedDabs: 0,
        appendedMarks: 0,
        ...(active.acceptedPrefixReceipt
          ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
          : {}),
      };
    }
    const admittedSuffixDabs = dryMediaPredecessor
      ? Math.max(0, admittedPlanningDabs - 1)
      : admittedPlanningDabs;
    if (admittedSuffixDabs <= 0 && dryMediaPredecessor) {
      return {
        status: "noop",
        consumedSourcePoints: active.consumedSourcePoints,
        appendedDabs: 0,
        appendedMarks: 0,
        ...(active.acceptedPrefixReceipt
          ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
          : {}),
      };
    }
    let cumulativeUnionCommandCount: number;
    if (dryMediaPredecessor) {
      if (
        !active.dryMediaUnionAccumulator
        || !appendDryMediaUnionAccumulator(
          active.dryMediaUnionAccumulator,
          plan.marks,
        )
      ) {
        return host.failActive("material-plan");
      }
      // O(1) append: paint and present only the planned suffix fills. The cumulative union is
      // never re-materialized here; seal/replay bookkeeping only needs the entry count.
      if (!host.drawMarksToActive(plan.marks, active.style.opacity, plan.marks)) {
        return host.failActive("surface-render");
      }
      cumulativeUnionCommandCount = active.dryMediaUnionAccumulator.entries.length;
    } else {
      const accumulator = createDryMediaUnionAccumulator(plan.marks);
      if (!accumulator) return host.failActive("material-plan");
      active.dryMediaUnionAccumulator = accumulator;
      const cumulativeMarks = snapshotDryMediaUnionAccumulator(accumulator);
      host.clearActiveRect();
      if (!host.drawMarksToActive(cumulativeMarks, active.style.opacity)) {
        return host.failActive("surface-render");
      }
      cumulativeUnionCommandCount = cumulativeMarks.length;
    }
    active.acceptedCausalDabCount += admittedSuffixDabs;
    active.lastAcceptedCausalDab = acceptedDabPrefix[admittedSuffixDabs - 1]
      ?? acceptedDabPrefix.at(-1);
    // One stroke-local union mark was painted; seal/replay markCount must match that authority.
    active.markCount = cumulativeUnionCommandCount;
    active.r8AlphaMapBytes = 0;
    return {
      status: "appended",
      consumedSourcePoints: active.consumedSourcePoints,
      appendedDabs: admittedSuffixDabs,
      appendedMarks: plan.marks.length,
      ...(active.acceptedPrefixReceipt
        ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
        : {}),
    };
  }
  const overBudget = active.markCount + plan.marks.length > markBudget;
  if (causal && overBudget) return host.failActive("mark-budget");
  if (!host.drawMarksToActive(plan.marks, active.style.opacity)) {
    return host.failActive("surface-render");
  }
  const acceptedDabs = plan.acceptedPrefixReceipt ? plan.acceptedPrefixReceipt.acceptedDabsPerVariation : acceptedDabPrefix.length;
  if (causal) active.acceptedCausalDabCount += acceptedDabs;
  const retained = (active.retainedMarks ??= []);
  if (!overBudget) for (let i = 0; i < plan.marks.length; i += 1) retained.push(plan.marks[i]!);
  active.markCount += plan.marks.length;
  active.r8AlphaMapBytes += plan.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0;
  return {
    status: acceptedDabs > 0 ? "appended" : "noop", consumedSourcePoints: active.consumedSourcePoints,
    appendedDabs: acceptedDabs, appendedMarks: plan.marks.length,
    ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
  };
}

export function appendCausalDynamicStrokeFrom(
  host: AppendPipelineHost,
  element: DrawEl,
  active: ActiveDynamicStroke,
  total: number,
): StudioLiveDynamicBrushAppendResult {
  const causalState = active.causalState;
  if (!causalState) return host.failActive("material-plan");
  const samples: DynamicSourceSample[] = [];
  for (
    let sourceIndex = active.consumedSourcePoints;
    sourceIndex < total;
    sourceIndex += 1
  ) {
    const next = sourceSampleAt(
      element,
      sourceIndex,
      active.style.dynamics.fallbackPressure,
    );
    if (!next) return host.failActive("invalid-sample");
    samples.push(next);
    appendSourceSample(active.source, next);
    active.consumedSourcePoints = sourceIndex + 1;
  }
  const usesContinuation = studioDynamicBrushDepositPipelineUsesContinuation(
    active.style.dynamics.depositPipeline,
  );
  if (
    usesContinuation !== (
      causalState.version === 3
    )
  ) return host.failActive("material-plan");
  const planned = causalState.version === 3
    ? appendStudioCausalDynamicBrushDepositsV3(
        causalState,
        samples,
        active.style.dynamics,
      )
    : appendStudioCausalDynamicBrushDepositsV2(
        causalState,
        samples,
        active.style.dynamics,
      );
  if (!planned.ok) {
    return host.failActive(
      planned.reason === "dab-budget"
        ? "dab-budget"
        : planned.reason === "invalid-input"
          ? "invalid-sample"
          : "material-plan",
    );
  }
  active.causalState = planned.state;
  active.previousSample = planned.state.previousSample;
  active.totalDistance = planned.state.totalDistance;
  active.distanceSinceLastDab = planned.state.distanceSinceLastDab;
  active.nextDabIndex = planned.state.nextDabIndex;
  active.plannedCausalDabCount = planned.state.nextDabIndex;
  active.lastSpacing = planned.state.lastSpacing;
  active.transitionedFromTap = planned.state.transitionedFromTap;

  const requiresWholePrefixRibbonReplay =
    studioProfessionalShelfRibbonCarrierOwnsMaterial(active.style.materialIdentity, active.style.dynamics)
    || studioCompetitorSpecialtyRibbonCarrierOwnsMaterial(active.style.materialIdentity, active.style.dynamics);
  if (requiresWholePrefixRibbonReplay) {
    if (planned.dabs.length === 0 && !planned.replaceInitialTap) {
      return {
        status: "noop", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: 0, appendedMarks: 0,
        ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
      };
    }
    return appendRibbonSuffix(host, active, planned);
  }

  if (
    planned.replaceInitialTap
    // This branch relies on appendDabs' incremental-union rebuild to clear the replaced tap.
    // A stroke with a texture image never enters that rebuild, so it must keep the explicit
    // clear-then-replay replacement path below instead of double-painting the tap.
    && !studioBrushGrainSamplesImage(active.style.dynamics.grain)
    && studioDryMediaUnionRibbonCarrierOwnsMaterial(
      active.style.materialIdentity,
      active.style.dynamics,
    )
  ) {
    active.markCount = 0; active.r8AlphaMapBytes = 0; active.acceptedCausalDabCount = 0;
    active.acceptedPrefixReceipt = undefined; active.lastAcceptedCausalDab = undefined;
    active.dryMediaUnionAccumulator = undefined; active.retainedMarks = undefined;
    return appendDynamicBrushDabs(host, active, planned.dabs);
  }

  let appendedDabs = planned.dabs, replacementDabs = 0, replacementMarks = 0;
  if (planned.replaceInitialTap) {
    host.clearActiveRect();
    active.markCount = 0; active.r8AlphaMapBytes = 0; active.acceptedCausalDabCount = 0;
    active.acceptedPrefixReceipt = undefined; active.lastAcceptedCausalDab = undefined;
    active.dryMediaUnionAccumulator = undefined; active.retainedMarks = undefined;
    const [replacement, ...suffix] = planned.dabs;
    if (!replacement) return host.failActive("material-plan");
    const replacementResult = appendDynamicBrushDabs(host, active, [replacement]);
    if (
      replacementResult.status === "unavailable"
      || replacementResult.status === "rejected"
    ) return replacementResult;
    replacementDabs = replacementResult.appendedDabs;
    replacementMarks = replacementResult.appendedMarks;
    appendedDabs = suffix;
  }
  const rendered = appendDynamicBrushDabs(host, active, appendedDabs);
  if (rendered.status === "unavailable" || rendered.status === "rejected") return rendered;
  const totalAcceptedDabs = replacementDabs + rendered.appendedDabs;
  return {
    status: totalAcceptedDabs > 0 || replacementMarks > 0
      ? "appended"
      : "noop",
    consumedSourcePoints: active.consumedSourcePoints,
    appendedDabs: totalAcceptedDabs,
    appendedMarks: replacementMarks + rendered.appendedMarks,
    ...(active.acceptedPrefixReceipt
      ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt }
      : {}),
  };
}

function appendRibbonSuffix(
  host: AppendPipelineHost,
  active: ActiveDynamicStroke,
  planned: { readonly dabs: readonly StudioDynamicBrushDab[]; readonly replaceInitialTap: boolean },
): StudioLiveDynamicBrushAppendResult {
  active.retainedMarks = undefined;
  if (planned.replaceInitialTap) {
    host.clearActiveRect();
    active.markCount = 0; active.r8AlphaMapBytes = 0; active.acceptedCausalDabCount = 0;
    active.acceptedPrefixReceipt = undefined; active.ribbonCoverageAlpha = undefined; active.paintTubeCache = undefined;
  }
  const coverageBudget = resolveStudioDynamicBrushCoverageBudgetContract(active.style.materialIdentity, active.style.dynamics);
  const markBudget = causalMarkBudget(active.style.dynamics);
  const causalBudget = planStudioDynamicBrushRenderBudget({
    settings: coverageBudget.settings, dabCount: active.plannedCausalDabCount, symmetryCount: active.style.transforms.length,
    fixedMarksPerVariation: studioSplatterOriginAnchorMarkCount(active.style.materialIdentity, active.plannedCausalDabCount > 0),
    materialMarkMultiplier: coverageBudget.materialMarkMultiplier, markBudget,
  });
  if (causalBudget.acceptedPrefixReceipt) active.acceptedPrefixReceipt = causalBudget.acceptedPrefixReceipt;
  const remainingStations = Math.max(0, Math.min(2048, causalBudget.maxDabsPerVariation) - active.acceptedCausalDabCount);
  const suffixDabs = remainingStations < planned.dabs.length ? planned.dabs.slice(0, remainingStations) : planned.dabs;
  if (suffixDabs.length === 0) {
    return {
      status: "noop", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: 0, appendedMarks: 0,
      ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
    };
  }
  const plan = planMarks(active.style, studioDynamicBrushDabVariationsFromTransforms(suffixDabs, active.style.transforms), {
    stampGrid: active.stampGrid, markBudget,
    r8AlphaMapByteBudget: Math.max(0, STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET - active.r8AlphaMapBytes),
  });
  if (!plan.ok || plan.marks.length === 0) return host.failActive("material-plan");
  const suffixMark = plan.marks[0]!;
  if (
    active.style.materialIdentity?.brushCatalogId === "paint-tube"
    && suffixMark.ribbon?.kind === "competitor-specialty-ribbon-polygon"
    && suffixMark.ribbon.contourStyles
  ) {
    if (!host.drawPaintTubeDirtySuffix(active, suffixMark)) return host.failActive("surface-render");
    active.markCount = 1; active.acceptedCausalDabCount += suffixDabs.length;
    active.r8AlphaMapBytes += plan.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0;
    return {
      status: "appended", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: suffixDabs.length, appendedMarks: 1,
      ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
    };
  }
  const hasContourStyles = suffixMark.ribbon?.kind === "competitor-specialty-ribbon-polygon" && Boolean(suffixMark.ribbon.contourStyles);
  const isTranslucentUniform = suffixMark.ribbon?.role === "stroke-union" && !hasContourStyles && suffixMark.alpha < 1;
  const renderMarks = isTranslucentUniform ? plan.marks.map((m) => ({ ...m, alpha: 1 })) : plan.marks;
  if (isTranslucentUniform) active.ribbonCoverageAlpha = suffixMark.alpha;
  const effectiveOpacity = active.style.opacity * (active.ribbonCoverageAlpha ?? 1);
  if (!host.drawMarksToActive(renderMarks, effectiveOpacity, plan.marks)) return host.failActive("surface-render");
  active.markCount += renderMarks.length; active.acceptedCausalDabCount += suffixDabs.length;
  active.r8AlphaMapBytes += plan.r8TextureAlphaMapReceipt?.alphaMapBytes ?? 0;
  return {
    status: "appended", consumedSourcePoints: active.consumedSourcePoints, appendedDabs: suffixDabs.length, appendedMarks: renderMarks.length,
    ...(active.acceptedPrefixReceipt ? { acceptedPrefixReceipt: active.acceptedPrefixReceipt } : {}),
  };
}

/** 획이 자라도 바뀌지 않는 고정 도장만 증분 계획해 찍고, 조건 밖이면 기존 전체 경로 계획을 쓴다. */
export function appendFixedStamps(
  host: AppendPipelineHost,
  active: ActiveDynamicStroke,
): StudioLiveDynamicBrushAppendResult {
  const { style } = active, painted = (active.fixedStamps ??= []);
  const coverage = resolveStudioDynamicBrushCoverageBudgetContract(style.materialIdentity, style.dynamics);
  const marksPerStamp = countStudioDynamicBrushMarksPerDab(coverage.settings, active.stampGrid)
    * coverage.materialMarkMultiplier * style.transforms.length;
  const room = Math.max(1, Math.floor(STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET / marksPerStamp) - 1);
  const growing = (active.growingDynamics ??= growingDynamics(style.dynamics));
  const batch = active.totalDistance > POINT_EPSILON
    ? planFixedStampBatch(active.fixedStampCursor, growing, style.width, style.dynamics.opacity.base, style.seed, MAX_LEGACY_LIVE_DABS, active.source, painted.length, room)
    : null;
  let fresh: StudioDynamicBrushDab[] = [], tailDabs: StudioDynamicBrushDab[] = [];
  if (batch?.kind === "incremental") { active.fixedStampCursor = batch.cursor; fresh = batch.dabs; tailDabs = batch.tailDabs; }
  else if (active.totalDistance > POINT_EPSILON) {
    const planned = planNormalizedStudioDynamicBrushDabs({ ...wholePathInput(style, active.source), maxDabs: MAX_LEGACY_LIVE_DABS }, growing);
    let seen = 0;
    for (let i = 0; i < planned.length && fresh.length < room; i += 1) {
      const dab = planned[i]!;
      if (dab.progress >= 1) continue;
      if (seen >= painted.length) fresh.push(dab);
      seen += 1;
    }
  }
  const appended = appendDynamicBrushDabs(host, active, fresh);
  if (appended.status === "appended") { painted.push(...fresh); if (batch?.kind === "incremental") commitFixedStampBatch(batch.cursor, batch.pending); }
  if (appended.status === "appended" || appended.status === "noop") {
    const budget = STUDIO_DYNAMIC_BRUSH_COMMITTED_MARK_BUDGET - active.markCount;
    const plannedTail = tailDabs.length > 0 && budget > 0
      ? planMarks(active.style, studioDynamicBrushDabVariationsFromTransforms(tailDabs, active.style.transforms), { stampGrid: active.stampGrid, markBudget: budget, r8AlphaMapByteBudget: Math.max(0, STUDIO_DYNAMIC_COVERAGE_R8_ALPHA_MAP_BYTE_BUDGET - active.r8AlphaMapBytes) })
      : null;
    host.updatePreviewTail(active.style.brushId, active.style.opacity, plannedTail?.ok ? plannedTail.marks : []);
  }
  active.nextDabIndex = painted.length;
  return appended;
}

/** 찍어 둔 도장이 완성된 획의 앞부분 그대로면 나머지만 더한다. 거짓이면 획을 통째로 다시 그려야 한다. */
export function completeFixedStamps(
  host: AppendPipelineHost,
  active: ActiveDynamicStroke,
): boolean {
  const painted = active.fixedStamps;
  if (!painted) return true;
  const { dabs, stampGrid } = planWholePathStamps(active.style, active.source);
  // 도장을 띠로 잇는 브러시는 나눠 그리면 이음매가 겹친다.
  if (stampGrid !== active.stampGrid || active.retainedMarks?.some(({ ribbon }) => ribbon)
    || !painted.every((dab, index) => sameStamp(dab, dabs[index]))) return false;
  active.nextDabIndex = dabs.length;
  const { status } = appendDynamicBrushDabs(host, active, dabs.slice(painted.length));
  return status === "appended" || status === "noop";
}

export interface ReplayPipelineHost extends AppendPipelineHost {
  surfaceReady(): boolean;
  clearSettledRect(): void;
  flattenActiveToSettled(opacity: number): boolean;
  recordReleaseDebug(reason: string, detail?: Record<string, unknown>): void;
  setLastFailureReason(reason: StudioLiveDynamicBrushFailureReason | null): void;
}

export function replayDynamicBrushOverlay(
  host: ReplayPipelineHost,
  settled: readonly SettledDynamicStroke[],
  active: ActiveDynamicStroke | null,
): void {
  host.clearActiveRect();
  host.clearSettledRect();
  if (!host.surfaceReady()) {
    host.recordReleaseDebug("replay-surface-not-ready");
    return;
  }
  let replayIndex = 0;
  for (const stroke of settled) {
    let marks = stroke.cachedMarks;
    if (!marks) {
      const exact = computeExactDynamicPlan(stroke.style, stroke.source);
      if (exact) { marks = exact.marks; stroke.cachedMarks = marks; }
    }
    if (!marks || !host.drawMarksToActive(marks) || !host.flattenActiveToSettled(stroke.style.opacity)) {
      host.setLastFailureReason("surface-render");
      host.recordReleaseDebug("replay-settled-failed", { failedAtIndex: replayIndex, exactPlanned: Boolean(marks) });
      host.clearActiveRect();
      host.clearSettledRect();
      return;
    }
    host.clearActiveRect();
    replayIndex += 1;
  }
  if (!active) return;
  if (plansFromWholePath(active.style)) {
    active.fixedStamps = []; active.fixedStampCursor = undefined; active.markCount = 0; active.r8AlphaMapBytes = 0; active.retainedMarks = undefined;
    host.setLastFailureReason(null);
    while (appendFixedStamps(host, active).status === "appended");
    return;
  }
  const exact = computeExactDynamicPlan(active.style, active.source);
  if (!exact || !host.drawMarksToActive(exact.marks, active.style.opacity)) {
    host.failActive("surface-render");
    return;
  }
  active.markCount = exact.marks.length;
  active.r8AlphaMapBytes = exact.r8AlphaMapBytes;
  active.acceptedCausalDabCount = exact.dabCount;
  active.acceptedPrefixReceipt = exact.acceptedPrefixReceipt;
  active.stampGrid = exact.stampGrid;
  const dryMediaAccumulator = createDryMediaUnionAccumulator(exact.marks);
  active.dryMediaUnionAccumulator = dryMediaAccumulator ?? undefined;
  active.lastAcceptedCausalDab = dryMediaAccumulator ? exact.lastDab : undefined;
  active.paintTubeCache = active.style.materialIdentity?.brushCatalogId === "paint-tube"
    ? createPaintTubeCacheFromMarks(exact.marks)
    : undefined;
  host.setLastFailureReason(null);
}

export function rebuildAndSettleDynamicStroke(
  host: ReplayPipelineHost,
  active: ActiveDynamicStroke,
  element: DrawEl,
  sourceMatches: boolean,
  recordSealDebug: (status: string) => void,
  settled: SettledDynamicStroke[],
): StudioLiveDynamicBrushEndResult {
  const exactSource = sourceMatches
    ? active.source
    : dynamicSourceFromElement(element, active.style.dynamics.fallbackPressure);
  if (!exactSource) return host.failActive("invalid-sample");
  const exactStyle = sourceMatches
    ? active.style
    : dynamicStyleForSourceOrigin(active.style, exactSource);
  if (!exactStyle) return host.failActive("invalid-sample");
  const exact = computeExactDynamicPlan(exactStyle, exactSource);
  if (!exact) return host.failActive("material-plan");
  host.clearActiveRect();
  active.markCount = 0;
  active.stampGrid = exact.stampGrid;
  if (!host.drawMarksToActive(exact.marks)) return host.failActive("surface-render");
  active.markCount = exact.marks.length;
  recordSealDebug("seal-exact-rebuild");
  active.r8AlphaMapBytes = exact.r8AlphaMapBytes;
  if (!host.flattenActiveToSettled(active.style.opacity)) {
    return host.failActive("surface-render");
  }
  recordSealDebug("seal-exact-rebuild:flattened");
  settled.push({ style: exactStyle, source: detachedSource(exactSource), cachedMarks: exact.marks });
  return {
    status: "settled",
    dabCount: exact.dabCount,
    markCount: exact.marks.length,
    ...(exact.acceptedPrefixReceipt ? { acceptedPrefixReceipt: exact.acceptedPrefixReceipt } : {}),
  };
}
