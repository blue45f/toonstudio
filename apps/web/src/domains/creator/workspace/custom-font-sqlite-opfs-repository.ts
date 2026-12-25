/**
 * Durable custom-font authority for the shipped /studio surface.
 *
 * SQLite stores one strict canonical metadata manifest. The shared OPFS asset store owns the
 * original font bytes under their SHA-256 content address. A write verifies the CAS payload,
 * protects old+new owner references, and only then commits the manifest. Thus a crash may leave a
 * reclaimable orphan, but can never publish metadata that points at an unprotected blob.
 */

import { acquireProductStudioAssetCasStore } from "../assets/asset-library-sqlite-opfs-repository";
import {
  deriveCustomFontFamily,
  sniffStudioFontFormat,
  studioCustomFontMime,
} from "../studio-custom-fonts";
import {
  STUDIO_CUSTOM_FONT_DEFAULT_PAGE_SIZE,
  STUDIO_CUSTOM_FONT_LIMITS,
  STUDIO_CUSTOM_FONT_MAX_COMPATIBILITY_ENTRIES,
  STUDIO_CUSTOM_FONT_MAX_COMPATIBILITY_HYDRATED_BYTES,
  STUDIO_CUSTOM_FONT_MAX_PAGE_HYDRATED_BYTES,
  STUDIO_CUSTOM_FONT_MAX_PAGE_SIZE,
  StudioCustomFontRepositoryError,
  buildManifest,
  canonicalEntry,
  canonicalFileName,
  canonicalId,
  corrupt,
  decodePageCursor,
  encodePageCursor,
  fail,
  invalid,
  isStudioCustomFontMemoryFallbackError,
  manifestDigest,
  normalizePageRequest,
  parseStudioCustomFontManifest,
  repositoryError,
  serializeStudioCustomFontManifest,
  throwIfAborted,
  uniqueHashes,
  type StudioCustomFontManifestEntry,
  type StudioCustomFontManifestV1,
  type StudioCustomFontMaterializationReceipt,
  type StudioCustomFontMaterializationRequest,
  type StudioCustomFontPage,
  type StudioCustomFontPageRequest,
  type StudioCustomFontRepository,
  type StudioCustomFontRepositoryErrorCode,
  type StudioCustomFontRepositoryErrorDetail,
  type StudioCustomFontRepositoryOptions,
  type StudioCustomFontRunExclusive,
  type StudioCustomFontSaveInput,
  type StudioCustomFontWithContentHash,
} from "./custom-font-sqlite-manifest";
import { isStudioLocalDatabaseCommitOutcomeUnknownError } from "./local-database-commit-outcome";
import { acquireStudioLocalDatabase } from "./local-database-runtime";

import type { StudioLocalDatabase } from "./local-database";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";

export {
  STUDIO_CUSTOM_FONT_DEFAULT_PAGE_SIZE,
  STUDIO_CUSTOM_FONT_LIMITS,
  STUDIO_CUSTOM_FONT_MAX_COMPATIBILITY_ENTRIES,
  STUDIO_CUSTOM_FONT_MAX_COMPATIBILITY_HYDRATED_BYTES,
  STUDIO_CUSTOM_FONT_MAX_PAGE_HYDRATED_BYTES,
  STUDIO_CUSTOM_FONT_MAX_PAGE_SIZE,
  StudioCustomFontRepositoryError,
  isStudioCustomFontMemoryFallbackError,
  parseStudioCustomFontManifest,
  serializeStudioCustomFontManifest,
};
export type {
  StudioCustomFontManifestEntry,
  StudioCustomFontManifestV1,
  StudioCustomFontMaterializationReceipt,
  StudioCustomFontMaterializationRequest,
  StudioCustomFontPage,
  StudioCustomFontPageRequest,
  StudioCustomFontRepository,
  StudioCustomFontRepositoryErrorCode,
  StudioCustomFontRepositoryErrorDetail,
  StudioCustomFontRepositoryOptions,
  StudioCustomFontRunExclusive,
  StudioCustomFontSaveInput,
  StudioCustomFontWithContentHash,
};

export const STUDIO_CUSTOM_FONT_SQLITE_NAMESPACE = "studio-custom-font-library-v12";
export const STUDIO_CUSTOM_FONT_SQLITE_MANIFEST_KEY = "manifest-v1";
export const STUDIO_CUSTOM_FONT_CAS_OWNER = "studio-custom-font-library-v12";
export const STUDIO_CUSTOM_FONT_LOCK_NAME = "toonstudio-studio-custom-font-library-v12";

