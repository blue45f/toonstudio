import type { StudioBg3dGlbValidationSuccess } from "../studio-bg3d-glb-validation";
import { StudioBg3dValidationWorkerError } from "../studio-bg3d-glb-validation-worker-client";
import {
  assertStudioBg3dModelSourceDedup,
  sameStudioBg3dModelRights as rightsMatch,
} from "../studio-bg3d-model-source-storage";
import {
  inspectStudioBg3dModelThumbnailDataUrl,
  normalizeStudioBg3dModelThumbnailDataUrl,
} from "../studio-bg3d-model-thumbnail-data";
import {
  BG3D_MODEL_LIBRARY_DB_VERSION,
  Bg3dModelLibraryError,
  canonicalizeBg3dModelHash,
  createBg3dModelThumbnailCaptureRevision,
  createLibraryError,
  isBaseStoredRecord,
  isBg3dModelDeletionReceipt,
  isSafeBg3dModelStorageId,
  isSafeThumbnailCaptureRevision,
  isSafeTimestamp,
  isVerifiedBg3dModelRecord,
  normalizeModelName,
  readSafeThumbnailRecord,
  resolveNow,
  throwIfBg3dOperationAborted,
  type Bg3dLegacyStoredRecord,
  type Bg3dModelAdmissionOptions,
  type Bg3dModelDatabaseOperationOptions,
  type Bg3dModelDeletionReceipt,
  type Bg3dModelHashResolution,
  type Bg3dModelImportItem,
  type Bg3dModelLibraryEntry,
  type Bg3dModelStoredRecord,
  type Bg3dModelThumbnailRecord,
  type Bg3dModelThumbnailSaveOptions,
  type Bg3dModelUploadSource,
  type Bg3dModelVerificationOptions,
  type Bg3dVerifiedStoredRecord,
} from "./contracts";
import {
  revalidateStoredBg3dModelForRendering,
  uniqueVerifiedRecords,
} from "./verification-pipeline";
import {
  isSampleBg3dModelId,
  prepareVerifiedBg3dModelRecord,
  prepareVerifiedBg3dModelRecordInternal,
  withDefaultBg3dModelEntry,
} from "./catalog-and-source-resolution";

const DB_NAME = "toonstudio-studio-bg3d-model-library";
const MODEL_STORE = "models";
const THUMBNAIL_STORE = "thumbnails";
const DELETION_JOURNAL_STORE = "deletion-journal";
const MODEL_HASH_INDEX = "contentHash";

function createIndexedDbError() {
  return createLibraryError("storage-unavailable");
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(createIndexedDbError());
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(createIndexedDbError());
    transaction.onabort = () => reject(createIndexedDbError());
  });
}

function openLibraryDatabase(
  options: Bg3dModelDatabaseOperationOptions = {},
): Promise<IDBDatabase> {
  try {
    throwIfBg3dOperationAborted(options.signal);
  } catch (error) {
    return Promise.reject(error);
  }
  if (!hasIndexedDb()) return Promise.reject(createIndexedDbError());

  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, BG3D_MODEL_LIBRARY_DB_VERSION);
    let abandoned = false;
    let settled = false;
    const cleanup = () => {
      options.signal?.removeEventListener("abort", abandonOpen);
    };
    const rejectOnce = (reason: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(reason);
    };
    const abandonOpen = () => {
      abandoned = true;
      try {
        request.transaction?.abort();
      } catch {
        // No versionchange transaction exists yet, or it already completed.
      }
      rejectOnce(new StudioBg3dValidationWorkerError("aborted"));
    };
    options.signal?.addEventListener("abort", abandonOpen, { once: true });
    if (options.signal?.aborted) abandonOpen();
    request.onupgradeneeded = () => {
      if (abandoned) {
        try {
          request.transaction?.abort();
        } catch {
          // A cancelled open must never proceed into a library operation.
        }
        return;
      }
      const database = request.result;
      const modelStore = database.objectStoreNames.contains(MODEL_STORE)
        ? request.transaction?.objectStore(MODEL_STORE)
        : database.createObjectStore(MODEL_STORE, { keyPath: "id" });
      if (modelStore && !modelStore.indexNames.contains(MODEL_HASH_INDEX)) {
        // V1 records have no contentHash and remain untouched/listed after this index-only migration.
        modelStore.createIndex(MODEL_HASH_INDEX, "contentHash", { unique: true });
      }
      if (!database.objectStoreNames.contains(THUMBNAIL_STORE)) {
        database.createObjectStore(THUMBNAIL_STORE, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(DELETION_JOURNAL_STORE)) {
        database.createObjectStore(DELETION_JOURNAL_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      if (abandoned || settled) {
        request.result.close();
      } else {
        settled = true;
        cleanup();
        resolve(request.result);
      }
    };
    request.onerror = () => {
      if (abandoned || options.signal?.aborted) {
        rejectOnce(new StudioBg3dValidationWorkerError("aborted"));
      } else {
        rejectOnce(createIndexedDbError());
      }
    };
    request.onblocked = () => {
      abandoned = true;
      rejectOnce(createIndexedDbError());
    };
  });
}

