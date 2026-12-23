import { Suspense, useRef, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import {
  Circle as KCircle,
  Ellipse,
  Group,
  Layer,
  Line,
  Rect,
  Shape,
  Text as KText,
} from "react-konva/lib/ReactKonvaCore";

import { mirrorAxisAngle, wedgeBoundaryAngle } from "../workspace/kaleidoscope";
import {
  StudioAdvancedRulerOverlay,
  StudioIsometricGridOverlay,
  StudioPerspectiveOverlay,
} from "../studio-page-lazy-ui";
import { readStudioGuideColor, studioGuideColorStroke, subscribeStudioGuideColor } from "./studio-guide-color";
import { drawStudioRectGridCadence, readStudioRectGridAxis, subscribeStudioRectGridAxis } from "./studio-rect-grid-axis";
import { StudioWebtoonMobileSliceGuideUnderlay } from "./StudioWebtoonMobileSliceGuideUnderlay";
import type { WebtoonGuideObstacleBox } from "../workspace/webtoon-guides";

import type { StudioBrushSymmetrySpec } from "../brush/studio-brush-symmetry";
import type { StudioAdvancedRuler, StudioAdvancedRulerDocument } from "../workspace/advanced-ruler-document";
import type { SharedGutterSegment } from "../studio-frame-folder";
import type { IsometricGridConfig } from "../studio-isometric-grid";
import type { VanishingPoint } from "../studio-perspective-guide";
import type { GuideLine, GuidePoint } from "../drawing/studio-perspective-guide";
import type { SmartGuideOverlay } from "../workspace/smart-guides";

const EMPTY_ADVANCED_RULERS: StudioAdvancedRulerDocument = {
  version: 1,
  rulers: [],
  activeSnapRulerId: null,
  selectedRulerId: null,
};
const NOOP_ADVANCED_RULER_CHANGE = (): void => undefined;
const EMPTY_PERSPECTIVE_GUIDE_SEGMENTS: readonly GuideLine[] = [];
const EMPTY_PERSPECTIVE_GUIDE_POINTS: readonly GuidePoint[] = [];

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

export interface StudioUserGuide {
  id: string;
  type: "v" | "h";
  pos: number;
}

export type StudioCanvasSymmetryType = StudioBrushSymmetrySpec["type"];

export interface StudioCanvasGuideOverlayLayersProps {
  isExporting: boolean;
  drawingMode: boolean;
  canvasWidth: number;
  canvasHeight: number;
  effScale: number;
  guides: { x: number[]; y: number[] };
  smartGuides: SmartGuideOverlay;
  userGuides: StudioUserGuide[];
  setUserGuides: Dispatch<SetStateAction<StudioUserGuide[]>>;
  symmetryType: StudioCanvasSymmetryType;
  symmetryCenterX: number;
  symmetryCenterY: number;
  symmetryRadialCount: number;
  setSymmetryCenterX: Dispatch<SetStateAction<number>>;
  setSymmetryCenterY: Dispatch<SetStateAction<number>>;
  perspectiveRulerActive: boolean;
  vanishingPoints: VanishingPoint[];
  perspectiveEyeLevelY?: number | null;
  perspectiveLockHorizon?: boolean;
  /**
   * drawing 레인 원근 가이드(StudioRulersPanel 1/2/3점 투시 토글)의 격자.
   * 선택 props — 전달되지 않거나 빈 배열이면 레이어 자체가 렌더되지 않아
   * 기존 오버레이 스택과 완전히 동일하다. 세그먼트는 실제 캔버스 크기로
   * 잘린 값(buildPerspectiveGridSegments 결과)을 받는다.
   */
  drawingPerspectiveGuideSegments?: readonly GuideLine[];
  drawingPerspectiveGuideVanishingPoints?: readonly GuidePoint[];
  onPreviewVanishingPoint: (id: string, x: number, y: number) => void;
  onCommitVanishingPoint: (id: string, x: number, y: number) => void;
  onPreviewPerspectiveEyeLevelY?: (y: number) => void;
  onCommitPerspectiveEyeLevelY?: (y: number) => void;
  isometricGridActive: boolean;
  isometricConfig: IsometricGridConfig;
  onPreviewIsometricOrigin: (x: number, y: number) => void;
  onCommitIsometricOrigin: (x: number, y: number) => void;
  advancedRulers?: StudioAdvancedRulerDocument;
  onPreviewAdvancedRuler?: (id: string, patch: Partial<StudioAdvancedRuler>) => void;
  onCommitAdvancedRuler?: (id: string, patch: Partial<StudioAdvancedRuler>) => void;
  drawingAssistDisabled: boolean;
  onCancelDrawingAssistPreview: () => void;
  /**
   * CSP-class shared gutters between abutting frames. When handlers are provided, midlines are
   * draggable (co-edit both frames + child reflow lives in the pure planner / page owner).
   */
  sharedGutters?: readonly SharedGutterSegment[];
  /** Capture document snapshot before a gutter drag (required for correct cumulative deltas). */
  onBeginSharedGutterDrag?: (segment: SharedGutterSegment) => void;
  onPreviewSharedGutterDrag?: (segment: SharedGutterSegment, delta: number) => void;
  onCommitSharedGutterDrag?: (segment: SharedGutterSegment, delta: number) => void;
  /**
   * CSP-style vertical paneling: dragging the pill in a horizontal gap changes the gap size
   * itself (frames below translate). Only rendered for axis "h" segments when provided.
   */
  onBeginVerticalGapDrag?: (segment: SharedGutterSegment) => void;
  onPreviewVerticalGapDrag?: (segment: SharedGutterSegment, delta: number) => void;
  onCommitVerticalGapDrag?: (segment: SharedGutterSegment, delta: number) => void;
}

/** Interactive and transient guides that must remain above every authored and tool overlay. */
export function StudioCanvasGuideOverlayLayers({
  isExporting,
  drawingMode,
  canvasWidth,
  canvasHeight,
  effScale,
  guides,
  smartGuides,
  userGuides,
  setUserGuides,
  symmetryType,
  symmetryCenterX,
  symmetryCenterY,
  symmetryRadialCount,
  setSymmetryCenterX,
  setSymmetryCenterY,
  perspectiveRulerActive,
  vanishingPoints,
  perspectiveEyeLevelY = null,
  perspectiveLockHorizon = false,
  drawingPerspectiveGuideSegments = EMPTY_PERSPECTIVE_GUIDE_SEGMENTS,
  drawingPerspectiveGuideVanishingPoints = EMPTY_PERSPECTIVE_GUIDE_POINTS,
  onPreviewVanishingPoint,
  onCommitVanishingPoint,
  onPreviewPerspectiveEyeLevelY,
  onCommitPerspectiveEyeLevelY,
  isometricGridActive,
  isometricConfig,
  onPreviewIsometricOrigin,
  onCommitIsometricOrigin,
  advancedRulers = EMPTY_ADVANCED_RULERS,
  onPreviewAdvancedRuler = NOOP_ADVANCED_RULER_CHANGE,
  onCommitAdvancedRuler = NOOP_ADVANCED_RULER_CHANGE,
  drawingAssistDisabled,
  onCancelDrawingAssistPreview,
  sharedGutters = [],
  onBeginSharedGutterDrag,
  onPreviewSharedGutterDrag,
  onCommitSharedGutterDrag,
  onBeginVerticalGapDrag,
  onPreviewVerticalGapDrag,
  onCommitVerticalGapDrag,
}: StudioCanvasGuideOverlayLayersProps) {
  const guideColor = useSyncExternalStore(subscribeStudioGuideColor, readStudioGuideColor, readStudioGuideColor);
  // Cumulative document deltas per gutter handle (node offsets are zeroed after each move).
  const sharedGutterDragTotalsRef = useRef(new Map<string, number>());
  const verticalGapDragTotalsRef = useRef(new Map<string, number>());
  if (isExporting) return null;

  const sharedGutterInteractive =
    !drawingAssistDisabled
    && typeof onBeginSharedGutterDrag === "function"
    && typeof onPreviewSharedGutterDrag === "function"
    && typeof onCommitSharedGutterDrag === "function"
    && sharedGutters.length > 0;

  const verticalGapInteractive =
    sharedGutterInteractive
    && typeof onBeginVerticalGapDrag === "function"
    && typeof onPreviewVerticalGapDrag === "function"
    && typeof onCommitVerticalGapDrag === "function";

  return (
    <>
      {sharedGutters.length > 0 && (
        <Layer listening={sharedGutterInteractive}>
          {sharedGutters.map((segment) => {
            const key = `${segment.axis}:${segment.frameAId}:${segment.frameBId}`;
            const points = [segment.x1, segment.y1, segment.x2, segment.y2];
            const visual = (
              <Line
                key={`${key}-visual`}
                points={points}
                stroke="rgba(14, 165, 233, 0.75)"
                strokeWidth={1.5 / effScale}
                dash={[6 / effScale, 4 / effScale]}
                listening={false}
              />
            );
            if (!sharedGutterInteractive) {
              return <Group key={key} listening={false}>{visual}</Group>;
            }
            const getStep = (node: { x: () => number; y: () => number }) => {
              if (segment.axis === "v") return node.x();
              if (segment.axis === "h") return node.y();
              return node.x() * segment.nx + node.y() * segment.ny;
            };
            const cursor =
              segment.axis === "v"
                ? "ew-resize"
                : segment.axis === "h"
                  ? "ns-resize"
                  : segment.nx * segment.ny > 0
                    ? "nwse-resize"
                    : "nesw-resize";

            return (
              <Group key={key}>
                {visual}
                <Line
                  points={points}
                  stroke="transparent"
                  strokeWidth={14 / effScale}
                  hitStrokeWidth={14 / effScale}
                  draggable
                  name="shared-gutter-handle"
                  dragBoundFunc={(pos) => {
                    if (segment.axis === "v") return { x: pos.x, y: 0 };
                    if (segment.axis === "h") return { x: 0, y: pos.y };
                    return pos;
                  }}
                  onMouseEnter={(event) => {
                    const stage = event.target.getStage();
                    if (stage) {
                      stage.container().style.cursor = cursor;
                    }
                  }}
                  onMouseLeave={(event) => {
                    const stage = event.target.getStage();
                    if (stage) stage.container().style.cursor = "";
                  }}
                  onDragStart={() => {
                    sharedGutterDragTotalsRef.current.set(key, 0);
                    onBeginSharedGutterDrag!(segment);
                  }}
                  onDragMove={(event) => {
                    const node = event.target;
                    const step = getStep(node);
                    const total = (sharedGutterDragTotalsRef.current.get(key) ?? 0) + step;
                    sharedGutterDragTotalsRef.current.set(key, total);
                    node.position({ x: 0, y: 0 });
                    onPreviewSharedGutterDrag!(segment, total);
                  }}
                  onDragEnd={(event) => {
                    const node = event.target;
                    const step = getStep(node);
                    const total = (sharedGutterDragTotalsRef.current.get(key) ?? 0) + step;
                    sharedGutterDragTotalsRef.current.set(key, 0);
                    node.position({ x: 0, y: 0 });
                    onCommitSharedGutterDrag!(segment, total);
                    const stage = event.target.getStage();
                    if (stage) stage.container().style.cursor = "";
                  }}
                />
                {verticalGapInteractive && segment.axis === "h" ? (
                  <Group
                    x={(segment.from + segment.to) / 2}
                    y={segment.pos}
                    draggable
                    name="vertical-gap-handle"
                    dragBoundFunc={(pos) => ({ x: (segment.from + segment.to) / 2, y: pos.y })}
                    onMouseEnter={(event) => {
                      const stage = event.target.getStage();
                      if (stage) stage.container().style.cursor = "ns-resize";
                    }}
                    onMouseLeave={(event) => {
                      const stage = event.target.getStage();
                      if (stage) stage.container().style.cursor = "";
                    }}
                    onDragStart={() => {
                      verticalGapDragTotalsRef.current.set(key, 0);
                      onBeginVerticalGapDrag!(segment);
                    }}
                    onDragMove={(event) => {
                      const node = event.target;
                      const step = node.y() - segment.pos;
                      const total = (verticalGapDragTotalsRef.current.get(key) ?? 0) + step;
                      verticalGapDragTotalsRef.current.set(key, total);
                      node.position({ x: (segment.from + segment.to) / 2, y: segment.pos });
                      onPreviewVerticalGapDrag!(segment, total);
                    }}
                    onDragEnd={(event) => {
                      const node = event.target;
                      const step = node.y() - segment.pos;
                      const total = (verticalGapDragTotalsRef.current.get(key) ?? 0) + step;
                      verticalGapDragTotalsRef.current.set(key, 0);
                      node.position({ x: (segment.from + segment.to) / 2, y: segment.pos });
                      onCommitVerticalGapDrag!(segment, total);
                      const stage = event.target.getStage();
                      if (stage) stage.container().style.cursor = "";
                    }}
                  >
                    <Rect
                      x={-23 / effScale}
                      y={-6 / effScale}
                      width={46 / effScale}
                      height={12 / effScale}
                      cornerRadius={6 / effScale}
                      fill="rgba(14, 165, 233, 0.92)"
                      stroke="rgba(255, 255, 255, 0.85)"
                      strokeWidth={1 / effScale}
                      hitStrokeWidth={14 / effScale}
                    />
                    <Line
                      points={[-12 / effScale, 0, 12 / effScale, 0]}
                      stroke="rgba(255, 255, 255, 0.9)"
                      strokeWidth={1.5 / effScale}
                      listening={false}
                    />
                  </Group>
                ) : null}
              </Group>
            );
          })}
        </Layer>
      )}
      {(guides.x.length > 0 || guides.y.length > 0) && (
        <Layer listening={false}>
          {guides.x.map((guideX) => (
            <Line
              key={`gx-${guideX}`}
              points={[guideX, 0, guideX, canvasHeight]}
              stroke="#f43f5e"
              strokeWidth={1 / effScale}
              dash={[5 / effScale, 4 / effScale]}
            />
          ))}
          {guides.y.map((guideY) => (
            <Line
              key={`gy-${guideY}`}
              points={[0, guideY, canvasWidth, guideY]}
              stroke="#f43f5e"
              strokeWidth={1 / effScale}
              dash={[5 / effScale, 4 / effScale]}
            />
          ))}
        </Layer>
      )}

      {(smartGuides.segments.length > 0 || smartGuides.spacings.length > 0) && (
        <Layer listening={false}>
          {smartGuides.segments.map((segment, index) => (
            <Line
              key={`sgseg-${index}`}
              points={segment.axis === "v"
                ? [segment.pos, segment.from, segment.pos, segment.to]
                : [segment.from, segment.pos, segment.to, segment.pos]}
              stroke="#f43f5e"
              strokeWidth={1 / effScale}
              dash={segment.kind === "center" ? [7 / effScale, 3 / effScale] : undefined}
            />
          ))}
          {smartGuides.spacings.map((spacing, index) => (
            <Group key={`sgsp-${index}`}>
              {spacing.spans.map((span, spanIndex) => (
                <Group key={`sgsp-${index}-${spanIndex}`}>
                  <Line
                    points={spacing.axis === "x"
                      ? [span.from, spacing.at, span.to, spacing.at]
                      : [spacing.at, span.from, spacing.at, span.to]}
                    stroke="#2563eb"
                    strokeWidth={1.5 / effScale}
                  />
                  <Line
                    points={spacing.axis === "x"
                      ? [span.from, spacing.at - 5 / effScale, span.from, spacing.at + 5 / effScale]
                      : [spacing.at - 5 / effScale, span.from, spacing.at + 5 / effScale, span.from]}
                    stroke="#2563eb"
                    strokeWidth={1.5 / effScale}
                  />
                  <Line
                    points={spacing.axis === "x"
                      ? [span.to, spacing.at - 5 / effScale, span.to, spacing.at + 5 / effScale]
                      : [spacing.at - 5 / effScale, span.to, spacing.at + 5 / effScale, span.to]}
                    stroke="#2563eb"
                    strokeWidth={1.5 / effScale}
                  />
                  <KText
                    x={spacing.axis === "x"
                      ? (span.from + span.to) / 2 - 24 / effScale
                      : spacing.at + 6 / effScale}
                    y={spacing.axis === "x"
                      ? spacing.at + 6 / effScale
                      : (span.from + span.to) / 2 - 6 / effScale}
                    width={48 / effScale}
                    align={spacing.axis === "x" ? "center" : "left"}
                    text={`${Math.round(spacing.gap)}`}
                    fontSize={12 / effScale}
                    fontStyle="bold"
                    fill="#2563eb"
                  />
                </Group>
              ))}
            </Group>
          ))}
        </Layer>
      )}

      {userGuides.length > 0 && (
        <Layer>
          {userGuides.map((guide) => (
            <Group key={`user-guide-${guide.id}`}>
              <Line
                points={guide.type === "v"
                  ? [guide.pos, 0, guide.pos, canvasHeight]
                  : [0, guide.pos, canvasWidth, guide.pos]}
                stroke={guideColor}
                strokeWidth={1.5 / effScale}
                dash={[8 / effScale, 5 / effScale]}
                listening={false}
              />
              <Line
                points={guide.type === "v"
                  ? [guide.pos, 0, guide.pos, canvasHeight]
                  : [0, guide.pos, canvasWidth, guide.pos]}
                stroke="transparent"
                strokeWidth={12 / effScale}
                draggable
                name="guide-line-handle"
                onMouseEnter={(event) => {
                  const stage = event.target.getStage();
                  if (stage) {
                    stage.container().style.cursor = guide.type === "v" ? "ew-resize" : "ns-resize";
                  }
                }}
                onMouseLeave={(event) => {
                  const stage = event.target.getStage();
                  if (stage) stage.container().style.cursor = "";
                }}
                onDragMove={(event) => {
                  const node = event.target;
                  if (guide.type === "v") {
                    node.y(0);
                    const offset = node.x();
                    const updatedPos = Math.max(0, Math.min(canvasWidth, guide.pos + offset));
                    setUserGuides((previous) => previous.map((item) => (
                      item.id === guide.id ? { ...item, pos: updatedPos } : item
                    )));
                    node.x(0);
                  } else {
                    node.x(0);
                    const offset = node.y();
                    const updatedPos = Math.max(0, Math.min(canvasHeight, guide.pos + offset));
                    setUserGuides((previous) => previous.map((item) => (
                      item.id === guide.id ? { ...item, pos: updatedPos } : item
                    )));
                    node.y(0);
                  }
                }}
              />
            </Group>
          ))}
        </Layer>
      )}

      {/* Interval repeats by a fixed horizontal offset; it has no draggable symmetry axis. */}
      {drawingMode && symmetryType !== "none" && symmetryType !== "interval" && (
        <Layer>
          {symmetryType === "vertical" && (
            <>
              <Line
                points={[symmetryCenterX, 0, symmetryCenterX, canvasHeight]}
                stroke="#0ea5e9"
                strokeWidth={1.5 / effScale}
                dash={[6 / effScale, 4 / effScale]}
                listening={false}
              />
              <KCircle
                x={symmetryCenterX}
                y={symmetryCenterY}
                radius={7 / effScale}
                fill="#0ea5e9"
                stroke="#ffffff"
                strokeWidth={2 / effScale}
                draggable
                name="symmetry-handle"
                onMouseEnter={(event) => {
                  const stage = event.target.getStage();
                  if (stage) stage.container().style.cursor = "ew-resize";
                }}
                onMouseLeave={(event) => {
                  const stage = event.target.getStage();
                  if (stage) stage.container().style.cursor = "";
                }}
                onDragMove={(event) => {
                  const node = event.target;
                  node.y(symmetryCenterY);
                  setSymmetryCenterX(Math.max(0, Math.min(canvasWidth, node.x())));
                }}
              />
            </>
          )}
          {symmetryType === "horizontal" && (
            <>
              <Line
                points={[0, symmetryCenterY, canvasWidth, symmetryCenterY]}
                stroke="#0ea5e9"
                strokeWidth={1.5 / effScale}
                dash={[6 / effScale, 4 / effScale]}
                listening={false}
              />
              <KCircle
                x={symmetryCenterX}
                y={symmetryCenterY}
                radius={7 / effScale}
                fill="#0ea5e9"
                stroke="#ffffff"
                strokeWidth={2 / effScale}
                draggable
                name="symmetry-handle"
                onMouseEnter={(event) => {
                  const stage = event.target.getStage();
                  if (stage) stage.container().style.cursor = "ns-resize";
                }}
                onMouseLeave={(event) => {
                  const stage = event.target.getStage();
                  if (stage) stage.container().style.cursor = "";
                }}
                onDragMove={(event) => {
                  const node = event.target;
                  node.x(symmetryCenterX);
                  setSymmetryCenterY(Math.max(0, Math.min(canvasHeight, node.y())));
                }}
              />
            </>
          )}
          {symmetryType === "radial" && (
            <>
              <Ellipse
                x={symmetryCenterX}
                y={symmetryCenterY}
                radiusX={6 / effScale}
                radiusY={6 / effScale}
                stroke="#0ea5e9"
                strokeWidth={1.5 / effScale}
                listening={false}
              />
              {Array.from({ length: symmetryRadialCount }).map((_, index) => {
                const angle = (index * 2 * Math.PI) / symmetryRadialCount;
                const length = Math.max(canvasWidth, canvasHeight) * 1.5;
                return (
                  <Line
                    key={`radial-${index}`}
                    points={[
                      symmetryCenterX,
                      symmetryCenterY,
                      symmetryCenterX + length * Math.cos(angle),
                      symmetryCenterY + length * Math.sin(angle),
                    ]}
                    stroke="#0ea5e9"
                    strokeWidth={1 / effScale}
                    dash={[4 / effScale, 4 / effScale]}
                    opacity={0.7}
                    listening={false}
                  />
                );
              })}
              <KCircle
                x={symmetryCenterX}
                y={symmetryCenterY}
                radius={8 / effScale}
                fill="#0ea5e9"
                stroke="#ffffff"
                strokeWidth={2 / effScale}
                draggable
                name="symmetry-handle"
                onMouseEnter={(event) => {
                  const stage = event.target.getStage();
                  if (stage) stage.container().style.cursor = "move";
                }}
                onMouseLeave={(event) => {
                  const stage = event.target.getStage();
                  if (stage) stage.container().style.cursor = "";
                }}
                onDragMove={(event) => {
                  const node = event.target;
                  setSymmetryCenterX(Math.max(0, Math.min(canvasWidth, node.x())));
                  setSymmetryCenterY(Math.max(0, Math.min(canvasHeight, node.y())));
                }}
              />
            </>
          )}
          {(symmetryType === "kaleidoscope" || symmetryType === "silk") && (
            <>
              {Array.from({ length: symmetryRadialCount }).map((_, index) => {
                const angle = wedgeBoundaryAngle(index, symmetryRadialCount);
                const length = Math.max(canvasWidth, canvasHeight) * 1.5;
                return (
                  <Line
                    key={`kaleido-wedge-${index}`}
                    points={[
                      symmetryCenterX,
                      symmetryCenterY,
                      symmetryCenterX + length * Math.cos(angle),
                      symmetryCenterY + length * Math.sin(angle),
                    ]}
                    stroke="#0ea5e9"
                    strokeWidth={1 / effScale}
                    dash={[4 / effScale, 4 / effScale]}
                    opacity={0.7}
                    listening={false}
                  />
                );
              })}
              {Array.from({ length: symmetryRadialCount }).map((_, index) => {
                const angle = mirrorAxisAngle(index, symmetryRadialCount);
                const length = Math.max(canvasWidth, canvasHeight) * 0.75;
                const cos = Math.cos(angle);
                const sin = Math.sin(angle);
                return (
                  <Line
                    key={`kaleido-mirror-${index}`}
                    points={[
                      symmetryCenterX - length * cos,
                      symmetryCenterY - length * sin,
                      symmetryCenterX + length * cos,
                      symmetryCenterY + length * sin,
                    ]}
                    stroke="#0d9488"
                    strokeWidth={1 / effScale}
                    opacity={0.55}
                    listening={false}
                  />
                );
              })}
              <Ellipse
                x={symmetryCenterX}
                y={symmetryCenterY}
                radiusX={6 / effScale}
                radiusY={6 / effScale}
                stroke="#0ea5e9"
                strokeWidth={1.5 / effScale}
                listening={false}
              />
              <KCircle
                x={symmetryCenterX}
                y={symmetryCenterY}
                radius={8 / effScale}
                fill="#0ea5e9"
                stroke="#ffffff"
                strokeWidth={2 / effScale}
                draggable
                name="symmetry-handle"
                onMouseEnter={(event) => {
                  const stage = event.target.getStage();
                  if (stage) stage.container().style.cursor = "move";
                }}
                onMouseLeave={(event) => {
                  const stage = event.target.getStage();
                  if (stage) stage.container().style.cursor = "";
                }}
                onDragMove={(event) => {
                  const node = event.target;
                  setSymmetryCenterX(Math.max(0, Math.min(canvasWidth, node.x())));
                  setSymmetryCenterY(Math.max(0, Math.min(canvasHeight, node.y())));
                }}
              />
            </>
          )}
        </Layer>
      )}

      {drawingMode && perspectiveRulerActive && vanishingPoints.length > 0 && (
        <Layer>
          <Suspense fallback={null}>
            <StudioPerspectiveOverlay
              points={vanishingPoints}
              canvasWidth={canvasWidth}
              canvasHeight={canvasHeight}
              effScale={effScale}
              eyeLevelY={perspectiveEyeLevelY}
              lockHorizon={perspectiveLockHorizon}
              disabled={drawingAssistDisabled}
              onPreviewPoint={onPreviewVanishingPoint}
              onCommitPoint={onCommitVanishingPoint}
              onCancelPoint={onCancelDrawingAssistPreview}
              onPreviewEyeLevelY={onPreviewPerspectiveEyeLevelY}
              onCommitEyeLevelY={onCommitPerspectiveEyeLevelY}
              onCancelEyeLevel={onCancelDrawingAssistPreview}
            />
          </Suspense>
        </Layer>
      )}
      {drawingMode && drawingPerspectiveGuideSegments.length > 0 && (
        <Layer listening={false}>
          {drawingPerspectiveGuideSegments.map((segment, index) => (
            <Line
              key={`dpg-${index}`}
              points={[segment.from.x, segment.from.y, segment.to.x, segment.to.y]}
              stroke="#f59e0b"
              strokeWidth={1 / effScale}
              opacity={segment.family === "horizon" ? 0.9 : 0.55}
              listening={false}
            />
          ))}
          {drawingPerspectiveGuideVanishingPoints.map((point, index) =>
            point.x >= 0 && point.x <= canvasWidth && point.y >= 0 && point.y <= canvasHeight ? (
              <KCircle
                key={`dpgvp-${index}`}
                x={point.x}
                y={point.y}
                radius={3.5 / effScale}
                fill="#f59e0b"
                listening={false}
              />
            ) : null,
          )}
        </Layer>
      )}
      {drawingMode && isometricGridActive && (
        <Layer>
          <Suspense fallback={null}>
            <StudioIsometricGridOverlay
              config={isometricConfig}
              canvasWidth={canvasWidth}
              canvasHeight={canvasHeight}
              effScale={effScale}
              disabled={drawingAssistDisabled}
              onPreviewOrigin={onPreviewIsometricOrigin}
              onCommitOrigin={onCommitIsometricOrigin}
              onCancelOrigin={onCancelDrawingAssistPreview}
            />
          </Suspense>
        </Layer>
      )}
      {drawingMode && advancedRulers.rulers.some((ruler) => ruler.visible) && (
        <Layer>
          <Suspense fallback={null}>
            <StudioAdvancedRulerOverlay
              document={advancedRulers} canvas={{ width: canvasWidth, height: canvasHeight }}
              effScale={effScale}
              disabled={drawingAssistDisabled}
              onPreviewRuler={onPreviewAdvancedRuler}
              onCommitRuler={onCommitAdvancedRuler}
              onCancelPreview={onCancelDrawingAssistPreview}
            />
          </Suspense>
        </Layer>
      )}
    </>
  );
}
