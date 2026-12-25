// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link as RouterLink, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketCheckoutPage } from "./MarketCheckoutPage";

import { computeBalance, ownedResourceIds, useAssetPointsStore } from "@/domains/account/public/asset-points";
import { useApp } from "@/shared/lib/store";

const api = vi.hoisted(() => ({
  session: vi.fn(),
  getQuote: vi.fn(),
  createOrder: vi.fn(),
  confirmPayment: vi.fn(),
  acquire: vi.fn(),
  acquireOutcome: vi.fn(),
  verifyAcquisition: vi.fn(),
  getMembershipOverview: vi.fn(),
  getMembershipBillingMode: vi.fn(),
  payWithCredits: vi.fn(),
  detail: vi.fn(),
  reloadDetail: vi.fn(),
  resolveTarget: vi.fn(),
  getResource: vi.fn(),
  getApiErrorMessage: vi.fn(),
  loadToss: vi.fn(),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: api.session,
  getAuthUserId: () => api.session().status === "authenticated" ? api.session().data.user.id ?? null : null,
}));
vi.mock("../commerce-api", () => ({
  getMarketplaceCommerceQuote: api.getQuote,
  createMarketplaceCommerceOrder: api.createOrder,
  confirmMarketplaceCommercePayment: api.confirmPayment,
}));
vi.mock("@/platform/membership-wallet-client", () => ({
  getMembershipOverview: api.getMembershipOverview,
  getMembershipBillingMode: api.getMembershipBillingMode,
  payMarketplaceWithCredits: api.payWithCredits,
}));
vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: () => ({
    acquireResource: api.acquire,
    acquireResourceWithOutcome: api.acquireOutcome,
    verifyResourceAcquisition: api.verifyAcquisition,
  }),
}));
vi.mock("../hooks/use-market-resource-detail", () => ({
  useMarketResourceDetail: api.detail,
}));
vi.mock("@/platform/creator-marketplace-client", () => ({
  getCreatorMarketplaceResource: api.getResource,
  resolveCreatorMarketplaceCloudLibraryAcquisitionTarget: api.resolveTarget,
}));
vi.mock("@/platform/api", () => ({
  getApiErrorMessage: api.getApiErrorMessage,
  httpStatus: (error: { status?: number }) => error.status ?? null,
}));
vi.mock("@/platform/toss-payments-sdk", () => ({
  loadTossPaymentsSdk: api.loadToss,
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));
vi.mock("../components/MarketNavHeader", () => ({
  MarketNavHeader: () => <nav aria-label="마켓 내비게이션" />,
}));

const RESOURCE_ID = "resource-123";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function switchAccount() {
  api.session.mockReturnValue({ data: { user: { id: "user-2" } }, ready: true, status: "authenticated" });
}

function record() {
  return {
    id: RESOURCE_ID,
    name: "테스트 브러시",
    kind: "brush",
    license: "toonstudio-standard",
    resourceVersion: "1.0.0",
    publisher: { id: "publisher-1", name: "테스트 작가" },
    packageId: "product-1",
  };
}

function quote(amount = 4900, overrides: Record<string, unknown> = {}) {
  return {
    resourceId: RESOURCE_ID,
    productId: "publisher-1/product-1",
    productType: "market-resource",
    productName: "테스트 브러시",
    operationMode: "paid",
    checkoutRequired: true,
    alreadyEntitled: false,
    amount,
    currency: "KRW",
    provider: "toss",
    providerMode: "test",
    checkoutEnabled: true,
    disabledReason: null,
    paymentMethods: ["card"],
    policyNotice: "정책 안내",
    ...overrides,
  };
}

function order(amount = 4900, provider: "toss" | "mock" = "toss") {
  return {
    orderId: "order-1",
    productType: "market-resource",
    productId: "publisher-1/product-1",
    productName: "테스트 브러시",
    amount,
    balanceAmount: amount,
    currency: "KRW",
    provider,
    providerMode: "test",
    status: "READY",
    method: "card",
    receiptUrl: "",
    approvedAt: null,
    canceledAt: null,
    clientKey: provider === "toss" ? "test_ck_123" : null,
    mockPaymentKey: provider === "mock" ? "mock-key-1" : null,
    paymentMethods: ["card"],
    policyNotice: "정책 안내",
  };
}

function tossFactory() {
  const widgets = {
    setAmount: vi.fn().mockResolvedValue(undefined),
    renderPaymentMethods: vi.fn().mockResolvedValue(undefined),
    renderAgreement: vi.fn().mockResolvedValue(undefined),
    requestPayment: vi.fn().mockResolvedValue(undefined),
  };
  const widgetsFactory = vi.fn().mockReturnValue(widgets);
  const factory = Object.assign(
    vi.fn().mockReturnValue({ widgets: widgetsFactory }),
    { ANONYMOUS: "anonymous-customer" },
  );
  return { factory, widgets, widgetsFactory };
}

function view(search = "") {
  return (
    <MemoryRouter initialEntries={[`/market/checkout/${RESOURCE_ID}${search}`]}>
      <Routes>
        <Route path="/market/checkout/:id" element={<MarketCheckoutPage />} />
      </Routes>
    </MemoryRouter>
  );
}

async function acceptTermsAndPrepare() {
  const checkbox = await screen.findByRole("checkbox");
  fireEvent.click(checkbox);
  const prepareButton = await screen.findByRole("button", { name: /결제 준비/ });
  fireEvent.click(prepareButton);
}

beforeEach(() => {
  vi.resetAllMocks();
  useAssetPointsStore.getState().resetForTests();
  useApp.setState({ userId: null });
  api.session.mockReturnValue({
    data: { user: { id: "user-1" } },
    ready: true,
    status: "authenticated",
  });
  api.detail.mockReturnValue({ record: record(), loading: false, notFound: false, error: null, reload: api.reloadDetail });
  api.getQuote.mockResolvedValue(quote());
  api.getApiErrorMessage.mockImplementation(
    async (caught: unknown, fallback: string) =>
      caught instanceof Error ? caught.message : fallback,
  );
  api.resolveTarget.mockResolvedValue({
    state: "available",
    currentHead: { id: RESOURCE_ID },
    logicalPackId: "community:abc",
  });
  api.acquire.mockResolvedValue(true);
  api.acquireOutcome.mockImplementation(async (rec: unknown, packId?: string) =>
    (await api.acquire(rec, packId))
      ? { state: "confirmed", current: true }
      : { state: "rejected" },
  );
  api.verifyAcquisition.mockResolvedValue({ state: "confirmed", current: true });
  api.getMembershipOverview.mockResolvedValue({
    wallet: {
      points: { available: 0, reserved: 0, lifetimeGranted: 0, lifetimeSpent: 0, bySource: {} },
      studioCredits: { available: 600, reserved: 0, lifetimeGranted: 600, lifetimeSpent: 0, bySource: {} },
    },
    creditCycle: {
      monthlyIncluded: 1000,
      dailyLimit: 1000,
      spentToday: 0,
      remainingToday: 1000,
      monthlyResetsAt: "2026-12-01T00:00:00.000Z",
      dailyResetsAt: "2026-11-02T00:00:00.000Z",
    },
  });
  api.getMembershipBillingMode.mockResolvedValue({
    paidOperationsEnabled: true,
    mode: "paid-credit-active",
    subscriptionsEnabled: true,
    creditPurchasesEnabled: true,
    krwPerCredit: 10,
  });
  api.payWithCredits.mockResolvedValue({
    buyerPaymentId: "pay-checkout-1",
    buyerId: "user-1",
    sellerId: "publisher-1",
    releaseId: RESOURCE_ID,
    priceCredits: 50,
    sellerCredits: 40,
    platformFeeCredits: 10,
    entitled: true,
    productId: "publisher-1/product-1",
    krwAmount: 500,
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
});

/** 더보기를 열어 견적 CSV 항목이 있는지 보고 다시 닫는다. */
function quoteCsvItem(): HTMLElement | null {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  const item = screen.queryByRole("menuitem", { name: "견적·증빙 CSV" });
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  return item;
}

describe("MarketCheckoutPage 조회 실패 복구", () => {
  it("통신 실패와 상품 삭제를 구분하고 받은 견적을 유지한 채 같은 상품을 다시 조회한다", async () => {
    api.detail.mockReturnValue({ record: null, loading: false, notFound: false, error: "HTTP 503", reload: api.reloadDetail });
    const { rerender } = render(view());

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("지금은 리소스 정보를 불러올 수 없어요");
    expect(alert.textContent).not.toContain("링크가 만료");
    expect(screen.getByRole("link", { name: "리소스 상세로 돌아가기" }).getAttribute("href"))
      .toBe(`/market/resource/${RESOURCE_ID}`);
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(api.reloadDetail).toHaveBeenCalledTimes(1);
    expect(api.getQuote).toHaveBeenCalledTimes(1);

    api.detail.mockReturnValue({ record: record(), loading: false, notFound: false, error: null, reload: api.reloadDetail });
    rerender(view());
    expect(await screen.findByRole("checkbox")).toBeTruthy();
    expect(screen.getByText("테스트 브러시")).toBeTruthy();
    expect(api.createOrder).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
    expect(api.acquire).not.toHaveBeenCalled();
    expect(api.loadToss).not.toHaveBeenCalled();
  });

  it("상품과 견적이 모두 실패했으면 두 조회를 재시도하되 결제는 시작하지 않는다", async () => {
    api.detail.mockReturnValue({ record: null, loading: false, notFound: false, error: "오프라인", reload: api.reloadDetail });
    api.getQuote.mockRejectedValueOnce(new Error("오프라인")).mockResolvedValue(quote());
    render(view());
    await screen.findByRole("alert");

    api.detail.mockReturnValue({ record: record(), loading: false, notFound: false, error: null, reload: api.reloadDetail });
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));

    expect(await screen.findByRole("checkbox")).toBeTruthy();
    expect(api.reloadDetail).toHaveBeenCalledTimes(1);
    expect(api.getQuote).toHaveBeenCalledTimes(2);
    expect(api.createOrder).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
    expect(api.acquire).not.toHaveBeenCalled();
  });

  it("실제 404는 상품 없음과 탐색·위시리스트 복귀로 안내한다", async () => {
    api.detail.mockReturnValue({ record: null, loading: false, notFound: true, error: null, reload: api.reloadDetail });
    render(view());

    expect(await screen.findByText("결제할 리소스 정보를 찾을 수 없어요.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "리소스 다시 찾기" }).getAttribute("href")).toBe("/market/browse");
    expect(screen.getByRole("link", { name: "위시리스트에서 확인" }).getAttribute("href")).toBe("/market/wishlist");
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(api.createOrder).not.toHaveBeenCalled();
  });

  it("견적만 실패하면 상품 조회를 반복하지 않고 견적만 다시 불러온다", async () => {
    api.getQuote.mockRejectedValueOnce(new Error("견적 조회 실패")).mockResolvedValue(quote());
    render(view());
    expect((await screen.findByRole("alert")).textContent).toContain("견적 조회 실패");
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));

    expect(await screen.findByRole("checkbox")).toBeTruthy();
    expect(api.getQuote).toHaveBeenCalledTimes(2);
    expect(api.reloadDetail).not.toHaveBeenCalled();
    expect(api.createOrder).not.toHaveBeenCalled();
  });

  it.each([
    { reason: "다른 릴리스", patch: { resourceId: "other-release" } },
    { reason: "다른 배급자", patch: { productId: "publisher-2/product-1" } },
    { reason: "다른 패키지", patch: { productId: "publisher-1/product-2" } },
    { reason: "다른 상품 유형", patch: { productType: "subscription" } },
    { reason: "다른 통화", patch: { currency: "USD" } },
    { reason: "음수 금액", patch: { amount: -1, checkoutRequired: false } },
    { reason: "소수 금액", patch: { amount: 4900.5 } },
    { reason: "유료 상품의 결제 생략", patch: { checkoutRequired: false } },
    { reason: "유료 금액을 포함한 무료 정책", patch: { operationMode: "free", checkoutRequired: false } },
    { reason: "잘못된 이용 권한", patch: { alreadyEntitled: "false", checkoutRequired: false } },
    { reason: "잘못된 결제 가능 여부", patch: { checkoutEnabled: "false" } },
    { reason: "배열이 아닌 결제 수단", patch: { paymentMethods: "card" } },
    { reason: "지원하지 않는 결제 수단을 섞은", patch: { paymentMethods: ["card", "unknown"] } },
    { reason: "객체의 상속 속성을 결제 수단으로 보낸", patch: { paymentMethods: ["toString"] } },
    { reason: "결제 수단을 중복으로 보낸", patch: { paymentMethods: ["card", "card"] } },
    { reason: "객체로 전달된 정책 안내", patch: { policyNotice: { text: "정책 안내" } } },
  ])("$reason 견적은 결제·획득·CSV를 차단하고 다시 조회한 금액에 새 동의를 요구한다", async ({ patch }) => {
    api.getQuote.mockResolvedValueOnce(quote(4900, patch)).mockResolvedValue(quote(7900));
    render(view());

    await screen.findByRole("alert");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /결제 준비|내 소재에 추가/ })).toBeNull();
    expect(quoteCsvItem()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));

    expect(await screen.findByText("₩7,900")).toBeTruthy();
    expect(screen.getByRole("checkbox")).toHaveProperty("checked", false);
    expect(screen.getByRole("button", { name: /결제 준비/ })).toHaveProperty("disabled", true);
    expect(quoteCsvItem()).toBeTruthy();
    expect(api.getQuote).toHaveBeenCalledTimes(2);
    expect(api.reloadDetail).not.toHaveBeenCalled();
    expect(api.createOrder).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
    expect(api.loadToss).not.toHaveBeenCalled();
    expect(api.acquire).not.toHaveBeenCalled();
  });

  it("서버 연결이 끊겨 저장된 상세가 반환되면 재조회 전까지 견적과 거래를 숨긴다", async () => {
    api.detail.mockReturnValue({
      record: record(), loading: false, notFound: false, error: null,
      staleSavedAt: "2026-12-10T01:00:00Z", reload: api.reloadDetail,
    });
    api.getQuote.mockResolvedValue(quote());
    const { rerender } = render(view());
    const retry = await screen.findByRole("button", { name: "다시 시도" });
    expect(quoteCsvItem()).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(retry);
    expect(api.reloadDetail).toHaveBeenCalledOnce();
    api.detail.mockReturnValue({ record: record(), loading: false, notFound: false, error: null, reload: api.reloadDetail });
    rerender(view());
    expect(await screen.findByRole("checkbox")).toHaveProperty("checked", false);
    expect(api.createOrder).not.toHaveBeenCalled();
  });

  it("상품보다 먼저 받은 견적도 나중에 도착한 상품의 배급자와 대조한다", async () => {
    api.detail.mockReturnValue({ record: null, loading: true, notFound: false, error: null, reload: api.reloadDetail });
    const pending = deferred<ReturnType<typeof quote>>();
    api.getQuote.mockReturnValueOnce(pending.promise);
    const { rerender } = render(view());
    await act(async () => { pending.resolve(quote(4900, { productId: "publisher-2/product-1" })); });
    expect(quoteCsvItem()).toBeNull();

    api.detail.mockReturnValue({ record: record(), loading: false, notFound: false, error: null, reload: api.reloadDetail });
    rerender(view());
    await screen.findByRole("alert");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(quoteCsvItem()).toBeNull();
    expect(api.getQuote).toHaveBeenCalledTimes(1);
  });

  it("취소된 이전 견적 응답이 현재 견적을 덮어쓰지 않는다", async () => {
    let resolvePreviousQuote: ((value: ReturnType<typeof quote>) => void) | undefined;
    const previousQuote = new Promise<ReturnType<typeof quote>>((resolve) => { resolvePreviousQuote = resolve; });
    api.getQuote.mockReturnValueOnce(previousQuote).mockResolvedValue(quote(9900));
    const { rerender } = render(view());
    api.session.mockReturnValue({ data: { user: {} }, ready: true, status: "unauthenticated" });
    rerender(view());
    expect(await screen.findByText("₩9,900")).toBeTruthy();

    await act(async () => { resolvePreviousQuote?.(quote(4900)); });

    expect(screen.getByText("₩9,900")).toBeTruthy();
    expect(screen.queryByText("₩4,900")).toBeNull();
    expect(api.createOrder).not.toHaveBeenCalled();
  });

  it("같은 상품의 로그인 계정이 바뀌면 이전 가격과 동의를 즉시 지우고 새 견적을 기다린다", async () => {
    let resolveNextQuote: ((value: ReturnType<typeof quote>) => void) | undefined;
    const nextQuote = new Promise<ReturnType<typeof quote>>((resolve) => { resolveNextQuote = resolve; });
    api.getQuote.mockResolvedValueOnce(quote(4900)).mockReturnValueOnce(nextQuote);
    const { rerender } = render(view());
    const previousConsent = await screen.findByRole("checkbox");
    fireEvent.click(previousConsent);
    expect(previousConsent).toHaveProperty("checked", true);
    expect(screen.getByText("₩4,900")).toBeTruthy();

    api.session.mockReturnValue({ data: { user: { id: "user-2" } }, ready: true, status: "authenticated" });
    rerender(view());

    expect(screen.queryByText("₩4,900")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /결제 준비/ })).toBeNull();
    expect(screen.getByText("결제 정보를 확인하는 중…")).toBeTruthy();
    expect(api.getQuote.mock.calls.map(([id]) => id)).toEqual([RESOURCE_ID, RESOURCE_ID]);

    await act(async () => {
      if (!resolveNextQuote) throw new Error("다음 계정의 견적이 준비되지 않았습니다.");
      resolveNextQuote(quote(9900));
    });

    expect(await screen.findByText("₩9,900")).toBeTruthy();
    expect(screen.getByRole("checkbox")).toHaveProperty("checked", false);
    expect(screen.getByRole("button", { name: /결제 준비/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByText("₩4,900")).toBeNull();
    expect(api.createOrder).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
    expect(api.acquire).not.toHaveBeenCalled();
    expect(api.loadToss).not.toHaveBeenCalled();
  });

  it("같은 상품에서 이전 로그인 계정의 늦은 견적이 새 계정의 가격을 덮어쓰지 않는다", async () => {
    let resolvePreviousQuote: ((value: ReturnType<typeof quote>) => void) | undefined;
    const previousQuote = new Promise<ReturnType<typeof quote>>((resolve) => { resolvePreviousQuote = resolve; });
    const previousSignals: AbortSignal[] = [];
    api.getQuote.mockImplementationOnce((_id: string, signal: AbortSignal) => {
      previousSignals.push(signal);
      return previousQuote;
    }).mockResolvedValue(quote(9900));
    const { rerender } = render(view());
    expect(previousSignals).toHaveLength(1);

    api.session.mockReturnValue({ data: { user: { id: "user-2" } }, ready: true, status: "authenticated" });
    rerender(view());

    expect(previousSignals[0]?.aborted).toBe(true);
    expect(await screen.findByText("₩9,900")).toBeTruthy();
    await act(async () => {
      if (!resolvePreviousQuote) throw new Error("이전 계정의 견적이 준비되지 않았습니다.");
      resolvePreviousQuote(quote(4900));
    });

    expect(screen.getByText("₩9,900")).toBeTruthy();
    expect(screen.queryByText("₩4,900")).toBeNull();
    expect(screen.getByRole("checkbox")).toHaveProperty("checked", false);
    expect(api.getQuote.mock.calls.map(([id]) => id)).toEqual([RESOURCE_ID, RESOURCE_ID]);
    expect(api.createOrder).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
    expect(api.acquire).not.toHaveBeenCalled();
    expect(api.loadToss).not.toHaveBeenCalled();
  });

  it("기존 결제 승인 확인 중에는 상품 조회 재시도가 추가 요청을 시작하지 않는다", async () => {
    api.detail.mockReturnValue({ record: null, loading: false, notFound: false, error: "HTTP 503", reload: api.reloadDetail });
    api.confirmPayment.mockReturnValue(new Promise(() => undefined));
    render(view("?payment=success&paymentKey=payment-1&orderId=order-1&amount=4900"));
    const retry = await screen.findByRole("button", { name: "다시 시도" });
    expect(retry.hasAttribute("disabled")).toBe(true);
    fireEvent.click(retry);

    expect(api.confirmPayment).toHaveBeenCalledTimes(1);
    expect(api.reloadDetail).not.toHaveBeenCalled();
    expect(api.getQuote).toHaveBeenCalledTimes(1);
    expect(api.createOrder).not.toHaveBeenCalled();
  });

  it("상품을 바꾼 뒤 조회에 실패해도 이전 견적·동의·준비 주문을 재사용하지 않는다", async () => {
    const nextId = "resource-456";
    let nextResourceAvailable = false;
    api.detail.mockImplementation((id: string) => ({
      record: id === RESOURCE_ID ? record() : nextResourceAvailable ? { ...record(), id: nextId, name: "다음 브러시" } : null,
      loading: false, notFound: false,
      error: id === nextId && !nextResourceAvailable ? "HTTP 503" : null,
      reload: api.reloadDetail,
    }));
    api.getQuote.mockResolvedValueOnce(quote())
      .mockRejectedValueOnce(new Error("다음 상품 견적 조회 실패"))
      .mockResolvedValueOnce(quote(9900, { resourceId: nextId, productName: "다음 브러시" }));
    api.createOrder.mockResolvedValue(order(4900, "mock"));
    render(
      <MemoryRouter initialEntries={[`/market/checkout/${RESOURCE_ID}`]}>
        <RouterLink to={`/market/checkout/${nextId}`}>다음 상품</RouterLink>
        <Routes><Route path="/market/checkout/:id" element={<MarketCheckoutPage />} /></Routes>
      </MemoryRouter>,
    );
    await acceptTermsAndPrepare();
    expect(await screen.findByRole("button", { name: "개발용 모의 결제 승인" })).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "다음 상품" }));
    expect((await screen.findByRole("alert")).textContent).toContain("지금은 리소스 정보를 불러올 수 없어요");
    nextResourceAvailable = true;
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));

    const checkbox = await screen.findByRole("checkbox");
    expect(checkbox).toHaveProperty("checked", false);
    expect(screen.getByText("다음 브러시")).toBeTruthy();
    expect(screen.getByText("₩9,900")).toBeTruthy();
    expect(screen.queryByText("₩4,900")).toBeNull();
    expect(screen.getByRole("button", { name: /결제 준비/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "개발용 모의 결제 승인" })).toBeNull();
    expect(api.getQuote.mock.calls.map(([id]) => id)).toEqual([RESOURCE_ID, nextId, nextId]);
    expect(api.reloadDetail).toHaveBeenCalledTimes(1);
    expect(api.createOrder).toHaveBeenCalledTimes(1);
    expect(api.confirmPayment).not.toHaveBeenCalled();
    expect(api.acquire).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  cleanup();
  useAssetPointsStore.getState().resetForTests();
  useApp.setState({ userId: null });
  vi.unstubAllGlobals();
});

