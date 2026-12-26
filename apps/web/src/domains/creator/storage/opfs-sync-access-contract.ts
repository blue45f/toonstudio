import {
  STUDIO_LARGE_DOCUMENT_MAX_LOGICAL_BYTES,
  resolveStudioLargeDocumentShardSpan,
} from "../workspace/large-document-address-space";

export const STUDIO_OPFS_SYNC_MAX_TRANSFER_BYTES = 64 * 1024 * 1024;

const DOCUMENT_ID_RE = /^[a-z0-9][a-z0-9._-]{0,127}$/u;
const SHARD_FILE_RE = /^shard-([0-9]+)\.bin$/u;

export type StudioOpfsSyncAccessErrorCode =
  | "NOT_DEDICATED_WORKER"
  | "OPFS_UNAVAILABLE"
  | "SYNC_ACCESS_UNAVAILABLE"
  | "INVALID_ARGUMENT"
  | "STORE_CLOSED"
  | "READ_FAILED"
  | "SHORT_READ"
  | "WRITE_FAILED"
  | "FLUSH_FAILED"
  | "TRUNCATE_FAILED"
  | "CLOSE_FAILED";

export class StudioOpfsSyncAccessError extends Error {
  public readonly code: StudioOpfsSyncAccessErrorCode;
  public override readonly cause?: unknown;

  public constructor(
    code: StudioOpfsSyncAccessErrorCode,
    message: string,
    cause?: unknown,
  ) {
    super(message);
    this.name = "StudioOpfsSyncAccessError";
    this.code = code;
    this.cause = cause;
  }
}

export function isStudioOpfsSyncAccessError(
  value: unknown,
): value is StudioOpfsSyncAccessError {
  return value instanceof StudioOpfsSyncAccessError;
}

export interface StudioOpfsSyncAccessHandleLike {
  read(buffer: Uint8Array, options: { readonly at: number }): number;
  write(buffer: Uint8Array, options: { readonly at: number }): number;
  flush(): void;
  truncate(newSize: number): void;
  close(): void;
}

export interface StudioOpfsSyncFileHandleLike {
  createSyncAccessHandle?: () => Promise<StudioOpfsSyncAccessHandleLike>;
}

export interface StudioOpfsSyncDirectoryHandleLike {
  getDirectoryHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<StudioOpfsSyncDirectoryHandleLike>;
  getFileHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<StudioOpfsSyncFileHandleLike>;
  removeEntry(
    name: string,
    options?: { readonly recursive?: boolean },
  ): Promise<void>;
  keys(): AsyncIterable<string>;
}

export interface StudioOpfsSyncStorageManagerLike {
  getDirectory(): Promise<StudioOpfsSyncDirectoryHandleLike>;
}

export interface StudioOpfsSyncWorkerScopeLike {
  readonly navigator?: {
    readonly storage?: Partial<StudioOpfsSyncStorageManagerLike>;
  };
  readonly document?: unknown;
}

export type StudioOpfsSyncAccessCapability =
  | {
      readonly supported: true;
      readonly storageManager: StudioOpfsSyncStorageManagerLike;
    }
  | {
      readonly supported: false;
      readonly reason: "not-dedicated-worker" | "opfs-unavailable";
    };

function isDedicatedWorkerScope(scope: unknown): boolean {
  if (typeof scope !== "object" || scope === null) return false;
  const candidate = scope as StudioOpfsSyncWorkerScopeLike & {
    readonly constructor?: { readonly name?: unknown };
  };
  if ("document" in candidate && candidate.document !== undefined) return false;

  const objectTag = Object.prototype.toString.call(scope);
  const constructorName = candidate.constructor?.name;
  return (
    objectTag === "[object DedicatedWorkerGlobalScope]"
    || constructorName === "DedicatedWorkerGlobalScope"
  );
}

/**
 * Performs the cheap, side-effect-free portion of the capability probe.
 *
 * The file-handle-level `createSyncAccessHandle` check happens while opening
 * the native store because the method does not exist on `navigator.storage`.
 */
