/**
 * Studio chrome UI — toolbar, dock, and menu-shell primitives shared by StudioPage.
 *
 * Commercial drawing-app IA (names not cloned):
 * - Editor shell: Top Bar + left vertical Toolbar + center Canvas + right Properties/Layers
 *   + bottom Status Bar + Quick Actions (undo/redo/zoom/fit)
 *   Layout density modes Super Simple / Simple / Full
 * - CSP / Fresco: labeled tool groups
 * - Figma: edge-dock shell
 *
 * Canvas-max policy: chrome is dense, flush, and sticky — never steals vertical
 * space with marketing headers or multi-row wrap on desktop.
 *
 * Pure presentation only — no document state.
 */
import { StudioPopoverStickyCloseHeader } from "../studio-shell/StudioPopoverStickyCloseHeader";
import type { ReactElement, ReactNode } from "react";
import { createPortal } from "react-dom";

import type { StudioFloatingSurfaceLayout } from "../inspector/floating-surface";
import { handleStudioHorizontalWheel } from "../studio-horizontal-wheel";
import { STUDIO_DESKTOP_FLOATING_QUERY, StudioDesktopFloatingSurface } from "./StudioDesktopFloatingSurface";
import { localizeStudioRailShellText } from "../studio-rail-tool-localization";
import { useStudioWindowKeyboardFocus } from "../a11y/use-studio-window-keyboard-focus";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useI18n, useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

/* eslint-disable react-refresh/only-export-components -- chrome tokens shared with StudioPage toolbar shell */
export const STUDIO_ICON_SIZE = {
  subtab: 13,
  tool: 16,
  toolCompact: 15,
  dock: 18,
  header: 15,
  rail: 18,
  edge: 15,
  nav: 17,
  contextMenu: 13,
  context: 16,
  identity: 16,
} as const;

/** Default stroke for small chrome icons — slightly thicker reads cleaner at 14–16px. */
export const STUDIO_ICON_STROKE = 1.85;

const STUDIO_ICON_CLASS = "shrink-0 transition-colors duration-150";

type StudioChromeIconTone = "default" | "muted" | "accent" | "danger" | "warn" | "good";

export function studioChromeIconClass({
  tone = "default",
  active = false,
  disabled = false,
}: {
  tone?: StudioChromeIconTone;
  active?: boolean;
  disabled?: boolean;
}): string {
  return cn(
    STUDIO_ICON_CLASS,
    tone === "default" && "text-fg-2",
    tone === "muted" && "text-fg/55",
    tone === "accent" && "text-accent",
    tone === "danger" && "text-bad",
    tone === "warn" && "text-warn",
    tone === "good" && "text-good",
    active && !disabled && "text-accent",
    disabled && "opacity-60"
  );
}

/** Horizontal hairline between tool groups (CSP-style tool belt). */
export function StudioToolbarDivider({
  label,
  className,
}: {
  label?: string;
  className?: string;
}): ReactElement {
  if (label) {
    return (
      <span
        role="separator"
        aria-label={label}
        className={cn(
          "mx-0.5 hidden h-7 shrink-0 items-center gap-1 self-center lg:inline-flex",
          className
        )}
      >
        <span aria-hidden className="h-5 w-px bg-line-strong/70" />
        <span className="select-none text-xs font-bold uppercase tracking-wide text-fg-3">
          {label}
        </span>
        <span aria-hidden className="h-5 w-px bg-line-strong/70" />
      </span>
    );
  }
  return (
    <span
      role="separator"
      aria-hidden
      className={cn("mx-0.5 h-5 w-px shrink-0 self-center bg-line-strong/55", className)}
    />
  );
}

/** Desktop tool-group shell: keeps related actions visually clustered. */
export function StudioToolbarCluster({
  label,
  children,
  className,
  showCaption = false,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  /** Optional desktop caption under the cluster (draw-app IA). */
  showCaption?: boolean;
}): ReactElement {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        // The belt is a single-row horizontal scroller: clusters must keep their
        // intrinsic width. A max-w-full cap resolves against the scrollport, so a
        // cluster wider than the viewport clipped its own tail buttons under the
        // next cluster (e.g. 그리기 도구 "프레임" under 참조·3D "3D 캐릭터" at 320px).
        "flex shrink-0 flex-col items-stretch gap-px",
        className
      )}
    >
      <div
        className={cn(
          "flex items-center gap-0.5 rounded-xl border border-line/50 bg-card/40 p-0.5",
          "shadow-[inset_0_1px_0_oklch(0.97_0.01_85/0.05)]"
        )}
      >
        {children}
      </div>
      {showCaption ? (
        <span className="hidden select-none px-0.5 text-center text-xs font-semibold uppercase tracking-[0.1em] text-fg-3 lg:block">
          {label}
        </span>
      ) : null}
    </div>
  );
}

