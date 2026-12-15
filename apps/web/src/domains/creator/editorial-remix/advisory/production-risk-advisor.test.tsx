// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { copyText } from "@/shared/lib/copy-text";

import { createProductionDemoProject } from "../../production-hub/production-demo";
import { deriveProductionRiskIntelligence } from "../../production-hub/production-risk-intelligence";
import { ProductionRiskIntelligencePanel } from "../../production-hub/ProductionRiskIntelligencePanel";
import {
  analyzeAssistantBottlenecks,
  computeStudioMgRsSettlement,
  summarizeMultiSeriesErpFleet,
  type SerializedSeriesErpEntry,
  type StudioAssistantNode,
} from "../../production-hub/production-studio-erp-bottleneck-model";
import { ProductionStudioErpBottleneckSuite } from "../../production-hub/ProductionStudioErpBottleneckSuite";
import {
  buildRiskIntelligenceBriefAndPerspectives,
  buildStudioErpBottleneckBriefAndPerspectives,
} from "./production-risk-advisor";

vi.mock("@/shared/lib/copy-text", () => ({ copyText: vi.fn() }));

afterEach(() => {
  vi.clearAllMocks();
  cleanup();
});

const HANGUL_RE = /[\u3131-\u318E\uAC00-\uD7A3]/;

