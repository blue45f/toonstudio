import {
  Check,
  Eye,
  EyeOff,
  Focus,
  LayoutGrid,
  MessageCircle,
  MonitorCog,
  MonitorSmartphone,
  Move,
  PenTool,
  RotateCcw,
  Rows3,
  Save,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  useEffect,
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { STUDIO_FLOATING_MENU_LAYOUTS } from "../studio-floating-menu-layouts";
import {
  arrangeStudioFloatingSurfaces,
  requestStudioFloatingSurfaceLayoutReset,
} from "../inspector/floating-surface-stack";
import {
  STUDIO_DESKTOP_FLOATING_QUERY,
  StudioDesktopFloatingSurface,
} from "../workspace/StudioDesktopFloatingSurface";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import {
  setStudioWorkspaceArranging,
  studioWorkspaceArrangingSnapshot,
  subscribeStudioWorkspaceArranging,
} from "../project/workspace-arrangement";
import { editorShellStatusText } from "../status-i18n/studio-editor-shell-status-i18n";
import { useStudioShellFloatingLayout } from "./studio-shell-floating-layout-context";
import { StudioShellFloatingTarget } from "./StudioShellFloatingTarget";
import { useStudioChromePortalTarget } from "./use-studio-chrome-portal-target";
import { STUDIO_SHELL_FLOATING_LAYOUT_OPEN_EVENT } from "./studio-shell-floating-layout-events";
import { requestStudioMobileDeviceGuide } from "./mobile-device-guide-channel";
import { useStudioDrawingClarity } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import {
  STUDIO_SHELL_FLOATING_SURFACES,
  STUDIO_SHELL_FLOATING_VISIBILITY_IDS,
  type StudioShellFloatingPresetId,
  type StudioShellFloatingSurfaceId,
  type StudioShellFloatingVisibilityId,
} from "./studio-shell-floating-layout";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { Switch } from "@/shared/components/ui/switch";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";

const PRESETS: readonly {
  readonly id: StudioShellFloatingPresetId;
  readonly label: readonly [ko: string, en: string];
  readonly description: readonly [ko: string, en: string];
}[] = [
  { id: "all", label: ["전체", "All"], description: ["모두 표시", "Show everything"] },
  { id: "canvas-focus", label: ["캔버스 집중", "Canvas focus"], description: ["지금 설정은 보관", "Keeps your current setup"] },
  { id: "production", label: ["제작", "Production"], description: ["문서·오프라인 도구", "Document and offline tools"] },
  { id: "collaboration", label: ["협업", "Collaboration"], description: ["채팅·통화", "Chat and calls"] },
];

/** 떠 있는 요소 정의(`studio-shell-floating-layout.ts`)는 한국어만 갖고 있어 영어 이름·설명을 여기서 짝 짓는다. */
const VISIBILITY_COPY_EN: Readonly<Record<StudioShellFloatingVisibilityId, { label: string; description: string; safety?: string }>> = {
  "workspace-switcher": { label: "Workspace · webtoon/drawing", description: "Top bar that switches the current document workspace" },
  "document-tools": { label: "Document tools", description: "Opens per-document helpers such as storyboard planning, translation and review" },
  "draft-save-status": { label: "Save status · draft save center", description: "Device checkpoints, server autosave and revision state", safety: "Shows automatically when saving fails or recovery needs attention." },
  "drawing-options": { label: "Drawing options", description: "Bottom bar for brush, eraser, shape, size and opacity" },
  "drawing-input": { label: "Pen input center", description: "Opens pen and touch diagnostics and per-task tuning" },
  "offline-readiness": { label: "Offline readiness", description: "Connection, offline resources and local work notes", safety: "Shows automatically on connection or storage warnings." },
  "collaboration": { label: "Chat · calls", description: "Peer chat, voice and video calls, screen sharing", safety: "Stays visible during a call so you keep end and mute controls." },
  "workspace-arrangement": { label: "Arrange tools", description: "Desktop tools that align panels and save or restore a layout", safety: "Shows while you arrange so you can finish or cancel." },
};

const TOGGLE_DEFINITIONS = STUDIO_SHELL_FLOATING_VISIBILITY_IDS.map((id) => {
  const definition = STUDIO_SHELL_FLOATING_SURFACES.find(
    (surface) => surface.visibilityId === id && surface.id !== "document-tools-panel",
  );
  if (!definition) throw new Error(`Missing shell floating definition: ${id}`);
  return definition;
});

function surfaceIdsForVisibility(
  id: StudioShellFloatingVisibilityId,
): readonly StudioShellFloatingSurfaceId[] {
  return STUDIO_SHELL_FLOATING_SURFACES
    .filter((surface) => surface.visibilityId === id)
    .map((surface) => surface.id);
}

export function StudioShellFloatingLayoutManager() {
  const shell = useStudioShellFloatingLayout();
  const menubar = useStudioChromePortalTarget("studio-menubar");
  const drawing = useStudioDrawingClarity()?.active === true || menubar?.dataset.studioDrawingClarityHeader === "true", bt = useBilingual("studio.drawingClarity");
  const desktop = useMediaQuery(STUDIO_DESKTOP_FLOATING_QUERY);
  const arranging = useSyncExternalStore(
    subscribeStudioWorkspaceArranging,
    studioWorkspaceArrangingSnapshot,
    () => false,
  );
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  // 폰·태블릿의 '기기 안내'는 쉬는 화면에 알약으로 떠 있지 않고 여기서 연다(편집 경로가 남긴 안내 표면이 있을 때만).
  const [deviceGuideSurface, setDeviceGuideSurface] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const externalTrigger = useRef<HTMLElement | null>(null);
  const restoreLauncherFocus = useCallback(() => {
    const editor = (menubar ?? launcherRef.current)?.closest('[data-studio-editor="true"]');
    const target = externalTrigger.current?.isConnected ? externalTrigger.current : drawing
      ? editor?.querySelector<HTMLElement>('[data-studio-clarity-more-trigger="true"]') : launcherRef.current;
    externalTrigger.current = null;
    target?.focus({ preventScroll: true });
  }, [drawing, menubar]);
  const closeManager = useCallback(() => { setOpen(false); restoreLauncherFocus(); }, [restoreLauncherFocus]);
  const configuredVisibleCount = STUDIO_SHELL_FLOATING_VISIBILITY_IDS
    .filter(shell.isConfiguredVisible).length;
  const visibleCount = STUDIO_SHELL_FLOATING_VISIBILITY_IDS
    .filter(shell.isVisible).length;
  const mountedVisibilityCount = STUDIO_SHELL_FLOATING_VISIBILITY_IDS
    .filter((id) => surfaceIdsForVisibility(id).some(shell.isSurfaceMounted)).length;
  const drawingAutoHideRunning = shell.autoHideWhileDrawing
    && shell.drawingAutoHideActive;

  useEffect(() => {
    const openManager = (event: Event): void => {
      const detail: unknown = (event as CustomEvent<unknown>).detail;
      const trigger = detail && typeof detail === "object" && "trigger" in detail ? detail.trigger : null;
      const editor = launcherRef.current?.closest('[data-studio-editor="true"]');
      if (trigger instanceof HTMLElement) {
        if (!trigger.isConnected || (editor && !editor.contains(trigger))) return;
        externalTrigger.current = trigger;
      }
      setOpen(true);
    };
    window.addEventListener(STUDIO_SHELL_FLOATING_LAYOUT_OPEN_EVENT, openManager);
    return () => window.removeEventListener(STUDIO_SHELL_FLOATING_LAYOUT_OPEN_EVENT, openManager);
  }, []);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented
        || event.key.toLowerCase() !== "l"
        || !event.shiftKey
        || !(event.metaKey || event.ctrlKey)
      ) return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    if (!open) return;
    setDeviceGuideSurface(document.querySelector("[data-studio-device-guide-surface]")?.getAttribute("data-studio-device-guide-surface") ?? null);
    panelRef.current?.querySelector<HTMLButtonElement>("button")?.focus({
      preventScroll: true,
    });
  }, [open]);

  useEffect(() => {
    if (!drawingAutoHideRunning || !open) return;
    setOpen(false);
  }, [drawingAutoHideRunning, open]);

  useEffect(() => {
    if (!shell.focusModeActive || !arranging) return;
    setStudioWorkspaceArranging(false);
  }, [arranging, shell.focusModeActive]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      if (arranging) {
        setStudioWorkspaceArranging(false);
        setNotice(bt("배치 편집을 완료했어요.", "Finished arranging."));
        return;
      }
      closeManager();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [arranging, bt, closeManager, open]);

  const actionClass = cn(
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line px-3",
    "text-xs font-bold text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
    STUDIO_FOCUS_RING,
  );

  const resetAll = (): void => {
    shell.resetAllSurfaces();
    requestStudioFloatingSurfaceLayoutReset();
    setNotice(bt("화면 도구와 열린 패널의 위치·크기·잠금을 기본값으로 되돌렸어요.", "Reset the position, size and lock of screen tools and open panels."));
  };


  const panel = (
    <div
      ref={panelRef}
      role={desktop ? undefined : "dialog"}
      aria-modal={desktop ? undefined : "false"}
      aria-label={desktop ? undefined : bt("보기 및 화면 도구 설정", "View and screen tool settings")}
      data-studio-shell-view-options-content="true"
      className={cn(
        "flex min-h-0 flex-col overflow-hidden [word-break:keep-all]",
        desktop
          ? "h-full"
          : "mb-2 max-h-[min(68dvh,40rem)] w-[min(28rem,calc(100vw-1.5rem))] rounded-2xl border border-line bg-panel shadow-[var(--elevation-2)] sm:max-h-[min(78dvh,46rem)]",
      )}
    >
            <header className="flex items-start gap-3 border-b border-line p-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <MonitorCog size={18} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-bold">{drawing ? bt("화면과 작업 환경", "Display and workspace") : desktop ? bt("화면 도구 작업공간", "Screen tool workspace") : bt("보기 · 화면 도구", "View · screen tools")}</h2>
                <p className="mt-1 text-xs leading-5 text-fg-3">
                  {bt("보일 것을 고르고, 배치 편집에서 직접 옮겨요.", "Choose what shows, then move it in arrange mode.")}
                </p>
              </div>
              {!desktop ? (
                <button
                  type="button"
                  aria-label={bt("보기 설정 닫기", "Close view settings")}
                  className={cn(actionClass, "size-11 shrink-0 px-0")}
                  onClick={() => {
                    closeManager();
                  }}
                >
                  <X size={16} aria-hidden />
                </button>
              ) : null}
            </header>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4">
              {deviceGuideSurface ? (
                <button
                  type="button"
                  data-studio-device-guide-open="true"
                  className={cn(actionClass, "w-full justify-start")}
                  onClick={(event) => requestStudioMobileDeviceGuide(deviceGuideSurface, event.currentTarget)}
                >
                  <MonitorSmartphone size={15} aria-hidden />
                  {bt("이 기기에서 할 수 있는 작업", "Tasks available on this device")}
                </button>
              ) : null}
              {shell.focusModeActive ? (
                <section
                  role="status"
                  data-studio-shell-focus-mode="true"
                  className="rounded-xl border border-accent/60 bg-accent-soft/35 p-3"
                >
                  <div className="flex items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-raised text-accent">
                      <Focus size={16} aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-fg">{bt("임시 캔버스 집중 보기", "Temporary canvas focus")}</p>
                      <p className="mt-1 text-xs leading-5 text-fg-3">
                        {bt("원래 보기를 누르면 전 구성으로 돌아가요.", "Restore view brings back your previous setup.")}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={cn(actionClass, "shrink-0 px-2.5")}
                      onClick={() => {
                        shell.exitFocusMode();
                        setNotice(bt("집중 보기 전 구성으로 되돌렸어요.", "Restored the setup from before focus view."));
                      }}
                    >
                      {bt("원래 보기", "Restore view")}
                    </button>
                  </div>
                </section>
              ) : null}

              <section aria-labelledby="studio-shell-floating-presets-heading">
                <h3 id="studio-shell-floating-presets-heading" className="text-xs font-bold">
                  {bt("빠른 보기", "Quick views")}
                </h3>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={preset.id === "canvas-focus"
                        ? shell.focusModeActive
                        : undefined}
                      className={cn(
                        actionClass,
                        "h-auto min-h-12 flex-col items-start px-3 py-2 text-left",
                        preset.id === "canvas-focus"
                          && shell.focusModeActive
                          && "border-accent bg-accent-soft text-accent",
                      )}
                      onClick={() => {
                        if (preset.id === "canvas-focus") {
                          if (shell.focusModeActive) {
                            shell.exitFocusMode();
                            setNotice(bt("집중 보기 전 구성으로 되돌렸어요.", "Restored the setup from before focus view."));
                          } else {
                            setStudioWorkspaceArranging(false);
                            shell.enterFocusMode();
                            setNotice(bt("지금 설정을 보관하고 캔버스 집중 보기를 켰어요.", "Kept your setup and turned on canvas focus."));
                          }
                          return;
                        }
                        shell.applyPreset(preset.id);
                        setNotice(bt(`${preset.label[0]} 보기로 바꿨어요.`, `Switched to ${preset.label[1]} view.`));
                      }}
                    >
                      <span className="text-xs text-fg">
                        {preset.id === "canvas-focus" && shell.focusModeActive
                          ? bt("집중 보기 해제", "Exit focus view")
                          : bt(...preset.label)}
                      </span>
                      <span className="text-xs font-medium text-fg-3">
                        {preset.id === "canvas-focus" && shell.focusModeActive
                          ? bt("전 설정으로 복원", "Restore previous setup")
                          : bt(...preset.description)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              <section aria-labelledby="studio-shell-floating-visibility-heading">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 id="studio-shell-floating-visibility-heading" className="text-xs font-bold">
                      {bt("화면에 보이는 요소", "Visible items")}
                    </h3>
                    <p className="mt-1 text-xs tabular-nums text-fg-3">
                      {bt(
                        `설정 ${configuredVisibleCount}/${STUDIO_SHELL_FLOATING_VISIBILITY_IDS.length} · 현재 보기 ${visibleCount} · 이 화면에서 사용 가능 ${mountedVisibilityCount}`,
                        `On ${configuredVisibleCount}/${STUDIO_SHELL_FLOATING_VISIBILITY_IDS.length} · showing ${visibleCount} · available here ${mountedVisibilityCount}`,
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 sm:justify-end">
                    <button
                      type="button"
                      className={cn(actionClass, "px-2.5")}
                      onClick={() => {
                        shell.showAll();
                        setNotice(bt("화면 도구를 모두 표시했어요.", "Showing all screen tools."));
                      }}
                    >
                      <Eye size={13} aria-hidden />{bt("모두 표시", "Show all")}
                    </button>
                    <button
                      type="button"
                      className={cn(actionClass, "px-2.5")}
                      onClick={() => {
                        shell.hideAll();
                        setNotice(bt("화면 도구를 숨겼어요. 이 단추는 남아 있어요.", "Hid screen tools. This button stays so you can bring them back."));
                      }}
                    >
                      <EyeOff size={13} aria-hidden />{bt("모두 숨김", "Hide all")}
                    </button>
                  </div>
                </div>

                <div className="mt-1">
                  {TOGGLE_DEFINITIONS.map((definition) => {
                    const checked = shell.isConfiguredVisible(definition.visibilityId);
                    const surfaceIds = surfaceIdsForVisibility(definition.visibilityId);
                    const mountedCount = surfaceIds.filter(shell.isSurfaceMounted).length;
                    const availabilityLabel = mountedCount === 0
                      ? bt("현재 화면에 없음", "Not on this screen")
                      : mountedCount === surfaceIds.length
                        ? surfaceIds.length === 1 ? bt("현재 사용 가능", "Available") : bt("모두 사용 가능", "All available")
                        : bt(`${mountedCount}/${surfaceIds.length} 현재 사용 가능`, `${mountedCount}/${surfaceIds.length} available`);
                    const copyEn = VISIBILITY_COPY_EN[definition.visibilityId];
                    const label = bt(definition.label, copyEn.label);
                    return (
                      <div
                        key={definition.id}
                        className="border-b border-line py-3 last:border-b-0"
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-fg">{label}</p>
                            <p className="mt-1 text-xs leading-5 text-fg-3">
                              {bt(definition.description, copyEn.description)}
                            </p>
                            {definition.safetyBehavior ? (
                              <p className="mt-1 text-xs leading-5 text-fg-2">
                                {bt(definition.safetyBehavior, copyEn.safety ?? definition.safetyBehavior)}
                              </p>
                            ) : null}
                          </div>
                          <Switch
                            checked={checked}
                            aria-label={checked
                              ? bt(`${definition.label} 숨기기`, `Hide ${label}`)
                              : bt(`${definition.label} 표시하기`, `Show ${label}`)}
                            onCheckedChange={() => {
                              shell.toggleVisible(definition.visibilityId);
                              setNotice(checked
                                ? bt(resolveJosa`${definition.label}을(를) 숨겼어요.`, `Hid ${label}.`)
                                : bt(resolveJosa`${definition.label}을(를) 표시하도록 설정했어요.`, `${label} will show.`));
                            }}
                          />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          <span
                            data-studio-shell-mounted-state={mountedCount > 0 ? "available" : "unavailable"}
                            className={cn(
                              "inline-flex min-h-6 items-center gap-1.5 text-xs font-bold",
                              mountedCount > 0 ? "text-success" : "text-fg-3",
                            )}
                          >
                            {/* 상태는 색과 모양이 함께 다르다: 쓸 수 있으면 채운 점, 없으면 빈 고리. */}
                            <span
                              aria-hidden
                              className={cn(
                                "size-2 shrink-0 rounded-full",
                                mountedCount > 0 ? "bg-success" : "border border-fg-3",
                              )}
                            />
                            {availabilityLabel}
                          </span>
                          <button
                            type="button"
                            aria-label={bt(`${definition.label} 위치를 기본값으로 복원`, `Reset ${label} position`)}
                            className={cn(actionClass, "shrink-0 px-2.5")}
                            onClick={() => {
                              for (const id of surfaceIds) {
                                shell.resetSurface(id);
                              }
                              setNotice(bt(`${definition.label} 위치를 기본값으로 복원했어요.`, `Reset ${label} position.`));
                            }}
                          >
                            <RotateCcw size={13} aria-hidden />{bt("위치 초기화", "Reset position")}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section aria-labelledby="studio-shell-floating-auto-hide-heading">
                <h3 id="studio-shell-floating-auto-hide-heading" className="text-xs font-bold">
                  {bt("그리는 동안", "While drawing")}
                </h3>
                <div
                  className={cn(
                    "mt-2 flex w-full items-start gap-3 rounded-xl border p-3 text-left",
                    shell.autoHideWhileDrawing
                      ? "border-accent/60 bg-accent-soft/35"
                      : "border-line bg-card",
                  )}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-raised text-accent">
                    <PenTool size={16} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-fg">
                      {bt("펜으로 그리는 동안 자동 숨김", "Auto-hide while drawing with a pen")}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-fg-3">
                      {bt("획이 끝나면 돌아와요. 저장 오류·오프라인·통화 조작은 계속 보여요.", "Returns when the stroke ends. Save errors, offline and call controls stay visible.")}
                    </p>
                  </div>
                  <Switch
                    checked={shell.autoHideWhileDrawing}
                    aria-label={bt("펜으로 그리는 동안 자동 숨김", "Auto-hide while drawing with a pen")}
                    onCheckedChange={(next) => {
                      shell.setAutoHideWhileDrawing(next);
                      setNotice(next
                        ? bt("펜으로 그리는 동안 화면 도구를 숨겨요.", "Screen tools hide while you draw with a pen.")
                        : bt("그리는 동안 자동 숨김을 껐어요.", "Turned off auto-hide while drawing."));
                    }}
                  />
                </div>
              </section>

              <details className="border-t border-line pt-2">
                <summary
                  id="studio-shell-floating-arrangement-heading"
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg text-xs font-bold text-fg",
                    STUDIO_FOCUS_RING,
                  )}
                >
                  <span>{bt("배치", "Arrange")}</span>
                  {arranging ? (
                    <span className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent">
                      {bt("배치 편집 중", "Arranging")}
                    </span>
                  ) : (
                    <span className="text-xs font-normal text-fg-3">
                      {bt("정렬 · 위치 복원", "Align & reset")}
                    </span>
                  )}
                </summary>
                <p className="mt-1 text-xs leading-5 text-fg-3">
                  {bt("열린 패널·플랫폼 규격을 끌어 옮기고 크기를 바꿔요.", "Drag open panels and platform specs to move and resize them.")}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={arranging}
                    className={cn(
                      actionClass,
                      arranging && "border-accent bg-accent-soft text-accent",
                    )}
                    onClick={() => {
                      if (!arranging) shell.exitFocusMode();
                      setStudioWorkspaceArranging(!arranging);
                      setNotice(arranging
                        ? bt("배치 편집을 완료했어요.", "Finished arranging.")
                        : bt("이동 손잡이를 켰어요. 요소를 끌어 옮기세요.", "Move handles are on. Drag items to place them."));
                    }}
                  >
                    {arranging
                      ? <Check size={15} aria-hidden />
                      : <Move size={15} aria-hidden />}
                    {arranging ? bt("배치 완료", "Done arranging") : bt("배치 편집", "Arrange")}
                  </button>
                  <button
                    type="button"
                    className={actionClass}
                    onClick={() => {
                      arrangeStudioFloatingSurfaces("edges");
                      setNotice(bt("열린 패널을 화면 가장자리에 붙였어요.", "Snapped open panels to the screen edges."));
                    }}
                  >
                    <Rows3 size={15} aria-hidden />{bt("가장자리 정렬", "Snap to edges")}
                  </button>
                  <button
                    type="button"
                    className={actionClass}
                    onClick={() => {
                      arrangeStudioFloatingSurfaces("cascade");
                      setNotice(bt("열린 패널을 계단식으로 놓았어요.", "Cascaded open panels."));
                    }}
                  >
                    <LayoutGrid size={15} aria-hidden />{bt("계단식 정렬", "Cascade")}
                  </button>
                  <button type="button" className={actionClass} onClick={resetAll}>
                    <RotateCcw size={15} aria-hidden />{bt("전체 위치 복원", "Reset all positions")}
                  </button>
                </div>
              </details>

            </div>

            <footer className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-fg-3">
              <span>
                {shell.authority === "sqlite-opfs"
                  ? bt("이 기기에 배치·표시 설정 저장됨", "Layout saved on this device")
                  : shell.authority === "checking"
                    ? editorShellStatusText("studio.editorShellStatus.floatingLayout.storageChecking", "설정 저장소 확인 중")
                    : bt("현재 탭에 설정 유지", "Kept for this tab only")}
              </span>
              <span className="inline-flex items-center gap-1">
                <Save size={12} aria-hidden />⌘/Ctrl + Shift + L
              </span>
            </footer>
            <p
              role="status"
              aria-live="polite"
              className={cn("border-t border-line px-4 py-2 text-xs text-accent", !notice && "sr-only")}
            >
              {notice}
            </p>
          </div>
  );

  return (
    <>
      <style>{`
        [data-studio-shell-layout-hidden="true"]{display:none!important}
        [data-studio-shell-drawing-auto-hidden="true"]{opacity:0!important;pointer-events:none!important;visibility:hidden!important}
      `}</style>
      {STUDIO_SHELL_FLOATING_SURFACES.map((definition) => (
        <StudioShellFloatingTarget
          key={definition.id}
          surfaceId={definition.id}
        />
      ))}

      {open && desktop ? (
        <StudioDesktopFloatingSurface
          surfaceId="shell-floating-layout-manager"
          label={drawing ? bt("화면과 작업 환경", "Display and workspace") : bt("보기 · 화면 도구", "View · screen tools")}
          defaultLayout={STUDIO_FLOATING_MENU_LAYOUTS.viewOptions}
          onClose={closeManager}
          minWidth={440}
          minHeight={480}
          maxWidth={760}
          maxHeight={900}
          insetTop={64}
          zIndexFloor={70}
          contentClassName="overflow-hidden"
          participatesInWorkspaceArrangement={false}
          rootDataAttributes={{
            "data-studio-shell-view-options-panel": "true",
            "data-studio-shortcut-boundary": "true",
          }}
        >
          {panel}
        </StudioDesktopFloatingSurface>
      ) : null}

      <div
        data-studio-shell-view-options="true"
        hidden={drawing && !open && !arranging && !shell.failure}
        data-studio-shell-drawing-auto-hide-active={drawingAutoHideRunning ? "true" : "false"}
        aria-hidden={drawingAutoHideRunning ? true : undefined}
        inert={drawingAutoHideRunning ? true : undefined}
        className={cn(
          "pointer-events-auto fixed bottom-[calc(var(--studio-canvas-bottom-inset,7rem)+0.75rem)] left-3 z-[70] max-w-[calc(100vw-1.5rem)] text-fg print:hidden lg:bottom-3 lg:left-1/2 lg:-translate-x-1/2",
          "transition-[opacity,transform] duration-150 motion-reduce:transition-none",
          drawingAutoHideRunning && "pointer-events-none translate-y-2 opacity-0",
        )}
      >
        {open && !desktop ? panel : null}

        <button
          ref={launcherRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-keyshortcuts="Control+Shift+L Meta+Shift+L"
          className={cn(
            // 떠 있는 면: 불투명 면·선 하나·그림자 하나, 반경 8px(알약 아님).
            "flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-4 [word-break:keep-all]",
            "text-xs font-bold text-fg shadow-[var(--elevation-2)] hover:bg-raised",
            (arranging || shell.focusModeActive) && "border-accent bg-accent-soft text-accent",
            STUDIO_FOCUS_RING,
          )}
          onClick={() => setOpen((value) => !value)}
        >
          {arranging
            ? <Move size={16} aria-hidden />
            : shell.focusModeActive
              ? <Focus size={16} aria-hidden />
              : <SlidersHorizontal size={16} aria-hidden />}
          {arranging ? bt("배치 편집 중", "Arranging") : shell.focusModeActive ? bt("집중 보기", "Focus view") : bt("보기 설정", "View settings")}
          <span
            className="rounded-md bg-raised px-1.5 py-0.5 text-xs tabular-nums text-fg-3"
            aria-label={bt(`현재 화면 도구 ${visibleCount}개 표시`, `${visibleCount} screen tools shown`)}
          >
            {bt(`${visibleCount}개`, `${visibleCount}`)}
          </span>
          {shell.failure ? (
            <MessageCircle size={13} aria-label={bt("설정 저장 제한", "Settings can't be saved")} />
          ) : null}
        </button>
      </div>
    </>
  );
}
