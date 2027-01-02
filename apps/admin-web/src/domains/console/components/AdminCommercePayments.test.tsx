// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@toonstudio/contracts/creator-marketplace-starter-catalog";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminGateOverrideProvider } from "../../../platform/http/admin-gate-state";

import { AdminCommercePayments } from "./AdminCommercePayments";
import "../admin-i18n-loader";

import type { CommerceOrderPublicEntry } from "@toonstudio/contracts/commerce";

const api = vi.hoisted(
  () => vi.fn<(path: string, uid: string, options?: RequestInit) => Promise<unknown>>(),
);
const listMarketplace = vi.hoisted(() => vi.fn());
vi.mock("../../../platform/http/admin-console-client", async (original) => ({
  ...(await original<typeof import("../../../platform/http/admin-console-client")>()),
  adminFetch: api,
}));
vi.mock("../../../platform/http/admin-creator-moderation-api", () => ({
  listCreatorMarketplaceResources: listMarketplace,
}));

vi.mock("../../../platform/auth/admin-session", async (original) => ({
  ...await original<typeof import("../../../platform/auth/admin-session")>(),
  useSession: () => ({ data: null, ready: true, error: null, status: "unauthenticated" }),
}));

function viewFor(role: string, uid = "admin") {
  return <AdminGateOverrideProvider value={{ uid, gate: { kind: "admin", me: { id: uid, role, name: null, email: null } } }}>
    <AdminCommercePayments uid={uid} />
  </AdminGateOverrideProvider>;
}

const commerceSettings = {
  operationMode: "free",
  provider: "mock",
  defaultMarketPriceKrw: 0,
  paymentMethods: [],
  freePolicyNotice: "",
  paidPolicyNotice: "",
  termsVersion: "v1",
  providerMode: null,
  checkoutEnabled: false,
  disabledReason: null,
};

function makeCreditOrder(overrides: Partial<CommerceOrderPublicEntry> = {}): CommerceOrderPublicEntry {
  return {
    orderId: "credit-ord-1",
    productType: "market-resource",
    productId: "seller-1/ink-pack",
    resourceId: "res-1",
    productName: "잉크 펜 팩",
    amount: 1500,
    balanceAmount: 1500,
    currency: "KRW",
    provider: "studio_credit",
    providerMode: "live",
    status: "DONE",
    method: "studio_credit",
    receiptUrl: "",
    approvedAt: "2026-11-10T09:00:00.000Z",
    canceledAt: null,
    creditAmount: 150,
    refundedCredits: 0,
    ...overrides,
  };
}

beforeEach(() => {
  api.mockReset();
  listMarketplace.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AdminCommercePayments 상태 표면 정합", () => {
  it("로드 실패를 빈 결제 내역으로 위장하지 않고 재시도를 제공한다", async () => {
    api.mockRejectedValue(new Error("결제 정보를 불러오지 못했습니다."));
    render(viewFor("admin"));
    expect(await screen.findByText("결제 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")).toBeTruthy();
    expect(screen.queryByText("마켓 결제 내역이 없어요.")).toBeNull();
    expect(screen.queryByRole("status", { name: "불러오는 중" })).toBeNull();
    expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(1);
  });

  it("로드 성공 후 빈 주문일 때만 빈 내역을 표시하고 제목은 h2다", async () => {
    api.mockImplementation((path) =>
      path.endsWith("/orders") ? Promise.resolve({ items: [] }) : Promise.resolve(commerceSettings),
    );
    render(viewFor("admin"));
    expect(await screen.findByText("마켓 결제 내역이 없어요.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "사이트 무료/유료 운영" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("패키지 검색기로 공개 마켓 리소스를 찾아 UUID를 수동 복사 없이 채운다", async () => {
    const sample = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    api.mockImplementation((path) =>
      path.endsWith("/orders") ? Promise.resolve({ items: [] }) : Promise.resolve(commerceSettings),
    );
    listMarketplace.mockResolvedValue({ items: [sample], nextCursor: null, hasMore: false, limit: 8 });

    render(viewFor("admin"));
    await screen.findByText("마켓 결제 내역이 없어요.");
    expect(listMarketplace).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("searchbox", { name: "마켓 패키지 검색" }), { target: { value: sample.name } });
    fireEvent.click(screen.getByRole("button", { name: "패키지 검색" }));

    await waitFor(() => expect(listMarketplace).toHaveBeenCalledWith({ search: sample.name, limit: 8 }));
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(sample.packageId, "u") }));

    expect(screen.getByDisplayValue(sample.id)).toBeTruthy();
    expect(screen.getByText(/선택된 패키지:/u)).toBeTruthy();
  });

  it("스튜디오 크레딧 주문의 원화·크레딧 병기와 전액 환불 확인·새로고침 흐름을 처리한다", async () => {
    let orders: CommerceOrderPublicEntry[] = [
      makeCreditOrder(),
      makeCreditOrder({ orderId: "credit-ord-fallback", productName: "배경 톤 팩", amount: 2400, balanceAmount: 2400, creditAmount: undefined }),
    ];
    api.mockImplementation((path, _uid, init) => {
      if (path === "/commerce/settings") return Promise.resolve(commerceSettings);
      if (path === "/commerce/orders") return Promise.resolve({ items: orders });
      if (path === "/commerce/orders/credit-ord-1/cancel" && init?.method === "POST") {
        orders = orders.map((entry) =>
          entry.orderId === "credit-ord-1"
            ? { ...entry, status: "CANCELED", balanceAmount: 0, refundedCredits: 150, canceledAt: "2026-11-11T00:00:00.000Z" }
            : entry,
        );
        return Promise.resolve({ ok: true });
      }
      return Promise.reject(new Error(`Unexpected path: ${path}`));
    });

    render(viewFor("admin", "admin-1"));
    expect(await screen.findByText("1,500원 (150 C)")).toBeTruthy();
    expect(screen.getByText("2,400원 (240 C)")).toBeTruthy();

    const firstRow = screen.getByText("잉크 펜 팩").closest("tr")!;
    fireEvent.click(within(firstRow).getByRole("button", { name: "전액 환불" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("구매자 크레딧이 복구되고");
    expect(dialog.textContent).toContain("소재 이용 권한이 회수되며");
    expect(dialog.textContent).toContain("판매자 정산 크레딧도 함께 회수돼요");

    fireEvent.click(within(dialog).getByRole("button", { name: "전액 환불" }));

    await waitFor(() => {
      expect(api).toHaveBeenCalledWith(
        "/commerce/orders/credit-ord-1/cancel",
        "admin-1",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ reason: "관리자 요청 전액 환불" }),
        }),
      );
    });
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(await screen.findByText("환불됨 150 C")).toBeTruthy();
  });
});

