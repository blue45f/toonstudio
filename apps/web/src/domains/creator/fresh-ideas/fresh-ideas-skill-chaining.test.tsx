// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import {
  calibratePersonalVoiceDraft,
  evaluateAdvisoryPanelReview,
  triageSeedsByEnergyBandwidth,
} from "./fresh-ideas-skill-chaining-engine";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

const { database } = vi.hoisted(() => {
  let value: string | null = null;
  return {
    database: {
      kvGet: vi.fn(async () => value),
      kvSet: vi.fn(async (_namespace: string, _key: string, raw: string) => {
        value = raw;
      }),
      reset: () => {
        value = null;
      },
    },
  };
});

vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

beforeEach(() => {
  window.localStorage.clear();
  database.reset();
});

afterEach(() => {
  cleanup();
});

function buildSampleLenses() {
  const bundle = ingestFreshIdeasSources([
    {
      id: "sample-1",
      kind: "article",
      title: "주간 65컷 연재 검수 자동화 메모",
      content:
        "배경 3D 스냅샷과 말풍선 식자 검수를 분리하지 않으면 마감 직전 수정 루프가 3배로 늘어난다. 컷당 평균 재작업 시간을 18분에서 6분으로 줄여야 한다.",
    },
  ]);
  const deconstruction = deconstructFreshIdeasThesis(bundle);
  return generateFiveOrthogonalLenses(bundle, deconstruction, {
    contrarianMode: "priority-inversion",
  });
}

describe("3-Skill Chaining Engines (Perspectives · Energy · Voice Card)", () => {
  it("evaluates 5-advisor vote split, Skeptic rebuttal, specialist swaps, and quantitative flip threshold", () => {
    const lenses = buildSampleLenses();
    const baseReview = evaluateAdvisoryPanelReview({
      lens: lenses[0]!,
      specialistSwap: "none",
    });

    expect(baseReview.advisors).toHaveLength(5);
    expect(baseReview.forCount + baseReview.conditionalCount + baseReview.againstCount).toBe(5);
    expect(baseReview.advisors[1]?.roleId).toBe("skeptic");
    expect(baseReview.advisors[1]?.rationaleKo).toContain("Visionary");
    expect(baseReview.decisionFlipThresholdKo).toContain("90분");
    expect(baseReview.regulatedDisclaimerKo).toContain("법률·세무·투자·의료 자문이 아닙니다");

    const legalSwap = evaluateAdvisoryPanelReview({
      lens: lenses[0]!,
      specialistSwap: "legal-ip",
    });
    expect(legalSwap.advisors[2]?.roleId).toBe("legal-ip");
    expect(legalSwap.mostWeightedLensKo).toContain("IP·저작권 자문");

    const securitySwap = evaluateAdvisoryPanelReview({
      lens: lenses[0]!,
      specialistSwap: "security",
    });
    expect(securitySwap.advisors[2]?.roleId).toBe("security");
    expect(securitySwap.faultLineRebuttalKo).toContain("보안·프라이버시");
  });

  it("triages seeds by cognitive bandwidth and applies 10-minute micro-starter on Fried + Hard Deadline", () => {
    const lenses = buildSampleLenses();

    const sharp = triageSeedsByEnergyBandwidth({
      bandwidth: "sharp",
      hardDeadlineToday: false,
      lenses,
    });
    expect(sharp.doNow.tier).toBe("deep-work");
    expect(sharp.hardDeadlineOverrideActive).toBe(false);

    const fried = triageSeedsByEnergyBandwidth({
      bandwidth: "fried",
      hardDeadlineToday: false,
      lenses,
    });
    expect(fried.doNow.tier).toBe("low-drain");
    expect(fried.doNow.microStarterStepKo).toBeUndefined();

    const friedUrgent = triageSeedsByEnergyBandwidth({
      bandwidth: "fried",
      hardDeadlineToday: true,
      lenses,
    });
    expect(friedUrgent.hardDeadlineOverrideActive).toBe(true);
    expect(friedUrgent.doNow.tier).toBe("deep-work");
    expect(friedUrgent.doNow.microStarterStepKo).toContain("10분 첫 단계");
  });

  it("extracts Korean speech register from pasted writing sample and strips AI stock cliches", () => {
    const calibrated = calibratePersonalVoiceDraft({
      presetId: "custom-sample",
      customSampleKo: "이번 주 배경 에셋 검수 기준을 먼저 공유드립니다. 마감 일정 준수를 부탁드립니다.",
      baseHeadlineKo: "검수 기준선 재설계",
      baseBodyKo: "오늘날 급변하는 환경에서 단순한 도구가 아니라 재작업을 줄여요! 확인이 필요해요!",
    });

    expect(calibrated.voiceCard.presetId).toBe("custom-sample");
    expect(calibrated.voiceCard.register).toBe("hapsyo");
    expect(calibrated.rewrittenDraftKo).not.toContain("오늘날 급변하는");
    expect(calibrated.rewrittenDraftKo).not.toContain("단순한 도구가 아니라");
    expect(calibrated.rewrittenDraftKo).toContain("줄입니다.");
    expect(calibrated.rewrittenDraftKo).toContain("확인이 필요합니다.");
  });
});

