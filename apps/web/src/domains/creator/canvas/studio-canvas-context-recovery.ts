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
  const onContextRestored = (event: Event) => {
    const target = event.target;
    if (target === null) return;
    for (const layer of readStage()?.getLayers() ?? []) {
      const canvas = layer.getNativeCanvasElement?.();
      if (!canvas || canvas !== target) continue;
      const context = canvas.getContext("2d");
      if (!context) return;
      const ratio = layer.getCanvas().getPixelRatio();
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      layer.batchDraw();
      return;
    }
  };
  // Canvas 2D의 contextrestored는 버블링하지 않는다. 현재 레이어가 교체돼도
  // 같은 뷰포트의 capture 리스너가 받으며, WebGL/별도 오버레이는 건드리지 않는다.
  viewport.addEventListener("contextrestored", onContextRestored, true);
  return () => viewport.removeEventListener("contextrestored", onContextRestored, true);
}
