import { useEffect, type RefObject } from "react";

import type { DrawingClarityState } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import type { StudioInspectorRoute } from "../studio-inspector-layout";
import type { StudioMobileSheet } from "../StudioMobileEditingDock";

export const STUDIO_INSPECTOR_PANEL_OPEN_EVENT = "studio-inspector-panel-open";
interface InspectorPanelOpenDetail {
  readonly editor: HTMLElement;
  readonly trigger: HTMLElement | null;
  handled: boolean;
}

function isPanelOpenDetail(value: unknown): value is InspectorPanelOpenDetail {
  return typeof value === "object" && value !== null
    && "editor" in value && value.editor instanceof HTMLElement
    && "trigger" in value && (value.trigger === null || value.trigger instanceof HTMLElement)
    && "handled" in value && typeof value.handled === "boolean";
}

/** 실제 편집기 소유자에게 열기를 요청한다. 다른 문서의 작업면에는 전달하지 않는다. */
export function requestStudioInspectorPanelOpen(editor: HTMLElement | null, trigger: HTMLElement | null): boolean {
  if (!editor || typeof window === "undefined") return false;
  const detail: InspectorPanelOpenDetail = { editor, trigger, handled: false };
  window.dispatchEvent(new CustomEvent<InspectorPanelOpenDetail>(STUDIO_INSPECTOR_PANEL_OPEN_EVENT, { detail }));
  return detail.handled;
}

/** 간결한 그리기 셸은 rightPanelOpen 대신 자신의 패널 상태를 사용한다. */
export function useStudioCompactInspectorOpen(
  editorRoot: RefObject<HTMLElement | null>,
  compact: boolean,
  clarity: DrawingClarityState | null,
): void {
  useEffect(() => {
    if (!compact || !clarity) return;
    const onOpen = (event: Event) => {
      const detail: unknown = event instanceof CustomEvent ? event.detail : null;
      if (!isPanelOpenDetail(detail) || detail.editor !== editorRoot.current) return;
      const trigger = detail.trigger?.isConnected ? detail.trigger : detail.editor;
      clarity.reveal("layers", trigger);
      detail.handled = true;
    };
    window.addEventListener(STUDIO_INSPECTOR_PANEL_OPEN_EVENT, onOpen);
    return () => { window.removeEventListener(STUDIO_INSPECTOR_PANEL_OPEN_EVENT, onOpen); };
  }, [clarity, compact, editorRoot]);
}

export function openStudioInspectorRouteSurface(input: {
  readonly editor: HTMLElement | null;
  readonly route: StudioInspectorRoute;
  readonly mobileSheetTarget: StudioMobileSheet | null;
  readonly selectRoute: (route: StudioInspectorRoute) => void;
  readonly setRightPanelOpen: (open: boolean) => void;
  readonly scheduleMobileSheet: (sheet: NonNullable<StudioMobileSheet>, beforeOpen: () => void) => void;
  readonly setSelectionReturnFocus: (value: boolean) => void;
  /** false 면 간결한 셸의 패널을 자동으로 열거나 덮어쓰지 않는다(초기 도구 복원 등 사용자 요청이 아닌 호출). */
  readonly revealCompactClarity?: boolean;
}): void {
  const active = typeof document === "undefined" ? null : document.activeElement;
  const trigger = active instanceof HTMLElement ? active : null;
  const returnToSelection = trigger?.matches('[data-studio-selection-properties-trigger="true"]') ?? false;
  input.selectRoute(input.route);
  const revealCompact = input.revealCompactClarity !== false;
  const compactOpened = revealCompact && requestStudioInspectorPanelOpen(input.editor, trigger);
  if (revealCompact || input.editor?.getAttribute("data-studio-drawing-clarity") !== "true") input.setRightPanelOpen(true);
  // 태블릿의 간결한 셸이 열렸으면 같은 속성 도구를 모바일 시트로 다시 열지 않는다.
  if (!compactOpened && input.mobileSheetTarget !== null) {
    input.scheduleMobileSheet(input.mobileSheetTarget, () => {
      if (input.mobileSheetTarget === "props") input.setSelectionReturnFocus(returnToSelection);
    });
  }
}
