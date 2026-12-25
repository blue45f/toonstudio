import { OpfsStagingHandlePool } from "../storage/opfs-staging-handle-pool";
import {
  StudioOpfsSyncAccessError,
  probeStudioOpfsSyncAccessCapability,
  type StudioOpfsSyncDirectoryHandleLike,
} from "../storage/opfs-sync-access-store";
import { sha256HexPortable } from "../studio-sha256";
import {
  createStudioDryMediaUnionCasLifecycle,
  type StudioDryMediaUnionLifecycleManagedCas,
} from "./studio-dry-media-union-continuation-cas-lifecycle";
import type {
  StudioFreehandInputBinaryCasStore,
  StudioFreehandInputCasBlobKind,
} from "../drawing/freehand-input-binary-spool-opfs-store";
import {
  STUDIO_DRY_MEDIA_UNION_CAS_ROOT_NAME,
  MAX_BLOB_BYTES,
  MAX_STAGING_BYTES,
  PENDING_FILE,
  SAFE_STROKE_ID,
  type SyncHandle,
  validateDigest,
  validateBytes,
  openHandle,
  writeAll,
  readAll,
  bytesEqual,
  StudioDryMediaUnionContinuationOpfsCasLifecyclePersistence,
  type DigestFileState,
  pendingFileName,
  finalFileName,
  flush,
  inspectHandleState,
  inspectDigestFile,
  removeIfPresent,
} from "./studio-dry-media-union-continuation-opfs-cas";

export {
  STUDIO_DRY_MEDIA_UNION_CAS_ROOT_NAME,
} from "./studio-dry-media-union-continuation-opfs-cas";

function verifyOpenHandleFlush(
  handle: SyncHandle,
  expectedBytes: Uint8Array,
  label: "staging" | "final",
): Uint8Array {
  flush(handle, label);
  const afterSize = handle.getSize();
  if (afterSize !== expectedBytes.byteLength || !bytesEqual(readAll(handle, afterSize), expectedBytes)) {
    throw new StudioOpfsSyncAccessError(
      "WRITE_FAILED",
      `Dry-media CAS ${label} changed while becoming durable.`,
    );
  }
  return expectedBytes;
}

function writeOpenVerifiedFile(
  handle: SyncHandle,
  digest: string,
  bytes: Uint8Array,
  label: "staging" | "final",
): Uint8Array {
  handle.truncate(0);
  writeAll(handle, bytes, 0);
  handle.truncate(bytes.byteLength);
  flush(handle, label);
  const size = handle.getSize();
  if (
    size !== bytes.byteLength
    || !bytesEqual(readAll(handle, size), bytes)
    || sha256HexPortable(bytes) !== digest
  ) {
    throw new StudioOpfsSyncAccessError(
      "WRITE_FAILED",
      `Dry-media CAS ${label} verification failed.`,
    );
  }
  return bytes;
}

async function flushVerifiedFile(
  directory: StudioOpfsSyncDirectoryHandleLike,
  name: string,
  digest: string,
  label: "staging" | "final",
): Promise<Uint8Array> {
  const handle = await openHandle(directory, name, false);
  if (!handle) {
    throw new StudioOpfsSyncAccessError(
      "WRITE_FAILED",
      `Dry-media CAS ${label} disappeared before verification.`,
    );
  }
  try {
    const inspected = inspectHandleState(handle, digest);
    if (inspected.status !== "valid") {
      throw new StudioOpfsSyncAccessError(
        "WRITE_FAILED",
        `Dry-media CAS ${label} failed size or digest verification.`,
      );
    }
    return verifyOpenHandleFlush(handle, inspected.bytes, label);
  } finally {
    handle.close();
  }
}

async function ensureVerifiedPending(
  directory: StudioOpfsSyncDirectoryHandleLike,
  digest: string,
  bytes: Uint8Array,
  allowCreate = true,
): Promise<Uint8Array | null> {
  const handle = await openHandle(directory, pendingFileName(digest), allowCreate);
  if (!handle) return null;
  try {
    const current = inspectHandleState(handle, digest);
    if (current.status === "valid") {
      if (!bytesEqual(current.bytes, bytes)) {
        throw new StudioOpfsSyncAccessError(
          "WRITE_FAILED",
          "Dry-media CAS staging digest collision.",
        );
      }
      return verifyOpenHandleFlush(handle, current.bytes, "staging");
    }
    if (!allowCreate) return null;
    return writeOpenVerifiedFile(handle, digest, bytes, "staging");
  } finally {
    handle.close();
  }
}

