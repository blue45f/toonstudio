import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { getPersonalCloudAccessToken, listPersonalCloudConnections, startPersonalCloudConnection,
  type PersonalCloudConnectionStatus, type PersonalCloudProviderId } from "./personal-cloud-client";
import { createPersonalCloudBackupRemote, type PersonalCloudBackupRemote } from "./personal-cloud-backup-remote";
import { uploadPersonalCloudBackup, inspectPersonalCloudBackup, downloadPersonalCloudBackup, type PersonalCloudBackupProgress } from "./personal-cloud-backup-transfer";
import { prepareStudioProductionBackup, restoreStudioProductionBackup, type RestoredStudioProductionBackup } from "./studio-production-backup-device";
import { assertCloudBackupActive, cloudBackupErrorMessage, cloudBackupText as t, PersonalCloudBackupError,
  type BackupRemoteFile, type PersonalCloudBackupManifest } from "./personal-cloud-backup-model";
import { installStudioUnloadGuard } from "../workspace/unsaved-work-guard";
import type { GeneratedVideoProjectScope } from "../generative/generated-video-project";

export interface PersonalCloudBackupDependencies {
  readonly listConnections?: typeof listPersonalCloudConnections; readonly getCredential?: typeof getPersonalCloudAccessToken;
  readonly connect?: typeof startPersonalCloudConnection; readonly createRemote?: typeof createPersonalCloudBackupRemote;
  readonly prepare?: typeof prepareStudioProductionBackup; readonly upload?: typeof uploadPersonalCloudBackup;
  readonly inspect?: typeof inspectPersonalCloudBackup; readonly download?: typeof downloadPersonalCloudBackup;
  readonly restore?: typeof restoreStudioProductionBackup; readonly storage?: () => Storage;
  readonly navigate?: (url: string) => void;
}
export interface UsePersonalCloudBackupOptions {
  readonly provider: PersonalCloudProviderId; readonly scope: GeneratedVideoProjectScope | null;
  readonly disabled?: boolean; readonly beforeBackup?: () => Promise<boolean>;
}
type Operation = "idle" | "loading-connections" | "connecting" | "listing" | "backing-up" | "inspecting" | "restoring";
interface BackupState {
  readonly key: string; readonly operation: Operation; readonly error: string | null; readonly message: string | null;
  readonly connections: readonly PersonalCloudConnectionStatus[]; readonly files: readonly BackupRemoteFile[];
  readonly listedAccountId: string | null; readonly listedAccountLabel: string | null; readonly selectedId: string;
  readonly inspection: { readonly fileId: string; readonly version: string; readonly manifest: PersonalCloudBackupManifest } | null;
  readonly progress: PersonalCloudBackupProgress | null; readonly restored: RestoredStudioProductionBackup | null;
}
function blank(key: string): BackupState { return { key, operation: "idle", error: null, message: null, connections: [], files: [], listedAccountId: null, listedAccountLabel: null, selectedId: "", inspection: null, progress: null, restored: null }; }
function subscribeAccount(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

/** 토큰은 요청 클로저에서만 사용한다. 상태·백업 manifest·기기 설정에 보관하지 않는다. */
export function usePersonalCloudBackup(options: UsePersonalCloudBackupOptions, ports: PersonalCloudBackupDependencies = {}) {
  const revision = useSyncExternalStore(subscribeAccount, getAuthSessionRevision, getAuthSessionRevision);
  const ownerId = getAuthUserId() ?? "local";
  const scopeOwner = options.scope?.ownerId ?? null; const scopeProject = options.scope?.projectId ?? null;
  const key = JSON.stringify([ownerId, revision, scopeOwner, scopeProject, options.provider]);
  const selection = useMemo(() => ({ key, ownerId, revision, provider: options.provider,
    scope: scopeOwner !== null && scopeProject !== null ? { ownerId: scopeOwner, projectId: scopeProject } : null }),
  [key, ownerId, revision, options.provider, scopeOwner, scopeProject]);
  const [state, setState] = useState<BackupState>(() => blank(key));
  const current = state.key === key ? state : blank(key);
  const stateRef = useRef(current); stateRef.current = current;
  const optionsRef = useRef(options); optionsRef.current = options;
  const portsRef = useRef(ports); portsRef.current = ports;
  const selectionRef = useRef(selection); selectionRef.current = selection;
  const mounted = useRef(false);
  const job = useRef<{ readonly selection: typeof selection; readonly controller: AbortController } | null>(null);
  const hasAuthority = useCallback(() => mounted.current && selectionRef.current === selection
    && (getAuthUserId() ?? "local") === selection.ownerId && getAuthSessionRevision() === selection.revision
    && (!selection.scope || selection.scope.ownerId === selection.ownerId), [selection]);

  useLayoutEffect(() => {
    mounted.current = true;
    const revoke = () => {
      const pending = job.current;
      if (pending && ((getAuthUserId() ?? "local") !== pending.selection.ownerId || getAuthSessionRevision() !== pending.selection.revision)) pending.controller.abort();
    };
    listeners.add(revoke);
    return () => { listeners.delete(revoke); mounted.current = false; job.current?.controller.abort(); job.current = null; };
  }, []);
  useEffect(() => () => { if (job.current?.selection === selection) { job.current.controller.abort(); job.current = null; } }, [selection]);

  const run = useCallback(async (operation: Operation, task: (context: {
    readonly active: () => void; readonly isCurrent: () => boolean; readonly signal: AbortSignal;
    readonly remote: (expectedAccount?: string | null) => Promise<PersonalCloudBackupRemote>;
    readonly update: (change: Partial<BackupState>) => void; readonly deps: PersonalCloudBackupDependencies;
  }) => Promise<void>) => {
    if (!hasAuthority() || optionsRef.current.disabled || (job.current && !job.current.controller.signal.aborted)) return;
    const controller = new AbortController(); const token = { selection, controller }; job.current = token;
    const isCurrent = () => job.current === token && hasAuthority() && !controller.signal.aborted;
    const active = () => assertCloudBackupActive(controller.signal, isCurrent);
    const update = (change: Partial<BackupState>) => { if (isCurrent()) setState((previous) => ({ ...(previous.key === key ? previous : blank(key)), ...change, key })); };
    const deps = portsRef.current; update({ operation, error: null, progress: null, message: null });
    const releaseUnload = operation === "backing-up" || operation === "restoring"
      ? installStudioUnloadGuard({ target: window, hasUnsavedWork: () => true }) : () => undefined;
    const remote = async (expectedAccount?: string | null) => {
      active(); const credential = await (deps.getCredential ?? getPersonalCloudAccessToken)(selection.provider); active();
      const result = await (deps.createRemote ?? createPersonalCloudBackupRemote)(selection.provider, credential, { signal: controller.signal, isCurrent }); active();
      if (expectedAccount && result.accountId !== expectedAccount) throw new PersonalCloudBackupError("conflict", t("연결된 개인 클라우드 계정이 바뀌었어요. 백업 목록을 다시 읽어 주세요.", "The connected cloud account changed. Refresh the backup list."));
      return result;
    };
    try { await task({ active, isCurrent, signal: controller.signal, remote, update, deps }); }
    catch (cause) { if (isCurrent()) update({ error: cloudBackupErrorMessage(cause) }); }
    finally { releaseUnload(); if (job.current === token) { update({ operation: "idle", progress: null }); job.current = null; } }
  }, [hasAuthority, key, selection]);

  const reloadConnections = useCallback(() => run("loading-connections", async ({ active, update, deps }) => {
    const connections = await (deps.listConnections ?? listPersonalCloudConnections)(); active(); update({ connections });
  }), [run]);
  useEffect(() => { void reloadConnections(); }, [reloadConnections]);
  const connect = useCallback(() => run("connecting", async ({ active, deps }) => {
    const started = await (deps.connect ?? startPersonalCloudConnection)(selection.provider, "/studio?view=storage"); active();
    (deps.navigate ?? ((url: string) => window.location.assign(url)))(started.authorizeUrl);
  }), [run, selection]);
  const list = useCallback(() => run("listing", async ({ active, remote, update }) => {
    const source = await remote(); const files = await source.listBackups(); active();
    update({ files, listedAccountId: source.accountId, listedAccountLabel: source.accountLabel, selectedId: "", inspection: null,
      message: files.length ? t("실제 개인 클라우드 백업 목록을 읽었어요.", "The personal cloud backup list was loaded.") : t("이 계정에서 완성된 백업을 찾지 못했어요.", "No completed backups were found in this account.") });
  }), [run]);
  const backup = useCallback(() => run("backing-up", async ({ active, signal, isCurrent, remote, update, deps }) => {
    if (!selection.scope) throw new PersonalCloudBackupError("invalid", t("백업할 기기 프로젝트를 선택해 주세요.", "Select a device project to back up."));
    if (optionsRef.current.beforeBackup && !await optionsRef.current.beforeBackup()) throw new PersonalCloudBackupError("write-unverified", t("최신 영상 편집의 기기 저장을 확인하지 못했어요. 저장을 다시 시도해 주세요.", "The latest video edit could not be confirmed on this device. Retry saving."));
    active(); update({ progress: { phase: "preparing", completedFiles: 0, totalFiles: 0 } });
    const prepared = await (deps.prepare ?? prepareStudioProductionBackup)({ scope: selection.scope, storage: (deps.storage ?? (() => window.localStorage))(), signal, isCurrent }); active();
    const target = await remote();
    const uploaded = await (deps.upload ?? uploadPersonalCloudBackup)(prepared.draft, target, { signal, isCurrent, validateSource: async () => {
      if (!await prepared.validateSource()) return false; active();
      await remote(target.accountId); active(); return true;
    },
      onProgress: (progress) => update({ progress }) }); active();
    update({ files: [uploaded.file, ...(stateRef.current.listedAccountId === target.accountId ? stateRef.current.files.filter((file) => file.id !== uploaded.file.id) : [])], listedAccountId: target.accountId, listedAccountLabel: target.accountLabel,
      selectedId: uploaded.file.id, inspection: { fileId: uploaded.file.id, version: uploaded.file.version, manifest: uploaded.manifest },
      message: t("원본과 편집 정보의 원격 쓰기를 다시 읽어 확인했어요. 백업을 완료했어요.", "The original files and editing metadata were read back and verified. Backup completed.") });
  }), [run, selection]);
  const inspect = useCallback(() => run("inspecting", async ({ active, signal, isCurrent, remote, update, deps }) => {
    const before = stateRef.current; const file = before.files.find((candidate) => candidate.id === before.selectedId);
    if (!file || !before.listedAccountId) throw new PersonalCloudBackupError("invalid", t("목록에서 백업을 선택해 주세요.", "Select a backup from the list."));
    const source = await remote(before.listedAccountId);
    const manifest = await (deps.inspect ?? inspectPersonalCloudBackup)(file, source, { signal, isCurrent }); active();
    update({ inspection: { fileId: file.id, version: file.version, manifest } });
  }), [run]);
  const restore = useCallback(() => run("restoring", async ({ active, signal, isCurrent, remote, update, deps }) => {
    const before = stateRef.current; const file = before.files.find((candidate) => candidate.id === before.selectedId);
    if (!file || !before.listedAccountId || before.inspection?.fileId !== file.id || before.inspection.version !== file.version) throw new PersonalCloudBackupError("invalid", t("백업 내용을 먼저 확인해 주세요.", "Inspect the selected backup first."));
    const source = await remote(before.listedAccountId);
    const decoded = await (deps.download ?? downloadPersonalCloudBackup)(file, source, { signal, isCurrent, onProgress: (progress) => update({ progress }) }); active();
    await remote(before.listedAccountId); active();
    const restored = await (deps.restore ?? restoreStudioProductionBackup)(decoded, { ownerId: selection.ownerId, storage: (deps.storage ?? (() => window.localStorage))(), signal, isCurrent }); active();
    update({ restored, message: t("새 프로젝트로 복원했어요. 현재 프로젝트는 유지했어요.", "Restored as a new project. The current project was retained.") });
  }), [run, selection]);
  const selectFile = useCallback((id: string) => {
    if (!hasAuthority() || job.current) return;
    setState((previous) => ({ ...(previous.key === key ? previous : blank(key)), selectedId: id, inspection: null, error: null }));
  }, [hasAuthority, key]);
  const cancel = useCallback(() => {
    const currentJob = job.current; if (!currentJob || currentJob.selection !== selection) return;
    currentJob.controller.abort(); job.current = null;
    if (hasAuthority()) setState((previous) => ({ ...(previous.key === key ? previous : blank(key)), operation: "idle", progress: null,
      message: t("백업·복원을 중단했어요. 현재 원본은 유지했어요. 복원이 완료되기 직전에 중단했다면 새 프로젝트 목록을 확인해 주세요. 이미 전송한 원본은 재시도 때 검증해 재사용해요.", "Backup or restore was stopped. Current originals were retained. If restore was stopped just as it completed, check the new-project list. Transferred originals are verified and reused on retry.") }));
  }, [hasAuthority, key, selection]);

  const connection = current.connections.find((entry) => entry.provider === options.provider) ?? null;
  const selectedFile = current.files.find((entry) => entry.id === current.selectedId) ?? null;
  return { ...current, ownerId, revision, connection, selectedFile, busy: current.operation !== "idle",
    canBackup: !!options.scope && !!connection?.connected && !options.disabled && current.operation === "idle",
    canRestore: !!selectedFile && current.inspection?.fileId === selectedFile.id && current.inspection.version === selectedFile.version && !options.disabled && current.operation === "idle",
    reloadConnections, connect, list, backup, inspect, restore, selectFile, cancel };
}
