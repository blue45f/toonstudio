import { isStudioBg3dViewportControlTarget } from "./studio-bg3d-camera-application";
import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";

function ownsControl(target: EventTarget | null): boolean {
  return isStudioBg3dViewportControlTarget(target) || (target instanceof Element
    && target.closest('button,a[href],input,textarea,select,[role="button"],[role="menuitem"],[contenteditable]:not([contenteditable="false"])') !== null);
}

export function createStudioBg3dSmartPlacementInput(ports: {
  readonly viewport: HTMLElement;
  readonly scope: HTMLElement;
  active(): boolean;
  begin(): boolean;
}) {
  let hovering = false;
  return {
    enter() { hovering = true; }, leave() { hovering = false; },
    pointerdown(event: PointerEvent) {
      if (event.button !== 0 || !(event.target instanceof Node) || !ports.viewport.contains(event.target) || ownsControl(event.target)) return;
      ports.viewport.focus({ preventScroll: true });
    },
    keydown(event: KeyboardEvent) {
      if (event.key !== "Tab" || event.repeat || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || ports.active() || isStudioBg3dReservedKeyEvent(event)) return;
      const target = event.target;
      const ownsFocus = target instanceof Node && ports.viewport.contains(target) && !ownsControl(target);
      const ownsPointer = hovering && target === ports.viewport.ownerDocument.body && ports.scope.contains(ports.viewport);
      if ((!ownsFocus && !ownsPointer) || !ports.begin()) return;
      event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
    },
  };
}
