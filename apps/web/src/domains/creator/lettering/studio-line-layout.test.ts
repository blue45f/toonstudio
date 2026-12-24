import { describe, expect, it } from "vitest";

import { layoutStudioLines, type StudioLineLayoutInput, type StudioLineMeasurer } from "./studio-line-layout";

/** 한글은 0.8em, 나머지는 0.4em, 굵은 글자는 1할 넓은 글꼴. 기준선은 가운데에서 0.35em 아래다. */
const FONT: StudioLineMeasurer = {
  measureWidth: (text, px, _family, style) =>
    Array.from(text).reduce((sum, char) => sum + (/[가-힣]/u.test(char) ? 0.8 : 0.4) * px, 0) * (style.includes("bold") ? 1.1 : 1),
  baselineEm: () => 0.35,
};
const layout = (input: Partial<StudioLineLayoutInput> & { text: string }) => layoutStudioLines({
  width: 200, fontSize: 20, fontFamily: "시험", fontStyle: "normal", lineHeight: 1.5, letterSpacing: 0, align: "left", ...input,
}, FONT);
const lineTexts = (result: ReturnType<typeof layout>) => result.lines.map((line) => line.pieces.map((piece) => piece.text).join(""));

describe("가로쓰기 글의 줄과 글자 자리", () => {
  it("낱말에서 줄을 접고, 접힌 자리의 빈칸은 어느 줄에도 남기지 않는다", () => {
    // 한 글자 16px, 빈칸 8px. 100px에는 «오늘은 정말»(88px)까지만 들어간다.
    const result = layout({ text: "오늘은 정말 맑은 날", width: 100 });
    expect(lineTexts(result)).toEqual(["오늘은 정말", "맑은 날"]);
    expect(result.lines.map(({ pieces: [piece] }) => [piece?.start, piece?.end])).toEqual([[0, 6], [7, 11]]);
    expect(result.height).toBe(60);
  });

  it("작가가 넣은 줄바꿈과 빈 줄을 지킨다", () => {
    expect(lineTexts(layout({ text: "가\n\n나" }))).toEqual(["가", "", "나"]);
  });

  it("상자보다 긴 낱말은 글자에서 끊고, 상자가 한 글자보다 좁아도 글자를 버리지 않는다", () => {
    expect(lineTexts(layout({ text: "가나다라", width: 40 }))).toEqual(["가나", "다라"]);
    expect(lineTexts(layout({ text: "가나", width: 5 }))).toEqual(["가", "나"]);
  });

  it("한자와 가나는 글자마다 접되 마침표가 줄 앞에 오지 않는다", () => {
    expect(lineTexts(layout({ text: "今日は。晴", width: 16 }))).toEqual(["今日", "は。", "晴"]);
  });

  it("가운데와 오른쪽 맞춤은 줄마다 실제 폭으로 자리를 잡는다", () => {
    const text = "가나다\n가";
    expect(layout({ text, align: "center" }).lines.map((line) => line.x)).toEqual([76, 92]);
    expect(layout({ text, align: "right" }).lines.map((line) => line.x)).toEqual([152, 184]);
  });

  it("자간을 글자마다 더하고, 좁히는 자간도 그대로 쓴다", () => {
    expect(layout({ text: "가나", letterSpacing: 5 }).lines[0]?.width).toBe(42);
    expect(layout({ text: "가나", letterSpacing: -3 }).lines[0]?.width).toBe(26);
  });
});

