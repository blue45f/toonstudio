/**
 * Public receipt contracts and pure receipt comparison/builder helpers for the durable brush
 * transaction coordinator.
 */

import {
  STUDIO_ENGINE_TILE_AUTHORITY_VERSION,
  STUDIO_ENGINE_TILE_ENCODING,
} from "./studio-engine-tile-authority";
import { STUDIO_ENGINE_TILE_STORAGE_PROTOCOL_VERSION } from "./studio-engine-tile-storage-bridge";

import type {
  StudioEngineFutureBrushControllerOptions,
  StudioEngineFutureBrushGpuBoundary,
  StudioEngineFutureBrushReceipt,
  StudioEngineFutureBrushRejectionReason,
  StudioEngineFutureBrushTileRevision,
} from "./studio-engine-future-brush-controller";
import type {
  StudioEngineTileCommitReceipt,
  StudioEngineTileCommitResult,
} from "./studio-engine-tile-authority";
import type {
  StudioEngineTileStorageBridgeErrorCode,
  StudioEngineTileStorageDurableReceipt,
  StudioEngineTileStoragePersistOptions,
} from "./studio-engine-tile-storage-bridge";

export const STUDIO_ENGINE_DURABLE_BRUSH_CONTROLLER_VERSION = 1 as const;

export type CommittedTileResult = Extract<
  StudioEngineTileCommitResult,
  { readonly status: "committed" }
>;

export interface StudioEngineDurableBrushAuthorityBoundary {
  commit(input: unknown): Promise<StudioEngineTileCommitResult> | StudioEngineTileCommitResult;
  journalRecord?(sequence: number): Uint8Array | null;
  dispose?(): Promise<void> | void;
}

export interface StudioEngineDurableBrushStorageBoundary {
  persist(
    committed: CommittedTileResult | unknown,
    options?: StudioEngineTileStoragePersistOptions,
  ): Promise<StudioEngineTileStorageDurableReceipt> | StudioEngineTileStorageDurableReceipt;
  dispose?(): Promise<void> | void;
}

export interface StudioEngineDurableBrushControllerOptions {
  readonly sessionEpoch: number;
  readonly strokeEpoch: number;
  readonly resizeEpoch: number;
  readonly deviceEpoch: number;
  readonly webGpu: StudioEngineFutureBrushGpuBoundary;
  readonly specialistGpu?: StudioEngineFutureBrushControllerOptions["specialistGpu"];
  readonly tileAuthority: StudioEngineDurableBrushAuthorityBoundary;
  readonly storage: StudioEngineDurableBrushStorageBoundary;
  readonly initialCommandSequence?: number;
  readonly initialGpuRequestSequence?: number;
  readonly maximumDabs?: number;
  readonly lower?: StudioEngineFutureBrushControllerOptions["lower"];
  readonly adapt?: StudioEngineFutureBrushControllerOptions["adapt"];
}

export interface StudioEngineDurableBrushReceipt {
  readonly kind: "studio-engine-durable-brush-receipt";
  readonly version: typeof STUDIO_ENGINE_DURABLE_BRUSH_CONTROLLER_VERSION;
  readonly canonicalPlanHash: string;
  readonly commandSequence: number;
  readonly strokeId: string;
  readonly sessionEpoch: number;
  readonly strokeEpoch: number;
  readonly gpu: StudioEngineFutureBrushReceipt["gpu"];
  readonly authority: Readonly<{
    state: "tile-authority-committed";
    authorityVersion: typeof STUDIO_ENGINE_TILE_AUTHORITY_VERSION;
    encoding: typeof STUDIO_ENGINE_TILE_ENCODING;
    documentId: string;
    commandIdentity: string;
    commandSequence: number;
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
  readonly storage: Readonly<{
    state: "opfs-v2-atomic-commit-acknowledged";
    protocolVersion: typeof STUDIO_ENGINE_TILE_STORAGE_PROTOCOL_VERSION;
    disposition: StudioEngineTileStorageDurableReceipt["disposition"];
    requestSequence: number;
    sessionEpoch: number;
    transactionSequence: number;
    transactionIdentity: string;
    durableRevision: number;
    documentId: string;
    commandIdentity: string;
    commandSequence: number;
    documentRevision: number;
    journalLogicalByteOffset: bigint;
    journalByteLength: number;
    journalPayloadChecksum: string;
    tileCount: number;
    totalPayloadBytes: bigint;
  }>;
  readonly storageDurability: "opfs-v2-durable";
}

export type StudioEngineDurableBrushRejectionReason =
  | StudioEngineFutureBrushRejectionReason
  | "durable-receipt-mismatch"
  | "storage-rejected";

export type StudioEngineDurableBrushSubmissionResult =
  | Readonly<{
      status: "committed" | "duplicate";
      receipt: StudioEngineDurableBrushReceipt;
    }>
  | Readonly<{
      status: "rejected";
      reason: StudioEngineDurableBrushRejectionReason;
      futureReason?: StudioEngineFutureBrushRejectionReason;
      storageCode?: StudioEngineTileStorageBridgeErrorCode | "unknown";
    }>;

export type StudioEngineDurableBrushJobStage =
  | "future"
  | "authority"
  | "storage"
  | "durable"
  | "done";

export interface StudioEngineDurableBrushControllerStats {
  readonly disposed: boolean;
  readonly activeSubmissions: number;
  readonly durableReceiptCount: number;
  readonly storageRetryBlocked: boolean;
  readonly activeStages: Readonly<Record<StudioEngineDurableBrushJobStage, number>>;
}

export interface DurableParts {
  readonly authority: StudioEngineTileCommitReceipt;
  readonly storage: StudioEngineTileStorageDurableReceipt;
}

export function positiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function nonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function commandSequenceFromSubmission(input: unknown): number | null {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
    const brushDescriptor = Object.getOwnPropertyDescriptor(input, "brushPlan");
    if (!brushDescriptor || !Object.prototype.hasOwnProperty.call(brushDescriptor, "value")) {
      return null;
    }
    const brushPlan = brushDescriptor.value as unknown;
    if (typeof brushPlan !== "object" || brushPlan === null || Array.isArray(brushPlan)) return null;
    const sequenceDescriptor = Object.getOwnPropertyDescriptor(brushPlan, "commandSequence");
    const sequence = sequenceDescriptor
      && Object.prototype.hasOwnProperty.call(sequenceDescriptor, "value")
      ? sequenceDescriptor.value
      : null;
    return positiveSafeInteger(sequence) ? sequence : null;
  } catch {
    return null;
  }
}

