import { sha256HexPortable } from "../studio-sha256";

import type {
  StudioPhysicsParticleBrushErrorCode,
  StudioPhysicsParticleBrushRecipe,
  StudioPhysicsParticleBrushReceipt,
  StudioPhysicsParticleBrushArtifact,
} from "../studio-physics-particle-brush-provider";

export const STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION = 1 as const;
export const STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE = 6 as const;

const MEBIBYTE = 1_048_576;
export const SHA_PATTERN = /^sha256:[0-9a-f]{64}$/u;

export const STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS = Object.freeze({
  maxInputBytes: 320 * MEBIBYTE,
  maxOutputBytes: 320 * MEBIBYTE,
  maxResidentBytes: 512 * MEBIBYTE,
  maxSamples: 100_000,
  maxParticles: 256,
  maxSpawnStations: 100_000,
  maxStepsPerSpawn: 256,
  maxFlowCells: 4_194_304,
  maxPathPoints: 4_000_000,
  maxConnectorSegments: 4_000_000,
  maxWorkUnits: 24_000_000,
  maxFailureDetailCharacters: 512,
} as const);

export const MAX_ARTIFACT_HASH_PLANE_BYTES = Math.max(
  STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxPathPoints * 2
    * Float32Array.BYTES_PER_ELEMENT,
  STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxConnectorSegments * 4
    * Float32Array.BYTES_PER_ELEMENT,
  STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxSpawnStations * 8
    * Float32Array.BYTES_PER_ELEMENT,
);
export const COOPERATIVE_COPY_BYTES = MEBIBYTE;
const MAX_SYNCHRONOUS_HASH_BYTES = MEBIBYTE;

export interface StudioPhysicsParticleWorkerSnapshotOptions {
  readonly signal?: AbortSignal;
  readonly isCurrent?: () => boolean;
  readonly assumeExclusiveBufferOwnership?: boolean;
}

export class StudioPhysicsParticleWorkerSnapshotCancelled extends Error {}

export function assertSnapshotCurrent(
  options: StudioPhysicsParticleWorkerSnapshotOptions,
): void {
  if (options.signal?.aborted || options.isCurrent?.() === false) {
    throw new StudioPhysicsParticleWorkerSnapshotCancelled();
  }
}

export function yieldToEventLoop(
  options: StudioPhysicsParticleWorkerSnapshotOptions,
): Promise<void> {
  assertSnapshotCurrent(options);
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (cancelTimer: boolean): void => {
      if (settled) return;
      settled = true;
      if (cancelTimer && timer !== null) clearTimeout(timer);
      try {
        options.signal?.removeEventListener("abort", onAbort);
      } catch {
        // The caller-visible snapshot state remains authoritative.
      }
      resolve();
    };
    const onAbort = (): void => finish(true);
    timer = setTimeout(() => finish(false), 0);
    try {
      options.signal?.addEventListener("abort", onAbort, { once: true });
    } catch (error) {
      clearTimeout(timer);
      settled = true;
      reject(error);
      return;
    }
    if (options.signal?.aborted || options.isCurrent?.() === false) finish(true);
  });
}

export async function copyFloat32Cooperatively(
  source: Float32Array,
  options: StudioPhysicsParticleWorkerSnapshotOptions,
  predicate: (value: number, index: number) => boolean =
    (value) => Number.isFinite(value),
  seen: Set<ArrayBuffer> | null = null,
): Promise<Float32Array | null> {
  assertSnapshotCurrent(options);
  const adopt = seen !== null && canAdoptExclusiveView(source, seen);
  const output = adopt ? source : new Float32Array(source.length);
  const chunkElements = COOPERATIVE_COPY_BYTES / Float32Array.BYTES_PER_ELEMENT;
  for (let offset = 0; offset < source.length; offset += chunkElements) {
    const end = Math.min(source.length, offset + chunkElements);
    for (let index = offset; index < end; index += 1) {
      const value = source[index];
      if (!predicate(value, index)) return null;
      if (!adopt) output[index] = value;
    }
    if (end < source.length) {
      await yieldToEventLoop(options);
      assertSnapshotCurrent(options);
    }
  }
  return output;
}

