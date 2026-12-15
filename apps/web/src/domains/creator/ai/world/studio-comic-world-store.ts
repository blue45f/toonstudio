import {
  emptyStudioComicWorldDocument, StudioComicWorldDocumentSchema,
  type StudioComicWorldDocument, type StudioComicWorldRule,
} from "@toonstudio/contracts/studio-comic-world";

import { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } from "../../workspace/local-database-runtime";

export interface StudioComicWorldLocalSnapshot {
  readonly version: 1;
  readonly ownerId: string | null;
  readonly localRevision: number;
  readonly baseRevision: number | null;
  readonly document: StudioComicWorldDocument;
  readonly dirty: boolean;
  readonly confirmedInstances: Readonly<Record<string, string>>;
  readonly baseRules: readonly StudioComicWorldRule[];
}

export interface StudioComicWorldLocalStore {
  read(ownerId: string | null): Promise<StudioComicWorldLocalSnapshot>;
  write(next: StudioComicWorldLocalSnapshot, expectedLocalRevision: number, canWrite: () => boolean): Promise<StudioComicWorldLocalSnapshot>;
}

export class StudioComicWorldLocalConflict extends Error {
  constructor(readonly latest: StudioComicWorldLocalSnapshot) {
    super("다른 창에서 세계관을 수정했어요. 현재 입력과 다른 창의 저장본을 비교해 주세요.");
    this.name = "StudioComicWorldLocalConflict";
  }
}

export function emptyStudioComicWorldLocalSnapshot(ownerId: string | null): StudioComicWorldLocalSnapshot {
  return { version: 1, ownerId, localRevision: 0, baseRevision: null, document: emptyStudioComicWorldDocument(),
    dirty: false, confirmedInstances: {}, baseRules: [] };
}

export function studioComicWorldStorageKey(ownerId: string | null): string {
  return `toonstudio:comic-world:v1:${ownerId === null ? "device" : "account:" + encodeURIComponent(ownerId)}`;
}

function decode(ownerId: string | null, raw: string | null): StudioComicWorldLocalSnapshot {
  if (raw === null) return emptyStudioComicWorldLocalSnapshot(ownerId);
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || !("ownerId" in value) || value.ownerId !== ownerId
    || !("version" in value) || value.version !== 1 || !("localRevision" in value)
    || typeof value.localRevision !== "number" || !Number.isSafeInteger(value.localRevision) || value.localRevision < 0
    || !("document" in value) || !("baseRevision" in value)
    || !(value.baseRevision === null || typeof value.baseRevision === "number" && Number.isSafeInteger(value.baseRevision) && value.baseRevision >= 0)
    || !("confirmedInstances" in value) || !value.confirmedInstances || typeof value.confirmedInstances !== "object" || Array.isArray(value.confirmedInstances)
    || !Object.entries(value.confirmedInstances).every(([key, instance]) => key.length > 0 && typeof instance === "string" && instance.length > 0)
    || !("baseRules" in value) || !("dirty" in value) || typeof value.dirty !== "boolean") {
    throw new Error("저장한 세계관 자료실을 확인할 수 없어요. 기존 자료를 덮지 않았어요.");
  }
  const document = StudioComicWorldDocumentSchema.parse(value.document);
  const base = StudioComicWorldDocumentSchema.parse({ version: 1, places: [], rules: value.baseRules });
  const confirmed: Array<readonly [string, string]> = [];
  for (const [key, instance] of Object.entries(value.confirmedInstances)) if (typeof instance === "string") confirmed.push([key, instance]);
  return { version: 1, ownerId, localRevision: value.localRevision, baseRevision: value.baseRevision,
    document, dirty: value.dirty, confirmedInstances: Object.fromEntries(confirmed), baseRules: base.rules };
}

const queues = new Map<string, Promise<void>>();
async function withWorldStore<T>(ownerId: string | null, operation: (key: string) => Promise<T>): Promise<T> {
  const key = studioComicWorldStorageKey(ownerId);
  const run = () => operation(key);
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(key, run);
  const next = (queues.get(key) ?? Promise.resolve()).then(run);
  const settled = next.then(() => {}, () => {});
  queues.set(key, settled);
  void settled.then(() => { if (queues.get(key) === settled) queues.delete(key); });
  return next;
}

async function store() {
  await resetFailedStudioLocalDatabaseOwnership();
  return (await acquireStudioLocalDatabase()).asAsyncKeyValueStore("studio-comic-world-library");
}

export const browserStudioComicWorldStore: StudioComicWorldLocalStore = {
  read: ownerId => withWorldStore(ownerId, async key => decode(ownerId, await (await store()).get(key))),
  write: (next, expectedLocalRevision, canWrite) => withWorldStore(next.ownerId, async key => {
    const db = await store();
    const previous = decode(next.ownerId, await db.get(key));
    if (!canWrite()) throw new Error("편집 계정이 바뀌었어요. 현재 자료실에서 다시 시도해 주세요.");
    if (previous.localRevision !== expectedLocalRevision) throw new StudioComicWorldLocalConflict(previous);
    const saved = decode(next.ownerId, JSON.stringify({ ...next, localRevision: expectedLocalRevision + 1 }));
    await db.set(key, JSON.stringify(saved));
    return saved;
  }),
};

const operationQueues = new WeakMap<StudioComicWorldLocalStore, Map<string | null, Promise<void>>>();
/** 새 인증 세대의 복원도 앞서 수락한 같은 계정의 기기 저장 뒤에 실행한다. */
export function queueStudioComicWorldLocalOperation<T>(store: StudioComicWorldLocalStore, ownerId: string | null, run: () => Promise<T>): Promise<T> {
  let pending = operationQueues.get(store);
  if (!pending) { pending = new Map(); operationQueues.set(store, pending); }
  const result = (pending.get(ownerId) ?? Promise.resolve()).then(run);
  const tail = result.then(() => {}, () => {});
  pending.set(ownerId, tail);
  void tail.then(() => { if (pending.get(ownerId) === tail) pending.delete(ownerId); });
  return result;
}

export const readStudioComicWorldLibrary = (ownerId: string | null) =>
  queueStudioComicWorldLocalOperation(browserStudioComicWorldStore, ownerId, () => browserStudioComicWorldStore.read(ownerId));