export function probeStudioOpfsSyncAccessCapability(
  scope: unknown = globalThis,
): StudioOpfsSyncAccessCapability {
  if (!isDedicatedWorkerScope(scope)) {
    return { supported: false, reason: "not-dedicated-worker" };
  }
  const storageManager = (
    scope as StudioOpfsSyncWorkerScopeLike
  ).navigator?.storage;
  if (typeof storageManager?.getDirectory !== "function") {
    return { supported: false, reason: "opfs-unavailable" };
  }
  return {
    supported: true,
    storageManager: storageManager as StudioOpfsSyncStorageManagerLike,
  };
}

export interface StudioOpfsSyncAccessStore {
  readonly kind: "opfs-sync-access" | "memory-sync-access";
  readonly documentId: string;
  readonly shardBytes: bigint;
  read(globalByteOffset: bigint, byteLength: number): Promise<Uint8Array>;
  write(globalByteOffset: bigint, bytes: Uint8Array): Promise<void>;
  flush(): Promise<void>;
  truncate(logicalByteLength: bigint): Promise<void>;
  close(): Promise<void>;
}

export interface StudioOpfsSyncAccessStoreOptions {
  readonly documentId: string;
  readonly shardBytes?: bigint;
  readonly rootName?: string;
  readonly scope?: unknown;
}

export interface StudioOpfsSyncRangeSpan {
  readonly shardIndex: bigint;
  readonly shardByteOffset: number;
  readonly byteLength: number;
  readonly transferByteOffset: number;
}

export interface StudioOpfsMemorySyncFile {
  bytes: Uint8Array;
  locked: boolean;
}

export interface StudioOpfsMemorySyncAccessCounts {
  read: number;
  write: number;
  flush: number;
  truncate: number;
  close: number;
}

export interface StudioOpfsMemorySyncAccessStore
extends StudioOpfsSyncAccessStore {
  readonly kind: "memory-sync-access";
  readonly counts: StudioOpfsMemorySyncAccessCounts;
  snapshot(): ReadonlyMap<string, Uint8Array>;
}

export interface StudioOpfsMemorySyncAccessStoreOptions {
  readonly documentId?: string;
  readonly shardBytes?: bigint;
}

export function validName(value: string): boolean {
  return DOCUMENT_ID_RE.test(value);
}

export function validateShardBytes(value: bigint): bigint {
  if (
    value <= BigInt(0)
    || value > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new StudioOpfsSyncAccessError(
      "INVALID_ARGUMENT",
      "OPFS shard 크기는 Number-safe 양의 정수 범위여야 해요.",
    );
  }
  return value;
}

export function validateGlobalOffset(value: bigint): void {
  if (
    typeof value !== "bigint"
    || value < BigInt(0)
    || value > STUDIO_LARGE_DOCUMENT_MAX_LOGICAL_BYTES
  ) {
    throw new StudioOpfsSyncAccessError(
      "INVALID_ARGUMENT",
      "논리 바이트 오프셋이 signed i64 범위를 벗어났어요.",
    );
  }
}

export function planRange(
  globalByteOffset: bigint,
  byteLength: number,
  shardBytes: bigint,
): StudioOpfsSyncRangeSpan[] {
  validateGlobalOffset(globalByteOffset);
  if (
    !Number.isSafeInteger(byteLength)
    || byteLength < 0
    || byteLength > STUDIO_OPFS_SYNC_MAX_TRANSFER_BYTES
  ) {
    throw new StudioOpfsSyncAccessError(
      "INVALID_ARGUMENT",
      `한 번의 OPFS 전송은 0~${STUDIO_OPFS_SYNC_MAX_TRANSFER_BYTES}바이트여야 해요.`,
    );
  }
  if (byteLength === 0) return [];

  const spans: StudioOpfsSyncRangeSpan[] = [];
  let nextGlobalOffset = globalByteOffset;
  let remaining = BigInt(byteLength);
  let transferByteOffset = 0;
  while (remaining > BigInt(0)) {
    const span = resolveStudioLargeDocumentShardSpan({
      globalByteOffset: nextGlobalOffset,
      remainingByteLength: remaining,
      shardBytes,
      maxSpanBytes: STUDIO_OPFS_SYNC_MAX_TRANSFER_BYTES,
    });
    if (span === null) {
      throw new StudioOpfsSyncAccessError(
        "INVALID_ARGUMENT",
        "논리 바이트 범위를 안전한 OPFS shard 범위로 변환할 수 없어요.",
      );
    }
    spans.push({
      shardIndex: span.shardIndex,
      shardByteOffset: span.shardByteOffset,
      byteLength: span.byteLength,
      transferByteOffset,
    });
    nextGlobalOffset = span.globalByteEndExclusive;
    remaining -= span.byteLengthI64;
    transferByteOffset += span.byteLength;
  }
  return spans;
}