export function commandSequenceFromAuthorityInput(input: unknown): number | null {
  return commandSequenceFromSubmission({ brushPlan: (
    typeof input === "object" && input !== null
      ? Object.getOwnPropertyDescriptor(input, "brushPlan")?.value
      : null
  ) });
}

function sameTileReceipt(
  left: StudioEngineTileCommitReceipt["tiles"][number],
  right: StudioEngineTileCommitReceipt["tiles"][number],
): boolean {
  return left.tileId === right.tileId
    && left.column === right.column
    && left.row === right.row
    && left.layerId === right.layerId
    && left.layerIndex === right.layerIndex
    && left.logicalTileIndex === right.logicalTileIndex
    && left.logicalByteOffset === right.logicalByteOffset
    && left.shardIndex === right.shardIndex
    && left.shardByteOffset === right.shardByteOffset
    && left.baseTileRevision === right.baseTileRevision
    && left.tileRevision === right.tileRevision
    && left.contentDigest === right.contentDigest
    && left.byteLength === right.byteLength;
}

export function sameAuthorityReceipt(
  left: StudioEngineTileCommitReceipt,
  right: StudioEngineTileCommitReceipt,
): boolean {
  return left.kind === right.kind
    && left.version === right.version
    && left.encoding === right.encoding
    && left.documentId === right.documentId
    && left.commandIdentity === right.commandIdentity
    && left.commandSequence === right.commandSequence
    && left.baseDocumentRevision === right.baseDocumentRevision
    && left.documentRevision === right.documentRevision
    && left.layerId === right.layerId
    && left.baseLayerRevision === right.baseLayerRevision
    && left.layerRevision === right.layerRevision
    && left.journalSequence === right.journalSequence
    && left.journalDigest === right.journalDigest
    && left.journalByteLength === right.journalByteLength
    && left.journalLogicalByteOffset === right.journalLogicalByteOffset
    && left.tiles.length === right.tiles.length
    && left.tiles.every((tile, index) => sameTileReceipt(tile, right.tiles[index]!));
}

export function storageReceiptMatches(
  durable: StudioEngineTileStorageDurableReceipt,
  authority: StudioEngineTileCommitReceipt,
  sessionEpoch: number,
): boolean {
  try {
    const totalPayloadBytes = authority.tiles.reduce(
      (total, tile) => total + BigInt(tile.byteLength),
      BigInt(authority.journalByteLength),
    );
    return durable.kind === "studio-engine-tile-storage-durable-receipt"
      && durable.version === STUDIO_ENGINE_TILE_STORAGE_PROTOCOL_VERSION
      && (
        durable.disposition === "committed"
        || durable.disposition === "idempotent-replay"
      )
      && positiveSafeInteger(durable.requestSequence)
      && durable.sessionEpoch === sessionEpoch
      && durable.transactionSequence === authority.journalSequence
      && typeof durable.transactionIdentity === "string"
      && durable.transactionIdentity.length > 0
      && positiveSafeInteger(durable.durableRevision)
      && durable.documentId === authority.documentId
      && durable.commandIdentity === authority.commandIdentity
      && durable.commandSequence === authority.commandSequence
      && durable.documentRevision === authority.documentRevision
      && durable.journalLogicalByteOffset === authority.journalLogicalByteOffset
      && durable.journalByteLength === authority.journalByteLength
      && typeof durable.journalPayloadChecksum === "string"
      && durable.journalPayloadChecksum.length > 0
      && durable.tileCount === authority.tiles.length
      && durable.totalPayloadBytes === totalPayloadBytes;
  } catch {
    return false;
  }
}