describe("MarketCheckoutPage 계정 소유권 경계", () => {
  it("인증된 계정끼리 전환해도 견적·동의·준비 주문을 새로 시작한다", async () => {
    api.createOrder.mockResolvedValue(order(4900, "mock"));
    api.getQuote.mockResolvedValueOnce(quote()).mockResolvedValue(quote(9900));
    const page = render(view());
    await acceptTermsAndPrepare();
    await screen.findByRole("button", { name: "개발용 모의 결제 승인" });
    switchAccount();
    page.rerender(view());
    expect(await screen.findByRole("checkbox")).toHaveProperty("checked", false);
    expect(screen.getByText("₩9,900")).toBeTruthy();
    expect(screen.queryByText("₩4,900")).toBeNull();
    expect(screen.queryByRole("button", { name: "개발용 모의 결제 승인" })).toBeNull();
    expect(api.getQuote).toHaveBeenCalledTimes(2);
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it.each(["resolve", "reject"] as const)("이전 계정 주문의 늦은 %s가 새 계정의 준비 상태를 변경하지 않는다", async (outcome) => {
    const previous = deferred<ReturnType<typeof order>>();
    const current = deferred<ReturnType<typeof order>>();
    api.createOrder.mockReturnValueOnce(previous.promise).mockReturnValueOnce(current.promise);
    api.getQuote.mockResolvedValueOnce(quote()).mockResolvedValue(quote(9900));
    const page = render(view());
    await acceptTermsAndPrepare();
    switchAccount();
    page.rerender(view());
    await acceptTermsAndPrepare();
    await act(async () => {
      if (outcome === "resolve") previous.resolve(order());
      else previous.reject(new Error("이전 계정 주문 오류"));
    });
    expect(screen.getByRole("button", { name: "결제 준비 중…" })).toHaveProperty("disabled", true);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.loadToss).not.toHaveBeenCalled();
    expect(api.getApiErrorMessage).not.toHaveBeenCalled();
    await act(async () => current.resolve(order(9900, "mock")));
    expect(await screen.findByRole("button", { name: "개발용 모의 결제 승인" })).toHaveProperty("disabled", false);
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it("계정 변경 직후 React 렌더 전에도 이전 결제창을 열지 않는다", async () => {
    const { factory, widgets } = tossFactory();
    api.loadToss.mockResolvedValue(factory);
    api.createOrder.mockResolvedValue(order());
    render(view());
    await acceptTermsAndPrepare();
    const pay = await screen.findByRole("button", { name: /결제하기/ });
    await waitFor(() => expect(pay).toHaveProperty("disabled", false));
    switchAccount();
    fireEvent.click(pay);
    expect(widgets.requestPayment).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it.each(["target", "record"] as const)("무료 획득의 %s 조회 중 계정이 바뀌면 다음 획득 요청을 중지한다", async (phase) => {
    const pending = deferred<unknown>();
    api.getQuote.mockResolvedValue(quote(0, { checkoutRequired: false, operationMode: "free" }));
    if (phase === "target") api.resolveTarget.mockReturnValueOnce(pending.promise);
    else {
      api.resolveTarget.mockResolvedValue({ state: "available", currentHead: { id: "next-release" }, logicalPackId: "community:abc" });
      api.getResource.mockReturnValueOnce(pending.promise);
    }
    const page = render(view());
    fireEvent.click(await screen.findByRole("button", { name: "무료로 내 소재에 추가" }));
    if (phase === "record") await waitFor(() => expect(api.getResource).toHaveBeenCalledTimes(1));
    switchAccount();
    page.rerender(view());
    await screen.findByRole("button", { name: "무료로 내 소재에 추가" });
    await act(async () => pending.resolve(phase === "target"
      ? { state: "available", currentHead: { id: RESOURCE_ID }, logicalPackId: "community:abc" }
      : { ...record(), id: "next-release" }));
    expect(api.acquire).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "구매 및 내 소재 추가가 완료됐어요" })).toBeNull();
    expect(screen.getByRole("button", { name: "무료로 내 소재에 추가" })).toHaveProperty("disabled", false);
  });

  it("이전 계정의 결제 승인 응답으로 현재 계정의 내 소재에 추가하지 않는다", async () => {
    const pending = deferred<{ receiptUrl: string }>();
    api.createOrder.mockResolvedValue(order(4900, "mock"));
    api.confirmPayment.mockReturnValueOnce(pending.promise);
    const page = render(view());
    await acceptTermsAndPrepare();
    fireEvent.click(await screen.findByRole("button", { name: "개발용 모의 결제 승인" }));
    switchAccount();
    page.rerender(view());
    await screen.findByRole("checkbox");
    await act(async () => pending.resolve({ receiptUrl: "/synthetic-receipt" }));
    expect(api.resolveTarget).not.toHaveBeenCalled();
    expect(api.acquire).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "구매 및 내 소재 추가가 완료됐어요" })).toBeNull();
    expect(screen.queryByRole("link", { name: "영수증 보기" })).toBeNull();
  });

  it("오류 문구 조회 중 계정이 바뀌면 새 결제 화면에 이전 오류를 표시하지 않는다", async () => {
    const pending = deferred<string>();
    api.createOrder.mockRejectedValueOnce(new Error("주문 오류"));
    api.getApiErrorMessage.mockReturnValueOnce(pending.promise);
    const page = render(view());
    await acceptTermsAndPrepare();
    await waitFor(() => expect(api.getApiErrorMessage).toHaveBeenCalledTimes(1));
    switchAccount();
    page.rerender(view());
    await screen.findByRole("checkbox");
    await act(async () => pending.resolve("이전 계정 오류"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("checkbox")).toHaveProperty("checked", false);
  });

  it("계정마다 별도 SDK 렌더 대상을 사용해 이전 위젯이 새 계정의 DOM을 찾지 못한다", async () => {
    const first = tossFactory();
    const second = tossFactory();
    api.loadToss.mockResolvedValueOnce(first.factory).mockResolvedValueOnce(second.factory);
    api.createOrder.mockResolvedValue(order());
    const page = render(view());
    await acceptTermsAndPrepare();
    await waitFor(() => expect(first.widgets.renderAgreement).toHaveBeenCalledTimes(1));
    const oldSelector = first.widgets.renderPaymentMethods.mock.calls[0]?.[0]?.selector;
    switchAccount();
    page.rerender(view());
    await acceptTermsAndPrepare();
    await waitFor(() => expect(second.widgets.renderAgreement).toHaveBeenCalledTimes(1));
    const nextSelector = second.widgets.renderPaymentMethods.mock.calls[0]?.[0]?.selector;
    expect(nextSelector).not.toBe(oldSelector);
    expect(document.querySelector(oldSelector)).toBeNull();
    expect(document.querySelector(nextSelector)).not.toBeNull();
  });
});

