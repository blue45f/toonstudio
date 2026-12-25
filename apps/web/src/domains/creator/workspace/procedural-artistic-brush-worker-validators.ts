import {
  STUDIO_PROCEDURAL_ARTISTIC_BRUSH_CAPABILITIES,
  STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS,
  type STUDIO_PROCEDURAL_ARTISTIC_BRUSH_PROVIDER_REVISION,
  type StudioProceduralArtisticBrushFailureReason,
  type StudioProceduralArtisticBrushParameter,
  type StudioProceduralArtisticBrushReceipt,
  type StudioProceduralArtisticBrushResult,
  type StudioProceduralArtisticBrushSample,
} from "./procedural-artistic-brush-provider";

export const STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION =
  1 as const;

export const STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_TECHNIQUES =
  Object.freeze([
    "flow-field",
    "hatch",
    "mass",
    "watercolor-fill",
    "flat-wash",
  ] as const);

export type StudioProceduralArtisticBrushWorkerTechnique =
  (typeof STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_TECHNIQUES)[number];

export interface StudioProceduralArtisticBrushWorkerRequest {
  readonly kind: "studio-procedural-artistic-brush/request";
  readonly version:
    typeof STUDIO_PROCEDURAL_ARTISTIC_BRUSH_PROVIDER_REVISION;
  readonly requestSequence: number;
  readonly engineEpoch: number;
  readonly strokeId: string;
  readonly stage: "settled";
  readonly seed: number;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly plan: Readonly<{
    readonly technique: StudioProceduralArtisticBrushWorkerTechnique;
    readonly presetId: string;
    readonly samples: readonly StudioProceduralArtisticBrushSample[];
    readonly parameters: Readonly<
      Record<string, StudioProceduralArtisticBrushParameter>
    >;
  }>;
}

export interface StudioProceduralArtisticBrushWorkerRenderMessage {
  readonly type: "studio-procedural-artistic-brush/render";
  readonly version:
    typeof STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
  readonly request: StudioProceduralArtisticBrushWorkerRequest;
}

export interface StudioProceduralArtisticBrushWorkerCapabilityProbe {
  readonly workerScope: "DedicatedWorkerGlobalScope";
  readonly dedicatedWorker: true;
  readonly offscreenCanvas: true;
  readonly webgl2: true;
  readonly privateSurface: true;
  readonly mainThreadFallback: false;
  readonly webglVersion: string;
}

export interface StudioProceduralArtisticBrushWorkerReadyMessage {
  readonly type: "studio-procedural-artistic-brush/ready";
  readonly version:
    typeof STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION;
  readonly probe: StudioProceduralArtisticBrushWorkerCapabilityProbe;
}

export type StudioProceduralArtisticBrushWorkerUnavailableReason =
  | "dedicated-worker-unavailable"
  | "offscreen-canvas-unavailable"
  | "webgl2-unavailable";

export interface StudioProceduralArtisticBrushWorkerUnavailableMessage {
  readonly type: "studio-procedural-artistic-brush/unavailable";
  readonly version:
    typeof STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION;
  readonly reason: StudioProceduralArtisticBrushWorkerUnavailableReason;
  readonly detail: string;
}

export interface StudioProceduralArtisticBrushWorkerResultMessage {
  readonly type: "studio-procedural-artistic-brush/result";
  readonly version:
    typeof STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
  readonly requestSequence: number;
  readonly engineEpoch: number;
  readonly result: StudioProceduralArtisticBrushResult;
}

export type StudioProceduralArtisticBrushWorkerExecutionFailureReason =
  | "invalid-message"
  | "provider-creation-failed"
  | "execution-failed";

export interface StudioProceduralArtisticBrushWorkerFailureMessage {
  readonly type: "studio-procedural-artistic-brush/failure";
  readonly version:
    typeof STUDIO_PROCEDURAL_ARTISTIC_BRUSH_WORKER_PROTOCOL_VERSION;
  readonly requestId: number | null;
  readonly reason: StudioProceduralArtisticBrushWorkerExecutionFailureReason;
  readonly detail: string;
}

