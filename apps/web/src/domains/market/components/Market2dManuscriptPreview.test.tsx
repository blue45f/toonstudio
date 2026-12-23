// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

import { Market2dManuscriptPreview } from "./Market2dManuscriptPreview";

function firstAssetRecord(): CreatorMarketplaceResourceRecord {
  const found = CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === "asset");
  if (!found) throw new Error("Expected at least one starter asset record");
  return found;
}

function originalAssetRecords(): readonly CreatorMarketplaceResourceRecord[] {
  return CREATOR_MARKETPLACE_STARTER_RECORDS.filter(
    (item) => item.kind === "asset" && item.provenance.origin === "original",
  );
}

afterEach(() => {
  cleanup();
});

describe("Market2dManuscriptPreview", () => {
  it("renders verified preview images for CC0 photo, transparent cutout, AI background, and original SVG assets", () => {
    const cc0Asset = firstAssetRecord();
    const originals = originalAssetRecords();
    const generatedBg = originals.find((item) => item.id.startsWith("e2500000"));
    const originalSvg = originals.find((item) => item.packageId.includes("comic-emphasis-bubbles"));
    if (!generatedBg || !originalSvg) {
      throw new Error("Expected generated background and original SVG starter assets");
    }

    for (const record of [cc0Asset, generatedBg, originalSvg]) {
      const { unmount } = render(<Market2dManuscriptPreview record={record} />);
      const img = screen.getByRole("img", { name: /원고 컷 미리보기/u }) as HTMLImageElement;
      expect(img.getAttribute("src")).toBeTruthy();
      expect(screen.queryByTestId("manuscript-cover-fallback")).toBeNull();
      unmount();
    }
  });

  it("switches manuscript backdrops, toggles dialogue bubble overlay, and updates zoom levels with 44px controls", () => {
    const asset = firstAssetRecord();
    render(<Market2dManuscriptPreview record={asset} />);

    const region = screen.getByRole("region", { name: `${asset.name} 원고 컷 시험` });
    expect(region.getAttribute("data-backdrop")).toBe("paper");
    expect(region.getAttribute("data-zoom")).toBe("100");

    const viewport = screen.getByTestId("manuscript-viewport");
    expect(viewport.className).toContain("overflow-auto");
    expect(viewport.className).toContain("overscroll-contain");
    expect(viewport.className).toContain("max-h-[380px]");

    // Backdrop mode switches
    const backdropGroup = screen.getByRole("group", { name: "원고 바탕 선택" });
    const lightBtn = within(backdropGroup).getByRole("button", { name: "밝은 원고" });
    const darkBtn = within(backdropGroup).getByRole("button", { name: "어두운 연출 컷" });
    const gridBtn = within(backdropGroup).getByRole("button", { name: "투명 격자" });

    for (const btn of [lightBtn, darkBtn, gridBtn]) {
      expect(btn.className).toContain("min-h-11");
      expect(btn.className).toContain("min-w-11");
      expect(btn.className).toContain("[word-break:keep-all]");
      expect(btn.className).toContain("motion-reduce:transition-none");
    }
    expect(lightBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(darkBtn);
    expect(region.getAttribute("data-backdrop")).toBe("dark");
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true");
    expect(lightBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(gridBtn);
    expect(region.getAttribute("data-backdrop")).toBe("grid");
    expect(gridBtn.getAttribute("aria-pressed")).toBe("true");
    expect(viewport.style.backgroundImage).toContain("repeating-conic-gradient");

    // Speech bubble & cut border overlay toggle
    const overlayBtn = screen.getByRole("button", { name: "말풍선·컷 테두리" });
    expect(overlayBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("manuscript-cut-overlay")).toBeTruthy();
    expect(screen.getByText("여기가 바로 그 장면이야!")).toBeTruthy();

    fireEvent.click(overlayBtn);
    expect(overlayBtn.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("manuscript-cut-overlay")).toBeNull();

    fireEvent.click(overlayBtn);
    expect(overlayBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("여기가 바로 그 장면이야!")).toBeTruthy();

    // Zoom selector (100% / 175% / 250%)
    const zoomGroup = screen.getByRole("group", { name: "배율 선택" });
    const zoom100 = within(zoomGroup).getByRole("button", { name: "100%" });
    const zoom175 = within(zoomGroup).getByRole("button", { name: "175%" });
    const zoom250 = within(zoomGroup).getByRole("button", { name: "250%" });
    for (const btn of [zoom100, zoom175, zoom250]) {
      expect(btn.className).toContain("min-h-11");
      expect(btn.className).toContain("tabular-nums");
    }

    fireEvent.click(zoom175);
    expect(region.getAttribute("data-zoom")).toBe("175");
    expect(zoom175.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(zoom250);
    expect(region.getAttribute("data-zoom")).toBe("250");
    expect(zoom250.getAttribute("aria-pressed")).toBe("true");
  });

  it("applies compact viewport height, switches multi-entry assets, and falls back cleanly on image error", () => {
    const [first, second] = originalAssetRecords();
    if (!first || !second) {
      throw new Error("Expected at least two original starter asset records");
    }
    const multiAsset: CreatorMarketplaceResourceRecord = {
      ...first,
      id: "multi-asset-pack",
      name: "복합 2D 소재 팩",
      entries: [
        { ...first.entries[0]!, id: "asset/first", name: "첫 번째 배경" },
        { ...second.entries[0]!, id: "asset/second", name: "두 번째 소품" },
      ],
    };

    const { rerender } = render(<Market2dManuscriptPreview record={multiAsset} compact />);
    expect(screen.getByTestId("manuscript-viewport").className).toContain("max-h-[240px]");

    const firstImg = screen.getByRole("img", { name: "첫 번째 배경 원고 컷 미리보기" }) as HTMLImageElement;
    const firstSrc = firstImg.getAttribute("src");

    const secondEntryBtn = screen.getByRole("button", { name: "두 번째 소품" });
    expect(secondEntryBtn.className).toContain("min-h-11");
    fireEvent.click(secondEntryBtn);

    const secondImg = screen.getByRole("img", { name: "두 번째 소품 원고 컷 미리보기" }) as HTMLImageElement;
    expect(secondImg.getAttribute("src")).not.toBe(firstSrc);

    // Image load error falls back to MarketResourceCover instead of showing a broken image
    fireEvent.error(secondImg);
    expect(screen.getByTestId("manuscript-cover-fallback")).toBeTruthy();

    // Switching to another record resets failedSrc and entryIndex
    rerender(<Market2dManuscriptPreview record={first} compact />);
    expect(screen.queryByTestId("manuscript-cover-fallback")).toBeNull();
    expect(screen.getByRole("img", { name: `${first.entries[0]!.name} 원고 컷 미리보기` })).toBeTruthy();
  });
});
