/**
 * 클리핑 묶음을 한 장으로 합쳐 페이지에 얹는 그룹.
 *
 * 클립 스튜디오와 포토샵은 기준 레이어를 빈 장에 그리고 그 위에 클리핑된 레이어를 차례로 섞은 뒤, 완성한 한 장을 기준의 합성 모드로 바탕에
 * 얹는다. 요소마다 페이지에 바로 얹으면 기준의 반투명한 가장자리에서 기준의 색과 클리핑된 색이 겹쳐 비치고, 기준의 합성 모드가 클리핑된
 * 요소에는 걸리지 않는다.
 *
 * 클리핑된 요소는 기준의 색만 바꾸고 투명도는 바꾸지 않는다. 모두 일반 합성이면 클리핑된 것끼리 먼저 합쳐 기준 안에 한 번 얹어도 결과가
 * 같다. 다른 합성 모드가 섞이면 기준의 색을 불투명하게 편 판(`paintStudioClipPlane`)을 먼저 깔고 그 위에서 섞는다.
 *
 * 합치는 일은 Konva 그룹의 `isolated`가 맡는다. 화면을 그릴 때마다 새로 합치므로 기준이나 클리핑된 요소를 끌고 변형하는 동안에도 맞고,
 * 확대하거나 크게 내보내도 그 해상도로 그린다.
 */
import { useCallback, useMemo, useRef, type ReactNode } from "react";
import { Group, Shape } from "react-konva/lib/ReactKonvaCore";

import { studioDrawPaintBounds, type StudioDrawPaintBounds } from "../brush/studio-draw-paint-bounds";
import { studioElementComposite } from "../live/live-adjustment";
import { paintStudioClipPlane } from "./studio-clip-plane";

import type { StudioClipRun } from "../layer/studio-clip-runs";
import type { El } from "../studio-element-model";
import type { Canvas } from "konva/lib/Canvas";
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

/**
 * 묶음에 든 요소 하나. 붓은 캔버스에 직접 그려 자기 크기를 알려 주지 않으므로, 합칠 장이 획을 다 담도록 칠할 자리를 대신 알려 준다.
 * 획이 수천 개여도 그릴 때마다 경로를 훑어 크기를 재지 않게 하는 몫도 있다.
 */
function StudioClipRunMember({ element, draftPoints, children }: {
  readonly element: El;
  readonly draftPoints?: number[];
  readonly children: ReactNode;
}) {
  const bounds = useMemo(
    () => (element.type === "draw" ? studioDrawPaintBounds(draftPoints ? { ...element, points: draftPoints } : element) : null),
    [element, draftPoints],
  );
  const { id } = element;
  const holder = useCallback((node: Konva.Group | null) => {
    if (node && bounds) node.getClientRect = (config) => livePaintRect(node, id, bounds, config?.relativeTo);
  }, [id, bounds]);
  return bounds ? <Group ref={holder}>{children}</Group> : children;
}

export function StudioClipRunGroup({ run, composite, renderElement, pointsDraft }: {
  readonly run: StudioClipRun;
  /** 완성한 한 장을 페이지에 얹을 합성 모드. */
  readonly composite: string;
  /** 요소를 그린다. `composite`를 주면 요소의 합성 모드 대신 쓴다. */
  readonly renderElement: (element: El, index: number, composite?: string) => ReactNode;
  /** 노드 편집으로 옮기는 중인 획의 점. 확정하기 전에도 칠할 자리가 점을 따라가게 한다. */
  readonly pointsDraft?: { readonly elId: string; readonly points: number[] } | null;
}) {
  const baseCanvas = useRef<Canvas | null>(null);
  const needsPlane = run.clipped.some(({ element }) => studioElementComposite(element) !== "source-over");
  const member = ({ element, index }: StudioClipRun["base"], override?: string) => (
    <StudioClipRunMember key={element.id} element={element} {...(pointsDraft?.elId === element.id ? { draftPoints: pointsDraft.points } : {})}>
      {renderElement(element, index, override)}
    </StudioClipRunMember>
  );
  return (
    <Group isolated globalCompositeOperation={composite as GlobalCompositeOperation}>
      {member(run.base, "source-over")}
      <Shape listening={false} sceneFunc={(context) => { baseCanvas.current = context.canvas; }} />
      <Group isolated globalCompositeOperation="source-atop">
        {needsPlane ? <Shape listening={false} sceneFunc={(context) => paintStudioClipPlane(context, baseCanvas.current)} /> : null}
        {run.clipped.map((node) => member(node))}
      </Group>
    </Group>
  );
}
