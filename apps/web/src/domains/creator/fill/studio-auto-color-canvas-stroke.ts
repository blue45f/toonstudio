import type { StudioCuttoonStagePointersHost } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-types";
import { finishStudioAutoColorStroke } from "./studio-auto-color-stroke-completion";

type CanvasStrokePort = Pick<StudioCuttoonStagePointersHost,
  "autoColorScribbleStrokeRef" | "autoColorPlanImageSizeRef" | "autoColorCanvasSeedNonceRef"
  | "selected" | "autoColorScribbleCanvasArmed" | "setAutoColorCanvasSeedHit" | "setAutoColorCanvasSeedHits">;

/** 힌트 스트림만 종료한다. 실제 펜 획·문서 커밋·렌더링 권위는 변경하지 않는다. */
export function finishStudioAutoColorCanvasStroke(port: CanvasStrokePort, eventType: string): boolean {
  const stroke = port.autoColorScribbleStrokeRef.current;
  if (!stroke) return false;
  port.autoColorScribbleStrokeRef.current = null;
  const ownsEnding = port.autoColorScribbleCanvasArmed === true;
  const size = port.autoColorPlanImageSizeRef.current;
  const image = port.selected?.type === "image" ? port.selected : null;
  if (!size || !image) return ownsEnding;
  const result = finishStudioAutoColorStroke({
    eventType: ownsEnding ? eventType : "pointercancel", documentPoints: stroke.points, image,
    pixelWidth: size.width, pixelHeight: size.height, nonce: port.autoColorCanvasSeedNonceRef.current,
  });
  port.autoColorCanvasSeedNonceRef.current = result.nonce;
  if (result.hits.length > 0) {
    port.setAutoColorCanvasSeedHit(null);
    port.setAutoColorCanvasSeedHits(result.hits);
  }
  return ownsEnding;
}
