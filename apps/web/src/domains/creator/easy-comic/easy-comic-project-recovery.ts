import type { EasyComicProject } from "./easy-comic-catalog";
import { EasyComicLibraryError, easyComicRecord, easyComicText, validateEasyComicProject } from "./easy-comic-project-schema";

export interface EasyComicRecoveryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
export interface EasyComicRecoveryDraft {
  readonly ownerId: string | null;
  readonly project: EasyComicProject;
  readonly folder: string;
  readonly revision: number | null;
}
export interface EasyComicRecoveryRecord {
  readonly draft: EasyComicRecoveryDraft;
  readonly raw: string;
}
// 주 보관함과 같은 상한을 써서 JSON escape가 늘어나는 유효한 원고도 복구 대상에서 빼지 않는다.
const MAX_RECOVERY_LENGTH = 8_000_000;
const PREFIX = "toonstudio:easy-comic:recovery:v1:";
const keyFor = (ownerId: string | null) => PREFIX + (ownerId === null ? "guest" : "actor:" + encodeURIComponent(ownerId));

function parseRecovery(raw: string, ownerId: string | null): EasyComicRecoveryRecord {
  if (raw.length > MAX_RECOVERY_LENGTH) throw new EasyComicLibraryError("too-large");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new EasyComicLibraryError("invalid"); }
  const value = easyComicRecord(parsed);
  if (value.version !== 1 || value.ownerId !== ownerId
    || Object.keys(value).some(key => !["version", "ownerId", "project", "folder", "revision"].includes(key))
    || (value.revision !== null && (typeof value.revision !== "number" || !Number.isSafeInteger(value.revision) || value.revision < 1))) {
    throw new EasyComicLibraryError("invalid");
  }
  return { raw, draft: {
    ownerId, project: validateEasyComicProject(value.project), folder: easyComicText(value.folder, 80), revision: value.revision,
  } };
}

/** SQLite 저장 완료와 구분하는 복구 초안이다. SPA 이동 후에도 실패한 원고를 같은 탭에서 유지한다. */
export function createEasyComicRecoveryRepository(storage: () => EasyComicRecoveryStorage | null) {
  const pending = new Map<string, EasyComicRecoveryRecord>();
  const confirmed = new Map<string, EasyComicRecoveryRecord>();
  const protectedKeys = new Set<string>();
  let removeUnloadGuard: (() => void) | null = null;
  const syncGuard = () => {
    if (pending.size === 0) { removeUnloadGuard?.(); removeUnloadGuard = null; return; }
    if (removeUnloadGuard || typeof window === "undefined") return;
    const listener = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", listener);
    removeUnloadGuard = () => window.removeEventListener("beforeunload", listener);
  };
  return {
    read(ownerId: string | null): EasyComicRecoveryRecord | null {
      const key = keyFor(ownerId);
      const held = pending.get(key);
      if (held) return held;
      let raw: string | null;
      try { raw = storage()?.getItem(key) ?? null; } catch { return null; }
      if (raw === null) return null;
      let record: EasyComicRecoveryRecord;
      try { record = parseRecovery(raw, ownerId); }
      catch (error) { protectedKeys.add(key); throw error; }
      protectedKeys.delete(key);
      confirmed.set(key, record);
      pending.set(key, record);
      syncGuard();
      return record;
    },
    write(draft: EasyComicRecoveryDraft): EasyComicRecoveryRecord {
      const raw = JSON.stringify({ version: 1, ...draft });
      const record = parseRecovery(raw, draft.ownerId);
      const key = keyFor(draft.ownerId);
      pending.set(key, record);
      syncGuard();
      try {
        const target = storage();
        if (!target || protectedKeys.has(key)) return record;
        const existingRaw = target.getItem(key);
        // 읽지 못했거나 다른 실행기가 바꾼 sidecar를 새 편집으로 덮지 않는다.
        if (existingRaw !== null && existingRaw !== confirmed.get(key)?.raw && existingRaw !== raw) {
          protectedKeys.add(key);
          return record;
        }
        target.setItem(key, raw);
        // readback 실패를 내구 저장 성공으로 바꾸지 않는다. 탭 메모리 원고와 종료 경고는 유지한다.
        if (target.getItem(key) !== raw) return record;
        confirmed.set(key, record);
      } catch {
        // sessionStorage가 차단돼도 같은 SPA 세션의 복구 원고는 삭제하지 않는다.
      }
      return record;
    },
    clear(record: EasyComicRecoveryRecord): void {
      const key = keyFor(record.draft.ownerId);
      // 다른 화면의 더 최신 입력을 오래된 저장 완료 응답으로 지우지 않는다.
      if (pending.get(key) !== record) return;
      try {
        const target = storage();
        const existingRaw = target?.getItem(key);
        const previous = confirmed.get(key);
        // 최신 초안 쓰기가 quota로 실패했으면 같은 작품의 확인된 이전 세대도 함께 정리한다.
        const belongsToSavedDraft = existingRaw === record.raw || (previous !== undefined && previous.draft.project.id === record.draft.project.id
          && existingRaw === previous.raw);
        if (target && !protectedKeys.has(key) && belongsToSavedDraft) target.removeItem(key);
      } catch {
        // SQLite에 확인된 원고다. 남은 sidecar는 다음 진입에서 본문을 대조해 정리한다.
      }
      confirmed.delete(key);
      pending.delete(key);
      syncGuard();
    },
  };
}
export type EasyComicRecoveryRepository = ReturnType<typeof createEasyComicRecoveryRepository>;

const productRecovery = createEasyComicRecoveryRepository(() => {
  try { return globalThis.sessionStorage ?? null; } catch { return null; }
});
const injectedRepositories = new WeakMap<object, EasyComicRecoveryRepository>();

/** 주 저장소를 주입한 테스트·임베드는 같은 저장소 객체끼리만 복구 상태를 공유한다. */
export function easyComicRecoveryRepository(primaryStorage?: object): EasyComicRecoveryRepository {
  if (!primaryStorage) return productRecovery;
  let repository = injectedRepositories.get(primaryStorage);
  if (!repository) {
    repository = createEasyComicRecoveryRepository(() => null);
    injectedRepositories.set(primaryStorage, repository);
  }
  return repository;
}
