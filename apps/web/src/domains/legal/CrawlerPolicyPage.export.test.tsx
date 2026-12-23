// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildCrawlerPolicyCsv,
  parseCrawlerPolicyQueryParam,
} from "./crawler-policy-csv";
import { CrawlerPolicyPage } from "./CrawlerPolicyPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("CrawlerPolicyPage CSV & URL filter", () => {
  it("parses query param and neutralizes CSV formula injection", () => {
    expect(parseCrawlerPolicyQueryParam("  ISBN  ")).toBe("ISBN");
    expect(parseCrawlerPolicyQueryParam(null)).toBe("");

    const csv = buildCrawlerPolicyCsv(
      [{ category: "수집 채널", title: "=API()", detail: "@OPEN()" }],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=API()");
    expect(csv).toContain("'@OPEN()");
  });

  it("filters policy items via ?q= and keeps copy/CSV in the more menu", () => {
    render(
      <MemoryRouter initialEntries={["/about/crawler?q=ISBN"]}>
        <CrawlerPolicyPage />
      </MemoryRouter>,
    );

    expect(screen.getByText(/ISBN, 판본/)).toBeTruthy();
    expect(screen.queryByText(/공식 API·오픈데이터/)).toBeNull();
    expect(screen.getByText(/ISBN, 판본/).closest("details")?.open).toBe(true);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "정책 주소 복사" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "정책 기준 CSV" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.change(screen.getByTestId("crawler-policy-search"), { target: { value: "" } });
    expect(screen.getByText(/공식 API·오픈데이터/)).toBeTruthy();
  });
});
