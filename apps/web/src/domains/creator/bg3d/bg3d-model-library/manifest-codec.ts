import {
  STUDIO_BG3D_GLB_MAX_BYTES,
  STUDIO_BG3D_GLB_MIME_TYPE,
  type StudioBg3dGlbMetrics,
  type StudioBg3dGlbProfile,
} from "../studio-bg3d-glb-validation";
import {
  getStudioBg3dLibrariesAuthority,
  type StudioBg3dLibrariesAuthority,
  type StudioBg3dLibraryBlobReceipt,
} from "../studio-bg3d-libraries-sqlite-opfs-authority";
import {
  parseStudioBg3dModelSourceRestriction,
  type StudioBg3dModelSourceRestrictionV1,
} from "../studio-bg3d-model-source-restriction";
import { inspectStudioBg3dModelThumbnailDataUrl } from "../studio-bg3d-model-thumbnail-data";
import {
  STUDIO_BG3D_GLB_MIME,
  type StudioBg3dAttachmentRights,
} from "../studio-bg3d-scene-document";
import type { StudioOpfsContentHash } from "../../storage/opfs-asset-store";
import {
  BG3D_MODEL_MIN_GLB_BYTES,
  BG3D_MODEL_STORAGE_VERSION,
  BG3D_MODEL_VALIDATION_VERSION,
  canonicalizeBg3dModelHash,
  createLibraryError,
  hasSafeMetrics,
  hasSafeRights,
  isBg3dModelDeletionReceipt,
  isSafeBg3dModelStorageId,
  isSafeThumbnailCaptureRevision,
  isSafeTimestamp,
  isVerifiedBg3dModelRecord,
  normalizeModelName,
  type Bg3dModelDeletionReceipt,
  type Bg3dVerifiedStoredRecord,
} from "./contracts";

export const BG3D_MODEL_LIBRARY_V12_MANIFEST_KIND =
  "toonstudio-studio-bg3d-model-library-v12";
export const BG3D_MODEL_LIBRARY_V12_MANIFEST_VERSION = 1 as const;
export const BG3D_MODEL_LIBRARY_V12_MAX_ENTRIES = 512;
export const BG3D_MODEL_LIBRARY_V12_MAX_TOTAL_BYTES = 16 * 1024 * 1024 * 1024;
export const BG3D_MODEL_LIBRARY_V12_MAX_DELETION_RECEIPTS = 2_048;
export const BG3D_MODEL_LIBRARY_V12_MAX_MANIFEST_BYTES = 8 * 1024 * 1024;

const V12_MODEL_MANIFEST_KEYS = [
  "kind",
  "version",
  "revision",
  "updatedAt",
  "records",
  "thumbnails",
  "deletions",
] as const;
const V12_MODEL_RECORD_KEYS = [
  "id",
  "storageVersion",
  "name",
  "format",
  "createdAt",
  "updatedAt",
  "contentHash",
  "byteSize",
  "mime",
  "validationVersion",
  "validatedAt",
  "validatorProfile",
  "validatorMetrics",
  "rights",
  "blobRef",
] as const;
const V12_THUMBNAIL_KEYS = ["id", "ref", "updatedAt", "captureRevision"] as const;
const V12_BLOB_REF_KEYS = ["hash", "bytes", "mime"] as const;
const V12_DELETION_KEYS = ["id", "contentHash", "storageModelId", "deletedAt"] as const;

export interface Bg3dModelV12StoredRecord {
  readonly id: string;
  readonly storageVersion: typeof BG3D_MODEL_STORAGE_VERSION;
  readonly name: string;
  readonly format: "glb";
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly contentHash: `sha256:${string}`;
  readonly byteSize: number;
  readonly mime: typeof STUDIO_BG3D_GLB_MIME;
  readonly validationVersion: typeof BG3D_MODEL_VALIDATION_VERSION;
  readonly validatedAt: number;
  readonly validatorProfile: StudioBg3dGlbProfile;
  readonly validatorMetrics: StudioBg3dGlbMetrics;
  readonly rights: StudioBg3dAttachmentRights;
  readonly sourceRestriction?: StudioBg3dModelSourceRestrictionV1;
  readonly blobRef: StudioBg3dLibraryBlobReceipt;
}

