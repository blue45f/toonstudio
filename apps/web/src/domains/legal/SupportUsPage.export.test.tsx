// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildSupportUsChannelsCsv,
  parseSupportUsQueryParam,
} from "./support-us-csv";
import { SupportUsPage } from "./SupportUsPage";

vi.mock("./SupporterCheckoutPanel", () => ({
  SupporterCheckoutPanel: () => <div data-testid="mock-checkout" />,
}));
vi.mock("./SupporterTransparencyPanel", () => ({
  SupporterTransparencyPanel: () => <div data-testid="mock-transparency" />,
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

afterEach(cleanup);

describe("SupportUsPage CSV & URL filter", () => {
  it("parses query param and neutralizes CSV formula injection", () => {
    expect(parseSupportUsQueryParam("  기부금  ")).toBe("기부금");
    expect(parseSupportUsQueryParam(null)).toBe("");

    const csv = buildSupportUsChannelsCsv(
      [{ id: "ind", title: "=IND()", summary: "body", href: "/support-us" }],
      ["@RULE()"],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=IND()");
    expect(csv).toContain("'@RULE()");
  });

  it("hydrates ?q= and keeps copy/CSV in the more menu", () => {
    render(
      <MemoryRouter initialEntries={["/support-us?q=noWallet"]}>
        <SupportUsPage />
      </MemoryRouter>,
    );

    expect((screen.getByTestId("support-us-search") as HTMLInputElement).value).toBe("noWallet");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "응원 안내 주소 복사" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "후원 경로·원칙 CSV" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    fireEvent.change(screen.getByTestId("support-us-search"), { target: { value: "" } });
    expect((screen.getByTestId("support-us-search") as HTMLInputElement).value).toBe("");
  });
});
