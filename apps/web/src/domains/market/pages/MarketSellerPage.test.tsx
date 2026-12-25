/**
 * 포인트 판매·공동구매 페이지 테스트 — 빈 상태와 진짜 상태의 구분,
 * 등록→구매→정산 기록, 공동구매 참여까지 표면이 모델에 닿는지를 검증한다.
 * 세션은 hoisted 모의 상태로 제어하고 잔액은 활동 적립으로만 채운다.
 */

// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketSellerPage } from "./MarketSellerPage";
import {
  createGroupBuyCampaign,
  getGroupBuyCampaignById,
  joinGroupBuyCampaign,
} from "../models/market-group-buy";
import { getMarketSaleRecords } from "../models/market-sales-ledger";
import { createSellerListing } from "../models/market-seller-listings";

import {
  awardCutsClipPublished,
  awardDailyLoginBonus,
  useAssetPointsStore,
} from "@/domains/account/public/asset-points";

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

const auth = vi.hoisted(() => ({
  userId: null as string | null,
  listeners: new Set<(session: { user: { id: string } } | null) => void>(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => auth.userId,
  getAuthSession: () =>
    auth.userId ? { user: { id: auth.userId, name: "테스터" } } : null,
  listeners: auth.listeners,
}));

const appState = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/shared/lib/store", () => {
  const useApp = (selector: (state: { userId: string | null }) => unknown) =>
    selector({ userId: appState.userId });
  useApp.getState = () => ({ userId: appState.userId });
  return { useApp };
});

const requestAuthModalOpen = vi.hoisted(() => vi.fn());
vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen,
}));

const SELLER = "seller-1";
const BUYER = "buyer-1";

function signIn(userId: string | null) {
  auth.userId = userId;
  appState.userId = userId;
  const session = userId ? { user: { id: userId } } : null;
  auth.listeners.forEach((listener) => listener(session));
}

/** 활동 적립으로 잔액을 채운다. 원장이 미래 시각 이벤트를 잔액에서 제외하므로, 오늘 정오처럼 실행 시각에 따라 미래가 될 수 있는 날짜는 피하고 어제부터 과거 날짜로만 쌓는다. */
function fund(points: number): void {
  const today = new Date();
  let dayOffset = 1;
  let remaining = points;
  let salt = 0;
  while (remaining > 0) {
    const now = new Date(today.getFullYear(), today.getMonth(), today.getDate() - dayOffset, 12, 0, 0, 0);
    awardDailyLoginBonus(now);
    remaining -= 10;
    for (const clip of [`page-fund-${salt}-a`, `page-fund-${salt}-b`]) {
      if (remaining <= 0) break;
      awardCutsClipPublished(clip, now);
      remaining -= 30;
    }
    salt += 1;
    dayOffset += 1;
  }
}

function seedListing(
  pointPrice = 100,
  options?: { readonly kind?: "brush" | "3d-asset"; readonly linkedResourceId?: string },
) {
  const result = createSellerListing({
    sellerId: SELLER,
    sellerName: "판매자",
    title: "페이지 테스트 브러시",
    kind: options?.kind ?? "brush",
    description: "표면 테스트용 리스팅",
    pointPrice,
    ...(options?.linkedResourceId ? { linkedResourceId: options.linkedResourceId } : {}),
  });
  if (!result.ok) throw new Error(`리스팅 생성 실패: ${result.reason}`);
  return result.listing;
}

const SELLER_SCREENS = {
  listings: "판매 리스팅", "group-buys": "공동구매", manage: "판매 관리", simulator: "정산 시뮬레이터",
} as const;
type SellerScreen = keyof typeof SELLER_SCREENS;
function selectSellerScreen(value: SellerScreen) {
  const label = SELLER_SCREENS[value];
  const menu = screen.getByRole("button", { name: /^판매자 작업 화면/u });
  if (menu.textContent === label) return;
  fireEvent.keyDown(menu, { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: label }));
}
function SellerRouteProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return <><output data-testid="seller-route">{location.pathname}{location.search}{location.hash}</output><button type="button" onClick={() => navigate(-1)}>테스트 뒤로</button><button type="button" onClick={() => navigate(1)}>테스트 앞으로</button></>;
}

