// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { ProductionCreativeReviewConsensusSuite } from "../production-hub/ProductionCreativeReviewConsensusSuite";
import { ProductionDivisionHandoffTriageSuite } from "../production-hub/ProductionDivisionHandoffTriageSuite";
import {
  DEFAULT_CUT_DRAW_OVER_PINS,
  DEFAULT_DEPARTMENT_CONSENSUS_VOTES,
  DEFAULT_VERSION_STACK_SNAPSHOTS,
  evaluateCreativeReviewConsensus,
} from "../production-hub/production-creative-review-consensus-model";
import { createProductionDemoProject } from "../production-hub/production-demo";
import { buildDivisionHandoffQueue } from "../production-hub/production-division-handoff-queue";
import {
  loadFreshIdeasBridgeEnvelope,
  resetFreshIdeasBridgeEnvelope,
} from "./fresh-ideas-spark-pace-bridge";
import {
  buildCreativeConsensusPerspectivesAndEnergy,
  buildDivisionQueueEnergyAndPerspectives,
} from "./studio-division-consensus-perspectives-energy";

describe("studio-division-consensus-perspectives-energy (Division Queue + 5-Desk Consensus)", () => {
  beforeEach(() => {
    localStorage.clear();
    resetFreshIdeasBridgeEnvelope();
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("evaluates Division Queue energy DO NOW & 5-advisor mediation without Hangul leakage in English", () => {
    const aggregate = createProductionDemoProject();
    const entries = buildDivisionHandoffQueue(aggregate, null, "2026-10-10T00:00:00.000Z");

    const koSharp = buildDivisionQueueEnergyAndPerspectives({
      entries,
      episodeLabel: "EP.12",
      lang: "ko",
      energyState: "sharp",
      specialistSwap: "security",
    });
    expect(koSharp.advisors).toHaveLength(5);
    expect(koSharp.doNowAction).not.toBeNull();

    const enAsciiEntries = entries.map((e, i) => ({
      ...e,
      task: { ...e.task, title: `Line Handoff Task ${i + 1} (PRJ-501)` },
    }));
    const enFriedDeadline = buildDivisionQueueEnergyAndPerspectives({
      entries: enAsciiEntries,
      episodeLabel: "EP.12",
      lang: "en",
      energyState: "fried",
      hardDeadlineToday: true,
      privacyMaskEnabled: true,
    });
    expect(/[가-힣]/u.test(enFriedDeadline.calibratedHandoffMemo)).toBe(false);
    expect(enFriedDeadline.calibratedHandoffMemo).toContain("[redacted-id]");
  });

  it("mediates 5-Desk Creative Consensus by Sharp vs Fried energy and 10m Master Lock starter", () => {
    const summary = evaluateCreativeReviewConsensus(
      DEFAULT_CUT_DRAW_OVER_PINS,
      DEFAULT_DEPARTMENT_CONSENSUS_VOTES,
      DEFAULT_VERSION_STACK_SNAPSHOTS,
    );
    const v3 = DEFAULT_VERSION_STACK_SNAPSHOTS[2]!;

    const friedCalm = buildCreativeConsensusPerspectivesAndEnergy({
      pins: DEFAULT_CUT_DRAW_OVER_PINS,
      votes: DEFAULT_DEPARTMENT_CONSENSUS_VOTES,
      selectedVersion: v3,
      summary,
      lang: "ko",
      energyState: "fried",
      hardDeadlineToday: false,
    });
    expect(friedCalm.doNowAction?.tier).toBe("low-drain");
    const steadyCalm = buildCreativeConsensusPerspectivesAndEnergy({
      pins: DEFAULT_CUT_DRAW_OVER_PINS,
      votes: DEFAULT_DEPARTMENT_CONSENSUS_VOTES,
      selectedVersion: v3,
      summary,
      lang: "ko",
      energyState: "steady",
      hardDeadlineToday: false,
    });
    expect(steadyCalm.doNowAction?.tier).toBe("steady-work");

    const friedDeadlineEn = buildCreativeConsensusPerspectivesAndEnergy({
      pins: DEFAULT_CUT_DRAW_OVER_PINS,
      votes: DEFAULT_DEPARTMENT_CONSENSUS_VOTES,
      selectedVersion: v3,
      summary,
      lang: "en",
      energyState: "fried",
      hardDeadlineToday: true,
    });
    expect(friedDeadlineEn.doNowAction?.tier).toBe("deep-work");
    expect(friedDeadlineEn.doNowAction?.estimatedMinutes).toBe(10);
    expect(/[가-힣]/u.test(friedDeadlineEn.calibratedConsensusMemo)).toBe(false);
  });

  it("runs DO NOW task transition, IME 229 guard, and Fresh Ideas seed in ProductionDivisionHandoffTriageSuite", async () => {
    const base = createProductionDemoProject();
    const task0 = base.tasks[0]!;
    const aggregate = {
      ...base,
      workflowProfile: null,
      tasks: [{ ...task0, title: "선화 인계 배치", status: "ready" as const, dependencyTaskIds: [] }],
    };
    const execute = vi.fn().mockResolvedValue(undefined);

    render(
      <MemoryRouter>
        <ProductionDivisionHandoffTriageSuite
          aggregate={aggregate}
          episodeId="episode-12"
          episodeLabel="12화"
          canEdit={true}
          execute={execute}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("division-energy-perspectives-toggle"));
    const sampleInput = screen.getByTestId("division-voice-sample-input");
    fireEvent.change(sampleInput, { target: { value: "선행 입력 확인 후 인계 진행합니다." } });
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.getByTestId("division-voice-custom-sample").getAttribute("aria-pressed")).toBe("false");

    fireEvent.keyDown(sampleInput, { key: "Enter" });
    expect(screen.getByTestId("division-voice-custom-sample").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("division-donow-run-btn"));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId("division-seed-btn"));
    expect(loadFreshIdeasBridgeEnvelope().paceHandoff?.handoffId).toContain("division-queue-");
  });

  it("resolves DO NOW must-fix pin and dispatches Fresh Ideas seed in ProductionCreativeReviewConsensusSuite", () => {
    render(<ProductionCreativeReviewConsensusSuite />);

    expect(screen.getAllByText(/필수 수정 핀 2건/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId("consensus-mediation-energy-toggle"));
    fireEvent.click(screen.getByTestId("consensus-energy-sharp"));
    fireEvent.click(screen.getByTestId("consensus-donow-run-btn"));

    expect(screen.getAllByText(/필수 수정 핀 1건/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId("consensus-seed-btn"));
    expect(loadFreshIdeasBridgeEnvelope().paceHandoff?.handoffId).toContain("consensus-quorum-v3");
  });
});
