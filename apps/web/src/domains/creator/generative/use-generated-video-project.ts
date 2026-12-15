import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { installStudioUnloadGuard } from "../workspace/unsaved-work-guard";
import {
  GeneratedVideoProjectError, emptyGeneratedVideoProject, generatedVideoProjectFingerprint, isEmptyGeneratedVideoProject, snapshotGeneratedVideoProject, videoProjectText as t,
  type GeneratedVideoProject, type GeneratedVideoProjectScope,
} from "./generated-video-project";
import { generatedVideoProjectRepository, type GeneratedVideoProjectRepository } from "./generated-video-project-storage";

export type GeneratedVideoProjectStatus = "disabled" | "loading" | "ready" | "dirty" | "saving" | "saved" | "restore-available" | "error";
export interface GeneratedVideoProjectControlsState {
  readonly status: GeneratedVideoProjectStatus;
  readonly error: string | null;
  readonly savedAtIso: string | null;
  readonly hasSavedProject: boolean;
  readonly hasUnsavedChanges: boolean;
  readonly canSave: boolean;
  /** 복원·명시 flush·보관함 한도에서는 편집만 잠근다. 오류의 retry 버튼에는 적용하지 않는다. */
  readonly canEdit: boolean;
  readonly canRestore: boolean;
  readonly cleanupPending: boolean;
  readonly save: () => Promise<boolean>;
  /** 이미 저장 중이어도 그 뒤에 바뀐 최신 편집까지 검증된 영수증을 기다린다. */
  readonly flush: () => Promise<boolean>;
  readonly restore: () => Promise<boolean>;
  readonly retry: () => Promise<boolean>;
}
export interface UseGeneratedVideoProjectOptions {
  readonly scope: GeneratedVideoProjectScope | null;
  readonly value: GeneratedVideoProject;
  readonly onRestore: (value: GeneratedVideoProject) => void;
  readonly disabled?: boolean;
  readonly repository?: GeneratedVideoProjectRepository;
  readonly debounceMs?: number;
}
interface Snapshot { readonly value: GeneratedVideoProject; readonly fingerprint: string }
interface Journal {
  readonly key: string;
  readonly scope: GeneratedVideoProjectScope;
  readonly repository: GeneratedVideoProjectRepository;
  readonly registry: Map<string, Journal>;
  lease: symbol | null;
  notify: (() => void) | null;
  removeUnloadGuard: () => void;
  draft: Snapshot | null;
  loaded: boolean;
  revision: string | null;
  savedAtIso: string | null;
  hasSavedProject: boolean;
  baselineFingerprint: string | null;
  blocked: boolean;
  inFlight: Promise<boolean> | null;
  flushTask: Promise<boolean> | null;
  status: GeneratedVideoProjectStatus;
  error: string | null;
  lastAction: "load" | "save";
  cleanupPending: boolean;
}
interface Session {
  readonly journal: Journal;
  readonly lease: symbol;
  readonly controller: AbortController;
  lastInput: Snapshot;
  acceptInput: boolean;
  reading: boolean;
  awaiting: { fingerprint: string; before: string; unsaved: boolean } | null;
}
interface View {
  readonly key: string | null;
  readonly status: GeneratedVideoProjectStatus;
  readonly error: string | null;
  readonly savedAtIso: string | null;
  readonly hasSavedProject: boolean;
  readonly hasUnsavedChanges: boolean;
  readonly cleanupPending: boolean;
  readonly canWrite: boolean;
  readonly canEdit: boolean;
}