async function promoteVerifiedPending(
  directory: StudioOpfsSyncDirectoryHandleLike,
  digest: string,
  pendingBytes: Uint8Array,
): Promise<void> {
  const handle = await openHandle(directory, finalFileName(digest), true);
  if (!handle) throw new Error("unreachable dry-media CAS final open");
  try {
    const current = inspectHandleState(handle, digest);
    if (current.status === "valid") {
      if (!bytesEqual(current.bytes, pendingBytes)) {
        throw new StudioOpfsSyncAccessError(
          "WRITE_FAILED",
          "Dry-media CAS immutable digest collision.",
        );
      }
      verifyOpenHandleFlush(handle, current.bytes, "final");
      return;
    }
    writeOpenVerifiedFile(handle, digest, pendingBytes, "final");
  } finally {
    handle.close();
  }
}

async function recoverDigest(
  directory: StudioOpfsSyncDirectoryHandleLike,
  digest: string,
): Promise<DigestFileState> {
  const finalName = finalFileName(digest);
  const pendingName = pendingFileName(digest);
  const final = await inspectDigestFile(directory, finalName, digest);
  if (final.status === "valid") {
    const pending = await inspectDigestFile(directory, pendingName, digest);
    if (pending.status === "valid") {
      if (!bytesEqual(final.bytes, pending.bytes)) {
        throw new StudioOpfsSyncAccessError(
          "WRITE_FAILED",
          "Dry-media CAS immutable digest collision.",
        );
      }
      await flushVerifiedFile(directory, pendingName, digest, "staging");
      await promoteVerifiedPending(directory, digest, pending.bytes);
    }
    if (pending.status !== "missing") await removeIfPresent(directory, pendingName);
    return final;
  }

  const pending = await inspectDigestFile(directory, pendingName, digest);
  if (pending.status !== "valid") {
    if (pending.status !== "missing") await removeIfPresent(directory, pendingName);
    return final;
  }

  const durablePending = await flushVerifiedFile(
    directory,
    pendingName,
    digest,
    "staging",
  );
  await promoteVerifiedPending(directory, digest, durablePending);
  await removeIfPresent(directory, pendingName);
  return { status: "valid", bytes: durablePending };
}

async function recoverDirectory(
  directory: StudioOpfsSyncDirectoryHandleLike,
): Promise<void> {
  for await (const name of directory.keys()) {
    const match = PENDING_FILE.exec(name);
    if (!match?.[1]) continue;
    await recoverDigest(directory, match[1]);
  }
}

