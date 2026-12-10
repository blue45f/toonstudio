import { assertCreativeJobCurrent as active, creativeJobScopeKey, jobText as t, type CreativeJobGuard } from "./creative-job-storage-model";

const DATABASE = "toonstudio-creative-media-jobs";
const TABLE = "jobs";

/**
 * 사용자가 가져오기를 누른 경우에만 이전 범위를 읽는다. 이전 DB는 생성·갱신·삭제하지 않는다.
 * 구버전 탭은 Web Lock을 쓰지 않아 새 원장의 CAS로 차단할 수 없다. 확인 전 다른 탭을 새로고침하거나 닫는다.
 */
export async function readLegacyCreativeJobs(scope: string, guard: CreativeJobGuard = () => true,
  factory: IDBFactory | undefined = globalThis.indexedDB): Promise<unknown[] | null> {
  creativeJobScopeKey(scope); active(guard);
  if (!factory || typeof factory.databases !== "function") throw new Error(t("이전 기기 작업 저장소를 확인할 수 없어요.", "The previous device job archive cannot be checked."));
  return new Promise((resolve, reject) => {
    let settled = false; let database: IDBDatabase | undefined; let transaction: IDBTransaction | undefined;
    const failure = () => new Error(t("이전 작업을 읽지 못했어요. 기존 기록은 보존했습니다.", "The previous jobs could not be read. Existing records were retained."));
    const finish = (value: unknown[] | null, error?: unknown) => {
      if (settled) return; settled = true; globalThis.clearTimeout(timer); guard.signal?.removeEventListener("abort", abort);
      database?.close(); if (error) reject(error); else resolve(value);
    };
    const abort = () => {
      try { transaction?.abort(); } catch { /* 이미 끝난 읽기 전용 트랜잭션은 종료 결과만 버린다. */ }
      finish(null, new DOMException("작업 범위가 변경되었습니다.", "AbortError"));
    };
    const timer = globalThis.setTimeout(() => finish(null, failure()), 5_000);
    guard.signal?.addEventListener("abort", abort, { once: true });
    void Promise.resolve().then(() => { active(guard); return factory.databases(); }).then((databases) => {
      if (settled) return; active(guard);
      if (!databases.some((entry) => entry.name === DATABASE)) { finish(null); return; }
      const request = factory.open(DATABASE);
      request.onupgradeneeded = () => { request.transaction?.abort(); finish(null, failure()); };
      request.onblocked = () => finish(null, new Error(t("다른 탭이 이전 저장소를 사용 중이에요. 기존 기록을 보존한 채 다시 시도해 주세요.", "Another tab is using the previous archive. Retry while keeping the existing records.")));
      request.onerror = () => finish(null, failure());
      request.onsuccess = () => {
        database = request.result;
        if (settled) { database.close(); return; }
        try {
          active(guard);
          if (!database.objectStoreNames.contains(TABLE)) throw failure();
          transaction = database.transaction(TABLE, "readonly");
          const table = transaction.objectStore(TABLE);
          if (!table.indexNames.contains("scope")) throw failure();
          const index = table.index("scope");
          if (index.keyPath !== "scope" || index.multiEntry) throw failure();
          const request = index.getAll(scope, 65); let records: unknown[] | undefined;
          request.onsuccess = () => { records = request.result; };
          request.onerror = () => finish(null, failure());
          transaction.oncomplete = () => {
            try { active(guard); if (!records || records.length > 64) throw failure(); finish(records); }
            catch (cause) { finish(null, cause); }
          };
          transaction.onabort = () => finish(null, failure()); transaction.onerror = () => finish(null, failure());
        } catch (cause) { finish(null, cause); }
      };
    }).catch((cause) => finish(null, cause));
  });
}
