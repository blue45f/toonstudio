// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  EMPTY_CREATOR_GROWTH_IP_STATE,
  type CreatorGrowthIpState,
} from "../growth-ip/creator-growth-ip-model";
import {
  applyFreshIdeasSeedToGrowthIpState,
  applyStoryboardPacketToGrowthIpState,
} from "../growth-ip/growth-fresh-ideas-bridge";
import { SocialShareSection } from "../growth-ip/sections/GrowthExpansionSections";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";
import {
  buildShortsSrtSubtitles,
  extractStandaloneChannelCards,
  formatQualityAuditReportMarkdown,
  scanConfidentialEntitiesSummary,
  serializeChannelDraftWithHeadline,
} from "./fresh-ideas-channel-export-pack";
import { expandLensToChannelDraft } from "./fresh-ideas-channels-localization";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import { auditFreshIdeasQualityAndSafety } from "./fresh-ideas-quality-ecosystem";
import { buildThreeCutStoryboardSeedPacket } from "./fresh-ideas-storyboard-seed-packet";
import {
  evaluateStoryboardScrollPreflight,
  recommendBg3dArchetypeFromPacket,
  wrapKoreanBalloonLinesOptical,
} from "./fresh-ideas-storyboard-scroll-preflight";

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
  window.sessionStorage.clear();
  database.reset();
  database.kvSet.mockClear();
});

afterEach(cleanup);

