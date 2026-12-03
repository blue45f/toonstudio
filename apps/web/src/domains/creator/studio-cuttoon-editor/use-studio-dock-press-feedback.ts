import { useEffect, type RefObject } from "react";

const PRESSABLE = "button:not(:disabled), summary";

/**
 * 모바일 도크 버튼에 손가락이 닿는 순간(pointerdown) `data-pressed="true"`를 붙인다.
 * 브라우저의 `:active`는 스크롤 판별 때문에 터치에서 늦게 붙거나 아예 붙지 않아,
 * 누른 동안 화면이 바뀌지 않는 문제가 있었다. 표시는 CSS가 색·명도로만 그린다(크기 축소 없음).
 */
export function useStudioDockPressFeedback(
  rootRef: RefObject<HTMLElement | null>,
  enabled: boolean,
): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root) return;
    let pressed: HTMLElement | null = null;
    const release = (): void => {
      pressed?.removeAttribute("data-pressed");
      pressed = null;
    };
    const onPointerDown = (event: PointerEvent): void => {
      if (event.button > 0) return;
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(PRESSABLE) : null;
      release();
      if (!target || !root.contains(target)) return;
      pressed = target;
      target.setAttribute("data-pressed", "true");
    };
    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("pointerup", release);
    root.addEventListener("pointercancel", release);
    root.addEventListener("pointerleave", release);
    return () => {
      release();
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("pointerup", release);
      root.removeEventListener("pointercancel", release);
      root.removeEventListener("pointerleave", release);
    };
  }, [enabled, rootRef]);
}
