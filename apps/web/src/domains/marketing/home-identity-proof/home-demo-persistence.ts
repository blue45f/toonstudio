/**
 * 홈(/) "몇 획 그리고 새로고침해 보세요" 데모용 IndexedDB 로컬 저장 유틸리티.
 * - 동기 Web Storage 대신 IndexedDB만 사용한다.
 * - 시크릿 창 등 일부 브라우저는 임시 IndexedDB를 제공해 창을 닫으면 지워질 수 있으므로,
 *   UI 카피에서 해당 한계를 함께 안내하고 스토리지 차단·오류 시 fail-closed로 false를 반환한다.
 */

export const HOME_DEMO_DB_NAME = "toonstudio-home-demo-v1";
export const HOME_DEMO_STORE_NAME = "sketch";
export const HOME_DEMO_RECORD_KEY = "panel-pad-v1";
const HOME_DEMO_PROBE_KEY = "__persistence_probe__";

export const MAX_DEMO_STROKES = 200;
export const MAX_POINTS_PER_STROKE = 2000;
const ESTIMATE_TIMEOUT_MS = 800;
const OPEN_TIMEOUT_MS = 1500;

export type SketchPigmentId = "ink" | "vermilion" | "cobalt" | "emerald";

const VALID_PIGMENTS = new Set<SketchPigmentId>(["ink", "vermilion", "cobalt", "emerald"]);

export interface SketchPoint {
  readonly x: number;
  readonly y: number;
}

export interface SketchStroke {
  readonly id: string;
  readonly points: readonly SketchPoint[];
  readonly pigment?: SketchPigmentId;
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
    }, OPEN_TIMEOUT_MS);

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
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
        };
        if (settled) {
          db.close();
          return;
        }
        finish(() => resolve(db));
      };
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

async function readStorageEstimateWithTimeout(): Promise<StorageEstimate | null> {
  const estimateFn = typeof navigator !== "undefined" ? navigator.storage?.estimate : undefined;
  if (typeof estimateFn !== "function") return null;

  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = globalThis.setTimeout(() => reject(new Error("storage.estimate timed out")), ESTIMATE_TIMEOUT_MS);
    });
    return await Promise.race([estimateFn.call(navigator.storage), timeoutPromise]);
  } finally {
    if (timer !== undefined) globalThis.clearTimeout(timer);
  }
}

