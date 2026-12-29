import type { ReactElement, ReactNode } from "react";
import { createPortal } from "react-dom";

import { useStudioWindowKeyboardFocus } from "../a11y/use-studio-window-keyboard-focus";
import type { StudioFloatingSurfaceLayout } from "../inspector/floating-surface";
import { StudioPopoverStickyCloseHeader } from "../studio-shell/StudioPopoverStickyCloseHeader";
import { STUDIO_DESKTOP_FLOATING_QUERY, StudioDesktopFloatingSurface } from "./StudioDesktopFloatingSurface";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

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
  const bt = useBilingual("studio.tools");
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
      {desktopWindow ? <StudioPopoverStickyCloseHeader label={desktopWindow.label} closeAriaLabel={bt(`${desktopWindow.label} 닫기`, `Close ${desktopWindow.label}`)} onClose={desktopWindow.onClose} /> : null}
      {children}
    </div>,
    document.body,
  );
}
