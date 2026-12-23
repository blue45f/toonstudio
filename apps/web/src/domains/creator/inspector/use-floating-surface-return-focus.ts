import { type RefObject, useLayoutEffect } from "react";

/**
 * 떠 있는 창은 모달이 아니라서 열릴 때 초점을 가져가지 않는다. 그래서 창 안에서 닫으면 초점이 사라지고,
 * 키보드 사용자는 문서 맨 앞부터 다시 짚어야 한다. 창 밖에서 마지막으로 초점이 있던 자리를 기억했다가 돌려준다.
 * 창을 연 순간만 기억하면 모자란다. 메뉴 항목으로 연 창은 메뉴가 닫히면서 그 항목이 사라지기 때문이다.
 */
export function useFloatingSurfaceReturnFocus(rootRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const { ownerDocument } = root;
    let outside: Element | null = ownerDocument.activeElement;
    const remember = ({ target }: FocusEvent): void => {
      if (target instanceof Element && !root.contains(target)) outside = target;
    };
    ownerDocument.addEventListener("focusin", remember);
    return () => {
      ownerDocument.removeEventListener("focusin", remember);
      // 레이아웃 정리는 DOM 을 떼기 전에 돈다. 초점이 창 밖에 있으면 사용자가 옮긴 것이니 건드리지 않는다.
      if (!root.contains(ownerDocument.activeElement)) return;
      if (!(outside instanceof HTMLElement) || outside === ownerDocument.body) return;
      if (outside.isConnected) outside.focus({ preventScroll: true });
    };
  }, [rootRef]);
}
