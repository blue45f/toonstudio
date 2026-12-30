import {
  Activity,
  Cpu,
  Database,
  Gauge,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { formatStudioOpfsBytes } from "../wasm64/core-runtime/studio-opfs-filesystem";
import {
  useStudioMenubarPopoverPosition,
  useStudioMenubarStatusSlot,
} from "../studio-shell/studio-menubar-status-slot";
import {
  getSharedGpuResourceLeakTracker,
  type EnduranceHealthStatus,
  type GpuCacheReclaimResult,
  type GpuDeviceRecoveryStatus,
  type GpuResourceLeakTracker,
} from "./gpu-resource-leak-tracker";
import {
  getSharedHistoryOpfsSpillStore,
  type HistoryOpfsSpillStore,
} from "./history-opfs-spill-store";

export interface StudioEnduranceGuardChipProps {
  /** 주입하지 않으면 스튜디오 공용 GPU 추적기를 구독한다. */
  readonly tracker?: GpuResourceLeakTracker;
  /** 주입하지 않으면 스튜디오 공용 히스토리 OPFS 스필 저장소를 구독한다. */
  readonly historyStore?: HistoryOpfsSpillStore;
  /** 1클릭 GPU 캐시 회수 직후 호출되는 선택 콜백. */
  readonly onReclaimGpuCache?: (result: GpuCacheReclaimResult) => void;
  /** 테스트·호스트에서 초기 펼침 상태를 제어할 때 사용한다(기본값: 접힘). */
  readonly defaultOpen?: boolean;
  /** 캔버스만 보기: 정상이면 띄우지 않고, 이상이 있으면 아이콘 칩으로 배율 묶음 위에 띄운다. */
  readonly canvasOnlyMode?: boolean;
  /** 모바일 몰입 모드에서는 하단 안전 여백 위로 올려 조작 바와 겹치지 않게 한다. */
  readonly mobileImmersive?: boolean;
  readonly className?: string;
}

const STATUS_TONE_CLASS: Readonly<Record<EnduranceHealthStatus, string>> = {
  healthy: "border-line bg-panel text-fg-2",
  warning: "border-warning/40 bg-warning-soft/25 text-warning",
  critical: "border-danger/40 bg-danger-soft/25 text-danger",
};

const STATUS_BADGE_CLASS: Readonly<Record<EnduranceHealthStatus, string>> = {
  healthy: "border-accent/35 bg-accent-soft/25 text-accent",
  warning: "border-warning/40 bg-warning-soft/25 text-warning",
  critical: "border-danger/40 bg-danger-soft/25 text-danger",
};

const STATUS_LABEL_KO: Readonly<Record<EnduranceHealthStatus, string>> = {
  healthy: "안정",
  warning: "주의",
  critical: "점검 필요",
};

const STATUS_LABEL_EN: Readonly<Record<EnduranceHealthStatus, string>> = {
  healthy: "Stable",
  warning: "Watch",
  critical: "Needs a check",
};

const DEVICE_STATUS_LABEL_KO: Readonly<Record<GpuDeviceRecoveryStatus, string>> = {
  idle: "대기",
  active: "WebGPU 정상",
  recovering: "자동 복구 중",
  recovered: "자동 복구 완료",
  "cpu-fallback": "CPU 안전 전환",
};

const DEVICE_STATUS_LABEL_EN: Readonly<Record<GpuDeviceRecoveryStatus, string>> = {
  idle: "Idle",
  active: "WebGPU OK",
  recovering: "Recovering",
  recovered: "Recovered",
  "cpu-fallback": "Safe CPU mode",
};

function worstStatus(
  first: EnduranceHealthStatus,
  second: EnduranceHealthStatus,
): EnduranceHealthStatus {
  if (first === "critical" || second === "critical") return "critical";
  if (first === "warning" || second === "warning") return "warning";
  return "healthy";
}

function formatPercent(ratio: number): string {
  const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(999, ratio * 100)) : 0;
  return `${Math.round(clamped)}%`;
}

function formatLeakPercent(ratio: number): string {
  const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(999, ratio * 100)) : 0;
  return `${clamped.toFixed(1)}%`;
}

function StatusGlyph({
  status,
  className,
}: {
  readonly status: EnduranceHealthStatus;
  readonly className?: string;
}) {
  if (status === "critical") return <ShieldAlert aria-hidden className={className} />;
  if (status === "warning") return <Activity aria-hidden className={className} />;
  return <ShieldCheck aria-hidden className={className} />;
}

const STUDIO_SESSION_SELF_CHECK_EVENT = "toonstudio:session-self-check";

