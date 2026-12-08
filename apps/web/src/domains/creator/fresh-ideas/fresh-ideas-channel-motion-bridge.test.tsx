// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MotionWebtoonEditor } from "../motion-webtoon/MotionWebtoonEditor";
import { validateMotionEpisode, type MotionEpisode } from "../motion-webtoon/motion-webtoon-model";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";
import { expandLensToChannelDraft } from "./fresh-ideas-channels-localization";
import {
  buildMotionEpisodeFromChannelDraft,
  buildMotionToFreshIdeasHandoff,
  stageMotionEpisodeToFreshIdeas,
  stagePendingMotionChannelSeed,
} from "./fresh-ideas-channel-motion-bridge";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
} from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import { resetFreshIdeasBridgeEnvelope } from "./fresh-ideas-spark-pace-bridge";
import { buildMotionWebtoonEpisodeTelemetrySource } from "./fresh-ideas-studio-host-telemetry";
import { clearPendingMotionTimelineSeed, peekPendingMotionTimelineSeed } from "./fresh-ideas-timeline-audio-bridge";

vi.mock("../studio-local-database-runtime", () => {
  const mem = new Map<string, string>();
  return {
    acquireStudioLocalDatabase: async () => ({
      kvGet: async (ns: string, key: string) => mem.get(`${ns}:${key}`) ?? null,
      kvSet: async (ns: string, key: string, raw: string) => {
        mem.set(`${ns}:${key}`, raw);
      },
    }),
    retryFailedStudioLocalDatabaseOpen: async () => {},
  };
});

function createTestLens() {
  const bundle = ingestFreshIdeasSources([
    {
      id: "src-1",
      kind: "article",
      title: "주간 마감 병목과 3D 콘티 표준화",
      content:
        "3D 배경과 캐릭터 배치는 속도를 38% 높이지만 검수 기준선이 없으면 말풍선 수정과 카메라 재작업이 2.4배 늘어난다.",
    },
  ]);
  const decon = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, decon);
  const lens = lenses[0];
  if (!lens) throw new Error("Missing test lens");
  return lens;
}

function createSampleMotionEpisode(overrides?: Partial<MotionEpisode>): MotionEpisode {
  return {
    id: "ep-bidirectional-1",
    titleKo: "황녀의 그림자 계약 1화",
    titleEn: "Shadow Contract Ep 1",
    characters: [
      { id: "c-1", nameKo: "황녀 세라", nameEn: "Princess Sera", presetId: "dramatic" },
      { id: "c-2", nameKo: "기사 카일", nameEn: "Knight Kyle", presetId: "artisan" },
    ],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "data:image/png;base64,AAA",
        altKo: "컷 1",
        altEn: "Cut 1",
        direction: {
          cameraMove: "zoom-in",
          durationSeconds: 5,
          intensity: 0.65,
          easing: "ease-out-cubic",
          focusStart: { x: 0.32, y: 0.44 },
          focusEnd: { x: 0.68, y: 0.38 },
        },
        transitionIn: "fade",
        bgm: { sceneMood: "tension", crossfadeSeconds: 2, duckingDb: -6 },
        dialogues: [
          {
            id: "d-1",
            text: "[긴장]오늘 밤 성문이 닫히면 계약은 되돌릴 수 없어요.[/긴장]",
            characterId: "c-1",
            startOffsetSeconds: 0.5,
          },
        ],
        sfxCues: [{ kind: "heartbeat", atSeconds: 0.2 }],
      },
      {
        id: "cut-2",
        imageUrl: "data:image/png;base64,AAA",
        altKo: "컷 2",
        altEn: "Cut 2",
        direction: {
          cameraMove: "pan-up",
          durationSeconds: 6,
          intensity: 0.7,
          easing: "ease-in-out",
        },
        transitionIn: "flash",
        bgm: { sceneMood: "battle", crossfadeSeconds: 1.5, duckingDb: -6 },
        dialogues: [
          {
            id: "d-2",
            text: "검을 뽑은 이상 끝까지 호위하겠습니다!",
            characterId: "c-2",
            startOffsetSeconds: 0.6,
          },
        ],
      },
    ],
    ...overrides,
  };
}

