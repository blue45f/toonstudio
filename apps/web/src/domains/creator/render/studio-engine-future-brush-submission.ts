import {
  fingerprintStudioEngineWebGpuBrushPlan,
  STUDIO_ENGINE_WEBGPU_BRUSH_COLOR_MODEL,
  STUDIO_ENGINE_WEBGPU_BRUSH_INPUT_COLOR_ENCODING,
  STUDIO_ENGINE_WEBGPU_BRUSH_PRESENTATION_COLOR_SPACE,
  STUDIO_ENGINE_WEBGPU_BRUSH_RECEIPT_REVISION,
  STUDIO_ENGINE_WEBGPU_BRUSH_TEXTURE_FORMAT,
  STUDIO_ENGINE_WEBGPU_BRUSH_WORKING_COLOR_SPACE,
} from "./studio-engine-webgpu-brush-runtime";
import type {
  StudioCanonicalBrushPlan,
  StudioCanonicalBrushPlanFailureReason,
} from "../brush/canonical-brush-plan";
import type {
  StudioCanonicalBrushSpecialistLoweringRequirement,
  StudioCanonicalBrushWebGpuLoweringResult,
} from "../brush/canonical-brush-webgpu-lowering";
import type {
  StudioEngineTileCommitFailureReason,
  StudioEngineTileCommitReceipt,
  StudioEngineTileCommitResult,
  StudioEngineTileDirtyRect,
} from "./studio-engine-tile-authority";
import type {
  StudioEngineVNextBrushProviderGpuExecutionBoundary,
} from "./studio-engine-vnext-brush-provider-gpu-boundary";
import type {
  StudioEngineWebGpuBrushExecutionRejection,
  StudioEngineWebGpuBrushExecutionResult,
  StudioEngineWebGpuBrushFrame,
  StudioEngineWebGpuBrushPlanAdaptationResult,
  StudioEngineWebGpuBrushRasterRect,
} from "./studio-engine-webgpu-brush-runtime";

export const STUDIO_ENGINE_FUTURE_BRUSH_CONTROLLER_VERSION = 1 as const;

export const MAX_DIRTY_RECTS = 8_192;
const MAX_IDENTIFIER_CHARACTERS = 160;
const SAFE_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]*$/u;

export interface StudioEngineFutureBrushGpuBoundary {
  execute(
    frame: StudioEngineWebGpuBrushFrame,
  ): Promise<StudioEngineWebGpuBrushExecutionResult> | StudioEngineWebGpuBrushExecutionResult;
  dispose?(): void;
}

export interface StudioEngineFutureBrushTileBoundary {
  commit(input: {
    readonly baseDocumentRevision: number;
    readonly baseLayerRevision: number;
    readonly layerId: string;
    readonly dirtyRects: readonly StudioEngineTileDirtyRect[];
    readonly brushPlan: unknown;
  }): Promise<StudioEngineTileCommitResult> | StudioEngineTileCommitResult;
  dispose?(): void;
}

export interface StudioEngineFutureBrushControllerOptions {
  readonly sessionEpoch: number;
  readonly strokeEpoch: number;
  readonly resizeEpoch: number;
  readonly deviceEpoch: number;
  readonly webGpu: StudioEngineFutureBrushGpuBoundary;
  /**
   * Optional exact specialist bridge. It is consulted only when the analytic lowerer explicitly
   * reports `lowering-required`; absence retains the original fail-closed rejection.
   */
  readonly specialistGpu?: StudioEngineVNextBrushProviderGpuExecutionBoundary;
  readonly tileAuthority: StudioEngineFutureBrushTileBoundary;
  readonly initialCommandSequence?: number;
  readonly initialGpuRequestSequence?: number;
  readonly maximumDabs?: number;
  readonly lower?: (
    plan: StudioCanonicalBrushPlan,
    options: { readonly maximumDabs?: number },
  ) => StudioCanonicalBrushWebGpuLoweringResult;
  readonly adapt?: (
    mode: "append" | "rebuild",
    lowering: StudioCanonicalBrushWebGpuLoweringResult,
    maximumDabs?: number,
  ) => StudioEngineWebGpuBrushPlanAdaptationResult;
}

