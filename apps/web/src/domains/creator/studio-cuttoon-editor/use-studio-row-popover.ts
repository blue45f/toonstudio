import { useEffect, useRef, type RefObject } from "react";

import { isImeKeyboardEvent } from "@/shared/lib/palette-ime-guard";

const FOCUSABLE = 'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])';

function focusablesIn(root: ParentNode): HTMLElement[] {
  const all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0);
  // 레이아웃이 있는 환경에서는 보이지 않는 조작을 건너뛴다(jsdom은 상자가 없어 전부 남긴다).
  const shown = all.filter((el) => el.getClientRects().length > 0);
  return shown.length > 0 ? shown : all;
}

/** 문서 순서에서 연 버튼 바로 다음 조작. 팝오버 안쪽은 건너뛴다. */
function nextFocusableAfter(trigger: HTMLElement, skip: readonly (HTMLElement | null | undefined)[]): HTMLElement | null {
  const list = focusablesIn(trigger.ownerDocument).filter((el) => !skip.some((root) => root && root !== trigger && root.contains(el)));
  const index = list.indexOf(trigger);
  return index >= 0 ? list[index + 1] ?? null : null;
}

/**
 * 팝오버 바깥 누름과 Esc로 닫는다. Esc로 닫으면 연 버튼으로 초점을 돌려준다.
 * 팝오버는 셸 끝으로 포털되므로 Tab 순서를 연 버튼 바로 뒤처럼 이어 준다:
 * 연 버튼에서 Tab → 첫 항목, 첫 항목에서 Shift+Tab → 연 버튼, 마지막 항목에서 Tab → 닫고 연 버튼 다음 조작.
 * 초점이 다른 방법으로 팝오버·연 버튼 밖으로 나가면 닫는다.
 * `alsoInside`: 팝오버가 다시 띄운 다른 포털(예: 메뉴의 하위 메뉴)도 안쪽으로 본다.
 * `escapeWithinSurface`: 연 버튼과 패널에서 시작한 Escape만 문서 단축키보다 먼저 처리한다.
 */
export function useStudioRowPopoverDismiss(
  open: boolean,
  close: () => void,
  refs: readonly RefObject<HTMLElement | null>[],
  returnFocus: () => HTMLElement | null,
  { alsoInside, escapeWithinSurface = false }: {
    readonly alsoInside?: (target: Element) => boolean;
    readonly escapeWithinSurface?: boolean;
  } = {},
): void {
  const closeRef = useRef(close);
  const refsRef = useRef(refs);
  const returnFocusRef = useRef(returnFocus);
  const alsoInsideRef = useRef(alsoInside);
  useEffect(() => {
    closeRef.current = close;
    refsRef.current = refs;
    returnFocusRef.current = returnFocus;
    alsoInsideRef.current = alsoInside;
  });
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const inside = (target: EventTarget | null) =>
      target instanceof Node && (refsRef.current.some((ref) => ref.current?.contains(target))
        || (target instanceof Element && alsoInsideRef.current?.(target) === true));
    const panels = () => {
      const trigger = returnFocusRef.current();
      return refsRef.current.map((ref) => ref.current).filter((el): el is HTMLElement => Boolean(el) && el !== trigger && !el?.contains(trigger));
    };
    document.addEventListener("pointerdown", (event) => {
      if (inside(event.target)) return;
      closeRef.current();
    }, { capture: true, signal: controller.signal });
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isImeKeyboardEvent(event) || event.defaultPrevented) return;
      event.preventDefault();
      if (escapeWithinSurface) event.stopPropagation();
      closeRef.current();
      returnFocusRef.current()?.focus({ preventScroll: true });
    };
    if (escapeWithinSurface) {
      for (const ref of refsRef.current) {
        ref.current?.addEventListener("keydown", dismissOnEscape, { signal: controller.signal });
      }
    } else {
      document.addEventListener("keydown", dismissOnEscape, { signal: controller.signal });
    }
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Tab" || event.isComposing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const trigger = returnFocusRef.current();
      const panel = panels()[0];
      if (!trigger || !panel) return;
      const items = focusablesIn(panel);
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target === trigger && !event.shiftKey && items[0]) {
        event.preventDefault();
        items[0].focus({ preventScroll: true });
      } else if (target && panel.contains(target) && event.shiftKey && target === items[0]) {
        event.preventDefault();
        trigger.focus({ preventScroll: true });
      } else if (target && panel.contains(target) && !event.shiftKey && target === items[items.length - 1]) {
        event.preventDefault();
        const next = nextFocusableAfter(trigger, panels());
        closeRef.current();
        (next ?? trigger).focus({ preventScroll: true });
      }
    }, { capture: true, signal: controller.signal });
    document.addEventListener("focusin", (event) => {
      if (inside(event.target)) return;
      closeRef.current();
    }, { signal: controller.signal });
    return () => controller.abort();
  }, [open, escapeWithinSurface]);
}

export interface StudioRowPopoverAnchor {
  readonly left: number;
  readonly top: number;
}

/** 행2는 가로 스크롤 영역이라 안쪽 absolute 팝오버가 잘린다. 연 버튼 아래에 고정 위치로 띄운다. */
export function studioRowPopoverAnchor(trigger: HTMLElement): StudioRowPopoverAnchor {
  const rect = trigger.getBoundingClientRect();
  const maxLeft = Math.max(8, window.innerWidth - 360);
  return { left: Math.round(Math.min(Math.max(8, rect.left), maxLeft)), top: Math.round(rect.bottom + 4) };
}
