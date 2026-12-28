import { panelStatusText } from "./studio-panel-primary-status-i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  AlertTriangle, BookmarkPlus, Cloud, HardDrive, History, Lock,
  RefreshCw, RotateCcw, ShieldCheck, Trash2, Users, X,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  buildLocalCheckpointComparison,
  checkpointSnapshotMeta,
  extractProjectPageLabels,
} from "./checkpoint/checkpoint-visual-compare";
import { STUDIO_CHECKPOINT_LIMIT, type StudioCheckpoint } from "./studio-checkpoints";
import {
  studioRevisionCurrentLocation,
  type StudioRevisionCompareLocation,
} from "./workspace/revision-compare-location";
import { StudioRevisionCompareView } from "./StudioRevisionCompareView";
import { StudioCollabWorkbench } from "./team-collab/StudioCollabWorkbench";
import {
  StudioHistoryFilmstripBar,
  type StudioFilmstripServerRevision,
  type StudioSessionResumeNotice,
} from "./studio-shell/StudioHistoryFilmstripBar";
import {
  buildStudioSessionResumeFromProject, clearStudioSessionResume,
  readStudioSessionResume, studioResumeWorkKey, writeStudioSessionResume,
  type StudioSessionResumeInput, type StudioSessionResumeState,
} from "./studio-shell/studio-session-resume";
import type { CompareVersion } from "./team-collab/studio-side-by-side-compare";
import type { StudioProjectFile } from "./project/project-file";
import type { StudioRevisionChange } from "./workspace/revision-diff";
import type { StudioServerRevisionComparison } from "./workspace/server-revision-comparison";

import { getWorkRevisionComparison } from "@/platform/creator-client";
import { LoadingState } from "@/shared/components/LoadingState";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { resolveStudioRevisionCompareErrorFromCause } from "./status-i18n/studio-producer-error-i18n-revision-compare";

export interface StudioServerRevisionSummary {
  revision: number;
  restoredFromRevision: number | null;
  createdAt: string;
}

export interface StudioCheckpointPanelProps {
  open: boolean;
  onClose: () => void;
  checkpoints: readonly StudioCheckpoint[];
  error: string | null;
  onCreate: (name: string) => void;
  onRestore: (checkpoint: StudioCheckpoint) => void;
  onDelete: (checkpoint: StudioCheckpoint) => void;
  serverRevisions?: readonly StudioServerRevisionSummary[];
  serverCurrentRevision?: number;
  serverLoading?: boolean;
  serverError?: string | null;
  onReloadServer?: () => void;
  serverWorkId?: string;
  resumeScopeKey?: string;
  getCurrentProject?: () => StudioProjectFile;
  getCurrentProjectGeneration?: () => number;
  onRestoreServer?: (
    revision: StudioServerRevisionSummary,
    comparedBaseRevision: number
  ) => boolean | Promise<boolean>;
  onNavigateServerChange?: (location: StudioRevisionCompareLocation) => void;
}

function checkpointDate(value: string): string {
  const time = Date.parse(value);
  return Number.isFinite(time)
    ? new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(time)
    : value;
}

function revisionStepSummary(revision: number, baseRevision: number | undefined): string | null {
  if (!baseRevision || revision === baseRevision) return null;
  const diff = baseRevision - revision;
  return diff > 0 ? `현재 기준 대비 ${diff}단계 이전` : `현재 기준 이후 +${Math.abs(diff)}단계`;
}

function modeGuideCopy(tab: "local" | "server" | "collab"): string {
  if (tab === "local") {
    return "이 기기 저장은 지금 브라우저에만, 최신 10개까지 보관되는 버전 기록이에요. 10개를 넘으면 가장 오래된 기록부터 지워져요. ‘이 시점 복원’을 누르면 바로 덮어쓰지 않고 확인 창이 먼저 열려요. 페이지는 ⌘Z로 되돌릴 수 있지만, 제목과 마스터 같은 문서 정보는 선택한 기록 값으로 바뀌어요.";
  }
  if (tab === "server") {
    return "계정 기록은 서버에 저장할 때마다 자동으로 쌓여요. ‘변경 검토’는 현재 원고를 바꾸지 않고 비교만 해요. 복원을 확정하면 지금 편집본을 이 기기에 자동으로 백업한 뒤 새 저장 버전으로 기록해요.";
  }
  return "협업 워크벤치는 현재 원고를 바꾸지 않고 이 기기 보관본과 서버 버전을 나란히 비교해요.";
}

function projectPageLabels(project: StudioProjectFile): Readonly<Record<string, string>> {
  return Object.fromEntries(project.pagesList.map((page, index) => {
    const candidate = "name" in page && typeof page.name === "string" ? page.name.trim() : "";
    return [page.id, candidate || `${index + 1}페이지`];
  }));
}

function canNavigateStudioRevisionChange(project: StudioProjectFile, change: StudioRevisionChange): boolean {
  const location = studioRevisionCurrentLocation(change);
  if (!location) return false;
  const page = project.pagesList.find((candidate) => candidate.id === location.pageId);
  if (!page) return false;
  return !location.elementId || page.elements.some((el) => Boolean(el && typeof el === "object" && "id" in el && el.id === location.elementId));
}

