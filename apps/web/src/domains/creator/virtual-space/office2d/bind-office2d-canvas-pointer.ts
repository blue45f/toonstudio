import type { StudioVirtualSpaceEngineBridge } from "../studio-virtual-space-engine-bridge";
import { isStudioSpaceJoystickActive } from "../studio-virtual-space-input-guard";
import { unlockStudioSoundEngine } from "../studio-virtual-space-sound-engine";
import { resolveOffice2dSchematicClickTarget } from "./office2d-backdrop-art";
import type { Office2dRuntime } from "./office2d-runtime";
import type { Office2dScene } from "./office2d-scene";
import { playOffice2dSpatialCue } from "./office2d-stage-extensions";

const LEFT_DRAG_PAN_THRESHOLD_PX = 12;
const RIGHT_DRAG_SUPPRESS_THRESHOLD_PX = 8;
const RIGHT_DRAG_SUPPRESS_WINDOW_MS = 400;

export interface BindOffice2dCanvasPointerOptions {
  readonly canvas: HTMLCanvasElement;
  readonly runtime: Office2dRuntime;
  readonly scene: Office2dScene;
  readonly bridge: StudioVirtualSpaceEngineBridge;
  readonly canPanCamera: () => boolean;
  readonly getLanguage: () => "ko" | "en";
  readonly getSoundMuted: () => boolean;
  readonly onOpenContextMenu?: (localX: number, localY: number) => void;
  readonly onDismissContextMenu?: () => void;
}

export interface Office2dCanvasPointerBinding {
  readonly clearPointerDrag: () => void;
  readonly dispose: () => void;
}

/**
 * 2D 캔버스 마우스·펜·터치 포인터 핸들러(호버 커서 전환 · 드래그 패닝 · 관성 플링 · 우클릭 공간 메뉴 · 평면도 탭 · 월드 클릭 이동).
 */
