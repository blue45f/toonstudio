import { TransformControls, type TransformControlsProps } from "@react-three/drei";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import {
  watchStudioBg3dTransformControlsAttachment,
  watchStudioBg3dTransformControlsInterruption,
  type StudioBg3dInterruptibleTransformControls,
} from "./studio-bg3d-transform-controls-attachment";

import type { Object3D } from "three";
import type { TransformControls as TransformControlsInstance } from "three-stdlib";

type Props = Omit<TransformControlsProps, "object"> & {
  object: Object3D;
  onBeforePointerDown?: () => void;
  onBeforeDragCancel?: () => void;
  onDragCancel?: () => void;
  onDraggingChanged?: (dragging: boolean) => void;
  cancelOnEscape?: boolean;
};

export function StudioBg3dAttachedTransformControls({
  object,
  onBeforePointerDown,
  onBeforeDragCancel,
  onDragCancel,
  onDraggingChanged,
  cancelOnEscape = false,
  ...props
}: Props) {
  // Drei는 같은 선택 객체에서도 camera 교체 시 새 controls를 전달한다.
  // 실제 인스턴스 수명에 구독을 묶어 정상 부모 재렌더가 drag를 reset하지 않게 한다.
  const [controls, setControls] = useState<TransformControlsInstance | null>(null);
  const objectRef = useRef(object);
  const bindingRef = useRef<{ controls: TransformControlsInstance; stop: () => void } | null>(null);
  const beforePointerDownRef = useRef(onBeforePointerDown);
  const beforeCancelRef = useRef(onBeforeDragCancel);
  const cancelRef = useRef(onDragCancel);
  const draggingChangedRef = useRef(onDraggingChanged);
  const cancelOnEscapeRef = useRef(cancelOnEscape);
  beforePointerDownRef.current = onBeforePointerDown;
  beforeCancelRef.current = onBeforeDragCancel;
  cancelRef.current = onDragCancel;
  draggingChangedRef.current = onDraggingChanged;
  cancelOnEscapeRef.current = cancelOnEscape;
  const bindControls = useCallback((next: TransformControlsInstance | null) => {
    // ref 해제 시점에 정리해야 Drei의 detach 뒤에 이전 자세를 복원하려 하지 않는다.
    if (bindingRef.current?.controls !== next) bindingRef.current?.stop();
    setControls(next);
  }, []);
  useLayoutEffect(() => {
    if (!controls) return;
    // 안정된 object ref를 Drei에 넘기고 대상 교체는 이 구독에서 순서대로 소유한다.
    // 이전 cleanup이 먼저 drag를 복원하므로 reset이 새 선택 객체에 적용되지 않는다.
    objectRef.current = object;
    controls.attach(object);
    const eventTarget = controls as unknown as {
      addEventListener?: (type: string, listener: (event: { value?: unknown }) => void) => void;
      removeEventListener?: (type: string, listener: (event: { value?: unknown }) => void) => void;
    };
    const handleDraggingChanged = (event: { value?: unknown }) => {
      draggingChangedRef.current?.(Boolean(event?.value));
    };
    eventTarget.addEventListener?.("dragging-changed", handleDraggingChanged);
    const stopAttachment = watchStudioBg3dTransformControlsAttachment(controls, object);
    const stopInterruption = watchStudioBg3dTransformControlsInterruption(
      controls as unknown as StudioBg3dInterruptibleTransformControls,
      {
        cancelOnEscape: () => cancelOnEscapeRef.current,
        onBeforePointerDown: () => beforePointerDownRef.current?.(),
        onBeforeCancel: () => beforeCancelRef.current?.(),
        onDragCancel: () => {
          draggingChangedRef.current?.(false);
          cancelRef.current?.();
        },
      },
    );
    let active = true;
    const stop = () => {
      if (!active) return;
      active = false;
      eventTarget.removeEventListener?.("dragging-changed", handleDraggingChanged);
      stopInterruption();
      stopAttachment();
      if (bindingRef.current?.stop === stop) bindingRef.current = null;
    };
    bindingRef.current = { controls, stop };
    return stop;
  }, [controls, object]);
  return <TransformControls {...props} ref={bindControls} object={objectRef} />;
}
