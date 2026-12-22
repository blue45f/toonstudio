import { describe, expect, it } from "vitest";

import {
  concatBytes,
  encodeFontList,
  encodeLengthPrefixed,
  encodeTextAttributes,
  encodeTextRecords,
  i32le,
  u32le,
  utf8,
} from "../../../../tests/corpus/formats/chunked-sqlite-text-fixtures";
import { CLIP_TEXT_LIMITS, parseClipTextLayer, type ClipTextCells, type ClipTextLimits } from "../chunked-sqlite-text";

const NONE: ClipTextCells = { string: null, attributes: null, stringArray: null, attributesArray: null };
const cells = (overrides: Partial<ClipTextCells>): ClipTextCells => ({ ...NONE, ...overrides });
const codes = (issues: readonly { readonly code: string }[]): string[] => issues.map((issue) => issue.code);

describe("parseClipTextLayer: 첫 묶음", () => {
  it("본문(UTF-8 BLOB)과 뜻을 아는 서식 레코드를 모두 풀고, 모르는 레코드는 ID와 길이만 남긴다", () => {
    const attributes = encodeTextAttributes({
      fontSizeCentipoints: 1250,
      bounds: [-5, 10, 300, 40],
      balloonIndex: 2,
      renderedOffscreenId: 77,
      font: { name: "源ノ角ゴシック JP", postScriptName: "SourceHanSans-Regular" },
      size: [120, 30],
      corners: [0, 0, 12000, 0, 12000, 3000, 0, -3000],
      extra: [
        { id: 17, payload: u32le(1, 5, 1250) },
        { id: 999, payload: new Uint8Array(3) },
      ],
    });
    const result = parseClipTextLayer(cells({ string: utf8("안녕 Hello😀"), attributes }));

    expect(result.issues).toEqual([]);
    expect(result.content.groups).toEqual([
      {
        text: "안녕 Hello😀",
        textTruncated: false,
        fontSizePt: 12.5,
        fontName: "源ノ角ゴシック JP",
        fontPostScriptName: "SourceHanSans-Regular",
        bounds: { left: -5, top: 10, right: 300, bottom: 40 },
        balloonIndex: 2,
        renderedOffscreenId: 77,
        size: { width: 120, height: 30 },
        cornersCentipixels: [
          { x: 0, y: 0 },
          { x: 12000, y: 0 },
          { x: 12000, y: 3000 },
          { x: 0, y: -3000 },
        ],
        records: [
          { id: 32, byteLength: 4 },
          { id: 42, byteLength: 16 },
          { id: 45, byteLength: 4 },
          { id: 50, byteLength: 4 },
          { id: 57, byteLength: encodeFontList([{ name: "源ノ角ゴシック JP", postScriptName: "SourceHanSans-Regular" }]).byteLength },
          { id: 63, byteLength: 8 },
          { id: 64, byteLength: 32 },
          { id: 17, byteLength: 12 },
          { id: 999, byteLength: 3 },
        ],
        layout: {
          rotationDegrees: 0,
          skewXDegrees: 0,
          skewYDegrees: 0,
          flipHorizontal: false,
          flipVertical: false,
          rendererVersion: null,
          alignmentOffset: false,
          modernLayout: false,
          background: false,
          alignmentMode: 0,
          vertical: false,
        },
        format: {
          bold: false,
          italic: false,
          underline: false,
          strikeout: false,
          color: null,
          align: "start",
          lineSpace: { mode: "gap", gapPt: 0, percent: 100 },
          edge: null,
          spans: { font: [], align: [], lineSpace: [], letterSpace: [], scale: [], underline: [], strikeout: [], outline: [], horizontalInVertical: [], ruby: [] },
        },
        imageOrigin: null,
      },
    ]);
  });

  it("u32 값은 부호 없이, i32 값은 부호 있게 읽는다", () => {
    const attributes = encodeTextRecords([
      { id: 50, payload: u32le(0xffff_ffff) },
      { id: 45, payload: u32le(0x8000_0000) },
      { id: 42, payload: i32le(-2_147_483_648, -1, 2_147_483_647, 0) },
      { id: 32, payload: u32le(0xffff_ffff) },
    ]);
    const [group] = parseClipTextLayer(cells({ string: utf8("x"), attributes })).content.groups;

    expect(group!.renderedOffscreenId).toBe(4_294_967_295);
    expect(group!.balloonIndex).toBe(2_147_483_648);
    expect(group!.bounds).toEqual({ left: -2_147_483_648, top: -1, right: 2_147_483_647, bottom: 0 });
    expect(group!.fontSizePt).toBe(42_949_672.95);
  });

  it("TEXT로 저장된 본문도 받고, 서식이 없으면 서식 값은 모두 null이다", () => {
    const [group] = parseClipTextLayer(cells({ string: "TEXT 본문" })).content.groups;

    expect(group).toEqual({
      text: "TEXT 본문",
      textTruncated: false,
      fontSizePt: null,
      fontName: null,
      fontPostScriptName: null,
      bounds: null,
      balloonIndex: null,
      renderedOffscreenId: null,
      size: null,
      cornersCentipixels: null,
      records: [],
      layout: null,
      format: null,
      imageOrigin: null,
    });
  });

  it("본문이 NULL이고 서식만 있으면 빈 본문의 묶음 하나, 넷 다 NULL이면 묶음이 없다", () => {
    expect(parseClipTextLayer(cells({ attributes: encodeTextAttributes({ balloonIndex: 0 }) })).content.groups.map((group) => [group.text, group.balloonIndex])).toEqual([["", 0]]);
    expect(parseClipTextLayer(NONE)).toEqual({ content: { groups: [] }, spanCount: 0, issues: [] });
  });

  it("UTF-8이 아닌 본문은 던지지 않고 대체 문자로 푼다", () => {
    const [group] = parseClipTextLayer(cells({ string: Uint8Array.of(0x61, 0xff, 0x62) })).content.groups;

    expect(group!.text).toBe("a�b");
  });

  it("같은 ID가 되풀이되면 처음 것을 쓰고 레코드 목록에는 둘 다 남긴다", () => {
    const attributes = encodeTextRecords([
      { id: 45, payload: u32le(3) },
      { id: 45, payload: u32le(9) },
    ]);
    const [group] = parseClipTextLayer(cells({ string: utf8("x"), attributes })).content.groups;

    expect(group!.balloonIndex).toBe(3);
    expect(group!.records).toEqual([
      { id: 45, byteLength: 4 },
      { id: 45, byteLength: 4 },
    ]);
  });
});

