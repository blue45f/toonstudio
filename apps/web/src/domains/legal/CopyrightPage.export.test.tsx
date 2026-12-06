// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildCopyrightSectionsCsv,
  parseCopyrightQueryParam,
} from "./copyright-sections-csv";
import { CopyrightPage } from "./CopyrightPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("CopyrightPage CSV & URL filter", () => {
  it("parses query param and neutralizes CSV formula prefixes", () => {
    expect(parseCopyrightQueryParam("  추정값  ")).toBe("추정값");
    expect(parseCopyrightQueryParam(null)).toBe("");

    const csv = buildCopyrightSectionsCsv(
      [{ id: "s1", title: "=SUM(1,2)", body: "@DANGER()" }],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=SUM(1,2)");
    expect(csv).toContain("'@DANGER()");
  });

  it("filters sections via ?q= and renders 44px controls", () => {
    render(
      <MemoryRouter initialEntries={["/copyright?q=추정값"]}>
        <CopyrightPage />
      </MemoryRouter>,
    );

    expect(document.getElementById("copyright-section-metrics")).toBeTruthy();
    expect(document.getElementById("copyright-section-sources")).toBeNull();
    expect(screen.getByTestId("copyright-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("copyright-export-csv").className).toContain("min-h-11");

    fireEvent.change(screen.getByTestId("copyright-section-search"), { target: { value: "" } });
    expect(document.getElementById("copyright-section-sources")).toBeTruthy();
  });
});
