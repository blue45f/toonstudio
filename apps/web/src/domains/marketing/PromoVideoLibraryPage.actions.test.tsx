// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PROMO_VIDEO_ITEMS } from "./promo-video-library";
import { PromoVideoLibraryPage } from "./PromoVideoLibraryPage";
import { buildPromoLibraryManifestCsv } from "./promo-library-manifest-csv";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
  vi.restoreAllMocks();
});

function LocationEcho() {
  const location = useLocation();
  return <output data-testid="promo-location">{`${location.pathname}${location.search}${location.hash}`}</output>;
}

describe("PromoVideoLibraryPage active filter chips, URL copy & CSV manifest", () => {
  it("clears individual category, aspect, and query chips while preserving unrelated params", () => {
    render(
      <MemoryRouter initialEntries={["/promo-library?from=campaign&promo-category=shorts&promo-ratio=vertical-9-16&promo-q=%EA%B7%B8%EB%A6%AC%EA%B3%A0"]}>
        <LocationEcho />
        <Routes>
          <Route path="/promo-library" element={<PromoVideoLibraryPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("promo-active-filters")).toBeTruthy();
    fireEvent.click(screen.getByTestId("promo-clear-query"));
    expect(screen.getByTestId("promo-location").textContent).toContain("from=campaign");
    expect(screen.getByTestId("promo-location").textContent).not.toContain("promo-q=");
    expect(screen.getByTestId("promo-location").textContent).toContain("promo-category=shorts");

    fireEvent.click(screen.getByTestId("promo-clear-aspect"));
    expect(screen.getByTestId("promo-location").textContent).not.toContain("promo-ratio=");

    fireEvent.click(screen.getByTestId("promo-clear-category"));
    expect(screen.getByTestId("promo-location").textContent).toBe("/promo-library?from=campaign");
    expect(screen.queryByTestId("promo-active-filters")).toBeNull();
  });

  it("copies filtered URL and per-clip deep link and generates UTF-8 BOM CSV without breaking MP4 anchor count", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    const { container } = render(
      <MemoryRouter initialEntries={["/promo-library?promo-category=shorts"]}>
        <PromoVideoLibraryPage />
      </MemoryRouter>,
    );

    expect(container.querySelectorAll('a[download][href$=".mp4"]')).toHaveLength(49);

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "조건 주소 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/promo-library?promo-category=shorts");

    const firstShort = PROMO_VIDEO_ITEMS.find((item) => item.categoryId === "shorts");
    expect(firstShort).toBeDefined();
    if (firstShort) {
      fireEvent.click(screen.getByTestId(`promo-copy-clip-${firstShort.id}`));
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
      expect(String(writeText.mock.calls[1]?.[0])).toContain(`#promo-clip-${firstShort.id}`);
    }

    const csvKo = buildPromoLibraryManifestCsv(PROMO_VIDEO_ITEMS.slice(0, 2), true);
    expect(csvKo.startsWith("\uFEFF")).toBe(true);
    expect(csvKo).toContain("클립 ID,분류,제목");
    expect(csvKo).toContain(".mp4");

    useI18n.getState().setLang("en");
    const csvEn = buildPromoLibraryManifestCsv(PROMO_VIDEO_ITEMS.slice(0, 1), false);
    expect(csvEn).toContain("Clip ID,Category,Title");
  });
});
