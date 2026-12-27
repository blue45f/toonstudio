import { useCallback, useEffect, useRef, type ChangeEvent, type FocusEvent, type PointerEvent } from "react";

/** 한 번의 포인터 조작만 묶는다. 키보드와 보조 기술이 보내는 개별 변경은 바로 기록한다. */
export function useStageCharacterSlider(actorId: string | undefined, finish?: (id: string) => void, scope?: string) {
  const drag = useRef<{ input: HTMLInputElement; pointerId: number; complete: () => void } | null>(null);
  const release = useCallback(() => {
    const active = drag.current;
    drag.current = null;
    active?.complete();
  }, []);
  // 패널을 접거나 다른 인물·손으로 옮길 때 포인터 해제가 생략될 수도 있다.
  useEffect(() => release, [actorId, scope, release]);
  const end = (event: PointerEvent<HTMLInputElement>) => {
    if (drag.current?.input === event.currentTarget && drag.current.pointerId === event.pointerId) release();
  };
  return (change: (value: number, dragging: boolean) => void) => ({
    onPointerDown(event: PointerEvent<HTMLInputElement>) {
      if (!actorId || !finish || event.button !== 0) return;
      release();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      drag.current = { input: event.currentTarget, pointerId: event.pointerId, complete: () => finish(actorId) };
    },
    onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end,
    onBlur(event: FocusEvent<HTMLInputElement>) {
      if (drag.current?.input === event.currentTarget) release();
    },
    onKeyDown: release,
    onChange(event: ChangeEvent<HTMLInputElement>) {
      if (drag.current && drag.current.input !== event.currentTarget) release();
      change(Number(event.currentTarget.value), !!drag.current);
    },
  });
}
