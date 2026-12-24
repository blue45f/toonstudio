/**
 * 요소가 페이지에서 차지하는 자리. 고르기는 이 자리로 판정한다.
 *
 * `elBounds`는 돌린 각도를 모르고 글은 첫 줄만 잰다. 여러 요소 가운데 둘러싼 것만 고르려면 눈에 보이는 자리와 맞아야 한다.
 */
import { studioTextLines } from "../lettering/studio-element-lines";
import { elBounds } from "../workspace/element-geometry";

import type { StudioLineMeasurer } from "../lettering/studio-line-layout";
import type { El } from "../studio-element-model";
import type { Rect } from "./studio-object-selection-geometry";

/** `path`는 획이 지나는 점, `box`는 네모의 네 모서리다. 둘 다 `[x, y, x, y, …]`. */
export interface StudioElementOutline {
  readonly kind: "path" | "box";
  readonly points: readonly number[];
}

function boxOutline(x: number, y: number, width: number, height: number, rotation = 0): StudioElementOutline {
  const angle = (Number.isFinite(rotation) ? rotation : 0) * Math.PI / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // 캔버스는 왼쪽 위 모서리를 축으로 돌린다.
  const points = [[0, 0], [width, 0], [width, height], [0, height]].flatMap(([dx, dy]) => [x + dx! * cos - dy! * sin, y + dx! * sin + dy! * cos]);
  return { kind: "box", points };
}

export function studioElementOutline(el: El, measurer: StudioLineMeasurer): StudioElementOutline {
  if (el.type === "draw") {
    const twoCorners = el.points.length === 4 && el.kind !== undefined && el.kind !== "freehand" && el.kind !== "line" && el.kind !== "arrow";
    if (!twoCorners) return { kind: "path", points: el.points };
    const { x, y, w, h } = elBounds(el);
    return boxOutline(x, y, w, h, 0);
  }
  const { x, y, w, h } = elBounds(el);
  if (el.type === "text" && !el.vertical) {
    const lines = studioTextLines(el, el.font ?? "Pretendard, sans-serif", measurer);
    return boxOutline(x, y, w, Math.max(el.fontSize, lines.height), el.rotation);
  }
  if (el.type === "sticker") {
    return boxOutline(x, y, Math.max(w, measurer.measureWidth(el.text, el.fontSize, "Arial", "normal")), h, el.rotation);
  }
  return boxOutline(x, y, w, h, "rotation" in el ? el.rotation : undefined);
}

export function studioOutlineBounds({ points }: StudioElementOutline): Rect {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let index = 0; index + 1 < points.length; index += 2) {
    left = Math.min(left, points[index]!);
    right = Math.max(right, points[index]!);
    top = Math.min(top, points[index + 1]!);
    bottom = Math.max(bottom, points[index + 1]!);
  }
  return left > right ? { x: 0, y: 0, w: 0, h: 0 } : { x: left, y: top, w: right - left, h: bottom - top };
}
