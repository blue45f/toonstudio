import { planDialogueRubyRuns, type StudioRubySpanInput } from "./studio-dialogue-ruby-layout";
import { segmentGraphemes } from "./studio-kinsoku-line-break";

import type { StudioDialogueRangeFormat } from "../studio-element-model";
import type { StudioGlyphOffset } from "./studio-glyph-offset";

/** 글자를 재는 자. 화면에서는 캔버스로 재고, 시험에서는 정해 둔 폭을 준다. */
export interface StudioLineMeasurer {
  measureWidth(text: string, fontPx: number, fontFamily: string, fontStyle: string): number;
  /** 글자 상자 가운데에서 기준선까지의 거리(em). 글꼴이 알려 주지 않으면 없다. */
  baselineEm?(fontFamily: string, fontStyle: string): number | undefined;
}

export interface StudioLineLayoutInput {
  readonly text: string;
  readonly width: number;
  readonly fontSize: number;
  readonly fontFamily: string;
  readonly fontStyle: string;
  /** 줄 간격(배수). 줄마다 가장 큰 글자에 곱한다. */
  readonly lineHeight: number;
  readonly letterSpacing: number;
  readonly align: "left" | "center" | "right";
  readonly ranges?: readonly StudioDialogueRangeFormat[];
  /** 코드 포인트마다 하나씩. */
  readonly moves?: readonly StudioGlyphOffset[];
  readonly rubySpans?: readonly StudioRubySpanInput[];
  /** 크기가 다른 글자를 맞추는 자리. 보통은 기준선이다. */
  readonly sizeAnchor?: "baseline" | "middle" | "top";
  /** 저절로 접히는 줄을 비슷한 길이로 나눈다. */
  readonly balance?: boolean;
}

/** 같은 모양으로 이어지는 글자들. `y`는 이 조각을 줄 간격 1로 그릴 때의 위쪽이다. */
export interface StudioLinePiece {
  readonly text: string;
  /** 원문에서의 자리(UTF-16). */
  readonly start: number;
  readonly end: number;
  readonly x: number;
  readonly y: number;
  /** 글자를 앉히는 선의 높이. */
  readonly baseline: number;
  readonly width: number;
  readonly fontSize: number;
  readonly fontStyle: string;
  /** 구간에 정한 색. 없으면 글 전체의 칠로 그린다. */
  readonly color?: string;
}

export interface StudioLine {
  readonly x: number;
  readonly width: number;
  readonly pieces: readonly StudioLinePiece[];
}

export interface StudioLineRuby {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly baseline: number;
  /** 아래 글자의 폭. 루비는 이 폭의 가운데에 놓는다. */
  readonly width: number;
  /** 루비의 폭. 아래 글자보다 길면 양옆으로 넘친다. */
  readonly textWidth: number;
  readonly fontSize: number;
}

export interface StudioLineLayout {
  readonly lines: readonly StudioLine[];
  readonly ruby: readonly StudioLineRuby[];
  /** 첫 줄에 큰 글자가 있으면 0보다 위에서 시작한다. */
  readonly top: number;
  readonly height: number;
}

interface Letter {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly fontSize: number;
  readonly fontStyle: string;
  readonly color?: string;
  readonly dx: number;
  readonly dy: number;
}

/** 재는 자가 기준선을 모를 때 쓰는 값. 흔한 한글 글꼴이 이 언저리다. */
const BASELINE_EM = 0.36;
const RUBY_EM = 0.45;
/** 루비 높이 가운데 글자 상자 위로 올라가는 몫. */
const RUBY_RISE = 0.9;
const SMALLEST_RUBY_PX = 6;

const SOFT_HYPHEN = "\u00AD";
const ZERO_WIDTH_SPACE = "\u200B";
const HAN_OR_KANA = /[\p{Script=Han}\u3000-\u30FF\uFF00-\uFF9F]/u;
const NEVER_STARTS_LINE = /[\p{Pe}\p{Pf}\p{Pd}、。，．！？：；…・,.!?:;々〻ゝゞヽヾ〃｡､･％]/u;
const NEVER_ENDS_LINE = /[\p{Ps}\p{Pi}]/u;

/** 두 글자 사이에서 줄을 끊어도 되는지. 캔버스 라이브러리의 규칙과 같아야 서식을 줄 때 줄이 바뀌지 않는다. */
function breaksBetween(left: string, right: string): boolean {
  return left === " " || right === " " || left === SOFT_HYPHEN || left === ZERO_WIDTH_SPACE
    || (left === "-" && right !== "-")
    || ((HAN_OR_KANA.test(left) || HAN_OR_KANA.test(right)) && !NEVER_STARTS_LINE.test(right) && !NEVER_ENDS_LINE.test(left));
}

