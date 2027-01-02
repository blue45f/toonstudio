// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminGateOverrideProvider } from "../../../platform/http/admin-gate-state";

import { AdminMarketplaceSettlements } from "./AdminMarketplaceSettlements";
import "../admin-i18n-loader";

import type {
  AdminMarketplaceSettlement,
  AdminMarketplaceSettlementDetail,
} from "../../../platform/http/admin-marketplace-settlement-api";

const adminFetchMock = vi.hoisted(
  () => vi.fn<(path: string, uid: string, options?: RequestInit) => Promise<unknown>>(),
);

vi.mock("../../../platform/http/admin-console-client", async (original) => ({
  ...(await original<typeof import("../../../platform/http/admin-console-client")>()),
  adminFetch: adminFetchMock,
}));

vi.mock("../../../platform/auth/admin-session", async (original) => ({
  ...await original<typeof import("../../../platform/auth/admin-session")>(),
  useSession: () => ({ data: null, ready: true, error: null, status: "unauthenticated" }),
}));

function viewFor(role: string) {
  return <AdminGateOverrideProvider value={{ uid: "admin-1", gate: { kind: "admin", me: { id: "admin-1", role, name: null, email: null } } }}>
    <AdminMarketplaceSettlements uid="admin-1" />
  </AdminGateOverrideProvider>;
}

