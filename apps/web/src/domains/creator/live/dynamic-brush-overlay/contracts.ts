import {
  STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE,
  type NormalizedStudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "../../brush/studio-brush-dynamics";
import type {
  StudioDynamicBrushAcceptedPrefixReceipt,
  StudioDynamicBrushRenderStampGrid,
} from "../../brush/studio-brush-render-budget";
import type {
  StudioBrushSymmetrySpec,
  StudioBrushSymmetryTransform,
} from "../../brush/studio-brush-symmetry";
import type { StudioDynamicBrushMaterialIdentity } from "../../brush/studio-dry-media-dynamic-bridge";
import type {
  StudioPaperGranulationSettings,
  StudioPaperSurfaceSettings,
} from "../../brush/studio-paper-granulation-runtime";
import type { StudioPaperMediumV1 } from "../../brush/studio-paper-media-profile";
import type { StudioPaperSubstrateModel } from "../../brush/studio-paper-substrate-model";
import type { StudioDynamicBrushCoverageMark } from "../../studio-dynamic-brush-coverage-renderer";
import type { DrawEl } from "../../studio-element-model";
import type {
  StudioCausalDynamicBrushDepositStateV2,
  StudioCausalDynamicBrushDepositStateV3,
} from "../../workspace/causal-dynamic-brush-deposit";
import type {
  FixedStampIncrementalCursor,
  KitSuffixScratch,
} from "../studio-live-dynamic-brush-incremental";
import type { PaintTubeIncrementalCache } from "../studio-live-paint-tube-cache";

export const POINT_EPSILON = 1e-6;
export const MAX_LEGACY_LIVE_DABS = STUDIO_DYNAMIC_BRUSH_DAB_CAP_RANGE.max;
export const MAX_COORDINATE_ABS = 1_000_000_000;

export interface StudioLiveDynamicBrushOverlayCanvases {
  /** Full-opacity stroke-local coverage accumulator. This surface is never presented directly. */
  readonly activeCanvas: HTMLCanvasElement;
  /** Canvas2D-alpha-composited live pixels presented above the retained scene. */
  readonly presentationCanvas: HTMLCanvasElement;
  readonly settledCanvas: HTMLCanvasElement;
}

export type StudioLiveDynamicBrushUnavailableReason =
  | "surface-unavailable"
  | "surface-budget"
  | "surface-render";

export type StudioLiveDynamicBrushRejectedReason =
  | "unsupported-style"
  | "stroke-identity"
  | "source-prefix"
  | "invalid-sample"
  | "dab-budget"
  | "mark-budget"
  | "material-plan";

export type StudioLiveDynamicBrushFailureReason =
  | StudioLiveDynamicBrushUnavailableReason
  | StudioLiveDynamicBrushRejectedReason;

export type StudioLiveDynamicBrushOperationFailure =
  | {
      readonly status: "unavailable";
      readonly reason: StudioLiveDynamicBrushUnavailableReason;
    }
  | {
      readonly status: "rejected";
      readonly reason: StudioLiveDynamicBrushRejectedReason;
    };

export function dynamicBrushOperationFailure(
  reason: StudioLiveDynamicBrushFailureReason,
): StudioLiveDynamicBrushOperationFailure {
  return reason === "surface-unavailable"
    || reason === "surface-budget"
    || reason === "surface-render"
    ? { status: "unavailable", reason }
    : { status: "rejected", reason };
}

export type StudioLiveDynamicBrushBeginResult =
  | {
      readonly status: "started";
      readonly dabCount: number;
      readonly markCount: number;
    }
  | StudioLiveDynamicBrushOperationFailure;

export type StudioLiveDynamicBrushAppendResult =
  | {
      readonly status: "appended" | "noop";
      readonly consumedSourcePoints: number;
      readonly appendedDabs: number;
      readonly appendedMarks: number;
      readonly acceptedPrefixReceipt?: StudioDynamicBrushAcceptedPrefixReceipt;
    }
  | StudioLiveDynamicBrushOperationFailure;

export type StudioLiveDynamicBrushEndResult =
  | {
      readonly status: "settled";
      readonly dabCount: number;
      readonly markCount: number;
      readonly acceptedPrefixReceipt?: StudioDynamicBrushAcceptedPrefixReceipt;
    }
  | StudioLiveDynamicBrushOperationFailure;

export interface DynamicSourceSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tangentialPressure: number;
  readonly speed: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
}

