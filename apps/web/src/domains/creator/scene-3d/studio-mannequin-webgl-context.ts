/**
 * 3D 데생 인형 캔버스의 포인터·WebGL 컨텍스트 손실 이벤트를 등록하고 일괄 해제 함수를 반환한다.
 */
export interface StudioMannequinCanvasInputBindings {
  readonly pointerdown: (event: PointerEvent) => void;
  readonly pointermove: (event: PointerEvent) => void;
  readonly pointerup: (event: PointerEvent) => void;
  readonly pointercancel: (event: PointerEvent) => void;
  readonly lostpointercapture: (event: PointerEvent) => void;
  readonly dblclick: (event: MouseEvent) => void;
  readonly onContextLostStateChange: (lost: boolean) => void;
  readonly cancelPendingFrame: () => void;
  readonly invalidate: () => void;
  readonly onContextLost?: () => void;
  readonly onContextRestored?: () => void;
}

export function attachStudioMannequinCanvasInputListeners(
  domElement: HTMLCanvasElement,
  b: StudioMannequinCanvasInputBindings,
): () => void {
  const onLost = (event: Event) => {
    event.preventDefault();
    b.onContextLostStateChange(true);
    b.cancelPendingFrame();
    b.onContextLost?.();
  };
  const onRestored = () => {
    b.onContextLostStateChange(false);
    b.invalidate();
    b.onContextRestored?.();
  };
  domElement.addEventListener("pointerdown", b.pointerdown);
  domElement.addEventListener("pointermove", b.pointermove, { passive: false });
  domElement.addEventListener("pointerup", b.pointerup, { passive: true });
  domElement.addEventListener("pointercancel", b.pointercancel, { passive: true });
  domElement.addEventListener("lostpointercapture", b.lostpointercapture, { passive: true });
  domElement.addEventListener("dblclick", b.dblclick);
  domElement.addEventListener("webglcontextlost", onLost);
  domElement.addEventListener("webglcontextrestored", onRestored);
  return () => {
    domElement.removeEventListener("pointerdown", b.pointerdown);
    domElement.removeEventListener("pointermove", b.pointermove);
    domElement.removeEventListener("pointerup", b.pointerup);
    domElement.removeEventListener("pointercancel", b.pointercancel);
    domElement.removeEventListener("lostpointercapture", b.lostpointercapture);
    domElement.removeEventListener("dblclick", b.dblclick);
    domElement.removeEventListener("webglcontextlost", onLost);
    domElement.removeEventListener("webglcontextrestored", onRestored);
  };
}
