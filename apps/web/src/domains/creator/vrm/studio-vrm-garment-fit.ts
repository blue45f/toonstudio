import {
  bodySilhouetteSignature,
  sampleBodySilhouette,
  type BodySilhouette,
} from "./studio-vrm-body-silhouette";
import { studioVrmGarmentDirections } from "./studio-vrm-garment-directions";
import { limbProfilesSignature } from "./studio-vrm-limb-profile";
import {
  inspectStudioVrmGarmentPoseEnvelope,
  studioVrmGarmentPoseAllowanceForRegions,
} from "./studio-vrm-garment-pose-envelope";
import { measuredTorsoClearanceM } from "./studio-vrm-garment-clearance";
import {
  WARDROBE_FIT_MAX,
  WARDROBE_FIT_MIN,
  WARDROBE_SLOTS,
  resolveWardrobeLayerFit,
  sanitizeWardrobeMetrics,
  wardrobeItemById,
  type WardrobeGarmentRegion,
  type WardrobeMetrics,
  type WardrobeSlot,
  type WardrobeState,
} from "./studio-vrm-wardrobe";
import type { PoseBoneMap } from "./studio-vrm-poser-utils";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type StudioVrmGarmentFitStatus = "ready" | "warning" | "unavailable";

export type StudioVrmGarmentFitIssueCode =
  | "metric-fallback"
  | "body-clearance"
  | "pose-clearance"
  | "layer-clearance"
  | "auto-adjusted"
  | "pose-auto-adjusted";

export interface StudioVrmGarmentFitIssue {
  code: StudioVrmGarmentFitIssueCode;
  severity: "info" | "warning";
  slots: readonly WardrobeSlot[];
  regions: readonly WardrobeGarmentRegion[];
  message: string;
  estimatedPenetrationM: number;
  suggestedFit?: number;
}

export interface StudioVrmGarmentSlotFit {
  slot: WardrobeSlot;
  itemId: string;
  authoredFit: number;
  suggestedFit: number;
  effectiveFit: number;
  referenceRadiusM: number;
  estimatedBodyClearanceM: number;
  requiredMotionClearanceM: number;
  poseAllowanceM: number;
  autoAdjustmentM: number;
}

export interface StudioVrmGarmentFitReport {
  status: StudioVrmGarmentFitStatus;
  metricSource: WardrobeMetrics["source"] | "unavailable";
  signature: string;
  poseSignature: string;
  posePeakLoad: number;
  slots: Partial<Record<WardrobeSlot, StudioVrmGarmentSlotFit>>;
  issues: readonly StudioVrmGarmentFitIssue[];
  autoAdjusted: boolean;
  maxEstimatedPenetrationM: number;
}

export interface StudioVrmGarmentEvaluationReceipt {
  kind: "studio-vrm-garment-evaluation-receipt";
  version: 2;
  solver: "pose-aware-layer-fit-v2";
  modelId: string;
  poseSignature: string;
  inputSignature: string;
  generation: number;
  status: StudioVrmGarmentFitStatus;
  maxEstimatedPenetrationM: number;
  issues: readonly StudioVrmGarmentFitIssue[];
}

const EPSILON_M = 0.00025;

function clampFit(value: number): number {
  return Math.min(WARDROBE_FIT_MAX, Math.max(WARDROBE_FIT_MIN, value));
}

function round(value: number, places = 6): number {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
}

function intersectRegions(
  a: readonly WardrobeGarmentRegion[],
  b: readonly WardrobeGarmentRegion[],
): WardrobeGarmentRegion[] {
  const bSet = new Set(b);
  return a.filter((region) => bSet.has(region));
}

/** Chest span in silhouette t (waist → neck) — the height band a top or an outer has to clear. */
const CHEST_BAND_T = { low: 0.5, high: 1 } as const;

/** Hip span in silhouette t. The pelvis is widest a little above the hips joint, so a band. */
const HIP_BAND_T = { low: 0, high: 0.2 } as const;

/**
 * A reference radius divides a shortfall into fit steps, so it may never approach zero. This floor
 * is a division guard and not a claim about the body: a measured torso narrower than a human one
 * (chibi proportions) keeps its own smaller radius as long as it stays above the guard.
 */
const MIN_MEASURED_REFERENCE_M = 0.02;

