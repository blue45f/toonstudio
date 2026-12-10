// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { buildCreatorMarketplaceProceduralRecord, CREATOR_MARKETPLACE_PROCEDURAL_RECIPES } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";
import { afterEach, describe, expect, it } from "vitest";

import { marketStudioHandoff } from "../models/market-studio-handoff";
import { MarketInstallJourney } from "./MarketInstallJourney";

import type { MarketDeviceInstallSnapshot } from "../hooks/use-market-device-install";

describe("MarketInstallJourney", () => {
  afterEach(cleanup);
  const record = buildCreatorMarketplaceProceduralRecord(CREATOR_MARKETPLACE_PROCEDURAL_RECIPES[0]!);
  const snapshot: MarketDeviceInstallSnapshot = {
    logicalPackId: "test-pack", receipt: null, trackable: false, state: "no-verified-receipt",
  };

  it("보관만 끝난 소재를 장면 준비·원고 삽입 완료로 표시하지 않는다", () => {
    const handoff = marketStudioHandoff(record);
    const { container } = render(<MarketInstallJourney acquired handoff={handoff} record={record} snapshot={snapshot} />);
    expect(screen.getByRole("heading", { name: "Studio에서 3D 장면 준비" })).toBeTruthy();
    expect(screen.getByText(handoff.completionEvidence)).toBeTruthy();
    expect(container.querySelector('[data-market-install-step="library"]')?.getAttribute("data-market-install-step-state")).toBe("complete");
    expect(container.querySelector('[data-market-install-step="activate"]')?.getAttribute("data-market-install-step-state")).toBe("pending");
    expect(container.querySelector('[data-market-install-step="destination"]')?.getAttribute("data-market-install-step-state")).toBe("pending");
    expect(screen.queryByText(/즉시 설치|즉시 적용/)).toBeNull();
  });

  it("도구 설치 영수증 상태를 장면 준비·컷 삽입 영수증으로 재사용하지 않는다", () => {
    const { container } = render(<MarketInstallJourney acquired handoff={marketStudioHandoff(record)} record={record}
      snapshot={{ ...snapshot, state: "installed-current" }} />);
    expect(container.querySelector('[data-market-install-step="activate"]')?.getAttribute("data-market-install-step-state")).toBe("pending");
    expect(container.querySelector('[data-market-install-step="destination"]')?.getAttribute("data-market-install-step-state")).toBe("pending");
  });
});