export async function copyUint32Cooperatively(
  source: Uint32Array,
  options: StudioPhysicsParticleWorkerSnapshotOptions,
  seen: Set<ArrayBuffer> | null = null,
): Promise<Uint32Array> {
  assertSnapshotCurrent(options);
  if (seen !== null && canAdoptExclusiveView(source, seen)) return source;
  const output = new Uint32Array(source.length);
  const chunkElements = COOPERATIVE_COPY_BYTES / Uint32Array.BYTES_PER_ELEMENT;
  for (let offset = 0; offset < source.length; offset += chunkElements) {
    const end = Math.min(source.length, offset + chunkElements);
    output.set(source.subarray(offset, end), offset);
    if (end < source.length) {
      await yieldToEventLoop(options);
      assertSnapshotCurrent(options);
    }
  }
  return output;
}

export interface StudioPhysicsParticleWorkerWireFlowField {
  readonly width: number;
  readonly height: number;
  readonly originX: number;
  readonly originY: number;
  readonly cellSize: number;
  readonly heights: Float32Array;
}

export interface StudioPhysicsParticleWorkerWireRequest {
  readonly requestEpoch: number;
  readonly recipe: StudioPhysicsParticleBrushRecipe;
  /** Interleaved x/y/pressure/speed/tilt-x/tilt-y. */
  readonly samples: Float32Array;
  readonly flowField?: StudioPhysicsParticleWorkerWireFlowField;
  readonly append?: Readonly<{
    previous: StudioPhysicsParticleBrushArtifact;
  }>;
}

export type StudioPhysicsParticleWorkerBoundaryFailureReason =
  | "aborted"
  | "backpressure"
  | "disposed"
  | "execution-failed"
  | "invalid-message"
  | "invalid-result"
  | "operation-timeout"
  | "protocol-error"
  | "startup-timeout"
  | "worker-unavailable";

export interface StudioPhysicsParticleWorkerOnlyReceipt {
  readonly kind: "studio-physics-particle-worker-only-receipt";
  readonly execution: "dedicated-worker";
  readonly mainThreadComputationFallback: false;
  readonly workerTerminated: boolean;
  readonly complete: false;
  readonly reason: StudioPhysicsParticleWorkerBoundaryFailureReason;
}

export interface StudioPhysicsParticleWorkerBoundaryFailure {
  readonly status: "worker-failed";
  readonly reason: StudioPhysicsParticleWorkerBoundaryFailureReason;
  readonly detail: string;
  readonly fallback: StudioPhysicsParticleWorkerOnlyReceipt;
}

export interface StudioPhysicsParticleWorkerCompleted {
  readonly status: "completed";
  readonly receipt: StudioPhysicsParticleBrushReceipt;
}

export interface StudioPhysicsParticleWorkerRejected {
  readonly status: "rejected";
  readonly reason:
    | StudioPhysicsParticleBrushErrorCode
    | "stale-epoch";
}

export interface StudioPhysicsParticleWorkerCancelled {
  readonly status: "cancelled";
}

export type StudioPhysicsParticleWorkerResult =
  | StudioPhysicsParticleWorkerCompleted
  | StudioPhysicsParticleWorkerRejected
  | StudioPhysicsParticleWorkerCancelled
  | StudioPhysicsParticleWorkerBoundaryFailure;

export interface StudioPhysicsParticleWorkerExecuteMessage {
  readonly type: "studio-physics-particle/execute";
  readonly version: typeof STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
  readonly workerSequence: number;
  readonly request: StudioPhysicsParticleWorkerWireRequest;
}

export interface StudioPhysicsParticleWorkerCancelMessage {
  readonly type: "studio-physics-particle/cancel";
  readonly version: typeof STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
}

export interface StudioPhysicsParticleWorkerReleaseMessage {
  readonly type: "studio-physics-particle/release";
  readonly version: typeof STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
}

export interface StudioPhysicsParticleWorkerAdvanceEpochMessage {
  readonly type: "studio-physics-particle/advance-epoch";
  readonly version: typeof STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION;
  readonly epoch: number;
}

export type StudioPhysicsParticleWorkerInboundMessage =
  | StudioPhysicsParticleWorkerExecuteMessage
  | StudioPhysicsParticleWorkerCancelMessage
  | StudioPhysicsParticleWorkerReleaseMessage
  | StudioPhysicsParticleWorkerAdvanceEpochMessage;

