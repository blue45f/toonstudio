// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarketDetailStickyBar } from "./MarketDetailStickyBar";

import type { MarketStudioHandoff } from "../models/market-studio-handoff";
import { MARKET_GUEST_LOGIN_NOTICE_STICKY_ID } from "../models/market-guest-login-notice";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import {
  SessionContext,
  type SessionContextValue,
} from "@/domains/auth/public/session/auth-session-store";

const commerceState = vi.hoisted(() => ({
  loading: false,
  isPaidMode: false,
  defaultPriceKrw: null as number | null,
}));

const wishlistState = vi.hoisted(() => ({
  wishlisted: false,
  toggleWishlist: vi.fn(),
}));

const libraryState = vi.hoisted(() => ({
  acquired: false,
}));

vi.mock("../hooks/use-commerce-config", () => ({
  useCommerceConfig: () => ({
    config: commerceState.loading ? null : { defaultMarketPriceKrw: commerceState.defaultPriceKrw },
    isPaidMode: commerceState.isPaidMode,
    loading: commerceState.loading,
    failed: false,
  }),
}));

vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: () => ({ isAcquired: () => libraryState.acquired }),
}));

vi.mock("../hooks/use-market-wishlist", () => ({
  useMarketWishlist: () => ({
    isWishlisted: () => wishlistState.wishlisted,
    toggleWishlist: wishlistState.toggleWishlist,
  }),
}));

afterEach(() => {
  cleanup();
  commerceState.loading = false;
  commerceState.isPaidMode = false;
  commerceState.defaultPriceKrw = null;
  wishlistState.wishlisted = false;
  libraryState.acquired = false;
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
});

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

const PUBLISHER_ID = ["323e4567", "e89b", "42d3", "a456", "426614174000"].join("-");

const record = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  name: "스타터 잉크 브러시",
  kind: "brush",
  resourceVersion: "1.0.0",
  publisher: { id: PUBLISHER_ID, name: "마켓 작가", avatar: null },
} as unknown as CreatorMarketplaceResourceRecord;

const studioHandoff: MarketStudioHandoff = {
  href: "/studio?installMarketResource=123e4567-e89b-42d3-a456-426614174000",
  mode: "install-tool-pack",
  actionLabel: "스튜디오에 브러시 팩 설치",
  destinationLabel: "브러시 도구 라이브러리",
  summary: "요약",
  completionEvidence: "증거",
};

async function renderBar(session: SessionContextValue, onOpenAcquisition = vi.fn()) {
  Object.defineProperty(window, "scrollY", { value: 300, configurable: true });
  const utils = render(
    <MemoryRouter>
      <SessionContext.Provider value={session}>
        <MarketDetailStickyBar
          record={record}
          studioHandoff={studioHandoff}
          onOpenAcquisition={onOpenAcquisition}
        />
      </SessionContext.Provider>
    </MemoryRouter>,
  );
  fireEvent.scroll(window);
  await waitFor(() => {
    expect(screen.getByRole("button", { name: /내 소재에 추가/ })).toBeTruthy();
  });
  return { ...utils, onOpenAcquisition };
}

describe("MarketDetailStickyBar 게스트 사전 고지", () => {
  it("게스트에게는 획득 버튼 옆에 로그인 필요가 먼저 보이고 버튼이 고지를 참조한다", async () => {
    const { onOpenAcquisition } = await renderBar(GUEST);

    expect(screen.getByText("로그인 필요")).toBeTruthy();
    const acquireButton = screen.getByRole("button", { name: /내 소재에 추가/ });
    expect(acquireButton.getAttribute("aria-describedby"))
      .toBe(MARKET_GUEST_LOGIN_NOTICE_STICKY_ID);
    expect(document.getElementById(MARKET_GUEST_LOGIN_NOTICE_STICKY_ID)?.textContent)
      .toContain("로그인 필요");

    // 클릭 위임 자체는 그대로 부모 핸들러로 간다(부모가 같은 판정으로 로그인 연결).
    fireEvent.click(acquireButton);
    expect(onOpenAcquisition).toHaveBeenCalledTimes(1);
  });

  it("작은 화면에서도 구체적인 적용 행동명을 유지하고 기존 Studio 경로로 연결한다", async () => {
    await renderBar(GUEST);
    const action = screen.getByRole("link", { name: studioHandoff.actionLabel });
    expect(action.getAttribute("href")).toBe(studioHandoff.href);
    expect(action.textContent).toBe(studioHandoff.actionLabel);
    expect(screen.queryByText("Studio", { exact: true })).toBeNull();
    expect(screen.getByText(studioHandoff.actionLabel).className).not.toMatch(/(?:^|\s)(?:hidden|md:inline)(?:\s|$)/);
    expect(action.className).toContain("whitespace-normal");
    expect(action.className).toContain("min-h-12");
    expect(action.className).toContain("pointer-coarse:h-auto");
  });

  it("로그인한 사용자에게는 고지가 없고 버튼도 고지를 참조하지 않는다", async () => {
    await renderBar(SIGNED_IN);

    expect(screen.queryByText("로그인 필요")).toBeNull();
    const acquireButton = screen.getByRole("button", { name: /내 소재에 추가/ });
    expect(acquireButton.getAttribute("aria-describedby")).toBeNull();
  });

  it("유료 미보유 소재에서는 스튜디오 직행 링크 대신 구매하고 열기 버튼으로 획득 흐름을 연다", async () => {
    const onOpenAcquisition = vi.fn();
    const paidRecord = { ...record, catalog: { priceKrw: 4900 } } as CreatorMarketplaceResourceRecord;
    Object.defineProperty(window, "scrollY", { value: 300, configurable: true });
    render(
      <MemoryRouter>
        <SessionContext.Provider value={SIGNED_IN}>
          <MarketDetailStickyBar
            record={paidRecord}
            studioHandoff={studioHandoff}
            onOpenAcquisition={onOpenAcquisition}
          />
        </SessionContext.Provider>
      </MemoryRouter>,
    );
    fireEvent.scroll(window);
    const buyButton = await screen.findByRole("button", { name: "구매하고 열기" });
    expect(screen.queryByRole("link", { name: studioHandoff.actionLabel })).toBeNull();
    fireEvent.click(buyButton);
    expect(onOpenAcquisition).toHaveBeenCalledTimes(1);
  });

  it("가격 확인 중(pending) 미보유 소재는 스튜디오 직행 링크를 숨기고 비활성 버튼을 표시한다", async () => {
    commerceState.loading = true;
    await renderBar(SIGNED_IN);
    const pendingBtn = screen.getByTestId("market-sticky-price-pending") as HTMLButtonElement;
    expect(pendingBtn.disabled).toBe(true);
    expect(pendingBtn.textContent).toContain("가격 확인 중…");
    expect(screen.queryByRole("link", { name: studioHandoff.actionLabel })).toBeNull();
  });

  it("찜 버튼의 표시 텍스트와 aria-label이 일치해 WCAG 2.5.3을 만족한다", async () => {
    wishlistState.wishlisted = true;
    await renderBar(SIGNED_IN);
    const btn = screen.getByRole("button", { name: "찜 해제" });
    expect(btn.getAttribute("aria-label")).toBe("찜 해제");
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.textContent).toContain("찜 해제");
  });
});
