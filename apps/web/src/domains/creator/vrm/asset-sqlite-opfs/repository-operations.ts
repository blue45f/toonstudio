/**
 * Model and texture CRUD/query repository method builders for the V12 SQLite/OPFS repository.
 */

import type { StudioLocalDatabase } from "../../workspace/local-database";
import { STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_MIME } from "../studio-vrm-texture-paint-artifact";
import {
  type CasBlobStorageContext,
  cleanupOrphanedCasAssets,
  committedBlob,
  readCommittedBlob,
  readThumbnail,
} from "./cas-storage";
import {
  type CasDescriptor,
  ID_PATTERN,
  type ModelManifestEntry,
  type ModelManifestV1,
  PAGED_MANIFEST_VERSION,
  SAFE_IMAGE_MIMES,
  STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
  STUDIO_VRM_MODEL_ASSET_LIMITS,
  STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
  STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
  type StudioVrmAssetHash,
  type StudioVrmAssetPageCursor,
  type StudioVrmAssetSqliteOpfsRepository,
  type TextureManifestEntry,
  type TextureManifestV1,
  VRM_MIME,
} from "./contracts";
import {
  parseModelManifestPage,
  parseModelManifestV2Root,
  parseTextureManifestPage,
  parseTextureManifestV2Root,
} from "./manifest-paging";
import {
  commitModelManifest,
  commitTextureManifest,
  findModelEntryByHash,
  findModelEntryById,
  findTextureEntryByHash,
  readManifests,
} from "./manifest-store";
import {
  compareManifestKeys,
  decodedManifestVersion,
  fail,
  hash,
  manifestChecksum,
  modelMetadata,
  nextManifestGeneration,
  normalizeName,
  parseModelManifest,
  parseTextureManifest,
  resolveTextureLimits,
  safeInteger,
  textureReceipt,
  validTimestamp,
} from "./validation";

export interface RepositoryOperationContext {
  readonly blobContext: CasBlobStorageContext;
  readonly orphanGraceMs: number;
  readonly queued: <T>(
    signal: AbortSignal | undefined,
    task: (databaseHandle: StudioLocalDatabase, generation: number) => Promise<T>,
  ) => Promise<T>;
  readonly queuedMutation: <T>(
    signal: AbortSignal | undefined,
    task: (databaseHandle: StudioLocalDatabase, generation: number) => Promise<T>,
  ) => Promise<T>;
}

type RepositoryModelMethods = Pick<
  StudioVrmAssetSqliteOpfsRepository,
  | "queryModelMetadataPage"
  | "listModelMetadata"
  | "getModel"
  | "getModelByHash"
  | "saveModel"
  | "saveThumbnail"
  | "getThumbnail"
  | "deleteModel"
  | "deleteModelIfIdentityMatches"
>;

type RepositoryTextureAndCleanupMethods = Pick<
  StudioVrmAssetSqliteOpfsRepository,
  | "saveTexture"
  | "deleteTextureIfCreationMatches"
  | "deleteTexturesIfCreationBatchMatches"
  | "queryTextureMetadataPage"
  | "getTexture"
  | "cleanupOrphans"
>;

