/**
 * `.clip` 글자 묶음의 서식(글자 색·굵기·정렬·줄 간격과 구간 서식)을 푼다. 레코드의 뜻과 근거는 설계 문서 3.8절에 있다.
 *
 * - 기본값은 값 하나짜리 레코드에, 구간 서식은 종류마다 레코드 하나에 있다.
 * - 구간 레코드는 `i32le 구간 수` 뒤에 구간마다 `i32le 시작, i32le 길이, i32le 크기`와 값이 온다. 크기는 CSP가 메모리에 두는 크기라서
 *   저장된 바이트 수와 다를 수 있다. 값의 끝은 값의 구조로 찾고, 크기는 값이 있는지(0이 아닌지)만 본다.
 */

import type { ClipRgb } from "./chunked-sqlite-layer-color";
import type {
  ClipTextAlign,
  ClipTextEdge,
  ClipTextFontFace,
  ClipTextFormat,
  ClipTextLineSpace,
  ClipTextScale,
  ClipTextSpan,
} from "./chunked-sqlite-text-types";

const RECORD_FONT_SPANS = 11;
const RECORD_ALIGN_SPANS = 12;
const RECORD_LINE_SPACE_SPANS = 13;
const RECORD_LETTER_SPACE_SPANS = 14;
const RECORD_UNDERLINE_SPANS = 16;
const RECORD_OUTLINE_SPANS = 18;
const RECORD_RUBY_SPANS = 19;
const RECORD_STRIKEOUT_SPANS = 20;
const RECORD_SCALE_SPANS = 26;
const RECORD_HORIZONTAL_IN_VERTICAL_SPANS = 28;
const RECORD_BASE_FONT = 31;
const RECORD_FONT_STYLE = 33;
const RECORD_COLOR = 34;
const RECORD_ALIGN = 35;
const RECORD_LINE_GAP = 37;
const RECORD_EDGE = 56;
const RECORD_FONT_LIST = 57;

/** 글꼴 스타일(레코드 33)의 비트. 세로쓰기(0x10)는 글자의 자리와 함께 `ClipTextLayout`이 다룬다. */
const FONT_STYLE = { bold: 0x1, italic: 0x2, underline: 0x4, strikeout: 0x8 } as const;
/** 글꼴 구간의 표지. */
const FONT_SPAN = { bold: 0x1, italic: 0x2, ownColor: 0x100, percentSize: 0x200, baseSize: 0x400, baseName: 0x800 } as const;

const SPAN_COUNT_BYTES = 4;
const SPAN_HEADER_BYTES = 12;
const FONT_SPAN_FIXED_BYTES = 18;
const RUBY_FIXED_BYTES = 14;
const LINE_SPACE_BYTES = 18;
/** 테두리 레코드의 길이. 짧은 쪽에는 단위 번호가 없고 단위는 픽셀이다. */
const EDGE_BYTES = { withoutUnit: 20, withUnit: 24 } as const;

/** 묶음 하나의 서식 레코드에서 값을 찾는 길. 같은 ID가 되풀이되면 처음 것이다. */
export interface ClipTextRecordSource {
  /** 레코드의 바이트. 없으면 undefined. */
  payload(id: number): Uint8Array | undefined;
  /** 길이가 정해진 레코드. 없으면 null이고, 길이가 다르면 알리고 null이다. */
  fixed(id: number, byteLength: number): DataView | null;
}

export interface ClipTextFormatResult {
  readonly format: ClipTextFormat;
  readonly fontName: string | null;
  readonly fontPostScriptName: string | null;
  /** 읽은 구간 수. 문서 전체의 한도에 센다. */
  readonly spanCount: number;
  /** 구조가 맞지 않아 풀지 않은 레코드의 ID. */
  readonly malformed: readonly number[];
  /** 구간 수 한도를 넘어 나머지 구간을 읽지 않았는지. */
  readonly spansExceeded: boolean;
}

