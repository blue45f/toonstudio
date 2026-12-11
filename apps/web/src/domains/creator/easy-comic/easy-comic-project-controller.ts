import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import type { EasyComicProject } from "./easy-comic-catalog";
import { createStarterEasyComicProject } from "./easy-comic-director";
import {
  readEasyComicLibrary, retryEasyComicLibraryStorage, saveEasyComicProject,
  type EasyComicLibraryEntry, type EasyComicLibraryStorage,
} from "./easy-comic-project-library";
import {
  EASY_COMIC_PORTABLE_FILE_LIMIT, EasyComicLibraryError, parseEasyComicProjectJson, validateEasyComicProject,
  type EasyComicLibraryErrorCode,
} from "./easy-comic-project-schema";
import {
  easyComicRecoveryRepository, type EasyComicRecoveryRecord, type EasyComicRecoveryRepository,
} from "./easy-comic-project-recovery";

export interface EasyComicLibrarySnapshot {
  readonly phase: "loading" | "ready" | "failed";
  readonly project: EasyComicProject;
  readonly folder: string;
  readonly entries: readonly EasyComicLibraryEntry[];
  readonly revision: number | null;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly switching: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly error: EasyComicLibraryErrorCode | null;
}
interface HistoryEntry { readonly project: EasyComicProject; readonly folder: string }
export interface EasyComicLibraryControllerOptions {
  readonly actorId: string | null;
  readonly initialProjectId?: string;
  readonly isCurrent: () => boolean;
  readonly storage?: EasyComicLibraryStorage;
  readonly recovery?: EasyComicRecoveryRepository;
  readonly createId?: () => string;
}
const errorCode = (error: unknown): EasyComicLibraryErrorCode =>
  error instanceof EasyComicLibraryError ? error.code : "unavailable";