function createOver60MotionEpisode(): MotionEpisode {
  const episode = createSampleMotionEpisode();
  const firstCut = episode.cuts[0];
  if (!firstCut) throw new Error("Missing test cut");
  return {
    ...episode,
    id: "ep-over-60",
    cuts: Array.from({ length: 4 }, (_, idx) => ({
      ...firstCut,
      id: `long-cut-${idx + 1}`,
      direction: { ...firstCut.direction, durationSeconds: 20 },
    })),
  };
}

describe("360° bidirectional @generate-fresh-ideas Mode B ⇄ motion-webtoon bridge", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    clearPendingMotionTimelineSeed();
    resetFreshIdeasBridgeEnvelope();
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
    clearPendingMotionTimelineSeed();
    resetFreshIdeasBridgeEnvelope();
    useI18n.setState({ lang: "ko" });
  });

  it("converts podcast-sheet, shorts-reels-60s, and ig-carousel drafts into valid, shot-choreographed MotionEpisodes", () => {
    const lens = createTestLens();

    const podcastDraft = expandLensToChannelDraft(lens, "podcast-sheet");
    const podcastBuilt = buildMotionEpisodeFromChannelDraft(podcastDraft, {
      customGlossarySpec: "판넬->패널",
    });
    expect(podcastBuilt.recommendedAspectRatio).toBe("1:1");
    expect(podcastBuilt.episode.characters).toHaveLength(2);
    expect(podcastBuilt.episode.characters[0]?.presetId).toBe("friendly");
    expect(podcastBuilt.episode.characters[1]?.presetId).toBe("passionate");
    expect(podcastBuilt.episode.cuts).toHaveLength(4);
    expect(validateMotionEpisode(podcastBuilt.episode)).toEqual([]);
    expect(podcastBuilt.episode.cuts[0]?.direction.focusStart).toEqual({ x: 0.3, y: 0.52 });
    expect(podcastBuilt.episode.cuts[1]?.direction.focusStart).toEqual({ x: 0.72, y: 0.52 });
    expect(podcastBuilt.srtCaptionsKo).toContain("00:00:00,400");

    const shortsDraft = expandLensToChannelDraft(lens, "shorts-reels-60s");
    const shortsBuilt = buildMotionEpisodeFromChannelDraft(shortsDraft);
    expect(shortsBuilt.recommendedAspectRatio).toBe("9:16");
    expect(shortsBuilt.episode.cuts).toHaveLength(4);
    expect(shortsBuilt.episode.cuts[0]?.direction.easing).toBe("ease-out-back");
    expect(shortsBuilt.episode.cuts[0]?.bgm.duckingDb).toBe(-6);
    expect(validateMotionEpisode(shortsBuilt.episode)).toEqual([]);

    const carouselDraft = expandLensToChannelDraft(lens, "ig-carousel");
    const carouselStaged = stagePendingMotionChannelSeed(carouselDraft);
    expect(carouselStaged.recommendedAspectRatio).toBe("1:1");
    expect(carouselStaged.sourceChannelId).toBe("ig-carousel");
    expect(carouselStaged.episode.cuts.length).toBeGreaterThanOrEqual(4);
    expect(carouselStaged.episode.cuts[1]?.transitionIn).toBe("wipe-left");
    expect(peekPendingMotionTimelineSeed()?.seedId).toBe(carouselStaged.seedId);
  });

  it("maps live MotionEpisode telemetry cleanly and handles 0-cut honest fallback", () => {
    expect(buildMotionWebtoonEpisodeTelemetrySource(null)).toBeUndefined();
    expect(
      buildMotionWebtoonEpisodeTelemetrySource({
        id: "empty-ep",
        titleKo: "빈 회차",
        titleEn: "Empty",
        characters: [],
        cuts: [],
      }),
    ).toBeUndefined();

    const ep = createSampleMotionEpisode();
    const source = buildMotionWebtoonEpisodeTelemetrySource(ep);
    expect(source).toBeDefined();
    expect(source?.cuts).toHaveLength(2);
    expect(source?.cuts?.[0]?.dialogueTexts?.[0]).toBe(
      "오늘 밤 성문이 닫히면 계약은 되돌릴 수 없어요.",
    );
    expect(source?.cuts?.[0]?.hasVisualAction).toBe(true);
  });

  it("routes reverse MotionEpisode -> Fresh Ideas handoff for ready (100pt) and over-60s episodes", () => {
    const readyEp = createSampleMotionEpisode();
    const readyHandoff = buildMotionToFreshIdeasHandoff(readyEp, "2026-12-07T11:00:00.000Z");
    expect(readyHandoff.readinessScore).toBe(100);
    expect(readyHandoff.recommendedCoreLensId).toBe("contrarian-take");
    expect(readyHandoff.recommendedCutCount).toBe(4);
    expect(readyHandoff.reviewFeedback).toBeNull();
    expect(readyHandoff.prescriptionEn).not.toMatch(/[가-힣]/u);

    const over60Handoff = stageMotionEpisodeToFreshIdeas(createOver60MotionEpisode());
    expect(over60Handoff.budgetStatus).toBe("shorts-over-60s");
    expect(over60Handoff.recommendedCoreLensId).toBe("practical-playbook");
    expect(over60Handoff.recommendedLensIndex).toBe(3);
    expect(over60Handoff.reviewFeedback?.recommendedBlindSpotAxis).toBe("local-market-asymmetry");
  });

  it("새 모션 출처의 통과한 QA가 원본 원고의 검수 신호와 섞이지 않고 되돌리면 복원된다", () => {
    const liveFeedback = buildMotionToFreshIdeasHandoff(createOver60MotionEpisode()).reviewFeedback;
    if (!liveFeedback) throw new Error("Missing live feedback fixture");
    render(<StudioFreshIdeasV2WorkbenchCard
      sourceTitle="원본 원고"
      sourceSummaryKo="원본의 검수 신호와 가져온 모션 회차의 검수 신호를 구분한다."
      reviewFeedback={{ ...liveFeedback, summaryBadgeKo: "원본 원고 QA" }}
    />);
    expect(screen.getByTestId("fresh-ideas-review-feedback-summary").textContent).toBe("원본 원고 QA");
    act(() => { stageMotionEpisodeToFreshIdeas(createSampleMotionEpisode()); });
    fireEvent.click(screen.getByTestId("fresh-ideas-import-motion-btn"));
    expect(screen.queryByTestId("fresh-ideas-review-feedback-banner")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이전 출처로 돌아가기" }));
    expect(screen.getByTestId("fresh-ideas-review-feedback-summary").textContent).toBe("원본 원고 QA");
  });

  it("모션 출처를 연이어 불러온 뒤 되돌리면 앞선 출처의 QA도 함께 복원한다", () => {
    render(<StudioFreshIdeasV2WorkbenchCard sourceTitle="모션 QA 복원" sourceSummaryKo="출처와 검수 결과를 함께 되돌린다." />);
    let expectedSummary = "";
    act(() => {
      expectedSummary = stageMotionEpisodeToFreshIdeas(createOver60MotionEpisode()).reviewFeedback?.summaryBadgeKo ?? "";
    });
    fireEvent.click(screen.getByTestId("fresh-ideas-import-motion-btn"));
    expect(screen.getByTestId("fresh-ideas-review-feedback-summary").textContent).toBe(expectedSummary);
    act(() => { stageMotionEpisodeToFreshIdeas(createSampleMotionEpisode()); });
    fireEvent.click(screen.getByTestId("fresh-ideas-import-motion-btn"));
    expect(screen.queryByTestId("fresh-ideas-review-feedback-banner")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이전 출처로 돌아가기" }));
    expect(screen.getByTestId("fresh-ideas-review-feedback-summary").textContent).toBe(expectedSummary);
  });

  it("채널 회차를 가져온 뒤 되돌리면 원래 회차와 화면 비율을 함께 복원한다", () => {
    const original = createSampleMotionEpisode();
    let current = original;
    let aspect = "3:4";
    render(<MotionWebtoonEditor initialEpisode={original}
      onChange={(episode) => { current = episode; }}
      onAspectRatioChange={(value) => { aspect = value; }}
    />);
    act(() => { stagePendingMotionChannelSeed(expandLensToChannelDraft(createTestLens(), "podcast-sheet")); });
    fireEvent.click(screen.getByTestId("motion-webtoon-import-5lens-seed-btn"));
    expect(aspect).toBe("1:1");
    expect(current.id).not.toBe(original.id);
    fireEvent.click(screen.getByRole("button", { name: "이전 회차로 되돌리기" }));
    expect(current).toEqual(original);
    expect(aspect).toBe("3:4");
  });

  it("completes the full UI round-trip: Mode B Podcast -> MotionWebtoonEditor (1:1 & 2 speakers) -> Send back to 5-Lens + Undo, with English Hangul-free QA bar", async () => {
    let latestAspect = "3:4";
    let latestEpisode = createSampleMotionEpisode();

    render(
      <div>
        <StudioFreshIdeasV2WorkbenchCard
          sourceTitle="웹툰 전투 씬 카메라 동선 원칙"
          sourceSummaryKo="전투 씬 컷 분할에서 카메라 축을 고정하면 독자 시선 이탈은 31% 줄지만 정적인 구도가 반복되면 박진감이 떨어진다."
        />
        <MotionWebtoonEditor
          initialEpisode={latestEpisode}
          onChange={(ep) => {
            latestEpisode = ep;
          }}
          onAspectRatioChange={(next) => {
            latestAspect = next;
          }}
        />
      </div>,
    );

    // 1. Switch Fresh Ideas to Mode B -> select podcast-sheet -> click Stage to Motion Webtoon
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    fireEvent.click(screen.getByTestId("fresh-ideas-channel-podcast-sheet"));
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-b-stage-motion-btn"));

    expect(screen.getByTestId("fresh-ideas-mode-b-copy-notice").textContent).toContain("1:1");

    // 2. MotionWebtoonEditor receives pending seed banner immediately -> click import
    const importSeedBtn = await screen.findByTestId("motion-webtoon-import-5lens-seed-btn");
    fireEvent.click(importSeedBtn);

    expect(latestAspect).toBe("1:1");
    expect(latestEpisode.characters).toHaveLength(2);
    expect(latestEpisode.characters.map((c) => c.presetId)).toEqual(["friendly", "passionate"]);
    expect(latestEpisode.cuts).toHaveLength(4);

    // 3. Click reverse send button in MotionWebtoonEpisodeMasterQaBar -> inbound motion row appears in Fresh Ideas
    fireEvent.click(screen.getByTestId("mw-master-send-fresh-ideas-btn"));
    const inboundRow = await screen.findByTestId("fresh-ideas-inbound-motion-row");
    expect(inboundRow.textContent).toContain("4컷");

    // 4. Import inbound motion handoff into Fresh Ideas -> recall undo notice appears & can revert
    fireEvent.click(screen.getByTestId("fresh-ideas-import-motion-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("fresh-ideas-inbound-motion-row")).toBeNull();
    });
    const undoRecallBtn = screen.getByRole("button", { name: "이전 출처로 돌아가기" });
    fireEvent.click(undoRecallBtn);
    expect(screen.queryByRole("button", { name: "이전 출처로 돌아가기" })).toBeNull();

    // 5. Verify English locale purity on MotionWebtoonEpisodeMasterQaBar
    cleanup();
    useI18n.setState({ lang: "en" });
    render(<MotionWebtoonEditor initialEpisode={createSampleMotionEpisode()} />);
    const qaBar = screen.getByTestId("mw-episode-master-qa-bar");
    expect(qaBar.textContent ?? "").not.toMatch(/[가-힣]/u);
    fireEvent.click(screen.getByTestId("mw-master-send-fresh-ideas-btn"));
    expect(screen.getByTestId("mw-episode-master-status").textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});
