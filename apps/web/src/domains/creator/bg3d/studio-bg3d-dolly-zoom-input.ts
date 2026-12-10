import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";
import { isStudioBg3dViewportControlTarget } from "./studio-bg3d-camera-application";
import type { StudioBg3dDollyZoomController } from "./studio-bg3d-dolly-zoom-controller";
import type { StudioBg3dDollyPoint } from "./studio-bg3d-dolly-zoom";

export function bindStudioBg3dDollyZoomInput(input: {
  readonly target: HTMLElement;
  readonly viewport: HTMLElement;
  readonly ownerWindow: Window;
  readonly controller: StudioBg3dDollyZoomController;
  readonly pick: (x: number, y: number) => StudioBg3dDollyPoint | null;
}): () => void {
  const { target, viewport, ownerWindow, controller } = input;
  let pointer: { id: number; dragging: boolean } | null = null;
  const oldTouchAction = viewport.style.touchAction; viewport.style.touchAction = "none";
  const stop = (event: Event) => { if (event.cancelable) event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); };
  const release = () => {
    const previous = pointer; pointer = null;
    if (previous && target.hasPointerCapture?.(previous.id)) target.releasePointerCapture(previous.id);
  };
  const cancel = () => { release(); controller.cancel(); };
  const down = (event: PointerEvent) => {
    if (!controller.isActive() || isStudioBg3dViewportControlTarget(event.target)) return;
    const rect = viewport.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
    if (pointer && pointer.id !== event.pointerId) { stop(event); cancel(); return; }
    if (event.button !== 0 || event.isPrimary === false || controller.getSnapshot().phase !== "picking") return;
    stop(event);
    const dragging = controller.begin(input.pick(event.clientX, event.clientY), event.clientY, rect.height);
    pointer = { id: event.pointerId, dragging };
    if (dragging && target.setPointerCapture) {
      try { target.setPointerCapture(event.pointerId); }
      catch { cancel(); }
    }
  };
  const move = (event: PointerEvent) => {
    if (!pointer || event.pointerId !== pointer.id) return;
    stop(event); if (pointer.dragging) controller.move(event.clientY);
  };
  const up = (event: PointerEvent) => {
    const previous = pointer; if (!previous || event.pointerId !== previous.id) return;
    // 같은 포인터 시퀀스가 만드는 click은 객체 선택에 다시 전달하지 않는다.
    const click = (next: MouseEvent) => {
      if (next.detail > 0 && Math.abs(next.clientX - event.clientX) < 2 && Math.abs(next.clientY - event.clientY) < 2
        && !isStudioBg3dViewportControlTarget(next.target)) stop(next);
      ownerWindow.removeEventListener("click", click, true);
    };
    ownerWindow.addEventListener("click", click, true);
    ownerWindow.setTimeout(() => ownerWindow.removeEventListener("click", click, true), 0);
    stop(event); release();
    if (previous.dragging) { controller.move(event.clientY); controller.finish(); }
  };
  const interrupted = (event: PointerEvent) => { if (pointer?.id === event.pointerId) cancel(); };
  const key = (event: KeyboardEvent) => {
    if (!controller.isActive() || isStudioBg3dReservedKeyEvent(event) || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape") { stop(event); cancel(); return; }
    const state = controller.getSnapshot();
    if (state.phase === "picking" && event.key === "Enter" && !event.repeat) { stop(event); controller.beginCenter(); return; }
    if (state.phase !== "dragging" || state.input !== "keyboard") return;
    if (event.key === "Enter" && !event.repeat) { stop(event); controller.finish(); }
    else if (event.key === "ArrowUp" || event.key === "ArrowDown") { stop(event); controller.nudge(event.key === "ArrowUp" ? 1 : -1, event.shiftKey); }
  };
  const wheel = (event: WheelEvent) => { if (controller.isActive() && !isStudioBg3dViewportControlTarget(event.target)) stop(event); };
  target.addEventListener("pointerdown", down, { capture: true, passive: false });
  target.addEventListener("wheel", wheel, { capture: true, passive: false });
  target.addEventListener("lostpointercapture", interrupted, true);
  ownerWindow.addEventListener("pointermove", move, { capture: true, passive: false });
  ownerWindow.addEventListener("pointerup", up, { capture: true, passive: false });
  ownerWindow.addEventListener("pointercancel", interrupted, true);
  ownerWindow.addEventListener("keydown", key, true); ownerWindow.addEventListener("blur", cancel);
  return () => {
    cancel();
    if (viewport.style.touchAction === "none") viewport.style.touchAction = oldTouchAction;
    target.removeEventListener("pointerdown", down, true); target.removeEventListener("wheel", wheel, true); target.removeEventListener("lostpointercapture", interrupted, true);
    ownerWindow.removeEventListener("pointermove", move, true); ownerWindow.removeEventListener("pointerup", up, true); ownerWindow.removeEventListener("pointercancel", interrupted, true);
    ownerWindow.removeEventListener("keydown", key, true); ownerWindow.removeEventListener("blur", cancel);
  };
}
