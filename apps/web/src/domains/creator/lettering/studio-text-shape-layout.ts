import { textPathAdvanceWidth } from "./studio-text-path";

export interface ShapeFlowLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly overflow: boolean;
}

export interface ShapeFlowLayout {
  readonly originX: number;
  readonly originY: number;
  readonly width: number;
  readonly height: number;
  readonly lines: readonly ShapeFlowLine[];
  readonly overflow: boolean;
}

interface InteriorSpan { readonly left: number; readonly right: number }
interface FlowFont { readonly fontFamily?: string; readonly fontStyle?: string }
const MAX_ROWS = 4096;
const MAX_WIDTH = 16384;
const MAX_MEASURED_CHARACTERS = 2000000;
const MAX_OUTLINE_INTERSECTION_WORK = 2000000;
const graphemeSegmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
  : null;

/** 첫 점이 끝에 다시 없더라도 마지막 변까지 닫아 교차점을 센다. */
export function interiorSpansAtY(outline: readonly number[], y: number): InteriorSpan[] {
  if (!Number.isFinite(y) || outline.length < 6 || outline.length % 2 !== 0 || outline.some((value) => !Number.isFinite(value))) return [];
  const hits: number[] = [];
  const count = outline.length / 2;
  for (let index = 0; index < count; index += 1) {
    const next = (index + 1) % count;
    const x0 = outline[index * 2] ?? 0;
    const y0 = outline[index * 2 + 1] ?? 0;
    const x1 = outline[next * 2] ?? 0;
    const y1 = outline[next * 2 + 1] ?? 0;
    if (y0 === y1 || y < Math.min(y0, y1) || y >= Math.max(y0, y1)) continue;
    hits.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
  }
  hits.sort((left, right) => left - right);
  const spans: InteriorSpan[] = [];
  for (let index = 0; index + 1 < hits.length; index += 2) {
    const left = hits[index] ?? 0;
    const right = hits[index + 1] ?? 0;
    if (right > left) spans.push({ left, right });
  }
  return spans;
}

/** 글자 상단·하단과 사이의 꼭짓점을 모두 지나도 남는 공통 내부 구간. 한 줄의 구간은 모두 남긴다. */
function spansForBand(
  outline: readonly number[],
  top: number,
  height: number,
  budget: { remaining: number },
): InteriorSpan[] {
  const epsilon = Math.min(0.00001, height / 1000000);
  const bottom = top + height;
  const samples = [top + epsilon, bottom - epsilon];
  for (let index = 1; index < outline.length; index += 2) {
    const y = outline[index] ?? 0;
    if (y > top + epsilon && y < bottom - epsilon) samples.push(y - epsilon, y + epsilon);
  }
  budget.remaining -= outline.length * (samples.length + 1);
  if (budget.remaining < 0) return [];

  let common = interiorSpansAtY(outline, samples[0] ?? top);
  for (const y of samples.slice(1)) {
    const spans = interiorSpansAtY(outline, y);
    const intersections: InteriorSpan[] = [];
    let previous = 0;
    let current = 0;
    while (previous < common.length && current < spans.length) {
      const before = common[previous]!;
      const after = spans[current]!;
      const left = Math.max(before.left, after.left);
      const right = Math.min(before.right, after.right);
      if (right > left) intersections.push({ left, right });
      if (before.right <= after.right) previous += 1;
      else current += 1;
    }
    common = intersections;
    if (common.length === 0) return [];
  }
  return common;
}

export function outlineBounds(outline: readonly number[]) {
  if (outline.length < 6 || outline.length > 8192 || outline.length % 2 !== 0 || outline.some((value) => !Number.isFinite(value))) return null;
  const xs = outline.filter((_, index) => index % 2 === 0);
  const ys = outline.filter((_, index) => index % 2 === 1);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  if (!(maxX > minX) || !(maxY > minY) || maxX - minX > MAX_WIDTH) return null;
  return { minX, minY, maxX, maxY };
}

function graphemes(text: string): string[] {
  return graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(text), (part) => part.segment)
    : Array.from(text);
}