export interface StudioPhysicsParticleWorkerReadyMessage {
  readonly type: "studio-physics-particle/ready";
  readonly version: typeof STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION;
  readonly epoch: number;
  readonly workerSequence: 0;
}

export interface StudioPhysicsParticleWorkerResultMessage {
  readonly type: "studio-physics-particle/result";
  readonly version: typeof STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
  readonly requestEpoch: number;
  readonly workerSequence: number;
  readonly result: StudioPhysicsParticleWorkerResult;
}

export type StudioPhysicsParticleWorkerOutboundMessage =
  | StudioPhysicsParticleWorkerReadyMessage
  | StudioPhysicsParticleWorkerResultMessage;

export type StudioPhysicsParticleWorkerRequestSnapshot =
  | Readonly<{
    ok: true;
    request: StudioPhysicsParticleWorkerWireRequest;
    inputBytes: number;
    maximumOutputBytes: number;
    residentBytes: number;
    workUnits: number;
    spawnCount: number;
    pathPointCount: number;
    connectorSegmentCount: number;
    recipeFingerprint: `sha256:${string}`;
    strokeFingerprint: `sha256:${string}`;
    flowFieldHash: `sha256:${string}` | null;
    replayFingerprint: `sha256:${string}`;
  }>
  | Readonly<{
    ok: false;
    reason: "invalid-request" | "budget-exceeded";
  }>;

export function plainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function onlyKeys(
  value: Readonly<Record<string, unknown>>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const keys = Object.keys(value);
  return required.every((key) => Object.hasOwn(value, key))
    && keys.every((key) => required.includes(key) || optional.includes(key));
}

export function positiveInteger(value: unknown): value is number {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value > 0;
}

export function nonNegativeInteger(value: unknown): value is number {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0;
}

export function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function finiteFloat32(value: unknown): value is Float32Array {
  return value instanceof Float32Array
    && value.buffer instanceof ArrayBuffer
    && value.every(Number.isFinite);
}

export function ownedUint32(value: unknown): value is Uint32Array {
  return value instanceof Uint32Array
    && value.buffer instanceof ArrayBuffer;
}

export function hashBytes(value: ArrayBufferView): `sha256:${string}` {
  return `sha256:${sha256HexPortable(
    new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
  )}`;
}

export function hashText(value: string): `sha256:${string}` {
  return `sha256:${sha256HexPortable(new TextEncoder().encode(value))}`;
}

export async function hashBytesCooperatively(
  value: ArrayBufferView,
  options: StudioPhysicsParticleWorkerSnapshotOptions,
): Promise<`sha256:${string}`> {
  assertSnapshotCurrent(options);
  const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (bytes.byteLength <= MAX_SYNCHRONOUS_HASH_BYTES) {
    return `sha256:${sha256HexPortable(bytes)}`;
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new TypeError(
      "Large particle Worker snapshots require asynchronous SHA-256",
    );
  }
  const source = bytes.buffer instanceof ArrayBuffer
    ? bytes as Uint8Array<ArrayBuffer>
    : new Uint8Array(bytes);
  const digest = await subtle.digest("SHA-256", source);
  assertSnapshotCurrent(options);
  let hex = "";
  for (const byte of new Uint8Array(digest)) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return `sha256:${hex}`;
}

function normalizedExpressionForFingerprint(
  value: unknown,
): Readonly<{
  source: "constant" | "pressure" | "speed" | "tilt";
  minimum: number;
  maximum: number;
  invert: boolean;
}> {
  const input = plainRecord(value) ? value : {};
  const source = (
    input.source === "pressure"
    || input.source === "speed"
    || input.source === "tilt"
  )
    ? input.source
    : "constant";
  return Object.freeze({
    source,
    minimum: finite(input.minimum) ? input.minimum : 1,
    maximum: finite(input.maximum) ? input.maximum : 1,
    invert: Boolean(input.invert),
  });
}