export interface DetachedDynamicStrokeStyle {
  readonly strokeId: string;
  readonly brushId: string;
  readonly materialIdentity: StudioDynamicBrushMaterialIdentity;
  readonly color: string;
  readonly width: number;
  readonly opacity: number;
  readonly erasing: boolean;
  readonly seed: number;
  readonly dynamics: NormalizedStudioBrushDynamicsSettings;
  readonly sourceDynamics: DrawEl["brushDynamics"];
  readonly dynamicsSignature: string;
  readonly symmetry: StudioBrushSymmetrySpec;
  readonly symmetrySignature: string;
  readonly transforms: readonly StudioBrushSymmetryTransform[];
  readonly strokeOrigins: readonly Readonly<{ x: number; y: number }>[];
  /**
   * 이 도구의 종이 반응 + 스트로크 시작 시점의 문서 종이. 획을 그리는 도중 문서 종이가 바뀌어도
   * 라이브 프리픽스와 커밋 결과가 갈라지지 않도록 시작 시 한 번 확정한다.
   */
  readonly paper?: Readonly<{
    readonly response: StudioPaperGranulationSettings;
    readonly surface: StudioPaperSurfaceSettings;
    /** 획이 태어날 때 얼린 substrate 세대. 라이브 프리픽스와 커밋이 갈라지지 않게 함께 옮긴다. */
    readonly model?: StudioPaperSubstrateModel;
    /** 극성 taxonomy상의 상호작용 매체. `model`이 있을 때만 채워진다. */
    readonly medium?: StudioPaperMediumV1;
  }>;
}

export interface DynamicStrokeSource {
  readonly points: number[];
  readonly pressures: number[];
  readonly tangentialPressures: number[];
  readonly speeds: number[];
  readonly tiltXs: number[];
  readonly tiltYs: number[];
  readonly twists: number[];
}

export interface ActiveDynamicStroke {
  readonly style: DetachedDynamicStrokeStyle;
  readonly source: DynamicStrokeSource;
  /** Version matches the persisted causal-v2 or segmented causal-v3 pipeline exactly. */
  causalState?:
    | StudioCausalDynamicBrushDepositStateV2
    | StudioCausalDynamicBrushDepositStateV3;
  consumedSourcePoints: number;
  previousSample: DynamicSourceSample;
  totalDistance: number;
  distanceSinceLastDab: number;
  nextDabIndex: number;
  lastSpacing: number;
  markCount: number;
  /** Stroke-wide sum of immutable R8 alpha-map receipts across incremental suffix plans. */
  r8AlphaMapBytes: number;
  acceptedCausalDabCount: number;
  plannedCausalDabCount: number;
  acceptedPrefixReceipt?: StudioDynamicBrushAcceptedPrefixReceipt;
  stampGrid: StudioDynamicBrushRenderStampGrid;
  transitionedFromTap: boolean;
  /** Last globally admitted causal dab, retained as one-station geometry context for dry media. */
  lastAcceptedCausalDab?: StudioDynamicBrushDab;
  /** Prefix-stable union geometry; suffix planning appends without rebuilding causal history. */
  dryMediaUnionAccumulator?: DryMediaUnionAccumulator;
  /** Translucent ribbon coverage alpha moved to presentation/settle composite so active canvas stays opaque. */
  ribbonCoverageAlpha?: number;
  /** Incremental multi-layer contour cache for paint-tube dirty-rect redraw. */
  paintTubeCache?: PaintTubeIncrementalCache;
  /** Accumulated document-space coverage marks for zero-replan settled handoff. */
  retainedMarks?: StudioDynamicBrushCoverageMark[];
  /** 획 전체로 자리를 정하는 브러시가 그리는 동안 찍은 도장. */
  fixedStamps?: StudioDynamicBrushDab[];
  fixedStampCursor?: FixedStampIncrementalCursor;
  kitSuffixScratch?: KitSuffixScratch;
  growingDynamics?: NormalizedStudioBrushDynamicsSettings;
}

export interface SettledDynamicStroke {
  readonly style: DetachedDynamicStrokeStyle;
  readonly source: DynamicStrokeSource;
  cachedMarks?: readonly StudioDynamicBrushCoverageMark[];
}

export interface ExactDynamicPlan {
  readonly dabCount: number;
  readonly lastDab?: StudioDynamicBrushDab;
  readonly marks: readonly StudioDynamicBrushCoverageMark[];
  readonly stampGrid: StudioDynamicBrushRenderStampGrid;
  readonly r8AlphaMapBytes: number;
  readonly acceptedPrefixReceipt?: StudioDynamicBrushAcceptedPrefixReceipt;
}

export type DryMediaUnionRibbon = Extract<
  NonNullable<StudioDynamicBrushCoverageMark["ribbon"]>,
  { readonly kind: "dry-media-union-ribbon-polygon" }
>;

export interface DryMediaUnionAccumulatorEntry {
  readonly color: string;
  /**
   * Stroke-constant union alpha captured from the first planned mark. The carrier emits opaque
   * stroke-local coverage today, but the accumulator must not assume that: a snapshot that forced
   * alpha back to 1 would make replay/settle composite darker than the live suffix fills whenever
   * a future carrier version ships flow-scaled unions.
   */
  readonly alpha: number;
  readonly ribbonVersion: DryMediaUnionRibbon["version"];
  readonly polygons: Array<readonly number[]>;
  minimumX: number;
  minimumY: number;
  maximumX: number;
  maximumY: number;
}

export interface DryMediaUnionAccumulator {
  readonly entries: DryMediaUnionAccumulatorEntry[];
}

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function finiteCoordinate(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? clamp(value, -MAX_COORDINATE_ABS, MAX_COORDINATE_ABS)
    : null;
}
