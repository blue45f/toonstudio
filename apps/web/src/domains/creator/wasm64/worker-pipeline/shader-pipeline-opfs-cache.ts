/**
 * OPFS -> IndexedDB -> Session WeakMap shader recipe & GPU pipeline cache with SHA-256 verification.
 * Any corrupt, schema-mismatched, or checksum-invalid record is purged immediately on read.
 */

export const SHADER_RECIPE_SCHEMA_TAG = 2 as const;
const OPFS_DIR_NAME = "toonstudio-shader-recipes";
const IDB_DB_NAME = "toonstudio-shader-cache";
const IDB_STORE_NAME = "recipes";

export type ShaderRecipeKind = "wgsl" | "glsl";

export interface CachedShaderRecipe {
  readonly schemaTag: number;
  readonly key: string;
  readonly kind: ShaderRecipeKind;
  readonly source: string;
  readonly entryPoint: string;
  readonly adapterKey: string;
  readonly sha256Hex: string;
  readonly createdAtMs: number;
}

export interface OpfsDirectoryLike {
  getDirectoryHandle?(name: string, options?: { create?: boolean }): Promise<OpfsDirectoryLike>;
  getFileHandle?(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike>;
  removeEntry?(name: string): Promise<void>;
}

export interface OpfsFileHandleLike {
  getFile(): Promise<{ text(): Promise<string> }>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}

export interface ShaderRecipeIdbAdapter {
  get(key: string): Promise<CachedShaderRecipe | null>;
  put(record: CachedShaderRecipe): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface ShaderCacheProviders {
  readonly opfsRoot?: OpfsDirectoryLike | null;
  readonly idb?: ShaderRecipeIdbAdapter | null;
}

const devicePipelineWeakCache = new WeakMap<object, Map<string, unknown>>();
const memoryFallbackRecipes = new Map<string, CachedShaderRecipe>();
const utf8Encoder = new TextEncoder();

function sanitizeFilename(key: string): string {
  const safe = key.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
  return `${safe || "recipe"}.json`;
}

export async function sha256HexString(input: string): Promise<string> {
  const bytes = utf8Encoder.encode(input);
  const subtle = typeof globalThis.crypto !== "undefined" ? globalThis.crypto.subtle : undefined;
  if (subtle && typeof subtle.digest === "function") {
    const digest = await subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Deterministic fallback hash only when Web Crypto subtle is absent in restricted runners.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 ^= bytes[i] ?? 0;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ((bytes[i] ?? 0) + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function isValidShaderRecipeRecord(candidate: unknown): candidate is CachedShaderRecipe {
  if (!candidate || typeof candidate !== "object") return false;
  const r = candidate as Partial<CachedShaderRecipe>;
  return (
    r.schemaTag === SHADER_RECIPE_SCHEMA_TAG
    && typeof r.key === "string"
    && r.key.length > 0
    && (r.kind === "wgsl" || r.kind === "glsl")
    && typeof r.source === "string"
    && r.source.length > 0
    && typeof r.entryPoint === "string"
    && typeof r.adapterKey === "string"
    && typeof r.sha256Hex === "string"
    && r.sha256Hex.length >= 16
    && typeof r.createdAtMs === "number"
    && Number.isFinite(r.createdAtMs)
  );
}

async function resolveOpfsRoot(explicit?: OpfsDirectoryLike | null): Promise<OpfsDirectoryLike | null> {
  if (explicit !== undefined) return explicit;
  const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { storage?: { getDirectory?: () => Promise<OpfsDirectoryLike> } }) : undefined;
  if (!nav?.storage?.getDirectory) return null;
  try {
    return await nav.storage.getDirectory();
  } catch {
    return null;
  }
}

async function resolveOpfsDir(root: OpfsDirectoryLike, create: boolean): Promise<OpfsDirectoryLike | null> {
  if (typeof root.getDirectoryHandle !== "function") return null;
  try {
    return await root.getDirectoryHandle(OPFS_DIR_NAME, { create });
  } catch {
    return null;
  }
}

function createDefaultIdbAdapter(): ShaderRecipeIdbAdapter | null {
  if (typeof indexedDB === "undefined") return null;
  const openDb = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
    });
  return {
    async get(key) {
      try {
        const db = await openDb();
        return await new Promise((resolve) => {
          const tx = db.transaction(IDB_STORE_NAME, "readonly");
          const req = tx.objectStore(IDB_STORE_NAME).get(key);
          req.onsuccess = () => resolve((req.result as CachedShaderRecipe | undefined) ?? null);
          req.onerror = () => resolve(null);
        });
      } catch {
        return null;
      }
    },
    async put(record) {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE_NAME, "readwrite");
        tx.objectStore(IDB_STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB put failed"));
      });
    },
    async delete(key) {
      const db = await openDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE_NAME, "readwrite");
        tx.objectStore(IDB_STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    },
  };
}