export function normalizedRecipeFingerprint(
  recipe: StudioPhysicsParticleBrushRecipe,
): `sha256:${string}` {
  const expressions = plainRecord(recipe.common.expressions)
    ? recipe.common.expressions
    : {};
  const common = Object.freeze({
    count: recipe.common.count,
    spawnSpacing: recipe.common.spawnSpacing,
    fixedTimeStepSeconds: recipe.common.fixedTimeStepSeconds,
    globalChaos: recipe.common.globalChaos,
    localChaos: recipe.common.localChaos,
    chaosSmoothing: recipe.common.chaosSmoothing,
    damping: recipe.common.damping,
    dampingJitter: recipe.common.dampingJitter,
    directionalForce: recipe.common.directionalForce,
    forceDirectionRadians: recipe.common.forceDirectionRadians,
    baseRadius: recipe.common.baseRadius,
    baseAlpha: recipe.common.baseAlpha,
    baseWeight: recipe.common.baseWeight,
    baseGlow: recipe.common.baseGlow,
    expressions: Object.freeze({
      radius: normalizedExpressionForFingerprint(expressions.radius),
      alpha: normalizedExpressionForFingerprint(expressions.alpha),
      weight: normalizedExpressionForFingerprint(expressions.weight),
      glow: normalizedExpressionForFingerprint(expressions.glow),
      force: normalizedExpressionForFingerprint(expressions.force),
      chaos: normalizedExpressionForFingerprint(expressions.chaos),
    }),
  });
  const orbital = recipe.mode === "orbital" && recipe.orbital
    ? Object.freeze({
      steps: recipe.orbital.steps,
      velocity: recipe.orbital.velocity,
      acceleration: recipe.orbital.acceleration,
      spin: recipe.orbital.spin,
      orbitRadius: recipe.orbital.orbitRadius,
      orbitRadiusJitter: recipe.orbital.orbitRadiusJitter,
    })
    : null;
  const flow = recipe.mode === "flow" && recipe.flow
    ? Object.freeze({
      lifetimeSteps: recipe.flow.lifetimeSteps,
      velocity: recipe.flow.velocity,
      positionJitter: recipe.flow.positionJitter,
      flowHeightGain: recipe.flow.flowHeightGain,
      flowTangentGain: recipe.flow.flowTangentGain,
    })
    : null;
  const springNet = recipe.mode === "spring-net" && recipe.springNet
    ? Object.freeze({
      topology: recipe.springNet.topology,
      steps: recipe.springNet.steps,
      initialRadius: recipe.springNet.initialRadius,
      stiffness: recipe.springNet.stiffness,
      springDamping: recipe.springNet.springDamping,
      restLength: recipe.springNet.restLength,
      restLengthJitter: recipe.springNet.restLengthJitter,
      emitConnectors: Boolean(recipe.springNet.emitConnectors),
      connectorAlpha: recipe.springNet.connectorAlpha ?? 0.5,
      connectorWeight: recipe.springNet.connectorWeight ?? 1,
      connectorGlow: recipe.springNet.connectorGlow ?? 0,
    })
    : null;
  return hashText(JSON.stringify({
    mode: recipe.mode,
    seed: recipe.seed,
    common,
    orbital,
    flow,
    springNet,
  }));
}

export function flowFieldFingerprint(
  flowField: StudioPhysicsParticleWorkerWireFlowField | undefined,
): `sha256:${string}` | null {
  if (!flowField) return null;
  const heightsHash = hashBytes(flowField.heights);
  return hashText(JSON.stringify({
    width: flowField.width,
    height: flowField.height,
    originX: flowField.originX,
    originY: flowField.originY,
    cellSize: flowField.cellSize,
    heightsHash,
  }));
}

export function replayFingerprintFor(
  recipeFingerprint: `sha256:${string}`,
  strokeFingerprint: `sha256:${string}`,
  flowFieldHash: `sha256:${string}` | null,
): `sha256:${string}` {
  return hashText(JSON.stringify({
    revision: 1,
    appendPolicy: "prefix-validated-fixed-station-exact",
    recipeFingerprint,
    strokeFingerprint,
    flowFieldHash,
  }));
}

export function isStandaloneOwnedBuffer(view: ArrayBufferView): view is ArrayBufferView<ArrayBuffer> {
  return view.buffer instanceof ArrayBuffer
    && view.byteOffset === 0
    && view.byteLength === view.buffer.byteLength;
}

export function canAdoptExclusiveView(view: ArrayBufferView, seen: Set<ArrayBuffer>): boolean {
  if (!isStandaloneOwnedBuffer(view) || seen.has(view.buffer)) return false;
  seen.add(view.buffer);
  return true;
}

export function ownFloat32(source: Float32Array, seen: Set<ArrayBuffer> | null): Float32Array {
  return seen && canAdoptExclusiveView(source, seen) ? source : new Float32Array(source);
}

