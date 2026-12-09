import { idbKvGet, idbKvSet, migrateLocalStorageValueToIdb } from "@/shared/lib/idb-kv";

import {
  CHARACTER_CANON_STORAGE_KEY, emptyCharacterCanonDocument,
  parseCharacterCanonDocument, type CharacterCanonDocument,
} from "./studio-character-canon";

export interface CanonLocalSnapshot {
  readonly ownerId: string | null;
  readonly document: CharacterCanonDocument;
  readonly baseRevision: number | null;
  readonly dirty: boolean;
  readonly deviceImportCompleted: boolean;
}

export interface CharacterCanonLocalStore {
  read(ownerId: string | null): Promise<CanonLocalSnapshot>;
  write(snapshot: CanonLocalSnapshot): Promise<boolean>;
}

const localQueues = new WeakMap<CharacterCanonLocalStore, Map<string | null, Promise<void>>>();

/** 계정 재로그인 뒤의 읽기도 이전 세션의 저장이 끝난 뒤 실행한다. */
export function queueCharacterCanonLocalOperation<T>(
  store: CharacterCanonLocalStore, ownerId: string | null, operation: () => Promise<T>,
): Promise<T> {
  let queues = localQueues.get(store);
  if (!queues) { queues = new Map(); localQueues.set(store, queues); }
  const result = (queues.get(ownerId) ?? Promise.resolve()).then(operation);
  const tail = result.then(() => undefined, () => undefined);
  queues.set(ownerId, tail);
  void tail.then(() => { if (queues.get(ownerId) === tail) queues.delete(ownerId); });
  return result;
}

export function characterCanonLocalKey(ownerId: string | null): string {
  // 기존 전역 키는 소유자를 알 수 없는 기기 자료로만 남긴다. 계정은 별도 키를 쓴다.
  return ownerId === null ? CHARACTER_CANON_STORAGE_KEY : `${CHARACTER_CANON_STORAGE_KEY}:account:${encodeURIComponent(ownerId)}`;
}

export function characterCanonPendingKey(ownerId: string | null): string {
  return `${characterCanonLocalKey(ownerId)}:pending`;
}

export function emptyCanonLocalSnapshot(ownerId: string | null): CanonLocalSnapshot {
  return { ownerId, document: emptyCharacterCanonDocument(), baseRevision: null, dirty: false, deviceImportCompleted: false };
}

function localStorageOrNull(): Storage | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

function decodeSnapshot(ownerId: string | null, raw: string): CanonLocalSnapshot {
  if (ownerId === null) return { ...emptyCanonLocalSnapshot(null), document: parseCharacterCanonDocument(raw) };
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || !("ownerId" in value) || value.ownerId !== ownerId || !("document" in value)) {
    throw new Error("캐논 로컬 자료의 계정 정보가 일치하지 않아요.");
  }
  return {
    ownerId,
    document: parseCharacterCanonDocument(JSON.stringify(value.document)),
    baseRevision: "baseRevision" in value && typeof value.baseRevision === "number"
      && Number.isSafeInteger(value.baseRevision) && value.baseRevision >= 0 ? value.baseRevision : null,
    dirty: !("dirty" in value) || value.dirty !== false,
    deviceImportCompleted: "deviceImportCompleted" in value && value.deviceImportCompleted === true,
  };
}

function removeVerifiedPending(storage: Storage | null, key: string, expected: string | null): void {
  try {
    // 다른 탭이 그 사이 남긴 새 초안은 지우지 않는다.
    if (expected !== null && storage?.getItem(key) === expected) storage.removeItem(key);
  } catch { /* 검증된 IDB 사본은 유지하며 정리는 다음 복원에서 다시 시도한다. */ }
}

export const browserCharacterCanonLocalStore: CharacterCanonLocalStore = {
  async read(ownerId) {
    const key = characterCanonLocalKey(ownerId);
    const storage = localStorageOrNull();
    const pendingKey = characterCanonPendingKey(ownerId);
    const pending = storage?.getItem(pendingKey) ?? null;
    if (pending !== null) {
      // 실패한 최신 저장은 레거시 이관 키와 분리한다. 구 IDB보다 항상 먼저 복구한다.
      const snapshot = decodeSnapshot(ownerId, pending);
      if (await idbKvSet(key, pending) && await idbKvGet(key) === pending) {
        removeVerifiedPending(storage, pendingKey, pending);
      }
      return snapshot;
    }
    await migrateLocalStorageValueToIdb(key);
    const raw = await idbKvGet(key) ?? storage?.getItem(key) ?? null;
    if (!raw) return emptyCanonLocalSnapshot(ownerId);
    return decodeSnapshot(ownerId, raw);
  },
  async write(snapshot) {
    const key = characterCanonLocalKey(snapshot.ownerId);
    const pendingKey = characterCanonPendingKey(snapshot.ownerId);
    const storage = localStorageOrNull();
    let previousPending: string | null = null;
    try { previousPending = storage?.getItem(pendingKey) ?? null; } catch { /* IDB 저장은 계속 시도한다. */ }
    const raw = JSON.stringify(snapshot.ownerId === null ? snapshot.document : snapshot);
    if (previousPending !== null) {
      // 정리 권한이 없어도 옛 실패 사본이 새 IDB 내용을 덮지 않도록 먼저 갱신한다.
      try {
        storage?.setItem(pendingKey, raw);
        if (storage?.getItem(pendingKey) !== raw) return false;
        previousPending = raw;
      } catch { return false; }
    }
    if (await idbKvSet(key, raw) && await idbKvGet(key) === raw) {
      removeVerifiedPending(storage, pendingKey, previousPending);
      return true;
    }
    try {
      if (!storage) return false;
      storage.setItem(pendingKey, raw);
      return storage.getItem(pendingKey) === raw;
    } catch { return false; }
  },
};
