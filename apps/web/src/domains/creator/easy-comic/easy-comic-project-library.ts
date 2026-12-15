import {
  acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership, retryFailedStudioLocalDatabaseOpen,
} from "../workspace/local-database-runtime";
import type { EasyComicProject } from "./easy-comic-catalog";
import { EasyComicLibraryError, easyComicRecord, easyComicText, validateEasyComicProject } from "./easy-comic-project-schema";

export interface EasyComicLibraryEntry {
  readonly project: EasyComicProject;
  readonly folder: string;
  readonly revision: number;
  readonly updatedAt: string;
  readonly appliedHandoffIds?: readonly string[];
}
export interface EasyComicLibrary {
  readonly version: 1;
  readonly activeProjectId: string | null;
  readonly entries: readonly EasyComicLibraryEntry[];
}
export interface EasyComicLibraryStorage {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
}
export const EASY_COMIC_LIBRARY_LIMIT = 100;
const DOCUMENT_LIMIT = 8_000_000;
const queues = new Map<string, Promise<void>>();

export function easyComicLibraryKey(actorId: string | null): string {
  return actorId === null ? "toonstudio:easy-comic:projects:v1:guest"
    : "toonstudio:easy-comic:projects:v1:actor:" + encodeURIComponent(actorId);
}
function assertCurrent(canAccess: () => boolean): void {
  if (!canAccess()) throw new EasyComicLibraryError("auth-changed");
}

/** Web Locks가 있으면 탭 간 저장도 직렬화한다. 미지원 환경의 큐는 같은 실행기 안에서만 유효하다. */
async function transaction<T>(key: string, canAccess: () => boolean, action: () => Promise<T>): Promise<T> {
  const run = async () => { assertCurrent(canAccess); return action(); };
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(key, run);
  const next = (queues.get(key) ?? Promise.resolve()).then(run);
  const settled = next.then(() => {}, () => {});
  queues.set(key, settled);
  void settled.then(() => { if (queues.get(key) === settled) queues.delete(key); });
  return next;
}

async function resolveStorage(storage?: EasyComicLibraryStorage): Promise<EasyComicLibraryStorage> {
  if (storage) return storage;
  try {
    await resetFailedStudioLocalDatabaseOwnership();
    const database = (await acquireStudioLocalDatabase()).asAsyncKeyValueStore("studio-easy-comic-projects");
    return {
      getItem: async key => (await database.get(key)) ?? null,
      async setItem(key, value) {
        await database.set(key, value);
        if (await database.get(key) !== value) throw new EasyComicLibraryError("unavailable");
      },
    };
  } catch { throw new EasyComicLibraryError("unavailable"); }
}

/** 사용자가 다시 불러오기·저장을 눌렀을 때만 실패한 개방 세대를 해제한다. */
export async function retryEasyComicLibraryStorage(
  canAccess: () => boolean, storage?: EasyComicLibraryStorage,
): Promise<void> {
  assertCurrent(canAccess);
  if (!storage) {
    try { await retryFailedStudioLocalDatabaseOpen(); }
    catch { throw new EasyComicLibraryError("unavailable"); }
  }
  assertCurrent(canAccess);
}

export function parseEasyComicLibrary(raw: string | null): EasyComicLibrary {
  if (raw === null) return { version: 1, activeProjectId: null, entries: [] };
  if (raw.length > DOCUMENT_LIMIT) throw new EasyComicLibraryError("too-large");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new EasyComicLibraryError("invalid"); }
  const document = easyComicRecord(value);
  if (Object.keys(document).some(key => !["version", "activeProjectId", "entries"].includes(key))
    || document.version !== 1 || !Array.isArray(document.entries)
    || document.entries.length > EASY_COMIC_LIBRARY_LIMIT
    || (document.activeProjectId !== null && typeof document.activeProjectId !== "string")) {
    throw new EasyComicLibraryError("invalid");
  }
  const entries = document.entries.map((value): EasyComicLibraryEntry => {
    const entry = easyComicRecord(value);
    if (Object.keys(entry).some(key => !["project", "folder", "revision", "updatedAt", "appliedHandoffIds"].includes(key))
      || typeof entry.revision !== "number" || !Number.isSafeInteger(entry.revision) || entry.revision < 1
      || typeof entry.updatedAt !== "string" || entry.updatedAt.length > 40 || !Number.isFinite(Date.parse(entry.updatedAt))) {
      throw new EasyComicLibraryError("invalid");
    }
    const receipts = entry.appliedHandoffIds;
    if (receipts !== undefined && (!Array.isArray(receipts) || receipts.length > 2_000
      || receipts.some(item => typeof item !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/u.test(item))
      || new Set(receipts).size !== receipts.length)) throw new EasyComicLibraryError("invalid");
    return {
      ...(receipts === undefined ? {} : { appliedHandoffIds: receipts.map(item => easyComicText(item, 128, false)) }),
      project: validateEasyComicProject(entry.project), folder: easyComicText(entry.folder, 80),
      revision: entry.revision, updatedAt: entry.updatedAt,
    };
  });
  if (new Set(entries.map(entry => entry.project.id)).size !== entries.length
    || (document.activeProjectId !== null && !entries.some(entry => entry.project.id === document.activeProjectId))) {
    throw new EasyComicLibraryError("invalid");
  }
  return { version: 1, activeProjectId: document.activeProjectId, entries };
}