describe("parseClipTextLayer: 글자 이미지의 자리에 관여하는 레코드(22차 개정, R1)", () => {
  it("렌더러 판·정렬·배경·회전·기울기·뒤집기·레코드 66을 CSP처럼 바꿔 layout에 싣는다", () => {
    const attributes = encodeTextAttributes({
      bounds: [0, 0, 1, 1],
      extra: [
        { id: 49, payload: u32le(1003) },
        { id: 53, payload: u32le(1) },
        { id: 54, payload: u32le(1, 255, 0, 0, 128) },
        { id: 58, payload: u32le(1671) },
        { id: 59, payload: u32le(627) },
        { id: 60, payload: u32le(910) },
        { id: 61, payload: u32le(1) },
        { id: 62, payload: u32le(0) },
        { id: 66, payload: u32le(1) },
        { id: 55, payload: u32le(2) },
        { id: 33, payload: u32le(0x11) },
      ],
    });
    const result = parseClipTextLayer(cells({ string: utf8("x"), attributes }));

    expect(result.issues).toEqual([]);
    expect(result.content.groups[0]!.layout).toEqual({
      rotationDegrees: 1671 / 10 - 180,
      skewXDegrees: 627 / 10 - 90,
      skewYDegrees: 910 / 10 - 90,
      flipHorizontal: true,
      flipVertical: false,
      rendererVersion: 1003,
      alignmentOffset: true,
      modernLayout: true,
      background: true,
      alignmentMode: 2,
      vertical: true,
    });
    expect(result.content.groups[0]!.imageOrigin).toBeNull();
  });

  it("레코드 33(글꼴 스타일)은 비트 0x10만 세로쓰기로 보고, 레코드 55가 없으면 방식 0이다(24차 개정, R1)", () => {
    const style = (value: number) => parseClipTextLayer(cells({ string: utf8("x"), attributes: encodeTextRecords([{ id: 33, payload: u32le(value) }]) })).content.groups[0]!.layout;

    expect(style(1)).toMatchObject({ vertical: false, alignmentMode: 0 });
    expect(style(0x10)).toMatchObject({ vertical: true });
    expect(style(0xffffffef)).toMatchObject({ vertical: false });
  });

  it("회전 1800·기울기 900은 0도이고, 53·66은 1일 때만 켜진다(0이 아닌 다른 값은 꺼짐)", () => {
    const attributes = encodeTextRecords([
      { id: 58, payload: u32le(1800) },
      { id: 59, payload: u32le(900) },
      { id: 60, payload: u32le(900) },
      { id: 53, payload: u32le(2) },
      { id: 66, payload: u32le(2) },
      { id: 61, payload: u32le(7) },
    ]);
    const layout = parseClipTextLayer(cells({ string: utf8("x"), attributes })).content.groups[0]!.layout;

    expect(layout).toMatchObject({ rotationDegrees: 0, skewXDegrees: 0, skewYDegrees: 0, alignmentOffset: false, modernLayout: false, flipHorizontal: true });
  });

  it("길이가 다른 레코드는 기본값으로 두고 알린다", () => {
    const attributes = encodeTextRecords([
      { id: 58, payload: u32le(1671, 0) },
      { id: 54, payload: u32le(1, 0, 0, 0, 0, 0) },
      { id: 49, payload: new Uint8Array(2) },
      { id: 55, payload: u32le(2, 0) },
      { id: 33, payload: new Uint8Array(1) },
    ]);
    const result = parseClipTextLayer(cells({ string: utf8("x"), attributes }));

    expect(result.content.groups[0]!.layout).toMatchObject({ rotationDegrees: 0, background: false, rendererVersion: null, alignmentMode: 0, vertical: false });
    expect(result.issues.map((issue) => issue.message)).toEqual([
      "묶음 1: 레코드 58의 길이가 4바이트가 아니라 8바이트라서 풀지 않았다",
      "묶음 1: 레코드 49의 길이가 4바이트가 아니라 2바이트라서 풀지 않았다",
      "묶음 1: 레코드 54의 길이가 20바이트가 아니라 24바이트라서 풀지 않았다",
      "묶음 1: 레코드 55의 길이가 4바이트가 아니라 8바이트라서 풀지 않았다",
      "묶음 1: 레코드 33의 길이가 4바이트가 아니라 1바이트라서 풀지 않았다",
    ]);
  });
});

