import { describe, expect, it } from "vitest";

import { beginStudioLassoFillDrag, moveStudioLassoFillDrag } from "../selection/lasso-fill-gesture";
import { finishStudioShadingRegionGesture } from "./studio-shading-region-gesture";

import type { StudioShadingRegionSelection } from "./studio-shading-region-mask";

const PREVIOUS: StudioShadingRegionSelection = {
  kind: "lasso", points: [{ x: 0, y: 0 }, { x: 0.4, y: 0 }, { x: 0.4, y: 0.4 }],
};
function drag() {
  const started = beginStudioLassoFillDrag(null, { pointerId: 7, point: { x: 2, y: 4 }, button: 0, isPrimary: true });
  return moveStudioLassoFillDrag(moveStudioLassoFillDrag(started, 7, { x: 18, y: 4 }), 7, { x: 18, y: 16 });
}

describe("명암 영역의 포인터 완료 경계", () => {
  it("완료된 경로의 마지막 점까지 원본에 독립적인 정규화 좌표로 확정한다", () => {
    const ended = finishStudioShadingRegionGesture({ gesture: drag(), pointerId: 7, point: { x: 2, y: 16 },
      cancelled: false, width: 20, height: 20, selection: PREVIOUS });
    expect(ended).toEqual({ gesture: null, status: "complete", selection: { kind: "lasso", points: [
      { x: 0.1, y: 0.2 }, { x: 0.9, y: 0.2 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 },
    ] } });
  });

  it("pointercancel은 그리던 경로를 적용하지 않고 이전 선택 객체를 보존한다", () => {
    const ended = finishStudioShadingRegionGesture({ gesture: drag(), pointerId: 7, point: { x: 0, y: 0 },
      cancelled: true, width: 20, height: 20, selection: PREVIOUS });
    expect(ended.status).toBe("cancelled");
    expect(ended.gesture).toBeNull();
    expect(ended.selection).toBe(PREVIOUS);
  });

  it("탭이나 직선으로 끝난 빈 경로는 취소와 달리 명시적인 빈 선택이 된다", () => {
    const gesture = beginStudioLassoFillDrag(null, { pointerId: 7, point: { x: 2, y: 4 } });
    const ended = finishStudioShadingRegionGesture({ gesture, pointerId: 7, point: { x: 18, y: 4 },
      cancelled: false, width: 20, height: 20, selection: PREVIOUS });
    expect(ended.status).toBe("complete");
    expect(ended.selection).toEqual({ kind: "lasso", points: [] });
  });

  it("두 포인터의 제스처는 둘 다 끝날 때까지 확정하지 않고 이전 영역을 유지한다", () => {
    const gesture = beginStudioLassoFillDrag(drag(), { pointerId: 8, point: { x: 3, y: 3 }, isPrimary: false });
    const first = finishStudioShadingRegionGesture({ gesture, pointerId: 7,
      cancelled: false, width: 20, height: 20, selection: PREVIOUS });
    expect(first.status).toBe("pending");
    expect(first.selection).toBe(PREVIOUS);
    if (!first.gesture) throw new Error("두 번째 포인터가 남아 있어야 해요.");
    const last = finishStudioShadingRegionGesture({ gesture: first.gesture, pointerId: 8,
      cancelled: false, width: 20, height: 20, selection: PREVIOUS });
    expect(last.status).toBe("cancelled");
    expect(last.gesture).toBeNull();
    expect(last.selection).toBe(PREVIOUS);
  });
});
