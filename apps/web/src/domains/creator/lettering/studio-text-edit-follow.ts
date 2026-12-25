import { clampStudioGlyphOffset, normalizeStudioGlyphOffsets, type StudioGlyphOffset } from "./studio-glyph-offset";

import type { BubbleEl, StudioDialogueRangeFormat, StudioDialogueRubySpan, TextEl } from "../studio-element-model";

type Dialogue = TextEl | BubbleEl;

/** 글자의 자리에 붙인 것들. */
export interface StudioTextMarks {
  readonly rubySpans?: readonly StudioDialogueRubySpan[];
  readonly rangeFormats?: readonly StudioDialogueRangeFormat[];
  readonly glyphOffsets?: readonly StudioGlyphOffset[];
}

/** 이보다 많이 견줘야 하면 앞뒤로 같은 부분만 살린다. 대사 하나로는 닿지 않는 크기다. */
const MOST_COMPARISONS = 4_000_000;

/** 고치기 전 글자마다 고친 뒤의 자리. 사라진 글자는 -1이다. */
function survivingPlaces(before: readonly string[], after: readonly string[]): number[] {
  const places = new Array<number>(before.length).fill(-1);
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) places[head] = head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before.at(-1 - tail) === after.at(-1 - tail)) {
    tail += 1;
    places[before.length - tail] = after.length - tail;
  }
  // 가운데는 함께 남은 글자가 가장 많게 짝짓는다. 한 번에 여러 곳을 고쳐도 남은 글자를 찾는다.
  const rows = before.length - head - tail, columns = after.length - head - tail;
  if (rows === 0 || columns === 0 || rows * columns > MOST_COMPARISONS) return places;
  const width = columns + 1;
  const kept = new Uint32Array((rows + 1) * width);
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      kept[row * width + column] = before[head + row] === after[head + column]
        ? kept[(row + 1) * width + column + 1]! + 1
        : Math.max(kept[(row + 1) * width + column]!, kept[row * width + column + 1]!);
    }
  }
  for (let row = 0, column = 0; row < rows && column < columns;) {
    if (before[head + row] === after[head + column]) places[head + row++] = head + column++;
    else if (kept[(row + 1) * width + column]! >= kept[row * width + column + 1]!) row += 1;
    else column += 1;
  }
  return places;
}

/**
 * 구간을 남은 글자의 자리로 옮긴다. 글자가 모두 사라졌으면 없앤다.
 * `inherits`이면 구간의 글자만 통째로 바꿔 쓴 경우에 새 글자가 이어받는다.
 */
function followSpans<T extends { readonly start: number; readonly end: number }>(
  spans: readonly T[], places: readonly number[], afterLength: number, inherits: boolean,
): readonly T[] | undefined {
  const next = spans.flatMap((span): T[] => {
    const from = Math.max(0, span.start), to = Math.min(places.length, span.end);
    const survivors = places.slice(from, to).filter((place) => place >= 0);
    if (survivors.length > 0) return [{ ...span, start: survivors[0]!, end: survivors.at(-1)! + 1 }];
    if (!inherits || from >= to || (from > 0 && places[from - 1] === -1) || (to < places.length && places[to] === -1)) return [];
    const start = from > 0 ? places[from - 1]! + 1 : 0, end = to < places.length ? places[to]! : afterLength;
    return start < end ? [{ ...span, start, end }] : [];
  });
  return next.length > 0 ? next : undefined;
}

/**
 * 글이나 글자 크기만 바꾼 변경에서, 글자에 붙인 루비·구간 서식·글자 이동이 제 글자를 따라가게 한다.
 * 그 값을 함께 정한 변경은 부르는 쪽의 뜻대로 둔다.
 */
