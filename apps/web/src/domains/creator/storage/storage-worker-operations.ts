import {
  STUDIO_LARGE_DOCUMENT_DEFAULT_SHARD_BYTES,
  STUDIO_LARGE_DOCUMENT_MAX_LOGICAL_BYTES,
} from "../workspace/large-document-address-space";

import {
  probeStudioOpfsSyncAccessCapability,
  type StudioOpfsSyncAccessStore,
} from "./opfs-sync-access-store";
import {
  STUDIO_STORAGE_WORKER_MAX_JOURNAL_APPEND_BYTES,
  STUDIO_STORAGE_WORKER_MAX_JOURNAL_BYTES,
  STUDIO_STORAGE_WORKER_MAX_RANGE_BYTES,
  STUDIO_STORAGE_WORKER_MAX_SESSION_WRITE_BYTES,
  STUDIO_STORAGE_WORKER_PROTOCOL_VERSION,
  type StudioStorageWorkerCommandRequest,
  type StudioStorageWorkerCommandResponse,
  type StudioStorageWorkerErrorCode,
  type StudioStorageWorkerRequest,
  type StudioStorageWorkerResponse,
  type StudioStorageWorkerSessionConfig,
  type StudioStorageWorkerSessionState,
} from "./storage-worker-protocol";

export interface StudioStorageWorkerScope {
  readonly navigator?: {
    readonly storage?: {
      getDirectory(): Promise<unknown>;
    };
  };
  readonly document?: unknown;
  onmessage:
    | ((event: MessageEvent<unknown>) => void)
    | null;
  onerror?:
    | ((event: ErrorEvent) => boolean | void)
    | null;
  onunhandledrejection?:
    | ((event: PromiseRejectionEvent) => void)
    | null;
  postMessage(
    message: StudioStorageWorkerResponse,
    transfer: Transferable[],
  ): void;
}

export interface StudioStorageWorkerStoreFactoryInput {
  readonly documentId: string;
  readonly shardBytes: bigint;
  readonly role: "document" | "journal";
  readonly scope: unknown;
}

export type StudioStorageWorkerStoreFactory = (
  input: StudioStorageWorkerStoreFactoryInput,
) => Promise<StudioOpfsSyncAccessStore>;

export interface StudioStorageWorkerRuntimeOptions {
  readonly scope: StudioStorageWorkerScope;
  readonly createStore?: StudioStorageWorkerStoreFactory;
}

export interface StudioStorageWorkerRuntime {
  readonly poisoned: boolean;
  readonly activeSessionEpoch: number | null;
  /** Test/host shutdown hook. It always closes the active sync handle set. */
  dispose(): Promise<void>;
}

export interface ActiveStorageWorkerSession extends StudioStorageWorkerSessionState {
  readonly config: StudioStorageWorkerSessionConfig;
}

export function maximumBigInt(left: bigint, right: bigint): bigint {
  return left > right ? left : right;
}

export function exactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer
    && bytes.byteOffset === 0
    && bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  return Uint8Array.from(bytes).buffer;
}

export function commandOperation(
  request: Exclude<
    StudioStorageWorkerCommandRequest,
    {
      readonly type:
        | "studio-storage/open"
        | "studio-storage/checkpoint-barrier";
    }
  >,
): StudioStorageWorkerCommandResponse["operation"] {
  switch (request.type) {
    case "studio-storage/write":
      return "write";
    case "studio-storage/append-journal":
      return "append-journal";
    case "studio-storage/flush":
      return "flush";
    case "studio-storage/truncate":
      return "truncate";
    case "studio-storage/close":
      return "close";
  }
}

export function isCommandRequest(
  request: StudioStorageWorkerRequest,
): request is StudioStorageWorkerCommandRequest {
  return "commandSequence" in request;
}

export function buildStorageCapabilityResponse(
  scope: StudioStorageWorkerScope,
  requestSequence: number,
): Extract<StudioStorageWorkerResponse, { readonly type: "studio-storage/capability-result" }> {
  const capability = probeStudioOpfsSyncAccessCapability(scope);
  return {
    version: STUDIO_STORAGE_WORKER_PROTOCOL_VERSION,
    type: "studio-storage/capability-result",
    requestSequence,
    candidateSupported: capability.supported,
    reason: capability.supported ? "available" : capability.reason,
    requiresOpenProbe: true,
    limits: {
      maxRangeBytes: STUDIO_STORAGE_WORKER_MAX_RANGE_BYTES,
      maxJournalAppendBytes: STUDIO_STORAGE_WORKER_MAX_JOURNAL_APPEND_BYTES,
      maxJournalBytes: STUDIO_STORAGE_WORKER_MAX_JOURNAL_BYTES,
      maxSessionWriteBytes: STUDIO_STORAGE_WORKER_MAX_SESSION_WRITE_BYTES,
      maxLogicalBytes: STUDIO_LARGE_DOCUMENT_MAX_LOGICAL_BYTES,
      defaultShardBytes: STUDIO_LARGE_DOCUMENT_DEFAULT_SHARD_BYTES,
    },
  };
}

export function sessionStateSnapshot(
  session: ActiveStorageWorkerSession,
): StudioStorageWorkerSessionState {
  return {
    sessionEpoch: session.sessionEpoch,
    revision: session.revision,
    dataByteLength: session.dataByteLength,
    journalByteLength: session.journalByteLength,
    sessionWrittenBytes: session.sessionWrittenBytes,
  };
}

export function validateSessionError(
  request: Exclude<
    StudioStorageWorkerRequest,
    | { readonly type: "studio-storage/capability" }
    | { readonly type: "studio-storage/open" }
  >,
  session: ActiveStorageWorkerSession | null,
  hasStores: boolean,
): { code: StudioStorageWorkerErrorCode; message: string } | null {
  if (!session || !hasStores) {
    return {
      code: "NOT_OPEN",
      message: "Storage Worker 문서 세션이 열려 있지 않아요.",
    };
  }
  if (request.sessionEpoch !== session.sessionEpoch) {
    return {
      code: "STALE_EPOCH",
      message: "요청의 세션 epoch가 현재 문서와 달라요.",
    };
  }
  if (request.expectedRevision !== session.revision) {
    return {
      code: "STALE_REVISION",
      message: "요청의 문서 revision이 현재 상태와 달라요.",
    };
  }
  return null;
}

export function checkWriteBudgetError(
  session: ActiveStorageWorkerSession,
  globalByteOffset: bigint,
  byteLength: number,
  maximumBytes: bigint,
  label: "문서" | "저널",
): { code: StudioStorageWorkerErrorCode; message: string } | null {
  const end = globalByteOffset + BigInt(byteLength);
  if (end > maximumBytes) {
    return {
      code: "BUDGET_EXCEEDED",
      message: `쓰기 범위가 이 세션의 최대 ${label} 크기를 넘어요.`,
    };
  }
  if (
    session.sessionWrittenBytes + BigInt(byteLength)
    > session.config.maxSessionWriteBytes
  ) {
    return {
      code: "BUDGET_EXCEEDED",
      message: "이 세션의 누적 쓰기 바이트 예산을 초과했어요.",
    };
  }
  return null;
}

export function isNativeDedicatedWorkerScope(
  value: unknown,
): value is StudioStorageWorkerScope {
  return typeof value === "object"
    && value !== null
    && Object.prototype.toString.call(value)
      === "[object DedicatedWorkerGlobalScope]"
    && "postMessage" in value
    && typeof (value as { readonly postMessage?: unknown }).postMessage
      === "function";
}
