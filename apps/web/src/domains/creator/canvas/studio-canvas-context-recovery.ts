import type { StudioSceneLayerLike } from "./studio-stage-handle-types";

/**
 * 브라우저가 2D 캔버스를 복구하면 저장된 픽셀과 DPR 변환은 초기화된다.
 * 문서·입력 상태를 건드리지 않고 현재 Stage에서 복구된 레이어만 다시 그린다.
 */
type RestorableLayer = Pick<StudioSceneLayerLike, "getNativeCanvasElement" | "getCanvas" | "batchDraw">;

export function bindStudioCanvasContextRecovery(
  viewport: HTMLElement,
  readStage: () => { getLayers(): readonly RestorableLayer[] } | null,
): () => void {
  const document = viewport.ownerDocument;
  const view = document.defaultView;
  const restoreLayer = (layer: RestorableLayer, canvas: HTMLCanvasElement) => {
    const context = canvas.getContext("2d");
    if (!context || context.isContextLost?.()) return;
    const ratio = layer.getCanvas().getPixelRatio();
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    layer.batchDraw();
  };
  const onContextRestored = (event: Event) => {
    const target = event.target;
    if (target === null) return;
    for (const layer of readStage()?.getLayers() ?? []) {
      const canvas = layer.getNativeCanvasElement?.();
      if (!canvas || canvas !== target) continue;
      restoreLayer(layer, canvas);
      return;
    }
  };
  // 모바일 브라우저가 백그라운드에서 화면을 되살릴 때 컨텍스트 복구 이벤트 없이
  // 백킹 스토어와 DPR 변환만 초기화되는 경우가 있다. 현재 표시 레이어만 다시 그린다.
  // 원고 모델 및 캐시/Undo/저장에는 접근하지 않고 Konva의 batchDraw로 중복 프레임을 합친다.
  const repaintVisibleStage = () => {
    if (document.visibilityState === "hidden") return;
    for (const layer of readStage()?.getLayers() ?? []) {
      const canvas = layer.getNativeCanvasElement?.();
      if (canvas && viewport.contains(canvas)) restoreLayer(layer, canvas);
    }
  };
  let wasHidden = document.visibilityState === "hidden";
  const onVisibilityChange = () => {
    const hidden = document.visibilityState === "hidden";
    if (wasHidden && !hidden) repaintVisibleStage();
    wasHidden = hidden;
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) repaintVisibleStage();
  };
  // Canvas 2D의 contextrestored는 버블링하지 않는다. 현재 레이어가 교체돼도
  // 같은 뷰포트의 capture 리스너가 받으며, WebGL/별도 오버레이는 건드리지 않는다.
  viewport.addEventListener("contextrestored", onContextRestored, true);
  document.addEventListener("visibilitychange", onVisibilityChange);
  view?.addEventListener("pageshow", onPageShow);
  return () => {
    viewport.removeEventListener("contextrestored", onContextRestored, true);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    view?.removeEventListener("pageshow", onPageShow);
  };
}