/** Widest measured half-width inside a height band, floored by the guard above. */
function measuredRadiusM(silhouette: BodySilhouette, band: { low: number; high: number }): number {
  let widest = 0;
  for (const ring of silhouette.rings) {
    if (ring.t < band.low || ring.t > band.high) continue;
    widest = Math.max(widest, ring.halfWidth);
  }
  // A silhouette with no ring inside the band still measured the body somewhere: sampling clamps
  // to the nearest measured ring, which beats reporting a width nobody measured.
  const measured = widest > 0
    ? widest
    : sampleBodySilhouette(silhouette, (band.low + band.high) / 2).halfWidth;
  return Math.max(measured, MIN_MEASURED_REFERENCE_M);
}

function referenceRadiusM(slot: WardrobeSlot, metrics: WardrobeMetrics): number {
  const average = (left: number, right: number) => (left + right) / 2;
  const torso = metrics.torso;
  switch (slot) {
    case "outer":
    case "top":
      // shoulderW is the joint-to-joint span, which is exactly the assumption the cut is being
      // fixed for: it over-reports penetration on a narrow chest and under-reports it on a broad
      // one. Measured, the garment has to clear the widest cross-section above the waist.
      return torso
        ? measuredRadiusM(torso, CHEST_BAND_T)
        : Math.max(metrics.shoulderW * 0.56, metrics.hipW * 0.95, 0.08);
    case "bottom":
      return torso
        ? measuredRadiusM(torso, HIP_BAND_T)
        : Math.max(
          metrics.hipW * 0.95,
          average(metrics.upperLeg.left.len, metrics.upperLeg.right.len) * 0.175,
          0.065,
        );
    case "shoes":
      // The silhouette spans hips → neck, so a measured body says nothing about feet. Shoes keep
      // the skeleton radius on purpose; there is no measurement here that was forgotten.
      return Math.max(
        metrics.ankleH,
        average(metrics.lowerLeg.left.len, metrics.lowerLeg.right.len) * 0.1,
        0.04,
      );
  }
}

function formatMillimetres(valueM: number): string {
  return `${Math.max(1, Math.round(valueM * 1000))}mm`;
}

