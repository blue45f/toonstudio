import { useCallback, useRef, useState, type PointerEventHandler } from "react";

import {
  collapseMobilePanelSnap,
  decideMobilePanelSwipe,
  expandMobilePanelSnap,
  mobilePanelDragOffset,
  nextMobilePanelSnap,
  type MobilePanelSnap,
} from "./mobile-panel-model";

interface ActiveDrag {
  readonly pointerId: number;
  readonly startY: number;
  readonly startTime: number;
  lastY: number;
  lastTime: number;
}

export interface UseMobilePanelSwipeOptions {
  readonly snap: MobilePanelSnap;
  /** 단계 조절 없이 닫기만 있는 패널이면 true. */
  readonly dismissOnly?: boolean;
  readonly disabled?: boolean;
  readonly onSnapChange?: (snap: MobilePanelSnap) => void;
  readonly onDismiss: () => void;
  /** 스와이프·탭이 확정될 때 호출한다. 힌트를 숨기는 데 쓴다. */
  readonly onGestureUsed?: () => void;
}

export interface MobilePanelSwipeHandlers {
  readonly onPointerDown: PointerEventHandler<HTMLElement>;
  readonly onPointerMove: PointerEventHandler<HTMLElement>;
  readonly onPointerUp: PointerEventHandler<HTMLElement>;
  readonly onPointerCancel: PointerEventHandler<HTMLElement>;
}

/**
 * 손잡이 영역에 붙이는 스와이프 훅. 판정은 mobile-panel-model의 표준 임계값을 쓴다.
 * 드래그 중 offset은 시트 transform에 그대로 쓸 수 있게 저항이 걸린 값으로 돌려준다.
 * 본문 스크롤 영역에는 붙이지 않는다 — 손잡이·머리 영역 전용이다.
 */
export function useMobilePanelSwipe(options: UseMobilePanelSwipeOptions): {
  readonly handlers: MobilePanelSwipeHandlers;
  readonly dragOffset: number;
  readonly dragging: boolean;
} {
  const { snap, dismissOnly = false, disabled = false, onSnapChange, onDismiss, onGestureUsed } = options;
  const dragRef = useRef<ActiveDrag | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [dragging, setDragging] = useState(false);

  const finish = useCallback(
    (event: { clientY: number; timeStamp: number }, cancelled: boolean) => {
      const drag = dragRef.current;
      dragRef.current = null;
      setDragging(false);
      setDragOffset(0);
      if (!drag || cancelled) return;
      const deltaY = event.clientY - drag.startY;
      const elapsed = Math.max(1, event.timeStamp - drag.startTime);
      const velocityY = deltaY / elapsed;
      const decision = decideMobilePanelSwipe({ deltaY, velocityY, snap, dismissOnly });
      if (decision === "stay") return;
      onGestureUsed?.();
      if (decision === "dismiss") {
        onDismiss();
      } else if (decision === "expand") {
        onSnapChange?.(expandMobilePanelSnap(snap));
      } else if (decision === "collapse") {
        const next = collapseMobilePanelSnap(snap);
        if (next) onSnapChange?.(next);
        else onDismiss();
      } else if (decision === "tap" && !dismissOnly) {
        onSnapChange?.(nextMobilePanelSnap(snap));
      }
    },
    [snap, dismissOnly, onSnapChange, onDismiss, onGestureUsed],
  );

  const onPointerDown = useCallback<PointerEventHandler<HTMLElement>>(
    (event) => {
      if (disabled || !event.isPrimary || event.button > 0) return;
      // 손잡이가 버튼인 경우는 허용하되, 머리글 안의 닫기·도움말이 받을 클릭은 가로채지 않는다.
      const control = event.target instanceof Element
        ? event.target.closest("a[href], button, input, select, textarea, summary, [role=button], [role=link]")
        : null;
      if (control && control !== event.currentTarget && event.currentTarget.contains(control)) return;
      dragRef.current = {
        pointerId: event.pointerId,
        startY: event.clientY,
        startTime: event.timeStamp,
        lastY: event.clientY,
        lastTime: event.timeStamp,
      };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // 캡처를 못 잡아도 이동 추적은 계속한다.
      }
    },
    [disabled],
  );

  const onPointerMove = useCallback<PointerEventHandler<HTMLElement>>((event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.lastY = event.clientY;
    drag.lastTime = event.timeStamp;
    const deltaY = event.clientY - drag.startY;
    if (Math.abs(deltaY) >= 2) setDragging(true);
    setDragOffset(mobilePanelDragOffset(deltaY));
  }, []);

  const onPointerUp = useCallback<PointerEventHandler<HTMLElement>>(
    (event) => {
      if (dragRef.current?.pointerId !== event.pointerId) return;
      finish(event, false);
    },
    [finish],
  );

  const onPointerCancel = useCallback<PointerEventHandler<HTMLElement>>(
    (event) => {
      if (dragRef.current?.pointerId !== event.pointerId) return;
      finish(event, true);
    },
    [finish],
  );

  return {
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
    dragOffset,
    dragging,
  };
}
