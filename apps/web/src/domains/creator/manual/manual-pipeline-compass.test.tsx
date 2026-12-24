// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioWorkflowStageCompassPopover } from "../studio-cuttoon-editor/StudioWorkflowStageCompassPopover";

import {
  MANUAL_PIPELINE_STAGES,
  MANUAL_PIPELINE_STORAGE_KEY,
  MANUAL_SYMPTOM_ROUTES,
  MANUAL_THREE_SUBSTAGES,
  manualSymptomArticleHref,
  resolveContextualManualHref,
  resolveManualStageForArticle,
  saveManualPipelineChecklist,
} from "./manual-pipeline-compass";
import { MANUAL_ARTICLES } from "./studio-manual-data";
import { StudioManualPage } from "./StudioManualPage";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

beforeEach(() => {
  window.localStorage.clear();
});

describe("manual-pipeline-compass & in-studio stage compass", () => {
  it("maps every canonical manual article to one of the 5 standard production stages with input, shortcuts, and deliverable", () => {
    expect(MANUAL_PIPELINE_STAGES).toHaveLength(5);
    expect(MANUAL_THREE_SUBSTAGES).toHaveLength(4);
    expect(MANUAL_SYMPTOM_ROUTES).toHaveLength(6);

    for (const stage of MANUAL_PIPELINE_STAGES) {
      expect(stage.inputState.ko.length).toBeGreaterThan(8);
      expect(stage.deliverableState.ko.length).toBeGreaterThan(8);
      expect(stage.shortcuts).toHaveLength(3);
    }

    for (const symptom of MANUAL_SYMPTOM_ROUTES) {
      const href = manualSymptomArticleHref(symptom);
      expect(href.startsWith(`/studio/manual/${symptom.articleId}`)).toBe(true);
    }

    for (const article of MANUAL_ARTICLES) {
      const resolved = resolveManualStageForArticle(article.id);
      expect(resolved, `missing stage mapping for ${article.id}`).not.toBeNull();
      expect(resolved?.stage.checks).toHaveLength(3);
    }
  });

  it("resolves contextual manual deep-links with returnTo preservation from studio tool commands", () => {
    expect(resolveContextualManualHref("tool.pen", "/studio/work/ep01")).toBe(
      "/studio/manual/brushes?returnTo=%2Fstudio%2Fwork%2Fep01&intent=manual-deep-link",
    );
    expect(resolveContextualManualHref("tool.fill", "/studio")).toBe(
      "/studio/manual/selection-fill?returnTo=%2Fstudio&intent=manual-deep-link",
    );
    expect(resolveContextualManualHref("workflow.lettering", null)).toBe(
      "/studio/manual/lettering",
    );
    expect(resolveContextualManualHref(null, null)).toBe("/studio/manual");
  });

  it("renders symptom resolver, stage blueprint, 3D 4-substage strip, and live checklist sync on /studio/manual", () => {
    render(
      <MemoryRouter initialEntries={["/studio/manual?view=guide"]}>
        <Routes>
          <Route path="/studio/manual" element={<StudioManualPage />} />
          <Route path="/studio/manual/:articleId" element={<StudioManualPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const compass = screen.getByTestId("manual-pipeline-compass");
    expect(within(compass).getAllByRole("tab")).toHaveLength(5);
    expect(within(compass).getByText("시작 준비물")).toBeTruthy();
    expect(within(compass).getByText("핵심 단축키")).toBeTruthy();
    expect(within(compass).getByText("다음 공정 인계물")).toBeTruthy();

    // 증상 칩 클릭 시 해당 공정(3단계 작화·채색·식자)으로 즉시 전환되고 해결 안내 패널이 열린다.
    const symptomBar = within(compass).getByTestId("manual-symptom-resolver");
    fireEvent.click(within(symptomBar).getByRole("button", { name: "밑색이 선 밖으로 새요" }));
    expect(within(compass).getByRole("tab", { name: /3 작화·채색·식자/u }).getAttribute("aria-selected")).toBe("true");
    expect(within(compass).getByRole("link", { name: /해결 순서 보기/u }).getAttribute("href")).toBe(
      "/studio/manual/selection-fill#fill",
    );

    // 다른 탭/컴포넌트에서 체크 상태를 저장하면 실시간 이벤트로 동기화된다.
    act(() => saveManualPipelineChecklist({ "draw-layer-split": true }));
    expect(window.localStorage.getItem(MANUAL_PIPELINE_STORAGE_KEY)).toContain('"draw-layer-split":true');
    expect(within(compass).getByText("전체 점검 1/15")).toBeTruthy();

    // 2단계(3D·소재·리서치) 탭 클릭 시 Build -> Pose -> Shot -> Live Ink 4단계 보조 스트립이 표시된다.
    fireEvent.click(within(compass).getByRole("tab", { name: /2 3D·소재·리서치/u }));
    const substageStrip = within(compass).getByLabelText("3D 스테이지 4단계 순서");
    expect(within(substageStrip).getByText("Build")).toBeTruthy();
    expect(within(substageStrip).getByText("Pose")).toBeTruthy();
    expect(within(substageStrip).getByText("Shot")).toBeTruthy();
    expect(within(substageStrip).getByText("Live Ink")).toBeTruthy();
  });

  it("renders the stage bridge banner and interactive follow-along step checks on individual manual articles", () => {
    render(
      <MemoryRouter initialEntries={["/studio/manual/brushes"]}>
        <Routes>
          <Route path="/studio/manual" element={<StudioManualPage />} />
          <Route path="/studio/manual/:articleId" element={<StudioManualPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const bridge = screen.getByTestId("manual-article-stage-bridge");
    expect(within(bridge).getByText(/전체 5단계 공정 중 03단계/u)).toBeTruthy();
    expect(within(bridge).getByRole("link", { name: /이전 공정: 2 3D·소재·리서치/u }).getAttribute("href")).toBe(
      "/studio/manual/background-3d",
    );
    expect(within(bridge).getByRole("link", { name: /다음 공정: 4 검수·연재 협업/u }).getAttribute("href")).toBe(
      "/studio/manual/episode-flow",
    );

    const articleKey = "toonstudio-manual-article-steps:brushes";
    const otherKey = "toonstudio-manual-article-steps:selection-fill";
    window.localStorage.setItem(otherKey, '{"fill-0":true}');
    const stepProgress = screen.getByTestId("manual-article-step-progress");
    expect(stepProgress.textContent).toContain("따라하기 체크 0/5단계");

    const stepBtn = screen.getByRole("button", { name: /기본 조작 1번 단계 완료 표시/u });
    expect(stepBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(stepBtn);
    expect(stepBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("manual-article-step-progress").textContent).toContain("따라하기 체크 1/5단계");

    expect(window.localStorage.getItem(articleKey)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /체크 초기화/u }));
    expect(screen.getByTestId("manual-article-step-progress").textContent).toContain("따라하기 체크 0/5단계");
    expect(window.localStorage.getItem(articleKey)).toBeNull();
    expect(window.localStorage.getItem(otherKey)).toBe('{"fill-0":true}');
  });

  it("opens the non-blocking editor stage compass popover, shows shortcuts and 3D substages, and advances to the next stage", () => {
    const onActivateStage = vi.fn();
    render(
      <StudioWorkflowStageCompassPopover
        activeStageKey="bg3d"
        activeToolCommandId="tool.pen"
        onActivateStage={onActivateStage}
      />,
    );

    const trigger = screen.getByRole("button", { name: /현재 공정 가이드 열기/u });
    fireEvent.click(trigger);

    const popover = screen.getByTestId("studio-workflow-compass-popover");
    expect(within(popover).getByLabelText("3D 작업 4단계 순서")).toBeTruthy();
    expect(within(popover).getByLabelText("단계 핵심 단축키")).toBeTruthy();
    expect(within(popover).getByRole("link", { name: /매뉴얼/u }).getAttribute("href")).toBe(
      "/studio/manual/background-3d",
    );

    fireEvent.click(within(popover).getByRole("button", { name: /다음: 3 작화·채색·식자/u }));
    expect(onActivateStage).toHaveBeenCalledTimes(1);
    expect(onActivateStage.mock.calls[0]?.[0]).toBe("draw");
  });

  it.each([
    ["story", [["storyworld", "/studio/storyworld", "stage-handoff"]]],
    ["bg3d", [["poser", "/studio/poser", "stage-handoff"], ["character", "/studio/character", "stage-handoff"], ["market", "/market", "stage-handoff"], ["research", "/research", "research-reference"]]],
    ["draw", [["brushes", "/studio/assets/brushes/new", "stage-handoff"], ["motion-webtoon", "/studio/motion-webtoon", "stage-handoff"]]],
    ["review", [["production", "/production", "stage-handoff"]]],
    ["export", [["publish", "/studio/publish", "stage-handoff"], ["discover", "/discover", "stage-handoff"]]],
  ] as const)("renders %s specialist studio jumps with projectId and returnTo context", (stageKey, expectedJumps) => {
    render(
      <StudioWorkflowStageCompassPopover
        activeStageKey={stageKey}
        projectId="proj-7"
        currentReturnTo="/studio/p/proj-7/d/doc-2"
        onActivateStage={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /현재 공정 가이드 열기/u }));
    const jumpGroup = screen.getByTestId("studio-workflow-compass-specialist-jumps");
    for (const [id, pathname, intent] of expectedJumps) {
      const link = within(jumpGroup).getByTestId(`compass-specialist-jump-${id}`);
      const url = new URL(link.getAttribute("href") ?? "", "https://example.test");
      expect(url.pathname).toBe(pathname);
      expect(url.searchParams.get("project")).toBe("proj-7");
      expect(url.searchParams.get("returnTo")).toBe("/studio/p/proj-7/d/doc-2");
      expect(url.searchParams.get("intent")).toBe(intent);
      expect(url.searchParams.get("projectId")).toBe("proj-7");
    }
  });
});
