// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  BRAND_FILM_EDITION_SPECS,
  buildBrandFilmSpecsCsv,
  filterBrandFilmEditionSpecs,
  parseBrandFilmEditionParam,
} from "./brand-film-csv";
import { BrandFilmPage } from "./BrandFilmPage";

vi.mock("./CreatorBrandFilm", () => ({
  CreatorBrandFilm: () => <div data-testid="creator-brand-film" />,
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

describe("BrandFilmPage ?edition= deep-link filter & film specs CSV export", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses edition params, filters specs, and escapes formula prefixes in CSV", () => {
    expect(parseBrandFilmEditionParam("portrait")).toBe("portrait");
    expect(parseBrandFilmEditionParam("invalid")).toBe("all");
    expect(filterBrandFilmEditionSpecs("square")).toHaveLength(1);

    const csv = buildBrandFilmSpecsCsv(
      [{ ...BRAND_FILM_EDITION_SPECS[0]!, channelKo: "=웹 쇼케이스" }],
      24,
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=웹 쇼케이스");
  });

  it("restores ?edition=portrait from URL, copies link, and exports 44px CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:brand-film");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/brand-film?edition=portrait"]}>
        <BrandFilmPage />
      </MemoryRouter>,
    );

    const portraitBtn = screen.getByTestId("brand-film-edition-portrait");
    expect(portraitBtn.getAttribute("aria-pressed")).toBe("true");
    expect(portraitBtn.className).toContain("min-h-11");

    const copyBtn = screen.getByTestId("brand-film-copy-link");
    const exportBtn = screen.getByTestId("brand-film-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("edition=portrait");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // 비율을 '전체'로 되돌려 주소에서 edition이 빠져도 보고 있던 접기는 닫히지 않는다.
    const fold = portraitBtn.closest("details")!;
    expect(fold.open).toBe(true);
    fireEvent.click(screen.getByTestId("brand-film-edition-all"));
    expect(portraitBtn.getAttribute("aria-pressed")).toBe("false");
    expect(fold.open).toBe(true);
  });
});
