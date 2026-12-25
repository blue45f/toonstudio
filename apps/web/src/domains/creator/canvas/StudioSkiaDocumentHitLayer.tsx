import { useLayoutEffect, useRef } from "react";
import { Shape } from "react-konva/lib/ReactKonvaCore";

import { canSelectStudioCanvasElement } from "./studio-canvas-element-selection";
import { noteStudioPress } from "./studio-double-press";
import { createStudioSkiaDocumentHitIndex } from "./studio-skia-document-hit-index";
import { getStudioObjectSelectShape } from "../selection/studio-object-select-shape";

import type { StudioCanvasElementSelectionState } from "./studio-canvas-element-selection";
import type { El } from "../studio-element-model";
import type Konva from "konva";

export interface StudioSkiaDocumentHitLayerProps {
  readonly elements: readonly El[];
  readonly effectiveScale: number;
  readonly selectionState: StudioCanvasElementSelectionState;
  readonly onSelect: (
    id: string,
    event?: Konva.KonvaEventObject<MouseEvent | TouchEvent>,
  ) => void;
}

function localPointer(
  event: Konva.KonvaEventObject<Event>,
): { x: number; y: number } | null {
  const stage = event.target.getStage();
  const pointer = stage?.getPointerPosition();
  if (!stage || !pointer) return null;
  return event.target.getAbsoluteTransform().copy().invert().point(pointer);
}

/** One Konva hit node regardless of document size; Skia remains the only paint owner. */
export function StudioSkiaDocumentHitLayer({
  elements,
  effectiveScale,
  selectionState,
  onSelect,
}: StudioSkiaDocumentHitLayerProps) {
  const runtimeRef = useRef<
    ReturnType<typeof createStudioSkiaDocumentHitIndex> | null
  >(null);
  const shapeRef = useRef<Konva.Shape | null>(null);
  useLayoutEffect(() => {
    const runtime = createStudioSkiaDocumentHitIndex();
    runtimeRef.current = runtime;
    return () => {
      runtimeRef.current = null;
      runtime.dispose();
    };
  }, []);
  useLayoutEffect(() => {
    runtimeRef.current?.sync(elements);
    shapeRef.current?.getLayer()?.batchDraw();
  }, [elements]);

  const resolveEvent = (
    event: Konva.KonvaEventObject<MouseEvent | TouchEvent | PointerEvent>,
    select: boolean,
  ) => {
    const point = localPointer(event as Konva.KonvaEventObject<Event>);
    const element = point ? runtimeRef.current?.resolve(point, effectiveScale) : null;
    event.target.setAttrs({
      studioElementId: element?.id,
      // The existing Stage background path owns empty-click deselection and marquee start.
      name: element ? "skia-document-hit-proxy" : "bg",
    });
    if (!element || !select || !canSelectStudioCanvasElement(selectionState)) return;
    noteStudioPress(element.id, event.evt.timeStamp);
    onSelect(element.id, event);
  };

  return (
    <Shape
      ref={shapeRef}
      name="skia-document-hit-proxy"
      sceneFunc={() => undefined}
      hitFunc={(context, shape) => {
        context.beginPath();
        for (const region of runtimeRef.current?.regions() ?? []) {
          context.rect(region.x, region.y, region.w, region.h);
        }
        context.fillStrokeShape(shape);
      }}
      fill="#000"
      strokeEnabled={false}
      perfectDrawEnabled={false}
      shadowForStrokeEnabled={false}
      onPointerDown={(event) => resolveEvent(event, true)}
      onPointerUp={(event) => resolveEvent(event, false)}
      // 올가미로 고를 때는 눌렀다고 고르지 않는다. 손가락을 끌지 않고 뗐을 때 고른다. 마우스는 무대의 click이 맡는다.
      onTap={(event) => { if (getStudioObjectSelectShape() === "lasso") resolveEvent(event, true); }}
      onContextMenu={(event) => resolveEvent(event, false)}
    />
  );
}