describe("구간 서식", () => {
  it("색만 바꾼 글자는 줄도 자리도 움직이지 않는다", () => {
    const plain = layout({ text: "오늘은 정말 맑은 날", width: 100 });
    const tinted = layout({ text: "오늘은 정말 맑은 날", width: 100, ranges: [{ start: 7, end: 9, textColor: "#e11d48" }] });
    expect(lineTexts(tinted)).toEqual(lineTexts(plain));
    expect(tinted.height).toBe(plain.height);
    expect(tinted.lines[1]?.pieces).toEqual([
      expect.objectContaining({ text: "맑은", x: 0, color: "#e11d48", start: 7, end: 9 }),
      expect.objectContaining({ text: " 날", x: 32, start: 9, end: 11 }),
    ]);
    expect(tinted.lines[1]?.pieces[1]).not.toHaveProperty("color");
  });

  it("키운 글자는 기준선에 맞추고, 그 줄부터 아래를 밀어 내린다", () => {
    const result = layout({ text: "가나\n다라", ranges: [{ start: 3, end: 4, fontSize: 40 }] });
    const [small] = result.lines[0]!.pieces, [big, rest] = result.lines[1]!.pieces;
    const baseline = (piece: { y: number; fontSize: number }) => piece.y + piece.fontSize * 0.85;
    expect(baseline(big!)).toBeCloseTo(baseline(rest!));
    // 줄마다 가장 큰 글자의 1.5배씩, 30px과 60px을 차지한다.
    expect(baseline(big!) - baseline(small!)).toBeCloseTo(52);
    expect(rest!.x).toBe(32);
    expect(result.height).toBeCloseTo(90);
  });

  it("첫 줄의 글자를 키워도 다른 글자는 움직이지 않고, 늘어난 만큼은 위로 자란다", () => {
    const plain = layout({ text: "가나" }), result = layout({ text: "가나", ranges: [{ start: 0, end: 1, fontSize: 40 }] });
    expect(result.lines[0]!.pieces[1]!.y).toBe(plain.lines[0]!.pieces[0]!.y);
    expect(result.top).toBeLessThan(0);
    expect(result.height).toBeCloseTo(60);
  });

  it("줄인 글자가 줄 간격을 좁히지 않는다", () => {
    expect(layout({ text: "가\n나", ranges: [{ start: 2, end: 3, fontSize: 10 }] }).height).toBe(60);
  });

  it("겹친 구간은 서로 다른 값을 함께 쓴다", () => {
    const [piece] = layout({ text: "가", ranges: [{ start: 0, end: 1, fontSize: 30 }, { start: 0, end: 1, textColor: "#123456" }] }).lines[0]!.pieces;
    expect(piece).toMatchObject({ fontSize: 30, color: "#123456" });
  });

  it("키운 글자의 폭으로 줄을 접는다", () => {
    expect(lineTexts(layout({ text: "가나 다라", width: 80, ranges: [{ start: 3, end: 5, fontSize: 40 }] }))).toEqual(["가나", "다라"]);
  });

  it("가운데·위 기준을 고르면 크기가 다른 글자를 거기에 맞춘다", () => {
    const at = (sizeAnchor: "middle" | "top") => layout({ text: "가나", ranges: [{ start: 0, end: 1, fontSize: 40 }], sizeAnchor }).lines[0]!.pieces;
    const [bigTop, smallTop] = at("top"), [bigMiddle, smallMiddle] = at("middle");
    expect(bigTop!.y).toBe(smallTop!.y);
    expect(bigMiddle!.y + 20).toBeCloseTo(smallMiddle!.y + 10);
  });
});

describe("글자 이동", () => {
  it("저절로 접힌 줄에서도 그 글자만 옮기고, 순서는 이모지를 한 글자로 센다", () => {
    const text = "😀가 나다";
    const moves = [{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }, { dx: 0, dy: 0 }, { dx: 5, dy: 7 }, { dx: 0, dy: 0 }];
    const still = layout({ text, width: 40 }), moved = layout({ text, width: 40, moves });
    expect(lineTexts(moved)).toEqual(["😀가", "나다"]);
    expect(moved.lines[1]!.pieces[0]).toMatchObject({ text: "나", x: 5, y: still.lines[1]!.pieces[0]!.y - 7 });
    expect(moved.lines[1]!.pieces[1]).toMatchObject({ text: "다", x: 16, y: still.lines[1]!.pieces[0]!.y });
  });
});

