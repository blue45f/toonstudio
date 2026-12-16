// @vitest-environment jsdom

import type { ProductionTaskBriefBlock } from "@toonstudio/contracts/production";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { ProductionMyReviewTriageSection } from "../../production-hub/ProductionMyReviewTriageSection";
import { ProductionTaskBriefEditor } from "../../production-hub/ProductionTaskBriefEditor";
import { createProductionDemoProject } from "../../production-hub/production-demo";
import type { MyReviewTriageItem } from "../../production-hub/production-my-review-triage-model";
import {
  loadFreshIdeasBridgeEnvelope,
  resetFreshIdeasBridgeEnvelope,
} from "../pacing/spark-pace-motion-bridge";
import {
  buildMyReviewTriageEnergyAndBrief,
  evaluateTaskBriefEnergyAndVoice,
} from "./task-triage-brief";

function createSampleTriageItems(): readonly MyReviewTriageItem[] {
  return [
    {
      id: "triage-overdue-changes",
      projectId: "proj-1",
      projectTitle: "Sample Webtoon",
      episodeId: "ep-12",
      episodeLabel: "EP.12",
      status: "changes-requested",
      title: "Action pose redraw",
      detail: "Check PRJ-9912 rim light",
      cutId: "cut-12-004",
      cutLabel: "Cut 04",
      taskId: "task-1",
      submissionId: "sub-1",
      revisionId: "rev-1",
      revisionNumber: 2,
      primaryAssigneeId: "a-1",
      primaryAssigneeLabel: "Alex",
      assigneeIds: ["a-1"],
      dueAt: "2026-10-01T00:00:00.000Z",
      dueDeltaHours: -6,
    },
    {
      id: "triage-awaiting",
      projectId: "proj-1",
      projectTitle: "Sample Webtoon",
      episodeId: "ep-12",
      episodeLabel: "EP.12",
      status: "awaiting-approval",
      title: "Final balloon margin",
      detail: "Ready for final sign-off",
      cutId: "cut-12-009",
      cutLabel: "Cut 09",
      taskId: "task-2",
      submissionId: "sub-2",
      revisionId: "rev-2",
      revisionNumber: 1,
      primaryAssigneeId: "a-2",
      primaryAssigneeLabel: "Casey",
      assigneeIds: ["a-2"],
      dueAt: "2026-10-05T00:00:00.000Z",
      dueDeltaHours: 48,
    },
  ];
}

function StatefulBriefHarness({
  initialBlocks,
}: {
  readonly initialBlocks: readonly ProductionTaskBriefBlock[];
}) {
  const [blocks, setBlocks] = useState<readonly ProductionTaskBriefBlock[]>(initialBlocks);
  return <ProductionTaskBriefEditor blocks={blocks} onChange={setBlocks} />;
}

