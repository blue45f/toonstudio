import { studioCrdtReaderMetadataKeys, validStudioCrdtReaderMetadata, studioCrdtReaderMetadata, type StudioCrdtReaderMetadata } from "./studio-crdt-reader-capability";
import {
  decodeStudioCrdtStateVector,
  decodeStudioCrdtUpdate,
  encodeStudioCrdtStateVector,
  encodeStudioCrdtSyncChunks,
  encodeStudioCrdtUpdate,
  parseStudioCrdtUpdateAck,
  STUDIO_CRDT_PROTOCOL_VERSION,
  STUDIO_CRDT_STATE_VECTOR_MAX_BYTES,
  STUDIO_CRDT_SYNC_MAX_BYTES,
  STUDIO_CRDT_UPDATE_MAX_BYTES,
  type StudioCrdtRemoteUpdate,
  type StudioCrdtSyncRequest,
  type StudioCrdtSyncResponse,
  type StudioCrdtUpdateAck,
  type StudioCrdtUpdateRequest,
} from "./studio-crdt-protocol";

import {
  decodeStudioCrdtBinaryEnvelope,
  encodeStudioCrdtBinaryEnvelope,
  reassembleStudioCrdtBinarySyncEnvelope,
  STUDIO_CRDT_BINARY_HEADER_BYTES,
} from "@/shared/lib/studio-crdt-binary-envelope";
import type { StudioScopedWriteContext } from "@toonstudio/contracts/studio-scoped-write";

export const STUDIO_CRDT_BINARY_WIRE_VERSION = 1 as const;
export const STUDIO_CRDT_BINARY_WIRE_FORMAT = "binary-v1" as const;
export const STUDIO_CRDT_LEGACY_WIRE_FORMAT = "base64-v4" as const;
export const STUDIO_CRDT_SUPPORTED_WIRE_FORMATS = [
  STUDIO_CRDT_BINARY_WIRE_FORMAT,
  STUDIO_CRDT_LEGACY_WIRE_FORMAT,
] as const;

export const STUDIO_LIVE_CRDT_WIRE_SELECT_EVENT = "studio:crdt:wire:select" as const;
export const STUDIO_LIVE_CRDT_BINARY_SYNC_EVENT =
  "studio:crdt:sync:binary:v1" as const;
export const STUDIO_LIVE_CRDT_BINARY_UPDATE_EVENT =
  "studio:crdt:update:binary:v1" as const;
export const STUDIO_LIVE_CRDT_BINARY_REMOTE_EVENT =
  "studio:crdt:remote:binary:v1" as const;

export type StudioCrdtWireFormat =
  (typeof STUDIO_CRDT_SUPPORTED_WIRE_FORMATS)[number];

export interface StudioCrdtWireAdvertisement {
  formats: typeof STUDIO_CRDT_SUPPORTED_WIRE_FORMATS;
  selectionEpoch: string;
}

export interface StudioCrdtBinarySelectionRequest {
  protocolVersion: typeof STUDIO_CRDT_PROTOCOL_VERSION;
  wireVersion: typeof STUDIO_CRDT_BINARY_WIRE_VERSION;
  workId: string;
  format: typeof STUDIO_CRDT_BINARY_WIRE_FORMAT;
  selectionEpoch: string;
}

export interface StudioCrdtBinarySyncRequest extends StudioCrdtReaderMetadata {
  protocolVersion: typeof STUDIO_CRDT_PROTOCOL_VERSION;
  wireVersion: typeof STUDIO_CRDT_BINARY_WIRE_VERSION;
  workId: string;
  requestId: string;
  stateVector: Uint8Array;
}

export interface StudioCrdtBinaryUpdateRequest extends StudioCrdtReaderMetadata {
  writeContext?: StudioScopedWriteContext;
  protocolVersion: typeof STUDIO_CRDT_PROTOCOL_VERSION;
  wireVersion: typeof STUDIO_CRDT_BINARY_WIRE_VERSION;
  workId: string;
  updateId: string;
  clientSequence: number;
  update: Uint8Array;
}

