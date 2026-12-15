import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";

import type { StudioFloatingSurfaceLayout } from "../inspector/floating-surface";
import { StudioDesktopFloatingSurface } from "../workspace/StudioDesktopFloatingSurface";
import { useStudioWindowKeyboardFocus } from "../a11y/use-studio-window-keyboard-focus";

const PROJECT_CENTER_DEFAULT_LAYOUT: StudioFloatingSurfaceLayout = {
  version: 2,
  xRatio: 1,
  yRatio: 0.04,
  width: 704,
  height: 760,
  dock: "right",
  positionLocked: false,
  sizeLocked: false,
};

export interface StudioProjectCenterSurfaceProps {
  readonly desktop: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

function handleProjectAction(
  event: ReactMouseEvent<HTMLDivElement>,
  onClose: () => void,
): void {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (button && !button.dataset.projectKeepOpen) {
    globalThis.setTimeout(onClose, 0);
  }
}
export function StudioProjectCenterSurface({
  desktop,
  onClose,
  children,
}: StudioProjectCenterSurfaceProps) {
  // 이 표면은 열려 있는 동안에만 마운트된다. 메뉴바의 "프로젝트 센터" 단추를 키보드로 눌렀다면 포커스를 받는다.
  useStudioWindowKeyboardFocus("#studio-project-actions-menu", true, onClose);
  const mobileDialogProps = {
    id: "studio-project-actions-menu",
    "data-studio-project-actions-menu": "true",
    role: "dialog",
    "aria-label": "프로젝트 센터",
    tabIndex: -1,
  } as const;
  const content = (
    <div
      {...(desktop ? {} : mobileDialogProps)}
      onClickCapture={(event) => handleProjectAction(event, onClose)}
      className={desktop
        ? "grid h-full min-h-0 grid-cols-2 gap-2 overflow-y-auto overscroll-contain p-2.5 [scrollbar-gutter:stable] @xl:grid-cols-3 [&>button]:min-h-11 [&>button]:min-w-0 [&>button]:justify-start [&>label]:min-h-11 [&>label]:min-w-0 [&>label]:justify-start"
        : "fixed inset-x-2 top-12 z-[100] grid max-h-[calc(100dvh-4rem)] grid-cols-2 gap-2 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel/95 p-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl backdrop-blur-xl [scrollbar-gutter:stable] sm:grid-cols-3 sm:inset-x-auto sm:right-3 sm:w-[min(44rem,calc(100vw-1.5rem))] [&>button]:min-h-11 [&>button]:justify-start [&>label]:min-h-11 [&>label]:justify-start"}
    >
      {children}
    </div>
  );

  if (!desktop) return content;
  return (
    <StudioDesktopFloatingSurface
      id="studio-project-actions-menu"
      surfaceId="project-center"
      label="프로젝트 센터"
      defaultLayout={PROJECT_CENTER_DEFAULT_LAYOUT}
      onClose={onClose}
      minWidth={440}
      minHeight={360}
      maxWidth={980}
      maxHeight={1100}
      contentClassName="min-h-0 overflow-hidden"
      rootDataAttributes={{
        "data-studio-project-actions-menu": "true",
      }}
    >
      {content}
    </StudioDesktopFloatingSurface>
  );
}