describe("MarketCheckoutPage payment guards", () => {
  it("blocks payment when the server order amount differs from the quoted amount", async () => {
    api.getQuote.mockResolvedValue(quote(4900));
    api.createOrder.mockResolvedValue(order(9900, "toss"));

    render(view());
    await acceptTermsAndPrepare();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("달라요");
    expect(alert.textContent).toContain("9,900");
    expect(alert.textContent).toContain("4,900");
    // The mismatched order is discarded: no Toss SDK load, no payment window.
    expect(api.loadToss).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /결제하기/ })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /결제 준비/ })).toBeNull();
    expect(quoteCsvItem()).toBeNull();
    api.getQuote.mockResolvedValue(quote(9900));
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("button", { name: /9,900 결제 준비/ })).toHaveProperty("disabled", true);
    expect(screen.getByRole("checkbox")).toHaveProperty("checked", false);
    expect(api.createOrder).toHaveBeenCalledOnce();
  });

  it.each([{ productId: "another/package" }, { productType: "other" }, { currency: "USD" }])(
    "금액이 같아도 주문의 상품이나 통화가 견적과 다르면 결제창을 열지 않는다 %o", async (patch) => {
      api.getQuote.mockResolvedValue(quote());
      api.createOrder.mockResolvedValue({ ...order(), ...patch });
      render(view());
      await acceptTermsAndPrepare();
      expect((await screen.findByRole("alert")).textContent).toContain("주문 정보가 견적과 달라요");
      expect(screen.queryByRole("checkbox")).toBeNull();
      expect(api.loadToss).not.toHaveBeenCalled();
      expect(api.confirmPayment).not.toHaveBeenCalled();
    },
  );

  it.each(["toss", "mock"] as const)("준비 뒤 동의를 철회하면 %s 결제를 시작하지 않는다", async (provider) => {
    const { factory, widgets } = tossFactory();
    api.getQuote.mockResolvedValue(quote());
    api.createOrder.mockResolvedValue(order(4900, provider));
    api.loadToss.mockResolvedValue(factory);
    render(view());
    await acceptTermsAndPrepare();
    const pay = await screen.findByRole("button", { name: /결제하기|모의 결제 승인/ });
    await waitFor(() => expect(pay).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("checkbox"));
    expect(pay).toHaveProperty("disabled", true);
    fireEvent.click(pay);
    expect(widgets.requestPayment).not.toHaveBeenCalled();
    expect(api.confirmPayment).not.toHaveBeenCalled();
  });

  it("주문 준비 중 HTTP 409가 오면 동의를 지우고 무료 전환을 새로 확인한다", async () => {
    api.getQuote.mockResolvedValueOnce(quote()).mockResolvedValue(quote(0, { operationMode: "free", checkoutRequired: false }));
    api.createOrder.mockRejectedValue({ status: 409 });
    render(view());
    await acceptTermsAndPrepare();
    const retry = await screen.findByRole("button", { name: "다시 시도" });
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(quoteCsvItem()).toBeNull();
    fireEvent.click(retry);
    expect(await screen.findByRole("button", { name: "무료로 내 소재에 추가" })).toBeTruthy();
    expect(api.createOrder).toHaveBeenCalledOnce();
    expect(api.loadToss).not.toHaveBeenCalled();
    expect(api.acquire).not.toHaveBeenCalled();
  });

  it("prepares Toss widgets with the server-confirmed order amount", async () => {
    api.getQuote.mockResolvedValue(quote(4900));
    api.createOrder.mockResolvedValue(order(4900, "toss"));
    const { factory, widgets, widgetsFactory } = tossFactory();
    api.loadToss.mockResolvedValue(factory);

    render(view());
    await acceptTermsAndPrepare();

    const payButton = await screen.findByRole("button", { name: /결제하기/ });
    expect(payButton.textContent).toContain("4,900");
    expect(api.loadToss).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith("test_ck_123");
    expect(widgetsFactory).toHaveBeenCalledWith({
      customerKey: "anonymous-customer",
    });
    expect(widgets.setAmount).toHaveBeenCalledWith({
      currency: "KRW",
      value: 4900,
    });
    expect(widgets.renderPaymentMethods).toHaveBeenCalled();
    expect(widgets.renderAgreement).toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not start Toss when the order has no client key", async () => {
    api.getQuote.mockResolvedValue(quote(4900));
    api.createOrder.mockResolvedValue({ ...order(4900, "toss"), clientKey: null });

    render(view());
    await acceptTermsAndPrepare();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("클라이언트 키");
    expect(api.loadToss).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /결제하기/ })).toBeNull();
  });

  it("approves a mock payment with the server order amount", async () => {
    api.getQuote.mockResolvedValue(quote(4900));
    api.createOrder.mockResolvedValue(order(4900, "mock"));
    api.confirmPayment.mockResolvedValue({ receiptUrl: "https://receipt.example/r/1" });

    render(view());
    await acceptTermsAndPrepare();

    const approveButton = await screen.findByRole("button", {
      name: "개발용 모의 결제 승인",
    });
    fireEvent.click(approveButton);

    await waitFor(() =>
      expect(api.confirmPayment).toHaveBeenCalledWith({
        paymentKey: "mock-key-1",
        orderId: "order-1",
        amount: 4900,
      }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "구매 및 내 소재 추가가 완료됐어요",
      }),
    ).toBeTruthy();
    expect(api.acquire).toHaveBeenCalledTimes(1);
  });

  it("adds a free resource to the library without any payment step", async () => {
    api.getQuote.mockResolvedValue(
      quote(0, { checkoutRequired: false, operationMode: "free" }),
    );

    render(view());
    const freeButton = await screen.findByRole("button", {
      name: "무료로 내 소재에 추가",
    });
    fireEvent.click(freeButton);

    expect(
      await screen.findByRole("heading", {
        name: "구매 및 내 소재 추가가 완료됐어요",
      }),
    ).toBeTruthy();
    expect(api.acquire).toHaveBeenCalledTimes(1);
    expect(api.createOrder).not.toHaveBeenCalled();
    expect(api.loadToss).not.toHaveBeenCalled();
  });
});

