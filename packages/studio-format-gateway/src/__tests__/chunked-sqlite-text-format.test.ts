import { describe, expect, it } from "vitest";

import {
  concatBytes,
  encodeFontList,
  encodeFontSpan,
  encodeRubySpan,
  encodeTextRecords,
  encodeTextSpans,
  f64le,
  i32le,
  u16le,
  u32le,
  utf8,
  type TextRecordSpec,
} from "../../../../tests/corpus/formats/chunked-sqlite-text-fixtures";
import { CLIP_TEXT_LIMITS, parseClipTextLayer, type ClipTextLimits } from "../chunked-sqlite-text";

import type { ClipTextFormat, ClipTextGroup } from "../chunked-sqlite-text-types";

/** 서식 레코드만 바꿔 가며 묶음 하나를 푼다. */
function parse(records: readonly TextRecordSpec[], limits: ClipTextLimits = CLIP_TEXT_LIMITS): { group: ClipTextGroup; format: ClipTextFormat; issues: string[]; spanCount: number } {
  const result = parseClipTextLayer({ string: utf8("0123456789"), attributes: encodeTextRecords(records), stringArray: null, attributesArray: null }, limits);
  const group = result.content.groups[0];
  if (!group?.format) throw new Error("서식을 읽지 못했다");
  return { group, format: group.format, issues: result.issues.map((issue) => `${issue.code}: ${issue.message}`), spanCount: result.spanCount };
}

const BASE_SIZE: TextRecordSpec = { id: 32, payload: u32le(1250) };
/** 채널마다 32비트인 색. 윗바이트만 8비트 값이고 나머지 비트는 버려진다. */
const wide = (value: number): number => ((value << 24) | 0x00ab_cdef) >>> 0;
const fonts = (...spans: Parameters<typeof encodeFontSpan>[0][]): TextRecordSpec => ({
  id: 11,
  payload: encodeTextSpans(spans.map((span, index) => ({ start: index, length: 1, value: encodeFontSpan(span) }))),
});

describe("글자 묶음의 기본 서식", () => {
  it.each([
    { bits: 0x1, name: "굵게", expected: { bold: true, italic: false, underline: false, strikeout: false } },
    { bits: 0x2, name: "기울임", expected: { bold: false, italic: true, underline: false, strikeout: false } },
    { bits: 0x4, name: "밑줄", expected: { bold: false, italic: false, underline: true, strikeout: false } },
    { bits: 0x8, name: "취소선", expected: { bold: false, italic: false, underline: false, strikeout: true } },
    { bits: 0x10, name: "세로쓰기뿐", expected: { bold: false, italic: false, underline: false, strikeout: false } },
  ])("레코드 33의 비트 $bits는 $name이다", ({ bits, expected }) => {
    const { format, group } = parse([{ id: 33, payload: u32le(bits) }]);
    expect(format).toMatchObject(expected);
    expect(group.layout?.vertical).toBe(bits === 0x10);
  });

  it("글자 색(레코드 34)은 32비트 채널의 윗바이트이고, 없으면 null이다", () => {
    expect(parse([{ id: 34, payload: u32le(wide(255), wide(128), wide(3)) }]).format.color).toEqual({ r: 255, g: 128, b: 3 });
    expect(parse([BASE_SIZE]).format.color).toBeNull();
  });

  it.each([
    { code: 0, expected: "start" },
    { code: 1, expected: "end" },
    { code: 2, expected: "center" },
    { code: 3, expected: "start" },
  ])("기본 정렬(레코드 35) $code은 $expected이다", ({ code, expected }) => {
    expect(parse([{ id: 35, payload: u32le(code) }]).format.align).toBe(expected);
  });

  it("기본 줄 간격(레코드 37)은 1/100 pt를 줄 높이에 더하는 값이다", () => {
    expect(parse([{ id: 37, payload: u32le(79) }]).format.lineSpace).toEqual({ mode: "gap", gapPt: 0.79, percent: 100 });
  });

  it("글자 테두리(레코드 56)는 켜졌을 때만 두께·단위·색을 싣는다", () => {
    const color = [wide(10), wide(20), wide(30)] as const;
    expect(parse([{ id: 56, payload: u32le(1, 2500, ...color) }]).format.edge).toEqual({ width: 2.5, unitCode: 0, color: { r: 10, g: 20, b: 30 } });
    expect(parse([{ id: 56, payload: u32le(1, 500, 2, ...color) }]).format.edge).toEqual({ width: 0.5, unitCode: 2, color: { r: 10, g: 20, b: 30 } });
    expect(parse([{ id: 56, payload: u32le(0, 2500, ...color) }]).format.edge).toBeNull();
    const wrong = parse([{ id: 56, payload: u32le(1, 2500) }]);
    expect(wrong.format.edge).toBeNull();
    expect(wrong.issues).toEqual(["clip-text-record-length-unexpected: 묶음 1: 레코드 56의 길이가 20바이트가 아니라 8바이트라서 풀지 않았다"]);
  });

  it("같은 레코드를 자리와 서식에서 함께 써도 길이 진단은 하나다", () => {
    expect(parse([{ id: 33, payload: u32le(1, 2) }]).issues).toEqual(["clip-text-record-length-unexpected: 묶음 1: 레코드 33의 길이가 4바이트가 아니라 8바이트라서 풀지 않았다"]);
  });
});

