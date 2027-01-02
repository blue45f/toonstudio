// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublishedStoryBody } from "./PublishedStoryBody";

vi.mock("@/shared/lib/i18n", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/shared/lib/i18n")>(),
  useT: () => (_key: string, fallback: string) => fallback,
}));
afterEach(cleanup);
describe("공개 스토리 본문 읽기", () => {
  it("일반 텍스트와 줄바꿈을 보존하고 입력된 마크업을 실행하지 않는다", () => {
    const body = '<img src=x onerror="alert(1)">\n\n다음 장면';
    const { container } = render(<PublishedStoryBody title="공개 스토리"
      story={{ version: 1, body, agentCategory: "novel", font: "마루부리" }} />);
    const article = screen.getByRole("article", { name: "스토리 본문" });
    expect(article.textContent).toBe(body);
    expect(container.querySelector("img")).toBeNull(); expect(container.querySelector("script")).toBeNull();
    expect(article.querySelector("div")?.style.fontFamily).toContain("마루부리");
  });
});
