/**
 * Durable user-template boundary for Studio BG3D.
 *
 * A template stores only canonical scene JSON. In particular, private IndexedDB model keys are
 * never part of this format: model nodes refer to logical attachment ids and attachments carry the
 * verified SHA-256 identity used to resolve the local model library at apply time.
 */

import { getStudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import {
  type StudioBg3dSceneDocument,
  type StudioBg3dSceneNode,
} from "./studio-bg3d-scene-document";

import type { StudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";

import {
  BG3D_TEMPLATE_LIBRARY_DATABASE_VERSION,
  BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES, Bg3dTemplateLibraryError,
  MAX_NODE_ID_ATTEMPTS, MAX_STORED_ROW_SCAN, STORE_NAME, UTF8_ENCODER,
  canonicalDocument, entriesFromStoredRecords, entryFromStoredRecord, isSafeCreatedAt,
  isSafeId, isBg3dTemplateMigrationErrorCode, libraryError, recordFromDraft, scanStoredRecords,
  type Bg3dInstantiatedTemplate, type Bg3dTemplateLibraryDraft,
  type Bg3dTemplateLibraryEntry, type Bg3dTemplateLibraryLoadResult,
  type StoredBg3dTemplateRecord,
} from "./bg3d-template-library-records";

export const BG3D_TEMPLATE_LIBRARY_DATABASE_NAME =
  "toonstudio-studio-bg3d-template-library";

export {
  BG3D_TEMPLATE_LIBRARY_DATABASE_VERSION,
  BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES, BG3D_TEMPLATE_LIBRARY_MAX_NAME_LENGTH,
  BG3D_TEMPLATE_MIGRATION_ERROR_CODES, Bg3dTemplateLibraryError,
  isBg3dTemplateMigrationErrorCode,
} from "./bg3d-template-library-records";
export type {
  Bg3dInstantiatedTemplate, Bg3dTemplateLibraryDraft, Bg3dTemplateLibraryEntry,
  Bg3dTemplateLibraryErrorCode, Bg3dTemplateLibraryLoadResult,
} from "./bg3d-template-library-records";

let dbPromise: Promise<IDBDatabase> | null = null;

function getDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === "undefined") {
    return Promise.reject(libraryError(
      "storage-unavailable",
      "IndexedDB is unavailable for the BG3D template library.",
    ));
  }

  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    const fail = (error: Bg3dTemplateLibraryError) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(
        BG3D_TEMPLATE_LIBRARY_DATABASE_NAME,
        BG3D_TEMPLATE_LIBRARY_DATABASE_VERSION,
      );
    } catch (error) {
      fail(libraryError("storage-unavailable", "Unable to open the BG3D template library.", error));
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onblocked = () => {
      fail(libraryError("storage-blocked", "The BG3D template library upgrade is blocked."));
    };
    request.onerror = () => {
      fail(libraryError(
        "storage-unavailable",
        "Unable to open the BG3D template library.",
        request.error,
      ));
    };
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        if (dbPromise === opening) dbPromise = null;
      };
      resolve(database);
    };
  });
  dbPromise = opening;
  void opening.catch(() => {
    if (dbPromise === opening) dbPromise = null;
  });
  return opening;
}

function transactionFailure(transaction: IDBTransaction, fallback: string): Bg3dTemplateLibraryError {
  return libraryError("transaction-failed", fallback, transaction.error);
}

interface LegacyBg3dTemplateRows {
  readonly records: readonly unknown[];
  readonly totalCount: number;
}

