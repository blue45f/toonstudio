/** 컷을 둘로 나누면 두 컷이 나눈 컷의 모습과 순서를 이어받고, 그 컷에 연결된 요소를 나뉜 쪽 가운데 하나에 다시 연결한다. */
import { elBounds } from "../workspace/element-geometry";

import { frameAbsolutePolygon, type FrameShape } from "./panel-split";

import type { El, FrameEl } from "../studio-element-model";

type CutEl = Extract<El, { type: "frame" }>;

/** 나뉜 한쪽. 모서리를 다시 고치는 원본은 전체 모양을 적은 것이라 남기면 고칠 때 다시 하나로 커진다. */
export function studioSplitPanelHalf(panel: CutEl, shape: FrameShape, id: string): CutEl {
  const { points, ...box } = shape;
  const half: CutEl = { ...panel, ...box, id };
  delete half.editableFrame;
  delete half.points;
  return points ? { ...half, points } : half;
}

/** 점에서 컷까지의 거리. 컷 안이면 0이다. */
function distanceToPanel(x: number, y: number, panel: FrameEl): number {
  const path = frameAbsolutePolygon(panel);
  let isInside = false;
  let distance = Infinity;
  for (let from = path.length - 2, to = 0; to < path.length; from = to, to += 2) {
    const [ax = 0, ay = 0] = path.slice(from, from + 2);
    const [bx = 0, by = 0] = path.slice(to, to + 2);
    const [dx, dy] = [bx - ax, by - ay];
    if (ay > y !== by > y && x < ax + ((y - ay) * dx) / dy) isInside = !isInside;
    const along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    distance = Math.min(distance, Math.hypot(ax + along * dx - x, ay + along * dy - y));
  }
  return isInside ? 0 : distance;
}

/** 요소의 가운데가 들어 있는 쪽, 두 쪽 사이의 여백이면 가까운 쪽에 연결한다. */
export function relinkStudioSplitPanel(
  elements: readonly El[], panelId: string, first: FrameEl, second: FrameEl,
): El[] {
  return elements.map((element) => {
    if (element.frameClipId !== panelId) return element;
    const { x, y, w, h } = elBounds(element);
    const isSecond = distanceToPanel(x + w / 2, y + h / 2, second) < distanceToPanel(x + w / 2, y + h / 2, first);
    return { ...element, frameClipId: (isSecond ? second : first).id };
  });
}

/** 나눈 컷이 있던 순서에 두 컷을 넣는다. 맨 앞에 넣으면 새 컷의 바탕이 안의 그림을 가린다. */
export function replaceStudioSplitPanel(elements: readonly El[], panelId: string, first: CutEl, second: CutEl): El[] {
  return relinkStudioSplitPanel(elements, panelId, first, second)
    .flatMap((element) => (element.id === panelId ? [first, second] : [element]));
}
