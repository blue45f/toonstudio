// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { KoreanSpeechRegister, TargetChannelId } from "./fresh-ideas-contracts";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import {
  EXTENDED_LENS_PACK,
  applyExtendedLensSwap,
  buildExtendedLensCardById,
  generateFiveOrthogonalLenses,
  recommendExtendedLensSwap,
} from "./fresh-ideas-lenses-engine";
import { expandLensToChannelDraft } from "./fresh-ideas-channels-localization";
import {
  auditFreshIdeasQualityAndSafety,
  deidentifyInternalDraftText,
  detectKoreanRegisterDrift,
  runFreshIdeasModeCWorkflow,
} from "./fresh-ideas-quality-ecosystem";
import { buildChallengeSparkPlan, buildFreshIdeasSourceFromChallengeSpark } from "./challenge-spark-remix";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({
    kvGet: async () => null,
    kvSet: async () => undefined,
  }),
}));

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(cleanup);

const ALL_CHANNEL_IDS: readonly TargetChannelId[] = [
  "linkedin-kr",
  "x-threads",
  "shorts-reels-60s",
  "ig-carousel",
  "newsletter",
  "brunch-blog",
  "internal-1pager",
  "podcast-sheet",
  "community-debate",
  "default-dual-preview",
];

const SAMPLE_SOURCES = [
  {
    id: "src-1",
    title: "주간 3D 배경 콘티 자동화 회고",
    kind: "sheet-csv" as const,
    content:
      "웹툰 1화 오프닝 24컷 중 3D 배경 비중이 58%를 넘자 인물 선화 보정 시간이 42분에서 19분으로 단축되었으나 계약서 검토 지연 위험이 남았다.",
    url: "https://studio.local/reports/bg3d-pacing",
  },
];

