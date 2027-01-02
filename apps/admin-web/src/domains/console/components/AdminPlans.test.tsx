// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminGateOverrideProvider } from "../../../platform/http/admin-gate-state";

import { AdminPlans } from "./AdminPlans";

vi.mock("../../../platform/auth/admin-session", async (original) => ({
  ...(await original<typeof import("../../../platform/auth/admin-session")>()),
  useSession: () => ({ data: null, ready: true, error: null, status: "unauthenticated" }),
}));

function plansView(role: string, verifiedId = "admin", uid = "admin") {
  return <AdminGateOverrideProvider value={{
    uid,
    gate: { kind: "admin", me: { id: verifiedId, name: null, email: null, role } },
  }}><AdminPlans uid={uid} /></AdminGateOverrideProvider>;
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
vi.mock("./AdminMembershipPolicy", () => ({
  AdminMembershipPolicy: () => <div data-testid="membership-policy" />,
  AdminMembershipOperations: () => <div data-testid="membership-operations" />,
  AdminPaidOperationsToggle: () => <div data-testid="paid-operations-toggle" />,
}));
vi.mock("../../../shared/lib/i18n", () => ({
  useT: () => (key: string) => key,
}));

const plan = {
  id: "plan-1",
  code: "PLUS",
  name: "Plus",
  description: "",
  intervalDays: 30,
  currency: "KRW",
  priceCents: 9900,
  perks: [],
  isActive: true,
};

beforeEach(() => {
  api.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AdminPlans 상태 표면 정합", () => {
  it("플랜 로드 실패가 정책·운영 섹션까지 차단하지 않는다", async () => {
    api.mockRejectedValue(new Error("플랜을 불러오지 못했습니다."));
    render(plansView("admin"));
    expect(await screen.findByText("admin.plans.loadError")).toBeTruthy();
    expect(screen.getByTestId("membership-policy")).toBeTruthy();
    expect(screen.getByTestId("membership-operations")).toBeTruthy();
  });

  it("폼 검증 오류가 role=alert로 공지된다", async () => {
    api.mockResolvedValue({ items: [plan] });
    render(plansView("admin"));
    const [toolbarNew] = await screen.findAllByRole("button", {
      name: "admin.plans.new",
    });
    fireEvent.click(toolbarNew);
    fireEvent.click(screen.getByRole("button", { name: "admin.plans.save" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Code & name are required.");
  });

  it("운영자는 플랜을 읽지만 편집을 시작하지 못한다", async () => {
    api.mockResolvedValue({ items: [plan] });
    render(plansView("operator"));
    expect(await screen.findByText("Plus")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "admin.plans.new" })).toBeNull();
    expect(screen.queryByRole("button", { name: "admin.plans.tableHeaderAction" })).toBeNull();
    expect(api.mock.calls.every(([, , options]) => options?.method !== "POST")).toBe(true);
  });

  it("검증된 ID가 다르면 admin 역할이어도 변경 UI를 열지 않는다", async () => {
    api.mockResolvedValue({ items: [plan] });
    render(plansView("admin", "another-admin"));
    expect(await screen.findByText("Plus")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "admin.plans.new" })).toBeNull();
  });

  it("편집 중 권한이 회수되면 저장 UI와 초안을 닫고 재인가 후 다시 열어야 한다", async () => {
    api.mockResolvedValue({ items: [plan] });
    const view = render(plansView("admin"));
    fireEvent.click(await screen.findByRole("button", { name: "admin.plans.tableHeaderAction" }));
    expect(screen.getByRole("button", { name: "admin.plans.save" })).toBeTruthy();
    view.rerender(plansView("operator"));
    expect(screen.queryByRole("button", { name: "admin.plans.save" })).toBeNull();
    view.rerender(plansView("admin"));
    expect(screen.queryByRole("button", { name: "admin.plans.save" })).toBeNull();
    expect(screen.getByRole("button", { name: "admin.plans.new" })).toBeTruthy();
    expect(api.mock.calls.every(([, , options]) => options?.method !== "POST")).toBe(true);
  });

  it.each(["operator", "new-admin", "regained-admin"])("비동기 검증 중 권한 교체(%s)는 대기 중인 저장을 시작하지 않는다", async (next) => {
    api.mockResolvedValue({ items: [plan] });
    const view = render(plansView("admin"));
    fireEvent.click(await screen.findByRole("button", { name: "admin.plans.tableHeaderAction" }));
    fireEvent.click(screen.getByRole("button", { name: "admin.plans.save" }));
    if (next === "new-admin") view.rerender(plansView("admin", "new-admin", "new-admin"));
    else {
      view.rerender(plansView("operator"));
      if (next === "regained-admin") view.rerender(plansView("admin"));
    }
    await act(async () => {});
    expect(api.mock.calls.every(([, , options]) => options?.method !== "POST")).toBe(true);
  });

  it("같은 관리자 재렌더에서 초안을 보존하고 승인된 저장은 단 한 번 요청한다", async () => {
    api.mockResolvedValue({ items: [plan] });
    const view = render(plansView("admin"));
    fireEvent.click(await screen.findByRole("button", { name: "admin.plans.tableHeaderAction" }));
    const name = screen.getByLabelText("admin.plans.name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Updated plan" } });
    view.rerender(plansView("admin"));
    expect((screen.getByLabelText("admin.plans.name") as HTMLInputElement).value).toBe("Updated plan");
    fireEvent.click(screen.getByRole("button", { name: "admin.plans.save" }));
    await waitFor(() => expect(api.mock.calls.filter(([, , options]) => options?.method === "POST")).toHaveLength(1));
    const write = api.mock.calls.find(([, , options]) => options?.method === "POST");
    expect(write?.slice(0, 2)).toEqual(["/plans", "admin"]);
    expect(JSON.parse(String(write?.[2]?.body))).toMatchObject({ id: plan.id, name: "Updated plan" });
  });

  it("이전 관리자 응답이 새 계정의 편집 초안을 닫거나 다시 읽지 않는다", async () => {
    const saved = Promise.withResolvers<unknown>();
    api.mockImplementation((_path, _uid, options) => options?.method === "POST" ? saved.promise : Promise.resolve({ items: [plan] }));
    const view = render(plansView("admin"));
    fireEvent.click(await screen.findByRole("button", { name: "admin.plans.tableHeaderAction" }));
    fireEvent.click(screen.getByRole("button", { name: "admin.plans.save" }));
    await waitFor(() => expect(api.mock.calls.filter(([, , options]) => options?.method === "POST")).toHaveLength(1));
    view.rerender(plansView("admin", "new-admin", "new-admin"));
    fireEvent.click(await screen.findByRole("button", { name: "admin.plans.new" }));
    fireEvent.change(screen.getByLabelText("admin.plans.name"), { target: { value: "Fresh account draft" } });
    const readsBefore = api.mock.calls.length;
    await act(async () => { saved.resolve({ id: plan.id }); });
    expect((screen.getByLabelText("admin.plans.name") as HTMLInputElement).value).toBe("Fresh account draft");
    expect(api.mock.calls).toHaveLength(readsBefore);
  });
});