async function withDatabase<T>(
  callback: (database: IDBDatabase) => Promise<T>,
  options: Bg3dModelDatabaseOperationOptions = {},
): Promise<T> {
  const database = await openLibraryDatabase(options);
  try {
    throwIfBg3dOperationAborted(options.signal);
    return await callback(database);
  } catch (error) {
    if (
      error instanceof Bg3dModelLibraryError ||
      error instanceof StudioBg3dValidationWorkerError
    ) {
      throw error;
    }
    throw createIndexedDbError();
  } finally {
    database.close();
  }
}

async function getRawStoredBg3dModel(id: string): Promise<Bg3dModelStoredRecord | null> {
  return withDatabase(async (database) => {
    const transaction = database.transaction(MODEL_STORE, "readonly");
    const done = transactionDone(transaction);
    const value = await requestResult<unknown>(transaction.objectStore(MODEL_STORE).get(id));
    await done;
    return isBaseStoredRecord(value) ? value : null;
  });
}

export async function legacyListStoredBg3dModels(): Promise<Bg3dModelStoredRecord[]> {
  return withDatabase(async (database) => {
    const transaction = database.transaction(MODEL_STORE, "readonly");
    const done = transactionDone(transaction);
    const values = await requestResult<unknown[]>(transaction.objectStore(MODEL_STORE).getAll());
    await done;
    return values.filter(isBaseStoredRecord);
  });
}

/** Finds a V2 record by its exact canonical content identity, never by a scene or storage key. */
export async function legacyGetStoredBg3dModelByHash(hash: string): Promise<Bg3dVerifiedStoredRecord | null> {
  const canonicalHash = canonicalizeBg3dModelHash(hash);
  if (!canonicalHash) return null;
  return withDatabase(async (database) => {
    const transaction = database.transaction(MODEL_STORE, "readonly");
    const done = transactionDone(transaction);
    const value = await requestResult<unknown>(
      transaction.objectStore(MODEL_STORE).index(MODEL_HASH_INDEX).get(canonicalHash),
    );
    await done;
    return isVerifiedBg3dModelRecord(value) ? value : null;
  });
}

/** Reads only canonical, bounded deletion evidence; malformed journal rows fail closed. */
export async function legacyGetBg3dModelDeletionReceiptByHash(
  hash: string,
): Promise<Bg3dModelDeletionReceipt | null> {
  const canonicalHash = canonicalizeBg3dModelHash(hash);
  if (!canonicalHash) return null;
  return withDatabase(async (database) => {
    const transaction = database.transaction(DELETION_JOURNAL_STORE, "readonly");
    const done = transactionDone(transaction);
    const value = await requestResult<unknown>(
      transaction.objectStore(DELETION_JOURNAL_STORE).get(canonicalHash),
    );
    await done;
    return isBg3dModelDeletionReceipt(value) ? value : null;
  });
}

/**
 * Resolves model bytes and durable deletion evidence from one IndexedDB snapshot.
 *
 * Both requests share one readonly transaction so restoration cannot combine values from opposite
 * sides of a concurrent delete or intentional reimport.
 */
