// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminSupporterPayments } from "./AdminSupporterPayments";
import "../admin-i18n-loader";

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

const settings = {
  id: "settings-1",
  monthlyGoalAmount: 500_000,
  publicWallEnabled: true,
  updatedAt: "2026-10-01T00:00:00.000Z",
};
const emptyList = {
  items: [],
  total: 0,
  summary: { totalAmount: 0, doneCount: 0, waitingCount: 0, canceledCount: 0 },
};

beforeEach(() => {
  api.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AdminSupporterPayments 상태 표면 정합", () => {
  it("목록 로드 실패 시 오류 배너만 남고 로딩 스피너가 함께 주장하지 않는다", async () => {
    api.mockImplementation((path) =>
      path.endsWith("/settings")
        ? Promise.resolve(settings)
        : Promise.reject(new Error("목록을 불러오지 못했습니다.")),
    );
    render(<AdminSupporterPayments uid="admin" />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("목록을 불러오지 못했습니다.");
    // AdminSpinner(role=status, aria-label 불러오는 중)가 실패 화면에 남으면 안 된다.
    expect(screen.queryByRole("status", { name: "불러오는 중" })).toBeNull();
  });

  it("설정 로드 실패 시 입력이 잠기고 설정 섹션의 재시도가 설정만 다시 불러온다", async () => {
    let settingsCalls = 0;
    api.mockImplementation((path) => {
      if (path.endsWith("/settings")) {
        settingsCalls += 1;
        return settingsCalls === 1
          ? Promise.reject(new Error("설정을 불러오지 못했습니다."))
          : Promise.resolve(settings);
      }
      return Promise.resolve(emptyList);
    });
    render(<AdminSupporterPayments uid="admin" />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("설정을 불러오지 못했습니다.");
    const saveButton = screen.getByRole("button", { name: /설정 저장/ });
    expect((saveButton as HTMLButtonElement).disabled).toBe(true);
    const goal = screen.getByRole<HTMLInputElement>("spinbutton");
    const wall = screen.getByRole<HTMLInputElement>("checkbox");
    expect(goal.value).toBe("");
    expect(wall.indeterminate).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText(/현재 목표 ₩500,000/)).toBeTruthy();
    expect((saveButton as HTMLButtonElement).disabled).toBe(false);
    expect(goal.value).toBe("500000");
    expect(wall.indeterminate).toBe(false);
    expect(wall.checked).toBe(true);
    expect(settingsCalls).toBe(2);
  });

  it("결제 상태와 결제 환경은 별도로 표시하고 조회 요청에 두 조건과 검색어를 유지한다", async () => {
    api.mockImplementation((path) => Promise.resolve(path.endsWith("/settings") ? settings : emptyList));
    render(<AdminSupporterPayments uid="admin" />);
    const status = await screen.findByRole("combobox", { name: "결제 상태" });
    const mode = screen.getByRole("combobox", { name: "결제 환경" });
    expect(screen.getByRole("option", { name: "입금 대기" }).getAttribute("value")).toBe("WAITING_FOR_DEPOSIT");
    expect(screen.getByRole("option", { name: "실결제" }).getAttribute("value")).toBe("live");
    fireEvent.change(status, { target: { value: "WAITING_FOR_DEPOSIT" } });
    fireEvent.change(mode, { target: { value: "test" } });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "order-7" } });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith(
      "/supporter-payments?status=WAITING_FOR_DEPOSIT&mode=test&q=order-7", "admin",
    ));
    fireEvent.change(status, { target: { value: "all" } });
    await waitFor(() => expect(api).toHaveBeenLastCalledWith("/supporter-payments?mode=test&q=order-7", "admin"));
  });

  it("목록 로딩 중에는 요약 수치를 실제 0으로 표시하지 않는다", async () => {
    const pending = Promise.withResolvers<unknown>();
    api.mockImplementation((path) =>
      path.endsWith("/settings") ? Promise.resolve(settings) : pending.promise,
    );
    render(<AdminSupporterPayments uid="admin" />);
    expect(await screen.findByText(/현재 목표 ₩500,000/)).toBeTruthy();
    expect(screen.queryByText("₩0")).toBeNull();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText("조회 중…")).toBeTruthy();
  });
});