describe("parseClipTextLayer: 둘째부터의 묶음", () => {
  it("배열 칸의 묶음을 순서대로 첫 묶음 뒤에 붙인다", () => {
    const result = parseClipTextLayer({
      string: utf8("첫째"),
      attributes: encodeTextAttributes({ balloonIndex: 1 }),
      stringArray: encodeLengthPrefixed([utf8("둘째"), utf8(""), utf8("넷째")]),
      attributesArray: encodeLengthPrefixed([encodeTextAttributes({ balloonIndex: 2 }), new Uint8Array(0), encodeTextAttributes({ balloonIndex: 4, fontSizeCentipoints: 900 })]),
    });

    expect(result.issues).toEqual([]);
    expect(result.content.groups.map((group) => [group.text, group.balloonIndex, group.fontSizePt])).toEqual([
      ["첫째", 1, null],
      ["둘째", 2, null],
      ["", null, null],
      ["넷째", 4, 9],
    ]);
  });

  it("본문과 서식의 묶음 수가 다르면 앞에서부터 짝짓고 알린다", () => {
    const moreBodies = parseClipTextLayer(cells({ stringArray: encodeLengthPrefixed([utf8("a"), utf8("b")]), attributesArray: encodeLengthPrefixed([encodeTextAttributes({ balloonIndex: 5 })]) }));
    expect(moreBodies.content.groups.map((group) => [group.text, group.balloonIndex])).toEqual([
      ["", null],
      ["a", 5],
      ["b", null],
    ]);
    expect(moreBodies.issues).toEqual([{ code: "clip-text-group-count-mismatch", message: "둘째부터의 묶음 수가 본문 2개, 서식 1개로 다르다. 앞에서부터 짝지었다" }]);

    const moreFormats = parseClipTextLayer(cells({ stringArray: encodeLengthPrefixed([utf8("a")]), attributesArray: encodeLengthPrefixed([new Uint8Array(0), encodeTextAttributes({ balloonIndex: 6 })]) }));
    expect(moreFormats.content.groups.map((group) => [group.text, group.balloonIndex])).toEqual([
      ["", null],
      ["a", null],
      ["", 6],
    ]);
    expect(codes(moreFormats.issues)).toEqual(["clip-text-group-count-mismatch"]);
  });

  it("한쪽 배열에 묶음이 없으면 알리지 않고 짝짓는다(작품 정보 레이어는 작가명을 본문 배열에만 둔다)", () => {
    const bodiesOnly = parseClipTextLayer(cells({ string: utf8("제목"), stringArray: encodeLengthPrefixed([utf8("작가")]) }));
    expect(bodiesOnly.content.groups.map((group) => group.text)).toEqual(["제목", "작가"]);
    expect(bodiesOnly.issues).toEqual([]);

    const emptyFormats = parseClipTextLayer(cells({ stringArray: encodeLengthPrefixed([utf8("작가")]), attributesArray: new Uint8Array(0) }));
    expect(emptyFormats.content.groups.map((group) => group.text)).toEqual(["", "작가"]);
    expect(emptyFormats.issues).toEqual([]);

    const formatsOnly = parseClipTextLayer(cells({ attributesArray: encodeLengthPrefixed([encodeTextAttributes({ balloonIndex: 6 })]) }));
    expect(formatsOnly.content.groups.map((group) => [group.text, group.balloonIndex])).toEqual([
      ["", null],
      ["", 6],
    ]);
    expect(formatsOnly.issues).toEqual([]);
  });

  it("첫 칸 둘이 NULL이어도 배열에 묶음이 있으면 첫 묶음 자리를 빈 묶음으로 지킨다(작가명이 작품명 자리로 올라오지 않는다)", () => {
    const storyInfo = parseClipTextLayer(cells({ stringArray: encodeLengthPrefixed([utf8("작가")]) }));
    expect(storyInfo.issues).toEqual([]);
    expect(storyInfo.content.groups).toHaveLength(2);
    expect(storyInfo.content.groups[0]).toEqual({
      text: "",
      textTruncated: false,
      fontSizePt: null,
      fontName: null,
      fontPostScriptName: null,
      bounds: null,
      balloonIndex: null,
      renderedOffscreenId: null,
      size: null,
      cornersCentipixels: null,
      records: [],
      layout: null,
      format: null,
      imageOrigin: null,
    });
    expect(storyInfo.content.groups[1]!.text).toBe("작가");

    // 빈 배열 칸만 있으면 묶음이 없다.
    expect(parseClipTextLayer(cells({ stringArray: new Uint8Array(0), attributesArray: new Uint8Array(0) })).content.groups).toEqual([]);
    // 첫 묶음 자리도 묶음 한도에 든다: 한도 2이면 배열에서는 하나만 읽는다.
    const limited = parseClipTextLayer(cells({ stringArray: encodeLengthPrefixed([utf8("b"), utf8("c")]) }), { ...CLIP_TEXT_LIMITS, maxGroups: 2 });
    expect(limited.content.groups.map((group) => group.text)).toEqual(["", "b"]);
    expect(codes(limited.issues)).toEqual(["clip-text-groups-exceeded"]);
  });

  it("묶음 길이가 남은 바이트를 넘거나 길이 필드가 모자라면 거기서 멈추고 앞의 묶음은 쓴다", () => {
    const overrun = concatBytes(encodeLengthPrefixed([utf8("ok")]), u32le(100), utf8("short"));
    const result = parseClipTextLayer(cells({ stringArray: overrun, attributesArray: encodeLengthPrefixed([new Uint8Array(0)]) }));
    expect(result.content.groups.map((group) => group.text)).toEqual(["", "ok"]);
    expect(result.issues).toEqual([{ code: "clip-text-array-malformed", message: "TextLayerStringArray의 묶음 길이 100가 남은 5바이트를 넘는다" }]);

    const shortLength = parseClipTextLayer(cells({ stringArray: concatBytes(encodeLengthPrefixed([utf8("a")]), Uint8Array.of(1, 0, 0)), attributesArray: encodeLengthPrefixed([new Uint8Array(0)]) }));
    expect(shortLength.content.groups.map((group) => group.text)).toEqual(["", "a"]);
    expect(shortLength.issues).toEqual([{ code: "clip-text-array-malformed", message: "TextLayerStringArray의 위치 5에 묶음 길이(4바이트)를 읽을 바이트가 모자란다" }]);
  });
});