function makeSettlement(overrides: Partial<AdminMarketplaceSettlement> = {}): AdminMarketplaceSettlement {
  return {
    id: "stl-1",
    sellerId: "seller-alpha",
    period: "2026-10",
    status: "requested",
    statusLabel: "정산 요청됨",
    inProgress: true,
    orderCount: 3,
    grossAmountKrw: 10_000,
    platformFeeKrw: 2_000,
    netAmountKrw: 8_000,
    feeRateNumerator: 30,
    feeRateDenominator: 100,
    currency: "KRW",
    requestedAt: "2026-11-01T00:00:00.000Z",
    approvedAt: null,
    paidAt: null,
    heldAt: null,
    holdReason: "",
    payoutReference: "",
    adminNote: "",
    reviewedBy: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeDetail(settlement: AdminMarketplaceSettlement, refundDetected: boolean): AdminMarketplaceSettlementDetail {
  return {
    settlement,
    refundDetected,
    items: [
      {
        id: "line-1",
        orderId: "ord-internal-1",
        orderPublicId: "ord-public-1",
        productId: `${settlement.sellerId}/ink-pack`,
        productName: "잉크 펜 팩",
        resourceId: "res-1",
        buyerId: "buyer-1",
        grossAmountKrw: 10_000,
        platformFeeKrw: 2_000,
        netAmountKrw: 8_000,
        approvedAt: "2026-10-15T00:00:00.000Z",
        refundDetected,
        currentBalanceAmountKrw: refundDetected ? 0 : 10_000,
      },
    ],
  };
}

beforeEach(() => {
  adminFetchMock.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AdminMarketplaceSettlements", () => {
  it("월 정산 생성, 상세 환불 감지 배지, 승인·지급·보류·반려·보류 해제 흐름을 검증한다", async () => {
    let rows: AdminMarketplaceSettlement[] = [
      makeSettlement({ id: "stl-req", status: "requested" }),
      makeSettlement({ id: "stl-app", sellerId: "seller-beta", status: "approved", approvedAt: "2026-11-02T00:00:00.000Z" }),
      makeSettlement({ id: "stl-hold", sellerId: "seller-gamma", status: "on_hold", holdReason: "환불 확인 중" }),
      makeSettlement({ id: "stl-ret", sellerId: "seller-delta", status: "pending", reviewedBy: "admin-1", adminNote: "계좌 재확인 요청" }),
    ];

    adminFetchMock.mockImplementation((path, _uid, init) => {
      if (path.startsWith("/marketplace/settlements") && (!init?.method || init.method === "GET")) {
        if (path === "/marketplace/settlements/stl-req") {
          return Promise.resolve(makeDetail(rows.find((r) => r.id === "stl-req")!, true));
        }
        const query = new URLSearchParams(path.includes("?") ? path.split("?")[1] : "");
        const status = query.get("status");
        const filtered = status ? rows.filter((r) => r.status === status) : rows;
        return Promise.resolve({ items: filtered });
      }
      if (path === "/marketplace/settlements/generate" && init?.method === "POST") {
        const created = makeSettlement({ id: "stl-new", sellerId: "seller-new", period: "2026-09", status: "pending" });
        rows = [created, ...rows];
        return Promise.resolve({ period: "2026-09", created: [created], skipped: [], generatedAt: "2026-11-05T00:00:00.000Z" });
      }
      if (path === "/marketplace/settlements/stl-req/approve" && init?.method === "POST") {
        rows = rows.map((r) => (r.id === "stl-req" ? { ...r, status: "approved" } : r));
        return Promise.resolve({ settlement: rows.find((r) => r.id === "stl-req")! });
      }
      if (path === "/marketplace/settlements/stl-app/pay" && init?.method === "POST") {
        rows = rows.map((r) => (r.id === "stl-app" ? { ...r, status: "paid", payoutReference: "BANK-2026-10" } : r));
        return Promise.resolve({
          settlement: rows.find((r) => r.id === "stl-app")!,
          paymentNote: "실결제가 아니라 장부 지급 기록입니다. 실제 송금은 별도 절차로 진행해 주세요.",
        });
      }
      if (path === "/marketplace/settlements/stl-req/hold" && init?.method === "POST") {
        rows = rows.map((r) => (r.id === "stl-req" ? { ...r, status: "on_hold", holdReason: "환불 분쟁 검토" } : r));
        return Promise.resolve({ settlement: rows.find((r) => r.id === "stl-req")! });
      }
      if (path === "/marketplace/settlements/stl-hold/release" && init?.method === "POST") {
        rows = rows.map((r) => (r.id === "stl-hold" ? { ...r, status: "requested", holdReason: "" } : r));
        return Promise.resolve({ settlement: rows.find((r) => r.id === "stl-hold")! });
      }
      return Promise.reject(new Error(`Unexpected call: ${path}`));
    });

    render(viewFor("admin"));
    expect(await screen.findByText("seller-alpha")).toBeTruthy();

    // 1. 월 정산 생성
    fireEvent.change(screen.getByLabelText("정산 기간 (YYYY-MM)"), { target: { value: "2026-09" } });
    fireEvent.click(screen.getByRole("button", { name: /월 정산 생성/ }));
    expect(await screen.findByText(/2026-09 월 정산 생성 완료: 신규 1건/)).toBeTruthy();
    expect(adminFetchMock).toHaveBeenCalledWith(
      "/marketplace/settlements/generate",
      "admin-1",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ period: "2026-09" }) }),
    );

    // 2. 상세 보기에서 환불 감지 경고 및 행 배지 전파 확인
    const reqRow = screen.getByText("seller-alpha").closest("tr")!;
    fireEvent.click(within(reqRow).getByRole("button", { name: /상세 보기/ }));
    const detailDialog = await screen.findByRole("dialog");
    expect(within(detailDialog).getByText("정산 생성 이후 환불 변동이 감지됐어요.")).toBeTruthy();
    expect(within(detailDialog).getByText("환불 감지")).toBeTruthy();
    expect(within(detailDialog).queryByRole("button", { name: /상세 보기/ })).toBeNull();
    fireEvent.click(within(detailDialog).getByRole("button", { name: "닫기" }));
    expect(within(screen.getByText("seller-alpha").closest("tr")!).getByText("환불 변동 감지")).toBeTruthy();

    // 2-b. 승인 액션 확인
    fireEvent.click(within(screen.getByText("seller-alpha").closest("tr")!).getByRole("button", { name: "승인" }));
    const approveDialog = await screen.findByRole("dialog");
    fireEvent.click(within(approveDialog).getByRole("button", { name: "승인 확정" }));
    await waitFor(() => {
      expect(adminFetchMock).toHaveBeenCalledWith(
        "/marketplace/settlements/stl-req/approve",
        "admin-1",
        expect.objectContaining({ method: "POST", body: JSON.stringify({ note: "" }) }),
      );
    });

    // 3. 보류: 빈 사유 차단 후 reason 키로 POST 전송 검증
    fireEvent.click(within(screen.getByText("seller-alpha").closest("tr")!).getByRole("button", { name: "보류" }));
    const holdDialog = await screen.findByRole("dialog");
    fireEvent.click(within(holdDialog).getByRole("button", { name: "보류 확정" }));
    expect(within(holdDialog).getByRole("alert").textContent).toContain("보류 사유를 입력해 주세요.");
    fireEvent.change(within(holdDialog).getByLabelText("보류 사유 (필수)"), { target: { value: "환불 분쟁 검토" } });
    fireEvent.click(within(holdDialog).getByRole("button", { name: "보류 확정" }));
    await waitFor(() => {
      expect(adminFetchMock).toHaveBeenCalledWith(
        "/marketplace/settlements/stl-req/hold",
        "admin-1",
        expect.objectContaining({ method: "POST", body: JSON.stringify({ reason: "환불 분쟁 검토" }) }),
      );
    });

    // 4. 지급 완료: payoutReference 포함 POST 및 paymentNote 상태 배너 확인
    const appRow = screen.getByText("seller-beta").closest("tr")!;
    fireEvent.click(within(appRow).getByRole("button", { name: "지급 완료" }));
    const payDialog = await screen.findByRole("dialog");
    fireEvent.change(within(payDialog).getByLabelText("지급 참조번호 (선택)"), { target: { value: "BANK-2026-10" } });
    fireEvent.click(within(payDialog).getByRole("button", { name: "지급 완료 기록" }));
    expect(await screen.findByText(/장부 지급 기록입니다/)).toBeTruthy();
    expect(adminFetchMock).toHaveBeenCalledWith(
      "/marketplace/settlements/stl-app/pay",
      "admin-1",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ payoutReference: "BANK-2026-10", note: "" }),
      }),
    );

    // 5. 보류 해제 확인
    const holdRow = screen.getByText("seller-gamma").closest("tr")!;
    fireEvent.click(within(holdRow).getByRole("button", { name: "보류 해제" }));
    const releaseDialog = await screen.findByRole("dialog");
    fireEvent.click(within(releaseDialog).getByRole("button", { name: "보류 해제" }));
    await waitFor(() => {
      expect(adminFetchMock).toHaveBeenCalledWith(
        "/marketplace/settlements/stl-hold/release",
        "admin-1",
        expect.objectContaining({ method: "POST" }),
      );
    });

    // 6. 반려됨 필터가 reviewedBy/adminNote 있는 대기 정산만 표시
    fireEvent.click(screen.getByRole("button", { name: "반려됨" }));
    expect(await screen.findByText("seller-delta")).toBeTruthy();
    expect(screen.queryByText("seller-new")).toBeNull();
  });

  it("반려 액션은 사유 없이 제출할 수 없고 사유 입력 시 note 본문으로 호출한다", async () => {
    const requested = makeSettlement({ id: "stl-return-test", status: "requested" });
    adminFetchMock.mockImplementation((path, _uid, init) => {
      if (!init?.method || init.method === "GET") return Promise.resolve({ items: [requested] });
      if (path === "/marketplace/settlements/stl-return-test/return") {
        return Promise.resolve({ settlement: { ...requested, status: "pending", adminNote: "서류 보완" } });
      }
      return Promise.reject(new Error(`Unexpected: ${path}`));
    });

    render(viewFor("admin"));
    const row = (await screen.findByText("seller-alpha")).closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: "반려" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
    expect(within(dialog).getByRole("alert").textContent).toContain("반려 사유를 입력해 주세요.");

    fireEvent.change(within(dialog).getByLabelText("반려 사유 (필수)"), { target: { value: "서류 보완" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "반려 확정" }));
    await waitFor(() => {
      expect(adminFetchMock).toHaveBeenCalledWith(
        "/marketplace/settlements/stl-return-test/return",
        "admin-1",
        expect.objectContaining({ method: "POST", body: JSON.stringify({ note: "서류 보완" }) }),
      );
    });
  });
});