describe("기본 글꼴의 이름", () => {
  const list = { id: 57, payload: encodeFontList([{ name: "Alpha", postScriptName: "Alpha-PS" }, { name: "나눔", postScriptName: "Nanum-PS" }]) };

  it("목록(레코드 57)은 이름순이므로 기본 글꼴은 레코드 31에서 읽고, PostScript 이름은 목록에서 찾는다", () => {
    expect(parse([{ id: 31, payload: utf8("나눔") }, list]).group).toMatchObject({ fontName: "나눔", fontPostScriptName: "Nanum-PS" });
    expect(parse([{ id: 31, payload: utf8("없는 글꼴") }, list]).group).toMatchObject({ fontName: "없는 글꼴", fontPostScriptName: null });
  });

  it("레코드 31이 없거나 비었으면 목록의 첫 글꼴이다", () => {
    expect(parse([list]).group).toMatchObject({ fontName: "Alpha", fontPostScriptName: "Alpha-PS" });
    expect(parse([{ id: 31, payload: new Uint8Array(0) }, list]).group).toMatchObject({ fontName: "Alpha", fontPostScriptName: "Alpha-PS" });
  });

  it("빈 목록은 형식 오류가 아니다", () => {
    const { group, issues } = parse([{ id: 57, payload: encodeFontList([]) }]);
    expect(group).toMatchObject({ fontName: null, fontPostScriptName: null });
    expect(issues).toEqual([]);
    expect(parse([{ id: 31, payload: utf8("나눔") }, { id: 57, payload: encodeFontList([]) }]).group).toMatchObject({ fontName: "나눔", fontPostScriptName: null });
  });

  it("목록의 둘째 글꼴이 잘렸으면 목록을 쓰지 않고 알리되 레코드 31의 이름은 남는다", () => {
    const { group, issues } = parse([{ id: 31, payload: utf8("나눔") }, { id: 57, payload: list.payload.subarray(0, list.payload.byteLength - 1) }]);
    expect(group).toMatchObject({ fontName: "나눔", fontPostScriptName: null });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("레코드 57의 안쪽 구조가");
  });
});

