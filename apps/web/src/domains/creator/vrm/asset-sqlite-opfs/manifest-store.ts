/**
 * Per-database concurrency serialization, SQLite manifest readers, lookups, and durable committers.
 */

import type { StudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import type { StudioLocalDatabase } from "../../workspace/local-database";
import {
  type LoadedModelManifest,
  type LoadedTextureManifest,
  MANIFEST_VERSION,
  MODEL_MANIFEST_KIND,
  type ModelManifestEntry,
  type ModelManifestV1,
  PAGED_MANIFEST_VERSION,
  type SampleThumbnailEntry,
  STUDIO_VRM_ASSET_CAS_OWNER,
  STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
  STUDIO_VRM_MODEL_ASSET_LIMITS,
  STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
  STUDIO_VRM_TEXTURE_ASSET_LIMITS,
  STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
  type StudioVrmAssetHash,
  TEXTURE_MANIFEST_KIND,
  type TextureManifestEntry,
  type TextureManifestV1,
} from "./contracts";
import {
  parseModelManifestPage,
  parseModelManifestV2Root,
  parseTextureManifestPage,
  parseTextureManifestV2Root,
  prepareModelManifestV2,
  prepareTextureManifestV2,
} from "./manifest-paging";
import {
  canonicalModelManifest,
  canonicalTextureManifest,
  compareManifestKeys,
  decodedManifestVersion,
  encodedBytes,
  fail,
  parseModelManifest,
  parseTextureManifest,
  unionLiveHashes,
  uniqueLiveHashes,
} from "./validation";

const databaseQueues = new WeakMap<
  StudioLocalDatabase,
  Map<string, Promise<unknown>>
>();

export function queueForDatabase<T>(
  database: StudioLocalDatabase,
  task: () => Promise<T>,
): Promise<T> {
  let queues = databaseQueues.get(database);
  if (!queues) {
    queues = new Map();
    databaseQueues.set(database, queues);
  }
  const previous = queues.get(STUDIO_VRM_ASSET_CAS_OWNER) ?? Promise.resolve();
  const result = previous.then(task, task);
  queues.set(STUDIO_VRM_ASSET_CAS_OWNER, result.catch(() => undefined));
  return result;
}

async function readModelManifest(
  databaseHandle: StudioLocalDatabase,
  raw: string | null,
): Promise<LoadedModelManifest> {
  if (raw === null || decodedManifestVersion(raw) !== PAGED_MANIFEST_VERSION) {
    return { raw, manifest: parseModelManifest(raw), pageKeys: [] };
  }
  const root = parseModelManifestV2Root(raw);
  const pageRaws = await Promise.all(root.pages.map((page) =>
    databaseHandle.kvGet(STUDIO_VRM_MODEL_SQLITE_NAMESPACE, page.key)));
  const models = root.pages.flatMap((page, index) =>
    parseModelManifestPage(pageRaws[index] ?? null, page, root.generation, index));
  if (
    encodedBytes(raw) + root.pages.reduce((sum, page) => sum + page.byteLength, 0)
      > STUDIO_VRM_MODEL_ASSET_LIMITS.maxManifestBytes
    || models.length !== root.totalModels
    || models.reduce((sum, entry) => sum + entry.byteSize, 0) !== root.totalModelBytes
    || new Set(models.map((entry) => entry.id)).size !== models.length
    || new Set(models.map((entry) => entry.contentHash)).size !== models.length
    || models.some((entry, index) =>
      index > 0 && compareManifestKeys(models[index - 1]!.id, entry.id) >= 0)
  ) fail("corrupt", "VRM model paged manifest pages are inconsistent.");
  return {
    raw,
    manifest: {
      kind: MODEL_MANIFEST_KIND,
      version: MANIFEST_VERSION,
      generation: root.generation,
      models,
      sampleThumbnails: root.sampleThumbnails,
    },
    pageKeys: root.pages.map((page) => page.key),
  };
}

async function readTextureManifest(
  databaseHandle: StudioLocalDatabase,
  raw: string | null,
): Promise<LoadedTextureManifest> {
  if (raw === null || decodedManifestVersion(raw) !== PAGED_MANIFEST_VERSION) {
    return { raw, manifest: parseTextureManifest(raw), pageKeys: [] };
  }
  const root = parseTextureManifestV2Root(raw);
  const pageRaws = await Promise.all(root.pages.map((page) =>
    databaseHandle.kvGet(STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE, page.key)));
  const artifacts = root.pages.flatMap((page, index) =>
    parseTextureManifestPage(pageRaws[index] ?? null, page, root.generation, index));
  if (
    encodedBytes(raw) + root.pages.reduce((sum, page) => sum + page.byteLength, 0)
      > STUDIO_VRM_TEXTURE_ASSET_LIMITS.maxManifestBytes
    || artifacts.length !== root.totalArtifacts
    || artifacts.reduce((sum, entry) => sum + entry.receipt.byteLength, 0)
      !== root.totalArtifactBytes
    || new Set(artifacts.map((entry) => entry.contentHash)).size !== artifacts.length
    || artifacts.some((entry, index) =>
      index > 0 && compareManifestKeys(
        artifacts[index - 1]!.contentHash,
        entry.contentHash,
      ) >= 0)
  ) fail("corrupt", "VRM texture paged manifest pages are inconsistent.");
  return {
    raw,
    manifest: {
      kind: TEXTURE_MANIFEST_KIND,
      version: MANIFEST_VERSION,
      generation: root.generation,
      artifacts,
    },
    pageKeys: root.pages.map((page) => page.key),
  };
}

export async function readManifests(databaseHandle: StudioLocalDatabase): Promise<{
  modelRaw: string | null;
  models: ModelManifestV1;
  modelPageKeys: readonly string[];
  textureRaw: string | null;
  textures: TextureManifestV1;
  texturePageKeys: readonly string[];
}> {
  const [modelRaw, textureRaw] = await Promise.all([
    databaseHandle.kvGet(
      STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
      STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
    ),
    databaseHandle.kvGet(
      STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
      STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
    ),
  ]);
  const [models, textures] = await Promise.all([
    readModelManifest(databaseHandle, modelRaw),
    readTextureManifest(databaseHandle, textureRaw),
  ]);
  return {
    modelRaw,
    models: models.manifest,
    modelPageKeys: models.pageKeys,
    textureRaw,
    textures: textures.manifest,
    texturePageKeys: textures.pageKeys,
  };
}

export async function findModelEntryById(
  databaseHandle: StudioLocalDatabase,
  id: string,
): Promise<{
  readonly model: ModelManifestEntry | null;
  readonly sampleThumbnail: SampleThumbnailEntry | null;
}> {
  const raw = await databaseHandle.kvGet(
    STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
    STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
  );
  if (raw === null || decodedManifestVersion(raw) !== PAGED_MANIFEST_VERSION) {
    const manifest = parseModelManifest(raw);
    return {
      model: manifest.models.find((entry) => entry.id === id) ?? null,
      sampleThumbnail: manifest.sampleThumbnails.find((entry) => entry.id === id) ?? null,
    };
  }
  const root = parseModelManifestV2Root(raw);
  const sampleThumbnail = root.sampleThumbnails.find((entry) => entry.id === id) ?? null;
  const pageIndex = root.pages.findIndex((page) => (
    compareManifestKeys(page.firstKey, id) <= 0
    && compareManifestKeys(id, page.lastKey) <= 0
  ));
  const descriptor = root.pages[pageIndex];
  if (pageIndex < 0 || !descriptor) return { model: null, sampleThumbnail };
  const pageRaw = await databaseHandle.kvGet(
    STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
    descriptor.key,
  );
  const models = parseModelManifestPage(pageRaw, descriptor, root.generation, pageIndex);
  return {
    model: models.find((entry) => entry.id === id) ?? null,
    sampleThumbnail,
  };
}

export async function findModelEntryByHash(
  databaseHandle: StudioLocalDatabase,
  contentHash: StudioVrmAssetHash,
): Promise<ModelManifestEntry | null> {
  const raw = await databaseHandle.kvGet(
    STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
    STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
  );
  if (raw === null || decodedManifestVersion(raw) !== PAGED_MANIFEST_VERSION) {
    return parseModelManifest(raw).models.find(
      (entry) => entry.contentHash === contentHash,
    ) ?? null;
  }
  const root = parseModelManifestV2Root(raw);
  for (let index = 0; index < root.pages.length; index += 1) {
    const descriptor = root.pages[index]!;
    const pageRaw = await databaseHandle.kvGet(
      STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
      descriptor.key,
    );
    const model = parseModelManifestPage(
      pageRaw,
      descriptor,
      root.generation,
      index,
    ).find((entry) => entry.contentHash === contentHash);
    if (model) return model;
  }
  return null;
}

export async function findTextureEntryByHash(
  databaseHandle: StudioLocalDatabase,
  contentHash: StudioVrmAssetHash,
): Promise<TextureManifestEntry | null> {
  const raw = await databaseHandle.kvGet(
    STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
    STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
  );
  if (raw === null || decodedManifestVersion(raw) !== PAGED_MANIFEST_VERSION) {
    return parseTextureManifest(raw).artifacts.find(
      (entry) => entry.contentHash === contentHash,
    ) ?? null;
  }
  const root = parseTextureManifestV2Root(raw);
  const pageIndex = root.pages.findIndex((page) => (
    compareManifestKeys(page.firstKey, contentHash) <= 0
    && compareManifestKeys(contentHash, page.lastKey) <= 0
  ));
  const descriptor = root.pages[pageIndex];
  if (pageIndex < 0 || !descriptor) return null;
  const pageRaw = await databaseHandle.kvGet(
    STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
    descriptor.key,
  );
  return parseTextureManifestPage(
    pageRaw,
    descriptor,
    root.generation,
    pageIndex,
  ).find((entry) => entry.contentHash === contentHash) ?? null;
}

export async function commitModelManifest(
  assets: () => StudioOpfsAssetStore,
  databaseHandle: StudioLocalDatabase,
  baselineRaw: string | null,
  previous: ModelManifestV1,
  next: ModelManifestV1,
  textures: TextureManifestV1,
): Promise<void> {
  const currentRaw = await databaseHandle.kvGet(
    STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
    STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
  );
  if (currentRaw !== baselineRaw) {
    fail("conflict", "VRM model manifest generation changed before commit.");
  }
  const canonical = canonicalModelManifest(next);
  const prepared = prepareModelManifestV2(canonical);
  const priorPageKeys = baselineRaw && decodedManifestVersion(baselineRaw) === PAGED_MANIFEST_VERSION
    ? parseModelManifestV2Root(baselineRaw).pages.map((page) => page.key)
    : [];
  try {
    for (const page of prepared.pages) {
      await databaseHandle.kvSet(
        STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
        page.descriptor.key,
        page.raw,
      );
    }
    await assets().setOwnerRefs(
      STUDIO_VRM_ASSET_CAS_OWNER,
      unionLiveHashes(previous, textures, canonical, textures),
    );
    await databaseHandle.kvSet(
      STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
      STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
      prepared.raw,
    );
  } catch (cause) {
    let persistedRoot: string | null;
    try {
      persistedRoot = await databaseHandle.kvGet(
        STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
        STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
      );
    } catch {
      // The root write may have reached durable storage even though both the write acknowledgement
      // and verification read failed. Preserve the pre-root union refs and every staged page; a
      // later reopen can then resolve the authoritative generation without data loss.
      throw cause;
    }
    if (persistedRoot !== prepared.raw) {
      if (persistedRoot === baselineRaw) {
        try {
          await assets().setOwnerRefs(
            STUDIO_VRM_ASSET_CAS_OWNER,
            uniqueLiveHashes(previous, textures),
          );
        } catch {
          // Preserve the original commit failure; a later bounded collector/retry repairs refs.
        }
        await Promise.all(prepared.pages.map((page) =>
          databaseHandle.kvDelete(
            STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
            page.descriptor.key,
          ).catch(() => undefined)));
      }
      throw cause;
    }
    // SQLite may report an I/O failure after the root became durable. The union owner refs are
    // already safe, so finish as the committed generation instead of inviting a duplicate retry.
  }
  // The root write resolved, or the failure path reread this exact candidate. From here the
  // mutation is durably authoritative. A diagnostic read/close/abort must not discard the
  // creation disposition needed by archive compensation.
  try {
    await assets().setOwnerRefs(
      STUDIO_VRM_ASSET_CAS_OWNER,
      uniqueLiveHashes(canonical, textures),
    );
  } catch {
    // The pre-root union still retains every old and new live blob. Exact ref compaction is a
    // recoverable leak-only optimization; close racing here cannot revoke the committed result.
  }
  await Promise.all(priorPageKeys
    .filter((key) => !prepared.pages.some((page) => page.descriptor.key === key))
    .map((key) => databaseHandle.kvDelete(
      STUDIO_VRM_MODEL_SQLITE_NAMESPACE,
      key,
    ).catch(() => undefined)));
}

export async function commitTextureManifest(
  assets: () => StudioOpfsAssetStore,
  databaseHandle: StudioLocalDatabase,
  baselineRaw: string | null,
  models: ModelManifestV1,
  previous: TextureManifestV1,
  next: TextureManifestV1,
): Promise<void> {
  const currentRaw = await databaseHandle.kvGet(
    STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
    STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
  );
  if (currentRaw !== baselineRaw) {
    fail("conflict", "VRM texture manifest generation changed before commit.");
  }
  const canonical = canonicalTextureManifest(next);
  const prepared = prepareTextureManifestV2(canonical);
  const priorPageKeys = baselineRaw && decodedManifestVersion(baselineRaw) === PAGED_MANIFEST_VERSION
    ? parseTextureManifestV2Root(baselineRaw).pages.map((page) => page.key)
    : [];
  try {
    for (const page of prepared.pages) {
      await databaseHandle.kvSet(
        STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
        page.descriptor.key,
        page.raw,
      );
    }
    await assets().setOwnerRefs(
      STUDIO_VRM_ASSET_CAS_OWNER,
      unionLiveHashes(models, previous, models, canonical),
    );
    await databaseHandle.kvSet(
      STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
      STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
      prepared.raw,
    );
  } catch (cause) {
    let persistedRoot: string | null;
    try {
      persistedRoot = await databaseHandle.kvGet(
        STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
        STUDIO_VRM_ASSET_SQLITE_MANIFEST_KEY,
      );
    } catch {
      // Ambiguous SQLite durability is not equivalent to a missing root. Keep union ownership and
      // staged pages intact so either durable outcome remains recoverable on the next open.
      throw cause;
    }
    if (persistedRoot !== prepared.raw) {
      if (persistedRoot === baselineRaw) {
        try {
          await assets().setOwnerRefs(
            STUDIO_VRM_ASSET_CAS_OWNER,
            uniqueLiveHashes(models, previous),
          );
        } catch {
          // Preserve the original commit failure; a later bounded collector/retry repairs refs.
        }
        await Promise.all(prepared.pages.map((page) =>
          databaseHandle.kvDelete(
            STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
            page.descriptor.key,
          ).catch(() => undefined)));
      }
      throw cause;
    }
    // Root authority won despite the surfaced SQLite failure; keep the safe union and finish.
  }
  // The root write resolved, or the failure path reread this exact candidate. Post-root reads are
  // diagnostic only; losing one must not turn a committed texture into a receipt-less failure.
  try {
    await assets().setOwnerRefs(
      STUDIO_VRM_ASSET_CAS_OWNER,
      uniqueLiveHashes(models, canonical),
    );
  } catch {
    // The pre-root union remains safe if close or exact post-root compaction races this cleanup.
  }
  await Promise.all(priorPageKeys
    .filter((key) => !prepared.pages.some((page) => page.descriptor.key === key))
    .map((key) => databaseHandle.kvDelete(
      STUDIO_VRM_TEXTURE_SQLITE_NAMESPACE,
      key,
    ).catch(() => undefined)));
}
