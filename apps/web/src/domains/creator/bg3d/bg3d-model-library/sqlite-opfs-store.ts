import { resolveStudioBg3dLocalModelHash } from "../studio-bg3d-local-model-hash-resolution";
import { loadStudioBg3dBundleThemePackRecordByHash } from "../studio-bg3d-bundle-asset-loader";
import { getStudioBg3dEnvironmentAssetByHash } from "../studio-bg3d-environment-catalog";
import {
  STUDIO_BG3D_GLB_MIME_TYPE,
  type StudioBg3dGlbValidationSuccess,
} from "../studio-bg3d-glb-validation";
import type { StudioBg3dLibrariesAuthority } from "../studio-bg3d-libraries-sqlite-opfs-authority";
import { loadStudioBg3dLibraryThumbnails } from "../studio-bg3d-library-thumbnails";
import {
  createStudioBg3dModelDeleteReceipt,
  studioBg3dPersonalModelUse,
} from "../studio-bg3d-model-delete-receipt";
import {
  assertStudioBg3dModelSourceDedup,
  sameStudioBg3dModelRights as rightsMatch,
  studioBg3dModelRecordForManifest as v12RecordForManifest,
  verifyStudioBg3dPreparedSourceInMutation,
} from "../studio-bg3d-model-source-storage";
import {
  BG3D_MODEL_VERIFIED_STATUS_MESSAGE,
  canonicalizeBg3dModelHash,
  createBg3dModelThumbnailCaptureRevision,
  createLibraryError,
  isSafeBg3dModelStorageId,
  isSafeThumbnailCaptureRevision,
  isSafeTimestamp,
  resolveNow,
  throwIfBg3dOperationAborted,
  type Bg3dModelAdmissionOptions,
  type Bg3dModelAtomicImportDispositionV12,
  type Bg3dModelDatabaseOperationOptions,
  type Bg3dModelDeletionReceipt,
  type Bg3dModelHashResolution,
  type Bg3dModelImportItem,
  type Bg3dModelLibraryEntry,
  type Bg3dModelThumbnailSaveOptions,
  type Bg3dModelUploadSource,
  type Bg3dModelVerificationOptions,
  type Bg3dVerifiedStoredRecord,
} from "./contracts";
import {
  BG3D_MODEL_LIBRARY_V12_MAX_DELETION_RECEIPTS,
  BG3D_MODEL_LIBRARY_V12_MAX_ENTRIES,
  BG3D_MODEL_LIBRARY_V12_MAX_TOTAL_BYTES,
  bytesFromThumbnailDataUrl,
  canonicalV12Manifest,
  hydrateV12ModelRecord,
  parseV12ModelManifest,
  serializeV12ModelManifest,
  thumbnailDataUrlFromBytes,
  v12Authority,
  v12ManifestRefs,
  type Bg3dModelV12StorageOptions,
} from "./manifest-codec";
import { revalidateStoredBg3dModelForRendering } from "./verification-pipeline";
import {
  SAMPLE_BG3D_MODEL_ENTRIES,
  isSampleBg3dModelId,
  loadBundledEnvironmentRecord,
  prepareVerifiedBg3dModelRecord,
  prepareVerifiedBg3dModelRecordInternal,
} from "./catalog-and-source-resolution";

const LIVE_V12_ATOMIC_IMPORTS = new WeakSet<object>();
const V12_ATOMIC_IMPORT_AUTHORITIES = new WeakMap<object, StudioBg3dLibrariesAuthority>();

export async function listStoredBg3dModelsV12(
  options: Bg3dModelV12StorageOptions = {},
): Promise<Bg3dVerifiedStoredRecord[]> {
  const authority = v12Authority(options);
  const manifest = parseV12ModelManifest(await authority.readManifest("models"));
  return Promise.all(manifest.records.map((record) => hydrateV12ModelRecord(record, authority)));
}

export async function getStoredBg3dModelByHashV12(
  hash: string,
  options: Bg3dModelV12StorageOptions & Bg3dModelDatabaseOperationOptions = {},
): Promise<Bg3dVerifiedStoredRecord | null> {
  const canonicalHash = canonicalizeBg3dModelHash(hash);
  if (!canonicalHash) return null;
  const bundled = getStudioBg3dEnvironmentAssetByHash(canonicalHash);
  if (bundled) return loadBundledEnvironmentRecord(bundled.id, options.signal, options.executionBackend);
  const authority = v12Authority(options);
  const bundleRecord = await loadStudioBg3dBundleThemePackRecordByHash(
    canonicalHash,
    options.signal,
    options.executionBackend,
    prepareVerifiedBg3dModelRecord,
  );
  if (bundleRecord) return bundleRecord;
  const manifest = parseV12ModelManifest(await authority.readManifest("models"));
  const record = manifest.records.find(({ contentHash }) => contentHash === canonicalHash);
  return record ? hydrateV12ModelRecord(record, authority) : null;
}

