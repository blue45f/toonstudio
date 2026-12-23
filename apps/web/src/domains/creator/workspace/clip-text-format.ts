/**
 * `.clip` 글자 묶음의 서식을 Studio 글자의 서식으로 바꾼다.
 *
 * CSP는 글꼴·크기·색·정렬·줄 간격을 구간마다 따로 적는다. Studio 글자는 요소 하나에 한 가지 서식을 쓰고, 구간 서식은 가로로 쓴 한 줄에서만 그린다.
 * 그래서 보이는 글자를 가장 많이 덮는 값을 요소의 서식으로 하고, 나머지는 구간 서식으로 적거나 알린다.
 *
 * CSP의 줄 간격은 글꼴의 줄 높이에 더하거나 곱하는 값이라 글꼴이 없으면 알 수 없다. 그 대신 CSP가 그려 둔 글자 그림의 크기에서 줄 높이를 되구한다.
 */
import { clipLengthPixels } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-reader";
import type { ClipRgb } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import type {
  ClipTextAlign,
  ClipTextFontFace,
  ClipTextFormat,
  ClipTextGroup,
  ClipTextLineSpace,
  ClipTextSpan,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-text-types";
import { DIALOGUE_RUBY_LIMIT, DIALOGUE_SPAN_LIMIT } from "../lettering/studio-dialogue-ruby";
import type { StudioDialogueRangeFormat, StudioDialogueRubySpan, TextEl } from "../studio-element-model";

export interface ClipLetteringContext {
  /** 캔버스 해상도(dpi). */
  readonly resolution: number;
  /** 캔버스 1px의 페이지 크기. */
  readonly scale: number;
  /** 원본의 색을 화면에 보이는 색으로 바꿔 적는다. */
  readonly colorOf: (color: ClipRgb) => string;
}

/** 글자 묶음 하나의 글과 서식. 길이는 모두 페이지 px이다. */
export interface ClipLettering {
  /** 줄을 "\n"으로 나눈 글. 앞뒤의 빈 줄은 뺐고, 줄 끝의 공백은 남겼다(CSP도 공백까지 세어 가운데를 맞춘다). */
  readonly text: string;
  /** CSS 글꼴 목록. 글꼴을 모르면 null이다. */
  readonly font: string | null;
  readonly fontSize: number;
  readonly fontStyle: NonNullable<TextEl["fontStyle"]>;
  readonly color: string;
  readonly align: NonNullable<TextEl["align"]>;
  /** 줄 사이의 거리 ÷ 글자 크기. */
  readonly lineHeight: number;
  readonly letterSpacing: number;
  readonly vertical: boolean;
  /** 글자 테두리의 두께와 색. */
  readonly edge: { readonly width: number; readonly color: string } | null;
  /** Studio가 그릴 수 있는 구간 서식. */
  readonly ranges: readonly StudioDialogueRangeFormat[];
  readonly rubies: readonly StudioDialogueRubySpan[];
  /** 앞뒤의 빈 줄을 빼서 글의 가운데가 옮겨 간 줄 수. 뒤의 줄 쪽이 양수다. */
  readonly lineShift: number;
}

export const CLIP_LETTERING_NOTE = {
  font: "글꼴 정보가 없어 기본 글꼴로 가져왔어요.",
  mixed: "글 안에서 크기·굵기·색·글꼴이 다른 부분이 있는데, Studio에서는 가장 많이 쓴 서식 하나로 보여요.",
  line: "밑줄·취소선은 가져오지 않았어요.",
  outline: "글자의 윤곽선 꾸밈은 가져오지 않았어요.",
  ratio: "글자의 가로·세로 비율은 가져오지 않았어요.",
  sideways: "세로쓰기 안에서 가로로 눕힌 글자의 지정은 가져오지 않았어요.",
  align: "줄마다 다른 정렬은 첫 줄에 맞췄어요.",
  spans: `루비나 부분 서식이 글 하나에 ${DIALOGUE_SPAN_LIMIT}개를 넘어 앞에서부터 ${DIALOGUE_SPAN_LIMIT}개만 가져왔어요.`,
} as const;

const BLACK: ClipRgb = { r: 0, g: 0, b: 0 };
const POINTS_PER_INCH = 72;
/** 크기가 적혀 있지 않은 글자의 크기(페이지 px). Studio의 기본값과 같다. */
const DEFAULT_FONT_SIZE = 24;
/** CSP가 그려 둔 그림에서 한 줄이 차지하는 높이 ÷ 글꼴의 줄 높이(R0에서 구했다). */
const LINE_PICTURE = 1.05;
/** 되구한 줄 높이로 인정하는 범위(글자 크기의 배수). 벗어나면 줄 높이가 글자 크기와 같다고 본다. */
const LINE_HEIGHT_RANGE = [0.6, 2.5] as const;
/** 크기가 이 비율 안에서 다른 글자는 같은 크기로 본다. */
const SAME_SIZE = 0.02;
/** 가로와 세로의 배율이 이 비율 안에서 다르면 알리지 않는다. */
const SAME_RATIO = 0.1;
/** Studio에서 원본 글꼴이 없을 때 쓰는 글꼴. */
const FALLBACK_FONT = "Pretendard, sans-serif";

interface WeightedSpan<T> extends ClipTextSpan<T> {
  /** 덮는 글자 가운데 보이는 것의 수. */
  readonly weight: number;
}

interface TextBody {
  readonly text: string;
  /** 묶음의 높이에 드는 줄(앞뒤의 빈 줄까지)이 시작하는 원래 본문의 자리. */
  readonly lineStarts: readonly number[];
  readonly lineShift: number;
  /** 원래 본문의 구간을 글의 자리로 옮긴다. 앞에서부터 겹치지 않게 온다. */
  readonly place: <T>(spans: readonly ClipTextSpan<T>[]) => readonly ClipTextSpan<T>[];
}

const visibleLength = (text: string): number => text.replace(/\s/gu, "").length;
const isBlank = (line: string): boolean => line.trim().length === 0;
const rounded = (value: number, steps: number): number => Math.round(value * steps) / steps;

/** 앞의 구간과 겹치는 부분을 뺀다. */
function withoutOverlap<T>(spans: readonly ClipTextSpan<T>[]): readonly ClipTextSpan<T>[] {
  let covered = 0;
  return [...spans].sort((a, b) => a.start - b.start).flatMap((span) => {
    const start = Math.max(covered, span.start);
    if (start >= span.end) return [];
    covered = span.end;
    return [{ ...span, start }];
  });
}

/** 줄바꿈을 "\n"으로 맞추고 앞뒤의 빈 줄을 뺀다. 보이는 글자가 없으면 null이다. */
function readBody(raw: string): TextBody | null {
  const breaks = [...raw.matchAll(/\r\n|\r|\n/gu)].map((match) => ({ start: match.index, end: match.index + match[0].length }));
  // CSP는 본문이 줄바꿈으로 끝나도 줄을 하나 더 세지 않는다.
  if (breaks.at(-1)?.end !== raw.length) breaks.push({ start: raw.length, end: raw.length });
  const lineStarts = [0, ...breaks.slice(0, -1).map(({ end }) => end)];
  const lines = lineStarts.map((start, index) => raw.slice(start, breaks[index]!.start));
  const first = lines.findIndex((line) => !isBlank(line));
  if (first < 0) return null;
  const last = lines.findLastIndex((line) => !isBlank(line));
  const text = lines.slice(first, last + 1).join("\n");
  // 원래 본문의 자리마다 글의 자리.
  const positions = new Uint32Array(raw.length + 1).fill(text.length);
  positions.fill(0, 0, lineStarts[first]);
  let position = 0;
  for (let line = first; line <= last; line += 1) {
    const { length } = lines[line]!;
    for (let index = lineStarts[line]!; index < breaks[line]!.end; index += 1) positions[index] = position + Math.min(length, index - lineStarts[line]!);
    position += length + 1;
  }
  const at = (index: number): number => positions[Math.min(index, raw.length)]!;
  return {
    text,
    lineStarts,
    lineShift: (first - (lines.length - 1 - last)) / 2,
    place: (spans) => withoutOverlap(spans.map(({ start, end, value }) => ({ start: at(start), end: at(end), value }))),
  };
}

/** 구간이 덮지 않은 곳을 `base`로 메운다. 보이는 글자가 없는 구간은 뺀다. */
function fillSpans<T>(spans: readonly ClipTextSpan<T>[], text: string, base: T): readonly WeightedSpan<T>[] {
  const filled: WeightedSpan<T>[] = [];
  const add = (start: number, end: number, value: T): void => {
    const weight = visibleLength(text.slice(start, end));
    if (weight > 0) filled.push({ start, end, value, weight });
  };
  let covered = 0;
  for (const { start, end, value } of spans) {
    add(covered, start, base);
    add(start, end, value);
    covered = end;
  }
  add(covered, text.length, base);
  return filled;
}

/** 보이는 글자를 가장 많이 덮는 값. */
function prevailing<T>(spans: readonly WeightedSpan<T>[]): T {
  const shares = new Map<string, { readonly value: T; weight: number }>();
  for (const { value, weight } of spans) {
    const key = JSON.stringify(value);
    const share = shares.get(key);
    if (share === undefined) shares.set(key, { value, weight });
    else share.weight += weight;
  }
  return [...shares.values()].reduce((most, share) => (share.weight > most.weight ? share : most)).value;
}

/** 자리가 `index`인 글자를 덮는 값. */
const valueAt = <T>(spans: readonly ClipTextSpan<T>[], index: number, base: T): T => spans.find(({ start, end }) => index >= start && index < end)?.value ?? base;

/** 줄 사이의 거리(캔버스 px). `fontSize`는 글자 크기(캔버스 px)다. */
function linePitch({ size, layout }: ClipTextGroup, { spans, lineSpace }: ClipTextFormat, { lineStarts }: TextBody, fontSize: number, perPoint: number): number {
  const spaces = lineStarts.map((start) => valueAt<ClipTextLineSpace>(spans.lineSpace, start, lineSpace));
  // 더하는지 곱하는지는 첫 글자의 구간이 글 전체에 정한다. 첫 줄의 값은 쓰지 않는다.
  const isPercent = spaces[0]!.mode === "percent";
  const following = spaces.length > 1 ? spaces.slice(1) : spaces;
  const factor = isPercent ? following.reduce((sum, { percent }) => sum + percent / 100, 0) : following.length;
  const added = isPercent ? 0 : following.reduce((sum, { gapPt }) => sum + gapPt * perPoint, 0);
  const picture = size === null ? 0 : layout?.vertical === true ? size.width : size.height;
  const measured = spaces.length > 1 ? (picture - added) / (factor + LINE_PICTURE) : picture / LINE_PICTURE;
  const [least, most] = LINE_HEIGHT_RANGE;
  const natural = measured >= fontSize * least && measured <= fontSize * most ? measured : fontSize;
  return Math.max(0, (factor * natural + added) / following.length);
}

/** Studio의 글꼴 값과 같은 모양의 CSS 글꼴 목록. */
function fontList(name: string | null): string | null {
  const family = (name ?? "").replace(/['",\\]/gu, " ").trim();
  return family.length > 0 ? `'${family}', ${FALLBACK_FONT}` : null;
}

const STYLE_NAME = { "false false": "normal", "true false": "bold", "false true": "italic", "true true": "bold italic" } as const;
const fontStyleOf = ({ bold, italic }: Pick<ClipTextFontFace, "bold" | "italic">): ClipLettering["fontStyle"] => STYLE_NAME[`${bold} ${italic}`];

const ALIGN: Readonly<Record<ClipTextAlign, ClipLettering["align"]>> = { start: "left", center: "center", end: "right" };

const NO_FORMAT: ClipTextFormat = {
  bold: false,
  italic: false,
  underline: false,
  strikeout: false,
  color: null,
  align: "start",
  lineSpace: { mode: "gap", gapPt: 0, percent: 100 },
  edge: null,
  spans: { font: [], align: [], lineSpace: [], letterSpace: [], scale: [], underline: [], strikeout: [], outline: [], horizontalInVertical: [], ruby: [] },
};

/** 묶음의 글과 서식. 보이는 글자가 없으면 null이다. 원본과 다르게 가져온 것이 있으면 `notes`에 이유를 더한다. */
export function clipLettering(group: ClipTextGroup, { resolution, scale, colorOf }: ClipLetteringContext, notes: Set<string>): ClipLettering | null {
  const body = readBody(group.text);
  if (body === null) return null;
  const format = group.format ?? NO_FORMAT;
  const { spans } = format;
  const { text } = body;
  const perPoint = resolution / POINTS_PER_INCH;
  const vertical = group.layout?.vertical === true;
  /** 글 전체를 덮는 구간들. 구간이 덮지 않은 글자는 `base`를 쓴다. */
  const over = <T>(marks: readonly ClipTextSpan<T>[], base: T): readonly WeightedSpan<T>[] => fillSpans(body.place(marks), text, base);

  const own: ClipTextFontFace = { bold: format.bold, italic: format.italic, color: format.color ?? BLACK, sizePt: group.fontSizePt, name: group.fontName };
  const faces = over(
    spans.font.map(({ value, ...span }) => ({ ...span, value: { bold: value.bold, italic: value.italic, color: value.color ?? own.color, sizePt: value.sizePt ?? own.sizePt, name: value.name ?? own.name } })),
    own,
  );
  const face = prevailing(faces);
  const ratio = prevailing(over(spans.scale, { horizontal: 1, vertical: 1 }));
  if (Math.abs(ratio.horizontal / ratio.vertical - 1) > SAME_RATIO) notes.add(CLIP_LETTERING_NOTE.ratio);
  /** 글자 크기(캔버스 px). */
  const sizeOf = ({ sizePt }: ClipTextFontFace): number => Math.max(1 / scale, sizePt === null ? DEFAULT_FONT_SIZE / scale : sizePt * perPoint * ratio.vertical);
  const inkOf = ({ color }: ClipTextFontFace): string => colorOf(color ?? BLACK);
  const fontSize = sizeOf(face);
  const font = fontList(face.name);
  if (font === null) notes.add(CLIP_LETTERING_NOTE.font);

  const rubies = body.place(spans.ruby).flatMap(({ start, end, value }): readonly StudioDialogueRubySpan[] => {
    const ruby = value.replace(/\p{Cc}/gu, "").trim().slice(0, DIALOGUE_RUBY_LIMIT);
    return ruby.length === 0 ? [] : [{ start, end, ruby }];
  });
  const others = faces.filter(({ value }) =>
    Math.abs(sizeOf(value) / fontSize - 1) > SAME_SIZE || fontStyleOf(value) !== fontStyleOf(face) || inkOf(value) !== inkOf(face));
  const isRanged = !vertical && !text.includes("\n") && rubies.length === 0;
  const ranges = isRanged
    ? others.map(({ start, end, value }): StudioDialogueRangeFormat => ({ start, end, fontSize: rounded(sizeOf(value) * scale, 10), fontStyle: fontStyleOf(value), textColor: inkOf(value) }))
    : [];
  if (others.length > ranges.length || faces.some(({ value }) => value.name !== face.name)) notes.add(CLIP_LETTERING_NOTE.mixed);
  if (Math.max(rubies.length, ranges.length) > DIALOGUE_SPAN_LIMIT) notes.add(CLIP_LETTERING_NOTE.spans);

  const isMarked = (marks: readonly ClipTextSpan<boolean>[], base: boolean): boolean => over(marks, base).some(({ value }) => value);
  if (isMarked(spans.underline, format.underline) || isMarked(spans.strikeout, format.strikeout)) notes.add(CLIP_LETTERING_NOTE.line);
  if (isMarked(spans.outline, false)) notes.add(CLIP_LETTERING_NOTE.outline);
  if (vertical && isMarked(spans.horizontalInVertical, false)) notes.add(CLIP_LETTERING_NOTE.sideways);

  const aligns = over(spans.align, format.align);
  const align = aligns[0]!.value;
  if (aligns.some(({ value }) => value !== align)) notes.add(CLIP_LETTERING_NOTE.align);

  const edgeWidth = format.edge === null ? null : clipLengthPixels(format.edge.unitCode, format.edge.width, resolution);
  return {
    text,
    font,
    fontSize: rounded(fontSize * scale, 10),
    fontStyle: fontStyleOf(face),
    color: inkOf(face),
    align: ALIGN[align],
    lineHeight: Math.min(4, Math.max(0.5, rounded(linePitch(group, format, body, fontSize, perPoint) / fontSize, 1000))),
    letterSpacing: rounded(prevailing(over(spans.letterSpace, 0)) * perPoint * scale, 100),
    vertical,
    edge: format.edge === null || edgeWidth === null || !(edgeWidth > 0) ? null : { width: rounded(edgeWidth * scale, 100), color: colorOf(format.edge.color) },
    ranges: ranges.slice(0, DIALOGUE_SPAN_LIMIT),
    rubies: rubies.slice(0, DIALOGUE_SPAN_LIMIT),
    lineShift: body.lineShift,
  };
}