function readLetters(input: StudioLineLayoutInput): Letter[] {
  let offset = 0;
  let codePoint = 0;
  return segmentGraphemes(input.text).map((text) => {
    const start = offset;
    const move = input.moves?.[codePoint];
    offset += text.length;
    codePoint += Array.from(text).length;
    const letter = { text, start, end: offset, fontSize: input.fontSize, fontStyle: input.fontStyle, dx: move?.dx ?? 0, dy: move?.dy ?? 0 };
    for (const range of input.ranges ?? []) {
      if (start < range.start || start >= range.end) continue;
      if (range.fontSize !== undefined && range.fontSize > 0) letter.fontSize = range.fontSize;
      if (range.fontStyle !== undefined) letter.fontStyle = range.fontStyle;
      if (range.textColor !== undefined) Object.assign(letter, { color: range.textColor });
    }
    return letter;
  });
}

const looksAlike = (left: Letter, right: Letter) => left.fontSize === right.fontSize && left.fontStyle === right.fontStyle
  && left.color === right.color && left.dx === right.dx && left.dy === right.dy;

/** 같은 모양으로 이어지는 만큼 묶는다. 한 글자씩 재면 라틴 글자의 간격 조정이 빠진다. */
function groupAlike(letters: readonly Letter[]): Letter[][] {
  const groups: Letter[][] = [];
  for (const letter of letters) {
    const group = groups.at(-1);
    if (group && looksAlike(group[0]!, letter)) group.push(letter);
    else groups.push([letter]);
  }
  return groups;
}

const textOf = (letters: readonly Letter[]) => letters.map(({ text }) => text).join("");

function trimEnd(letters: readonly Letter[]): readonly Letter[] {
  let end = letters.length;
  while (end > 0 && !letters[end - 1]!.text.trim()) end -= 1;
  return letters.slice(0, end);
}

function breakParagraph(paragraph: readonly Letter[], width: number, measure: (letters: readonly Letter[]) => number): (readonly Letter[])[] {
  const lines: (readonly Letter[])[] = [];
  let start = 0;
  while (paragraph.length - start > 1 && measure(paragraph.slice(start)) > width) {
    // 상자에 들어가는 가장 긴 앞부분. 한 글자도 들어가지 않으면 넘치더라도 놓는다.
    let fitting = start + 1;
    let over = paragraph.length;
    while (over - fitting > 1) {
      const middle = (fitting + over) >>> 1;
      if (measure(paragraph.slice(start, middle)) <= width) fitting = middle;
      else over = middle;
    }
    let end = fitting;
    while (end > start && !breaksBetween(paragraph[end - 1]!.text, paragraph[end]!.text)) end -= 1;
    if (end === start) end = fitting;
    lines.push(trimEnd(paragraph.slice(start, end)));
    start = end;
    while (start < paragraph.length && !paragraph[start]!.text.trim()) start += 1;
  }
  if (start < paragraph.length || lines.length === 0) lines.push(paragraph.slice(start));
  return lines;
}

/** 낱말을 자르지 않고 놓을 수 있는 가장 좁은 폭. */
function widestWord(paragraph: readonly Letter[], measure: (letters: readonly Letter[]) => number): number {
  let widest = 0;
  let start = 0;
  for (let end = 1; end <= paragraph.length; end += 1) {
    if (end < paragraph.length && !breaksBetween(paragraph[end - 1]!.text, paragraph[end]!.text)) continue;
    widest = Math.max(widest, measure(trimEnd(paragraph.slice(start, end))));
    start = end;
  }
  return widest;
}

/**
 * 앞에서부터 채우면 마지막 줄에 한 어절만 남기 쉽다. 줄 수가 늘지 않는 가장 좁은 폭으로 다시 접어 줄 길이를 고르게 한다.
 * 상자보다 긴 낱말이 있으면 그 낱말을 글자로 자른 자리가 달라지므로 그대로 둔다.
 */
function breakEvenly(paragraph: readonly Letter[], width: number, measure: (letters: readonly Letter[]) => number): (readonly Letter[])[] {
  const filled = breakParagraph(paragraph, width, measure);
  let narrow = widestWord(paragraph, measure);
  if (filled.length < 2 || narrow > width) return filled;
  const fits = (candidate: number) => {
    const lines = breakParagraph(paragraph, candidate, measure);
    return lines.length === filled.length ? lines : null;
  };
  let best = fits(narrow);
  if (best) return best;
  best = filled;
  let wide = Math.max(...filled.map(measure));
  while (wide - narrow > 1) {
    const middle = (narrow + wide) / 2, lines = fits(middle);
    if (lines) [wide, best] = [middle, lines];
    else narrow = middle;
  }
  return best;
}

function breakLines(letters: readonly Letter[], width: number, balance: boolean, measure: (letters: readonly Letter[]) => number): (readonly Letter[])[] {
  const split = balance ? breakEvenly : breakParagraph;
  const lines: (readonly Letter[])[] = [];
  let paragraph: Letter[] = [];
  for (const letter of letters) {
    if (/^\r?\n$/u.test(letter.text)) {
      lines.push(...split(paragraph, width, measure));
      paragraph = [];
    } else {
      paragraph.push(letter);
    }
  }
  return [...lines, ...split(paragraph, width, measure)];
}

