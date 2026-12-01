import { useEffect, type RefObject } from "react";

interface KonvaSceneLayerLike {
  getCanvas?: () => { getContext?: () => { _context?: unknown } | null } | null;
  on?: (eventName: string, handler: () => void) => void;
  off?: (eventName: string) => void;
}

/**
 * 고해상도 3D 배경·이미지 에셋을 웹툰 캔버스에 축소 렌더링할 때 Konva 기본값("low")의
 * 2×2 빌리니어 앨리어싱 뭉개짐을 막는다. Konva.Canvas.setSize()가 리사이즈·줌마다 컨텍스트
 * 품질 설정을 초기화하므로 beforeDraw 훅에서도 매 드로우 전 고품질 리샘플링을 유지한다.
 */
export function useStudioLayerImageSmoothing(
  layerRef: RefObject<KonvaSceneLayerLike | null>,
  effScale: number,
  canvasH: number,
): void {
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return undefined;
    const applyHighQualitySmoothing = () => {
      const rawContext = layer.getCanvas?.()?.getContext?.()?._context as CanvasRenderingContext2D | undefined;
      if (!rawContext) return;
      rawContext.imageSmoothingEnabled = true;
      if ("imageSmoothingQuality" in rawContext) {
        rawContext.imageSmoothingQuality = "high";
      }
    };
    applyHighQualitySmoothing();
    layer.on?.("beforeDraw.studioHighQualitySmoothing", applyHighQualitySmoothing);
    return () => {
      layer.off?.("beforeDraw.studioHighQualitySmoothing");
    };
  }, [layerRef, effScale, canvasH]);
}
