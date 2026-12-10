import { useEffect } from "react";

/**
 * 사용자가 직접 저장했을 때만 저장 점이 한 번 커졌다 돌아오게 표시를 단다.
 * 자동 저장은 색 전이만 쓴다(StudioDrawingDocument.css). 저장 동작·권위는 건드리지 않고 누른 사실만 읽는다.
 */
export const STUDIO_MANUAL_SAVE_ATTRIBUTE = "data-studio-manual-save";
const MANUAL_SAVE_TRIGGER = '[data-studio-document-popover-item="save-now"], .studio-drawing-clarity-save';
/** 저장이 이보다 오래 걸리면 확인 움직임 없이 색만 바뀐다. */
const ARMED_WINDOW_MS = 8000;
const CONFIRM_ANIMATION = "studio-save-dot-confirm";

export function isStudioManualSaveKey(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing">): boolean {
  return !event.isComposing && !event.altKey && !event.shiftKey && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s";
}

export function useStudioManualSaveConfirm(enabled = true): void {
  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;
    const root = document.documentElement;
    let timer = 0;
    let observer: MutationObserver | null = null;
    const disarm = () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      observer = null;
      root.removeAttribute(STUDIO_MANUAL_SAVE_ATTRIBUTE);
    };
    // 누른 뒤 점이 실제로 '저장 중'이 되는 것을 본 다음에야 확인 움직임을 건다(이미 저장된 점이 누르자마자 튀지 않게).
    const arm = () => {
      disarm();
      root.setAttribute(STUDIO_MANUAL_SAVE_ATTRIBUTE, "waiting");
      timer = window.setTimeout(disarm, ARMED_WINDOW_MS);
      if (typeof MutationObserver === "undefined") return;
      observer = new MutationObserver((records) => {
        if (!records.some((record) => record.target instanceof Element && record.target.matches(".studio-drawing-save-dot[data-state=\"saving\"]"))) return;
        root.setAttribute(STUDIO_MANUAL_SAVE_ATTRIBUTE, "armed");
        observer?.disconnect();
        observer = null;
      });
      observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-state"] });
    };
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(MANUAL_SAVE_TRIGGER)) arm();
    };
    const onKeyDown = (event: KeyboardEvent) => { if (isStudioManualSaveKey(event)) arm(); };
    const onAnimationEnd = (event: AnimationEvent) => { if (event.animationName === CONFIRM_ANIMATION) disarm(); };
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("animationend", onAnimationEnd, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("animationend", onAnimationEnd, true);
      disarm();
    };
  }, [enabled]);
}
