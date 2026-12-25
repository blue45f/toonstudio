import { segmentGraphemes } from "./studio-kinsoku-line-break";
import { clampStudioGlyphOffset, normalizeStudioGlyphOffsets, type StudioGlyphOffset } from "./studio-glyph-offset";

import type { StudioDialogueRangeFormat, TextEl } from "../studio-element-model";

/** 글에서 고른 자리(UTF-16). */
export interface StudioTextPart {
  readonly start: number;
  readonly end: number;
}

export type StudioTextPartLook = Omit<StudioDialogueRangeFormat, "start" | "end">;

export interface StudioTextPartSource {
  readonly text: string;
  readonly fontSize: number;
  readonly fontStyle: NonNullable<TextEl["fontStyle"]>;
  readonly rangeFormats?: readonly StudioDialogueRangeFormat[];
  readonly glyphOffsets?: readonly StudioGlyphOffset[];
}

/** 글자 가운데를 자르지 않게 넓힌 자리. 보이는 글자가 없으면 고르지 않은 것으로 본다. */
export function wholeLetters(text: string, part: StudioTextPart): StudioTextPart | null {
  const from = Math.max(0, Math.min(part.start, part.end)), to = Math.min(text.length, Math.max(part.start, part.end));
  if (!text.slice(from, to).trim()) return null;
  let offset = 0, start = 0, end = text.length;
  for (const letter of segmentGraphemes(text)) {
    const next = offset + letter.length;
    if (offset <= from) start = offset;
    if (offset < to) end = next;
    offset = next;
  }
  return { start, end };
}

/** 자리마다의 서식. 겹친 구간은 뒤에 적은 값이 이긴다. */
function looksOf(el: StudioTextPartSource): StudioTextPartLook[] {
  const looks: StudioTextPartLook[] = Array.from({ length: el.text.length }, () => ({}));
  for (const { start, end, ...look } of el.rangeFormats ?? []) {
    for (let at = Math.max(0, start); at < Math.min(end, looks.length); at += 1) looks[at] = { ...looks[at], ...look };
  }
  return looks;
}

const sameLook = (left: StudioTextPartLook, right: StudioTextPartLook) => left.fontSize === right.fontSize && left.fontStyle === right.fontStyle && left.textColor === right.textColor;

/** 고른 글자에 서식을 더한다. `null`이면 고른 글자의 서식을 지운다. 남는 서식이 없으면 구간도 남기지 않는다. */
export function formatStudioTextPart(el: StudioTextPartSource, part: StudioTextPart, change: StudioTextPartLook | null): StudioDialogueRangeFormat[] | undefined {
  const looks = looksOf(el);
  for (let at = part.start; at < part.end; at += 1) {
    const { fontSize, fontStyle, textColor } = change ? { ...looks[at], ...change } : {};
    looks[at] = {
      ...(fontSize === undefined || fontSize === el.fontSize ? {} : { fontSize }),
      ...(fontStyle === undefined || fontStyle === el.fontStyle ? {} : { fontStyle }),
      ...(textColor === undefined ? {} : { textColor }),
    };
  }
  const ranges: StudioDialogueRangeFormat[] = [];
  looks.forEach((look, at) => {
    if (Object.keys(look).length === 0) return;
    const last = ranges.at(-1);
    if (last?.end === at && sameLook(last, look)) ranges[ranges.length - 1] = { ...last, end: at + 1 };
    else ranges.push({ start: at, end: at + 1, ...look });
  });
  return ranges.length > 0 ? ranges : undefined;
}

function movesOf(el: StudioTextPartSource): { at: number; move: StudioGlyphOffset }[] {
  let at = 0;
  return Array.from(el.text, (letter, index) => {
    const entry = { at, move: el.glyphOffsets?.[index] ?? { dx: 0, dy: 0 } };
    at += letter.length;
    return entry;
  });
}

export function moveStudioTextPart(el: StudioTextPartSource, part: StudioTextPart, change: Partial<StudioGlyphOffset>): StudioGlyphOffset[] | undefined {
  const moves = movesOf(el).map(({ at, move }) => (at < part.start || at >= part.end ? move : {
    dx: clampStudioGlyphOffset(change.dx ?? move.dx), dy: clampStudioGlyphOffset(change.dy ?? move.dy),
  }));
  return normalizeStudioGlyphOffsets(moves, moves.length);
}

/** 고른 글자의 지금 값. 글자마다 다르면 `null`이다. */
export function readStudioTextPart(el: StudioTextPartSource, part: StudioTextPart) {
  const looks = looksOf(el).slice(part.start, part.end);
  const moves = movesOf(el).flatMap(({ at, move }) => (at >= part.start && at < part.end ? [move] : []));
  const shared = <T,>(values: readonly T[]) => (values.every((value) => value === values[0]) ? values[0]! : null);
  return {
    fontSize: shared(looks.map((look) => look.fontSize ?? el.fontSize)),
    fontStyle: shared(looks.map((look) => look.fontStyle ?? el.fontStyle)),
    textColor: shared(looks.map((look) => look.textColor)),
    dx: shared(moves.map(({ dx }) => dx)),
    dy: shared(moves.map(({ dy }) => dy)),
  };
}
