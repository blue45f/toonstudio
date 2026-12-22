// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketCheckoutPage } from "./MarketCheckoutPage";
import { buildCheckoutQuoteCsv } from "./market-checkout-quote-csv";

const api = vi.hoisted(() => ({
  session: vi.fn(),
  getQuote: vi.fn(),
  createOrder: vi.fn(),
  confirmPayment: vi.fn(),
  acquire: vi.fn(),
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
vi.mock("../hooks/use-market-library", () => ({ useMarketLibrary: () => ({ acquireResource: api.acquire }) }));
vi.mock("../hooks/use-market-resource-detail", () => ({ useMarketResourceDetail: api.detail }));
vi.mock("@/platform/creator-marketplace-client", () => ({
  getCreatorMarketplaceResource: api.getResource,
  resolveCreatorMarketplaceCloudLibraryAcquisitionTarget: api.resolveTarget,
}));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: api.getApiErrorMessage }));
vi.mock("@/platform/toss-payments-sdk", () => ({ loadTossPaymentsSdk: api.loadToss }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn(), useMetaDescription: vi.fn() }));
vi.mock("../components/MarketNavHeader", () => ({ MarketNavHeader: () => <nav aria-label="마켓 내비게이션" /> }));

beforeEach(() => {
  vi.resetAllMocks();
  api.session.mockReturnValue({ data: { user: { id: "user-1" } }, ready: true, status: "authenticated" });
  api.detail.mockReturnValue({
    record: {
      id: "res-777",
      name: "스튜디오 셰이더 팩",
      kind: "brush",
      license: "toonstudio-standard",
      resourceVersion: "1.2.0",
      packageId: "prod-777",
      publisher: { id: "publisher-1", name: "공식 제작팀" },
    },
    loading: false,
    notFound: false,
    error: null,
    reload: api.reloadDetail,
  });
  api.getQuote.mockResolvedValue({
    resourceId: "res-777",
    productId: "publisher-1/prod-777",
    productType: "market-resource",
    productName: "스튜디오 셰이더 팩",
    operationMode: "paid",
    checkoutRequired: true,
    alreadyEntitled: false,
    amount: 12000,
    currency: "KRW",
    provider: "toss",
    providerMode: "test",
    checkoutEnabled: true,
    disabledReason: null,
    paymentMethods: ["card"],
    policyNotice: "정책 안내",
  });
  api.getApiErrorMessage.mockImplementation(async (_c: unknown, fallback: string) => fallback);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MarketCheckoutPage 견적·증빙 CSV 내보내기 및 결제 주소 복사", () => {
  it("buildCheckoutQuoteCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildCheckoutQuoteCsv({
      exportedAt: "2026-12-05T00:00:00.000Z",
      resourceId: "res-777",
      resourceName: "=SUM(10,20)",
      publisherName: "@위험배급자",
      resourceVersion: "1.2.0",
      license: "toonstudio-standard",
      operationMode: "paid",
      amount: 12000,
      currency: "KRW",
      orderId: "+ord-1",
      paymentStatus: "quoted",
      receiptUrl: "/receipts/ord-1",
    });

    expect(csv.startsWith("\uFEFFfield,value\r\n")).toBe(true);
    expect(csv).toContain(`resourceName,"'=SUM(10,20)"`);
    expect(csv).toContain("publisherName,'@위험배급자");
    expect(csv).toContain("orderId,'+ord-1");
  });

  it("민감한 콜백 파라미터 없이 정규 결제 주소를 복사하고 견적 CSV를 내려받는다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:checkout-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/market/checkout/res-777?utm=team"]}>
        <Routes>
          <Route path="/market/checkout/:id" element={<MarketCheckoutPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { level: 1, name: /./ });
    const openMenu = async () => fireEvent.keyDown(await screen.findByRole("button", { name: "더보기" }), { key: "Enter" });
    await openMenu();
    const copyItem = await screen.findByRole("menuitem", { name: "결제 주소 복사" });
    // 메뉴 항목의 높이(44px 이상)는 공용 scene.css가 정한다.
    expect(copyItem.className).toContain("more-menu__item");
    fireEvent.click(copyItem);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toMatch(/\/market\/checkout\/res-777$/);
    expect((await screen.findByText("주소를 복사했어요")).getAttribute("role")).toBe("status");
    await openMenu();
    await screen.findByText("주소 복사됨");

    fireEvent.click(screen.getByRole("menuitem", { name: "견적·증빙 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
