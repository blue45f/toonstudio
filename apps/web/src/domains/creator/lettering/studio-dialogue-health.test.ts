import { describe, expect, it } from "vitest";

import { analyzeDialogueHealth, dialogueContrastRatio } from "./studio-dialogue-health";

describe("analyzeDialogueHealth", () => {
  it("페이지 대사량 예산 비율과 총량을 계산한다", () => {
    const report = analyzeDialogueHealth(
      [
        { id: "a", pageId: "p1", pageIndex: 0, text: "가".repeat(600) },
        { id: "b", pageId: "p1", pageIndex: 0, text: "나".repeat(400) },
        { id: "c", pageId: "p2", pageIndex: 1, text: "짧은 대사" },
      ],
      { pageCharBudget: 900, itemCharBudget: 1_000 },
    );
    expect(report.totalChars).toBe(1_004);
    expect(report.pages[0]?.budgetRatio).toBeCloseTo(1000 / 900);
    expect(report.issues.map((issue) => issue.kind)).toContain("page-over-budget");
  });

  it("보이지 않는 문자와 공백 사고를 찾는다", () => {
    const report = analyzeDialogueHealth([
      { id: "a", pageId: "p1", pageIndex: 0, text: "안녕\u200B하세요  반가워요 \n다음 줄" },
      { id: "b", pageId: "p1", pageIndex: 0, text: "   " },
    ]);
    const kinds = report.issues.map((issue) => issue.kind);
    expect(kinds).toContain("unwanted-character");
    expect(kinds).toContain("double-space");
    expect(kinds).toContain("trailing-space");
    expect(kinds).toContain("empty");
  });

  it("말풍선 글자 대비가 낮으면 짚고, 바탕을 모르면 건너뛴다", () => {
    expect(dialogueContrastRatio("#000000", "#ffffff")).toBeCloseTo(21);
    const report = analyzeDialogueHealth([
      {
        id: "a",
        pageId: "p1",
        pageIndex: 0,
        text: "연한 글자",
        textColor: "#bbbbbb",
        backgroundColor: "#ffffff",
      },
      { id: "b", pageId: "p1", pageIndex: 0, text: "자유 텍스트", textColor: "#bbbbbb" },
    ]);
    expect(report.issues.filter((issue) => issue.kind === "low-contrast")).toHaveLength(1);
  });

  it("페이지 예산 초과를 개별 지적보다 먼저 보여준다", () => {
    const report = analyzeDialogueHealth(
      [
        { id: "a", pageId: "p1", pageIndex: 0, text: "가".repeat(60) },
        { id: "b", pageId: "p1", pageIndex: 0, text: "" },
      ],
      { pageCharBudget: 50 },
    );
    expect(report.issues[0]?.kind).toBe("page-over-budget");
    expect(report.issues.map((issue) => issue.kind)).toContain("empty");
  });

  it("긴 대사 하나를 짚는다", () => {
    const report = analyzeDialogueHealth(
      [{ id: "a", pageId: "p1", pageIndex: 2, text: "가".repeat(181) }],
      { itemCharBudget: 180 },
    );
    expect(report.issues[0]?.kind).toBe("item-too-long");
    expect(report.issues[0]?.messageKo).toContain("3페이지");
  });
});
