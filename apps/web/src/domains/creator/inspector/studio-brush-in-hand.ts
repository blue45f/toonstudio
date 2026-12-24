/** 그리기에서 고른 브러시를 픽셀 붓 패널에 알려 준다. 픽셀 붓은 이 브러시의 모양을 빌려 쓴다(`workspace/retouch-tip-choice`). */
import { resolveStudioBrushPresetOperation } from "../brush/brush";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import type { BrushInHand } from "../workspace/retouch-tip-choice";

export function studioBrushInHand({
  activeSavedBrushId, savedBrushes, activeInspectorBrushName, currentBrushSnapshot, drawMode,
}: Pick<
  StudioInspectorAsideModel,
  "activeSavedBrushId" | "savedBrushes" | "activeInspectorBrushName" | "currentBrushSnapshot" | "drawMode"
>): BrushInHand {
  return {
    // 저장한 브러시도 바탕이 된 내장 브러시의 이름을 들고 있다. 작가가 붙인 이름이 먼저다.
    name: savedBrushes.find(({ id }) => id === activeSavedBrushId)?.name ?? activeInspectorBrushName,
    brush: currentBrushSnapshot,
    // 지우개를 들고 있으면 여기에 온 것은 지우개의 설정이다. 그대로 도형이나 픽셀 펜으로 바꿔도 지우개의 설정이 남아 있다.
    eraser: drawMode === "eraser" || resolveStudioBrushPresetOperation(currentBrushSnapshot.brushId) === "erase",
  };
}