describe("MarketCheckoutPage 스튜디오 크레딧 구매", () => {
  it("유료 체크아웃에서 서버 스튜디오 크레딧(10원=1C)으로 구매하면 로컬 포인트 이중 차감 없이 완료 화면으로 전환한다", async () => {
    useApp.setState({ userId: "user-1" });
    expect(useAssetPointsStore.getState().earn("auth.login.daily", "login:checkout-1").granted).toBe(true);
    api.getQuote.mockResolvedValue(quote(500));

    render(view());
    const creditButton = await screen.findByRole("button", { name: /스튜디오 크레딧 50 C로 구매/ });
    expect(creditButton).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("checkbox"));
    expect(creditButton).toHaveProperty("disabled", false);
    fireEvent.click(creditButton);

    expect(
      await screen.findByRole("heading", { name: "구매 및 내 소재 추가가 완료됐어요" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Studio에서 바로 쓰기" })).toBeTruthy();
    expect(api.payWithCredits).toHaveBeenCalledExactlyOnceWith(RESOURCE_ID, expect.any(String));
    expect(api.acquire).toHaveBeenCalledTimes(1);
    expect(api.createOrder).not.toHaveBeenCalled();
    // 로컬 활동 포인트 지갑(10P)은 절대 이중 차감되지 않는다.
    const { events } = useAssetPointsStore.getState();
    expect(computeBalance(events, new Date())).toBe(10);
    expect(ownedResourceIds(events).has(RESOURCE_ID)).toBe(false);
  });

  it("서버가 대문자 PAID_OPERATIONS_DISABLED(403)를 반환하면 유료 크레딧 비활성화 문구를 표시한다", async () => {
    useApp.setState({ userId: "user-1" });
    api.getQuote.mockResolvedValue(quote(500));
    api.payWithCredits.mockRejectedValueOnce(
      Object.assign(new Error("Forbidden"), { status: 403, code: "PAID_OPERATIONS_DISABLED" }),
    );

    render(view());
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(await screen.findByRole("button", { name: /스튜디오 크레딧 50 C로 구매/ }));

    expect((await screen.findByRole("alert")).textContent).toContain("현재 유료 크레딧 결제가 비활성화되어 있어요.");
    expect(api.acquire).not.toHaveBeenCalled();
  });

  it("서버 크레딧 잔액 부족 시 결제를 중단하고 로컬 포인트를 유지한다", async () => {
    useApp.setState({ userId: "user-1" });
    expect(useAssetPointsStore.getState().earn("auth.login.daily", "login:checkout-insuff").granted).toBe(true);
    api.getQuote.mockResolvedValue(quote(500));
    api.payWithCredits.mockRejectedValueOnce(
      Object.assign(new Error("insufficient"), { status: 409, code: "wallet_balance_insufficient" }),
    );

    render(view());
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(await screen.findByRole("button", { name: /스튜디오 크레딧 50 C로 구매/ }));

    expect((await screen.findByRole("alert")).textContent).toContain("서버 크레딧 잔액이 부족해요");
    expect(api.acquire).not.toHaveBeenCalled();
    expect(computeBalance(useAssetPointsStore.getState().events, new Date())).toBe(10);
  });

  it("새 유료 구매 중단 사유를 결제 화면에서 명시한다", async () => {
    useApp.setState({ userId: "user-1" });
    api.getQuote.mockResolvedValue(quote(500, { checkoutEnabled: false, disabledReason: "commerce_native_purchase_unavailable" }));
    render(view());
    expect(await screen.findByText(/안전한 결제 정산 전환/)).toBeTruthy();
    expect(api.createOrder).not.toHaveBeenCalled();
  });

  it("카드 결제 공급자가 비활성 상태여도 동의 후 스튜디오 크레딧으로 구매할 수 있다", async () => {
    useApp.setState({ userId: "user-1" });
    api.getQuote.mockResolvedValue(quote(500, { checkoutEnabled: false, disabledReason: "provider-not-configured" }));

    render(view());
    expect(await screen.findByText(/결제 서비스 준비 중이에요/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(await screen.findByRole("button", { name: /스튜디오 크레딧 50 C로 구매/ }));

    expect(
      await screen.findByRole("heading", { name: "구매 및 내 소재 추가가 완료됐어요" }),
    ).toBeTruthy();
  });

  it("서버 크레딧 결제 후 보관 요청이 거절되면 거짓 환불 대신 보관 확인 안내를 표시한다", async () => {
    useApp.setState({ userId: "user-1" });
    expect(useAssetPointsStore.getState().earn("auth.login.daily", "login:checkout-3").granted).toBe(true);
    api.getQuote.mockResolvedValue(quote(500));
    api.acquireOutcome.mockResolvedValueOnce({ state: "rejected" });

    render(view());
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(await screen.findByRole("button", { name: /스튜디오 크레딧 50 C로 구매/ }));

    const alertText = (await screen.findByRole("alert")).textContent ?? "";
    expect(alertText).toContain("크레딧 결제는 완료됐지만");
    expect(alertText).not.toContain("차감한 포인트를 되돌렸어요");
    expect(screen.queryByRole("heading", { name: "구매 및 내 소재 추가가 완료됐어요" })).toBeNull();
    expect(screen.getByRole("button", { name: /내 소재 보관 확인/ })).toBeTruthy();
    expect(computeBalance(useAssetPointsStore.getState().events, new Date())).toBe(10);
  });

  it("크레딧 구매 보관 결과가 미확정이면 재결제 없이 내 소재 보관 확인으로 완료한다", async () => {
    useApp.setState({ userId: "user-1" });
    api.getQuote.mockResolvedValue(quote(500));
    api.acquireOutcome.mockResolvedValueOnce({ state: "unknown" });
    api.verifyAcquisition.mockResolvedValueOnce({ state: "confirmed", current: true });

    render(view());
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(await screen.findByRole("button", { name: /스튜디오 크레딧 50 C로 구매/ }));

    expect((await screen.findByRole("alert")).textContent).toContain("내 소재 보관 확인");

    fireEvent.click(screen.getByRole("button", { name: "내 소재 보관 확인" }));
    expect(
      await screen.findByRole("heading", { name: "구매 및 내 소재 추가가 완료됐어요" }),
    ).toBeTruthy();
    expect(api.payWithCredits).toHaveBeenCalledTimes(1);
    expect(api.verifyAcquisition).toHaveBeenCalledTimes(1);
    expect(api.acquireOutcome).toHaveBeenCalledTimes(1);
  });
});