describe("글꼴 구간", () => {
  const face = (span: Parameters<typeof encodeFontSpan>[0], base: readonly TextRecordSpec[] = [BASE_SIZE, { id: 31, payload: utf8("기본") }]) => parse([...base, fonts(span)]).format.spans.font[0]?.value;
  const plain = { bold: false, italic: false, color: null, sizePt: null, name: null };

  it("표지가 굵게·기울임·색·크기 단위를 정한다", () => {
    expect(face({ flags: 0 })).toEqual(plain);
    expect(face({ flags: 0x1 })).toEqual({ ...plain, bold: true });
    expect(face({ flags: 0x2 })).toEqual({ ...plain, italic: true });
    expect(face({ flags: 0x100, color: [0xff12, 0x8034, 0x0356] })).toEqual({ ...plain, color: { r: 0xff, g: 0x80, b: 0x03 } });
    expect(face({ flags: 0, color: [0xffff, 0xffff, 0xffff] })).toEqual(plain);
    expect(face({ flags: 0x200, size: 80 })).toEqual({ ...plain, sizePt: 10 });
    expect(face({ flags: 0, size: 20 })).toEqual({ ...plain, sizePt: 20 });
  });

  it("묶음의 크기와 같거나 크기를 쓰지 않는 구간은 크기가 null이다", () => {
    expect(face({ flags: 0x200, size: 100 })).toEqual(plain);
    expect(face({ flags: 0, size: 12.5 })).toEqual(plain);
    expect(face({ flags: 0x200, size: 0 })).toEqual(plain);
    expect(face({ flags: 0x400, size: 20 })).toEqual(plain);
    expect(face({ flags: 0x600, size: 80 })).toEqual(plain);
  });

  it("소수점이 남는 크기도 100%면 묶음의 크기와 같다", () => {
    for (const centipoints of [435, 1234, 1110, 729, 1467]) expect(face({ flags: 0x200, size: 100 }, [{ id: 32, payload: u32le(centipoints) }])).toEqual(plain);
  });

  it("묶음의 크기를 모르면 백분율 크기는 null이고 pt 크기는 그대로다", () => {
    expect(face({ flags: 0x200, size: 80 }, [])).toEqual(plain);
    expect(face({ flags: 0, size: 20 }, [])).toEqual({ ...plain, sizePt: 20 });
  });

  it("글꼴 이름은 UTF-16이고, 비었거나 기본 글꼴과 같거나 쓰지 않는 표지면 null이다", () => {
    expect(face({ flags: 0, name: "다른 글꼴" })).toEqual({ ...plain, name: "다른 글꼴" });
    expect(face({ flags: 0, name: "기본" })).toEqual(plain);
    expect(face({ flags: 0x800, name: "다른 글꼴" })).toEqual(plain);
  });

  it("이름의 길이가 다른 구간이 이어져도 다음 구간을 제자리에서 읽는다", () => {
    const { format, issues, spanCount } = parse([BASE_SIZE, fonts({ flags: 0x1, name: "가나다" }, { flags: 0x2 }, { flags: 0x3, size: 8, name: "Z" })]);
    expect(format.spans.font).toEqual([
      { start: 0, end: 1, value: { ...plain, bold: true, name: "가나다" } },
      { start: 1, end: 2, value: { ...plain, italic: true } },
      { start: 2, end: 3, value: { bold: true, italic: true, color: null, sizePt: 8, name: "Z" } },
    ]);
    expect(issues).toEqual([]);
    expect(spanCount).toBe(3);
  });

  it("크기 칸은 저장된 바이트 수가 아니므로 값의 구조로 다음 구간을 찾는다", () => {
    const value = encodeFontSpan({ flags: 0x1, name: "가" });
    const payload = encodeTextSpans([
      { start: 0, length: 4, value, size: value.byteLength + 8 },
      { start: 4, length: 6, value: encodeFontSpan({ flags: 0x2 }), size: 26 },
    ]);
    expect(parse([{ id: 11, payload }]).format.spans.font.map((span) => [span.start, span.end, span.value.bold, span.value.italic])).toEqual([
      [0, 4, true, false],
      [4, 10, false, true],
    ]);
  });
});