describe("루비", () => {
  it("둘째 줄 낱말의 루비는 둘째 줄 글자 위에 놓는다", () => {
    const result = layout({ text: "오늘은 정말 맑은 날", width: 100, rubySpans: [{ start: 7, end: 9, ruby: "말근" }] });
    const base = result.lines[1]!.pieces[0]!;
    expect(result.ruby).toEqual([expect.objectContaining({ text: "말근", x: 0, width: 32, fontSize: 9 })]);
    // 글자 상자 위에 한 할만 겹치게 얹는다.
    expect(result.ruby[0]!.y).toBeCloseTo(base.y - 8.1);
  });

  it("루비가 윗줄 글자를 덮지 않을 만큼만 줄 사이를 벌린다", () => {
    const spans = [{ start: 2, end: 3, ruby: "루비" }];
    const gapUnder = (lineHeight: number) => {
      const { lines, ruby } = layout({ text: "가\n나", lineHeight, rubySpans: spans });
      return ruby[0]!.y - (lines[0]!.pieces[0]!.y + 20);
    };
    expect(gapUnder(1)).toBeCloseTo(0);
    expect(gapUnder(1.2)).toBeCloseTo(0);
    expect(gapUnder(2)).toBeCloseTo(11.9);
  });

  it("줄이 바뀌는 낱말의 루비는 줄마다 나눠 싣고, 고르지 않은 줄에는 남기지 않는다", () => {
    const { ruby } = layout({ text: "가나다라", width: 40, rubySpans: [{ start: 0, end: 4, ruby: "아야어여" }] });
    expect(ruby.map(({ text, x }) => [text, x])).toEqual([["아야", 0], ["어여", 0]]);
    expect(ruby[1]!.y).toBeGreaterThan(ruby[0]!.y);
  });

  it("가운데 맞춤에서도 제 글자를 따라간다", () => {
    const { lines, ruby } = layout({ text: "가나다", align: "center", rubySpans: [{ start: 1, end: 2, ruby: "루" }] });
    expect(ruby[0]).toMatchObject({ x: lines[0]!.x + 16, width: 16 });
  });
});

describe("아래 글자보다 긴 루비", () => {
  it("루비의 폭을 따로 알려 주어, 넘치더라도 가운데에 온전히 놓게 한다", () => {
    const { ruby: [ruby] } = layout({ text: "는", rubySpans: [{ start: 0, end: 1, ruby: "아야어여오" }] });
    expect(ruby).toMatchObject({ text: "아야어여오", x: 0, width: 16 });
    expect(ruby!.textWidth).toBeCloseTo(5 * 0.8 * 9);
  });
});

describe("줄 길이 고르게", () => {
  const even = (text: string, width: number, extra: Partial<StudioLineLayoutInput> = {}) => lineTexts(layout({ text, width, balance: true, ...extra }));

  it("마지막 줄에 한 어절만 남지 않게, 줄 수를 늘리지 않고 고르게 나눈다", () => {
    const text = "오늘은 그냥 집에 가서 푹 쉬는 게 좋겠다";
    expect(lineTexts(layout({ text, width: 170 }))).toEqual(["오늘은 그냥 집에 가서", "푹 쉬는 게 좋겠다"]);
    expect(lineTexts(layout({ text, width: 240 }))).toEqual(["오늘은 그냥 집에 가서 푹 쉬는", "게 좋겠다"]);
    expect(even(text, 240)).toEqual(["오늘은 그냥 집에 가서", "푹 쉬는 게 좋겠다"]);
  });

  it("작가가 나눈 줄은 그대로 두고 문단마다 따로 나눈다", () => {
    expect(even("그래\n오늘은 그냥 집에 가서 푹 쉬는 게 좋겠다", 240)).toEqual(["그래", "오늘은 그냥 집에 가서", "푹 쉬는 게 좋겠다"]);
  });

  it("한 줄에 들어가는 글과 상자보다 긴 낱말이 있는 글은 바꾸지 않는다", () => {
    expect(even("맑은 날", 200)).toEqual(["맑은 날"]);
    const long = "가나다라마바사아 자";
    expect(even(long, 60)).toEqual(lineTexts(layout({ text: long, width: 60 })));
  });

  it("고르게 하려고 낱말을 글자로 자르지 않는다", () => {
    expect(even("가나다라마바사 아 자", 120)).toEqual(["가나다라마바사", "아 자"]);
  });

  it("구간에서 커진 글자의 폭까지 세어 나눈다", () => {
    const text = "정말 고마워 진짜로 고마워";
    const lines = even(text, 230, { ranges: [{ start: 0, end: 2, fontSize: 40 }] });
    expect(lines).toHaveLength(lineTexts(layout({ text, width: 230, ranges: [{ start: 0, end: 2, fontSize: 40 }] })).length);
    expect(lines.join(" ")).toBe(text);
  });
});
