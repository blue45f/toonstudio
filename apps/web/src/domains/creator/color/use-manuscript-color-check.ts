import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

/** 원고 색·붓 창을 여닫는 손잡이. 상단 바와 색 편집기가 한 창을 함께 쓴다. */
export interface ManuscriptColorCheckControl {
  readonly open: boolean;
  /** 창을 연 단추. 닫을 때 초점을 돌려준다. */
  readonly triggerRef: RefObject<HTMLElement | null>;
  /** 여는 단추가 곧 사라질 때만 `trigger`를 넘긴다. 없으면 지금 초점이 있는 단추를 기억한다. */
  readonly setOpen: (open: boolean, trigger?: HTMLElement | null) => void;
}

/** `covered`가 참이 되면(캔버스만 보기, 휴대전화 시트) 창을 닫는다. */
export function useManuscriptColorCheck(covered: boolean): ManuscriptColorCheckControl {
  const [open, setOpenState] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  useEffect(() => { if (covered) setOpenState(false); }, [covered]);
  const setOpen = useCallback((next: boolean, trigger?: HTMLElement | null) => {
    if (next) triggerRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setOpenState(next);
  }, []);
  return useMemo(() => ({ open, triggerRef, setOpen }), [open, setOpen]);
}