export interface Bg3dModelV12ThumbnailRecord {
  readonly id: string;
  readonly ref: StudioBg3dLibraryBlobReceipt;
  readonly updatedAt: number;
  readonly captureRevision: number;
}

export interface Bg3dModelV12Manifest {
  readonly kind: typeof BG3D_MODEL_LIBRARY_V12_MANIFEST_KIND;
  readonly version: typeof BG3D_MODEL_LIBRARY_V12_MANIFEST_VERSION;
  readonly revision: number;
  readonly updatedAt: number;
  readonly records: readonly Bg3dModelV12StoredRecord[];
  readonly thumbnails: readonly Bg3dModelV12ThumbnailRecord[];
  readonly deletions: readonly Bg3dModelDeletionReceipt[];
}

export interface Bg3dModelV12StorageOptions {
  readonly authority?: StudioBg3dLibrariesAuthority;
}

function v12ExactObject(
  raw: unknown,
  keys: readonly string[],
): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const prototype = Object.getPrototypeOf(raw);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const own = Object.keys(raw);
  if (own.length !== keys.length || own.some((key) => !keys.includes(key))) return null;
  return raw as Record<string, unknown>;
}

function v12BlobRef(raw: unknown): StudioBg3dLibraryBlobReceipt | null {
  const value = v12ExactObject(raw, V12_BLOB_REF_KEYS);
  if (
    !value ||
    typeof value.hash !== "string" ||
    !/^sha256:[0-9a-f]{64}$/u.test(value.hash) ||
    !Number.isSafeInteger(value.bytes) ||
    (value.bytes as number) <= 0 ||
    typeof value.mime !== "string" ||
    value.mime.trim() !== value.mime ||
    value.mime.length === 0
  ) return null;
  return {
    hash: value.hash as StudioOpfsContentHash,
    bytes: value.bytes as number,
    mime: value.mime,
  };
}

function v12ModelRecord(raw: unknown): Bg3dModelV12StoredRecord | null {
  const hasRestriction = raw !== null && typeof raw === "object" && Object.hasOwn(raw, "sourceRestriction");
  const value = v12ExactObject(
    raw,
    hasRestriction ? [...V12_MODEL_RECORD_KEYS, "sourceRestriction"] : V12_MODEL_RECORD_KEYS,
  );
  if (!value) return null;
  const sourceRestriction = hasRestriction ? parseStudioBg3dModelSourceRestriction(value.sourceRestriction) : null;
  if (hasRestriction && sourceRestriction === null) return null;
  const blobRef = v12BlobRef(value.blobRef);
  if (
    value.storageVersion !== BG3D_MODEL_STORAGE_VERSION ||
    !isSafeBg3dModelStorageId(value.id) ||
    typeof value.name !== "string" ||
    normalizeModelName(`${value.name}.glb`) !== value.name ||
    value.format !== "glb" ||
    !isSafeTimestamp(value.createdAt) ||
    !isSafeTimestamp(value.updatedAt) ||
    (value.updatedAt as number) < (value.createdAt as number) ||
    canonicalizeBg3dModelHash(String(value.contentHash ?? "")) !== value.contentHash ||
    !Number.isSafeInteger(value.byteSize) ||
    (value.byteSize as number) < BG3D_MODEL_MIN_GLB_BYTES ||
    (value.byteSize as number) > STUDIO_BG3D_GLB_MAX_BYTES ||
    value.mime !== STUDIO_BG3D_GLB_MIME ||
    value.validationVersion !== BG3D_MODEL_VALIDATION_VERSION ||
    !isSafeTimestamp(value.validatedAt) ||
    (value.validatorProfile !== "mobile" && value.validatorProfile !== "desktop") ||
    !hasSafeMetrics(value.validatorMetrics) ||
    (value.validatorMetrics as StudioBg3dGlbMetrics).byteSize !== value.byteSize ||
    !hasSafeRights(value.rights) ||
    !blobRef ||
    blobRef.hash !== value.contentHash ||
    blobRef.bytes !== value.byteSize ||
    blobRef.mime !== STUDIO_BG3D_GLB_MIME_TYPE
  ) return null;
  return {
    id: value.id,
    storageVersion: BG3D_MODEL_STORAGE_VERSION,
    name: value.name,
    format: "glb",
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    contentHash: value.contentHash as `sha256:${string}`,
    byteSize: value.byteSize as number,
    mime: STUDIO_BG3D_GLB_MIME,
    validationVersion: BG3D_MODEL_VALIDATION_VERSION,
    validatedAt: value.validatedAt,
    validatorProfile: value.validatorProfile,
    validatorMetrics: Object.freeze({ ...(value.validatorMetrics as StudioBg3dGlbMetrics) }),
    rights: Object.freeze({ ...(value.rights as StudioBg3dAttachmentRights) }),
    ...(sourceRestriction ? { sourceRestriction } : {}),
    blobRef,
  };
}

