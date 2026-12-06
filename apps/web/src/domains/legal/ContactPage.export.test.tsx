// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildContactPathsCsv, parseContactQueryParam } from "./contact-paths-csv";
import { ContactPage } from "./ContactPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/shared/components/site-experience/WorkflowIllustration", () => ({
  WorkflowIllustration: () => <span data-testid="workflow-illustration" />,
}));

afterEach(cleanup);

describe("ContactPage CSV & URL filter", () => {
  it("parses query param and builds UTF-8 BOM CSV with formula neutralization", () => {
    expect(parseContactQueryParam("  버그  ")).toBe("버그");
    expect(parseContactQueryParam(null)).toBe("");

    const csv = buildContactPathsCsv(
      [{ id: "bug", href: "/feedback?type=bug", title: "=BUG()", body: "desc" }],
      [{ id: "etc", title: "+TOPIC()", body: "desc" }],
      "ko",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=BUG()");
    expect(csv).toContain("'+TOPIC()");
  });

  it("filters dedicated contact paths via ?q= and keeps 44px buttons", () => {
    render(
      <MemoryRouter initialEntries={["/contact?q=버그"]}>
        <ContactPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: /버그 제보/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /사이트 문의/ })).toBeNull();
    expect(screen.getByTestId("contact-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("contact-export-csv").className).toContain("min-h-11");

    fireEvent.change(screen.getByTestId("contact-path-search"), { target: { value: "" } });
    expect(screen.getByRole("link", { name: /사이트 문의/ })).toBeTruthy();
  });
});