describe("Fresh Ideas v2.2 — 14-lens structural parity, 30-draft register lock, pacing budget & Challenge Spark bridge", () => {
  it("equips all 9 extended lenses (06~14) with falsifiable boundaries, regulated domain notes, and dedicated 4-beat or 3-step structures", () => {
    const regulatedBundle = ingestFreshIdeasSources([
      {
        id: "fin-legal-1",
        title: "연재 정산 수익 배분 및 저작권 계약 검토",
        kind: "article",
        content:
          "공동 제작 정산 수익률 35%와 2차 저작물 라이선스 계약 조항을 변경하면 초기 정산 주기가 30일 앞당겨진다.",
      },
    ]);
    const deconstruction = deconstructFreshIdeasThesis(regulatedBundle);

    for (const spec of EXTENDED_LENS_PACK) {
      const card = buildExtendedLensCardById(spec.id, regulatedBundle, deconstruction);
      expect(card.falsifiableBoundaryKo).toBeTruthy();
      expect(card.regulatedSafetyNoteKo).toBeTruthy();
    }

    const hist = buildExtendedLensCardById("historical-parallel", regulatedBundle, deconstruction);
    const analogy = buildExtendedLensCardById("cross-domain-analogy", regulatedBundle, deconstruction);
    expect(hist.fourBeatArcKo).toHaveLength(4);
    expect(analogy.fourBeatArcKo).toHaveLength(4);

    const autopsy = buildExtendedLensCardById("failure-autopsy", regulatedBundle, deconstruction);
    const workflow = buildExtendedLensCardById("workflow-stack", regulatedBundle, deconstruction);
    expect(autopsy.playbookStepsKo).toHaveLength(3);
    expect(workflow.playbookStepsKo).toHaveLength(3);
  });

  it("maintains zero Korean register drift across all 30 channel x register combinations and respects LinkedIn KR 110-char fold budget", () => {
    const bundle = ingestFreshIdeasSources(SAMPLE_SOURCES);
    const deconstruction = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstruction);
    const registers: readonly KoreanSpeechRegister[] = ["haera", "haeyo", "hapsyo"];

    for (const register of registers) {
      for (const channelId of ALL_CHANNEL_IDS) {
        const draft = expandLensToChannelDraft(lenses[0]!, channelId, {
          registerOverride: register,
          bridgeForeignSourceToKorea: true,
        });
        const fullBody = draft.bodySectionsKo.join("\n");
        expect(detectKoreanRegisterDrift(fullBody, register)).toBe(false);
        expect(draft.pacingTelemetry.totalChars).toBeGreaterThan(20);
        if (channelId === "linkedin-kr") {
          expect(draft.pacingTelemetry.foldHookChars).toBeLessThanOrEqual(110);
          expect(draft.pacingTelemetry.withinChannelBudget).toBe(true);
        }
      }
    }
  });

  it("flags mechanical particles, register drift, and jo-unit KRW figures in quality & safety audit while preserving swapped extended lenses in Mode C", () => {
    const bundle = ingestFreshIdeasSources(SAMPLE_SOURCES);
    const deconstruction = deconstructFreshIdeasThesis(bundle);
    const core = generateFiveOrthogonalLenses(bundle, deconstruction);
    const rec = recommendExtendedLensSwap(bundle);
    const swapped = applyExtendedLensSwap(core, rec, bundle, deconstruction);

    const modeC = runFreshIdeasModeCWorkflow({
      sourceTitle: bundle.primaryTitle,
      targetPersonaKo: bundle.targetPersonaKo,
      lenses: swapped,
      primaryLensIndex: 0,
      secondaryLensIndex: 1,
      preferredChannel: "linkedin-kr",
      register: "haeyo",
    });
    expect(modeC.serializedSeries.some((ep) => ep.lensId === rec.withExtendedLensId)).toBe(true);

    const driftedAudit = auditFreshIdeasQualityAndSafety(
      swapped,
      "이 기준이(가) 현장을 바꾼다. 지금 바로 점검해요.",
      bundle.preservedUrls,
      { sourceCorpus: bundle.normalizedBodyText, expectedRegister: "haeyo" },
    );
    expect(driftedAudit.violations.some((v) => v.code === "MECHANICAL_PARTICLE")).toBe(true);
    expect(driftedAudit.violations.some((v) => v.code === "REGISTER_DRIFT")).toBe(true);

    const redacted = deidentifyInternalDraftText("연간 2조 원 규모 정산과 베타스튜디오 45억원 예산안");
    expect(redacted).not.toContain("2조");
    expect(redacted).not.toContain("45억");
  });

  it("bridges weekly 3-Cut Challenge Spark plans directly into 14-lens Fresh Ideas ingestion", () => {
    const plan = buildChallengeSparkPlan({
      challenge: {
        id: "challenge-bridge-1",
        title: "새벽 마감 직전 정전된 작업실",
        theme: "조명 1개와 무대사 1컷으로 세로 스크롤 시선 고정",
      },
      moodId: "tension",
      cameraId: "closeup-twist",
      seed: 2,
    });
    const sourceItem = buildFreshIdeasSourceFromChallengeSpark(plan);
    const bundle = ingestFreshIdeasSources([sourceItem]);
    const deconstruction = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstruction);
    expect(lenses).toHaveLength(5);
    expect(sourceItem.content).toContain("1컷 도입");
  });

  it("renders standalone falsifiable boundary in Mode A and live channel pacing telemetry badge in Mode B", () => {
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="1화 · 야간 작업실 오프닝"
        sourceSummaryKo="컷 18개 중 무대사 액션 컷이 50%를 차지해 첫 3컷 시선 정지 밀도를 재조정한다."
        sourceMetricsSummaryKo="기획 회차 6화 · 등장인물 4명"
      />,
    );

    expect(screen.getByTestId("fresh-ideas-falsifiable-boundary")).toBeTruthy();

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    expect(screen.getByTestId("fresh-ideas-mode-b-pacing-badge")).toBeTruthy();
  });
});