export interface StudioCrdtBinarySyncResponseRaw extends StudioCrdtReaderMetadata {
  protocolVersion: typeof STUDIO_CRDT_PROTOCOL_VERSION;
  wireVersion: typeof STUDIO_CRDT_BINARY_WIRE_VERSION;
  workId: string;
  requestId: string;
  transferId: string;
  diff: Uint8Array;
  totalBytes: number;
  serverStateVector: Uint8Array;
  serverSequence: string;
}

export interface StudioCrdtBinaryRemoteUpdateRaw extends StudioCrdtReaderMetadata {
  protocolVersion: typeof STUDIO_CRDT_PROTOCOL_VERSION;
  wireVersion: typeof STUDIO_CRDT_BINARY_WIRE_VERSION;
  workId: string;
  updateId: string;
  serverSequence: string;
  update: Uint8Array;
}

const MAX_ID_LENGTH = 160;
const MAX_SEQUENCE_DIGITS = 20;
const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]*$/u;
const DECIMAL_SEQUENCE_PATTERN = /^(?:0|[1-9][0-9]*)$/u;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const ownKeys = Object.keys(value);
  return ownKeys.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isSafeId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_ID_LENGTH &&
    SAFE_ID_PATTERN.test(value)
  );
}

function isSequence(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_SEQUENCE_DIGITS &&
    DECIMAL_SEQUENCE_PATTERN.test(value)
  );
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function hasBinaryCommonContract(
  value: Record<string, unknown>,
  expectedWorkId: string
): boolean {
  return (
    value.protocolVersion === STUDIO_CRDT_PROTOCOL_VERSION &&
    value.wireVersion === STUDIO_CRDT_BINARY_WIRE_VERSION &&
    value.workId === expectedWorkId
  );
}

export function parseStudioCrdtWireAdvertisement(
  value: Record<string, unknown>
): StudioCrdtWireAdvertisement | null | false {
  const formats = value.crdtWireFormats;
  const selectionEpoch = value.crdtWireSelectionEpoch;
  if (formats === undefined && selectionEpoch === undefined) return null;
  if (
    !Array.isArray(formats) ||
    formats.length !== STUDIO_CRDT_SUPPORTED_WIRE_FORMATS.length ||
    formats.some(
      (format, index) => format !== STUDIO_CRDT_SUPPORTED_WIRE_FORMATS[index]
    ) ||
    !isUuid(selectionEpoch)
  ) {
    return false;
  }
  return {
    formats: STUDIO_CRDT_SUPPORTED_WIRE_FORMATS,
    selectionEpoch,
  };
}

export function createStudioCrdtBinarySelectionRequest(
  workId: string,
  selectionEpoch: string
): StudioCrdtBinarySelectionRequest {
  return {
    protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
    wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
    workId,
    format: STUDIO_CRDT_BINARY_WIRE_FORMAT,
    selectionEpoch,
  };
}

export function parseStudioCrdtBinarySelection(
  value: unknown,
  expected: { workId: string; selectionEpoch: string }
): StudioCrdtBinarySelectionRequest & { selected: true } | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "protocolVersion",
      "wireVersion",
      "workId",
      "format",
      "selectionEpoch",
      "selected",
    ]) ||
    !hasBinaryCommonContract(value, expected.workId) ||
    value.format !== STUDIO_CRDT_BINARY_WIRE_FORMAT ||
    value.selectionEpoch !== expected.selectionEpoch ||
    !isUuid(value.selectionEpoch) ||
    value.selected !== true
  ) {
    return null;
  }
  return value as unknown as StudioCrdtBinarySelectionRequest & { selected: true };
}

export function createStudioCrdtBinarySyncRequest(
  request: StudioCrdtSyncRequest
): StudioCrdtBinarySyncRequest {
  return {
    protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
    wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
    workId: request.workId,
    requestId: request.requestId,
    ...(request.readerCapabilities ? { readerCapabilities: request.readerCapabilities } : {}),
    stateVector: encodeStudioCrdtBinaryEnvelope(
      "state-vector",
      decodeStudioCrdtStateVector(request.stateVector)
    ),
  };
}