// 실패 원고를 조용히 버리거나 무한히 쌓지 않는다. 슬롯이 차면 새 편집 진입을 막는다.
const MAX_RECOVERY_SCOPES = 2;
const registries = new WeakMap<GeneratedVideoProjectRepository, Map<string, Journal>>();
function registryFor(repository: GeneratedVideoProjectRepository): Map<string, Journal> {
  const existing = registries.get(repository); if (existing) return existing;
  const registry = new Map<string, Journal>(); registries.set(repository, registry); return registry;
}
function message(cause: unknown): string {
  const fallback = t("영상 프로젝트 저장소를 사용할 수 없어요. 기존 편집은 그대로 있어요.", "The video project store is unavailable. Your current edit is unchanged.");
  if (!cause || typeof cause !== "object") return fallback;
  try {
    // DOMException 및 다른 realm의 Error는 현재 realm의 instanceof Error를 통과하지 않을 수 있다.
    const detail: unknown = Reflect.get(cause, "message");
    return typeof detail === "string" && detail.trim() ? detail : fallback;
  } catch { return fallback; }
}
function snapshot(value: GeneratedVideoProject): Snapshot { return { value: snapshotGeneratedVideoProject(value), fingerprint: generatedVideoProjectFingerprint(value) }; }
function dirty(journal: Journal): boolean {
  return journal.draft !== null && journal.draft.fingerprint !== journal.baselineFingerprint && (journal.hasSavedProject || !isEmptyGeneratedVideoProject(journal.draft.value));
}
function releaseIfSaved(journal: Journal): void {
  if (journal.lease !== null || journal.inFlight || journal.flushTask || dirty(journal)) return;
  if (journal.registry.get(journal.key) === journal) journal.registry.delete(journal.key);
  journal.removeUnloadGuard(); journal.notify = null; journal.draft = null;
}
function createJournal(key: string, scope: GeneratedVideoProjectScope, repository: GeneratedVideoProjectRepository, registry: Map<string, Journal>): Journal {
  const journal: Journal = { key, scope: { ...scope }, repository, registry, lease: null, notify: null, removeUnloadGuard: () => undefined,
    draft: null, loaded: false, revision: null, savedAtIso: null, hasSavedProject: false, baselineFingerprint: null, blocked: true,
    inFlight: null, flushTask: null, status: "loading", error: null, lastAction: "load", cleanupPending: false };
  journal.removeUnloadGuard = installStudioUnloadGuard({ target: window, hasUnsavedWork: () => dirty(journal) || journal.inFlight !== null || journal.flushTask !== null });
  registry.set(key, journal); return journal;
}

/** 화면의 read controller와 독립된 실제 쓰기다. 이동 후에도 원래 scope에서만 완료한다. */
function saveJournal(journal: Journal): Promise<boolean> {
  if (journal.inFlight) return journal.inFlight;
  if (!journal.loaded || journal.blocked || !journal.draft) return Promise.resolve(false);
  const selected = journal.draft; const controller = new AbortController();
  journal.status = "saving"; journal.error = null; journal.lastAction = "save";
  const work = Promise.resolve().then(async () => {
    try {
      const receipt = await journal.repository.save(journal.scope, selected.value, { expectedRevision: journal.revision, signal: controller.signal });
      journal.revision = receipt.revision; journal.savedAtIso = receipt.savedAtIso; journal.hasSavedProject = true;
      journal.baselineFingerprint = selected.fingerprint; journal.cleanupPending = receipt.cleanupPending ?? false;
      journal.status = dirty(journal) ? "dirty" : "saved"; return true;
    } catch (cause) {
      if (cause instanceof GeneratedVideoProjectError && cause.code === "conflict") { journal.loaded = false; journal.blocked = true; journal.lastAction = "load"; }
      journal.status = "error"; journal.error = message(cause); return false;
    } finally { journal.inFlight = null; journal.notify?.(); releaseIfSaved(journal); }
  });
  journal.inFlight = work; journal.notify?.(); return work;
}
function flushJournal(journal: Journal): Promise<boolean> {
  if (journal.flushTask) return journal.flushTask;
  const work = Promise.resolve().then(async () => {
    for (;;) {
      if (journal.inFlight && !await journal.inFlight) return false;
      if (!dirty(journal)) return true;
      if (!journal.loaded || journal.blocked || journal.status === "error") return false;
      if (!await saveJournal(journal)) return false;
    }
  }).finally(() => { journal.flushTask = null; journal.notify?.(); releaseIfSaved(journal); });
  journal.flushTask = work; journal.notify?.(); return work;
}
const initialView = (key: string | null): View => ({ key, status: key === null ? "disabled" : "loading", error: null, savedAtIso: null, hasSavedProject: false, hasUnsavedChanges: false, cleanupPending: false, canWrite: false, canEdit: key === null });

