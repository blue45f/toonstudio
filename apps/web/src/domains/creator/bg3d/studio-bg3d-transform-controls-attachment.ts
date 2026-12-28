import { Scene, type Object3D } from "three";

import { isStudioBg3dViewportControlTarget } from "./studio-bg3d-camera-application";
import { consumeStudioBg3dReleaseClick } from "./studio-bg3d-viewport-click";
import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";

import type { TransformControls } from "three-stdlib";

/** ref 등록을 기다리는 동안 장면에서 제거된 객체를 gizmo가 계속 읽지 않게 한다. */
export function watchStudioBg3dTransformControlsAttachment(
  controls: Pick<TransformControls, "attach" | "detach">,
  target: Object3D,
): () => void {
  let observed: Object3D[] = [];
  let detached = false;
  let active = true;

  const stopObserving = () => {
    for (const object of observed) {
      object.removeEventListener("removed", onRemoved);
      object.removeEventListener("added", onAdded);
    }
    observed = [];
  };
  const observeAncestors = () => {
    stopObserving();
    let object: Object3D | null = target;
    let inScene = false;
    while (object) {
      observed.push(object);
      if (object instanceof Scene) { inScene = true; break; }
      object = object.parent;
    }
    for (const ancestor of observed) {
      ancestor.addEventListener("removed", onRemoved);
      ancestor.addEventListener("added", onAdded);
    }
    return inScene;
  };
  function onRemoved() {
    if (!active) return;
    controls.detach();
    detached = true;
  }
  function onAdded() {
    if (!active) return;
    if (observeAncestors() && detached) {
      controls.attach(target);
      detached = false;
    }
  }

  // Drei의 child layout effect가 먼저 attach한 뒤, 이미 제거된 초기 대상도 거부한다.
  if (!observeAncestors()) onRemoved();
  return () => {
    active = false;
    stopObserving();
  };
}

export interface StudioBg3dInterruptibleTransformControls {
  dragging: boolean;
  axis: string | null;
  domElement?: HTMLElement;
  reset: () => unknown;
  onPointerDown?: (event: PointerEvent) => void;
  onPointerMove?: (event: PointerEvent) => void;
}

export interface StudioBg3dTransformControlsInterruptionHandlers {
  readonly onBeforePointerDown?: () => void;
  readonly onBeforeCancel?: () => void;
  readonly onDragCancel?: () => void;
  readonly cancelOnEscape?: () => boolean;
}

/**
 * three-stdlib TransformControls는 ownerDocument에 pointerup만 등록하고 pointercancel,
 * lostpointercapture, 탭 비활성화(visibilitychange), 창 blur를 처리하지 않는다.
 * 조작 중 인터럽트가 발생하면 커밋 전 시작 위치로 reset한 뒤 드래그 고착을 즉시 해제한다.
 */
