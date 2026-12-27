import { CheckCircle2, CloudOff, Eye, FlipHorizontal2, RefreshCw, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { StudioColorBlindFilterDefs, colorBlindFilterStyle } from "../color/StudioColorBlindPreview";
import { getStudioCommandExecutionBindings, subscribeStudioCommandExecutionBindings } from "../hardware/command-execution-registry";
import type { CvdMode } from "../studio-color-vision-model";
import { StudioColorBlindPreviewToggle } from "../StudioColorBlindPreviewToggle";
import { EMPTY_STUDIO_SAVE_SYNC_SIGNALS, resolveSaveSyncStatusFromSignals, type StudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import type { StudioCanvasFocusSaveState } from "./studio-canvas-focus-save-state";

interface StudioCanvasQuickProofPopoverProps {
  readonly saveState: StudioCanvasFocusSaveState; readonly saving?: boolean; readonly saveSyncStore?: StudioSaveSyncSignalStore;
  readonly isOffline?: boolean; readonly flippedHorizontal?: boolean; readonly rotationDegrees?: number; readonly colorVisionMode?: CvdMode;
  readonly onToggleFlipHorizontal?: () => void; readonly onResetRotation?: () => void;
  readonly onChangeColorVisionMode?: (mode: CvdMode) => void; readonly onOpenChange?: (open: boolean) => void;
}

const NOOP_SUB = () => () => {};
const FOCUS_RING = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const ACTION_BTN = cn("inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold tabular-nums transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-45", FOCUS_RING);
const CVD_CMDS: Readonly<Record<CvdMode, string>> = {
  none: "view.color-vision-original", grayscale: "view.color-vision-grayscale",
  protanopia: "view.color-vision-protanopia", deuteranopia: "view.color-vision-deuteranopia", tritanopia: "view.color-vision-tritanopia",
};
const findViewport = (): HTMLElement | null =>
  typeof document === "undefined" ? null : document.querySelector<HTMLElement>("[data-studio-post-processing-scope]") ?? document.querySelector<HTMLElement>("[data-studio-canvas-viewport]");
function readOfflineSignal(): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (typeof document === "undefined") return false;
  const cloud = document.querySelector("[data-studio-save-sync-status-center] [data-studio-cloud-sync-status]")?.getAttribute("data-studio-cloud-sync-status");
  const bar = document.querySelector("[data-studio-save-status-bar]")?.getAttribute("data-save-state");
  return cloud === "offline" || bar === "offline" || bar === "server-unavailable";
}
function readAngle(label: string | undefined, target: HTMLElement | null): number {
  const fromLabel = label ? /(-?\d+(?:\.\d+)?)°/u.exec(label) : null;
  if (fromLabel) return Number(fromLabel[1]);
  const attr = target?.dataset.studioProofRotation ?? target?.getAttribute("data-studio-canvas-rotation");
  if (attr && Number.isFinite(Number(attr))) return Number(attr);
  const css = target ? /rotate\((-?\d+(?:\.\d+)?)deg\)/u.exec(target.style.transform) : null;
  return css ? Number(css[1]) : 0;
}
const readDomCvd = (target: HTMLElement | null): CvdMode | null =>
  ((target ? /url\(["']?#cvd-(grayscale|protanopia|deuteranopia|tritanopia)["']?\)/u.exec(target.style.filter)?.[1] : undefined) as CvdMode | undefined) ?? null;
const readKonvaFlip = (): boolean | null => {
  const stages = (globalThis as { readonly Konva?: { readonly stages?: readonly { readonly scaleX?: () => number }[] } }).Konva?.stages;
  const sx = Array.isArray(stages) ? stages[0]?.scaleX?.() : undefined;
  return typeof sx === "number" ? sx < 0 : null;
};

export function StudioCanvasQuickProofPopover({
  saveState, saving = false, saveSyncStore, isOffline, flippedHorizontal, rotationDegrees, colorVisionMode,
  onToggleFlipHorizontal, onResetRotation, onChangeColorVisionMode, onOpenChange,
}: StudioCanvasQuickProofPopoverProps) {
  const bt = useBilingual("studio.canvasFocus.quickProof");
  const dialogId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null), dialogRef = useRef<HTMLDivElement>(null);
  const flipBtnRef = useRef<HTMLButtonElement>(null), closeBtnRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [localView, setLocalView] = useState<{ flip: boolean; cvd: CvdMode; angle: number | null; defs: boolean }>({ flip: false, cvd: "none", angle: null, defs: false });
  const [offlineSignal, setOfflineSignal] = useState(readOfflineSignal);
  const bindings = useSyncExternalStore(subscribeStudioCommandExecutionBindings, getStudioCommandExecutionBindings, getStudioCommandExecutionBindings);
  const signals = useSyncExternalStore(saveSyncStore ? saveSyncStore.subscribe : NOOP_SUB, () => (saveSyncStore ? saveSyncStore.getSignals() : EMPTY_STUDIO_SAVE_SYNC_SIGNALS), () => EMPTY_STUDIO_SAVE_SYNC_SIGNALS);
  const storeStatus = saveSyncStore ? resolveSaveSyncStatusFromSignals(signals) : null;

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const syncOffline = () => setOfflineSignal(readOfflineSignal());
    syncOffline();
    const observer = typeof MutationObserver === "function" ? new MutationObserver(syncOffline) : null;
    observer?.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-studio-cloud-sync-status", "data-save-state"] });
    for (const ev of ["online", "offline", "toonstudio:save-sync-updated"] as const) window.addEventListener(ev, syncOffline);
    return () => { observer?.disconnect(); for (const ev of ["online", "offline", "toonstudio:save-sync-updated"] as const) window.removeEventListener(ev, syncOffline); };
  }, []);
  const setOpenState = useCallback((next: boolean) => { setOpen(next); onOpenChange?.(next); }, [onOpenChange]);
  const closeAndFocus = useCallback(() => { setOpenState(false); triggerRef.current?.focus({ preventScroll: true }); }, [setOpenState]);
  const flipBind = bindings.get("view.flip-horizontal"), rotBind = bindings.get("view.reset-rotation");
  const cvdBindings = Object.values(CVD_CMDS).map((id) => bindings.get(id)).filter((b): b is NonNullable<typeof b> => b !== undefined);
  const viewport = open ? findViewport() : null;
  const activeFlip = flippedHorizontal ?? localView.flip, activeCvd = colorVisionMode ?? localView.cvd;
  const activeAngle = rotationDegrees ?? (rotBind ? readAngle(rotBind.label, null) : (localView.angle ?? readAngle(undefined, viewport)));
  const canFlip = onToggleFlipHorizontal ? true : flipBind ? !flipBind.disabled : Boolean(viewport);
  const canResetRot = onResetRotation ? rotationDegrees !== 0 : rotBind ? !rotBind.disabled : Boolean(viewport && activeAngle !== 0);
  const canCvd = onChangeColorVisionMode ? true : cvdBindings.length > 0 ? cvdBindings.some((b) => !b.disabled) : Boolean(viewport);
  const handleFlip = useCallback(() => {
    const next = !activeFlip;
    if (onToggleFlipHorizontal) { onToggleFlipHorizontal(); if (flippedHorizontal === undefined) setLocalView((v) => ({ ...v, flip: next })); return; }
    if (flipBind) { if (flipBind.disabled) return; flipBind.execute(); setLocalView((v) => ({ ...v, flip: next })); return; }
    const target = findViewport();
    if (!target) return;
    target.dataset.studioProofFlipH = next ? "true" : "false";
    const base = target.style.transform.replace(/\s*scaleX\(-1\)/gu, "").trim();
    target.style.transform = next ? `${base} scaleX(-1)`.trim() : base;
    setLocalView((v) => ({ ...v, flip: next }));
  }, [activeFlip, flipBind, flippedHorizontal, onToggleFlipHorizontal]);
  const handleResetRot = useCallback(() => {
    if (onResetRotation) { onResetRotation(); setLocalView((v) => ({ ...v, angle: 0 })); return; }
    if (rotBind) { if (rotBind.disabled) return; rotBind.execute(); setLocalView((v) => ({ ...v, angle: 0 })); return; }
    const target = findViewport();
    if (!target) return;
    target.dataset.studioProofRotation = "0";
    target.style.transform = target.style.transform.replace(/\s*rotate\([^)]*\)/gu, "").trim();
    setLocalView((v) => ({ ...v, angle: 0 }));
  }, [onResetRotation, rotBind]);
  const handleCvd = useCallback((mode: CvdMode) => {
    if (onChangeColorVisionMode) { onChangeColorVisionMode(mode); if (colorVisionMode === undefined) setLocalView((v) => ({ ...v, cvd: mode })); return; }
    const bind = bindings.get(CVD_CMDS[mode]);
    if (bind) { if (bind.disabled) return; bind.execute(); setLocalView((v) => ({ ...v, cvd: mode })); return; }
    if (Object.values(CVD_CMDS).some((id) => bindings.has(id))) return;
    const target = findViewport();
    if (!target) return;
    const base = target.style.filter.replace(/\s*url\(["']?#cvd-[a-z]+["']?\)/gu, "").trim();
    target.style.filter = [base, colorBlindFilterStyle(mode).filter ?? ""].filter(Boolean).join(" ");
    setLocalView((v) => ({ ...v, cvd: mode, defs: mode !== "none" && (v.defs || !document.getElementById("cvd-grayscale")) }));
  }, [bindings, colorVisionMode, onChangeColorVisionMode]);
  const liveRef = useRef({ canFlip, handleFlip, flippedHorizontal, colorVisionMode, rotationDegrees, hasRotBind: Boolean(rotBind) });
  liveRef.current = { canFlip, handleFlip, flippedHorizontal, colorVisionMode, rotationDegrees, hasRotBind: Boolean(rotBind) };

  useEffect(() => {
    if (!open) return undefined;
    const target = findViewport(), kf = readKonvaFlip(), dc = readDomCvd(target);
    setLocalView((v) => ({
      ...v,
      flip: liveRef.current.flippedHorizontal === undefined && (kf !== null || target?.dataset.studioProofFlipH !== undefined) ? (kf ?? target?.dataset.studioProofFlipH === "true") : v.flip,
      cvd: liveRef.current.colorVisionMode === undefined && dc !== null ? dc : v.cvd,
      angle: liveRef.current.rotationDegrees === undefined && !liveRef.current.hasRotBind ? readAngle(undefined, target) : v.angle,
    }));
    (flipBtnRef.current && !flipBtnRef.current.disabled ? flipBtnRef.current : closeBtnRef.current)?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => { if (e.target instanceof Element && !dialogRef.current?.contains(e.target) && !triggerRef.current?.contains(e.target)) setOpenState(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeAndFocus(); return; }
      if ((e.key === "h" || e.key === "H") && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) && liveRef.current.canFlip) { e.preventDefault(); e.stopPropagation(); liveRef.current.handleFlip(); }
    };
    document.addEventListener("pointerdown", onDown); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, closeAndFocus, setOpenState]);

  const offline = isOffline === true || offlineSignal || (saveSyncStore !== undefined && (!signals.isOnline || storeStatus?.cloudSyncStatus === "offline"));
  const syncing = !offline && (saving || saveState === "saving" || storeStatus?.cloudSyncStatus === "pending" || (storeStatus?.pendingOperationsCount ?? 0) > 0);
  const sync = offline ? { kind: "offline", dot: "bg-warn", label: bt("오프라인 보호", "Protected offline"), Icon: CloudOff }
    : syncing ? { kind: "syncing", dot: "bg-accent", label: bt("동기화 중", "Syncing"), Icon: RefreshCw }
    : saveState === "attention" ? { kind: "attention", dot: "bg-warn", label: bt("보관 확인 필요", "Check save"), Icon: CloudOff }
    : saveState === "unsaved" ? { kind: "unsaved", dot: "bg-fg-3", label: bt("저장 대기", "Not saved yet"), Icon: RefreshCw }
    : { kind: "saved", dot: "bg-good", label: bt("로컬 저장됨", "Saved locally"), Icon: CheckCircle2 };
  const proofLabel = bt("보기 교정", "View proof");
  const proofActive = activeFlip || activeCvd !== "none" || activeAngle !== 0;

  return (
    <>
      <button ref={triggerRef} type="button" data-studio-focus-proof-trigger="true" data-studio-proof-sync-status={sync.kind} aria-label={`${proofLabel} · ${sync.label}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? dialogId : undefined} onClick={() => setOpenState(!open)} className={cn("relative inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-0 sm:px-2.5 text-xs font-semibold whitespace-nowrap [word-break:keep-all] tabular-nums transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING, proofActive || open ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg")}>
        <Eye size={15} aria-hidden="true" /><span className="hidden sm:inline">{proofLabel}</span>
        <span data-studio-proof-sync-dot="true" data-sync-status={sync.kind} aria-hidden="true" className={cn("pointer-events-none absolute right-1.5 top-1.5 size-1.5 shrink-0 rounded-full sm:static", sync.dot)} />
      </button>
      {localView.defs ? <StudioColorBlindFilterDefs /> : null}
      {open && typeof document !== "undefined" ? createPortal(
        <div ref={dialogRef} id={dialogId} role="dialog" aria-modal="false" aria-label={proofLabel} data-studio-canvas-quick-proof-popover="true" className="fixed right-2 top-12 z-[64] w-[min(21rem,calc(100vw-1rem))] space-y-3 rounded-2xl border border-line bg-card p-3 text-fg shadow-[var(--elevation-3)] [word-break:keep-all] print:hidden">
          <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
            <p role="status" data-studio-proof-sync-line="true" data-sync-status={sync.kind} className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-fg">
              <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", sync.dot)} /><sync.Icon size={13} aria-hidden="true" className="shrink-0 text-fg-2" /><span className="truncate">{sync.label}</span>
            </p>
            <button ref={closeBtnRef} type="button" onClick={closeAndFocus} aria-label={bt("보기 교정 닫기", "Close view proof")} className={cn("inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-transparent text-fg-2 transition-colors hover:border-line hover:bg-raised hover:text-fg motion-reduce:transition-none", FOCUS_RING)}><X size={15} aria-hidden="true" /></button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button ref={flipBtnRef} type="button" disabled={!canFlip} data-studio-proof-action="flip-horizontal" aria-pressed={activeFlip} aria-keyshortcuts="H" onClick={handleFlip} className={cn(ACTION_BTN, activeFlip ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg hover:bg-raised")}><FlipHorizontal2 size={15} aria-hidden="true" /><span>{bt("좌우 반전", "Flip H")}</span><kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-[10px] leading-none text-fg-2">H</kbd></button>
            <button type="button" disabled={!canResetRot} data-studio-proof-action="reset-rotation" onClick={handleResetRot} className={cn(ACTION_BTN, "border-line bg-panel text-fg hover:bg-raised")}><RotateCcw size={15} aria-hidden="true" /><span>{activeAngle !== 0 ? `${bt("각도 0° 맞춤", "Reset 0°")} · ${activeAngle}°` : bt("각도 0° 맞춤", "Reset 0°")}</span></button>
          </div>
          <div className="space-y-1.5 border-t border-line pt-2.5">
            <p className="text-xs font-semibold text-fg-2">{bt("색약·흑백 명도 교정", "Color vision & grayscale")}</p>
            <StudioColorBlindPreviewToggle value={activeCvd} onChange={handleCvd} layout="wrap" disabled={!canCvd} />
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
