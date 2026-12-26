/**
 * Transport-neutral contract constants, types, and detached copy helpers for
 * speculative Studio gesture previews.
 */

export const STUDIO_LIVE_GESTURE_PREVIEW_VERSION = 1 as const;
export const STUDIO_LIVE_GESTURE_PREVIEW_KIND = "preview:gesture" as const;
export const STUDIO_LIVE_GESTURE_PREVIEW_MAX_BYTES = 64 * 1_024;
export const STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_MESSAGE = 512;
export const STUDIO_LIVE_GESTURE_PREVIEW_MAX_SAMPLES_PER_GESTURE = 100_000;

export const STUDIO_LIVE_GESTURE_PREVIEW_PHASES = [
  "begin",
  "append",
  "replace",
  "end",
  "cancel",
] as const;

export const STUDIO_LIVE_GESTURE_PREVIEW_OPERATIONS = [
  "draw",
  "erase",
  "shape",
  "lasso-fill",
  "retouch",
] as const;

export const STUDIO_LIVE_GESTURE_PREVIEW_DRAW_KINDS = [
  "freehand",
  "line",
  "rect",
  "ellipse",
  "star",
  "arrow",
  "triangle",
  "polygon",
] as const;

export const STUDIO_LIVE_GESTURE_PREVIEW_SHAPE_KINDS = [
  "line",
  "rect",
  "ellipse",
  "star",
  "arrow",
  "triangle",
  "polygon",
] as const;

export const STUDIO_LIVE_GESTURE_PREVIEW_BLEND_MODES = [
  "normal",
  "source-over",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
] as const;

export const STUDIO_LIVE_GESTURE_PREVIEW_SAMPLE_CHANNEL_KEYS = [
  "pressures",
  "tiltXs",
  "tiltYs",
  "twists",
  "speeds",
  "tangentialPressures",
  "altitudeAngles",
  "azimuthAngles",
  "contactWidths",
  "contactHeights",
  "sampleTimeOffsets",
] as const;

export const STUDIO_LIVE_GESTURE_PREVIEW_LIMITS = Object.freeze({
  identifierLength: 160,
  rendererTextLength: 160,
  colorLength: 64,
  coordinateMagnitude: 10_000_000,
  strokeWidth: 8_192,
  sampleSpacing: 8_192,
  speed: 1_000_000,
  contactSize: 8_192,
  sampleTimeOffsetMs: 600_000,
  retouchRadiusNorm: 4,
  brushSeed: 0xffff_ffff,
} as const);

export type StudioLiveGesturePreviewPhase =
  (typeof STUDIO_LIVE_GESTURE_PREVIEW_PHASES)[number];
export type StudioLiveGesturePreviewOperation =
  (typeof STUDIO_LIVE_GESTURE_PREVIEW_OPERATIONS)[number];
export type StudioLiveGesturePreviewDrawKind =
  (typeof STUDIO_LIVE_GESTURE_PREVIEW_DRAW_KINDS)[number];
export type StudioLiveGesturePreviewShapeKind =
  (typeof STUDIO_LIVE_GESTURE_PREVIEW_SHAPE_KINDS)[number];
export type StudioLiveGesturePreviewBlendMode =
  (typeof STUDIO_LIVE_GESTURE_PREVIEW_BLEND_MODES)[number];
export type StudioLiveGesturePreviewSampleChannelKey =
  (typeof STUDIO_LIVE_GESTURE_PREVIEW_SAMPLE_CHANNEL_KEYS)[number];

export interface StudioLiveGesturePreviewBase {
  readonly documentGeneration: number;
  readonly targetElementId?: string;
  readonly targetRevision?: string;
}

export interface StudioLiveGesturePreviewBrushTip {
  readonly tiltEnabled: boolean;
  readonly angleDeg: number;
  readonly roundness: number;
}

export interface StudioLiveGesturePreviewStrokeStyle {
  readonly dash: "solid" | "dash" | "longDash" | "dot" | "dashDot" | "sparse";
  readonly lineCap: "butt" | "round" | "square";
  readonly arrowStart: "none" | "arrow" | "dot";
  readonly arrowEnd: "none" | "arrow" | "dot";
}

