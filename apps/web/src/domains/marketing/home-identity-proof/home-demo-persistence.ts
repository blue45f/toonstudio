/**
 * 홈(/) "몇 획 그리고 새로고침해 보세요" 데모용 IndexedDB Fail-Closed 로컬 저장 유틸리티.
 * - 동기 Web Storage 대신 IndexedDB만 사용한다.
 * - 시크릿 모드·스토리지 차단 환경에서는 예외를 던지지 않고 supported: false를 반환한다.
 */

export const HOME_DEMO_DB_NAME = "toonstudio-home-demo-v1";
export const HOME_DEMO_STORE_NAME = "sketch";
export const HOME_DEMO_RECORD_KEY = "panel-pad-v1";
const HOME_DEMO_PROBE_KEY = "__persistence_probe__";

export interface SketchPoint {
  readonly x: number;
  readonly y: number;
}

export interface SketchStroke {
  readonly id: string;
  readonly points: readonly SketchPoint[];
}

export interface HomeDemoPersistenceProbeResult {
  readonly supported: boolean;
  readonly reason: "ok" | "no-indexeddb" | "restricted-quota" | "blocked";
}

function getIndexedDbFactory(): IDBFactory | null {
  try {
    if (typeof globalThis === "undefined") return null;
    const factory = (globalThis as { readonly indexedDB?: IDBFactory }).indexedDB;
    return factory && typeof factory.open === "function" ? factory : null;
  } catch {
    return null;
  }
}

function openHomeDemoDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("IndexedDB open timed out"));
    }, 1500);

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      callback();
    };

    try {
      const request = factory.open(HOME_DEMO_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(HOME_DEMO_STORE_NAME)) {
          db.createObjectStore(HOME_DEMO_STORE_NAME);
        }
      };
      request.onsuccess = () => finish(() => resolve(request.result));
      request.onerror = () => finish(() => reject(request.error ?? new Error("IndexedDB open failed")));
      request.onblocked = () => finish(() => reject(new Error("IndexedDB blocked")));
    } catch (error) {
      finish(() => reject(error));
    }
  });
}

function runStoreRequest<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  execute: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction(HOME_DEMO_STORE_NAME, mode);
      const store = transaction.objectStore(HOME_DEMO_STORE_NAME);
      const request = execute(store);
      let resultValue: T;
      request.onsuccess = () => {
        resultValue = request.result;
      };
      transaction.oncomplete = () => resolve(resultValue);
      transaction.onerror = () => reject(transaction.error ?? request.error ?? new Error("IndexedDB transaction error"));
      transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    } catch (error) {
      reject(error);
    }
  });
}

/** quota 상태와 IndexedDB 실제 쓰기/읽기/삭제 왕복으로 로컬 유지 가능 여부를 fail-closed 검사한다. */
export async function probeHomeDemoPersistence(): Promise<HomeDemoPersistenceProbeResult> {
  const factory = getIndexedDbFactory();
  if (!factory) return { supported: false, reason: "no-indexeddb" };

  try {
    const estimateFn = typeof navigator !== "undefined" ? navigator.storage?.estimate : undefined;
    if (typeof estimateFn === "function") {
      const estimate = await estimateFn.call(navigator.storage);
      if (typeof estimate.quota === "number" && estimate.quota <= 0) {
        return { supported: false, reason: "restricted-quota" };
      }
    }
  } catch {
    return { supported: false, reason: "restricted-quota" };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openHomeDemoDatabase(factory);
    await runStoreRequest(db, "readwrite", (store) => store.put("ok", HOME_DEMO_PROBE_KEY));
    const readBack = await runStoreRequest(db, "readonly", (store) => store.get(HOME_DEMO_PROBE_KEY));
    await runStoreRequest(db, "readwrite", (store) => store.delete(HOME_DEMO_PROBE_KEY));
    return readBack === "ok"
      ? { supported: true, reason: "ok" }
      : { supported: false, reason: "blocked" };
  } catch {
    return { supported: false, reason: "blocked" };
  } finally {
    db?.close();
  }
}

function isValidSketchStroke(value: unknown): value is SketchStroke {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { readonly id?: unknown; readonly points?: unknown };
  if (typeof candidate.id !== "string" || !Array.isArray(candidate.points)) return false;
  return candidate.points.every(
    (point) =>
      point !== null
      && typeof point === "object"
      && typeof (point as { readonly x?: unknown }).x === "number"
      && typeof (point as { readonly y?: unknown }).y === "number",
  );
}

export async function loadHomeDemoStrokes(): Promise<readonly SketchStroke[]> {
  const factory = getIndexedDbFactory();
  if (!factory) return [];
  let db: IDBDatabase | null = null;
  try {
    db = await openHomeDemoDatabase(factory);
    const stored = await runStoreRequest(db, "readonly", (store) => store.get(HOME_DEMO_RECORD_KEY));
    if (!Array.isArray(stored)) return [];
    return stored.filter(isValidSketchStroke);
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

export async function saveHomeDemoStrokes(strokes: readonly SketchStroke[]): Promise<boolean> {
  const factory = getIndexedDbFactory();
  if (!factory) return false;
  let db: IDBDatabase | null = null;
  try {
    db = await openHomeDemoDatabase(factory);
    await runStoreRequest(db, "readwrite", (store) => store.put(strokes, HOME_DEMO_RECORD_KEY));
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

export async function clearHomeDemoStrokes(): Promise<boolean> {
  const factory = getIndexedDbFactory();
  if (!factory) return false;
  let db: IDBDatabase | null = null;
  try {
    db = await openHomeDemoDatabase(factory);
    await runStoreRequest(db, "readwrite", (store) => store.delete(HOME_DEMO_RECORD_KEY));
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

/** 키보드 사용자도 포인터 드래그 없이 기기 저장을 시험할 수 있는 샘플 획. */
export function createSampleDemoStroke(sequenceIndex: number): SketchStroke {
  const offset = (sequenceIndex % 4) * 0.09;
  return {
    id: `sample-${sequenceIndex}-${Date.now()}`,
    points: [
      { x: 0.16, y: 0.24 + offset },
      { x: 0.38, y: 0.18 + offset },
      { x: 0.62, y: 0.34 + offset },
      { x: 0.84, y: 0.22 + offset },
    ],
  };
}