const UTF8 = new TextDecoder("utf-8");
const UTF16 = new TextDecoder("utf-16le");

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function bytesOf(view: DataView, start: number, end: number): Uint8Array {
  return new Uint8Array(view.buffer, view.byteOffset + start, end - start);
}

interface ClipTextFont {
  readonly name: string;
  readonly postScriptName: string;
}

/**
 * 레코드 57: 묶음이 쓰는 글꼴의 목록. `i16le 개수` 뒤에 글꼴마다 `i16le 길이, UTF-8 이름, i16le 길이, PostScript 이름`이 온다. 이름순이라서 첫
 * 글꼴이 묶음의 기본 글꼴이라는 뜻은 아니다. 길이가 레코드 밖을 가리키면 null.
 */
function parseFontList(payload: Uint8Array): readonly ClipTextFont[] | null {
  if (payload.byteLength < 2) return null;
  const view = viewOf(payload);
  const fonts: ClipTextFont[] = [];
  let at = 2;
  const text = (): string | null => {
    if (at + 2 > view.byteLength) return null;
    const end = at + 2 + view.getUint16(at, true);
    if (end > view.byteLength) return null;
    const decoded = UTF8.decode(payload.subarray(at + 2, end));
    at = end;
    return decoded;
  };
  for (let count = view.getInt16(0, true); count > 0; count -= 1) {
    const name = text();
    const postScriptName = name === null ? null : text();
    if (name === null || postScriptName === null) return null;
    fonts.push({ name, postScriptName });
  }
  return fonts;
}

/** 구간 값 하나를 푼다. `at`에서 시작하는 값과 그 끝의 위치를 돌려주고, 바이트가 모자라거나 값이 유한하지 않으면 null이다. */
type SpanValueReader<T> = (view: DataView, at: number) => { readonly value: T; readonly end: number } | null;

const readFlag: SpanValueReader<boolean> = (view, at) => (at + 2 > view.byteLength ? null : { value: view.getInt16(at, true) !== 0, end: at + 2 });

const readNumber: SpanValueReader<number> = (view, at) => {
  if (at + 8 > view.byteLength) return null;
  const value = view.getFloat64(at, true);
  return Number.isFinite(value) ? { value, end: at + 8 } : null;
};

function clipTextAlign(code: number): ClipTextAlign {
  return code === 1 ? "end" : code === 2 ? "center" : "start";
}

const readAlign: SpanValueReader<ClipTextAlign> = (view, at) => (at + 2 > view.byteLength ? null : { value: clipTextAlign(view.getInt16(at, true)), end: at + 2 });

const readLineSpace: SpanValueReader<ClipTextLineSpace> = (view, at) => {
  if (at + LINE_SPACE_BYTES > view.byteLength) return null;
  const gapPt = view.getFloat64(at + 2, true);
  const percent = view.getFloat64(at + 10, true);
  if (!Number.isFinite(gapPt) || !Number.isFinite(percent)) return null;
  return { value: { mode: view.getInt16(at, true) === 1 ? "percent" : "gap", gapPt, percent }, end: at + LINE_SPACE_BYTES };
};

const readScale: SpanValueReader<ClipTextScale> = (view, at) => {
  const horizontal = readNumber(view, at);
  const vertical = readNumber(view, at + 8);
  if (horizontal === null || vertical === null) return null;
  return { value: { horizontal: horizontal.value / 100, vertical: vertical.value / 100 }, end: vertical.end };
};

/** 루비: `i16le`가 일곱 개 온 뒤 읽는 글자와 루비 글꼴 이름이 UTF-16으로 이어진다. 여섯째와 일곱째 수가 두 글자열의 길이다. */
const readRuby: SpanValueReader<string> = (view, at) => {
  if (at + RUBY_FIXED_BYTES > view.byteLength) return null;
  const readingEnd = at + RUBY_FIXED_BYTES + Math.max(0, view.getInt16(at + 10, true)) * 2;
  const end = readingEnd + Math.max(0, view.getInt16(at + 12, true)) * 2;
  if (end > view.byteLength) return null;
  return { value: UTF16.decode(bytesOf(view, at + RUBY_FIXED_BYTES, readingEnd)), end };
};

