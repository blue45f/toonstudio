import { setFlagsFromString } from "node:v8";
import { runInThisContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

import {
  encodeStudioJsonSegments,
  joinStudioJsonSegments,
  nestStudioJsonSegments,
  parseStudioJsonSegments,
  stringifyStudioJsonSegments,
  studioJsonSegmentsByteLength,
  studioJsonSegmentsEqual,
  studioUtf8ByteLength,
  type StudioJsonSegment,
} from "./studio-json-segments";

const PICTURE = `data:image/png;base64,${"iVBORw0KGgoAAAANSUhEUg+/".repeat(400)}==`;
const OTHER_PICTURE = `data:image/png;base64,${"AAAAw0KGgoAAAANSUhEUg/+".repeat(400)}`;

/** 저장할 수 있는 거의 모든 모양. 긴 문자열이 그대로 실리는 것과 그렇지 못한 것을 섞는다. */
const DOCUMENTS: Readonly<Record<string, object>> = {
  "그림이 든 요소": { pages: [{ id: "쪽", elements: [{ id: "a", src: PICTURE, name: '"이름" \\ \n\u0000\u001f\u007f' }, { id: "b", src: OTHER_PICTURE }] }] },
  "그림이 배열과 깊은 곳에 있는 요소": { frames: [PICTURE, { mask: { dataUrl: OTHER_PICTURE, deep: [[PICTURE], 1, null] } }], tail: [] },
  "이스케이프할 글자가 하나 든 긴 글": { quote: `${PICTURE}"`, slash: `${PICTURE}\\`, tab: `${PICTURE}\t`, wide: `${PICTURE}é`, emoji: `${PICTURE}😀`, lone: `${PICTURE}\ud83d`, separator: `\u2028${PICTURE}` },
  "글이 짧은 원고": { version: 2, title: "제목 😀", pages: [], empty: {}, text: "" },
  "빠지거나 바뀌는 값": { a: undefined, b: () => 1, c: Symbol("s"), d: Number.NaN, e: -0, f: [undefined, () => 1, Infinity, PICTURE], when: new Date(0), boxed: Object("글"), src: PICTURE, last: undefined },
  "숫자 모양 키와 특이한 키": { b: 1, 10: PICTURE, 9: "아홉", "": PICTURE, '"': PICTURE, ["__proto__"]: PICTURE, "키 이름": { 2: PICTURE, 1: 1 } },
  "구멍 난 배열": { list: Object.assign(new Array<string>(3), { 1: PICTURE }) },
  "첫 값이 적을 때 숫자가 되는 배열": { list: [Object(5), PICTURE, { src: OTHER_PICTURE }], points: [1, 2, PICTURE] },
  "글을 스스로 적는 객체": { point: { toJSON: () => ({ src: PICTURE }) }, list: Object.assign([PICTURE], { toJSON: () => "목록" }), src: PICTURE },
  "프로토타입이 없는 객체와 클래스": { bare: Object.assign(Object.create(null) as object, { src: PICTURE }), made: new (class { src = PICTURE; get hidden() { return PICTURE; } })() },
  "맨 위가 배열": [PICTURE, "글", { src: OTHER_PICTURE }],
};

describe("JSON 글 조각", () => {
  it.each(Object.entries(DOCUMENTS))("%s: 이은 글·바이트·크기가 JSON.stringify 와 같다", (_name, value) => {
    const expected = JSON.stringify(value);
    const segments = stringifyStudioJsonSegments(value);
    expect(joinStudioJsonSegments(segments)).toBe(expected);
    expect(encodeStudioJsonSegments(segments)).toEqual(new TextEncoder().encode(expected));
    expect(studioJsonSegmentsByteLength(segments)).toBe(new TextEncoder().encode(expected).byteLength);
    expect(studioJsonSegmentsEqual(segments, expected)).toBe(true);
    expect(parseStudioJsonSegments(segments)).toEqual(JSON.parse(expected));
  });

  it.each(Object.entries(DOCUMENTS))("%s: 봉투에 담은 글과 바이트가 두 번 적은 JSON 과 같다", (_name, value) => {
    const head = { kind: "봉투", version: 1, savedAt: "2026-12-23T00:00:00.000Z" };
    const segments = stringifyStudioJsonSegments(value);
    const nested = nestStudioJsonSegments(head, "payload", segments);
    const expected = JSON.stringify({ ...head, payload: JSON.stringify(value) });
    expect(joinStudioJsonSegments(nested)).toBe(expected);
    // 안쪽 글을 먼저 바이트로 옮긴 뒤 그 바이트를 이어 써도 같아야 한다.
    const encoded = new Map<StudioJsonSegment, Uint8Array>();
    encodeStudioJsonSegments(segments, encoded);
    expect(encodeStudioJsonSegments(nested, encoded)).toEqual(new TextEncoder().encode(expected));
  });

  it("그림 글자는 옮겨 적지 않고, 그대로인 그림은 다시 살피지 않는다", () => {
    const element = { id: "a", src: PICTURE };
    const stringify = vi.spyOn(JSON, "stringify");
    const inspect = vi.spyOn(RegExp.prototype, "test");
    try {
      const first = stringifyStudioJsonSegments({ elements: [element, { id: "b", x: 1 }] });
      expect(first.filter(({ verbatim }) => verbatim)).toEqual([{ text: PICTURE, verbatim: true }]);
      expect(inspect.mock.calls.filter(([text]) => text === PICTURE)).toHaveLength(1);
      stringifyStudioJsonSegments({ elements: [element, { id: "b", x: 2 }] });
      expect(inspect.mock.calls.filter(([text]) => text === PICTURE)).toHaveLength(1);
      expect(stringify.mock.results.every(({ value }) => String(value).length < 100)).toBe(true);
    } finally {
      stringify.mockRestore();
      inspect.mockRestore();
    }
  });

  it("되풀이해 적어도 열어 둔 원고의 좌표 목록을 자리를 두 배 쓰는 형식으로 바꾸지 않는다", async () => {
    // 앞의 시험이 온갖 배열을 넣어 본 함수는 엔진이 다르게 최적화한다. 편집기에서처럼 새로 불러와 원고만 넣는다.
    vi.resetModules();
    const { stringifyStudioJsonSegments: stringifyAgain } = await import("./studio-json-segments");
    const strokes = JSON.parse(JSON.stringify(Array.from({ length: 60 }, (_, stroke) => ({ id: `획 ${stroke}`, points: Array.from({ length: 20 }, (_, index) => index + 0.5) })))) as { readonly points: number[] }[];
    const page = JSON.parse(JSON.stringify({ elements: [{ id: "a", src: PICTURE }] })) as { elements: object[] };
    page.elements.push(...strokes);
    setFlagsFromString("--allow-natives-syntax");
    try {
      const isCompact = runInThisContext("(list) => %HasDoubleElements(list)") as (list: readonly number[]) => boolean;
      const compactCount = () => strokes.filter(({ points }) => isCompact(points)).length;
      expect(compactCount()).toBe(60);
      // 엔진이 이 일을 최적화한 뒤에 바뀐다. 최적화는 다른 스레드에서 하므로 사이사이 쉬어 준다.
      for (let round = 0; round < 20; round += 1) {
        for (let save = 0; save < 50; save += 1) stringifyAgain(page);
        await new Promise((resolve) => { setTimeout(resolve, 5); });
      }
      expect(compactCount()).toBe(60);
    } finally {
      setFlagsFromString("--no-allow-natives-syntax");
    }
  });

  it("같은 객체의 그림이 길이가 같은 다른 글로 바뀌면 다시 살핀다", () => {
    const element = { src: PICTURE };
    stringifyStudioJsonSegments(element);
    element.src = `${PICTURE.slice(0, -1)}"`;
    expect(joinStudioJsonSegments(stringifyStudioJsonSegments(element))).toBe(JSON.stringify(element));
  });

  it("순환 참조와 적을 수 없는 값은 JSON.stringify 처럼 거절한다", () => {
    const circular: Record<string, unknown> = { src: PICTURE, child: { src: PICTURE } };
    (circular.child as Record<string, unknown>).parent = circular;
    expect(() => stringifyStudioJsonSegments(circular)).toThrow(TypeError);
    expect(() => stringifyStudioJsonSegments({ src: PICTURE, big: BigInt(1) })).toThrow(TypeError);
    expect(() => stringifyStudioJsonSegments(() => 1)).toThrow(TypeError);
  });

  it("한 글자라도 다르거나 길이가 다르면 같은 글이 아니다", () => {
    const segments = stringifyStudioJsonSegments({ title: "글", src: PICTURE, x: 1 });
    const text = joinStudioJsonSegments(segments);
    for (const at of [0, 12, 200, text.length - 3]) {
      expect(studioJsonSegmentsEqual(segments, `${text.slice(0, at)}~${text.slice(at + 1)}`), String(at)).toBe(false);
    }
    expect(studioJsonSegmentsEqual(segments, `${text} `)).toBe(false);
    expect(studioJsonSegmentsEqual(segments, text.slice(0, -1))).toBe(false);
  });

  it("원고 글에 자리표로 쓰는 글자가 있어도 그림과 섞지 않는다", () => {
    const value = { src: PICTURE, a: "\uE0000", b: "\uE000\uE0000", list: ["\uE000", { src: OTHER_PICTURE }] };
    expect(parseStudioJsonSegments(stringifyStudioJsonSegments(value))).toEqual(value);
  });

  it("그대로 실을 수 없는 글을 그렇다고 적은 조각은 바이트로 옮기지 않는다", () => {
    for (const text of [`${PICTURE}é`, `${PICTURE}😀`, `${PICTURE}\ud83d`]) {
      expect(() => encodeStudioJsonSegments([{ text: '"', verbatim: false }, { text, verbatim: true }, { text: '"', verbatim: false }])).toThrow(RangeError);
    }
  });

  it("정렬한 글도 같은 조각으로 만든다", () => {
    const sorted = (value: unknown): unknown => (typeof value !== "object" || value === null || Array.isArray(value) ? value
      : Object.fromEntries(Object.entries(value).toSorted(([left], [right]) => (left < right ? -1 : 1)).map(([key, entry]) => [key, sorted(entry)])));
    const value = { z: { y: PICTURE, b: 2 }, a: [1, 2], src: OTHER_PICTURE };
    const segments = stringifyStudioJsonSegments(value, {
      keysOf: (record) => Object.keys(record).toSorted(),
      stringify: (entry) => JSON.stringify(sorted(entry)),
    });
    expect(joinStudioJsonSegments(segments)).toBe(JSON.stringify(sorted(value)));
  });

  it("인쇄 가능 ASCII 경계 문자를 정확히 구분한다", () => {
    const pad = "a".repeat(4_096);
    for (const ch of [" ", "!", "#", "[", "]", "~"]) {
      const value = { s: `${pad}${ch}` };
      const segments = stringifyStudioJsonSegments(value);
      expect(segments.some(({ text, verbatim }) => verbatim && text === value.s), `0x${ch.charCodeAt(0).toString(16)}`).toBe(true);
      expect(joinStudioJsonSegments(segments)).toBe(JSON.stringify(value));
    }
    for (const ch of ["\x1f", '"', "\\", "\x7f"]) {
      const value = { s: `${pad}${ch}` };
      const segments = stringifyStudioJsonSegments(value);
      expect(segments.some(({ verbatim }) => verbatim), `0x${ch.charCodeAt(0).toString(16)}`).toBe(false);
      expect(joinStudioJsonSegments(segments)).toBe(JSON.stringify(value));
    }
  });
});

describe("UTF-8 크기 세기", () => {
  it("나눠 세도 통째로 옮긴 크기와 같다", () => {
    // 나누는 자리(65,536 글자)에 서로게이트 쌍·짝 잃은 글자가 걸리게 한다.
    for (const text of ["", "a", "가나다", "😀".repeat(70_000), `a${"😀".repeat(70_000)}`, `${"a".repeat(65_535)}\ud83d`, `${"a".repeat(65_535)}\ud83d뒤`,
      `${"가".repeat(65_536)}\ude00\ud83d`, `${"a".repeat(131_071)}😀끝`, "é".repeat(200_000)]) {
      expect(studioUtf8ByteLength(text)).toBe(new TextEncoder().encode(text).byteLength);
    }
  });
});
