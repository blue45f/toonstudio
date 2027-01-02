import {
  COOPERATIVE_COPY_BYTES,
  STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS,
  STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
  assertSnapshotCurrent,
  nonNegativeInteger,
  onlyKeys,
  plainRecord,
  positiveInteger,
  type StudioPhysicsParticleWorkerBoundaryFailure,
  type StudioPhysicsParticleWorkerBoundaryFailureReason,
  type StudioPhysicsParticleWorkerInboundMessage,
  type StudioPhysicsParticleWorkerOutboundMessage,
  type StudioPhysicsParticleWorkerRejected,
  type StudioPhysicsParticleWorkerResult,
  type StudioPhysicsParticleWorkerResultMessage,
  type StudioPhysicsParticleWorkerSnapshotOptions,
} from "./particle-worker-protocol/protocol-types-and-primitives";
import { artifactTransfers } from "./particle-worker-protocol/protocol-artifact-snapshot";
import {
  copyReceipt,
  copyReceiptCooperatively,
} from "./particle-worker-protocol/protocol-receipt-snapshot";
import { snapshotStudioPhysicsParticleWorkerRequest } from "./particle-worker-protocol/protocol-request-snapshot";

export {
  STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS,
  STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
  STUDIO_PHYSICS_PARTICLE_WORKER_SAMPLE_STRIDE,
  type StudioPhysicsParticleWorkerAdvanceEpochMessage,
  type StudioPhysicsParticleWorkerBoundaryFailure,
  type StudioPhysicsParticleWorkerBoundaryFailureReason,
  type StudioPhysicsParticleWorkerCancelMessage,
  type StudioPhysicsParticleWorkerCancelled,
  type StudioPhysicsParticleWorkerCompleted,
  type StudioPhysicsParticleWorkerExecuteMessage,
  type StudioPhysicsParticleWorkerInboundMessage,
  type StudioPhysicsParticleWorkerOnlyReceipt,
  type StudioPhysicsParticleWorkerOutboundMessage,
  type StudioPhysicsParticleWorkerReadyMessage,
  type StudioPhysicsParticleWorkerRejected,
  type StudioPhysicsParticleWorkerReleaseMessage,
  type StudioPhysicsParticleWorkerRequestSnapshot,
  type StudioPhysicsParticleWorkerResult,
  type StudioPhysicsParticleWorkerResultMessage,
  type StudioPhysicsParticleWorkerSnapshotOptions,
  type StudioPhysicsParticleWorkerWireFlowField,
  type StudioPhysicsParticleWorkerWireRequest,
} from "./particle-worker-protocol/protocol-types-and-primitives";
export {
  packStudioPhysicsParticleWorkerSamples,
  studioPhysicsParticleWireRequestToProviderRequest,
} from "./particle-worker-protocol/protocol-stations-and-flow-field";
export {
  snapshotStudioPhysicsParticleWorkerRequest,
  snapshotStudioPhysicsParticleWorkerRequestCooperatively,
  studioPhysicsParticleWorkerRequestTransfers,
} from "./particle-worker-protocol/protocol-request-snapshot";

export async function snapshotStudioPhysicsParticleWorkerResultCooperatively(
  value: unknown,
  options: StudioPhysicsParticleWorkerSnapshotOptions = {},
): Promise<StudioPhysicsParticleWorkerResult | null> {
  assertSnapshotCurrent(options);
  if (!plainRecord(value)) return null;
  if (value.status === "completed" && onlyKeys(value, ["status", "receipt"])) {
    const receipt = await copyReceiptCooperatively(value.receipt, options);
    return receipt
      ? Object.freeze({ status: "completed" as const, receipt })
      : null;
  }
  return snapshotStudioPhysicsParticleWorkerResult(value, options);
}

function rejectionReason(
  value: unknown,
): value is StudioPhysicsParticleWorkerRejected["reason"] {
  return value === "invalid-request"
    || value === "budget-exceeded"
    || value === "append-mismatch"
    || value === "integrity-mismatch"
    || value === "epoch-mismatch"
    || value === "backpressure"
    || value === "aborted"
    || value === "disposed"
    || value === "simulation-failed"
    || value === "stale-epoch";
}