describe("parseClipTextLayer: 잘못된 서식", () => {
  it("레코드 머리나 길이가 남은 바이트를 넘으면 앞의 레코드까지만 쓴다", () => {
    const headerShort = concatBytes(encodeTextRecords([{ id: 45, payload: u32le(7) }]), Uint8Array.of(1, 2, 3));
    const first = parseClipTextLayer(cells({ string: utf8("x"), attributes: headerShort }));
    expect(first.content.groups[0]!.balloonIndex).toBe(7);
    expect(first.issues).toEqual([{ code: "clip-text-attributes-malformed", message: "묶음 1: 위치 12에 레코드 머리(8바이트)를 읽을 바이트가 모자란다" }]);

    const lengthOver = concatBytes(encodeTextRecords([{ id: 45, payload: u32le(7) }]), u32le(50, 9), Uint8Array.of(1));
    const second = parseClipTextLayer(cells({ string: utf8("x"), attributes: lengthOver }));
    expect(second.content.groups[0]!.records).toEqual([{ id: 45, byteLength: 4 }]);
    expect(second.issues).toEqual([{ code: "clip-text-attributes-malformed", message: "묶음 1: 레코드 50의 길이 9가 남은 1바이트를 넘는다" }]);
  });

  it("뜻을 아는 레코드의 길이가 정해진 값과 다르면 그 값만 풀지 않고 알린다", () => {
    const attributes = encodeTextRecords([
      { id: 32, payload: u32le(1200, 0) },
      { id: 42, payload: i32le(1, 2, 3) },
      { id: 45, payload: new Uint8Array(0) },
      { id: 50, payload: u32le(5, 6) },
      { id: 63, payload: i32le(1) },
      { id: 64, payload: i32le(1, 2, 3, 4, 5, 6, 7) },
    ]);
    const result = parseClipTextLayer(cells({ string: utf8("x"), attributes }));
    const group = result.content.groups[0]!;

    expect([group.fontSizePt, group.bounds, group.balloonIndex, group.renderedOffscreenId, group.size, group.cornersCentipixels]).toEqual([null, null, null, null, null, null]);
    expect(result.issues.map((issue) => issue.message)).toEqual([
      "묶음 1: 레코드 32의 길이가 4바이트가 아니라 8바이트라서 풀지 않았다",
      "묶음 1: 레코드 42의 길이가 16바이트가 아니라 12바이트라서 풀지 않았다",
      "묶음 1: 레코드 45의 길이가 4바이트가 아니라 0바이트라서 풀지 않았다",
      "묶음 1: 레코드 50의 길이가 4바이트가 아니라 8바이트라서 풀지 않았다",
      "묶음 1: 레코드 63의 길이가 8바이트가 아니라 4바이트라서 풀지 않았다",
      "묶음 1: 레코드 64의 길이가 32바이트가 아니라 28바이트라서 풀지 않았다",
    ]);
    expect(new Set(codes(result.issues))).toEqual(new Set(["clip-text-record-length-unexpected"]));
  });

  it("글꼴 레코드는 길이 필드가 레코드 밖을 가리키면 풀지 않고, 뒤에 남은 바이트는 따지지 않는다", () => {
    const good = encodeFontList([{ name: "Font", postScriptName: "PS" }]);
    const cases: Array<[Uint8Array, string | null]> = [
      [good, "Font"],
      [concatBytes(good, Uint8Array.of(9, 9)), "Font"],
      [good.subarray(0, good.byteLength - 1), null],
      [good.subarray(0, 1), null],
      [good.subarray(0, 3), null],
      [good.subarray(0, 4 + 4 + 1), null],
    ];
    for (const [payload, expected] of cases) {
      const result = parseClipTextLayer(cells({ string: utf8("x"), attributes: encodeTextRecords([{ id: 57, payload }]) }));
      expect(result.content.groups[0]!.fontName).toBe(expected);
      expect(codes(result.issues)).toEqual(expected === null ? ["clip-text-record-length-unexpected"] : []);
    }
  });

  it("서식·배열 칸이 BLOB이 아니면 읽지 않고 알리며, 본문 칸이 수이면 빈 본문으로 둔다", () => {
    const result = parseClipTextLayer({ string: 12, attributes: "not-a-blob", stringArray: 3, attributesArray: BigInt(2) });

    expect(result.content.groups).toHaveLength(1);
    expect(result.content.groups[0]!.text).toBe("");
    expect(result.issues.map((issue) => issue.message)).toEqual([
      "TextLayerString이 글자나 BLOB이 아니라서 읽지 않았다",
      "TextLayerAttributes가 BLOB이 아니라서 읽지 않았다",
      "TextLayerStringArray가 BLOB이 아니라서 읽지 않았다",
      "TextLayerAttributesArray가 BLOB이 아니라서 읽지 않았다",
    ]);
  });
});