describe("나머지 구간 서식", () => {
  const spans = (id: number, ...values: Uint8Array[]): TextRecordSpec => ({ id, payload: encodeTextSpans(values.map((value, index) => ({ start: index * 2, length: 2, value }))) });

  it("정렬·줄 간격·자간·글자 비율을 읽는다", () => {
    const { format, issues, spanCount } = parse([
      spans(12, u16le(0), u16le(1), u16le(2)),
      spans(13, concatBytes(u16le(0), f64le(1.5, 100)), concatBytes(u16le(1), f64le(0.25, 120))),
      spans(14, f64le(-0.5)),
      spans(26, f64le(102, 98)),
    ]);
    expect(format.spans.align.map((span) => span.value)).toEqual(["start", "end", "center"]);
    expect(format.spans.lineSpace).toEqual([
      { start: 0, end: 2, value: { mode: "gap", gapPt: 1.5, percent: 100 } },
      { start: 2, end: 4, value: { mode: "percent", gapPt: 0.25, percent: 120 } },
    ]);
    expect(format.spans.letterSpace).toEqual([{ start: 0, end: 2, value: -0.5 }]);
    expect(format.spans.scale).toEqual([{ start: 0, end: 2, value: { horizontal: 1.02, vertical: 0.98 } }]);
    expect(issues).toEqual([]);
    expect(spanCount).toBe(7);
  });

  it.each([
    { id: 16, key: "underline" },
    { id: 18, key: "outline" },
    { id: 20, key: "strikeout" },
    { id: 28, key: "horizontalInVertical" },
  ] as const)("레코드 $id은 구간마다 켜고 끄는 $key다", ({ id, key }) => {
    const { format } = parse([spans(id, u16le(1), u16le(0), u16le(0xffff))]);
    expect(format.spans[key].map((span) => span.value)).toEqual([true, false, true]);
    for (const other of ["underline", "outline", "strikeout", "horizontalInVertical"] as const) if (other !== key) expect(format.spans[other]).toEqual([]);
  });

  it("루비는 읽는 글자만 싣고, 루비 글꼴 이름 뒤의 다음 구간을 제자리에서 읽는다", () => {
    const { format, issues } = parse([spans(19, encodeRubySpan("かな", "Ruby Font"), encodeRubySpan("よみ"))]);
    expect(format.spans.ruby).toEqual([
      { start: 0, end: 2, value: "かな" },
      { start: 2, end: 4, value: "よみ" },
    ]);
    expect(issues).toEqual([]);
  });
});