export function createModelOperations(
  context: RepositoryOperationContext,
): RepositoryModelMethods {
  const { blobContext, queued, queuedMutation } = context;
  const { assets } = blobContext;

  return {
    queryModelMetadataPage(options = {}) {
      return queued(options.signal, async (databaseHandle) => {
        const raw = await databaseHandle.kvGet(
          STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
          STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
        );
        if (raw === null || decodedManifestVersion(raw) !== PAGED_MANIFEST_VERSION) {
          const manifest = parseModelManifest(raw);
          if (manifest.models.length === 0) return null;
          const cursor = `manifest-v1-model-page-0-${manifestChecksum(raw ?? "")}`;
          if (options.cursor !== undefined && options.cursor !== null && options.cursor !== cursor) {
            return null;
          }
          return Object.freeze({
            items: Object.freeze(manifest.models.map(modelMetadata)),
            cursor: cursor as StudioVrmAssetPageCursor,
            nextCursor: null,
            totalCount: manifest.models.length,
            totalBytes: manifest.models.reduce((sum, entry) => sum + entry.byteSize, 0),
            generation: manifest.generation,
          });
        }
        const root = parseModelManifestV2Root(raw);
        if (root.pages.length === 0) return null;
        const pageIndex = options.cursor === undefined || options.cursor === null
          ? 0
          : root.pages.findIndex((page) => page.key === options.cursor);
        const descriptor = root.pages[pageIndex];
        if (pageIndex < 0 || !descriptor) return null;
        const pageRaw = await databaseHandle.kvGet(
          STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
          descriptor.key,
        );
        const models = parseModelManifestPage(pageRaw, descriptor, root.generation, pageIndex);
        return Object.freeze({
          items: Object.freeze(models.map(modelMetadata)),
          cursor: descriptor.key as StudioVrmAssetPageCursor,
          nextCursor: (root.pages[pageIndex + 1]?.key ?? null) as StudioVrmAssetPageCursor | null,
          totalCount: root.totalModels,
          totalBytes: root.totalModelBytes,
          generation: root.generation,
        });
      });
    },

    listModelMetadata(signal) {
      return queued(signal, async (databaseHandle) => {
        const { models } = await readManifests(databaseHandle);
        return [...models.models]
          .sort((left, right) => (
            right.updatedAt - left.updatedAt || compareManifestKeys(left.id, right.id)
          ))
          .map(modelMetadata);
      });
    },

    getModel(id, signal) {
      return queued(signal, async (databaseHandle) => {
        if (!ID_PATTERN.test(id)) return null;
        const entry = (await findModelEntryById(databaseHandle, id)).model;
        if (!entry) return null;
        return {
          ...modelMetadata(entry),
          bytes: await readCommittedBlob(blobContext, entry.blob, signal),
          thumbnail: await readThumbnail(blobContext, entry.thumbnail, signal),
        };
      });
    },

    getModelByHash(value, signal) {
      return queued(signal, async (databaseHandle) => {
        const contentHash = hash(value.toLowerCase());
        if (!contentHash) return null;
        const entry = await findModelEntryByHash(databaseHandle, contentHash);
        if (!entry) return null;
        return {
          ...modelMetadata(entry),
          bytes: await readCommittedBlob(blobContext, entry.blob, signal),
          thumbnail: await readThumbnail(blobContext, entry.thumbnail, signal),
        };
      });
    },

    saveModel(input, signal) {
      return queuedMutation(signal, async (databaseHandle) => {
        const name = normalizeName(input.name);
        if (
          !ID_PATTERN.test(input.id)
          || !name
          || !hash(input.expectedHash)
          || !(input.bytes instanceof Uint8Array)
          || input.bytes.byteLength < 1
          || input.bytes.byteLength > STUDIO_VRM_MODEL_ASSET_LIMITS.maxModelBytes
          || !safeInteger(input.validationVersion, 1)
          || !validTimestamp(input.createdAt)
          || !validTimestamp(input.updatedAt)
          || input.updatedAt < input.createdAt
        ) fail("invalid", "VRM model asset input is invalid or noncanonical.");
        const state = await readManifests(databaseHandle);
        const nextGeneration = nextManifestGeneration(state.models.generation);
        const duplicate = state.models.models.find(
          (candidate) => candidate.contentHash === input.expectedHash,
        );
        if (duplicate) {
          await readCommittedBlob(blobContext, duplicate.blob, signal);
          return { metadata: modelMetadata(duplicate), deduplicated: true };
        }
        const aggregate = state.models.models.reduce((sum, entry) => sum + entry.byteSize, 0);
        if (
          aggregate + input.bytes.byteLength
          > STUDIO_VRM_MODEL_ASSET_LIMITS.maxAggregateModelBytes
        ) fail("limit", "VRM model library reached its aggregate byte limit.");
        if (state.models.models.some((entry) => entry.id === input.id)) {
          fail("conflict", "VRM model id already exists with different content.");
        }
        const descriptor: CasDescriptor = {
          hash: input.expectedHash,
          byteLength: input.bytes.byteLength,
          mimeType: VRM_MIME,
        };
        await committedBlob(blobContext, descriptor, input.bytes, signal);
        const entry: ModelManifestEntry = {
          id: input.id,
          name,
          contentHash: input.expectedHash,
          byteSize: input.bytes.byteLength,
          mimeType: VRM_MIME,
          validationVersion: input.validationVersion,
          createdAt: input.createdAt,
          updatedAt: input.updatedAt,
          blob: descriptor,
          thumbnail: null,
        };
        const next: ModelManifestV1 = {
          ...state.models,
          generation: nextGeneration,
          models: [...state.models.models, entry],
        };
        await commitModelManifest(
          assets,
          databaseHandle,
          state.modelRaw,
          state.models,
          next,
          state.textures,
        );
        return { metadata: modelMetadata(entry), deduplicated: false };
      });
    },

    saveThumbnail(id, thumbnail, updatedAt, signal) {
      return queuedMutation(signal, async (databaseHandle) => {
        if (
          !ID_PATTERN.test(id)
          || !SAFE_IMAGE_MIMES.has(thumbnail.mimeType)
          || !(thumbnail.bytes instanceof Uint8Array)
          || thumbnail.bytes.byteLength < 1
          || thumbnail.bytes.byteLength > STUDIO_VRM_MODEL_ASSET_LIMITS.maxThumbnailBytes
          || !validTimestamp(updatedAt)
        ) fail("invalid", "VRM thumbnail input is invalid or exceeds its byte limit.");
        const state = await readManifests(databaseHandle);
        const nextGeneration = nextManifestGeneration(state.models.generation);
        const put = await assets().put(Uint8Array.from(thumbnail.bytes), {
          mime: thumbnail.mimeType,
          codec: "identity",
        });
        const descriptor: CasDescriptor = {
          hash: put.ref.hash,
          byteLength: thumbnail.bytes.byteLength,
          mimeType: thumbnail.mimeType,
        };
        await committedBlob(blobContext, descriptor, thumbnail.bytes, signal);
        const modelIndex = state.models.models.findIndex((entry) => entry.id === id);
        let next: ModelManifestV1;
        if (modelIndex >= 0) {
          const models = [...state.models.models];
          const current = models[modelIndex]!;
          models[modelIndex] = {
            ...current,
            thumbnail: descriptor,
            updatedAt: Math.max(updatedAt, current.updatedAt),
          };
          next = {
            ...state.models,
            generation: nextGeneration,
            models,
          };
        } else {
          const filtered = state.models.sampleThumbnails.filter((entry) => entry.id !== id);
          if (
            filtered.length >= STUDIO_VRM_MODEL_ASSET_LIMITS.maxSampleThumbnails
          ) fail("limit", "VRM sample thumbnail library reached its entry limit.");
          next = {
            ...state.models,
            generation: nextGeneration,
            sampleThumbnails: [...filtered, { id, blob: descriptor, updatedAt }],
          };
        }
        await commitModelManifest(
          assets,
          databaseHandle,
          state.modelRaw,
          state.models,
          next,
          state.textures,
        );
      });
    },

    getThumbnail(id, signal) {
      return queued(signal, async (databaseHandle) => {
        if (!ID_PATTERN.test(id)) return null;
        const lookup = await findModelEntryById(databaseHandle, id);
        const descriptor = lookup.model?.thumbnail
          ?? lookup.sampleThumbnail?.blob
          ?? null;
        return readThumbnail(blobContext, descriptor, signal);
      });
    },

    deleteModel(id, signal) {
      return queuedMutation(signal, async (databaseHandle) => {
        if (!ID_PATTERN.test(id)) return false;
        const state = await readManifests(databaseHandle);
        const models = state.models.models.filter((entry) => entry.id !== id);
        const sampleThumbnails = state.models.sampleThumbnails
          .filter((entry) => entry.id !== id);
        if (
          models.length === state.models.models.length
          && sampleThumbnails.length === state.models.sampleThumbnails.length
        ) return false;
        const next: ModelManifestV1 = {
          ...state.models,
          generation: nextManifestGeneration(state.models.generation),
          models,
          sampleThumbnails,
        };
        await commitModelManifest(
          assets,
          databaseHandle,
          state.modelRaw,
          state.models,
          next,
          state.textures,
        );
        return true;
      });
    },

    deleteModelIfIdentityMatches(id, value, signal) {
      return queuedMutation(signal, async (databaseHandle) => {
        const contentHash = hash(value.toLowerCase());
        if (!ID_PATTERN.test(id) || !contentHash) return false;
        const state = await readManifests(databaseHandle);
        const matching = state.models.models.find(
          (entry) => entry.id === id && entry.contentHash === contentHash,
        );
        if (!matching) return false;
        const next: ModelManifestV1 = {
          ...state.models,
          generation: nextManifestGeneration(state.models.generation),
          models: state.models.models.filter((entry) => entry.id !== id),
        };
        await commitModelManifest(
          assets,
          databaseHandle,
          state.modelRaw,
          state.models,
          next,
          state.textures,
        );
        return true;
      });
    },
  };
}