describe("parseClipTextLayer: 한도", () => {
  const small: ClipTextLimits = { maxGroupCharacters: 4, maxGroups: 2, maxRecordsPerGroup: 2, maxSpansPerGroup: 2, maxStringCellBytes: 8, maxAttributesCellBytes: 32, maxArrayCellBytes: 64 };

  it("본문은 글자 수 한도에서 자르고, 서로게이트 쌍을 반으로 자르지 않는다", () => {
    const [group] = parseClipTextLayer(cells({ string: "abc😀def" }), { ...CLIP_TEXT_LIMITS, maxGroupCharacters: 4 }).content.groups;
    expect(group!.text).toBe("abc");
    expect(group!.textTruncated).toBe(true);

    const exact = parseClipTextLayer(cells({ string: "abcd" }), { ...CLIP_TEXT_LIMITS, maxGroupCharacters: 4 });
    expect(exact.content.groups[0]).toMatchObject({ text: "abcd", textTruncated: false });
    expect(exact.issues).toEqual([]);
  });

  it("본문 칸이 바이트 한도를 넘으면 앞부분만 읽되 끊긴 글자는 버리고, 잘렸다고 알린다", () => {
    // "가"는 UTF-8 3바이트라서 8바이트에서 자르면 셋째 글자가 끊긴다.
    const result = parseClipTextLayer(cells({ string: utf8("가나다") }), { ...CLIP_TEXT_LIMITS, maxStringCellBytes: 8 });

    expect(result.content.groups[0]).toMatchObject({ text: "가나", textTruncated: true });
    expect(result.issues).toEqual([{ code: "clip-text-truncated", message: "묶음 1: 본문이 한도를 넘어 앞부분만 읽었다" }]);
    expect(parseClipTextLayer(cells({ string: utf8("가나다") }), { ...CLIP_TEXT_LIMITS, maxStringCellBytes: 9 }).content.groups[0]).toMatchObject({ text: "가나다", textTruncated: false });
  });

  it("서식 칸과 배열 칸이 바이트 한도를 넘으면 그 칸을 읽지 않고 알린다(한도와 같으면 읽는다)", () => {
    const attributes = encodeTextAttributes({ balloonIndex: 1, renderedOffscreenId: 2 });
    expect(attributes.byteLength).toBe(24);
    const fits = parseClipTextLayer(cells({ string: "a", attributes }), { ...small, maxAttributesCellBytes: 24 });
    expect(fits.content.groups[0]!.balloonIndex).toBe(1);
    const over = parseClipTextLayer(cells({ string: "a", attributes }), { ...small, maxAttributesCellBytes: 23 });
    expect(over.content.groups[0]!.balloonIndex).toBeNull();
    expect(over.issues).toEqual([{ code: "clip-text-cell-oversized", message: "TextLayerAttributes가 23바이트를 넘어 읽지 않았다" }]);

    const array = encodeLengthPrefixed([utf8("12345678")]);
    expect(array.byteLength).toBe(12);
    const arrayOver = parseClipTextLayer(cells({ stringArray: array }), { ...small, maxArrayCellBytes: 11 });
    expect(arrayOver.content.groups).toEqual([]);
    expect(codes(arrayOver.issues)).toEqual(["clip-text-cell-oversized"]);
  });

  it("묶음 수와 레코드 수의 한도를 넘는 것은 읽지 않고 알린다", () => {
    const groups = parseClipTextLayer(
      cells({ string: "a", stringArray: encodeLengthPrefixed([utf8("b"), utf8("c")]), attributesArray: encodeLengthPrefixed([new Uint8Array(0), new Uint8Array(0)]) }),
      small,
    );
    expect(groups.content.groups.map((group) => group.text)).toEqual(["a", "b"]);
    expect(codes(groups.issues)).toEqual(["clip-text-groups-exceeded", "clip-text-groups-exceeded"]);

    // 인코더는 32·45·50 순서로 쓴다. 레코드 한도 2에서 50은 읽지 않는다.
    const records = parseClipTextLayer(cells({ string: "a", attributes: encodeTextAttributes({ balloonIndex: 1, renderedOffscreenId: 2, fontSizeCentipoints: 3 }) }), { ...small, maxAttributesCellBytes: 64 });
    expect(records.content.groups[0]!.records.map((record) => record.id)).toEqual([32, 45]);
    expect(records.content.groups[0]).toMatchObject({ fontSizePt: 0.03, balloonIndex: 1, renderedOffscreenId: null });
    expect(records.issues).toEqual([{ code: "clip-text-records-exceeded", message: "묶음 1: 서식 레코드가 2개를 넘어 나머지는 읽지 않았다" }]);
  });
});

