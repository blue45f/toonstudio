import { deserializeWorkbench, workbenchStorageKey } from "./layered-stage-storage-and-psd";
import type { WorkbenchDocumentState } from "./layered-stage-canvas-engine";

const DATABASE_NAME = "toonstudio-layered-stage-db";
const DOCUMENT_STORE = "documents";

/** 사용자가 선택한 이전 원고 한 건만 읽는다. 제품 부팅·자동 저장은 이 함수를 호출하지 않는다. */
export async function readLegacyLayeredStageDocument(
  actorId: string | null, documentId: string,
  factory: IDBFactory | undefined = globalThis.indexedDB,
): Promise<WorkbenchDocumentState | null> {
  if (!documentId || !factory || typeof factory.databases !== "function") {
    throw new Error("이전 기기 원고 저장소를 확인할 수 없어요.");
  }
  const raw = await new Promise<unknown>((resolve, reject) => {
    let settled = false;
    let database: IDBDatabase | undefined;
    const finish = (value: unknown, error?: Error) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      database?.close();
      if (error) reject(error); else resolve(value);
    };
    const unavailable = () => new Error("이전 기기 원고를 읽지 못했어요. 원본은 그대로 보존돼요.");
    const timer = globalThis.setTimeout(() => finish(undefined, unavailable()), 5_000);
    void Promise.resolve().then(() => factory.databases()).then((databases) => {
      if (settled) return;
      if (!databases.some((entry) => entry.name === DATABASE_NAME)) { finish(undefined); return; }
      let request: IDBOpenDBRequest;
      try { request = factory.open(DATABASE_NAME); }
      catch { finish(undefined, unavailable()); return; }
      // 존재 확인 뒤 삭제된 DB도 새로 만들지 않는다. 원본에 upgrade/write/delete를 수행하지 않는다.
      request.onupgradeneeded = () => { request.transaction?.abort(); finish(undefined, unavailable()); };
      request.onblocked = () => finish(undefined, new Error("다른 탭이 이전 원고 저장소를 사용 중이에요. 원본을 보존한 채 다시 시도해 주세요."));
      request.onerror = () => finish(undefined, unavailable());
      request.onsuccess = () => {
        database = request.result;
        if (settled) { database.close(); return; }
        try {
          if (!database.objectStoreNames.contains(DOCUMENT_STORE)) throw unavailable();
          const transaction = database.transaction(DOCUMENT_STORE, "readonly");
          const read = transaction.objectStore(DOCUMENT_STORE).get(workbenchStorageKey(actorId, documentId));
          let value: unknown;
          read.onsuccess = () => { value = read.result; };
          read.onerror = () => finish(undefined, unavailable());
          transaction.oncomplete = () => finish(value);
          transaction.onabort = () => finish(undefined, unavailable());
          transaction.onerror = () => finish(undefined, unavailable());
        } catch { finish(undefined, unavailable()); }
      };
    }).catch(() => finish(undefined, unavailable()));
  });
  if (raw === undefined) return null;
  const document = deserializeWorkbench(raw);
  if (document.documentId !== documentId) throw new Error("이전 원고의 문서 식별자가 요청한 범위와 달라요.");
  return document;
}