export interface StudioEngineFutureBrushSubmission {
  readonly mode: "append" | "rebuild";
  readonly resizeEpoch: number;
  readonly deviceEpoch: number;
  readonly rasterRect: StudioEngineWebGpuBrushRasterRect;
  readonly layerId: string;
  readonly baseDocumentRevision: number;
  readonly baseLayerRevision: number;
  readonly dirtyRects: readonly StudioEngineTileDirtyRect[];
  /** Untrusted input. The canonical parser detaches and freezes it before either provider sees it. */
  readonly brushPlan: unknown;
}

export interface StudioEngineFutureBrushTileRevision {
  readonly tileId: string;
  readonly layerId: string;
  readonly column: number;
  readonly row: number;
  readonly baseTileRevision: number;
  readonly tileRevision: number;
  readonly contentDigest: string;
}

export interface StudioEngineFutureBrushReceipt {
  readonly kind: "studio-engine-future-brush-receipt";
  readonly version: typeof STUDIO_ENGINE_FUTURE_BRUSH_CONTROLLER_VERSION;
  readonly canonicalPlanHash: string;
  readonly commandSequence: number;
  readonly strokeId: string;
  readonly sessionEpoch: number;
  readonly strokeEpoch: number;
  readonly gpu: Readonly<{
    state: "submitted";
    requestSequence: number;
    resizeEpoch: number;
    deviceEpoch: number;
    planFingerprint: string;
    mode: "append" | "rebuild";
    loweringVersion: number;
    dabCount: number;
    batchCount: number;
  }>;
  readonly authority: Readonly<{
    state: "tile-authority-committed";
    documentId: string;
    baseDocumentRevision: number;
    documentRevision: number;
    layerId: string;
    baseLayerRevision: number;
    layerRevision: number;
    tileRevisions: readonly StudioEngineFutureBrushTileRevision[];
    journalSequence: number;
    journalDigest: string;
    journalByteLength: number;
    journalLogicalByteOffset: bigint;
  }>;
  /**
   * The Storage Worker has not acknowledged an OPFS append/checkpoint yet. This receipt must never
   * be interpreted as crash-durable storage.
   */
  readonly storageDurability: "awaiting-opfs-ack";
}

export type StudioEngineFutureBrushRejectionReason =
  | "canceled"
  | "command-sequence-conflict"
  | "command-sequence-gap"
  | "device-lost"
  | "disposed"
  | "gpu-receipt-mismatch"
  | "gpu-rejected"
  | "invalid-canonical-plan"
  | "invalid-request"
  | "lowering-rejected"
  | "request-sequence-exhausted"
  | "specialist-lowering-required"
  | "stale-command-sequence"
  | "stale-device-epoch"
  | "stale-resize-epoch"
  | "tile-authority-rejected"
  | "unsupported-webgpu-plan";

export type StudioEngineFutureBrushSubmissionResult =
  | Readonly<{
      status: "committed";
      receipt: StudioEngineFutureBrushReceipt;
    }>
  | Readonly<{
      status: "duplicate";
      receipt: StudioEngineFutureBrushReceipt;
    }>
  | Readonly<{
      status: "rejected";
      reason: StudioEngineFutureBrushRejectionReason;
      canonicalReason?: StudioCanonicalBrushPlanFailureReason;
      canonicalPath?: string;
      specialistRequirements?: readonly StudioCanonicalBrushSpecialistLoweringRequirement[];
      gpuReason?: StudioEngineWebGpuBrushExecutionRejection;
      tileReason?: StudioEngineTileCommitFailureReason;
    }>;

export type StudioEngineFutureBrushCancelResult =
  | Readonly<{ status: "canceled"; commandSequence: number }>
  | Readonly<{ status: "already-committed"; commandSequence: number }>
  | Readonly<{ status: "not-found"; commandSequence: number }>
  | Readonly<{ status: "too-late"; commandSequence: number }>
  | Readonly<{ status: "disposed"; commandSequence: number }>;

export interface NormalizedSubmission {
  readonly mode: "append" | "rebuild";
  readonly resizeEpoch: number;
  readonly deviceEpoch: number;
  readonly rasterRect: StudioEngineWebGpuBrushRasterRect;
  readonly layerId: string;
  readonly baseDocumentRevision: number;
  readonly baseLayerRevision: number;
  readonly dirtyRects: readonly StudioEngineTileDirtyRect[];
  readonly plan: StudioCanonicalBrushPlan;
  /**
   * Current tile authority still validates the transport candidate form whose samples carry an
   * explicit authoritative role. This detached representation is derived only from `plan`.
   */
  readonly authorityCandidate: unknown;
  readonly canonicalPlanHash: string;
  readonly identity: string;
}