export async function getBg3dModelDeletionReceiptByHashV12(
  hash: string,
  options: Bg3dModelV12StorageOptions = {},
): Promise<Bg3dModelDeletionReceipt | null> {
  const canonicalHash = canonicalizeBg3dModelHash(hash);
  if (!canonicalHash) return null;
  const manifest = parseV12ModelManifest(
    await v12Authority(options).readManifest("models"),
  );
  return manifest.deletions.find(({ contentHash }) => contentHash === canonicalHash) ?? null;
}

export async function resolveBg3dModelHashV12(
  hash: string,
  options: Bg3dModelV12StorageOptions & Bg3dModelDatabaseOperationOptions & { readonly source?: "local-library" } = {},
): Promise<Bg3dModelHashResolution> {
  const canonicalHash = canonicalizeBg3dModelHash(hash);
  if (!canonicalHash) return { record: null, deletionReceipt: null };
  throwIfBg3dOperationAborted(options.signal);
  const authority = v12Authority(options);
  if (options.source === "local-library") {
    return resolveStudioBg3dLocalModelHash(canonicalHash, authority, parseV12ModelManifest, hydrateV12ModelRecord);
  }
  const bundled = getStudioBg3dEnvironmentAssetByHash(canonicalHash);
  const bundledRecord = bundled
    ? await loadBundledEnvironmentRecord(bundled.id, options.signal, options.executionBackend)
    : await loadStudioBg3dBundleThemePackRecordByHash(
      canonicalHash,
      options.signal,
      options.executionBackend,
      prepareVerifiedBg3dModelRecord,
    );
  if (bundledRecord) return { record: bundledRecord, deletionReceipt: null };
  return resolveStudioBg3dLocalModelHash(
    canonicalHash,
    authority,
    parseV12ModelManifest,
    hydrateV12ModelRecord,
  );
}

