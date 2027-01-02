/**
 * Public and internal schema contracts for the V12 SQLite/OPFS VRM asset repository.
 */

import type { StudioOpfsDigest } from "../../storage/opfs-asset-store";
import type { StudioOpfsFileSystem } from "../../wasm64/core-runtime/studio-opfs-filesystem";
import type { StudioLocalDatabase } from "../../workspace/local-database";
import type { StudioVrmTexturePaintArtifactMetadata } from "../studio-vrm-texture-paint-artifact";

export const STUDIO_VRM_ASSET_OPFS_ROOT = "toonstudio-studio-vrm-assets-v12";
export const STUDIO_VRM_MODEL_SQLITE_NAMESPACE = "studio-vrm-model-assets-v12";
export const STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE = "studio-vrm-texture-paint-assets-v12";
export const STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY = "manifest-v1";
export const STUDIO_VRM_ASSET_CAS_OWNER = "studio-vrm-assets-v12";

export const STUDIO_VRM_MODEL_ASSET_LIMITS = Object.freeze({
  /** Historical total limit; v2 reuses it only as a bounded metadata page size. */
  maxModels: 512,
  maxModelBytes: 1024 * 1024 * 1024,
  maxAggregateModelBytes: 16 * 1024 * 1024 * 1024,
  maxThumbnailBytes: 2 * 1024 * 1024,
  maxSampleThumbnails: 512,
  maxManifestBytes: 4 * 1024 * 1024,
});

export const STUDIO_VRM_TEXTURE_ASSET_LIMITS = Object.freeze({
  /** Historical total limit; v2 reuses it only as a bounded metadata page size. */
  maxArtifacts: 128,
  maxArtifactBytes: 96_000_000,
  maxAggregateBytes: 96_000_000,
  maxManifestBytes: 4 * 1024 * 1024,
});

export const MODEL_MANIFEST_KIND = "toonstudio.studio-vrm-model-asset-manifest" as const;
export const TEXTURE_MANIFEST_KIND = "toonstudio.studio-vrm-texture-asset-manifest" as const;
export const MODEL_PAGE_KIND = "toonstudio.studio-vrm-model-asset-page" as const;
export const TEXTURE_PAGE_KIND = "toonstudio.studio-vrm-texture-asset-page" as const;
export const COMMIT_KIND = "toonstudio.studio-vrm-asset-cas-commit" as const;
export const MANIFEST_VERSION = 1 as const;
export const PAGED_MANIFEST_VERSION = 2 as const;
export const PAGED_MANIFEST_MAX_PAGES = 16_384;
export const COMMIT_VERSION = 1 as const;
export const VRM_MIME = "model/gltf-binary" as const;
export const HASH_PATTERN = /^sha256:[0-9a-f]{64}$/u;
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/u;
export const SAFE_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const BLOB_PATH_PATTERN = /^blobs\/([0-9a-f]{64})\.(?:bin|dfl|gz)$/u;
export const COMMIT_PATH_PATTERN = /^commits\/([0-9a-f]{64})\.json$/u;
export const UTF8 = new TextEncoder();
export const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

export type StudioVrmAssetHash = `sha256:${string}`;

export interface CasDescriptor {
  readonly hash: StudioVrmAssetHash;
  readonly byteLength: number;
  readonly mimeType: string;
}

export interface ModelManifestEntry {
  readonly id: string;
  readonly name: string;
  readonly contentHash: StudioVrmAssetHash;
  readonly byteSize: number;
  readonly mimeType: typeof VRM_MIME;
  readonly validationVersion: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly blob: CasDescriptor;
  readonly thumbnail: CasDescriptor | null;
}

export interface SampleThumbnailEntry {
  readonly id: string;
  readonly blob: CasDescriptor;
  readonly updatedAt: number;
}

export interface ModelManifestV1 {
  readonly kind: typeof MODEL_MANIFEST_KIND;
  readonly version: typeof MANIFEST_VERSION;
  readonly generation: number;
  readonly models: readonly ModelManifestEntry[];
  readonly sampleThumbnails: readonly SampleThumbnailEntry[];
}

export interface TextureManifestEntry {
  readonly contentHash: StudioVrmAssetHash;
  readonly receipt: StudioVrmTexturePaintArtifactMetadata;
  readonly blob: CasDescriptor;
}

export interface TextureManifestV1 {
  readonly kind: typeof TEXTURE_MANIFEST_KIND;
  readonly version: typeof MANIFEST_VERSION;
  readonly generation: number;
  readonly artifacts: readonly TextureManifestEntry[];
}

export interface ManifestPageDescriptor {
  readonly key: string;
  readonly checksum: string;
  readonly byteLength: number;
  readonly assetBytes: number;
  readonly count: number;
  readonly firstKey: string;
  readonly lastKey: string;
}

