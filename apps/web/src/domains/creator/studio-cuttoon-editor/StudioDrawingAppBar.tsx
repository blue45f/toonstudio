import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import {
  Brush,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Columns2,
  Command,
  Download,
  FlipHorizontal2,
  HelpCircle,
  Layers3,
  Maximize2,
  Minus,
  PanelLeft,
  PanelRight,
  Palette,
  Plus,
  Redo2,
  ShieldAlert,
  SlidersHorizontal,
  SwatchBook,
  Undo2,
  X,
} from "lucide-react";

import Link from "@/shared/navigation/router-link";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { ToonStudioWordmark } from "@/shared/components/toonstudio-brand";
import { ToonStudioMark } from "@/shared/components/toonstudio-mark";
import { cn } from "@/shared/lib/utils";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";
import {
  evaluateStudioCspBenchmarkScorecard,
  resolveStudioDeviceFormFactor,
} from "../drawing/studio-illustration-benchmark-scorecard";
import { returnFromStudioEditorInBrowser } from "../workspace/editor-return-navigation";
import { StudioEditorReturnButton } from "../workspace/StudioEditorReturnButton";
import { isStudioDraftSaveConflictMessage } from "./studio-draft-save-error";
import { EMPTY_STUDIO_SAVE_SYNC_SIGNALS, resolveSaveSyncStatusFromSignals } from "../workspace/save-sync-signals";

import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

const NOOP_SYNC_SUBSCRIBE = () => () => {};

const LazyStudioDrawingClarityExport = lazyRetry(
  () => import("./StudioDrawingClarityExport").then((module) => ({ default: module.StudioDrawingClarityExport })),
  "StudioDrawingClarityExport",
);
const LazyStudioPersonalStyleQuickHubDialog = lazyRetry(() => import("../ai/StudioPersonalStyleQuickHub").then((m) => ({ default: m.StudioPersonalStyleQuickHubDialog })), "StudioPersonalStyleQuickHubDialog");

