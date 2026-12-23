/** 글자 묶음의 서식 → Studio 글자의 서식. 해상도 72dpi, 배율 1에서는 1pt가 페이지의 1px이다. */
import { describe, expect, it } from "vitest";
import type { ClipTextFontFace, ClipTextFormat, ClipTextGroup, ClipTextSpans } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-text-types";
import { clipTextFormat, clipTextGroup, clipTextLayout } from "./clip-convert-test-kit";
import { clipHexColor } from "./clip-element-meta";
import { CLIP_LETTERING_NOTE, clipLettering, type ClipLettering, type ClipLetteringContext } from "./clip-text-format";

const CONTEXT: ClipLetteringContext = { resolution: 72, scale: 1, colorOf: clipHexColor };

interface Read {
  readonly lettering: ClipLettering;
  readonly notes: readonly string[];
}

function read(text: string, overrides: Partial<ClipTextGroup> = {}, context: Partial<ClipLetteringContext> = {}): Read {
  const notes = new Set<string>();
  const lettering = clipLettering(clipTextGroup(text, overrides), { ...CONTEXT, ...context }, notes);
  if (lettering === null) throw new Error("보이는 글자가 있어야 한다");
  return { lettering, notes: [...notes] };
}

const formatted = (spans: Partial<ClipTextSpans>, format: Partial<Omit<ClipTextFormat, "spans">> = {}): Partial<ClipTextGroup> => ({ format: clipTextFormat({ ...format, spans }) });
const PLAIN_FACE: ClipTextFontFace = { bold: false, italic: false, color: null, sizePt: null, name: null };
const VERTICAL = { layout: clipTextLayout({ vertical: true }) };

describe("clipLettering: 본문", () => {
  it.each([
    { name: "줄바꿈을 하나로 맞추고 줄 끝의 공백은 남긴다", text: "첫 줄 \r\n둘째\r셋째", expected: "첫 줄 \n둘째\n셋째", lineShift: 0 },
    { name: "마지막 줄바꿈은 줄로 세지 않는다", text: "글\r\n", expected: "글", lineShift: 0 },
    { name: "앞의 빈 줄을 빼면 가운데가 아래로 옮겨 간다", text: "\r\n  \n글", expected: "글", lineShift: 1 },
    { name: "뒤의 빈 줄을 빼면 가운데가 위로 옮겨 간다", text: "글\n\n\n", expected: "글", lineShift: -1 },
    { name: "가운데의 빈 줄은 남긴다", text: "가\n\n나", expected: "가\n\n나", lineShift: 0 },
  ])("$name", ({ text, expected, lineShift }) => {
    expect(read(text).lettering).toMatchObject({ text: expected, lineShift });
  });

  it("보이는 글자가 없으면 null이다", () => {
    for (const text of ["", " \r\n\t", "\n\n"]) expect(clipLettering(clipTextGroup(text), CONTEXT, new Set())).toBeNull();
  });

  it("구간의 자리를 줄바꿈을 맞춘 글에 옮기고, 본문을 넘는 끝과 겹친 앞부분은 자른다", () => {
    const ruby = [
      { start: 5, end: 50, value: "라" },
      { start: 0, end: 1, value: "가" },
      { start: 3, end: 6, value: "나다" },
      { start: 0, end: 1, value: " " },
    ];
    // "가\r\n나다라": 3은 "나"의 자리이고, 고친 글에서는 2다.
    expect(read("가\r\n나다라", formatted({ ruby })).lettering.rubies).toEqual([
      { start: 0, end: 1, ruby: "가" },
      { start: 2, end: 5, ruby: "나다" },
    ]);
  });
});

