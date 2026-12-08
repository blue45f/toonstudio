// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioCommandEventBus } from "@/shared/architecture/studio-command-event-bus";

import { AiNextStepCopilotBar } from "./AiNextStepCopilotBar";
import { createContextNote, mergeContextNote } from "./studio-ai-context-note";

describe("AiNextStepCopilotBar", () => {
  beforeEach(() => {
    studioCommandEventBus.reset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders single-row AI next-step bar with >=44px hit areas and executes 1-click workflow", () => {
    const onSelectStep = vi.fn();
    const executedEvents: string[] = [];
    const unsub = studioCommandEventBus.on("intent:executed", (event) => {
      executedEvents.push(`${event.intentId}:${event.route}`);
    });

    const note = mergeContextNote(createContextNote("w1", 1), {
      characterRules: ["은발 단발 유지"],
    });

    render(
      <AiNextStepCopilotBar
        creatorRole="storyboard"
        roleLabel="총괄 연출"
        goals={["team-production"]}
        goalLabels={["팀 협업"]}
        collaborationMode="team"
        contextNote={note}
        onSelectStep={onSelectStep}
      />,
    );

    const bar = screen.getByTestId("ai-next-step-copilot-bar");
    expect(bar.className).toContain("[word-break:keep-all]");
    expect(screen.getByText("지금 상황에 가장 빠른 다음 1단계")).toBeTruthy();

    const primaryBtn = screen.getByTestId("ai-copilot-primary-action");
    expect(primaryBtn.className).toContain("min-h-11");
    expect(primaryBtn.className).toContain("min-w-11");

    const toggleBtn = screen.getByTestId("ai-copilot-collapse-toggle");
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    expect(toggleBtn.className).toContain("min-h-11");
    expect(toggleBtn.className).toContain("min-w-11");

    const rationale = screen.getByTestId("ai-copilot-rationale");
    expect(rationale.textContent).toContain("은발 단발 유지");

    fireEvent.click(primaryBtn);
    expect(onSelectStep).toHaveBeenCalledTimes(1);
    expect(executedEvents).toHaveLength(1);

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("ai-copilot-rationale")).toBeNull();

    unsub();
  });

  it("5단계 공정 파이프라인 레일과 누락 체크 한 줄 요약, 원클릭 핸드오프를 실행한다", () => {
    const onNavigateRoute = vi.fn();
    const handoffEvents: string[] = [];
    const unsubHandoff = studioCommandEventBus.on("pipeline:handoff-requested", (ev) => {
      handoffEvents.push(`${ev.handoffId}:${ev.toStage}:${ev.route}`);
    });

    try {
      render(
        <AiNextStepCopilotBar
          creatorRole="line-art"
          roleLabel="작화"
          pipelineSnapshot={{
            currentPath: "/studio/canvas",
            cutCount: 5,
            has3dComposition: true,
            has3dRenderLayerApplied: true,
            strokeCount: 84,
            coloringLayerCount: 2,
            balloonCount: 0,
            rightsBomVerified: false,
          }}
          onNavigateRoute={onNavigateRoute}
        />,
      );

      expect(screen.getByTestId("ai-pipeline-stage-rail")).toBeTruthy();
      expect(screen.getByTestId("ai-pipeline-stage-conti").className).toContain("min-h-11");
      expect(screen.getByTestId("ai-pipeline-stage-lettering").textContent).toContain("4 식자");
      expect(screen.getByTestId("ai-pipeline-next-summary").textContent).toContain("말풍선 0개");

      const handoffCta = screen.getByTestId("ai-pipeline-handoff-cta");
      expect(handoffCta.textContent).toContain("식자 공정으로 이동");
      expect(handoffCta.className).toContain("min-h-11");
      fireEvent.click(handoffCta);

      expect(onNavigateRoute).toHaveBeenCalledWith("/studio/comic");
      expect(handoffEvents).toEqual(["move-to-lettering-stage:lettering:/studio/comic"]);
      expect(studioCommandEventBus.getHudSnapshot().lastPipelineHandoff?.toStage).toBe("lettering");
    } finally {
      unsubHandoff();
    }
  });
});