export function futureReceiptMatches(
  future: StudioEngineFutureBrushReceipt,
  authority: StudioEngineTileCommitReceipt,
  sessionEpoch: number,
  strokeEpoch: number,
): boolean {
  const futureAuthority = future.authority;
  return future.kind === "studio-engine-future-brush-receipt"
    && future.commandSequence === authority.commandSequence
    && future.sessionEpoch === sessionEpoch
    && future.strokeEpoch === strokeEpoch
    && future.storageDurability === "awaiting-opfs-ack"
    && futureAuthority.state === "tile-authority-committed"
    && futureAuthority.documentId === authority.documentId
    && futureAuthority.baseDocumentRevision === authority.baseDocumentRevision
    && futureAuthority.documentRevision === authority.documentRevision
    && futureAuthority.layerId === authority.layerId
    && futureAuthority.baseLayerRevision === authority.baseLayerRevision
    && futureAuthority.layerRevision === authority.layerRevision
    && futureAuthority.journalSequence === authority.journalSequence
    && futureAuthority.journalDigest === authority.journalDigest
    && futureAuthority.journalByteLength === authority.journalByteLength
    && futureAuthority.journalLogicalByteOffset === authority.journalLogicalByteOffset
    && futureAuthority.tileRevisions.length === authority.tiles.length
    && futureAuthority.tileRevisions.every((tile, index) => {
      const expected = authority.tiles[index]!;
      return tile.tileId === expected.tileId
        && tile.layerId === expected.layerId
        && tile.column === expected.column
        && tile.row === expected.row
        && tile.baseTileRevision === expected.baseTileRevision
        && tile.tileRevision === expected.tileRevision
        && tile.contentDigest === expected.contentDigest;
    });
}

export function durableReceipt(
  future: StudioEngineFutureBrushReceipt,
  parts: DurableParts,
): StudioEngineDurableBrushReceipt {
  const authority = parts.authority;
  const storage = parts.storage;
  const tileRevisions = authority.tiles.map((tile) => Object.freeze({
    tileId: tile.tileId,
    layerId: tile.layerId,
    column: tile.column,
    row: tile.row,
    baseTileRevision: tile.baseTileRevision,
    tileRevision: tile.tileRevision,
    contentDigest: tile.contentDigest,
  }));
  return Object.freeze({
    kind: "studio-engine-durable-brush-receipt",
    version: STUDIO_ENGINE_DURABLE_BRUSH_CONTROLLER_VERSION,
    canonicalPlanHash: future.canonicalPlanHash,
    commandSequence: future.commandSequence,
    strokeId: future.strokeId,
    sessionEpoch: future.sessionEpoch,
    strokeEpoch: future.strokeEpoch,
    gpu: future.gpu,
    authority: Object.freeze({
      state: "tile-authority-committed",
      authorityVersion: STUDIO_ENGINE_TILE_AUTHORITY_VERSION,
      encoding: STUDIO_ENGINE_TILE_ENCODING,
      documentId: authority.documentId,
      commandIdentity: authority.commandIdentity,
      commandSequence: authority.commandSequence,
      baseDocumentRevision: authority.baseDocumentRevision,
      documentRevision: authority.documentRevision,
      layerId: authority.layerId,
      baseLayerRevision: authority.baseLayerRevision,
      layerRevision: authority.layerRevision,
      tileRevisions: Object.freeze(tileRevisions),
      journalSequence: authority.journalSequence,
      journalDigest: authority.journalDigest,
      journalByteLength: authority.journalByteLength,
      journalLogicalByteOffset: authority.journalLogicalByteOffset,
    }),
    storage: Object.freeze({
      state: "opfs-v2-atomic-commit-acknowledged",
      protocolVersion: STUDIO_ENGINE_TILE_STORAGE_PROTOCOL_VERSION,
      disposition: storage.disposition,
      requestSequence: storage.requestSequence,
      sessionEpoch: storage.sessionEpoch,
      transactionSequence: storage.transactionSequence,
      transactionIdentity: storage.transactionIdentity,
      durableRevision: storage.durableRevision,
      documentId: storage.documentId,
      commandIdentity: storage.commandIdentity,
      commandSequence: storage.commandSequence,
      documentRevision: storage.documentRevision,
      journalLogicalByteOffset: storage.journalLogicalByteOffset,
      journalByteLength: storage.journalByteLength,
      journalPayloadChecksum: storage.journalPayloadChecksum,
      tileCount: storage.tileCount,
      totalPayloadBytes: storage.totalPayloadBytes,
    }),
    storageDurability: "opfs-v2-durable",
  });
}
