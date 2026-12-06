// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SITEMAP_DIRECTORY_ENTRIES } from "./site-directory-data";
import {
  buildSitemapDirectoryCsv,
  parseSitemapTierParam,
} from "./sitemap-directory-csv";
import { SitemapDirectoryPage } from "./SitemapDirectoryPage";

vi.mock("./SiteDirectorySearch", () => ({
  SiteDirectorySearch: () => <div data-testid="mock-directory-search" />,
}));
vi.mock("./SiteDirectoryPersonalized", () => ({
  SiteDirectoryPersonalized: () => <div data-testid="mock-directory-personalized" />,
}));

afterEach(cleanup);

describe("SitemapDirectoryPage CSV & tier deep-link", () => {
  it("parses tier param and builds formula-safe UTF-8 BOM CSV", () => {
    expect(parseSitemapTierParam("labs")).toBe("labs");
    expect(parseSitemapTierParam("invalid")).toBe("all");

    const injected = [
      {
        ...SITEMAP_DIRECTORY_ENTRIES[0]!,
        label: { ko: "=MENU()", en: "@MENU()" },
      },
    ];
    const csv = buildSitemapDirectoryCsv(injected, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=MENU()");
  });

  it("highlights ?tier=labs card and exposes 44px controls", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/sitemap/all?tier=labs"]}>
        <SitemapDirectoryPage />
      </MemoryRouter>,
    );

    const activeTierLink = container.querySelector('[data-tier-active="true"]');
    expect(activeTierLink?.getAttribute("href")).toContain("tier=labs");
    expect(screen.getByTestId("sitemap-directory-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("sitemap-directory-export-csv").className).toContain("min-h-11");
  });
});
