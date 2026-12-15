import { Group, Line, Rect, Text as KText } from "react-konva/lib/ReactKonvaCore";

import type {
  WebtoonGuideObstacleBox,
  WebtoonMobileViewportFrame,
  WebtoonSmartSliceGuideLine,
} from "../workspace/webtoon-guides";

type MobileSliceRuntime = {
  readonly webtoonMobileViewportFrames?: (
    canvasWidth: number,
    canvasHeight: number,
  ) => readonly WebtoonMobileViewportFrame[];
  readonly webtoonSmartSlicePreviewLines?: (
    canvasHeight: number,
    elements?: readonly WebtoonGuideObstacleBox[],
    maxSliceHeight?: number,
  ) => readonly WebtoonSmartSliceGuideLine[];
};

export interface StudioWebtoonMobileSliceGuideUnderlayProps {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly effScale: number;
  readonly webtoonGuides: MobileSliceRuntime;
  readonly elements?: readonly WebtoonGuideObstacleBox[];
  readonly maxSliceHeight?: number;
}

export function StudioWebtoonMobileSliceGuideUnderlay({
  canvasWidth,
  canvasHeight,
  effScale,
  webtoonGuides,
  elements = [],
  maxSliceHeight = 1280,
}: StudioWebtoonMobileSliceGuideUnderlayProps) {
  const safeScale = effScale > 0 ? effScale : 1;
  const frames = webtoonGuides.webtoonMobileViewportFrames?.(canvasWidth, canvasHeight) ?? [];
  const sliceLines = webtoonGuides.webtoonSmartSlicePreviewLines?.(canvasHeight, elements, maxSliceHeight) ?? [];
  if (frames.length === 0 && sliceLines.length === 0) return null;

  return (
    <Group listening={false}>
      {frames.map((frame) => (
        <Group key={`mobile-9-16-${frame.index}`}>
          <Rect
            x={frame.x}
            y={frame.y}
            width={frame.width}
            height={frame.height}
            stroke="rgba(31, 68, 53, 0.34)"
            strokeWidth={1 / safeScale}
            dash={[8 / safeScale, 6 / safeScale]}
          />
          <KText
            x={frame.x + 8 / safeScale}
            y={frame.y + 6 / safeScale}
            text={frame.label}
            fontSize={10 / safeScale}
            fill="rgba(31, 68, 53, 0.65)"
          />
        </Group>
      ))}
      {sliceLines.map((line) => {
        const stroke = line.status === "cut-warning"
          ? "rgba(217, 119, 6, 0.72)"
          : "rgba(16, 185, 129, 0.68)";
        return (
          <Group key={`smart-slice-${line.index}-${line.y}`}>
            <Line
              points={[0, line.y, canvasWidth, line.y]}
              stroke={stroke}
              strokeWidth={1.25 / safeScale}
              dash={[5 / safeScale, 4 / safeScale]}
            />
            <KText
              x={canvasWidth - 118 / safeScale}
              y={line.y - 13 / safeScale}
              width={110 / safeScale}
              align="right"
              text={line.label}
              fontSize={9.5 / safeScale}
              fill={stroke}
            />
          </Group>
        );
      })}
    </Group>
  );
}