export type StudioProceduralArtisticBrushWorkerOutboundMessage =
  | StudioProceduralArtisticBrushWorkerReadyMessage
  | StudioProceduralArtisticBrushWorkerUnavailableMessage
  | StudioProceduralArtisticBrushWorkerResultMessage
  | StudioProceduralArtisticBrushWorkerFailureMessage;

export const REQUEST_KEYS = Object.freeze([
  "kind",
  "version",
  "requestSequence",
  "engineEpoch",
  "strokeId",
  "stage",
  "seed",
  "width",
  "height",
  "pixelRatio",
  "plan",
]);
export const PLAN_KEYS = Object.freeze([
  "technique",
  "presetId",
  "samples",
  "parameters",
]);
const SAMPLE_KEYS = Object.freeze([
  "x",
  "y",
  "pressure",
  "tiltX",
  "tiltY",
  "timeMilliseconds",
]);
export const ARTIFACT_KEYS = Object.freeze([
  "kind",
  "version",
  "width",
  "height",
  "encoding",
  "colorSpace",
  "alpha",
  "pixels",
  "receipt",
]);
export const RECEIPT_KEYS = Object.freeze([
  "kind",
  "version",
  "requestSequence",
  "engineEpoch",
  "strokeId",
  "seed",
  "technique",
  "presetId",
  "width",
  "height",
  "outputBytes",
  "inputFingerprint",
  "pixelHash",
  "replayFingerprint",
  "adapter",
  "execution",
  "authority",
  "capabilitiesUsed",
  "complete",
]);
export const HASH_PATTERN = /^sha256:[0-9a-f]{64}$/u;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]*$/u;
const PRODUCT_COLOR_PATTERN = /^#[0-9a-f]{6}$/iu;
const WATERCOLOR_FILL_PARAMETER_KEYS = Object.freeze([
  "angle",
  "color",
  "density",
  "opacity",
  "strength",
]);
const FLAT_WASH_PARAMETER_KEYS = Object.freeze([
  "color",
  "opacity",
]);
export const FAILURE_REASONS = new Set<StudioProceduralArtisticBrushFailureReason>([
  "invalid-options",
  "invalid-request",
  "live-stage-forbidden",
  "epoch-mismatch",
  "backpressure",
  "runtime-unavailable",
  "invalid-runtime-adapter",
  "unsupported-capability",
  "surface-unavailable",
  "invalid-surface",
  "adapter-failed",
  "invalid-adapter-output",
  "aborted",
  "disposed",
]);
export const CAPABILITIES = new Set(STUDIO_PROCEDURAL_ARTISTIC_BRUSH_CAPABILITIES);

export function plainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function exactKeys(
  value: unknown,
  required: readonly string[],
): value is Record<string, unknown> {
  if (!plainRecord(value)) return false;
  const keys = Object.keys(value);
  return (
    keys.length === required.length
    && required.every((key) => Object.hasOwn(value, key))
  );
}

export function positiveInteger(value: unknown): value is number {
  return (
    typeof value === "number"
    && Number.isSafeInteger(value)
    && value > 0
  );
}

export function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function uint32(value: unknown): value is number {
  return (
    typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= 0xffff_ffff
  );
}

export function safeIdentifier(value: unknown, maximum: number): value is string {
  return (
    typeof value === "string"
    && value.length > 0
    && value.length <= maximum
    && IDENTIFIER_PATTERN.test(value)
  );
}

export function boundedDetail(value: unknown): value is string {
  return (
    typeof value === "string"
    && value.length > 0
    && value.length <= 512
  );
}