function readViewportScroll(): { readonly scrollLeft: number; readonly scrollTop: number } | null {
  const el = typeof document !== "undefined" ? document.querySelector<HTMLElement>("[data-studio-canvas-viewport]") : null;
  return el ? { scrollLeft: Math.max(0, Math.round(el.scrollLeft)), scrollTop: Math.max(0, Math.round(el.scrollTop)) } : null;
}

function safeReadProject(getter: (() => StudioProjectFile) | undefined, fallback: unknown): unknown {
  if (getter) { try { return getter(); } catch { /* Fall back to latest checkpoint payload. */ } }
  return fallback;
}

export function StudioCheckpointPanel({
  open, onClose, checkpoints, error, onCreate, onRestore, onDelete,
  serverRevisions = [], serverCurrentRevision, serverLoading = false, serverError = null,
  onReloadServer, serverWorkId, resumeScopeKey, getCurrentProject, getCurrentProjectGeneration,
  onRestoreServer, onNavigateServerChange,
}: StudioCheckpointPanelProps) {
  const [name, setName] = useState("");
  const [confirmingCapacityCreate, setConfirmingCapacityCreate] = useState(false);
  const serverAvailable = Boolean(
    onReloadServer && onRestoreServer && serverWorkId &&
    getCurrentProject && getCurrentProjectGeneration && serverCurrentRevision
  );
  const [activeTab, setActiveTab] = useState<"local" | "server" | "collab">("local");
  const visibleTab = activeTab === "collab" ? "collab" : serverAvailable ? activeTab : "local";
  const [selectedServerRevision, setSelectedServerRevision] = useState<StudioServerRevisionSummary | null>(null);
  const [serverComparison, setServerComparison] = useState<StudioServerRevisionComparison | null>(null);
  const [comparisonProject, setComparisonProject] = useState<StudioProjectFile | null>(null);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [comparisonError, setComparisonError] = useState<string | null>(null);
  const [confirmingServerRestore, setConfirmingServerRestore] = useState(false);
  const [serverRestoreBusy, setServerRestoreBusy] = useState(false);
  const serverRestoreBusyRef = useRef(serverRestoreBusy);
  const [showServerRestoreError, setShowServerRestoreError] = useState(false);
  const comparisonRequestRef = useRef(0);
  const comparisonProjectGenerationRef = useRef<number | null>(null);
  const comparisonAbortRef = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const localTabRef = useRef<HTMLButtonElement | null>(null);
  const serverTabRef = useRef<HTMLButtonElement | null>(null);
  const collabTabRef = useRef<HTMLButtonElement | null>(null);
  const tabListId = useId();
  const bt = useBilingual("studio.checkpointPanel");
  const dialogTitleId = useId();
  const dialogDescriptionId = useId();
  const checkpointNameInputId = useId();
  const currentComparisonScopeRef = useRef({
    open, workId: serverWorkId, baseRevision: serverCurrentRevision,
  });
  const interactionLocked = serverRestoreBusy;
  const localAtCapacity = checkpoints.length >= STUDIO_CHECKPOINT_LIMIT;
  const resumeWorkKey = studioResumeWorkKey(resumeScopeKey ?? serverWorkId);
  const [sessionResume, setSessionResume] = useState<StudioSessionResumeState | null>(() => readStudioSessionResume(resumeWorkKey));
  const [resumeNotice, setResumeNotice] = useState<StudioSessionResumeNotice | null>(null);
  const [resumePageLabels, setResumePageLabels] = useState<Readonly<Record<string, string>>>({});
  const [selectedLocalFrameId, setSelectedLocalFrameId] = useState<string | null>(null);
  const [comparedLocalCheckpointId, setComparedLocalCheckpointId] = useState<string | null>(null);
  const [selectedServerFrameRev, setSelectedServerFrameRev] = useState<number | null>(null);
  const getCurrentProjectRef = useRef(getCurrentProject);
  const latestCheckpointPayloadRef = useRef<unknown>(checkpoints[0]?.payload);

  useLayoutEffect(() => {
    serverRestoreBusyRef.current = serverRestoreBusy;
    getCurrentProjectRef.current = getCurrentProject;
    latestCheckpointPayloadRef.current = checkpoints[0]?.payload;
    currentComparisonScopeRef.current = { open, workId: serverWorkId, baseRevision: serverCurrentRevision };
  }, [checkpoints, getCurrentProject, open, serverCurrentRevision, serverRestoreBusy, serverWorkId]);

  useEffect(() => {
    if (!open) return;
    setSessionResume(readStudioSessionResume(resumeWorkKey));
    setResumePageLabels(extractProjectPageLabels(safeReadProject(getCurrentProjectRef.current, latestCheckpointPayloadRef.current)));
    setResumeNotice(null);
    setSelectedLocalFrameId(null);
    setComparedLocalCheckpointId(null);
    setSelectedServerFrameRev(null);
  }, [open, resumeWorkKey]);

  function resetServerComparison() {
    comparisonRequestRef.current += 1;
    comparisonAbortRef.current?.abort();
    comparisonAbortRef.current = null;
    setSelectedServerRevision(null);
    setServerComparison(null);
    setComparisonProject(null);
    comparisonProjectGenerationRef.current = null;
    setComparisonLoading(false);
    setComparisonError(null);
    setConfirmingServerRestore(false);
    setServerRestoreBusy(false);
    setShowServerRestoreError(false);
  }

  function activateTab(tab: "local" | "server" | "collab") {
    if (interactionLocked) return;
    if (tab === "server" && !serverAvailable) return;
    if (tab === visibleTab) return;
    if (tab !== "server") resetServerComparison();
    if (tab !== "local") setComparedLocalCheckpointId(null);
    setActiveTab(tab);
    if (tab === "server") onReloadServer?.();
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    const tabs: Array<"local" | "server" | "collab"> = [
      "local",
      ...(serverAvailable ? ["server" as const] : []),
      "collab",
    ];
    const refs: Record<"local" | "server" | "collab", React.RefObject<HTMLButtonElement | null>> = {
      local: localTabRef, server: serverTabRef, collab: collabTabRef,
    };
    const currentIndex = tabs.indexOf(visibleTab);
    let target: "local" | "server" | "collab" | null = null;
    if (event.key === "Home") target = tabs[0] ?? null;
    if (event.key === "End") target = tabs[tabs.length - 1] ?? null;
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && currentIndex >= 0) {
      const step = event.key === "ArrowRight" ? 1 : -1;
      target = tabs[(currentIndex + step + tabs.length) % tabs.length] ?? null;
    }
    if (!target) return;
    event.preventDefault();
    activateTab(target);
    refs[target].current?.focus();
  }

  useEffect(() => {
    if (serverRestoreBusyRef.current) return;
    comparisonRequestRef.current += 1;
    comparisonAbortRef.current?.abort();
    comparisonAbortRef.current = null;
    setSelectedServerRevision(null);
    setServerComparison(null);
    setComparisonProject(null);
    comparisonProjectGenerationRef.current = null;
    setComparisonLoading(false);
    setComparisonError(null);
    setConfirmingServerRestore(false);
    setShowServerRestoreError(false);
  }, [open, serverCurrentRevision, serverWorkId]);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const activeElement = document.activeElement;
    openerRef.current = activeElement instanceof HTMLElement ? activeElement : null;
    const previousBodyOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    const overlay = dialogRef.current?.parentElement;
    const inertStates: Array<readonly [HTMLElement, boolean]> = [];
    for (const child of document.body.children) {
      if (!(child instanceof HTMLElement) || child === overlay) continue;
      inertStates.push([child, child.inert]);
      child.inert = true;
    }
    const focusFrame = requestAnimationFrame(() => closeButtonRef.current?.focus());
    return () => {
      cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      for (const [element, wasInert] of inertStates) element.inert = wasInert;
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (interactionLocked) return;
        if (confirmingServerRestore) setConfirmingServerRestore(false);
        else if (selectedServerRevision) resetServerComparison();
        else if (comparedLocalCheckpointId) setComparedLocalCheckpointId(null);
        else if (visibleTab === "local" && selectedLocalFrameId !== null && selectedLocalFrameId !== checkpoints[0]?.id) setSelectedLocalFrameId(null);
        else if (visibleTab === "server" && selectedServerFrameRev !== null && selectedServerFrameRev !== serverRevisions[0]?.revision) setSelectedServerFrameRev(null);
        else onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      ) ?? [])].filter((element) => !element.hidden && element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [checkpoints, comparedLocalCheckpointId, confirmingServerRestore, interactionLocked, onClose, open, selectedLocalFrameId, selectedServerFrameRev, selectedServerRevision, serverRevisions, visibleTab]);

  useEffect(() => () => comparisonAbortRef.current?.abort(), []);

  async function reviewServerRevision(revision: StudioServerRevisionSummary) {
    if (
      !serverWorkId || !serverCurrentRevision || !getCurrentProject ||
      !getCurrentProjectGeneration || revision.revision === serverCurrentRevision || serverRestoreBusy
    ) return;

    const requestId = comparisonRequestRef.current + 1;
    comparisonRequestRef.current = requestId;
    comparisonAbortRef.current?.abort();
    const controller = new AbortController();
    comparisonAbortRef.current = controller;
    const workId = serverWorkId;
    const baseRevision = serverCurrentRevision;
    const targetRevision = revision.revision;
    const requestScopeIsCurrent = () => {
      const current = currentComparisonScopeRef.current;
      return requestId === comparisonRequestRef.current &&
        current.open && current.workId === workId && current.baseRevision === baseRevision;
    };
    const requestIsCurrent = () => !controller.signal.aborted && requestScopeIsCurrent();

    setSelectedServerRevision(revision);
    setServerComparison(null);
    setComparisonProject(null);
    setComparisonLoading(true);
    setComparisonError(null);
    setConfirmingServerRestore(false);
    setShowServerRestoreError(false);

    try {
      const projectGeneration = getCurrentProjectGeneration();
      const localProject = getCurrentProject();
      if (getCurrentProjectGeneration() !== projectGeneration) {
        throw new Error("편집본을 캡처하는 동안 내용이 변경됐어요. 다시 비교해 주세요.");
      }
      const [targetDetail, baseDetail, { runStudioRevisionComparison }, { prepareStudioCreatorWorkSnapshot }] = await Promise.all([
        getWorkRevisionComparison(workId, targetRevision, controller.signal),
        getWorkRevisionComparison(workId, baseRevision, controller.signal),
        import("./studio-revision-compare-worker-client"),
        import("./studio-creator-work-project"),
      ]);
      if (!requestIsCurrent()) return;
      if (targetDetail.revision !== targetRevision || baseDetail.revision !== baseRevision) {
        throw new Error(panelStatusText("studio.panelStatus.checkpoint.revisionMismatch", "요청한 버전과 서버가 반환한 버전이 달라 비교를 중단했어요."));
      }
      const comparison = await runStudioRevisionComparison(
        {
          targetRevision, baseRevision,
          targetSnapshot: await prepareStudioCreatorWorkSnapshot(targetDetail.snapshot, workId, controller.signal),
          baseSnapshot: await prepareStudioCreatorWorkSnapshot(baseDetail.snapshot, workId, controller.signal),
          localProject,
        },
        { executionBackend: "worker", signal: controller.signal }
      );
      if (!requestIsCurrent()) return;
      if (getCurrentProjectGeneration() !== projectGeneration) {
        throw new Error("비교 중 편집본이 변경됐어요. 최신 상태로 다시 비교해 주세요.");
      }
      comparisonProjectGenerationRef.current = projectGeneration;
      setComparisonProject(localProject);
      setServerComparison(comparison);
    } catch (cause) {
      const shouldReport = requestScopeIsCurrent();
      const requestWasAborted = controller.signal.aborted;
      controller.abort();
      if (!shouldReport) return;
      if (cause instanceof Error && cause.name === "AbortError" && requestWasAborted) return;
      setComparisonError(resolveStudioRevisionCompareErrorFromCause(cause) ?? (cause instanceof Error ? cause.message : panelStatusText("studio.panelStatus.checkpoint.compareFailed", "서버 버전을 비교하지 못했어요.")));
    } finally {
      if (comparisonAbortRef.current === controller) comparisonAbortRef.current = null;
      // 실패 시 sibling fetch/Worker를 취소하기 위해 catch에서 abort하더라도, 여전히 같은
      // 요청/작품/기준 revision이면 로딩은 반드시 끝낸다. superseded 요청만 새 스피너를 건드리지 않는다.
      if (requestScopeIsCurrent()) setComparisonLoading(false);
    }
  }

  async function confirmServerRevisionRestore() {
    if (
      !selectedServerRevision || !serverComparison || !comparisonProject ||
      !serverCurrentRevision || !getCurrentProject || !getCurrentProjectGeneration ||
      !onRestoreServer || serverRestoreBusy
    ) return;

    setShowServerRestoreError(false);
    setComparisonError(null);
    try {
      if (getCurrentProjectGeneration() !== comparisonProjectGenerationRef.current) {
        setConfirmingServerRestore(false);
        setComparisonError("변경 검토 후 편집본이 달라졌어요. 최신 상태로 다시 비교한 뒤 복원해 주세요.");
        return;
      }
      if (serverCurrentRevision !== serverComparison.baseRevision) {
        setConfirmingServerRestore(false);
        setComparisonError("서버 저장 버전이 비교 후 변경됐어요. 목록을 새로고침하고 다시 검토해 주세요.");
        return;
      }
      setServerRestoreBusy(true);
      const restored = await onRestoreServer(selectedServerRevision, serverComparison.baseRevision);
      if (restored) {
        resetServerComparison();
      } else {
        setShowServerRestoreError(true);
        setComparisonError(panelStatusText("studio.panelStatus.checkpoint.restoreFailedWithGuide", "서버 버전을 복원하지 못했어요. 아래 안내를 확인하고 다시 비교해 주세요."));
      }
    } catch (cause) {
      setShowServerRestoreError(true);
      setComparisonError(cause instanceof Error ? cause.message : panelStatusText("studio.panelStatus.checkpoint.restoreFailed", "서버 버전을 복원하지 못했어요."));
    } finally {
      setServerRestoreBusy(false);
    }
  }

  const localComparison = useMemo(() => {
    if (visibleTab !== "local" || !comparedLocalCheckpointId || checkpoints.length < 2) return null;
    const target = checkpoints.find((item) => item.id === comparedLocalCheckpointId);
    return target ? buildLocalCheckpointComparison(checkpoints, target) : null;
  }, [checkpoints, comparedLocalCheckpointId, visibleTab]);

  if (!open || typeof document === "undefined") return null;
  const visibleError = visibleTab === "server" ? serverError : error;
  const renderErrorAlert = (message: string | null) => message ? (
    <p role="alert" className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-xs leading-relaxed text-bad">
      <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
      {message}
    </p>
  ) : null;
  const comparisonVisible = (visibleTab === "server" && selectedServerRevision !== null) || localComparison !== null;
  const pageLabels = serverComparison?.pageLabels ?? (comparisonProject ? projectPageLabels(comparisonProject) : {});
  const mergedResumeLabels = { ...extractProjectPageLabels(checkpoints[0]?.payload), ...resumePageLabels };
  const hasResumeSource = Boolean(getCurrentProject || Object.keys(mergedResumeLabels).length > 0);
  const resumePageExists = Boolean(sessionResume && Object.prototype.hasOwnProperty.call(mergedResumeLabels, sessionResume.lastPageId));
  const hasSavedScroll = sessionResume?.scrollLeft !== undefined && sessionResume?.scrollTop !== undefined;
  const hasLiveViewport = typeof document !== "undefined" && Boolean(document.querySelector("[data-studio-canvas-viewport]"));
  const canRestoreResume = Boolean(sessionResume && ((onNavigateServerChange && resumePageExists) || (hasLiveViewport && hasSavedScroll)));
  const restoreResumeUnavailableReason = canRestoreResume ? null : "현재 열린 원고에서 이동할 컷이나 스크롤 위치가 없어요.";

  function applyViewportScroll(target: StudioSessionResumeState): boolean {
    if (target.scrollLeft === undefined || target.scrollTop === undefined || typeof document === "undefined") return false;
    const viewport = document.querySelector<HTMLElement>("[data-studio-canvas-viewport]");
    if (!viewport) return false;
    viewport.scrollLeft = target.scrollLeft;
    viewport.scrollTop = target.scrollTop;
    return true;
  }
  function handleSaveResume() {
    const project = safeReadProject(getCurrentProject, checkpoints[0]?.payload);
    const input: StudioSessionResumeInput | null = buildStudioSessionResumeFromProject(resumeWorkKey, project, sessionResume, readViewportScroll());
    if (!input) { setResumeNotice("no-page"); return; }
    const saved = writeStudioSessionResume(input);
    if (!saved) { setResumeNotice("save-failed"); return; }
    setSessionResume(saved); setResumePageLabels(extractProjectPageLabels(project)); setResumeNotice("saved");
  }
  function handleRestoreResume(target: StudioSessionResumeState) {
    const labels = { ...extractProjectPageLabels(safeReadProject(getCurrentProject, checkpoints[0]?.payload)), ...resumePageLabels };
    if (onNavigateServerChange && Object.prototype.hasOwnProperty.call(labels, target.lastPageId)) {
      onNavigateServerChange({ pageId: target.lastPageId });
      if (target.scrollLeft !== undefined && target.scrollTop !== undefined && typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => { applyViewportScroll(target); });
      }
      onClose(); return;
    }
    setResumeNotice(applyViewportScroll(target) ? "scroll-restored" : "missing-cut");
  }
  function handleReviewServerFrame(target: StudioFilmstripServerRevision) {
    const found = serverRevisions.find((item) => item.revision === target.revision);
    if (found) void reviewServerRevision(found);
  }
  function handleClearResume() {
    clearStudioSessionResume(resumeWorkKey); setSessionResume(null); setResumeNotice("cleared");
  }

  // 협업 워크벤치 비교 쌍: 서버 저장 버전과 로컬 체크포인트를 버전 카드로 묶는다.
  const collabVersions: readonly CompareVersion[] = [
    ...serverRevisions.map((rev) => ({ id: `server-r${rev.revision}`, label: `서버 저장 #${rev.revision}`, note: rev.restoredFromRevision !== null ? `저장 #${rev.restoredFromRevision}에서 복원된 기록` : "서버 저장 기록" })),
    ...checkpoints.map((cp) => ({ id: `local-${cp.id}`, label: cp.name, note: "이 기기에 저장된 기록" })),
  ];
  const collabPlaceholder: CompareVersion = { id: "collab-empty", label: "비교할 버전이 없어요", note: "저장 기록을 하나 이상 만들면 두 버전을 나란히 비교할 수 있어요." };
  const collabPair = { left: collabVersions[0] ?? collabPlaceholder, right: collabVersions[1] ?? collabPlaceholder };

  const modal = (
    <div
      data-studio-checkpoint-overlay=""
      role="dialog"
      aria-modal="true"
      aria-labelledby={dialogTitleId}
      aria-describedby={dialogDescriptionId}
      className="fixed inset-0 z-[80] bg-[oklch(0.08_0.01_70/0.82)] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))] text-fg sm:p-4"
    >
      <div ref={dialogRef} tabIndex={-1} className="mx-auto flex h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
        <header className="flex shrink-0 items-start gap-3 border-b border-line px-4 py-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <History size={18} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={dialogTitleId} className="text-base font-bold tracking-tight text-fg">저장 기록</h2>
            <p id={dialogDescriptionId} className="mt-0.5 text-xs leading-relaxed text-fg-3">
              지금 그림을 남겨 두거나 이전 시점을 안전하게 검토·복원할 수 있어요. 이 기기 보관본과 계정 서버 버전을 나눠서 보여 드려요.
            </p>
          </div>
          <button ref={closeButtonRef} type="button" onClick={() => { if (!interactionLocked) onClose(); }} disabled={interactionLocked} aria-label="저장 기록 닫기"
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-3 hover:bg-raised hover:text-fg disabled:cursor-wait disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <X size={15} aria-hidden />
          </button>
        </header>

        <div id={tabListId} role="tablist" aria-label="버전 저장 위치" className="grid shrink-0 grid-cols-3 gap-1 border-b border-line bg-card/25 p-2">
          <button ref={localTabRef} type="button" role="tab" aria-selected={visibleTab === "local"} aria-controls={`${tabListId}-local-panel`} tabIndex={visibleTab === "local" ? 0 : -1} disabled={interactionLocked} onKeyDown={handleTabKeyDown} onClick={() => activateTab("local")}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition-colors ${visibleTab === "local" ? "bg-panel text-fg shadow-sm" : "text-fg-3 hover:bg-raised"}`}>
            <HardDrive size={15} aria-hidden /> 이 기기에 저장 {checkpoints.length}
          </button>
          <button ref={serverTabRef} type="button" role="tab" aria-selected={visibleTab === "server"} aria-controls={`${tabListId}-server-panel`} aria-disabled={!serverAvailable} tabIndex={visibleTab === "server" ? 0 : -1} disabled={!serverAvailable || interactionLocked} onKeyDown={handleTabKeyDown} onClick={() => activateTab("server")}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${visibleTab === "server" ? "bg-panel text-fg shadow-sm" : "text-fg-3 hover:bg-raised"}`}>
            <Cloud size={15} aria-hidden /> 계정의 저장 기록 {serverRevisions.length}
          </button>
          <button ref={collabTabRef} type="button" role="tab" aria-selected={visibleTab === "collab"} aria-controls={`${tabListId}-collab-panel`} tabIndex={visibleTab === "collab" ? 0 : -1} disabled={interactionLocked} onKeyDown={handleTabKeyDown} onClick={() => activateTab("collab")}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition-colors ${visibleTab === "collab" ? "bg-panel text-fg shadow-sm" : "text-fg-3 hover:bg-raised"}`}>
            <Users size={15} aria-hidden /> 협업 워크벤치
          </button>
        </div>

        <div data-testid="checkpoint-status-strip" className="shrink-0 border-b border-line bg-card/35 px-4 py-2.5 text-xs leading-relaxed">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2.5 py-0.5 font-semibold text-fg-2">
              <HardDrive size={12} aria-hidden /> 이 기기 보관 {checkpoints.length}/{STUDIO_CHECKPOINT_LIMIT}개
            </span>
            {localAtCapacity ? (
              <span className="rounded-full border border-warn/35 bg-warn/10 px-2.5 py-0.5 font-semibold text-warn">
                한도 도달 · 새 저장 시 가장 오래된 기록 자동 정리
              </span>
            ) : null}
            {serverAvailable ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-good/30 bg-good-soft/35 px-2.5 py-0.5 font-semibold tabular-nums text-good">
                <Cloud size={12} aria-hidden /> 현재 서버 기준 #{serverCurrentRevision}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-2.5 py-0.5 font-semibold text-fg-3">
                <Cloud size={12} aria-hidden /> 계정 버전 미연결 (로그인·서버 저장 후 사용)
              </span>
            )}
            {interactionLocked ? (
              <span role="status" className="inline-flex items-center gap-1 rounded-full border border-warn/35 bg-warn/10 px-2.5 py-0.5 font-semibold text-warn">
                <Lock size={11} aria-hidden /> 복원 적용 중 · 안전을 위해 닫기·탭 이동 잠금
              </span>
            ) : null}
          </div>
          {!comparisonVisible ? (
            <p className="mt-1.5 flex items-start gap-1.5 text-fg-3" data-testid="checkpoint-mode-guide">
              <ShieldCheck size={13} className="mt-0.5 shrink-0 text-accent" aria-hidden />
              <span>{modeGuideCopy(visibleTab)}</span>
            </p>
          ) : null}
        </div>

        {visibleTab === "server" && selectedServerRevision ? (
          <div id={`${tabListId}-server-panel`} role="tabpanel" aria-label={`서버 저장 #${selectedServerRevision.revision} 변경 검토`} className="flex min-h-0 flex-1 flex-col">
            <StudioRevisionCompareView targetRevision={selectedServerRevision.revision} baseRevision={serverComparison?.baseRevision ?? serverCurrentRevision ?? 1}
              comparison={serverComparison} loading={comparisonLoading} error={showServerRestoreError ? (serverError ?? comparisonError) : comparisonError}
              restoring={serverRestoreBusy || serverLoading} confirmingRestore={confirmingServerRestore} pageLabels={pageLabels}
              canNavigateChange={(change) => Boolean(comparisonProject && canNavigateStudioRevisionChange(comparisonProject, change))}
              onBack={resetServerComparison} onRetry={() => void reviewServerRevision(selectedServerRevision)}
              onRequestRestore={() => setConfirmingServerRestore(true)} onCancelRestore={() => setConfirmingServerRestore(false)}
              onConfirmRestore={() => void confirmServerRevisionRestore()}
              onNavigateChange={onNavigateServerChange ? (location) => { if (interactionLocked) return; onNavigateServerChange(location); onClose(); } : undefined} />
          </div>
        ) : localComparison ? (
          <div id={`${tabListId}-local-panel`} role="tabpanel" aria-label={formatI18nTemplate(bt("{name} 구조 비교", "{name} layout comparison"), { name: localComparison.target.name })} className="flex min-h-0 flex-1 flex-col">
            {renderErrorAlert(error)}
            <StudioRevisionCompareView compareMode="checkpoint" targetRevision={localComparison.targetOrder} baseRevision={localComparison.baselineOrder}
              comparison={localComparison.comparison} visualCompare={localComparison.visualCompare} textDiffEntries={localComparison.textDiffEntries}
              pageLabels={localComparison.comparison.pageLabels} loading={false} error={null} restoring={interactionLocked} confirmingRestore={false}
              headerSubtitle={formatI18nTemplate(bt("기준: {baseline} ↔ 선택: {target}", "Base: {baseline} ↔ Selected: {target}"), { baseline: localComparison.baseline.name, target: localComparison.target.name })}
              backButtonLabel={bt("저장 기록 목록으로 돌아가기", "Back to checkpoints")} restoreButtonLabel={bt("이 시점 복원", "Restore checkpoint")}
              restoreFooterNote={bt("복원을 누르면 선택한 저장 시점을 불러올지 확인 창이 열려요.", "Clicking restore opens a confirmation dialog for the selected checkpoint.")} allowRestoreWithoutDiff
              onBack={() => setComparedLocalCheckpointId(null)} onRetry={() => setComparedLocalCheckpointId(localComparison.target.id)}
              onRequestRestore={() => onRestore(localComparison.target)} onCancelRestore={() => setComparedLocalCheckpointId(null)}
              onConfirmRestore={() => onRestore(localComparison.target)} />
          </div>
        ) : visibleTab === "collab" ? (
          <div id={`${tabListId}-collab-panel`} role="tabpanel" aria-label="협업 워크벤치" className="flex min-h-0 flex-1 flex-col">
            <StudioCollabWorkbench comparePair={collabPair} availableVersions={collabVersions} />
          </div>
        ) : (
        <div
          id={`${tabListId}-${visibleTab}-panel`}
          role="tabpanel"
          aria-label={visibleTab === "local" ? "이 기기의 저장 기록" : "계정의 저장 기록"}
          className="flex min-h-0 flex-1 flex-col"
        >
        {visibleTab === "local" ? <form
          className="flex shrink-0 flex-wrap gap-2 border-b border-line bg-card/35 px-4 py-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (interactionLocked) return;
            if (localAtCapacity && !confirmingCapacityCreate) {
              setConfirmingCapacityCreate(true);
              return;
            }
            const normalized = name.trim() || "이름 없는 저장 기록";
            onCreate(normalized);
            setName("");
            setConfirmingCapacityCreate(false);
          }}
        >
          <div className="min-w-[12rem] flex-1">
            <label htmlFor={checkpointNameInputId} className="block text-xs font-semibold text-fg-2">기록 이름 (선택)</label>
            <input
              id={checkpointNameInputId}
              value={name}
              disabled={interactionLocked}
              onChange={(event) => setName(event.target.value.slice(0, 80))}
              maxLength={80}
              placeholder="예: 1화 대사 수정 전"
              className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg outline-none placeholder:text-fg-3 focus:border-accent"
            />
          </div>
          <button
            type="submit"
            disabled={interactionLocked}
            className="mt-auto inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-4 text-xs font-semibold text-on-accent hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            <BookmarkPlus size={14} aria-hidden /> {localAtCapacity && confirmingCapacityCreate ? "가장 오래된 기록 삭제하고 저장" : "지금 상태 저장"}
          </button>
          {localAtCapacity && confirmingCapacityCreate && checkpoints.length > 0 ? (
            <p role="status" className="w-full rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-fg">
              저장하면 가장 오래된 기록 ‘{checkpoints[checkpoints.length - 1]!.name}’({checkpointDate(checkpoints[checkpoints.length - 1]!.createdAt)})
              {checkpointSnapshotMeta(checkpoints[checkpoints.length - 1]!).autoPreRestore ? " — 복원 전 자동 보관본이에요 —" : ""}{resolveJosa("이(가)", checkpoints[checkpoints.length - 1]!.name)} 영구 삭제돼요.
              확정하려면 버튼을 한 번 더 눌러 주세요.
            </p>
          ) : null}
        </form> : null}

        {renderErrorAlert(visibleError)}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <StudioHistoryFilmstripBar mode={visibleTab === "server" ? "server" : "local"} interactionLocked={interactionLocked}
            checkpoints={checkpoints} selectedCheckpointId={selectedLocalFrameId} onSelectCheckpointId={setSelectedLocalFrameId} onRestoreCheckpoint={onRestore}
            onCompareCheckpoint={checkpoints.length >= 2 ? (checkpoint) => { setSelectedLocalFrameId(checkpoint.id); setComparedLocalCheckpointId(checkpoint.id); } : undefined}
            serverRevisions={serverRevisions} serverCurrentRevision={serverCurrentRevision} selectedServerRevisionNumber={selectedServerFrameRev}
            onSelectServerRevisionNumber={setSelectedServerFrameRev} onReviewServerRevision={handleReviewServerFrame}
            resumeState={sessionResume} resumePageLabel={sessionResume ? (mergedResumeLabels[sessionResume.lastPageId] ?? null) : null} resumeNotice={resumeNotice}
            canSaveResume={hasResumeSource} canRestoreResume={canRestoreResume} restoreResumeUnavailableReason={restoreResumeUnavailableReason}
            onSaveResume={handleSaveResume} onRestoreResume={handleRestoreResume} onClearResume={handleClearResume} />
          {visibleTab === "local" ? (checkpoints.length === 0 ? (
            <div className="grid min-h-48 place-items-center rounded-xl border border-dashed border-line bg-card/30 px-4 text-center">
              <div>
                <History size={24} className="mx-auto text-fg-3" aria-hidden />
                <p className="mt-2 text-sm font-semibold text-fg-2">{panelStatusText("studio.panelStatus.checkpoint.localEmpty", "아직 저장한 기록이 없어요")}</p>
                <p className="mt-1 text-xs text-fg-3">큰 편집이나 AI 적용 전에 하나 만들어 두면 확인 창을 거쳐 언제든 되돌릴 수 있어요.</p>
              </div>
            </div>
          ) : (
            <ol className="space-y-2" aria-label="저장된 그림 기록">
              {checkpoints.map((checkpoint, index) => {
                const meta = checkpointSnapshotMeta(checkpoint);
                return (
                  <li key={checkpoint.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card/55 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-fg">
                        <span className="truncate">{checkpoint.name}</span>
                        {index === 0 ? <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">최신 저장</span> : null}
                        {meta.autoPreRestore ? <span className="rounded-full bg-good-soft px-2 py-0.5 text-xs font-semibold text-good">복원 전 자동 보관</span> : null}
                        {meta.pageCount !== null ? (
                          <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-medium tabular-nums text-fg-3">
                            페이지 {meta.pageCount.toLocaleString("ko-KR")}개
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-fg-3">
                        <time dateTime={checkpoint.createdAt}>{checkpointDate(checkpoint.createdAt)}</time>
                        <span aria-hidden>·</span>
                        <span>복원 시 확인 창 열림 · 삭제는 영구 제거</span>
                      </p>
                    </div>
                    <button type="button" disabled={interactionLocked} onClick={() => onRestore(checkpoint)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/35 bg-accent-soft/25 px-3 text-xs font-semibold text-accent hover:bg-accent-soft/45 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      <RotateCcw size={12} aria-hidden /> 이 시점 복원
                    </button>
                    <button type="button" disabled={interactionLocked} onClick={() => onDelete(checkpoint)} aria-label={`${checkpoint.name} 저장 기록 삭제`}
                      className="grid size-11 place-items-center rounded-lg border border-line text-fg-3 hover:border-bad/45 hover:bg-bad/10 hover:text-bad disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bad">
                      <Trash2 size={13} aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ol>
          )) : (
            <div>
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card/45 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold tabular-nums text-fg">현재 서버 저장 #{serverCurrentRevision}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                    저장할 때마다 자동으로 만들고, 목록에는 최신 20개까지 표시해요. 다른 창이 먼저 저장하면 덮어쓰지 않고 충돌을 알려요.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onReloadServer}
                  disabled={serverLoading || interactionLocked}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg-2 hover:bg-raised disabled:cursor-wait disabled:opacity-55"
                >
                  <RefreshCw size={13} className={serverLoading ? "animate-spin" : undefined} aria-hidden /> 새로고침
                </button>
              </div>
              {serverLoading && serverRevisions.length === 0 ? (
                <LoadingState variant="rows" rowCount={3} className="min-h-48 content-center" label={panelStatusText("studio.panelStatus.checkpoint.serverLoading", "서버 버전을 불러오는 중…")} />
              ) : serverRevisions.length === 0 ? (
                <div className="grid min-h-48 place-items-center rounded-xl border border-dashed border-line bg-card/30 px-4 text-center">
                  <div>
                    <Cloud size={24} className="mx-auto text-fg-3" aria-hidden />
                    <p className="mt-2 text-sm font-semibold text-fg-2">{panelStatusText("studio.panelStatus.checkpoint.serverEmpty", "아직 서버에 저장된 버전이 없어요")}</p>
                    <p className="mt-1 text-xs text-fg-3">로그인한 작품을 저장하면 서버 버전이 자동으로 기록돼요.</p>
                  </div>
                </div>
              ) : (
                <ol className="space-y-2" aria-label="계정의 저장 기록">
                  {serverRevisions.map((revision) => {
                    const current = revision.revision === serverCurrentRevision;
                    const stepNote = revisionStepSummary(revision.revision, serverCurrentRevision);
                    return (
                      <li key={revision.revision} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card/55 px-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold tabular-nums text-fg">
                            서버 저장 #{revision.revision}
                            {current ? <span className="rounded-full bg-good-soft px-2 py-0.5 text-xs text-good">현재</span> : null}
                            {stepNote ? <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg-3">{stepNote}</span> : null}
                            {revision.restoredFromRevision ? (
                              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">
                                저장 #{revision.restoredFromRevision}에서 복원
                              </span>
                            ) : null}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-fg-3">
                            <time dateTime={revision.createdAt}>{checkpointDate(revision.createdAt)}</time>
                            <span aria-hidden>·</span>
                            <span>{current ? "현재 열려 있는 서버 기준" : "읽기 전용 비교 후 복원 결정"}</span>
                          </p>
                        </div>
                        <button type="button" onClick={() => void reviewServerRevision(revision)} disabled={current || serverLoading || interactionLocked}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/35 bg-accent-soft/25 px-3 text-xs font-semibold text-accent hover:bg-accent-soft/45 disabled:cursor-not-allowed disabled:opacity-45">
                          <History size={12} aria-hidden /> {current ? "현재 버전" : "변경 검토"}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          )}
        </div>

        <p className="shrink-0 border-t border-line px-4 py-2 text-xs leading-relaxed text-fg-3">
          {visibleTab === "local"
            ? `이 기기에 저장한 기록은 기기를 바꾸면 따라오지 않으니 JSON이나 프로젝트 백업 파일도 함께 보관하세요. 최신 ${STUDIO_CHECKPOINT_LIMIT}개까지 저장해요.`
            : "서버 복원은 기존 기록을 덮어쓰지 않고 새 저장 버전으로 남아요. 목록과 내용은 작품 소유자만 볼 수 있어요."}
        </p>
        </div>
        )}
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
