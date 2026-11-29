import { describe, expect, it } from "vitest";

import { CLIP_ISSUES_PER_CODE, ClipIssueList, clipDiagnosticText, escapeDiagnosticText, quoteDiagnosticText } from "../chunked-sqlite-issues";

/** 위험한 문자 범위의 양 끝(과 한 글자짜리 항목). */
const UNSAFE_CODE_POINTS = [
  0x00, 0x1f, 0x7f, 0x9f, 0xad, 0x61c, 0x180b, 0x180f, 0x200b, 0x200f, 0x2028, 0x2029, 0x202a, 0x202e, 0x2060, 0x206f, 0xfe00, 0xfe0f, 0xfeff, 0xe0000,
  0xe007f, 0xe0100, 0xe01ef,
];
/** 위 범위 바로 바깥의 문자(보통 공백 U+00A0·U+202F·U+205F 포함). */
const SAFE_CODE_POINTS = [
  0x20, 0x7e, 0xa0, 0xac, 0xae, 0x61b, 0x61d, 0x180a, 0x1810, 0x200a, 0x2010, 0x2027, 0x202f, 0x205f, 0x2070, 0xd7ff, 0xe000, 0xfdff, 0xfe10, 0xfefe,
  0xff00, 0xdffff, 0xe0080, 0xe00ff, 0xe01f0, 0x10ffff,
];

describe("escapeDiagnosticText", () => {
  it("화면 제어 문자는 소문자 16진 4자리 \\u 표기로, U+FFFF를 넘는 문자는 \\u{…}로 바꾸고 나머지는 그대로 둔다", () => {
    expect(escapeDiagnosticText("\u001b[2J\u0007")).toBe("\\u001b[2J\\u0007");
    expect(escapeDiagnosticText("t\u{e0041}g")).toBe("t\\u{e0041}g");
    expect(escapeDiagnosticText("가 😀 \\ \"a\" \t")).toBe("가 😀 \\ \"a\" \\u0009");
    expect(escapeDiagnosticText("")).toBe("");
  });

  it("위험한 문자 범위의 양 끝은 바꾸고 바로 바깥의 문자는 그대로 둔다(경계)", () => {
    for (const codePoint of UNSAFE_CODE_POINTS) {
      const escaped = codePoint <= 0xffff ? `\\u${codePoint.toString(16).padStart(4, "0")}` : `\\u{${codePoint.toString(16)}}`;
      expect(escapeDiagnosticText(`a${String.fromCodePoint(codePoint)}b`), codePoint.toString(16)).toBe(`a${escaped}b`);
    }
    for (const codePoint of SAFE_CODE_POINTS) {
      const text = `a${String.fromCodePoint(codePoint)}b`;
      expect(escapeDiagnosticText(text), codePoint.toString(16)).toBe(text);
    }
  });

  it("짝 없는 서로게이트는 바꾸고 짝이 맞는 쌍은 그대로 둔다", () => {
    expect(escapeDiagnosticText("a\ud800b\udfffc")).toBe("a\\ud800b\\udfffc");
    expect(escapeDiagnosticText("\udbff\udfff")).toBe("\udbff\udfff");
  });

  it("결과에는 위험한 문자가 남지 않아 다시 적용해도 같다", () => {
    const once = escapeDiagnosticText("\u202eabc\u2066\u0000\ud800\u{e0001}");
    expect(once).toBe("\\u202eabc\\u2066\\u0000\\ud800\\u{e0001}");
    expect(escapeDiagnosticText(once)).toBe(once);
  });
});

describe("quoteDiagnosticText", () => {
  it("자른 뒤 JSON 문자열로 쓰고(따옴표·역슬래시·C0 제어 문자) JSON이 남긴 위험한 문자도 바꾼다", () => {
    expect(quoteDiagnosticText('a"b\\c\nd')).toBe('"a\\"b\\\\c\\nd"');
    expect(quoteDiagnosticText("\u202e\u202e\u202e", 2)).toBe('"\\u202e\\u202e…"');
    expect(quoteDiagnosticText("a\ud800")).toBe('"a\\ud800"');
    expect(quoteDiagnosticText("\u0085\u2028")).toBe('"\\u0085\\u2028"');
  });

  it("기본 한도는 80 코드 포인트다", () => {
    expect(quoteDiagnosticText("가".repeat(80))).toBe(`"${"가".repeat(80)}"`);
    expect(quoteDiagnosticText("가".repeat(81))).toBe(`"${"가".repeat(80)}…"`);
  });
});