function v12ThumbnailRecord(raw: unknown): Bg3dModelV12ThumbnailRecord | null {
  const value = v12ExactObject(raw, V12_THUMBNAIL_KEYS);
  const ref = v12BlobRef(value?.ref);
  if (
    !value ||
    !isSafeBg3dModelStorageId(value.id) ||
    !ref ||
    !ref.mime.startsWith("image/") ||
    !isSafeTimestamp(value.updatedAt) ||
    !isSafeThumbnailCaptureRevision(value.captureRevision)
  ) return null;
  return {
    id: value.id,
    ref,
    updatedAt: value.updatedAt,
    captureRevision: value.captureRevision,
  };
}

export function canonicalV12Manifest(manifest: Bg3dModelV12Manifest): Bg3dModelV12Manifest {
  return {
    kind: BG3D_MODEL_LIBRARY_V12_MANIFEST_KIND,
    version: BG3D_MODEL_LIBRARY_V12_MANIFEST_VERSION,
    revision: manifest.revision,
    updatedAt: manifest.updatedAt,
    records: [...manifest.records].sort((left, right) => left.id.localeCompare(right.id)),
    thumbnails: [...manifest.thumbnails].sort((left, right) => left.id.localeCompare(right.id)),
    deletions: [...manifest.deletions].sort((left, right) => left.id.localeCompare(right.id)),
  };
}

function emptyV12ModelManifest(): Bg3dModelV12Manifest {
  return canonicalV12Manifest({
    kind: BG3D_MODEL_LIBRARY_V12_MANIFEST_KIND,
    version: BG3D_MODEL_LIBRARY_V12_MANIFEST_VERSION,
    revision: 0,
    updatedAt: 0,
    records: [],
    thumbnails: [],
    deletions: [],
  });
}

export function serializeV12ModelManifest(manifest: Bg3dModelV12Manifest): string {
  const raw = JSON.stringify(canonicalV12Manifest(manifest));
  if (new TextEncoder().encode(raw).byteLength > BG3D_MODEL_LIBRARY_V12_MAX_MANIFEST_BYTES) {
    throw createLibraryError("storage-unavailable");
  }
  return raw;
}

