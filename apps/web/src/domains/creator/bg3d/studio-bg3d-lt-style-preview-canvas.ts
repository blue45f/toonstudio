import type { StudioBg3dLtRenderResult } from "./studio-bg3d-lt-render";

/** LT가 반환한 순서·혼합 방식·불투명도를 그대로 표시한다. 캡처 픽셀은 수정하지 않는다. */
export function paintStudioBg3dLtPreview(canvas: HTMLCanvasElement, rendered: StudioBg3dLtRenderResult): void {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D 미리보기 화면을 준비하지 못했어요.");
  canvas.width = rendered.width; canvas.height = rendered.height;
  const layerCanvas = document.createElement("canvas");
  layerCanvas.width = rendered.width; layerCanvas.height = rendered.height;
  try {
    const layerContext = layerCanvas.getContext("2d");
    if (!layerContext) throw new Error("LT 레이어 미리보기를 준비하지 못했어요.");
    for (const layer of rendered.layers) {
      if (layer.visible === false) continue;
      const pixels = layerContext.createImageData(rendered.width, rendered.height);
      pixels.data.set(layer.data); layerContext.putImageData(pixels, 0, 0);
      context.globalAlpha = layer.opacity ?? 1;
      context.globalCompositeOperation = layer.blendMode && layer.blendMode !== "normal" ? layer.blendMode : "source-over";
      context.drawImage(layerCanvas, 0, 0);
    }
  } finally {
    context.globalAlpha = 1; context.globalCompositeOperation = "source-over";
    layerCanvas.width = 1; layerCanvas.height = 1;
  }
}
