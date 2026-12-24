import { describe, expect, it } from "vitest";

import { pinnedFeedbackByPage } from "./pinned-feedback-notes";

const note = (id: string, pageOrdinal: number, createdAt: string, body: string) => ({
  id: `${id.repeat(8)}-1111-4111-8111-111111111111`, pageOrdinal, reviewerName: "편집자", body, createdAt,
});

describe("검수 링크 의견을 페이지별로 묶기", () => {
  it("페이지 순서대로 묶고 그 안에서는 남긴 순서로 번호를 매긴다", () => {
    const pages = pinnedFeedbackByPage([
      note("c", 4, "2026-12-24T03:00:00.000Z", "마지막 컷이 어두워요"),
      note("b", 0, "2026-12-24T02:00:00.000Z", "[핀 위치 가로 50% · 세로 25%] 손 모양 확인"),
      note("a", 0, "2026-12-24T01:00:00.000Z", "첫 컷이 길어요"),
    ]);
    expect(pages.map((page) => [page.ordinal, page.notes.map((item) => [item.number, item.text, item.pin])])).toEqual([
      [0, [[1, "첫 컷이 길어요", null], [2, "손 모양 확인", { xRatio: 0.5, yRatio: 0.25 }]]],
      [4, [[1, "마지막 컷이 어두워요", null]]],
    ]);
  });

  it("같은 의견이 두 번 들어와도 하나로 센다", () => {
    const one = note("a", 0, "2026-12-24T01:00:00.000Z", "첫 컷이 길어요");
    expect(pinnedFeedbackByPage([one, { ...one }])[0]?.notes).toHaveLength(1);
    expect(pinnedFeedbackByPage([])).toEqual([]);
  });
});