async function readLegacyBg3dTemplateRows(): Promise<LegacyBg3dTemplateRows> {
  const database = await getDb();
  return new Promise((resolve, reject) => {
    let settled = false;
    let records: readonly unknown[] | null = null;
    let totalCount: number | null = null;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    try {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      transaction.oncomplete = () => {
        if (settled) return;
        if (records === null || totalCount === null) {
          fail(transactionFailure(transaction, "The BG3D template read did not complete."));
          return;
        }
        settled = true;
        resolve({ records, totalCount });
      };
      transaction.onerror = () => fail(transactionFailure(
        transaction,
        "Unable to read the BG3D template library.",
      ));
      transaction.onabort = () => fail(transactionFailure(
        transaction,
        "The BG3D template read was aborted.",
      ));
      const listRequest = store.getAll(undefined, MAX_STORED_ROW_SCAN);
      listRequest.onsuccess = () => {
        records = listRequest.result as readonly unknown[];
      };
      listRequest.onerror = () => fail(libraryError(
        "transaction-failed",
        "Unable to read BG3D template rows.",
        listRequest.error,
      ));
      const countRequest = store.count();
      countRequest.onsuccess = () => {
        totalCount = countRequest.result;
      };
      countRequest.onerror = () => fail(libraryError(
        "transaction-failed",
        "Unable to count BG3D template rows.",
        countRequest.error,
      ));
    } catch (error) {
      fail(libraryError("transaction-failed", "Unable to start the BG3D template read.", error));
    }
  });
}

/** Reads only validated current-format rows and waits for the readonly transaction to complete. */
export async function legacyListBg3dTemplates(): Promise<Bg3dTemplateLibraryEntry[]> {
  return entriesFromStoredRecords((await readLegacyBg3dTemplateRows()).records);
}

/**
 * Atomically stores one canonical row and returns the list from that same readwrite transaction.
 * The promise never resolves on `put.onsuccess`; transaction completion is the durability point.
 */
export async function legacySaveBg3dTemplate(
  draft: Bg3dTemplateLibraryDraft,
): Promise<Bg3dTemplateLibraryEntry[]> {
  const record = recordFromDraft(draft);
  if (!record) {
    throw libraryError("invalid-entry", "The BG3D template is not canonical or bounded.");
  }
  const database = await getDb();
  return new Promise((resolve, reject) => {
    let settled = false;
    let records: readonly unknown[] | null = null;
    let existingDone = false;
    let countDone = false;
    let existing: unknown;
    let count = 0;
    let mutationQueued = false;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    try {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      transaction.oncomplete = () => {
        if (settled) return;
        if (!records) {
          fail(transactionFailure(transaction, "The BG3D template save did not complete."));
          return;
        }
        settled = true;
        resolve(entriesFromStoredRecords(records));
      };
      transaction.onerror = () => fail(transactionFailure(
        transaction,
        "Unable to save the BG3D template.",
      ));
      transaction.onabort = () => fail(transactionFailure(
        transaction,
        "The BG3D template save was aborted.",
      ));

      const queueMutation = () => {
        if (!existingDone || !countDone || mutationQueued || settled) return;
        mutationQueued = true;
        if (existing === undefined && count >= BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES) {
          fail(libraryError("max-entries", "The BG3D template library is full."));
          try {
            transaction.abort();
          } catch {
            // The explicit domain error above remains authoritative.
          }
          return;
        }
        try {
          store.put(record);
          const listRequest = store.getAll(undefined, MAX_STORED_ROW_SCAN);
          listRequest.onsuccess = () => {
            records = listRequest.result as readonly unknown[];
          };
          listRequest.onerror = () => fail(libraryError(
            "transaction-failed",
            "Unable to read the saved BG3D template list.",
            listRequest.error,
          ));
        } catch (error) {
          fail(libraryError(
            "transaction-failed",
            "Unable to queue the BG3D template save.",
            error,
          ));
          try {
            transaction.abort();
          } catch {
            // The synchronous queue failure above remains authoritative.
          }
        }
      };

      const existingRequest = store.get(record.id);
      existingRequest.onsuccess = () => {
        existing = existingRequest.result;
        existingDone = true;
        queueMutation();
      };
      existingRequest.onerror = () => fail(libraryError(
        "transaction-failed",
        "Unable to inspect the BG3D template identity.",
        existingRequest.error,
      ));
      const countRequest = store.count();
      countRequest.onsuccess = () => {
        count = countRequest.result;
        countDone = true;
        queueMutation();
      };
      countRequest.onerror = () => fail(libraryError(
        "transaction-failed",
        "Unable to count BG3D templates.",
        countRequest.error,
      ));
    } catch (error) {
      fail(libraryError("transaction-failed", "Unable to start the BG3D template save.", error));
    }
  });
}

