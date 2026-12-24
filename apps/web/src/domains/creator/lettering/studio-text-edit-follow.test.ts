import { describe, expect, it } from "vitest";

import { followStudioTextEdit } from "./studio-text-edit-follow";

import type { BubbleEl, TextEl } from "../studio-element-model";

const TEXT: TextEl = { id: "line", type: "text", text: "가나다라", x: 0, y: 0, width: 200, fontSize: 20, fill: "#111111", rotation: 0 };
const edit = (extra: Partial<TextEl>, patch: Partial<TextEl>) => {
  const before: TextEl = { ...TEXT, ...extra };
  return followStudioTextEdit(before, { ...before, ...patch });
};

describe("글을 고치면 글자에 붙인 것이 글자를 따라간다", () => {
  it("앞에 글을 넣으면 루비와 구간 서식이 같은 글자 위에 남는다", () => {
    const next = edit(
      { rubySpans: [{ start: 1, end: 3, ruby: "루비" }], rangeFormats: [{ start: 3, end: 4, textColor: "#e11d48" }] },
      { text: "아, 가나다라" },
    );
    expect(next.rubySpans).toEqual([{ start: 4, end: 6, ruby: "루비" }]);
    expect(next.rangeFormats).toEqual([{ start: 6, end: 7, textColor: "#e11d48" }]);
  });

  it("구간 바로 앞뒤에 넣은 글자는 서식을 받지 않고, 구간 안에 넣은 글자는 받는다", () => {
    const rangeFormats = [{ start: 1, end: 3, fontSize: 30 }];
    expect(edit({ rangeFormats }, { text: "가!나다!라" }).rangeFormats).toEqual([{ start: 2, end: 4, fontSize: 30 }]);
    expect(edit({ rangeFormats }, { text: "가나!다라" }).rangeFormats).toEqual([{ start: 1, end: 4, fontSize: 30 }]);
  });

  it("한 번에 여러 곳을 고쳐도 남은 글자를 찾아간다", () => {
    const next = edit({ text: "하나 둘 셋 넷 다섯", rubySpans: [{ start: 5, end: 6, ruby: "세" }] }, { text: "한 개 두 개 셋 넷 다섯 개" });
    expect(next.rubySpans).toEqual([{ start: 8, end: 9, ruby: "세" }]);
  });

  it("글자를 모두 지운 구간은 없애고, 남은 것이 없으면 자리도 비운다", () => {
    const next = edit({ rubySpans: [{ start: 1, end: 3, ruby: "루비" }], rangeFormats: [{ start: 1, end: 2, fontSize: 30 }] }, { text: "가라" });
    expect(next.rubySpans).toBeUndefined();
    expect(next.rangeFormats).toBeUndefined();
  });

  it("한 글자를 다른 글자로 바꾸면 서식은 새 글자가 받고, 읽는 소리는 버린다", () => {
    const next = edit({ rubySpans: [{ start: 1, end: 2, ruby: "나" }], rangeFormats: [{ start: 1, end: 2, fontSize: 30 }] }, { text: "가마다라" });
    expect(next.rangeFormats).toEqual([{ start: 1, end: 2, fontSize: 30 }]);
    expect(next.rubySpans).toBeUndefined();
  });

  it("번역처럼 글이 통째로 바뀌면 낱말에 준 서식을 온 글에 퍼뜨리지 않는다", () => {
    const next = edit({ rubySpans: [{ start: 0, end: 2, ruby: "루비" }], rangeFormats: [{ start: 0, end: 2, fontSize: 30 }] }, { text: "HELLO THERE" });
    expect(next.rubySpans).toBeUndefined();
    expect(next.rangeFormats).toBeUndefined();
  });

  it("옮긴 글자는 순서가 바뀌어도 옮긴 만큼을 지킨다", () => {
    const still = { dx: 0, dy: 0 };
    const next = edit({ text: "😀가나", glyphOffsets: [still, still, { dx: 3, dy: -4 }] }, { text: "아😀가나" });
    expect(next.glyphOffsets).toEqual([still, still, still, { dx: 3, dy: -4 }]);
  });

  it("고치면서 함께 정한 서식과, 글이 그대로인 변경은 건드리지 않는다", () => {
    const rubySpans = [{ start: 1, end: 3, ruby: "루비" }];
    const before: TextEl = { ...TEXT, rubySpans };
    const decided: TextEl = { ...before, text: "가", rubySpans: [{ start: 0, end: 1, ruby: "가" }] };
    expect(followStudioTextEdit(before, decided)).toBe(decided);
    const moved: TextEl = { ...before, x: 30 };
    expect(followStudioTextEdit(before, moved)).toBe(moved);
  });

  it("말풍선 대사도 같다", () => {
    const before: BubbleEl = {
      id: "b", type: "bubble", variant: "speech", text: "가나", x: 0, y: 0, width: 100, height: 80, fill: "#ffffff", textFill: "#111111", rotation: 0,
      rangeFormats: [{ start: 1, end: 2, fontStyle: "italic" }],
    };
    expect(followStudioTextEdit(before, { ...before, text: "다가나" }).rangeFormats).toEqual([{ start: 2, end: 3, fontStyle: "italic" }]);
  });
});

describe("글자 크기를 바꾸면", () => {
  it("구간의 크기와 옮긴 거리도 같은 비율로 바뀐다", () => {
    const next = edit(
      { rangeFormats: [{ start: 0, end: 1, fontSize: 30 }, { start: 1, end: 2, textColor: "#123456" }], glyphOffsets: [{ dx: 4, dy: 6 }, { dx: 0, dy: 0 }] },
      { fontSize: 40 },
    );
    expect(next.rangeFormats).toEqual([{ start: 0, end: 1, fontSize: 60 }, { start: 1, end: 2, textColor: "#123456" }]);
    expect(next.glyphOffsets).toEqual([{ dx: 8, dy: 12 }, { dx: 0, dy: 0 }]);
  });
});
