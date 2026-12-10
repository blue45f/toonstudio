/** 페이지·프레임의 저장 및 실시간 admission에서 공유하는 유한한 기하 경계. */
export const STUDIO_AUTHORING_GEOMETRY_CAPABILITY = "authoring-geometry.v1" as const;
export const STUDIO_DEFAULT_CANVAS_WIDTH = 720;
export const STUDIO_CANVAS_MIN_WIDTH = 100;
export const STUDIO_CANVAS_MAX_WIDTH = 4_000;
export const STUDIO_CANVAS_MIN_HEIGHT = 100;
export const STUDIO_CANVAS_MAX_HEIGHT = 30_000;
export const STUDIO_FRAME_MAX_POLYGON_VERTICES = 256;
export interface StudioEditableFrameSource {
  readonly version: 1;
  readonly vertices: readonly { readonly x: number; readonly y: number; readonly cornerRadius: number }[];
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function isStudioCanvasWidth(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= STUDIO_CANVAS_MIN_WIDTH && value <= STUDIO_CANVAS_MAX_WIDTH;
}
export function isStudioCanvasHeight(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= STUDIO_CANVAS_MIN_HEIGHT && value <= STUDIO_CANVAS_MAX_HEIGHT;
}
export function parseStudioEditableFrameSource(value: unknown): StudioEditableFrameSource | null {
  if (!record(value) || value.version !== 1 || Object.keys(value).length !== 2
    || !Array.isArray(value.vertices) || value.vertices.length < 3 || value.vertices.length > 64) return null;
  const vertices: { x: number; y: number; cornerRadius: number }[] = [];
  for (const vertex of value.vertices) {
    if (!record(vertex) || Object.keys(vertex).length !== 3
      || typeof vertex.x !== "number" || !Number.isFinite(vertex.x) || Math.abs(vertex.x) > 30_000
      || typeof vertex.y !== "number" || !Number.isFinite(vertex.y) || Math.abs(vertex.y) > 30_000
      || typeof vertex.cornerRadius !== "number" || !Number.isFinite(vertex.cornerRadius)
      || vertex.cornerRadius < 0 || vertex.cornerRadius > 8_192) return null;
    vertices.push({ x: vertex.x, y: vertex.y, cornerRadius: vertex.cornerRadius });
  }
  return { version: 1, vertices };
}
export function isStudioFramePolygonPoints(value: unknown): value is number[] {
  return Array.isArray(value) && value.length >= 6 && value.length % 2 === 0
    && value.length <= STUDIO_FRAME_MAX_POLYGON_VERTICES * 2
    && value.every((coordinate: unknown) => typeof coordinate === "number" && Number.isFinite(coordinate) && Math.abs(coordinate) <= (value.length === 8 ? 10_000_000 : 30_000));
}
