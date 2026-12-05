// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  evaluateCrewWorkloadAndContractMatrix,
  INITIAL_CREW_SEAT_CONTRACT_RECORDS,
  rebalanceOverloadedInkingCuts,
} from "../production-hub/production-crew-workload-contract-matrix-model";
import { ProductionCrewWorkloadContractMatrixSuite } from "../production-hub/ProductionCrewWorkloadContractMatrixSuite";
import { evaluateEpisodeCutDependencyCriticalPath } from "../production-hub/production-cut-dependency-time-estimator-model";
import { ProductionCutDependencyTimeEstimatorSuite } from "../production-hub/ProductionCutDependencyTimeEstimatorSuite";
import {
  buildCrewWorkloadEnergyAndPerspectives,
  buildCutDependencyPerspectivesAndBrief,
} from "./studio-crew-cutdep-energy-perspectives";

afterEach(() => {
  cleanup();
});

const HANGUL_RE = /[\u3131-\u318E\uAC00-\uD7A3]/;

describe("studio-crew-cutdep-energy-perspectives", () => {
  it("builds crew capacity & contract DO NOW actions, PII masking, and 0% Hangul leakage in en locale", () => {
    const summary = evaluateCrewWorkloadAndContractMatrix(INITIAL_CREW_SEAT_CONTRACT_RECORDS);
    const koReport = buildCrewWorkloadEnergyAndPerspectives({
      records: INITIAL_CREW_SEAT_CONTRACT_RECORDS,
      summary,
      energyState: "steady",
      hardDeadlineToday: false,
      specialistSwap: "legal-ip",
      voicePresetId: "warm-creator-note",
      privacyMaskEnabled: true,
      lang: "ko",
    });

    expect(koReport.overloadedSeatCount).toBe(1);
    expect(koReport.freshIdeasPaceSeed.bottleneckStageId).toBe("ink");
    expect(koReport.unsignedContractCount).toBe(1);
    expect(koReport.doNowAction?.kind).toBe("rebalance-cuts");
    expect(koReport.calibratedCrewMemo).toContain("[담당자-비식별]");

    const healthyRecords = rebalanceOverloadedInkingCuts(INITIAL_CREW_SEAT_CONTRACT_RECORDS, 8).map((s) => ({
      ...s,
      standardContractSigned: true,
    }));
    const healthySummary = evaluateCrewWorkloadAndContractMatrix(healthyRecords);
    const enReport = buildCrewWorkloadEnergyAndPerspectives({
      records: healthyRecords,
      summary: healthySummary,
      energyState: "sharp",
      hardDeadlineToday: true,
      walkIn15m: true,
      specialistSwap: "security",
      voicePresetId: "formal-partner",
      privacyMaskEnabled: true,
      lang: "en",
    });

    expect(enReport.readinessScore).toBe(100);
    expect(enReport.doNowAction).toBeNull();
    expect(HANGUL_RE.test(enReport.briefClipboardText)).toBe(false);
    expect(HANGUL_RE.test(enReport.calibratedCrewMemo)).toBe(false);
    expect(enReport.advisors.every((adv) => !HANGUL_RE.test(adv.rationale))).toBe(true);
  });

  it("builds 6-stage DAG critical-path recovery adjustment and 0% Hangul leakage in en locale", () => {
    const overrunInput = {
      targetCutCount: 95,
      actionCutRatioPercent: 50,
      bg3dCutRatioPercent: 45,
      parallelInkingAssistants: 1 as const,
      weeklyDeadlineBudgetHours: 80,
    };
    const overrunDag = evaluateEpisodeCutDependencyCriticalPath(overrunInput);
    const koReport = buildCutDependencyPerspectivesAndBrief({
      input: overrunInput,
      report: overrunDag,
      energyState: "fried",
      hardDeadlineToday: true,
      specialistSwap: "editorial-pd",
      voicePresetId: "concise-lead",
      lang: "ko",
    });

    expect(koReport.deadlineRiskLevel).toBe("overrun");
    expect(koReport.freshIdeasPaceSeed.bottleneckStageId).toBe(overrunDag.bottleneckNodeId === "bg-3d-layout" ? "bg3d" : "ink");
    expect(koReport.doNowAction?.kind).toBe("scale-inking-crew");
    expect(koReport.doNowAction?.savedHours).toBeGreaterThan(0);

    const enReport = buildCutDependencyPerspectivesAndBrief({
      input: overrunInput,
      report: overrunDag,
      energyState: "steady",
      hardDeadlineToday: false,
      walkIn15m: true,
      specialistSwap: "legal-ip",
      voicePresetId: "warm-creator-note",
      lang: "en",
    });

    expect(HANGUL_RE.test(enReport.briefClipboardText)).toBe(false);
    expect(HANGUL_RE.test(enReport.calibratedScheduleMemo)).toBe(false);
    expect(enReport.advisors.every((adv) => !HANGUL_RE.test(adv.rationale))).toBe(true);
  });

  it("wires DO NOW rebalance + contract sign-off and IME 229 guard inside ProductionCrewWorkloadContractMatrixSuite", () => {
    render(<ProductionCrewWorkloadContractMatrixSuite />);
    expect(screen.getByTestId("crew-overloaded-count").textContent).toBe("1");

    fireEvent.click(screen.getByTestId("crew-energy-perspectives-toggle"));
    const sampleInput = screen.getByTestId("crew-voice-sample-input");
    fireEvent.change(sampleInput, { target: { value: "이번 화 무리 없이 분담해서 진행해요." } });
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229 });

    // First DO NOW rebalances 8 overloaded cuts
    fireEvent.click(screen.getByTestId("crew-donow-run-btn"));
    expect(screen.getByTestId("crew-overloaded-count").textContent).toBe("0");

    // Second DO NOW signs the remaining unsigned standard contract
    fireEvent.click(screen.getByTestId("crew-donow-run-btn"));
    expect(screen.getByTestId("crew-compliant-count").textContent).toBe("5/5");
  });

  it("wires DO NOW schedule recovery and IME 229 guard inside ProductionCutDependencyTimeEstimatorSuite", () => {
    render(<ProductionCutDependencyTimeEstimatorSuite defaultTargetCuts={95} />);
    const beforeHours = Number.parseInt(
      screen.getByTestId("dag-critical-path-hours").textContent ?? "0",
      10,
    );

    fireEvent.click(screen.getByTestId("cutdep-perspectives-brief-toggle"));
    const sampleInput = screen.getByTestId("cutdep-voice-sample-input");
    fireEvent.change(sampleInput, { target: { value: "콘티 확정 직후 배경·선화 동시 착수합니다." } });
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229 });

    fireEvent.click(screen.getByTestId("cutdep-donow-apply-btn"));
    const afterHours = Number.parseInt(
      screen.getByTestId("dag-critical-path-hours").textContent ?? "0",
      10,
    );
    expect(afterHours).toBeLessThan(beforeHours);
  });
});