export function createEasyComicLibraryController(options: EasyComicLibraryControllerOptions) {
  const createId = options.createId ?? createSecureRandomUuid;
  let state: EasyComicLibrarySnapshot = {
    phase: "loading", project: { ...createStarterEasyComicProject(), id: createId() }, folder: "",
    entries: [], revision: null, dirty: false, saving: false, switching: false,
    canUndo: false, canRedo: false, error: null,
  };
  let active = false;
  let lifecycle = 0;
  let serial = 0;
  let past: HistoryEntry[] = [];
  let future: HistoryEntry[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pendingSave: Promise<boolean> | null = null;
  const recovery = options.recovery ?? easyComicRecoveryRepository(options.storage);
  let recoveryRecord: EasyComicRecoveryRecord | null = null;
  const listeners = new Set<() => void>();
  const available = () => active && options.isCurrent();
  const emit = (patch: Partial<EasyComicLibrarySnapshot>) => {
    state = { ...state, ...patch, canUndo: past.length > 0, canRedo: future.length > 0 };
    listeners.forEach(listener => listener());
  };
  const clearTimer = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
  const preserveRecovery = () => {
    if (!available() || !state.dirty) return;
    recoveryRecord = recovery.write({ ownerId: options.actorId, project: state.project, folder: state.folder, revision: state.revision });
  };
  const clearRecovery = () => {
    if (recoveryRecord) recovery.clear(recoveryRecord);
    recoveryRecord = null;
  };
  const schedule = () => {
    clearTimer();
    if (available() && state.error !== "conflict") {
      timer = setTimeout(() => { timer = undefined; void save(); }, 400);
    }
  };

  async function load(explicitRetry = false): Promise<void> {
    if (!available() || state.phase === "ready") return;
    const run = ++lifecycle;
    emit({ phase: "loading", error: null });
    try {
      let recoveryError: EasyComicLibraryErrorCode | null = null;
      try { recoveryRecord = recovery.read(options.actorId); }
      catch (error) {
        // 손상된 sidecar는 저장소가 보호한다. 정상 주 보관함 조회까지 막지는 않는다.
        recoveryRecord = null;
        recoveryError = errorCode(error);
      }
      if (explicitRetry) await retryEasyComicLibraryStorage(
        () => available() && lifecycle === run, options.storage,
      );
      const library = await readEasyComicLibrary(options.actorId,
        () => available() && lifecycle === run, options.storage);
      if (!available() || lifecycle !== run) return;
      const selected = options.initialProjectId
        ? library.entries.find(entry => entry.project.id === options.initialProjectId)
        : library.entries.find(entry => entry.project.id === library.activeProjectId) ?? library.entries[0];
      const recovered = recoveryRecord?.draft;
      if (recovered) {
        const saved = library.entries.find(entry => entry.project.id === recovered.project.id);
        const alreadySaved = saved?.folder === recovered.folder && JSON.stringify(saved.project) === JSON.stringify(recovered.project);
        if (!alreadySaved) {
          const conflict = (saved?.revision ?? null) !== recovered.revision;
          emit({ phase: "ready", entries: library.entries, project: recovered.project, folder: recovered.folder,
            revision: recovered.revision, dirty: true, error: conflict ? "conflict" : null });
          if (!conflict) schedule();
          return;
        }
        clearRecovery();
      }
      if (options.initialProjectId && !selected) throw new EasyComicLibraryError("invalid");
      emit({
        phase: "ready", entries: library.entries, project: selected?.project ?? state.project,
        folder: selected?.folder ?? "", revision: selected?.revision ?? null,
        dirty: false, error: recoveryError,
      });
    } catch (error) {
      if (available() && lifecycle === run) {
        const recovered = recoveryRecord?.draft;
        emit(recovered ? { phase: "ready", project: recovered.project, folder: recovered.folder,
          revision: recovered.revision, dirty: true, error: errorCode(error) }
          : { phase: "failed", error: errorCode(error) });
      }
    }
  }

  async function saveOnce(): Promise<boolean> {
    if (!options.isCurrent() || state.phase !== "ready") return false;
    if (!state.dirty && state.revision !== null) return true;
    clearTimer();
    const captured = { project: state.project, folder: state.folder, revision: state.revision, serial };
    const stillEditing = () => options.isCurrent() && state.project.id === captured.project.id;
    emit({ saving: true, error: null });
    const operation = async () => {
      try {
        const result = await saveEasyComicProject(options.actorId, captured.project, captured.folder,
          captured.revision, options.isCurrent, options.storage);
        if (!stillEditing()) return false;
        emit({
          entries: result.library.entries, revision: result.entry.revision,
          dirty: serial !== captured.serial, error: null,
        });
        if (state.dirty) preserveRecovery();
        else clearRecovery();
        return true;
      } catch (error) {
        if (stillEditing()) emit({ error: errorCode(error) });
        return false;
      } finally {
        if (stillEditing()) emit({ saving: false });
      }
    };
    return operation();
  }

  /** 저장 중 추가 입력도 다음 revision으로 기록한다. 종료 시 같은 계정의 미저장 편집을 끝까지 보존한다. */
  function save(explicitRetry = false): Promise<boolean> {
    if (pendingSave) return pendingSave;
    const flush = async () => {
      if (explicitRetry) {
        if (!available() || state.phase !== "ready") return false;
        clearTimer();
        try { await retryEasyComicLibraryStorage(options.isCurrent, options.storage); }
        catch (error) {
          if (options.isCurrent()) emit({ error: errorCode(error) });
          return false;
        }
      }
      let ok = await saveOnce();
      while (ok && state.dirty && options.isCurrent()) ok = await saveOnce();
      return ok;
    };
    pendingSave = Promise.resolve().then(flush).finally(() => { pendingSave = null; });
    return pendingSave;
  }

  function editProject(update: EasyComicProject | ((previous: EasyComicProject) => EasyComicProject)): void {
    if (!available() || state.phase !== "ready" || state.switching) return;
    try {
      const proposed = typeof update === "function" ? update(state.project) : update;
      const project = validateEasyComicProject({ ...proposed, id: state.project.id });
      if (JSON.stringify(project) === JSON.stringify(state.project)) return;
      past = [...past, { project: state.project, folder: state.folder }].slice(-40);
      future = [];
      serial += 1;
      emit({ project, dirty: true, error: state.error === "conflict" ? "conflict" : null });
      preserveRecovery();
      schedule();
    } catch (error) { emit({ error: errorCode(error) }); }
  }

  function setFolder(folder: string): void {
    if (!available() || state.phase !== "ready" || state.switching || folder === state.folder) return;
    if (folder.length > 80) { emit({ error: "invalid" }); return; }
    past = [...past, { project: state.project, folder: state.folder }].slice(-40);
    future = [];
    serial += 1;
    emit({ folder, dirty: true, error: state.error === "conflict" ? "conflict" : null });
    preserveRecovery();
    schedule();
  }

  function undo(): void {
    if (!available() || state.switching) return;
    const previous = past.at(-1);
    if (!previous) return;
    past = past.slice(0, -1);
    future = [{ project: state.project, folder: state.folder }, ...future];
    serial += 1;
    emit({ ...previous, dirty: true });
    preserveRecovery();
    schedule();
  }
  function redo(): void {
    if (!available() || state.switching) return;
    const next = future[0];
    if (!next) return;
    future = future.slice(1);
    past = [...past, { project: state.project, folder: state.folder }].slice(-40);
    serial += 1;
    emit({ ...next, dirty: true });
    preserveRecovery();
    schedule();
  }
  function install(entry: EasyComicLibraryEntry, entries: readonly EasyComicLibraryEntry[]): void {
    clearTimer();
    clearRecovery();
    past = [];
    future = [];
    serial += 1;
    emit({ project: entry.project, folder: entry.folder, revision: entry.revision, entries, dirty: false, saving: false, error: null });
  }
  async function openProject(id: string): Promise<boolean> {
    if (!available() || state.phase !== "ready" || state.switching) return false;
    if (id === state.project.id) return true;
    clearTimer();
    emit({ switching: true });
    try {
      if (!await save() || !available()) return false;
      const library = await readEasyComicLibrary(options.actorId, available, options.storage);
      const entry = library.entries.find(item => item.project.id === id);
      if (!entry || !available()) return false;
      install(entry, library.entries);
      // 마지막으로 연 작품도 복원 대상에 포함한다. 동일 작품이 바뀌면 revision 검사가 먼저 막는다.
      emit({ dirty: true });
      return await save();
    } catch (error) {
      if (available()) emit({ error: errorCode(error) });
      return false;
    } finally { if (available()) emit({ switching: false }); }
  }
  async function addProject(project: EasyComicProject, folder: string, preserveCurrent: boolean): Promise<boolean> {
    if (!available() || state.phase !== "ready" || state.switching) return false;
    clearTimer();
    emit({ switching: true });
    try {
      // 충돌 복구 사본은 충돌한 원본을 다시 저장하지 않는다.
      if (preserveCurrent && (!await save() || !available())) return false;
      if (!preserveCurrent && pendingSave) await pendingSave;
      if (!available()) return false;
      const copy = validateEasyComicProject({ ...project, id: createId() });
      const result = await saveEasyComicProject(options.actorId, copy, folder, null, available, options.storage);
      if (!available()) return false;
      install(result.entry, result.library.entries);
      return true;
    } catch (error) {
      if (available()) emit({ error: errorCode(error) });
      return false;
    } finally { if (available()) emit({ switching: false }); }
  }

  async function applyArtwork(handoffId: string, expected: EasyComicProject) {
    if (!available() || state.phase !== "ready" || state.switching || state.project !== expected) {
      throw new EasyComicLibraryError("auth-changed");
    }
    const run = lifecycle;
    const current = () => available() && lifecycle === run && state.project === expected;
    clearTimer();
    emit({ switching: true });
    try {
      if (!await save() || !current() || state.revision === null) throw new EasyComicLibraryError(state.error ?? "conflict");
      const { applyEasyComicArtworkResult } = await import("./easy-comic-project-storage");
      if (!current()) throw new EasyComicLibraryError("auth-changed");
      const result = await applyEasyComicArtworkResult(options.actorId, expected.id, handoffId, String(state.revision),
        { canAccess: current, storage: options.storage });
      if (!current()) throw new EasyComicLibraryError("auth-changed");
      if (result.entry.revision !== state.revision) {
        past = [...past, { project: expected, folder: state.folder }].slice(-40);
        future = [];
        serial += 1;
        emit({ project: result.entry.project, folder: result.entry.folder, entries: result.library.entries,
          revision: result.entry.revision, dirty: false, error: null });
      }
      return result.acknowledged;
    } finally {
      if (available() && lifecycle === run) emit({ switching: false });
    }
  }

  return {
    actorId: options.actorId, artworkAccess: { canAccess: available, storage: options.storage }, applyArtwork,
    getSnapshot: () => state,
    isActive: available,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    activate() { active = true; },
    dispose() {
      clearTimer();
      // 화면을 떠나도 같은 인증 세대의 저장은 마무리한다. 계정이 바뀌면 저장 경계가 취소한다.
      if (state.dirty && options.isCurrent()) void save();
      active = false;
      lifecycle += 1;
    },
    load, save, retryLoad: () => load(true), retrySave: () => save(true),
    editProject, setFolder, undo, redo, openProject,
    newProject: () => addProject(createStarterEasyComicProject(state.project.formatId), "", true),
    duplicateProject: (suffix: string) => addProject({
      ...state.project, title: (state.project.title + " " + suffix).slice(0, 240),
    }, state.folder, state.error !== "conflict"),
    async importJson(raw: string): Promise<boolean> {
      if (!available()) return false;
      try {
        if (raw.length > EASY_COMIC_PORTABLE_FILE_LIMIT) throw new EasyComicLibraryError("too-large");
        let value: unknown;
        try { value = JSON.parse(raw); } catch { throw new EasyComicLibraryError("invalid"); }
        if (!value || typeof value !== "object" || !("schemaVersion" in value)) {
          return await addProject(parseEasyComicProjectJson(raw), state.folder, true);
        }
        const before = state.project;
        const run = lifecycle;
        const current = () => available() && lifecycle === run && state.project === before && !state.switching;
        const { importPortableEasyComicProject } = await import("./easy-comic-portable-project");
        const { storeEasyComicImportAssets } = await import("./easy-comic-project-storage");
        const imported = await importPortableEasyComicProject(raw).catch(() => { throw new EasyComicLibraryError("invalid"); });
        if (!current()) return false;
        await storeEasyComicImportAssets(options.actorId, imported.assets, { canAccess: current });
        return current() && await addProject(imported.project, state.folder, true);
      } catch (error) { if (available()) emit({ error: errorCode(error) }); return false; }
    },
  };
}
export type EasyComicLibraryController = ReturnType<typeof createEasyComicLibraryController>;
