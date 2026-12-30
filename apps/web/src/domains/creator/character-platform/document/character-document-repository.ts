import { useApp } from "@/shared/lib/store";
import { requireStudioAtomicKeyValueDatabase } from "../../storage/studio-local-conditional-writes";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  parseCharacterDocumentV3,
  serializeCharacterDocumentV3,
  type CharacterDocumentV3,
} from "./character-document-document";

import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";

export const CHARACTER_DOCUMENT_V3_SQLITE_NAMESPACE = "studio-character-document-v3-v1";
export const CHARACTER_DOCUMENT_V3_MAX_BYTES = 8 * 1024 * 1024;

export type CharacterDocumentV3SaveStatus = "saved" | "unchanged";

export interface CharacterDocumentV3SaveReceipt {
  readonly status: CharacterDocumentV3SaveStatus;
  readonly documentId: string;
  readonly revision: number;
  readonly byteLength: number;
}

export class CharacterDocumentV3RepositoryError extends Error {
  constructor(
    readonly code: "capacity" | "revision-conflict" | "revision-regression" | "identity-mismatch" | "session-changed",
    message: string,
  ) {
    super(message);
    this.name = "CharacterDocumentV3RepositoryError";
  }
}

interface CharacterStore extends StudioAsyncKeyValueStore {
  readonly compareAndSet?: (id: string, previous: string | null, next: string | null) => Promise<boolean>;
}

export interface CharacterDocumentV3RepositoryOptions {
  readonly storeFactory?: (namespace: string) => Promise<CharacterStore>;
}

function owner() {
  const { userId, authGeneration } = useApp.getState();
  const namespace = CHARACTER_DOCUMENT_V3_SQLITE_NAMESPACE + "/" + JSON.stringify(userId);
  return {
    namespace,
    check() {
      const live = useApp.getState();
      if (live.userId !== userId || live.authGeneration !== authGeneration) {
        throw new CharacterDocumentV3RepositoryError("session-changed", "편집 계정이 바뀌어 캐릭터 문서 작업을 멈췄어요.");
      }
    },
  };
}

async function defaultStoreFactory(namespace: string): Promise<CharacterStore> {
  const { acquireStudioLocalDatabase } = await import("../../workspace/local-database-runtime");
  const db = await acquireStudioLocalDatabase();
  const store = db.asAsyncKeyValueStore(namespace);
  return {
    get: key => store.get(key),
    set: (key, value) => store.set(key, value),
    delete: key => store.delete(key),
    compareAndSet: (key, previous, next) => requireStudioAtomicKeyValueDatabase(db).kvCompareAndSet(namespace, key, previous, next),
  };
}

function conflict() {
  return new CharacterDocumentV3RepositoryError("revision-conflict",
    "다른 컷에서 캐릭터 원본을 수정했어요. 이 화면의 편집은 남겨 두고 원본 저장을 멈췄어요.");
}

function bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export class CharacterDocumentV3Repository {
  readonly #storeFactory: (namespace: string) => Promise<CharacterStore>;
  readonly #tails = new Map<string, Promise<unknown>>();

  constructor(options: CharacterDocumentV3RepositoryOptions = {}) {
    this.#storeFactory = options.storeFactory ?? defaultStoreFactory;
  }

  retryStorage(): Promise<boolean> | undefined {
    if (this.#storeFactory !== defaultStoreFactory) return undefined;
    const session = owner();
    return import("../../workspace/local-database-runtime").then(runtime => {
      session.check();
      return runtime.retryFailedStudioLocalDatabaseOpen();
    });
  }

  async load(documentId: string): Promise<CharacterDocumentV3 | null> {
    return this.#enqueue(documentId, async (store, check) => {
      const raw = await store.get(documentId);
      check();
      if (!raw) return null;
      const parsed = parseCharacterDocumentV3(JSON.parse(raw));
      if (parsed.documentId !== documentId) {
        throw new CharacterDocumentV3RepositoryError(
          "identity-mismatch",
          `저장된 캐릭터 문서 ${parsed.documentId}과 요청한 ${documentId}이 달라요.`,
        );
      }
      return parsed;
    });
  }

  async save(
    document: CharacterDocumentV3,
    options: {
      readonly expectedStoredRevision?: number | null;
      /** 수정 번호가 같아도 읽을 때와 값이 다르면 편집 결과를 덮지 않는다. */
      readonly expectedStoredDocument?: CharacterDocumentV3 | null;
      readonly allowRevisionRegression?: boolean;
    } = {},
  ): Promise<CharacterDocumentV3SaveReceipt> {
    const serialized = serializeCharacterDocumentV3(document);
    const byteLength = bytes(serialized);
    if (byteLength > CHARACTER_DOCUMENT_V3_MAX_BYTES) {
      throw new CharacterDocumentV3RepositoryError(
        "capacity",
        `캐릭터 문서가 ${CHARACTER_DOCUMENT_V3_MAX_BYTES}바이트 저장 한도를 넘었어요.`,
      );
    }
    const expected = options.expectedStoredDocument;
    const baseline = expected ? serializeCharacterDocumentV3(expected) : expected;
    return this.#enqueue(document.documentId, async (store, check) => {
      const currentRaw = await store.get(document.documentId);
      check();
      if (currentRaw === serialized) {
        return Object.freeze({
          status: "unchanged" as const,
          documentId: document.documentId,
          revision: document.revision,
          byteLength,
        });
      }
      if (baseline !== undefined && baseline !== currentRaw) throw conflict();
      if (currentRaw) {
        const current = parseCharacterDocumentV3(JSON.parse(currentRaw));
        if (current.documentId !== document.documentId) {
          throw new CharacterDocumentV3RepositoryError("identity-mismatch", "저장 위치와 캐릭터 문서가 서로 달라요.");
        }
        if (options.expectedStoredRevision !== undefined
          && current.revision !== options.expectedStoredRevision) {
          throw new CharacterDocumentV3RepositoryError(
            "revision-conflict",
            `저장된 revision은 ${current.revision}이지만 ${options.expectedStoredRevision}을 예상했어요.`,
          );
        }
        if (document.revision < current.revision && options.allowRevisionRegression !== true) {
          throw new CharacterDocumentV3RepositoryError(
            "revision-regression",
            resolveJosa`캐릭터 문서 revision을 ${current.revision}에서 ${document.revision}(으)로 되돌릴 수 없어요.`,
          );
        }
      } else if (typeof options.expectedStoredRevision === "number") {
        throw new CharacterDocumentV3RepositoryError(
          "revision-conflict",
          "저장된 캐릭터 문서가 없지만 기존 revision을 예상했어요.",
        );
      }
      if (store.compareAndSet) {
        if (!await store.compareAndSet(document.documentId, currentRaw, serialized)) throw conflict();
      } else {
        // 동기식 메모리 테스트 저장소. 실제 SQLite에서는 위 비교 쓰기가 필수다.
        await store.set(document.documentId, serialized);
      }
      check();
      return Object.freeze({
        status: "saved" as const,
        documentId: document.documentId,
        revision: document.revision,
        byteLength,
      });
    });
  }

  async remove(documentId: string): Promise<void> {
    await this.#enqueue(documentId, async (store, check) => {
      if (store.compareAndSet) {
        const previous = await store.get(documentId);
        check();
        if (previous !== null && !await store.compareAndSet(documentId, previous, null)) throw conflict();
      } else {
        await store.delete(documentId);
      }
      check();
    });
  }

  #enqueue<T>(id: string, operation: (store: CharacterStore, check: () => void) => Promise<T>): Promise<T> {
    const session = owner();
    const key = JSON.stringify([session.namespace, id]);
    const execute = async () => {
      session.check();
      const store = await this.#storeFactory(session.namespace);
      session.check();
      return operation(store, session.check);
    };
    const run = (this.#tails.get(key) ?? Promise.resolve()).then(execute, execute);
    this.#tails.set(key, run);
    const retire = () => {
      if (this.#tails.get(key) === run) this.#tails.delete(key);
    };
    void run.then(retire, retire);
    return run;
  }
}

let sharedRepository: CharacterDocumentV3Repository | null = null;

export function getCharacterDocumentV3Repository(): CharacterDocumentV3Repository {
  sharedRepository ??= new CharacterDocumentV3Repository();
  return sharedRepository;
}
