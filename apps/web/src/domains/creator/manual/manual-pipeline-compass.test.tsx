// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioWorkflowStageCompassPopover } from "../studio-cuttoon-editor/StudioWorkflowStageCompassPopover";

import {
  MANUAL_PIPELINE_STAGES,
  MANUAL_PIPELINE_STORAGE_KEY,
  MANUAL_THREE_SUBSTAGES,
  resolveContextualManualHref,
  resolveManualStageForArticle,
} from "./manual-pipeline-compass";
import { MANUAL_ARTICLES } from "./studio-manual-data";
import { StudioManualPage } from "./StudioManualPage";

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(MANUAL_PIPELINE_STORAGE_KEY);
});

beforeEach(() => {
  window.localStorage.removeItem(MANUAL_PIPELINE_STORAGE_KEY);
});

describe("manual-pipeline-compass & in-studio stage compass", () => {
  it("maps every canonical manual article to one of the 5 standard production stages", () => {
    expect(MANUAL_PIPELINE_STAGES).toHaveLength(5);
    expect(MANUAL_THREE_SUBSTAGES).toHaveLength(4);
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

  it("renders the 5-stage compass on /studio/manual, switches to 3D 4-substage strip, and persists checklist ticks", () => {
    render(
      <MemoryRouter initialEntries={["/studio/manual"]}>
        <Routes>
          <Route path="/studio/manual" element={<StudioManualPage />} />
          <Route path="/studio/manual/:articleId" element={<StudioManualPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const compass = screen.getByTestId("manual-pipeline-compass");
    const tabs = within(compass).getAllByRole("tab");
    expect(tabs).toHaveLength(5);

    // 1단계 체크 항목 토글 시 진행도와 localStorage에 반영된다.
    const firstCheck = within(compass).getByRole("button", {
      name: /이번 화의 시작과 끝 변화를 한두 문장으로 정리했어요/u,
    });
    expect(firstCheck.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(firstCheck);
    expect(firstCheck.getAttribute("aria-pressed")).toBe("true");
    expect(within(compass).getByText("전체 점검 1/15")).toBeTruthy();

    // 2단계(3D/배경) 탭 클릭 시 Build -> Pose -> Shot -> Live Ink 4단계 보조 스트립이 표시된다.
    fireEvent.click(within(compass).getByRole("tab", { name: /2 3D\/배경/u }));
    const substageStrip = within(compass).getByLabelText("3D 스테이지 4단계 순서");
    expect(within(substageStrip).getByText("Build")).toBeTruthy();
    expect(within(substageStrip).getByText("Pose")).toBeTruthy();
    expect(within(substageStrip).getByText("Shot")).toBeTruthy();
    expect(within(substageStrip).getByText("Live Ink")).toBeTruthy();
  });

  it("renders the stage bridge banner on individual manual articles with current step and neighbor jumps", () => {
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
    expect(within(bridge).getByRole("link", { name: /이전 공정: 2 3D\/배경/u }).getAttribute("href")).toBe(
      "/studio/manual/background-3d",
    );
    expect(within(bridge).getByRole("link", { name: /다음 공정: 4 식자\/오디오/u }).getAttribute("href")).toBe(
      "/studio/manual/lettering",
    );
  });

  it("opens the non-blocking editor stage compass popover, shows 3D substages, and advances to the next stage", () => {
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
    expect(within(popover).getByRole("link", { name: /매뉴얼/u }).getAttribute("href")).toBe(
      "/studio/manual/background-3d",
    );

    fireEvent.click(within(popover).getByRole("button", { name: /다음: 3 작화\/채색/u }));
    expect(onActivateStage).toHaveBeenCalledTimes(1);
    expect(onActivateStage.mock.calls[0]?.[0]).toBe("draw");
  });
});