/** 글꼴 구간: `u16le 표지, u16le × 3 색, f64le 크기, i16le 이름 길이`와 UTF-16 이름. */
function fontFaceReader(baseSizePt: number | null, baseName: string | null): SpanValueReader<ClipTextFontFace> {
  return (view, at) => {
    if (at + FONT_SPAN_FIXED_BYTES > view.byteLength) return null;
    const end = at + FONT_SPAN_FIXED_BYTES + Math.max(0, view.getInt16(at + 16, true)) * 2;
    const size = view.getFloat64(at + 8, true);
    if (end > view.byteLength || !Number.isFinite(size)) return null;
    const flags = view.getUint16(at, true);
    const name = (flags & FONT_SPAN.baseName) === 0 ? UTF16.decode(bytesOf(view, at + FONT_SPAN_FIXED_BYTES, end)) : "";
    const ownSize = size !== 0 && (flags & FONT_SPAN.baseSize) === 0;
    const sizePt = (flags & FONT_SPAN.percentSize) === 0 ? size : baseSizePt === null ? null : baseSizePt * (size / 100);
    return {
      value: {
        bold: (flags & FONT_SPAN.bold) !== 0,
        italic: (flags & FONT_SPAN.italic) !== 0,
        // 색은 채널마다 16비트다. 다른 색과 같이 윗바이트를 쓴다.
        color: (flags & FONT_SPAN.ownColor) === 0 ? null : { r: view.getUint8(at + 3), g: view.getUint8(at + 5), b: view.getUint8(at + 7) },
        sizePt: ownSize && sizePt !== baseSizePt ? sizePt : null,
        name: name === "" || name === baseName ? null : name,
      },
      end,
    };
  };
}

/** 구간 레코드를 읽는 일의 공용 상태: 남은 구간 수와 풀지 못한 레코드. */
interface SpanBudget {
  left: number;
  exceeded: boolean;
  readonly malformed: number[];
}

/**
 * 구간 레코드 하나를 푼다. 길이가 0인 레코드는 구간이 없다는 뜻이다. 값이 없는 구간(크기 0)과 글자를 덮지 않는 구간은 뺀다. 구조가 맞지
 * 않으면 어디부터 틀렸는지 알 수 없으므로 그 레코드의 구간을 모두 버린다.
 */
function readSpans<T>(source: ClipTextRecordSource, id: number, budget: SpanBudget, readValue: SpanValueReader<T>): readonly ClipTextSpan<T>[] {
  const payload = source.payload(id);
  if (payload === undefined || payload.byteLength === 0) return [];
  const view = viewOf(payload);
  const reject = (): readonly ClipTextSpan<T>[] => {
    budget.malformed.push(id);
    return [];
  };
  if (view.byteLength < SPAN_COUNT_BYTES) return reject();
  const spans: ClipTextSpan<T>[] = [];
  let at = SPAN_COUNT_BYTES;
  for (let count = view.getInt32(0, true); count > 0; count -= 1) {
    if (at + SPAN_HEADER_BYTES > view.byteLength) return reject();
    const start = view.getInt32(at, true);
    const length = view.getInt32(at + 4, true);
    const size = view.getInt32(at + 8, true);
    at += SPAN_HEADER_BYTES;
    if (start < 0 || length < 0 || size < 0) return reject();
    if (size === 0) continue;
    const read = readValue(view, at);
    if (read === null) return reject();
    at = read.end;
    if (length === 0) continue;
    if (budget.left === 0) {
      budget.exceeded = true;
      return spans;
    }
    budget.left -= 1;
    spans.push({ start, end: start + length, value: read.value });
  }
  return spans;
}

/** 글자 색(레코드 34)과 테두리 색은 채널마다 32비트다. 윗바이트를 쓴다. */
function wideColor(view: DataView, at: number): ClipRgb {
  return { r: view.getUint8(at + 3), g: view.getUint8(at + 7), b: view.getUint8(at + 11) };
}

