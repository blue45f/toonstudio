/**
 * OPFS content-addressed blob storage, commit markers, thumbnail reading, and orphan sweeps.
 */

import type { StudioOpfsAssetStore, StudioOpfsPutResult } from "../../storage/opfs-asset-store";
import type { StudioOpfsFileSystem } from "../../wasm64/core-runtime/studio-opfs-filesystem";
import {
  BLOB_PATH_PATTERN,
  COMMIT_KIND,
  COMMIT_PATH_PATTERN,
  COMMIT_VERSION,
  type CasCommitV1,
  type CasDescriptor,
  type ModelManifestV1,
  SAFE_IMAGE_MIMES,
  type StudioVrmAssetCleanupResult,
  type StudioVrmAssetHash,
  type StudioVrmThumbnailAsset,
  type TextureManifestV1,
  UTF8,
  UTF8_DECODER,
} from "./contracts";
import {
  exactRecord,
  fail,
  hash,
  safeInteger,
  storageFailure,
  throwIfAborted,
  uniqueLiveHashes,
  validMime,
  validTimestamp,
} from "./validation";

function commitPath(contentHash: StudioVrmAssetHash): string {
  return `commits/${contentHash.slice("sha256:".length)}.json`;
}

export function studioVrmAssetCommitPath(contentHash: StudioVrmAssetHash): string {
  return commitPath(contentHash);
}

function canonicalCommit(descriptor: CasDescriptor, createdAt: number): CasCommitV1 {
  return {
    kind: COMMIT_KIND,
    version: COMMIT_VERSION,
    hash: descriptor.hash,
    byteLength: descriptor.byteLength,
    mimeType: descriptor.mimeType,
    createdAt,
  };
}

function parseCommit(raw: Uint8Array, expected?: CasDescriptor): CasCommitV1 {
  let text: string;
  let decoded: unknown;
  try {
    text = UTF8_DECODER.decode(raw);
    decoded = JSON.parse(text) as unknown;
  } catch (cause) {
    fail("corrupt", "VRM OPFS commit marker is corrupt.", cause);
  }
  const record = exactRecord(decoded, [
    "byteLength",
    "createdAt",
    "hash",
    "kind",
    "mimeType",
    "version",
  ]);
  const contentHash = record ? hash(record.hash) : null;
  if (
    !record
    || record.kind !== COMMIT_KIND
    || record.version !== COMMIT_VERSION
    || !contentHash
    || !safeInteger(record.byteLength, 1)
    || !validMime(record.mimeType)
    || !validTimestamp(record.createdAt)
  ) fail("corrupt", "VRM OPFS commit marker envelope is invalid.");
  const commit = canonicalCommit({
    hash: contentHash,
    byteLength: record.byteLength,
    mimeType: record.mimeType,
  }, record.createdAt);
  if (JSON.stringify(commit) !== text) {
    fail("corrupt", "VRM OPFS commit marker is not canonical JSON.");
  }
  if (
    expected
    && (
      commit.hash !== expected.hash
      || commit.byteLength !== expected.byteLength
      || commit.mimeType !== expected.mimeType
    )
  ) fail("corrupt", "VRM OPFS commit marker does not match the SQLite manifest.");
  return commit;
}

export interface CasBlobStorageContext {
  readonly fs: () => StudioOpfsFileSystem;
  readonly assets: () => StudioOpfsAssetStore;
  readonly now: () => number;
  readonly observedOrphans: Set<string>;
}

export async function committedBlob(
  context: CasBlobStorageContext,
  descriptor: CasDescriptor,
  bytes: Uint8Array,
  signal: AbortSignal | undefined,
): Promise<boolean> {
  const { fs, assets, now } = context;
  throwIfAborted(signal);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== descriptor.byteLength) {
    fail("invalid", "VRM CAS byte length does not match its descriptor.");
  }
  let result: StudioOpfsPutResult;
  try {
    result = await assets().put(Uint8Array.from(bytes), {
      mime: descriptor.mimeType,
      codec: "identity",
    });
  } catch (cause) {
    storageFailure(cause, "blob write");
  }
  throwIfAborted(signal);
  if (result.ref.hash !== descriptor.hash || result.ref.bytes !== descriptor.byteLength) {
    fail("invalid", "VRM CAS SHA-256 does not match the expected content identity.");
  }
  let verified: Uint8Array | null;
  try {
    verified = await assets().get(descriptor.hash, { verify: true });
  } catch (cause) {
    storageFailure(cause, "blob write verification");
  }
  if (!verified || verified.byteLength !== descriptor.byteLength) {
    fail("corrupt", "VRM CAS blob could not be verified after write.");
  }
  const markerPath = commitPath(descriptor.hash);
  const existingMarker = await fs().read(markerPath);
  if (existingMarker) {
    parseCommit(existingMarker, descriptor);
  } else {
    const marker = JSON.stringify(canonicalCommit(descriptor, now()));
    await fs().write(markerPath, UTF8.encode(marker));
    const persistedMarker = await fs().read(markerPath);
    if (!persistedMarker) fail("corrupt", "VRM OPFS commit marker disappeared after write.");
    parseCommit(persistedMarker, descriptor);
  }
  return result.deduped;
}

