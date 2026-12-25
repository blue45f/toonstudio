// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CloudLibraryHealthVisualBar } from "./CloudLibraryHealthVisualBar";

import type { CreatorMarketplaceCloudLibraryItem } from "@/shared/lib/creator-marketplace-cloud-library-contract";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";
import { useI18n } from "@/shared/lib/i18n";

function makeLibraryItems(): readonly CreatorMarketplaceCloudLibraryItem[] {
  const head = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
  return [
    {
      id: "lib-1",
      logicalPackId: head.packageId,
      packageId: head.packageId,
      name: head.name,
      kind: head.kind,
      addedAt: "2026-10-01T00:00:00.000Z",
      archivedAt: null,
      addedFrom: {
        resourceId: head.id,
        resourceVersion: head.resourceVersion,
        manifestHash: head.manifestHash,
      },
      catalog: { state: "available", head },
      confirmation: {
        state: "confirmed",
        resourceVersion: head.resourceVersion,
        manifestHash: head.manifestHash,
        confirmedAt: "2026-10-02T00:00:00.000Z",
      },
      updateState: "account-confirmed-current-head",
    } as unknown as CreatorMarketplaceCloudLibraryItem,
    {
      id: "lib-2",
      logicalPackId: "pack-unlisted",
      packageId: "pkg-unlisted",
      name: "Archived Ink Set",
      kind: "brush",
      addedAt: "2026-10-01T00:00:00.000Z",
      archivedAt: null,
      addedFrom: {
        resourceId: "res-2",
        resourceVersion: "1.0.0",
        manifestHash: "hash-2",
      },
      catalog: { state: "unavailable", reason: "owner-delisted" },
      confirmation: { state: "unconfirmed" },
      updateState: "catalog-unavailable",
    } as unknown as CreatorMarketplaceCloudLibraryItem,
  ];
}

afterEach(() => {
  act(() => {
    useI18n.setState({ lang: "ko" });
  });
  cleanup();
});

describe("CloudLibraryHealthVisualBar", () => {
  it("renders stacked sync health SVG, Studio confirmed badge, and clean English mode", () => {
    const items = makeLibraryItems();
    const { container } = render(
      <CloudLibraryHealthVisualBar items={items} newerReleaseCount={1} view="active" />,
    );

    const bar = screen.getByTestId("cloud-library-health-visual-bar");
    expect(container.querySelector("svg[viewBox='0 0 360 12']")).not.toBeNull();
    expect(bar.textContent).toContain("Studio 확인 1");

    const btn = screen.getByTestId("cloud-library-health-audio-btn");
    expect(btn.className).toContain("min-h-11");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(bar.textContent).toContain("Library sync health");
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
  });

  it("treats account-confirmed-current-head as up to date and never lets segment sum exceed items.length", () => {
    const items = makeLibraryItems();
    const upgradedCurrent = {
      ...items[0]!,
      addedFrom: {
        ...items[0]!.addedFrom,
        resourceVersion: "0.1.0",
        releaseOrdinal: 1,
        manifestHash: "old-hash",
      },
      updateState: "account-confirmed-current-head" as const,
    };
    const { rerender } = render(
      <CloudLibraryHealthVisualBar items={[upgradedCurrent, items[1]!]} newerReleaseCount={0} view="active" />,
    );
    const bar = screen.getByTestId("cloud-library-health-visual-bar");
    const counts = [...bar.querySelectorAll("ul li strong")].map((el) => Number(el.textContent));
    expect(counts).toEqual([1, 0, 1]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(2);

    rerender(
      <CloudLibraryHealthVisualBar items={[upgradedCurrent, items[1]!]} newerReleaseCount={5} view="active" />,
    );
    const cappedCounts = [...bar.querySelectorAll("ul li strong")].map((el) => Number(el.textContent));
    expect(cappedCounts.reduce((a, b) => a + b, 0)).toBe(2);
  });
});
