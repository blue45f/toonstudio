import { STUDIO_LARGE_DOCUMENT_MAX_LOGICAL_BYTES } from "../workspace/large-document-address-space";

import type { StudioEngineTileStorageWorkerV2File } from "./studio-engine-tile-storage-worker";

/**
 * Native OPFS layout for the v2 tile-storage authority.
 *
 * Every logical file owns a directory of independently locked sync-access shards:
 *
 *   /<root>/<documentId>/{document,wal,markers}/shard-<u64>.bin
 *
 * No writable-stream, IndexedDB, or memory fallback is permitted here. Callers that cannot open
 * this backend must stop before constructing the v2 storage authority.
 */
export const STUDIO_ENGINE_TILE_STORAGE_OPFS_V2_ROOT_NAME =
  "toonstudio-studio-engine-storage-v2";

export const DOCUMENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
export const ROOT_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const SHARD_FILE_RE = /^shard-(0|[1-9][0-9]*)\.bin$/u;
export const FILE_ORDER = ["document", "wal", "markers"] as const;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

export type StudioEngineTileStorageOpfsV2BackendErrorCode =
  | "not-dedicated-worker"
  | "opfs-unavailable"
  | "sync-access-unavailable"
  | "invalid-argument"
  | "backend-closed"
  | "aborted"
  | "enumerate-failed"
  | "open-failed"
  | "invalid-shard-size"
  | "read-failed"
  | "short-read"
  | "write-failed"
  | "short-write"
  | "flush-failed"
  | "truncate-failed"
  | "remove-failed"
  | "close-failed";

export class StudioEngineTileStorageOpfsV2BackendError extends Error {
  public readonly code: StudioEngineTileStorageOpfsV2BackendErrorCode;
  public override readonly cause?: unknown;

  public constructor(
    code: StudioEngineTileStorageOpfsV2BackendErrorCode,
    message: string,
    cause?: unknown,
  ) {
    super(message);
    this.name = "StudioEngineTileStorageOpfsV2BackendError";
    this.code = code;
    this.cause = cause;
  }
}

export interface StudioEngineTileStorageOpfsV2SyncAccessHandleLike {
  getSize(): number;
  read(buffer: Uint8Array, options: { readonly at: number }): number;
  write(buffer: Uint8Array, options: { readonly at: number }): number;
  flush(): void;
  truncate(newSize: number): void;
  close(): void;
}

export interface StudioEngineTileStorageOpfsV2FileHandleLike {
  createSyncAccessHandle?():
  Promise<StudioEngineTileStorageOpfsV2SyncAccessHandleLike>;
}

export interface StudioEngineTileStorageOpfsV2DirectoryHandleLike {
  getDirectoryHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<StudioEngineTileStorageOpfsV2DirectoryHandleLike>;
  getFileHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<StudioEngineTileStorageOpfsV2FileHandleLike>;
  removeEntry(
    name: string,
    options?: { readonly recursive?: boolean },
  ): Promise<void>;
  keys(): AsyncIterable<string>;
}

export interface StudioEngineTileStorageOpfsV2StorageManagerLike {
  getDirectory(): Promise<StudioEngineTileStorageOpfsV2DirectoryHandleLike>;
}

export interface StudioEngineTileStorageOpfsV2WorkerScopeLike {
  readonly navigator?: {
    readonly storage?: Partial<
      StudioEngineTileStorageOpfsV2StorageManagerLike
    >;
  };
  readonly document?: unknown;
}

export interface StudioEngineTileStorageOpfsV2BackendOptions {
  readonly documentId: string;
  readonly shardBytes?: bigint;
  readonly rootName?: string;
  readonly scope?: unknown;
  readonly signal?: AbortSignal;
}

export interface FileState {
  readonly file: StudioEngineTileStorageWorkerV2File;
  readonly directory: StudioEngineTileStorageOpfsV2DirectoryHandleLike;
  readonly handles: Map<
    string,
    StudioEngineTileStorageOpfsV2SyncAccessHandleLike
  >;
  logicalByteLength: bigint | null;
  tail: Promise<void>;
}