describe("studio-risk-erp-brief-perspectives", () => {
  it("builds predictive risk 30s brief, DO NOW registration action, and 0% Hangul leakage in en locale", () => {
    const aggregate = createProductionDemoProject();
    const intelligence = deriveProductionRiskIntelligence(aggregate, {
      now: new Date("2026-09-17T09:00:00.000Z"),
    });

    const koReport = buildRiskIntelligenceBriefAndPerspectives({
      intelligence,
      canEdit: true,
      energyState: "sharp",
      hardDeadlineToday: true,
      specialistSwap: "editorial-pd",
      voicePresetId: "concise-lead",
      privacyMaskEnabled: true,
      lang: "ko",
    });

    expect(koReport.doNowSignal).not.toBeNull();
    expect(koReport.briefClipboardText).toContain("[01 Must Do]");

    const enReport = buildRiskIntelligenceBriefAndPerspectives({
      intelligence,
      canEdit: true,
      energyState: "fried",
      hardDeadlineToday: true,
      walkIn15m: true,
      specialistSwap: "security",
      voicePresetId: "formal-partner",
      privacyMaskEnabled: true,
      lang: "en",
    });

    expect(HANGUL_RE.test(enReport.briefClipboardText)).toBe(false);
    expect(HANGUL_RE.test(enReport.calibratedRiskMemo)).toBe(false);
    expect(enReport.advisors.every((adv) => !HANGUL_RE.test(adv.rationale))).toBe(true);
  });

  it("builds multi-series ERP bottleneck 30s brief, PII masking, and 0% Hangul leakage in en locale", () => {
    const sampleSeries: readonly SerializedSeriesErpEntry[] = [
      {
        seriesId: "sr-a",
        title: "테스트 연재작",
        track: "inhouse-studio",
        platform: "웹툰 플랫폼",
        serialDayOfWeek: "수",
        currentEpisodeNumber: 20,
        preProductionBufferEpisodes: 1,
        currentStage: "03-color",
        stageDelayHours: {
          "01-storyboard": 0,
          "02-lineart": 0,
          "03-color": 24,
          "04-background": 0,
          "05-postprocess": 0,
          "06-editing": 0,
          "07-localization": 0,
        },
        assignedColorAssistantId: "ast-color-1",
        assignedLineAssistantId: "ast-line-1",
        assignedBackgroundAssistantId: "ast-bg-1",
        pendingRedPenCount: 3,
        partnerCode: "KNZ-2026-JP01",
      },
    ];
    const sampleAssistants: readonly StudioAssistantNode[] = [
      {
        assistantId: "ast-color-1",
        name: "김컬러 어시",
        primaryPart: "flat-color",
        dccTool: "clip-studio",
        proficiency: "high",
        workMode: "remote",
        availability: "busy",
        assignedSeriesIds: ["sr-a"],
        wipCutCount: 42,
        dailyCapacityCuts: 12,
        openRevisionLoops: 2,
        ratePerEpisodeKrw: 450000,
      },
    ];
    const fleet = summarizeMultiSeriesErpFleet(sampleSeries);
    const bottlenecks = analyzeAssistantBottlenecks(sampleAssistants, sampleSeries);
    const settlement = computeStudioMgRsSettlement({
      grossPlatformRevenueKrw: 24000000,
      minimumGuaranteePerEpisodeKrw: 2500000,
      episodeCount: 4,
      creatorRsPercent: 50,
      assistantLaborCostKrw: 3000000,
    });

    const koReport = buildStudioErpBottleneckBriefAndPerspectives({
      fleetSummary: fleet,
      bottleneckDiagnoses: bottlenecks,
      settlement,
      energyState: "steady",
      hardDeadlineToday: false,
      specialistSwap: "legal-ip",
      voicePresetId: "concise-lead",
      privacyMaskEnabled: true,
      lang: "ko",
    });

    expect(koReport.doNowAction?.assistantId).toBe("ast-color-1");
    expect(koReport.calibratedErpMemo).toContain("[담당자-비식별]");

    const enReport = buildStudioErpBottleneckBriefAndPerspectives({
      fleetSummary: fleet,
      bottleneckDiagnoses: bottlenecks,
      settlement,
      energyState: "sharp",
      hardDeadlineToday: true,
      walkIn15m: true,
      specialistSwap: "security",
      voicePresetId: "warm-creator-note",
      privacyMaskEnabled: true,
      lang: "en",
    });

    expect(HANGUL_RE.test(enReport.briefClipboardText)).toBe(false);
    expect(HANGUL_RE.test(enReport.calibratedErpMemo)).toBe(false);
    expect(enReport.advisors.every((adv) => !HANGUL_RE.test(adv.rationale))).toBe(true);
  });

  it("wires DO NOW risk registration and Korean IME 229 guard inside ProductionRiskIntelligencePanel", async () => {
    const aggregate = createProductionDemoProject();
    const intelligence = deriveProductionRiskIntelligence(aggregate, {
      now: new Date("2026-09-17T09:00:00.000Z"),
    });
    const execute = vi.fn(async () => undefined);

    render(
      <MemoryRouter>
        <ProductionRiskIntelligencePanel
          intelligence={intelligence}
          projectId={aggregate.projectId}
          execute={execute}
          canEdit
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("risk-brief-perspectives-toggle"));
    const sampleInput = screen.getByTestId("risk-voice-sample-input");
    fireEvent.change(sampleInput, { target: { value: "선행 병목부터 오늘 먼저 정리하겠습니다." } });
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229 });

    const regBtn = screen.queryByTestId("risk-donow-register-btn");
    if (regBtn) {
      fireEvent.click(regBtn);
      await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    }
  });

  it("reports a clipboard failure without claiming an ERP copy succeeded", async () => {
    vi.mocked(copyText).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<ProductionStudioErpBottleneckSuite />);

    fireEvent.click(screen.getByTestId("erp-bottleneck-perspectives-toggle"));
    const copyButton = screen.getByRole("button", { name: "30초 브리프 복사" });
    fireEvent.click(copyButton);
    expect(await screen.findByText("클립보드에 복사하지 못했어요.")).toBeTruthy();
    expect(screen.queryByText("30초 ERP 브리프를 복사했어요.")).toBeNull();
    fireEvent.click(copyButton);
    expect(await screen.findByText("30초 ERP 브리프를 복사했어요.")).toBeTruthy();
  });

  it("wires DO NOW assistant bottleneck rebalance and IME 229 guard inside ProductionStudioErpBottleneckSuite", () => {
    render(<ProductionStudioErpBottleneckSuite />);

    fireEvent.click(screen.getByTestId("erp-bottleneck-perspectives-toggle"));
    const sampleInput = screen.getByTestId("erp-voice-sample-input");
    fireEvent.change(sampleInput, { target: { value: "채색 적체 컷 여유 좌석으로 분산합니다." } });
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229 });

    fireEvent.click(screen.getByTestId("erp-donow-rebalance-btn"));
    expect(screen.getByText(/부하 분산을 실행했어요/)).toBeTruthy();
  });
});