export function parseStudioCrdtBinarySyncResponseRaw(
  value: unknown,
  options: { expectedWorkId: string }
): StudioCrdtBinarySyncResponseRaw | null {
  if (!isRecord(value)) return null;
  // getter 기반 객체가 검증 이후 다른 값을 반환하지 않도록 모든 필드를 한 번만 스냅샷한다.
  const protocolVersion = value.protocolVersion;
  const wireVersion = value.wireVersion;
  const workId = value.workId;
  const requestId = value.requestId;
  const transferId = value.transferId;
  const fragments = value.fragments;
  const fragmentCount = value.fragmentCount;
  const wireBytes = value.wireBytes;
  const totalBytes = value.totalBytes;
  const serverStateVectorSource = value.serverStateVector;
  const serverSequence = value.serverSequence;
  const readerKeys = studioCrdtReaderMetadataKeys(value);
  const readerSnapshot: Record<string, unknown> = {};
  for (const key of readerKeys) readerSnapshot[key] = value[key];

  if (
    !hasExactKeys(value, [
      "protocolVersion",
      "wireVersion",
      "workId",
      "requestId",
      "transferId",
      "fragments",
      "fragmentCount",
      "wireBytes",
      "totalBytes",
      "serverStateVector",
      "serverSequence", ...readerKeys,
    ]) ||
    !hasBinaryCommonContract({ protocolVersion, wireVersion, workId }, options.expectedWorkId) ||
    !isSafeId(workId) ||
    !validStudioCrdtReaderMetadata(readerSnapshot) ||
    !isSafeId(requestId) ||
    !isUuid(transferId) ||
    !isSequence(serverSequence) ||
    !Array.isArray(fragments) ||
    typeof fragmentCount !== "number" ||
    !Number.isSafeInteger(fragmentCount) ||
    fragmentCount !== fragments.length ||
    typeof wireBytes !== "number" ||
    !Number.isSafeInteger(wireBytes) ||
    typeof totalBytes !== "number" ||
    !Number.isSafeInteger(totalBytes) ||
    totalBytes < 1 ||
    totalBytes > STUDIO_CRDT_SYNC_MAX_BYTES
  ) {
    return null;
  }

  try {
    // reassembleStudioCrdtBinarySyncEnvelope가 새 소유 버퍼에 sync-diff 헤더·길이·CRC32 검증을 끝내므로
    // subarray로 바로 잘라 최대 16 MiB 버퍼의 중복 CRC32·복사를 피한다.
    const envelope = reassembleStudioCrdtBinarySyncEnvelope(fragments, wireBytes);
    const diff = envelope.subarray(STUDIO_CRDT_BINARY_HEADER_BYTES);
    if (
      diff.byteLength !== totalBytes ||
      diff.byteLength < 1 ||
      diff.byteLength > STUDIO_CRDT_SYNC_MAX_BYTES
    ) {
      return null;
    }
    const serverStateVector = decodeStudioCrdtBinaryEnvelope(
      serverStateVectorSource,
      "state-vector"
    ).bytes;
    if (
      serverStateVector.byteLength === 0 ||
      serverStateVector.byteLength > STUDIO_CRDT_STATE_VECTOR_MAX_BYTES
    ) {
      return null;
    }
    return {
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId,
      requestId,
      transferId,
      diff,
      totalBytes: diff.byteLength,
      serverStateVector,
      serverSequence,
      ...studioCrdtReaderMetadata(readerSnapshot as StudioCrdtReaderMetadata),
    };
  } catch {
    return null;
  }
}

export function parseStudioCrdtBinarySyncResponse(
  value: unknown,
  options: { expectedWorkId: string }
): StudioCrdtSyncResponse | null {
  const raw = parseStudioCrdtBinarySyncResponseRaw(value, options);
  if (!raw) return null;
  try {
    const chunks = encodeStudioCrdtSyncChunks(raw.diff);
    return {
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId: raw.workId,
      requestId: raw.requestId,
      transferId: raw.transferId,
      chunks,
      chunkCount: chunks.length,
      totalBytes: raw.totalBytes,
      serverStateVector: encodeStudioCrdtStateVector(raw.serverStateVector),
      serverSequence: raw.serverSequence,
      ...studioCrdtReaderMetadata(raw),
    };
  } catch {
    return null;
  }
}

