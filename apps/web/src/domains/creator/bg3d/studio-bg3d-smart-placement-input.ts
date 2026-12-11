import { isStudioBg3dViewportControlTarget } from "./studio-bg3d-camera-application";
import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";

function ownsControl(target: EventTarget | null): boolean {
  return isStudioBg3dViewportControlTarget(target) || (target instanceof Element
    && target.closest('button,a[href],input,textarea,select,[role="button"],[role="menuitem"],[data-studio-shortcut-boundary="true"],[contenteditable]:not([contenteditable="false"])') !== null);
}

export function createStudioBg3dSmartPlacementInput(ports: {
  readonly viewport: HTMLElement;
  readonly scope: HTMLElement;
  active(): boolean;
  begin(): boolean;
}) {
  return {
    pointerdown(event: PointerEvent) {
      if (event.button !== 0 || event.isPrimary === false || !(event.target instanceof Node)
        || !ports.scope.contains(ports.viewport) || !ports.viewport.contains(event.target) || ownsControl(event.target)) return;
      ports.viewport.focus({ preventScroll: true });
    },
    keydown(event: KeyboardEvent) {
      if (event.key !== "Tab" || event.repeat || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || ports.active() || isStudioBg3dReservedKeyEvent(event)) return;
      const target = event.target;
      const sceneTarget = target === ports.viewport || (target instanceof HTMLCanvasElement && ports.viewport.contains(target));
      if (!sceneTarget || target !== ports.viewport.ownerDocument.activeElement || !ports.scope.contains(ports.viewport)
        || ownsControl(target) || !ports.begin()) return;
      event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
    },
  };
}