export async function probeHomeDemoPersistence(): Promise<HomeDemoPersistenceProbeResult> {
  const factory = getIndexedDbFactory();
  if (!factory) return { supported: false, reason: "no-indexeddb" };

  try {
    const estimate = await readStorageEstimateWithTimeout();
    if (estimate && typeof estimate.quota === "number" && estimate.quota <= 0) {
      return { supported: false, reason: "restricted-quota" };
    }
  } catch {
    return { supported: false, reason: "restricted-quota" };
  }

  const probeKey = `${HOME_DEMO_PROBE_KEY}:${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let db: IDBDatabase | null = null;
  try {
    db = await openHomeDemoDatabase(factory);
    await runStoreRequest(db, "readwrite", (store) => store.put("ok", probeKey));
    const readBack = await runStoreRequest(db, "readonly", (store) => store.get(probeKey));
    await runStoreRequest(db, "readwrite", (store) => store.delete(probeKey));
    return readBack === "ok"
      ? { supported: true, reason: "ok" }
      : { supported: false, reason: "blocked" };
  } catch {
    return { supported: false, reason: "blocked" };
  } finally {
    db?.close();
  }
}

export function isValidSketchStroke(value: unknown): value is SketchStroke {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { readonly id?: unknown; readonly points?: unknown; readonly pigment?: unknown };
  if (typeof candidate.id !== "string" || candidate.id.length === 0 || candidate.id.length > 128) return false;
  if (candidate.pigment !== undefined && !VALID_PIGMENTS.has(candidate.pigment as SketchPigmentId)) return false;
  if (!Array.isArray(candidate.points) || candidate.points.length === 0 || candidate.points.length > MAX_POINTS_PER_STROKE) {
    return false;
  }
  return candidate.points.every((point) => {
    if (point === null || typeof point !== "object") return false;
    const { x, y } = point as { readonly x?: unknown; readonly y?: unknown };
    return (
      typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1
      && typeof y === "number" && Number.isFinite(y) && y >= 0 && y <= 1
    );
  });
}

function normalizeDemoStrokes(raw: unknown): readonly SketchStroke[] {
  if (!Array.isArray(raw)) return [];
  const valid: SketchStroke[] = [];
  for (const item of raw) {
    if (isValidSketchStroke(item)) valid.push(item);
  }
  return valid.slice(-MAX_DEMO_STROKES);
}

export function mergeStrokesById(
  existing: readonly SketchStroke[],
  incoming: readonly SketchStroke[],
): readonly SketchStroke[] {
  const merged = new Map<string, SketchStroke>();
  for (const stroke of existing) merged.set(stroke.id, stroke);
  for (const stroke of incoming) merged.set(stroke.id, stroke);
  return [...merged.values()].slice(-MAX_DEMO_STROKES);
}

// 같은 탭에서 연습장을 닫았다 바로 열어도 앞선 지우기·저장이 끝난 다음 읽는다.
// 작업을 시작한 저장소를 기억해 다른 화면의 저장소에는 쓰지 않는다.
const pendingWrites = new WeakMap<IDBFactory, Promise<boolean>>();

export function enqueueHomeDemoWrite(write: (factory: IDBFactory) => Promise<boolean>): Promise<boolean> {
  const factory = getIndexedDbFactory();
  if (!factory) return Promise.resolve(false);
  const previous = pendingWrites.get(factory);
  const run = async () => {
    try {
      return await write(factory);
    } catch {
      return false;
    }
  };
  const next = previous ? previous.then(run) : run();
  pendingWrites.set(factory, next);
  void next.then(() => {
    if (pendingWrites.get(factory) === next) pendingWrites.delete(factory);
  });
  return next;
}

export async function loadHomeDemoStrokes(): Promise<readonly SketchStroke[]> {
  const factory = getIndexedDbFactory();
  if (!factory) return [];
  await pendingWrites.get(factory);
  let db: IDBDatabase | null = null;
  try {
    db = await openHomeDemoDatabase(factory);
    const stored = await runStoreRequest(db, "readonly", (store) => store.get(HOME_DEMO_RECORD_KEY));
    return normalizeDemoStrokes(stored);
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

export async function saveHomeDemoStrokes(
  strokes: readonly SketchStroke[],
  factory = getIndexedDbFactory(),
): Promise<boolean> {
  if (!factory) return false;
  const sanitizedIncoming = normalizeDemoStrokes(strokes);
  let db: IDBDatabase | null = null;
  try {
    db = await openHomeDemoDatabase(factory);
    await new Promise<void>((resolve, reject) => {
      try {
        const transaction = db?.transaction(HOME_DEMO_STORE_NAME, "readwrite");
        if (!transaction) {
          reject(new Error("IndexedDB transaction unavailable"));
          return;
        }
        const store = transaction.objectStore(HOME_DEMO_STORE_NAME);
        const readRequest = store.get(HOME_DEMO_RECORD_KEY);
        readRequest.onsuccess = () => {
          const existing = normalizeDemoStrokes(readRequest.result);
          const merged = mergeStrokesById(existing, sanitizedIncoming);
          store.put(merged, HOME_DEMO_RECORD_KEY);
        };
        readRequest.onerror = () => reject(readRequest.error ?? new Error("IndexedDB read failed"));
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction error"));
        transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
      } catch (error) {
        reject(error);
      }
    });
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

export async function clearHomeDemoStrokes(factory = getIndexedDbFactory()): Promise<boolean> {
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

export function createSampleDemoStroke(
  sequenceIndex: number,
  pigment: SketchPigmentId = "vermilion",
): SketchStroke {
  const offset = (sequenceIndex % 4) * 0.09;
  const nonce = Math.random().toString(36).slice(2, 7);
  return {
    id: `sample-${sequenceIndex}-${Date.now()}-${nonce}`,
    pigment,
    points: [
      { x: 0.16, y: 0.24 + offset },
      { x: 0.38, y: 0.18 + offset },
      { x: 0.62, y: 0.34 + offset },
      { x: 0.84, y: 0.22 + offset },
    ],
  };
}