async function verifiedFontBytes(
  store: StudioOpfsAssetStore,
  entry: StudioCustomFontManifestEntry,
): Promise<Uint8Array> {
  try {
    const stat = await store.stat(entry.contentHash);
    if (!stat || stat.hash !== entry.contentHash || stat.bytes !== entry.byteLength
      || stat.mime !== entry.mimeType) {
      corrupt("casMetadataMismatch", { entryId: entry.id });
    }
    const bytes = await store.get(entry.contentHash, { verify: true });
    if (!bytes || bytes.byteLength !== entry.byteLength) {
      corrupt("casBlobMissingOrTruncated", { entryId: entry.id });
    }
    if (sniffStudioFontFormat(bytes) !== entry.format) {
      corrupt("casFormatMismatch", { entryId: entry.id });
    }
    return bytes;
  } catch (error) {
    if (error instanceof StudioCustomFontRepositoryError) throw error;
    throw repositoryError(error, "blob 읽기");
  }
}

function hydratedFont(
  entry: StudioCustomFontManifestEntry,
  bytes: Uint8Array,
): StudioCustomFontWithContentHash {
  return {
    id: entry.id,
    family: entry.family,
    fileName: entry.fileName,
    byteLength: entry.byteLength,
    contentHash: entry.contentHash,
    format: entry.format,
    createdAt: entry.createdAt,
    // Create one caller-owned copy only after all CAS and font-container checks pass. The former
    // verifiedFontBytes + hydration double-copy retained 256 MiB for one legal 128 MiB font.
    verifiedBytes: Uint8Array.from(bytes),
  };
}

interface BrowserLockManagerLike {
  request<T>(
    name: string,
    options: { readonly mode: "exclusive" },
    callback: () => Promise<T>,
  ): Promise<T>;
}

function productRunExclusive(): StudioCustomFontRunExclusive | null {
  const locks = typeof navigator === "undefined"
    ? null
    : (navigator as Navigator & { readonly locks?: BrowserLockManagerLike }).locks;
  if (!locks || typeof locks.request !== "function") return null;
  return <T>(task: () => Promise<T>) => locks.request(
    STUDIO_CUSTOM_FONT_LOCK_NAME,
    { mode: "exclusive" },
    task,
  );
}

