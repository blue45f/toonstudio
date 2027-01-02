/**
 * Error helpers, canonical validators, entry decoders, and base manifest parsers
 * for the V12 SQLite/OPFS VRM asset repository.
 */

import { isStudioOpfsError } from "../../wasm64/core-runtime/studio-opfs-filesystem";
import {
  STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_KIND,
  STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_MIME,
  STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_SCHEMA_VERSION,
  type StudioVrmTexturePaintArtifactMetadata,
} from "../studio-vrm-texture-paint-artifact";
import {
  type CasDescriptor,
  HASH_PATTERN,
  ID_PATTERN,
  MANIFEST_VERSION,
  MODEL_MANIFEST_KIND,
  type ModelManifestEntry,
  type ModelManifestV1,
  SAFE_IMAGE_MIMES,
  type SampleThumbnailEntry,
  type SaveStudioVrmTextureAssetInput,
  STUDIO_VRM_MODEL_ASSET_LIMITS,
  STUDIO_VRM_TEXTURE_ASSET_LIMITS,
  type StudioVrmAssetHash,
  type StudioVrmAssetRepositoryErrorCode,
  type StudioVrmAssetRepositoryDetailCode,
  StudioVrmAssetRepositoryError,
  type StudioVrmModelAssetMetadata,
  TEXTURE_MANIFEST_KIND,
  type TextureManifestEntry,
  type TextureManifestV1,
  UTF8,
  VRM_MIME,
} from "./contracts";

export function fail(
  code: StudioVrmAssetRepositoryErrorCode,
  message: string,
  cause?: unknown,
  detailCode?: StudioVrmAssetRepositoryDetailCode,
): never {
  throw new StudioVrmAssetRepositoryError(
    code,
    message,
    cause === undefined ? undefined : { cause },
    detailCode,
  );
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) fail("aborted", "VRM 자산 저장 작업이 취소됐어요.", signal.reason, "aborted");
}

export function storageFailure(cause: unknown, operation: string): never {
  if (cause instanceof StudioVrmAssetRepositoryError) throw cause;
  if (isStudioOpfsError(cause)) {
    if (cause.code === "CORRUPT_ENTRY" || cause.code === "INTEGRITY_FAILED") {
      fail("corrupt", `VRM OPFS ${operation} integrity check failed.`, cause);
    }
    if (cause.code === "QUOTA_EXCEEDED") {
      fail("limit", `VRM OPFS ${operation} exceeded the available quota.`, cause);
    }
  }
  fail("unavailable", `VRM SQLite/OPFS ${operation} failed.`, cause);
}

/** Canonical manifests use deterministic UTF-16 code-unit order, matching JSON key routing. */
export function compareManifestKeys(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function exactRecord(value: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  try {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    if (Object.getOwnPropertySymbols(value).length > 0) return null;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const actual = Object.keys(descriptors).sort();
    const expected = [...keys].sort();
    if (
      actual.length !== expected.length
      || actual.some((key, index) => key !== expected[index])
      || actual.some((key) => {
        const descriptor = descriptors[key];
        return descriptor === undefined || !("value" in descriptor) || !descriptor.enumerable;
      })
    ) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function hash(value: unknown): StudioVrmAssetHash | null {
  return typeof value === "string" && HASH_PATTERN.test(value)
    ? value as StudioVrmAssetHash
    : null;
}

export function safeInteger(value: unknown, minimum = 0): value is number {
  return Number.isSafeInteger(value) && (value as number) >= minimum;
}

export function validTimestamp(value: unknown): value is number {
  return safeInteger(value, 0);
}

export function validMime(value: unknown): value is string {
  return typeof value === "string"
    && value.length >= 3
    && value.length <= 96
    && /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/u.test(value);
}

export function normalizeName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (normalized !== value || normalized.length < 1 || normalized.length > 120) return null;
  return Array.from(normalized).some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code <= 0x1f || code === 0x7f;
  }) ? null : normalized;
}

function casDescriptor(value: unknown): CasDescriptor | null {
  const record = exactRecord(value, ["byteLength", "hash", "mimeType"]);
  if (!record) return null;
  const contentHash = hash(record.hash);
  if (!contentHash || !safeInteger(record.byteLength, 1) || !validMime(record.mimeType)) return null;
  return {
    hash: contentHash,
    byteLength: record.byteLength,
    mimeType: record.mimeType,
  };
}