export function watchStudioBg3dTransformControlsInterruption(
  controls: StudioBg3dInterruptibleTransformControls,
  handlers: StudioBg3dTransformControlsInterruptionHandlers = {},
): () => void {
  const domElement = controls.domElement;
  const ownerDocument = domElement?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
  const ownerWindow = ownerDocument?.defaultView ?? (typeof window !== "undefined" ? window : null);
  let activePointerId: number | null = null;
  let requireButtons = false;

  const cancelActiveDrag = (): boolean => {
    if (!controls.dragging) {
      activePointerId = null;
      requireButtons = false;
      return false;
    }
    handlers.onBeforeCancel?.();
    controls.reset();
    if (domElement) {
      domElement.style.touchAction = "";
      if (controls.onPointerMove && ownerDocument) {
        ownerDocument.removeEventListener("pointermove", controls.onPointerMove);
      }
    }
    controls.dragging = false;
    controls.axis = null;
    activePointerId = null;
    requireButtons = false;
    handlers.onDragCancel?.();
    return true;
  };

  // TransformControls는 자신이 잡은 포인터와 다른 손가락을 구분하지 않는다.
  // 캡처에서 한 번만 축을 검사하고, 카메라로 시작한 두 손 조작은 그대로 통과시킨다.
  const contacts = new Set<number>();
  let releasedGizmo = false;
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || isStudioBg3dViewportControlTarget(event.target)) return;
    contacts.add(event.pointerId);
    if (controls.dragging && event.pointerId !== activePointerId) {
      releasedGizmo = cancelActiveDrag();
    }
    if (releasedGizmo) {
      // 첫 접촉을 받지 않은 OrbitControls가 두 번째 손가락만으로 회전하지 않게 한다.
      event.stopImmediatePropagation();
      return;
    }
    if (contacts.size > 1 || controls.dragging) return;
    activePointerId = event.pointerId;
    requireButtons = event.buttons > 0;
    // 원격 미리보기는 조작의 시작점이 아니다. TransformControls는 mouseDown보다 먼저 시작 행렬을 복사한다.
    handlers.onBeforePointerDown?.();
    controls.onPointerDown?.(event);
    if (controls.onPointerMove) ownerDocument?.removeEventListener("pointermove", controls.onPointerMove);
  };
  const releaseContact = (event: PointerEvent) => {
    contacts.delete(event.pointerId);
    if (contacts.size === 0) releasedGizmo = false;
  };
  const onPointerUp = (event: PointerEvent) => {
    releaseContact(event);
    // 캔버스 밖에서 누른 손가락을 먼저 떼도 라이브러리의 문서 단위 pointerup이
    // 진행 중인 변환을 잘못 확정해선 안 된다.
    if (controls.dragging && activePointerId !== null && event.pointerId !== activePointerId) {
      cancelActiveDrag();
    }
    if (event.pointerId === activePointerId) {
      if (controls.dragging && ownerWindow && domElement) consumeStudioBg3dReleaseClick(ownerWindow, domElement, event);
      activePointerId = null;
      requireButtons = false;
    }
  };
  const onPointerCancel = (event: PointerEvent) => {
    releaseContact(event);
    if (activePointerId === null || event.pointerId === activePointerId) cancelActiveDrag();
  };
  const onPointerMoveGuard = (event: PointerEvent) => {
    if (!controls.dragging || event.pointerId !== activePointerId) return;
    if (requireButtons && event.buttons === 0) {
      cancelActiveDrag();
      return;
    }
    controls.onPointerMove?.(event);
  };
  const onWindowBlur = () => {
    contacts.clear();
    releasedGizmo = false;
    cancelActiveDrag();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !handlers.cancelOnEscape?.() || isStudioBg3dReservedKeyEvent(event)) return;
    if (cancelActiveDrag()) { event.preventDefault(); event.stopPropagation(); }
  };
  const onVisibilityChange = () => {
    if (ownerDocument?.visibilityState === "hidden") {
      onWindowBlur();
    }
  };

  // 라이브러리가 등록한 중복 누름은 같은 대상에서 이 감시기가 살아 있는 동안만 대체한다.
  const originalDown = controls.onPointerDown;
  if (originalDown) domElement?.removeEventListener("pointerdown", originalDown);
  domElement?.addEventListener("pointerdown", onPointerDown, true);
  domElement?.addEventListener("lostpointercapture", onPointerCancel);
  ownerDocument?.addEventListener("pointerup", onPointerUp, true);
  ownerDocument?.addEventListener("pointercancel", onPointerCancel);
  ownerDocument?.addEventListener("pointermove", onPointerMoveGuard, true);
  ownerDocument?.addEventListener("visibilitychange", onVisibilityChange);
  ownerWindow?.addEventListener("blur", onWindowBlur);
  ownerWindow?.addEventListener("keydown", onKeyDown, true);

  return () => {
    if (originalDown) domElement?.addEventListener("pointerdown", originalDown);
    domElement?.removeEventListener("pointerdown", onPointerDown, true);
    domElement?.removeEventListener("lostpointercapture", onPointerCancel);
    ownerDocument?.removeEventListener("pointerup", onPointerUp, true);
    ownerDocument?.removeEventListener("pointercancel", onPointerCancel);
    ownerDocument?.removeEventListener("pointermove", onPointerMoveGuard, true);
    ownerDocument?.removeEventListener("visibilitychange", onVisibilityChange);
    ownerWindow?.removeEventListener("blur", onWindowBlur);
    ownerWindow?.removeEventListener("keydown", onKeyDown, true);
    cancelActiveDrag();
  };
}