async function purgeOpfsRecipe(dir: OpfsDirectoryLike | null, key: string): Promise<void> {
  if (!dir || typeof dir.removeEntry !== "function") return;
  await dir.removeEntry(sanitizeFilename(key)).catch(() => undefined);
}

async function verifyOrPurgeRecipe(
  candidate: unknown,
  key: string,
  purge: () => Promise<void>,
): Promise<CachedShaderRecipe | null> {
  if (!isValidShaderRecipeRecord(candidate) || candidate.key !== key) {
    await purge();
    return null;
  }
  const actualSha = await sha256HexString(
    `${candidate.kind}:${candidate.entryPoint}:${candidate.adapterKey}:${candidate.source}`,
  );
  if (actualSha !== candidate.sha256Hex) {
    await purge();
    return null;
  }
  return candidate;
}

export class ShaderPipelineOpfsCache {
  private readonly providers: ShaderCacheProviders;

  public constructor(providers: ShaderCacheProviders = {}) {
    this.providers = providers;
  }

  public async saveRecipe(params: {
    readonly key: string;
    readonly kind: ShaderRecipeKind;
    readonly source: string;
    readonly entryPoint: string;
    readonly adapterKey: string;
  }): Promise<CachedShaderRecipe> {
    const sha256Hex = await sha256HexString(
      `${params.kind}:${params.entryPoint}:${params.adapterKey}:${params.source}`,
    );
    const record: CachedShaderRecipe = {
      schemaTag: SHADER_RECIPE_SCHEMA_TAG,
      key: params.key,
      kind: params.kind,
      source: params.source,
      entryPoint: params.entryPoint,
      adapterKey: params.adapterKey,
      sha256Hex,
      createdAtMs: Date.now(),
    };
    memoryFallbackRecipes.set(params.key, record);

    const opfsRoot = await resolveOpfsRoot(this.providers.opfsRoot);
    const opfsDir = opfsRoot ? await resolveOpfsDir(opfsRoot, true) : null;
    if (opfsDir && typeof opfsDir.getFileHandle === "function") {
      try {
        const handle = await opfsDir.getFileHandle(sanitizeFilename(params.key), { create: true });
        const writable = await handle.createWritable();
        await writable.write(JSON.stringify(record));
        await writable.close();
        return record;
      } catch {
        // Fall through to IndexedDB tier if OPFS quota or handle lock rejects.
      }
    }

    const idb = this.providers.idb !== undefined ? this.providers.idb : createDefaultIdbAdapter();
    if (idb) {
      await idb.put(record).catch(() => undefined);
    }
    return record;
  }

  public async loadRecipe(key: string): Promise<CachedShaderRecipe | null> {
    const opfsRoot = await resolveOpfsRoot(this.providers.opfsRoot);
    const opfsDir = opfsRoot ? await resolveOpfsDir(opfsRoot, false) : null;
    if (opfsDir && typeof opfsDir.getFileHandle === "function") {
      try {
        const handle = await opfsDir.getFileHandle(sanitizeFilename(key), { create: false });
        const file = await handle.getFile();
        const parsed = JSON.parse(await file.text()) as unknown;
        const verified = await verifyOrPurgeRecipe(parsed, key, () => purgeOpfsRecipe(opfsDir, key));
        if (verified) return verified;
      } catch {
        await purgeOpfsRecipe(opfsDir, key);
      }
    }

    const idb = this.providers.idb !== undefined ? this.providers.idb : createDefaultIdbAdapter();
    if (idb) {
      try {
        const candidate = await idb.get(key);
        if (candidate !== null) {
          const verified = await verifyOrPurgeRecipe(candidate, key, () => idb.delete(key).catch(() => undefined));
          if (verified) return verified;
        }
      } catch {
        await idb.delete(key).catch(() => undefined);
      }
    }

    const mem = memoryFallbackRecipes.get(key);
    if (!mem) return null;
    return verifyOrPurgeRecipe(mem, key, async () => {
      memoryFallbackRecipes.delete(key);
    });
  }

  public getSessionPipeline<T>(device: object, key: string): T | null {
    return (devicePipelineWeakCache.get(device)?.get(key) as T | undefined) ?? null;
  }

  public setSessionPipeline<T>(device: object, key: string, pipeline: T): void {
    let map = devicePipelineWeakCache.get(device);
    if (!map) {
      map = new Map<string, unknown>();
      devicePipelineWeakCache.set(device, map);
    }
    map.set(key, pipeline);
  }
}

export function clearShaderRecipeMemoryFallbackForTests(): void {
  memoryFallbackRecipes.clear();
}
