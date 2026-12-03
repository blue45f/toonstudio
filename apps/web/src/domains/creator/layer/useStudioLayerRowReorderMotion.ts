/**
 * 레이어 행 순서 바꾸기의 손맛: 잡은 행이 살짝 뜨고(들기), 놓일 행이 비켜 주고, 놓으면 행들이
 * 새 자리로 미끄러져 정착한다(FLIP). 터치에서는 행을 길게 눌러(350ms) 들어 올려 끈다.
 *
 * 순서 판단·확정은 내비게이터의 기존 드래그 경로(`beginItemLayerDrag` → `updateItemLayerDrop` →
 * `commitLayerDrop`)가 그대로 맡는다. 이 훅은 DOM 데이터셋과 Web Animations만 만지며 React 렌더를
 * 일으키지 않는다. OS 모션 감소나 작업실 설정 '움직임 줄이기'가 켜져 있으면 삽입선만 남긴다.
 */

import { useEffect, useLayoutEffect, useRef } from "react";

import { STUDIO_APP_SETTINGS_STORAGE_KEY } from "../studio-app-settings";

import type { DragEvent as ReactDragEvent, RefObject } from "react";

export const STUDIO_LAYER_TOUCH_LIFT_DELAY_MS = 350;
/** 들기 전에 이만큼 넘게 움직이면 스크롤로 본다. */
export const STUDIO_LAYER_TOUCH_LIFT_SLOP_PX = 8;
export const STUDIO_LAYER_FLIP_DURATION_MS = 200;
const FLIP_ANIMATION_ID = "studio-layer-flip";
const FLIP_SNAPSHOT_TTL_MS = 1000;
const AUTOSCROLL_EDGE_PX = 48;
const AUTOSCROLL_STEP_PX = 14;

export interface StudioLayerTouchReorderBridge {
  readonly enabled: boolean;
  /** 행 키로 드래그를 시작한다. 시작할 수 없으면 이벤트의 `preventDefault()`를 부른다. */
  readonly begin: (rowKey: string, event: ReactDragEvent<HTMLElement>) => void;
  readonly over: (rowKey: string, event: ReactDragEvent<HTMLElement>) => void;
  readonly drop: (event: ReactDragEvent<HTMLElement>) => void;
  readonly cancel: () => void;
}

export interface StudioLayerRowReorderMotion {
  /** 끌기 시작: 잡은 행을 띄운다. */
  readonly lift: (ids: readonly string[]) => void;
  /** 순서를 바꾸기 직전에 부른다: 지금 자리를 기억했다가 다음 커밋에서 새 자리로 미끄러뜨린다. */
  readonly capture: () => void;
  /** 끌기 끝(놓기·취소): 띄운 표시를 걷는다. */
  readonly settle: () => void;
}

export function studioLayerReorderMotionAllowed(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  try {
    const raw = window.localStorage?.getItem(STUDIO_APP_SETTINGS_STORAGE_KEY);
    if (raw && (JSON.parse(raw) as { other?: { reduceMotion?: unknown } }).other?.reduceMotion === true) return false;
  } catch {
    // 설정을 읽지 못하면 OS 설정만 따른다.
  }
  return true;
}

/** 터치 끌기를 마우스 드래그 경로로 흘려보내기 위한 최소 드래그 이벤트. */
export function studioLayerSyntheticDragEvent(target: HTMLElement, clientY: number): ReactDragEvent<HTMLElement> {
  let prevented = false;
  const dataTransfer = { effectAllowed: "move", dropEffect: "move", types: [], setData: () => {}, getData: () => "" };
  return {
    currentTarget: target,
    target,
    clientY,
    relatedTarget: null,
    dataTransfer,
    preventDefault: () => { prevented = true; },
    stopPropagation: () => {},
    get defaultPrevented() { return prevented; },
  } as unknown as ReactDragEvent<HTMLElement>;
}

function rowIdentity(key: string, row: HTMLElement): string {
  return row.id || key;
}