export interface ModelManifestV2 {
  readonly kind: typeof MODEL_MANIFEST_KIND;
  readonly version: typeof PAGED_MANIFEST_VERSION;
  readonly generation: number;
  readonly totalModels: number;
  readonly totalModelBytes: number;
  readonly pages: readonly ManifestPageDescriptor[];
  readonly sampleThumbnails: readonly SampleThumbnailEntry[];
}

export interface TextureManifestV2 {
  readonly kind: typeof TEXTURE_MANIFEST_KIND;
  readonly version: typeof PAGED_MANIFEST_VERSION;
  readonly generation: number;
  readonly totalArtifacts: number;
  readonly totalArtifactBytes: number;
  readonly pages: readonly ManifestPageDescriptor[];
}

export interface ModelManifestPageV2 {
  readonly kind: typeof MODEL_PAGE_KIND;
  readonly version: typeof PAGED_MANIFEST_VERSION;
  readonly generation: number;
  readonly index: number;
  readonly models: readonly ModelManifestEntry[];
}

export interface TextureManifestPageV2 {
  readonly kind: typeof TEXTURE_PAGE_KIND;
  readonly version: typeof PAGED_MANIFEST_VERSION;
  readonly generation: number;
  readonly index: number;
  readonly artifacts: readonly TextureManifestEntry[];
}

export interface LoadedModelManifest {
  readonly raw: string | null;
  readonly manifest: ModelManifestV1;
  readonly pageKeys: readonly string[];
}

export interface LoadedTextureManifest {
  readonly raw: string | null;
  readonly manifest: TextureManifestV1;
  readonly pageKeys: readonly string[];
}

export interface PreparedManifestPage {
  readonly descriptor: ManifestPageDescriptor;
  readonly raw: string;
}

export interface CasCommitV1 {
  readonly kind: typeof COMMIT_KIND;
  readonly version: typeof COMMIT_VERSION;
  readonly hash: StudioVrmAssetHash;
  readonly byteLength: number;
  readonly mimeType: string;
  readonly createdAt: number;
}

export interface StudioVrmModelAssetMetadata {
  readonly id: string;
  readonly name: string;
  readonly contentHash: StudioVrmAssetHash;
  readonly byteSize: number;
  readonly mimeType: typeof VRM_MIME;
  readonly validationVersion: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly hasThumbnail: boolean;
}

export interface StudioVrmModelAsset extends StudioVrmModelAssetMetadata {
  readonly bytes: Uint8Array;
  readonly thumbnail: StudioVrmThumbnailAsset | null;
}

export type StudioVrmAssetPageCursor = string & {
  readonly __studioVrmAssetPageCursor: unique symbol;
};

export interface StudioVrmModelMetadataPage {
  readonly items: readonly StudioVrmModelAssetMetadata[];
  readonly cursor: StudioVrmAssetPageCursor;
  readonly nextCursor: StudioVrmAssetPageCursor | null;
  readonly totalCount: number;
  readonly totalBytes: number;
  readonly generation: number;
}

export interface StudioVrmTextureMetadataPage {
  readonly items: readonly StudioVrmTexturePaintArtifactMetadata[];
  readonly cursor: StudioVrmAssetPageCursor;
  readonly nextCursor: StudioVrmAssetPageCursor | null;
  readonly totalCount: number;
  readonly totalBytes: number;
  readonly generation: number;
}

export interface StudioVrmThumbnailAsset {
  readonly bytes: Uint8Array;
  readonly mimeType: "image/jpeg" | "image/png" | "image/webp";
}

export interface SaveStudioVrmModelAssetInput {
  readonly id: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly expectedHash: StudioVrmAssetHash;
  readonly validationVersion: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface SaveStudioVrmModelAssetResult {
  readonly metadata: StudioVrmModelAssetMetadata;
  readonly deduplicated: boolean;
}

export interface SaveStudioVrmTextureAssetInput {
  readonly receipt: StudioVrmTexturePaintArtifactMetadata;
  readonly bytes: Uint8Array;
  readonly limits?: {
    readonly maxArtifacts?: number;
    readonly maxArtifactBytes?: number;
    readonly maxAggregateBytes?: number;
  };
}

export interface SaveStudioVrmTextureAssetResult {
  readonly receipt: StudioVrmTexturePaintArtifactMetadata;
  readonly deduplicated: boolean;
  /** True only when this write added the content hash to the durable texture manifest. */
  readonly created: boolean;
  /** Exact manifest generation produced by this write, used only for failed-import compensation. */
  readonly generation: number;
}

export interface StudioVrmTextureAsset {
  readonly receipt: StudioVrmTexturePaintArtifactMetadata;
  readonly bytes: Uint8Array;
}

export interface StudioVrmAssetCleanupResult {
  readonly removedAssets: number;
  readonly removedPaths: number;
  readonly retainedInGrace: number;
  readonly observedForNextPass: number;
}

export type StudioVrmAssetRepositoryErrorCode =
  | "aborted" | "closed" | "conflict" | "corrupt" | "invalid" | "limit" | "missing" | "unavailable";

/**
 * D4 구조화 방출 (R14, 2026-10-23): 한글 표시 대상 방출에만 세부 코드를 부착한다.
 * 기존 code(분류)는 유지하고, detailCode가 있는 방출만 표시 지점
 * (status-i18n/studio-producer-error-i18n-vrm-library의 vrmRepo 구간)에서 해석한다.
 * 영문 fail 방출은 세부 코드 없이 기존 메시지를 유지한다(범위 밖).
 */
export type StudioVrmAssetRepositoryDetailCode =
  | "aborted" | "database-open-failed" | "delete-conflict" | "opfs-unavailable" | "thumbnail-base64-unavailable";

export class StudioVrmAssetRepositoryError extends Error {
  readonly code: StudioVrmAssetRepositoryErrorCode;
  readonly detailCode?: StudioVrmAssetRepositoryDetailCode;
  readonly params?: Readonly<Record<string, string>>;

