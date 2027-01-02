// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const statusMocks = vi.hoisted(() => ({ fetchStatus: vi.fn() }));

vi.mock("./api-key-hub/developer-api-key-client", () => ({
  fetchDeveloperApiStatus: statusMocks.fetchStatus,
}));

import { DeveloperAccessPlanSection } from "./DeveloperAccessPlanSection";

beforeEach(() => {
  statusMocks.fetchStatus.mockReset();
});

afterEach(cleanup);

describe("DeveloperAccessPlanSection", () => {
  it("서버 상태가 활성화면 요약과 허브 딥링크를 보여주고 발급 UI는 열지 않는다", async () => {
    statusMocks.fetchStatus.mockResolvedValue({
      enabled: true,
      beta: true,
      issuableScopes: ["profile.read"],
      limits: { perMinute: 10, perDay: 200 },
    });
    render(
      <MemoryRouter>
        <DeveloperAccessPlanSection />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/개발자 API가 활성화돼 있어요/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "개발자 API 키 발급 상태 보기" }).getAttribute("href"),
    ).toBe("/settings/api-keys?key=developer#api-key-developer");
    expect(screen.queryByRole("button", { name: "키 발급" })).toBeNull();
  });

  it("상태 조회에 실패하면 닫힌 상태로 표시한다", async () => {
    statusMocks.fetchStatus.mockRejectedValue(new Error("offline"));
    render(
      <MemoryRouter>
        <DeveloperAccessPlanSection />
      </MemoryRouter>,
    );
    expect(
      await screen.findByText(/아직 활성화되지 않아 키를 발급할 수 없어요/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "키 발급" })).toBeNull();
  });
});