export function modelEntry(value: unknown): ModelManifestEntry | null {
  const record = exactRecord(value, [
    "blob",
    "byteSize",
    "contentHash",
    "createdAt",
    "id",
    "mimeType",
    "name",
    "thumbnail",
    "updatedAt",
    "validationVersion",
  ]);
  if (!record) return null;
  const contentHash = hash(record.contentHash);
  const blob = casDescriptor(record.blob);
  const name = normalizeName(record.name);
  const thumbnail = record.thumbnail === null ? null : casDescriptor(record.thumbnail);
  if (
    typeof record.id !== "string"
    || !ID_PATTERN.test(record.id)
    || !name
    || !contentHash
    || !blob
    || blob.hash !== contentHash
    || blob.byteLength !== record.byteSize
    || blob.mimeType !== VRM_MIME
    || record.mimeType !== VRM_MIME
    || !safeInteger(record.byteSize, 1)
    || record.byteSize > STUDIO_VRM_MODEL_ASSET_LIMITS.maxModelBytes
    || !safeInteger(record.validationVersion, 1)
    || !validTimestamp(record.createdAt)
    || !validTimestamp(record.updatedAt)
    || record.updatedAt < record.createdAt
    || (record.thumbnail !== null && (!thumbnail || !SAFE_IMAGE_MIMES.has(thumbnail.mimeType)))
    || (thumbnail?.byteLength ?? 0) > STUDIO_VRM_MODEL_ASSET_LIMITS.maxThumbnailBytes
  ) return null;
  return {
    id: record.id,
    name,
    contentHash,
    byteSize: record.byteSize,
    mimeType: VRM_MIME,
    validationVersion: record.validationVersion,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    blob,
    thumbnail,
  };
}

export function sampleThumbnailEntry(value: unknown): SampleThumbnailEntry | null {
  const record = exactRecord(value, ["blob", "id", "updatedAt"]);
  const blob = record ? casDescriptor(record.blob) : null;
  if (
    !record
    || typeof record.id !== "string"
    || !ID_PATTERN.test(record.id)
    || !blob
    || !SAFE_IMAGE_MIMES.has(blob.mimeType)
    || blob.byteLength > STUDIO_VRM_MODEL_ASSET_LIMITS.maxThumbnailBytes
    || !validTimestamp(record.updatedAt)
  ) return null;
  return { id: record.id, blob, updatedAt: record.updatedAt };
}

export function textureReceipt(value: unknown): StudioVrmTexturePaintArtifactMetadata | null {
  const record = exactRecord(value, [
    "bindingKey",
    "byteLength",
    "contentHash",
    "height",
    "kind",
    "mimeType",
    "schemaVersion",
    "width",
  ]);
  const contentHash = record ? hash(record.contentHash) : null;
  if (
    !record
    || record.schemaVersion !== STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_SCHEMA_VERSION
    || record.kind !== STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_KIND
    || typeof record.bindingKey !== "string"
    || !/^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,255}$/u.test(record.bindingKey)
    || !contentHash
    || record.mimeType !== STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_MIME
    || !safeInteger(record.byteLength, 1)
    || !safeInteger(record.width, 1)
    || !safeInteger(record.height, 1)
  ) return null;
  return {
    schemaVersion: STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_SCHEMA_VERSION,
    kind: STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_KIND,
    bindingKey: record.bindingKey,
    contentHash,
    mimeType: STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_MIME,
    byteLength: record.byteLength,
    width: record.width,
    height: record.height,
  };
}

export function textureEntry(value: unknown): TextureManifestEntry | null {
  const record = exactRecord(value, ["blob", "contentHash", "receipt"]);
  const contentHash = record ? hash(record.contentHash) : null;
  const receipt = record ? textureReceipt(record.receipt) : null;
  const blob = record ? casDescriptor(record.blob) : null;
  if (
    !contentHash
    || !receipt
    || !blob
    || receipt.contentHash !== contentHash
    || blob.hash !== contentHash
    || blob.byteLength !== receipt.byteLength
    || blob.mimeType !== STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_MIME
  ) return null;
  return { contentHash, receipt, blob };
}

function emptyModelManifest(): ModelManifestV1 {
  return {
    kind: MODEL_MANIFEST_KIND,
    version: MANIFEST_VERSION,
    generation: 0,
    models: [],
    sampleThumbnails: [],
  };
}

function emptyTextureManifest(): TextureManifestV1 {
  return {
    kind: TEXTURE_MANIFEST_KIND,
    version: MANIFEST_VERSION,
    generation: 0,
    artifacts: [],
  };
}

