import { Suspense, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cycleStudioStabilizerStrength } from "../workspace/draw-prefs";
import { normalizeQuickMenuSlots } from "../drawing/studio-quickmenu-preferences";
import {
  DEFAULT_QUICK_MENU_SLOTS,
  type QuickMenuActionId,
  type QuickMenuSlot,
} from "../drawing/studio-quickmenu-and-quickshape";
import { drawingCommandShortcut } from "./studio-drawing-command-shortcut";
import { mergeRadialQuickMenuSlots } from "./studio-radial-quickmenu-preferences";
import {
  formatStabilizerLabel,
  resolveNextSymmetryMode,
  type StudioRadialQuickWheelSlot,
} from "./studio-drawing-ergonomics-presets";
import type { StudioShortcutActionId } from "../studio-app-settings";
import type { StudioContextMiniDockMode } from "./StudioContextMiniDock";
import type { StudioShortcutHudCue } from "./StudioVisualShortcutHud";
import type { StudioDrawingErgonomicsSession } from "./StudioDrawingQuickErgonomicsBar";

const LazyStudioRadialQuickWheel = lazyRetry(
  () => import("./StudioRadialQuickWheel").then((module) => ({ default: module.StudioRadialQuickWheel })),
  "StudioRadialQuickWheel",
);
const LazyStudioContextMiniDock = lazyRetry(
  () => import("./StudioContextMiniDock").then((module) => ({ default: module.StudioContextMiniDock })),
  "StudioContextMiniDock",
);
const LazyStudioVisualShortcutHud = lazyRetry(
  () => import("./StudioVisualShortcutHud").then((module) => ({ default: module.StudioVisualShortcutHud })),
  "StudioVisualShortcutHud",
);

export interface StudioDrawingErgonomicsOverlaysProps {
  readonly session: StudioDrawingErgonomicsSession;
  readonly bt: (ko: string, en: string) => string;
  readonly blocked: boolean;
  readonly miniDockOpen: boolean;
  readonly miniDockMode: StudioContextMiniDockMode;
  readonly roundedWidth: number;
  readonly opacityPercent: number;
  readonly stabilizerSafe: number;
  readonly normalizedColor: string;
  readonly quickWheelOpen: boolean;
  readonly setQuickWheelOpen: (next: boolean) => void;
  readonly quickWheelAnchor: { readonly x: number; readonly y: number } | null;
  readonly setQuickWheelAnchor: (next: { readonly x: number; readonly y: number } | null) => void;
  readonly activeBrushName: string;
  readonly activeQuickMenuSlots: readonly QuickMenuSlot[];
  readonly radialSlots: readonly StudioRadialQuickWheelSlot[];
  readonly setRadialSlots: (next: readonly StudioRadialQuickWheelSlot[]) => void;
  readonly setLocalQuickMenuSlots: (next: readonly QuickMenuSlot[]) => void;
  readonly shortcutCue: StudioShortcutHudCue | null;
  readonly pushCue: (keycap: string, label: string, value?: string) => void;
  readonly onOpenLayers: () => void;
  readonly onQuickWheelAction: (actionId: QuickMenuActionId, labelKo: string) => void;
}

