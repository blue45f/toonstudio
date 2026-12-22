import { Fragment, type ReactElement } from "react";
import { Line, Rect } from "react-konva/lib/ReactKonvaCore";

import { useStudioTransparentColorActive } from "../brush/studio-transparent-color-store";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";

import {
  collectStudioPanelPaperBackdrops,
  shouldPreserveStudioPanelPaperUnderEraser,
} from "./studio-panel-paper-backdrops";

export interface StudioPanelPaperBackdropsProps {
  readonly elements: readonly El[];
  readonly masterElements?: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly localHiddenElementIds?: ReadonlySet<string>;
  readonly activeEraserTool: boolean;
}

/** Konva 배경 전용 Layer 안에서 패널 바탕 색지를 보존하는 비상호작용 밑바탕 노드. */
export function StudioPanelPaperBackdrops({
  elements,
  masterElements,
  groups,
  localHiddenElementIds,
  activeEraserTool,
}: StudioPanelPaperBackdropsProps): ReactElement | null {
  const erasesWithBrush = useStudioTransparentColorActive();
  const allElements =
    masterElements && masterElements.length > 0
      ? [...masterElements, ...elements]
      : elements;
  if (
    !shouldPreserveStudioPanelPaperUnderEraser(
      allElements,
      groups,
      activeEraserTool || erasesWithBrush,
      localHiddenElementIds,
    )
  ) {
    return null;
  }
  const frames = collectStudioPanelPaperBackdrops(
    allElements,
    groups,
    localHiddenElementIds,
  );
  if (frames.length === 0) return null;

  return (
    <Fragment>
      {frames.map((frame) => {
        const poly = frame.points && frame.points.length >= 6 ? frame.points : null;
        const fill = frame.bgColor ?? "#ffffff";
        return poly ? (
          <Line
            key={`panel-paper-${frame.id}`}
            name="panel-paper-backdrop"
            x={frame.x}
            y={frame.y}
            points={poly}
            closed
            fill={fill}
            listening={false}
            perfectDrawEnabled={false}
          />
        ) : (
          <Rect
            key={`panel-paper-${frame.id}`}
            name="panel-paper-backdrop"
            x={frame.x}
            y={frame.y}
            width={frame.width}
            height={frame.height}
            fill={fill}
            listening={false}
            perfectDrawEnabled={false}
          />
        );
      })}
    </Fragment>
  );
}
