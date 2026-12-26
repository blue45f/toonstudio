import { useSyncExternalStore } from "react";
import { Group, Line, Rect, Shape } from "react-konva/lib/ReactKonvaCore";

import { readStudioGuideColor, studioGuideColorStroke, subscribeStudioGuideColor } from "./studio-guide-color";
import { drawStudioRectGridCadence, readStudioRectGridAxis, subscribeStudioRectGridAxis } from "./studio-rect-grid-axis";
import { StudioWebtoonMobileSliceGuideUnderlay } from "./StudioWebtoonMobileSliceGuideUnderlay";

import type { WebtoonGuideObstacleBox } from "../workspace/webtoon-guides";

type StudioWebtoonGuideRuntime = typeof import("../workspace/webtoon-guides");

export interface StudioCanvasGuideUnderlayProps {
  canvasWidth: number;
  canvasHeight: number;
  effScale: number;
  gridSize: number;
  showGrid: boolean;
  showWebtoonGuides: boolean;
  webtoonGuides: StudioWebtoonGuideRuntime | null;
  elements?: readonly WebtoonGuideObstacleBox[];
}

export function StudioCanvasGuideUnderlay({
  canvasWidth,
  canvasHeight,
  effScale,
  gridSize,
  showGrid,
  showWebtoonGuides,
  webtoonGuides,
  elements,
}: StudioCanvasGuideUnderlayProps) {
  const gridAxis = useSyncExternalStore(subscribeStudioRectGridAxis, readStudioRectGridAxis, readStudioRectGridAxis);
  const guideColor = useSyncExternalStore(subscribeStudioGuideColor, readStudioGuideColor, readStudioGuideColor);
  const safeArea = showWebtoonGuides && webtoonGuides
    ? webtoonGuides.safeAreaMargin(canvasWidth)
    : null;

  return (
    <>
      {showGrid && (
        <>
          <Shape
            listening={false}
            perfectDrawEnabled={false}
            stroke={studioGuideColorStroke(guideColor, "0.20")}
            strokeWidth={1 / effScale}
            sceneFunc={(context, shape) => {
              drawStudioRectGridCadence(context, { canvasWidth, canvasHeight, gridSize, major: false, axis: gridAxis });
              context.strokeShape(shape);
            }}
          />
          <Shape
            listening={false}
            perfectDrawEnabled={false}
            stroke={studioGuideColorStroke(guideColor, "0.42")}
            strokeWidth={1.35 / effScale}
            sceneFunc={(context, shape) => {
              drawStudioRectGridCadence(context, { canvasWidth, canvasHeight, gridSize, major: true, axis: gridAxis });
              context.strokeShape(shape);
            }}
          />
        </>
      )}
      {safeArea && webtoonGuides ? (
        <Group listening={false}>
          {/* Mobile viewers can crop or cover these outside margins. */}
          <Rect
            x={0}
            y={0}
            width={safeArea.left}
            height={canvasHeight}
            fill="rgba(255, 90, 90, 0.06)"
          />
          <Rect
            x={canvasWidth - safeArea.right}
            y={0}
            width={safeArea.right}
            height={canvasHeight}
            fill="rgba(255, 90, 90, 0.06)"
          />
          {webtoonGuides.webtoonWidthGuides(canvasWidth).map((guide) => (
            <Line
              key={`wg-${guide.pos}-${guide.label}`}
              points={[guide.pos, 0, guide.pos, canvasHeight]}
              stroke="rgba(70, 150, 255, 0.55)"
              strokeWidth={1 / effScale}
              dash={[6 / effScale, 6 / effScale]}
            />
          ))}
          <StudioWebtoonMobileSliceGuideUnderlay canvasWidth={canvasWidth} canvasHeight={canvasHeight} effScale={effScale} webtoonGuides={webtoonGuides} elements={elements} />
        </Group>
      ) : null}
    </>
  );
}