export interface StudioLiveGesturePreviewShapeParams {
  readonly starPoints: number;
  readonly starInnerRatio: number;
  readonly polygonSides: number;
  readonly cornerRadius: number;
}

export interface StudioLiveGesturePreviewSketch {
  readonly enabled: boolean;
  readonly roughness: number;
  readonly bowing: number;
  readonly fillStyle: "hachure" | "solid" | "cross-hatch" | "zigzag";
}

export interface StudioLiveGesturePreviewSymmetry {
  readonly type: "none" | "vertical" | "horizontal" | "radial" | "kaleidoscope" | "silk" | "interval";
  readonly centerX: number;
  readonly centerY: number;
  readonly radialCount?: number;
}

/**
 * V1 deliberately admits only the stable routing subset of brush dynamics. Custom alpha maps,
 * grain assets, arbitrary engine programs, and extension dictionaries stay on the deterministic
 * retained fallback until a separately versioned contract can validate them field-by-field.
 */
export interface StudioLiveGesturePreviewBrushDynamics {
  readonly version: 1;
  readonly presetId: "ink-particle" | "airbrush" | "dry-media";
  readonly seed: number;
  readonly fallbackPressure: number;
  readonly minimumDiameterRatio?: number;
  readonly spacingRatio?: number | null;
  readonly scatterRatio?: number | null;
}

export interface StudioLiveGesturePreviewRendererSnapshot {
  readonly kind: StudioLiveGesturePreviewDrawKind;
  readonly mode: "pen" | "eraser";
  readonly stroke: string;
  readonly strokeWidth: number;
  readonly opacity?: number;
  readonly fill?: string;
  readonly brush?: string;
  readonly brushCatalogId?: string;
  readonly brushCatalogName?: string;
  readonly sampleSpacing?: number;
  readonly blendMode?: StudioLiveGesturePreviewBlendMode;
  readonly paintModel?: "layered-flow-v1" | "bounded-flow-v2";
  readonly pressureModel?:
    | "linear-full-v1"
    | "linear-residual-v2"
    | "linear-residual-path-v3";
  readonly materialPressureModel?: "canonical-material-v1";
  readonly materialMinimumDiameterRatio?: number;
  readonly watercolorPipeline?: "causal-walker-v2";
  readonly stampPipeline?: "causal-walker-v2";
  readonly brushTip?: StudioLiveGesturePreviewBrushTip;
  readonly strokeStyle?: StudioLiveGesturePreviewStrokeStyle;
  readonly shapeParams?: StudioLiveGesturePreviewShapeParams;
  readonly sketch?: StudioLiveGesturePreviewSketch;
  readonly symmetry?: StudioLiveGesturePreviewSymmetry;
  readonly brushDynamics?: StudioLiveGesturePreviewBrushDynamics;
}

export interface StudioLiveGesturePreviewSamples {
  readonly startIndex: number;
  /** Flattened document coordinates: [x0, y0, x1, y1, ...]. */
  readonly points: readonly number[];
  readonly pressures?: readonly number[];
  readonly tiltXs?: readonly number[];
  readonly tiltYs?: readonly number[];
  readonly twists?: readonly number[];
  readonly speeds?: readonly number[];
  readonly tangentialPressures?: readonly number[];
  readonly altitudeAngles?: readonly number[];
  readonly azimuthAngles?: readonly number[];
  readonly contactWidths?: readonly number[];
  readonly contactHeights?: readonly number[];
  readonly sampleTimeOffsets?: readonly number[];
}

