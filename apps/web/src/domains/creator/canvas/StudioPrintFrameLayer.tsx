/** 그림 위에 재단선·도련선·기본 틀을 얹는다. 화면에만 보이고, 내보내거나 화면을 떠 낸 그림에는 들어가지 않는다. */
import { isStudioPrintFrames } from "@toonstudio/contracts/studio-print-frame";
import { useSyncExternalStore } from "react";
import { Layer, Shape } from "react-konva/lib/ReactKonvaCore";

import { readStudioGuideColor, subscribeStudioGuideColor } from "./studio-guide-color";
import { drawStudioPrintFrames } from "./studio-print-frame-painter";
import { readStudioPrintFramesVisible, subscribeStudioPrintFramesVisible } from "./studio-print-frame-visibility";

export interface StudioPrintFrameLayerProps {
  readonly effScale: number;
  /** 페이지의 `printFrames`. 복구한 저장본처럼 확인하지 않은 값일 수 있어 여기서 본다. */
  readonly frames: unknown;
  readonly isExporting: boolean;
}

export function StudioPrintFrameLayer({ effScale, frames, isExporting }: StudioPrintFrameLayerProps) {
  const isVisible = useSyncExternalStore(subscribeStudioPrintFramesVisible, readStudioPrintFramesVisible, readStudioPrintFramesVisible);
  const color = useSyncExternalStore(subscribeStudioGuideColor, readStudioGuideColor, readStudioGuideColor);
  if (isExporting || !isVisible || !isStudioPrintFrames(frames)) return null;
  return (
    <Layer listening={false}>
      <Shape
        listening={false}
        perfectDrawEnabled={false}
        sceneFunc={(context, shape) => {
          // 타임랩스나 미리보기처럼 무대를 떠 내면 레이어를 다른 판에 다시 그린다. 화면에 붙은 판에만 그려 그 그림에서 뺀다.
          if (context.getCanvas() === shape.getLayer()?.getCanvas()) drawStudioPrintFrames(context, frames, { color, scale: effScale });
        }}
      />
    </Layer>
  );
}
