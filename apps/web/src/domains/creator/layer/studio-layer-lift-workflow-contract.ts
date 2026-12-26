/**
 * Types and bounded PNG data-URL encoding helpers for the layer-lift workflow.
 */

import { STUDIO_LAYER_LIFT_ARTIFACT_MAX_COMPRESSED_BYTES } from "./studio-layer-lift-artifact";

import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { StudioLayerLiftAvailabilityInput } from "./studio-layer-lift-availability";
import type { StudioLayerLiftTrustedWorkerComposition } from "./studio-layer-lift-compose-worker-client";
import type {
  StudioLayerLiftCompositorInput,
  StudioLayerLiftTrustedComposition,
} from "./studio-layer-lift-compositor";
import type {
  StudioSceneLayerLiftRequest,
  StudioSceneLayerLiftSuccess,
} from "./studio-layer-lift-contract";
import type { StudioLayerLiftLocalForegroundAnalyzeOptions } from "./studio-layer-lift-local-provider";
import type {
  StudioLayerLiftOperationCurrentState,
  StudioLayerLiftOperationRegistry,
  StudioLayerLiftOperationStaleReason,
  StudioLayerLiftOperationTicket,
} from "./studio-layer-lift-operation-context";
import type {
  CreateStudioLayerLiftSourceSnapshotInput,
  StudioLayerLiftSourceSnapshotResult,
  StudioLayerLiftSourceSnapshotRuntime,
  StudioLayerLiftSourceSnapshotSuccess,
} from "./studio-layer-lift-source-snapshot";

export type TrustedWorkflowComposition =
  | StudioLayerLiftTrustedComposition
  | StudioLayerLiftTrustedWorkerComposition;

export interface StudioLayerLiftWorkflowProvider {
  analyze(
    request: unknown,
    options?: StudioLayerLiftLocalForegroundAnalyzeOptions,
  ): Promise<unknown>;
}

/**
 * Both the Worker client and a thin wrapper around the direct compositor fit
 * this seam. Production should prefer the Worker client.
 */
export interface StudioLayerLiftWorkflowCompositor {
  run(
    input: StudioLayerLiftCompositorInput,
    options?: Readonly<{
      readonly signal?: AbortSignal;
      readonly timeoutMs?: number;
    }>,
  ): Promise<unknown>;
}

export interface AnalyzeStudioLayerLiftWorkflowInput {
  readonly registry: StudioLayerLiftOperationRegistry;
  readonly mutationTicket: StudioEditorMutationTicket;
  readonly pageId: string;
  readonly masterEditMode: boolean;
  readonly availability: StudioLayerLiftAvailabilityInput;
  readonly readAvailability?: () => StudioLayerLiftAvailabilityInput;
  readonly readCurrent: () => StudioLayerLiftOperationCurrentState;
  readonly requestId: string;
  readonly backgroundOutputId: string;
  readonly foregroundOutputId: string;
  readonly provider: StudioLayerLiftWorkflowProvider;
  readonly compositor: StudioLayerLiftWorkflowCompositor;
  /**
   * Foreground role the provider is asked for. Defaults to "character"
   * (the person/character beta); the general-subject ONNX profile binds
   * "foreground" instead, which the result parsers downstream already
   * accept alongside "character".
   */
  readonly foregroundRole?: "character" | "foreground";
  readonly providerOptions?: Omit<
    StudioLayerLiftLocalForegroundAnalyzeOptions,
    "signal"
  >;
  readonly compositorTimeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly snapshotRuntime?: Partial<StudioLayerLiftSourceSnapshotRuntime>;
  /** Test seam; product code should use the default browser snapshot adapter. */
  readonly createSnapshot?: (
    input: CreateStudioLayerLiftSourceSnapshotInput,
  ) => Promise<StudioLayerLiftSourceSnapshotResult>;
}

export type StudioLayerLiftWorkflowFailureCode =
  | "aborted"
  | "compositor-failed"
  | "compositor-rejected"
  | "operation-rejected"
  | "provider-failed"
  | "provider-rejected"
  | "request-rejected"
  | "saved-work-unsupported"
  | "snapshot-failed"
  | "stale"
  | "timeout";

