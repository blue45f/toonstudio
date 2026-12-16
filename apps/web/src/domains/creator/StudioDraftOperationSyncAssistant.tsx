import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import {
  ArrowLeftRight,
  CloudOff,
  Database,
  Download,
  History,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { StudioOfflineConflictResolution } from "./offline/branch-merge/StudioOfflineConflictResolution";

import {
  resolveStudioDraftOperationSyncAssistant,
  type StudioDraftOperationSyncAction,
  type StudioDraftOperationSyncTone,
} from "./studio-draft-operation-sync-assistant-model";
import { useStudioLiveCollaboration } from "./live/studio-live-collaboration-context";
import { formatStudioLiveLastAck } from "./live/studio-live-sync-safety";
import {
  useStudioMenubarPopoverPosition,
  useStudioMenubarStatusSlot,
} from "./studio-shell/studio-menubar-status-slot";

import { cn } from "@/shared/lib/utils";

export interface StudioDraftOperationSyncAssistantProps {
  readonly serverRevision: number | null;
  readonly hasServerDocument: boolean;
  readonly localCheckpointCount: number;
  readonly localRole: "leader" | "follower" | null;
  readonly collaborationSyncPending: boolean;
  readonly hydrated: boolean;
  readonly hydrationFailed: boolean;
  readonly saving: boolean;
  readonly mobileImmersive?: boolean;
  readonly canvasOnlyMode?: boolean;
  readonly onOpenVersions: () => void;
  readonly onExportBackup: () => unknown;
}

const TONE_CLASS: Readonly<Record<StudioDraftOperationSyncTone, string>> = {
  success: "border-accent/35 bg-accent-soft/25 text-accent",
  progress: "border-cool/30 bg-cool/10 text-cool",
  warning: "border-warning/40 bg-warning-soft/25 text-warning",
  danger: "border-danger/40 bg-danger-soft/25 text-danger",
  neutral: "border-line bg-card/95 text-fg-2",
};

const TRIGGER_CLASS = "flex min-h-11 items-center gap-2 rounded-full border text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const FLOATING_TRIGGER_CLASS = "max-w-[min(19rem,calc(100vw-1.5rem))] px-3 py-2 shadow-md";
/** 상단 바 칩: 폭은 상태가 아니라 자리 규칙이 정한다(아래 INLINE_WIDE_CLASS와 함께 고정 폭). */
const INLINE_TRIGGER_CLASS = "relative w-11 shrink-0 justify-center px-2.5 hover:brightness-110";
/**
 * 라벨이 보이는 폭 구간에서의 고정 너비. 진행·정상 상태는 2xl부터, 경고·위험은 xl부터
 * 문구가 보이므로(라벨 sr-only 규칙과 같은 경계) 그 구간에서는 내용 길이가 아니라
 * 이 너비가 칩 폭을 정한다 — 동기화 전이로 메뉴바가 밀리지 않게 하기 위함이다.
 */
const INLINE_WIDE_CLASS = {
  urgent: "xl:w-44",
  calm: "2xl:w-44",
} as const;
const DIALOG_CLASS = "w-[min(34rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel/95 p-4 text-fg shadow-2xl backdrop-blur-xl [scrollbar-gutter:stable]";
/** 클릭·스트로크 직후 650ms 안에 끝나는 정상 동기화는 깜빡임을 막기 위해 진행 칩 노출을 지연한다. */
export const TRANSIENT_SYNC_PROGRESS_HOLD_MS = 650;

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim().slice(0, 500);
  if (typeof error === "string" && error.trim()) return error.trim().slice(0, 500);
  return r3c07StatusText("studio.panelStatus.r3c07.draftSync.syncFailed", "동기화 작업을 완료하지 못했어요.");
}

