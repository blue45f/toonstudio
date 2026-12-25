// @vitest-environment jsdom

import type { CommerceOrderPublicEntry } from "@toonstudio/contracts/commerce";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketOrdersPage } from "./MarketOrdersPage";
import { formatMarketDateTime } from "../models/market-kind";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

const mocks = vi.hoisted(() => ({
  useSession: vi.fn(),
  requestAuthModalOpen: vi.fn(),
  listMyCommerceOrders: vi.fn(),
  getCommerceConfig: vi.fn(),
  getCreatorMarketplaceResource: vi.fn(),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: mocks.useSession,
}));

vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen: mocks.requestAuthModalOpen,
}));

vi.mock("../commerce-api", () => ({
  listMyCommerceOrders: mocks.listMyCommerceOrders,
  getCommerceConfig: mocks.getCommerceConfig,
}));

vi.mock("../remotes/market-resource-remote", () => ({
  getCreatorMarketplaceResource: mocks.getCreatorMarketplaceResource,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCreatorMarketplaceResource.mockResolvedValue(null);
  mocks.getCommerceConfig.mockResolvedValue({
    operationMode: "paid",
    provider: "toss",
    providerMode: "test",
    checkoutEnabled: true,
    disabledReason: null,
    clientKey: null,
    currency: "KRW",
    paymentMethods: ["card"],
    defaultMarketPriceKrw: 4900,
    policyNotice: "유료 운영 모드 안내",
    termsVersion: "commerce-2026-09-18",
  });
});

afterEach(cleanup);

function buyerSession(id: string) {
  return { ready: true, status: "authenticated", data: { user: { id } } };
}

function buyerOrder(orderId: string, productName: string): CommerceOrderPublicEntry {
  return {
    orderId,
    productType: "market-resource",
    productId: `resource-${orderId}`,
    productName,
    amount: 12000,
    balanceAmount: 12000,
    currency: "KRW",
    provider: "toss",
    providerMode: "test",
    status: "DONE",
    method: "card",
    receiptUrl: `https://receipt.example.com/${orderId}`,
    approvedAt: "2026-10-20T09:00:00.000Z",
    canceledAt: null,
  };
}

function pendingOrders() {
  let resolve!: (value: { items: CommerceOrderPublicEntry[] }) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<{ items: CommerceOrderPublicEntry[] }>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function ordersPage() {
  return <MemoryRouter><MarketOrdersPage /></MemoryRouter>;
}

describe("MarketOrdersPage", () => {
  it("계정 전환 뒤 새 주문 조회가 실패해도 이전 계정 주문과 영수증을 표시하지 않는다", async () => {
    mocks.useSession.mockReturnValue(buyerSession("buyer-a"));
    mocks.listMyCommerceOrders
      .mockResolvedValueOnce({ items: [buyerOrder("order-a", "A 계정 전용 주문")] })
      .mockRejectedValueOnce(new Error("B 계정 주문 조회 실패"));
    const view = render(ordersPage());
    await screen.findByText("A 계정 전용 주문");

    mocks.useSession.mockReturnValue(buyerSession("buyer-b"));
    view.rerender(ordersPage());
    expect(screen.queryByText("A 계정 전용 주문")).toBeNull();
    await screen.findByText("B 계정 주문 조회 실패");
    expect(screen.queryByText("A 계정 전용 주문")).toBeNull();
    expect(screen.queryByRole("link", { name: /영수증/ })).toBeNull();
  });

  it("새 계정 주문이 표시된 뒤 이전 계정의 늦은 성공 응답을 무시한다", async () => {
    const previous = pendingOrders();
    mocks.useSession.mockReturnValue(buyerSession("buyer-a"));
    mocks.listMyCommerceOrders
      .mockReturnValueOnce(previous.promise)
      .mockResolvedValueOnce({ items: [buyerOrder("order-b", "B 계정 전용 주문")] });
    const view = render(ordersPage());
    mocks.useSession.mockReturnValue(buyerSession("buyer-b"));
    view.rerender(ordersPage());
    await screen.findByText("B 계정 전용 주문");

    await act(async () => {
      previous.resolve({ items: [buyerOrder("order-a", "A 계정 전용 주문")] });
      await previous.promise;
    });
    expect(screen.getByText("B 계정 전용 주문")).toBeTruthy();
    expect(screen.queryByText("A 계정 전용 주문")).toBeNull();
    expect(screen.getByRole("link", { name: /영수증/ }).getAttribute("href")).toBe(
      "https://receipt.example.com/order-b",
    );
  });

  it("이전 계정의 늦은 실패가 새 계정 주문 화면에 오류를 덮어쓰지 않는다", async () => {
    const previous = pendingOrders();
    mocks.useSession.mockReturnValue(buyerSession("buyer-a"));
    mocks.listMyCommerceOrders
      .mockReturnValueOnce(previous.promise)
      .mockResolvedValueOnce({ items: [buyerOrder("order-b", "B 계정 전용 주문")] });
    const view = render(ordersPage());
    mocks.useSession.mockReturnValue(buyerSession("buyer-b"));
    view.rerender(ordersPage());
    await screen.findByText("B 계정 전용 주문");

    await act(async () => {
      previous.reject(new Error("A 계정 전용 오류"));
      await Promise.resolve();
    });
    expect(screen.getByText("B 계정 전용 주문")).toBeTruthy();
    expect(screen.queryByText("A 계정 전용 오류")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("로그인 계정의 주문 원장·영수증·상태 필터를 표시한다", async () => {
    mocks.useSession.mockReturnValue({
      ready: true,
      status: "authenticated",
      data: { user: { id: "buyer-1" } },
    });
    mocks.listMyCommerceOrders.mockResolvedValue({
      items: [
        {
          orderId: "ord_1001",
          productType: "market-resource",
          productId: "res-1",
          productName: "로판 성당 3D 배경 세트",
          amount: 12000,
          balanceAmount: 12000,
          currency: "KRW",
          provider: "toss",
          providerMode: "test",
          status: "DONE",
          method: "card",
          receiptUrl: "https://receipt.example.com/ord_1001",
          approvedAt: "2026-10-20T09:00:00.000Z",
          canceledAt: null,
        },
        {
          orderId: "ord_1002",
          productType: "market-resource",
          productId: "res-2",
          productName: "액션 이펙트 브러시 팩",
          amount: 4900,
          balanceAmount: 0,
          currency: "KRW",
          provider: "toss",
          providerMode: "test",
          status: "CANCELED",
          method: "kakao_pay",
          receiptUrl: "",
          approvedAt: null,
          canceledAt: "2026-10-21T10:00:00.000Z",
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={["/market/orders"]}>
        <MarketOrdersPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("로판 성당 3D 배경 세트")).toBeTruthy();
    });
    expect(screen.getByText("액션 이펙트 브러시 팩")).toBeTruthy();
    expect(screen.getAllByText("모의 결제").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /영수증/ }).getAttribute("href")).toBe(
      "https://receipt.example.com/ord_1001",
    );

    fireEvent.click(screen.getByRole("button", { name: /취소·실패/ }));
    expect(screen.queryByText("로판 성당 3D 배경 세트")).toBeNull();
    expect(screen.getByText("액션 이펙트 브러시 팩")).toBeTruthy();
  });

  it("부분 환불 후 결제액을 합산하고 취소·실패 주문과 구별한다", async () => {
    const canceledAt = "2026-10-21T10:00:00.000Z";
    mocks.useSession.mockReturnValue(buyerSession("buyer-refunds"));
    mocks.listMyCommerceOrders.mockResolvedValue({ items: [
      { ...buyerOrder("legacy-paid", "이전 결제 주문"), balanceAmount: undefined },
      { ...buyerOrder("partial", "부분 환불된 브러시"), amount: 1000, balanceAmount: 700, status: "PARTIAL_CANCELED", canceledAt },
      { ...buyerOrder("unknown-partial", "환불 금액 미확인 주문"), amount: 9100, balanceAmount: null, status: "PARTIAL_CANCELED" },
      { ...buyerOrder("full", "전체 취소 주문"), amount: 5000, balanceAmount: 0, status: "CANCELED" },
      { ...buyerOrder("pending", "입금 대기 주문"), amount: 4200, balanceAmount: 4200, status: "WAITING_FOR_DEPOSIT" },
    ] });

    render(ordersPage());
    const partialHeading = await screen.findByRole("heading", { name: "부분 환불된 브러시" });
    const partialCard = partialHeading.closest("li");
    if (!partialCard) throw new Error("부분 환불 주문 카드가 필요합니다.");
    const card = within(partialCard);
    expect(card.getByText("환불 후 결제액")).toBeTruthy();
    expect(card.getByText("₩700")).toBeTruthy();
    expect(card.getByText(/취소 시각/).textContent).toContain(formatMarketDateTime(canceledAt));
    expect(card.getByRole("link", { name: "영수증" }).getAttribute("href")).toBe("https://receipt.example.com/partial");
    expect(card.getByRole("link", { name: "소재 상세" }).getAttribute("href")).toBe("/market/resource/resource-partial");
    expect(screen.getByText("환불 반영 결제액").parentElement?.textContent).toContain("₩12,700");
    expect(screen.getByText("조회된 주문 중 확인된 금액만 포함")).toBeTruthy();
    expect(screen.getByText("금액 확인 필요")).toBeTruthy();
    expect(screen.queryByText("₩9,100")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /부분 환불/ }));
    expect(screen.getByRole("heading", { name: "부분 환불된 브러시" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "환불 금액 미확인 주문" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "전체 취소 주문" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /취소·실패/ }));
    expect(screen.queryByRole("heading", { name: "부분 환불된 브러시" })).toBeNull();
    expect(screen.getByRole("heading", { name: "전체 취소 주문" })).toBeTruthy();
  });

  it("남은 결제액을 모르는 부분 환불 주문만 있으면 합계를 0원으로 표시하지 않는다", async () => {
    mocks.useSession.mockReturnValue(buyerSession("buyer-unconfirmed"));
    mocks.listMyCommerceOrders.mockResolvedValue({ items: [
      { ...buyerOrder("unknown-partial", "환불 금액 미확인 주문"), balanceAmount: null, status: "PARTIAL_CANCELED" },
    ] });

    render(ordersPage());
    await screen.findByRole("heading", { name: "환불 금액 미확인 주문" });
    const summary = screen.getByText("환불 반영 결제액").parentElement;
    expect(summary?.textContent).toContain("금액 확인 필요");
    expect(summary?.textContent).not.toContain("₩0");
  });

  it("비로그인 사용자에게 로그인 CTA(min-h-11)와 마켓 탐색 링크를 보여주고 주문 API를 호출하지 않는다", () => {
    mocks.useSession.mockReturnValue({
      ready: true,
      status: "unauthenticated",
      data: null,
    });

    render(
      <MemoryRouter initialEntries={["/market/orders"]}>
        <MarketOrdersPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("heading", { name: "로그인하면 주문과 영수증이 보여요" }),
    ).toBeTruthy();
    const loginButton = screen.getByRole("button", { name: "로그인하고 주문 내역 보기" });
    expect(loginButton.className).toContain("min-h-11");
    fireEvent.click(loginButton);
    expect(mocks.requestAuthModalOpen).toHaveBeenCalledWith({
      reason: "protected-action",
      source: "market-orders",
      mode: "login",
    });
    const browseLink = screen.getByRole("link", { name: "소재 둘러보기" });
    expect(browseLink.getAttribute("href")).toBe("/market/browse");
    expect(browseLink.className).toContain("min-h-11");
    expect(mocks.listMyCommerceOrders).not.toHaveBeenCalled();
  });

  it("스튜디오 크레딧(method/provider)·모의 결제 라벨, 에러 재시도, 전액 환불 Studio 가드, 크레딧 내역 링크를 검증한다", async () => {
    mocks.useSession.mockReturnValue(buyerSession("buyer-credit-orders"));
    mocks.listMyCommerceOrders
      .mockRejectedValueOnce(new Error("일시적인 서버 오류"))
      .mockResolvedValueOnce({
        items: [
          {
            ...buyerOrder("ord-credit-1", "스튜디오 크레딧 결제 브러시"),
            provider: "studio_credit" as unknown as CommerceOrderPublicEntry["provider"],
            providerMode: "live",
            method: "studio_credit",
          },
          {
            ...buyerOrder("ord-mock-1", "테스트 결제 소재"),
            provider: "mock",
            providerMode: "mock",
            method: "mock",
          },
          {
            ...buyerOrder("ord-full-refund-partial", "전액 환불 처리된 부분취소 주문"),
            status: "PARTIAL_CANCELED",
            amount: 4900,
            balanceAmount: 0,
            resourceId: "123e4567-e89b-42d3-a456-426614174888",
          },
        ],
      });

    render(ordersPage());

    // 오류 상태에서 빈 주문 문구 대신 전용 오류 카드 + 다시 불러오기(min-h-11) 노출
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("일시적인 서버 오류");
    expect(screen.queryByText("아직 결제한 마켓 주문 내역이 없어요")).toBeNull();
    const retryButton = screen.getByRole("button", { name: "다시 불러오기" });
    expect(retryButton.className).toContain("min-h-11");

    fireEvent.click(retryButton);
    const creditCard = within((await screen.findByRole("heading", { name: "스튜디오 크레딧 결제 브러시" })).closest("li")!);
    expect(creditCard.getByText("스튜디오 크레딧")).toBeTruthy();
    expect(creditCard.getByRole("link", { name: "스튜디오에서 적용" })).toBeTruthy();

    const mockCard = within(screen.getByRole("heading", { name: "테스트 결제 소재" }).closest("li")!);
    expect(mockCard.getAllByText("테스트 결제").length).toBeGreaterThanOrEqual(1);

    // balanceAmount === 0 인 PARTIAL_CANCELED 주문은 Studio 적용 버튼을 열지 않는다.
    const refundedCard = within(screen.getByRole("heading", { name: "전액 환불 처리된 부분취소 주문" }).closest("li")!);
    expect(refundedCard.queryByRole("link", { name: "스튜디오에서 적용" })).toBeNull();

    // 크레딧 내역 보기 링크(min-h-11)가 /account/membership로 연결된다.
    const creditHistoryLinks = screen.getAllByRole("link", { name: "크레딧 내역 보기" });
    expect(creditHistoryLinks.length).toBeGreaterThanOrEqual(1);
    expect(creditHistoryLinks[0]?.getAttribute("href")).toBe("/account/membership");
    expect(creditHistoryLinks[0]?.className).toContain("min-h-11");
  });

  it("order.resourceId를 우선 사용해 상세·Studio 적용 링크를 만들고 publisherId/packageId는 상세 라우트로 넘기지 않는다", async () => {
    const resourceUuid = "123e4567-e89b-42d3-a456-426614174999";
    mocks.useSession.mockReturnValue(buyerSession("buyer-resource-id"));
    mocks.listMyCommerceOrders.mockResolvedValue({
      items: [
        {
          ...buyerOrder("with-uuid", "UUID 연결 주문"),
          productId: "pub-1/pkg-1",
          resourceId: resourceUuid,
        },
        {
          ...buyerOrder("missing-uuid", "레거시 패키지 주문"),
          productId: "pub-2/pkg-2",
        },
      ],
    });

    render(ordersPage());
    const withUuidCard = within((await screen.findByRole("heading", { name: "UUID 연결 주문" })).closest("li")!);
    expect(withUuidCard.getByRole("link", { name: "소재 상세" }).getAttribute("href")).toBe(`/market/resource/${resourceUuid}`);
    expect(withUuidCard.getByRole("link", { name: "스튜디오에서 적용" }).getAttribute("href")).toContain(`installMarketResource=${resourceUuid}`);

    const missingUuidCard = within(screen.getByRole("heading", { name: "레거시 패키지 주문" }).closest("li")!);
    expect(missingUuidCard.queryByRole("link", { name: "소재 상세" })).toBeNull();
    expect(missingUuidCard.queryByRole("link", { name: "스튜디오에서 적용" })).toBeNull();
  });

  it("조회된 리소스 종류에 맞는 Studio 적용 CTA·종류 배지와 미리보기 다이얼로그를 제공한다", async () => {
    const brushRecord = CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === "brush")!;
    mocks.useSession.mockReturnValue(buyerSession("buyer-brush-order"));
    mocks.listMyCommerceOrders.mockResolvedValue({
      items: [
        {
          ...buyerOrder("ord-brush-1", brushRecord.name),
          productId: `${brushRecord.publisher.id}/${brushRecord.packageId}`,
          resourceId: brushRecord.id,
        },
      ],
    });
    mocks.getCreatorMarketplaceResource.mockResolvedValue(brushRecord);

    render(ordersPage());
    const card = within((await screen.findByRole("heading", { name: brushRecord.name })).closest("li")!);
    const applyLink = await card.findByRole("link", { name: "스튜디오에 브러시 팩 설치" });
    expect(applyLink.getAttribute("href")).toContain(`installMarketResource=${brushRecord.id}`);
    expect(applyLink.getAttribute("href")).toContain("marketReturn=%2Fmarket%2Forders");
    expect(card.getByText(`브러시 · v${brushRecord.resourceVersion}`)).toBeTruthy();

    fireEvent.click(card.getByRole("button", { name: `미리보기 · ${brushRecord.name}` }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
});