export async function legacyResolveBg3dModelHash(
  hash: string,
  options: Bg3dModelDatabaseOperationOptions = {},
): Promise<Bg3dModelHashResolution> {
  const canonicalHash = canonicalizeBg3dModelHash(hash);
  if (!canonicalHash) return { record: null, deletionReceipt: null };
  throwIfBg3dOperationAborted(options.signal);
  return withDatabase(async (database) => {
    throwIfBg3dOperationAborted(options.signal);
    const transaction = database.transaction(
      [MODEL_STORE, DELETION_JOURNAL_STORE],
      "readonly",
    );
    const done = transactionDone(transaction);
    const abortTransaction = () => {
      try {
        transaction.abort();
      } catch {
        // A completed readonly snapshot is already authoritative.
      }
    };
    options.signal?.addEventListener("abort", abortTransaction, { once: true });
    try {
      const [recordValue, receiptValue] = await Promise.all([
        requestResult<unknown>(
          transaction.objectStore(MODEL_STORE).index(MODEL_HASH_INDEX).get(canonicalHash),
        ),
        requestResult<unknown>(
          transaction.objectStore(DELETION_JOURNAL_STORE).get(canonicalHash),
        ),
        done,
      ]);
      return {
        record: isVerifiedBg3dModelRecord(recordValue) ? recordValue : null,
        deletionReceipt: isBg3dModelDeletionReceipt(receiptValue) ? receiptValue : null,
      };
    } catch (error) {
      throwIfBg3dOperationAborted(options.signal);
      throw error;
    } finally {
      options.signal?.removeEventListener("abort", abortTransaction);
    }
  }, options);
}

async function putVerifiedRecordsAtomically(
  records: readonly Bg3dVerifiedStoredRecord[],
): Promise<Bg3dVerifiedStoredRecord[]> {
  const unique = uniqueVerifiedRecords(records);
  if (unique.length === 0) return [];

  return withDatabase(async (database) => {
    const transaction = database.transaction(
      [MODEL_STORE, DELETION_JOURNAL_STORE],
      "readwrite",
    );
    const done = transactionDone(transaction);
    const store = transaction.objectStore(MODEL_STORE);
    const deletionJournal = transaction.objectStore(DELETION_JOURNAL_STORE);
    const results = unique.slice();
    let sourceFailure: unknown;
    // Recheck within the write transaction to close a concurrent-import dedupe race. Each put is
    // queued synchronously from the IDB success callback; awaiting between get() and put() can make
    // a real browser transaction inactive even though simpler test doubles keep it open.
    unique.forEach((record, index) => {
      const lookup = store.index(MODEL_HASH_INDEX).get(record.contentHash);
      lookup.onsuccess = () => {
        if (isVerifiedBg3dModelRecord(lookup.result)) {
          if (rightsMatch(lookup.result.rights, record.rights)) {
            try {
              assertStudioBg3dModelSourceDedup(lookup.result, record);
            } catch (error) {
              sourceFailure = error;
              transaction.abort();
              return;
            }
            results[index] = lookup.result;
            deletionJournal.delete(record.contentHash);
          } else {
            // `add` intentionally hits the unique hash index and aborts the whole transaction.
            store.add(record);
          }
        } else {
          // `add`, unlike `put`, can never overwrite a concurrent primary-key collision.
          store.add(record);
          deletionJournal.delete(record.contentHash);
        }
      };
      lookup.onerror = () => transaction.abort();
    });
    await done.catch((error: unknown) => { throw sourceFailure ?? error; });
    return results;
  });
}

/**
 * Validates every input before opening the single read/write transaction. A failing item therefore
 * cannot leave a partially imported batch. Existing and within-batch hashes are deduplicated.
 */
