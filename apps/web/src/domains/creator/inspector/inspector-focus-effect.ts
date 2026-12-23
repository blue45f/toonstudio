/**
 * React binding for the inspector deep-link bus (`studio-inspector-focus.ts`).
 *
 * Kept apart from the store so the store stays a plain module the node-env
 * tests can drive without React.
 */

import { useEffect, useRef, useSyncExternalStore } from "react";

import {
  consumeStudioInspectorFocusRequest,
  studioInspectorFocusTokenFor,
  subscribeStudioInspectorFocus,
  type StudioInspectorFocusTarget,
} from "../studio-inspector-focus";

import type { RefObject } from "react";

/**
 * Runs `onFocus` whenever a menu row asks for `target`, including repeats.
 * `null` opts a component out (most inspector sections are not link targets)
 * while keeping the hook call unconditional.
 * Returns the honoured token so a caller can key other effects off it.
 */
export function useStudioInspectorFocusRequest(
  target: StudioInspectorFocusTarget | null,
  onFocus: () => void,
): number {
  const token = useSyncExternalStore(
    subscribeStudioInspectorFocus,
    () => (target === null ? 0 : studioInspectorFocusTokenFor(target)),
    () => 0,
  );
  const handledRef = useRef(0);
  const handlerRef = useRef(onFocus);
  handlerRef.current = onFocus;

  useEffect(() => {
    if (target === null || token === 0 || token === handledRef.current) return;
    handledRef.current = token;
    handlerRef.current();
    consumeStudioInspectorFocusRequest(target, token);
  }, [target, token]);

  return token;
}

/** 처음 여는 팔레트의 내용이 다 채워질 때까지 자리를 다시 맞추는 시간. */
const SETTLE_MS = 2_500;
const AUTHOR_MOVES = ["wheel", "pointerdown", "keydown"] as const;

function nearestScroller(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/^(?:auto|scroll)$/u.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

/**
 * 검색이나 메뉴로 연 구역을 스크롤 칸의 맨 위, 붙어 있는 머리글 바로 아래에 둔다.
 *
 * 처음 여는 팔레트는 위쪽 내용이 늦게 채워지면서 구역을 화면 밖으로 밀어낸다. 그래서 자리가 잡힐 때까지 다시 맞추고,
 * 작가가 스크롤하거나 누르면 바로 그만둔다. 구역이 열린 뒤의 크기로 재도록 한 프레임 미룬다.
 */
export function scrollStudioInspectorTargetIntoView(
  element: HTMLElement | null | undefined,
): void {
  if (!element) return;
  const reveal = () => {
    if (!element.isConnected) return;
    const scroller = nearestScroller(element);
    if (!scroller) {
      element.scrollIntoView({ block: "nearest", behavior: "auto" });
      return;
    }
    const align = () => {
      const heading = scroller.querySelector('[data-studio-inspector-sticky-header="true"]');
      const top = Math.max(
        scroller.getBoundingClientRect().top,
        heading?.getBoundingClientRect().bottom ?? 0,
      );
      scroller.scrollTop += element.getBoundingClientRect().top - top;
    };
    align();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(align);
    for (let node = element.parentElement; node && node !== scroller; node = node.parentElement) observer.observe(node);
    const stop = () => {
      observer.disconnect();
      globalThis.clearTimeout(timer);
      for (const type of AUTHOR_MOVES) scroller.removeEventListener(type, stop);
    };
    const timer = globalThis.setTimeout(stop, SETTLE_MS);
    for (const type of AUTHOR_MOVES) scroller.addEventListener(type, stop, { passive: true });
  };
  if (globalThis.requestAnimationFrame) {
    globalThis.requestAnimationFrame(reveal);
    return;
  }
  reveal();
}

/** Convenience binding for a plain container that only needs revealing. */
export function useStudioInspectorFocusScroll(
  target: StudioInspectorFocusTarget,
  ref: RefObject<HTMLElement | null>,
): void {
  useStudioInspectorFocusRequest(target, () => {
    scrollStudioInspectorTargetIntoView(ref.current);
  });
}
