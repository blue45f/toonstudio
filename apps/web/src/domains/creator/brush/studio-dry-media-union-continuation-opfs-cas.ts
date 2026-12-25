import {
  StudioOpfsSyncAccessError,
  type StudioOpfsSyncAccessHandleLike,
  type StudioOpfsSyncDirectoryHandleLike,
} from "../storage/opfs-sync-access-store";
import { sha256HexPortable } from "../studio-sha256";
import type {
  StudioDryMediaUnionCasBlobReference,
  StudioDryMediaUnionCasLifecyclePublication,
  StudioDryMediaUnionCasLifecyclePersistence,
  StudioDryMediaUnionCasLifecycleTransaction,
} from "./studio-dry-media-union-continuation-cas-lifecycle";
import type {
  StudioFreehandInputCasBlobKind,
} from "../drawing/freehand-input-binary-spool-opfs-store";

export const STUDIO_DRY_MEDIA_UNION_CAS_ROOT_NAME =
  "toonstudio-studio-dry-media-union-v1";
export const MAX_BLOB_BYTES = 8 * 1024 * 1024;
export const MAX_STAGING_BYTES = 1024 * 1024;
const SHA256_HEX = /^[a-f0-9]{64}$/u;
export const PENDING_FILE = /^([a-f0-9]{64})\.pending$/u;
export const SAFE_STROKE_ID = /^[a-zA-Z0-9._-]{1,192}$/u;
const LIFECYCLE_RECORD_NAME = /^[a-z0-9-]{1,96}\.json$/u;
const LIFECYCLE_RECORD_DOMAIN = "toonstudio/studio-dry-media-union/lifecycle-record-v1";
const LIFECYCLE_RECORD_MAX_BYTES = 8 * 1024 * 1024;
const LIFECYCLE_TRANSACTIONS_FILE = "lifecycle-transaction.json";
const LIFECYCLE_PENDING_REFERENCES_FILE = "lifecycle-pending-references.json";
const LIFECYCLE_MEMBERSHIP_PREFIX = "lifecycle-membership-";
const LIFECYCLE_PUBLICATION_PREFIX = "lifecycle-publication-";
const _textEncoder = new TextEncoder();
const _textDecoder = new TextDecoder("utf-8", { fatal: true });

export interface SyncHandle extends StudioOpfsSyncAccessHandleLike {
  getSize(): number;
}

interface FileHandleLike {
  createSyncAccessHandle?: () => Promise<SyncHandle>;
}

export function validateDigest(digest: string, bytes?: Uint8Array): void {
  if (!SHA256_HEX.test(digest) || (bytes && sha256HexPortable(bytes) !== digest)) {
    throw new StudioOpfsSyncAccessError(
      "INVALID_ARGUMENT",
      "Dry-media CAS digest does not match its domain-separated payload.",
    );
  }
}

export function validateBytes(bytes: Uint8Array, maximum: number): void {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength <= 0 || bytes.byteLength > maximum) {
    throw new StudioOpfsSyncAccessError(
      "INVALID_ARGUMENT",
      "Dry-media CAS payload is outside its bounded page contract.",
    );
  }
}

export async function openHandle(
  directory: StudioOpfsSyncDirectoryHandleLike,
  name: string,
  create: boolean,
): Promise<SyncHandle | null> {
  try {
    const file = await directory.getFileHandle(
      name,
      create ? { create: true } : undefined,
    ) as FileHandleLike;
    if (typeof file.createSyncAccessHandle !== "function") {
      throw new StudioOpfsSyncAccessError(
        "SYNC_ACCESS_UNAVAILABLE",
        "Dry-media CAS requires Dedicated Worker sync access.",
      );
    }
    return await file.createSyncAccessHandle();
  } catch (error) {
    if (
      !create
      && typeof error === "object"
      && error !== null
      && "name" in error
      && (error as { readonly name?: unknown }).name === "NotFoundError"
    ) return null;
    if (error instanceof StudioOpfsSyncAccessError) throw error;
    throw new StudioOpfsSyncAccessError(
      create ? "WRITE_FAILED" : "READ_FAILED",
      "Dry-media CAS sync handle open failed.",
      error,
    );
  }
}

export function writeAll(handle: SyncHandle, bytes: Uint8Array, at: number): void {
  let offset = 0;
  while (offset < bytes.byteLength) {
    const written = handle.write(bytes.subarray(offset), { at: at + offset });
    if (!Number.isSafeInteger(written) || written <= 0 || written > bytes.byteLength - offset) {
      throw new StudioOpfsSyncAccessError("WRITE_FAILED", "Dry-media CAS short write.");
    }
    offset += written;
  }
}

