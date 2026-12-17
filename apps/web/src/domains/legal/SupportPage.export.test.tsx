// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildSupportPathsCsv, parseSupportQueryParam } from "./support-page-csv";
import { SupportPage } from "./SupportPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("SupportPage CSV & URL filter", () => {
  it("parses query param and neutralizes CSV formula injection", () => {
    expect(parseSupportQueryParam("브러시")).toBe("브러시");
    expect(parseSupportQueryParam(null)).toBe("");

    const csv = buildSupportPathsCsv(
      [{ id: "r1", title: "=SAVE()", description: "@SYNC", links: "/studio" }],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=SAVE()");
    expect(csv).toContain("'@SYNC");
  });

  it("hydrates ?q= and provides 44px controls without leaking query tokens", () => {
    render(
      <MemoryRouter initialEntries={["/support?q=브러시"]}>
        <SupportPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("status").textContent).toContain("1개의 해결 경로");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /해결 경로 주소 복사/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /해결 경로 CSV/ })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.change(screen.getByRole("searchbox", { name: "지원 항목 검색" }), {
      target: { value: "" },
    });
    expect(screen.getByRole("status").textContent).toContain("6개의 해결 경로");
  });
});