describe("clipDiagnosticText", () => {
  it("자른 뒤 위험한 문자를 이스케이프한다(한도는 이스케이프 전의 코드 포인트 수다)", () => {
    expect(clipDiagnosticText("\u202e".repeat(5), 3)).toBe(`${"\\u202e".repeat(3)}…`);
    expect(clipDiagnosticText("a\u0000b")).toBe("a\\u0000b");
  });

  it("코드 포인트 수가 한도 이하면 그대로 돌려주고, 하나라도 넘으면 한도까지만 남기고 말줄임표를 붙인다(경계)", () => {
    expect(clipDiagnosticText("abc", 3)).toBe("abc");
    expect(clipDiagnosticText("abcd", 3)).toBe("abc…");
    expect(clipDiagnosticText("", 3)).toBe("");
    expect(clipDiagnosticText("a", 1)).toBe("a");
    expect(clipDiagnosticText("ab", 1)).toBe("a…");
  });

  it("한도가 0이면 빈 문자열만 그대로 두고 나머지는 말줄임표만 남는다", () => {
    expect(clipDiagnosticText("", 0)).toBe("");
    expect(clipDiagnosticText("x", 0)).toBe("…");
  });

  it("기본 한도는 80 코드 포인트다", () => {
    expect(clipDiagnosticText("가".repeat(80))).toBe("가".repeat(80));
    expect(clipDiagnosticText("가".repeat(81))).toBe(`${"가".repeat(80)}…`);
  });

  it("서로게이트 쌍은 한 코드 포인트로 세고 반으로 자르지 않는다", () => {
    expect(clipDiagnosticText("😀😀😀😀😀", 3)).toBe("😀😀😀…");
    expect(clipDiagnosticText("😀😀😀", 3)).toBe("😀😀😀");
    expect(clipDiagnosticText("a😀b😀c", 2)).toBe("a😀…");
  });

  it("아주 긴 입력도 한도에 비례하는 비용으로 자른다(원문은 앞 한도+1개 코드 포인트만 훑고 이스케이프는 자른 결과만 훑는다)", () => {
    const stringPrototype = String.prototype as unknown as { [Symbol.iterator]: () => Iterator<string> };
    const original = stringPrototype[Symbol.iterator];
    let steps = 0;
    stringPrototype[Symbol.iterator] = function counting(this: string): Iterator<string> {
      const inner = original.call(this);
      return {
        next: () => {
          steps += 1;
          return inner.next();
        },
        [Symbol.iterator]() {
          return this;
        },
      } as Iterator<string>;
    };
    try {
      expect(clipDiagnosticText("x".repeat(20_000_000), 40)).toBe(`${"x".repeat(40)}…`);
    } finally {
      stringPrototype[Symbol.iterator] = original;
    }

    // 원문: 한도 40개와 넘는지 알아보는 1개. 이스케이프: 자른 결과 41자(말줄임표 포함)와 끝을 알리는 1번.
    expect(steps).toBe(41 + 42);
  });
});