describe("clipLettering: 편집기의 한도", () => {
  const each = <T>(count: number, valueAt: (index: number) => T) => Array.from({ length: count }, (_, index) => ({ start: index, end: index + 1, value: valueAt(index) }));

  it("루비에서 제어 문자를 빼고 80자까지만 적는다. 남는 글자가 없으면 적지 않는다", () => {
    const rubies = (value: string) => read("가나다", formatted({ ruby: [{ start: 0, end: 1, value }] })).lettering.rubies;
    expect(rubies(" か\nん\u0007じ ")).toEqual([{ start: 0, end: 1, ruby: "かんじ" }]);
    expect(rubies("\u0001 \n")).toEqual([]);
    expect(rubies("ｶﾞ ㄱ")[0]?.ruby).toBe("ｶﾞ ㄱ");
    expect(rubies("あ".repeat(100))[0]?.ruby).toBe("あ".repeat(80));
  });

  it("루비와 구간 서식은 편집기가 받는 64개까지만 가져오고 알린다", () => {
    const ruby = (count: number) => read("가".repeat(count), formatted({ ruby: each(count, () => "か") }));
    expect(ruby(64)).toMatchObject({ lettering: { rubies: { length: 64 } }, notes: [] });
    expect(ruby(65)).toMatchObject({ lettering: { rubies: { length: 64 } }, notes: [CLIP_LETTERING_NOTE.spans] });
    // 두 글자마다 하나가 굵다.
    const styled = (count: number) => read("가".repeat(count * 2 + 1), formatted({ font: each(count * 2, (index) => ({ ...PLAIN_FACE, bold: index % 2 === 0 })) }));
    expect(styled(64)).toMatchObject({ lettering: { fontStyle: "normal", ranges: { length: 64 } }, notes: [] });
    expect(styled(65)).toMatchObject({ lettering: { ranges: { length: 64 } }, notes: [CLIP_LETTERING_NOTE.spans] });
    expect(styled(65).lettering.ranges.at(-1)).toMatchObject({ start: 126, end: 127, fontStyle: "bold" });
  });
});

describe("clipLettering: 글꼴", () => {
  it("서식을 읽지 못한 묶음은 검은 보통 글자로 왼쪽에 맞춘다", () => {
    const { lettering, notes } = read("글", { format: null, layout: null, size: null });
    expect(lettering).toEqual({
      text: "글",
      font: "'나눔고딕', Pretendard, sans-serif",
      fontSize: 12,
      fontStyle: "normal",
      color: "#000000",
      align: "left",
      lineHeight: 1,
      letterSpacing: 0,
      vertical: false,
      edge: null,
      ranges: [],
      rubies: [],
      lineShift: 0,
    });
    expect(notes).toEqual([]);
  });

  it("글꼴 이름을 CSS 목록으로 적고, 이름이 없으면 알린다", () => {
    expect(read("글", { fontName: `가"나',다\\` }).lettering.font).toBe("'가 나  다', Pretendard, sans-serif");
    for (const fontName of [null, " ", "''"]) expect(read("글", { fontName })).toMatchObject({ lettering: { font: null }, notes: [CLIP_LETTERING_NOTE.font] });
  });

  it("크기는 해상도·배율·세로 비율을 곱하고, 적혀 있지 않으면 Studio의 기본 크기다", () => {
    expect(read("글", { fontSizePt: 10 }, { resolution: 144, scale: 0.25 }).lettering.fontSize).toBe(5);
    expect(read("글", { fontSizePt: 10, ...formatted({ scale: [{ start: 0, end: 1, value: { horizontal: 1, vertical: 0.98 } }] }) }).lettering.fontSize).toBe(9.8);
    expect(read("글", { fontSizePt: null }, { resolution: 144, scale: 0.25 }).lettering.fontSize).toBe(24);
    expect(read("글", { fontSizePt: 0.1 }, { scale: 0.5 }).lettering.fontSize).toBe(1);
  });

  it("보이는 글자를 가장 많이 덮는 서식을 쓰고, 한 줄이면 나머지를 구간 서식으로 적는다", () => {
    const font = [{ start: 0, end: 5, value: { bold: true, italic: true, color: { r: 255, g: 0, b: 0 }, sizePt: 20, name: null } }];
    const { lettering, notes } = read("가나다라 마바", formatted({ font }));
    expect(lettering).toMatchObject({ fontSize: 20, fontStyle: "bold italic", color: "#ff0000" });
    expect(lettering.ranges).toEqual([{ start: 5, end: 7, fontSize: 12, fontStyle: "normal", textColor: "#000000" }]);
    expect(notes).toEqual([]);
  });

  it("바탕 서식이 더 넓으면 구간 쪽을 구간 서식으로 적는다", () => {
    const font = [{ start: 1, end: 2, value: { ...PLAIN_FACE, bold: true } }];
    expect(read("가나다", formatted({ font }, { italic: true, color: { r: 0, g: 0, b: 255 } })).lettering).toMatchObject({
      fontStyle: "italic",
      color: "#0000ff",
      ranges: [{ start: 1, end: 2, fontSize: 12, fontStyle: "bold", textColor: "#0000ff" }],
    });
  });

  it.each([
    { name: "여러 줄", text: "가나\n다", overrides: {}, spans: {} },
    { name: "세로쓰기", text: "가나다", overrides: VERTICAL, spans: {} },
    { name: "읽는 소리가 달린 글", text: "가나다", overrides: {}, spans: { ruby: [{ start: 0, end: 1, value: "ㄱ" }] } },
  ])("$name에서는 구간 서식을 그리지 못하므로 알린다", ({ text, overrides, spans }) => {
    const font = [{ start: 0, end: 1, value: { ...PLAIN_FACE, bold: true } }];
    expect(read(text, { ...overrides, ...formatted({ font, ...spans }) })).toMatchObject({ lettering: { fontStyle: "normal", ranges: [] }, notes: [CLIP_LETTERING_NOTE.mixed] });
  });

  it("글꼴 이름은 구간 서식에 적을 수 없어 알리고, 보이지 않는 글자의 서식은 상관하지 않는다", () => {
    const other = { ...PLAIN_FACE, name: "바탕" };
    expect(read("가나다", formatted({ font: [{ start: 0, end: 1, value: other }] }))).toMatchObject({ lettering: { ranges: [] }, notes: [CLIP_LETTERING_NOTE.mixed] });
    expect(read("가나 \n", formatted({ font: [{ start: 2, end: 4, value: { ...other, sizePt: 40 } }] })).notes).toEqual([]);
    expect(read("가나다", formatted({ font: [{ start: 0, end: 3, value: other }] })).lettering.font).toBe("'바탕', Pretendard, sans-serif");
  });

  it("2% 안에서 다른 크기는 같은 크기로 본다", () => {
    const sized = (sizePt: number): Read => read("가나다\n라", { fontSizePt: 100, ...formatted({ font: [{ start: 0, end: 1, value: { ...PLAIN_FACE, sizePt } }] }) });
    expect(sized(101.9).notes).toEqual([]);
    expect(sized(103).notes).toEqual([CLIP_LETTERING_NOTE.mixed]);
  });

  it("색은 레이어가 보여 주는 색으로 바꾼다", () => {
    const { lettering } = read("글", { format: clipTextFormat({ edge: { width: 2, unitCode: 0, color: { r: 1, g: 2, b: 3 } } }) }, { colorOf: ({ r }) => `색${r}` });
    expect(lettering).toMatchObject({ color: "색0", edge: { width: 2, color: "색1" } });
  });
});

