// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { loadFreshIdeasBridgeEnvelope } from "@/domains/creator/public/editorial-remix-bridges";

import {
  buildGrowthFiveLensAnalysis,
  buildGrowthPaceHandoffPacket,
  GROWTH_SAMPLE_NEEDED_TAG_EN,
  GROWTH_SAMPLE_NEEDED_TAG_KO,
  mergeGrowthHypothesisWithFiveLens,
} from "./creator-growth-5lens-remix";
import { CreatorGrowthFiveLensPanel } from "./CreatorGrowthFiveLensPanel";
import { CreatorGrowthLabPage } from "./CreatorGrowthLabPage";
import type { GrowthExperiment } from "./engagement-model";
import { useEngagement } from "./engagement-store";

function makeExperiment(overrides: Partial<GrowthExperiment> = {}): GrowthExperiment {
  return {
    id: "exp-1",
    projectId: "proj-5lens",
    name: "1화 썸네일 구도 실험",
    hypothesis: "인물 시선을 정면으로 두면 상세 열기율이 올라갈 것이다.",
    primaryMetric: "open-rate",
    minimumSample: 100,
    status: "running",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    variants: [
      {
        id: "var-a",
        label: "A안",
        note: "",
        metrics: { impressions: 200, opens: 50, starts: 36, completes: 24, subscribes: 6 },
      },
      {
        id: "var-b",
        label: "B안",
        note: "",
        metrics: { impressions: 200, opens: 86, starts: 60, completes: 38, subscribes: 12 },
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  window.sessionStorage.clear();
  useEngagement.setState({
    growthExperiments: [makeExperiment()],
  });
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

describe("creator-growth-5lens-remix pure engine", () => {
  it("flags [측정 필요: 최소 표본 미달] without fabricating rates when under minimumSample", () => {
    const lowSampleExp = makeExperiment({
      id: "exp-low",
      minimumSample: 100,
      variants: [
        {
          id: "low-a",
          label: "A안",
          note: "",
          metrics: { impressions: 18, opens: 6, starts: 4, completes: 2, subscribes: 1 },
        },
        {
          id: "low-b",
          label: "B안",
          note: "",
          metrics: { impressions: 22, opens: 9, starts: 5, completes: 3, subscribes: 1 },
        },
      ],
    });

    const analysis = buildGrowthFiveLensAnalysis(lowSampleExp, "ko");
    expect(analysis.sampleSufficient).toBe(false);
    expect(analysis.lenses).toHaveLength(5);
    expect(analysis.evidenceSummary).toContain(GROWTH_SAMPLE_NEEDED_TAG_KO);
    expect(analysis.evidenceSummary).toContain("18/100");
    expect(analysis.highestRoiRecommendation).toContain(GROWTH_SAMPLE_NEEDED_TAG_KO);
    expect(analysis.recommendedLensId).toBe("practical-playbook");
    expect(analysis.lenses.map((item) => item.labelKo)).toEqual([
      "1 · 역발상",
      "2 · 현장 공감",
      "3 · 실측 근거",
      "4 · 실전 플레이북",
      "5 · 히든 디테일",
    ]);
  });

  it("cites real measured funnel rates when sample meets minimumSample and builds PaceToFreshIdeasHandoffPacket", () => {
    const exp = makeExperiment();
    const analysis = buildGrowthFiveLensAnalysis(exp, "ko");

    expect(analysis.sampleSufficient).toBe(true);
    expect(analysis.assessment.state).toBe("directional");
    expect(analysis.evidenceSummary).toContain("400");
    expect(analysis.evidenceSummary).toContain("136");
    expect(analysis.evidenceSummary).toContain("34%");
    expect(analysis.evidenceSummary).not.toContain(GROWTH_SAMPLE_NEEDED_TAG_KO);

    const pacePacket = buildGrowthPaceHandoffPacket(exp, analysis, "contrarian-take");
    expect(pacePacket.handoffId).toBe("growth-5lens-exp-1-contrarian-take");
    expect(pacePacket.recommendedCoreLensId).toBe("contrarian-take");
    expect(pacePacket.recommendedLensIndex).toBe(0);
    expect(pacePacket.sourceContentKo).toContain("1화 썸네일 구도 실험");
    expect(pacePacket.sourceContentKo).toContain("실측 집계");
  });

  it("produces 100% Hangul-free English output in en locale", () => {
    const enExp = makeExperiment({
      name: "Episode 1 Thumbnail Framing Test",
      hypothesis: "Tight close-up framing increases open rate.",
      variants: [
        {
          id: "en-a",
          label: "Variant A",
          note: "",
          metrics: { impressions: 20, opens: 5, starts: 3, completes: 1, subscribes: 0 },
        },
        {
          id: "en-b",
          label: "Variant B",
          note: "",
          metrics: { impressions: 25, opens: 8, starts: 5, completes: 3, subscribes: 1 },
        },
      ],
    });

    const analysis = buildGrowthFiveLensAnalysis(enExp, "en");
    expect(analysis.evidenceSummary).toContain(GROWTH_SAMPLE_NEEDED_TAG_EN);
    expect(analysis.evidenceSummary).not.toMatch(/[가-힣]/);
    expect(analysis.highestRoiRecommendation).not.toMatch(/[가-힣]/);
    for (const lens of analysis.lenses) {
      expect(lens.labelEn).not.toMatch(/[가-힣]/);
      expect(lens.headline).not.toMatch(/[가-힣]/);
      expect(lens.hypothesis).not.toMatch(/[가-힣]/);
      expect(lens.suggestedVariantNote).not.toMatch(/[가-힣]/);
    }

    const { container } = render(
      <CreatorGrowthFiveLensPanel
        experiment={enExp}
        locale="en"
        onApplyHypothesis={() => {}}
      />,
    );
    expect(container.textContent ?? "").not.toMatch(/[가-힣]/);
  });

  it("merges and replaces prior 5-lens hypothesis lines idempotently within 500 characters", () => {
    const first = mergeGrowthHypothesisWithFiveLens("기존 가설", "[1 · 역발상] 첫 테스트");
    expect(first).toBe("기존 가설\n[1 · 역발상] 첫 테스트");
    const replaced = mergeGrowthHypothesisWithFiveLens(first, "[3 · 실측 근거] 두 번째 테스트");
    expect(replaced).toBe("기존 가설\n[3 · 실측 근거] 두 번째 테스트");
    expect(replaced.length).toBeLessThanOrEqual(500);
  });
});

describe("CreatorGrowthLabPage 5-Lens progressive disclosure & closed-loop actions", () => {
  it("renders collapsed by default, applies hypothesis to active experiment, and publishes Pace handoff to Studio", () => {
    render(
      <MemoryRouter initialEntries={["/creator/growth?projectId=proj-5lens"]}>
        <CreatorGrowthLabPage />
      </MemoryRouter>,
    );

    const detailsEl = screen.getByTestId("growth-5lens-panel-exp-1") as HTMLDetailsElement;
    expect(detailsEl.open).toBe(false);
    expect(screen.getByTestId("growth-5lens-badge-exp-1").textContent).toContain("5개 관점");

    fireEvent.click(detailsEl.querySelector("summary")!);
    detailsEl.open = true;

    const tab01 = within(detailsEl).getByTestId("growth-5lens-tab-01");
    expect(tab01.className).toContain("min-h-11");
    fireEvent.click(tab01);

    const applyBtn = screen.getByTestId("growth-5lens-apply-hypothesis-btn-exp-1");
    expect(applyBtn.className).toContain("min-h-11");
    fireEvent.click(applyBtn);

    const updatedExperiment = useEngagement
      .getState()
      .growthExperiments.find((item) => item.id === "exp-1");
    expect(updatedExperiment?.hypothesis).toContain("[1 · 역발상]");
    expect(updatedExperiment?.variants.find((v) => v.id === "var-a")?.note).toContain("역발상 변형");
    expect(screen.getByTestId("growth-variant-note-var-a").textContent).toContain("역발상 변형");
    expect(screen.getByTestId("growth-5lens-status-exp-1").getAttribute("role")).toBe("status");

    const sendBtn = screen.getByTestId("growth-5lens-send-studio-btn-exp-1");
    expect(sendBtn.className).toContain("min-h-11");
    fireEvent.click(sendBtn);

    const envelope = loadFreshIdeasBridgeEnvelope();
    expect(envelope.paceHandoff).not.toBeNull();
    expect(envelope.paceHandoff?.handoffId).toBe("growth-5lens-exp-1-contrarian-take");
    expect(envelope.paceHandoff?.recommendedCoreLensId).toBe("contrarian-take");

    const studioLink = screen.getByTestId("growth-5lens-open-studio-link-exp-1");
    expect(studioLink.getAttribute("href")).toBe("/studio?tool=fresh-ideas");
    expect(studioLink.className).toContain("min-h-11");
  });
});
