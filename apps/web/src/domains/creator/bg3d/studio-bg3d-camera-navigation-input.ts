import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";

export function createStudioBg3dCameraNavigationInput(input: {
  readonly readScope: () => HTMLElement | null;
  readonly readViewport: () => HTMLElement | null;
  readonly active: () => boolean;
  readonly frameLocked?: () => boolean;
  readonly step: (direction: -1 | 1) => boolean;
}) {
  const contains = (scope: HTMLElement | null, target: EventTarget | null) => target instanceof Node && scope?.contains(target) === true;
  const ownsMouse = (target: EventTarget | null) => contains(input.readViewport(), target)
    || (contains(input.readScope(), target) && target instanceof Element && target.closest('[data-bg3d-camera-navigation="true"]') !== null);
  let consumedButton: number | null = null;
  let pendingClick: number | null = null;
  return {
    keydown(event: KeyboardEvent): void {
      if (!input.active() || !contains(input.readScope(), event.target) || isStudioBg3dReservedKeyEvent(event)
        || event.repeat || !event.altKey || event.ctrlKey || event.metaKey || (event.code !== "KeyX" && event.key.toLowerCase() !== "x")) return;
      if (input.frameLocked?.() || input.step(event.shiftKey ? 1 : -1)) { event.preventDefault(); event.stopPropagation(); }
    },
    mousedown(event: MouseEvent): void {
      if (!ownsMouse(event.target)) { consumedButton = null; pendingClick = null; return; }
      if (!input.active() || event.defaultPrevented
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.button !== 3 && event.button !== 4)) return;
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable],[data-studio-shortcut-boundary="true"]')) return;
      if (consumedButton === event.button) { event.preventDefault(); event.stopPropagation(); return; }
      consumedButton = event.button; pendingClick = event.button;
      // 카메라가 고정된 동안에도 브라우저의 뒤로 가기가 원고를 닫지 않도록 처리한다.
      if (!input.frameLocked?.()) input.step(event.button === 3 ? -1 : 1);
      event.preventDefault(); event.stopPropagation();
    },
    finishMouse(event: MouseEvent): void {
      if (consumedButton !== event.button && pendingClick !== event.button) return;
      event.preventDefault(); event.stopPropagation(); consumedButton = null; if (event.type === "auxclick") pendingClick = null;
    },
  };
}