export async function importVerifiedBg3dModelsAtomicallyWithDispositionV12(
  inputs: readonly (Bg3dModelUploadSource | Bg3dModelImportItem)[],
  options: Bg3dModelVerificationOptions & Bg3dModelV12StorageOptions = {},
): Promise<Bg3dModelAtomicImportDispositionV12> {
  const authority = v12Authority(options);
  if (inputs.length === 0) {
    const current = parseV12ModelManifest(await authority.readManifest("models"));
    const empty = Object.freeze({
      kind: "toonstudio-bg3d-model-atomic-import" as const,
      version: 1 as const,
      manifestRevision: current.revision,
      records: Object.freeze([]) as readonly Bg3dVerifiedStoredRecord[],
      created: Object.freeze([]) as Bg3dModelAtomicImportDispositionV12["created"],
      removedDeletions: Object.freeze([]) as readonly Bg3dModelDeletionReceipt[],
    });
    LIVE_V12_ATOMIC_IMPORTS.add(empty);
    V12_ATOMIC_IMPORT_AUTHORITIES.set(empty, authority);
    return empty;
  }
  const initial = parseV12ModelManifest(await authority.readManifest("models"));
  const existingByHash = new Map(initial.records.map((record) => [record.contentHash, record]));
  const occupiedIds = new Set(initial.records.map(({ id }) => id));
  let cumulativeUsedBytes = options.cumulativeUsedBytes ?? 0;
  const countedHashes = new Set<string>();
  const preparedByHash = new Map<string, Bg3dVerifiedStoredRecord>();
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
    if (!duplicate && occupiedIds.has(prepared.id)) throw createLibraryError("storage-id-conflict");
    if (!duplicate) occupiedIds.add(prepared.id);
    if (!preparedByHash.has(prepared.contentHash)) preparedByHash.set(prepared.contentHash, prepared);
    if (!countedHashes.has(prepared.contentHash)) {
      countedHashes.add(prepared.contentHash);
      cumulativeUsedBytes += prepared.byteSize;
    }
  }
  throwIfBg3dOperationAborted(options.signal);
  const disposition = await authority.mutate("models", v12ManifestRefs, async (context) => {
    const current = parseV12ModelManifest(context.currentRaw);
    const byHash = new Map(current.records.map((record) => [record.contentHash, record]));
    const byId = new Map(current.records.map((record) => [record.id, record]));
    const emitted = new Map<string, Bg3dVerifiedStoredRecord>();
    const created: Array<{ readonly id: string; readonly contentHash: `sha256:${string}` }> = [];
    for (const prepared of preparedByHash.values()) {
      await verifyStudioBg3dPreparedSourceInMutation(prepared, current, context, options.signal);
      const duplicate = byHash.get(prepared.contentHash);
      if (duplicate) {
        if (!rightsMatch(duplicate.rights, prepared.rights)) throw createLibraryError("rights-conflict");
        assertStudioBg3dModelSourceDedup(duplicate, prepared);
        emitted.set(duplicate.contentHash, await hydrateV12ModelRecord(duplicate, authority));
        continue;
      }
      if (byId.has(prepared.id)) throw createLibraryError("storage-id-conflict");
      const bytes = new Uint8Array(await prepared.blob.arrayBuffer());
      const receipt = await context.putBlob(bytes, STUDIO_BG3D_GLB_MIME_TYPE);
      if (receipt.hash !== prepared.contentHash || receipt.bytes !== prepared.byteSize) {
        throw createLibraryError("hash-mismatch");
      }
      const stored = v12RecordForManifest(prepared, receipt);
      byHash.set(stored.contentHash, stored);
      byId.set(stored.id, stored);
      emitted.set(stored.contentHash, prepared);
      created.push(Object.freeze({ id: stored.id, contentHash: stored.contentHash }));
    }
    for (const prepared of preparedByHash.values()) {
      await verifyStudioBg3dPreparedSourceInMutation(prepared, current, context, options.signal);
    }
    const records = [...byId.values()];
    if (
      records.length > BG3D_MODEL_LIBRARY_V12_MAX_ENTRIES ||
      records.reduce((sum, record) => sum + record.byteSize, 0) >
        BG3D_MODEL_LIBRARY_V12_MAX_TOTAL_BYTES
    ) throw createLibraryError("storage-unavailable");
    const importedHashes = new Set(preparedByHash.keys());
    const removedDeletions = current.deletions
      .filter(({ contentHash }) => importedHashes.has(contentHash))
      .map((receipt) => Object.freeze({ ...receipt }));
    const next = canonicalV12Manifest({
      ...current,
      revision: current.revision + 1,
      updatedAt: context.now,
      records,
      deletions: current.deletions.filter(({ contentHash }) => !importedHashes.has(contentHash)),
    });
    const result: Bg3dVerifiedStoredRecord[] = [];
    const seen = new Set<string>();
    for (const hash of orderedHashes) {
      if (seen.has(hash)) continue;
      const record = emitted.get(hash) ?? byHash.get(hash);
      if (record) {
        seen.add(hash);
        result.push("blob" in record ? record : await hydrateV12ModelRecord(record, authority));
      }
    }
    const nextRaw = serializeV12ModelManifest(next);
    return {
      nextRaw,
      nextRefs: v12ManifestRefs(nextRaw),
      result: {
        kind: "toonstudio-bg3d-model-atomic-import" as const,
        version: 1 as const,
        manifestRevision: next.revision,
        records: Object.freeze(result),
        created: Object.freeze(created),
        removedDeletions: Object.freeze(removedDeletions),
      },
    };
  }, options.signal);
  const frozen = Object.freeze(disposition);
  LIVE_V12_ATOMIC_IMPORTS.add(frozen);
  V12_ATOMIC_IMPORT_AUTHORITIES.set(frozen, authority);
  return frozen;
}

export async function importVerifiedBg3dModelsAtomicallyV12(
  inputs: readonly (Bg3dModelUploadSource | Bg3dModelImportItem)[],
  options: Bg3dModelVerificationOptions & Bg3dModelV12StorageOptions = {},
): Promise<Bg3dVerifiedStoredRecord[]> {
  return [...(await importVerifiedBg3dModelsAtomicallyWithDispositionV12(inputs, options)).records];
}

/**
 * Failed-project-apply compensation for one exact import. A later manifest mutation, a different
 * authority, a forged/replayed receipt, or any id/hash mismatch preserves the entire manifest.
 */