it("operator retains row details, but pending admin action closes and late generation does not reload or notify", async () => {
  const row = makeSettlement();
  const pending = Promise.withResolvers<unknown>();
  adminFetchMock.mockImplementation((path, _uid, options) => {
    if (options?.method === "POST") return pending.promise;
    if (path.endsWith("/stl-1")) return Promise.resolve(makeDetail(row, false));
    return Promise.resolve({ items: [row] });
  });
  const view = render(viewFor("admin"));
  await screen.findByText("seller-alpha");
  fireEvent.click(screen.getByRole("button", { name: "승인" }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  view.rerender(viewFor("operator"));
  expect(screen.queryByRole("dialog")).toBeNull();
  const tableRow = screen.getByText("seller-alpha").closest("tr")!;
  for (const name of ["승인", "반려", "보류"]) expect(within(tableRow).queryByRole("button", { name })).toBeNull();
  expect(screen.queryByRole("button", { name: "월 정산 생성" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "상세 보기" }));
  expect(await screen.findByText("잉크 펜 팩")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  view.rerender(viewFor("admin"));
  fireEvent.click(screen.getByRole("button", { name: "월 정산 생성" }));
  await waitFor(() => expect(adminFetchMock.mock.calls.filter(([, , options]) => options?.method === "POST")).toHaveLength(1));
  const callCount = adminFetchMock.mock.calls.length;
  view.rerender(viewFor("operator"));
  await act(async () => pending.resolve({ period: "2026-10", created: [row], skipped: [] }));
  expect(adminFetchMock.mock.calls).toHaveLength(callCount);
  expect(screen.queryByText(/월 정산 생성 완료/)).toBeNull();
});
