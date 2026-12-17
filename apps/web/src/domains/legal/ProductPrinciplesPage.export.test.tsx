// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PRODUCT_PRINCIPLE_GROUPS } from "./product-principles";
import {
  buildProductPrinciplesCsv,
  parsePrinciplesQueryParam,
} from "./product-principles-csv";
import { ProductPrinciplesPage } from "./ProductPrinciplesPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

async function openMoreItem(name: string | RegExp) {
  const more = screen.getByRole("button", { name: "더보기" });
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(more);
  return screen.findByRole("menuitem", { name });
}

describe("ProductPrinciplesPage CSV & URL filter", () => {
  it("parses query param and builds formula-safe UTF-8 BOM CSV", () => {
    expect(parsePrinciplesQueryParam("  AI  ")).toBe("AI");
    expect(parsePrinciplesQueryParam(null)).toBe("");

    const injected = [
      {
        ...PRODUCT_PRINCIPLE_GROUPS[0]!,
        principles: [
          {
            ...PRODUCT_PRINCIPLE_GROUPS[0]!.principles[0]!,
            ko: { title: "=PRINCIPLE()", body: "body", practice: "@PRACTICE()" },
          },
        ],
      },
    ];
    const csv = buildProductPrinciplesCsv(injected, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=PRINCIPLE()");
    expect(csv).toContain("'@PRACTICE()");
  });

  it("hydrates ?q= and keeps copy·CSV in the more menu", async () => {
    const firstTitle = PRODUCT_PRINCIPLE_GROUPS[0]!.principles[0]!.ko.title;
    render(
      <MemoryRouter initialEntries={[`/about/principles?q=${encodeURIComponent(firstTitle)}`]}>
        <ProductPrinciplesPage />
      </MemoryRouter>,
    );

    expect(screen.getByText(firstTitle)).toBeTruthy();
    expect(await openMoreItem("원칙 주소 복사")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "12대 원칙 CSV" })).toBeTruthy();

    fireEvent.change(screen.getByTestId("principles-search"), { target: { value: "" } });
    expect(screen.getByText(PRODUCT_PRINCIPLE_GROUPS[0]!.principles[1]!.ko.title)).toBeTruthy();
  });
});