export function readAll(handle: SyncHandle, size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  let offset = 0;
  while (offset < size) {
    const read = handle.read(bytes.subarray(offset), { at: offset });
    if (!Number.isSafeInteger(read) || read <= 0 || read > size - offset) {
      throw new StudioOpfsSyncAccessError("SHORT_READ", "Dry-media CAS short read.");
    }
    offset += read;
  }
  return bytes;
}

export function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  let mismatch = 0;
  for (let index = 0; index < left.byteLength; index += 1) {
    mismatch |= left[index]! ^ right[index]!;
  }
  return mismatch === 0;
}

function serializeRecord(value: unknown): Uint8Array {
  const bytes = _textEncoder.encode(JSON.stringify(value));
  if (bytes.byteLength > LIFECYCLE_RECORD_MAX_BYTES) {
    throw new StudioOpfsSyncAccessError(
      "WRITE_FAILED",
      "Dry-media lifecycle record exceeded max byte budget.",
    );
  }
  return bytes;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function unwrapLifecycleRecord(value: unknown): unknown {
  if (
    !isRecord(value)
    || value.contract !== LIFECYCLE_RECORD_DOMAIN
    || !isRecord(value.payload)
  ) {
    return value;
  }
  return value.payload;
}

function isValidSnapshotTransactionKeys(record: Record<string, unknown>): boolean {
  const keys = Object.keys(record);
  return keys.length === 5
    && keys.includes("contract")
    && keys.includes("version")
    && keys.includes("phase")
    && keys.includes("rootDigest")
    && keys.includes("cursor");
}

function snapshotTransaction(value: unknown): StudioDryMediaUnionCasLifecycleTransaction | null {
  if (!isRecord(value) || !isValidSnapshotTransactionKeys(value)) return null;
  if (
    value.contract !== "studio-dry-media-union-cas-lifecycle-transaction-v1"
    || value.version !== 1
    || (value.phase !== "pending"
      && value.phase !== "publishing"
      && value.phase !== "rollback"
      && value.phase !== "preparing-release"
      && value.phase !== "releasing")
    || typeof value.cursor !== "number"
    || !Number.isSafeInteger(value.cursor)
    || value.cursor < 0
    || (value.rootDigest !== null
      && (typeof value.rootDigest !== "string" || !SHA256_HEX.test(value.rootDigest)))
    || (value.phase === "pending" && (value.rootDigest !== null || value.cursor !== 0))
    || (value.phase !== "pending" && value.rootDigest === null && value.phase !== "rollback")
  ) {
    return null;
  }
  return Object.freeze({
    contract: value.contract,
    version: value.version,
    phase: value.phase,
    rootDigest: value.rootDigest,
    cursor: value.cursor,
  });
}

function recordFileNameForPublication(rootDigest: string): string {
  return `${LIFECYCLE_PUBLICATION_PREFIX}${rootDigest}.json`;
}

function recordFileNameForMembership(reference: StudioDryMediaUnionCasBlobReference): string {
  return `${LIFECYCLE_MEMBERSHIP_PREFIX}${reference.kind}-${reference.digest}.json`;
}

function parseRecord<T>(directory: StudioOpfsSyncDirectoryHandleLike, name: string): Promise<T | null> {
  if (!LIFECYCLE_RECORD_NAME.test(name)) {
    throw new StudioOpfsSyncAccessError(
      "INVALID_ARGUMENT",
      "Dry-media lifecycle record name is malformed.",
    );
  }
  return openHandle(directory, name, false)
    .then((handle) => {
      if (!handle) return null;
      try {
        const size = handle.getSize();
        if (size <= 0 || size > LIFECYCLE_RECORD_MAX_BYTES) {
          throw new StudioOpfsSyncAccessError(
            "READ_FAILED",
            "Dry-media lifecycle record exceeded allowed size.",
          );
        }
        const raw = _textDecoder.decode(readAll(handle, size));
        try {
          return JSON.parse(raw) as T;
        } catch {
          throw new StudioOpfsSyncAccessError(
            "READ_FAILED",
            "Dry-media lifecycle record is not valid JSON.",
          );
        }
      } finally {
        handle.close();
      }
    });
}

function writeRecord(
  directory: StudioOpfsSyncDirectoryHandleLike,
  name: string,
  value: unknown,
): Promise<void> {
  if (!LIFECYCLE_RECORD_NAME.test(name)) {
    throw new StudioOpfsSyncAccessError(
      "INVALID_ARGUMENT",
      "Dry-media lifecycle record name is malformed.",
    );
  }
  return openHandle(directory, name, true)
    .then((handle) => {
      if (!handle) throw new Error("unreachable lifecycle create");
      try {
        const bytes = serializeRecord(value);
        handle.truncate(0);
        writeAll(handle, bytes, 0);
        handle.truncate(bytes.byteLength);
        flush(handle, "final");
      } finally {
        handle.close();
      }
    });
}

function removeRecord(directory: StudioOpfsSyncDirectoryHandleLike, name: string): Promise<void> {
  if (!LIFECYCLE_RECORD_NAME.test(name)) {
    return Promise.resolve();
  }
  return removeIfPresent(directory, name);
}

function transactionEnvelope<T>(payload: T): object {
  return {
    contract: LIFECYCLE_RECORD_DOMAIN,
    version: 1,
    payload,
  };
}

export class StudioDryMediaUnionContinuationOpfsCasLifecyclePersistence
implements StudioDryMediaUnionCasLifecyclePersistence {
  constructor(
    private readonly roots: StudioOpfsSyncDirectoryHandleLike,
    private readonly directories: Readonly<
      Record<StudioFreehandInputCasBlobKind, StudioOpfsSyncDirectoryHandleLike>
    >,
  ) {}

  async loadTransaction(): Promise<StudioDryMediaUnionCasLifecycleTransaction | null> {
    const raw = await parseRecord<unknown>(this.roots, LIFECYCLE_TRANSACTIONS_FILE);
    if (raw === null) return null;
    const unwrapped = unwrapLifecycleRecord(raw);
    return snapshotTransaction(unwrapped);
  }

  async saveTransaction(value: StudioDryMediaUnionCasLifecycleTransaction): Promise<void> {
    sanitizeRootDigest(value.rootDigest ?? "0".repeat(64));
    await writeRecord(this.roots, LIFECYCLE_TRANSACTIONS_FILE, transactionEnvelope(value));
  }

  async deleteTransaction(): Promise<void> {
    await removeRecord(this.roots, LIFECYCLE_TRANSACTIONS_FILE);
  }

  async appendPendingReference(reference: StudioDryMediaUnionCasBlobReference): Promise<void> {
    const pending = await this.readPendingReferences();
    const next = [...pending, reference];
    await writeRecord(
      this.roots,
      LIFECYCLE_PENDING_REFERENCES_FILE,
      transactionEnvelope(next),
    );
  }

  async readPendingReferences(): Promise<readonly StudioDryMediaUnionCasBlobReference[]> {
    const raw = await parseRecord<unknown>(this.roots, LIFECYCLE_PENDING_REFERENCES_FILE);
    if (raw === null) return [];
    const unwrapped = unwrapLifecycleRecord(raw);
    return validateReferencePayload(unwrapped);
  }

  async clearPendingReferences(): Promise<void> {
    await removeRecord(this.roots, LIFECYCLE_PENDING_REFERENCES_FILE);
  }

  async loadPublication(
    rootDigest: string,
  ): Promise<StudioDryMediaUnionCasLifecyclePublication | null> {
    const value = await parseRecord<unknown>(
      this.roots,
      recordFileNameForPublication(sanitizeRootDigest(rootDigest)),
    );
    if (value === null) return null;
    if (!isRecord(value) || !isRecord((value as { readonly payload?: unknown }).payload)) return null;
    const record = value as { readonly payload?: unknown };
    const payload = record.payload;
    if (
      !isRecord(payload)
      || payload.contract !== "studio-dry-media-union-cas-lifecycle-publication-v1"
    ) {
      return null;
    }
    if (
      payload.version !== 1
      || payload.rootDigest !== rootDigest
      || !Array.isArray(payload.references)
      || !SHA256_HEX.test(payload.rootDigest)
    ) return null;
    const references = validateReferencePayload(payload.references);
    if (!references.some((reference) => reference.kind === "root" && reference.digest === rootDigest)) {
      return null;
    }
    return Object.freeze({
      contract: payload.contract,
      version: payload.version,
      rootDigest: payload.rootDigest,
      references: Object.freeze(references),
    }) as StudioDryMediaUnionCasLifecyclePublication;
  }

  async savePublication(value: StudioDryMediaUnionCasLifecyclePublication): Promise<void> {
    const references = validateReferencePayload(value.references);
    if (!references.some((reference) => reference.kind === "root" && reference.digest === value.rootDigest)) {
      throw new TypeError("Publication root is missing in references.");
    }
    await writeRecord(
      this.roots,
      recordFileNameForPublication(sanitizeRootDigest(value.rootDigest)),
      transactionEnvelope({
        contract: value.contract,
        version: value.version,
        rootDigest: value.rootDigest,
        references,
      }),
    );
  }

  async deletePublication(rootDigest: string): Promise<void> {
    await removeRecord(
      this.roots,
      recordFileNameForPublication(sanitizeRootDigest(rootDigest)),
    );
  }

  async loadMembership(reference: StudioDryMediaUnionCasBlobReference): Promise<readonly string[]> {
    const value = await parseRecord<unknown>(
      this.roots,
      recordFileNameForMembership(reference),
    );
    if (value === null) return [];
    if (!isRecord(value) || !isRecord((value as { readonly payload?: unknown }).payload)) return [];
    const record = value as { readonly payload?: unknown };
    try {
      return sanitizeMembershipArray(record.payload);
    } catch {
      return [];
    }
  }

  async saveMembership(
    reference: StudioDryMediaUnionCasBlobReference,
    rootDigests: readonly string[],
  ): Promise<void> {
    const sorted = [...new Set(rootDigests)]
      .filter((value) => SHA256_HEX.test(value))
      .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
    await writeRecord(
      this.roots,
      recordFileNameForMembership(reference),
      transactionEnvelope(sorted),
    );
  }

  async deleteMembership(reference: StudioDryMediaUnionCasBlobReference): Promise<void> {
    await removeRecord(this.roots, recordFileNameForMembership(reference));
  }

  async deleteBlob(reference: StudioDryMediaUnionCasBlobReference): Promise<void> {
    const pendingName = pendingFileName(reference.digest);
    const finalName = finalFileName(reference.digest);
    await removeIfPresent(this.directories[reference.kind], finalName);
    await removeIfPresent(this.directories[reference.kind], pendingName);
  }
}

function sanitizeRootDigest(input: string): string {
  if (!SHA256_HEX.test(input)) throw new TypeError("Invalid dry-media lifecycle digest.");
  return input;
}

function validateReferencePayload(input: unknown): StudioDryMediaUnionCasBlobReference[] {
  if (!Array.isArray(input) || input.length === 0) return [];
  const references: StudioDryMediaUnionCasBlobReference[] = [];
  const seen = new Set<string>();
  for (const candidate of input) {
    if (!candidate || typeof candidate !== "object") throw new TypeError("invalid reference");
    const entry = candidate as StudioDryMediaUnionCasBlobReference;
    if (
      (entry.kind !== "page" && entry.kind !== "index" && entry.kind !== "metadata" && entry.kind !== "root")
      || typeof entry.digest !== "string"
      || !SHA256_HEX.test(entry.digest)
      || !Number.isSafeInteger(entry.byteLength)
      || entry.byteLength <= 0
    ) {
      throw new TypeError("invalid reference");
    }
    const key = `${entry.kind}:${entry.digest}`;
    if (seen.has(key)) {
      throw new TypeError("duplicate reference");
    }
    seen.add(key);
    references.push({
      kind: entry.kind,
      digest: entry.digest,
      byteLength: entry.byteLength,
    });
  }
  return references;
}

function sanitizeMembershipArray(input: unknown): readonly string[] {
  if (!Array.isArray(input)) throw new TypeError("invalid membership");
  const deduped = [...input];
  deduped.sort();
  const roots: string[] = [];
  let previous = "";
  for (const candidate of deduped) {
    if (
      typeof candidate !== "string"
      || !SHA256_HEX.test(candidate)
      || (previous !== "" && candidate <= previous)
    ) {
      throw new TypeError("invalid membership");
    }
    roots.push(candidate);
    previous = candidate;
  }
  return Object.freeze(roots);
}

export type DigestFileState =
  | { readonly status: "missing" | "empty" | "corrupt" }
  | { readonly status: "valid"; readonly bytes: Uint8Array };

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object"
    && error !== null
    && "name" in error
    && (error as { readonly name?: unknown }).name === "NotFoundError"
  );
}