export function followStudioTextEdit<T extends Dialogue>(before: Dialogue, after: T): T {
  if (before.text === after.text && before.fontSize === after.fontSize) return after;
  const next: Dialogue = { ...after };
  const own = {
    ruby: !!before.rubySpans?.length && before.rubySpans === after.rubySpans,
    ranges: !!before.rangeFormats?.length && before.rangeFormats === after.rangeFormats,
    moves: before.type === "text" && after.type === "text" && !!before.glyphOffsets?.length && before.glyphOffsets === after.glyphOffsets,
  };
  if (!own.ruby && !own.ranges && !own.moves) return after;

  if (before.text !== after.text) {
    const places = survivingPlaces(before.text.split(""), after.text.split(""));
    if (own.ruby) next.rubySpans = followSpans<StudioDialogueRubySpan>(before.rubySpans!, places, after.text.length, false);
    if (own.ranges) next.rangeFormats = followSpans<StudioDialogueRangeFormat>(before.rangeFormats!, places, after.text.length, true);
    if (own.moves && before.type === "text" && next.type === "text") {
      const letters = Array.from(before.text), kept = Array.from(after.text);
      const moved = kept.map(() => ({ dx: 0, dy: 0 }));
      survivingPlaces(letters, kept).forEach((place, index) => { if (place >= 0) moved[place] = before.glyphOffsets![index] ?? { dx: 0, dy: 0 }; });
      next.glyphOffsets = normalizeStudioGlyphOffsets(moved, kept.length);
    }
  }
  const scale = before.fontSize && after.fontSize ? after.fontSize / before.fontSize : 1;
  if (scale !== 1) {
    if (own.ranges) {
      next.rangeFormats = next.rangeFormats?.map((range) => (range.fontSize ? { ...range, fontSize: Math.round(range.fontSize * scale * 10) / 10 } : range));
    }
    if (own.moves && next.type === "text") {
      next.glyphOffsets = next.glyphOffsets?.map(({ dx, dy }) => ({ dx: clampStudioGlyphOffset(dx * scale), dy: clampStudioGlyphOffset(dy * scale) }));
    }
  }
  return next as T;
}

const letterCount = (text: string) => Array.from(text).length;

/** 글의 [from, to)만 떼어 낼 때 그 부분에 붙은 것. */
export function sliceStudioTextMarks(marks: StudioTextMarks, text: string, from: number, to: number): StudioTextMarks {
  const slice = <T extends { readonly start: number; readonly end: number }>(spans: readonly T[] | undefined): T[] | undefined => {
    const kept = (spans ?? []).flatMap((span): T[] => {
      const start = Math.max(from, span.start), end = Math.min(to, span.end);
      return start < end ? [{ ...span, start: start - from, end: end - from }] : [];
    });
    return kept.length > 0 ? kept : undefined;
  };
  const first = letterCount(text.slice(0, from)), count = letterCount(text.slice(from, to));
  return {
    rubySpans: slice(marks.rubySpans),
    rangeFormats: slice(marks.rangeFormats),
    glyphOffsets: normalizeStudioGlyphOffsets(marks.glyphOffsets?.slice(first), count),
  };
}

/** 두 글을 이을 때 이어진 글에 붙는 것. 뒤 글은 `before` 다음에서 시작한다. */
export function joinStudioTextMarks(first: StudioTextMarks, before: string, second: StudioTextMarks, secondText: string): StudioTextMarks {
  const join = <T extends { readonly start: number; readonly end: number }>(ahead: readonly T[] | undefined, behind: readonly T[] | undefined): T[] | undefined => {
    const joined = [...(ahead ?? []), ...(behind ?? []).map((span) => ({ ...span, start: span.start + before.length, end: span.end + before.length }))];
    return joined.length > 0 ? joined : undefined;
  };
  const ahead = letterCount(before);
  const still = { dx: 0, dy: 0 };
  const moves = [...Array.from({ length: ahead }, (_, index) => first.glyphOffsets?.[index] ?? still), ...(second.glyphOffsets ?? [])];
  return {
    rubySpans: join(first.rubySpans, second.rubySpans),
    rangeFormats: join(first.rangeFormats, second.rangeFormats),
    glyphOffsets: normalizeStudioGlyphOffsets(moves, ahead + letterCount(secondText)),
  };
}