export function createTextureAndCleanupOperations(
  context: RepositoryOperationContext,
): RepositoryTextureAndCleanupMethods {
  const { blobContext, orphanGraceMs, queued, queuedMutation } = context;
  const { assets } = blobContext;

  function deleteTexturesIfCreationBatchMatches(
    creations: readonly {
      readonly contentHash: StudioVrmAssetHash;
      readonly generation: number;
    }[],
    mutationGenerations: readonly number[],
    signal?: AbortSignal,
  ): Promise<boolean> {
    return queuedMutation(signal, async (databaseHandle) => {
      if (creations.length < 1 || mutationGenerations.length < 1) return false;
      const normalized = creations.map((creation) => ({
        contentHash: hash(creation.contentHash.toLowerCase()),
        generation: creation.generation,
      }));
      if (
        normalized.some(({ contentHash, generation }) => !contentHash || !safeInteger(generation, 1))
        || new Set(normalized.map(({ contentHash }) => contentHash)).size !== normalized.length
        || mutationGenerations.some((generation) => !safeInteger(generation, 1))
        || mutationGenerations.some(
          (generation, index) => index > 0 && generation !== mutationGenerations[index - 1]! + 1,
        )
        || normalized.some(({ generation }) => !mutationGenerations.includes(generation))
      ) return false;
      const state = await readManifests(databaseHandle);
      if (state.textures.generation !== mutationGenerations.at(-1)) return false;
      const createdHashes = new Set(normalized.map(({ contentHash }) => contentHash!));
      if (
        normalized.some(({ contentHash }) =>
          !state.textures.artifacts.some((entry) => entry.contentHash === contentHash)
        )
      ) return false;
      const next: TextureManifestV1 = {
        ...state.textures,
        generation: nextManifestGeneration(state.textures.generation),
        artifacts: state.textures.artifacts.filter(
          (entry) => !createdHashes.has(entry.contentHash),
        ),
      };
      await commitTextureManifest(
        assets,
        databaseHandle,
        state.textureRaw,
        state.models,
        state.textures,
        next,
      );
      return true;
    });
  }

  return {
    saveTexture(input, signal) {
      return queuedMutation(signal, async (databaseHandle) => {
        const receipt = textureReceipt(input.receipt);
        const limits = resolveTextureLimits(input.limits);
        if (
          !receipt
          || !(input.bytes instanceof Uint8Array)
          || input.bytes.byteLength !== receipt.byteLength
          || input.bytes.byteLength > limits.maxArtifactBytes
        ) fail("invalid", "VRM texture-paint asset input is invalid or exceeds its byte limit.");
        const state = await readManifests(databaseHandle);
        const nextGeneration = nextManifestGeneration(state.textures.generation);
        const existingIndex = state.textures.artifacts.findIndex(
          (entry) => entry.contentHash === receipt.contentHash,
        );
        const aggregate = state.textures.artifacts.reduce(
          (sum, entry, index) => sum + (index === existingIndex ? 0 : entry.receipt.byteLength),
          0,
        );
        if (aggregate + receipt.byteLength > limits.maxAggregateBytes) {
          fail("limit", "VRM texture-paint library reached its aggregate byte limit.");
        }
        const descriptor: CasDescriptor = {
          hash: receipt.contentHash,
          byteLength: receipt.byteLength,
          mimeType: STUDIO_VRM_TEXTURE_PAINT_ARTIFACT_MIME,
        };
        const deduplicated = await committedBlob(blobContext, descriptor, input.bytes, signal);
        const entry: TextureManifestEntry = {
          contentHash: receipt.contentHash,
          receipt,
          blob: descriptor,
        };
        const artifacts = [...state.textures.artifacts];
        if (existingIndex >= 0) artifacts[existingIndex] = entry;
        else artifacts.push(entry);
        const next: TextureManifestV1 = {
          ...state.textures,
          generation: nextGeneration,
          artifacts,
        };
        await commitTextureManifest(
          assets,
          databaseHandle,
          state.textureRaw,
          state.models,
          state.textures,
          next,
        );
        return {
          receipt,
          deduplicated: existingIndex >= 0 || deduplicated,
          created: existingIndex < 0,
          generation: nextGeneration,
        };
      });
    },

    deleteTextureIfCreationMatches(value, generation, signal) {
      return deleteTexturesIfCreationBatchMatches(
        [{ contentHash: value, generation }],
        [generation],
        signal,
      );
    },

    deleteTexturesIfCreationBatchMatches,

    queryTextureMetadataPage(options = {}) {
      return queued(options.signal, async (databaseHandle) => {
        const raw = await databaseHandle.kvGet(
          STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
          STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
        );
        if (raw === null || decodedManifestVersion(raw) !== PAGED_MANIFEST_VERSION) {
          const manifest = parseTextureManifest(raw);
          if (manifest.artifacts.length === 0) return null;
          const cursor = `manifest-v1-texture-page-0-${manifestChecksum(raw ?? "")}`;
          if (options.cursor !== undefined && options.cursor !== null && options.cursor !== cursor) {
            return null;
          }
          return Object.freeze({
            items: Object.freeze(manifest.artifacts.map((entry) => entry.receipt)),
            cursor: cursor as StudioVrmAssetPageCursor,
            nextCursor: null,
            totalCount: manifest.artifacts.length,
            totalBytes: manifest.artifacts.reduce(
              (sum, entry) => sum + entry.receipt.byteLength,
              0,
            ),
            generation: manifest.generation,
          });
        }
        const root = parseTextureManifestV2Root(raw);
        if (root.pages.length === 0) return null;
        const pageIndex = options.cursor === undefined || options.cursor === null
          ? 0
          : root.pages.findIndex((page) => page.key === options.cursor);
        const descriptor = root.pages[pageIndex];
        if (pageIndex < 0 || !descriptor) return null;
        const pageRaw = await databaseHandle.kvGet(
          STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
          descriptor.key,
        );
        const artifacts = parseTextureManifestPage(
          pageRaw,
          descriptor,
          root.generation,
          pageIndex,
        );
        return Object.freeze({
          items: Object.freeze(artifacts.map((entry) => entry.receipt)),
          cursor: descriptor.key as StudioVrmAssetPageCursor,
          nextCursor: (root.pages[pageIndex + 1]?.key ?? null) as StudioVrmAssetPageCursor | null,
          totalCount: root.totalArtifacts,
          totalBytes: root.totalArtifactBytes,
          generation: root.generation,
        });
      });
    },

    getTexture(value, signal) {
      return queued(signal, async (databaseHandle) => {
        const contentHash = hash(value.toLowerCase());
        if (!contentHash) return null;
        const entry = await findTextureEntryByHash(databaseHandle, contentHash);
        if (!entry) return null;
        return {
          receipt: entry.receipt,
          bytes: await readCommittedBlob(blobContext, entry.blob, signal),
        };
      });
    },

    cleanupOrphans(cleanupOptions = {}) {
      const signal = cleanupOptions.signal;
      return queuedMutation(signal, async (databaseHandle) => {
        const maxRemovals = cleanupOptions.maxRemovals ?? 32;
        const graceMs = cleanupOptions.graceMs ?? orphanGraceMs;
        if (!safeInteger(maxRemovals, 1) || maxRemovals > 256 || !safeInteger(graceMs, 0)) {
          fail("invalid", "VRM orphan cleanup bounds are invalid.");
        }
        const { models, textures } = await readManifests(databaseHandle);
        return cleanupOrphanedCasAssets(
          blobContext,
          models,
          textures,
          maxRemovals,
          graceMs,
          signal,
        );
      });
    },
  };
}
