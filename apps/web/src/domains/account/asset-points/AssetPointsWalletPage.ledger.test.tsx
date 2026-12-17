// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAssetPointsStore } from "./asset-points-store";
import { awardCutsClipPublished } from "./asset-points-triggers";
import { buildAssetPointsLedgerCsv } from "./asset-points-ledger-csv";
import { AssetPointsWalletPage } from "./AssetPointsWalletPage";

const authState = vi.hoisted(() => ({ userId: "wallet-user" as string | null }));

vi.mock("@/shared/lib/store", () => {
  const useApp = (selector: (state: { userId: string | null }) => unknown) =>
    selector({ userId: authState.userId });
  useApp.getState = () => ({ userId: authState.userId });
  return { useApp };
});

vi.mock("@/shared/lib/i18n-core", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));

vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen: vi.fn(),
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

function LocationOut() {
  return <output data-testid="wallet-url">{useLocation().search}</output>;
}

beforeEach(() => {
  localStorage.clear();
  authState.userId = "wallet-user";
  useAssetPointsStore.getState().resetForTests();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AssetPointsWalletPage URL ledger filters, search & CSV export", () => {
  it("filters earn vs spend events with URL sync and generates UTF-8 BOM ledger CSV", () => {
    awardCutsClipPublished("clip-ledger-1");
    useAssetPointsStore.getState().spendForResource({
      resourceId: "res-ink",
      resourceName: "먹물 펜촉 브러시",
      pointPrice: 20,
    });

    render(
      <MemoryRouter initialEntries={["/account/points"]}>
        <AssetPointsWalletPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(screen.getByText(/소재 구매 · 먹물 펜촉 브러시/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("wallet-history-filter-spend"));
    expect(screen.getByTestId("wallet-url").textContent).toBe("?kind=spend");
    expect(screen.getByText(/소재 구매 · 먹물 펜촉 브러시/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("wallet-history-filter-all"));
    fireEvent.change(screen.getByTestId("wallet-history-search"), {
      target: { value: "먹물 펜촉" },
    });
    expect(screen.getByText(/소재 구매 · 먹물 펜촉 브러시/)).toBeTruthy();

    const csv = buildAssetPointsLedgerCsv(useAssetPointsStore.getState().events, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    // 공용 CSV 셀 보호가 "-"로 시작하는 칸 앞에 '를 붙인다(수식 주입 방지).
    expect(csv).toContain("spend,'-20,소재 구매 · 먹물 펜촉 브러시");
  });
});
