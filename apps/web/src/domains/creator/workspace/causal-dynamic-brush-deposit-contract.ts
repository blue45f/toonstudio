import {
  STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_DAB_BUDGET,
  STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_SEGMENTS,
  STUDIO_DYNAMIC_BRUSH_CAUSAL_DAB_BUDGET,
} from "../brush/studio-brush-render-budget";
import type {
  NormalizedStudioBrushDynamicsSettings,
  StudioDynamicBrushDab,
  StudioDynamicBrushSegmentStartFrame,
} from "../brush/studio-brush-dynamics";
import type { StudioCausalDynamicBrushSampleV2 } from "../brush/studio-causal-dynamic-brush-deposit-guards";

export const STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V2_VERSION = 2 as const;
export const STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V3_VERSION = 3 as const;
/**
 * One persisted causal stroke ceiling shared by incremental live deposit, retained replay and
 * vector export. A lower consumer-local default used to make the accepted 1,025th live dab vanish
 * when the same stroke crossed the pointer-up boundary.
 */
export const STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS =
  STUDIO_DYNAMIC_BRUSH_CAUSAL_DAB_BUDGET;
/** Maximum number of deterministic continuation segments admitted for one persisted stroke. */
export const STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_SEGMENTS =
  STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_SEGMENTS;
/**
 * V3's complete-stroke work ceiling. The per-segment ceiling remains 65,536 so every consumer can
 * retain bounded buffers while one logical DrawEl/CRDT identity spans up to sixteen segments.
 */
export const STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_TOTAL_DABS =
  STUDIO_DYNAMIC_BRUSH_CAUSAL_CONTINUATION_DAB_BUDGET;
export const DEFAULT_STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS =
  STUDIO_CAUSAL_DYNAMIC_BRUSH_MAX_DABS;


export interface StudioCausalDynamicBrushDepositStateFields {
  readonly previousSample: StudioCausalDynamicBrushSampleV2;
  /** Runtime-only frame of the last emitted dab, carried across incremental append calls. */
  readonly lastDabFrame: StudioDynamicBrushSegmentStartFrame;
  readonly totalDistance: number;
  readonly distanceSinceLastDab: number;
  readonly nextDabIndex: number;
  readonly lastSpacing: number;
  readonly transitionedFromTap: boolean;
  readonly maximumDabs: number;
}

export interface StudioCausalDynamicBrushDepositStateV2
  extends StudioCausalDynamicBrushDepositStateFields {
  readonly kind: "studio-causal-dynamic-brush-deposit-state";
  readonly version: typeof STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V2_VERSION;
}

export interface StudioCausalDynamicBrushDepositStateV3
  extends StudioCausalDynamicBrushDepositStateFields {
  readonly kind: "studio-causal-dynamic-brush-deposit-state";
  readonly version: typeof STUDIO_CAUSAL_DYNAMIC_BRUSH_DEPOSIT_V3_VERSION;
}

export type StudioCausalDynamicBrushDepositFailureReasonV2 =
  | "dab-budget"
  | "invalid-input"
  | "invalid-state"
  | "numeric-overflow";

export type StudioCausalDynamicBrushDepositBeginResultV2 =
  | Readonly<{
      ok: true;
      state: StudioCausalDynamicBrushDepositStateV2;
      dab: StudioDynamicBrushDab;
      /** Present only with a scatter count: the tap position's remaining stamps (indices 1..). */
      extraDabs?: readonly StudioDynamicBrushDab[];
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export type StudioCausalDynamicBrushDepositAppendResultV2 =
  | Readonly<{
      ok: true;
      state: StudioCausalDynamicBrushDepositStateV2;
      dabs: readonly StudioDynamicBrushDab[];
      /** The returned first dab replaces the pointer-down tap instead of appending after it. */
      replaceInitialTap: boolean;
      /** True when this append accepted the immutable prefix and discarded later depositions. */
      dabCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export type StudioCausalDynamicBrushDepositBeginResultV3 =
  | Readonly<{
      ok: true;
      state: StudioCausalDynamicBrushDepositStateV3;
      dab: StudioDynamicBrushDab;
      extraDabs?: readonly StudioDynamicBrushDab[];
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export type StudioCausalDynamicBrushDepositAppendResultV3 =
  | Readonly<{
      ok: true;
      state: StudioCausalDynamicBrushDepositStateV3;
      dabs: readonly StudioDynamicBrushDab[];
      replaceInitialTap: boolean;
      /** True only after the explicit complete-stroke V3 ceiling is reached. */
      dabCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export interface StudioCausalDynamicBrushDepositPlanInputV2 {
  readonly points: readonly number[];
  readonly pressures?: readonly number[] | null;
  readonly tangentialPressures?: readonly number[] | null;
  readonly speeds?: readonly number[] | null;
  readonly tiltXs?: readonly number[] | null;
  readonly tiltYs?: readonly number[] | null;
  readonly twists?: readonly number[] | null;
  readonly settings: NormalizedStudioBrushDynamicsSettings;
  readonly maximumDabs?: number;
}

export type StudioCausalDynamicBrushDepositPlanResultV2 =
  | Readonly<{
      ok: true;
      dabs: readonly StudioDynamicBrushDab[];
      state: StudioCausalDynamicBrushDepositStateV2;
      sourcePointCount: number;
      /** True when the source continues beyond the immutable maximum-dab prefix. */
      dabCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export type StudioCausalDynamicBrushDepositPlanInputV3 =
  StudioCausalDynamicBrushDepositPlanInputV2;

export type StudioCausalDynamicBrushDepositPlanResultV3 =
  | Readonly<{
      ok: true;
      dabs: readonly StudioDynamicBrushDab[];
      state: StudioCausalDynamicBrushDepositStateV3;
      sourcePointCount: number;
      /** True only after the explicit complete-stroke V3 ceiling is reached. */
      dabCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;

export interface StudioCausalDynamicBrushDepositSegmentV3 {
  readonly kind: "studio-causal-dynamic-brush-deposit-segment";
  readonly version: 3;
  readonly segmentIndex: number;
  readonly firstDabIndex: number;
  readonly nextDabIndex: number;
  readonly dabs: readonly StudioDynamicBrushDab[];
}

export type StudioCausalDynamicBrushDepositSegmentPlanResultV3 =
  | Readonly<{
      ok: true;
      segments: readonly StudioCausalDynamicBrushDepositSegmentV3[];
      state: StudioCausalDynamicBrushDepositStateV3;
      sourcePointCount: number;
      dabCount: number;
      /** True only when the explicit sixteen-segment document ceiling was reached. */
      continuationCapped: boolean;
    }>
  | Readonly<{
      ok: false;
      reason: StudioCausalDynamicBrushDepositFailureReasonV2;
    }>;
