import { useEffect, useRef } from "react";

import type { WorkbenchRasterLayer } from "./layered-stage-canvas-engine";
import { sampleLayerThumbnail } from "./layered-stage-thumbnail";

/** 원본 픽셀의 작은 사본만 그리며 문서·렌더러 상태는 변경하지 않는다. */
export function LayeredStageLayerThumbnail({ layer }: { readonly layer: WorkbenchRasterLayer }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const sample = sampleLayerThumbnail(layer);
    canvas.width = sample.width;
    canvas.height = sample.height;
    context.putImageData(new ImageData(sample.rgba, sample.width, sample.height), 0, 0);
  }, [layer]);
  return (
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-canvas">
      <canvas ref={canvasRef} aria-hidden="true" className="max-h-full max-w-full" />
    </span>
  );
}
