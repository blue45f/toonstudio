/**
 * Result admission and main-realm verification helpers for
 * `studio-layer-lift-compose-worker-client.ts`.
 */

import { sha256HexPortable } from "../studio-sha256";

import {
  verifyStudioLayerLiftArtifactPairReceipt,
  type StudioLayerLiftTrustedArtifactPair,
} from "./studio-layer-lift-artifact";
import type {
  StudioLayerLiftComposeWorkerResult,
} from "./studio-layer-lift-compose-worker-protocol";
import {
  isTrustedStudioLayerLiftCompositionReceipt,
  parseStudioLayerLiftCompositionReceipt,
  type StudioLayerLiftCompositionReceipt,
} from "./studio-layer-lift-composition-receipt";
import {
  STUDIO_LAYER_LIFT_COMPOSITOR_ALGORITHM,
  STUDIO_LAYER_LIFT_COMPOSITOR_ID,
  STUDIO_LAYER_LIFT_COMPOSITOR_VERSION,
  calculateStudioLayerLiftCompositorParitySha256,
  type StudioLayerLiftCompositorDiagnostics,
  type StudioLayerLiftCompositorMask,
  type StudioLayerLiftCompositorOwnedInput,
  type StudioLayerLiftCompositorPlane,
} from "./studio-layer-lift-compositor";
import type {
  StudioSceneLayerLiftSha256,
} from "./studio-layer-lift-contract";

export type StudioLayerLiftComposeWorkerClientErrorCode =
  | "aborted"
  | "artifact-invalid"
  | "budget-exceeded"
  | "encode-failed"
  | "encode-unavailable"
  | "invalid-request"
  | "provenance-mismatch"
  | "worker-disposed"
  | "worker-post-failed"
  | "worker-protocol"
  | "worker-runtime"
  | "worker-timeout"
  | "worker-unavailable";

export class StudioLayerLiftComposeWorkerClientError extends Error {
  constructor(
    readonly code: StudioLayerLiftComposeWorkerClientErrorCode,
    message: string,
  ) {
    super(message);
    this.name = code === "aborted"
      ? "AbortError"
      : "StudioLayerLiftComposeWorkerClientError";
  }
}

export interface StudioLayerLiftTrustedWorkerComposition {
  readonly requestId: string;
  readonly sourceId: string;
  readonly width: number;
  readonly height: number;
  readonly backgroundRgba: StudioLayerLiftCompositorPlane;
  readonly foregroundRgba: StudioLayerLiftCompositorPlane;
  readonly removalMask: StudioLayerLiftCompositorMask;
  readonly diagnostics: StudioLayerLiftCompositorDiagnostics;
  readonly artifacts: StudioLayerLiftTrustedArtifactPair;
  readonly compositionReceipt: StudioLayerLiftCompositionReceipt;
}

const TRUSTED_WORKER_RESULTS = new WeakSet<object>();

export function isStudioLayerLiftTrustedWorkerComposition(
  value: unknown,
): value is StudioLayerLiftTrustedWorkerComposition {
  return (
    typeof value === "object"
    && value !== null
    && TRUSTED_WORKER_RESULTS.has(value)
  );
}

function hashBytes(
  bytes: Uint8Array<ArrayBuffer> | Uint8ClampedArray<ArrayBuffer>,
): StudioSceneLayerLiftSha256 {
  return `sha256:${sha256HexPortable(new Uint8Array(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  ))}`;
}

function sameProviderLayers(
  authority: StudioLayerLiftCompositorOwnedInput,
  receipt: StudioLayerLiftCompositionReceipt,
): boolean {
  if (authority.providerLayers.length !== receipt.providerLayers.length) {
    return false;
  }
  return authority.providerLayers.every((expected, index) => {
    const actual = receipt.providerLayers[index];
    return (
      actual?.layerId === expected.layerId
      && actual.role === expected.role
      && actual.order === expected.order
      && actual.rgba.sha256 === expected.rgbaSha256
      && actual.mask.sha256 === expected.maskSha256
    );
  });
}

