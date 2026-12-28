import {
  STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION,
  hasOnlyKeys,
  isNonNegativeEpoch,
  isPlainRecord,
  isPositiveEpoch,
  isRequestId,
  snapshotWeightedDeformationRequestWithLimits,
  snapshotWeightedDeformationResultWithLimits,
} from "./liquify/weighted-deformation-worker-codecs";

import type {
  StudioWeightedDeformationRequestSnapshot,
  StudioWeightedDeformationWorkerAdvanceEpochMessage,
  StudioWeightedDeformationWorkerBoundaryFailure,
  StudioWeightedDeformationWorkerBoundaryFailureReason,
  StudioWeightedDeformationWorkerCancelMessage,
  StudioWeightedDeformationWorkerExecuteMessage,
  StudioWeightedDeformationWorkerInboundMessage,
  StudioWeightedDeformationWorkerOnlyReceipt,
  StudioWeightedDeformationWorkerOutboundMessage,
  StudioWeightedDeformationWorkerReadyMessage,
  StudioWeightedDeformationWorkerRequest,
  StudioWeightedDeformationWorkerResult,
  StudioWeightedDeformationWorkerResultMessage,
} from "./liquify/weighted-deformation-worker-codecs";

export { STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION };
export type {
  StudioWeightedDeformationRequestSnapshot,
  StudioWeightedDeformationWorkerAdvanceEpochMessage,
  StudioWeightedDeformationWorkerBoundaryFailure,
  StudioWeightedDeformationWorkerBoundaryFailureReason,
  StudioWeightedDeformationWorkerCancelMessage,
  StudioWeightedDeformationWorkerExecuteMessage,
  StudioWeightedDeformationWorkerInboundMessage,
  StudioWeightedDeformationWorkerOnlyReceipt,
  StudioWeightedDeformationWorkerOutboundMessage,
  StudioWeightedDeformationWorkerReadyMessage,
  StudioWeightedDeformationWorkerRequest,
  StudioWeightedDeformationWorkerResult,
  StudioWeightedDeformationWorkerResultMessage,
};

const MEBIBYTE = 1_048_576;

/**
 * Worker transport limits are deliberately no larger than the CPU oracle
 * limits. Byte limits additionally bound structured-clone and transfer costs.
 */
export const STUDIO_WEIGHTED_DEFORMATION_WORKER_LIMITS = Object.freeze({
  maxInputBytes: 64 * MEBIBYTE,
  maxOutputBytes: 64 * MEBIBYTE,
  maxVertices: 2_000_000,
  maxSources: 128,
  maxPointsPerSource: 8_192,
  maxTotalSourcePoints: 65_536,
  maxWorkUnits: 100_000_000,
  maxIdentifierCharacters: 128,
  maxFailureDetailCharacters: 512,
} as const);

/**
 * Strictly validates plain transport data and returns owned typed arrays.
 *
 * AbortSignal is intentionally not part of the wire request. Cancellation is
 * transported as its own protocol message and enforced by Worker termination
 * in the browser client when the synchronous CPU oracle is already running.
 */
export function snapshotStudioWeightedDeformationWorkerRequest(
  value: unknown,
): StudioWeightedDeformationRequestSnapshot {
  return snapshotWeightedDeformationRequestWithLimits(
    value,
    STUDIO_WEIGHTED_DEFORMATION_WORKER_LIMITS,
  );
}

export function studioWeightedDeformationWorkerFailure(
  reason: StudioWeightedDeformationWorkerBoundaryFailureReason,
  detail: string,
): StudioWeightedDeformationWorkerBoundaryFailure {
  const boundedDetail = detail.slice(
    0,
    STUDIO_WEIGHTED_DEFORMATION_WORKER_LIMITS.maxFailureDetailCharacters,
  );
  return Object.freeze({
    status: "worker-failed",
    reason,
    detail: boundedDetail,
    fallback: Object.freeze({
      kind: "studio-weighted-deformation-worker-only",
      execution: "dedicated-worker",
      mainThreadComputationFallback: false,
      complete: false,
      reason,
    }),
  });
}

/**
 * Validates Worker output and returns newly owned typed arrays so a WorkerLike
 * implementation cannot retain mutable aliases after delivery.
 */
export function snapshotStudioWeightedDeformationWorkerResult(
  value: unknown,
): StudioWeightedDeformationWorkerResult | null {
  return snapshotWeightedDeformationResultWithLimits(
    value,
    STUDIO_WEIGHTED_DEFORMATION_WORKER_LIMITS,
    studioWeightedDeformationWorkerFailure,
  );
}