/** Outer tool-belt rail — full-width sticky chrome for the draw-app shell. */
export function StudioToolBelt({
  children,
  className,
  id = "studio-tool-belt",
  inert,
  "aria-hidden": ariaHidden,
  "aria-label": ariaLabel = "스튜디오 도구",
}: {
  children: ReactNode;
  className?: string;
  id?: string;
  inert?: boolean;
  "aria-hidden"?: boolean;
  "aria-label"?: string;
}): ReactElement {
  const lang = useI18n((state) => state.lang);
  const t = useT();
  return (
    <div
      id={id}
      role="toolbar"
      tabIndex={-1}
      aria-label={localizeStudioRailShellText(ariaLabel, lang, t)}
      aria-hidden={ariaHidden}
      inert={inert ? true : undefined}
      data-studio-tool-belt="true"
      onWheel={handleStudioHorizontalWheel}
      className={cn(
        // Single-row draw-app belt (Figma/CSP): horizontal scroll, never multi-row wrap.
        "sticky top-0 z-[30] flex max-w-full shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto",
        "border-b border-line bg-panel/95 px-2 py-1.5",
        // backdrop-filter 는 fixed 자손의 containing block 이 되어 데스크톱 파킹 시
        // 팝오버를 -100vw 쪽으로 끌고 감 → 블러는 모바일만, 팝오버는 포털 사용.
        "shadow-[0_1px_0_oklch(0.2_0.01_70/0.08)]",
        "[-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        "lg:gap-2 lg:px-2.5 lg:py-1.5",
        className
      )}
    >
      {children}
    </div>
  );
}

/** 툴바 그룹 팝오버 — document.body 포털. 레거시 툴벨트가 off-screen fixed 로 파킹돼 있어도 뷰포트 기준으로 표시된다.
 * 키보드로 연 창은 포커스를 받고 닫히면 여는 단추로 돌려준다(use-studio-window-keyboard-focus). */
export interface StudioFloatingToolPopoverDesktopWindow {
  readonly label: string;
  readonly onClose: () => void;
  readonly defaultLayout: StudioFloatingSurfaceLayout;
  readonly surfaceId?: string;
  readonly minWidth?: number;
  readonly minHeight?: number;
  readonly maxWidth?: number;
  readonly maxHeight?: number;
  readonly contentClassName?: string;
}

export function StudioFloatingToolPopover({
  open,
  children,
  className,
  id = "tool",
  desktopWindow,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
  id?: string;
  desktopWindow?: StudioFloatingToolPopoverDesktopWindow;
}): ReactElement | null {
  const desktop = useMediaQuery(STUDIO_DESKTOP_FLOATING_QUERY);
  useStudioWindowKeyboardFocus(`[data-studio-tool-popover="${id}"]`, open, desktopWindow?.onClose);
  if (!open || typeof document === "undefined") return null;
  if (desktop && desktopWindow) {
    return createPortal(
      <StudioDesktopFloatingSurface
        id={`studio-tool-popover-${id}`}
        surfaceId={desktopWindow.surfaceId ?? `tool-popover:${id}`}
        label={desktopWindow.label}
        defaultLayout={desktopWindow.defaultLayout}
        onClose={desktopWindow.onClose}
        minWidth={desktopWindow.minWidth}
        minHeight={desktopWindow.minHeight}
        maxWidth={desktopWindow.maxWidth}
        maxHeight={desktopWindow.maxHeight}
        contentClassName={cn(
          "min-h-0 overflow-auto p-2",
          desktopWindow.contentClassName,
        )}
        rootDataAttributes={{
          "data-studio-tool-popover": id,
          "data-studio-workspace-tool-popover": "true",
        }}
      >
        {children}
      </StudioDesktopFloatingSurface>,
      document.body,
    );
  }
  return createPortal(
    <div
      data-studio-tool-popover={id}
      role="dialog"
      aria-modal="false"
      aria-label={desktopWindow?.label}
      tabIndex={-1}
      className={cn("max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain", className)}
    >
      {desktopWindow ? <StudioPopoverStickyCloseHeader label={desktopWindow.label} closeAriaLabel={`${desktopWindow.label} 닫기`} onClose={desktopWindow.onClose} /> : null}
      {children}
    </div>,
    document.body,
  );
}