function mount(entry = "/market/seller") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <MarketSellerPage />
      <SellerRouteProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  auth.userId = null;
  appState.userId = null;
  auth.listeners.clear();
  requestAuthModalOpen.mockClear();
  useAssetPointsStore.getState().resetForTests();
});

afterEach(() => {
  cleanup();
});

describe("MarketSellerPage", () => {
  it("게스트에게는 빈 상태를 빈 상태로 보여주고 판매 관리는 로그인으로 유도한다", () => {
    mount();
    expect(screen.getByRole("heading", { name: "판매자 센터" })).toBeTruthy();
    openMore();
    const center = screen.getByRole("menuitem", { name: "판매자 센터" });
    expect(center.getAttribute("href")).toBe("/market/seller");
    expect(center.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("menuitem", { name: "패키지 관리" }).getAttribute("href")).toBe("/market/manage");
    fireEvent.keyDown(center, { key: "Escape" });
    fireEvent.keyDown(screen.getByRole("button", { name: "판매, 마켓" }), { key: "Enter" });
    const sceneLink = screen.getByRole("menuitem", { name: "판매" });
    expect(sceneLink.getAttribute("href")).toBe("/market/seller");
    expect(sceneLink.getAttribute("aria-current")).toBe("page");
    fireEvent.keyDown(sceneLink, { key: "Escape" });
    expect(screen.getByRole("link", { name: "소재 등록" }).getAttribute("href")).toBe("/market/publish");
    expect(screen.getByText("아직 등록된 판매 리스팅이 없어요")).toBeTruthy();
    selectSellerScreen("group-buys");
    expect(screen.getByText(/아직 공동구매가 없어요/)).toBeTruthy();
    selectSellerScreen("manage");
    expect(screen.getByText("로그인하면 판매자로 등록할 수 있어요")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "로그인하기" }));
    expect(requestAuthModalOpen).toHaveBeenCalledWith(
      expect.objectContaining({ source: "market-seller", mode: "login" }),
    );
  });

  it("판매자가 단계형 마법사로 리스팅을 등록하면 목록과 내 리스팅에 바로 나타난다", () => {
    signIn(SELLER);
    mount();
    selectSellerScreen("manage");
    // 1단계(기본 정보) → 2단계(설명·가격) → 3단계(확인·등록)
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "내 첫 브러시" } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    fireEvent.change(screen.getByLabelText("포인트 가격"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain("확인·등록");
    fireEvent.click(screen.getByRole("button", { name: "리스팅 등록" }));
    expect(screen.getByText(/리스팅을 등록했어요/)).toBeTruthy();
    expect(screen.getAllByText("내 첫 브러시").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("내가 등록한 리스팅이에요.")).toBeTruthy();
  });

  it("제목 없이 다음을 누르면 첫 단계에 머물며 오류를 알리고 해당 칸으로 포커스를 옮긴다", () => {
    signIn(SELLER);
    mount();
    selectSellerScreen("manage");
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByRole("alert").textContent).toBe("제목을 입력하세요.");
    const title = screen.getByLabelText("제목");
    expect(title.getAttribute("aria-invalid")).toBe("true");
    expect(title.getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    expect(document.activeElement).toBe(title);
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain("기본 정보");
  });

  it("가격이 최소보다 낮으면 설명·가격 단계에서 막히고, 이전으로 돌아가도 입력은 유지된다", () => {
    signIn(SELLER);
    mount();
    selectSellerScreen("manage");
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "유지될 제목" } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    fireEvent.change(screen.getByLabelText("포인트 가격"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByRole("alert").textContent).toBe("가격은 최소 10P부터예요.");
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain("설명·가격");
    expect(document.activeElement).toBe(screen.getByLabelText("포인트 가격"));

    fireEvent.click(screen.getByRole("button", { name: "이전" }));
    // 단계를 옮기면 이전 오류 안내는 거두고, 먼저 입력한 값은 그대로 남는다.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByDisplayValue("유지될 제목")).toBe(screen.getByLabelText("제목"));
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain("기본 정보");
  });

  it("확인 단계는 입력한 값을 요약해 보여 주고, 폼 제출(Enter)은 다음 단계와 같게 동작한다", () => {
    signIn(SELLER);
    mount();
    selectSellerScreen("manage");
    const form = screen.getByRole("form", { name: "새 리스팅 등록" });
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "요약될 브러시" } });
    fireEvent.submit(form);
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain("설명·가격");
    fireEvent.change(screen.getByLabelText("포인트 가격"), { target: { value: "150" } });
    fireEvent.submit(form);

    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain("확인·등록");
    expect(screen.getByText("요약될 브러시")).toBeTruthy();
    expect(screen.getByText("브러시")).toBeTruthy();
    expect(screen.getByText("150P")).toBeTruthy();
    expect(screen.getByText("설명 없음")).toBeTruthy();
    // 마지막 단계의 제출만 리스팅을 만든다 — 그 전까지는 저장된 리스팅이 없다.
    expect(screen.getByRole("button", { name: "리스팅 등록" })).toBeTruthy();
    expect(screen.queryByText(/리스팅을 등록했어요/)).toBeNull();
  });

  it("구매자가 포인트로 사면 소유 중으로 바뀌고 판매 원장에 기록된다", () => {
    seedListing(100);
    signIn(BUYER);
    fund(150);
    mount();
    expect(screen.getByText("페이지 테스트 브러시")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "포인트로 구매" }));
    expect(screen.getByText(/구매했어요/)).toBeTruthy();
    expect(screen.getByText("소유 중")).toBeTruthy();
    expect(screen.getByRole("link", { name: "워크숍에서 소재 등록" }).getAttribute("href"))
      .toBe("/market/publish?section=workshop&kind=brush");
    const sales = getMarketSaleRecords();
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({ sellerId: SELLER, buyerId: BUYER, settlementPoints: 90 });
  });

  it("서버 소재 UUID가 연결된 리스팅과 3D 미연결 리스팅은 유효한 스튜디오 딥링크를 사용한다", () => {
    const linkedUuid = "123e4567-e89b-42d3-a456-426614174099";
    seedListing(100, { linkedResourceId: linkedUuid });
    seedListing(120, { kind: "3d-asset" });
    signIn(BUYER);
    fund(300);
    mount();
    const buyButtons = screen.getAllByRole("button", { name: "포인트로 구매" });
    for (const btn of buyButtons) fireEvent.click(btn);
    const linkedCta = screen.getByRole("link", { name: "스튜디오 열기" });
    expect(linkedCta.getAttribute("href")).toContain(`installMarketResource=${linkedUuid}`);
    expect(linkedCta.getAttribute("href")).toContain("marketReturn=%2Fmarket%2Fseller");
    expect(screen.getByRole("link", { name: "3D 스튜디오 열기" }).getAttribute("href")).toBe("/studio?mode=3d");
  });

  it("게스트에게 리스팅 구매와 공동구매 참여 로그인 버튼을 제공하고 달성 완료 공동구매에 다음 이동 경로를 연결한다", () => {
    const listing = seedListing(100);
    const opened = createGroupBuyCampaign({
      listingId: listing.id,
      sellerId: SELLER,
      targetCount: 2,
      deadlineAt: new Date(Date.now() + 3 * 3_600_000),
    });
    if (!opened.ok) throw new Error(`캠페인 개설 실패: ${opened.reason}`);
    mount();
    const buyLogin = screen.getByRole("button", { name: "로그인하고 구매하기" });
    expect(buyLogin.className).toContain("min-h-11");
    fireEvent.click(buyLogin);
    expect(requestAuthModalOpen).toHaveBeenCalledWith(
      expect.objectContaining({ source: "market-seller-listing", mode: "login" }),
    );
    selectSellerScreen("group-buys");
    const joinLogin = screen.getByRole("button", { name: "로그인하고 참여하기" });
    expect(joinLogin.className).toContain("min-h-11");
    fireEvent.click(joinLogin);
    expect(requestAuthModalOpen).toHaveBeenCalledWith(
      expect.objectContaining({ source: "market-group-buy", mode: "login" }),
    );
  });

  it("공동구매 카드에서 참여하면 예약 차감되고 참여 중으로 표시된다", () => {
    const listing = seedListing(100);
    const opened = createGroupBuyCampaign({
      listingId: listing.id,
      sellerId: SELLER,
      targetCount: 2,
      deadlineAt: new Date(Date.now() + 3 * 3_600_000),
    });
    if (!opened.ok) throw new Error(`캠페인 개설 실패: ${opened.reason}`);
    signIn(BUYER);
    fund(150);
    mount();
    selectSellerScreen("group-buys");
    expect(screen.getAllByText("진행 중").length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: "포인트 예약하고 참여" }));
    expect(screen.getByText(/참여했어요/)).toBeTruthy();
    expect(screen.getByText(/참여 중이에요/)).toBeTruthy();
    expect(getMarketSaleRecords()).toHaveLength(0);
  });

  it("달성 완료 공동구매 카드는 참여한 로그인 구매자에게만 스튜디오 열기를 보여주고 리스팅 소유 중 상태를 반영한다", () => {
    const listing = seedListing(100);
    const opened = createGroupBuyCampaign({
      listingId: listing.id,
      sellerId: SELLER,
      targetCount: 2,
      deadlineAt: new Date(Date.now() + 3 * 3_600_000),
    });
    if (!opened.ok) throw new Error("campaign failed");

    signIn(BUYER);
    fund(150);
    expect(joinGroupBuyCampaign({ campaignId: opened.campaign.id, buyerId: BUYER, buyerName: "구매자 1" }).ok).toBe(true);

    signIn("buyer-2");
    fund(150);
    const finished = joinGroupBuyCampaign({ campaignId: opened.campaign.id, buyerId: "buyer-2", buyerName: "구매자 2" });
    expect(finished.ok && finished.campaign.status === "succeeded").toBe(true);

    // 1) 게스트: 스튜디오 열기 숨김
    signIn(null);
    const guestView = mount("/market/seller#seller-group-buys");
    expect(screen.queryByRole("link", { name: "스튜디오 열기" })).toBeNull();
    expect(screen.getByRole("link", { name: "마켓에서 소재 찾아보기" })).toBeTruthy();
    guestView.unmount();

    // 2) 미참여 로그인 계정: 스튜디오 열기 숨김
    signIn("outsider-1");
    const outsiderView = mount("/market/seller#seller-group-buys");
    expect(screen.queryByRole("link", { name: "스튜디오 열기" })).toBeNull();
    outsiderView.unmount();

    // 3) 참여한 구매자(BUYER): 공동구매 카드에 유효한 워크숍/스튜디오 이동 링크 노출 + 리스팅 카드에 소유 중 표시(이중 구매 차단)
    signIn(BUYER);
    mount("/market/seller#seller-group-buys");
    expect(screen.getByRole("link", { name: "워크숍에서 소재 등록" }).getAttribute("href"))
      .toBe("/market/publish?section=workshop&kind=brush");
    selectSellerScreen("listings");
    expect(screen.getByText("소유 중")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "포인트로 구매" })).toBeNull();
  });

  it("판매 관리에서 리스팅 판매 중단 시 진행 중 공동구매가 자동 취소·환불되고, 게스트에게는 제출 전 점검 패널을 열지 않는다", () => {
    const listing = seedListing(100);
    const opened = createGroupBuyCampaign({
      listingId: listing.id,
      sellerId: SELLER,
      targetCount: 2,
      deadlineAt: new Date(Date.now() + 3 * 3_600_000),
    });
    if (!opened.ok) throw new Error("campaign failed");

    // 게스트가 제출 전 점검 disclosure를 열면 로그인 유도만 표시하고 local-seller 패널을 마운트하지 않는다.
    signIn(null);
    const guestView = mount();
    const disclosure = screen.getByTestId("market-seller-studio-submission-disclosure");
    fireEvent.click(disclosure.querySelector("summary")!);
    const checkLogin = screen.getByRole("button", { name: "로그인하고 점검 열기" });
    expect(checkLogin.className).toContain("min-h-11");
    fireEvent.click(checkLogin);
    expect(requestAuthModalOpen).toHaveBeenCalledWith(
      expect.objectContaining({ source: "market-seller-submission", mode: "login" }),
    );
    guestView.unmount();

    // 판매자 로그인: 실제 서버 원화 정산이 상단에 우선 배치되고, 로컬 포인트 체험은 별도 분리되며, 판매 중단 시 진행 중 공동구매가 취소된다.
    signIn(SELLER);
    mount("/market/seller#seller-tools");
    const liveSettlement = screen.getByTestId("market-seller-live-settlement");
    const localLab = screen.getByTestId("market-seller-local-lab");
    expect(liveSettlement.compareDocumentPosition(localLab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/브라우저 로컬 포인트 체험 \(실제 정산·지갑 미반영\)/)).toBeTruthy();
    expect(screen.getByText(/실제 서버 원화\(KRW\) 판매 정산/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "서버 소재 등록" }).getAttribute("href")).toBe("/market/publish");
    expect(screen.getByRole("link", { name: "서버 패키지 관리" }).getAttribute("href")).toBe("/market/manage");
    // seller-1은 비-UUID이므로 3탭 바에 잘못된 내 스토어 링크를 렌더하지 않는다.
    expect(screen.queryByTestId("market-seller-open-storefront")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "판매 중단" }));
    expect(getGroupBuyCampaignById(opened.campaign.id)?.status).toBe("cancelled");
    expect(screen.getByText(/진행 중이던 공동구매 1건을 취소·환불 처리했어요/)).toBeTruthy();
  });

  it("유효한 UUID 계정은 판매자 3탭 바에 내 스토어 열기 링크를 표시한다", () => {
    const validUuid = "123e4567-e89b-42d3-a456-426614174088";
    signIn(validUuid);
    mount();
    const tabs = screen.getByTestId("market-seller-center-tabs");
    expect(tabs.textContent).toContain("판매자 센터");
    expect(tabs.textContent).toContain("소재 등록");
    expect(tabs.textContent).toContain("패키지 관리");
    expect(screen.getByTestId("market-seller-open-storefront").getAttribute("href"))
      .toBe(`/market/creator/${validUuid}`);
  });

  it("창작자 예상 정산 시뮬레이터와 내 배급자 스토어 바로가기를 제공한다", () => {
    signIn(SELLER);
    mount();
    selectSellerScreen("simulator");

    openMore();
    expect(screen.getByRole("menuitem", { name: "내 스토어" }).getAttribute("href"))
      .toBe(`/market/creator/${SELLER}`);
    expect(screen.getByRole("menuitem", { name: "패키지 관리" }).getAttribute("href"))
      .toBe("/market/manage");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    const netBefore = screen.getByTestId("seller-sim-net-payout").textContent;
    fireEvent.click(screen.getByRole("button", { name: "프로 파트너 (10%)" }));
    const netAfterPro = screen.getByTestId("seller-sim-net-payout").textContent;
    expect(netAfterPro).not.toBe(netBefore);

    fireEvent.change(screen.getByLabelText("시뮬레이션 판매가 (원)"), { target: { value: "30000" } });
    expect(screen.getByTestId("seller-sim-net-payout").textContent).toContain("원");
  });
});