function hashSignature(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function garmentPose(bones: PoseBoneMap | null | undefined, metrics: WardrobeMetrics | null | undefined) {
  const pose = metrics?.poseRig && bones ? studioVrmGarmentDirections(bones, metrics.poseRig) : bones;
  return inspectStudioVrmGarmentPoseEnvelope(pose);
}

export function buildStudioVrmGarmentFitInputSignature(
  wardrobe: WardrobeState,
  metricsRaw: WardrobeMetrics | null | undefined,
  poseBones?: PoseBoneMap | null,
): string {
  const metrics = metricsRaw ? sanitizeWardrobeMetrics(metricsRaw) : null;
  return garmentFitSignature(wardrobe, metrics, garmentPose(poseBones, metricsRaw).signature);
}

function garmentFitSignature(
  wardrobe: WardrobeState,
  metrics: WardrobeMetrics | null,
  poseSignature: string,
): string {
  const slots = WARDROBE_SLOTS.flatMap((slot) => {
    const equip = wardrobe[slot];
    return equip
      ? [{ slot, itemId: equip.itemId, fit: round(equip.fit), fitMode: equip.fitMode }]
      : [];
  });
  const payload = metrics
    ? {
        source: metrics.source,
        shoulderW: round(metrics.shoulderW),
        hipW: round(metrics.hipW),
        hipsToSpine: round(metrics.hipsToSpine),
        spineToNeck: round(metrics.spineToNeck),
        ankleH: round(metrics.ankleH),
        upperArm: [round(metrics.upperArm.left.len), round(metrics.upperArm.right.len)],
        upperLeg: [round(metrics.upperLeg.left.len), round(metrics.upperLeg.right.len)],
        lowerLeg: [round(metrics.lowerLeg.left.len), round(metrics.lowerLeg.right.len)],
        // The skeleton fields cannot see a re-measured body: two silhouettes on the same rig share
        // every joint distance yet give a top a different reference radius, so a cached report
        // keyed on the skeleton alone would survive a measurement it no longer describes.
        torso: bodySilhouetteSignature(metrics.torso),
        ...(metrics.originalTorso !== undefined ? { waist: bodySilhouetteSignature(metrics.originalTorso) } : {}),
        // 팔다리도 같은 이유다: 뼈 길이가 같아도 둘레 실측이 달라지면 소매·바짓단 여유가 달라지므로,
        // 이전 실측으로 만든 리포트가 체형·모프 재측정 뒤에도 살아남으면 안 된다.
        limbs: limbProfilesSignature(metrics.limbs),
        pose: poseSignature,
        slots,
      }
    : { source: "unavailable", pose: poseSignature, slots };
  // garfit3 adds the authored pose envelope. A receipt computed for a neutral stance must never be
  // reused after an arm raise, crouch or deep torso bend because the rendered shell now reserves
  // region-specific motion room for the actual pose.
  // garfit4 adds the measured limb profiles, so a body/morph re-measurement that changes sleeve or
  // trouser clearance also retires receipts computed against the previous limb volume.
  return `garfit4:${hashSignature(JSON.stringify(payload))}`;
}

/**
 * Resolves a deterministic, non-destructive fit plan. Auto mode changes only the rendered shell;
 * authored fit values remain untouched until the user explicitly applies a suggestion.
 */
export function inspectStudioVrmGarmentFit(
  wardrobe: WardrobeState,
  metricsRaw: WardrobeMetrics | null | undefined,
  options: { readonly bones?: PoseBoneMap | null } = {},
): StudioVrmGarmentFitReport {
  return evaluateGarmentFit(wardrobe, metricsRaw, options.bones);
}

type MeasuredCuts = Map<string, number | null>;

/** 니트의 진동 여유는 어깨 폭과 몸통 외곽 중 어느 쪽에 맞춰 재단했는지에 따라 기울기가 달라진다. */
function fitMeasuredKnit(
  start: number,
  target: number,
  clearanceAt: (fit: number) => number,
): number {
  const toleranceM = 0.000001;
  let low = start;
  let high = WARDROBE_FIT_MAX;
  let previous = low;
  let previousM = clearanceAt(previous);
  if (target - previousM < toleranceM || low >= high) return low;

  // 직전 두 실측의 기울기로 필요한 품을 구한다. 진동의 기준이 바뀌어 범위를 벗어나면 이등분한다.
  let fit = high;
  for (let step = 0; step < 6; step++) {
    const measured = clearanceAt(fit);
    if (Math.abs(measured - target) < toleranceM) return fit;
    if (measured < target) {
      if (fit === high) return high;
      low = fit;
    } else {
      high = fit;
    }
    const estimate = measured === previousM
      ? low : round(fit + (target - measured) * (fit - previous) / (measured - previousM));
    previous = fit;
    previousM = measured;
    fit = estimate > low && estimate < high ? estimate : round((low + high) / 2);
  }
  return high;
}

/** 편집기 한 곳의 직전 보고서와 장착 중인 옷의 재단 치수만 보관한다. */
export function createStudioVrmGarmentFitReader() {
  let previous: {
    measurements: string;
    inputs: string;
    report: StudioVrmGarmentFitReport;
    cuts: MeasuredCuts;
  } | undefined;
  return (wardrobe: WardrobeState, metrics: WardrobeMetrics | null, bones: PoseBoneMap) => {
    // 같은 객체 안의 관절·실측 링도 바뀔 수 있다. 영수증용 반올림 지문 대신 전체 수치를 비교한다.
    const measurements = JSON.stringify(metrics);
    const inputs = JSON.stringify([bones, WARDROBE_SLOTS.map((slot) => {
      const equip = wardrobe[slot];
      return equip && [equip.itemId, equip.fit, equip.fitMode];
    })]);
    const sameBody = previous?.measurements === measurements ? previous : undefined;
    if (sameBody?.inputs === inputs) return sameBody.report;
    // 자세가 바뀌면 동작 여유는 다시 계산한다. 재단은 체형·옷·품과 진동을 공유할 옷이 같을 때만 재사용한다.
    const cuts: MeasuredCuts = new Map();
    const report = evaluateGarmentFit(wardrobe, metrics, bones, cuts, sameBody?.cuts);
    previous = { measurements, inputs, report, cuts };
    return report;
  };
}

function evaluateGarmentFit(
  wardrobe: WardrobeState,
  metricsRaw: WardrobeMetrics | null | undefined,
  bones: PoseBoneMap | null | undefined,
  cuts: MeasuredCuts = new Map(),
  previousCuts?: MeasuredCuts,
): StudioVrmGarmentFitReport {
  const poseEnvelope = garmentPose(bones, metricsRaw);
  const metrics = metricsRaw ? sanitizeWardrobeMetrics(metricsRaw) : null;
  const signature = garmentFitSignature(wardrobe, metrics, poseEnvelope.signature);
  if (!metrics) {
    return {
      status: "unavailable",
      metricSource: "unavailable",
      signature,
      poseSignature: poseEnvelope.signature,
      posePeakLoad: poseEnvelope.peakLoad,
      slots: {},
      issues: [],
      autoAdjusted: false,
      maxEstimatedPenetrationM: 0,
    };
  }

  const lower = metrics.originalTorso === undefined ? metrics : { ...metrics, torso: metrics.originalTorso };
  const candidates = WARDROBE_SLOTS.flatMap((slot) => {
    const equip = wardrobe[slot];
    const item = equip ? wardrobeItemById(equip.itemId) : undefined;
    if (!equip || !item || item.slot !== slot) return [];
    const dimensions = slot === "top" || slot === "outer" ? metrics : lower;
    const radius = referenceRadiusM(slot, dimensions);
    // 단독 니트는 소매가 몸판 여유 일부를 맡지만, 안팎으로 겹치는 옷이 있으면 몸판을 더 넓게 뜬다.
    const adjacent = item.id === "cardigan" ? wardrobe.top?.itemId
      : item.id === "sweater" ? wardrobe.outer?.itemId : undefined;
    const measure = (fit: number) => {
      const key = JSON.stringify([item.id, adjacent, fit]);
      const current = cuts.get(key);
      if (current !== undefined) return current;
      const previous = previousCuts?.get(key);
      const clearance = previous !== undefined
        ? previous : measuredTorsoClearanceM(item.id, dimensions, fit, adjacent);
      cuts.set(key, clearance);
      return clearance;
    };
    const measured = measure(equip.fit);
    const measuredKnit = measured !== null && (item.id === "sweater" || item.id === "cardigan")
      && metrics.torso?.rings.some(ring => ring.outerEllipse);
    // 일반 실측 재단은 여유분에만 품을 곱한다. 골격 폴백은 반경 전체에 품을 곱한다.
    const perFitStepM = measured === null
      ? radius
      : Math.max(EPSILON_M, measured / Math.max(EPSILON_M, equip.fit));
    const clearanceAt = (fit: number) => {
      if (measured === null) return item.fitProfile.baseBodyClearanceM + (fit - 1) * radius;
      if (measuredKnit) return measure(fit) ?? perFitStepM * fit;
      return perFitStepM * fit;
    };
    const fitForClearance = (start: number, target: number) => measuredKnit
      ? fitMeasuredKnit(start, target, clearanceAt)
      : clampFit(start + Math.max(0, target - clearanceAt(start)) / perFitStepM);
    const poseAllowanceM = studioVrmGarmentPoseAllowanceForRegions(
      poseEnvelope,
      item.fitProfile.regions,
    );
    const requiredMotionClearanceM = item.fitProfile.motionAllowanceM + poseAllowanceM;
    return [{
      slot,
      equip,
      item,
      radius,
      clearanceAt,
      fitForClearance,
      poseAllowanceM,
      requiredMotionClearanceM,
      suggestedFit: fitForClearance(equip.fit, requiredMotionClearanceM),
    }];
  });

  // Higher-ranked garments must clear every lower-ranked garment in the same anatomical region.
  const ordered = [...candidates].sort((a, b) => (
    a.item.fitProfile.layerRank - b.item.fitProfile.layerRank
    || WARDROBE_SLOTS.indexOf(a.slot) - WARDROBE_SLOTS.indexOf(b.slot)
  ));
  for (const outer of ordered) {
    for (const inner of ordered) {
      if (inner === outer || inner.item.fitProfile.layerRank >= outer.item.fitProfile.layerRank) continue;
      const sharedRegions = intersectRegions(
        outer.item.fitProfile.regions,
        inner.item.fitProfile.regions,
      );
      if (sharedRegions.length === 0) continue;
      const poseLayerAllowanceM = studioVrmGarmentPoseAllowanceForRegions(
        poseEnvelope,
        sharedRegions,
      ) * 0.35;
      outer.suggestedFit = outer.fitForClearance(
        outer.suggestedFit,
        inner.clearanceAt(inner.suggestedFit) + outer.item.fitProfile.layerClearanceM + poseLayerAllowanceM,
      );
    }
  }

  // 겉옷의 자동 맞춤이 끝난 뒤에만 안옷의 품을 제한한다. 벗으면 원래 품과 권장값이 그대로 남는다.
  const chosenFit = (candidate: (typeof candidates)[number]) =>
    candidate.equip.fitMode === "auto" ? candidate.suggestedFit : candidate.equip.fit;
  const outerLayer = candidates.find(candidate => candidate.slot === "outer");
  const outerFit = outerLayer && chosenFit(outerLayer);
  const slots: StudioVrmGarmentFitReport["slots"] = {};
  for (const candidate of candidates) {
    const effectiveFit = candidate.slot === "top"
      ? resolveWardrobeLayerFit(metrics, chosenFit(candidate), outerFit)
      : chosenFit(candidate);
    const estimatedBodyClearanceM = candidate.clearanceAt(effectiveFit);
    slots[candidate.slot] = {
      slot: candidate.slot,
      itemId: candidate.equip.itemId,
      authoredFit: round(candidate.equip.fit),
      suggestedFit: round(candidate.suggestedFit),
      effectiveFit: round(effectiveFit),
      referenceRadiusM: round(candidate.radius),
      estimatedBodyClearanceM: round(estimatedBodyClearanceM),
      requiredMotionClearanceM: round(candidate.requiredMotionClearanceM),
      poseAllowanceM: round(candidate.poseAllowanceM),
      // 자동 보정이 셸을 실제로 얼마나 밀어냈는지 — 같은 여유분 모델로 잰다.
      autoAdjustmentM: round(Math.max(
        0,
        estimatedBodyClearanceM - candidate.clearanceAt(candidate.equip.fit),
      )),
    };
  }

  const issues: StudioVrmGarmentFitIssue[] = [];
  if (metrics.source !== "raw-rig" && candidates.length > 0) {
    issues.push({
      code: "metric-fallback",
      severity: "warning",
      slots: candidates.map((candidate) => candidate.slot),
      regions: [],
      message: metrics.source === "partial-rig"
        ? "이 VRM은 일부 휴머노이드 본이 없어 읽을 수 있는 체형과 안전 기준값을 함께 사용했어요."
        : "이 VRM은 체형 치수를 읽지 못해 안전 기준값으로 맞췄어요.",
      estimatedPenetrationM: 0,
    });
  }

  for (const candidate of candidates) {
    const resolved = slots[candidate.slot];
    if (!resolved) continue;
    const bodyShortfall = Math.max(
      0,
      candidate.item.fitProfile.motionAllowanceM - resolved.estimatedBodyClearanceM,
    );
    const totalMotionShortfall = Math.max(
      0,
      candidate.requiredMotionClearanceM - resolved.estimatedBodyClearanceM,
    );
    if (bodyShortfall > EPSILON_M) {
      issues.push({
        code: "body-clearance",
        severity: "warning",
        slots: [candidate.slot],
        regions: candidate.item.fitProfile.regions,
        message: resolveJosa`${candidate.item.label}이(가) 몸에 ${formatMillimetres(bodyShortfall)} 정도 가까워 관절을 크게 굽히면 겹칠 수 있어요.`,
        estimatedPenetrationM: round(bodyShortfall),
        suggestedFit: round(candidate.suggestedFit),
      });
    }
    if (candidate.poseAllowanceM > EPSILON_M && totalMotionShortfall > EPSILON_M) {
      issues.push({
        code: "pose-clearance",
        severity: "warning",
        slots: [candidate.slot],
        regions: candidate.item.fitProfile.regions,
        message: resolveJosa`${candidate.item.label}이(가) 현재 포즈에서 ${formatMillimetres(totalMotionShortfall)}의 동작 여유가 부족해요. 자동 맞춤 또는 권장 여유값을 적용해 주세요.`,
        estimatedPenetrationM: round(totalMotionShortfall),
        suggestedFit: round(candidate.suggestedFit),
      });
    }
    if (resolved.autoAdjustmentM > EPSILON_M) {
      const poseAdjusted = candidate.poseAllowanceM > EPSILON_M;
      issues.push({
        code: poseAdjusted ? "pose-auto-adjusted" : "auto-adjusted",
        severity: "info",
        slots: [candidate.slot],
        regions: candidate.item.fitProfile.regions,
        message: poseAdjusted
          ? `${candidate.item.label}에 현재 포즈용 ${formatMillimetres(resolved.autoAdjustmentM)} 동작 여유를 자동 적용했어요.`
          : `${candidate.item.label}에 ${formatMillimetres(resolved.autoAdjustmentM)}의 안전 여유를 자동 적용했어요.`,
        estimatedPenetrationM: 0,
        suggestedFit: resolved.suggestedFit,
      });
    }
  }

  for (const outer of ordered) {
    const outerResolved = slots[outer.slot];
    if (!outerResolved) continue;
    for (const inner of ordered) {
      if (inner === outer || inner.item.fitProfile.layerRank >= outer.item.fitProfile.layerRank) continue;
      const regions = intersectRegions(outer.item.fitProfile.regions, inner.item.fitProfile.regions);
      if (regions.length === 0) continue;
      const innerResolved = slots[inner.slot];
      if (!innerResolved) continue;
      // 해결기(위)와 같은 여유분 모델을 쓴다. 여기만 옛 선형식을 남겨 두면 자동 맞춤이 해결했다고
      // 판단한 겹침을 경고가 계속 띄우거나 그 반대가 된다.
      const poseLayerAllowanceM = studioVrmGarmentPoseAllowanceForRegions(
        poseEnvelope,
        regions,
      ) * 0.35;
      const shortfall = Math.max(
        0,
        outer.item.fitProfile.layerClearanceM + poseLayerAllowanceM
          - (outer.clearanceAt(outerResolved.effectiveFit) - inner.clearanceAt(innerResolved.effectiveFit)),
      );
      if (shortfall <= EPSILON_M) continue;
      issues.push({
        code: "layer-clearance",
        severity: "warning",
        slots: [inner.slot, outer.slot],
        regions,
        message: resolveJosa`${inner.item.label}과(와) ${outer.item.label} 사이 여유가 ${formatMillimetres(shortfall)} 부족해요.${poseLayerAllowanceM > EPSILON_M ? " 현재 포즈의 굽힘 여유를 포함한 값이에요." : ""} 겉 의상을 자동 맞춤으로 바꿔 주세요.`,
        estimatedPenetrationM: round(shortfall),
        suggestedFit: round(outer.suggestedFit),
      });
    }
  }

  const maxEstimatedPenetrationM = issues.reduce(
    (max, issue) => Math.max(max, issue.estimatedPenetrationM),
    0,
  );
  return {
    status: issues.some((issue) => issue.severity === "warning") ? "warning" : "ready",
    metricSource: metrics.source,
    signature,
    poseSignature: poseEnvelope.signature,
    posePeakLoad: poseEnvelope.peakLoad,
    slots,
    issues,
    autoAdjusted: Object.values(slots).some((slot) => (slot?.autoAdjustmentM ?? 0) > EPSILON_M),
    maxEstimatedPenetrationM: round(maxEstimatedPenetrationM),
  };
}

export function createStudioVrmGarmentEvaluationReceipt(input: {
  modelId: string;
  poseSignature: string;
  generation: number;
  report: StudioVrmGarmentFitReport;
}): StudioVrmGarmentEvaluationReceipt {
  return {
    kind: "studio-vrm-garment-evaluation-receipt",
    version: 2,
    solver: "pose-aware-layer-fit-v2",
    modelId: input.modelId,
    poseSignature: input.poseSignature,
    inputSignature: input.report.signature,
    generation: Math.max(0, Math.trunc(input.generation)),
    status: input.report.status,
    maxEstimatedPenetrationM: input.report.maxEstimatedPenetrationM,
    issues: input.report.issues.map((issue) => ({
      ...issue,
      slots: [...issue.slots],
      regions: [...issue.regions],
    })),
  };
}