export async function legacyImportVerifiedBg3dModelsAtomically(
  inputs: readonly (Bg3dModelUploadSource | Bg3dModelImportItem)[],
  options: Bg3dModelVerificationOptions = {},
): Promise<Bg3dVerifiedStoredRecord[]> {
  if (inputs.length === 0) return [];

  const storedRecords = await legacyListStoredBg3dModels();
  const existing = storedRecords.filter(isVerifiedBg3dModelRecord);
  const existingByHash = new Map(existing.map((record) => [record.contentHash, record] as const));
  const occupiedStorageIds = new Set(storedRecords.map((record) => record.id));
  // The GLB validator's cumulative budget is a batch/project admission boundary, not a hidden
  // quota for every unrelated asset already present in IndexedDB. A separate storage quota can be
  // enforced by the persistence layer with its own error; counting the whole library here made a
  // small valid archive fail merely because another project had cached models locally.
  let cumulativeUsedBytes = options.cumulativeUsedBytes ?? 0;
  const preparedByHash = new Map<string, Bg3dVerifiedStoredRecord>();
  // Storage dedupe and this batch's admission accounting are different concerns. An existing hash
  // still belongs to the imported project's unique-byte total the first time it appears here.
  const countedHashes = new Set<string>();
  const orderedHashes: `sha256:${string}`[] = [];

  for (const input of inputs) {
    const prepared = await prepareVerifiedBg3dModelRecordInternal(
      input,
      { ...options, cumulativeUsedBytes },
      countedHashes,
    );
    orderedHashes.push(prepared.contentHash);
    const duplicate = existingByHash.get(prepared.contentHash)
      ?? preparedByHash.get(prepared.contentHash);
    if (duplicate && !rightsMatch(duplicate.rights, prepared.rights)) {
      throw createLibraryError("rights-conflict");
    }
    if (duplicate) assertStudioBg3dModelSourceDedup(duplicate, prepared);
    if (!preparedByHash.has(prepared.contentHash)) {
      if (!duplicate && occupiedStorageIds.has(prepared.id)) {
        throw createLibraryError("storage-id-conflict");
      }
      if (!duplicate) occupiedStorageIds.add(prepared.id);
      // An initially existing hash can be deleted while validation is running. It must still enter
      // the write transaction so that transaction either resolves the current row or re-adds this
      // candidate and clears the durable deletion receipt.
      preparedByHash.set(prepared.contentHash, prepared);
    }
    if (!countedHashes.has(prepared.contentHash)) {
      countedHashes.add(prepared.contentHash);
      cumulativeUsedBytes += prepared.byteSize;
    }
  }

  // Every validation above has completed successfully before this sole write transaction begins.
  throwIfBg3dOperationAborted(options.signal);
  const committed = await putVerifiedRecordsAtomically([...preparedByHash.values()]);
  const resolvedByHash = new Map(
    committed.map((record) => [record.contentHash, record] as const),
  );

  const result: Bg3dVerifiedStoredRecord[] = [];
  const emitted = new Set<string>();
  for (const hash of orderedHashes) {
    const record = resolvedByHash.get(hash);
    if (record && !emitted.has(hash)) {
      emitted.add(hash);
      result.push(record);
    }
  }
  return result;
}

export async function legacySaveVerifiedBg3dModel(
  input: Bg3dModelUploadSource | Bg3dModelImportItem,
  options: Bg3dModelVerificationOptions = {},
): Promise<Bg3dVerifiedStoredRecord> {
  const [record] = await legacyImportVerifiedBg3dModelsAtomically([input], options);
  if (!record) throw createIndexedDbError();
  return record;
}

/** Current upload compatibility wrapper; GLTF/OBJ now fail closed before any storage write. */
export async function legacySaveUploadedBg3dModel(file: File): Promise<Bg3dVerifiedStoredRecord> {
  return legacySaveVerifiedBg3dModel(file);
}