/** 짧은 접두사부터 탐색 범위를 늘려 좁은 행마다 문단 전체를 재측정하지 않는다. */
function fittingCount(chars: readonly string[], cursor: number, room: number, measure: (text: string) => number): number {
  const remaining = chars.length - cursor;
  let low = 0;
  let high = 1;
  while (measure(chars.slice(cursor, cursor + high).join("")) <= room) {
    low = high;
    if (high === remaining) break;
    high = Math.min(remaining, high * 2);
  }
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (measure(chars.slice(cursor, cursor + middle).join("")) <= room) low = middle;
    else high = middle;
  }
  if (low < remaining && low > 0 && !/\s/u.test(chars[cursor + low] ?? "")) {
    for (let index = low - 1; index >= 0; index -= 1) {
      if (/\s/u.test(chars[cursor + index] ?? "")) return index + 1;
    }
  }
  return low;
}

/**
 * 도형의 전 행을 한 번에 배치한다. 빈 문단은 행을 소비하고, 넘친 글자는 폭을 제한한
 * 도형 아래 행으로 이어 보여 준다. 폭·행 예산이 과도하면 일반 글자 렌더러로 복귀한다.
 */
export function layoutTextInShape(
  text: string,
  outline: readonly number[],
  fontSize: number,
  letterSpacing = 0,
  lineHeight = 1,
  font: FlowFont = {},
): ShapeFlowLayout | null {
  const bounds = outlineBounds(outline);
  if (!bounds || !text || text.length > 200000 || !Number.isFinite(fontSize) || fontSize <= 0 || fontSize > MAX_WIDTH) return null;
  const pitch = fontSize * (Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 1);
  const maxInsideRows = Math.ceil((bounds.maxY - bounds.minY) / pitch);
  if (!Number.isFinite(pitch) || pitch <= 0 || maxInsideRows > MAX_ROWS) return null;
  const columnWidth = Math.max(fontSize, bounds.maxX - bounds.minX);
  const outlineBudget = { remaining: MAX_OUTLINE_INTERSECTION_WORK };
  let measuredCharacters = 0;
  let measurementBudgetExceeded = false;
  const measure = (value: string) => {
    measuredCharacters += value.length;
    if (measuredCharacters > MAX_MEASURED_CHARACTERS) {
      measurementBudgetExceeded = true;
      return Number.POSITIVE_INFINITY;
    }
    return textPathAdvanceWidth({ text: value, fontSize, letterSpacing,
      fontFamily: font.fontFamily ?? "Pretendard, sans-serif", fontStyle: font.fontStyle ?? "bold" });
  };
  const lines: ShapeFlowLine[] = [];
  let row = 0;
  const rowY = () => row < maxInsideRows ? bounds.minY + row * pitch : bounds.maxY + (row - maxInsideRows) * pitch;
  for (const paragraph of text.split("\n")) {
    if (row >= MAX_ROWS) return null;
    const chars = graphemes(paragraph);
    let cursor = 0;
    if (chars.length === 0) {
      lines.push({ text: "", x: bounds.minX, y: rowY(), width: columnWidth, overflow: row >= maxInsideRows });
      row += 1;
    }
    while (cursor < chars.length) {
      if (row >= MAX_ROWS) return null;
      const overflow = row >= maxInsideRows;
      const y = rowY();
      const spans = overflow
        ? [{ left: bounds.minX, right: bounds.minX + columnWidth }]
        : spansForBand(outline, y, fontSize, outlineBudget);
      if (outlineBudget.remaining < 0) return null;
      let placedOnRow = false;
      for (const span of spans) {
        if (cursor >= chars.length) break;
        const room = span.right - span.left;
        const fitting = fittingCount(chars, cursor, room, measure);
        if (measurementBudgetExceeded) return null;
        if (fitting === 0) continue;
        const taken = Math.max(1, fitting);
        lines.push({ text: chars.slice(cursor, cursor + taken).join(""), x: span.left, y, width: room, overflow });
        cursor += taken;
        placedOnRow = true;
      }
      if (!placedOnRow) { row += 1; continue; }
      row += 1;
    }
  }
  const last = lines.at(-1);
  if (!last) return null;
  return {
    originX: bounds.minX,
    originY: bounds.minY,
    width: columnWidth,
    height: Math.max(bounds.maxY - bounds.minY, last.y - bounds.minY + fontSize),
    lines,
    overflow: last.overflow,
  };
}
