// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioDialogueImportReview } from "./StudioDialogueImportReview";
import type { DialoguePageLike } from "./studio-dialogue-batch";
import { reviewDialogueImport } from "./studio-dialogue-import-review";
import type { StudioDialogueInterchangeDocument } from "./studio-dialogue-interchange";

const HANGUL = /[가-힣]/u;

function bubble(id: string, text: string, y: number, extra: Record<string, unknown> = {}) {
  return { id, type: "bubble" as const, variant: "speech" as const, text, x: 0, y, ...extra };
}

const PAGES = [
  { id: "p1", elements: [bubble("b1", "어디 가?", 10), bubble("b2", "  ", 20), bubble("b3", "학교.", 30, { locked: true })] },
  { id: "p2", elements: [bubble("b4", "잠깐.", 10), bubble("b5", "기다려!", 20)] },
] as unknown as readonly DialoguePageLike[];

const TRANSLATION: StudioDialogueInterchangeDocument = {
  cues: [
    { page: 1, panel: 1, text: "Where to?" },
    { page: 1, panel: 2, text: "Hey." },
    { page: 1, panel: 3, text: "School." },
    { page: 2, panel: 2, text: "Wait!" },
    { page: 9, panel: 1, text: "Nobody" },
  ],
};

beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("대사 파일을 넣기 전에 바뀌는 글을 셈하기", () => {
  it("있던 글이 바뀌는 자리만 읽는 순서로 모으고, 빈 말풍선·잠긴 글·짝 없는 줄은 따로 센다", () => {
    const review = reviewDialogueImport(PAGES, TRANSLATION, "page-order");

    expect(review.rewrites.map(({ pageNumber, before, after }) => ({ pageNumber, before, after }))).toEqual([
      { pageNumber: 1, before: "어디 가?", after: "Where to?" },
      { pageNumber: 2, before: "기다려!", after: "Wait!" },
    ]);
    expect(review).toMatchObject({ filled: 1, locked: 1, missing: 1 });
  });

  it("바뀌지 않는 페이지에 같은 id가 있어도 바뀐다고 하지 않는다", () => {
    const pages = [
      { id: "p1", elements: [bubble("b1", "하나", 10)] },
      { id: "p2", elements: [bubble("b1", "둘", 10), bubble("b2", "셋", 20)] },
    ] as unknown as readonly DialoguePageLike[];

    const review = reviewDialogueImport(pages, { cues: [{ page: 2, panel: 2, text: "three" }] }, "page-order");

    expect(review.rewrites).toEqual([
      { pageId: "p2", elementId: "b2", pageNumber: 2, before: "셋", after: "three" },
    ]);
  });
});

describe("대사 파일을 넣기 전에 묻는 칸", () => {
  function show(document: StudioDialogueInterchangeDocument, mode: "page-order" | "id" = "page-order") {
    return render(
      <StudioDialogueImportReview
        pages={PAGES}
        pending={{ fileName: "ep01.csv", parsed: { document, warnings: [], lossy: false } }}
        mode={mode}
        busy={false}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
  }

  it("지금 글과 들어갈 글을 나란히 보이고, 원래 글이 따로 남지 않는다고 말한다", () => {
    show(TRANSLATION);
    const region = screen.getByRole("region", { name: "말풍선 글이 바뀌어요" });

    expect(region.textContent).toContain("지금 적힌 글 2개가 지워지고 파일의 글이 들어가요. 원래 글은 따로 남지 않아요.");
    const rows = within(region).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows[0]).toContain("1쪽");
    expect(rows[0]).toContain("어디 가?");
    expect(rows[0]).toContain("Where to?");
    expect(region.textContent).toContain("빈 말풍선 1개에는 새로 넣어요.");
    expect(region.textContent).toContain("잠긴 글 1개는 바꾸지 않아요.");
    expect(region.textContent).toContain("들어갈 말풍선을 찾지 못한 대사 1개는 넣지 않아요.");
  });

  it("연결 방식을 바꿔 들어갈 자리가 없어지면 적용하지 못하게 한다", () => {
    show(TRANSLATION, "id");

    expect(screen.getByRole("button", { name: "확인하고 적용" })).toHaveProperty("disabled", true);
    expect(screen.getByText(/이 연결 방식으로는 바뀌는 글이 없어요/u)).toBeTruthy();
  });

  it("영어 화면에서는 원고의 글 말고는 한국어가 나오지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = show(TRANSLATION);

    const own = [...container.querySelectorAll("*")]
      .flatMap((node) => [...node.childNodes])
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? "")
      .filter((text) => !["어디 가?", "기다려!"].includes(text));
    expect(own.filter((text) => HANGUL.test(text))).toEqual([]);
    expect(container.textContent).toContain("The text from the file replaces 2 of your current texts.");
  });
});