/**
 * Compact app menubar — document + file actions.
 * Outer shell is overflow-visible + z-50 so dropdowns are never clipped by the
 * horizontal scroll row (CSS: overflow-x:auto forces y clipping of absolute menus).
 */
export function StudioAppMenubar({
  children, subRow, className, id = "studio-menubar", "aria-label": ariaLabel = "문서 메뉴",
}: {
  children: ReactNode;
  /**
   * 앱바 하단 행. 데스크톱 맥락 옵션 바처럼 메뉴 행과 한 몸으로 읽혀야 하는 크롬을
   * 같은 테두리·배경 단위 안에 붙인다. 스크롤 행 밖에 렌더하므로 메뉴 드롭다운의
   * overflow 계약(위 주석)은 그대로 유지된다.
   */
  subRow?: ReactNode; className?: string; id?: string; "aria-label"?: string;
}): ReactElement {
  return (
    <div id={id} role="region" tabIndex={-1} aria-label={ariaLabel} data-testid="studio-menubar" data-studio-app-menubar="true"
      className={cn(
        // Sumo-class top bar — denser commercial app chrome, still canvas-max height.
        // Height grows with content (CSP 명령 바 second row) instead of a hard 44px:
        // a fixed height clipped the strip, and the immersive pill already relies on
        // the same auto/min-height shape in globals.css.
        "relative z-[50] min-h-11 shrink-0 border-b border-line",
        // Critical: do NOT put overflow-x-auto here — it clips File/Edit dropdowns.
        "overflow-visible", className
      )}
    >
      <a href="#studio-canvas-workspace" data-studio-skip-link="true" onClick={(event) => {
        const target = document.getElementById("studio-canvas-workspace") ?? document.getElementById("studio-workspace") ?? document.getElementById("main-content");
        if (target instanceof HTMLElement) { event.preventDefault(); target.focus({ preventScroll: true }); target.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }
      }} className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[300] focus:flex focus:min-h-11 focus:items-center focus:rounded-xl focus:border focus:border-line-strong focus:bg-fg focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-canvas focus:shadow-2xl focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-accent">캔버스로 이동</a>
      <div data-testid="studio-menubar-scroll" data-studio-app-menubar-scroll="true"
        className={cn(
          "flex min-h-11 w-full flex-nowrap items-center gap-2 px-2.5 sm:gap-2.5 sm:px-3",
          // Mobile actions are a bounded 44px icon cluster and all overlays use portals. Keeping
          // this lane visible prevents focus rings and the final Publish action from being hard
          // clipped by the top-bar shell. Desktop keeps the clipping boundary around its long
          // two-row application menu.
          "max-md:overflow-visible md:overflow-hidden"
        )}
      >{children}</div>
      {subRow ?? null}
    </div>
  );
}

/** Concepts/Ibis compact metric pill for the status bar. */
export function StudioHudPill({ children, className, title, accent, hidden }: {
  children: ReactNode;
  className?: string;
  title?: string;
  accent?: boolean;
  hidden?: boolean;
}): ReactElement {
  return (
    <span
      data-studio-hud-pill="true"
      data-studio-hud-pill-accent={accent ? "true" : undefined}
      title={title}
      hidden={hidden}
      className={cn(
        // 라이트·다크 테마 모두 배경 위에서 >= 4.5:1 대비를 유지한다.
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap [word-break:keep-all] [overflow-wrap:normal] rounded-lg border border-line-strong bg-card/95 px-2 py-0.5 backdrop-saturate-150 shadow-[0_1px_3px_oklch(0.12_0.01_70/0.14)] text-xs font-semibold tabular-nums tracking-tight text-fg",
        accent && "border-accent/50 bg-accent-soft text-accent",
        className,
        hidden && "hidden"
      )}
    >
      {children}
    </span>
  );
}

export { StudioQuickActionsBar, StudioStatusBar } from "./chrome-status-ui";
