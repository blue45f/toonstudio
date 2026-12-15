/**
 * 스마트 컷-세이프 슬라이서 (#095).
 *
 * 세로 웹툰을 `1,280px` 단위로 자동 분할할 때:
 * 1. 말풍선 보호 영역(`balloons`)과 안전 여백(16px)을 가로지르지 않는다.
 * 2. 인물 눈높이 보호 밴드(`eyeLevelBands`)와 안전 여백(20px)을 가로지르지 않는다.
 * 3. 허용 탐색 창 안에서 **여백(거터) 에너지 최소선**을 결정론적으로 탐색해 자른다.
 *
 * - DOM·브라우저 스토리지·난수 의존 없음(100% 결정론).
 */

import type { EpisodeCutInput } from "./platform-publishing-specs";
import {
  tryWasmWebtoonDedupTilesFnv64,
  tryWasmWebtoonPlanSmartSlices,
} from "../../wasm64/runtime-bridge/studio-wasm64-hotpath-accelerators";

export const SMART_SLICE_DEFAULT_TARGET_HEIGHT_PX = 1280;
export const SMART_SLICE_MIN_HEIGHT_RATIO = 0.45;
export const SMART_SLICE_BALLOON_GUARD_MARGIN_PX = 16;
export const SMART_SLICE_EYE_LEVEL_GUARD_MARGIN_PX = 20;

const BALLOON_PENALTY_HARD = 10_000;
const BALLOON_PENALTY_MARGIN = 450;
const EYE_LEVEL_PENALTY_LEAD = 8_000;
const EYE_LEVEL_PENALTY_SUPPORTING = 6_500;
const EYE_LEVEL_PENALTY_MARGIN = 350;
const GUTTER_CENTER_BONUS = 0.55;
const LOW_ENERGY_VALLEY_THRESHOLD = 0.08;
const DEFAULT_ARTWORK_ROW_ENERGY = 0.38;
const DEFAULT_GUTTER_ROW_ENERGY = 0.02;

export interface SmartSliceBalloonZone {
  readonly id: string;
  readonly topY: number;
  readonly bottomY: number;
  readonly cutId?: string;
}

export interface SmartSliceEyeLevelBand {
  readonly id: string;
  readonly topY: number;
  readonly bottomY: number;
  readonly characterName?: string;
  readonly cutId?: string;
  readonly priority?: "lead" | "supporting";
}

export interface SmartSliceGutterBand {
  readonly topY: number;
  readonly bottomY: number;
  readonly baseEnergy?: number;
}

export type SmartSeamReason =
  | "end-of-strip"
  | "ideal-clean"
  | "gutter-min-energy"
  | "avoided-balloon"
  | "avoided-eye-level"
  | "avoided-balloon-and-eye"
  | "forced-compromise";

export interface SmartCutSafeSeamInput {
  readonly totalHeightPx: number;
  readonly sliceStartY: number;
  readonly targetSliceHeightPx?: number;
  readonly maxSliceHeightPx?: number;
  readonly minSliceHeightPx?: number;
  readonly balloons: readonly SmartSliceBalloonZone[];
  readonly eyeLevelBands: readonly SmartSliceEyeLevelBand[];
  readonly gutterBands?: readonly SmartSliceGutterBand[];
  readonly rowEnergyProfile?: readonly number[];
}

export interface SmartCutSafeSeamResult {
  readonly endY: number;
  readonly idealEndY: number;
  readonly seamEnergy: number;
  readonly avoidedBalloon: boolean;
  readonly avoidedEyeLevel: boolean;
  readonly snappedToGutter: boolean;
  readonly forcedCompromise: boolean;
  readonly reason: SmartSeamReason;
}

export interface SmartCutSafeSliceSegment {
  readonly sliceIndex: number;
  readonly startY: number;
  readonly endY: number;
  readonly heightPx: number;
  readonly sourceCutIds: readonly string[];
  readonly seamEnergy: number;
  readonly avoidedBalloon: boolean;
  readonly avoidedEyeLevel: boolean;
  readonly snappedToGutter: boolean;
  readonly forcedCompromise: boolean;
  readonly reason: SmartSeamReason;
}