describe("Fresh Ideas Editorial Preflight, Channel Export Pack & Growth IP Closed-Loop Suite", () => {
  it("wraps Korean speech balloons optically without short orphan tails and computes 375px scroll gutters", () => {
    const lines = wrapKoreanBalloonLinesOptical(
      "마감 직전 선굵기 기준선을 먼저 고정하면 반려율이 줄어요.",
      15,
    );
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const lastLineChars = lines[lines.length - 1]!.replace(/\s+/gu, "").length;
    expect(lastLineChars).toBeGreaterThanOrEqual(4);

    const bundle = ingestFreshIdeasSources([
      {
        id: "preflight-src",
        title: "로판 연회장 3D 배경 선굵기 잠금",
        kind: "article",
        content: "주간 70컷 중 45%를 3D 배경으로 처리하며 1.35px 선굵기 기준선으로 검수 반려를 줄인다.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const packet = buildThreeCutStoryboardSeedPacket({
      lens: lenses[0]!,
      sourceTitle: "로판 연회장 1화",
      register: "haeyo",
      cutCountOption: 4,
    });

    const preflight = evaluateStoryboardScrollPreflight(packet);
    expect(preflight.viewportWidthPx).toBe(375);
    expect(preflight.items).toHaveLength(4);
    expect(preflight.items[0]!.gutterAfterPx).toBe(96); // WS -> CU tension tighten
    expect(preflight.items[3]!.gutterAfterPx).toBe(240); // Final cliffhanger
    expect(preflight.allSafeZonePassed).toBe(true);
    expect(preflight.allOrphanFree).toBe(true);
    expect(preflight.shootingSheetMarkdownKo).toContain("375px 모바일 콘티 연출표");
  });

  it("serializes selected headline variants, SubRip .srt cues with confidential masking, and audit reports", () => {
    const bundle = ingestFreshIdeasSources([
      {
        id: "srt-src",
        title: "새벽별 고객사 Project Hyperion 32억원 제작 파이프라인",
        kind: "article",
        content:
          "새벽별 고객사와 Project Hyperion 팀이 32억원 예산과 lead@toonstudio.io 연락망으로 주간 70컷 마감 기준선을 고정한다.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const shortsDraft = expandLensToChannelDraft(lenses[3]!, "shorts-reels-60s", {
      registerOverride: "haeyo",
    });

    const scan = scanConfidentialEntitiesSummary(
      "새벽별 고객사 Project Hyperion 32억원 lead@toonstudio.io 010-1234-5678",
    );
    expect(scan.partnerCount).toBe(1);
    expect(scan.projectCodenameCount).toBe(1);
    expect(scan.krwAmountCount).toBe(1);
    expect(scan.contactCount).toBe(2);
    expect(scan.totalDetected).toBe(5);

    const questionFirstMd = serializeChannelDraftWithHeadline(shortsDraft, "tensionQuestionKo", {
      maskConfidential: true,
    });
    expect(questionFirstMd.split("\n")[0]).toContain(shortsDraft.headlineVariants.tensionQuestionKo);

    const srt = buildShortsSrtSubtitles(shortsDraft, { maskConfidential: true });
    expect(srt).toContain("1\n00:00:00,000 --> 00:00:03,000");
    expect(srt).toContain("4\n00:00:48,000 --> 00:01:00,000");
    expect(srt).not.toContain("Project Hyperion");
    expect(srt).not.toContain("32억원");

    const carouselDraft = expandLensToChannelDraft(lenses[0]!, "ig-carousel");
    const cards = extractStandaloneChannelCards(carouselDraft);
    expect(cards).toHaveLength(7);
    expect(cards[0]!.badgeKo).toContain("슬라이드 1");

    const audit = auditFreshIdeasQualityAndSafety(lenses, shortsDraft.bodySectionsKo.join("\n"));
    const auditMd = formatQualityAuditReportMarkdown({
      lens: lenses[0]!,
      audit,
      privacyMaskEnabled: true,
    });
    expect(auditMd).toContain("한국어 종결어미 잠금 정합성: 정합 통과");
    expect(auditMd).toContain("활성 (마스킹 적용됨)");
  });

  it("wires QualityInspector confidential detection, Mode A 375px scroll simulator, and Mode B headline/.srt/card copy in UI", async () => {
    const clipboardSpy = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardSpy },
    });

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="새벽별 고객사 Project Orion 18억원 룩데브"
        sourceSummaryKo="새벽별 고객사와 Project Orion 제작팀이 18억원 예산으로 주간 70컷 선굵기 기준선을 잠근다."
      />,
    );

    // Quality Inspector confidential entity detection + report copy
    expect(screen.getByTestId("fresh-ideas-confidential-scan-badge").textContent).toContain("감지");
    fireEvent.click(screen.getByTestId("fresh-ideas-inspector-privacy-toggle"));
    expect(screen.getByTestId("fresh-ideas-confidential-scan-badge").textContent).toContain(
      "마스킹됨",
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-quality-inspector-toggle"));
    expect(screen.getByTestId("fresh-ideas-register-lock-readout").textContent).toContain(
      "정합 통과",
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-copy-audit-report-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("fresh-ideas-audit-copy-notice").textContent).toContain(
        "감사 리포트 준비 완료",
      ),
    );

    // Mode A: 4-cut storyboard packet + 375px scroll preflight simulator
    fireEvent.click(screen.getByTestId("fresh-ideas-storyboard-cut-count-4"));
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-mode-a-scroll-summary")).toBeTruthy());

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-a-scroll-view-toggle"));
    expect(screen.getByTestId("fresh-ideas-mode-a-scroll-simulator")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-optical-balloon-1")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-scroll-gutter-1").textContent).toContain("여백");

    // Mode B: select alternate headline, switch to 60s Shorts, copy individual card & .srt subtitles
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    fireEvent.click(screen.getByTestId("fresh-ideas-headline-variant-tensionQuestionKo"));
    fireEvent.click(screen.getByTestId("fresh-ideas-copy-mode-b-btn"));
    await waitFor(() =>
      expect(clipboardSpy).toHaveBeenLastCalledWith(
        expect.stringContaining("왜 통념 뒤집기 관점을 놓치면 매주 같은 재작업이 반복될까"),
      ),
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-channel-shorts-reels-60s"));
    expect(screen.getByTestId("fresh-ideas-standalone-slice-cards")).toBeTruthy();
    fireEvent.click(screen.getByTestId("fresh-ideas-copy-card-0"));
    await waitFor(() =>
      expect(clipboardSpy).toHaveBeenLastCalledWith(expect.stringContaining("[00:00-00:03")),
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-copy-shorts-srt-btn"));
    await waitFor(() =>
      expect(clipboardSpy).toHaveBeenLastCalledWith(
        expect.stringContaining("00:00:00,000 --> 00:00:03,000"),
      ),
    );
  });

  it("applies Story Seeds and Storyboard Packets non-destructively in Growth IP SocialShareSection with 1-click Undo", async () => {
    let latestState: CreatorGrowthIpState = {
      ...structuredClone(EMPTY_CREATOR_GROWTH_IP_STATE),
      synopsis: {
        ...EMPTY_CREATOR_GROWTH_IP_STATE.synopsis,
        title: "별빛 서고의 등불지기",
        logline: "봉인된 도서관에서 첫 등불을 켜는 이야기",
      },
    };

    const notify = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <SocialShareSection
          state={latestState}
          update={(recipe) => {
            latestState = recipe(latestState);
          }}
          notify={notify}
          notice={null}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-export-story-seed-btn"));

    const applySeedBtn = await screen.findByTestId("growth-share-apply-seed-btn");
    fireEvent.click(applySeedBtn);

    expect(latestState.novelChapters).toHaveLength(1);
    expect(latestState.synopsis.logline).toBe("봉인된 도서관에서 첫 등불을 켜는 이야기");
    expect(latestState.voiceDialogues.length).toBeGreaterThanOrEqual(4);

    rerender(
      <MemoryRouter>
        <SocialShareSection
          state={latestState}
          update={(recipe) => {
            latestState = recipe(latestState);
          }}
          notify={notify}
          notice={null}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("growth-share-undo-remix-btn"));
    expect(latestState.novelChapters).toHaveLength(0);
    expect(latestState.voiceDialogues).toHaveLength(0);

    // Direct bridge helper check for 3-cut packet -> voiceDialogues
    const bundle = ingestFreshIdeasSources([
      { id: "g-1", title: "별빛 서고", kind: "article", content: "등불지기가 금서고를 지킨다." },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const packet = buildThreeCutStoryboardSeedPacket({ lens: lenses[0]!, sourceTitle: "별빛 서고" });
    const packetApplied = applyStoryboardPacketToGrowthIpState(latestState, packet);
    expect(packetApplied.nextState.voiceDialogues).toHaveLength(3);
    expect(recommendBg3dArchetypeFromPacket(packet, "rofan-salon-lock")).toBe(
      "rofan-salon-closeup",
    );
    expect(recommendBg3dArchetypeFromPacket(packet, "unlocked")).toBe("emotion-closeup");
    expect(applyFreshIdeasSeedToGrowthIpState).toBeTypeOf("function");
  });
});
