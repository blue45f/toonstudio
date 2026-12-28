import {
  hashStudioWeightedDeformationFloat32,
  hashStudioWeightedDeformationRequest,
} from "../workspace/weighted-deformation-integrity";

import type {
  StudioWeightedDeformationArtifact,
  StudioWeightedDeformationFailureReason,
  StudioWeightedDeformationReceipt,
  StudioWeightedDeformationRequest,
  StudioWeightedDeformationResult,
  StudioWeightedDeformationSource,
} from "../workspace/weighted-deformation-provider";

export const STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION = 1 as const;

export interface StudioWeightedDeformationWorkerLimits {
  readonly maxInputBytes: number;
  readonly maxOutputBytes: number;
  readonly maxVertices: number;
  readonly maxSources: number;
  readonly maxPointsPerSource: number;
  readonly maxTotalSourcePoints: number;
  readonly maxWorkUnits: number;
  readonly maxIdentifierCharacters: number;
  readonly maxFailureDetailCharacters: number;
}

export type StudioWeightedDeformationWorkerRequest = Omit<
  StudioWeightedDeformationRequest,
  "signal"
>;

export type StudioWeightedDeformationWorkerBoundaryFailureReason =
  | "backpressure"
  | "disposed"
  | "execution-failed"
  | "invalid-message"
  | "operation-timeout"
  | "protocol-error"
  | "startup-timeout"
  | "worker-unavailable";

export interface StudioWeightedDeformationWorkerOnlyReceipt {
  readonly kind: "studio-weighted-deformation-worker-only";
  readonly execution: "dedicated-worker";
  readonly mainThreadComputationFallback: false;
  readonly complete: false;
  readonly reason: StudioWeightedDeformationWorkerBoundaryFailureReason;
}

export interface StudioWeightedDeformationWorkerBoundaryFailure {
  readonly status: "worker-failed";
  readonly reason: StudioWeightedDeformationWorkerBoundaryFailureReason;
  readonly detail: string;
  readonly fallback: StudioWeightedDeformationWorkerOnlyReceipt;
}

export type StudioWeightedDeformationWorkerResult =
  | StudioWeightedDeformationResult
  | StudioWeightedDeformationWorkerBoundaryFailure;

export interface StudioWeightedDeformationWorkerExecuteMessage {
  readonly type: "studio-weighted-deformation/execute";
  readonly version: typeof STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
  readonly request: StudioWeightedDeformationWorkerRequest;
}

export interface StudioWeightedDeformationWorkerCancelMessage {
  readonly type: "studio-weighted-deformation/cancel";
  readonly version: typeof STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
}

export interface StudioWeightedDeformationWorkerAdvanceEpochMessage {
  readonly type: "studio-weighted-deformation/advance-epoch";
  readonly version: typeof STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION;
  readonly currentEpoch: number;
}

export type StudioWeightedDeformationWorkerInboundMessage =
  | StudioWeightedDeformationWorkerExecuteMessage
  | StudioWeightedDeformationWorkerCancelMessage
  | StudioWeightedDeformationWorkerAdvanceEpochMessage;

export interface StudioWeightedDeformationWorkerReadyMessage {
  readonly type: "studio-weighted-deformation/ready";
  readonly version: typeof STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION;
  readonly currentEpoch: number;
}

export interface StudioWeightedDeformationWorkerResultMessage {
  readonly type: "studio-weighted-deformation/result";
  readonly version: typeof STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION;
  readonly requestId: number;
  readonly requestEpoch: number;
  readonly result: StudioWeightedDeformationWorkerResult;
}

export type StudioWeightedDeformationWorkerOutboundMessage =
  | StudioWeightedDeformationWorkerReadyMessage
  | StudioWeightedDeformationWorkerResultMessage;

export type StudioWeightedDeformationRequestSnapshot =
  | Readonly<{
      ok: true;
      request: StudioWeightedDeformationWorkerRequest;
      inputBytes: number;
      maximumOutputBytes: number;
      workUnits: number;
      requestSha256: `sha256:${string}`;
      textureCoordinatesSha256: `sha256:${string}` | null;
    }>
  | Readonly<{
      ok: false;
      reason: "invalid-request" | "budget-exceeded";
    }>;

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function hasOnlyKeys(
  value: Readonly<Record<string, unknown>>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const keys = Object.keys(value);
  return (
    required.every((key) => Object.hasOwn(value, key))
    && keys.every(
      (key) => required.includes(key) || optional.includes(key),
    )
  );
}

