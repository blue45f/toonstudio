// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInfraArchitecturePage } from "./StudioInfraArchitecturePage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
});

function renderInfraPage() {
  return render(
    <MemoryRouter initialEntries={["/about/technology/infrastructure"]}>
      <StudioInfraArchitecturePage />
    </MemoryRouter>,
  );
}

describe("StudioInfraArchitecturePage 시각적 분산 인프라 구성도 페이지", () => {
  it("4종 WAI-ARIA SVG 구성도 탭을 전환하고 SVG 노드 클릭 시 인스펙터를 실시간 갱신한다", () => {
    const { container } = renderInfraPage();

    // 과장 마케팅 문구 배제 및 핵심 기술 자료 제목 검증
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("초저지연 분산 아키텍처");
    expect(container.textContent).not.toContain("운영비 0원");

    const tablist = screen.getByRole("tablist", { name: "인프라 구성도 보기 선택" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    // 1번 탭 SVG 접근성 및 노드 클릭 -> 인스펙터 갱신 확인
    expect(screen.getByRole("img", { name: /글로벌 엣지/u })).toBeTruthy();
    const onpodNode = container.querySelector('[data-node-id="seoul-onpod-core"]');
    expect(onpodNode).toBeTruthy();
    fireEvent.click(onpodNode!);

    const inspector = screen.getByTestId("infra-node-inspector");
    expect(inspector.textContent).toContain("서울 Onpod Core + PG17");
    expect(inspector.textContent).toContain("월 정기 유료 지출 ₩0 고정");

    // ArrowRight 키보드로 2번 탭(6-레인 API) 이동
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { level: 3, name: /백엔드 API 6-레인/u })).toBeTruthy();

    // 3번 탭(BYOK AI 워터폴) 클릭
    fireEvent.click(tabs[2]!);
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { level: 3, name: /BYOK 최우선 AI 워터폴/u })).toBeTruthy();
    const hardStopNode = container.querySelector('[data-node-id="ai-hard-stop-95"]');
    expect(hardStopNode).toBeTruthy();
    fireEvent.click(hardStopNode!);
    expect(screen.getByTestId("infra-node-inspector").textContent).toContain("개인 API 키(BYOK)");

    // 4번 탭(TURN 850GB 5중 방어 & C2PA) 클릭
    fireEvent.click(tabs[3]!);
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { level: 3, name: /1TB TURN 850GB 5중 방어/u })).toBeTruthy();
  });

  it("과금 안전 등급 필터(무카드·하드캡 vs 카드 연동·85% 차단 vs 크레딧 버스트)와 ₩100만 3대 버스트 정책을 표시한다", () => {
    renderInfraPage();

    const filterGroup = screen.getByRole("group", { name: "과금 안전 등급 필터" });
    const cardGuardedBtn = within(filterGroup).getByRole("button", { name: "카드 연동 · 85% 차단" });
    fireEvent.click(cardGuardedBtn);
    expect(cardGuardedBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/AWS Lambda Always Free/u)).toBeTruthy();
    expect(screen.getByText(/Google Cloud Run Always Free/u)).toBeTruthy();
    expect(screen.queryByText(/TiDB Cloud Starter/u)).toBeNull();

    const hardCapBtn = within(filterGroup).getByRole("button", { name: "무카드 · 하드캡" });
    fireEvent.click(hardCapBtn);
    expect(screen.getByText(/TiDB Cloud Starter/u)).toBeTruthy();
    expect(screen.getByText(/Backblaze B2/u)).toBeTruthy();
    expect(screen.getByText(/Aiven Free PostgreSQL/u)).toBeTruthy();

    // 보유 ₩1,000,000 크레딧 3대 초고부하 GPU 버스트 확인
    expect(screen.getByText(/4K 헤드리스 Blender\/Cycles 배치 렌더링/u)).toBeTruthy();
    expect(screen.getByText(/작가 고유 화풍 비공개 원고 전용 AI LoRA 파인튜닝/u)).toBeTruthy();
    expect(screen.getByText(/초고해상도 무손실 배치 업스케일링/u)).toBeTruthy();
  });

  it("실시간 정책 시뮬레이터가 TURN 850 GiB 차단, R2 9.2GB 차단, 미공개 원고 Gemini 차단 및 BYOK 전환을 반영한다", () => {
    renderInfraPage();

    const simulator = screen.getByTestId("infra-policy-simulator") as HTMLDetailsElement;
    simulator.open = true;

    expect(screen.getByTestId("sim-turn-result").textContent).toContain("429");
    expect(screen.getByTestId("sim-turn-result").textContent).toContain("TURN_FREE_QUOTA_EXHAUSTED");
    expect(screen.getByTestId("sim-r2-result").textContent).toContain("hard-block");
    expect(screen.getByTestId("sim-ai-result").textContent).toContain("hard-blocked");

    // 공개 카탈로그 전환 -> Gemini Free 허용
    fireEvent.click(within(simulator).getByRole("button", { name: "공개 카탈로그" }));
    expect(screen.getByTestId("sim-ai-result").textContent).toContain("l1b-gemini-free-public-only");

    // 다시 미공개 원고 + BYOK 연결 -> Priority 0 BYOK 즉시 라우팅
    fireEvent.click(within(simulator).getByRole("button", { name: "미공개 원고" }));
    expect(screen.getByTestId("sim-ai-result").textContent).toContain("hard-blocked");
    fireEvent.click(within(simulator).getByRole("button", { name: "BYOK 미연결" }));
    expect(screen.getByTestId("sim-ai-result").textContent).toContain("byok");
  });
});