describe("clipLettering: 줄과 글자 사이", () => {
  // 줄 높이가 24인 글꼴로 쓴 크기 20의 세 줄. 그림의 높이는 (줄 수 - 1) × 간격 + 1.05 × 24다.
  const three = (height: number, spans: Partial<ClipTextSpans>, extra: Partial<ClipTextGroup> = {}): number =>
    read("가\n나\n다", { fontSizePt: 20, size: { width: 60, height }, ...formatted(spans), ...extra }).lettering.lineHeight;
  const gap = (gapPt: number) => ({ mode: "gap", gapPt, percent: 100 }) as const;
  const percent = (value: number) => ({ mode: "percent", gapPt: 0, percent: value }) as const;

  it("그려 둔 그림에서 글꼴의 줄 높이를 되구해 간격을 더하거나 곱한다", () => {
    expect(three(2 * 28 + 25.2, { lineSpace: [{ start: 0, end: 5, value: gap(4) }] })).toBe(1.4);
    expect(three(2 * 36 + 25.2, { lineSpace: [{ start: 0, end: 5, value: percent(150) }] })).toBe(1.8);
    expect(three(2 * 24 + 25.2, {})).toBe(1.2);
    // 144dpi에서는 1pt가 2px이다. 글자 40px, 줄 높이 48px, 더하는 간격 8px이다.
    const dense = read("가\n나\n다", { fontSizePt: 20, size: { width: 60, height: 2 * 56 + 50.4 }, ...formatted({ lineSpace: [{ start: 0, end: 5, value: gap(4) }] }) }, { resolution: 144 });
    expect(dense.lettering.lineHeight).toBe(1.4);
  });

  it("첫 줄의 값은 쓰지 않고, 더하는지 곱하는지는 첫 글자의 구간이 정한다", () => {
    const spans = { lineSpace: [{ start: 0, end: 1, value: gap(90) }, { start: 1, end: 3, value: gap(2) }, { start: 3, end: 5, value: gap(6) }] };
    expect(three(2 * 28 + 25.2, spans)).toBe(1.4);
    // 첫 글자가 비율이면 뒤의 구간은 비율(100%)만 쓴다.
    expect(three(2 * 24 + 25.2, { lineSpace: [{ start: 0, end: 2, value: percent(300) }, { start: 2, end: 5, value: gap(9) }] })).toBe(1.2);
  });

  it("세로쓰기는 그림의 폭으로 구한다", () => {
    expect(three(300, {}, { ...VERTICAL, size: { width: 2 * 24 + 25.2, height: 300 } })).toBe(1.2);
  });

  it("그림이 없거나 크기가 맞지 않으면 줄 높이가 글자 크기와 같다고 본다", () => {
    const lineSpace = [{ start: 0, end: 5, value: gap(4) }];
    for (const size of [null, { width: 60, height: 500 }, { width: 60, height: 20 }]) expect(three(0, { lineSpace }, { size })).toBe(1.2);
  });

  it("한 줄이어도 줄 높이를 구해 두고, 지나친 값은 한도에 맞춘다", () => {
    const one = (value: ReturnType<typeof gap> | ReturnType<typeof percent>): number =>
      read("가", { fontSizePt: 20, size: { width: 60, height: 25.2 }, ...formatted({ lineSpace: [{ start: 0, end: 1, value }] }) }).lettering.lineHeight;
    expect(one(gap(0))).toBe(1.2);
    expect(one(percent(150))).toBe(1.8);
    expect(one(percent(1))).toBe(0.5);
    expect(one(gap(500))).toBe(4);
  });

  it("글자 사이는 포인트에서 페이지 px로 바꾼다", () => {
    expect(read("가나", formatted({ letterSpace: [{ start: 0, end: 2, value: -1.5 }] }), { resolution: 144, scale: 0.5 }).lettering.letterSpacing).toBe(-1.5);
  });
});