class StudioDryMediaUnionOpfsCasStore implements StudioFreehandInputBinaryCasStore {
  readonly kind = "opfs-sync-cas" as const;
  readonly #directories: Readonly<Record<StudioFreehandInputCasBlobKind, StudioOpfsSyncDirectoryHandleLike>>;
  readonly #staging: StudioOpfsSyncDirectoryHandleLike;
  readonly #stagingHandles = new OpfsStagingHandlePool<SyncHandle>();
  #tail: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(input: Readonly<{
    directories: Readonly<Record<StudioFreehandInputCasBlobKind, StudioOpfsSyncDirectoryHandleLike>>;
    staging: StudioOpfsSyncDirectoryHandleLike;
  }>) {
    this.#directories = input.directories;
    this.#staging = input.staging;
  }

  async putCas(
    kind: StudioFreehandInputCasBlobKind,
    digest: string,
    bytes: Uint8Array,
  ): Promise<void> {
    validateBytes(bytes, MAX_BLOB_BYTES);
    const ownedBytes = bytes.slice();
    validateDigest(digest, ownedBytes);
    return this.#enqueue(async () => {
      const directory = this.#directories[kind];
      const final = await inspectDigestFile(directory, finalFileName(digest), digest);
      if (final.status === "valid") {
        if (!bytesEqual(final.bytes, ownedBytes)) {
          throw new StudioOpfsSyncAccessError(
            "WRITE_FAILED",
            "Dry-media CAS immutable digest collision.",
          );
        }
        await recoverDigest(directory, digest);
        return;
      }

      const pendingBytes = await ensureVerifiedPending(
        directory,
        digest,
        ownedBytes,
        final.status !== "corrupt",
      );
      if (pendingBytes === null) {
        await removeIfPresent(directory, pendingFileName(digest));
        throw new StudioOpfsSyncAccessError(
          "WRITE_FAILED",
          "Dry-media CAS found an unproven immutable final blob.",
        );
      }
      await promoteVerifiedPending(directory, digest, pendingBytes);
      await removeIfPresent(directory, pendingFileName(digest));
    });
  }

  async getCas(
    kind: StudioFreehandInputCasBlobKind,
    digest: string,
  ): Promise<Uint8Array | null> {
    validateDigest(digest);
    return this.#enqueue(async () => {
      const recovered = await recoverDigest(this.#directories[kind], digest);
      if (recovered.status === "valid") return recovered.bytes;
      if (recovered.status === "corrupt") {
        throw new StudioOpfsSyncAccessError(
          "READ_FAILED",
          "Dry-media CAS immutable final blob failed verification.",
        );
      }
      return null;
    });
  }

  async appendStaging(
    strokeId: string,
    expectedByteOffset: bigint,
    bytes: Uint8Array,
  ): Promise<bigint> {
    validateBytes(bytes, MAX_STAGING_BYTES);
    if (!SAFE_STROKE_ID.test(strokeId) || expectedByteOffset < BigInt(0)) {
      throw new StudioOpfsSyncAccessError(
        "INVALID_ARGUMENT",
        "Dry-media staging identity/offset is invalid.",
      );
    }
    const ownedBytes = bytes.slice();
    return this.#enqueue(async () => {
      const handle = await this.#stagingHandles.acquire(strokeId, async () => {
        const opened = await openHandle(this.#staging, `${strokeId}.staging`, true);
        if (!opened) throw new Error("unreachable dry-media staging create");
        return opened;
      });
      try {
        const size = handle.getSize();
        if (BigInt(size) !== expectedByteOffset) {
          throw new StudioOpfsSyncAccessError("WRITE_FAILED", "Dry-media staging cursor is stale.");
        }
        writeAll(handle, ownedBytes, size);
        handle.flush();
        return expectedByteOffset + BigInt(ownedBytes.byteLength);
      } catch (error) {
        this.#stagingHandles.discardOnError(strokeId);
        throw error;
      }
    });
  }

  async removeStaging(strokeId: string): Promise<void> {
    if (!SAFE_STROKE_ID.test(strokeId)) return;
    return this.#enqueue(async () => {
      this.#stagingHandles.releaseOne(strokeId);
      try {
        await this.#staging.removeEntry(`${strokeId}.staging`);
      } catch (error) {
        if (
          typeof error === "object"
          && error !== null
          && "name" in error
          && (error as { readonly name?: unknown }).name === "NotFoundError"
        ) return;
        throw error;
      }
    });
  }

  async close(): Promise<void> {
    return this.#enqueue(async () => {
      this.#closed = true;
      this.#stagingHandles.releaseAll();
    }, true);
  }

  #enqueue<T>(operation: () => Promise<T>, allowClosed = false): Promise<T> {
    const run = async () => {
      if (this.#closed && !allowClosed) {
        throw new StudioOpfsSyncAccessError("STORE_CLOSED", "Dry-media CAS store is closed.");
      }
      return operation();
    };
    const result = this.#tail.then(run, run);
    this.#tail = result.then(() => undefined, () => undefined);
    return result;
  }
}

export async function createStudioDryMediaUnionContinuationOpfsCasStore(
  scope: unknown = globalThis,
): Promise<StudioFreehandInputBinaryCasStore & StudioDryMediaUnionLifecycleManagedCas> {
  const capability = probeStudioOpfsSyncAccessCapability(scope);
  if (!capability.supported) {
    throw new StudioOpfsSyncAccessError(
      capability.reason === "not-dedicated-worker"
        ? "NOT_DEDICATED_WORKER"
        : "OPFS_UNAVAILABLE",
      "Dry-media union CAS requires Dedicated Worker OPFS sync access.",
    );
  }
  const opfs = await capability.storageManager.getDirectory();
  const root = await opfs.getDirectoryHandle(STUDIO_DRY_MEDIA_UNION_CAS_ROOT_NAME, {
    create: true,
  });
  const [page, index, metadata, roots, staging] = await Promise.all([
    root.getDirectoryHandle("pages", { create: true }),
    root.getDirectoryHandle("indexes", { create: true }),
    root.getDirectoryHandle("metadata", { create: true }),
    root.getDirectoryHandle("roots", { create: true }),
    root.getDirectoryHandle("staging", { create: true }),
  ]);
  await Promise.all([
    recoverDirectory(page),
    recoverDirectory(index),
    recoverDirectory(metadata),
    recoverDirectory(roots),
  ]);
  const cas = new StudioDryMediaUnionOpfsCasStore({
    directories: { page, index, metadata, root: roots },
    staging,
  });
  const lifecyclePersistence = new StudioDryMediaUnionContinuationOpfsCasLifecyclePersistence(
    roots,
    { page, index, metadata, root: roots },
  );
  const dryMediaUnionLifecycle = createStudioDryMediaUnionCasLifecycle(
    lifecyclePersistence,
  );
  await dryMediaUnionLifecycle.reconcile();
  return Object.assign(cas, { dryMediaUnionLifecycle });
}
