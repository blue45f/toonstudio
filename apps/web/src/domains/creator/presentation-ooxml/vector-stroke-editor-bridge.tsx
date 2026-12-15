/**
 * 벡터 스트로크 편집기 지연 로드 브리지.
 * - `VectorStrokeEditor`와 벡터 레이어 도우미를 단일 지연 청크로 묶어 로드한다.
 */
import { useState, type ReactElement } from "react";

import * as modelMod from "../vector-layer/vector-layer-model";
import * as editMod from "../vector-layer/vector-stroke-edit";
import * as pathMod from "../vector-layer/vector-stroke-path";
import { VectorStrokeEditor } from "../vector-layer/VectorStrokeEditor";

export function VectorStrokeEditorBridge(): ReactElement {
  const [layer, setLayer] = useState(() => {
    const s1 = pathMod.pointsToVectorStroke(
      [
        { x: 12, y: 24, pressure: 0.5 },
        { x: 96, y: 18, pressure: 0.9 },
        { x: 180, y: 36, pressure: 0.4 },
      ],
      { baseWidth: 6, color: "currentColor", id: "vec-stroke-1" },
    );
    const s2 = pathMod.pointsToVectorStroke(
      [
        { x: 20, y: 68, pressure: 0.4 },
        { x: 120, y: 74, pressure: 0.85 },
      ],
      { baseWidth: 4, color: "currentColor", id: "vec-stroke-2" },
    );
    return modelMod.createVectorLayer({
      id: "vector-demo-layer",
      name: "벡터 잉크 레이어",
      strokes: [s1, s2].filter((item): item is NonNullable<typeof item> => item !== null),
    });
  });
  const [selectedStrokeId, setSelectedStrokeId] = useState<string | null>("vec-stroke-1");
  return (
    <VectorStrokeEditor
      layer={layer}
      selectedStrokeId={selectedStrokeId}
      onSelectStroke={setSelectedStrokeId}
      onScaleStrokeWidths={(strokeId, scale) => {
        setLayer((prev) => ({
          ...prev,
          strokes: editMod.scaleVectorStrokeWidths(prev.strokes, scale, { strokeIds: [strokeId] }),
        }));
      }}
      onReplaceBrushShape={(strokeId, shapeId) => {
        setLayer((prev) => ({
          ...prev,
          strokes: prev.strokes.map((stroke) =>
            stroke.id === strokeId ? editMod.replaceVectorBrushShape(stroke, shapeId) : stroke,
          ),
        }));
      }}
    />
  );
}