/**
 * 진단 창을 칩 밖(더보기 시트 등)에서 연다. 정상 상태의 칩은 모바일에서 숨어 있어 직접 누를 수 없다.
 * 열리면 초점이 창의 닫기 버튼으로 가고, 닫으면 칩 버튼으로 돌아간다.
 */
// eslint-disable-next-line react-refresh/only-export-components -- 진단 창을 여는 요청은 이 칩이 듣는 이벤트와 한 계약이라 같은 파일에 둔다
export function requestStudioSessionSelfCheck(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(STUDIO_SESSION_SELF_CHECK_EVENT));
}

/**
 * Calm Atelier 선택 토글형 10시간+ 세션 자가 진단 HUD 칩.
 *
 * - 기본 접힘 상태(단일 `min-h-11` 컴팩트 칩)로 캔버스 뷰포트 `>= 82%`를 침해하지 않는다.
 * - 열었을 때만 VRAM·히스토리 OPFS 스필·FPS 임계치와 1클릭 GPU 캐시 정리를 제공한다.
 */
export function StudioEnduranceGuardChip({
  tracker,
  historyStore,
  onReclaimGpuCache,
  defaultOpen = false,
  canvasOnlyMode = false,
  mobileImmersive = false,
  className,
}: StudioEnduranceGuardChipProps) {
  const resolvedTracker = tracker ?? getSharedGpuResourceLeakTracker();
  const resolvedHistory = historyStore ?? getSharedHistoryOpfsSpillStore();

  const gpu = useSyncExternalStore(
    resolvedTracker.subscribe,
    resolvedTracker.getSnapshot,
    resolvedTracker.getSnapshot,
  );
  const history = useSyncExternalStore(
    resolvedHistory.subscribe,
    resolvedHistory.getSnapshot,
    resolvedHistory.getSnapshot,
  );

  const [open, setOpen] = useState(defaultOpen);
  const [reclaimFeedback, setReclaimFeedback] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dialogId = useId();
  const menubarSlot = useStudioMenubarStatusSlot("endurance");
  const inline = menubarSlot !== null && !mobileImmersive && !canvasOnlyMode;
  const popoverPosition = useStudioMenubarPopoverPosition(triggerRef, inline && open);

  const overallStatus = worstStatus(gpu.overallStatus, history.status);
  const compactIconOnly = inline || ((canvasOnlyMode || mobileImmersive) && overallStatus === "healthy" && !open);
  const bt = useBilingual("studio.sessionEndurance");
  const statusLabel = bt(STATUS_LABEL_KO[overallStatus], STATUS_LABEL_EN[overallStatus]);
  const triggerName = bt("세션 자가 진단", "Session self-check");
  const statusText = (status: EnduranceHealthStatus) => bt(STATUS_LABEL_KO[status], STATUS_LABEL_EN[status]);

  const handleClose = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const handleReclaimCache = useCallback(() => {
    const result = resolvedTracker.reclaimUnusedCaches({
      minIdleMs: 0,
      includeStrokeAndCut: true,
    });
    setReclaimFeedback(result.summaryKo);
    onReclaimGpuCache?.(result);
  }, [onReclaimGpuCache, resolvedTracker]);

  const focusPanelOnOpenRef = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onRequest = (): void => {
      focusPanelOnOpenRef.current = true;
      setOpen(true);
    };
    window.addEventListener(STUDIO_SESSION_SELF_CHECK_EVENT, onRequest);
    return () => window.removeEventListener(STUDIO_SESSION_SELF_CHECK_EVENT, onRequest);
  }, []);
  useEffect(() => {
    if (!open || !focusPanelOnOpenRef.current || !panelRef.current) return;
    focusPanelOnOpenRef.current = false;
    panelRef.current.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  });

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      handleClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [handleClose, open]);

  const renderPanel = (panel: ReactNode) => inline ? createPortal(panel, document.body) : panel;
  const content = (
    <div
      data-studio-endurance-guard="true"
      data-endurance-status={overallStatus}
      data-studio-endurance-placement={inline ? "menubar" : "floating"}
      className={cn(
        "pointer-events-auto [word-break:keep-all]",
        inline ? "relative flex shrink-0" : "fixed left-[max(0.75rem,env(safe-area-inset-left))] z-40",
        // 정상('안정')일 때: 캔버스만 보기에서는 띄우지 않는다(배율 묶음을 덮지 않게).
        // 그 밖 데스크톱(md 이상)에서는 메뉴바 자리가 없을 때 진단·GPU 캐시 정리로 가는 길이라 남긴다.
        !inline && overallStatus === "healthy" && !open && (canvasOnlyMode ? "hidden" : "hidden md:inline-flex"),
        !inline && !mobileImmersive && !canvasOnlyMode && "bottom-[max(0.75rem,env(safe-area-inset-bottom))]",
        // 캔버스만 보기에서는 왼쪽 아래 배율 묶음(높이 54px) 위에 앉아 −·%·+를 덮지 않는다.
        !inline && !mobileImmersive && canvasOnlyMode && "bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4rem)]",
        className,
      )}
      style={mobileImmersive ? {
        bottom: "calc(max(var(--studio-canvas-bottom-inset, 4rem), var(--studio-mobile-dock-measured-height, 0px), var(--service-status-overlay-clearance, 0px), env(safe-area-inset-bottom)) + 0.5rem)",
      } : undefined}
    >
      {open && (!inline || popoverPosition) ? renderPanel(
        <div
          ref={panelRef}
          id={dialogId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={`${dialogId}-title`}
          aria-describedby={`${dialogId}-desc`}
          data-studio-endurance-panel="true"
          className={cn(
            "w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl border border-line bg-panel p-4 text-fg shadow-xl [word-break:keep-all]",
            inline ? "fixed z-[100] overflow-y-auto" : "mb-2",
          )}
          style={inline && popoverPosition ? {
            ...popoverPosition,
            maxHeight: typeof popoverPosition.top === "number"
              ? `calc(100dvh - ${popoverPosition.top}px - 0.75rem)` : undefined,
          } : undefined}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 id={`${dialogId}-title`} className="text-sm font-bold text-fg">
                  {bt("장시간 세션 자가 진단", "Long-session self-check")}
                </h2>
                <span
                  data-studio-endurance-badge={overallStatus}
                  className={cn(
                    "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold",
                    STATUS_BADGE_CLASS[overallStatus],
                  )}
                >
                  {statusLabel}
                </span>
              </div>
              <p id={`${dialogId}-desc`} className="mt-1 text-xs leading-relaxed text-fg-3">
                {bt("GPU 자원 누수, OPFS 히스토리 스필, 프레임 속도를 이 기기에서 점검해요.", "Checks GPU resource leaks, OPFS history spill, and frame rate on this device.")}
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              aria-label={bt("세션 자가 진단 닫기", "Close session self-check")}
              className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <dl className="mt-3 space-y-2">
            <div
              data-studio-endurance-metric="vram"
              data-metric-status={gpu.vramStatus}
              className="rounded-xl border border-line bg-card p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-2">
                  <Cpu className="h-3.5 w-3.5 shrink-0 text-fg-3" aria-hidden />
                  {bt("VRAM · GPU 자원", "VRAM · GPU resources")}
                </dt>
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
                    STATUS_BADGE_CLASS[gpu.vramStatus],
                  )}
                >
                  {formatPercent(gpu.vramUtilizationRatio)} · {statusText(gpu.vramStatus)}
                </span>
              </div>
              <dd className="mt-1.5 flex items-baseline justify-between gap-2 text-xs text-fg">
                <span className="font-semibold tabular-nums">
                  {formatStudioOpfsBytes(gpu.activeBytes)} / {formatStudioOpfsBytes(gpu.vramBudgetBytes)}
                </span>
                <span className="text-fg-3 tabular-nums">
                  {bt(`활성 ${gpu.activeCount.toLocaleString("ko-KR")}건`, `${gpu.activeCount.toLocaleString("en-US")} active`)}
                </span>
              </dd>
              <p className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs text-fg-3 tabular-nums">
                <span>
                  {bt(
                    `누수율 ${formatLeakPercent(gpu.soak.leakGrowthRatio)} (상한 ${formatLeakPercent(gpu.soak.maxLeakGrowthRatio)})`,
                    `Leak ${formatLeakPercent(gpu.soak.leakGrowthRatio)} (limit ${formatLeakPercent(gpu.soak.maxLeakGrowthRatio)})`,
                  )}
                </span>
                <span>{bt(DEVICE_STATUS_LABEL_KO[gpu.deviceRecovery.status], DEVICE_STATUS_LABEL_EN[gpu.deviceRecovery.status])}</span>
              </p>
            </div>

            <div
              data-studio-endurance-metric="history"
              data-metric-status={history.status}
              className="rounded-xl border border-line bg-card p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-2">
                  <Database className="h-3.5 w-3.5 shrink-0 text-fg-3" aria-hidden />
                  {bt("히스토리 · OPFS 스필", "History · OPFS spill")}
                </dt>
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
                    STATUS_BADGE_CLASS[history.status],
                  )}
                >
                  {formatPercent(history.ramUtilizationRatio)} · {statusText(history.status)}
                </span>
              </div>
              <dd className="mt-1.5 flex items-baseline justify-between gap-2 text-xs text-fg">
                <span className="font-semibold tabular-nums">
                  RAM {formatStudioOpfsBytes(history.ramBytes)} / {formatStudioOpfsBytes(history.ramBudgetBytes)}
                </span>
                <span className="text-fg-3 tabular-nums">
                  {bt(`전체 ${history.totalStepCount.toLocaleString("ko-KR")}단계`, `${history.totalStepCount.toLocaleString("en-US")} steps`)}
                </span>
              </dd>
              <p className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs text-fg-3 tabular-nums">
                <span>
                  {bt(
                    `메모리 ${history.hotStepCount.toLocaleString("ko-KR")} · OPFS 스필 ${history.spilledStepCount.toLocaleString("ko-KR")}`,
                    `Memory ${history.hotStepCount.toLocaleString("en-US")} · OPFS spill ${history.spilledStepCount.toLocaleString("en-US")}`,
                  )}
                </span>
                <span>{history.durability === "durable" ? bt("OPFS 영구", "OPFS durable") : bt("메모리 어댑터", "Memory adapter")}</span>
              </p>
            </div>

            <div
              data-studio-endurance-metric="fps"
              data-metric-status={gpu.fpsStatus}
              className="rounded-xl border border-line bg-card p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-xs font-semibold text-fg-2">
                  <Gauge className="h-3.5 w-3.5 shrink-0 text-fg-3" aria-hidden />
                  {bt("프레임 속도 (FPS)", "Frame rate (FPS)")}
                </dt>
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-xs font-semibold",
                    STATUS_BADGE_CLASS[gpu.fpsStatus],
                  )}
                >
                  {statusText(gpu.fpsStatus)}
                </span>
              </div>
              <dd className="mt-1.5 flex items-baseline justify-between gap-2 text-xs text-fg">
                <span className="font-semibold tabular-nums">{gpu.fps} fps</span>
                <span className="text-fg-3 tabular-nums">
                  {bt(
                    `P95 ${gpu.p95FrameMs.toFixed(1)} ms · 획 ${gpu.soak.strokeCount.toLocaleString("ko-KR")}`,
                    `P95 ${gpu.p95FrameMs.toFixed(1)} ms · ${gpu.soak.strokeCount.toLocaleString("en-US")} strokes`,
                  )}
                </span>
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={handleReclaimCache}
            data-studio-endurance-reclaim="true"
            className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-on-accent transition-opacity hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden />
            <span>
              {gpu.reclaimableCount > 0
                ? bt(
                  `미사용 GPU 캐시 정리 (${gpu.reclaimableCount.toLocaleString("ko-KR")}건 · ${formatStudioOpfsBytes(gpu.reclaimableBytes)})`,
                  `Clear unused GPU cache (${gpu.reclaimableCount.toLocaleString("en-US")} · ${formatStudioOpfsBytes(gpu.reclaimableBytes)})`,
                )
                : bt("미사용 GPU 캐시 정리", "Clear unused GPU cache")}
            </span>
          </button>

          {reclaimFeedback ? (
            <p
              role="status"
              aria-live="polite"
              data-studio-endurance-feedback="true"
              className="mt-2 rounded-xl border border-line bg-card px-3 py-2 text-xs font-medium text-fg-2 tabular-nums"
            >
              {reclaimFeedback}
            </p>
          ) : null}

          {gpu.deviceRecovery.lastNoticeKo ? (
            <p className="mt-2 text-xs leading-relaxed text-fg-3">
              {gpu.deviceRecovery.lastNoticeKo}
            </p>
          ) : null}
        </div>
      ) : null}

      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={`${triggerName}: ${statusLabel}`}
        title={`${triggerName} (${statusLabel} · VRAM ${formatPercent(gpu.vramUtilizationRatio)} · ${gpu.fps} fps)`}
        onClick={() => setOpen((prev) => !prev)}
        data-studio-endurance-trigger="true"
        data-endurance-compact={compactIconOnly ? "true" : "false"}
        className={cn(
          "flex min-h-11 items-center justify-center gap-2 rounded-full border text-xs font-semibold shadow-sm transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
          compactIconOnly ? "w-11 px-0" : "px-3 py-2",
          STATUS_TONE_CLASS[overallStatus],
        )}
      >
        <StatusGlyph status={overallStatus} className="h-4 w-4 shrink-0" />
        {compactIconOnly ? (
          <span className="sr-only">{bt("세션 진단", "Session check")} {statusLabel}</span>
        ) : (
          <span className="flex items-center gap-1.5 tabular-nums">
            <span>{bt("세션 진단", "Session check")}</span>
            <span className="text-fg-3">{formatPercent(gpu.vramUtilizationRatio)}</span>
            <span className="text-fg-3">{gpu.fps}fps</span>
          </span>
        )}
      </button>
    </div>
  );
  return inline && menubarSlot ? createPortal(content, menubarSlot) : content;
}