/** 레코드 56: `u32le 켬, u32le 두께 × 1000`, 단위 번호(긴 쪽에만), 색. */
function parseEdge(source: ClipTextRecordSource): ClipTextEdge | null {
  const hasUnit = source.payload(RECORD_EDGE)?.byteLength === EDGE_BYTES.withUnit;
  const edge = source.fixed(RECORD_EDGE, hasUnit ? EDGE_BYTES.withUnit : EDGE_BYTES.withoutUnit);
  if (edge === null || edge.getUint32(0, true) === 0) return null;
  return { width: edge.getUint32(4, true) / 1000, unitCode: hasUnit ? edge.getUint32(8, true) : 0, color: wideColor(edge, hasUnit ? 12 : 8) };
}

/**
 * 묶음 하나의 서식을 푼다.
 *
 * @param fontSizePt 묶음의 글자 크기(레코드 32). 구간의 크기가 이 크기의 백분율로 저장되기도 한다.
 * @param maxSpans 묶음 하나에서 읽는 구간 수의 한도(모든 종류를 더해서).
 */
export function parseClipTextFormat(source: ClipTextRecordSource, fontSizePt: number | null, maxSpans: number): ClipTextFormatResult {
  const budget: SpanBudget = { left: maxSpans, exceeded: false, malformed: [] };
  const listPayload = source.payload(RECORD_FONT_LIST);
  const fonts = listPayload === undefined ? [] : parseFontList(listPayload);
  if (fonts === null) budget.malformed.push(RECORD_FONT_LIST);
  const basePayload = source.payload(RECORD_BASE_FONT);
  const baseName = basePayload === undefined ? "" : UTF8.decode(basePayload);
  const font = baseName === "" ? fonts?.[0] : fonts?.find((entry) => entry.name === baseName);
  const fontName = baseName === "" ? (font?.name ?? null) : baseName;

  const style = source.fixed(RECORD_FONT_STYLE, 4)?.getUint32(0, true) ?? 0;
  const color = source.fixed(RECORD_COLOR, 12);
  const spans = <T>(id: number, readValue: SpanValueReader<T>): readonly ClipTextSpan<T>[] => readSpans(source, id, budget, readValue);
  const format: ClipTextFormat = {
    bold: (style & FONT_STYLE.bold) !== 0,
    italic: (style & FONT_STYLE.italic) !== 0,
    underline: (style & FONT_STYLE.underline) !== 0,
    strikeout: (style & FONT_STYLE.strikeout) !== 0,
    color: color === null ? null : wideColor(color, 0),
    align: clipTextAlign(source.fixed(RECORD_ALIGN, 4)?.getUint32(0, true) ?? 0),
    lineSpace: { mode: "gap", gapPt: (source.fixed(RECORD_LINE_GAP, 4)?.getUint32(0, true) ?? 0) / 100, percent: 100 },
    edge: parseEdge(source),
    spans: {
      font: spans(RECORD_FONT_SPANS, fontFaceReader(fontSizePt, fontName)),
      align: spans(RECORD_ALIGN_SPANS, readAlign),
      lineSpace: spans(RECORD_LINE_SPACE_SPANS, readLineSpace),
      letterSpace: spans(RECORD_LETTER_SPACE_SPANS, readNumber),
      scale: spans(RECORD_SCALE_SPANS, readScale),
      underline: spans(RECORD_UNDERLINE_SPANS, readFlag),
      strikeout: spans(RECORD_STRIKEOUT_SPANS, readFlag),
      outline: spans(RECORD_OUTLINE_SPANS, readFlag),
      horizontalInVertical: spans(RECORD_HORIZONTAL_IN_VERTICAL_SPANS, readFlag),
      ruby: spans(RECORD_RUBY_SPANS, readRuby),
    },
  };
  return {
    format,
    fontName,
    fontPostScriptName: font?.postScriptName ?? null,
    spanCount: maxSpans - budget.left,
    malformed: budget.malformed,
    spansExceeded: budget.exceeded,
  };
}