export type StudioLayerLiftWorkflowPhase =
  | "availability"
  | "snapshot"
  | "request"
  | "operation"
  | "provider"
  | "compositor";

export interface StudioLayerLiftWorkflowFailure {
  readonly ok: false;
  readonly phase: StudioLayerLiftWorkflowPhase;
  readonly code: StudioLayerLiftWorkflowFailureCode;
  readonly message: string;
  readonly detail: string;
  readonly staleReason?: StudioLayerLiftOperationStaleReason;
}

export interface StudioLayerLiftWorkflowPreview {
  readonly width: number;
  readonly height: number;
  /** UI-owned copies; correction/preview rendering cannot corrupt final authority. */
  readonly sourceRgba: Uint8ClampedArray<ArrayBuffer>;
  readonly backgroundRgba: Uint8ClampedArray<ArrayBuffer>;
  readonly foregroundRgba: Uint8ClampedArray<ArrayBuffer>;
  readonly maskAlpha: Uint8Array<ArrayBuffer>;
  readonly confidenceScore: number;
  readonly confidenceBand: StudioSceneLayerLiftSuccess["confidence"]["band"];
  readonly backgroundRepair: Readonly<{
    readonly mode: "bounded-tile-fill-beta";
    readonly selectedPixelCount: number;
    readonly partialPixelCount: number;
    readonly transparentSelectedPixelCount: number;
  }>;
  readonly diagnostics: StudioSceneLayerLiftSuccess["diagnostics"];
}

export interface StudioLayerLiftWorkflowSession {
  readonly ticket: StudioLayerLiftOperationTicket;
  readonly request: StudioSceneLayerLiftRequest;
  readonly providerResult: StudioSceneLayerLiftSuccess;
  readonly artifacts: TrustedWorkflowComposition["artifacts"];
  readonly compositionReceipt: TrustedWorkflowComposition["compositionReceipt"];
  readonly sourceSnapshot: StudioLayerLiftSourceSnapshotSuccess;
  readonly preview: StudioLayerLiftWorkflowPreview;
}

export interface StudioLayerLiftWorkflowSuccess {
  readonly ok: true;
  readonly session: StudioLayerLiftWorkflowSession;
}

export type StudioLayerLiftWorkflowResult =
  | StudioLayerLiftWorkflowSuccess
  | StudioLayerLiftWorkflowFailure;

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_INPUT_CHUNK_BYTES = 12_288;

function encodeBase64Bounded(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (
    let chunkStart = 0;
    chunkStart < bytes.byteLength;
    chunkStart += BASE64_INPUT_CHUNK_BYTES
  ) {
    const chunkEnd = Math.min(
      bytes.byteLength,
      chunkStart + BASE64_INPUT_CHUNK_BYTES,
    );
    let encoded = "";
    for (let index = chunkStart; index < chunkEnd; index += 3) {
      const first = bytes[index]!;
      const hasSecond = index + 1 < bytes.byteLength;
      const hasThird = index + 2 < bytes.byteLength;
      const second = hasSecond ? bytes[index + 1]! : 0;
      const third = hasThird ? bytes[index + 2]! : 0;
      encoded += BASE64_ALPHABET[first >> 2];
      encoded += BASE64_ALPHABET[((first & 3) << 4) | (second >> 4)];
      encoded += hasSecond
        ? BASE64_ALPHABET[((second & 15) << 2) | (third >> 6)]
        : "=";
      encoded += hasThird ? BASE64_ALPHABET[third & 63] : "=";
    }
    chunks.push(encoded);
  }
  return chunks.join("");
}

export function verifiedLayerLiftPngDataUrl(
  bytes: ArrayBuffer,
): string | null {
  if (
    bytes.byteLength < 8
    || bytes.byteLength > STUDIO_LAYER_LIFT_ARTIFACT_MAX_COMPRESSED_BYTES
  ) {
    return null;
  }
  const view = new Uint8Array(bytes);
  if (
    view[0] !== 0x89
    || view[1] !== 0x50
    || view[2] !== 0x4e
    || view[3] !== 0x47
    || view[4] !== 0x0d
    || view[5] !== 0x0a
    || view[6] !== 0x1a
    || view[7] !== 0x0a
  ) {
    return null;
  }
  return `data:image/png;base64,${encodeBase64Bounded(view)}`;
}