describe("구간 레코드의 구조", () => {
  const good = { start: 0, length: 2, value: u16le(2) };
  const aligns = (payload: Uint8Array) => parse([{ id: 12, payload }, { id: 16, payload: encodeTextSpans([{ start: 0, length: 1, value: u16le(1) }]) }]);

  it("빈 레코드와 0개 이하의 구간 수는 구간이 없다는 뜻이다", () => {
    for (const payload of [new Uint8Array(0), i32le(0), i32le(-1), encodeTextSpans([])]) {
      expect(aligns(payload).format.spans.align).toEqual([]);
      expect(aligns(payload).issues).toEqual([]);
    }
  });

  it("값이 없는 구간(크기 0)과 글자를 덮지 않는 구간은 빼고 다음 구간을 읽는다", () => {
    const { format, issues } = aligns(encodeTextSpans([{ start: 0, length: 3, value: new Uint8Array(0) }, { start: 3, length: 0, value: u16le(1) }, { start: 3, length: 4, value: u16le(2) }]));
    expect(format.spans.align).toEqual([{ start: 3, end: 7, value: "center" }]);
    expect(issues).toEqual([]);
  });

  it.each([
    { name: "구간 수가 잘린 레코드", payload: Uint8Array.of(1, 0, 0) },
    { name: "구간 머리가 잘린 레코드", payload: concatBytes(i32le(1), i32le(0, 2)) },
    { name: "구간 값이 잘린 레코드", payload: encodeTextSpans([good]).subarray(0, 17) },
    { name: "둘째 구간이 없는 레코드", payload: concatBytes(i32le(2), encodeTextSpans([good]).subarray(4)) },
    { name: "음수 시작", payload: encodeTextSpans([good, { ...good, start: -1 }]) },
    { name: "음수 길이", payload: encodeTextSpans([good, { ...good, length: -1 }]) },
    { name: "음수 크기", payload: encodeTextSpans([good, { ...good, size: -1 }]) },
  ])("$name는 그 레코드의 구간을 모두 버리고 알리며, 다른 레코드는 그대로 읽는다", ({ payload }) => {
    const { format, issues } = aligns(payload);
    expect(format.spans.align).toEqual([]);
    expect(format.spans.underline).toEqual([{ start: 0, end: 1, value: true }]);
    expect(issues).toEqual([`clip-text-record-length-unexpected: 묶음 1: 레코드 12의 안쪽 구조가 레코드 길이 ${payload.byteLength}바이트와 맞지 않아 풀지 않았다`]);
  });

  it.each([
    { id: 11, name: "글꼴 크기", value: encodeFontSpan({ flags: 0, size: Number.NaN }) },
    { id: 11, name: "잘린 글꼴 구간", value: encodeFontSpan({ flags: 0 }).subarray(0, 17) },
    { id: 16, name: "잘린 밑줄 표지", value: Uint8Array.of(1) },
    { id: 11, name: "글꼴 이름의 길이", value: encodeFontSpan({ flags: 0, name: "가나" }).subarray(0, 20) },
    { id: 13, name: "줄 간격", value: concatBytes(u16le(0), f64le(Number.POSITIVE_INFINITY, 100)) },
    { id: 13, name: "줄 간격의 퍼센트", value: concatBytes(u16le(0), f64le(1, Number.NaN)) },
    { id: 14, name: "자간", value: f64le(Number.NaN) },
    { id: 26, name: "세로 비율", value: f64le(100, Number.NaN) },
    { id: 26, name: "잘린 세로 비율", value: f64le(100) },
    { id: 19, name: "루비의 길이", value: encodeRubySpan("よみ", "Font").subarray(0, 24) },
  ])("레코드 $id의 $name를 읽을 수 없으면 그 레코드를 버리고 알린다", ({ id, value }) => {
    const { format, issues, spanCount } = parse([{ id, payload: encodeTextSpans([{ start: 0, length: 1, value }]) }]);
    expect(Object.values(format.spans).every((list) => list.length === 0)).toBe(true);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain(`레코드 ${id}의 안쪽 구조가`);
    expect(spanCount).toBe(0);
  });

  it("음수 이름 길이는 이름이 없는 것으로 읽는다", () => {
    const value = concatBytes(encodeFontSpan({ flags: 0x1 }).subarray(0, 16), u16le(-3));
    expect(parse([{ id: 11, payload: encodeTextSpans([{ start: 0, length: 1, value }]) }]).format.spans.font[0]?.value).toMatchObject({ bold: true, name: null });
    const ruby = u16le(0, 0, 0, 0, 0, -1, -1);
    expect(parse([{ id: 19, payload: encodeTextSpans([{ start: 0, length: 1, value: ruby }]) }]).format.spans.ruby).toEqual([{ start: 0, end: 1, value: "" }]);
  });

  it("구간 수 한도는 종류를 모두 더해 세고, 꼭 맞으면 알리지 않는다", () => {
    const records: readonly TextRecordSpec[] = [
      { id: 12, payload: encodeTextSpans([good, { ...good, start: 2 }]) },
      { id: 16, payload: encodeTextSpans([good, { ...good, start: 2 }]) },
    ];
    const count = (limit: number) => {
      const { format, issues, spanCount } = parse(records, { ...CLIP_TEXT_LIMITS, maxSpansPerGroup: limit });
      return [format.spans.align.length, format.spans.underline.length, spanCount, issues];
    };
    expect(count(4)).toEqual([2, 2, 4, []]);
    expect(count(3)).toEqual([2, 1, 3, ["clip-text-spans-exceeded: 묶음 1: 구간 서식이 3개를 넘어 나머지는 읽지 않았다"]]);
    expect(count(0)).toEqual([0, 0, 0, ["clip-text-spans-exceeded: 묶음 1: 구간 서식이 0개를 넘어 나머지는 읽지 않았다"]]);
  });
});