it("settings outage leaves successful order data and retries only settings, no operator mutations", async () => {
  let unavailable = true;
  api.mockImplementation((path) => path.endsWith("/settings")
    ? unavailable ? Promise.reject(new Error("settings fixture 503")) : Promise.resolve(commerceSettings)
    : Promise.resolve({ items: [makeCreditOrder()] }));
  render(viewFor("operator"));
  expect(await screen.findByText("settings fixture 503")).toBeTruthy();
  expect(await screen.findByText("잉크 펜 팩")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "전액 환불" })).toBeNull();
  unavailable = false;
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  const fieldset = (await screen.findByRole("button", { name: "운영 설정 저장" })).closest("fieldset")!;
  expect(fieldset.disabled).toBe(true);
  expect(api.mock.calls.map(([path]) => path)).toEqual(["/commerce/settings", "/commerce/orders", "/commerce/settings"]);
});

it("orders outage retains settings and fails closed without pretending an empty ledger", async () => {
  let unavailable = true;
  api.mockImplementation((path) => path.endsWith("/orders")
    ? unavailable ? Promise.reject(new Error("orders fixture 503")) : Promise.resolve({ items: [makeCreditOrder()] })
    : Promise.resolve(commerceSettings));
  render(viewFor("operator"));
  expect(await screen.findByText("결제 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")).toBeTruthy();
  expect(screen.getByDisplayValue("v1")).toBeTruthy();
  expect(screen.queryByText("마켓 결제 내역이 없어요.")).toBeNull();
  unavailable = false;
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByText("잉크 펜 팩")).toBeTruthy();
  expect(api.mock.calls.map(([path]) => path)).toEqual(["/commerce/settings", "/commerce/orders", "/commerce/orders"]);
});

it("role loss dismisses refund and rejects late settings response, preserving confirmed policy", async () => {
  const saved = Promise.withResolvers<unknown>();
  const dispatch = vi.spyOn(window, "dispatchEvent");
  api.mockImplementation((path, _uid, options) => options?.method === "POST" ? saved.promise
    : path.endsWith("/settings") ? Promise.resolve(commerceSettings) : Promise.resolve({ items: [makeCreditOrder()] }));
  const view = render(viewFor("admin"));
  await screen.findByText("잉크 펜 팩");
  fireEvent.click(screen.getByRole("button", { name: "전액 환불" }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  view.rerender(viewFor("operator"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(api.mock.calls.filter(([, , options]) => options?.method === "POST")).toHaveLength(0);
  view.rerender(viewFor("admin"));
  fireEvent.click(screen.getByRole("button", { name: "유료 운영" }));
  fireEvent.click(screen.getByRole("button", { name: "운영 설정 저장" }));
  await waitFor(() => expect(api.mock.calls.filter(([, , options]) => options?.method === "POST")).toHaveLength(1));
  view.rerender(viewFor("operator"));
  await act(async () => saved.resolve({ ...commerceSettings, operationMode: "paid" }));
  expect(screen.getByText("FREE", { exact: true })).toBeTruthy();
  expect(dispatch.mock.calls.filter(([event]) => event.type === "toonspectrum:commerce-config-changed")).toHaveLength(0);
});

it("late reads from a previous UID cannot replace the new actor's snapshots", async () => {
  const settings = Promise.withResolvers<unknown>();
  const orders = Promise.withResolvers<unknown>();
  api.mockImplementation((path, uid) => uid === "old" ? (path.endsWith("/settings") ? settings.promise : orders.promise)
    : path.endsWith("/settings") ? Promise.resolve({ ...commerceSettings, termsVersion: "new-v1" }) : Promise.resolve({ items: [makeCreditOrder({ productName: "new-order" })] }));
  const view = render(viewFor("operator", "old"));
  view.rerender(viewFor("operator", "new"));
  expect(await screen.findByText("new-order")).toBeTruthy();
  expect(screen.getByDisplayValue("new-v1")).toBeTruthy();
  await act(async () => {
    settings.resolve({ ...commerceSettings, termsVersion: "old-v1" });
    orders.resolve({ items: [makeCreditOrder({ productName: "old-order" })] });
  });
  expect(screen.queryByText("old-order")).toBeNull();
  expect(screen.queryByDisplayValue("old-v1")).toBeNull();
  expect(screen.getByText("new-order")).toBeTruthy();
});