export function isPositiveEpoch(value: unknown): value is number {
  return (
    typeof value === "number"
    && Number.isSafeInteger(value)
    && value > 0
  );
}

export function isNonNegativeEpoch(value: unknown): value is number {
  return (
    typeof value === "number"
    && Number.isSafeInteger(value)
    && value >= 0
  );
}

export function isRequestId(value: unknown): value is number {
  return isPositiveEpoch(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isFiniteFloat32Array(value: unknown): value is Float32Array {
  return (
    value instanceof Float32Array
    && value.buffer instanceof ArrayBuffer
    && value.every((component) => Number.isFinite(component))
  );
}

function addBytes(total: number, addition: number): number | null {
  const next = total + addition;
  return Number.isSafeInteger(next) ? next : null;
}

function sourceSegmentCount(
  pointCount: number,
  closed: boolean,
): number {
  if (pointCount === 1) return 1;
  return pointCount - 1 + (closed ? 1 : 0);
}

function copySource(
  value: unknown,
  dimension: 2 | 3,
  ids: Set<string>,
  limits: StudioWeightedDeformationWorkerLimits,
): Readonly<{
  source: StudioWeightedDeformationSource;
  pointCount: number;
  segmentCount: number;
  bytes: number;
}> | "invalid-request" | "budget-exceeded" {
  if (
    !isPlainRecord(value)
    || !hasOnlyKeys(value, [
      "id",
      "dimension",
      "restPoints",
      "deformedPoints",
      "closed",
      "radius",
      "falloff",
      "strength",
    ])
    || typeof value.id !== "string"
    || value.id.length === 0
    || value.id.length > limits.maxIdentifierCharacters
    || ids.has(value.id)
    || value.dimension !== dimension
    || !isFiniteFloat32Array(value.restPoints)
    || !isFiniteFloat32Array(value.deformedPoints)
    || value.restPoints.length === 0
    || value.restPoints.length !== value.deformedPoints.length
    || value.restPoints.length % dimension !== 0
    || typeof value.closed !== "boolean"
    || !isFiniteNumber(value.radius)
    || value.radius <= 0
    || !isFiniteNumber(value.falloff)
    || value.falloff < 0.125
    || value.falloff > 32
    || !isFiniteNumber(value.strength)
    || value.strength < 0
    || value.strength > 8
  ) {
    return "invalid-request";
  }
  const pointCount = value.restPoints.length / dimension;
  if (
    pointCount > limits.maxPointsPerSource
    || (value.closed && pointCount < 3)
  ) {
    return "budget-exceeded";
  }
  ids.add(value.id);
  const restPoints = new Float32Array(value.restPoints);
  const deformedPoints = new Float32Array(value.deformedPoints);
  return Object.freeze({
    source: Object.freeze({
      id: value.id,
      dimension,
      restPoints,
      deformedPoints,
      closed: value.closed,
      radius: value.radius,
      falloff: value.falloff,
      strength: value.strength,
    }),
    pointCount,
    segmentCount: sourceSegmentCount(pointCount, value.closed),
    bytes: restPoints.byteLength + deformedPoints.byteLength,
  });
}

export function snapshotWeightedDeformationRequestWithLimits(
  value: unknown,
  limits: StudioWeightedDeformationWorkerLimits,
): StudioWeightedDeformationRequestSnapshot {
  if (
    !isPlainRecord(value)
    || !hasOnlyKeys(
      value,
      ["requestEpoch", "currentEpoch", "mesh", "sources"],
      ["maximumWorkUnits"],
    )
    || !isPositiveEpoch(value.requestEpoch)
    || !isPositiveEpoch(value.currentEpoch)
    || (
      value.maximumWorkUnits !== undefined
      && (
        !isPositiveEpoch(value.maximumWorkUnits)
        || value.maximumWorkUnits > limits.maxWorkUnits
      )
    )
    || !isPlainRecord(value.mesh)
    || !hasOnlyKeys(
      value.mesh,
      ["dimension", "positions"],
      ["textureCoordinates"],
    )
    || (value.mesh.dimension !== 2 && value.mesh.dimension !== 3)
    || !(value.mesh.positions instanceof Float32Array)
    || !(value.mesh.positions.buffer instanceof ArrayBuffer)
    || value.mesh.positions.length === 0
    || value.mesh.positions.length % value.mesh.dimension !== 0
    || value.mesh.positions.length / value.mesh.dimension > limits.maxVertices
    || value.mesh.positions.byteLength > limits.maxInputBytes
    || !value.mesh.positions.every((component) => Number.isFinite(component))
    || !Array.isArray(value.sources)
    || value.sources.length === 0
  ) {
    return Object.freeze({ ok: false, reason: "invalid-request" });
  }
  if (value.sources.length > limits.maxSources) {
    return Object.freeze({ ok: false, reason: "budget-exceeded" });
  }

  const dimension = value.mesh.dimension;
  const vertexCount = value.mesh.positions.length / dimension;
  const positions = new Float32Array(value.mesh.positions);
  let textureCoordinates: Float32Array | undefined;
  if (value.mesh.textureCoordinates !== undefined) {
    if (
      !isFiniteFloat32Array(value.mesh.textureCoordinates)
      || value.mesh.textureCoordinates.length !== vertexCount * 2
    ) {
      return Object.freeze({ ok: false, reason: "invalid-request" });
    }
    textureCoordinates = new Float32Array(value.mesh.textureCoordinates);
  }

  const ids = new Set<string>();
  const sources: StudioWeightedDeformationSource[] = [];
  let totalSourcePoints = 0;
  let totalSegments = 0;
  let inputBytes = positions.byteLength
    + (textureCoordinates?.byteLength ?? 0);
  for (const candidate of value.sources) {
    const copied = copySource(candidate, dimension, ids, limits);
    if (typeof copied === "string") {
      return Object.freeze({ ok: false, reason: copied });
    }
    totalSourcePoints += copied.pointCount;
    totalSegments += copied.segmentCount;
    const nextBytes = addBytes(inputBytes, copied.bytes);
    if (nextBytes === null) {
      return Object.freeze({ ok: false, reason: "budget-exceeded" });
    }
    inputBytes = nextBytes;
    sources.push(copied.source);
  }
  if (
    totalSourcePoints > limits.maxTotalSourcePoints
    || inputBytes > limits.maxInputBytes
  ) {
    return Object.freeze({ ok: false, reason: "budget-exceeded" });
  }
  const workUnits = vertexCount * totalSegments;
  const maximumWorkUnits = value.maximumWorkUnits ?? limits.maxWorkUnits;
  if (
    !Number.isSafeInteger(workUnits)
    || workUnits > maximumWorkUnits
    || workUnits > limits.maxWorkUnits
  ) {
    return Object.freeze({ ok: false, reason: "budget-exceeded" });
  }
  const maximumOutputBytes = positions.byteLength
    + (textureCoordinates?.byteLength ?? 0);
  if (maximumOutputBytes > limits.maxOutputBytes) {
    return Object.freeze({ ok: false, reason: "budget-exceeded" });
  }

  const request: StudioWeightedDeformationWorkerRequest = Object.freeze({
    requestEpoch: value.requestEpoch,
    currentEpoch: value.currentEpoch,
    mesh: Object.freeze({
      dimension,
      positions,
      ...(textureCoordinates === undefined
        ? {}
        : { textureCoordinates }),
    }),
    sources: Object.freeze(sources),
    ...(value.maximumWorkUnits === undefined
      ? {}
      : { maximumWorkUnits: value.maximumWorkUnits }),
  });
  return Object.freeze({
    ok: true,
    request,
    inputBytes,
    maximumOutputBytes,
    workUnits,
    requestSha256: hashStudioWeightedDeformationRequest(request),
    textureCoordinatesSha256: textureCoordinates
      ? hashStudioWeightedDeformationFloat32(textureCoordinates)
      : null,
  });
}

function isWorkerFailureReason(
  value: unknown,
): value is StudioWeightedDeformationWorkerBoundaryFailureReason {
  return (
    value === "backpressure"
    || value === "disposed"
    || value === "execution-failed"
    || value === "invalid-message"
    || value === "operation-timeout"
    || value === "protocol-error"
    || value === "startup-timeout"
    || value === "worker-unavailable"
  );
}

function copyWorkerFailure(
  value: unknown,
  limits: StudioWeightedDeformationWorkerLimits,
  createFailure: (
    reason: StudioWeightedDeformationWorkerBoundaryFailureReason,
    detail: string,
  ) => StudioWeightedDeformationWorkerBoundaryFailure,
): StudioWeightedDeformationWorkerBoundaryFailure | null {
  if (
    !isPlainRecord(value)
    || !hasOnlyKeys(value, ["status", "reason", "detail", "fallback"])
    || value.status !== "worker-failed"
    || !isWorkerFailureReason(value.reason)
    || typeof value.detail !== "string"
    || value.detail.length > limits.maxFailureDetailCharacters
    || !isPlainRecord(value.fallback)
    || !hasOnlyKeys(value.fallback, [
      "kind",
      "execution",
      "mainThreadComputationFallback",
      "complete",
      "reason",
    ])
    || value.fallback.kind
      !== "studio-weighted-deformation-worker-only"
    || value.fallback.execution !== "dedicated-worker"
    || value.fallback.mainThreadComputationFallback !== false
    || value.fallback.complete !== false
    || value.fallback.reason !== value.reason
  ) {
    return null;
  }
  return createFailure(value.reason, value.detail);
}

function isProviderFailureReason(
  value: unknown,
): value is StudioWeightedDeformationFailureReason {
  return (
    value === "invalid-request"
    || value === "budget-exceeded"
    || value === "stale-epoch"
  );
}

function copyReceipt(
  value: unknown,
  vertexCount: number,
  limits: StudioWeightedDeformationWorkerLimits,
): StudioWeightedDeformationReceipt | null {
  if (
    !isPlainRecord(value)
    || !hasOnlyKeys(value, [
      "kind",
      "version",
      "backend",
      "algorithm",
      "vertexCount",
      "sourceCount",
      "sourcePointCount",
      "workUnits",
      "influencedVertices",
      "untouchedVertices",
      "maximumDisplacement",
      "textureCoordinatePolicy",
      "requestSha256",
      "positionsSha256",
      "textureCoordinatesSha256",
      "complete",
    ])
    || value.kind !== "studio-weighted-deformation-receipt"
    || value.version !== 1
    || value.backend !== "cpu-f32-oracle"
    || value.algorithm !== "normalized-compact-distance-polyline-v1"
    || value.vertexCount !== vertexCount
    || !Number.isSafeInteger(value.sourceCount)
    || (value.sourceCount as number) <= 0
    || (value.sourceCount as number) > limits.maxSources
    || !Number.isSafeInteger(value.sourcePointCount)
    || (value.sourcePointCount as number) <= 0
    || (value.sourcePointCount as number) > limits.maxTotalSourcePoints
    || !Number.isSafeInteger(value.workUnits)
    || (value.workUnits as number) <= 0
    || (value.workUnits as number) > limits.maxWorkUnits
    || !Number.isSafeInteger(value.influencedVertices)
    || (value.influencedVertices as number) < 0
    || !Number.isSafeInteger(value.untouchedVertices)
    || (value.untouchedVertices as number) < 0
    || (value.influencedVertices as number)
      + (value.untouchedVertices as number) !== vertexCount
    || !isFiniteNumber(value.maximumDisplacement)
    || value.maximumDisplacement < 0
    || value.textureCoordinatePolicy !== "copied-unchanged"
    || typeof value.requestSha256 !== "string"
    || !/^sha256:[0-9a-f]{64}$/u.test(value.requestSha256)
    || typeof value.positionsSha256 !== "string"
    || !/^sha256:[0-9a-f]{64}$/u.test(value.positionsSha256)
    || !(
      value.textureCoordinatesSha256 === null
      || (
        typeof value.textureCoordinatesSha256 === "string"
        && /^sha256:[0-9a-f]{64}$/u.test(
          value.textureCoordinatesSha256,
        )
      )
    )
    || value.complete !== true
  ) {
    return null;
  }
  return Object.freeze({
    kind: "studio-weighted-deformation-receipt",
    version: 1,
    backend: "cpu-f32-oracle",
    algorithm: "normalized-compact-distance-polyline-v1",
    vertexCount,
    sourceCount: value.sourceCount as number,
    sourcePointCount: value.sourcePointCount as number,
    workUnits: value.workUnits as number,
    influencedVertices: value.influencedVertices as number,
    untouchedVertices: value.untouchedVertices as number,
    maximumDisplacement: value.maximumDisplacement,
    textureCoordinatePolicy: "copied-unchanged",
    requestSha256: value.requestSha256 as `sha256:${string}`,
    positionsSha256: value.positionsSha256 as `sha256:${string}`,
    textureCoordinatesSha256:
      value.textureCoordinatesSha256 as `sha256:${string}` | null,
    complete: true,
  });
}

function copyCompletedResult(
  value: Readonly<Record<string, unknown>>,
  limits: StudioWeightedDeformationWorkerLimits,
): StudioWeightedDeformationResult | null {
  if (
    !hasOnlyKeys(value, ["status", "artifact"])
    || value.status !== "completed"
    || !isPlainRecord(value.artifact)
    || !hasOnlyKeys(
      value.artifact,
      ["kind", "version", "dimension", "positions", "receipt"],
      ["textureCoordinates"],
    )
    || value.artifact.kind !== "studio-weighted-deformation-artifact"
    || value.artifact.version !== 1
    || (
      value.artifact.dimension !== 2
      && value.artifact.dimension !== 3
    )
    || !isFiniteFloat32Array(value.artifact.positions)
    || value.artifact.positions.length === 0
    || value.artifact.positions.length % value.artifact.dimension !== 0
  ) {
    return null;
  }
  const dimension = value.artifact.dimension;
  const positions = new Float32Array(value.artifact.positions);
  const vertexCount = positions.length / dimension;
  if (vertexCount > limits.maxVertices) {
    return null;
  }
  let textureCoordinates: Float32Array | undefined;
  if (value.artifact.textureCoordinates !== undefined) {
    if (
      !isFiniteFloat32Array(value.artifact.textureCoordinates)
      || value.artifact.textureCoordinates.length !== vertexCount * 2
    ) {
      return null;
    }
    textureCoordinates = new Float32Array(
      value.artifact.textureCoordinates,
    );
  }
  const outputBytes = positions.byteLength
    + (textureCoordinates?.byteLength ?? 0);
  if (outputBytes > limits.maxOutputBytes) {
    return null;
  }
  const receipt = copyReceipt(value.artifact.receipt, vertexCount, limits);
  if (receipt === null) return null;
  if (
    receipt.positionsSha256
      !== hashStudioWeightedDeformationFloat32(positions)
    || receipt.textureCoordinatesSha256
      !== (
        textureCoordinates
          ? hashStudioWeightedDeformationFloat32(textureCoordinates)
          : null
      )
  ) return null;
  const artifact: StudioWeightedDeformationArtifact = Object.freeze({
    kind: "studio-weighted-deformation-artifact",
    version: 1,
    dimension,
    positions,
    ...(textureCoordinates === undefined ? {} : { textureCoordinates }),
    receipt,
  });
  return Object.freeze({ status: "completed", artifact });
}

export function snapshotWeightedDeformationResultWithLimits(
  value: unknown,
  limits: StudioWeightedDeformationWorkerLimits,
  createFailure: (
    reason: StudioWeightedDeformationWorkerBoundaryFailureReason,
    detail: string,
  ) => StudioWeightedDeformationWorkerBoundaryFailure,
): StudioWeightedDeformationWorkerResult | null {
  if (!isPlainRecord(value) || typeof value.status !== "string") return null;
  if (value.status === "completed") return copyCompletedResult(value, limits);
  if (
    value.status === "cancelled"
    && hasOnlyKeys(value, ["status"])
  ) {
    return Object.freeze({ status: "cancelled" });
  }
  if (
    value.status === "rejected"
    && hasOnlyKeys(value, ["status", "reason"])
    && isProviderFailureReason(value.reason)
  ) {
    return Object.freeze({
      status: "rejected",
      reason: value.reason,
    });
  }
  if (value.status === "worker-failed") {
    return copyWorkerFailure(value, limits, createFailure);
  }
  return null;
}
