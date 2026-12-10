import { isStudioFramePolygonPoints, parseStudioEditableFrameSource, STUDIO_FRAME_MAX_POLYGON_VERTICES,
  type StudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";
import { buildFrameElFromPolygonStroke, hasPolygonSelfIntersection } from "../comic/studio-frame-polygon-author";
import type { FrameEl } from "../studio-element-model";
import { sampleBubblePathDataToPolygon } from "./studio-bubble-custom-shape";
import { buildEdEditableCutSvgPath } from "./studio-smart-editor-magic-suite";

export interface StudioEditableFrameInput {
  readonly id: string;
  readonly source: StudioEditableFrameSource;
  readonly x?: number;
  readonly y?: number;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly bgColor?: string;
}
export type StudioEditableFrameResult = { readonly ok: true; readonly frame: FrameEl; readonly source: StudioEditableFrameSource }
  | { readonly ok: false; readonly reason: string };

export function createStudioEditableFrameSource(cornerRadius: number): StudioEditableFrameSource {
  return { version: 1, vertices: [{ x: 20, y: 15, cornerRadius }, { x: 670, y: 40, cornerRadius },
    { x: 660, y: 420, cornerRadius }, { x: 15, y: 390, cornerRadius }] };
}

/** 실제 FrameEl.points로 클립한다. 원래 정점·반경은 재편집을 위해 따로 보관한다. */
export function buildStudioEditableFrame(input: StudioEditableFrameInput): StudioEditableFrameResult {
  const source = parseStudioEditableFrameSource(input.source);
  const originX = input.x ?? 0, originY = input.y ?? 0;
  if (!source || ![originX, originY].every(Number.isFinite) || !input.id
    || hasPolygonSelfIntersection(source.vertices)) return { ok: false, reason: "컷의 꼭짓점과 모서리 값을 확인해 주세요." };
  const path = buildEdEditableCutSvgPath(source.vertices);
  if (!path) return { ok: false, reason: "서로 겹치지 않는 꼭짓점 3개 이상이 필요해요." };
  const samples = Math.max(2, Math.min(12, Math.floor(STUDIO_FRAME_MAX_POLYGON_VERTICES / source.vertices.length) - 1));
  const points = sampleBubblePathDataToPolygon(path, samples);
  if (!isStudioFramePolygonPoints(points)) return { ok: false, reason: "컷의 크기 또는 꼭짓점 수가 저장 범위를 벗어났어요." };
  const vertices = [];
  for (let index = 0; index < points.length; index += 2) {
    const x = points[index], y = points[index + 1];
    if (x === undefined || y === undefined) return { ok: false, reason: "컷 경로 좌표가 누락됐어요." };
    vertices.push({ x, y });
  }
  const built = buildFrameElFromPolygonStroke({ id: input.id, mode: "polyline", points: vertices,
    stroke: input.stroke ?? "#18181b", strokeWidth: input.strokeWidth ?? 4, bgColor: input.bgColor ?? "#ffffff" });
  if (!built.ok) return { ok: false, reason: built.message };
  // 원래 정점의 박스를 사용해 반경만 바꿔도 프레임 원점이 이동하지 않게 한다.
  const minX = Math.min(...source.vertices.map((vertex) => vertex.x));
  const minY = Math.min(...source.vertices.map((vertex) => vertex.y));
  const width = Math.max(...source.vertices.map((vertex) => vertex.x)) - minX;
  const height = Math.max(...source.vertices.map((vertex) => vertex.y)) - minY;
  const normalized = parseStudioEditableFrameSource({ version: 1,
    vertices: source.vertices.map((vertex) => ({ ...vertex, x: vertex.x - minX, y: vertex.y - minY })) });
  const localPoints = built.globalVertices.flatMap((vertex) => [Number((vertex.x - minX).toFixed(6)), Number((vertex.y - minY).toFixed(6))]);
  if (!normalized || !isStudioFramePolygonPoints(localPoints) || width <= 0 || height <= 0) {
    return { ok: false, reason: "컷의 크기가 저장 가능한 범위를 벗어났어요." };
  }
  return { ok: true, source: normalized,
    frame: { ...built.frame, x: originX + minX, y: originY + minY, width, height, points: localPoints } };
}