/** 슬롯은 동일 repository와 owner/project에만 속한다. 저장 실패 원고는 같은 탭 재방문에서만 복구한다. */
export function useGeneratedVideoProject(options: UseGeneratedVideoProjectOptions): GeneratedVideoProjectControlsState {
  const key = options.scope ? JSON.stringify([options.scope.ownerId, options.scope.projectId]) : null;
  const fingerprint = generatedVideoProjectFingerprint(options.value);
  const repository = options.repository ?? generatedVideoProjectRepository;
  const latest = useRef({ options, key, fingerprint }); const sessionRef = useRef<Session | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [view, setView] = useState<View>(() => initialView(key)); const [attempt, setAttempt] = useState(0);
  const clearTimer = useCallback(() => { if (timer.current !== null) { clearTimeout(timer.current); timer.current = null; } }, []);
  const isCurrent = useCallback((session: Session) => sessionRef.current === session && latest.current.key === session.journal.key && session.journal.lease === session.lease && !session.controller.signal.aborted, []);
  const publish = useCallback((session: Session) => {
    if (!isCurrent(session)) return; const journal = session.journal;
    setView({ key: journal.key, status: journal.status, error: journal.error, savedAtIso: journal.savedAtIso, hasSavedProject: journal.hasSavedProject,
      hasUnsavedChanges: dirty(journal) || journal.inFlight !== null, cleanupPending: journal.cleanupPending, canWrite: journal.loaded,
      canEdit: !session.reading && !session.awaiting && !journal.flushTask });
  }, [isCurrent]);

  useLayoutEffect(() => {
    latest.current = { options, key, fingerprint };
    const session = sessionRef.current;
    if (!session || !isCurrent(session)) return;
    try {
      if (session.lastInput.fingerprint !== fingerprint) session.lastInput = snapshot(options.value);
      if (session.acceptInput && !session.awaiting && session.journal.draft?.fingerprint !== fingerprint) {
        session.journal.draft = session.lastInput;
        if (!session.journal.inFlight && !session.journal.blocked && session.journal.status !== "error") session.journal.status = "dirty";
        publish(session);
      }
    } catch (cause) {
      const error = message(cause);
      if (session.journal.status !== "error" || session.journal.error !== error) { session.journal.status = "error"; session.journal.error = error; publish(session); }
    }
  }, [options, key, fingerprint, isCurrent, publish]);

  const loadSession = useCallback(async (session: Session, explicit: boolean, recovered?: Snapshot, recoveryError?: string | null): Promise<boolean> => {
    if (!isCurrent(session) || session.reading || session.journal.inFlight || session.journal.flushTask || session.awaiting) return false;
    clearTimer(); const journal = session.journal; const start = latest.current.fingerprint;
    const startedEmpty = isEmptyGeneratedVideoProject(latest.current.options.value); const previousRevision = journal.revision;
    session.reading = true; session.acceptInput = false; journal.status = "loading"; journal.error = null; journal.lastAction = "load"; publish(session);
    const apply = (value: GeneratedVideoProject, unsaved: boolean) => {
      const restored = snapshot(value); journal.draft = restored;
      session.awaiting = { fingerprint: restored.fingerprint, before: start, unsaved };
      latest.current.options.onRestore(restored.value);
    };
    try {
      const loaded = await journal.repository.load(journal.scope, session.controller.signal);
      if (!isCurrent(session)) return false;
      journal.loaded = true; journal.revision = loaded?.revision ?? null; journal.savedAtIso = loaded?.savedAtIso ?? null;
      journal.hasSavedProject = loaded !== null; journal.cleanupPending = loaded?.cleanupPending ?? false;
      journal.baselineFingerprint = loaded ? generatedVideoProjectFingerprint(loaded.value) : generatedVideoProjectFingerprint(emptyGeneratedVideoProject());
      if (recovered) {
        journal.blocked = true; journal.lastAction = previousRevision === journal.revision ? "save" : "load";
        journal.error = `${t("이 탭에 남아 있던 미저장 편집을 복구했어요. 아직 기기에 저장되지 않았습니다. 저장을 다시 시도해 주세요.", "Recovered an unsaved edit retained in this tab. It is not saved on this device yet. Retry saving.")}${recoveryError ? ` ${recoveryError}` : ""}`;
        if (start === latest.current.fingerprint && startedEmpty) apply(recovered.value, true);
        else { journal.draft = recovered; journal.status = "restore-available"; session.acceptInput = false; }
      } else if (loaded === null) {
        journal.blocked = false; journal.draft = snapshot(latest.current.options.value); session.acceptInput = true;
        if (isEmptyGeneratedVideoProject(journal.draft.value)) journal.baselineFingerprint = journal.draft.fingerprint;
        journal.status = dirty(journal) ? "dirty" : "ready";
      } else if ((explicit || startedEmpty) && start === latest.current.fingerprint && !latest.current.options.disabled) {
        journal.blocked = false; apply(loaded.value, false);
      } else {
        journal.draft = snapshot(latest.current.options.value); journal.blocked = true; journal.status = "restore-available"; session.acceptInput = true;
      }
      return true;
    } catch (cause) {
      if (isCurrent(session)) {
        journal.loaded = false; journal.blocked = true; journal.status = "error"; journal.error = message(cause); journal.lastAction = "load";
        if (recovered && start === latest.current.fingerprint && startedEmpty) {
          journal.error = `${t("이 탭의 미저장 편집을 복구했지만 기기 저장본은 읽지 못했어요. 아직 저장되지 않았습니다.", "Recovered this tab's unsaved edit, but could not read the device save. It is still unsaved.")} ${journal.error}`;
          apply(recovered.value, true);
        } else if (!recovered) { journal.draft = session.lastInput; session.acceptInput = true; }
      }
      return false;
    } finally { session.reading = false; publish(session); }
  }, [clearTimer, isCurrent, publish]);

  const save = useCallback(async (): Promise<boolean> => {
    const session = sessionRef.current;
    if (!session || !isCurrent(session) || !session.journal.loaded || session.reading || session.awaiting || latest.current.options.disabled) return false;
    clearTimer();
    try { session.journal.draft = snapshot(latest.current.options.value); }
    catch (cause) { session.journal.status = "error"; session.journal.error = message(cause); session.journal.lastAction = "save"; publish(session); return false; }
    session.acceptInput = true; session.journal.blocked = false; return saveJournal(session.journal);
  }, [clearTimer, isCurrent, publish]);
  const flush = useCallback(async (): Promise<boolean> => {
    const session = sessionRef.current;
    if (!session || !isCurrent(session) || session.reading || session.awaiting || !session.acceptInput) return false;
    clearTimer();
    try { session.journal.draft = snapshot(latest.current.options.value); }
    catch (cause) { session.journal.status = "error"; session.journal.error = message(cause); publish(session); return false; }
    return flushJournal(session.journal);
  }, [clearTimer, isCurrent, publish]);
  const restore = useCallback(async () => {
    const session = sessionRef.current; if (!session || latest.current.options.disabled) return false;
    return loadSession(session, true);
  }, [loadSession]);
  const retry = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) { setAttempt((value) => value + 1); return false; }
    if (!isCurrent(session) || latest.current.options.disabled) return false;
    return session.journal.lastAction === "load" ? loadSession(session, false) : save();
  }, [isCurrent, loadSession, save]);

  useEffect(() => {
    clearTimer(); setView(initialView(key));
    const selected = latest.current.options.scope; if (!selected || key === null) { sessionRef.current = null; return; }
    const controller = new AbortController(); let session: Session | null = null;
    void (async () => {
      try {
        const registry = registryFor(repository);
        if (!registry.has(key) && registry.size >= MAX_RECOVERY_SCOPES) await Promise.all([...registry.values()].map((entry) => entry.flushTask ?? entry.inFlight));
        if (controller.signal.aborted || latest.current.key !== key) return;
        const initialInput = snapshot(latest.current.options.value);
        let journal = registry.get(key);
        if ((!journal && registry.size >= MAX_RECOVERY_SCOPES) || journal?.lease) throw new Error(t("이 탭에 저장하지 못한 영상 프로젝트가 남아 있어 새 편집을 잠시 열 수 없어요. 해당 프로젝트에서 저장을 다시 시도해 주세요. 기존 원고는 유지했습니다.", "This tab retains unsaved video projects, so a new editing session is temporarily blocked. Return to those projects and retry saving. Existing drafts were retained."));
        journal ??= createJournal(key, selected, repository, registry);
        const lease = Symbol(key); journal.lease = lease;
        session = { journal, lease, controller, lastInput: initialInput, acceptInput: false, reading: false, awaiting: null };
        sessionRef.current = session; const attached = session;
        journal.notify = () => publish(attached);
        // 같은 scope의 이전 cleanup 쓰기와 최신 편집 flush가 모두 끝난 뒤에만 디스크를 읽는다.
        if (journal.flushTask) await journal.flushTask;
        else if (journal.inFlight) await flushJournal(journal);
        if (!isCurrent(attached)) return;
        const retained = dirty(journal) ? journal.draft ?? undefined : undefined; const retainedError = journal.error;
        await loadSession(attached, false, retained, retainedError);
      } catch (cause) {
        if (!controller.signal.aborted && latest.current.key === key) setView({ ...initialView(key), status: "error", error: message(cause), hasUnsavedChanges: !isEmptyGeneratedVideoProject(latest.current.options.value) });
      }
    })();
    return () => {
      clearTimer(); controller.abort();
      if (!session) return;
      const journal = session.journal;
      if (journal.lease === session.lease) {
        // 마지막 커밋된 React 입력은 읽기 세대와 별도로 보존한다.
        if (session.acceptInput && !session.awaiting) journal.draft = session.lastInput;
        else if (!journal.draft && !isEmptyGeneratedVideoProject(session.lastInput.value)) journal.draft = session.lastInput;
        journal.lease = null; journal.notify = null;
        if (dirty(journal) || journal.inFlight) void flushJournal(journal);
        else releaseIfSaved(journal);
      }
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [key, repository, attempt, clearTimer, isCurrent, loadSession, publish]);

  useEffect(() => {
    clearTimer(); const session = sessionRef.current;
    if (!session || !isCurrent(session)) return; const journal = session.journal;
    if (session.awaiting) {
      if (fingerprint === session.awaiting.fingerprint) {
        const unsaved = session.awaiting.unsaved; session.awaiting = null; session.acceptInput = true;
        journal.status = unsaved ? "error" : "saved"; publish(session);
      } else if (fingerprint !== session.awaiting.before) {
        session.awaiting = null; session.acceptInput = true; journal.draft = session.lastInput; journal.blocked = true; journal.status = "restore-available"; publish(session);
      }
      return;
    }
    if (!journal.loaded || journal.blocked || session.reading || journal.inFlight || journal.flushTask || options.disabled || journal.status === "error") return;
    if (!dirty(journal)) {
      const status = journal.hasSavedProject ? "saved" : "ready";
      if (journal.status !== status) { journal.status = status; publish(session); }
      return;
    }
    if (journal.status !== "dirty") { journal.status = "dirty"; publish(session); }
    timer.current = setTimeout(() => { timer.current = null; if (isCurrent(session) && !journal.blocked) void save(); }, options.debounceMs ?? 800);
    return clearTimer;
  }, [key, fingerprint, view, options.disabled, options.debounceMs, clearTimer, isCurrent, publish, save]);

  const current = view.key === key ? view : initialView(key); const busy = current.status === "loading" || current.status === "saving";
  return { ...current, canEdit: current.canEdit && !options.disabled,
    canSave: key !== null && current.canWrite && !busy && !options.disabled && current.status !== "disabled",
    canRestore: key !== null && current.hasSavedProject && !busy && !options.disabled, save, flush, restore, retry };
}
