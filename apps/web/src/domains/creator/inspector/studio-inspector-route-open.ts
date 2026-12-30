import { useEffect, type RefObject } from "react";

import type { DrawingClarityState } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import type { StudioInspectorRoute } from "../studio-inspector-layout";
import type { StudioMobileSheet } from "../StudioMobileEditingDock";

export const STUDIO_INSPECTOR_PANEL_OPEN_EVENT = "studio-inspector-panel-open";
interface InspectorPanelOpenDetail {
  readonly editor: HTMLElement;
  readonly trigger: HTMLElement | null;
  readonly fromSearch: boolean;
  handled: boolean;
}

function isPanelOpenDetail(value: unknown): value is InspectorPanelOpenDetail {
  return typeof value === "object" && value !== null
    && "editor" in value && value.editor instanceof HTMLElement
    && "trigger" in value && (value.trigger === null || value.trigger instanceof HTMLElement)
    && "handled" in value && typeof value.handled === "boolean";
}

/** 실제 편집기 소유자에게 열기를 요청한다. 다른 문서의 작업면에는 전달하지 않는다. */
export function requestStudioInspectorPanelOpen(editor: HTMLElement | null, trigger: HTMLElement | null, fromSearch = false): boolean {
  if (!editor || typeof window === "undefined") return false;
  const detail: InspectorPanelOpenDetail = { editor, trigger, fromSearch, handled: false };
  window.dispatchEvent(new CustomEvent<InspectorPanelOpenDetail>(STUDIO_INSPECTOR_PANEL_OPEN_EVENT, { detail }));
  return detail.handled;
}

const PRESSABLE = 'button,[role="button"],a[href],[role^="menuitem"],[role="tab"],[role="option"],summary,input,select';

/** 누른 단추가 없는 요청인가(초점이 문서 몸통·작업 영역 같은 큰 칸에 있을 때). 편집기가 스스로 연 요청이다. */
function isUnpromptedRequest(trigger: HTMLElement | null): boolean {
  return trigger === null || trigger.closest(PRESSABLE) === null;
}

/**
 * 편집기를 막 연 뒤 사용자가 아직 아무것도 누르거나 치지 않았는가. 편집기마다 마운트할 때 켜고 첫 입력에서 끈다.
 * 이 동안 편집기가 스스로 보낸 열기 요청(첫 도구 고르기 등)은 경로만 골라 두고 패널을 펴지 않는다:
 * 첫 화면은 종이와 도구만.
 */
let awaitingFirstInput = false;

function watchFirstInput(): () => void {
  if (typeof window === "undefined") return () => {};
  awaitingFirstInput = true;
  const stop = () => {
    window.removeEventListener("pointerdown", seen, true);
    window.removeEventListener("keydown", seen, true);
    window.removeEventListener("click", seen, true);
  };
  const seen = () => {
    awaitingFirstInput = false;
    stop();
  };
  // 화면 읽기 프로그램의 누름은 pointerdown 없이 click만 보낸다.
  window.addEventListener("pointerdown", seen, true);
  window.addEventListener("keydown", seen, true);
  window.addEventListener("click", seen, true);
  return () => {
    awaitingFirstInput = false;
    stop();
  };
}

function isUnpromptedBeforeFirstInput(trigger: HTMLElement | null): boolean {
  return awaitingFirstInput && isUnpromptedRequest(trigger);
}

/** 간결한 그리기 셸은 rightPanelOpen 대신 자신의 패널 상태를 사용한다. */
export function useStudioCompactInspectorOpen(
  editorRoot: RefObject<HTMLElement | null>,
  compact: boolean,
  clarity: DrawingClarityState | null,
): void {
  useEffect(watchFirstInput, []);
  useEffect(() => {
    if (!compact || !clarity) return;
    const onOpen = (event: Event) => {
      const detail: unknown = event instanceof CustomEvent ? event.detail : null;
      if (!isPanelOpenDetail(detail) || detail.editor !== editorRoot.current) return;
      if (!detail.fromSearch && isUnpromptedBeforeFirstInput(detail.trigger)) {
        detail.handled = true;
        return;
      }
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
  /** 검색 결과를 누른 화면은 새 원고가 열릴 때 이미 사라져 있다. */
  readonly fromSearch?: boolean;
}): void {
  const active = typeof document === "undefined" ? null : document.activeElement;
  const trigger = active instanceof HTMLElement ? active : null;
  const returnToSelection = trigger?.matches('[data-studio-selection-properties-trigger="true"]') ?? false;
  input.selectRoute(input.route);
  // 첫 입력 전 편집기가 스스로 연 요청: 경로만 골라 두고 패널·시트는 펴지 않는다.
  if (!input.fromSearch && isUnpromptedBeforeFirstInput(trigger)) return;
  const revealCompact = input.revealCompactClarity !== false;
  const compactOpened = revealCompact && requestStudioInspectorPanelOpen(input.editor, trigger, input.fromSearch);
  if (revealCompact || input.editor?.getAttribute("data-studio-drawing-clarity") !== "true") input.setRightPanelOpen(true);
  // 태블릿의 간결한 셸이 열렸으면 같은 속성 도구를 모바일 시트로 다시 열지 않는다.
  if (!compactOpened && input.mobileSheetTarget !== null) {
    input.scheduleMobileSheet(input.mobileSheetTarget, () => {
      if (input.mobileSheetTarget === "props") input.setSelectionReturnFocus(returnToSelection);
    });
  }
}