export function snapshotStudioWeightedDeformationWorkerInboundMessage(
  value: unknown,
): StudioWeightedDeformationWorkerInboundMessage | null {
  if (
    !isPlainRecord(value)
    || value.version
      !== STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION
  ) {
    return null;
  }
  if (value.type === "studio-weighted-deformation/execute") {
    if (
      !hasOnlyKeys(value, ["type", "version", "requestId", "request"])
      || !isRequestId(value.requestId)
    ) {
      return null;
    }
    const snapshot = snapshotStudioWeightedDeformationWorkerRequest(
      value.request,
    );
    return snapshot.ok
      ? Object.freeze({
          type: "studio-weighted-deformation/execute",
          version: STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION,
          requestId: value.requestId,
          request: snapshot.request,
        })
      : null;
  }
  if (value.type === "studio-weighted-deformation/cancel") {
    return (
      hasOnlyKeys(value, ["type", "version", "requestId"])
      && isRequestId(value.requestId)
    )
      ? Object.freeze({
          type: "studio-weighted-deformation/cancel",
          version: STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION,
          requestId: value.requestId,
        })
      : null;
  }
  if (value.type === "studio-weighted-deformation/advance-epoch") {
    return (
      hasOnlyKeys(value, ["type", "version", "currentEpoch"])
      && isPositiveEpoch(value.currentEpoch)
    )
      ? Object.freeze({
          type: "studio-weighted-deformation/advance-epoch",
          version: STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION,
          currentEpoch: value.currentEpoch,
        })
      : null;
  }
  return null;
}

export function isStudioWeightedDeformationWorkerInboundMessage(
  value: unknown,
): value is StudioWeightedDeformationWorkerInboundMessage {
  return snapshotStudioWeightedDeformationWorkerInboundMessage(value) !== null;
}

export function snapshotStudioWeightedDeformationWorkerOutboundMessage(
  value: unknown,
): StudioWeightedDeformationWorkerOutboundMessage | null {
  if (
    !isPlainRecord(value)
    || value.version
      !== STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION
  ) {
    return null;
  }
  if (value.type === "studio-weighted-deformation/ready") {
    return (
      hasOnlyKeys(value, ["type", "version", "currentEpoch"])
      && isNonNegativeEpoch(value.currentEpoch)
    )
      ? Object.freeze({
          type: "studio-weighted-deformation/ready",
          version: STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION,
          currentEpoch: value.currentEpoch,
        })
      : null;
  }
  if (
    value.type !== "studio-weighted-deformation/result"
    || !hasOnlyKeys(value, [
      "type",
      "version",
      "requestId",
      "requestEpoch",
      "result",
    ])
    || !isRequestId(value.requestId)
    || !isPositiveEpoch(value.requestEpoch)
  ) {
    return null;
  }
  const result = snapshotStudioWeightedDeformationWorkerResult(value.result);
  return result === null
    ? null
    : Object.freeze({
        type: "studio-weighted-deformation/result",
        version: STUDIO_WEIGHTED_DEFORMATION_WORKER_PROTOCOL_VERSION,
        requestId: value.requestId,
        requestEpoch: value.requestEpoch,
        result,
      });
}

export function isStudioWeightedDeformationWorkerOutboundMessage(
  value: unknown,
): value is StudioWeightedDeformationWorkerOutboundMessage {
  return snapshotStudioWeightedDeformationWorkerOutboundMessage(value)
    !== null;
}

function transferableBuffer(view: ArrayBufferView): ArrayBuffer | null {
  if (
    !(view.buffer instanceof ArrayBuffer)
    || view.byteOffset !== 0
    || view.byteLength !== view.buffer.byteLength
  ) {
    return null;
  }
  return view.buffer;
}

export function studioWeightedDeformationRequestTransfers(
  message: StudioWeightedDeformationWorkerExecuteMessage,
): Transferable[] {
  const buffers: ArrayBuffer[] = [];
  const append = (view: ArrayBufferView | undefined): void => {
    if (view === undefined) return;
    const buffer = transferableBuffer(view);
    if (buffer !== null) buffers.push(buffer);
  };
  append(message.request.mesh.positions);
  append(message.request.mesh.textureCoordinates);
  for (const source of message.request.sources) {
    append(source.restPoints);
    append(source.deformedPoints);
  }
  return [...new Set(buffers)];
}

export function studioWeightedDeformationResultTransfers(
  message: StudioWeightedDeformationWorkerResultMessage,
): Transferable[] {
  if (message.result.status !== "completed") return [];
  const buffers: ArrayBuffer[] = [];
  const positions = transferableBuffer(message.result.artifact.positions);
  if (positions !== null) buffers.push(positions);
  const textureCoordinates = message.result.artifact.textureCoordinates;
  if (textureCoordinates !== undefined) {
    const textureBuffer = transferableBuffer(textureCoordinates);
    if (textureBuffer !== null) buffers.push(textureBuffer);
  }
  return [...new Set(buffers)];
}
