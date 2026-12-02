// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { StudioVisualQaAndLightingWorkbenchPanel } from "./StudioVisualQaAndLightingWorkbenchPanel";

afterEach(() => {
  cleanup();
});

describe("StudioVisualQaAndLightingWorkbenchPanel", () => {
  it("3개 인터랙티브 탭, 1탭 QA 수정, 60컷 조명 동기화, 광장 워프 링크가 정상 동작한다", () => {
    render(
      <MemoryRouter>
        <StudioVisualQaAndLightingWorkbenchPanel />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("studio-visual-qa-lighting-workbench-panel")).toBeTruthy();
    expect(screen.getByTestId("qa-color-heatmap-canvas")).toBeTruthy();
    expect(screen.getByTestId("qa-edge-heatmap-canvas")).toBeTruthy();

    // 1탭 수정 4건 모두 실행해 QA 100점 통과 확인
    fireEvent.click(screen.getByTestId("qa-onetap-fix-perspective"));
    fireEvent.click(screen.getByTestId("qa-onetap-fix-proportion"));
    fireEvent.click(screen.getByTestId("qa-onetap-fix-readability-wcag"));
    fireEvent.click(screen.getByTestId("qa-onetap-fix-rights-bom"));
    expect(screen.getByTestId("qa-audit-all-clear")).toBeTruthy();
    expect(screen.getByTestId("trial-receipt-diff-box").textContent).toContain("SHA-256:");

    // 2번 탭: 조명 DNA 60컷 동기화 + 3D 카메라 앵커 재투영
    fireEvent.click(screen.getByTestId("visual-qa-subtab-lighting-anchors"));
    fireEvent.click(screen.getByTestId("lighting-preset-cold-rain-thriller"));
    fireEvent.click(screen.getByTestId("lighting-sync-60cuts-btn"));
    expect(screen.getByTestId("lighting-sync-variance-summary").textContent).toContain("원본 픽셀 무변조");

    // 3번 탭: 390×844 독자 리듬 + 60컷 노선도 광장 워프 링크
    fireEvent.click(screen.getByTestId("visual-qa-subtab-rhythm-radar"));
    const warp = screen.getByTestId("plaza-warp-02-bg3d");
    expect(warp.getAttribute("href")).toMatch(/^\/collaborate\?view=plaza&zone=bg3d&cut=/u);
  });

  it("엄격 크리에이터 크롬 위생 계약(Sparkles 0건·transition-all 0건·원시색 0건)을 준수한다", () => {
    const src = readFileSync(
      resolve(
        process.cwd(),
        "apps/web/src/domains/creator/toolchain/StudioVisualQaAndLightingWorkbenchPanel.tsx",
      ),
      "utf8",
    );
    expect(src).not.toMatch(/<Sparkles\b/u);
    expect(src).not.toContain("transition-all");
    expect(src).not.toMatch(/\bfont-black\b|text-\[(?:9px|10px)\]/u);
    expect(src).not.toMatch(/\b(?:bg|text|border)-(?:white|black|slate|amber|rose|sky|emerald|violet|purple|indigo)-/u);
  });
});
