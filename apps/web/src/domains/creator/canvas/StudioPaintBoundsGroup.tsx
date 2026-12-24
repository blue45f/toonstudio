/**
 * 획과 집중선이 칠할 자리를 Konva에 알려 주는 그룹.
 *
 * 붓은 캔버스에 직접 그려 자기 크기를 알려 주지 않고, 집중선은 상자 밖으로 뻗는다. 여러 요소를 한 장에 합치는 그룹은 품은 것의 크기로 장을 잡으므로,
 * 그대로 두면 장 밖으로 잘린다. 획이 수천 개여도 그릴 때마다 경로를 훑어 크기를 재지 않게 하는 몫도 있다. 다른 요소는 감싸지 않는다.
 */
import { useCallback, useMemo, type ReactNode } from "react";
import { Group } from "react-konva/lib/ReactKonvaCore";

import { studioDrawPaintBounds, type StudioDrawPaintBounds } from "../brush/studio-draw-paint-bounds";
import { studioFocusLinePaintBounds } from "../render/studio-radial-line-geometry";

import type { El } from "../studio-element-model";
import type Konva from "konva";

/** 획의 자리를 `top`에서 본 네모로 바꾼다. 끌거나 변형하는 동안에는 획을 감싼 노드만 움직이므로 그 노드를 따라간다. */
function livePaintRect(holder: Konva.Group, elementId: string, bounds: StudioDrawPaintBounds, top?: Konva.Node): StudioDrawPaintBounds {
  const node = holder.findOne((candidate: Konva.Node) => candidate.getAttr("studioElementId") === elementId) ?? holder;
  const transform = node.getAbsoluteTransform(top);
  const corners = [0, 1, 2, 3].map((corner) => transform.point({
    x: bounds.x + (corner % 2) * bounds.width,
    y: bounds.y + (corner > 1 ? bounds.height : 0),
  }));
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function StudioPaintBoundsGroup({ element, draftPoints, children }: {
  readonly element: El;
  /** 노드 편집으로 옮기는 중인 점. 확정하기 전에도 칠할 자리가 점을 따라가게 한다. */
  readonly draftPoints?: number[] | undefined;
  readonly children: ReactNode;
}) {
  const bounds = useMemo(() => {
    if (element.type === "focusLines") return studioFocusLinePaintBounds(element);
    return element.type === "draw" ? studioDrawPaintBounds(draftPoints ? { ...element, points: draftPoints } : element) : null;
  }, [element, draftPoints]);
  const { id } = element;
  const holder = useCallback((node: Konva.Group | null) => {
    if (node && bounds) node.getClientRect = (config) => livePaintRect(node, id, bounds, config?.relativeTo);
  }, [id, bounds]);
  return bounds ? <Group ref={holder}>{children}</Group> : children;
}