export async function compensateImportedBg3dModelsIfCreationMatchesV12(
  disposition: Bg3dModelAtomicImportDispositionV12,
  options: Bg3dModelV12StorageOptions & { readonly signal?: AbortSignal } = {},
): Promise<boolean> {
  if (!LIVE_V12_ATOMIC_IMPORTS.has(disposition)) return false;
  LIVE_V12_ATOMIC_IMPORTS.delete(disposition);
  const authority = v12Authority(options);
  if (V12_ATOMIC_IMPORT_AUTHORITIES.get(disposition) !== authority) return false;
  V12_ATOMIC_IMPORT_AUTHORITIES.delete(disposition);
  if (disposition.created.length === 0 && disposition.removedDeletions.length === 0) return true;
  const createdById = new Map(disposition.created.map((entry) => [entry.id, entry.contentHash]));
  if (createdById.size !== disposition.created.length) return false;
  return authority.mutate("models", v12ManifestRefs, async (context) => {
    const current = parseV12ModelManifest(context.currentRaw);
    const matches = current.revision === disposition.manifestRevision
      && disposition.created.every(({ id, contentHash }) =>
        current.records.some((record) => record.id === id && record.contentHash === contentHash)
      )
      && disposition.removedDeletions.every(({ id }) =>
        !current.deletions.some((receipt) => receipt.id === id)
      );
    if (!matches || await studioBg3dPersonalModelUse(authority, disposition.created)) {
      const currentRaw = serializeV12ModelManifest(current);
      return { nextRaw: currentRaw, nextRefs: v12ManifestRefs(currentRaw), result: false };
    }
    const next = canonicalV12Manifest({
      ...current,
      revision: current.revision + 1,
      updatedAt: context.now,
      records: current.records.filter((record) => !createdById.has(record.id)),
      thumbnails: current.thumbnails.filter((thumbnail) => !createdById.has(thumbnail.id)),
      deletions: [
        ...current.deletions.filter((receipt) =>
          !disposition.removedDeletions.some((removed) => removed.id === receipt.id)
        ),
        ...disposition.removedDeletions,
      ],
    });
    const nextRaw = serializeV12ModelManifest(next);
    return { nextRaw, nextRefs: v12ManifestRefs(nextRaw), result: true };
  }, options.signal);
}

export async function saveVerifiedBg3dModelV12(
  input: Bg3dModelUploadSource | Bg3dModelImportItem,
  options: Bg3dModelVerificationOptions & Bg3dModelV12StorageOptions = {},
): Promise<Bg3dVerifiedStoredRecord> {
  const [record] = await importVerifiedBg3dModelsAtomicallyV12([input], options);
  if (!record) throw createLibraryError("storage-unavailable");
  return record;
}

export function saveUploadedBg3dModelV12(
  file: File,
  options: Bg3dModelVerificationOptions & Bg3dModelV12StorageOptions = {},
): Promise<Bg3dVerifiedStoredRecord> {
  return saveVerifiedBg3dModelV12(file, options);
}

export async function getStoredBg3dModelV12(
  id: string,
  options: Bg3dModelV12StorageOptions & Bg3dModelDatabaseOperationOptions = {},
): Promise<Bg3dVerifiedStoredRecord | null> {
  if (!isSafeBg3dModelStorageId(id)) return null;
  const authority = v12Authority(options);
  const bundled = await loadBundledEnvironmentRecord(id, options.signal, options.executionBackend);
  if (bundled) return bundled;
  const manifest = parseV12ModelManifest(await authority.readManifest("models"));
  const record = manifest.records.find((candidate) => candidate.id === id);
  return record ? hydrateV12ModelRecord(record, authority) : null;
}

export async function admitStoredBg3dModelForRenderingV12(
  storageId: string,
  options: Bg3dModelAdmissionOptions & Bg3dModelV12StorageOptions = {},
): Promise<StudioBg3dGlbValidationSuccess> {
  const record = await getStoredBg3dModelV12(storageId, options);
  if (!record) throw createLibraryError("admission-failed");
  return revalidateStoredBg3dModelForRendering(record, options);
}

export async function getCachedBg3dModelThumbnailV12(
  id: string,
  options: Bg3dModelV12StorageOptions = {},
): Promise<string | null> {
  if (!isSafeBg3dModelStorageId(id)) return null;
  const authority = v12Authority(options);
  const manifest = parseV12ModelManifest(await authority.readManifest("models"));
  const thumbnail = manifest.thumbnails.find((candidate) => candidate.id === id);
  if (!thumbnail) return null;
  return thumbnailDataUrlFromBytes(thumbnail.ref.mime, await authority.readBlob(thumbnail.ref));
}

