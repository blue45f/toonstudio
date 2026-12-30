/** V12 SQLite/OPFS authority for reusable element clips. */

import {
  deleteSavedClipInMemory,
  parseCanonicalStudioSavedClipLibrary,
  serializeStudioSavedClipLibrary,
  StudioSavedClipLibraryError,
  upsertSavedClipInMemory,
} from "./clips";
import { acquireStudioLocalDatabase } from "./local-database-runtime";

import type { StudioClip } from "./clips";
import type { StudioLocalDatabase } from "./local-database";

export const STUDIO_SAVED_CLIP_SQLITE_NAMESPACE = "studio-saved-clips-v12";
export const STUDIO_SAVED_CLIP_SQLITE_KEY = "library-v1";

/** 소유자가 불명확한 공용 키는 읽거나 덮지 않는다. 원고가 달라도 같은 계정이면 같은 보관함을 쓴다. */
export function studioSavedClipLibraryKey(ownerScope: string): string {
  if (ownerScope !== "guest" && !/^owner-[0-9a-f]{16}$/u.test(ownerScope)) {
    throw new StudioSavedClipSqliteRepositoryError("invalid", "클립 보관함의 계정을 확인하지 못했어요.");
  }
  return STUDIO_SAVED_CLIP_SQLITE_KEY + ":" + ownerScope;
}

export type StudioSavedClipSqliteRepositoryErrorCode = "invalid" | "limit" | "unavailable";

export class StudioSavedClipSqliteRepositoryError extends Error {
  readonly code: StudioSavedClipSqliteRepositoryErrorCode;

  constructor(
    code: StudioSavedClipSqliteRepositoryErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "StudioSavedClipSqliteRepositoryError";
    this.code = code;
  }
}

export interface StudioSavedClipSqliteRepository {
  readonly authority: "sqlite";
  list(): Promise<StudioClip[]>;
  save(clip: StudioClip): Promise<StudioClip[]>;
  delete(id: string): Promise<StudioClip[]>;
  subscribe(listener: () => void): () => void;
}

export interface StudioSavedClipSqliteRepositoryOptions {
  readonly ownerScope: string;
  readonly acquireDatabase?: () => Promise<StudioLocalDatabase>;
}

function repositoryError(error: unknown, operation: string): never {
  if (error instanceof StudioSavedClipSqliteRepositoryError) throw error;
  if (error instanceof StudioSavedClipLibraryError) {
    throw new StudioSavedClipSqliteRepositoryError(
      error.code === "library-too-large" ? "limit" : "invalid",
      `클립 SQLite ${operation} 데이터를 처리하지 못했습니다: ${error.message}`,
      { cause: error },
    );
  }
  throw new StudioSavedClipSqliteRepositoryError(
    "unavailable",
    `클립 SQLite ${operation} 작업을 완료하지 못했습니다: ${
      error instanceof Error ? error.message : String(error)
    }`,
    { cause: error },
  );
}

async function readLibrary(database: StudioLocalDatabase, key: string): Promise<StudioClip[]> {
  const raw = await database.kvGet(STUDIO_SAVED_CLIP_SQLITE_NAMESPACE, key);
  return raw === null ? [] : parseCanonicalStudioSavedClipLibrary(raw);
}

export function createStudioSavedClipSqliteRepository(
  options: StudioSavedClipSqliteRepositoryOptions,
): StudioSavedClipSqliteRepository {
  const key = studioSavedClipLibraryKey(options.ownerScope);
  const acquireDatabase = options.acquireDatabase ?? acquireStudioLocalDatabase;
  const listeners = new Set<() => void>();
  let mutationTail: Promise<void> = Promise.resolve();

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = mutationTail.then(work, work);
    mutationTail = result.then(() => undefined, () => undefined);
    return result;
  }

  async function open(): Promise<StudioLocalDatabase> {
    try {
      return await acquireDatabase();
    } catch (error) {
      repositoryError(error, "열기");
    }
  }

  function notify(): void {
    for (const listener of listeners) listener();
  }

  async function mutate(
    update: (items: readonly StudioClip[]) => StudioClip[],
  ): Promise<StudioClip[]> {
    const database = await open();
    const next = update(await readLibrary(database, key));
    await database.kvSet(
      STUDIO_SAVED_CLIP_SQLITE_NAMESPACE,
      key,
      serializeStudioSavedClipLibrary(next),
    );
    notify();
    return next;
  }

  return {
    authority: "sqlite",

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async list() {
      await mutationTail;
      try {
        return await readLibrary(await open(), key);
      } catch (error) {
        repositoryError(error, "읽기");
      }
    },

    save(clip) {
      return enqueue(async () => {
        try {
          return await mutate((items) => upsertSavedClipInMemory(items, clip));
        } catch (error) {
          repositoryError(error, "저장");
        }
      });
    },

    delete(id) {
      return enqueue(async () => {
        try {
          return await mutate((items) => deleteSavedClipInMemory(items, id));
        } catch (error) {
          repositoryError(error, "삭제");
        }
      });
    },
  };
}

const repositories = new Map<string, StudioSavedClipSqliteRepository>();

export function getProductStudioSavedClipSqliteRepository(ownerScope: string): StudioSavedClipSqliteRepository {
  const previous = repositories.get(ownerScope);
  if (previous) return previous;
  const repository = createStudioSavedClipSqliteRepository({ ownerScope });
  repositories.set(ownerScope, repository);
  return repository;
}