export function shardFileName(shardIndex: bigint): string {
  return `shard-${shardIndex.toString(10)}.bin`;
}

export function parseShardFileName(name: string): bigint | null {
  const match = SHARD_FILE_RE.exec(name);
  if (!match?.[1]) return null;
  try {
    return BigInt(match[1]);
  } catch {
    return null;
  }
}

export function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object"
    && error !== null
    && "name" in error
    && (error as { readonly name?: unknown }).name === "NotFoundError"
  );
}

export function createMemoryDirectory(
  files: Map<string, StudioOpfsMemorySyncFile>,
  counts: StudioOpfsMemorySyncAccessCounts,
): StudioOpfsSyncDirectoryHandleLike {
  return {
    async getDirectoryHandle() {
      return this;
    },
    async getFileHandle(name, options) {
      let file = files.get(name);
      if (!file && options?.create) {
        file = { bytes: new Uint8Array(0), locked: false };
        files.set(name, file);
      }
      if (!file) {
        const error = new Error(`Missing memory OPFS file: ${name}`);
        error.name = "NotFoundError";
        throw error;
      }
      return {
        async createSyncAccessHandle() {
          if (file.locked) {
            throw new Error(`Memory OPFS file is already locked: ${name}`);
          }
          file.locked = true;
          let closed = false;
          const assertHandleOpen = () => {
            if (closed) throw new Error(`Memory OPFS handle is closed: ${name}`);
          };
          return {
            read(buffer, options) {
              assertHandleOpen();
              counts.read += 1;
              if (
                !Number.isSafeInteger(options.at)
                || options.at < 0
                || options.at >= file.bytes.byteLength
              ) {
                return 0;
              }
              const available = Math.min(
                buffer.byteLength,
                file.bytes.byteLength - options.at,
              );
              buffer.set(
                file.bytes.subarray(options.at, options.at + available),
              );
              return available;
            },
            write(buffer, options) {
              assertHandleOpen();
              counts.write += 1;
              if (!Number.isSafeInteger(options.at) || options.at < 0) {
                return 0;
              }
              const nextLength = options.at + buffer.byteLength;
              if (!Number.isSafeInteger(nextLength)) return 0;
              if (nextLength > file.bytes.byteLength) {
                const expanded = new Uint8Array(nextLength);
                expanded.set(file.bytes);
                file.bytes = expanded;
              }
              file.bytes.set(buffer, options.at);
              return buffer.byteLength;
            },
            flush() {
              assertHandleOpen();
              counts.flush += 1;
            },
            truncate(newSize) {
              assertHandleOpen();
              counts.truncate += 1;
              if (!Number.isSafeInteger(newSize) || newSize < 0) {
                throw new Error(`Invalid memory OPFS size: ${newSize}`);
              }
              const resized = new Uint8Array(newSize);
              resized.set(file.bytes.subarray(0, newSize));
              file.bytes = resized;
            },
            close() {
              assertHandleOpen();
              counts.close += 1;
              closed = true;
              file.locked = false;
            },
          };
        },
      };
    },
    async removeEntry(name) {
      const file = files.get(name);
      if (!file) {
        const error = new Error(`Missing memory OPFS file: ${name}`);
        error.name = "NotFoundError";
        throw error;
      }
      if (file.locked) {
        throw new Error(`Cannot remove locked memory OPFS file: ${name}`);
      }
      files.delete(name);
    },
    async *keys() {
      for (const key of [...files.keys()].sort()) yield key;
    },
  };
}