type JobStage = "queued" | "gpu" | "tile" | "done";

export interface PendingJob {
  readonly commandSequence: number;
  canceled: boolean;
  stage: JobStage;
  specialistAbort: AbortController | null;
}

export interface CachedReceipt {
  readonly identity: string;
  readonly receipt: StudioEngineFutureBrushReceipt;
}

interface InspectedRecord {
  readonly ok: true;
  readonly value: Record<string, unknown>;
}

interface InvalidRecord {
  readonly ok: false;
}

type RecordInspection = InspectedRecord | InvalidRecord;

export type NormalizationResult =
  | Readonly<{ ok: true; value: NormalizedSubmission }>
  | Readonly<{
      ok: false;
      result: StudioEngineFutureBrushSubmissionResult;
      commandSequence: number | null;
    }>;

export function positiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function nonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function safeIdentifier(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= MAX_IDENTIFIER_CHARACTERS
    && SAFE_IDENTIFIER.test(value);
}

export function inspectExactRecord(input: unknown, fields: readonly string[]): RecordInspection {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return { ok: false };
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) return { ok: false };
  const keys = Reflect.ownKeys(input);
  if (
    keys.length !== fields.length
    || keys.some((key) => typeof key !== "string" || !fields.includes(key))
  ) return { ok: false };
  const values: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(input, field);
    if (
      !descriptor
      || !Object.prototype.hasOwnProperty.call(descriptor, "value")
      || descriptor.enumerable !== true
    ) return { ok: false };
    values[field] = descriptor.value;
  }
  return { ok: true, value: values };
}

export function inspectDenseArray(input: unknown, maximumLength: number): readonly unknown[] | null {
  if (!Array.isArray(input) || input.length > maximumLength) return null;
  const values: unknown[] = [];
  for (let index = 0; index < input.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(input, index)) return null;
    values.push(input[index]);
  }
  return values;
}

export function finiteRect(input: unknown): StudioEngineTileDirtyRect | null {
  const inspected = inspectExactRecord(input, ["x", "y", "width", "height"]);
  if (!inspected.ok) return null;
  const { x, y, width, height } = inspected.value;
  if (
    typeof x !== "number"
    || typeof y !== "number"
    || typeof width !== "number"
    || typeof height !== "number"
    || !Number.isFinite(x)
    || !Number.isFinite(y)
    || !Number.isFinite(width)
    || !Number.isFinite(height)
    || width <= 0
    || height <= 0
  ) return null;
  return Object.freeze({ x, y, width, height });
}

export function planCommandSequence(input: unknown): number | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const descriptor = Object.getOwnPropertyDescriptor(input, "commandSequence");
  if (
    !descriptor
    || !Object.prototype.hasOwnProperty.call(descriptor, "value")
    || !positiveSafeInteger(descriptor.value)
  ) return null;
  return descriptor.value;
}

function hashText(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    hash = Math.imul(hash ^ (code & 0xff), 0x01000193) >>> 0;
    hash = Math.imul(hash ^ (code >>> 8), 0x01000193) >>> 0;
  }
  return `fnv1a32-utf16:${hash.toString(16).padStart(8, "0")}`;
}

export function submissionIdentity(input: Omit<NormalizedSubmission, "identity">): string {
  return hashText(JSON.stringify({
    canonicalPlanHash: input.canonicalPlanHash,
    mode: input.mode,
    resizeEpoch: input.resizeEpoch,
    deviceEpoch: input.deviceEpoch,
    rasterRect: input.rasterRect,
    layerId: input.layerId,
    baseDocumentRevision: input.baseDocumentRevision,
    baseLayerRevision: input.baseLayerRevision,
    dirtyRects: input.dirtyRects,
  }));
}