export function pendingFileName(digest: string): string {
  return `${digest}.pending`;
}

export function finalFileName(digest: string): string {
  return `${digest}.bin`;
}

export function flush(handle: SyncHandle, label: string): void {
  try {
    handle.flush();
  } catch (error) {
    throw new StudioOpfsSyncAccessError(
      "FLUSH_FAILED",
      `Dry-media CAS ${label} flush failed.`,
      error,
    );
  }
}

export function inspectHandleState(handle: SyncHandle, digest: string): DigestFileState {
  const size = handle.getSize();
  if (size === 0) return { status: "empty" };
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_BLOB_BYTES) return { status: "corrupt" };
  const bytes = readAll(handle, size);
  return sha256HexPortable(bytes) === digest
    ? { status: "valid", bytes }
    : { status: "corrupt" };
}

export async function inspectDigestFile(
  directory: StudioOpfsSyncDirectoryHandleLike,
  name: string,
  digest: string,
): Promise<DigestFileState> {
  const handle = await openHandle(directory, name, false);
  if (!handle) return { status: "missing" };
  try {
    return inspectHandleState(handle, digest);
  } finally {
    handle.close();
  }
}

export async function removeIfPresent(
  directory: StudioOpfsSyncDirectoryHandleLike,
  name: string,
): Promise<void> {
  try {
    await directory.removeEntry(name);
  } catch (error) {
    if (isNotFoundError(error)) return;
    throw new StudioOpfsSyncAccessError(
      "WRITE_FAILED",
      "Dry-media CAS temporary-file cleanup failed.",
      error,
    );
  }
}
