import type { normalizeShapeParams } from "../brush/studio-stroke-shapes";
import type Konva from "konva";

export const NOOP_KONVA_SCENE_FUNC = () => undefined;
export const NOOP_CALLBACK = () => undefined;
export const EMPTY_STUDIO_GROUPS = [] as const;

/**
 * Draw 요소의 선택 모드 전용 hit 경로를 캔버스 컨텍스트에 그린다.
 * StudioDrawNode 자체는 드로잉 핫패스를 위해 listening=false이므로 이 scene-less hit shape가
 * 실제 polyline/도형 경로를 화면 허용폭으로 포착한다.
 */
export function drawStudioElementHitShapePath(
  context: Konva.Context,
  shape: Konva.Shape,
  hitPointVariations: readonly (readonly number[])[],
  hitKind: string,
  hitShapeParams: ReturnType<typeof normalizeShapeParams>,
  hitStrokeWidth: number,
): void {
  for (const points of hitPointVariations) {
    if (points.length < 2) continue;
    if (points.length === 2) {
      // A tap is retained as a visible round/elliptic brush footprint.
      // A moveTo-only path has zero hit area, so give it a stroke-backed
      // disc whose screen tolerance matches the rest of the draw hit path.
      context.beginPath();
      context.arc(
        points[0]!,
        points[1]!,
        Math.max(0.1, hitStrokeWidth / 4),
        0,
        Math.PI * 2,
      );
      context.closePath();
      context.fillStrokeShape(shape);
      continue;
    }
    let minX = points[0]!;
    let minY = points[1]!;
    let maxX = minX;
    let maxY = minY;
    for (let pointIndex = 2; pointIndex < points.length; pointIndex += 2) {
      const x = points[pointIndex] ?? maxX;
      const y = points[pointIndex + 1] ?? maxY;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    const width = Math.max(0.1, maxX - minX);
    const height = Math.max(0.1, maxY - minY);
    context.beginPath();
    if (hitKind === "rect") {
      context.rect(minX, minY, width, height);
      context.closePath();
    } else if (hitKind === "ellipse") {
      const radiusX = Math.max(0.1, width / 2);
      const radiusY = Math.max(0.1, height / 2);
      context.save();
      context.translate(minX + width / 2, minY + height / 2);
      context.scale(1, radiusY / radiusX);
      context.arc(0, 0, radiusX, 0, Math.PI * 2);
      context.restore();
      context.closePath();
    } else if (
      hitKind === "star"
      || hitKind === "triangle"
      || hitKind === "polygon"
    ) {
      const centerX = minX + width / 2;
      const centerY = minY + height / 2;
      const radius = Math.max(0.1, Math.min(width, height) / 2);
      const vertices = hitKind === "triangle"
        ? 3
        : hitKind === "polygon"
          ? hitShapeParams.polygonSides
          : hitShapeParams.starPoints * 2;
      for (let vertex = 0; vertex < vertices; vertex += 1) {
        const angle = -Math.PI / 2 + (vertex * Math.PI * 2) / vertices;
        const vertexRadius = hitKind === "star" && vertex % 2 === 1
          ? radius * hitShapeParams.starInnerRatio
          : radius;
        const x = centerX + Math.cos(angle) * vertexRadius;
        const y = centerY + Math.sin(angle) * vertexRadius;
        if (vertex === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.closePath();
    } else {
      context.moveTo(points[0]!, points[1]!);
      for (
        let pointIndex = 2;
        pointIndex + 1 < points.length;
        pointIndex += 2
      ) {
        context.lineTo(
          points[pointIndex]!,
          points[pointIndex + 1]!,
        );
      }
    }
    context.fillStrokeShape(shape);
  }
}