export interface StudioLiveGesturePreviewShape {
  readonly kind: StudioLiveGesturePreviewShapeKind;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface StudioLiveGesturePreviewRetouch {
  readonly tool: "smudge";
  readonly startIndex: number;
  /** Flattened target-local normalized coordinates. */
  readonly points: readonly number[];
  readonly radiusNorm: number;
  readonly strength: number;
}

export interface StudioLiveGesturePreviewPayload {
  readonly version: typeof STUDIO_LIVE_GESTURE_PREVIEW_VERSION;
  /** Reuses the durable CRDT stroke id for draw/erase/shape/lasso gestures. */
  readonly gestureId: string;
  readonly pageId: string;
  /** Sender-generated gesture-local sequence. Begin is 1; every later packet is exactly +1. */
  readonly seq: number;
  readonly phase: StudioLiveGesturePreviewPhase;
  readonly operation: StudioLiveGesturePreviewOperation;
  readonly base?: StudioLiveGesturePreviewBase;
  readonly renderer?: StudioLiveGesturePreviewRendererSnapshot;
  readonly samples?: StudioLiveGesturePreviewSamples;
  readonly shape?: StudioLiveGesturePreviewShape;
  readonly retouch?: StudioLiveGesturePreviewRetouch;
}

export class StudioLiveGesturePreviewError extends Error {
  constructor(message = "유효하지 않은 실시간 제스처 미리보기예요.") {
    super(message);
    this.name = "StudioLiveGesturePreviewError";
  }
}

function copySamples(
  samples: StudioLiveGesturePreviewSamples,
): StudioLiveGesturePreviewSamples {
  return {
    startIndex: samples.startIndex,
    points: [...samples.points],
    ...(samples.pressures ? { pressures: [...samples.pressures] } : {}),
    ...(samples.tiltXs ? { tiltXs: [...samples.tiltXs] } : {}),
    ...(samples.tiltYs ? { tiltYs: [...samples.tiltYs] } : {}),
    ...(samples.twists ? { twists: [...samples.twists] } : {}),
    ...(samples.speeds ? { speeds: [...samples.speeds] } : {}),
    ...(samples.tangentialPressures
      ? { tangentialPressures: [...samples.tangentialPressures] }
      : {}),
    ...(samples.altitudeAngles ? { altitudeAngles: [...samples.altitudeAngles] } : {}),
    ...(samples.azimuthAngles ? { azimuthAngles: [...samples.azimuthAngles] } : {}),
    ...(samples.contactWidths ? { contactWidths: [...samples.contactWidths] } : {}),
    ...(samples.contactHeights ? { contactHeights: [...samples.contactHeights] } : {}),
    ...(samples.sampleTimeOffsets
      ? { sampleTimeOffsets: [...samples.sampleTimeOffsets] }
      : {}),
  };
}

function copyRenderer(
  renderer: StudioLiveGesturePreviewRendererSnapshot,
): StudioLiveGesturePreviewRendererSnapshot {
  return {
    ...renderer,
    ...(renderer.brushTip ? { brushTip: { ...renderer.brushTip } } : {}),
    ...(renderer.strokeStyle ? { strokeStyle: { ...renderer.strokeStyle } } : {}),
    ...(renderer.shapeParams ? { shapeParams: { ...renderer.shapeParams } } : {}),
    ...(renderer.sketch ? { sketch: { ...renderer.sketch } } : {}),
    ...(renderer.symmetry ? { symmetry: { ...renderer.symmetry } } : {}),
    ...(renderer.brushDynamics ? { brushDynamics: { ...renderer.brushDynamics } } : {}),
  };
}

/** Returns a detached copy suitable for an immutable external preview store. */
export function copyStudioLiveGesturePreviewPayload(
  payload: StudioLiveGesturePreviewPayload,
): StudioLiveGesturePreviewPayload {
  return {
    version: payload.version,
    gestureId: payload.gestureId,
    pageId: payload.pageId,
    seq: payload.seq,
    phase: payload.phase,
    operation: payload.operation,
    ...(payload.base ? { base: { ...payload.base } } : {}),
    ...(payload.renderer ? { renderer: copyRenderer(payload.renderer) } : {}),
    ...(payload.samples ? { samples: copySamples(payload.samples) } : {}),
    ...(payload.shape ? { shape: { ...payload.shape } } : {}),
    ...(payload.retouch
      ? { retouch: { ...payload.retouch, points: [...payload.retouch.points] } }
      : {}),
  };
}