function boundaryReason(
  value: unknown,
): value is StudioPhysicsParticleWorkerBoundaryFailureReason {
  return value === "aborted"
    || value === "backpressure"
    || value === "disposed"
    || value === "execution-failed"
    || value === "invalid-message"
    || value === "invalid-result"
    || value === "operation-timeout"
    || value === "protocol-error"
    || value === "startup-timeout"
    || value === "worker-unavailable";
}

export function studioPhysicsParticleWorkerFailure(
  reason: StudioPhysicsParticleWorkerBoundaryFailureReason,
  detail: string,
  workerTerminated = false,
): StudioPhysicsParticleWorkerBoundaryFailure {
  return Object.freeze({
    status: "worker-failed",
    reason,
    detail: detail.slice(
      0,
      STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxFailureDetailCharacters,
    ),
    fallback: Object.freeze({
      kind: "studio-physics-particle-worker-only-receipt",
      execution: "dedicated-worker",
      mainThreadComputationFallback: false,
      workerTerminated,
      complete: false,
      reason,
    }),
  });
}

export function snapshotStudioPhysicsParticleWorkerResult(
  value: unknown,
  options: StudioPhysicsParticleWorkerSnapshotOptions = {},
): StudioPhysicsParticleWorkerResult | null {
  if (!plainRecord(value)) return null;
  if (value.status === "completed" && onlyKeys(value, ["status", "receipt"])) {
    const seen = options.assumeExclusiveBufferOwnership ? new Set<ArrayBuffer>() : null;
    const receipt = copyReceipt(value.receipt, seen);
    return receipt
      ? Object.freeze({ status: "completed" as const, receipt })
      : null;
  }
  if (
    value.status === "rejected"
    && onlyKeys(value, ["status", "reason"])
    && rejectionReason(value.reason)
  ) return Object.freeze({ status: "rejected", reason: value.reason });
  if (value.status === "cancelled" && onlyKeys(value, ["status"])) {
    return Object.freeze({ status: "cancelled" });
  }
  if (
    value.status === "worker-failed"
    && onlyKeys(value, ["status", "reason", "detail", "fallback"])
    && boundaryReason(value.reason)
    && typeof value.detail === "string"
    && value.detail.length
      <= STUDIO_PHYSICS_PARTICLE_WORKER_LIMITS.maxFailureDetailCharacters
    && plainRecord(value.fallback)
    && value.fallback.kind === "studio-physics-particle-worker-only-receipt"
    && value.fallback.execution === "dedicated-worker"
    && value.fallback.mainThreadComputationFallback === false
    && typeof value.fallback.workerTerminated === "boolean"
    && value.fallback.complete === false
    && value.fallback.reason === value.reason
  ) {
    return studioPhysicsParticleWorkerFailure(
      value.reason,
      value.detail,
      value.fallback.workerTerminated,
    );
  }
  return null;
}

export function snapshotStudioPhysicsParticleWorkerInboundMessage(
  value: unknown,
  options: StudioPhysicsParticleWorkerSnapshotOptions = {},
): StudioPhysicsParticleWorkerInboundMessage | null {
  if (
    !plainRecord(value)
    || value.version !== STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION
    || typeof value.type !== "string"
  ) return null;
  if (
    value.type === "studio-physics-particle/execute"
    && onlyKeys(
      value,
      ["type", "version", "requestId", "workerSequence", "request"],
    )
    && positiveInteger(value.requestId)
    && positiveInteger(value.workerSequence)
  ) {
    const snapshot = snapshotStudioPhysicsParticleWorkerRequest(
      value.request,
      options,
    );
    if (!snapshot.ok) return null;
    return Object.freeze({
      type: "studio-physics-particle/execute",
      version: STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
      requestId: value.requestId,
      workerSequence: value.workerSequence,
      request: snapshot.request,
    });
  }
  if (
    (
      value.type === "studio-physics-particle/cancel"
      || value.type === "studio-physics-particle/release"
    )
    && onlyKeys(value, ["type", "version", "requestId"])
    && positiveInteger(value.requestId)
  ) {
    return Object.freeze({
      type: value.type,
      version: STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
      requestId: value.requestId,
    });
  }
  if (
    value.type === "studio-physics-particle/advance-epoch"
    && onlyKeys(value, ["type", "version", "epoch"])
    && positiveInteger(value.epoch)
  ) {
    return Object.freeze({
      type: "studio-physics-particle/advance-epoch",
      version: STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
      epoch: value.epoch,
    });
  }
  return null;
}