export function tileAuthorityCandidate(plan: StudioCanonicalBrushPlan): unknown {
  return deepFreeze({
    ...plan,
    source: {
      ...plan.source,
      samples: plan.source.samples.map((sample) => ({
        role: "authoritative",
        ...sample,
      })),
    },
  });
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export function reject(
  reason: StudioEngineFutureBrushRejectionReason,
  details: Omit<
  Extract<StudioEngineFutureBrushSubmissionResult, { status: "rejected" }>,
  "status" | "reason"
  > = {},
): StudioEngineFutureBrushSubmissionResult {
  return Object.freeze({ status: "rejected", reason, ...details });
}

export function gpuReceiptMatches(
  result: Extract<StudioEngineWebGpuBrushExecutionResult, { status: "presented" }>,
  frame: StudioEngineWebGpuBrushFrame,
  expectedDeviceEpoch: number,
): boolean {
  const receipt = result.receipt;
  try {
    return receipt.kind === "studio-engine-webgpu-brush-receipt"
      && receipt.revision === STUDIO_ENGINE_WEBGPU_BRUSH_RECEIPT_REVISION
      && receipt.backend === "webgpu"
      && receipt.requestSequence === frame.requestSequence
      && receipt.resizeEpoch === frame.resizeEpoch
      && receipt.deviceEpoch === expectedDeviceEpoch
      && positiveSafeInteger(receipt.width)
      && positiveSafeInteger(receipt.height)
      && receipt.textureFormat === STUDIO_ENGINE_WEBGPU_BRUSH_TEXTURE_FORMAT
      && receipt.colorModel === STUDIO_ENGINE_WEBGPU_BRUSH_COLOR_MODEL
      && receipt.workingColorSpace === STUDIO_ENGINE_WEBGPU_BRUSH_WORKING_COLOR_SPACE
      && receipt.inputColorEncoding === STUDIO_ENGINE_WEBGPU_BRUSH_INPUT_COLOR_ENCODING
      && receipt.presentationColorSpace === STUDIO_ENGINE_WEBGPU_BRUSH_PRESENTATION_COLOR_SPACE
      && receipt.mode === frame.update.mode
      && receipt.strokeId === frame.update.strokeId
      && receipt.loweringVersion === frame.update.loweringVersion
      && receipt.dabCount === frame.update.dabs.length
      && receipt.batchCount === frame.update.batches.length
      && receipt.planFingerprint === fingerprintStudioEngineWebGpuBrushPlan(frame)
      && receipt.queueState === "submitted"
      && receipt.complete === true;
  } catch {
    return false;
  }
}

export function combinedReceipt(
  input: NormalizedSubmission,
  gpuResult: Extract<StudioEngineWebGpuBrushExecutionResult, { status: "presented" }>,
  tileReceipt: StudioEngineTileCommitReceipt,
): StudioEngineFutureBrushReceipt {
  return deepFreeze({
    kind: "studio-engine-future-brush-receipt",
    version: STUDIO_ENGINE_FUTURE_BRUSH_CONTROLLER_VERSION,
    canonicalPlanHash: input.canonicalPlanHash,
    commandSequence: input.plan.commandSequence,
    strokeId: input.plan.strokeId,
    sessionEpoch: input.plan.sessionEpoch,
    strokeEpoch: input.plan.strokeEpoch,
    gpu: {
      state: "submitted",
      requestSequence: gpuResult.receipt.requestSequence,
      resizeEpoch: gpuResult.receipt.resizeEpoch,
      deviceEpoch: gpuResult.receipt.deviceEpoch,
      planFingerprint: gpuResult.receipt.planFingerprint,
      mode: gpuResult.receipt.mode,
      loweringVersion: gpuResult.receipt.loweringVersion,
      dabCount: gpuResult.receipt.dabCount,
      batchCount: gpuResult.receipt.batchCount,
    },
    authority: {
      state: "tile-authority-committed",
      documentId: tileReceipt.documentId,
      baseDocumentRevision: tileReceipt.baseDocumentRevision,
      documentRevision: tileReceipt.documentRevision,
      layerId: tileReceipt.layerId,
      baseLayerRevision: tileReceipt.baseLayerRevision,
      layerRevision: tileReceipt.layerRevision,
      tileRevisions: tileReceipt.tiles.map((tile) => ({
        tileId: tile.tileId,
        layerId: tile.layerId,
        column: tile.column,
        row: tile.row,
        baseTileRevision: tile.baseTileRevision,
        tileRevision: tile.tileRevision,
        contentDigest: tile.contentDigest,
      })),
      journalSequence: tileReceipt.journalSequence,
      journalDigest: tileReceipt.journalDigest,
      journalByteLength: tileReceipt.journalByteLength,
      journalLogicalByteOffset: tileReceipt.journalLogicalByteOffset,
    },
    storageDurability: "awaiting-opfs-ack",
  } satisfies StudioEngineFutureBrushReceipt);
}
