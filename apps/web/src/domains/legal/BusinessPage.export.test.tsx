// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildBusinessInquiryPathsCsv,
  parseBusinessQueryParam,
} from "./business-inquiry-csv";
import { BusinessPage } from "./BusinessPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("BusinessPage CSV & URL filter", () => {
  it("parses query param and builds formula-safe UTF-8 BOM CSV without PII", () => {
    expect(parseBusinessQueryParam("  IR  ")).toBe("IR");
    expect(parseBusinessQueryParam(null)).toBe("");

    const csv = buildBusinessInquiryPathsCsv(
      [
        {
          id: "investment",
          label: "=INVEST()",
          summary: "@PRIVATE()",
          href: "/business?type=investment",
        },
      ],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=INVEST()");
    expect(csv).toContain("'@PRIVATE()");
  });

  it("hydrates ?type= and ?q= and keeps copy/CSV in the more menu", () => {
    render(
      <MemoryRouter initialEntries={["/business?type=investment&q=IR"]}>
        <BusinessPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 2, name: "투자 · IR 문의" })).toBeTruthy();
    expect(screen.getByTestId("business-path-search").className).toContain("min-h-11");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "문의 주소 복사" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "문의 경로 CSV" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.change(screen.getByTestId("business-path-search"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: /후원 · 스폰서십/ })).toBeTruthy();
  });
});