export interface SmartCutSafeSlicerPlan {
  readonly targetSliceHeightPx: number;
  readonly maxSliceHeightPx: number;
  readonly totalStripHeightPx: number;
  readonly totalSlices: number;
  readonly balloonAvoidanceCount: number;
  readonly eyeLevelAvoidanceCount: number;
  readonly gutterSnappedCount: number;
  readonly compromisedSeamCount: number;
  readonly averageSeamEnergy: number;
  readonly maxSeamEnergy: number;
  readonly slices: readonly SmartCutSafeSliceSegment[];
  readonly fingerprint: string;
}

export interface ScanlineEnergyBreakdown {
  readonly y: number;
  readonly baseEnergy: number;
  readonly protectedPenalty: number;
  readonly gutterBonus: number;
  readonly distancePenalty: number;
  readonly totalScore: number;
  readonly hitsBalloon: boolean;
  readonly hitsEyeLevel: boolean;
  readonly inGutter: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function computeSlicerFingerprint(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < seed.length; i += 1) {
    const code = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b) >>> 0;
  }
  return `scs-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function sampleRowEnergy(
  y: number,
  totalHeightPx: number,
  rowEnergyProfile?: readonly number[],
  gutterBands?: readonly SmartSliceGutterBand[],
): { readonly baseEnergy: number; readonly inGutter: boolean; readonly gutterCenterFactor: number } {
  if (gutterBands && gutterBands.length > 0) {
    for (const band of gutterBands) {
      if (y >= band.topY && y <= band.bottomY) {
        const span = Math.max(1, band.bottomY - band.topY);
        const center = (band.topY + band.bottomY) / 2;
        const centerFactor = 1 - Math.abs(y - center) / (span / 2 + 1);
        return {
          baseEnergy: clamp(band.baseEnergy ?? DEFAULT_GUTTER_ROW_ENERGY, 0, 1),
          inGutter: span >= 8,
          gutterCenterFactor: clamp(centerFactor, 0, 1),
        };
      }
    }
  }

  if (rowEnergyProfile && rowEnergyProfile.length > 0) {
    const ratio = totalHeightPx > 1 ? clamp(y / (totalHeightPx - 1), 0, 1) : 0;
    const idx = Math.min(rowEnergyProfile.length - 1, Math.round(ratio * (rowEnergyProfile.length - 1)));
    const raw = rowEnergyProfile[idx] ?? DEFAULT_ARTWORK_ROW_ENERGY;
    const baseEnergy = clamp(Number.isFinite(raw) ? raw : DEFAULT_ARTWORK_ROW_ENERGY, 0, 1);
    const inGutter = baseEnergy <= LOW_ENERGY_VALLEY_THRESHOLD;
    return {
      baseEnergy,
      inGutter,
      gutterCenterFactor: inGutter ? clamp(1 - baseEnergy / LOW_ENERGY_VALLEY_THRESHOLD, 0, 1) : 0,
    };
  }

  return {
    baseEnergy: DEFAULT_ARTWORK_ROW_ENERGY,
    inGutter: false,
    gutterCenterFactor: 0,
  };
}

/**
 * 특정 수직 좌표 `y`에서 분할선을 놓았을 때의 결정론 에너지를 산출한다.
 */
export function evaluateScanlineSeamEnergy(
  y: number,
  context: {
    readonly totalHeightPx: number;
    readonly idealEndY: number;
    readonly searchSpanPx: number;
    readonly balloons: readonly SmartSliceBalloonZone[];
    readonly eyeLevelBands: readonly SmartSliceEyeLevelBand[];
    readonly gutterBands?: readonly SmartSliceGutterBand[];
    readonly rowEnergyProfile?: readonly number[];
  },
): ScanlineEnergyBreakdown {
  const { baseEnergy, inGutter, gutterCenterFactor } = sampleRowEnergy(
    y,
    context.totalHeightPx,
    context.rowEnergyProfile,
    context.gutterBands,
  );

  let protectedPenalty = 0;
  let hitsBalloon = false;
  let hitsEyeLevel = false;

  for (const balloon of context.balloons) {
    const top = Math.min(balloon.topY, balloon.bottomY);
    const bottom = Math.max(balloon.topY, balloon.bottomY);
    if (y > top && y < bottom) {
      hitsBalloon = true;
      protectedPenalty += BALLOON_PENALTY_HARD;
    } else {
      const dist = y <= top ? top - y : y - bottom;
      if (dist < SMART_SLICE_BALLOON_GUARD_MARGIN_PX) {
        protectedPenalty += BALLOON_PENALTY_MARGIN * (1 - dist / SMART_SLICE_BALLOON_GUARD_MARGIN_PX);
      }
    }
  }

  for (const eye of context.eyeLevelBands) {
    const top = Math.min(eye.topY, eye.bottomY);
    const bottom = Math.max(eye.topY, eye.bottomY);
    const hardPenalty = eye.priority === "supporting" ? EYE_LEVEL_PENALTY_SUPPORTING : EYE_LEVEL_PENALTY_LEAD;
    if (y > top && y < bottom) {
      hitsEyeLevel = true;
      protectedPenalty += hardPenalty;
    } else {
      const dist = y <= top ? top - y : y - bottom;
      if (dist < SMART_SLICE_EYE_LEVEL_GUARD_MARGIN_PX) {
        protectedPenalty += EYE_LEVEL_PENALTY_MARGIN * (1 - dist / SMART_SLICE_EYE_LEVEL_GUARD_MARGIN_PX);
      }
    }
  }

  const gutterBonus = inGutter && !hitsBalloon && !hitsEyeLevel
    ? GUTTER_CENTER_BONUS * (0.6 + 0.4 * gutterCenterFactor)
    : 0;

  const normalizedDist = Math.abs(y - context.idealEndY) / Math.max(1, context.searchSpanPx);
  const distancePenalty = 0.18 * normalizedDist * normalizedDist;

  const totalScore = round3(baseEnergy + protectedPenalty - gutterBonus + distancePenalty);
  return {
    y,
    baseEnergy: round3(baseEnergy),
    protectedPenalty: round3(protectedPenalty),
    gutterBonus: round3(gutterBonus),
    distancePenalty: round3(distancePenalty),
    totalScore,
    hitsBalloon,
    hitsEyeLevel,
    inGutter,
  };
}

/**
 * 단일 분할 구간의 다음 컷-세이프 경계선 `endY`를 여백 에너지 최소선 탐색으로 결정한다.
 */
export function findSmartCutSafeSeam(input: SmartCutSafeSeamInput): SmartCutSafeSeamResult {
  const totalHeightPx = Math.max(1, Math.round(input.totalHeightPx));
  const sliceStartY = clamp(Math.round(input.sliceStartY), 0, totalHeightPx);
  const maxSliceHeightPx = Math.max(
    1,
    Math.round(input.maxSliceHeightPx ?? input.targetSliceHeightPx ?? SMART_SLICE_DEFAULT_TARGET_HEIGHT_PX),
  );
  const targetSliceHeightPx = Math.min(
    maxSliceHeightPx,
    Math.max(1, Math.round(input.targetSliceHeightPx ?? maxSliceHeightPx)),
  );
  const idealEndY = Math.min(totalHeightPx, sliceStartY + targetSliceHeightPx);

  if (sliceStartY + maxSliceHeightPx >= totalHeightPx) {
    return Object.freeze({
      endY: totalHeightPx,
      idealEndY: totalHeightPx,
      seamEnergy: 0,
      avoidedBalloon: false,
      avoidedEyeLevel: false,
      snappedToGutter: false,
      forcedCompromise: false,
      reason: "end-of-strip",
    });
  }

  const defaultMinHeight = Math.min(
    maxSliceHeightPx,
    Math.max(240, Math.round(maxSliceHeightPx * SMART_SLICE_MIN_HEIGHT_RATIO)),
  );
  const minSliceHeightPx = clamp(
    Math.round(input.minSliceHeightPx ?? defaultMinHeight),
    1,
    maxSliceHeightPx,
  );
  const windowMinY = Math.min(totalHeightPx, sliceStartY + minSliceHeightPx);
  const windowMaxY = Math.min(totalHeightPx, sliceStartY + maxSliceHeightPx);
  const searchSpanPx = Math.max(1, windowMaxY - windowMinY);

  const evalCtx = {
    totalHeightPx,
    idealEndY,
    searchSpanPx,
    balloons: input.balloons,
    eyeLevelBands: input.eyeLevelBands,
    gutterBands: input.gutterBands,
    rowEnergyProfile: input.rowEnergyProfile,
  };

  const idealEval = evaluateScanlineSeamEnergy(idealEndY, evalCtx);
  let best = idealEval;

  for (let y = windowMinY; y <= windowMaxY; y += 1) {
    const candidate = evaluateScanlineSeamEnergy(y, evalCtx);
    const betterScore = candidate.totalScore < best.totalScore - 1e-6;
    const tieCloser =
      Math.abs(candidate.totalScore - best.totalScore) <= 1e-6 &&
      Math.abs(candidate.y - idealEndY) < Math.abs(best.y - idealEndY);
    if (betterScore || tieCloser) {
      best = candidate;
    }
  }

  const idealBlockedByBalloon = idealEval.hitsBalloon || idealEval.protectedPenalty >= BALLOON_PENALTY_MARGIN * 0.5 && input.balloons.some((b) => {
    const top = Math.min(b.topY, b.bottomY);
    const bottom = Math.max(b.topY, b.bottomY);
    return idealEndY > top - SMART_SLICE_BALLOON_GUARD_MARGIN_PX && idealEndY < bottom + SMART_SLICE_BALLOON_GUARD_MARGIN_PX;
  });
  const idealBlockedByEye = idealEval.hitsEyeLevel || input.eyeLevelBands.some((e) => {
    const top = Math.min(e.topY, e.bottomY);
    const bottom = Math.max(e.topY, e.bottomY);
    return idealEndY > top - SMART_SLICE_EYE_LEVEL_GUARD_MARGIN_PX && idealEndY < bottom + SMART_SLICE_EYE_LEVEL_GUARD_MARGIN_PX;
  });

  const avoidedBalloon = idealBlockedByBalloon && !best.hitsBalloon;
  const avoidedEyeLevel = idealBlockedByEye && !best.hitsEyeLevel;
  const forcedCompromise = best.hitsBalloon || best.hitsEyeLevel;
  const snappedToGutter = best.inGutter && !forcedCompromise;

  let reason: SmartSeamReason;
  if (forcedCompromise) {
    reason = "forced-compromise";
  } else if (avoidedBalloon && avoidedEyeLevel) {
    reason = "avoided-balloon-and-eye";
  } else if (avoidedBalloon) {
    reason = "avoided-balloon";
  } else if (avoidedEyeLevel) {
    reason = "avoided-eye-level";
  } else if (snappedToGutter) {
    reason = "gutter-min-energy";
  } else {
    reason = "ideal-clean";
  }

  return Object.freeze({
    endY: best.y,
    idealEndY,
    seamEnergy: round3(Math.max(0, best.baseEnergy + best.protectedPenalty)),
    avoidedBalloon,
    avoidedEyeLevel,
    snappedToGutter,
    forcedCompromise,
    reason,
  });
}

/**
 * 전체 에피소드 컷 시퀀스를 세로 스트립으로 결합해 `1,280px` 단위 스마트 컷-세이프 슬라이스 계획을 산출한다.
 */
export function planSmartCutSafeSlices(
  cuts: readonly EpisodeCutInput[],
  options: {
    readonly targetSliceHeightPx?: number;
    readonly maxSliceHeightPx?: number;
    readonly minSliceHeightPx?: number;
    readonly targetWidthPx?: number;
    readonly includeInterCutGutters?: boolean;
  } = {},
): SmartCutSafeSlicerPlan {
  const targetSliceHeightPx = Math.max(
    1,
    Math.round(options.targetSliceHeightPx ?? SMART_SLICE_DEFAULT_TARGET_HEIGHT_PX),
  );
  const maxSliceHeightPx = Math.max(
    targetSliceHeightPx,
    Math.round(options.maxSliceHeightPx ?? targetSliceHeightPx),
  );
  const includeGutters = options.includeInterCutGutters ?? true;
  const sortedCuts = [...cuts].sort((a, b) => a.order - b.order);

  if (sortedCuts.length === 0) {
    return Object.freeze({
      targetSliceHeightPx,
      maxSliceHeightPx,
      totalStripHeightPx: 0,
      totalSlices: 0,
      balloonAvoidanceCount: 0,
      eyeLevelAvoidanceCount: 0,
      gutterSnappedCount: 0,
      compromisedSeamCount: 0,
      averageSeamEnergy: 0,
      maxSeamEnergy: 0,
      slices: Object.freeze([]),
      fingerprint: computeSlicerFingerprint("empty"),
    });
  }

  interface CutRange {
    readonly cutId: string;
    readonly topY: number;
    readonly bottomY: number;
  }

  const cutRanges: CutRange[] = [];
  const balloons: SmartSliceBalloonZone[] = [];
  const eyeLevelBands: SmartSliceEyeLevelBand[] = [];
  const gutterBands: SmartSliceGutterBand[] = [];
  const combinedProfile: number[] = [];
  let hasAnyProfile = false;
  let offsetY = 0;

  for (let idx = 0; idx < sortedCuts.length; idx += 1) {
    const cut = sortedCuts[idx]!;
    const scaleRatio =
      options.targetWidthPx && cut.widthPx > 0 ? options.targetWidthPx / cut.widthPx : 1;
    const scaledHeight = Math.max(1, Math.round(cut.heightPx * scaleRatio));
    const cutTop = offsetY;
    const cutBottom = offsetY + scaledHeight;
    cutRanges.push({ cutId: cut.cutId, topY: cutTop, bottomY: cutBottom });

    for (const balloon of cut.balloons) {
      balloons.push({
        id: `${cut.cutId}:${balloon.id}`,
        cutId: cut.cutId,
        topY: cutTop + Math.round(balloon.y * scaleRatio),
        bottomY: cutTop + Math.round((balloon.y + balloon.height) * scaleRatio),
      });
    }

    for (const eye of cut.eyeLevelBands ?? []) {
      eyeLevelBands.push({
        id: `${cut.cutId}:${eye.id}`,
        cutId: cut.cutId,
        characterName: eye.characterName,
        priority: eye.priority,
        topY: cutTop + Math.round(eye.topY * scaleRatio),
        bottomY: cutTop + Math.round(eye.bottomY * scaleRatio),
      });
    }

    if (cut.rowEnergyProfile && cut.rowEnergyProfile.length > 0) {
      hasAnyProfile = true;
      for (let r = 0; r < scaledHeight; r += 1) {
        const pIdx = Math.min(
          cut.rowEnergyProfile.length - 1,
          Math.floor((r / scaledHeight) * cut.rowEnergyProfile.length),
        );
        combinedProfile.push(clamp(cut.rowEnergyProfile[pIdx] ?? DEFAULT_ARTWORK_ROW_ENERGY, 0, 1));
      }
    } else {
      for (let r = 0; r < scaledHeight; r += 1) {
        combinedProfile.push(DEFAULT_ARTWORK_ROW_ENERGY);
      }
    }

    offsetY = cutBottom;
    const gapPx = includeGutters && idx < sortedCuts.length - 1
      ? Math.max(0, Math.round((cut.blankGapBelowPx ?? 0) * scaleRatio))
      : 0;
    if (gapPx > 0) {
      gutterBands.push({
        topY: offsetY,
        bottomY: offsetY + gapPx,
        baseEnergy: DEFAULT_GUTTER_ROW_ENERGY,
      });
      for (let r = 0; r < gapPx; r += 1) {
        combinedProfile.push(DEFAULT_GUTTER_ROW_ENERGY);
      }
      offsetY += gapPx;
    }
  }

  const totalStripHeightPx = offsetY;
  const slices: SmartCutSafeSliceSegment[] = [];
  let cursorY = 0;
  let sliceIndex = 1;

  while (cursorY < totalStripHeightPx) {
    const seam = findSmartCutSafeSeam({
      totalHeightPx: totalStripHeightPx,
      sliceStartY: cursorY,
      targetSliceHeightPx,
      maxSliceHeightPx,
      minSliceHeightPx: options.minSliceHeightPx,
      balloons,
      eyeLevelBands,
      gutterBands,
      rowEnergyProfile: hasAnyProfile ? combinedProfile : undefined,
    });
    const safeEndY = Math.max(cursorY + 1, Math.min(totalStripHeightPx, seam.endY));
    const sourceCutIds = cutRanges
      .filter((range) => range.bottomY > cursorY && range.topY < safeEndY)
      .map((range) => range.cutId);

    slices.push(
      Object.freeze({
        sliceIndex,
        startY: cursorY,
        endY: safeEndY,
        heightPx: safeEndY - cursorY,
        sourceCutIds: Object.freeze(sourceCutIds.length > 0 ? sourceCutIds : [sortedCuts[0]!.cutId]),
        seamEnergy: seam.seamEnergy,
        avoidedBalloon: seam.avoidedBalloon,
        avoidedEyeLevel: seam.avoidedEyeLevel,
        snappedToGutter: seam.snappedToGutter,
        forcedCompromise: seam.forcedCompromise,
        reason: seam.reason,
      }),
    );

    cursorY = safeEndY;
    sliceIndex += 1;
  }

  const internalSeams = slices.slice(0, Math.max(0, slices.length - 1));
  const avgEnergy =
    internalSeams.length > 0
      ? round3(internalSeams.reduce((sum, s) => sum + s.seamEnergy, 0) / internalSeams.length)
      : 0;
  const maxEnergy = internalSeams.reduce((max, s) => Math.max(max, s.seamEnergy), 0);
  const fpSeed = `${targetSliceHeightPx}|${totalStripHeightPx}|${slices.map((s) => `${s.startY}-${s.endY}`).join(",")}`;

  return Object.freeze({
    targetSliceHeightPx,
    maxSliceHeightPx,
    totalStripHeightPx,
    totalSlices: slices.length,
    balloonAvoidanceCount: slices.filter((s) => s.avoidedBalloon).length,
    eyeLevelAvoidanceCount: slices.filter((s) => s.avoidedEyeLevel).length,
    gutterSnappedCount: slices.filter((s) => s.snappedToGutter).length,
    compromisedSeamCount: slices.filter((s) => s.forcedCompromise).length,
    averageSeamEnergy: avgEnergy,
    maxSeamEnergy: round3(maxEnergy),
    slices: Object.freeze(slices),
    fingerprint: computeSlicerFingerprint(fpSeed),
  });
}

export interface PixelStripSmartSliceSpan {
  readonly startY: number;
  readonly endY: number;
  readonly heightPx: number;
  readonly cutCost: number;
  readonly isCleanGutter: boolean;
}

export interface WebtoonTileDedupSummary {
  readonly tilesX: number;
  readonly tilesY: number;
  readonly totalTiles: number;
  readonly uniqueTiles: number;
  readonly duplicateTiles: number;
  readonly emptyTransparentTiles: number;
  readonly solidColorTiles: number;
  readonly contentTiles: number;
  readonly usedWasm: boolean;
}

/**
 * 실제 RGBA 세로 웹툰 스트립 픽셀에서 스마트 슬라이스 구간을 산출한다(Rust WASM64/32 우선, 미예열 시 JS 폴백).
 */
export function planSmartPixelStripSlices(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: {
    readonly targetHeightPx?: number;
    readonly minHeightPx?: number;
    readonly maxHeightPx?: number;
    readonly searchWindowPx?: number;
    readonly inkL1Threshold?: number;
    readonly continuityWeight?: number;
  } = {},
): readonly PixelStripSmartSliceSpan[] {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return [];
  const targetH = Math.max(1, Math.round(options.targetHeightPx ?? SMART_SLICE_DEFAULT_TARGET_HEIGHT_PX));
  const maxH = Math.max(targetH, Math.round(options.maxHeightPx ?? targetH));
  const minH = Math.max(1, Math.min(maxH, Math.round(options.minHeightPx ?? Math.round(targetH * SMART_SLICE_MIN_HEIGHT_RATIO))));
  const searchWin = Math.max(0, Math.round(options.searchWindowPx ?? Math.round(targetH * 0.25)));
  const inkL1 = Math.max(0, Math.round(options.inkL1Threshold ?? 28));
  const contW = options.continuityWeight ?? 0.35;
  const params6 = new Float32Array([targetH, minH, maxH, searchWin, inkL1, contW]);
  const wasmSpans = tryWasmWebtoonPlanSmartSlices(rgba, width, height, params6);
  if (wasmSpans && wasmSpans.length >= 5) {
    const out: PixelStripSmartSliceSpan[] = [];
    for (let i = 0; i + 4 < wasmSpans.length; i += 5) {
      out.push(Object.freeze({
        startY: Math.round(wasmSpans[i]!),
        endY: Math.round(wasmSpans[i + 1]!),
        heightPx: Math.round(wasmSpans[i + 2]!),
        cutCost: round3(wasmSpans[i + 3]!),
        isCleanGutter: (wasmSpans[i + 4] ?? 0) >= 0.5,
      }));
    }
    return Object.freeze(out);
  }
  const rowEnergy = new Array<number>(height);
  for (let y = 0; y < height; y += 1) {
    let diffSum = 0;
    const rowOff = y * width * 4;
    for (let x = 1; x < width; x += 1) {
      const o = rowOff + x * 4, p = o - 4;
      diffSum += Math.abs(rgba[o]! - rgba[p]!) + Math.abs(rgba[o + 1]! - rgba[p + 1]!) + Math.abs(rgba[o + 2]! - rgba[p + 2]!);
    }
    rowEnergy[y] = clamp(diffSum / Math.max(1, (width - 1) * 765), 0, 1);
  }
  const spans: PixelStripSmartSliceSpan[] = [];
  let cursor = 0;
  while (cursor < height) {
    const seam = findSmartCutSafeSeam({
      totalHeightPx: height, sliceStartY: cursor, targetSliceHeightPx: targetH, maxSliceHeightPx: maxH, minSliceHeightPx: minH,
      balloons: [], eyeLevelBands: [], rowEnergyProfile: rowEnergy,
    });
    const endY = Math.max(cursor + 1, Math.min(height, seam.endY));
    spans.push(Object.freeze({ startY: cursor, endY, heightPx: endY - cursor, cutCost: seam.seamEnergy, isCleanGutter: seam.snappedToGutter }));
    cursor = endY;
  }
  return Object.freeze(spans);
}

/**
 * 64비트 FNV-1a 타일 중복 제거 및 빈/단색 타일 분류 (Rust WASM64/32 우선, 미예열 시 JS 폴백).
 */
export function dedupWebtoonStripTilesFnv64(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  tileSize = 256,
): WebtoonTileDedupSummary {
  const safeTile = Math.max(8, Math.round(tileSize));
  const wasm = tryWasmWebtoonDedupTilesFnv64(rgba, width, height, safeTile);
  if (wasm && wasm.summary.length >= 8) {
    const s = wasm.summary;
    return Object.freeze({
      tilesX: s[0]!, tilesY: s[1]!, totalTiles: s[2]!, uniqueTiles: s[3]!,
      duplicateTiles: s[4]!, emptyTransparentTiles: s[5]!, solidColorTiles: s[6]!, contentTiles: s[7]!,
      usedWasm: true,
    });
  }
  const tilesX = Math.max(1, Math.ceil(width / safeTile));
  const tilesY = Math.max(1, Math.ceil(height / safeTile));
  const seen = new Set<string>();
  let emptyTransparentTiles = 0, solidColorTiles = 0, contentTiles = 0, duplicateTiles = 0;
  for (let ty = 0; ty < tilesY; ty += 1) {
    for (let tx = 0; tx < tilesX; tx += 1) {
      const x0 = tx * safeTile, y0 = ty * safeTile;
      const x1 = Math.min(width, x0 + safeTile), y1 = Math.min(height, y0 + safeTile);
      let h1 = 0x811c9dc5, h2 = 0x9e3779b1;
      let allTransparent = true, allSolid = true;
      const firstOff = (y0 * width + x0) * 4;
      const r0 = rgba[firstOff] ?? 0, g0 = rgba[firstOff + 1] ?? 0, b0 = rgba[firstOff + 2] ?? 0, a0 = rgba[firstOff + 3] ?? 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          const o = (y * width + x) * 4;
          const r = rgba[o] ?? 0, g = rgba[o + 1] ?? 0, b = rgba[o + 2] ?? 0, a = rgba[o + 3] ?? 0;
          if (a !== 0) allTransparent = false;
          if (r !== r0 || g !== g0 || b !== b0 || a !== a0) allSolid = false;
          h1 = Math.imul(h1 ^ r ^ (g << 8) ^ (b << 16) ^ (a << 24), 0x01000193) >>> 0;
          h2 = Math.imul(h2 ^ ((r * 31 + g * 17 + b * 13 + a * 7) & 0xff), 0x85ebca6b) >>> 0;
        }
      }
      if (allTransparent) emptyTransparentTiles += 1;
      else if (allSolid) solidColorTiles += 1;
      else contentTiles += 1;
      const key = `${x1 - x0}x${y1 - y0}:${h1}:${h2}`;
      if (seen.has(key)) duplicateTiles += 1; else seen.add(key);
    }
  }
  const totalTiles = tilesX * tilesY;
  return Object.freeze({
    tilesX, tilesY, totalTiles, uniqueTiles: seen.size, duplicateTiles,
    emptyTransparentTiles, solidColorTiles, contentTiles, usedWasm: false,
  });
}