const QUICK_STROKE_WIDTHS = [2, 5, 12, 28, 64] as const;
const QUICK_OPACITIES = [1, 0.75, 0.5, 0.25] as const;
const QUICK_STABILIZER_LEVELS = [0, 3, 7, 12, 15] as const;
const SYMMETRY_CYCLE_ORDER = [
  "off",
  "vertical",
  "horizontal",
  "quadrant",
  "radial",
  "mandala",
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function percent(value: unknown): string {
  const number = typeof value === "number" && Number.isFinite(value) ? value : 1;
  return `${Math.round(clamp(number, 0, 1) * 100)}%`;
}

function resolveSymmetryShortLabel(symmetryType: unknown): string {
  switch (symmetryType) {
    case "vertical":
      return "수직 대칭";
    case "horizontal":
      return "수평 대칭";
    case "quadrant":
      return "4분할 대칭";
    case "radial":
      return "방사 대칭";
    case "mandala":
      return "만다라 대칭";
    default:
      return "대칭 끔";
  }
}

function resolveNextSymmetryType(current: unknown): string {
  const normalized = typeof current === "string" ? current : "off";
  const index = SYMMETRY_CYCLE_ORDER.indexOf(normalized as (typeof SYMMETRY_CYCLE_ORDER)[number]);
  if (index < 0) return "vertical";
  return SYMMETRY_CYCLE_ORDER[(index + 1) % SYMMETRY_CYCLE_ORDER.length] ?? "off";
}

function nextInCycle<T extends number>(list: readonly T[], current: number): T {
  const idx = list.findIndex((item) => Math.abs(item - current) < 0.01);
  if (idx < 0) return list[0];
  return list[(idx + 1) % list.length];
}

/**
 * Compact application chrome for the drawing-focused presentation.
 *
 * This intentionally calls the exact same Studio session handlers used by the embedded editor.
 * It is a projection of the shared runtime, not a second drawing implementation.
 */
export function StudioDrawingAppBar({ session }: { readonly session: StudioCuttoonEditorViewSession }) {
  const s = session;
  const routerLocation = useLocation();
  const headerRef = useRef<HTMLElement>(null);
  const exportToggleRef = useRef<HTMLButtonElement>(null);
  const styleHubToggleRef = useRef<HTMLButtonElement>(null);
  const advancedToggleRef = useRef<HTMLButtonElement>(null);
  const mobileStripToggleRef = useRef<HTMLButtonElement>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [styleHubOpen, setStyleHubOpen] = useState(false);
  const [mobileStripCollapsed, setMobileStripCollapsed] = useState(true);

  const brushName = s.activeCatalogBrush?.name ?? s.brush ?? "브러시";
  const strokeWidth = clamp(Math.round(Number(s.strokeWidth) || 8), 1, 200);
  const currentWidth = Math.round(Number(s.strokeWidth) || 0);
  const opacityRatio = clamp(
    typeof s.brushOpacity === "number" && Number.isFinite(s.brushOpacity) ? s.brushOpacity : 1,
    0.05,
    1,
  );
  const currentOpacity = typeof s.brushOpacity === "number" && Number.isFinite(s.brushOpacity) ? s.brushOpacity : 1;
  const stabilizer = clamp(typeof s.stabilizer === "number" && Number.isFinite(s.stabilizer) ? Math.round(s.stabilizer) : 0, 0, 100);
  const symmetryType = typeof s.symmetryType === "string" ? s.symmetryType : "off";
  const symmetryActive = symmetryType !== "off" && symmetryType !== "none";
  const canvasFlipH = Boolean(s.canvasFlipH);
  const quickShapeActive = Boolean(s.quickShapeActive);
  const zoomRatio = clamp(typeof s.zoom === "number" && Number.isFinite(s.zoom) ? s.zoom : 1, 0.1, 16);
  const zoomPercent = Math.round(zoomRatio * 100);
  const tx = (source: string) => translateCurrentStaticSourceText("StudioDrawingAppBar", "ko", source);

  const activeAdvancedCount =
    (stabilizer > 0 ? 1 : 0) +
    (symmetryActive ? 1 : 0) +
    (canvasFlipH ? 1 : 0) +
    (quickShapeActive ? 1 : 0) +
    (zoomPercent !== 100 ? 1 : 0);

  const mobileStripSuppressed = Boolean(s.canvasOnlyMode || s.mobileSheet);
  const mobileStripVisible = !mobileStripSuppressed && !mobileStripCollapsed;

  const saveSyncStore = "saveSyncStore" in s ? s.saveSyncStore : undefined;
  const saveSignals = useSyncExternalStore(
    saveSyncStore ? saveSyncStore.subscribe : NOOP_SYNC_SUBSCRIBE,
    () => (saveSyncStore ? saveSyncStore.getSignals() : EMPTY_STUDIO_SAVE_SYNC_SIGNALS),
    () => EMPTY_STUDIO_SAVE_SYNC_SIGNALS,
  );
  const resolvedLocalSync = saveSyncStore ? resolveSaveSyncStatusFromSignals(saveSignals) : null;
  const activeErrorMessage = typeof s.error === "string" && s.error.trim() ? s.error.trim() : "";
  const isConflictError = activeErrorMessage !== "" && isStudioDraftSaveConflictMessage(activeErrorMessage);
  const hasServerWork = Boolean(s.workId || s.loadedWork?.id || s.sharedDocument?.workId);
  const isSyncBusy = Boolean(s.saving || s.collaborationOperationSyncPending || (resolvedLocalSync && resolvedLocalSync.pendingOperationsCount > 0));
  const hasSyncError = Boolean(s.serverRevisionError || activeErrorMessage !== "" || (resolvedLocalSync && !resolvedLocalSync.localDurable));
  const isOfflineProtected = Boolean(s.offlineSceneNotice || (resolvedLocalSync && !saveSignals.isOnline));

  const hasUnsavedLocalEdits = Boolean("dirty" in s && (s as { readonly dirty?: boolean }).dirty);
  const syncLabel = isConflictError
    ? tx("변경 충돌 확인 필요")
    : activeErrorMessage !== ""
      ? tx("연결 복구 후 재시도")
      : hasSyncError
        ? tx("동기화 확인 필요")
        : isOfflineProtected
          ? tx("오프라인 보호 중")
          : isSyncBusy
            ? s.saving && resolvedLocalSync
              ? tx("서버에 저장 중…")
              : hasServerWork
                ? tx("실시간 저장 중…")
                : tx("이 기기에 저장 중…")
            : hasServerWork
              ? resolvedLocalSync
                ? hasUnsavedLocalEdits
                  ? tx("이 기기에 임시 보관")
                  : tx("서버 저장 완료")
                : tx("실시간 동기화됨")
              : resolvedLocalSync
                ? saveSignals.lastReceipt || hasUnsavedLocalEdits
                  ? tx("이 기기에 임시 보관")
                  : tx("아직 저장 전")
                : tx("이 기기에 자동 저장됨");

  const docTitle =
    (typeof s.title === "string" && s.title.trim())
    || (typeof s.name === "string" && s.name.trim())
    || tx("제목 없는 원고");
  const integratedHref = useMemo(() => {
    const params = new URLSearchParams(routerLocation.search);
    params.set("drawingShell", "integrated");
    const qs = params.toString();
    return `${routerLocation.pathname || "/studio"}${qs ? `?${qs}` : ""}`;
  }, [routerLocation.pathname, routerLocation.search]);

  const cspScorecard = useMemo(
    () =>
      evaluateStudioCspBenchmarkScorecard({
        deviceFormFactor: resolveStudioDeviceFormFactor(s.isMobile ? 390 : 1440, Boolean(s.isMobile)),
        strokeWidthPx: strokeWidth,
        brushOpacity: opacityRatio,
        stabilizerLevel: stabilizer,
      }),
    [opacityRatio, s.isMobile, stabilizer, strokeWidth],
  );

  const closeAdvancedAndRestoreFocus = () => {
    setAdvancedOpen(false);
    advancedToggleRef.current?.focus({ preventScroll: true });
  };

  const collapseMobileStripAndRestoreFocus = () => {
    setMobileStripCollapsed(true);
    mobileStripToggleRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (s.canvasOnlyMode || s.mobileSheet) {
      setAdvancedOpen(false);
      setStyleHubOpen(false);
    }
  }, [s.canvasOnlyMode, s.mobileSheet]);

  useEffect(() => {
    if (!advancedOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && headerRef.current?.contains(event.target)) return;
      setAdvancedOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setAdvancedOpen(false);
      advancedToggleRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [advancedOpen]);

  const stepStrokeWidth = (delta: number) => {
    const next = clamp(strokeWidth + delta, 1, 200);
    s.setStrokeWidth?.(next);
  };

  const stepBrushOpacity = (deltaRatio: number) => {
    const next = Math.round(clamp(opacityRatio + deltaRatio, 0.05, 1) * 100) / 100;
    s.setBrushOpacity?.(next);
  };

  const stepStabilizer = (delta: number) => {
    const next = clamp(stabilizer + delta, 0, 100);
    s.setStabilizer?.(next);
  };

  const handleCycleSymmetry = () => {
    const next = resolveNextSymmetryType(symmetryType) as Parameters<
      StudioCuttoonEditorViewSession["changeStudioSymmetryType"]
    >[0];
    if (typeof s.changeStudioSymmetryType === "function") {
      s.changeStudioSymmetryType(next);
      return;
    }
    s.setSymmetryType?.(next);
  };

  const handleResetZoom = () => {
    s.setZoom?.(1);
  };

  const handleToggleQuickShape = () => {
    s.setQuickShapeActive?.(!quickShapeActive);
  };

  return (
    <>
    <header
      ref={headerRef}
      data-studio-drawing-app-bar="true"
      data-studio-form-factor={cspScorecard.deviceFormFactor}
      data-studio-csp-two-x-verified={String(cspScorecard.meetsTwoXTarget)}
      data-studio-appbar-advanced-open={advancedOpen ? "true" : "false"}
      data-spectrum-domain="draw"
      style={{ containerType: "inline-size" }}
      className="@container relative z-[50] flex flex-col border-b border-line bg-panel/95 pt-[env(safe-area-inset-top)] shadow-sm backdrop-blur-xl [-webkit-backdrop-filter:blur(24px)]"
    >
      <div className="flex min-h-11 shrink-0 items-center gap-1.5 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] sm:min-h-12 sm:gap-2 sm:pl-[max(0.75rem,env(safe-area-inset-left))] sm:pr-[max(0.75rem,env(safe-area-inset-right))]">
        <div className="flex min-w-0 items-center gap-1.5 pr-1">
          <StudioEditorReturnButton
            variant="immersive"
            onReturn={returnFromStudioEditorInBrowser}
          />
          <ToonStudioMark className="hidden size-8 shrink-0 rounded-xl shadow-sm sm:block" />
          <div className="flex min-w-0 flex-col justify-center leading-tight">
            <div className="hidden items-center gap-1.5 sm:flex">
              <strong className="block truncate text-xs font-bold leading-tight tracking-[-0.02em] text-fg">
                <ToonStudioWordmark /> {tx("드로잉")}
              </strong>
              <span
                data-studio-appbar-csp-badge="true"
                className="sr-only"
              >
                CSP {cspScorecard.compositeRatio}×
              </span>
            </div>
            <span className="block max-w-28 truncate text-xs font-semibold leading-tight text-fg sm:max-w-40 sm:font-normal sm:text-fg-3">{docTitle}</span>
          </div>
        </div>

        <div data-studio-appbar-core-controls="true" className="hidden min-w-0 flex-1 items-center gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex" aria-label={tx("현재 드로잉 설정")}>
          <button
            type="button"
            className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-line bg-card px-2.5 min-h-9 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent pointer-coarse:min-h-11"
            aria-label={`${tx("브러시 라이브러리 열기, 현재")} ${brushName}`}
            title={tx("브러시 라이브러리")}
            onClick={(event) => {
              if (s.isMobile) {
                s.setMobileSheet?.("draw");
                return;
              }
              s.studioBrushCatalogHandlers?.toggle?.("desktop-dock", event.currentTarget);
            }}
          >
            <Brush size={13} aria-hidden="true" />
            <span className="max-w-28 truncate">{brushName}</span>
          </button>

          {/* 브러시 크기 빠른 스텝 컨트롤 */}
          <div
            data-studio-quick-size-control="true"
            className="inline-flex min-h-8 items-center rounded-full border border-line bg-card px-1 text-xs font-semibold tabular-nums text-fg-2"
            role="group"
            aria-label={tx("브러시 크기 빠른 조절")}
            onWheel={(event) => {
              if (event.deltaY === 0) return;
              stepStrokeWidth(event.deltaY < 0 ? (strokeWidth < 10 ? 1 : 4) : strokeWidth <= 10 ? -1 : -4);
            }}
          >
            <button
              type="button"
              className="inline-flex size-6 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-raised hover:text-fg pointer-coarse:size-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={tx("브러시 크기 줄이기")}
              title={tx("브러시 크기 줄이기 ([)")}
              onClick={() => stepStrokeWidth(strokeWidth <= 10 ? -1 : -4)}
            >
              <Minus size={11} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="drawing-appbar-size-cycle"
              className="min-h-8 min-w-11 px-1 text-center transition-colors hover:text-fg pointer-coarse:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={`${tx("브러시 크기 빠른 전환, 현재")} ${currentWidth} px`}
              title={tx("누르면 브러시 크기가 2, 5, 12, 28, 64px 순서로 바뀌어요. 단축키 [ / ]")}
              onClick={() => s.setStrokeWidth?.(nextInCycle(QUICK_STROKE_WIDTHS, currentWidth))}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  stepStrokeWidth(strokeWidth < 10 ? 1 : 4);
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  stepStrokeWidth(strokeWidth <= 10 ? -1 : -4);
                }
              }}
            >
              <span data-testid="studio-appbar-stroke-width">{strokeWidth} px</span>
            </button>
            <button
              type="button"
              className="inline-flex size-6 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-raised hover:text-fg pointer-coarse:size-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={tx("브러시 크기 키우기")}
              title={tx("브러시 크기 키우기 (])")}
              onClick={() => stepStrokeWidth(strokeWidth < 10 ? 1 : 4)}
            >
              <Plus size={11} aria-hidden="true" />
            </button>
          </div>

          {/* 브러시 불투명도 빠른 스텝 컨트롤 */}
          <div
            data-studio-quick-opacity-control="true"
            className="inline-flex min-h-8 items-center rounded-full border border-line bg-card px-1 text-xs font-semibold tabular-nums text-fg-2"
            role="group"
            aria-label={tx("브러시 불투명도 빠른 조절")}
            onWheel={(event) => {
              if (event.deltaY === 0) return;
              stepBrushOpacity(event.deltaY < 0 ? 0.05 : -0.05);
            }}
          >
            <button
              type="button"
              className="inline-flex size-6 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-raised hover:text-fg pointer-coarse:size-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={tx("불투명도 낮추기")}
              title={tx("불투명도 10% 낮추기")}
              onClick={() => stepBrushOpacity(-0.1)}
            >
              <Minus size={11} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="drawing-appbar-opacity-cycle"
              className="min-h-8 min-w-10 px-1 text-center transition-colors hover:text-fg pointer-coarse:min-h-11 pointer-coarse:min-w-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={`${tx("브러시 불투명도 빠른 전환, 현재")} ${percent(currentOpacity)}`}
              title={tx("누르면 불투명도가 100, 75, 50, 25% 순서로 바뀌어요")}
              onClick={() => s.setBrushOpacity?.(nextInCycle(QUICK_OPACITIES, currentOpacity))}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  stepBrushOpacity(0.05);
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  stepBrushOpacity(-0.05);
                }
              }}
            >
              <span data-testid="studio-appbar-opacity">{percent(opacityRatio)}</span>
            </button>
            <button
              type="button"
              className="inline-flex size-6 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-raised hover:text-fg pointer-coarse:size-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={tx("불투명도 높이기")}
              title={tx("불투명도 10% 높이기")}
              onClick={() => stepBrushOpacity(0.1)}
            >
              <Plus size={11} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            data-studio-color-swatch="true"
            className="size-6 shrink-0 rounded-full border-2 border-card shadow ring-1 ring-line transition-shadow [forced-color-adjust:none] hover:ring-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent pointer-coarse:size-11"
            style={{ backgroundColor: typeof s.color === "string" ? s.color : "#000000" }}
            aria-label={`${tx("현재 색상")} ${String(s.color ?? "")}`}
            title={`${tx("컬러 휠 열기")} (${String(s.color ?? "#000000")})`}
            onClick={() => s.setColorWheelOpen?.((value: boolean) => !value)}
          />

          <button
            ref={advancedToggleRef}
            type="button"
            data-testid="drawing-appbar-advanced-toggle"
            data-studio-appbar-advanced-toggle="true"
            aria-expanded={advancedOpen}
            aria-controls="studio-drawing-appbar-advanced-panel"
            aria-label={advancedOpen ? tx("고급 드로잉 옵션 접기") : tx("고급 드로잉 옵션 펼치기")}
            title={advancedOpen ? tx("보조 드로잉 옵션 접기") : tx("보정, 대칭, 반전, 브러시 설정 펼치기")}
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className={cn(
              "inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent pointer-coarse:min-h-11",
              advancedOpen || activeAdvancedCount > 0
                ? "border-accent/50 bg-accent/15 text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <SlidersHorizontal size={12} aria-hidden="true" />
            <span>{tx("고급 옵션")}</span>
            {!advancedOpen && activeAdvancedCount > 0 ? (
              <span data-testid="drawing-appbar-advanced-active-count" className="rounded-full bg-accent px-1.5 py-px text-xs font-bold leading-none tabular-nums text-on-accent">
                {activeAdvancedCount}
              </span>
            ) : null}
            {advancedOpen ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
          </button>

        </div>

        <button
          type="button"
          data-testid="drawing-appbar-sync-status"
          aria-live="polite"
          aria-label={s.scopedSavePendingConfirmation ? tx("저장 상태 확인") : `${hasServerWork ? tx("원고 동기화 상태") : tx("원고 저장 상태")}: ${syncLabel}`}
          title={s.scopedSavePendingConfirmation ? tx("이전 저장 상태 확인") : activeErrorMessage !== "" ? syncLabel : tx("지금 원고 저장")}
          onClick={() => s.requestSaveFlush?.()}
          className={cn(
            "inline-flex min-h-11 md:min-h-8 pointer-coarse:min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold leading-tight transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-2.5 sm:py-1",
            hasSyncError ? "border-warn/45 bg-warn/10 text-warn" : isOfflineProtected ? "border-cool/45 bg-cool/10 text-cool" : isSyncBusy ? "border-accent/45 bg-accent/10 text-accent" : "border-good/35 bg-good/10 text-good",
          )}
        >
          {hasSyncError || isOfflineProtected ? <ShieldAlert size={12} aria-hidden="true" /> : isSyncBusy ? <CloudUpload size={12} aria-hidden="true" /> : <CheckCircle2 size={12} aria-hidden="true" />}
          <span className="hidden whitespace-nowrap leading-tight lg:inline">
            {!isConflictError && activeErrorMessage !== "" ? tx("연결 대기") : syncLabel}
          </span>
          {!isConflictError && activeErrorMessage !== "" ? <span className="sr-only"> ({syncLabel})</span> : null}
        </button>

        <div className="ml-auto flex shrink-0 items-center gap-1" aria-label={tx("드로잉 빠른 도구")}>
          <button type="button" className={buttonClass({ variant: "quiet", size: "icon" })} disabled={Boolean(s.menuEditUndoDisabled)} aria-label={tx("실행 취소")} title={`${tx("실행 취소")} · Ctrl/⌘ Z`} onClick={() => s.undo?.()}>
            <Undo2 size={17} aria-hidden="true" />
          </button>
          <button type="button" className={buttonClass({ variant: "quiet", size: "icon" })} disabled={Boolean(s.menuEditRedoDisabled)} aria-label={tx("다시 실행")} title={`${tx("다시 실행")} · Ctrl/⌘ Shift Z`} onClick={() => s.redo?.()}>
            <Redo2 size={17} aria-hidden="true" />
          </button>
          <button type="button" className={cn(buttonClass({ variant: s.colorWheelOpen ? "solid" : "quiet", size: "icon" }))} aria-pressed={Boolean(s.colorWheelOpen)} aria-label={tx("컬러 휠")} title={tx("컬러 휠")} onClick={() => s.setColorWheelOpen?.((value: boolean) => !value)}>
            <Palette size={17} aria-hidden="true" />
          </button>
          <button type="button" className={cn(buttonClass({ variant: s.visibleLeftPanelOpen ? "solid" : "quiet", size: "icon" }), "hidden lg:inline-flex")} aria-pressed={Boolean(s.visibleLeftPanelOpen)} aria-label={tx("페이지 패널")} title={tx("페이지 패널")} onClick={() => s.setLeftPanelOpenWithOverride?.(!s.visibleLeftPanelOpen)}>
            <PanelLeft size={17} aria-hidden="true" />
          </button>
          <button type="button" className={cn(buttonClass({ variant: s.visibleRightPanelOpen ? "solid" : "quiet", size: "icon" }), "hidden lg:inline-flex")} aria-pressed={Boolean(s.visibleRightPanelOpen)} aria-label={tx("레이어·속성 패널")} title={tx("레이어·속성 패널")} onClick={() => s.setRightPanelOpenWithOverride?.(!s.visibleRightPanelOpen)}>
            <Layers3 size={17} aria-hidden="true" />
          </button>
          <button ref={styleHubToggleRef} type="button" data-testid="drawing-appbar-personal-style-toggle" className={buttonClass({ variant: styleHubOpen ? "solid" : "outline", size: "sm", className: "min-h-11 gap-1 px-2.5 text-xs font-bold" })} aria-pressed={styleHubOpen} aria-expanded={styleHubOpen} aria-label={tx("내 화풍")} title={tx("나만의 화풍 · Style DNA (5종 엔진)")} onClick={() => setStyleHubOpen((prev) => !prev)}>
            <SwatchBook size={15} aria-hidden="true" /><span className="hidden sm:inline">{tx("내 화풍")}</span>
          </button>
          <button
            ref={exportToggleRef}
            type="button"
            data-testid="drawing-appbar-export-toggle"
            className={buttonClass({ variant: s.exportMenuOpen ? "solid" : "outline", size: "sm", className: "min-h-11 gap-1 px-2.5 text-xs font-bold" })}
            aria-pressed={Boolean(s.exportMenuOpen)}
            aria-label={tx("저장·내보내기 메뉴 열기")}
            title={tx("저장·내보내기 메뉴 열기")}
            onClick={() => s.setExportMenuOpen?.((value: boolean) => !value)}
          >
            <Download size={15} aria-hidden="true" />
            <span className="hidden sm:inline">{tx("내보내기")}</span>
          </button>
          <button type="button" className={buttonClass({ variant: s.canvasOnlyMode ? "solid" : "quiet", size: "icon" })} aria-pressed={Boolean(s.canvasOnlyMode)} aria-label={tx("캔버스만 보기")} title={`${tx("캔버스만 보기")} · ${tx("4손가락 탭")}`} onClick={() => s.setCanvasOnlyMode?.((value: boolean) => !value)}>
            <Maximize2 size={17} aria-hidden="true" />
          </button>
          {!mobileStripSuppressed ? (
            <button ref={mobileStripToggleRef} type="button" data-testid="drawing-appbar-mobile-strip-toggle" aria-expanded={mobileStripVisible} aria-controls="studio-drawing-mobile-quick-strip" aria-label={mobileStripVisible ? tx("모바일 빠른 스트립 접기") : tx("모바일 빠른 스트립 펼치기")} onClick={() => setMobileStripCollapsed((prev) => !prev)} className={cn(buttonClass({ variant: mobileStripVisible ? "solid" : "quiet", size: "icon" }), "md:hidden")}>
              {mobileStripVisible ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
            </button>
          ) : null}
        </div>
      </div>

      {advancedOpen && !s.canvasOnlyMode ? (
        <div id="studio-drawing-appbar-advanced-panel" role="region" aria-label={tx("고급 드로잉 옵션")} data-studio-appbar-advanced-panel="true" className="absolute inset-x-0 top-full z-[55] flex max-h-[calc(100dvh-4rem-env(safe-area-inset-top))] flex-wrap items-center gap-1.5 overflow-y-auto overscroll-contain border-b border-line bg-panel/98 py-1.5 pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] shadow-lg backdrop-blur-xl [-webkit-backdrop-filter:blur(24px)] sm:pl-[max(0.75rem,env(safe-area-inset-left))] sm:pr-[max(0.75rem,env(safe-area-inset-right))]">
          {/* 손떨림 보정 빠른 스텝 컨트롤 */}
          <div
            data-studio-quick-stabilizer-control="true"
            className="inline-flex min-h-8 items-center rounded-full border border-line bg-card px-1 text-xs font-semibold tabular-nums text-fg-2"
            role="group"
            aria-label={tx("손떨림 보정 빠른 조절")}
            onWheel={(event) => {
              if (event.deltaY === 0) return;
              stepStabilizer(event.deltaY < 0 ? 5 : -5);
            }}
          >
            <button
              type="button"
              className="inline-flex size-6 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-raised hover:text-fg pointer-coarse:size-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={tx("손떨림 보정 줄이기")}
              title={tx("손떨림 보정 줄이기")}
              onClick={() => stepStabilizer(-5)}
            >
              <Minus size={11} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="drawing-appbar-stabilizer-cycle"
              className="min-h-8 pointer-coarse:min-h-11 px-1 text-center transition-colors hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={`${tx("손떨림 보정 강도 빠른 전환, 현재")} ${tx("손떨림 보정")} ${stabilizer}`}
              title={tx("누르면 보정 단계가 0, 3, 7, 12, 15 순서로 바뀌어요")}
              onClick={() => s.setStabilizer?.(nextInCycle(QUICK_STABILIZER_LEVELS, stabilizer))}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  stepStabilizer(5);
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  stepStabilizer(-5);
                }
              }}
            >
              <span data-testid="studio-appbar-stabilizer">{`${tx("손떨림 보정")} ${stabilizer}`}</span>
            </button>
            <button
              type="button"
              className="inline-flex size-6 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-raised hover:text-fg pointer-coarse:size-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={tx("손떨림 보정 높이기")}
              title={tx("손떨림 보정 높이기")}
              onClick={() => stepStabilizer(5)}
            >
              <Plus size={11} aria-hidden="true" />
            </button>
          </div>

          {/* 대칭 자 빠른 순환 토글 */}
          <button
            type="button"
            data-studio-quick-symmetry-toggle="true"
            aria-pressed={symmetryActive}
            aria-label={tx("대칭 그리기 모드 전환")}
            title={`${tx("대칭 그리기 모드 전환")} · ${resolveSymmetryShortLabel(symmetryType)}`}
            onClick={handleCycleSymmetry}
            className={cn(
              "inline-flex min-h-8 pointer-coarse:min-h-11 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              symmetryActive
                ? "border-accent/50 bg-accent/15 text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <Columns2 size={12} aria-hidden="true" />
            <span>{resolveSymmetryShortLabel(symmetryType)}</span>
          </button>

          {/* 캔버스 좌우 반전 점검 토글 */}
          <button
            type="button"
            data-studio-quick-flip-toggle="true"
            aria-pressed={canvasFlipH}
            aria-label={tx("캔버스 좌우 반전 보기")}
            title={tx("캔버스 좌우 반전 보기")}
            onClick={() => s.studioOptionsBarsHandlers?.flipCanvasHorizontal?.()}
            className={cn(
              "inline-flex min-h-8 pointer-coarse:min-h-11 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              canvasFlipH
                ? "border-accent/50 bg-accent/15 text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <FlipHorizontal2 size={12} aria-hidden="true" />
            <span>{canvasFlipH ? tx("반전 켜짐") : tx("좌우 반전")}</span>
          </button>

          {/* 브러시 랩 빠른 열기 */}
          <button
            type="button"
            data-studio-open-brush-lab="true"
            aria-label={tx("브러시 랩 열기")}
            title={tx("질감, 필압, 번짐 같은 브러시 세부 설정")}
            onClick={(event) => {
              if (typeof s.studioOptionsBarsHandlers?.openBrushStudio === "function") {
                s.studioOptionsBarsHandlers.openBrushStudio(event.currentTarget);
                return;
              }
              s.studioBrushCatalogHandlers?.toggle?.("desktop-dock", event.currentTarget);
            }}
            className="inline-flex min-h-8 pointer-coarse:min-h-11 items-center gap-1 rounded-full border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <SlidersHorizontal size={12} aria-hidden="true" />
            <span>{tx("브러시 랩")}</span>
          </button>

          {/* 빠른 도형 보정 토글 */}
          <button
            type="button"
            data-studio-quick-shape-toggle="true"
            aria-pressed={quickShapeActive}
            aria-label={tx("빠른 도형 보정 전환")}
            title={tx("그린 선을 직선, 원, 다각형으로 정리")}
            onClick={handleToggleQuickShape}
            className={cn(
              "inline-flex min-h-8 pointer-coarse:min-h-11 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              quickShapeActive
                ? "border-accent/50 bg-accent/15 text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <span>{quickShapeActive ? tx("도형 보정 켜짐") : tx("도형 보정")}</span>
          </button>

          {/* 캔버스 배율 표시 & 100% 원탭 리셋 */}
          <button
            type="button"
            data-studio-quick-zoom-reset="true"
            aria-label={tx("캔버스 배율 100% 초기화")}
            title={tx("캔버스 배율 100%로 맞추기")}
            onClick={handleResetZoom}
            className="inline-flex min-h-8 pointer-coarse:min-h-11 items-center gap-1 rounded-full border border-line bg-card px-2.5 py-1 text-xs font-semibold tabular-nums text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span data-testid="studio-appbar-zoom-percent">{zoomPercent}%</span>
          </button>

          <div className="ml-auto flex items-center gap-1">
            <button type="button" className={cn(buttonClass({ variant: s.quickAccessPaletteOpen ? "solid" : "quiet", size: "icon" }))} aria-pressed={Boolean(s.quickAccessPaletteOpen)} aria-label={tx("퀵 액세스")} title={`${tx("퀵 액세스")} · ${tx("자주 쓰는 명령")}`} onClick={() => s.setQuickAccessPaletteOpen?.((value: boolean) => !value)}>
              <Command size={16} aria-hidden="true" />
            </button>
            <button type="button" data-testid="drawing-appbar-help-button" className={cn(buttonClass({ variant: s.shortcutsOpen ? "solid" : "quiet", size: "icon" }))} aria-pressed={Boolean(s.shortcutsOpen)} aria-label={tx("단축키 및 입문 가이드")} title={`${tx("단축키와 시작 안내")} · ?`} onClick={() => s.setShortcutsOpen?.((value: boolean) => !value)}>
              <HelpCircle size={16} aria-hidden="true" />
            </button>
            <Link href={integratedHref} className={cn(buttonClass({ variant: "outline", size: "sm" }), "min-h-8 pointer-coarse:min-h-11 gap-1 px-2 text-xs font-bold")}>
              <PanelRight size={14} aria-hidden="true" />
              {tx("전체 스튜디오")}
            </Link>
            <button type="button" data-testid="drawing-appbar-advanced-close" aria-label={tx("고급 드로잉 옵션 닫기")} title={`${tx("고급 드로잉 옵션 닫기")} (Esc)`} onClick={closeAdvancedAndRestoreFocus} className={buttonClass({ variant: "quiet", size: "icon" })}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {/* 컴팩트/태블릿 다기종 44px 터치 타깃 빠른 드로잉 스트립 */}
      <div
        id="studio-drawing-mobile-quick-strip"
        role="toolbar"
        data-studio-mobile-quick-strip="true"
        hidden={!mobileStripVisible}
        aria-hidden={!mobileStripVisible}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            collapseMobileStripAndRestoreFocus();
          }
        }}
        className={cn(
          "items-center justify-between gap-1.5 overscroll-x-contain border-t border-line/60 py-1.5 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] md:hidden",
          mobileStripVisible ? "flex flex-wrap" : "hidden",
        )}
        aria-label={tx("모바일 빠른 드로잉 스트립")}
      >
        <button
          type="button"
          className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          aria-label={tx("모바일 브러시 시트 열기")}
          onClick={(event) => {
            if (s.isMobile) {
              s.setMobileSheet?.("draw");
              return;
            }
            s.studioBrushCatalogHandlers?.toggle?.("desktop-dock", event.currentTarget);
          }}
        >
          <Brush size={14} aria-hidden="true" />
          <span className="max-w-24 truncate">{brushName}</span>
        </button>

        <div className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-fg-2">
          <button
            type="button"
            className="inline-flex size-11 items-center justify-center rounded-full border border-line bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            aria-label={tx("모바일 브러시 크기 줄이기")}
            onClick={() => stepStrokeWidth(-2)}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <span className="min-w-10 text-center">{strokeWidth}px</span>
          <button
            type="button"
            className="inline-flex size-11 items-center justify-center rounded-full border border-line bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            aria-label={tx("모바일 브러시 크기 키우기")}
            onClick={() => stepStrokeWidth(2)}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            aria-label={tx("모바일 대칭 전환")}
            onClick={handleCycleSymmetry}
          >
            <Columns2 size={13} aria-hidden="true" />
            <span>{resolveSymmetryShortLabel(symmetryType)}</span>
          </button>
          <button
            type="button"
            data-testid="drawing-appbar-mobile-strip-dismiss"
            aria-label={tx("모바일 빠른 스트립 닫기")}
            title={tx("빠른 바 접기")}
            onClick={collapseMobileStripAndRestoreFocus}
            className="inline-flex size-11 items-center justify-center rounded-full border border-line bg-card text-fg-3 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
    {s.exportMenuOpen ? (
      <Suspense fallback={null}>
        <LazyStudioDrawingClarityExport session={s} triggerRef={exportToggleRef} />
      </Suspense>
    ) : null}
    {styleHubOpen && !s.canvasOnlyMode ? <Suspense fallback={null}><LazyStudioPersonalStyleQuickHubDialog open={styleHubOpen} onClose={() => setStyleHubOpen(false)} triggerRef={styleHubToggleRef} workTitle={docTitle} currentBrushName={brushName} /></Suspense> : null}
    </>
  );
}