async function promoteLegacyGlb(record: Bg3dLegacyStoredRecord): Promise<Bg3dVerifiedStoredRecord | null> {
  if (record.format !== "glb") return null;
  try {
    const existing = await legacyListStoredBg3dModels();
    const cumulativeUsedBytes = uniqueVerifiedRecords(existing.filter(isVerifiedBg3dModelRecord)).reduce(
      (sum, item) => sum + item.byteSize,
      0,
    );
    const promoted = await prepareVerifiedBg3dModelRecord(
      {
        name: `${normalizeModelName(record.name)}.glb`,
        size: record.blob.size,
        type: record.blob.type,
        arrayBuffer: () => record.blob.arrayBuffer(),
      },
      {
        cumulativeUsedBytes,
        idFactory: () => record.id,
      },
    );
    const duplicate = existing.find(
      (item): item is Bg3dVerifiedStoredRecord =>
        isVerifiedBg3dModelRecord(item) && item.contentHash === promoted.contentHash,
    );
    if (duplicate) return duplicate;

    return withDatabase(async (database) => {
      const safeThumbnail = normalizeStudioBg3dModelThumbnailDataUrl(record.thumbnail);
      const stores = safeThumbnail ? [MODEL_STORE, THUMBNAIL_STORE] : [MODEL_STORE];
      const transaction = database.transaction(stores, "readwrite");
      const done = transactionDone(transaction);
      const storedRecord = Object.freeze({
        ...promoted,
        createdAt: record.createdAt,
      } satisfies Bg3dVerifiedStoredRecord);
      transaction.objectStore(MODEL_STORE).put(storedRecord);
      if (safeThumbnail) {
        transaction.objectStore(THUMBNAIL_STORE).put({
          id: record.id,
          thumbnail: safeThumbnail,
          updatedAt: record.updatedAt,
        } satisfies Bg3dModelThumbnailRecord);
      }
      await done;
      return storedRecord;
    });
  } catch {
    return null;
  }
}

/**
 * Persistence lookup for editing library metadata. Legacy GLTF/OBJ bytes are never returned and a
 * V1 GLB is returned only after full validation and successful V2 promotion. Renderers must still
 * call admitStoredBg3dModelForRendering instead of parsing this record's Blob directly.
 */
export async function legacyGetStoredBg3dModel(id: string): Promise<Bg3dVerifiedStoredRecord | null> {
  const record = await getRawStoredBg3dModel(id);
  if (!record) return null;
  if (isVerifiedBg3dModelRecord(record)) return record;
  return promoteLegacyGlb(record);
}

/** Resolves local storage privately and returns only a fresh GLB validation success to renderers. */
export async function legacyAdmitStoredBg3dModelForRendering(
  storageId: string,
  options: Bg3dModelAdmissionOptions = {},
): Promise<StudioBg3dGlbValidationSuccess> {
  if (!isSafeBg3dModelStorageId(storageId)) throw createLibraryError("admission-failed");
  const record = await legacyGetStoredBg3dModel(storageId);
  if (!record) throw createLibraryError("admission-failed");
  return revalidateStoredBg3dModelForRendering(record, options);
}

export async function legacyGetCachedBg3dModelThumbnail(id: string): Promise<string | null> {
  if (!isSafeBg3dModelStorageId(id)) return null;
  return withDatabase(async (database) => {
    const transaction = database.transaction(THUMBNAIL_STORE, "readonly");
    const done = transactionDone(transaction);
    const value = await requestResult<unknown>(transaction.objectStore(THUMBNAIL_STORE).get(id));
    await done;
    return readSafeThumbnailRecord(value, id)?.thumbnail ?? null;
  });
}

export async function legacyListBg3dModelLibraryEntries(): Promise<Bg3dModelLibraryEntry[]> {
  const records = await legacyListStoredBg3dModels();
  const thumbnails = await withDatabase(async (database) => {
    const transaction = database.transaction(THUMBNAIL_STORE, "readonly");
    const done = transactionDone(transaction);
    const values = await requestResult<unknown[]>(transaction.objectStore(THUMBNAIL_STORE).getAll());
    await done;
    const pairs = values.flatMap((value): readonly (readonly [string, string])[] => {
      const item = readSafeThumbnailRecord(value);
      return item
        ? [[item.id, item.thumbnail] as const]
        : [];
    });
    return Object.fromEntries(pairs) as Record<string, string>;
  });
  return withDefaultBg3dModelEntry(records, thumbnails);
}

/**
 * Commits a validated thumbnail only if no newer capture fence already owns the model. The model
 * lookup, fence comparison, and thumbnail put share one IndexedDB transaction, preventing a late
 * capture or concurrent delete from resurrecting stale UI data.
 */
