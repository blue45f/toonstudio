import { describe, expect, it } from "vitest";

import { formatStudioTextPart, moveStudioTextPart, readStudioTextPart, wholeLetters } from "./studio-text-part-format";

const BASE = { text: "가나다라마", fontSize: 20, fontStyle: "bold" as const };

describe("고른 글자에만 서식 주기", () => {
  it("고른 글자에 준 값을 한 구간으로 남긴다", () => {
    expect(formatStudioTextPart({ ...BASE }, { start: 1, end: 3 }, { fontSize: 30 })).toEqual([{ start: 1, end: 3, fontSize: 30 }]);
  });

  it("이미 있던 서식은 남기고 겹친 곳에만 새 값을 더한다", () => {
    const rangeFormats = [{ start: 0, end: 3, textColor: "#e11d48" }];
    expect(formatStudioTextPart({ ...BASE, rangeFormats }, { start: 2, end: 4 }, { fontSize: 30 })).toEqual([
      { start: 0, end: 2, textColor: "#e11d48" },
      { start: 2, end: 3, fontSize: 30, textColor: "#e11d48" },
      { start: 3, end: 4, fontSize: 30 },
    ]);
  });

  it("원래 글자와 같아진 값은 남기지 않는다", () => {
    const rangeFormats = [{ start: 1, end: 3, fontSize: 30, fontStyle: "italic" as const }];
    expect(formatStudioTextPart({ ...BASE, rangeFormats }, { start: 1, end: 3 }, { fontSize: 20 })).toEqual([{ start: 1, end: 3, fontStyle: "italic" }]);
    expect(formatStudioTextPart({ ...BASE, rangeFormats }, { start: 1, end: 3 }, { fontSize: 20, fontStyle: "bold" })).toBeUndefined();
  });

  it("고른 글자의 서식만 지운다", () => {
    const rangeFormats = [{ start: 0, end: 4, fontSize: 30 }];
    expect(formatStudioTextPart({ ...BASE, rangeFormats }, { start: 1, end: 2 }, null)).toEqual([{ start: 0, end: 1, fontSize: 30 }, { start: 2, end: 4, fontSize: 30 }]);
  });

  it("고른 글자가 서로 다르면 값이 섞였다고 알린다", () => {
    const el = { ...BASE, rangeFormats: [{ start: 1, end: 2, fontSize: 30, textColor: "#e11d48" }] };
    expect(readStudioTextPart(el, { start: 1, end: 2 })).toMatchObject({ fontSize: 30, fontStyle: "bold", textColor: "#e11d48" });
    expect(readStudioTextPart(el, { start: 0, end: 2 })).toMatchObject({ fontSize: null, fontStyle: "bold", textColor: null });
    expect(readStudioTextPart(el, { start: 3, end: 5 })).toMatchObject({ fontSize: 20, textColor: undefined });
  });
});

describe("고른 글자 옮기기", () => {
  it("고른 글자만 옮기고, 이모지 하나를 글자 하나로 센다", () => {
    const el = { ...BASE, text: "😀가나", glyphOffsets: undefined };
    const still = { dx: 0, dy: 0 };
    expect(moveStudioTextPart(el, { start: 2, end: 3 }, { dy: 12 })).toEqual([still, { dx: 0, dy: 12 }, still]);
    const moved = { ...el, glyphOffsets: [still, { dx: 4, dy: 12 }, still] };
    expect(readStudioTextPart(moved, { start: 2, end: 3 })).toMatchObject({ dx: 4, dy: 12 });
    expect(readStudioTextPart(moved, { start: 2, end: 4 })).toMatchObject({ dx: null, dy: null });
    expect(moveStudioTextPart(moved, { start: 2, end: 3 }, { dx: 0, dy: 0 })).toBeUndefined();
  });
});

describe("고른 자리", () => {
  it("이모지 가운데나 거꾸로 고른 자리를 글자 단위로 맞추고, 빈 선택은 없는 것으로 본다", () => {
    expect(wholeLetters("가😀나", { start: 2, end: 4 })).toEqual({ start: 1, end: 4 });
    expect(wholeLetters("가나다", { start: 9, end: 1 })).toEqual({ start: 1, end: 3 });
    expect(wholeLetters("가나다", { start: 2, end: 2 })).toBeNull();
    expect(wholeLetters("가\n나", { start: 1, end: 2 })).toBeNull();
  });
});