export function snapshotSamples(
  value: unknown,
): readonly StudioProceduralArtisticBrushSample[] | null {
  if (
    !Array.isArray(value)
    || value.length === 0
    || value.length > STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS.maxSamples
  ) return null;
  const samples: StudioProceduralArtisticBrushSample[] = [];
  for (const candidate of value) {
    if (!exactKeys(candidate, SAMPLE_KEYS)) return null;
    const { x, y, pressure, tiltX, tiltY, timeMilliseconds } = candidate;
    if (
      !finite(x)
      || !finite(y)
      || !finite(pressure)
      || pressure < 0
      || pressure > 1
      || !finite(tiltX)
      || tiltX < -90
      || tiltX > 90
      || !finite(tiltY)
      || tiltY < -90
      || tiltY > 90
      || !finite(timeMilliseconds)
      || timeMilliseconds < 0
    ) return null;
    samples.push(Object.freeze({
      x,
      y,
      pressure,
      tiltX,
      tiltY,
      timeMilliseconds,
    }));
  }
  return Object.freeze(samples);
}

export function snapshotParameters(
  value: unknown,
): Readonly<Record<string, StudioProceduralArtisticBrushParameter>> | null {
  if (!plainRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length > STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS.maxParameters) {
    return null;
  }
  const parameters: Record<
    string,
    StudioProceduralArtisticBrushParameter
  > = Object.create(null) as Record<
    string,
    StudioProceduralArtisticBrushParameter
  >;
  for (const key of keys.sort()) {
    const parameter = value[key];
    if (
      !safeIdentifier(
        key,
        STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS
          .maxParameterNameCodeUnits,
      )
      || (
        typeof parameter !== "boolean"
        && !finite(parameter)
        && !(
          typeof parameter === "string"
          && parameter.length
            <= STUDIO_PROCEDURAL_ARTISTIC_BRUSH_LIMITS
              .maxParameterStringCodeUnits
        )
      )
    ) return null;
    parameters[key] = parameter;
  }
  return Object.freeze(parameters);
}

function exactParameterKeys(
  parameters: Readonly<
    Record<string, StudioProceduralArtisticBrushParameter>
  >,
  expected: readonly string[],
): boolean {
  const keys = Object.keys(parameters);
  return keys.length === expected.length
    && expected.every((key) => Object.hasOwn(parameters, key));
}

export function validTechniqueParameters(
  technique: StudioProceduralArtisticBrushWorkerTechnique,
  parameters: Readonly<
    Record<string, StudioProceduralArtisticBrushParameter>
  >,
): boolean {
  if (technique === "watercolor-fill") {
    return exactParameterKeys(
      parameters,
      WATERCOLOR_FILL_PARAMETER_KEYS,
    )
      && typeof parameters.color === "string"
      && PRODUCT_COLOR_PATTERN.test(parameters.color)
      && finite(parameters.angle)
      && parameters.angle >= -Math.PI * 2
      && parameters.angle <= Math.PI * 2
      && finite(parameters.density)
      && parameters.density >= 0
      && parameters.density <= 1
      && finite(parameters.opacity)
      && parameters.opacity >= 0
      && parameters.opacity <= 1
      && finite(parameters.strength)
      && parameters.strength >= 0
      && parameters.strength <= 1;
  }
  if (technique === "flat-wash") {
    return exactParameterKeys(parameters, FLAT_WASH_PARAMETER_KEYS)
      && typeof parameters.color === "string"
      && PRODUCT_COLOR_PATTERN.test(parameters.color)
      && finite(parameters.opacity)
      && parameters.opacity >= 0.01
      && parameters.opacity <= 1;
  }
  return true;
}

export function expectedFillPresetId(
  technique: StudioProceduralArtisticBrushWorkerTechnique,
): string | null {
  switch (technique) {
    case "watercolor-fill":
      return "studio-procedural-watercolor-fill-v1";
    case "flat-wash":
      return "studio-procedural-flat-wash-v1";
    default:
      return null;
  }
}

export function techniqueCapability(
  technique: StudioProceduralArtisticBrushWorkerTechnique,
): StudioProceduralArtisticBrushReceipt["capabilitiesUsed"][number] {
  switch (technique) {
    case "flow-field":
      return "procedural:flow-field";
    case "hatch":
      return "procedural:hatch";
    case "mass":
      return "procedural:mass";
    case "watercolor-fill":
      return "procedural:watercolor-fill";
    case "flat-wash":
      return "procedural:flat-wash";
  }
}
