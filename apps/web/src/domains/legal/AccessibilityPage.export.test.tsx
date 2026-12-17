// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildAccessibilityPrinciplesCsv,
  parseAccessibilityQueryParam,
} from "./accessibility-csv";
import { AccessibilityPage } from "./AccessibilityPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("AccessibilityPage CSV & URL filter", () => {
  it("parses query param and neutralizes CSV formula injection", () => {
    expect(parseAccessibilityQueryParam("  44  ")).toBe("44");
    expect(parseAccessibilityQueryParam(null)).toBe("");

    const csv = buildAccessibilityPrinciplesCsv([["=CMD()", "-DANGER"]], "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=CMD()");
    expect(csv).toContain("'-DANGER");
  });

  it("hydrates principle search from ?q= and keeps copy/CSV in the more menu", () => {
    render(
      <MemoryRouter initialEntries={["/accessibility?q=44"]}>
        <AccessibilityPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "터치와 펜" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "모션 감소" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /접근성 주소 복사/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /지원 원칙 CSV/ })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.change(screen.getByTestId("accessibility-principle-search"), {
      target: { value: "없는키워드" },
    });
    fireEvent.click(screen.getByRole("button", { name: "전체 원칙 보기" }));
    expect(screen.getByRole("heading", { name: "모션 감소" })).toBeTruthy();
  });
});
