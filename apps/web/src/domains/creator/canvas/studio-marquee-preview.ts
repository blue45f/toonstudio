/** 끌어 고르는 동안 보이는 선. 사각형과 올가미 노드를 늘 걸어 두고 값만 바꿔, 끄는 동안 화면을 다시 만들지 않는다. */
import type { StudioMarqueeArea } from "../selection/studio-marquee-selection";
import type { StudioRectNodeLike } from "./studio-stage-handle-types";

/** 사각형과 같은 층에 있는 올가미 노드의 이름. */
export const STUDIO_LASSO_PREVIEW_NAME = "studio-lasso-preview";

export function showStudioMarqueeArea(rect: StudioRectNodeLike | null, area: StudioMarqueeArea | null): void {
  if (!rect) return;
  const layer = rect.getLayer();
  const lasso = layer?.findOne(`.${STUDIO_LASSO_PREVIEW_NAME}`);
  if (!area && !rect.visible() && !lasso?.visible()) return;
  rect.setAttrs(area && !area.path ? { x: area.x, y: area.y, width: area.w, height: area.h, visible: true } : { visible: false });
  lasso?.setAttrs(area?.path ? { points: [...area.path], visible: true } : { visible: false });
  layer?.batchDraw();
}