  constructor(
    code: StudioVrmAssetRepositoryErrorCode,
    message: string,
    options?: ErrorOptions,
    detailCode?: StudioVrmAssetRepositoryDetailCode,
    params?: Readonly<Record<string, string>>,
  ) {
    super(message, options);
    this.name = code === "aborted" ? "AbortError" : "StudioVrmAssetRepositoryError";
    this.code = code;
    if (detailCode !== undefined) this.detailCode = detailCode;
    if (params !== undefined) this.params = params;
  }
}

export interface StudioVrmAssetSqliteOpfsRepository {
  readonly authority: "sqlite-opfs";
  queryModelMetadataPage(options?: {
    readonly cursor?: string | null;
    readonly signal?: AbortSignal;
  }): Promise<StudioVrmModelMetadataPage | null>;
  listModelMetadata(signal?: AbortSignal): Promise<StudioVrmModelAssetMetadata[]>;
  getModel(id: string, signal?: AbortSignal): Promise<StudioVrmModelAsset | null>;
  getModelByHash(hash: string, signal?: AbortSignal): Promise<StudioVrmModelAsset | null>;
  saveModel(
    input: SaveStudioVrmModelAssetInput,
    signal?: AbortSignal,
  ): Promise<SaveStudioVrmModelAssetResult>;
  saveThumbnail(
    id: string,
    thumbnail: StudioVrmThumbnailAsset,
    updatedAt: number,
    signal?: AbortSignal,
  ): Promise<void>;
  getThumbnail(id: string, signal?: AbortSignal): Promise<StudioVrmThumbnailAsset | null>;
  deleteModel(id: string, signal?: AbortSignal): Promise<boolean>;
  /**
   * Compensation-only compare-and-delete. The row is removed only when both its private id and
   * canonical content hash still match the receipt returned by the creating write.
   */
  deleteModelIfIdentityMatches(
    id: string,
    contentHash: StudioVrmAssetHash,
    signal?: AbortSignal,
  ): Promise<boolean>;
  saveTexture(
    input: SaveStudioVrmTextureAssetInput,
    signal?: AbortSignal,
  ): Promise<SaveStudioVrmTextureAssetResult>;
  /** Removes a newly-created texture only if no later texture-manifest write has occurred. */
  deleteTextureIfCreationMatches(
    contentHash: StudioVrmAssetHash,
    generation: number,
    signal?: AbortSignal,
  ): Promise<boolean>;
  /** Batch form used when one archive import created several hashes in contiguous mutations. */
  deleteTexturesIfCreationBatchMatches(
    creations: readonly {
      readonly contentHash: StudioVrmAssetHash;
      readonly generation: number;
    }[],
    mutationGenerations: readonly number[],
    signal?: AbortSignal,
  ): Promise<boolean>;
  queryTextureMetadataPage(options?: {
    readonly cursor?: string | null;
    readonly signal?: AbortSignal;
  }): Promise<StudioVrmTextureMetadataPage | null>;
  getTexture(hash: string, signal?: AbortSignal): Promise<StudioVrmTextureAsset | null>;
  cleanupOrphans(options?: {
    readonly maxRemovals?: number;
    readonly graceMs?: number;
    readonly signal?: AbortSignal;
  }): Promise<StudioVrmAssetCleanupResult>;
  close(): Promise<void>;
}

export interface StudioVrmAssetSqliteOpfsRepositoryOptions {
  readonly acquireDatabase?: () => Promise<StudioLocalDatabase>;
  readonly fileSystem?: StudioOpfsFileSystem;
  readonly digest?: StudioOpfsDigest | null;
  readonly now?: () => number;
  readonly orphanGraceMs?: number;
}