/** Deletes one id and returns the post-delete list only after the transaction commits. */
export async function legacyDeleteBg3dTemplate(
  id: string,
): Promise<Bg3dTemplateLibraryEntry[]> {
  if (!isSafeId(id)) throw libraryError("invalid-id", "Invalid BG3D template id.");
  const database = await getDb();
  return new Promise((resolve, reject) => {
    let settled = false;
    let records: readonly unknown[] | null = null;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    try {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      transaction.oncomplete = () => {
        if (settled) return;
        if (!records) {
          fail(transactionFailure(transaction, "The BG3D template delete did not complete."));
          return;
        }
        settled = true;
        resolve(entriesFromStoredRecords(records));
      };
      transaction.onerror = () => fail(transactionFailure(
        transaction,
        "Unable to delete the BG3D template.",
      ));
      transaction.onabort = () => fail(transactionFailure(
        transaction,
        "The BG3D template delete was aborted.",
      ));
      store.delete(id);
      const listRequest = store.getAll(undefined, MAX_STORED_ROW_SCAN);
      listRequest.onsuccess = () => {
        records = listRequest.result as readonly unknown[];
      };
      listRequest.onerror = () => fail(libraryError(
        "transaction-failed",
        "Unable to read the remaining BG3D templates.",
        listRequest.error,
      ));
    } catch (error) {
      fail(libraryError("transaction-failed", "Unable to start the BG3D template delete.", error));
    }
  });
}

// ── V12 shared SQLite product authority ──────────────────────────────────

export const BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_KIND =
  "toonstudio-studio-bg3d-template-library-v12";
export const BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_VERSION = 1 as const;
export const BG3D_TEMPLATE_LIBRARY_V12_MAX_TOTAL_BYTES = 48 * 1024 * 1024;
export const BG3D_TEMPLATE_LIBRARY_V12_MAX_MANIFEST_BYTES = 50 * 1024 * 1024;

const TEMPLATE_V12_MANIFEST_KEYS = [
  "kind",
  "version",
  "revision",
  "updatedAt",
  "records",
] as const;

interface Bg3dTemplateLibraryV12Manifest {
  readonly kind: typeof BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_KIND;
  readonly version: typeof BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_VERSION;
  readonly revision: number;
  readonly updatedAt: number;
  readonly records: readonly StoredBg3dTemplateRecord[];
}

export interface Bg3dTemplateLibraryV12Options {
  readonly authority?: StudioBg3dLibrariesAuthority;
}

function exactV12TemplateManifest(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const prototype = Object.getPrototypeOf(raw);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const keys = Object.keys(raw);
  if (
    keys.length !== TEMPLATE_V12_MANIFEST_KEYS.length ||
    keys.some((key) => !TEMPLATE_V12_MANIFEST_KEYS.includes(
      key as (typeof TEMPLATE_V12_MANIFEST_KEYS)[number],
    ))
  ) return null;
  return raw as Record<string, unknown>;
}

function canonicalV12TemplateManifest(
  manifest: Bg3dTemplateLibraryV12Manifest,
): Bg3dTemplateLibraryV12Manifest {
  return {
    kind: BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_KIND,
    version: BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_VERSION,
    revision: manifest.revision,
    updatedAt: manifest.updatedAt,
    records: [...manifest.records].sort((left, right) => left.id.localeCompare(right.id)),
  };
}

function emptyV12TemplateManifest(): Bg3dTemplateLibraryV12Manifest {
  return canonicalV12TemplateManifest({
    kind: BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_KIND,
    version: BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_VERSION,
    revision: 0,
    updatedAt: 0,
    records: [],
  });
}