describe("ClipIssueList", () => {
  it("totals는 코드별로 add가 불린 횟수를 센다(코드당·전체 한도로 목록에서 빠진 것도 포함한다)", () => {
    const list = new ClipIssueList(3, 2);
    for (let index = 0; index < 5; index += 1) list.add("semantic", "a", "m");
    for (let index = 0; index < 4; index += 1) list.add("semantic", "b", "m");

    expect(list.totals()).toEqual({ a: 5, b: 4 });
    // 목록에는 a 둘과 b 하나만 실렸고 나머지는 요약으로 남았다.
    expect(list.toArray().filter((issue) => issue.code === "a" || issue.code === "b")).toHaveLength(3);
    expect(new ClipIssueList(5).totals()).toEqual({});
  });

  it("totals를 고쳐도 목록의 집계는 바뀌지 않는다(복사본이다)", () => {
    const list = new ClipIssueList(5);
    list.add("semantic", "a", "m");
    const totals = list.totals();
    totals.a = 99;

    expect(list.totals()).toEqual({ a: 1 });
  });

  it("넣은 순서대로 담고 path는 있을 때만 필드로 둔다", () => {
    const list = new ClipIssueList(10);
    list.add("semantic", "a", "첫째");
    list.add("resource", "b", "둘째", "layers[0]");

    const [first, second] = list.toArray();
    expect(first).toEqual({ scope: "semantic", code: "a", message: "첫째" });
    expect(Object.hasOwn(first!, "path")).toBe(false);
    expect(second).toEqual({ scope: "resource", code: "b", message: "둘째", path: "layers[0]" });
  });

  it("전체 한도를 넘는 진단은 버리고 건수를 한 건으로 요약한다(정확한 문구와 범위)", () => {
    const list = new ClipIssueList(3);
    for (let index = 0; index < 8; index += 1) list.add("semantic", `code-${index}`, `m${index}`);

    const result = list.toArray();
    expect(result).toHaveLength(4);
    expect(result.slice(0, 3).map((issue) => issue.code)).toEqual(["code-0", "code-1", "code-2"]);
    expect(result[3]).toEqual({ scope: "container", code: "clip-issues-truncated", message: "진단 5건을 생략했다 (한도 3건)" });
  });

  it("전체 한도와 같은 개수까지는 요약 없이 담는다", () => {
    const list = new ClipIssueList(3);
    for (let index = 0; index < 3; index += 1) list.add("semantic", `code-${index}`, "m");

    expect(list.toArray()).toHaveLength(3);
    list.add("semantic", "code-3", "m");
    expect(list.toArray()).toHaveLength(4);
    expect(list.toArray().at(-1)!.code).toBe("clip-issues-truncated");
  });

  it("전체 한도가 0이면 아무것도 담지 않고 요약만 남긴다", () => {
    const list = new ClipIssueList(0);
    list.add("semantic", "x", "m");
    list.add("semantic", "y", "m");

    expect(list.toArray()).toEqual([{ scope: "container", code: "clip-issues-truncated", message: "진단 2건을 생략했다 (한도 0건)" }]);
  });

  it("같은 코드는 코드당 한도(기본 50)까지만 담고 넘는 건수를 코드별 요약으로 남긴다", () => {
    expect(CLIP_ISSUES_PER_CODE).toBe(50);
    const list = new ClipIssueList(500);
    for (let index = 0; index < 60; index += 1) list.add("resource", "same", `m${index}`, `p${index}`);

    const result = list.toArray();
    expect(result).toHaveLength(51);
    expect(result.slice(0, 50).every((issue) => issue.code === "same")).toBe(true);
    expect(result[49]!.path).toBe("p49");
    expect(result[50]).toEqual({ scope: "resource", code: "clip-issues-collapsed", message: "same 진단 10건을 더 생략했다 (코드당 최대 50건)" });
  });

  it("코드당 한도 경계: 정확히 한도만큼은 요약이 없고 하나 넘으면 1건을 요약한다", () => {
    const exact = new ClipIssueList(100, 3);
    for (let index = 0; index < 3; index += 1) exact.add("semantic", "k", "m");
    expect(exact.toArray()).toHaveLength(3);

    const over = new ClipIssueList(100, 3);
    for (let index = 0; index < 4; index += 1) over.add("semantic", "k", "m");
    expect(over.toArray()).toHaveLength(4);
    expect(over.toArray()[3]!.message).toBe("k 진단 1건을 더 생략했다 (코드당 최대 3건)");
  });

  it("코드마다 한도를 따로 센다: 한 코드가 넘쳐도 다른 코드는 밀려나지 않는다", () => {
    const list = new ClipIssueList(100, 2);
    for (let index = 0; index < 5; index += 1) list.add("resource", "noisy", "m");
    list.add("semantic", "rare", "중요");

    const result = list.toArray();
    expect(result.map((issue) => issue.code)).toEqual(["noisy", "noisy", "rare", "clip-issues-collapsed"]);
  });

  it("코드별 요약은 코드가 처음 넘친 순서로 붙고 범위는 그 코드의 첫 넘침 때 범위다", () => {
    const list = new ClipIssueList(100, 1);
    list.add("semantic", "first", "m");
    list.add("resource", "second", "m");
    list.add("container", "second", "m");
    list.add("metadata", "first", "m");
    list.add("metadata", "first", "m");

    const collapsed = list.toArray().filter((issue) => issue.code === "clip-issues-collapsed");
    expect(collapsed.map((issue) => [issue.scope, issue.message])).toEqual([
      ["container", "second 진단 1건을 더 생략했다 (코드당 최대 1건)"],
      ["metadata", "first 진단 2건을 더 생략했다 (코드당 최대 1건)"],
    ]);
  });

  it("코드당 한도로 생략한 진단은 전체 한도에서 버린 건수에 세지 않는다", () => {
    const list = new ClipIssueList(2, 2);
    for (let index = 0; index < 5; index += 1) list.add("semantic", "a", "m");
    list.add("semantic", "b", "m");
    list.add("semantic", "c", "m");

    const result = list.toArray();
    // 전체 한도 2건은 a가 이미 채웠다. b와 c는 전체 한도로 버려지고(2건), a의 넘침 3건은 코드별 요약이다.
    expect(result.map((issue) => [issue.code, issue.message])).toEqual([
      ["a", "m"],
      ["a", "m"],
      ["clip-issues-collapsed", "a 진단 3건을 더 생략했다 (코드당 최대 2건)"],
      ["clip-issues-truncated", "진단 2건을 생략했다 (한도 2건)"],
    ]);
  });

  it("toArray는 호출할 때마다 새 배열이고 고쳐도 목록에 영향이 없다", () => {
    const list = new ClipIssueList(5);
    list.add("semantic", "a", "m");

    const first = list.toArray();
    first.push({ scope: "semantic", code: "intruder", message: "x" });
    first[0]!.message = "mutated";

    expect(list.toArray()).toHaveLength(1);
    expect(list.toArray()).not.toBe(first);
    expect(list.toArray()).toEqual(list.toArray());
  });
});
