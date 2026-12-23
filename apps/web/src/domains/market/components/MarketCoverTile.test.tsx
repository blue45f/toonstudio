// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarketCoverTile } from "./MarketCoverTile";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

vi.mock("../hooks/use-commerce-config", () => ({
  useCommerceConfig: () => ({
    config: null,
    isPaidMode: false,
    loading: false,
    failed: false,
  }),
}));

const baseRecord = {
  id: "123e4567-e89b-42d3-a456-426614174022",
  packageId: "community/palette/sunset",
  name: "노을 팔레트",
  kind: "palette",
  resourceVersion: "1.0.0",
  tags: [],
  entries: [],
  publisher: { id: "pub-1", name: "작가", avatar: null },
} as unknown as CreatorMarketplaceResourceRecord;

afterEach(cleanup);

describe("MarketCoverTile", () => {
  it("renders accessible free and paid prices via useMarketCardPrice", () => {
    const { rerender } = render(
      <MemoryRouter>
        <MarketCoverTile record={baseRecord} />
      </MemoryRouter>,
    );
    expect(screen.getByText("무료")).toBeTruthy();
    expect(screen.getByRole("link", { name: /노을 팔레트.*무료/u })).toBeTruthy();

    rerender(
      <MemoryRouter>
        <MarketCoverTile record={{ ...baseRecord, catalog: { priceKrw: 3500 } }} />
      </MemoryRouter>,
    );
    expect(screen.getByText("3,500원")).toBeTruthy();
    expect(screen.getByRole("link", { name: /노을 팔레트.*3,500원/u })).toBeTruthy();
  });
});