export function createStudioCustomFontSqliteOpfsRepository(
  options: StudioCustomFontRepositoryOptions = {},
): StudioCustomFontRepository {
  const acquireDatabase = options.acquireDatabase ?? acquireStudioLocalDatabase;
  const acquireAssetStore = options.acquireAssetStore ?? acquireProductStudioAssetCasStore;
  const runExclusive = options.runExclusive === undefined
    ? productRunExclusive()
    : options.runExclusive;
  const now = options.now ?? (() => Date.now());
  const createId = options.createId ?? (() => crypto.randomUUID());
  let mutationTail: Promise<void> = Promise.resolve();

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = mutationTail.then(task, task);
    mutationTail = run.then(() => undefined, () => undefined);
    return run;
  }

  async function resources(): Promise<{
    database: StudioLocalDatabase;
    store: StudioOpfsAssetStore;
  }> {
    try {
      const [database, store] = await Promise.all([acquireDatabase(), acquireAssetStore()]);
      return { database, store };
    } catch (error) {
      throw repositoryError(error, "저장소 열기");
    }
  }

  async function readManifest(database: StudioLocalDatabase): Promise<StudioCustomFontManifestV1> {
    try {
      return parseStudioCustomFontManifest(await database.kvGet(
        STUDIO_CUSTOM_FONT_SQLITE_NAMESPACE,
        STUDIO_CUSTOM_FONT_SQLITE_MANIFEST_KEY,
      ));
    } catch (error) {
      if (error instanceof StudioCustomFontRepositoryError) throw error;
      throw repositoryError(error, "manifest 읽기");
    }
  }

  async function assertOwnerCoverage(
    store: StudioOpfsAssetStore,
    manifest: StudioCustomFontManifestV1,
  ): Promise<void> {
    const ownerRefs = new Set<string>(await store.ownerRefs(STUDIO_CUSTOM_FONT_CAS_OWNER));
    for (const hash of uniqueHashes(manifest.entries)) {
      if (!ownerRefs.has(hash)) corrupt("casOwnerHashMissing", { hash });
    }
  }

  async function readPage(
    database: StudioLocalDatabase,
    store: StudioOpfsAssetStore,
    request: StudioCustomFontPageRequest,
  ): Promise<StudioCustomFontPage> {
    const { pageSize, maxHydratedBytes } = normalizePageRequest(request);
    const manifest = await readManifest(database);
    throwIfAborted(request.signal);
    const digest = manifestDigest(manifest);
    const offset = decodePageCursor(request.cursor, digest, manifest.entries.length);
    if (manifest.entries.length > 0) await assertOwnerCoverage(store, manifest);
    throwIfAborted(request.signal);

    const fonts: StudioCustomFontWithContentHash[] = [];
    let hydratedBytes = 0;
    let position = offset;
    while (position < manifest.entries.length && fonts.length < pageSize) {
      throwIfAborted(request.signal);
      const entry = manifest.entries[position]!;
      if (hydratedBytes + entry.byteLength > maxHydratedBytes) {
        if (fonts.length === 0) {
          fail("backpressure", "backpressure",
            { byteLength: String(entry.byteLength), maxBytes: String(maxHydratedBytes) });
        }
        break;
      }
      const bytes = await verifiedFontBytes(store, entry);
      throwIfAborted(request.signal);
      fonts.push(hydratedFont(entry, bytes));
      hydratedBytes += entry.byteLength;
      position += 1;
    }
    return {
      fonts,
      nextCursor: position < manifest.entries.length
        ? encodePageCursor(digest, position)
        : null,
      totalEntries: manifest.entries.length,
      totalBytes: manifest.totalBytes,
      hydratedBytes,
    };
  }

  async function commitManifest(
    database: StudioLocalDatabase,
    store: StudioOpfsAssetStore,
    current: StudioCustomFontManifestV1,
    entries: readonly StudioCustomFontManifestEntry[],
  ): Promise<StudioCustomFontManifestV1> {
    const next = buildManifest(entries);
    const oldHashes = uniqueHashes(current.entries);
    const nextHashes = uniqueHashes(next.entries);
    const protectedHashes = [...new Set([...oldHashes, ...nextHashes])].sort();
    try {
      await store.setOwnerRefs(STUDIO_CUSTOM_FONT_CAS_OWNER, protectedHashes);
      await database.kvSet(
        STUDIO_CUSTOM_FONT_SQLITE_NAMESPACE,
        STUDIO_CUSTOM_FONT_SQLITE_MANIFEST_KEY,
        serializeStudioCustomFontManifest(next.entries),
      );
    } catch (error) {
      if (!isStudioLocalDatabaseCommitOutcomeUnknownError(error)) {
        await store.setOwnerRefs(STUDIO_CUSTOM_FONT_CAS_OWNER, oldHashes).catch(() => []);
      }
      throw repositoryError(error, "manifest 커밋");
    }
    // Manifest is now authoritative. Owner contraction/orphan cleanup is recoverable bookkeeping.
    await store.setOwnerRefs(STUDIO_CUSTOM_FONT_CAS_OWNER, nextHashes).catch(() => []);
    await store.sweep().catch(() => undefined);
    return next;
  }

  async function mutation<T>(task: (
    database: StudioLocalDatabase,
    store: StudioOpfsAssetStore,
  ) => Promise<T>): Promise<T> {
    if (!runExclusive) {
      fail("unavailable", "unavailable");
    }
    return runExclusive(async () => {
      const { database, store } = await resources();
      return task(database, store);
    });
  }

  return {
    authority: "sqlite-opfs",

    async page(request) {
      await mutationTail;
      const { database, store } = await resources();
      return readPage(database, store, request);
    },

    async find(family, signal) {
      await mutationTail;
      const { database, store } = await resources();
      const name = family.toLowerCase();
      const entry = (await readManifest(database)).entries.find((candidate) => candidate.family.toLowerCase() === name);
      throwIfAborted(signal);
      return entry ? hydratedFont(entry, await verifiedFontBytes(store, entry)) : null;
    },

    async materialize(request) {
      await mutationTail;
      if (
        !Number.isSafeInteger(request.maxEntries)
        || request.maxEntries < 1
        || request.maxEntries > STUDIO_CUSTOM_FONT_MAX_COMPATIBILITY_ENTRIES
        || !Number.isSafeInteger(request.maxHydratedBytes)
        || request.maxHydratedBytes < 1
        || request.maxHydratedBytes > STUDIO_CUSTOM_FONT_MAX_COMPATIBILITY_HYDRATED_BYTES
      ) {
        fail("invalid-page-size", "invalidMaterializationBudget");
      }
      const pageSize = request.pageSize ?? STUDIO_CUSTOM_FONT_DEFAULT_PAGE_SIZE;
      normalizePageRequest({ pageSize, signal: request.signal });
      const { database, store } = await resources();
      const fonts: StudioCustomFontWithContentHash[] = [];
      let cursor: string | null = null;
      let totalEntries = 0;
      let totalBytes = 0;
      let hydratedBytes = 0;
      const receipt = (truncated: boolean): StudioCustomFontMaterializationReceipt => (
        { fonts, truncated, nextCursor: cursor, totalEntries, totalBytes, hydratedBytes }
      );
      do {
        const remainingEntries = request.maxEntries - fonts.length;
        const remainingBytes = request.maxHydratedBytes - hydratedBytes;
        if (remainingEntries < 1 || remainingBytes < 1) return receipt(cursor !== null || fonts.length < totalEntries);
        let page: StudioCustomFontPage;
        try {
          page = await readPage(database, store, {
            pageSize: Math.min(pageSize, remainingEntries),
            cursor,
            maxHydratedBytes: Math.min(
              STUDIO_CUSTOM_FONT_MAX_PAGE_HYDRATED_BYTES,
              remainingBytes,
            ),
            signal: request.signal,
          });
        } catch (error) {
          if (
            error instanceof StudioCustomFontRepositoryError
            && error.code === "backpressure"
            && fonts.length > 0
          ) return receipt(true);
          throw error;
        }
        fonts.push(...page.fonts);
        hydratedBytes += page.hydratedBytes;
        totalEntries = page.totalEntries;
        totalBytes = page.totalBytes;
        cursor = page.nextCursor;
        if (fonts.length >= request.maxEntries || hydratedBytes >= request.maxHydratedBytes) return receipt(cursor !== null);
      } while (cursor !== null);
      return receipt(false);
    },

    save(input) {
      return enqueue(() => mutation(async (database, store) => {
        if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength < 1) {
          invalid("emptyFontFile");
        }
        if (input.bytes.byteLength > STUDIO_CUSTOM_FONT_LIMITS.individualBytes) {
          invalid("fontFileTooLarge");
        }
        const format = sniffStudioFontFormat(input.bytes);
        if (!format) invalid("fontBytesUnsupportedFormat");
        const current = await readManifest(database);
        if (current.totalBytes + input.bytes.byteLength > STUDIO_CUSTOM_FONT_LIMITS.logicalBytes) {
          invalid("libraryLogicalLimitExceededOnSave");
        }
        const id = canonicalId(input.id ?? createId());
        if (current.entries.some((entry) => entry.id === id)) invalid("duplicateId", { id });
        const fileName = canonicalFileName(input.fileName);
        const family = deriveCustomFontFamily(
          fileName,
          current.entries.map((entry) => entry.family),
        );
        const mimeType = studioCustomFontMime(format);
        let put;
        try {
          put = await store.put(input.bytes, { mime: mimeType, codec: "identity" });
        } catch (error) {
          throw repositoryError(error, "blob 저장");
        }
        if (input.contentHash !== undefined && input.contentHash !== put.ref.hash) {
          invalid("providedContentHashMismatch");
        }
        if (put.ref.bytes !== input.bytes.byteLength || put.ref.mime !== mimeType
          || put.entry.hash !== put.ref.hash || put.entry.bytes !== input.bytes.byteLength
          || put.entry.mime !== mimeType) {
          corrupt("casSaveReceiptMismatch");
        }
        const entry = canonicalEntry({
          id,
          family,
          fileName,
          format,
          mimeType,
          contentHash: put.ref.hash,
          byteLength: input.bytes.byteLength,
          createdAt: now(),
        });
        const verified = await verifiedFontBytes(store, entry);
        const next = await commitManifest(database, store, current, [...current.entries, entry]);
        const committed = next.entries.find((candidate) => candidate.id === id);
        if (!committed) corrupt("committedEntryMissing");
        return hydratedFont(committed, verified);
      }));
    },

    delete(id) {
      return enqueue(() => mutation(async (database, store) => {
        canonicalId(id);
        const current = await readManifest(database);
        if (!current.entries.some((entry) => entry.id === id)) return;
        await commitManifest(
          database,
          store,
          current,
          current.entries.filter((entry) => entry.id !== id),
        );
      }));
    },

    cleanupOrphans() {
      return enqueue(() => mutation(async (database, store) => {
        const manifest = await readManifest(database);
        if (manifest.entries.length > 0) await assertOwnerCoverage(store, manifest);
        for (const entry of manifest.entries) await verifiedFontBytes(store, entry);
        await store.setOwnerRefs(STUDIO_CUSTOM_FONT_CAS_OWNER, uniqueHashes(manifest.entries));
        return (await store.sweep()).removed.length;
      }));
    },
  };
}

let productRepository: StudioCustomFontRepository | null = null;

export function getProductStudioCustomFontRepository(): StudioCustomFontRepository {
  productRepository ??= createStudioCustomFontSqliteOpfsRepository();
  return productRepository;
}
