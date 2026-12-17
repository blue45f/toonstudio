import { useEffect, useRef } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";

const DRAG_SLOP_PX = 6;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * 요일 벽을 손으로 옆으로 민다. 손가락은 브라우저 스크롤이 맡고, 마우스는 끌어서 민다.
 * 고른 칸이 바뀌면 그 칸이 가운데로 미끄러져 온다(움직임 줄이기면 바로 옮긴다).
 */
export function useWeekWallDrag(ref: RefObject<HTMLDivElement | null>, selected: number) {
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);

  useEffect(() => {
    const wall = ref.current;
    const column = wall?.querySelectorAll<HTMLElement>('[role="tab"]').item(selected);
    if (!wall || !column || typeof wall.scrollTo !== "function") return;
    const left = column.offsetLeft - (wall.clientWidth - column.offsetWidth) / 2;
    wall.scrollTo({ left: Math.max(0, left), behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [ref, selected]);

  return {
    onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      delete event.currentTarget.dataset.dragged;
      drag.current = { x: event.clientX, left: event.currentTarget.scrollLeft, moved: false };
    },
    onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
      const state = drag.current;
      if (!state) return;
      const dx = event.clientX - state.x;
      if (!state.moved && Math.abs(dx) < DRAG_SLOP_PX) return;
      state.moved = true;
      event.currentTarget.dataset.dragging = "true";
      event.currentTarget.scrollLeft = state.left - dx;
    },
    onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
      delete event.currentTarget.dataset.dragging;
      drag.current = null;
    },
    onPointerCancel(event: ReactPointerEvent<HTMLDivElement>) {
      delete event.currentTarget.dataset.dragging;
      delete event.currentTarget.dataset.dragged;
      drag.current = null;
    },
    onPointerLeave(event: ReactPointerEvent<HTMLDivElement>) {
      delete event.currentTarget.dataset.dragging;
      drag.current = null;
    },
    /** 끌다가 놓은 자리의 칸이 눌리지 않게 막는다. */
    onClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
      if (event.detail > 0 && event.currentTarget.dataset.dragged === "true") {
        event.stopPropagation();
        event.preventDefault();
      }
      delete event.currentTarget.dataset.dragged;
    },
    onPointerUpCapture(event: ReactPointerEvent<HTMLDivElement>) {
      if (drag.current?.moved) event.currentTarget.dataset.dragged = "true";
    },
  };
}
