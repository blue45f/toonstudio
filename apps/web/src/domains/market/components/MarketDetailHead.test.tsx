// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarketDetailHead } from "./MarketDetailHead";

import {
  SessionContext,
  type SessionContextValue,
} from "@/domains/auth/public/session/auth-session-store";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

const commerceState = vi.hoisted(() => ({
  loading: false,
  isPaidMode: false,
}));

vi.mock("../hooks/use-commerce-config", () => ({
  useCommerceConfig: () => ({
    config: commerceState.loading ? null : null,
    isPaidMode: commerceState.isPaidMode,
    loading: commerceState.loading,
    failed: false,
  }),
}));

vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: () => ({ isAcquired: () => false }),
}));

const GUEST: SessionContextValue = {
  data: null,
  ready: true,
  status: "unauthenticated",
  update: async () => null,
};

const SIGNED_IN: SessionContextValue = {
  data: { user: { id: "user-1", name: "작가" }, token: null },
  ready: true,
  status: "authenticated",
  update: async () => null,
};

const baseRecord = {
  id: "123e4567-e89b-42d3-a456-426614174011",
  packageId: "community/brush/paid-ink",
  name: "유료 먹선 브러시",
  kind: "brush",
  resourceVersion: "1.0.0",
  license: "toonstudio-standard",
  containsAi: false,
  provenance: { origin: "original", authoredByPublisher: true },
  publisher: {
    id: ["223e4567", "e89b", "42d3", "a456", "426614174011"].join("-"),
    name: "작가 스튜디오",
    avatar: null,
  },
  entries: [],
  tags: [],
  access: "free",
} as unknown as CreatorMarketplaceResourceRecord;

function renderHead({
  record = baseRecord,
  session = SIGNED_IN,
  acquired = false,
  onOpenAcquisition = vi.fn(),
}: {
  record?: CreatorMarketplaceResourceRecord;
  session?: SessionContextValue;
  acquired?: boolean;
  onOpenAcquisition?: () => void;
}) {
  return {
    onOpenAcquisition,
    ...render(
      <MemoryRouter>
        <SessionContext.Provider value={session}>
          <MarketDetailHead
            record={record}
            returnTo="/market/browse"
            returnLabel="탐색 결과로 돌아가기"
            termsHref="#market-trust-guarantee-heading"
            locationState={null}
            focusTab="all"
            focusOptions={[{ id: "all", label: "전체 보기" }]}
            onFocus={vi.fn()}
            copied={false}
            onCopy={vi.fn()}
            onExport={vi.fn()}
            acquired={acquired}
            onOpenAcquisition={onOpenAcquisition}
          >
            <div>stage</div>
          </MarketDetailHead>
        </SessionContext.Provider>
      </MemoryRouter>,
    ),
  };
}

afterEach(() => {
  cleanup();
  commerceState.loading = false;
  commerceState.isPaidMode = false;
});

describe("MarketDetailHead paid gating and cart visibility", () => {
  it("gates paid unacquired items behind acquisition button while keeping cart button visible", () => {
    const paidRecord = { ...baseRecord, catalog: { priceKrw: 4900 } };
    const { onOpenAcquisition } = renderHead({ record: paidRecord, session: SIGNED_IN, acquired: false });

    const cta = screen.getByTestId("market-detail-primary-studio-cta");
    expect(cta.tagName).toBe("BUTTON");
    expect(cta.textContent).toBe("구매하고 스튜디오에서 열기");
    fireEvent.click(cta);
    expect(onOpenAcquisition).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: `${paidRecord.name} 장바구니 담기` })).toBeTruthy();
  });

  it("prompts guests to sign in to buy for paid unacquired items", () => {
    const paidRecord = { ...baseRecord, catalog: { priceKrw: 4900 } };
    renderHead({ record: paidRecord, session: GUEST, acquired: false });

    const cta = screen.getByTestId("market-detail-primary-studio-cta");
    expect(cta.tagName).toBe("BUTTON");
    expect(cta.textContent).toBe("로그인하고 구매하기");
    expect(screen.getByRole("button", { name: `${paidRecord.name} 장바구니 담기` })).toBeTruthy();
  });

  it("restores direct Studio link and hides cart button once acquired", () => {
    const paidRecord = { ...baseRecord, catalog: { priceKrw: 4900 } };
    renderHead({ record: paidRecord, session: SIGNED_IN, acquired: true });

    const cta = screen.getByTestId("market-detail-primary-studio-cta");
    expect(cta.tagName).toBe("A");
    expect(cta.getAttribute("href")).toContain(`installMarketResource=${paidRecord.id}`);
    expect(screen.queryByRole("button", { name: `${paidRecord.name} 장바구니 담기` })).toBeNull();
  });

  it("keeps direct Studio link and cart button for free unacquired items", () => {
    const freeRecord = { ...baseRecord, catalog: { priceKrw: 0 } };
    renderHead({ record: freeRecord, session: GUEST, acquired: false });

    const cta = screen.getByTestId("market-detail-primary-studio-cta");
    expect(cta.tagName).toBe("A");
    expect(cta.getAttribute("href")).toContain(`installMarketResource=${freeRecord.id}`);
    expect(screen.getByRole("button", { name: `${freeRecord.name} 장바구니 담기` })).toBeTruthy();
  });

  it("fails closed with a disabled button while price is pending for unacquired items, but stays unlocked when acquired", () => {
    commerceState.loading = true;
    const { rerender } = renderHead({ record: baseRecord, session: SIGNED_IN, acquired: false });
    const pendingCta = screen.getByTestId("market-detail-primary-studio-cta") as HTMLButtonElement;
    expect(pendingCta.tagName).toBe("BUTTON");
    expect(pendingCta.disabled).toBe(true);
    expect(pendingCta.textContent).toContain("가격 확인 중…");

    rerender(
      <MemoryRouter>
        <SessionContext.Provider value={SIGNED_IN}>
          <MarketDetailHead
            record={baseRecord}
            returnTo="/market/browse"
            returnLabel="탐색 결과로 돌아가기"
            termsHref="#market-trust-guarantee-heading"
            locationState={null}
            focusTab="all"
            focusOptions={[{ id: "all", label: "전체 보기" }]}
            onFocus={vi.fn()}
            copied={false}
            onCopy={vi.fn()}
            onExport={vi.fn()}
            acquired={true}
            onOpenAcquisition={vi.fn()}
          >
            <div>stage</div>
          </MarketDetailHead>
        </SessionContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId("market-detail-primary-studio-cta").tagName).toBe("A");
  });
});
