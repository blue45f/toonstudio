// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContentPacksPage } from "./ContentPacksPage";
import { CONTENT_PACKS } from "./content-packs";
import {
  buildContentPackSourcesCsv,
  parseContentPackCategory,
} from "./content-packs-sources-csv";

import { copyText } from "@/shared/lib/copy-text";

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="packs-location">{location.pathname}{location.search}</output>;
}

describe("ContentPacksPage category URL sync, link copy, and sources CSV export", () => {
  const fetchSpy = vi.fn<typeof fetch>();

  beforeEach(() => {
    localStorage.clear();
    fetchSpy.mockReset();
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal(
      "navigator",
      Object.assign(Object.create(navigator), {
        locks: {
          request: async (_k: string, _opts: unknown, op: () => unknown) => op(),
        },
      }),
    );
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("validates pack category param and builds formula-safe UTF-8 BOM sources CSV", () => {
    const validCategory = CONTENT_PACKS[0]!.category;
    expect(parseContentPackCategory(validCategory, CONTENT_PACKS, "전체")).toBe(validCategory);
    expect(parseContentPackCategory("없는분야", CONTENT_PACKS, "전체")).toBe("전체");

    const csv = buildContentPackSourcesCsv(
      CONTENT_PACKS[0]!,
      "storyboard",
      [
        {
          id: "aic:1",
          provider: "aic",
          title: "-수식방어 유물",
          creator: "Unknown",
          sourceUrl: "/artworks/1",
          license: "CC0",
          licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
          credit: "Museum",
          fetchedAt: "2026-10-01T00:00:00Z",
          description: "",
        },
      ],
      "=메모수식",
    );
    expect(csv.startsWith("\uFEFFpackId,packTitle,format,resourceId,")).toBe(true);
    expect(csv).toContain("'-수식방어 유물");
    expect(csv).toContain("'=메모수식");
  });

  it("syncs category to URL without network requests, copies pack link, and exports CSV", async () => {
    const targetCategory = CONTENT_PACKS[0]!.category;
    render(
      <MemoryRouter initialEntries={["/research/packs"]}>
        <ContentPacksPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    const catSelect = screen.getByTestId("content-pack-category-select") as HTMLSelectElement;
    expect(catSelect.className).toContain("min-h-11");
    fireEvent.change(catSelect, { target: { value: targetCategory } });
    expect(screen.getByTestId("packs-location").textContent).toContain("cat=");
    expect(fetchSpy).not.toHaveBeenCalled();

    const copyBtn = screen.getByTestId("content-pack-copy-link");
    const exportBtn = screen.getByTestId("content-pack-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(expect.stringContaining("/research/packs?")),
    );

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:packs-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
