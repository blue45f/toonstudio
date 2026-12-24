import { Circle, Group, Line } from "react-konva/lib/ReactKonvaCore";

import {
  concentricAngleHandle,
  concentricRatioHandle,
  pressConcentricEllipse,
  releasedConcentricEllipse,
  turnConcentricEllipse,
} from "./studio-concentric-ellipse-handles";

import type { StudioConcentricEllipse, StudioGuidePoint } from "../workspace/advanced-ruler-guide-snap";
import type Konva from "konva";
import type { ReactElement } from "react";

export interface StudioConcentricEllipseHandlesProps {
  readonly center: StudioGuidePoint;
  readonly ellipse: StudioConcentricEllipse;
  readonly scale: number;
  readonly stroke: string;
  readonly disabled: boolean;
  readonly onPreview: (ellipse: StudioConcentricEllipse) => void;
  /** 끝까지 끌어 원이 되었으면 undefined를 넘긴다. */
  readonly onCommit: (ellipse: StudioConcentricEllipse | undefined) => void;
  readonly onCancel: () => void;
}

interface EllipseHandle {
  readonly name: string;
  readonly place: (ellipse: StudioConcentricEllipse, scale: number) => StudioGuidePoint;
  readonly reshape: (ellipse: StudioConcentricEllipse, at: StudioGuidePoint, scale: number) => StudioConcentricEllipse;
  readonly release: (ellipse: StudioConcentricEllipse) => StudioConcentricEllipse | undefined;
}

const HANDLES: readonly EllipseHandle[] = [
  { name: "advanced-ruler-angle-handle", place: concentricAngleHandle, reshape: turnConcentricEllipse, release: (ellipse) => ellipse },
  { name: "advanced-ruler-ratio-handle", place: concentricRatioHandle, reshape: pressConcentricEllipse, release: releasedConcentricEllipse },
];

/** 타원인 동심원자의 긴 축과 짧은 축에 두는 손잡이. */
export function StudioConcentricEllipseHandles({
  center,
  ellipse,
  scale,
  stroke,
  disabled,
  onPreview,
  onCommit,
  onCancel,
}: StudioConcentricEllipseHandlesProps): ReactElement {
  return (
    <>
      {HANDLES.map(({ name, place, reshape, release }) => {
        const at = place(ellipse, scale);
        /** 끌린 자리에서 모양을 읽고, 손잡이는 축 위로 되돌린다. */
        const readShape = (handle: Konva.Node): StudioConcentricEllipse => {
          const next = reshape(ellipse, { x: handle.x() - center.x, y: handle.y() - center.y }, scale);
          const settled = place(next, scale);
          handle.position({ x: center.x + settled.x, y: center.y + settled.y });
          return next;
        };
        return (
          <Group key={name}>
            <Line
              points={[center.x, center.y, center.x + at.x, center.y + at.y]}
              stroke="#64748b"
              strokeWidth={1 / scale}
              dash={[4 / scale, 4 / scale]}
              listening={false}
            />
            <Circle
              x={center.x + at.x}
              y={center.y + at.y}
              radius={6 / scale}
              fill="#ffffff"
              stroke={stroke}
              strokeWidth={2 / scale}
              draggable={!disabled}
              name={name}
              onDragMove={(event: Konva.KonvaEventObject<DragEvent>) => onPreview(readShape(event.target))}
              onDragEnd={(event: Konva.KonvaEventObject<DragEvent>) => onCommit(release(readShape(event.target)))}
              onPointerCancel={onCancel}
            />
          </Group>
        );
      })}
    </>
  );
}