export function createStudioCrdtBinaryUpdateRequest(
  request: StudioCrdtUpdateRequest
): StudioCrdtBinaryUpdateRequest {
  return {
    protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
    wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
    workId: request.workId,
    updateId: request.updateId,
    ...(request.readerCapabilities ? { readerCapabilities: request.readerCapabilities } : {}),
    clientSequence: request.clientSequence,
    ...(request.writeContext ? { writeContext: structuredClone(request.writeContext) } : {}),
    update: encodeStudioCrdtBinaryEnvelope(
      "update",
      decodeStudioCrdtUpdate(request.update)
    ),
  };
}

export function parseStudioCrdtBinaryUpdateAck(
  value: unknown,
  options: { expectedWorkId: string }
): StudioCrdtUpdateAck | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "protocolVersion",
      "wireVersion",
      "workId",
      "updateId",
      "serverSequence", ...studioCrdtReaderMetadataKeys(value),
      "duplicate",
    ]) ||
    !hasBinaryCommonContract(value, options.expectedWorkId) || !validStudioCrdtReaderMetadata(value)
  ) {
    return null;
  }
  return parseStudioCrdtUpdateAck(
    {
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId: value.workId,
      updateId: value.updateId,
      serverSequence: value.serverSequence,
      ...studioCrdtReaderMetadata(value as StudioCrdtReaderMetadata),
      serverStateVector: null,
      duplicate: value.duplicate,
    },
    options
  );
}

export function parseStudioCrdtBinaryRemoteUpdateRaw(
  value: unknown,
  options: { expectedWorkId: string }
): StudioCrdtBinaryRemoteUpdateRaw | null {
  if (!isRecord(value)) return null;
  // getter 기반 객체의 검증 후 값 변조(TOCTOU)를 막기 위해 모든 필드를 한 번만 읽는다.
  const protocolVersion = value.protocolVersion;
  const wireVersion = value.wireVersion;
  const workId = value.workId;
  const updateId = value.updateId;
  const serverSequence = value.serverSequence;
  const updateSource = value.update;
  const readerKeys = studioCrdtReaderMetadataKeys(value);
  const readerSnapshot: Record<string, unknown> = {};
  for (const key of readerKeys) readerSnapshot[key] = value[key];

  if (
    !hasExactKeys(value, [
      "protocolVersion",
      "wireVersion",
      "workId",
      "updateId",
      "serverSequence", ...readerKeys,
      "update",
    ]) ||
    !hasBinaryCommonContract({ protocolVersion, wireVersion, workId }, options.expectedWorkId) ||
    !isSafeId(workId) ||
    !validStudioCrdtReaderMetadata(readerSnapshot) ||
    !isUuid(updateId) ||
    !isSequence(serverSequence)
  ) {
    return null;
  }
  try {
    const update = decodeStudioCrdtBinaryEnvelope(updateSource, "update").bytes;
    if (update.byteLength === 0 || update.byteLength > STUDIO_CRDT_UPDATE_MAX_BYTES) {
      return null;
    }
    return {
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      wireVersion: STUDIO_CRDT_BINARY_WIRE_VERSION,
      workId,
      updateId,
      serverSequence,
      update,
      ...studioCrdtReaderMetadata(readerSnapshot as StudioCrdtReaderMetadata),
    };
  } catch {
    return null;
  }
}

export function parseStudioCrdtBinaryRemoteUpdate(
  value: unknown,
  options: { expectedWorkId: string }
): StudioCrdtRemoteUpdate | null {
  const raw = parseStudioCrdtBinaryRemoteUpdateRaw(value, options);
  if (!raw) return null;
  try {
    return {
      protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION,
      workId: raw.workId,
      updateId: raw.updateId,
      serverSequence: raw.serverSequence,
      update: encodeStudioCrdtUpdate(raw.update),
      ...studioCrdtReaderMetadata(raw),
    };
  } catch {
    return null;
  }
}