export function parseV12ModelManifest(raw: string | null): Bg3dModelV12Manifest {
  if (raw === null) return emptyV12ModelManifest();
  if (new TextEncoder().encode(raw).byteLength > BG3D_MODEL_LIBRARY_V12_MAX_MANIFEST_BYTES) {
    throw createLibraryError("stored-metadata-mismatch");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw createLibraryError("stored-metadata-mismatch");
  }
  const value = v12ExactObject(parsed, V12_MODEL_MANIFEST_KEYS);
  if (
    !value ||
    value.kind !== BG3D_MODEL_LIBRARY_V12_MANIFEST_KIND ||
    value.version !== BG3D_MODEL_LIBRARY_V12_MANIFEST_VERSION ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 0 ||
    !isSafeTimestamp(value.updatedAt) ||
    !Array.isArray(value.records) ||
    !Array.isArray(value.thumbnails) ||
    !Array.isArray(value.deletions) ||
    value.records.length > BG3D_MODEL_LIBRARY_V12_MAX_ENTRIES ||
    value.thumbnails.length > BG3D_MODEL_LIBRARY_V12_MAX_ENTRIES ||
    value.deletions.length > BG3D_MODEL_LIBRARY_V12_MAX_DELETION_RECEIPTS
  ) throw createLibraryError("stored-metadata-mismatch");

  const records = value.records.map(v12ModelRecord);
  const thumbnails = value.thumbnails.map(v12ThumbnailRecord);
  const deletions = value.deletions.map((candidate) => {
    const exact = v12ExactObject(candidate, V12_DELETION_KEYS);
    return exact && isBg3dModelDeletionReceipt(exact) ? exact : null;
  });
  if (
    records.some((record) => !record) ||
    thumbnails.some((item) => !item) ||
    deletions.some((receipt) => !receipt)
  ) {
    throw createLibraryError("stored-metadata-mismatch");
  }
  const typedRecords = records as Bg3dModelV12StoredRecord[];
  const typedThumbnails = thumbnails as Bg3dModelV12ThumbnailRecord[];
  const typedDeletions = deletions as Bg3dModelDeletionReceipt[];
  if (
    new Set(typedRecords.map(({ id }) => id)).size !== typedRecords.length ||
    new Set(typedRecords.map(({ contentHash }) => contentHash)).size !== typedRecords.length ||
    new Set(typedThumbnails.map(({ id }) => id)).size !== typedThumbnails.length ||
    new Set(typedDeletions.map(({ id }) => id)).size !== typedDeletions.length ||
    typedThumbnails.some(({ id }) => !typedRecords.some((record) => record.id === id)) ||
    typedRecords.reduce((sum, record) => sum + record.byteSize, 0) >
      BG3D_MODEL_LIBRARY_V12_MAX_TOTAL_BYTES
  ) throw createLibraryError("stored-metadata-mismatch");
  const manifest = canonicalV12Manifest({
    kind: BG3D_MODEL_LIBRARY_V12_MANIFEST_KIND,
    version: BG3D_MODEL_LIBRARY_V12_MANIFEST_VERSION,
    revision: value.revision as number,
    updatedAt: value.updatedAt as number,
    records: typedRecords,
    thumbnails: typedThumbnails,
    deletions: typedDeletions,
  });
  if (JSON.stringify(manifest) !== raw) throw createLibraryError("stored-metadata-mismatch");
  return manifest;
}

export function v12ManifestRefs(raw: string | null): StudioOpfsContentHash[] {
  const manifest = parseV12ModelManifest(raw);
  return [
    ...manifest.records.map(({ blobRef }) => blobRef.hash),
    ...manifest.thumbnails.map(({ ref }) => ref.hash),
  ].sort();
}

export async function hydrateV12ModelRecord(
  record: Bg3dModelV12StoredRecord,
  authority: StudioBg3dLibrariesAuthority,
): Promise<Bg3dVerifiedStoredRecord> {
  const bytes = await authority.readBlob(record.blobRef);
  const hydrated: Bg3dVerifiedStoredRecord = Object.freeze({
    ...record,
    blob: new Blob([Uint8Array.from(bytes).buffer], { type: STUDIO_BG3D_GLB_MIME_TYPE }),
    thumbnail: null,
  });
  if (!isVerifiedBg3dModelRecord(hydrated)) throw createLibraryError("stored-metadata-mismatch");
  return hydrated;
}

export function v12Authority(options: Bg3dModelV12StorageOptions): StudioBg3dLibrariesAuthority {
  return options.authority ?? getStudioBg3dLibrariesAuthority();
}

export function bytesFromThumbnailDataUrl(dataUrl: string): {
  readonly bytes: Uint8Array;
  readonly mime: string;
} {
  const inspected = inspectStudioBg3dModelThumbnailDataUrl(dataUrl);
  if (!inspected) throw createLibraryError("invalid-file");
  const marker = ";base64,";
  const markerAt = inspected.dataUrl.indexOf(marker);
  try {
    const binary = atob(inspected.dataUrl.slice(markerAt + marker.length));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    if (bytes.byteLength !== inspected.byteLength) throw new Error("thumbnail-byte-length");
    return { bytes, mime: inspected.mime };
  } catch {
    throw createLibraryError("invalid-file");
  }
}

export function thumbnailDataUrlFromBytes(mime: string, bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.byteLength; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  const value = `data:${mime};base64,${btoa(binary)}`;
  const inspected = inspectStudioBg3dModelThumbnailDataUrl(value);
  if (!inspected || inspected.byteLength !== bytes.byteLength || inspected.mime !== mime) {
    throw createLibraryError("stored-metadata-mismatch");
  }
  return inspected.dataUrl;
}
