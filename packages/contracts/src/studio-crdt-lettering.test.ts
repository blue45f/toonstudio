import { describe, expect, it } from "vitest";

import { isValidStudioCrdtLettering, STUDIO_CRDT_LETTERING_KEYS, studioCrdtLetteringReader } from "./studio-crdt-lettering";

const LAYOUT = "studio-crdt-text-layout-v1", LETTERING = "studio-crdt-lettering-v1", BOX = "studio-crdt-text-box-v1";
/** 글자와 말풍선이 함께 쓰는 가로·세로 비율. */
const RATIO = { reader: BOX, valid: [50, 100, 87.5], invalid: ["100", -1, null, Number.NaN] };
const BALANCE = { reader: BOX, valid: [true, false], invalid: ["true", 0] };
const spans = (count: number, extra: object) => Array.from({ length: count }, (_unused, index) => ({ start: index * 2, end: index * 2 + 1, ...extra }));

/** 속성마다 이 값을 읽는 데 필요한 기능과, 받을 값과 거절할 값. */
const PROPERTIES: Readonly<Record<string, Readonly<Record<string, { reader: string | null; valid: readonly unknown[]; invalid: readonly unknown[] }>>>> = {
  text: {
    wrapInBox: { reader: LAYOUT, valid: [true, false], invalid: ["false", 1, null] },
    flowInsideCircle: { reader: LAYOUT, valid: [true, false], invalid: [null, 0] },
    flowInsideTriangle: { reader: LAYOUT, valid: [true, false], invalid: [1, "true"] },
    flowEllipseHeight: { reader: LAYOUT, valid: [0, 180.5, -10_000_000, 10_000_000], invalid: ["180", 10_000_001, Number.NaN] },
    flowShapeId: { reader: LAYOUT, valid: ["", "shape", "a".repeat(160)], invalid: ["a".repeat(161), "a\0b", 3] },
    baselineShift: { reader: LAYOUT, valid: [-12, 0], invalid: [-10_000_001, Number.POSITIVE_INFINITY, "0"] },
    dominantBaseline: { reader: LAYOUT, valid: ["alphabetic", "central", "hanging", "ideographic"], invalid: ["auto", ["central"]] },
    alignmentBaseline: { reader: LAYOUT, valid: ["alphabetic", "central", "hanging"], invalid: ["ideographic", ""] },
    flowShiftX: { reader: LETTERING, valid: [-3.25, 0, 10_000_000], invalid: ["3", 10_000_001, null] },
    flowShiftY: { reader: LETTERING, valid: [-3.25, 0, -10_000_000], invalid: [Number.NaN, -10_000_001, true] },
    paintOrder: { reader: LETTERING, valid: ["fill", "stroke"], invalid: ["stroke fill", "", ["fill"], null] },
    glyphOffsets: {
      reader: LETTERING,
      valid: [[], [{ dx: 0, dy: -80 }, { dx: 80, dy: 0 }], Array.from({ length: 1_000 }, () => ({ dx: 1, dy: 2 }))],
      invalid: [{ dx: 1, dy: 1 }, [{ dx: 1 }], [{ dx: 1, dy: "1" }], [{ dx: 1, dy: 1, dz: 1 }], [null], [[1, 2]], [{ dx: Number.NaN, dy: 0 }]],
    },
    sfxPresetId: { reader: LETTERING, valid: ["sfx-kwang", "가".repeat(160)], invalid: ["", "가".repeat(161), "sfx\u0007", null] },
    textBackgroundEnabled: { reader: BOX, valid: [true, false], invalid: ["true", 1, null] },
    textBackgroundColor: { reader: BOX, valid: ["#fff4b8", "rgba(0,0,0,0.5)"], invalid: [0, null, "a".repeat(513)] },
    textBackgroundAlpha: { reader: BOX, valid: [0, 0.85, 1], invalid: ["1", -0.1, null] },
    textBackgroundPaddingPx: { reader: BOX, valid: [0, 6, 48.5], invalid: ["6", -1, null] },
    textHorizontalRatio: RATIO, textVerticalRatio: RATIO, dynamicText: BALANCE,
  },
  bubble: {
    textHorizontalRatio: RATIO, textVerticalRatio: RATIO, dynamicText: BALANCE,
    extraTailAnchorIds: { reader: LETTERING, valid: [[], ["speaker-1", "a".repeat(160)], Array(16).fill("a")], invalid: ["speaker-1", [""], ["a".repeat(161)], ["a\u0007"], [3], Array(17).fill("a")] },
    extraTailAnchorPoints: { reader: LETTERING, valid: [[], [{ x: -3.5, y: 10 }], Array(16).fill({ x: 0, y: 0 })], invalid: [{ x: 0, y: 0 }, [{ x: 0 }], [{ x: 0, y: "0" }], [{ x: 0, y: 0, z: 0 }], Array(17).fill({ x: 0, y: 0 })] },
    starPoints: { reader: null, valid: [6, 40, 12.5], invalid: ["12", Number.NaN, 10_000_001] },
    outlineStyle: { reader: null, valid: ["rough", "wobbly"], invalid: ["smooth", "", null] },
  },
};
/** 글자와 말풍선이 함께 쓰는 구간 목록. */
const SPANS: (typeof PROPERTIES)[string] = {
  rangeFormats: {
    reader: LETTERING,
    valid: [
      [], [{ start: 0, end: 1 }], [{ start: 0, end: 2, fontSize: 30.5, fontStyle: "bold italic", textColor: "#ff0000" }], [{ start: 4, end: 65_536, fontSize: 0 }],
      // 편집기는 요소 하나에 64구간까지 적는다. 구간이 겹치거나 글보다 길어도 그리는 쪽이 거른다.
      spans(256, { fontSize: 20 }), [{ start: 0, end: 9 }, { start: 3, end: 4, textColor: "a".repeat(512) }],
    ],
    invalid: [
      { start: 0, end: 1 }, [null], [[0, 1]], [{ start: 0 }], [{ end: 1 }], [{ start: 1, end: 1 }], [{ start: 2, end: 1 }], [{ start: -1, end: 1 }],
      [{ start: 0.5, end: 1 }], [{ start: 0, end: 1.5 }], [{ start: 0, end: 65_537 }], [{ start: "0", end: 1 }], [{ start: 0, end: 1, fontSize: -1 }], [{ start: 0, end: 1, fontSize: "20" }],
      [{ start: 0, end: 1, fontStyle: "oblique" }], [{ start: 0, end: 1, textColor: 0 }], [{ start: 0, end: 1, textColor: "a\0" }], [{ start: 0, end: 1, textColor: "a".repeat(513) }],
      [{ start: 0, end: 1, letterSpacing: 2 }], spans(257, {}),
    ],
  },
  rubySpans: {
    reader: null,
    valid: [[], [{ start: 0, end: 2, ruby: "한자" }], [{ start: 0, end: 2, ruby: "가".repeat(256) }], spans(256, { ruby: "가" })],
    invalid: [
      "루비", [null], [["start", 0]], [{ start: 0, end: 2 }], [{ start: 0, end: 2, ruby: "" }], [{ start: 0, end: 2, ruby: 12 }], [{ start: 0, end: 2, ruby: "a\u0007" }], [{ start: 0, end: 2, ruby: "a\0b" }],
      [{ start: 2, end: 2, ruby: "한" }], [{ start: 3, end: 1, ruby: "한" }], [{ start: 0, end: 2, ruby: "가".repeat(257) }], [{ start: 0, end: 2, ruby: "한", note: "x" }], spans(257, { ruby: "가" }),
    ],
  },
};
const CASES = Object.entries(PROPERTIES).flatMap(([type, properties]) =>
  Object.entries({ ...properties, ...SPANS }).map(([key, expected]) => ({ type, key, ...expected })));