export async function readCommittedBlob(
  context: CasBlobStorageContext,
  descriptor: CasDescriptor,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  const { fs, assets } = context;
  throwIfAborted(signal);
  const marker = await fs().read(commitPath(descriptor.hash));
  if (!marker) fail("corrupt", "VRM OPFS commit marker is missing.");
  parseCommit(marker, descriptor);
  let bytes: Uint8Array | null;
  try {
    bytes = await assets().get(descriptor.hash, { verify: true });
  } catch (cause) {
    storageFailure(cause, "blob read verification");
  }
  throwIfAborted(signal);
  if (!bytes || bytes.byteLength !== descriptor.byteLength) {
    fail("corrupt", "VRM OPFS blob is missing, truncated, or hash-mismatched.");
  }
  return Uint8Array.from(bytes);
}

export async function readThumbnail(
  context: CasBlobStorageContext,
  descriptor: CasDescriptor | null,
  signal: AbortSignal | undefined,
): Promise<StudioVrmThumbnailAsset | null> {
  if (!descriptor) return null;
  if (!SAFE_IMAGE_MIMES.has(descriptor.mimeType)) {
    fail("corrupt", "VRM thumbnail manifest MIME is invalid.");
  }
  return {
    bytes: await readCommittedBlob(context, descriptor, signal),
    mimeType: descriptor.mimeType as StudioVrmThumbnailAsset["mimeType"],
  };
}

export async function cleanupOrphanedCasAssets(
  context: CasBlobStorageContext,
  models: ModelManifestV1,
  textures: TextureManifestV1,
  maxRemovals: number,
  graceMs: number,
  signal: AbortSignal | undefined,
): Promise<StudioVrmAssetCleanupResult> {
  const { fs, assets, now, observedOrphans } = context;
  const live = new Set(uniqueLiveHashes(models, textures));
  const indexed = new Map(
    (await assets().list()).map((entry) => [entry.hash, entry] as const),
  );
  const markerPaths = await fs().list("commits/");
  const blobPaths = await fs().list("blobs/");
  const candidateHashes = new Set<StudioVrmAssetHash>();
  for (const contentHash of indexed.keys()) {
    if (!live.has(contentHash)) candidateHashes.add(contentHash);
  }
  for (const path of markerPaths) {
    const match = COMMIT_PATH_PATTERN.exec(path);
    const contentHash = match ? hash(`sha256:${match[1]}`) : null;
    if (contentHash && !live.has(contentHash)) candidateHashes.add(contentHash);
  }
  for (const path of blobPaths) {
    const match = BLOB_PATH_PATTERN.exec(path);
    const contentHash = match ? hash(`sha256:${match[1]}`) : null;
    if (contentHash && !live.has(contentHash)) candidateHashes.add(contentHash);
  }

  let removedAssets = 0;
  let removedPaths = 0;
  let retainedInGrace = 0;
  const nextObserved = new Set<string>();
  for (const contentHash of [...candidateHashes].sort()) {
    if (removedAssets >= maxRemovals) break;
    throwIfAborted(signal);
    const markerPath = commitPath(contentHash);
    const markerBytes = await fs().read(markerPath);
    const oldEnough = (() => {
      if (!markerBytes) {
        return observedOrphans.has(contentHash) || graceMs === 0;
      }
      try {
        return now() - parseCommit(markerBytes).createdAt >= graceMs;
      } catch {
        return observedOrphans.has(contentHash) || graceMs === 0;
      }
    })();
    if (!oldEnough) {
      retainedInGrace += 1;
      nextObserved.add(contentHash);
      continue;
    }
    if (await assets().delete(contentHash)) removedPaths += 1;
    if (await fs().remove(markerPath)) removedPaths += 1;
    for (const path of blobPaths) {
      const match = BLOB_PATH_PATTERN.exec(path);
      if (match?.[1] === contentHash.slice("sha256:".length)) {
        if (await fs().remove(path)) removedPaths += 1;
      }
    }
    removedAssets += 1;
  }
  observedOrphans.clear();
  for (const contentHash of nextObserved) observedOrphans.add(contentHash);
  return {
    removedAssets,
    removedPaths,
    retainedInGrace,
    observedForNextPass: observedOrphans.size,
  };
}