describe("clipLettering: 꾸밈", () => {
  it("글자 테두리의 폭은 저장된 단위로 읽는다", () => {
    const edge = (width: number, unitCode: number): ClipLettering["edge"] =>
      read("글", { format: clipTextFormat({ edge: { width, unitCode, color: { r: 255, g: 255, b: 255 } } }) }, { resolution: 144, scale: 0.5 }).lettering.edge;
    expect(edge(3, 0)).toEqual({ width: 1.5, color: "#ffffff" });
    expect(edge(0.1, 3)).toEqual({ width: 7.2, color: "#ffffff" });
    expect(edge(3, 99)).toBeNull();
    expect(edge(0, 0)).toBeNull();
  });

  it("맞춤은 첫 글자의 구간을 따르고, 줄마다 다르면 알린다", () => {
    const aligned = (align: ClipTextSpans["align"]): Read => read("가\n나", formatted({ align }, { align: "center" }));
    expect(aligned([])).toMatchObject({ lettering: { align: "center" }, notes: [] });
    expect(aligned([{ start: 0, end: 3, value: "end" }])).toMatchObject({ lettering: { align: "right" }, notes: [] });
    expect(aligned([{ start: 0, end: 2, value: "start" }])).toMatchObject({ lettering: { align: "left" }, notes: [CLIP_LETTERING_NOTE.align] });
  });

  it.each([
    { name: "바탕의 밑줄", format: { underline: true }, spans: {}, note: CLIP_LETTERING_NOTE.line },
    { name: "구간의 취소선", format: {}, spans: { strikeout: [{ start: 0, end: 1, value: true }] }, note: CLIP_LETTERING_NOTE.line },
    { name: "윤곽선", format: {}, spans: { outline: [{ start: 0, end: 1, value: true }] }, note: CLIP_LETTERING_NOTE.outline },
    { name: "좁힌 글자", format: {}, spans: { scale: [{ start: 0, end: 2, value: { horizontal: 0.8, vertical: 1 } }] }, note: CLIP_LETTERING_NOTE.ratio },
  ])("$name은 옮기지 못한다고 알린다", ({ format, spans, note }) => {
    expect(read("가나", formatted(spans, format)).notes).toEqual([note]);
  });

  it("쓰지 않은 꾸밈은 알리지 않는다", () => {
    // 구간이 바탕의 밑줄을 끈다. 보이지 않는 글자의 꾸밈과 10% 안의 비율도 넘긴다.
    const spans: Partial<ClipTextSpans> = {
      underline: [{ start: 0, end: 2, value: false }],
      outline: [{ start: 2, end: 3, value: true }],
      scale: [{ start: 0, end: 3, value: { horizontal: 1.0683, vertical: 1 } }],
    };
    expect(read("가나 ", formatted(spans, { underline: true })).notes).toEqual([]);
  });

  it("세로쓰기의 가로로 눕힌 글자는 세로쓰기일 때만 알린다", () => {
    const spans: Partial<ClipTextSpans> = { horizontalInVertical: [{ start: 0, end: 2, value: true }] };
    expect(read("12", formatted(spans)).notes).toEqual([]);
    expect(read("12", { ...VERTICAL, ...formatted(spans) }).notes).toEqual([CLIP_LETTERING_NOTE.sideways]);
  });
});