function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let current = node.parentElement; current; current = current.parentElement) {
    const overflowY = getComputedStyle(current).overflowY;
    if ((overflowY === "auto" || overflowY === "scroll") && current.scrollHeight > current.clientHeight + 1) return current;
  }
  return null;
}

export function useStudioLayerRowReorderMotion(
  rowRefs: RefObject<Map<string, HTMLElement>>,
  touch: StudioLayerTouchReorderBridge,
): StudioLayerRowReorderMotion {
  const bridgeRef = useRef(touch);
  const liftedRef = useRef<HTMLElement[]>([]);
  const snapshotRef = useRef<{ readonly at: number; readonly tops: Map<string, number> } | null>(null);

  useLayoutEffect(() => {
    bridgeRef.current = touch;
  });

  // FLIP: 기억해 둔 자리와 새 자리가 다르면 그 차이만큼 되돌려 놓고 0으로 미끄러뜨린다.
  useLayoutEffect(() => {
    const snapshot = snapshotRef.current;
    if (!snapshot) return;
    if (performance.now() - snapshot.at > FLIP_SNAPSHOT_TTL_MS) {
      snapshotRef.current = null;
      return;
    }
    const rows = [...rowRefs.current.entries()];
    for (const [, row] of rows) {
      for (const animation of row.getAnimations?.() ?? []) {
        if (animation.id === FLIP_ANIMATION_ID) animation.cancel();
      }
    }
    const moves: Array<readonly [HTMLElement, number]> = [];
    for (const [key, row] of rows) {
      const before = snapshot.tops.get(rowIdentity(key, row));
      if (before === undefined) continue;
      const delta = before - row.getBoundingClientRect().top;
      if (Math.abs(delta) >= 1) moves.push([row, delta]);
    }
    if (moves.length === 0) return;
    snapshotRef.current = null;
    for (const [row, delta] of moves) {
      if (typeof row.animate !== "function") continue;
      row.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }],
        { id: FLIP_ANIMATION_ID, duration: STUDIO_LAYER_FLIP_DURATION_MS, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      );
    }
  });

  function sectionOf(row: HTMLElement | undefined): HTMLElement | null {
    return row?.closest<HTMLElement>("[data-studio-layer-dragging]") ?? null;
  }

  function settle() {
    for (const row of liftedRef.current) delete row.dataset.studioLayerLifted;
    const section = sectionOf(liftedRef.current[0] ?? rowRefs.current.values().next().value);
    if (section) delete section.dataset.studioLayerReorderMotion;
    liftedRef.current = [];
  }

  function lift(ids: readonly string[]) {
    settle();
    if (!studioLayerReorderMotionAllowed()) return;
    const wanted = new Set(ids.map((id) => `studio-layer-${id}`));
    const rows = [...rowRefs.current.values()].filter((row) => wanted.has(row.id));
    liftedRef.current = rows;
    const section = sectionOf(rows[0] ?? rowRefs.current.values().next().value);
    if (section) section.dataset.studioLayerReorderMotion = "on";
    // 브라우저가 끌기 그림을 뜬 다음 프레임에 띄운다(그림까지 흐려지지 않게).
    const apply = () => { for (const row of liftedRef.current) row.dataset.studioLayerLifted = "true"; };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(apply);
    else apply();
  }

  function capture() {
    if (!studioLayerReorderMotionAllowed()) return;
    const tops = new Map<string, number>();
    for (const [key, row] of rowRefs.current) tops.set(rowIdentity(key, row), row.getBoundingClientRect().top);
    snapshotRef.current = { at: performance.now(), tops };
  }

  // 터치: 길게 눌러 들고, 끌어서 놓는다. 들기 전 8px 넘게 움직이면 스크롤에 넘긴다.
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    let pending: { row: HTMLElement; key: string; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
    let active: { row: HTMLElement; key: string; y: number } | null = null;

    const rowFor = (target: EventTarget | null): { row: HTMLElement; key: string } | null => {
      const row = target instanceof Element ? target.closest<HTMLElement>('[role="treeitem"]') : null;
      if (!row) return null;
      for (const [key, element] of rowRefs.current) if (element === row) return { row: element, key };
      return null;
    };
    const clearPending = () => {
      if (pending) clearTimeout(pending.timer);
      pending = null;
    };
    const liftPending = () => {
      const candidate = pending;
      pending = null;
      if (!candidate || !bridgeRef.current.enabled) return;
      const event = studioLayerSyntheticDragEvent(candidate.row, candidate.y);
      bridgeRef.current.begin(candidate.key, event);
      if (event.defaultPrevented) return;
      active = { row: candidate.row, key: candidate.key, y: candidate.y };
      candidate.row.dataset.studioLayerTouchLifted = "true";
      globalThis.navigator?.vibrate?.(8);
    };
    const finishActive = () => {
      if (active) delete active.row.dataset.studioLayerTouchLifted;
      active = null;
    };
    const onStart = (event: TouchEvent) => {
      clearPending();
      if (active || event.touches.length !== 1 || !bridgeRef.current.enabled) return;
      if (event.target instanceof Element && event.target.closest("button, input, textarea, select, [role='slider'], [data-layer-row-control]")) return;
      const hit = rowFor(event.target);
      const point = event.touches[0];
      if (!hit || !point) return;
      pending = { ...hit, x: point.clientX, y: point.clientY, timer: setTimeout(liftPending, STUDIO_LAYER_TOUCH_LIFT_DELAY_MS) };
    };
    const onMove = (event: TouchEvent) => {
      const point = event.touches[0];
      if (pending && (!point || event.touches.length > 1
        || Math.hypot(point.clientX - pending.x, point.clientY - pending.y) > STUDIO_LAYER_TOUCH_LIFT_SLOP_PX)) clearPending();
      if (!active || !point) return;
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      active.y = point.clientY;
      const hit = rowFor(document.elementFromPoint?.(point.clientX, point.clientY) ?? null);
      if (hit) bridgeRef.current.over(hit.key, studioLayerSyntheticDragEvent(hit.row, point.clientY));
      const scroller = scrollParent(active.row);
      if (!scroller) return;
      const bounds = scroller.getBoundingClientRect();
      if (point.clientY < bounds.top + AUTOSCROLL_EDGE_PX) scroller.scrollTop -= AUTOSCROLL_STEP_PX;
      else if (point.clientY > bounds.bottom - AUTOSCROLL_EDGE_PX) scroller.scrollTop += AUTOSCROLL_STEP_PX;
    };
    const onEnd = (event: TouchEvent) => {
      clearPending();
      if (!active) return;
      // 놓은 뒤 이어지는 합성 클릭이 선택을 바꾸지 않게 막는다.
      if (event.cancelable) event.preventDefault();
      bridgeRef.current.drop(studioLayerSyntheticDragEvent(active.row, active.y));
      finishActive();
    };
    const onCancel = () => {
      clearPending();
      if (!active) return;
      bridgeRef.current.cancel();
      finishActive();
    };
    const onContextMenu = (event: Event) => {
      if (pending || active) event.preventDefault();
    };
    document.addEventListener("touchstart", onStart, { capture: true, passive: true });
    document.addEventListener("touchmove", onMove, { capture: true, passive: false });
    document.addEventListener("touchend", onEnd, { capture: true, passive: false });
    document.addEventListener("touchcancel", onCancel, { capture: true });
    document.addEventListener("contextmenu", onContextMenu, { capture: true });
    return () => {
      clearPending();
      if (active) bridgeRef.current.cancel();
      finishActive();
      document.removeEventListener("touchstart", onStart, { capture: true });
      document.removeEventListener("touchmove", onMove, { capture: true });
      document.removeEventListener("touchend", onEnd, { capture: true });
      document.removeEventListener("touchcancel", onCancel, { capture: true });
      document.removeEventListener("contextmenu", onContextMenu, { capture: true });
    };
  }, [rowRefs]);

  return { lift, capture, settle };
}
