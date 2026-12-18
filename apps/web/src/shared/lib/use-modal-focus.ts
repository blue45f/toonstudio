import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

import { useModalBackgroundInert } from "./use-modal-background-inert";

export interface UseModalFocusOptions {
  /** 모달이 열려 있는 동안 문서 스크롤도 잠글지 여부. 기본값은 true다. */
  readonly lockScroll?: boolean;
  /** Escape 키로 닫을 때 호출한다. 없으면 Escape를 처리하지 않는다. */
  readonly onEscape?: () => void;
  /** 사라지는 메뉴 항목에서 열 경우 포커스를 돌려줄 실제 트리거. */
  readonly restoreFocusRef?: RefObject<HTMLElement | null>;
}

function modalTargets(panel: HTMLElement): HTMLElement[] {
  const candidates = panel.querySelectorAll<HTMLElement>(
    "a[href], button, input, select, textarea, summary, iframe, [tabindex]",
  );
  return Array.from(candidates).filter((item) => {
    if (item.tabIndex < 0 || item.matches(":disabled, input[type=hidden]")) return false;
    if (item.closest("[hidden], [inert], [aria-hidden=true], details:not([open]) > :not(summary)")) return false;
    const style = getComputedStyle(item);
    return style.visibility !== "hidden" && style.display !== "none";
  });
}

/**
 * aria-modal 다이얼로그의 포커스 책임을 한곳에서 맡는다.
 *
 * 배경 가지를 inert 처리하고, 처음 포커스를 다이얼로그 안으로 옮기며,
 * Tab 순환을 안에 가두고, 닫힐 때 열었던 요소로 포커스를 돌려준다.
 * 패널 ref를 다이얼로그 루트 요소에 붙여야 한다.
 */
export function useModalFocus(
  panelRef: RefObject<HTMLElement | null>,
  active: boolean,
  options: UseModalFocusOptions = {},
): void {
  const openerRef = useRef<HTMLElement | null>(null);
  const restoreFocusRef = options.restoreFocusRef;
  const onEscapeRef = useRef(options.onEscape);
  onEscapeRef.current = options.onEscape;

  // inert가 걸리기 전에 열었던 요소를 기록한다.
  useLayoutEffect(() => {
    if (!active) return;
    const activeElement = panelRef.current?.ownerDocument.activeElement;
    openerRef.current = restoreFocusRef?.current ?? (
      activeElement instanceof HTMLElement &&
      activeElement !== panelRef.current?.ownerDocument.body &&
      !panelRef.current?.contains(activeElement)
        ? activeElement
        : null);
  }, [active, panelRef, restoreFocusRef]);

  useModalBackgroundInert(panelRef, active, { lockScroll: options.lockScroll ?? true });

  useEffect(() => {
    if (!active) return;
    const panel = panelRef.current;
    if (!panel) return;
    const opener = openerRef.current;
    if (!panel.contains(panel.ownerDocument.activeElement)) {
      modalTargets(panel)[0]?.focus({ preventScroll: true });
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onEscapeRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const targets = modalTargets(panel);
      if (targets.length === 0) return;
      const first = targets[0];
      const last = targets[targets.length - 1];
      if (!panel.contains(panel.ownerDocument.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && panel.ownerDocument.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && panel.ownerDocument.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    panel.ownerDocument.addEventListener("keydown", onKey);
    return () => {
      panel.ownerDocument.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [active, panelRef]);
}
