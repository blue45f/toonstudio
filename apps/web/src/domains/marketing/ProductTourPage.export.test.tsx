// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PRODUCT_TOUR } from "./product-tour-content";
import {
  buildProductTourChaptersCsv,
  filterProductTourChapters,
  parseProductTourVisualParam,
} from "./product-tour-csv";
import { ProductTourPage } from "./ProductTourPage";

vi.mock("./ProductTourPlayer", () => ({
  ProductTourPlayer: () => <div data-testid="product-tour-player" />,
}));

vi.mock("./ProductTourAdditions", () => ({
  ProductTourAdditions: () => <div data-testid="product-tour-additions" />,
}));

vi.mock("./ProductTourMadeNote", () => ({
  ProductTourMadeNote: () => <div data-testid="product-tour-made-note" />,
}));

vi.mock("./ProductTourTechLinks", () => ({
  ProductTourTechLinks: () => null,
}));

vi.mock("@/shared/components/site-contextual-subnav", () => ({
  SiteContextualSubNav: () => null,
}));

vi.mock("@/shared/components/service-story-journey", () => ({
  ServiceStoryJourney: () => null,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

describe("ProductTourPage ?visual= deep-link filter & chapters CSV export", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses visual params, filters chapters, and escapes formula prefixes in CSV", () => {
    expect(parseProductTourVisualParam("capture")).toBe("capture");
    expect(parseProductTourVisualParam("invalid")).toBe("all");
    expect(filterProductTourChapters(PRODUCT_TOUR.chapters, "concept").length).toBeGreaterThan(0);

    const csv = buildProductTourChaptersCsv(
      [{ ...PRODUCT_TOUR.chapters[0]!, ko: "=개요 챕터" }],
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=개요 챕터");
  });

  it("restores ?visual=concept from URL, copies link, and triggers 44px CSV export", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:product-tour");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/product-tour?visual=concept"]}>
        <ProductTourPage />
      </MemoryRouter>,
    );

    const conceptChip = screen.getByTestId("product-tour-visual-concept");
    expect(conceptChip.getAttribute("aria-pressed")).toBe("true");
    expect(conceptChip.className).toContain("min-h-11");

    const copyBtn = screen.getByTestId("product-tour-copy-link");
    const exportBtn = screen.getByTestId("product-tour-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("visual=concept");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
