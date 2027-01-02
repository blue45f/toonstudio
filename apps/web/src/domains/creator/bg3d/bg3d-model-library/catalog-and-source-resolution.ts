import {
  bundledEnvironmentImportMetadata,
  copyStudioBg3dBundledEnvironmentLibraryEntries,
} from "../studio-bg3d-bundled-environment-library";
import {
  loadStudioBg3dBundledEnvironmentSource,
  releaseStudioBg3dBundledEnvironmentSource,
} from "../studio-bg3d-bundled-environment-loader";
import {
  isStudioBg3dBundleAssetId,
  loadStudioBg3dBundleThemePackRecord,
} from "../studio-bg3d-bundle-asset-loader";
import {
  STUDIO_BG3D_ENVIRONMENT_ASSETS,
  getStudioBg3dEnvironmentAsset,
} from "../studio-bg3d-environment-catalog";
import type { StudioBg3dGlbValidationExecutionBackend } from "../studio-bg3d-glb-validation-worker-client";
import {
  readStudioBg3dModelSourceSnapshot,
  type StudioBg3dModelSourceSnapshot,
} from "../studio-bg3d-model-source-storage";
import { normalizeStudioBg3dModelThumbnailDataUrl } from "../studio-bg3d-model-thumbnail-data";
import {
  STUDIO_BG3D_GLB_MIME,
  type StudioBg3dAttachmentSource,
  type StudioBg3dModelAttachment,
} from "../studio-bg3d-scene-document";
import {
  BG3D_MODEL_LEGACY_EXTERNAL_STATUS_MESSAGE,
  BG3D_MODEL_LEGACY_GLB_STATUS_MESSAGE,
  BG3D_MODEL_VERIFIED_STATUS_MESSAGE,
  FORBIDDEN_SCENE_IDS,
  SCENE_ATTACHMENT_ID_PATTERN,
  attachmentFileName,
  createLibraryError,
  createOpaqueId,
  isBaseStoredRecord,
  isVerifiedBg3dModelRecord,
  throwIfBg3dOperationAborted,
  type Bg3dModelDatabaseOperationOptions,
  type Bg3dModelImportItem,
  type Bg3dModelLibraryEntry,
  type Bg3dModelStoredRecord,
  type Bg3dModelUploadSource,
  type Bg3dModelVerificationOptions,
  type Bg3dVerifiedStoredRecord,
  type SampleBg3dModel,
} from "./contracts";
import {
  parseV12ModelManifest,
  v12Authority,
  type Bg3dModelV12StorageOptions,
} from "./manifest-codec";
import { prepareVerifiedBg3dModelRecordWithSourceReader } from "./verification-pipeline";

// Deployment-owned environments include original CC0 scenes and explicitly licensed provider
// outputs. Their immutable hashes/sizes are checked before the existing BG3D validator and renderer
// admit them; rights are projected from each catalog entry instead of being widened to CC0.
export const SAMPLE_BG3D_MODELS: SampleBg3dModel[] =
  STUDIO_BG3D_ENVIRONMENT_ASSETS.map((asset) => Object.freeze({
    id: asset.id,
    name: asset.name,
    url: asset.url,
    thumbnail: asset.thumbnailUrl,
    format: "glb",
    contentHash: asset.sha256,
    byteSize: asset.byteSize,
  }));

export const SAMPLE_BG3D_MODEL_ENTRIES: Bg3dModelLibraryEntry[] =
  copyStudioBg3dBundledEnvironmentLibraryEntries();

export function isSampleBg3dModelId(id: string): boolean {
  return SAMPLE_BG3D_MODELS.some((sample) => sample.id === id);
}

const bundledEnvironmentRecordPromiseById = new Map<
  string,
  Promise<Bg3dVerifiedStoredRecord>
>();

export async function loadBundledEnvironmentRecord(
  id: string,
  signal?: AbortSignal,
  executionBackend?: StudioBg3dGlbValidationExecutionBackend,
): Promise<Bg3dVerifiedStoredRecord | null> {
  const asset = getStudioBg3dEnvironmentAsset(id);
  if (!asset) {
    return loadStudioBg3dBundleThemePackRecord(
      id,
      signal,
      executionBackend,
      prepareVerifiedBg3dModelRecord,
    );
  }
  throwIfBg3dOperationAborted(signal);
  let pending = bundledEnvironmentRecordPromiseById.get(asset.id);
  if (!pending) {
    pending = loadStudioBg3dBundledEnvironmentSource(asset.id).then(async (source) => {
      try {
        return await prepareVerifiedBg3dModelRecord({
          file: {
            name: asset.fileName,
            size: asset.byteSize,
            type: source.mimeType,
            arrayBuffer: () => Promise.resolve(
              Uint8Array.from(source.bytes).buffer as ArrayBuffer,
            ),
          },
          ...bundledEnvironmentImportMetadata(asset),
        }, {
          // Passing the strictest product profile here means the catalog cannot claim usability for
          // a bundled scene that only a desktop document can admit. Runtime admission still repeats
          // validation against the active document's exact budgets.
          profile: "mobile",
          idFactory: () => asset.id,
          now: 0,
          executionBackend,
        });
      } finally {
        // The verified record owns its Blob. Retaining the deployment Uint8Array as well would
        // double memory, and retaining a same-size/hash-mismatched response would make retries
        // fail until a page reload even after the CDN is healthy again.
        releaseStudioBg3dBundledEnvironmentSource(asset.id);
      }
    });
    bundledEnvironmentRecordPromiseById.set(asset.id, pending);
    void pending.catch(() => {
      if (bundledEnvironmentRecordPromiseById.get(asset.id) === pending) {
        bundledEnvironmentRecordPromiseById.delete(asset.id);
      }
    });
  }
  const record = await pending;
  throwIfBg3dOperationAborted(signal);
  return record;
}