function safeCount(value: number): number {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function StatusIcon({ tone, className }: { tone: StudioDraftOperationSyncTone; className?: string }) {
  if (tone === "danger") return <ShieldAlert aria-hidden className={className} />;
  if (tone === "warning") return <CloudOff aria-hidden className={className} />;
  if (tone === "progress") {
    return <Loader2 aria-hidden className={cn(className, "animate-spin motion-reduce:animate-none")} />;
  }
  if (tone === "success") return <ShieldCheck aria-hidden className={className} />;
  return <ArrowLeftRight aria-hidden className={className} />;
}

function SummaryCard({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: string;
}) {
  return (
    <section className="rounded-xl border border-line bg-card/70 p-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 shrink-0 text-fg-3" aria-hidden>{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-fg-3">{label}</p>
          <p className="mt-1 text-xs font-semibold leading-relaxed text-fg-2">{value}</p>
        </div>
      </div>
    </section>
  );
}

function ActionIcon({ action, busy }: { action: StudioDraftOperationSyncAction; busy: boolean }) {
  if (busy) return <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />;
  if (action === "export-recovery") return <Download className="h-4 w-4" aria-hidden />;
  if (action === "versions") return <History className="h-4 w-4" aria-hidden />;
  return <RefreshCw className="h-4 w-4" aria-hidden />;
}

export function StudioDraftOperationSyncAssistant({
  serverRevision,
  hasServerDocument,
  localCheckpointCount,
  localRole,
  collaborationSyncPending,
  hydrated,
  hydrationFailed,
  saving,
  mobileImmersive = false,
  canvasOnlyMode = false,
  onOpenVersions,
  onExportBackup,
}: StudioDraftOperationSyncAssistantProps) {
  useBilingualI18nRevision();
  const live = useStudioLiveCollaboration();
  const [open, setOpen] = useState(false);
  const conflictReviewOpenRef = useRef(false);
  const [busyAction, setBusyAction] = useState<StudioDraftOperationSyncAction | "backup">(null);
  // 렌더링 전 연속 클릭도 같은 내보내기 작업으로 합친다.
  const exportInFlight = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const dialogId = useId();
  const liveContextAvailable = Boolean(
    live.room
    || live.mode
    || live.availability !== "idle"
    || live.sync.operationSyncReady
    || live.sync.pendingCount > 0
  );
  const offlineConflictCount = live.offlineBranch?.conflicts.length ?? 0;
  const rawModel = resolveStudioDraftOperationSyncAssistant({
    liveContextAvailable,
    syncPhase: live.sync.phase,
    pendingCount: live.sync.pendingCount,
    offlinePendingCount: live.offlineBranch?.pendingOperations ?? 0,
    offlineConflictCount,
    persistenceDurability: live.sync.persistenceDurability,
    editsDurablyProtected: live.sync.editsDurablyProtected,
    mode: live.sync.mode,
    collaborationSyncPending,
    recoveryUpdateCount: live.recovery?.updateCount ?? 0,
    recoveryExportAvailable: live.recovery?.exportAvailable ?? false,
    recoveryExported: live.recovery?.exported ?? false,
    localCheckpointCount,
    localRole,
    serverRevision,
    hasServerDocument,
    hydrated,
    hydrationFailed,
    saving,
  });
  // 정상 동기화 완료 상태에서 짧은 클릭·스트로크로 일시적 "1개 변경 동기화 중"이
  // 들어왔다 650ms 안에 끝나면 UI 깜빡임을 억제한다. 경고·위험·복구·초기 마운트 진행은 즉시 노출한다.
  const isTransientProgress = rawModel.tone === "progress" && live.sync.phase !== "repairing";
  const [hasBeenCalm, setHasBeenCalm] = useState(() => rawModel.tone === "success");
  const [holdElapsed, setHoldElapsed] = useState(false);

  useEffect(() => {
    if (rawModel.tone === "success") {
      setHasBeenCalm(true);
      setHoldElapsed(false);
      return;
    }
    if (!isTransientProgress) {
      setHoldElapsed(false);
      return;
    }
    if (!hasBeenCalm || open) {
      setHoldElapsed(true);
      return;
    }
    setHoldElapsed(false);
    const timer = window.setTimeout(() => setHoldElapsed(true), TRANSIENT_SYNC_PROGRESS_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [hasBeenCalm, isTransientProgress, open, rawModel.tone]);

  const suppressTransientFlicker = isTransientProgress && hasBeenCalm && !holdElapsed && !open;
  const model = suppressTransientFlicker
    ? resolveStudioDraftOperationSyncAssistant({
      liveContextAvailable,
      syncPhase: "synced",
      pendingCount: 0,
      offlinePendingCount: 0,
      offlineConflictCount: 0,
      persistenceDurability: live.sync.persistenceDurability,
      editsDurablyProtected: live.sync.editsDurablyProtected,
      mode: live.sync.mode,
      collaborationSyncPending: false,
      recoveryUpdateCount: 0,
      recoveryExportAvailable: false,
      recoveryExported: false,
      localCheckpointCount,
      localRole,
      serverRevision,
      hasServerDocument,
      hydrated,
      hydrationFailed,
      saving,
    })
    : rawModel;
  const anchorAtBottom = mobileImmersive || canvasOnlyMode;
  // 데스크톱 메뉴바가 자리를 내주면 저장 상태 옆 상단 바 칩으로 그린다.
  const menubarSlot = useStudioMenubarStatusSlot("sync");
  const inline = menubarSlot !== null && !anchorAtBottom;
  const popoverPosition = useStudioMenubarPopoverPosition(triggerRef, inline && open);
  const dialogVisible = open && (!inline || popoverPosition !== null);
  const urgent = model.tone === "warning" || model.tone === "danger";
  const pendingCount = suppressTransientFlicker ? 0 : safeCount(live.sync.pendingCount);
  const lastAckLabel = liveContextAvailable
    ? live.sync.mode === "local"
      ? "이 기기 탭 연결"
      : formatStudioLiveLastAck(live.sync.lastAckAt)
    : "실시간 연결 대기";

  const runExport = useCallback(async (action: "backup" | "export-recovery") => {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    setBusyAction(action);
    setActionError(null);
    try {
      if (action === "backup") await onExportBackup();
      else await live.exportRecovery();
    } catch (error) {
      setActionError(errorMessage(error));
      setOpen(true);
    } finally {
      exportInFlight.current = false;
      setBusyAction(null);
    }
  }, [live, onExportBackup]);

  const runPrimaryAction = useCallback(async () => {
    if (!model.primaryAction || exportInFlight.current) return;
    setActionError(null);
    if (model.primaryAction === "retry") {
      live.retryServer();
      setOpen(true);
      return;
    }
    if (model.primaryAction === "versions") {
      setOpen(false);
      onOpenVersions();
      return;
    }
    await runExport("export-recovery");
  }, [live, model.primaryAction, onOpenVersions, runExport]);

  useEffect(() => {
    // 열린 창에 뒤늦게 도착한 충돌도 선택 완료 안내를 확인할 때까지 유지한다.
    if (open && offlineConflictCount > 0) conflictReviewOpenRef.current = true;
    if (model.visible || (open && ((inline && liveContextAvailable) || conflictReviewOpenRef.current))) return;
    setOpen(false);
    setActionError(null);
  }, [inline, liveContextAvailable, model.visible, offlineConflictCount, open]);

  const offlineScopeKey = live.offlineBranch
    ? `${live.offlineBranch.workId}:${live.offlineBranch.generation}` : null;
  const previousOfflineScopeRef = useRef(offlineScopeKey);
  useEffect(() => {
    if (previousOfflineScopeRef.current === offlineScopeKey) return;
    previousOfflineScopeRef.current = offlineScopeKey;
    conflictReviewOpenRef.current = false;
    setOpen(false);
    setActionError(null);
  }, [offlineScopeKey]);

  useEffect(() => {
    // 상단 바 배치에서는 좌표를 잰 뒤에 대화상자가 생기므로, 실제로 보일 때 포커스를 옮긴다.
    if (dialogVisible) dialogRef.current?.focus({ preventScroll: true });
  }, [dialogVisible]);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (dialogRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      conflictReviewOpenRef.current = false;
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // 메뉴바 배치에서는 동기화가 끝난 차분한 상태에서도 칩이 같은 자리에 남는다. 동기화
  // 사이클마다 칩이 나타났다 사라지면 그 폭만큼 메뉴바 전체가 밀리는 레이아웃 시프트가
  // 된다. 부유 배치는 기존처럼 주의를 끌 일이 있을 때만 나타나고, 라이브 맥락이 아예
  // 없으면(연결 전) 보여줄 동기화 상태 자체가 없다. 게스트·로컬 전용 세션에서 대기 연산이
  // 0건이고 오류가 없을 때는 우하단 부유 스피너 알약을 띄우지 않는다.
  const guestLocalIdleSpinner =
    !inline
    && !open
    && !urgent
    && model.tone === "progress"
    && live.sync.pendingCount === 0
    && (live.offlineBranch?.pendingOperations ?? 0) === 0
    && offlineConflictCount === 0
    && (live.recovery?.updateCount ?? 0) === 0
    && (!hasServerDocument || live.sync.mode === "local")
    && live.sync.phase !== "repairing";
  const showInlineCalm = inline && liveContextAvailable;
  if ((!model.visible || guestLocalIdleSpinner) && !showInlineCalm && !(open && conflictReviewOpenRef.current)) return null;

  const liveRegion = (
    <span
      className="sr-only"
      role={model.tone === "danger" ? "alert" : "status"}
      aria-live={model.tone === "danger" ? "assertive" : "polite"}
    >
      {model.ariaLiveMessage}
    </span>
  );
  const compactFloatingProgress = !inline && !urgent && model.tone === "progress" && pendingCount === 0 && !open;
  const trigger = (
    <button
      ref={triggerRef}
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? dialogId : undefined}
      aria-label={`동기화 상태: ${model.compactLabel}`}
      title={model.compactLabel}
      onClick={() => {
        const next = !open;
        conflictReviewOpenRef.current = next && (live.offlineBranch?.conflicts.length ?? 0) > 0;
        setOpen(next);
      }}
      data-studio-operation-sync-trigger={inline ? "menubar" : "floating"}
      data-sync-tone={model.tone}
      className={cn(
        TRIGGER_CLASS,
        inline
          ? cn(INLINE_TRIGGER_CLASS, INLINE_WIDE_CLASS[urgent ? "urgent" : "calm"])
          : compactFloatingProgress
            ? "w-11 justify-center px-0 shadow-md"
            : FLOATING_TRIGGER_CLASS,
        TONE_CLASS[model.tone],
        !inline && "bg-panel",
      )}
    >
      <StatusIcon tone={model.tone} className="h-4 w-4 shrink-0" />
      <span className={cn(
        "truncate whitespace-nowrap",
        !inline && !compactFloatingProgress && "text-fg",
        compactFloatingProgress && "sr-only",
        inline && (urgent ? "max-xl:sr-only" : "max-2xl:sr-only"),
      )}>
        {model.compactLabel}
      </span>
      {pendingCount > 0 ? (
        <span
          className={cn(
            "rounded-full border border-current/20 px-1.5 py-0.5 text-xs tabular-nums opacity-85",
            // 상단 바에서는 개수 배지가 폭을 바꾸지 않게 칩 모서리에 겹쳐 얹는다.
            inline && "absolute -right-1.5 -top-1.5 z-10 bg-panel px-1 py-0 text-xs leading-4 opacity-100 shadow-sm",
          )}
        >
          {pendingCount.toLocaleString("ko-KR")}
        </span>
      ) : null}
    </button>
  );
  const dialog = dialogVisible ? (
        <div
          ref={dialogRef}
          id={dialogId}
          role="dialog"
          tabIndex={-1}
          aria-modal="false"
          aria-labelledby={`${dialogId}-title`}
          aria-describedby={`${dialogId}-description`}
          data-studio-operation-sync-dialog={inline ? "menubar" : "floating"}
          className={cn(
            DIALOG_CLASS,
            inline
              ? "fixed z-[100] max-h-[min(76dvh,calc(100dvh-5rem))]"
              : cn(
                "absolute right-0 max-h-[min(76dvh,calc(100dvh-var(--studio-sync-offset)-4.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))]",
                anchorAtBottom ? "bottom-full mb-2" : "top-full mt-2",
              ),
          )}
          style={inline && popoverPosition ? popoverPosition : undefined}
        >
          <div className="flex items-start gap-3">
            <div className={cn("mt-0.5 rounded-xl border p-2", TONE_CLASS[model.tone])}>
              <StatusIcon tone={model.tone} className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 id={`${dialogId}-title`} className="text-base font-bold">기기·서버 동기화</h2>
              <p className="mt-0.5 text-sm font-semibold leading-snug">{model.headline}</p>
              <p id={`${dialogId}-description`} className="mt-1 text-xs leading-relaxed text-fg-3">
                {model.detail}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                conflictReviewOpenRef.current = false;
                setOpen(false);
                triggerRef.current?.focus({ preventScroll: true });
              }}
              aria-label="기기·서버 동기화 닫기"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-fg-3 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <SummaryCard
              label="이 기기"
              icon={<Database className="h-4 w-4" />}
              value={model.deviceSummary}
            />
            <SummaryCard
              label="변경 흐름"
              icon={<ArrowLeftRight className="h-4 w-4" />}
              value={model.operationSummary}
            />
            <SummaryCard
              label="서버 원고"
              icon={<ShieldCheck className="h-4 w-4" />}
              value={model.serverSummary}
            />
          </div>

          <dl className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            <div className="rounded-xl border border-line bg-card/70 px-2 py-2.5">
              <dt className="text-xs font-medium text-fg-3">기기 복구 지점</dt>
              <dd className="mt-1 text-sm font-semibold tabular-nums">{safeCount(localCheckpointCount)}개</dd>
            </div>
            <div className="rounded-xl border border-line bg-card/70 px-2 py-2.5">
              <dt className="text-xs font-medium text-fg-3">서버 반영 대기</dt>
              <dd className="mt-1 text-sm font-semibold tabular-nums">{pendingCount}개</dd>
            </div>
            <div className="rounded-xl border border-line bg-card/70 px-2 py-2.5">
              <dt className="text-xs font-medium text-fg-3">마지막 서버 승인</dt>
              <dd className="mt-1 text-xs font-semibold tabular-nums">{lastAckLabel}</dd>
            </div>
            <div className="rounded-xl border border-line bg-card/70 px-2 py-2.5">
              <dt className="text-xs font-medium text-fg-3">서버 원고</dt>
              <dd className="mt-1 text-sm font-semibold tabular-nums">{serverRevision === null ? "—" : `저장 #${serverRevision}`}</dd>
            </div>
          </dl>

          {live.offlineBranch ? <StudioOfflineConflictResolution
            key={`${live.offlineBranch.workId}:${live.offlineBranch.generation}`}
            conflicts={live.offlineBranch.conflicts}
            resolve={live.resolveOfflineConflict}
          /> : null}

          {model.primaryAction && model.primaryActionLabel ? (
            <button
              type="button"
              onClick={() => void runPrimaryAction()}
              disabled={busyAction !== null}
              className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 text-sm font-semibold text-on-accent shadow-sm hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ActionIcon action={model.primaryAction} busy={busyAction !== null} />
              {busyAction === "export-recovery" ? "복구 파일 만드는 중" : model.primaryActionLabel}
            </button>
          ) : null}

          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenVersions();
              }}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs font-bold hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <History className="h-4 w-4" aria-hidden />
              버전·복구 확인
            </button>
            <button
              type="button"
              onClick={() => void runExport("backup")}
              aria-busy={busyAction === "backup"}
              disabled={!model.canExportBackup || busyAction !== null}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs font-bold hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busyAction === "backup"
                ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
                : <Download className="h-4 w-4" aria-hidden />}
              {busyAction === "backup" ? "백업 파일 만드는 중" : model.canExportBackup ? "프로젝트 백업" : "원고 로드 후 백업"}
            </button>
          </div>

          {actionError ? (
            <p role="alert" className="mt-3 rounded-xl border border-danger/40 bg-danger-soft/25 p-2.5 text-xs font-semibold leading-relaxed text-danger">
              {actionError}
            </p>
          ) : null}

          <p className="mt-3 text-xs leading-relaxed text-fg-3">
            기기 복구 저장, 변경 단위 서버 승인, 서버 원고 버전은 서로 다른 보호 단계예요. 충돌이나 권한 문제가 생기면 자동으로 덮어쓰지 않고 ‘버전·복구 확인’으로 안내해요.
          </p>
        </div>
  ) : null;

  if (inline) {
    return (
      <>
        {createPortal(
          <div
            data-studio-operation-sync-assistant
            data-studio-operation-sync-phase={live.sync.phase}
            data-studio-operation-sync-placement="menubar"
            className="relative flex shrink-0 items-center"
          >
            {liveRegion}
            {trigger}
          </div>,
          menubarSlot,
        )}
        {dialog ? createPortal(dialog, document.body) : null}
      </>
    );
  }

  return (
    <div
      data-studio-operation-sync-assistant
      data-studio-operation-sync-phase={live.sync.phase}
      data-studio-operation-sync-placement="floating"
      data-studio-operation-sync-bottom={anchorAtBottom || undefined}
      className={cn(
        "pointer-events-auto fixed right-[max(0.75rem,env(safe-area-inset-right))] lg:z-[58]",
        open ? "z-[58]" : "z-[51]",
        anchorAtBottom
          ? "bottom-[var(--studio-sync-bottom)] [--studio-sync-offset:var(--studio-sync-bottom)]"
          : "top-[calc(11rem+env(safe-area-inset-top))] [--studio-sync-offset:11rem]",
      )}
    >
      {liveRegion}
      {trigger}
      {dialog}
    </div>
  );
}