/** 캔버스 뷰포트 포털 오버레이(미니 독, 방사형 퀵 휠, 단축키 HUD) 묶음. */
export function StudioDrawingErgonomicsOverlays({
  session: s,
  bt,
  blocked,
  miniDockOpen,
  miniDockMode,
  roundedWidth,
  opacityPercent,
  stabilizerSafe,
  normalizedColor,
  quickWheelOpen,
  setQuickWheelOpen,
  quickWheelAnchor,
  setQuickWheelAnchor,
  activeBrushName,
  activeQuickMenuSlots,
  radialSlots,
  setRadialSlots,
  setLocalQuickMenuSlots,
  shortcutCue,
  pushCue,
  onOpenLayers,
  onQuickWheelAction,
}: StudioDrawingErgonomicsOverlaysProps) {
  const keyOf = (id: StudioShortcutActionId) => drawingCommandShortcut(s.appSettings, id, "").display ?? "";
  const renderViewportOverlay = (overlay: ReactNode) =>
    typeof document !== "undefined" ? createPortal(overlay, document.body) : overlay;

  return (
    <>
      {miniDockOpen
        ? renderViewportOverlay(
            <Suspense fallback={null}>
              <div className="fixed bottom-[max(4rem,calc(var(--studio-canvas-bottom-inset,0px)+0.75rem),calc(env(safe-area-inset-bottom)+4rem))] left-1/2 z-[45] max-w-[calc(100vw-max(1.5rem,env(safe-area-inset-left)+env(safe-area-inset-right)))] -translate-x-1/2">
                <LazyStudioContextMiniDock
                  mode={miniDockMode}
                  strokeWidth={roundedWidth}
                  onStrokeWidthChange={(next) => {
                    s.setStrokeWidth(next);
                    pushCue(`${keyOf("brush-smaller")} ${keyOf("brush-larger")}`.trim(), bt("브러시 두께", "Brush size"), `${next}px`);
                  }}
                  opacityPercent={opacityPercent}
                  stabilizer={stabilizerSafe}
                  onCycleStabilizer={() => {
                    s.setStabilizer((current) => {
                      const next = cycleStudioStabilizerStrength(current);
                      pushCue("S", bt("손떨림 보정", "Stabilizer"), formatStabilizerLabel(next, bt));
                      return next;
                    });
                  }}
                  color={normalizedColor}
                  symmetryActive={
                    typeof s.symmetryType === "string" &&
                    s.symmetryType !== "off" &&
                    s.symmetryType !== "none"
                  }
                  onToggleSymmetry={() => {
                    const next = resolveNextSymmetryMode(s.symmetryType);
                    s.changeStudioSymmetryType?.(next);
                    pushCue("", bt("대칭 자", "Symmetry"), next);
                  }}
                  flipActive={Boolean(s.canvasFlipH)}
                  onToggleFlip={() => {
                    s.studioOptionsBarsHandlers?.toggleCanvasFlip?.();
                    pushCue(keyOf("flip-canvas"), bt("좌우 반전", "Flip view"));
                  }}
                  disabled={blocked}
                  onOpenQuickWheel={() => {
                    setQuickWheelAnchor(null);
                    setQuickWheelOpen(true);
                  }}
                  onReturnToPen={() => s.activatePrimaryCanvasTool("draw", "pen")}
                  onOpenLayers={onOpenLayers}
                  onToggleBg3d={() => s.studioLeftToolRailHandlers.toggleBg3dEditor()}
                />
              </div>
            </Suspense>,
          )
        : null}

      {quickWheelOpen
        ? renderViewportOverlay(
            <Suspense fallback={null}>
              <LazyStudioRadialQuickWheel
                open={quickWheelOpen}
                anchor={quickWheelAnchor}
                slots={mergeRadialQuickMenuSlots(activeQuickMenuSlots ?? DEFAULT_QUICK_MENU_SLOTS, radialSlots)}
                slotCount={8}
                activeToolLabel={activeBrushName}
                strokeWidth={roundedWidth}
                shortcutHint="Q"
                onSelectAction={(actionId, slot) => onQuickWheelAction(actionId, slot.labelKo)}
                onSlotsChange={(nextSlots) => {
                  setRadialSlots(nextSlots);
                  const legacySlots = normalizeQuickMenuSlots(nextSlots);
                  setLocalQuickMenuSlots(legacySlots);
                  s.onChangeQuickMenuSlots?.(legacySlots);
                }}
                onClose={() => setQuickWheelOpen(false)}
              />
            </Suspense>,
          )
        : null}

      {shortcutCue
        ? renderViewportOverlay(
            <Suspense fallback={null}>
              <LazyStudioVisualShortcutHud cue={shortcutCue} />
            </Suspense>,
          )
        : null}
    </>
  );
}