export function snapshotStudioPhysicsParticleWorkerOutboundMessage(
  value: unknown,
  options: StudioPhysicsParticleWorkerSnapshotOptions = {},
): StudioPhysicsParticleWorkerOutboundMessage | null {
  if (
    !plainRecord(value)
    || value.version !== STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION
    || typeof value.type !== "string"
  ) return null;
  if (
    value.type === "studio-physics-particle/ready"
    && onlyKeys(value, ["type", "version", "epoch", "workerSequence"])
    && nonNegativeInteger(value.epoch)
    && value.workerSequence === 0
  ) {
    return Object.freeze({
      type: "studio-physics-particle/ready",
      version: STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
      epoch: value.epoch,
      workerSequence: 0,
    });
  }
  if (
    value.type === "studio-physics-particle/result"
    && onlyKeys(
      value,
      [
        "type",
        "version",
        "requestId",
        "requestEpoch",
        "workerSequence",
        "result",
      ],
    )
    && positiveInteger(value.requestId)
    && positiveInteger(value.requestEpoch)
    && positiveInteger(value.workerSequence)
  ) {
    const result = snapshotStudioPhysicsParticleWorkerResult(value.result, options);
    if (!result) return null;
    return Object.freeze({
      type: "studio-physics-particle/result",
      version: STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
      requestId: value.requestId,
      requestEpoch: value.requestEpoch,
      workerSequence: value.workerSequence,
      result,
    });
  }
  return null;
}

export async function snapshotStudioPhysicsParticleWorkerOutboundMessageCooperatively(
  value: unknown,
  options: StudioPhysicsParticleWorkerSnapshotOptions = {},
): Promise<StudioPhysicsParticleWorkerOutboundMessage | null> {
  assertSnapshotCurrent(options);
  if (
    !plainRecord(value)
    || value.version !== STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION
    || typeof value.type !== "string"
  ) return null;
  if (value.type === "studio-physics-particle/ready") {
    return snapshotStudioPhysicsParticleWorkerOutboundMessage(value, options);
  }
  if (
    value.type === "studio-physics-particle/result"
    && plainRecord(value.result)
    && value.result.status === "completed"
    && plainRecord(value.result.receipt)
    && nonNegativeInteger(value.result.receipt.outputBytes)
    && value.result.receipt.outputBytes <= COOPERATIVE_COPY_BYTES
  ) {
    return snapshotStudioPhysicsParticleWorkerOutboundMessage(value, options);
  }
  if (
    value.type === "studio-physics-particle/result"
    && onlyKeys(
      value,
      [
        "type",
        "version",
        "requestId",
        "requestEpoch",
        "workerSequence",
        "result",
      ],
    )
    && positiveInteger(value.requestId)
    && positiveInteger(value.requestEpoch)
    && positiveInteger(value.workerSequence)
  ) {
    const result =
      await snapshotStudioPhysicsParticleWorkerResultCooperatively(
        value.result,
        options,
      );
    if (!result) return null;
    return Object.freeze({
      type: "studio-physics-particle/result",
      version: STUDIO_PHYSICS_PARTICLE_WORKER_PROTOCOL_VERSION,
      requestId: value.requestId,
      requestEpoch: value.requestEpoch,
      workerSequence: value.workerSequence,
      result,
    });
  }
  return null;
}

export function studioPhysicsParticleWorkerResultTransfers(
  message: StudioPhysicsParticleWorkerResultMessage,
): Transferable[] {
  if (message.result.status !== "completed") return [];
  const artifact = message.result.receipt.artifact;
  return artifact ? artifactTransfers(artifact) : [];
}