export function canonicalModelManifest(value: ModelManifestV1): ModelManifestV1 {
  return {
    kind: MODEL_MANIFEST_KIND,
    version: MANIFEST_VERSION,
    generation: value.generation,
    models: [...value.models].sort((left, right) => compareManifestKeys(left.id, right.id)),
    sampleThumbnails: [...value.sampleThumbnails]
      .sort((left, right) => compareManifestKeys(left.id, right.id)),
  };
}

export function canonicalTextureManifest(value: TextureManifestV1): TextureManifestV1 {
  return {
    kind: TEXTURE_MANIFEST_KIND,
    version: MANIFEST_VERSION,
    generation: value.generation,
    artifacts: [...value.artifacts]
      .sort((left, right) => compareManifestKeys(left.contentHash, right.contentHash)),
  };
}

export function encodedBytes(value: string): number {
  return UTF8.encode(value).byteLength;
}

export function checkedAggregate(
  values: readonly number[],
  maximum: number,
  code: StudioVrmAssetRepositoryErrorCode,
  message: string,
): number {
  let total = 0;
  for (const value of values) {
    if (!safeInteger(value, 0) || value > maximum - total) fail(code, message);
    total += value;
  }
  return total;
}

export function nextManifestGeneration(current: number): number {
  if (!safeInteger(current, 0) || current >= Number.MAX_SAFE_INTEGER) {
    fail("limit", "VRM asset manifest generation is exhausted.");
  }
  return current + 1;
}

export function parseModelManifest(raw: string | null): ModelManifestV1 {
  if (raw === null) return emptyModelManifest();
  if (encodedBytes(raw) > STUDIO_VRM_MODEL_ASSET_LIMITS.maxManifestBytes) {
    fail("limit", "VRM model SQLite manifest exceeds its byte limit.");
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch (cause) {
    fail("corrupt", "VRM model SQLite manifest JSON is corrupt.", cause);
  }
  const record = exactRecord(decoded, [
    "generation",
    "kind",
    "models",
    "sampleThumbnails",
    "version",
  ]);
  if (
    !record
    || record.kind !== MODEL_MANIFEST_KIND
    || record.version !== MANIFEST_VERSION
    || !safeInteger(record.generation, 0)
    || !Array.isArray(record.models)
    || !Array.isArray(record.sampleThumbnails)
    || record.models.length > STUDIO_VRM_MODEL_ASSET_LIMITS.maxModels
    || record.sampleThumbnails.length > STUDIO_VRM_MODEL_ASSET_LIMITS.maxSampleThumbnails
  ) fail("corrupt", "VRM model SQLite manifest envelope is invalid.");
  const models = record.models.map(modelEntry);
  const thumbnails = record.sampleThumbnails.map(sampleThumbnailEntry);
  if (models.some((entry) => entry === null) || thumbnails.some((entry) => entry === null)) {
    fail("corrupt", "VRM model SQLite manifest contains an invalid entry.");
  }
  const modelIds = new Set(models.map((entry) => entry!.id));
  const hashes = new Set(models.map((entry) => entry!.contentHash));
  const thumbnailIds = new Set(thumbnails.map((entry) => entry!.id));
  if (
    modelIds.size !== models.length
    || hashes.size !== models.length
    || thumbnailIds.size !== thumbnails.length
  ) fail("corrupt", "VRM model SQLite manifest contains duplicate identities.");
  const manifest = canonicalModelManifest({
    kind: MODEL_MANIFEST_KIND,
    version: MANIFEST_VERSION,
    generation: record.generation,
    models: models as ModelManifestEntry[],
    sampleThumbnails: thumbnails as SampleThumbnailEntry[],
  });
  checkedAggregate(
    manifest.models.map((entry) => entry.byteSize),
    STUDIO_VRM_MODEL_ASSET_LIMITS.maxAggregateModelBytes,
    "corrupt",
    "VRM model SQLite manifest exceeds its aggregate model byte limit.",
  );
  if (JSON.stringify(manifest) !== raw) {
    fail("corrupt", "VRM model SQLite manifest is not canonical JSON.");
  }
  return manifest;
}

export function parseTextureManifest(raw: string | null): TextureManifestV1 {
  if (raw === null) return emptyTextureManifest();
  if (encodedBytes(raw) > STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxManifestBytes) {
    fail("limit", "VRM texture SQLite manifest exceeds its byte limit.");
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw) as unknown;
  } catch (cause) {
    fail("corrupt", "VRM texture SQLite manifest JSON is corrupt.", cause);
  }
  const record = exactRecord(decoded, ["artifacts", "generation", "kind", "version"]);
  if (
    !record
    || record.kind !== TEXTURE_MANIFEST_KIND
    || record.version !== MANIFEST_VERSION
    || !safeInteger(record.generation, 0)
    || !Array.isArray(record.artifacts)
    || record.artifacts.length > STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxArtifacts
  ) fail("corrupt", "VRM texture SQLite manifest envelope is invalid.");
  const artifacts = record.artifacts.map(textureEntry);
  if (artifacts.some((entry) => entry === null)) {
    fail("corrupt", "VRM texture SQLite manifest contains an invalid entry.");
  }
  const hashes = new Set(artifacts.map((entry) => entry!.contentHash));
  if (hashes.size !== artifacts.length) {
    fail("corrupt", "VRM texture SQLite manifest contains duplicate hashes.");
  }
  const manifest = canonicalTextureManifest({
    kind: TEXTURE_MANIFEST_KIND,
    version: MANIFEST_VERSION,
    generation: record.generation,
    artifacts: artifacts as TextureManifestEntry[],
  });
  checkedAggregate(
    manifest.artifacts.map((entry) => entry.receipt.byteLength),
    STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxAggregateBytes,
    "corrupt",
    "VRM texture SQLite manifest exceeds its aggregate artifact byte limit.",
  );
  if (JSON.stringify(manifest) !== raw) {
    fail("corrupt", "VRM texture SQLite manifest is not canonical JSON.");
  }
  return manifest;
}