describe("FreshIdeasSkillChainingWorkbench Mode C UI Integration", () => {
  it("switches across Perspectives, Energy (DO NOW -> Mode B), and Voice Card with Korean IME composition guard", () => {
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="주간 70컷 3D 배경 검수 자동화"
        sourceSummaryKo="주간 70컷 중 45%를 3D 배경으로 처리하며 선굵기 락인으로 검수 반려율을 줄인다."
        sourceMetricsSummaryKo="주당 19.9시간 절감 · 반려율 62% 감소"
      />,
    );

    fireEvent.click(screen.getByText(/Mode C · 결합/));

    const workbench = screen.getByTestId("fresh-ideas-skill-chaining-workbench");
    expect(within(workbench).getByTestId("fresh-ideas-perspectives-panel")).toBeTruthy();
    expect(within(workbench).getByTestId("fresh-ideas-advisor-03").textContent).toContain("Visionary");

    fireEvent.click(within(workbench).getByTestId("fresh-ideas-specialist-legal-ip"));
    expect(within(workbench).getByTestId("fresh-ideas-advisor-03").textContent).toContain("IP·저작권 자문");

    // Switch to Voice Card tab & verify Korean IME composition guard (keyCode 229)
    fireEvent.click(within(workbench).getByTestId("fresh-ideas-chain-tab-voice"));
    const sampleInput = within(workbench).getByTestId("fresh-ideas-voice-sample-input");
    fireEvent.change(sampleInput, {
      target: { value: "검수 항목부터 먼저 정리합니다. 일정 지연 없이 공유드립니다." },
    });

    // Composing Enter (229) must NOT commit custom sample
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(within(workbench).getByTestId("fresh-ideas-voice-card-snapshot").textContent).toContain(
      "담백한 스튜디오 리드 메모 프리셋",
    );

    // Clean Enter commits custom sample and locks hapsyo register
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 13, isComposing: false });
    expect(within(workbench).getByTestId("fresh-ideas-voice-card-snapshot").textContent).toContain(
      "직접 입력한 본인 문체 샘플",
    );
    expect(within(workbench).getByTestId("fresh-ideas-voice-card-snapshot").textContent).toContain("합쇼체");

    // Switch to Energy tab, activate Fried + Hard Deadline, then jump to Mode B
    fireEvent.click(within(workbench).getByTestId("fresh-ideas-chain-tab-energy"));
    fireEvent.click(within(workbench).getByTestId("fresh-ideas-energy-state-fried"));
    fireEvent.click(within(workbench).getByTestId("fresh-ideas-energy-deadline-toggle"));
    expect(within(workbench).getByTestId("fresh-ideas-energy-micro-starter").textContent).toContain("10분 첫 단계");

    fireEvent.click(within(workbench).getByTestId("fresh-ideas-energy-start-donow-btn"));
    expect(screen.getByTestId("fresh-ideas-mode-b-panel")).toBeTruthy();
  });
});