export function ownUint32(source: Uint32Array, seen: Set<ArrayBuffer> | null): Uint32Array {
  return seen && canAdoptExclusiveView(source, seen) ? source : new Uint32Array(source);
}

export function addTransferBuffer(target: Set<ArrayBuffer>, view: ArrayBufferView): void {
  if (view.byteLength > 0 && isStandaloneOwnedBuffer(view)) target.add(view.buffer);
}

export function clonePlain(
  value: unknown,
  depth = 0,
): unknown {
  if (depth > 8) return null;
  if (
    value === null
    || typeof value === "string"
    || typeof value === "boolean"
  ) return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) {
    return value.map((entry) => clonePlain(entry, depth + 1));
  }
  if (!plainRecord(value)) return null;
  const copy: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    const cloned = clonePlain(entry, depth + 1);
    if (cloned === null && entry !== null) return null;
    copy[key] = cloned;
  }
  return copy;
}

export function snapshotRecipe(
  value: unknown,
): StudioPhysicsParticleBrushRecipe | null {
  if (
    !plainRecord(value)
    || !onlyKeys(
      value,
      ["mode", "seed", "common"],
      ["orbital", "flow", "springNet"],
    )
    || (
      value.mode !== "orbital"
      && value.mode !== "flow"
      && value.mode !== "spring-net"
    )
    || !nonNegativeInteger(value.seed)
    || value.seed > 0xffff_ffff
    || !plainRecord(value.common)
    || !onlyKeys(
      value.common,
      [
        "count",
        "spawnSpacing",
        "fixedTimeStepSeconds",
        "globalChaos",
        "localChaos",
        "chaosSmoothing",
        "damping",
        "dampingJitter",
        "directionalForce",
        "forceDirectionRadians",
        "baseRadius",
        "baseAlpha",
        "baseWeight",
        "baseGlow",
      ],
      ["expressions"],
    )
    || !positiveInteger(value.common.count)
    || value.common.count > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxParticles
    || !finite(value.common.spawnSpacing)
    || value.common.spawnSpacing <= 0
    || !finite(value.common.fixedTimeStepSeconds)
    || value.common.fixedTimeStepSeconds <= 0
  ) return null;
  for (const key of [
    "globalChaos",
    "localChaos",
    "chaosSmoothing",
    "damping",
    "dampingJitter",
    "directionalForce",
    "forceDirectionRadians",
    "baseRadius",
    "baseAlpha",
    "baseWeight",
    "baseGlow",
  ]) {
    if (!finite(value.common[key])) return null;
  }
  if (
    value.common.expressions !== undefined
    && !plainRecord(value.common.expressions)
  ) return null;
  const modeKey = value.mode === "spring-net" ? "springNet" : value.mode;
  const settings = value[modeKey];
  if (!plainRecord(settings)) return null;
  const stepValue = value.mode === "flow"
    ? settings.lifetimeSteps
    : settings.steps;
  if (
    !positiveInteger(stepValue)
    || stepValue > STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxStepsPerSpawn
  ) return null;
  const cloned = clonePlain(value);
  return plainRecord(cloned)
    ? cloned as unknown as StudioPhysicsParticleBrushRecipe
    : null;
}

export function outputBytesFor(
  spawnCount: number,
  pathPointCount: number,
  connectorSegmentCount: number,
): number {
  return spawnCount * 8 * 4
    + pathPointCount * 44
    + connectorSegmentCount * 36;
}

export function maximumArtifactPlaneBytes(
  spawnCount: number,
  pathPointCount: number,
  connectorSegmentCount: number,
): number {
  return Math.max(
    spawnCount * 8 * Float32Array.BYTES_PER_ELEMENT,
    pathPointCount * 2 * Float32Array.BYTES_PER_ELEMENT,
    pathPointCount * Uint32Array.BYTES_PER_ELEMENT,
    connectorSegmentCount * 4 * Float32Array.BYTES_PER_ELEMENT,
    connectorSegmentCount * Uint32Array.BYTES_PER_ELEMENT,
  );
}

export function springEdgeCount(
  count: number,
  recipe: StudioPhysicsParticleBrushRecipe,
): number {
  if (recipe.mode !== "spring-net" || !recipe.springNet?.emitConnectors) return 0;
  return recipe.springNet.topology === "ring" ? count : Math.max(0, count - 1);
}