async function read(storage: EasyComicLibraryStorage, key: string): Promise<EasyComicLibrary> {
  let raw: string | null;
  try { raw = await storage.getItem(key); } catch { throw new EasyComicLibraryError("unavailable"); }
  // 읽을 수 없는 기록을 빈 목록으로 바꾸지 않는다. 저장도 같은 검증을 거쳐 원본 덮어쓰기를 막는다.
  return parseEasyComicLibrary(raw);
}

export function readEasyComicLibrary(
  actorId: string | null, canAccess: () => boolean, storage?: EasyComicLibraryStorage,
): Promise<EasyComicLibrary> {
  const key = easyComicLibraryKey(actorId);
  return transaction(key, canAccess, async () => {
    const target = await resolveStorage(storage);
    assertCurrent(canAccess);
    const library = await read(target, key);
    assertCurrent(canAccess);
    return library;
  });
}

async function write(
  target: EasyComicLibraryStorage, key: string, library: EasyComicLibrary, canAccess: () => boolean,
): Promise<void> {
  const raw = JSON.stringify(library);
  if (raw.length > DOCUMENT_LIMIT) throw new EasyComicLibraryError("too-large");
  assertCurrent(canAccess);
  try {
    await target.setItem(key, raw);
    if (await target.getItem(key) !== raw) throw new EasyComicLibraryError("unavailable");
  } catch { throw new EasyComicLibraryError("unavailable"); }
  assertCurrent(canAccess);
}

/** 같은 잠금 안에서 최신 작품을 읽고 마지막으로 연 작품 ID만 바꾼다. 대기 중인 그림의 원본 판본은 유지한다. */
export function activateEasyComicProject(
  actorId: string | null, id: string, canAccess: () => boolean, storage?: EasyComicLibraryStorage,
): Promise<{ readonly library: EasyComicLibrary; readonly entry: EasyComicLibraryEntry }> {
  const key = easyComicLibraryKey(actorId);
  return transaction(key, canAccess, async () => {
    const target = await resolveStorage(storage);
    assertCurrent(canAccess);
    const previous = await read(target, key);
    assertCurrent(canAccess);
    const entry = previous.entries.find(item => item.project.id === id);
    if (!entry) throw new EasyComicLibraryError("invalid");
    if (previous.activeProjectId === id) return { library: previous, entry };
    const library = { ...previous, activeProjectId: id };
    await write(target, key, library, canAccess);
    return { library, entry };
  });
}

/** 한 작품만 병합하며 읽기 시점의 revision 충돌을 거절한다. 탭 간 원자성은 Web Locks가 있을 때 보장한다. */
export function saveEasyComicProject(
  actorId: string | null, project: EasyComicProject, folder: string, expectedRevision: number | null,
  canAccess: () => boolean, storage?: EasyComicLibraryStorage, appliedHandoffId?: string,
): Promise<{ readonly library: EasyComicLibrary; readonly entry: EasyComicLibraryEntry }> {
  const key = easyComicLibraryKey(actorId);
  return transaction(key, canAccess, async () => {
    const validated = validateEasyComicProject(project);
    const normalizedFolder = easyComicText(folder, 80);
    const target = await resolveStorage(storage);
    assertCurrent(canAccess);
    const previous = await read(target, key);
    assertCurrent(canAccess);
    const existing = previous.entries.find(entry => entry.project.id === validated.id);
    if ((existing?.revision ?? null) !== expectedRevision) throw new EasyComicLibraryError("conflict");
    if (!existing && previous.entries.length >= EASY_COMIC_LIBRARY_LIMIT) throw new EasyComicLibraryError("full");
    const revision = (existing?.revision ?? 0) + 1;
    if (!Number.isSafeInteger(revision)) throw new EasyComicLibraryError("invalid");
    // 반환 그림과 적용 영수증은 같은 SQLite 값에 한 번만 기록한다. 실행 취소 뒤에도 영수증은 남는다.
    const receipts = existing?.appliedHandoffIds ?? [];
    if (appliedHandoffId !== undefined && (!existing || receipts.includes(appliedHandoffId)
      || receipts.length >= 2_000 || !validated.panels.some(panel => panel.artwork?.handoffId === appliedHandoffId))) {
      throw new EasyComicLibraryError("invalid");
    }
    const nextReceipts = appliedHandoffId === undefined ? receipts : [...receipts, appliedHandoffId];
    const entry: EasyComicLibraryEntry = {
      ...(nextReceipts.length ? { appliedHandoffIds: nextReceipts } : {}),
      project: validated, folder: normalizedFolder, revision, updatedAt: new Date().toISOString(),
    };
    const library: EasyComicLibrary = {
      version: 1, activeProjectId: validated.id,
      entries: [entry, ...previous.entries.filter(item => item.project.id !== validated.id)],
    };
    await write(target, key, library, canAccess);
    return { library, entry };
  });
}
