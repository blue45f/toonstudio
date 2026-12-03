/**
 * 선택 워크벤치의 "현재 색으로 테두리 그리기" 처리기. 편집기 호스트를 고치지 않고 인스펙터 모델의 commit 으로
 * 반영한다(AI 레이어 편집 훅과 같은 방식). 무거운 실행부는 누를 때 import()로 불러온다.
 */
import { useCallback, useLayoutEffect, useRef } from "react";

import type { StudioSelectionBorderDrawOutcome, StudioSelectionBorderDrawRequest } from "./studio-selection-border-draw-apply";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

export type StudioSelectionBorderDrawHandler = (
  request: StudioSelectionBorderDrawRequest,
  signal: AbortSignal,
) => Promise<StudioSelectionBorderDrawOutcome>;

export function useStudioSelectionBorderDraw(model: StudioInspectorAsideModel): StudioSelectionBorderDrawHandler {
  const modelRef = useRef(model);
  useLayoutEffect(() => {
    modelRef.current = model;
  });
  return useCallback(async (request, signal) => {
    const [{ drawStudioSelectionBorder }, { STUDIO_SELECTION_BORDER_DRAW_BROWSER_IO }] = await Promise.all([
      import("./studio-selection-border-draw-apply"),
      import("./studio-selection-border-draw-browser"),
    ]);
    if (signal.aborted) return "cancelled";
    return drawStudioSelectionBorder(() => modelRef.current, request, signal, STUDIO_SELECTION_BORDER_DRAW_BROWSER_IO);
  }, []);
}