describe("실시간 문서가 주고받는 글자 서식", () => {
  it("표에 있는 속성을 이 시험이 모두 다룬다", () => {
    expect(STUDIO_CRDT_LETTERING_KEYS.text.toSorted()).toEqual(CASES.filter(({ type }) => type === "text").map(({ key }) => key).toSorted());
    expect(STUDIO_CRDT_LETTERING_KEYS.bubble.toSorted()).toEqual(CASES.filter(({ type }) => type === "bubble").map(({ key }) => key).toSorted());
  });

  it.each(CASES)("$type의 $key", ({ type, key, reader, valid, invalid }) => {
    for (const value of valid) expect(isValidStudioCrdtLettering(type, key, value), JSON.stringify(value)?.slice(0, 80)).toBe(true);
    for (const value of invalid) expect(isValidStudioCrdtLettering(type, key, value), JSON.stringify(value)?.slice(0, 80)).toBe(false);
    for (const prefix of ["base", "prop", "unset"]) expect(studioCrdtLetteringReader(`${prefix}:${key}`)).toBe(reader);
  });

  it("맡지 않은 속성은 판단하지 않는다", () => {
    expect(isValidStudioCrdtLettering("text", "fontSize", "크게")).toBe(true);
    expect(isValidStudioCrdtLettering("text", "toString", 1)).toBe(true);
    // 말풍선에만 있는 속성을 글자에 적으면 받을지는 허용 목록이 정한다.
    expect(isValidStudioCrdtLettering("text", "outlineStyle", "smooth")).toBe(true);
    expect(isValidStudioCrdtLettering("sticker", "rubySpans", "루비")).toBe(true);
    for (const key of [null, "paintOrder", "prop:", "prop:fontSize", "prop:toString", "other:paintOrder", "x:prop:paintOrder"]) expect(studioCrdtLetteringReader(key), String(key)).toBeNull();
  });
});
