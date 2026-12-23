// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { RoleWorkflowVisualizerSection } from "./RoleWorkflowVisualizerSection";
import {
  INITIAL_STAGE_STATUSES,
  PRODUCTION_WORKFLOW_STAGES,
  WORKFLOW_ROLES,
  calculateEpisodeReadiness,
} from "./role-workflow-data";

afterEach(cleanup);

function renderVisualizer() {
  return render(
    <MemoryRouter initialEntries={["/about/technology"]}>
      <RoleWorkflowVisualizerSection />
    </MemoryRouter>,
  );
}

describe("RoleWorkflowVisualizerSection 직군별 워크플로우 & 마일스톤 시뮬레이터", () => {
  it("6개 직군 탭과 8단계 SVG 노드 그래프를 렌더링하고 직군 전환 시 담당 단계 강조와 인수인계 패널을 갱신한다", () => {
    renderVisualizer();

    const tablist = screen.getByRole("group", { name: /제작 직군 선택|Select production role/u });
    const tabs = within(tablist).getAllByRole("button");
    expect(tabs).toHaveLength(WORKFLOW_ROLES.length);
    expect(tabs.map((tab) => tab.textContent)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("1인 작가"),
        expect.stringContaining("글·콘티"),
        expect.stringContaining("선화·채색"),
        expect.stringContaining("3D 배경"),
        expect.stringContaining("식자·현지화"),
        expect.stringContaining("PD·운영"),
      ]),
    );

    const svg = screen.getByTestId("role-workflow-svg-graph");
    expect(svg.querySelectorAll("[data-workflow-svg-node]")).toHaveLength(PRODUCTION_WORKFLOW_STAGES.length);

    // 기본 1인 작가는 8단계 모두 활성
    expect(svg.querySelectorAll('[data-role-active="true"]')).toHaveLength(8);

    // '3D 배경' 직군으로 전환
    const bg3dTab = within(tablist).getByRole("button", { name: /3D 배경/u });
    fireEvent.click(bg3dTab);
    expect(bg3dTab.getAttribute("aria-pressed")).toBe("true");
    expect(svg.querySelector('[data-workflow-svg-node="art3d"]')?.getAttribute("data-role-active")).toBe("true");
    expect(svg.querySelector('[data-workflow-svg-node="lettering"]')?.getAttribute("data-role-active")).toBe("false");

    const handoffPanel = screen.getByTestId("selected-role-handoff-panel");
    expect(handoffPanel.textContent).toContain("3D 배경 핵심 인수인계");
    expect(handoffPanel.textContent).toContain("256 MiB");
  });

  it("단계 노드 클릭으로 대기/진행 중/검수 통과를 순환하며 준비율 %와 다음 병목 힌트를 실시간 갱신한다", () => {
    renderVisualizer();

    const initial = calculateEpisodeReadiness(INITIAL_STAGE_STATUSES);
    expect(screen.getByTestId("episode-readiness-percent").textContent).toBe(`${initial.percent}%`);
    expect(screen.getByTestId("episode-next-bottleneck").textContent).toContain("4단계");

    // 4단계(art3d: in_progress → approved) 클릭
    const artBtn = screen.getByTestId("milestone-stage-btn-art3d");
    expect(artBtn.getAttribute("data-stage-status")).toBe("in_progress");
    fireEvent.click(artBtn);
    expect(artBtn.getAttribute("data-stage-status")).toBe("approved");
    expect(screen.getByTestId("episode-readiness-percent").textContent).toBe("56%");
    expect(screen.getByTestId("episode-next-bottleneck").textContent).toContain("5단계");

    // SVG 노드 직접 클릭(art3d: approved → pending)
    const artSvgNode = document.querySelector('[data-workflow-svg-node="art3d"]');
    if (!artSvgNode) throw new Error("art3d svg node missing");
    fireEvent.click(artSvgNode);
    expect(artBtn.getAttribute("data-stage-status")).toBe("pending");
    expect(screen.getByTestId("episode-readiness-percent").textContent).toBe("44%");

    // '납품 완료' 프리셋 → 100% 및 SHA-256 준비 완료 안내
    fireEvent.click(screen.getByRole("button", { name: /납품 완료|All done/u }));
    expect(screen.getByTestId("episode-readiness-percent").textContent).toBe("100%");
    expect(screen.getByTestId("episode-next-bottleneck").textContent).toContain("SHA-256 납품 준비 완료");
  });

  it("PPT 발표 모드 바로가기 카드가 /about/technology/deck/ppt로 연결된다", () => {
    renderVisualizer();
    const pptLink = screen.getByTestId("role-workflow-open-ppt-deck");
    expect(pptLink.getAttribute("href")).toBe("/about/technology/deck/ppt");
    expect(pptLink.textContent).toContain("PPT 발표 모드로 보기");
  });
});
