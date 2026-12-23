// @vitest-environment jsdom

import type { CommerceOrderPublicEntry } from "@toonstudio/contracts/commerce";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { buildMarketOrdersCsv } from "../models/market-orders-csv";
import { MarketOrdersPage } from "./MarketOrdersPage";

const mocks = vi.hoisted(() => ({
  orders: [] as CommerceOrderPublicEntry[],
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    ready: true,
    status: "authenticated",
    data: { user: { id: "buyer-deeplink" } },
  }),
}));

vi.mock("../commerce-api", () => ({
  listMyCommerceOrders: vi.fn(async () => ({ items: mocks.orders })),
  getCommerceConfig: vi.fn(async () => null),
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

function LocationOut() {
  return <output data-testid="orders-url">{useLocation().search}</output>;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  mocks.orders = [
    {
      orderId: "ord-low",
      productType: "market-resource",
      productId: "res-brush",
      productName: "펜선 브러시 세트",
      amount: 3900,
      balanceAmount: 3900,
      currency: "KRW",
      provider: "toss",
      providerMode: "test",
      status: "DONE",
      method: "card",
      receiptUrl: "/receipts/ord-low",
      approvedAt: "2026-11-01T00:00:00.000Z",
      canceledAt: null,
    },
    {
      orderId: "ord-high",
      productType: "market-resource",
      productId: "res-castle",
      productName: "대성당 3D 배경 팩",
      amount: 29000,
      balanceAmount: 29000,
      currency: "KRW",
      provider: "toss",
      providerMode: "test",
      status: "DONE",
      method: "kakao_pay",
      receiptUrl: "/receipts/ord-high",
      approvedAt: "2026-10-15T00:00:00.000Z",
      canceledAt: null,
    },
  ];
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

function setClipboard(clipboard: Pick<Clipboard, "writeText"> | undefined) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
}

afterEach(() => {
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
});

describe("MarketOrdersPage URL deep-linking, amount sort, order ID copy & CSV export", () => {
  it("syncs sort/query params, copies order ID, and builds UTF-8 BOM order CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });

    render(
      <MemoryRouter initialEntries={["/market/orders"]}>
        <MarketOrdersPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(await screen.findByText("펜선 브러시 세트")).toBeTruthy();
    expect(screen.getByText("대성당 3D 배경 팩")).toBeTruthy();

    fireEvent.change(screen.getByTestId("market-orders-sort"), {
      target: { value: "amount-desc" },
    });
    expect(screen.getByTestId("orders-url").textContent).toContain("sort=amount-desc");
    const headings = screen.getAllByRole("heading", { level: 2 })
      .filter((el) => el.closest("[data-page-extras-panel]") === null)
      .map((el) => el.textContent);
    expect(headings[0]).toBe("대성당 3D 배경 팩");

    fireEvent.click(screen.getByTestId("market-order-copy-ord-high"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("ord-high"));

    const csv = buildMarketOrdersCsv(mocks.orders, true);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("ord-high,res-castle,대성당 3D 배경 팩,DONE,kakao_pay,29000,29000");
  });

  it.each(["missing", "rejected"])("offers manual copy when clipboard is %s", async (mode) => {
    setClipboard(mode === "missing" ? undefined : { writeText: vi.fn().mockRejectedValue(new Error("Denied")) });
    render(<MemoryRouter initialEntries={["/market/orders"]}><MarketOrdersPage /></MemoryRouter>);
    const button = await screen.findByTestId("market-order-copy-ord-high");
    fireEvent.click(button);
    expect(await screen.findByText("복사하지 못했어요. 위 주문번호를 직접 선택해 주세요.")).toBeTruthy();
    expect(button.textContent).not.toContain("복사됨");
  });

});