function parseV12TemplateManifest(raw: string | null): Bg3dTemplateLibraryV12Manifest {
  if (raw === null) return emptyV12TemplateManifest();
  if (UTF8_ENCODER.encode(raw).byteLength > BG3D_TEMPLATE_LIBRARY_V12_MAX_MANIFEST_BYTES) {
    throw libraryError("transaction-failed", "The BG3D SQLite template manifest is oversized.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw libraryError("transaction-failed", "The BG3D SQLite template manifest is torn.", cause);
  }
  const value = exactV12TemplateManifest(parsed);
  if (
    !value ||
    value.kind !== BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_KIND ||
    value.version !== BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_VERSION ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 0 ||
    !isSafeCreatedAt(value.updatedAt) ||
    !Array.isArray(value.records) ||
    value.records.length > BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES
  ) throw libraryError("transaction-failed", "The BG3D SQLite template manifest is invalid.");

  const records: StoredBg3dTemplateRecord[] = [];
  let totalBytes = 0;
  for (const candidate of value.records) {
    const entry = entryFromStoredRecord(candidate);
    if (!entry) {
      throw libraryError("transaction-failed", "The BG3D SQLite template row is invalid.");
    }
    const record = recordFromDraft({
      id: entry.id,
      name: entry.name,
      createdAt: entry.createdAt,
      document: entry.document,
    });
    if (!record || JSON.stringify(record) !== JSON.stringify(candidate)) {
      throw libraryError("transaction-failed", "The BG3D SQLite template row is noncanonical.");
    }
    totalBytes += UTF8_ENCODER.encode(record.sceneJson).byteLength;
    records.push(record);
  }
  if (
    totalBytes > BG3D_TEMPLATE_LIBRARY_V12_MAX_TOTAL_BYTES ||
    new Set(records.map(({ id }) => id)).size !== records.length
  ) throw libraryError("transaction-failed", "The BG3D SQLite template ledger is invalid.");
  const manifest = canonicalV12TemplateManifest({
    kind: BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_KIND,
    version: BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_VERSION,
    revision: value.revision as number,
    updatedAt: value.updatedAt as number,
    records,
  });
  if (JSON.stringify(manifest) !== raw) {
    throw libraryError("transaction-failed", "The BG3D SQLite template manifest is noncanonical.");
  }
  return manifest;
}

function serializeV12TemplateManifest(manifest: Bg3dTemplateLibraryV12Manifest): string {
  const raw = JSON.stringify(canonicalV12TemplateManifest(manifest));
  if (UTF8_ENCODER.encode(raw).byteLength > BG3D_TEMPLATE_LIBRARY_V12_MAX_MANIFEST_BYTES) {
    throw libraryError("max-entries", "The BG3D template manifest byte limit was reached.");
  }
  return raw;
}

function entriesFromV12TemplateManifest(
  manifest: Bg3dTemplateLibraryV12Manifest,
): Bg3dTemplateLibraryEntry[] {
  return entriesFromStoredRecords(manifest.records);
}

function v12TemplateAuthority(
  options: Bg3dTemplateLibraryV12Options,
): StudioBg3dLibrariesAuthority {
  return options.authority ?? getStudioBg3dLibrariesAuthority();
}

export async function listBg3dTemplatesV12(
  options: Bg3dTemplateLibraryV12Options = {},
): Promise<Bg3dTemplateLibraryEntry[]> {
  const manifest = parseV12TemplateManifest(
    await v12TemplateAuthority(options).readManifest("templates"),
  );
  return entriesFromV12TemplateManifest(manifest);
}

function loadResult(
  manifest: Bg3dTemplateLibraryV12Manifest,
  status: Bg3dTemplateLibraryLoadResult["legacyMigration"]["status"],
  importedCount: number,
): Bg3dTemplateLibraryLoadResult {
  return Object.freeze({
    entries: Object.freeze(entriesFromV12TemplateManifest(manifest)),
    legacyMigration: Object.freeze({ status, importedCount }),
  });
}

/**
 * Imports the validated legacy IndexedDB library exactly once. A durable V12 manifest, including
 * an intentionally empty one, is the completion marker. Legacy rows are retained as a recovery
 * copy; later V12 deletion therefore cannot resurrect them because the marker remains present.
 */
export async function loadBg3dTemplatesV12WithLegacyMigration(
  options: Bg3dTemplateLibraryV12Options = {},
): Promise<Bg3dTemplateLibraryLoadResult> {
  const authority = v12TemplateAuthority(options);
  const existingRaw = await authority.readManifest("templates");
  if (existingRaw !== null) {
    return loadResult(parseV12TemplateManifest(existingRaw), "already-complete", 0);
  }

  try {
    return await authority.mutate("templates", () => [], async (context) => {
      if (context.currentRaw !== null) {
        return {
          nextRaw: context.currentRaw,
          nextRefs: [],
          result: loadResult(
            parseV12TemplateManifest(context.currentRaw),
            "already-complete",
            0,
          ),
        };
      }

      let legacyRows: LegacyBg3dTemplateRows;
      try {
        legacyRows = await readLegacyBg3dTemplateRows();
      } catch (cause) {
        throw libraryError("migration-legacy-read-failed", "migration-legacy-read-failed", cause);
      }

      const scanned = scanStoredRecords(legacyRows.records);
      if (
        legacyRows.totalCount > MAX_STORED_ROW_SCAN ||
        scanned.rejectedCount > 0 ||
        scanned.entries.length !== legacyRows.totalCount
      ) {
        throw libraryError("migration-corrupt-rows", "migration-corrupt-rows");
      }

      const records = scanned.entries.map((entry) => recordFromDraft({
        id: entry.id,
        name: entry.name,
        createdAt: entry.createdAt,
        document: entry.document,
      }));
      if (records.some((record) => record === null)) {
        throw libraryError("migration-conversion-failed", "migration-conversion-failed");
      }
      const canonicalRecords = records as StoredBg3dTemplateRecord[];
      const totalBytes = canonicalRecords.reduce(
        (sum, record) => sum + UTF8_ENCODER.encode(record.sceneJson).byteLength,
        0,
      );
      if (totalBytes > BG3D_TEMPLATE_LIBRARY_V12_MAX_TOTAL_BYTES) {
        throw libraryError("migration-total-size-exceeded", "migration-total-size-exceeded");
      }

      const next = canonicalV12TemplateManifest({
        kind: BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_KIND,
        version: BG3D_TEMPLATE_LIBRARY_V12_MANIFEST_VERSION,
        revision: 1,
        updatedAt: context.now,
        records: canonicalRecords,
      });
      return {
        nextRaw: serializeV12TemplateManifest(next),
        nextRefs: [],
        result: loadResult(next, "completed", canonicalRecords.length),
      };
    });
  } catch (cause) {
    if (
      cause instanceof Bg3dTemplateLibraryError &&
      isBg3dTemplateMigrationErrorCode(cause.code)
    ) {
      throw cause;
    }
    throw libraryError("migration-publish-failed", "migration-publish-failed", cause);
  }
}

export async function saveBg3dTemplateV12(
  draft: Bg3dTemplateLibraryDraft,
  options: Bg3dTemplateLibraryV12Options = {},
): Promise<Bg3dTemplateLibraryEntry[]> {
  const record = recordFromDraft(draft);
  if (!record) {
    throw libraryError("invalid-entry", "The BG3D template is not canonical or bounded.");
  }
  return v12TemplateAuthority(options).mutate("templates", () => [], async (context) => {
    const current = parseV12TemplateManifest(context.currentRaw);
    const byId = new Map(current.records.map((candidate) => [candidate.id, candidate]));
    if (!byId.has(record.id) && byId.size >= BG3D_TEMPLATE_LIBRARY_MAX_ENTRIES) {
      throw libraryError("max-entries", "The BG3D template library is full.");
    }
    byId.set(record.id, record);
    const records = [...byId.values()];
    const totalBytes = records.reduce(
      (sum, candidate) => sum + UTF8_ENCODER.encode(candidate.sceneJson).byteLength,
      0,
    );
    if (totalBytes > BG3D_TEMPLATE_LIBRARY_V12_MAX_TOTAL_BYTES) {
      throw libraryError("max-entries", "The BG3D template library byte limit was reached.");
    }
    const next = canonicalV12TemplateManifest({
      ...current,
      revision: current.revision + 1,
      updatedAt: context.now,
      records,
    });
    return {
      nextRaw: serializeV12TemplateManifest(next),
      nextRefs: [],
      result: entriesFromV12TemplateManifest(next),
    };
  });
}

export async function deleteBg3dTemplateV12(
  id: string,
  options: Bg3dTemplateLibraryV12Options = {},
): Promise<Bg3dTemplateLibraryEntry[]> {
  if (!isSafeId(id)) throw libraryError("invalid-id", "Invalid BG3D template id.");
  return v12TemplateAuthority(options).mutate("templates", () => [], async (context) => {
    const current = parseV12TemplateManifest(context.currentRaw);
    const next = canonicalV12TemplateManifest({
      ...current,
      revision: current.revision + 1,
      updatedAt: context.now,
      records: current.records.filter((candidate) => candidate.id !== id),
    });
    return {
      nextRaw: serializeV12TemplateManifest(next),
      nextRefs: [],
      result: entriesFromV12TemplateManifest(next),
    };
  });
}

/** Product defaults are the V12 SQLite authority; IndexedDB remains explicit legacy test/import. */
export const listBg3dTemplates = listBg3dTemplatesV12;
export const saveBg3dTemplate = saveBg3dTemplateV12;
export const deleteBg3dTemplate = deleteBg3dTemplateV12;

/**
 * Reissues every template node id before insertion and remaps hierarchy parents exactly. Template
 * shots are intentionally omitted: applying a reusable object group must not replace or append the
 * destination scene's storyboard state.
 */
export function instantiateBg3dTemplateDocument(
  rawDocument: StudioBg3dSceneDocument,
  occupiedNodeIds: ReadonlySet<string>,
  createNodeId: () => string,
): Bg3dInstantiatedTemplate | null {
  const canonical = canonicalDocument(rawDocument);
  if (!canonical || typeof createNodeId !== "function") return null;
  const blockedIds = new Set(canonical.document.nodes.map((node) => node.id));
  const nodeIdByTemplateNodeId = new Map<string, string>();
  try {
    for (const node of canonical.document.nodes) {
      let nextId: string | null = null;
      for (let attempt = 0; attempt < MAX_NODE_ID_ATTEMPTS; attempt += 1) {
        const candidate = createNodeId();
        if (
          isSafeId(candidate) &&
          !blockedIds.has(candidate) &&
          !occupiedNodeIds.has(candidate)
        ) {
          nextId = candidate;
          break;
        }
      }
      if (!nextId) return null;
      blockedIds.add(nextId);
      nodeIdByTemplateNodeId.set(node.id, nextId);
    }
  } catch {
    return null;
  }

  const nodes: StudioBg3dSceneNode[] = [];
  for (const node of canonical.document.nodes) {
    const id = nodeIdByTemplateNodeId.get(node.id);
    if (!id) return null;
    const parentId = node.parentId === null || node.parentId === undefined
      ? null
      : nodeIdByTemplateNodeId.get(node.parentId);
    if (parentId === undefined) return null;
    nodes.push({ ...node, id, parentId });
  }

  const {
    shots: _templateShots,
    activeShotId: _templateActiveShotId,
    ...documentWithoutShots
  } = canonical.document;
  const instantiated = canonicalDocument({ ...documentWithoutShots, nodes });
  if (!instantiated) return null;
  return Object.freeze({
    document: instantiated.document,
    nodeIdByTemplateNodeId: new Map(nodeIdByTemplateNodeId),
  });
}