describe("studio-triage-taskbrief-energy-voice (My Review Triage + Task Brief Editor)", () => {
  beforeEach(() => {
    localStorage.clear();
    resetFreshIdeasBridgeEnvelope();
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
  });

  it("routes My Review Triage items by Sharp vs Fried energy, Deadline 10m starter, and 0% Hangul in English", () => {
    const items = createSampleTriageItems();

    const sharp = buildMyReviewTriageEnergyAndBrief({
      items,
      allCount: 4,
      myCount: 1,
      lang: "ko",
      energyState: "sharp",
    });
    expect(sharp.doNowEntry?.item.id).toBe("triage-overdue-changes");

    const friedCalm = buildMyReviewTriageEnergyAndBrief({
      items,
      allCount: 4,
      myCount: 1,
      lang: "ko",
      energyState: "fried",
      hardDeadlineToday: false,
    });
    expect(friedCalm.doNowEntry?.item.id).toBe("triage-awaiting");
    expect(friedCalm.deferredEntries.length).toBe(1);

    const friedDeadlineEn = buildMyReviewTriageEnergyAndBrief({
      items,
      allCount: 4,
      myCount: 1,
      lang: "en",
      energyState: "fried",
      hardDeadlineToday: true,
      walkIn15m: true,
      privacyMaskEnabled: true,
    });
    expect(friedDeadlineEn.doNowEntry?.item.id).toBe("triage-overdue-changes");
    expect(friedDeadlineEn.doNowEntry?.estimatedMinutes).toBe(10);
    expect(/[가-힣]/u.test(friedDeadlineEn.clipboardText)).toBe(false);
  });

  it("detects vague task brief instructions, replaces them with reference criteria, and generates starter blocks when empty", () => {
    const vagueBlocks: readonly ProductionTaskBriefBlock[] = [
      {
        id: "b-1",
        kind: "paragraph",
        text: "배경 조명은 적당히 넣고 캐릭터 명암도 느낌 있게 알아서 잡아 주세요.",
      },
    ];
    const report = evaluateTaskBriefEnergyAndVoice({
      blocks: vagueBlocks,
      lang: "ko",
      energyState: "fried",
      hardDeadlineToday: true,
      voicePresetId: "formal-partner",
    });
    expect(report.ambiguousTermCount).toBe(3);
    expect(report.againstCount).toBeGreaterThanOrEqual(1);
    expect(report.calibratedBlocks[0]?.text).not.toContain("적당히");
    expect(report.calibratedBlocks[0]?.text).toContain("지정 레퍼런스 기준에 맞춰");

    const emptyEn = evaluateTaskBriefEnergyAndVoice({
      blocks: [],
      lang: "en",
      energyState: "sharp",
    });
    expect(emptyEn.calibratedBlocks).toHaveLength(3);
    expect(/[가-힣]/u.test(emptyEn.calibratedClipboardText)).toBe(false);
  });

  it("integrates DO NOW cut deep-link, IME 229 guard, and Fresh Ideas seed inside ProductionMyReviewTriageSection", () => {
    const aggregate = createProductionDemoProject();
    render(
      <MemoryRouter initialEntries={["/production/projects/sample/review?reviewStatus=changes-requested"]}>
        <ProductionMyReviewTriageSection aggregates={[aggregate]} roleLens="story" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("my-review-energy-brief-toggle"));
    fireEvent.click(screen.getByTestId("my-review-energy-fried"));
    fireEvent.click(screen.getByTestId("my-review-deadline-toggle"));

    const doNowLink = screen.getByTestId("my-review-donow-link");
    expect(doNowLink.getAttribute("href")).toContain("reviewStatus=changes-requested");

    const commitInput = screen.getByTestId("my-review-commitment-input");
    fireEvent.change(commitInput, { target: { value: "선화 수정 컷 우선 확정" } });
    fireEvent.keyDown(commitInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.queryByText(/\[사전 약속\] 선화 수정 컷 우선 확정/)).toBeNull();

    fireEvent.keyDown(commitInput, { key: "Enter" });
    expect(screen.getByText(/\[사전 약속\] 선화 수정 컷 우선 확정/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("my-review-seed-btn"));
    expect(loadFreshIdeasBridgeEnvelope().paceHandoff?.handoffId).toContain("my-review-triage-");
  });

  it("inserts 10m micro-starter checklist block and applies voice polish inside ProductionTaskBriefEditor", () => {
    render(
      <StatefulBriefHarness
        initialBlocks={[
          {
            id: "blk-1",
            kind: "paragraph",
            text: "선화 두께는 적당히 정리해 주세요.",
          },
        ]}
      />,
    );

    fireEvent.click(screen.getByTestId("task-brief-energy-voice-toggle"));
    fireEvent.click(screen.getByTestId("task-brief-energy-fried"));
    fireEvent.click(screen.getByTestId("task-brief-insert-starter-btn"));

    const firstCheck = screen.getByLabelText("1번 체크 항목") as HTMLTextAreaElement;
    expect(firstCheck.value).toContain("[10분 첫 단계]");

    const sampleInput = screen.getByTestId("task-brief-voice-sample-input");
    fireEvent.change(sampleInput, { target: { value: "레이어 분리 기준부터 명확히 전달드립니다." } });
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.getByTestId("task-brief-voice-custom-sample").getAttribute("aria-pressed")).toBe("false");

    fireEvent.keyDown(sampleInput, { key: "Enter" });
    expect(screen.getByTestId("task-brief-voice-custom-sample").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("task-brief-apply-voice-btn"));
    const secondBody = screen.getByLabelText("2번 본문") as HTMLTextAreaElement;
    expect(secondBody.value).not.toContain("적당히");
    expect(secondBody.value).toContain("지정 레퍼런스 기준에 맞춰");
  });
});
