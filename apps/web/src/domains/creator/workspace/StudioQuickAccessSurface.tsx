import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { getStudioShortcuts, studioShortcutFor, subscribeStudioShortcuts } from "../shortcuts/studio-command-shortcut";
import { StudioQuickAccessDesktopSurface } from "./StudioQuickAccessDesktopSurface";
import { StudioQuickAccessMobileSurface } from "./StudioQuickAccessMobileSurface";
import { useStudioQuickAccessSurfaceLifecycle } from "./use-studio-quick-access-surface-lifecycle";

import type { StudioQuickAccessSurfaceProps } from "./quick-access-surface-types";

export type { StudioQuickAccessSurfaceProps } from "./quick-access-surface-types";

/** 작가가 설정에서 키를 바꿀 수 있는 빠른 액세스 명령과 카탈로그의 명령. */
const COMMAND_WITH_OWN_KEY: Readonly<Record<string, string>> = {
  pen: "tool.pen",
  eraser: "tool.eraser",
  fill: "tool.fill",
  eyedropper: "tool.eyedropper",
  select: "tool.select",
  transform: "tool.transform",
  "wet-mix": "tool.wet-mix",
  "dodge-burn": "tool.dodge-burn",
  "correct-current-stroke": "brush.correct-current-stroke",
  undo: "edit.undo",
  redo: "edit.redo",
  duplicate: "edit.duplicate",
  "fit-canvas": "view.fit-width",
};

/**
 * Responsive owner for Quick Access.
 *
 * Desktop uses reusable floating-window chrome; mobile deliberately stays a bounded modal sheet so
 * a palette cannot cover both the canvas and thumb dock.
 */
export function StudioQuickAccessSurface(props: StudioQuickAccessSurfaceProps) {
  const {
    state,
    catalog,
    isMobile,
    onStateChange,
    onExecute,
    onClose,
  } = props;
  const { descriptionId, surfaceRef } = useStudioQuickAccessSurfaceLifecycle(
    isMobile,
    onClose,
  );

  const shortcuts = useSyncExternalStore(subscribeStudioShortcuts, getStudioShortcuts, getStudioShortcuts);

  if (typeof document === "undefined") return null;
  const leafProps = {
    launchPoint: props.launchPoint,
    commandFocusRequest: props.commandFocusRequest,
    state,
    catalog: catalog.map((command) => ({
      ...command,
      shortcut: studioShortcutFor(COMMAND_WITH_OWN_KEY[command.id], shortcuts, command.shortcut),
    })),
    onStateChange,
    onExecute,
    onClose,
    descriptionId,
    surfaceRef,
  };

  return createPortal(
    isMobile ? (
      <div
        data-studio-quick-access-portal="true"
        className="pointer-events-none fixed inset-0 z-[70]"
      >
        <StudioQuickAccessMobileSurface {...leafProps} />
      </div>
    ) : (
      <div data-studio-quick-access-portal="true" className="contents">
        <StudioQuickAccessDesktopSurface {...leafProps} />
      </div>
    ),
    document.body,
  );
}