/** 줄이 바뀌는 낱말의 루비를 줄마다 아래 글자 폭만큼 나눈다. */
function shareReading(reading: string, widths: readonly number[]): string[] {
  const letters = segmentGraphemes(reading);
  const whole = widths.reduce((sum, width) => sum + width, 0);
  let reached = 0;
  let from = 0;
  return widths.map((width) => {
    reached += width;
    const to = whole > 0 ? Math.round((letters.length * reached) / whole) : letters.length;
    const share = letters.slice(from, to).join("");
    from = to;
    return share;
  });
}

/**
 * 가로쓰기 글의 줄과 글자 자리를 정한다.
 * 루비·구간 서식·글자 이동은 글자를 나눠 그려야 하고, 벡터 파일은 줄을 스스로 접지 못한다.
 * 그때 화면과 파일이 이 결과를 함께 써서 같은 줄, 같은 자리에 글자를 놓는다.
 */
export function layoutStudioLines(input: StudioLineLayoutInput, measurer: StudioLineMeasurer): StudioLineLayout {
  const measure = (letters: readonly Letter[]) => groupAlike(letters).reduce((sum, group) => (
    sum + measurer.measureWidth(textOf(group), group[0]!.fontSize, input.fontFamily, group[0]!.fontStyle) + input.letterSpacing * group.length
  ), 0);
  const drop = measurer.baselineEm?.(input.fontFamily, input.fontStyle) ?? BASELINE_EM;
  const broken = breakLines(readLetters(input), input.width, input.balance ?? false, measure).map((letters) => {
    const width = measure(letters);
    const tallest = letters.reduce((size, letter) => Math.max(size, letter.fontSize), input.fontSize);
    return { letters, width, tallest, x: input.align === "center" ? (input.width - width) / 2 : input.align === "right" ? input.width - width : 0 };
  });

  // 루비마다 어느 줄의 어디에 걸리는지. 자리의 높이는 줄이 정해진 뒤에 매긴다.
  const readings = broken.map((): { text: string; x: number; width: number; tallest: number; fontSize: number }[] => []);
  for (const run of input.rubySpans?.length ? planDialogueRubyRuns(input.text, input.rubySpans) : []) {
    if (!run.ruby) continue;
    const parts = broken.flatMap(({ letters, x }, row) => {
      const base = letters.filter(({ start }) => start >= run.start && start < run.end);
      if (base.length === 0) return [];
      const before = measure(letters.slice(0, letters.indexOf(base[0]!)));
      return [{ row, x: x + before, width: measure(base) - input.letterSpacing, tallest: Math.max(...base.map(({ fontSize }) => fontSize)) }];
    });
    shareReading(run.ruby, parts.map(({ width }) => width)).forEach((text, index) => {
      const part = parts[index]!;
      if (text) readings[part.row]!.push({ ...part, text, fontSize: Math.max(SMALLEST_RUBY_PX, part.tallest * RUBY_EM) });
    });
  }

  // 줄마다 가장 큰 글자에 줄 간격을 곱한 띠를 쌓는다. 첫 줄은 보통 글자의 기준선을 제자리에 둔다.
  const above = input.lineHeight / 2 + drop, below = input.lineHeight / 2 - drop;
  let bottom = above * (input.fontSize - broken[0]!.tallest);
  const top = bottom;
  const ruby: StudioLineRuby[] = [];
  const lines = broken.map(({ letters, width, tallest, x: left }, row): StudioLine => {
    if (row > 0) {
      const room = (input.lineHeight - 1) / 2 * (broken[row - 1]!.tallest + tallest);
      const needed = Math.max(0, ...readings[row]!.map(({ fontSize, tallest: base }) => fontSize * RUBY_RISE - (tallest - base) * (0.5 + drop)));
      bottom += Math.max(0, needed - room);
    }
    const baseline = bottom + above * tallest;
    bottom = baseline + below * tallest;
    for (const { text, x, width: under, tallest: base, fontSize } of readings[row]!) {
      const y = baseline - (0.5 + drop) * base - fontSize * RUBY_RISE;
      const textWidth = measurer.measureWidth(text, fontSize, input.fontFamily, input.fontStyle);
      ruby.push({ text, x, y, baseline: y + (0.5 + drop) * fontSize, width: under, textWidth, fontSize });
    }
    let x = left;
    const pieces = groupAlike(letters).map((group, index, groups): StudioLinePiece => {
      const { start, fontSize, fontStyle, color, dx, dy } = group[0]!;
      const advance = measure(group);
      const shown = index === groups.length - 1 && group.at(-1)!.text === SOFT_HYPHEN ? `${textOf(group.slice(0, -1))}-` : textOf(group);
      const y = (input.sizeAnchor === "top" ? baseline - (0.5 + drop) * input.fontSize
        : input.sizeAnchor === "middle" ? baseline - drop * input.fontSize - fontSize / 2
          : baseline - (0.5 + drop) * fontSize) - dy;
      const piece = {
        text: shown, start, end: group.at(-1)!.end, x: x + dx, y, baseline: y + (0.5 + drop) * fontSize, width: advance, fontSize, fontStyle,
        ...(color === undefined ? {} : { color }),
      };
      x += advance;
      return piece;
    });
    return { x: left, width, pieces };
  });
  return { lines, ruby, top, height: bottom - top };
}
