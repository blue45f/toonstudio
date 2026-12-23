// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CrawlerPolicyPage } from "./CrawlerPolicyPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("CrawlerPolicyPage 읽기 도구", () => {
  it("접힌 조항 제목 일곱 줄이 목차가 되고, 주소로 열면 그 조항이 펼쳐진다", () => {
    window.location.hash = "#crawler-section-never";
    const { container } = render(
      <MemoryRouter>
        <CrawlerPolicyPage />
      </MemoryRouter>,
    );

    const clauses = Array.from(container.querySelectorAll<HTMLElement>("section[id^='crawler-section-']"));
    expect(clauses).toHaveLength(7);
    for (const clause of clauses) {
      expect(clause.querySelector("summary h2")?.textContent).toBeTruthy();
      expect(clause.querySelector("details")?.open).toBe(clause.id === "crawler-section-never");
    }
    window.location.hash = "";
  });

  it("각 섹션 제목에 그 섹션으로 연결되는 앵커 링크가 있다", () => {
    render(
      <MemoryRouter>
        <CrawlerPolicyPage />
      </MemoryRouter>,
    );

    const anchorLinks = screen.getAllByRole("link", { name: /섹션 링크|Link to section/u });
    expect(anchorLinks.length).toBe(7);
    for (const link of anchorLinks) {
      const href = link.getAttribute("href");
      expect(document.getElementById(href?.slice(1) ?? "")).toBeTruthy();
    }
  });

  it("관련 문서에서 자기 자신을 빼고 약관·저작권 안내로 이어진다", () => {
    render(
      <MemoryRouter>
        <CrawlerPolicyPage />
      </MemoryRouter>,
    );

    const section = screen.getByRole("heading", { name: /관련 문서|Related documents/u }).closest("section");
    const hrefs = within(section as HTMLElement).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).not.toContain("/about/crawler");
    expect(hrefs).toContain("/terms");
    expect(hrefs).toContain("/copyright");
  });
});
