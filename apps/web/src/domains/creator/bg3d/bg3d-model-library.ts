import {
  admitStoredBg3dModelForRenderingV12,
  compensateImportedBg3dModelsIfCreationMatchesV12,
  deleteStoredBg3dModelV12,
  getBg3dModelDeletionReceiptByHashV12,
  getCachedBg3dModelThumbnailV12,
  getStoredBg3dModelByHashV12,
  getStoredBg3dModelV12,
  importVerifiedBg3dModelsAtomicallyV12,
  importVerifiedBg3dModelsAtomicallyWithDispositionV12,
  listBg3dModelLibraryEntriesV12,
  listStoredBg3dModelsV12,
  resolveBg3dModelHashV12,
  saveBg3dModelThumbnailIfCurrentV12,
  saveBg3dModelThumbnailV12,
  saveUploadedBg3dModelV12,
  saveVerifiedBg3dModelV12,
} from "./bg3d-model-library/sqlite-opfs-store";

export type {
  Bg3dModelImportIngress,
  Bg3dModelImportSourceReceipt,
  StudioBg3dModelSourceSnapshot,
} from "./studio-bg3d-model-source-storage";

export {
  BG3D_MODEL_LEGACY_EXTERNAL_STATUS_MESSAGE,
  BG3D_MODEL_LEGACY_GLB_STATUS_MESSAGE,
  BG3D_MODEL_LIBRARY_DB_VERSION,
  BG3D_MODEL_MIN_GLB_BYTES,
  BG3D_MODEL_STORAGE_VERSION,
  BG3D_MODEL_VALIDATION_VERSION,
  BG3D_MODEL_VERIFIED_STATUS_MESSAGE,
  Bg3dModelLibraryError,
  DEFAULT_BG3D_MODEL_RIGHTS,
  canonicalizeBg3dModelHash,
  createBg3dModelThumbnailCaptureRevision,
  createUploadedBg3dModelRecord,
  detectBg3dModelFormat,
  isSafeBg3dModelStorageId,
  isVerifiedBg3dModelRecord,
  normalizeBg3dModelRights,
  type Bg3dLegacyStoredRecord,
  type Bg3dModelAdmissionOptions,
  type Bg3dModelAtomicImportDispositionV12,
  type Bg3dModelDatabaseOperationOptions,
  type Bg3dModelDeletionReceipt,
  type Bg3dModelFormat,
  type Bg3dModelHashResolution,
  type Bg3dModelImportItem,
  type Bg3dModelLibraryEntry,
  type Bg3dModelLibraryErrorCode,
  type Bg3dModelLibraryStatus,
  type Bg3dModelStoredRecord,
  type Bg3dModelThumbnailSaveOptions,
  type Bg3dModelUploadSource,
  type Bg3dModelVerificationOptions,
  type Bg3dVerifiedStoredRecord,
  type SampleBg3dModel,
} from "./bg3d-model-library/contracts";

export {
  BG3D_MODEL_LIBRARY_V12_MANIFEST_KIND,
  BG3D_MODEL_LIBRARY_V12_MANIFEST_VERSION,
  BG3D_MODEL_LIBRARY_V12_MAX_DELETION_RECEIPTS,
  BG3D_MODEL_LIBRARY_V12_MAX_ENTRIES,
  BG3D_MODEL_LIBRARY_V12_MAX_MANIFEST_BYTES,
  BG3D_MODEL_LIBRARY_V12_MAX_TOTAL_BYTES,
  parseV12ModelManifest,
  type Bg3dModelV12StorageOptions,
} from "./bg3d-model-library/manifest-codec";

export {
  revalidateStoredBg3dModelForRendering,
} from "./bg3d-model-library/verification-pipeline";

export {
  SAMPLE_BG3D_MODELS,
  SAMPLE_BG3D_MODEL_ENTRIES,
  createStudioBg3dModelAttachment,
  getDeletableModelIds,
  prepareVerifiedBg3dModelRecord,
  readStudioBg3dModelSourceSnapshotV12,
  resolveStudioBg3dModelAttachmentSource,
  withDefaultBg3dModelEntry,
} from "./bg3d-model-library/catalog-and-source-resolution";

export {
  legacyAdmitStoredBg3dModelForRendering,
  legacyDeleteStoredBg3dModel,
  legacyGetBg3dModelDeletionReceiptByHash,
  legacyGetCachedBg3dModelThumbnail,
  legacyGetStoredBg3dModel,
  legacyGetStoredBg3dModelByHash,
  legacyImportVerifiedBg3dModelsAtomically,
  legacyListBg3dModelLibraryEntries,
  legacyListStoredBg3dModels,
  legacyResolveBg3dModelHash,
  legacySaveBg3dModelThumbnail,
  legacySaveBg3dModelThumbnailIfCurrent,
  legacySaveUploadedBg3dModel,
  legacySaveVerifiedBg3dModel,
} from "./bg3d-model-library/indexeddb-store";

export {
  admitStoredBg3dModelForRenderingV12,
  compensateImportedBg3dModelsIfCreationMatchesV12,
  deleteStoredBg3dModelV12,
  getBg3dModelDeletionReceiptByHashV12,
  getCachedBg3dModelThumbnailV12,
  getStoredBg3dModelByHashV12,
  getStoredBg3dModelV12,
  importVerifiedBg3dModelsAtomicallyV12,
  importVerifiedBg3dModelsAtomicallyWithDispositionV12,
  listBg3dModelLibraryEntriesV12,
  listStoredBg3dModelsV12,
  resolveBg3dModelHashV12,
  saveBg3dModelThumbnailIfCurrentV12,
  saveBg3dModelThumbnailV12,
  saveUploadedBg3dModelV12,
  saveVerifiedBg3dModelV12,
};

/**
 * Product-default storage API. The unsuffixed names intentionally resolve to V12 SQLite/OPFS;
 * callers that need the former database must opt into the exported `legacy…` functions.
 */
export const listStoredBg3dModels = listStoredBg3dModelsV12;
export const getStoredBg3dModelByHash = getStoredBg3dModelByHashV12;
export const getBg3dModelDeletionReceiptByHash = getBg3dModelDeletionReceiptByHashV12;
export const resolveBg3dModelHash = resolveBg3dModelHashV12;
export const importVerifiedBg3dModelsAtomically = importVerifiedBg3dModelsAtomicallyV12;
export const importVerifiedBg3dModelsAtomicallyWithDisposition =
  importVerifiedBg3dModelsAtomicallyWithDispositionV12;
export const compensateImportedBg3dModelsIfCreationMatches =
  compensateImportedBg3dModelsIfCreationMatchesV12;
export const saveVerifiedBg3dModel = saveVerifiedBg3dModelV12;
export const saveUploadedBg3dModel = saveUploadedBg3dModelV12;
export const getStoredBg3dModel = getStoredBg3dModelV12;
export const admitStoredBg3dModelForRendering = admitStoredBg3dModelForRenderingV12;
export const getCachedBg3dModelThumbnail = getCachedBg3dModelThumbnailV12;
export const listBg3dModelLibraryEntries = listBg3dModelLibraryEntriesV12;
export const saveBg3dModelThumbnailIfCurrent = saveBg3dModelThumbnailIfCurrentV12;
export const saveBg3dModelThumbnail = saveBg3dModelThumbnailV12;
export const deleteStoredBg3dModel = deleteStoredBg3dModelV12;
