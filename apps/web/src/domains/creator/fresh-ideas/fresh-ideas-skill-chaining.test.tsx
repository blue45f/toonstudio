// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import { buildMeetingPrepBrief } from "./fresh-ideas-meeting-prep-engine";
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

describe("4-Skill Chaining Engines (Perspectives · Energy · Voice Card · Meeting Prep)", () => {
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

  it("builds 30-second meeting prep brief with <15m walk-in escape hatch, domain lenses, and privacy masking", () => {
    const lenses = buildSampleLenses();
    const standardBrief = buildMeetingPrepBrief({
      sourceTitle: "알파고객사 70컷 3D 검수 싱크",
      lens: lenses[0]!,
      syncType: "partner-ip-pitch",
      horizon: "standard-30m",
      customCommitmentKo: "1,500,000원 예산안 및 샘플 3컷 공유",
      preservedUrls: ["https://studio.local/spec-v2"],
      privacyMaskEnabled: true,
    });

    expect(standardBrief.walkInEscapeHatchActive).toBe(false);
    expect(standardBrief.mustDoItemsKo.length).toBeGreaterThanOrEqual(2);
    expect(standardBrief.headerLineKo).toContain("국내 중견 파트너사");
    expect(standardBrief.mustDoItemsKo[0]).not.toContain("1,500,000원");
    expect(standardBrief.mustKnowItemsKo.some((item) => item.includes("https://studio.local/spec-v2"))).toBe(true);
    expect(standardBrief.openingMoveKo).toContain("권리 귀속 기준선");

    const walkInBrief = buildMeetingPrepBrief({
      sourceTitle: "주간 마감 긴급 싱크",
      lens: lenses[0]!,
      syncType: "episode-deadline",
      horizon: "walk-in-15m",
      customCommitmentKo: "배경 선굵기 기준표 확정",
    });

    expect(walkInBrief.walkInEscapeHatchActive).toBe(true);
    expect(walkInBrief.mustDoItemsKo).toHaveLength(1);
    expect(walkInBrief.mustDoItemsKo[0]).toContain("입실 직전 구두 답변 1건");
  });
});

describe("FreshIdeasSkillChainingWorkbench Mode C 4-Skill UI Integration", () => {
  it("switches across Perspectives, Voice Card, @prep-for-meetings handoff, and Energy (DO NOW -> Mode B) with Korean IME guard", () => {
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
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(within(workbench).getByTestId("fresh-ideas-voice-card-snapshot").textContent).toContain(
      "담백한 스튜디오 리드 메모 프리셋",
    );
    fireEvent.keyDown(sampleInput, { key: "Enter", keyCode: 13, isComposing: false });
    expect(within(workbench).getByTestId("fresh-ideas-voice-card-snapshot").textContent).toContain("합쇼체");

    // Clicking @prep-for-meetings handoff button automatically activates the live 30s Meeting Prep tab
    fireEvent.click(screen.getByTestId("fresh-ideas-handoff-prep-for-meetings"));
    expect(within(workbench).getByTestId("fresh-ideas-meeting-panel")).toBeTruthy();

    const commitInput = within(workbench).getByTestId("fresh-ideas-meeting-commitment-input");
    fireEvent.change(commitInput, {
      target: { value: "3D 배경 선굵기 샘플 3컷 먼저 공유" },
    });
    // Korean IME composing Enter (229) must not commit
    fireEvent.keyDown(commitInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(within(workbench).getByTestId("fresh-ideas-meeting-must-do").textContent).not.toContain(
      "3D 배경 선굵기 샘플 3컷 먼저 공유",
    );
    // Clean Enter commits user obligation & <15m walk-in compresses Must Do
    fireEvent.keyDown(commitInput, { key: "Enter", keyCode: 13, isComposing: false });
    expect(within(workbench).getByTestId("fresh-ideas-meeting-must-do").textContent).toContain(
      "3D 배경 선굵기 샘플 3컷 먼저 공유",
    );
    fireEvent.click(within(workbench).getByTestId("fresh-ideas-meeting-walkin-toggle"));
    expect(within(workbench).getByTestId("fresh-ideas-meeting-must-do").textContent).toContain(
      "입실 직전 구두 답변 1건",
    );

    // Outbound chain from Meeting Prep -> Perspectives tab -> Energy tab -> Mode B
    fireEvent.click(within(workbench).getByTestId("fresh-ideas-meeting-chain-perspectives-btn"));
    expect(within(workbench).getByTestId("fresh-ideas-perspectives-panel")).toBeTruthy();

    fireEvent.click(within(workbench).getByTestId("fresh-ideas-chain-tab-energy"));
    fireEvent.click(within(workbench).getByTestId("fresh-ideas-energy-state-fried"));
    fireEvent.click(within(workbench).getByTestId("fresh-ideas-energy-deadline-toggle"));
    expect(within(workbench).getByTestId("fresh-ideas-energy-micro-starter").textContent).toContain("10분 첫 단계");

    fireEvent.click(within(workbench).getByTestId("fresh-ideas-energy-start-donow-btn"));
    expect(screen.getByTestId("fresh-ideas-mode-b-panel")).toBeTruthy();
  });

  it("supports creator chronotype peak windows and stateful Advisory -> Meeting -> Voice -> Energy relay", () => {
    const lenses = buildSampleLenses();
    const nightTriage = triageSeedsByEnergyBandwidth({
      bandwidth: "steady",
      hardDeadlineToday: false,
      lenses,
      chronotype: "night",
    });
    expect(nightTriage.chronotypeWindowLabelKo).toContain("21:00~23:30");

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="침수 도서관 시즌1 판권 피칭"
        sourceSummaryKo="주간 70컷 완결 지표를 바탕으로 애니메이션 옵션 범위와 파일럿 기준선을 합의한다."
      />,
    );

    fireEvent.click(screen.getByText(/Mode C · 결합/));
    const workbench = screen.getByTestId("fresh-ideas-skill-chaining-workbench");

    fireEvent.click(within(workbench).getByTestId("fresh-ideas-relay-perspectives-to-meeting-btn"));
    expect(within(workbench).getByTestId("fresh-ideas-meeting-relayed-advisory-badge")).toBeTruthy();

    fireEvent.click(within(workbench).getByTestId("fresh-ideas-meeting-chain-voice-btn"));
    expect(within(workbench).getByTestId("fresh-ideas-voice-relayed-meeting-badge")).toBeTruthy();
    expect(within(workbench).getByTestId("fresh-ideas-voice-draft-output").textContent).toContain("[사전 안건 공유]");
    expect(within(workbench).getByTestId("fresh-ideas-voice-card-snapshot").textContent).toContain("도입 습관:");
  });
});
