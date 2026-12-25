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

/** 구역의 제목 한 줄. 이만큼은 보여야 보이는 것으로 친다. */
const HEADING_PX = 32;

/**
 * 검색이나 메뉴로 연 구역을 스크롤 칸의 맨 위, 붙어 있는 머리글 바로 아래에 둔다.
 *
 * 처음 여는 팔레트는 위쪽 내용이 늦게 채워지면서 구역을 화면 밖으로 밀어낸다. 그래서 자리가 잡힐 때까지 다시 맞추고,
 * 작가가 스크롤하거나 누르면 바로 그만둔다. 구역이 열린 뒤의 크기로 재도록 한 프레임 미룬다.
 *
 * onlyWhenHidden 이면 구역의 제목이 이미 보이는 동안에는 움직이지 않는다.
 */
export function scrollStudioInspectorTargetIntoView(
  element: HTMLElement | null | undefined,
  { onlyWhenHidden = false }: { readonly onlyWhenHidden?: boolean } = {},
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
      const frame = scroller.getBoundingClientRect();
      const top = Math.max(frame.top, heading?.getBoundingClientRect().bottom ?? 0);
      const own = element.getBoundingClientRect().top;
      if (onlyWhenHidden && own >= top && own + HEADING_PX <= frame.bottom) return;
      scroller.scrollTop += own - top;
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

/** `<details>`로 접어 둔 구역에 단다. 검색이나 메뉴로 부르면 구역을 열어 보이고 제목에 초점을 둔다. */
export function useStudioInspectorFocusDetails(target: StudioInspectorFocusTarget): RefObject<HTMLDetailsElement | null> {
  const ref = useRef<HTMLDetailsElement>(null);
  useStudioInspectorFocusRequest(target, () => {
    const details = ref.current;
    if (!details) return;
    details.open = true;
    scrollStudioInspectorTargetIntoView(details);
    globalThis.requestAnimationFrame?.(() => { details.querySelector("summary")?.focus({ preventScroll: true }); });
  });
  return ref;
}

/** 도구를 들면 그 도구의 설정 칸을 보인다. 단축키나 도구 막대로 들었을 때 긴 패널에서 찾아 헤매지 않게 한다. */
export function useStudioInspectorRevealWhenActive(
  active: boolean,
  ref: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (active) scrollStudioInspectorTargetIntoView(ref.current, { onlyWhenHidden: true });
  }, [active, ref]);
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