export async function listBg3dModelLibraryEntriesV12(
  options: Bg3dModelV12StorageOptions = {},
): Promise<Bg3dModelLibraryEntry[]> {
  const authority = v12Authority(options);
  const { manifest, thumbnails } = await loadStudioBg3dLibraryThumbnails(
    authority,
    parseV12ModelManifest,
    thumbnailDataUrlFromBytes,
  );
  const uploaded = [...manifest.records]
    .sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id))
    .map<Bg3dModelLibraryEntry>((record) => ({
      id: record.id,
      name: record.name,
      format: "glb",
      source: "sqlite-opfs",
      thumbnail: thumbnails.get(record.id) ?? null,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      status: "verified",
      canUse: true,
      statusMessage: BG3D_MODEL_VERIFIED_STATUS_MESSAGE,
      contentHash: record.contentHash,
      byteSize: record.byteSize,
      commercialUse: record.rights.commercialUse,
    }));
  return [...SAMPLE_BG3D_MODEL_ENTRIES, ...uploaded];
}

export async function saveBg3dModelThumbnailIfCurrentV12(
  id: string,
  thumbnail: string,
  options: Bg3dModelThumbnailSaveOptions & Bg3dModelV12StorageOptions & {
    readonly signal?: AbortSignal;
    readonly assertCurrent?: () => void;
  } = {},
): Promise<boolean> {
  if (!isSafeBg3dModelStorageId(id)) throw createLibraryError("invalid-file");
  const captureRevision = options.captureRevision
    ?? createBg3dModelThumbnailCaptureRevision(options.now);
  if (!isSafeThumbnailCaptureRevision(captureRevision)) throw createLibraryError("invalid-file");
  const payload = bytesFromThumbnailDataUrl(thumbnail);
  const authority = v12Authority(options);
  return authority.mutate("models", v12ManifestRefs, async (context) => {
    const current = parseV12ModelManifest(context.currentRaw);
    if (!current.records.some((record) => record.id === id)) throw createLibraryError("invalid-file");
    const previous = current.thumbnails.find((candidate) => candidate.id === id);
    if (previous && previous.captureRevision > captureRevision) {
      const nextRaw = serializeV12ModelManifest(current);
      return {
        nextRaw,
        nextRefs: v12ManifestRefs(nextRaw),
        result: false,
        assertCurrent: options.assertCurrent,
      };
    }
    const ref = await context.putBlob(payload.bytes, payload.mime);
    const next = canonicalV12Manifest({
      ...current,
      revision: current.revision + 1,
      updatedAt: context.now,
      thumbnails: [
        ...current.thumbnails.filter((candidate) => candidate.id !== id),
        { id, ref, updatedAt: resolveNow(options.now), captureRevision },
      ],
    });
    const nextRaw = serializeV12ModelManifest(next);
    return {
      nextRaw,
      nextRefs: v12ManifestRefs(nextRaw),
      result: true,
      assertCurrent: options.assertCurrent,
    };
  }, options.signal);
}

export async function saveBg3dModelThumbnailV12(
  id: string,
  thumbnail: string,
  options: Parameters<typeof saveBg3dModelThumbnailIfCurrentV12>[2] = {},
): Promise<void> {
  await saveBg3dModelThumbnailIfCurrentV12(id, thumbnail, options);
}

export async function deleteStoredBg3dModelV12(
  id: string,
  options: Bg3dModelV12StorageOptions & {
    readonly signal?: AbortSignal;
    readonly now?: number;
  } = {},
): Promise<void> {
  throwIfBg3dOperationAborted(options.signal);
  if (isSampleBg3dModelId(id)) return;
  const authority = v12Authority(options);
  await authority.mutate("models", v12ManifestRefs, async (context) => {
    const current = parseV12ModelManifest(context.currentRaw);
    const record = current.records.find((candidate) => candidate.id === id);
    if (!record) {
      const currentRaw = serializeV12ModelManifest(current);
      return { nextRaw: currentRaw, nextRefs: v12ManifestRefs(currentRaw), result: undefined };
    }
    const deletedAt = options.now ?? context.now;
    if (!isSafeTimestamp(deletedAt)) throw createLibraryError("invalid-file");
    const receipt = await createStudioBg3dModelDeleteReceipt(authority, record, deletedAt);
    const deletions = [
      ...current.deletions.filter(({ id: receiptId }) => receiptId !== receipt.id),
      receipt,
    ].sort((left, right) => right.deletedAt - left.deletedAt || left.id.localeCompare(right.id))
      .slice(0, BG3D_MODEL_LIBRARY_V12_MAX_DELETION_RECEIPTS);
    const next = canonicalV12Manifest({
      ...current,
      revision: current.revision + 1,
      updatedAt: context.now,
      records: current.records.filter((candidate) => candidate.id !== id),
      thumbnails: current.thumbnails.filter((candidate) => candidate.id !== id),
      deletions,
    });
    const nextRaw = serializeV12ModelManifest(next);
    return { nextRaw, nextRefs: v12ManifestRefs(nextRaw), result: undefined };
  }, options.signal);
}
