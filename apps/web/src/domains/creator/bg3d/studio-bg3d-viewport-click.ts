import { isStudioBg3dViewportControlTarget } from "./studio-bg3d-camera-application";

/** 손잡이를 놓은 직후 같은 위치에서 발생하는 클릭만 소비한다. pointerup은 변환 확정에 필요하다. */
export function consumeStudioBg3dReleaseClick(owner: Window, target: HTMLElement, released: PointerEvent): void {
  const clear = () => {
    owner.removeEventListener("click", click, true);
    owner.removeEventListener("pointerdown", clear, true);
  };
  const click = (event: MouseEvent) => {
    clear();
    if (!event.detail || !event.composedPath().includes(target) || isStudioBg3dViewportControlTarget(event.target)) return;
    // Safari 등에서 click이 MouseEvent인 경우에는 포인터 번호가 없다.
    if ("pointerId" in event && typeof event.pointerId === "number" && event.pointerId > 0 && event.pointerId !== released.pointerId) return;
    if (Math.abs(event.clientX - released.clientX) >= 2 || Math.abs(event.clientY - released.clientY) >= 2) return;
    if (event.cancelable) event.preventDefault();
    event.stopImmediatePropagation();
  };
  // 배치를 확정하면 손잡이가 즉시 교체될 수 있어 이번 입력이 끝날 때까지 창에서 받는다.
  owner.addEventListener("click", click, true);
  owner.addEventListener("pointerdown", clear, true);
  owner.setTimeout(clear, 0);
}
