// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IntegrationCenterPage } from "./IntegrationCenterPage";
import { IntegrationLoading } from "./IntegrationUi";
import type { IntegrationCatalogResponse } from "./integration-platform-types";

const catalogState = vi.hoisted(() => ({
  value: null as IntegrationCatalogResponse | null,
}));

vi.mock("./use-integration-catalog", () => ({
  useIntegrationCatalog: () => ({
    catalog: catalogState.value,
    error: null,
    loading: false,
    refresh: vi.fn(),
  }),
}));

vi.mock("./IntegrationRuntimeWorkbench", () => ({
  IntegrationRuntimeWorkbench: () => <div>런타임 작업대 표식</div>,
}));

const catalog: IntegrationCatalogResponse = {
  generatedAt: "2026-10-03T00:00:00.000Z",
  categories: ["storage"],
  providers: [
    {
      id: "drive",
      name: "드라이브 저장소",
      category: "storage",
      summary: "파일을 외부 저장소에 보관합니다.",
      capabilities: ["업로드"],
      connectionMode: "OAuth",
      activation: "manual",
      configured: true,
      executable: true,
      status: "ready",
      statusReason: "연결되어 있습니다.",
    },
  ],
};

beforeEach(() => {
  catalogState.value = catalog;
});

afterEach(() => cleanup());

function chooseScreen(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /(외부 연동|External integrations)$/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

describe("연동 센터 빈 상태와 로딩", () => {
  it("검색 결과가 없으면 빈 상태와 필터 초기화 행동을 보여주고, 초기화하면 목록이 돌아온다", () => {
    render(
      <MemoryRouter initialEntries={["/settings/integrations"]}>
        <IntegrationCenterPage />
      </MemoryRouter>,
    );
    expect(screen.getByText("드라이브 저장소")).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText("이름·기능·공급자 검색"), {
      target: { value: "없는연동" },
    });
    expect(screen.getByText("조건에 맞는 연동이 없어요.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
    expect(screen.getByText("드라이브 저장소")).toBeTruthy();
  });

  it("공급자 찾기와 실행 도구는 별도 주소로 열리고 검색 입력을 보존한다", () => {
    render(
      <MemoryRouter initialEntries={["/settings/integrations"]}>
        <IntegrationCenterPage />
      </MemoryRouter>,
    );

    const input = screen.getByPlaceholderText("이름·기능·공급자 검색");
    fireEvent.change(input, { target: { value: "드라이브" } });
    expect(screen.getByRole("region", { name: "외부 연동 목록" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "연동 실행 상태" })).toBeNull();
    chooseScreen("실행 상태");
    expect(screen.getByRole("region", { name: "연동 실행 상태" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "외부 연동 목록" })).toBeNull();
    chooseScreen("서비스 찾기");
    expect(screen.getByPlaceholderText("이름·기능·공급자 검색")).toBe(input);
    expect(input).toHaveProperty("value", "드라이브");
    chooseScreen("연결 안내");
    expect(screen.getByRole("region", { name: "연동 상태 요약" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "안전한 연동 원칙" })).toBeTruthy();
  });

  it("Gemini · Google AI 구독 제작 연결 배너가 구독 혜택 체크리스트와 Google Flow 제작 팩으로 44px 링크를 제공한다", () => {
    render(
      <MemoryRouter initialEntries={["/settings/integrations"]}>
        <IntegrationCenterPage />
      </MemoryRouter>,
    );

    const banner = screen.getByTestId("integration-gemini-subscription-banner");
    expect(banner.textContent).toContain("계정 잔액이나 결제 설정을 조회하지 않아요");

    const playbookLink = screen.getByTestId("integration-credit-playbook-link");
    expect(playbookLink.getAttribute("href")).toBe("/studio/ai-lab#ai-credit-playbook");
    expect(playbookLink.textContent).toContain("구독 혜택 활용 체크리스트");
    expect(playbookLink.className).toContain("min-h-11");

    const flowPackLink = screen.getByTestId("integration-flow-pack-link");
    expect(flowPackLink.getAttribute("href")).toBe("/showcase/promo");
    expect(flowPackLink.textContent).toContain("Google Flow 제작 팩");
    expect(flowPackLink.className).toContain("min-h-11");
  });

  it("연동 로딩은 정적 텍스트가 아니라 상태 역할과 동적 표시를 함께 제공한다", () => {
    const { container } = render(<IntegrationLoading />);
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-label")).toBe("연동 상태를 확인하고 있어요.");
    // 공용 LoadingState(pulse)가 실제로 내장돼 있고, 메시지는 화면에도 보인다.
    expect(container.querySelectorAll("[data-slot='loading-state']")).toHaveLength(1);
    expect(screen.getAllByText("연동 상태를 확인하고 있어요.").length).toBeGreaterThanOrEqual(1);
  });
});
