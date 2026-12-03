// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { StudioProductionToolchainPage } from "./StudioProductionToolchainPage";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe("StudioProductionEcosystemWorkbench (4대 전문 작업대 지연 마운트 통합)", () => {
  it("제작 흐름 허브에서 4개 전문 작업대 탭을 차례로 전환하며 각 지연 패널을 실제로 마운트한다", async () => {
    render(
      <MemoryRouter initialEntries={["/studio/toolchain?projectId=project-ecosystem"]}>
        <StudioProductionToolchainPage />
      </MemoryRouter>,
    );

    const workbench = screen.getByTestId("studio-production-ecosystem-workbench");
    const tablist = within(workbench).getByRole("tablist", { name: "전문 작업대 선택" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      "컷 타임라인 · 부분 패치",
      "IP 딜룸 · 세계관",
      "제작 안전 · 굿즈 검수",
      "팀 3D 세계관 공유",
      "연재·납품·이슈",
      "현장 호환·대사표",
      "비교 검수 · 조명 · 리듬",
    ]);

    // 1) 기본 탭: 컷 타임라인 · 부분 패치 (StudioDagTimelineAndCutPatchPanel)
    expect(await screen.findByRole("tab", { name: "해시 DAG·OTIO 타임라인" })).toBeTruthy();

    // 2) IP 딜룸 · 세계관 (StudioIpDealroomStoryFandomPanel)
    fireEvent.click(screen.getByTestId("ecosystem-workbench-tab-ip-dealroom-worldview"));
    expect(await screen.findByRole("tab", { name: "B2B IP 딜룸 VDR" })).toBeTruthy();

    // 3) 제작 안전 · 굿즈 검수 (StudioProductionSafetyAndMerchPanel)
    fireEvent.click(screen.getByTestId("ecosystem-workbench-tab-production-safety-merch"));
    expect(await screen.findByRole("tab", { name: "에셋 잠금·레드라인" })).toBeTruthy();

    // 4) 팀 3D 세계관 공유 (StudioOrgWorldview3dPanel) + 내부 인터랙션 검증
    fireEvent.click(screen.getByTestId("ecosystem-workbench-tab-org-worldview-3d"));
    const worldviewPanel = await screen.findByTestId("studio-org-worldview-3d-panel");
    expect(worldviewPanel).toBeTruthy();
    expect(within(worldviewPanel).getByTestId("org-worldview-routing-lane").textContent).toContain("클라우드 히어로 승격 레인");

    fireEvent.click(within(worldviewPanel).getByRole("tab", { name: "공유 3D · 파급 범위" }));
    expect(within(worldviewPanel).getByTestId("org-worldview-blast-summary").textContent).toContain("직접 영향 1작품");
    fireEvent.click(within(worldviewPanel).getByRole("button", { name: "비복제 스킨 분기 추가" }));
    expect(within(worldviewPanel).getByText(/변형 스킨 2\//u)).toBeTruthy();

    // 5) 연재·납품·이슈 (StudioSerializationOpsAndDeliveryPanel) 지연 마운트 검증
    fireEvent.click(screen.getByTestId("ecosystem-workbench-tab-serialization-ops-delivery"));
    const opsPanel = await screen.findByTestId("studio-serialization-ops-delivery-panel");
    expect(opsPanel).toBeTruthy();
    expect(within(opsPanel).getByTestId("serialization-alert-badge")).toBeTruthy();

    // 6) 현장 호환·대사표 (StudioFieldCompatibilityAndScriptPanel) 지연 마운트 검증
    fireEvent.click(screen.getByTestId("ecosystem-workbench-tab-field-compatibility-script"));
    const fieldPanel = await screen.findByTestId("studio-field-compatibility-script-panel");
    expect(fieldPanel).toBeTruthy();
    expect(within(fieldPanel).getByTestId("studio-field-device-guard-card")).toBeTruthy();
    expect(within(fieldPanel).getByTestId("stream-pack-cli-command-output").textContent).toContain(
      "npx toonstudio stream-pack",
    );

    // 7) 비교 검수 · 조명 · 리듬 (StudioVisualQaAndLightingWorkbenchPanel) 지연 마운트 검증
    fireEvent.click(screen.getByTestId("ecosystem-workbench-tab-visual-qa-lighting-rhythm"));
    const qaPanel = await screen.findByTestId("studio-visual-qa-lighting-workbench-panel");
    expect(qaPanel).toBeTruthy();
    expect(within(qaPanel).getByTestId("qa-color-heatmap-canvas")).toBeTruthy();

    // 방향키(Home)로 첫 번째 탭으로 키보드 전환 가능
    const seventhTab = screen.getByTestId("ecosystem-workbench-tab-visual-qa-lighting-rhythm");
    seventhTab.focus();
    fireEvent.keyDown(seventhTab, { key: "Home" });
    expect(document.activeElement).toBe(screen.getByTestId("ecosystem-workbench-tab-cut-timeline-patch"));
    expect(screen.getByTestId("ecosystem-workbench-tab-cut-timeline-patch").getAttribute("aria-selected")).toBe("true");
  });

  it("URL ?tab=visual-qa-lighting-rhythm 화이트리스트 쿼리로 7번째 작업대를 초기 활성화하고 잘못된 값은 기본 탭으로 폴백한다", async () => {
    render(
      <MemoryRouter initialEntries={["/studio/toolchain?tab=visual-qa-lighting-rhythm"]}>
        <StudioProductionToolchainPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("ecosystem-workbench-tab-visual-qa-lighting-rhythm").getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByTestId("studio-visual-qa-lighting-workbench-panel")).toBeTruthy();

    cleanup();
    render(
      <MemoryRouter initialEntries={["/studio/toolchain?tab=__proto__"]}>
        <StudioProductionToolchainPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("ecosystem-workbench-tab-cut-timeline-patch").getAttribute("aria-selected")).toBe("true");
  });
});