export function bindOffice2dCanvasPointerInteractions(
  options: BindOffice2dCanvasPointerOptions,
): Office2dCanvasPointerBinding {
  const {
    canvas,
    runtime,
    scene,
    bridge,
    canPanCamera,
    getLanguage,
    getSoundMuted,
    onOpenContextMenu,
    onDismissContextMenu,
  } = options;
  let currentCursorKind: "default" | "pointer" | "grabbing" = "default";
  const setCanvasCursorKind = (next: "default" | "pointer" | "grabbing") => {
    if (currentCursorKind === next) return;
    currentCursorKind = next;
    canvas.dataset.cursorKind = next;
  };
  canvas.dataset.cursorKind = "default";

  let pointerStart: {
    id: number;
    pointerType: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    velX: number;
    velY: number;
    lastAtMs: number;
    dragged: boolean;
    captured: boolean;
    requireButtons: boolean;
  } | null = null;
  let rightPress: {
    readonly id: number;
    readonly startX: number;
    readonly startY: number;
    dragged: boolean;
  } | null = null;
  let suppressContextMenuUntilMs = -Infinity;

  const clearPointerDrag = () => {
    if (pointerStart?.captured) {
      try {
        if (typeof canvas.hasPointerCapture !== "function" || canvas.hasPointerCapture(pointerStart.id)) {
          canvas.releasePointerCapture?.(pointerStart.id);
        }
      } catch {
        // 이미 해제된 포인터 캡처는 무시한다.
      }
    }
    pointerStart = null;
    if (currentCursorKind === "grabbing") setCanvasCursorKind("default");
  };

  const handlePointerDown = (event: PointerEvent) => {
    unlockStudioSoundEngine();
    if (event.button === 2) {
      rightPress = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        dragged: false,
      };
      suppressContextMenuUntilMs = -Infinity;
      return;
    }
    if (event.button === 0) {
      suppressContextMenuUntilMs = -Infinity;
      onDismissContextMenu?.();
    }
    if (
      event.button !== 0 ||
      event.shiftKey ||
      bridge.cameraPan.isLooking() ||
      isStudioSpaceJoystickActive(bridge.getJoystick())
    ) {
      return;
    }
    clearPointerDrag();
    pointerStart = {
      id: event.pointerId,
      pointerType: event.pointerType || "mouse",
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      velX: 0,
      velY: 0,
      lastAtMs: performance.now(),
      dragged: false,
      captured: false,
      requireButtons: event.buttons > 0,
    };
    canvas.focus({ preventScroll: true });
  };

  const handleContextMenu = (event: MouseEvent) => {
    if (!onOpenContextMenu) return;
    event.preventDefault();
    const wasRightDragged = Boolean(rightPress?.dragged || performance.now() <= suppressContextMenuUntilMs);
    suppressContextMenuUntilMs = -Infinity;
    if (wasRightDragged) {
      rightPress = null;
      return;
    }
    rightPress = null;
    unlockStudioSoundEngine();
    clearPointerDrag();
    const rect = canvas.getBoundingClientRect();
    onOpenContextMenu(event.clientX - rect.left, event.clientY - rect.top);
  };

  const handlePointerMove = (event: PointerEvent) => {
    if (rightPress && event.pointerId === rightPress.id) {
      if (
        !rightPress.dragged &&
        Math.hypot(event.clientX - rightPress.startX, event.clientY - rightPress.startY) > RIGHT_DRAG_SUPPRESS_THRESHOLD_PX
      ) {
        rightPress.dragged = true;
        suppressContextMenuUntilMs = performance.now() + RIGHT_DRAG_SUPPRESS_WINDOW_MS;
      }
      return;
    }
    if (!pointerStart) {
      if (event.pointerType !== "touch") {
        const rect = canvas.getBoundingClientRect();
        const hoverKind = runtime.hover(event.clientX - rect.left, event.clientY - rect.top);
        setCanvasCursorKind(hoverKind ? "pointer" : "default");
      }
      return;
    }
    if (event.pointerId !== pointerStart.id) return;
    if ((pointerStart.requireButtons && event.buttons === 0) || isStudioSpaceJoystickActive(bridge.getJoystick())) {
      clearPointerDrag();
      return;
    }
    const totalMoved = Math.hypot(event.clientX - pointerStart.startX, event.clientY - pointerStart.startY);
    if (!pointerStart.dragged && totalMoved > LEFT_DRAG_PAN_THRESHOLD_PX) {
      pointerStart.dragged = true;
      runtime.clearHover();
      if (pointerStart.pointerType !== "touch" && canPanCamera()) {
        setCanvasCursorKind("grabbing");
        try {
          canvas.setPointerCapture?.(pointerStart.id);
          pointerStart.captured = true;
        } catch {
          // 캡처가 지원되지 않아도 드래그 패닝은 계속한다.
        }
      }
    }
    // 터치 한 손가락 끌기는 두 손가락 핀치·패닝 및 터치 조이스틱과 충돌하지 않도록 마우스·펜에서만 시점을 끈다.
    if (pointerStart.dragged && pointerStart.pointerType !== "touch" && canPanCamera()) {
      const dx = event.clientX - pointerStart.lastX;
      const dy = event.clientY - pointerStart.lastY;
      const now = performance.now();
      const dt = Math.max(0.004, Math.min(0.05, (now - pointerStart.lastAtMs) / 1000));
      pointerStart.velX = pointerStart.velX * 0.45 + (dx / dt) * 0.55;
      pointerStart.velY = pointerStart.velY * 0.45 + (dy / dt) * 0.55;
      pointerStart.lastAtMs = now;
      bridge.cameraPan.drag(dx, dy);
      pointerStart.lastX = event.clientX;
      pointerStart.lastY = event.clientY;
    }
  };

  const handlePointerUp = (event: PointerEvent) => {
    if (rightPress && event.pointerId === rightPress.id && event.button === 2) {
      const moved =
        Math.hypot(event.clientX - rightPress.startX, event.clientY - rightPress.startY) > RIGHT_DRAG_SUPPRESS_THRESHOLD_PX;
      if (rightPress.dragged || moved) {
        suppressContextMenuUntilMs = performance.now() + RIGHT_DRAG_SUPPRESS_WINDOW_MS;
      }
      rightPress = null;
      return;
    }
    if (!pointerStart || event.pointerId !== pointerStart.id || event.button !== 0) return;
    const dragged =
      pointerStart.dragged ||
      Math.hypot(event.clientX - pointerStart.startX, event.clientY - pointerStart.startY) > LEFT_DRAG_PAN_THRESHOLD_PX;
    if (dragged && pointerStart.pointerType !== "touch" && canPanCamera() && performance.now() - pointerStart.lastAtMs < 90) {
      bridge.cameraPan.fling(pointerStart.velX, pointerStart.velY);
    }
    clearPointerDrag();
    if (dragged) return;
    const rect = canvas.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;
    if (runtime.extensions.schematicMode) {
      const worldPt = runtime.debugState().screenToWorld(localX, localY);
      const schematicTarget = resolveOffice2dSchematicClickTarget(scene, worldPt);
      if (schematicTarget) {
        bridge.requestMove(schematicTarget.point);
        const lang = getLanguage();
        runtime.extensions.pushComicBurst(
          lang === "en" ? "WARP TO ZONE" : "평면도 이동",
          "#38bdf8",
          schematicTarget.point.x,
          schematicTarget.point.y - 36,
        );
        playOffice2dSpatialCue("schematic", { muted: getSoundMuted(), roomId: schematicTarget.roomId });
        return;
      }
    }
    canvas.focus({ preventScroll: true });
    runtime.tap(localX, localY);
  };

  const handlePointerCancel = () => {
    if (rightPress?.dragged) {
      suppressContextMenuUntilMs = performance.now() + RIGHT_DRAG_SUPPRESS_WINDOW_MS;
    }
    rightPress = null;
    clearPointerDrag();
  };

  const handlePointerLeave = () => {
    runtime.clearHover();
    if (!pointerStart?.dragged) setCanvasCursorKind("default");
  };

  canvas.addEventListener("pointerdown", handlePointerDown);
  canvas.addEventListener("contextmenu", handleContextMenu);
  canvas.addEventListener("pointermove", handlePointerMove);
  canvas.addEventListener("pointerup", handlePointerUp);
  canvas.addEventListener("pointercancel", handlePointerCancel);
  canvas.addEventListener("lostpointercapture", handlePointerCancel);
  canvas.addEventListener("pointerleave", handlePointerLeave);

  return {
    clearPointerDrag,
    dispose() {
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("contextmenu", handleContextMenu);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", handlePointerUp);
      canvas.removeEventListener("pointercancel", handlePointerCancel);
      canvas.removeEventListener("lostpointercapture", handlePointerCancel);
      canvas.removeEventListener("pointerleave", handlePointerLeave);
      clearPointerDrag();
    },
  };
}