function hasExpectedContributorPartition(
  authority: StudioLayerLiftCompositorOwnedInput,
  receipt: StudioLayerLiftCompositionReceipt,
): boolean {
  const expectedBackground = authority.providerLayers
    .filter((layer) => layer.layerId !== authority.foregroundLayerId)
    .map((layer) => layer.layerId);
  const actualBackground = receipt.background.contributorLayerIds;
  const actualForeground = receipt.foreground.contributorLayerIds;
  return (
    actualForeground.length === 1
    && actualForeground[0] === authority.foregroundLayerId
    && actualBackground.length === expectedBackground.length
    && expectedBackground.every(
      (layerId, index) => actualBackground[index] === layerId,
    )
  );
}

function plane(
  bytes: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
  expectedSha256: StudioSceneLayerLiftSha256,
): StudioLayerLiftCompositorPlane {
  if (hashBytes(bytes) !== expectedSha256) {
    throw new StudioLayerLiftComposeWorkerClientError(
      "worker-protocol",
      "Layer Lift Worker RGBA hash does not match its diagnostics.",
    );
  }
  return Object.freeze({
    width,
    height,
    byteLength: bytes.byteLength,
    sha256: expectedSha256,
    bytes,
  });
}

function maskPlane(
  bytes: Uint8Array<ArrayBuffer>,
  width: number,
  height: number,
  expectedSha256: StudioSceneLayerLiftSha256,
): StudioLayerLiftCompositorMask {
  if (hashBytes(bytes) !== expectedSha256) {
    throw new StudioLayerLiftComposeWorkerClientError(
      "worker-protocol",
      "Layer Lift Worker mask hash does not match its diagnostics.",
    );
  }
  return Object.freeze({
    width,
    height,
    byteLength: bytes.byteLength,
    sha256: expectedSha256,
    bytes,
  });
}