describe("parseClipTextLayer: 경계와 기본 한도", () => {
  it("기본 한도는 설계 문서에 적은 값이다", () => {
    expect(CLIP_TEXT_LIMITS).toEqual({ maxGroupCharacters: 16_384, maxGroups: 256, maxRecordsPerGroup: 1024, maxSpansPerGroup: 4096, maxStringCellBytes: 65_536, maxAttributesCellBytes: 65_536, maxArrayCellBytes: 1_048_576 });
  });

  it("기본 묶음 한도 256개와 레코드 한도 1024개의 경계: 같으면 읽고 하나 넘으면 알린다", () => {
    const groups = (count: number) =>
      cells({ string: "a", stringArray: encodeLengthPrefixed(Array.from({ length: count }, () => utf8("b"))), attributesArray: encodeLengthPrefixed(Array.from({ length: count }, () => new Uint8Array(0))) });
    const fits = parseClipTextLayer(groups(255));
    expect(fits.issues).toEqual([]);
    expect(fits.content.groups).toHaveLength(256);
    expect(codes(parseClipTextLayer(groups(256)).issues)).toEqual(["clip-text-groups-exceeded", "clip-text-groups-exceeded"]);

    const records = (count: number) => cells({ string: "a", attributes: encodeTextRecords(Array.from({ length: count }, (_, index) => ({ id: 1000 + index, payload: new Uint8Array(0) }))) });
    expect(parseClipTextLayer(records(1024)).issues).toEqual([]);
    expect(codes(parseClipTextLayer(records(1025)).issues)).toEqual(["clip-text-records-exceeded"]);

    // 한도는 머리와 내용이 다 있는 레코드·묶음에만 적용한다: 한도 뒤의 망가진 꼬리는 형식 오류다.
    const recordsTail = encodeTextRecords(Array.from({ length: 1024 }, (_, index) => ({ id: 1000 + index, payload: new Uint8Array(0) })));
    const withTail = new Uint8Array([...recordsTail, 1, 2, 3]);
    expect(codes(parseClipTextLayer(cells({ string: "a", attributes: withTail })).issues)).toEqual(["clip-text-attributes-malformed"]);
    const groupsTail = new Uint8Array([...encodeLengthPrefixed(Array.from({ length: 255 }, () => utf8("b"))), 7, 0]);
    expect(codes(parseClipTextLayer(cells({ string: "a", stringArray: groupsTail })).issues)).toEqual(["clip-text-array-malformed"]);
  });

  it("묶음 길이는 앞에서 읽은 위치와 상관없이 남은 바이트로만 판정한다", () => {
    // 앞 묶음(10바이트)과 길이 필드 뒤에 5바이트가 남는데 길이는 7이다.
    const data = concatBytes(encodeLengthPrefixed([utf8("123456")]), u32le(7), utf8("abcde"));

    expect(parseClipTextLayer(cells({ stringArray: data })).issues).toEqual([{ code: "clip-text-array-malformed", message: "TextLayerStringArray의 묶음 길이 7가 남은 5바이트를 넘는다" }]);
  });

  it("글꼴 레코드의 PostScript 이름이 비어 레코드 끝과 꼭 맞아도 푼다", () => {
    const result = parseClipTextLayer(cells({ string: "a", attributes: encodeTextRecords([{ id: 57, payload: encodeFontList([{ name: "Font", postScriptName: "" }]) }]) }));

    expect(result.content.groups[0]).toMatchObject({ fontName: "Font", fontPostScriptName: "" });
    expect(result.issues).toEqual([]);
  });

  it("마지막 레코드가 머리(8바이트)뿐이어도 레코드로 읽는다", () => {
    const attributes = encodeTextRecords([
      { id: 45, payload: u32le(3) },
      { id: 999, payload: new Uint8Array(0) },
    ]);
    const result = parseClipTextLayer(cells({ string: "a", attributes }));

    expect(result.content.groups[0]!.records).toEqual([
      { id: 45, byteLength: 4 },
      { id: 999, byteLength: 0 },
    ]);
    expect(result.issues).toEqual([]);
  });

  it("TEXT 본문이 칸 한도를 넘으면 앞에서부터 자르고 잘렸다고 표시하며 서로게이트 쌍을 반으로 자르지 않는다", () => {
    const limits = { ...CLIP_TEXT_LIMITS, maxStringCellBytes: 4 };

    expect(parseClipTextLayer(cells({ string: "abcdef" }), limits).content.groups[0]).toMatchObject({ text: "abcd", textTruncated: true });
    expect(parseClipTextLayer(cells({ string: "abc😀" }), limits).content.groups[0]).toMatchObject({ text: "abc", textTruncated: true });
    expect(parseClipTextLayer(cells({ string: "abcd" }), limits).content.groups[0]).toMatchObject({ text: "abcd", textTruncated: false });
  });

  it("첫 묶음이 묶음 한도를 채우면 배열은 읽지 않고 알린다", () => {
    const result = parseClipTextLayer(cells({ string: "a", stringArray: encodeLengthPrefixed([utf8("b")]) }), { ...CLIP_TEXT_LIMITS, maxGroups: 1 });

    expect(result.content.groups.map((group) => group.text)).toEqual(["a"]);
    expect(codes(result.issues)).toEqual(["clip-text-groups-exceeded"]);
  });

  it("본문 칸이 NULL이고 서식만 있으면 잘리지 않은 빈 본문이고 진단이 없다", () => {
    const result = parseClipTextLayer(cells({ attributes: encodeTextAttributes({ balloonIndex: 2 }) }));

    expect(result.content.groups[0]).toMatchObject({ text: "", textTruncated: false, balloonIndex: 2 });
    expect(result.issues).toEqual([]);
  });
});