it("판매자 목적 URL과 Back이 진행 중인 등록 폼·query·fragment를 보존한다", () => {
  signIn(SELLER);
  mount("/market/seller?x=1&x=2#seller-tools");
  const input = screen.getByLabelText("제목") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "미저장 판매 소재" } });
  selectSellerScreen("simulator");
  expect(screen.getByTestId("seller-route").textContent).toBe("/market/seller?x=1&x=2&view=simulator#seller-tools");
  expect(screen.queryByRole("form", { name: "새 리스팅 등록" })).toBeNull();
  expect(getMarketSaleRecords()).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "테스트 뒤로" }));
  expect(screen.getByRole("form", { name: "새 리스팅 등록" })).toBeTruthy();
  expect(screen.getByLabelText("제목")).toBe(input);
  expect(input.value).toBe("미저장 판매 소재");
  expect(screen.getByTestId("seller-route").textContent).toBe("/market/seller?x=1&x=2#seller-tools");
});

it.each<[string, SellerScreen]>([["#seller-group-buys", "group-buys"], ["#seller-revenue-simulator", "simulator"], ["#seller-tools", "manage"]])("기존 %s 앵커가 해당 작업을 열고 목록으로도 돌아갈 수 있다", (hash, value) => {
  mount(`/market/seller${hash}`);
  expect(screen.getByRole("button", { name: /^판매자 작업 화면/u }).textContent).toBe(SELLER_SCREENS[value]);
  selectSellerScreen("listings");
  expect(screen.getByRole("button", { name: /^판매자 작업 화면/u }).textContent).toBe(SELLER_SCREENS.listings);
  expect(screen.getByText("아직 등록된 판매 리스팅이 없어요")).toBeTruthy();
});
