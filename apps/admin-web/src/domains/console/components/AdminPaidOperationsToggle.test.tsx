// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminGateOverrideProvider } from "../../../platform/http/admin-gate-state";

import { AdminMembershipPolicy, AdminPaidOperationsToggle } from "./AdminMembershipPolicy";
import "../admin-i18n-loader";

vi.mock("../../../platform/auth/admin-session", async (original) => ({
  ...(await original<typeof import("../../../platform/auth/admin-session")>()),
  useSession: () => ({ data: null, ready: true, error: null, status: "unauthenticated" }),
}));

function staffView(role: string, membership = false) {
  return <AdminGateOverrideProvider value={{
    uid: "admin",
    gate: { kind: "admin", me: { id: "admin", name: null, email: null, role } },
  }}>{membership ? <AdminMembershipPolicy uid="admin" /> : <AdminPaidOperationsToggle uid="admin" />}</AdminGateOverrideProvider>;
}

const api = vi.hoisted(
  () =>
    vi.fn<
      (path: string, uid: string, options?: RequestInit) => Promise<unknown>
    >(),
);
vi.mock("../../../platform/http/admin-console-client", async (original) => ({
  ...(await original<typeof import("../../../platform/http/admin-console-client")>()),
  adminFetch: api,
}));

beforeEach(() => {
  api.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** 서버 상태를 흉내 내는 adminFetch. 실제 결제·PG 호출은 없다. */
function mockPaidOperationsServer(initialEnabled: boolean) {
  let enabled = initialEnabled;
  const posts: boolean[] = [];
  api.mockImplementation((path, _uid, options) => {
    if (path !== "/membership/paid-operations") {
      return Promise.reject(new Error("unexpected path: " + path));
    }
    if (options?.method === "POST") {
      const body = JSON.parse(String(options.body)) as { enabled: boolean };
      enabled = body.enabled;
      posts.push(body.enabled);
    }
    return Promise.resolve({ paidOperationsEnabled: enabled });
  });
  return { posts, getEnabled: () => enabled };
}

describe("AdminPaidOperationsToggle", () => {
  it("기본값 OFF를 표시하고 스위치는 꺼진 상태다", async () => {
    mockPaidOperationsServer(false);
    render(staffView("admin"));
    expect(await screen.findByText("유료 운영 중단")).toBeTruthy();
    const toggle = screen.getByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(toggle.textContent ?? "").toContain("유료 운영 켜기");
  });

  it("토글 ON→OFF→ON이 즉시 POST되고 표시가 매번 따라간다", async () => {
    const server = mockPaidOperationsServer(false);
    render(staffView("admin"));
    const toggle = await screen.findByRole("switch");

    fireEvent.click(toggle);
    expect(await screen.findByText("유료 운영 중")).toBeTruthy();
    fireEvent.click(await screen.findByRole("switch"));
    expect(await screen.findByText("유료 운영 중단")).toBeTruthy();
    fireEvent.click(await screen.findByRole("switch"));
    expect(await screen.findByText("유료 운영 중")).toBeTruthy();

    expect(server.posts).toEqual([true, false, true]);
    expect(server.getEnabled()).toBe(true);
  });

  it("로드 실패를 숨기지 않고 재시도를 제공한다", async () => {
    api.mockRejectedValueOnce(new Error("network down"));
    api.mockImplementation((path) =>
      path === "/membership/paid-operations"
        ? Promise.resolve({ paidOperationsEnabled: false })
        : Promise.reject(new Error("unexpected path")),
    );
    render(staffView("admin"));
    expect(
      await screen.findByText("유료 운영 상태를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."),
    ).toBeTruthy();
    fireEvent.click(screen.getByText("다시 불러오기"));
    expect(await screen.findByText("유료 운영 중단")).toBeTruthy();
  });

  it("운영자는 유료 운영 상태만 조회하며 클릭도 POST하지 않는다", async () => {
    const server = mockPaidOperationsServer(false);
    const view = render(staffView("admin"));
    expect((await screen.findByRole("switch") as HTMLButtonElement).disabled).toBe(false);
    view.rerender(staffView("operator"));
    const toggle = screen.getByRole("switch") as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    fireEvent.click(toggle);
    expect(server.posts).toEqual([]);
  });

  it("운영자에게 사용자 조회와 정책 근거는 남기고 멤버십 변경 UI를 숨긴다", async () => {
    api.mockImplementation((path, _uid, options) => {
      if (options?.method === "POST") return Promise.reject(new Error("fixture forbids writes"));
      if (path === "/membership/policy") return Promise.resolve({
        economy: { mode: "free", paymentsEnabled: false, studioCreditsEnabled: false, membershipCreditsEnabled: false, creditPurchasesEnabled: false },
        plans: [], activityRewards: [], overrides: [{ key: "fixture-override", value: 1, active: true }],
      });
      if (path === "/membership/paid-operations") return Promise.resolve({ paidOperationsEnabled: false });
      if (path === "/membership/users/fixture-user") return Promise.resolve({
        membership: { planId: "free", grants: [] },
        wallet: { points: { available: 123, lifetimeGranted: 123, lifetimeSpent: 0 }, studioCredits: { available: 0, lifetimeGranted: 0, lifetimeSpent: 0 } },
        levels: { creatorLevel: "new", sellerLevel: "none", trustLevel: "new", trustScore: 0 },
      });
      return Promise.reject(new Error("unexpected fixture path"));
    });
    const view = render(staffView("admin", true));
    expect(await screen.findByText("fixture-override")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("사용자 ID"), { target: { value: "fixture-user" } });
    fireEvent.click(screen.getByRole("button", { name: "조회" }));
    expect(await screen.findByText("123 P")).toBeTruthy();
    const labels = ["반영", "부여", "등급 저장", "정책 저장"];
    for (const name of labels) expect(screen.getByRole("button", { name })).toBeTruthy();
    view.rerender(staffView("operator", true));
    for (const name of labels) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.getByText("123 P")).toBeTruthy();
    expect(screen.getByText("fixture-override")).toBeTruthy();
    expect(screen.getByRole("button", { name: "조회" })).toBeTruthy();
    expect(api.mock.calls.every(([, , options]) => options?.method !== "POST")).toBe(true);
  });
});