export async function admitWorkerResult(
  response: StudioLayerLiftComposeWorkerResult,
  authority: StudioLayerLiftCompositorOwnedInput,
): Promise<StudioLayerLiftTrustedWorkerComposition> {
  if (
    response.requestId !== authority.requestId
    || response.sourceId !== authority.sourceId
    || response.width !== authority.width
    || response.height !== authority.height
    || response.backgroundOutputId !== authority.backgroundOutputId
    || response.foregroundOutputId !== authority.foregroundOutputId
  ) {
    throw new StudioLayerLiftComposeWorkerClientError(
      "provenance-mismatch",
      "Layer Lift Worker result belongs to another source authority.",
    );
  }
  // Snapshot every transferred buffer before the first asynchronous SHA-256
  // verification. Host shims cannot race a same-length mutation into the later
  // live/commit result.
  const backgroundRgbaBytes = new Uint8ClampedArray(
    ArrayBuffer.prototype.slice.call(response.backgroundRgbaBuffer, 0),
  );
  const foregroundRgbaBytes = new Uint8ClampedArray(
    ArrayBuffer.prototype.slice.call(response.foregroundRgbaBuffer, 0),
  );
  const removalMaskBytes = new Uint8Array(
    ArrayBuffer.prototype.slice.call(response.removalMaskBuffer, 0),
  );
  const backgroundPngBytes = ArrayBuffer.prototype.slice.call(
    response.backgroundPngBuffer,
    0,
  ) as ArrayBuffer;
  const foregroundPngBytes = ArrayBuffer.prototype.slice.call(
    response.foregroundPngBuffer,
    0,
  ) as ArrayBuffer;
  const diagnostics = Object.freeze({ ...response.diagnostics });

  if (
    diagnostics.algorithm !== STUDIO_LAYER_LIFT_COMPOSITOR_ALGORITHM
    || diagnostics.sourceRgbaSha256 !== authority.sourceSha256
    || diagnostics.foregroundMaskSha256 !== authority.foregroundMaskSha256
    || diagnostics.fillTilePixels !== authority.fillTilePixels
    || hashBytes(removalMaskBytes) !== authority.foregroundMaskSha256
  ) {
    throw new StudioLayerLiftComposeWorkerClientError(
      "provenance-mismatch",
      "Layer Lift Worker diagnostics do not match the admitted source authority.",
    );
  }

  const backgroundRgba = plane(
    backgroundRgbaBytes,
    authority.width,
    authority.height,
    diagnostics.backgroundRgbaSha256,
  );
  const foregroundRgba = plane(
    foregroundRgbaBytes,
    authority.width,
    authority.height,
    diagnostics.foregroundRgbaSha256,
  );
  const removalMask = maskPlane(
    removalMaskBytes,
    authority.width,
    authority.height,
    diagnostics.foregroundMaskSha256,
  );
  const expectedParity = calculateStudioLayerLiftCompositorParitySha256(
    authority,
    backgroundRgba.sha256,
    foregroundRgba.sha256,
  );
  if (diagnostics.paritySha256 !== expectedParity) {
    throw new StudioLayerLiftComposeWorkerClientError(
      "provenance-mismatch",
      "Layer Lift Worker live/commit parity authority is invalid.",
    );
  }

  const parsedComposition = parseStudioLayerLiftCompositionReceipt(
    response.compositionReceipt,
  );
  if (
    !parsedComposition.ok
    || !isTrustedStudioLayerLiftCompositionReceipt(parsedComposition.value)
  ) {
    throw new StudioLayerLiftComposeWorkerClientError(
      "provenance-mismatch",
      "Layer Lift Worker composition receipt is invalid.",
    );
  }
  const compositionReceipt = parsedComposition.value;
  if (
    compositionReceipt.requestId !== authority.requestId
    || compositionReceipt.sourceSha256 !== authority.sourceSha256
    || compositionReceipt.providerReceiptSha256
      !== authority.providerReceiptSha256
    || compositionReceipt.compositor.id !== STUDIO_LAYER_LIFT_COMPOSITOR_ID
    || compositionReceipt.compositor.version
      !== STUDIO_LAYER_LIFT_COMPOSITOR_VERSION
    || !sameProviderLayers(authority, compositionReceipt)
    || !hasExpectedContributorPartition(authority, compositionReceipt)
  ) {
    throw new StudioLayerLiftComposeWorkerClientError(
      "provenance-mismatch",
      "Layer Lift Worker composition receipt belongs to another authority.",
    );
  }

  let artifacts: StudioLayerLiftTrustedArtifactPair;
  try {
    artifacts = await verifyStudioLayerLiftArtifactPairReceipt({
      requestId: authority.requestId,
      sourceId: authority.sourceId,
      sourceWidth: authority.width,
      sourceHeight: authority.height,
      backgroundOutputId: authority.backgroundOutputId,
      foregroundOutputId: authority.foregroundOutputId,
      receipt: response.artifactReceipt,
      backgroundBytes: backgroundPngBytes,
      foregroundBytes: foregroundPngBytes,
    });
  } catch {
    throw new StudioLayerLiftComposeWorkerClientError(
      "artifact-invalid",
      "Layer Lift Worker PNG artifacts failed main-realm verification.",
    );
  }
  if (
    compositionReceipt.background.outputId
      !== authority.backgroundOutputId
    || compositionReceipt.foreground.outputId
      !== authority.foregroundOutputId
    || compositionReceipt.background.artifactSha256
      !== artifacts.background.sha256
    || compositionReceipt.foreground.artifactSha256
      !== artifacts.foreground.sha256
  ) {
    throw new StudioLayerLiftComposeWorkerClientError(
      "provenance-mismatch",
      "Layer Lift PNG artifacts are not bound to the composition receipt.",
    );
  }

  const result: StudioLayerLiftTrustedWorkerComposition = Object.freeze({
    requestId: authority.requestId,
    sourceId: authority.sourceId,
    width: authority.width,
    height: authority.height,
    backgroundRgba,
    foregroundRgba,
    removalMask,
    diagnostics,
    artifacts,
    compositionReceipt,
  });
  TRUSTED_WORKER_RESULTS.add(result);
  return result;
}