export async function legacySaveBg3dModelThumbnailIfCurrent(
  id: string,
  thumbnail: string,
  options: Bg3dModelThumbnailSaveOptions = {},
): Promise<boolean> {
  const inspected = inspectStudioBg3dModelThumbnailDataUrl(thumbnail);
  if (!isSafeBg3dModelStorageId(id) || !inspected) {
    throw createLibraryError("invalid-file");
  }
  const captureRevision = options.captureRevision
    ?? createBg3dModelThumbnailCaptureRevision(options.now);
  if (!isSafeThumbnailCaptureRevision(captureRevision)) throw createLibraryError("invalid-file");
  const updatedAt = resolveNow(options.now);
  return withDatabase(async (database) => {
    const transaction = database.transaction([MODEL_STORE, THUMBNAIL_STORE], "readwrite");
    const done = transactionDone(transaction);
    const modelStore = transaction.objectStore(MODEL_STORE);
    const thumbnailStore = transaction.objectStore(THUMBNAIL_STORE);
    let outcome: "missing" | "saved" | "stale" = "missing";
    const modelLookup = modelStore.get(id);
    modelLookup.onsuccess = () => {
      if (!isVerifiedBg3dModelRecord(modelLookup.result)) return;
      const thumbnailLookup = thumbnailStore.get(id);
      thumbnailLookup.onsuccess = () => {
        const existing = readSafeThumbnailRecord(thumbnailLookup.result, id);
        const existingRevision = existing?.captureRevision ?? 0;
        if (existingRevision > captureRevision) {
          outcome = "stale";
          return;
        }
        outcome = "saved";
        thumbnailStore.put({
          id,
          thumbnail: inspected.dataUrl,
          updatedAt,
          captureRevision,
        } satisfies Bg3dModelThumbnailRecord);
      };
      thumbnailLookup.onerror = () => transaction.abort();
    };
    modelLookup.onerror = () => transaction.abort();
    await done;
    if (outcome === "missing") throw createLibraryError("invalid-file");
    return outcome === "saved";
  });
}

export async function legacySaveBg3dModelThumbnail(
  id: string,
  thumbnail: string,
  options: Bg3dModelThumbnailSaveOptions = {},
): Promise<void> {
  await legacySaveBg3dModelThumbnailIfCurrent(id, thumbnail, options);
}

export async function legacyDeleteStoredBg3dModel(
  id: string,
  options: { readonly signal?: AbortSignal; readonly now?: number } = {},
): Promise<void> {
  throwIfBg3dOperationAborted(options.signal);
  if (isSampleBg3dModelId(id)) return;
  return withDatabase(async (database) => {
    throwIfBg3dOperationAborted(options.signal);
    const transaction = database.transaction(
      [MODEL_STORE, THUMBNAIL_STORE, DELETION_JOURNAL_STORE],
      "readwrite",
    );
    const done = transactionDone(transaction);
    const abortTransaction = () => {
      try {
        transaction.abort();
      } catch {
        // The transaction may already have crossed IndexedDB's irreversible commit boundary.
        // In that case its eventual `complete` event, rather than the later abort signal, is the
        // authoritative persistence result.
      }
    };
    options.signal?.addEventListener("abort", abortTransaction, { once: true });
    try {
      const modelStore = transaction.objectStore(MODEL_STORE);
      const thumbnailStore = transaction.objectStore(THUMBNAIL_STORE);
      const deletionJournal = transaction.objectStore(DELETION_JOURNAL_STORE);
      const modelLookup = modelStore.get(id);
      modelLookup.onsuccess = () => {
        const record = modelLookup.result;
        if (isVerifiedBg3dModelRecord(record)) {
          const deletedAt = options.now ?? Date.now();
          if (!isSafeTimestamp(deletedAt)) {
            transaction.abort();
            return;
          }
          deletionJournal.put({
            id: record.contentHash,
            contentHash: record.contentHash,
            storageModelId: record.id,
            deletedAt,
          } satisfies Bg3dModelDeletionReceipt);
        }
        modelStore.delete(id);
        thumbnailStore.delete(id);
      };
      modelLookup.onerror = () => transaction.abort();
      await done;
    } catch (error) {
      throwIfBg3dOperationAborted(options.signal);
      throw error;
    } finally {
      options.signal?.removeEventListener("abort", abortTransaction);
    }
  }, options);
}
