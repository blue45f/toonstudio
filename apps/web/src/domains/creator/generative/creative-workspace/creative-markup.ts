import {
  applyCreativeRasterOperation, assertCreativeRaster, CREATIVE_RASTER_HISTORY_LIMIT, CreativeRasterError,
  type CreativeRaster, type CreativeRasterOperation,
} from "./creative-raster";

export interface CreativeMarkup {
  readonly type: "markup";
  readonly shape: "line" | "arrow" | "box";
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly color: string;
  readonly thickness: number;
}
export type CreativeEdit = CreativeRasterOperation | CreativeMarkup;
type Size = Pick<CreativeRaster, "width" | "height">;
type Segment = readonly [number, number, number, number];

export const MARKUP_MAX_THICKNESS = 64;

export function isValidMarkup(size: Size, mark: CreativeMarkup): boolean {
  const { x1, y1, x2, y2, thickness } = mark;
  const inside = (v: number, limit: number) => Number.isSafeInteger(v) && v >= 0 && v < limit;
  return ["arrow", "box", "line"].includes(mark.shape)
    && inside(x1, size.width) && inside(x2, size.width) && inside(y1, size.height) && inside(y2, size.height)
    && (mark.shape === "box" ? x1 !== x2 && y1 !== y2 : x1 !== x2 || y1 !== y2)
    && Number.isInteger(thickness) && thickness >= 1 && thickness <= MARKUP_MAX_THICKNESS
    && /^#[0-9a-f]{6}$/iu.test(mark.color);
}

/** 미리보기와 출력 모두 픽셀 중심을 연결하고 끝을 둥글게 그린다. */
export function markupSegments({ shape, x1, y1, x2, y2, thickness }: CreativeMarkup): readonly Segment[] {
  if (shape === "box") return [[x1, y1, x2, y1], [x2, y1, x2, y2], [x2, y2, x1, y2], [x1, y2, x1, y1]];
  const line: Segment = [x1, y1, x2, y2];
  if (shape === "line") return [line];
  const dx = x2 - x1, dy = y2 - y1;
  const scale = Math.min(0.45, Math.max(6, thickness * 4) / Math.hypot(dx, dy));
  const wing = (side: number): Segment => [x2, y2, x2 - scale * (dx + side * dy / 2), y2 - scale * (dy - side * dx / 2)];
  return [line, wing(-1), wing(1)];
}

/** 굵은 선끼리 겹치는 꼭짓점도 한 번만 합성한다. 화면 밖 화살촉은 이미지 경계에서 자른다. */
function drawMarkup(source: CreativeRaster, mark: CreativeMarkup): CreativeRaster {
  assertCreativeRaster(source);
  if (!isValidMarkup(source, mark)) throw new CreativeRasterError("operation");
  const { width, height } = source;
  const coverage = new Uint8ClampedArray(width * height);
  const radius = (mark.thickness + 1) / 2;
  for (const [x1, y1, x2, y2] of markupSegments(mark)) {
    const dx = x2 - x1, dy = y2 - y1;
    const lengthSquared = dx * dx + dy * dy;
    const top = Math.max(0, Math.ceil(Math.min(y1, y2) - radius));
    const bottom = Math.min(height - 1, Math.max(y1, y2) + radius);
    for (let y = top; y <= bottom; y += 1) {
      // 대각선도 해당 행에서 선과 닿을 수 있는 열만 검사한다.
      const atY = (row: number) => x1 + dx * Math.max(0, Math.min(1, (row - y1) / dy));
      const a = dy === 0 ? x1 : atY(y - radius);
      const b = dy === 0 ? x2 : atY(y + radius);
      const left = Math.max(0, Math.ceil(Math.min(a, b) - radius));
      const right = Math.min(width - 1, Math.max(a, b) + radius);
      for (let x = left; x <= right; x += 1) {
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / lengthSquared));
        const distance = Math.sqrt((x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2);
        const i = y * width + x;
        coverage[i] = Math.max(coverage[i], (radius - distance) * 255);
      }
    }
  }
  const data = new Uint8ClampedArray(source.data);
  const rgb = [1, 3, 5].map((i) => Number.parseInt(mark.color.slice(i, i + 2), 16));
  for (let index = 0; index < coverage.length; index += 1) {
    const ink = coverage[index];
    if (!ink) continue;
    const i = index * 4;
    const original = data[i + 3] * (1 - ink / 255);
    const alpha = ink + original;
    for (let c = 0; c < 3; c += 1) data[i + c] = (rgb[c] * ink + data[i + c] * original) / alpha;
    data[i + 3] = alpha;
  }
  return { width, height, data };
}

export function applyCreativeEdit(source: CreativeRaster, operation: CreativeEdit): CreativeRaster {
  return operation.type === "markup" ? drawMarkup(source, operation) : applyCreativeRasterOperation(source, operation);
}

export function replayCreativeEdits(source: CreativeRaster, operations: readonly CreativeEdit[]): CreativeRaster {
  assertCreativeRaster(source);
  if (operations.length > CREATIVE_RASTER_HISTORY_LIMIT) throw new CreativeRasterError("history");
  return operations.reduce(applyCreativeEdit, source);
}