export interface ShardEntry {
  readonly index: bigint;
  readonly name: string;
}

export function fail(
  code: StudioEngineTileStorageOpfsV2BackendErrorCode,
  message: string,
  cause?: unknown,
): never {
  throw new StudioEngineTileStorageOpfsV2BackendError(
    code,
    message,
    cause,
  );
}

export function validName(value: unknown, pattern: RegExp): value is string {
  return typeof value === "string" && pattern.test(value);
}

export function isDedicatedWorkerScope(scope: unknown): boolean {
  if (typeof scope !== "object" || scope === null) return false;
  const candidate = scope as StudioEngineTileStorageOpfsV2WorkerScopeLike & {
    readonly constructor?: { readonly name?: unknown };
  };
  if ("document" in candidate) return false;
  return (
    Object.prototype.toString.call(scope) === "[object DedicatedWorkerGlobalScope]"
    || candidate.constructor?.name === "DedicatedWorkerGlobalScope"
  );
}

export function assertSignal(signal: AbortSignal): void {
  if (!signal.aborted) return;
  fail("aborted", "The OPFS shard operation was aborted.", signal.reason);
}

export function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object"
    && error !== null
    && "name" in error
    && (error as { readonly name?: unknown }).name === "NotFoundError"
  );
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

export function compareShardEntries(left: ShardEntry, right: ShardEntry): number {
  return left.index < right.index ? -1 : left.index > right.index ? 1 : 0;
}

export function validateShardBytes(value: bigint): bigint {
  if (
    typeof value !== "bigint"
    || value <= BigInt(0)
    || value > MAX_SAFE
  ) {
    fail(
      "invalid-argument",
      "OPFS v2 shardBytes must be a positive Number-safe bigint.",
    );
  }
  return value;
}

export function validateShardAddress(
  shardIndex: bigint,
  shardByteOffset: number,
  byteLength: number,
  shardBytes: bigint,
): bigint {
  if (
    typeof shardIndex !== "bigint"
    || shardIndex < BigInt(0)
    || !Number.isSafeInteger(shardByteOffset)
    || shardByteOffset < 0
    || !Number.isSafeInteger(byteLength)
    || byteLength < 0
  ) {
    fail("invalid-argument", "The OPFS v2 shard range is invalid.");
  }
  const localEnd = BigInt(shardByteOffset) + BigInt(byteLength);
  if (localEnd > shardBytes) {
    fail("invalid-argument", "The OPFS v2 shard range crosses a shard boundary.");
  }
  if (
    shardIndex
    > STUDIO_LARGE_DOCUMENT_MAX_LOGICAL_BYTES / shardBytes
  ) {
    fail("invalid-argument", "The OPFS v2 shard index exceeds the logical budget.");
  }
  const globalEnd = shardIndex * shardBytes + localEnd;
  if (globalEnd > STUDIO_LARGE_DOCUMENT_MAX_LOGICAL_BYTES) {
    fail("invalid-argument", "The OPFS v2 range exceeds the logical budget.");
  }
  return globalEnd;
}

export function validateLogicalByteLength(value: bigint): bigint {
  if (
    typeof value !== "bigint"
    || value < BigInt(0)
    || value > STUDIO_LARGE_DOCUMENT_MAX_LOGICAL_BYTES
  ) {
    fail("invalid-argument", "The OPFS v2 logical byte length is invalid.");
  }
  return value;
}

export function validateNativeSize(size: number, shardBytes: bigint): number {
  if (
    !Number.isSafeInteger(size)
    || size < 0
    || BigInt(size) > shardBytes
  ) {
    fail(
      "invalid-shard-size",
      "An OPFS v2 shard has an unsafe or over-budget physical size.",
    );
  }
  return size;
}

export function normalizeError(
  error: unknown,
  code: StudioEngineTileStorageOpfsV2BackendErrorCode,
  message: string,
): never {
  if (error instanceof StudioEngineTileStorageOpfsV2BackendError) throw error;
  fail(code, message, error);
}