export function manifestChecksum(value: string): string {
  let checksum = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    checksum ^= value.charCodeAt(index);
    checksum = Math.imul(checksum, 0x01000193);
  }
  return (checksum >>> 0).toString(16).padStart(8, "0");
}

export function modelMetadata(entry: ModelManifestEntry): StudioVrmModelAssetMetadata {
  return {
    id: entry.id,
    name: entry.name,
    contentHash: entry.contentHash,
    byteSize: entry.byteSize,
    mimeType: VRM_MIME,
    validationVersion: entry.validationVersion,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    hasThumbnail: entry.thumbnail !== null,
  };
}

export function uniqueLiveHashes(
  models: ModelManifestV1,
  textures: TextureManifestV1,
): StudioVrmAssetHash[] {
  const hashes = new Set<StudioVrmAssetHash>();
  for (const entry of models.models) {
    hashes.add(entry.blob.hash);
    if (entry.thumbnail) hashes.add(entry.thumbnail.hash);
  }
  for (const entry of models.sampleThumbnails) hashes.add(entry.blob.hash);
  for (const entry of textures.artifacts) hashes.add(entry.blob.hash);
  return [...hashes].sort();
}

export function unionLiveHashes(
  previousModels: ModelManifestV1,
  previousTextures: TextureManifestV1,
  nextModels: ModelManifestV1,
  nextTextures: TextureManifestV1,
): StudioVrmAssetHash[] {
  return [...new Set([
    ...uniqueLiveHashes(previousModels, previousTextures),
    ...uniqueLiveHashes(nextModels, nextTextures),
  ])].sort();
}

function resolvedTextureLimit(
  value: number | undefined,
  maximum: number,
  label: string,
): number {
  if (value === undefined) return maximum;
  if (!safeInteger(value, 1) || value > maximum) {
    fail("limit", `${label} exceeds the hard V12 texture asset limit.`);
  }
  return value;
}

export function resolveTextureLimits(value: SaveStudioVrmTextureAssetInput["limits"]): {
  maxArtifactBytes: number;
  maxAggregateBytes: number;
} {
  if (value?.maxArtifacts !== undefined) {
    resolvedTextureLimit(
      value.maxArtifacts,
      STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxArtifacts,
      "maxArtifacts",
    );
  }
  return {
    maxArtifactBytes: resolvedTextureLimit(
      value?.maxArtifactBytes,
      STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxArtifactBytes,
      "maxArtifactBytes",
    ),
    maxAggregateBytes: resolvedTextureLimit(
      value?.maxAggregateBytes,
      STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxAggregateBytes,
      "maxAggregateBytes",
    ),
  };
}

export function decodedManifestVersion(raw: string): unknown {
  try {
    const decoded = JSON.parse(raw) as unknown;
    return typeof decoded === "object" && decoded !== null && !Array.isArray(decoded)
      ? (decoded as Record<string, unknown>).version
      : null;
  } catch {
    return null;
  }
}
