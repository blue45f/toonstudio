// @vitest-environment jsdom
import { existsSync } from "node:fs";
import path from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CompetitorComparisonPage } from "./CompetitorComparisonPage";
import {
  COMPARISON_AXES,
  COMPARISON_SNAPSHOT_DATE,
  COMPETITOR_PROFILES,
  DECISION_SCENARIOS,
  collectAllComparisonEvidencePaths,
  countComparisonCriteria,
} from "./competitor-comparison-data";

import { useI18n } from "@/shared/lib/i18n";

const REPO_ROOT = path.resolve(process.cwd());

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/about/compare"]}>
      <CompetitorComparisonPage />
    </MemoryRouter>,
  );
}

describe("CompetitorComparisonPage", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders ToonStudio and all 7 competitor profiles with honest beta ₩0 summary", () => {
    renderPage();

    expect(
      screen.getByRole("heading", { level: 1, name: "비교" }),
    ).toBeTruthy();
    expect(document.title).toContain("ToonStudio vs 경쟁 도구 7종 비교");
    expect(screen.getAllByText(new RegExp(COMPARISON_SNAPSHOT_DATE, "u")).length).toBeGreaterThan(0);

    for (const profile of COMPETITOR_PROFILES) {
      expect(screen.getByTestId(`compare-profile-${profile.id}`)).toBeTruthy();
      expect(screen.getAllByText(profile.name).length).toBeGreaterThan(0);
    }

    expect(COMPETITOR_PROFILES.map((profile) => profile.id)).toEqual([
      "toonstudio",
      "csp",
      "procreate",
      "photoshop",
      "rebelle",
      "blender",
      "creco",
      "acon3d",
    ]);
    expect(countComparisonCriteria()).toBe(20);
  });

  it("switches across all 5 comparison axes and updates rows, guide, and evidence panels", () => {
    renderPage();

    expect(COMPARISON_AXES).toHaveLength(5);

    for (const axis of COMPARISON_AXES) {
      const tab = screen.getByTestId(`compare-axis-tab-${axis.id}`);
      expect(tab.className).toContain("min-h-11");
      fireEvent.click(tab);
      expect(tab.getAttribute("aria-selected")).toBe("true");
      expect(screen.getByTestId(`compare-axis-guide-${axis.id}`).textContent).toContain(
        axis.whenToUseGuide.ko,
      );

      for (const criterion of axis.criteria) {
        expect(screen.getByTestId(`compare-row-${criterion.id}`)).toBeTruthy();
      }
    }

    // 1축으로 돌아가 근거 패널 토글 검증
    fireEvent.click(screen.getByTestId("compare-axis-tab-drawing-spectral"));
    const firstToggle = screen.getAllByTestId("compare-evidence-toggle-spectral-pigment-km7")[0]!;
    // 처음에는 아무 줄도 열려 있지 않다.
    expect(firstToggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[data-testid^="compare-evidence-panel-"]')).toBeNull();
    fireEvent.click(firstToggle);
    expect(firstToggle.getAttribute("aria-expanded")).toBe("true");
    // 근거는 표 전체 폭을 쓰는 따로 된 줄에 펼쳐진다.
    const evidenceRow = screen.getByTestId("compare-evidence-row-spectral-pigment-km7");
    const columnCount = evidenceRow.closest("table")?.querySelectorAll("thead th").length;
    expect(evidenceRow.querySelectorAll("td")).toHaveLength(1);
    expect(evidenceRow.querySelector("td")?.colSpan).toBe(columnCount);
    expect(document.getElementById(firstToggle.getAttribute("aria-controls") ?? "")).not.toBeNull();
    expect(screen.getAllByTestId("compare-evidence-panel-spectral-pigment-km7")[0]?.textContent).toContain(
      "studio-webgpu-km7-spectral-core.ts",
    );
    fireEvent.click(firstToggle);
    expect(firstToggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("filters compared tools by preset and individual toggles while keeping ToonStudio pinned", () => {
    renderPage();
    const matrix = screen.getByTestId("competitor-comparison-matrix");
    // 묶음·도구·범례는 접기 하나에 있고, 접힌 줄에도 지금 몇 종을 보는지 적혀 있다.
    const picker = screen.getByTestId("compare-tool-picker") as HTMLDetailsElement;
    expect(picker.open).toBe(false);
    expect(picker.querySelector("summary")?.textContent).toContain("표시 중: ToonStudio + 7종");
    expect(picker.contains(screen.getByTestId("compare-group-webtoon-core"))).toBe(true);
    expect(picker.contains(screen.getByText("상태 표기 읽는 방법"))).toBe(true);
    picker.open = true;

    fireEvent.click(screen.getByTestId("compare-group-webtoon-core"));
    expect(screen.getByTestId("compare-tool-toggle-csp").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("compare-tool-toggle-creco").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("compare-tool-toggle-acon3d").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("compare-tool-toggle-rebelle").getAttribute("aria-pressed")).toBe("false");
    expect(matrix.textContent).toContain("표시 중: ToonStudio + 3종");

    // 개별 토글로 Blender 추가
    fireEvent.click(screen.getByTestId("compare-tool-toggle-blender"));
    expect(screen.getByTestId("compare-tool-toggle-blender").getAttribute("aria-pressed")).toBe("true");
    expect(matrix.textContent).toContain("표시 중: ToonStudio + 4종");

    // 최소 1종 비교 도구 유지 불변식
    fireEvent.click(screen.getByTestId("compare-tool-toggle-creco"));
    fireEvent.click(screen.getByTestId("compare-tool-toggle-acon3d"));
    fireEvent.click(screen.getByTestId("compare-tool-toggle-blender"));
    expect(matrix.textContent).toContain("표시 중: ToonStudio + 1종");
    fireEvent.click(screen.getByTestId("compare-tool-toggle-csp"));
    expect(screen.getByTestId("compare-tool-toggle-csp").getAttribute("aria-pressed")).toBe("true");
  });

  it("renders all objective decision scenarios and Current vs Target disclosure cleanly in ko and en", () => {
    renderPage();

    for (const scenario of DECISION_SCENARIOS) {
      expect(screen.getByTestId(`compare-scenario-${scenario.id}`)).toBeTruthy();
    }

    expect(screen.getByRole("heading", { name: /현재 구현\(Current\)과 향후 목표\(Target\)/u })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "관련 페이지 이동" });
    expect(within(nav).getByRole("link", { name: /새 작품 시작하기/u }).getAttribute("href")).toBe("/studio/new");
    expect(within(nav).getByRole("link", { name: /IR · 투자 소개/u }).getAttribute("href")).toBe("/ir");
    expect(within(nav).getByRole("link", { name: /기술과 신뢰 허브/u }).getAttribute("href")).toBe("/about/technology");
    expect(within(nav).getByRole("link", { name: /독자용 두 작품 비교/u }).getAttribute("href")).toBe("/compare");

    act(() => {
      useI18n.getState().setLang("en");
    });

    expect(
      screen.getByRole("heading", { level: 1, name: "Compare" }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: /When should you pick which tool\?/u })).toBeTruthy();
    expect(document.title).toContain("ToonStudio vs. 7 Creative Tools");
  });

  it("cites only real repository source and documentation paths that exist on disk", () => {
    const repoPaths = collectAllComparisonEvidencePaths();
    expect(repoPaths.length).toBeGreaterThanOrEqual(20);
    for (const repoPath of repoPaths) {
      expect(existsSync(path.join(REPO_ROOT, repoPath)), `missing cited evidence file: ${repoPath}`).toBe(true);
    }
  });

  it("states how many evidence paths exist and explains all six status labels", () => {
    renderPage();
    const evidenceCount = collectAllComparisonEvidencePaths().length;
    expect(screen.getByText(new RegExp(`저장소 경로 ${evidenceCount}건`, "u"))).toBeTruthy();
    // 상태 범례: 상단 요약 배지에는 없는 향후 목표·영역 외까지 여섯 상태를 모두 푼다.
    expect(screen.getByText("상태 표기 읽는 방법")).toBeTruthy();
    expect(screen.getAllByText("향후 목표").length).toBeGreaterThan(0);
    expect(screen.getAllByText("영역 외").length).toBeGreaterThan(0);
    expect(screen.getByText("아직 구현 전인 향후 목표예요.")).toBeTruthy();
    expect(screen.getByText("해당 도구의 영역이 아니에요.")).toBeTruthy();
  });

  it("shows the document download section with PDF, DOCX and Markdown buttons", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "비교표를 문서로 내려받기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "PDF로 내려받기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "DOCX로 내려받기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Markdown으로 내려받기" })).toBeTruthy();
  });

  it("supports roving tabIndex, Arrow/Home/End tab navigation, legend group role, forced-colors focus, and min-1 competitor aria-disabled guidance", () => {
    renderPage();

    fireEvent.click(screen.getByText("도구 고르기"));
    expect(screen.getByRole("group", { name: "상태 범례" })).toBeTruthy();

    const firstTab = screen.getByTestId(`compare-axis-tab-${COMPARISON_AXES[0]!.id}`);
    const secondTab = screen.getByTestId(`compare-axis-tab-${COMPARISON_AXES[1]!.id}`);
    const lastTab = screen.getByTestId(`compare-axis-tab-${COMPARISON_AXES.at(-1)!.id}`);

    expect(firstTab.getAttribute("tabindex")).toBe("0");
    expect(secondTab.getAttribute("tabindex")).toBe("-1");
    expect(firstTab.className).toContain("focus-visible:outline-transparent");
    expect(firstTab.className).not.toContain("focus-visible:outline-none");

    firstTab.focus();
    fireEvent.keyDown(firstTab, { key: "ArrowRight" });
    expect(secondTab.getAttribute("aria-selected")).toBe("true");
    expect(secondTab.getAttribute("tabindex")).toBe("0");
    expect(document.activeElement).toBe(secondTab);

    fireEvent.keyDown(secondTab, { key: "End" });
    expect(lastTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(lastTab);

    fireEvent.keyDown(lastTab, { key: "Home" });
    expect(firstTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(firstTab);

    // 1개 도구만 남기면 aria-disabled 로 표시되고 해제 시도 시 안내 문구를 노출한다
    fireEvent.click(screen.getByTestId("compare-group-webtoon-core"));
    fireEvent.click(screen.getByTestId("compare-tool-toggle-creco"));
    fireEvent.click(screen.getByTestId("compare-tool-toggle-acon3d"));
    const lastRemaining = screen.getByTestId("compare-tool-toggle-csp");
    expect(lastRemaining.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(lastRemaining);
    expect(screen.getByRole("status").textContent).toContain("최소 1개 도구를 선택해 두어야 해요.");
  });
});
