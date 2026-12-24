import { useEffect, useEffectEvent, type RefObject } from "react";

import { isImeKeyboardEvent } from "@/shared/lib/palette-ime-guard";

import {
  canReturnStudioDialogFocus,
  returnStudioDialogFocus,
  studioDialogFocusWasDropped,
} from "./dialog-focus-return";

const TAB_STOP_SELECTOR =
  "a[href], button, input, select, textarea, summary, [contenteditable='true'], [tabindex]";

/** 안쪽에 뜬 창과 팝오버. 여기서 누른 키는 그쪽이 먼저 받는다. */
const INNER_SCOPE_SELECTOR =
  "[role='dialog'], [role='alertdialog'], [aria-modal='true'], [data-studio-escape-scope='true']";

interface StudioDialogFocusOptions {
  readonly open: boolean;
  readonly dialogRef: RefObject<HTMLElement | null>;
  /** 열 때 초점을 받을 곳. 없으면 창 자체가 받는다. */
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  /** Esc를 눌렀을 때 할 일. 그릴 때마다 새 함수를 넘겨도 초점은 움직이지 않는다. */
  readonly onDismiss: () => void;
}

function edgeTabStops(dialog: HTMLElement): readonly [HTMLElement, HTMLElement] | null {
  const stops = [...dialog.querySelectorAll<HTMLElement>(TAB_STOP_SELECTOR)].filter(
    (element) => element.tabIndex >= 0,
  );
  const reachable = (element: HTMLElement) =>
    canReturnStudioDialogFocus(element, dialog.ownerDocument);
  const first = stops.find(reachable);
  const last = stops.reverse().find(reachable);
  return first && last ? [first, last] : null;
}

/**
 * 편집기를 덮는 창의 초점을 맡는다. 열면 창 안으로 옮기고, Tab은 창 안에서 돌고, 닫으면 열었던
 * 곳으로 돌려준다.
 *
 * 초점은 여닫을 때와 초점을 쥔 단추가 사라졌을 때만 옮긴다. 부모가 넘기는 닫기 함수는 그릴 때마다
 * 새것이라, 효과가 그 함수에 기대면 글자를 칠 때마다 초점을 도로 가져가 다음 글자가 사라진다.
 */
export function useStudioDialogFocus({
  open,
  dialogRef,
  initialFocusRef,
  onDismiss,
}: StudioDialogFocusOptions): void {
  const dismissFromEffect = useEffectEvent(onDismiss);

  useEffect(() => {
    const dialog = dialogRef.current;
    const view = dialog?.ownerDocument.defaultView;
    if (!open || !dialog || !view) return;
    const ownerDocument = dialog.ownerDocument;
    const { body } = ownerDocument;
    const opener = ownerDocument.activeElement;
    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";

    const takeFocus = () => {
      if (dialog.contains(ownerDocument.activeElement)) return;
      (initialFocusRef?.current ?? dialog).focus({ preventScroll: true });
    };
    takeFocus();
    // 메뉴에서 열면 닫히는 메뉴가 제 단추로 초점을 되돌린다. 그 뒤에 한 번 더 본다.
    const openingFrame = view.requestAnimationFrame(takeFocus);

    // 누르면 스스로 사라지는 단추(첫 항목 만들기, 줄 삭제)는 초점을 문서로 떨어뜨린다. 바로 옆
    // 단추로 옮기면 같은 키를 한 번 더 눌렀을 때 그 단추까지 눌리므로 창 자체로 옮긴다.
    let recoveryFrame = 0;
    const observer = new view.MutationObserver((records) => {
      if (!records.some((record) => record.removedNodes.length > 0)) return;
      view.cancelAnimationFrame(recoveryFrame);
      recoveryFrame = view.requestAnimationFrame(() => {
        if (studioDialogFocusWasDropped(ownerDocument)) dialog.focus({ preventScroll: true });
      });
    });
    observer.observe(dialog, { childList: true, subtree: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.key !== "Escape" && event.key !== "Tab") || isImeKeyboardEvent(event)) return;
      const target = event.target instanceof view.Element ? event.target : null;
      const scope = target?.closest(INNER_SCOPE_SELECTOR);
      if (scope && !scope.contains(dialog)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dismissFromEffect();
        return;
      }
      const edges = edgeTabStops(dialog);
      const active = ownerDocument.activeElement;
      const leaving = edges === null
        || !dialog.contains(active)
        || active === (event.shiftKey ? edges[0] : edges[1])
        || (event.shiftKey && active === dialog);
      if (!leaving) return;
      event.preventDefault();
      (edges?.[event.shiftKey ? 1 : 0] ?? dialog).focus();
    };
    view.addEventListener("keydown", onKeyDown, true);

    return () => {
      view.cancelAnimationFrame(openingFrame);
      view.cancelAnimationFrame(recoveryFrame);
      observer.disconnect();
      view.removeEventListener("keydown", onKeyDown, true);
      body.style.overflow = previousOverflow;
      // 이 창에서 다른 창으로 넘어가며 초점이 이미 옮겨 갔으면 그대로 둔다.
      if (studioDialogFocusWasDropped(ownerDocument) || dialog.contains(ownerDocument.activeElement)) {
        returnStudioDialogFocus(opener, ownerDocument);
      }
    };
  }, [open, dialogRef, initialFocusRef]);
}