/** 정확한 배포 ID는 기존 조회와 같이 우선하며 local source는 잠금 안의 실제 CAS와 결합한다. */
export async function readStudioBg3dModelSourceSnapshotV12(
  id: string,
  options: Bg3dModelV12StorageOptions & Bg3dModelDatabaseOperationOptions = {},
): Promise<StudioBg3dModelSourceSnapshot | null> {
  return readStudioBg3dModelSourceSnapshot(
    id,
    {
      authority: v12Authority(options),
      parseManifest: parseV12ModelManifest,
      loadBundled: (sourceId, signal) =>
        loadBundledEnvironmentRecord(sourceId, signal, options.executionBackend),
    },
    options.signal,
  );
}

export async function prepareVerifiedBg3dModelRecordInternal(
  input: Bg3dModelUploadSource | Bg3dModelImportItem,
  options: Bg3dModelVerificationOptions & Bg3dModelV12StorageOptions = {},
  alreadyCountedHashes: ReadonlySet<string> = new Set(),
): Promise<Bg3dVerifiedStoredRecord> {
  return prepareVerifiedBg3dModelRecordWithSourceReader(
    input,
    options,
    (id) => readStudioBg3dModelSourceSnapshotV12(id, options),
    alreadyCountedHashes,
  );
}

export async function prepareVerifiedBg3dModelRecord(
  input: Bg3dModelUploadSource | Bg3dModelImportItem,
  options: Bg3dModelVerificationOptions = {},
): Promise<Bg3dVerifiedStoredRecord> {
  return prepareVerifiedBg3dModelRecordInternal(input, options);
}

function libraryStatus(record: Bg3dModelStoredRecord): Pick<
  Bg3dModelLibraryEntry,
  "status" | "canUse" | "statusMessage" | "contentHash" | "byteSize" | "commercialUse"
> {
  if (isVerifiedBg3dModelRecord(record)) {
    return {
      status: "verified",
      canUse: true,
      statusMessage: BG3D_MODEL_VERIFIED_STATUS_MESSAGE,
      contentHash: record.contentHash,
      byteSize: record.byteSize,
      commercialUse: record.rights.commercialUse,
    };
  }
  return {
    status: "legacy-reimport-required",
    canUse: false,
    statusMessage:
      record.format === "glb"
        ? BG3D_MODEL_LEGACY_GLB_STATUS_MESSAGE
        : BG3D_MODEL_LEGACY_EXTERNAL_STATUS_MESSAGE,
    contentHash: null,
    byteSize: null,
    commercialUse: false,
  };
}

export function withDefaultBg3dModelEntry(
  storedModels: readonly Bg3dModelStoredRecord[],
  thumbnails: Partial<Record<string, string | null>> = {},
): Bg3dModelLibraryEntry[] {
  const sampleEntries = SAMPLE_BG3D_MODEL_ENTRIES.map((entry) => ({
    ...entry,
    thumbnail: normalizeStudioBg3dModelThumbnailDataUrl(thumbnails[entry.id])
      ?? normalizeStudioBg3dModelThumbnailDataUrl(entry.thumbnail)
      ?? entry.thumbnail,
  }));
  const uploadedEntries = storedModels
    .filter(isBaseStoredRecord)
    .slice()
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .map<Bg3dModelLibraryEntry>((record) => ({
      id: record.id,
      name: record.name,
      format: record.format,
      source: "indexed-db",
      thumbnail: normalizeStudioBg3dModelThumbnailDataUrl(thumbnails[record.id])
        ?? normalizeStudioBg3dModelThumbnailDataUrl(record.thumbnail),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      ...libraryStatus(record),
    }));
  return [...sampleEntries, ...uploadedEntries];
}

export function getDeletableModelIds(entries: readonly Bg3dModelLibraryEntry[]): string[] {
  return entries.filter((entry) => entry.source !== "sample").map((entry) => entry.id);
}

/** Central source authority shared by new insertion and legacy initialDataUrl restoration. */
export function resolveStudioBg3dModelAttachmentSource(recordId: string): StudioBg3dAttachmentSource {
  return getStudioBg3dEnvironmentAsset(recordId) || isStudioBg3dBundleAssetId(recordId)
    ? "bundled"
    : "local-library";
}

/** Creates a scene-local attachment without exposing or reusing the private local storage key. */
export function createStudioBg3dModelAttachment(
  record: Bg3dVerifiedStoredRecord,
  options: {
    readonly attachmentId?: string;
    readonly source?: StudioBg3dAttachmentSource;
  } = {},
): StudioBg3dModelAttachment {
  if (!isVerifiedBg3dModelRecord(record)) throw createLibraryError("invalid-attachment");
  const attachmentId = options.attachmentId ?? createOpaqueId("bg3d-attachment");
  if (
    !SCENE_ATTACHMENT_ID_PATTERN.test(attachmentId) ||
    FORBIDDEN_SCENE_IDS.has(attachmentId.toLowerCase()) ||
    attachmentId === record.id
  ) {
    throw createLibraryError("invalid-attachment");
  }
  return Object.freeze({
    id: attachmentId,
    name: attachmentFileName(record.name),
    mime: STUDIO_BG3D_GLB_MIME,
    byteSize: record.byteSize,
    hash: record.contentHash,
    rights: Object.freeze({ ...record.rights }),
    source: options.source ?? resolveStudioBg3dModelAttachmentSource(record.id),
  });
}
