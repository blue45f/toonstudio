/**
 * V12 durable authority for user VRM binaries, thumbnails, and texture-paint PNG artifacts.
 *
 * Large immutable bytes are content-addressed in a dedicated OPFS root. SQLite stores two strict
 * canonical roots plus immutable, byte-bounded metadata pages. A save is ordered as blob -> OPFS
 * commit marker -> metadata pages -> owner refs -> SQLite root, so the root is always the last
 * durable authority transition. Anything left before that transition is recoverable staging data.
 */

import {
  createStudioOpfsAssetStore,
  type StudioOpfsAssetStore,
} from "../storage/opfs-asset-store";
import {
  createStudioOpfsNativeFileSystem,
  type StudioOpfsFileSystem,
  type StudioOpfsStorageManagerLike,
} from "../wasm64/core-runtime/studio-opfs-filesystem";
import type { StudioLocalDatabase } from "../workspace/local-database";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";
import {
  STUDIO_VRM_ASSET_OPFS_ROOT,
  type StudioVrmAssetSqliteOpfsRepository,
  type StudioVrmAssetSqliteOpfsRepositoryOptions,
} from "./asset-sqlite-opfs/contracts";
import { queueForDatabase } from "./asset-sqlite-opfs/manifest-store";
import {
  createModelOperations,
  createTextureAndCleanupOperations,
} from "./asset-sqlite-opfs/repository-operations";
import { fail, throwIfAborted } from "./asset-sqlite-opfs/validation";

export { studioVrmAssetCommitPath } from "./asset-sqlite-opfs/cas-storage";
export {
  STUDIO_VRM_ASSET_CAS_OWNER,
  STUDIO_VRM_ASSET_OPFS_ROOT,
  STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
  STUDIO_VRM_MODEL_ASSET_LIMITS,
  STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
  STUDIO_VRM_TEXTURE_ASSET_LIMITS,
  STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
  StudioVrmAssetRepositoryError,
} from "./asset-sqlite-opfs/contracts";
export type {
  SaveStudioVrmModelAssetInput,
  SaveStudioVrmModelAssetResult,
  SaveStudioVrmTextureAssetInput,
  SaveStudioVrmTextureAssetResult,
  StudioVrmAssetCleanupResult,
  StudioVrmAssetHash,
  StudioVrmAssetPageCursor,
  StudioVrmAssetRepositoryErrorCode,
  StudioVrmAssetRepositoryDetailCode,
  StudioVrmAssetSqliteOpfsRepository,
  StudioVrmAssetSqliteOpfsRepositoryOptions,
  StudioVrmModelAsset,
  StudioVrmModelAssetMetadata,
  StudioVrmModelMetadataPage,
  StudioVrmTextureAsset,
  StudioVrmTextureMetadataPage,
  StudioVrmThumbnailAsset,
} from "./asset-sqlite-opfs/contracts";

function productOpfsFileSystem(): StudioOpfsFileSystem {
  let manager: StudioOpfsStorageManagerLike | null = null;
  try {
    const storage = globalThis.navigator?.storage as unknown as
      | (StudioOpfsStorageManagerLike & { getDirectory?: unknown })
      | undefined;
    if (storage && typeof storage.getDirectory === "function") manager = storage;
  } catch {
    manager = null;
  }
  if (!manager) {
    fail(
      "unavailable",
      "이 환경에서는 VRM 자산용 OPFS를 사용할 수 없어요. 현재 탭 메모리 임시 상태만 사용할 수 있어요.",
      undefined,
      "opfs-unavailable",
    );
  }
  return createStudioOpfsNativeFileSystem(manager, STUDIO_VRM_ASSET_OPFS_ROOT);
}

export function createStudioVrmAssetSqliteOpfsRepository(
  options: StudioVrmAssetSqliteOpfsRepositoryOptions = {},
): StudioVrmAssetSqliteOpfsRepository {
  const acquireDatabase = options.acquireDatabase ?? acquireStudioLocalDatabase;
  const now = options.now ?? Date.now;
  const orphanGraceMs = options.orphanGraceMs ?? 300_000;
  let fileSystem = options.fileSystem ?? null;
  let assetStore: StudioOpfsAssetStore | null = null;
  let closed = false;
  let lifecycleGeneration = 0;
  const observedOrphans = new Set<string>();

  function ensureOpen(generation?: number): void {
    if (closed || (generation !== undefined && generation !== lifecycleGeneration)) {
      fail("closed", "VRM asset repository is closed or superseded.");
    }
  }

  function fs(): StudioOpfsFileSystem {
    ensureOpen();
    fileSystem ??= productOpfsFileSystem();
    return fileSystem;
  }

  function assets(): StudioOpfsAssetStore {
    assetStore ??= createStudioOpfsAssetStore({
      fs: fs(),
      ...(options.digest !== undefined ? { digest: options.digest } : {}),
      now,
      graceMs: orphanGraceMs,
    });
    return assetStore;
  }

  async function database(): Promise<StudioLocalDatabase> {
    ensureOpen();
    try {
      return await acquireDatabase();
    } catch (cause) {
      fail(
        "unavailable",
        "VRM 자산용 shared SQLite/OPFS 권위를 열지 못했어요. 현재 탭 메모리 임시 상태만 유지돼요.",
        cause,
        "database-open-failed",
      );
    }
  }

  async function queued<T>(
    signal: AbortSignal | undefined,
    task: (databaseHandle: StudioLocalDatabase, generation: number) => Promise<T>,
  ): Promise<T> {
    throwIfAborted(signal);
    const generation = lifecycleGeneration;
    const databaseHandle = await database();
    return queueForDatabase(databaseHandle, async () => {
      ensureOpen(generation);
      throwIfAborted(signal);
      const result = await task(databaseHandle, generation);
      ensureOpen(generation);
      throwIfAborted(signal);
      return result;
    });
  }

  async function queuedMutation<T>(
    signal: AbortSignal | undefined,
    task: (databaseHandle: StudioLocalDatabase, generation: number) => Promise<T>,
  ): Promise<T> {
    throwIfAborted(signal);
    const generation = lifecycleGeneration;
    const databaseHandle = await database();
    return queueForDatabase(databaseHandle, async () => {
      ensureOpen(generation);
      throwIfAborted(signal);
      // Once a mutation task resolves it may have published a durable root. A close/cancel racing
      // afterward cannot revoke its exact disposition, which higher layers need for compensation.
      return task(databaseHandle, generation);
    });
  }

  const operationContext = {
    blobContext: {
      fs,
      assets,
      now,
      observedOrphans,
    },
    orphanGraceMs,
    queued,
    queuedMutation,
  };

  return {
    authority: "sqlite-opfs",
    ...createModelOperations(operationContext),
    ...createTextureAndCleanupOperations(operationContext),
    async close() {
      if (closed) return;
      closed = true;
      lifecycleGeneration += 1;
      assetStore = null;
      fileSystem = null;
      observedOrphans.clear();
    },
  };
}

let productRepository: StudioVrmAssetSqliteOpfsRepository | null = null;

export function getProductStudioVrmAssetSqliteOpfsRepository():
StudioVrmAssetSqliteOpfsRepository {
  productRepository ??= createStudioVrmAssetSqliteOpfsRepository();
  return productRepository;
}
