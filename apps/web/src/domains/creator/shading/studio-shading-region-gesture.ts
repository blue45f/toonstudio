import { endStudioLassoFillDrag, type StudioLassoFillDragGesture } from "../selection/lasso-fill-gesture";

import type { StudioLassoFillPoint } from "../studio-lasso-fill";
import type { StudioShadingRegionSelection } from "./studio-shading-region-mask";

interface Input {
  readonly gesture: StudioLassoFillDragGesture;
  readonly pointerId: number;
  readonly point?: StudioLassoFillPoint;
  readonly cancelled: boolean;
  readonly width: number;
  readonly height: number;
  readonly selection: StudioShadingRegionSelection;
}

export interface StudioShadingRegionGestureEnd {
  readonly gesture: StudioLassoFillDragGesture | null;
  readonly selection: StudioShadingRegionSelection;
  readonly status: "pending" | "cancelled" | "complete";
}

/** 취소와 빈 선택을 구분한다. 취소는 이전 영역을, 완료된 빈 경로는 명시적 빈 영역을 유지한다. */
export function finishStudioShadingRegionGesture(input: Input): StudioShadingRegionGestureEnd {
  const ended = endStudioLassoFillDrag(input.gesture, input.pointerId, input.point, input.cancelled);
  if (ended.gesture) return { gesture: ended.gesture, selection: input.selection, status: "pending" };
  if (input.cancelled || input.gesture.blocked || !Number.isFinite(input.width) || !Number.isFinite(input.height) || input.width <= 0 || input.height <= 0) {
    return { gesture: null, selection: input.selection, status: "cancelled" };
  }
  return {
    gesture: null,
    selection: { kind: "lasso", points: ended.path?.map(at => ({ x: at.x / input.width, y: at.y / input.height })) ?? [] },
    status: "complete",
  };
}
