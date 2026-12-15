// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  auditAndNormalizeChannelDraft,
  buildModeBToSkillChainRelayPayload,
  buildPodcastCueSheetPack,
  extractStandaloneChannelCards,
  expandLensToChannelDraft,
  ingestFreshIdeasSources,
  deconstructFreshIdeasThesis,
  parseCustomGlossaryRules,
  StudioFreshIdeasV2WorkbenchCard,
} from "../../public/editorial-remix-workbench";
import { generateFiveOrthogonalLenses } from "../lenses/orthogonal-lenses";

const { database } = vi.hoisted(() => {
  const store = new Map<string, string>();
  return {
    database: {
      kvGet: vi.fn(async (namespace: string, key: string) => store.get(`${namespace}:${key}`) ?? null),
      kvSet: vi.fn(async (namespace: string, key: string, raw: string) => {
        store.set(`${namespace}:${key}`, raw);
      }),
      reset: () => {
        store.clear();
      },
    },
  };
});

vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  database.reset();
  database.kvSet.mockClear();
});

afterEach(cleanup);

describe("Fresh Ideas Channel Preflight, Podcast Cue-Sheet & Mode B-C Skill Relay Suite", () => {
  it("parses custom glossary rules and normalizes mechanical particles and studio terms in Mode B drafts", () => {
    const parsed = parseCustomGlossaryRules(
      "황태자비->황녀, 판넬 = 웹툰컷 ; 컨텐츠→오리지널작품\n잘못된항목, 동일=동일",
    );
    expect(parsed).toEqual([
      { wrongVariant: "황태자비", canonicalTerm: "황녀" },
      { wrongVariant: "판넬", canonicalTerm: "웹툰컷" },
      { wrongVariant: "컨텐츠", canonicalTerm: "오리지널작품" },
    ]);

    const bundle = ingestFreshIdeasSources([
      {
        id: "glossary-src",
        title: "황태자비 캐릭터 판넬 컨텐츠 검수 기준",
        kind: "article",
        content:
          "황태자비 측근과 컨텐츠 판넬 검수팀이 주간 70컷 선굵기 1.35px 기준선을 먼저 잠근다.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const onePagerDraft = expandLensToChannelDraft(lenses[0]!, "internal-1pager", {
      registerOverride: "hapsyo",
    });

    const preflight = auditAndNormalizeChannelDraft(onePagerDraft, {
      selectedHeadlineKey: "directThesisKo",
      customGlossarySpec: "황태자비->황녀",
    });
    expect(preflight.customRulesCount).toBe(1);
    expect(preflight.report.cleanPassed).toBe(false);
    expect(preflight.normalizedMarkdown).toContain("황녀");
    expect(preflight.normalizedMarkdown).not.toContain("황태자비");
    expect(preflight.normalizedMarkdown).not.toContain("판넬");
    expect(preflight.normalizedMarkdown).not.toContain("컨텐츠");

    const onePagerCards = extractStandaloneChannelCards(onePagerDraft);
    expect(onePagerCards).toHaveLength(3);
    expect(onePagerCards[0]!.badgeKo).toContain("1. 배경 및 병목 정의");
  });

  it("builds host-attributed Podcast Cue Sheets, SubRip .srt subtitles, confidential masks, and relay payloads", () => {
    const bundle = ingestFreshIdeasSources([
      {
        id: "podcast-src",
        title: "새벽별 고객사 Project Hyperion 28억원 제작 회고",
        kind: "meeting-transcript",
        content:
          "PD: 새벽별 고객사와 Project Hyperion 팀이 28억원 예산으로 황태자비 에피소드 선굵기 기준선을 잠갔습니다.\n작가: 초기 세팅보다 주간 반려 감소 폭이 훨씬 컸습니다.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const podcastDraft = expandLensToChannelDraft(lenses[1]!, "podcast-sheet", {
      registerOverride: "haeyo",
    });

    const podcastCards = extractStandaloneChannelCards(podcastDraft, { maskConfidential: true });
    expect(podcastCards).toHaveLength(4);
    expect(podcastCards[0]!.badgeKo).toContain("콜드 오픈 티저");

    const pack = buildPodcastCueSheetPack(podcastDraft, {
      selectedHeadlineKey: "tensionQuestionKo",
      maskConfidential: true,
      customGlossarySpec: "황태자비->황녀",
    });
    expect(pack.segments).toHaveLength(4);
    expect(pack.voiceRehearsal.totalSyllables).toBeGreaterThan(40);
    expect(pack.cueSheetMarkdownKo).toContain("# [팟캐스트 방송 큐시트]");
    expect(pack.cueSheetMarkdownKo).not.toContain("Project Hyperion");
    expect(pack.cueSheetMarkdownKo).not.toContain("28억원");
    expect(pack.srtSubtitlesKo).toContain("1\n00:00:00,000 --> 00:00:30,000");
    expect(pack.srtSubtitlesKo).toContain("4\n00:03:15,000 --> 00:04:00,000");

    const relay = buildModeBToSkillChainRelayPayload({
      draft: podcastDraft,
      selectedHeadlineKey: "metricOrSceneKo",
      lensIndex: 1,
      maskConfidential: true,
      customGlossarySpec: "황태자비->황녀",
    });
    expect(relay.channelId).toBe("podcast-sheet");
    expect(relay.lensIndex).toBe(1);
    expect(relay.headlineKo).toContain("02번 기준선 하나로");
    expect(relay.bodyKo).not.toContain("Project Hyperion");
  });

  it("relays Mode B channel drafts into Mode C Voice/Advisory tabs and restores Idea Bank seeds into Storyboards", async () => {
    const clipboardSpy = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardSpy },
    });
    const onStoryboard = vi.fn();

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="황태자비 연회장 3D 배경 선굵기 잠금"
        sourceSummaryKo="황태자비 연회장 70컷 마감에서 1.35px 선굵기 기준선을 잠가 반려율을 절반으로 줄인다."
        onCreateStoryboardSeedPacket={onStoryboard}
      />,
    );

    // Select lens 03 (index 2) and move to Mode B
    fireEvent.click(screen.getByTestId("fresh-ideas-v2-lens-03"));
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));

    // Apply custom glossary rule with IME composition guard check
    const glossaryInput = screen.getByTestId("fresh-ideas-mode-b-glossary-input");
    fireEvent.change(glossaryInput, { target: { value: "황태자비->황녀" } });
    expect(screen.getByTestId("fresh-ideas-mode-b-continuity-badge").textContent).toContain(
      "교정 가능",
    );

    // IME composing Enter should NOT trigger copy prematurely
    fireEvent.keyDown(glossaryInput, { key: "Enter", isComposing: true, keyCode: 229 });
    expect(clipboardSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("fresh-ideas-copy-normalized-mode-b-btn"));
    await waitFor(() =>
      expect(clipboardSpy).toHaveBeenLastCalledWith(expect.stringContaining("황녀")),
    );
    expect(clipboardSpy.mock.calls.at(-1)?.[0]).not.toContain("황태자비");

    // Switch to Podcast channel, verify cue-sheet copy & .srt export
    fireEvent.click(screen.getByTestId("fresh-ideas-channel-podcast-sheet"));
    expect(screen.getByTestId("fresh-ideas-mode-b-podcast-breath-badge").textContent).toContain(
      "보이스 리허설",
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-copy-podcast-cuesheet-btn"));
    await waitFor(() =>
      expect(clipboardSpy).toHaveBeenLastCalledWith(
        expect.stringContaining("# [팟캐스트 방송 큐시트]"),
      ),
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-download-podcast-srt-btn"));
    await waitFor(() =>
      expect(clipboardSpy).toHaveBeenLastCalledWith(
        expect.stringContaining("00:00:00,000 --> 00:00:30,000"),
      ),
    );

    // Choose metric/scene headline and relay Mode B -> Mode C Voice Card
    fireEvent.click(screen.getByTestId("fresh-ideas-headline-variant-metricOrSceneKo"));
    fireEvent.click(screen.getByTestId("fresh-ideas-relay-mode-b-to-voice-btn"));

    const relayedBadge = await screen.findByTestId("fresh-ideas-voice-relayed-channel-badge");
    expect(relayedBadge.textContent).toContain("팟캐스트 토킹 포인트");
    expect(screen.getByTestId("fresh-ideas-voice-draft-output").textContent).toContain(
      "03번 기준선 하나로",
    );

    // Clearing the relayed channel badge restores default OSMU draft source
    fireEvent.click(relayedBadge);
    expect(screen.queryByTestId("fresh-ideas-voice-relayed-channel-badge")).toBeNull();

    // Return to Mode B and relay to 5-Advisor Perspectives tab (verifying lens index 2 is selected)
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    fireEvent.click(screen.getByTestId("fresh-ideas-relay-mode-b-to-perspectives-btn"));
    const lensSelect = (await screen.findByTestId(
      "fresh-ideas-perspectives-lens-select",
    )) as HTMLSelectElement;
    expect(lensSelect.value).toBe("2");

    // Save 5 rows to Idea Bank and trigger 1-click Storyboard Packet generation from a saved seed
    fireEvent.click(screen.getByTestId("fresh-ideas-save-bank-btn"));
    const storyboardRestoreBtns = await screen.findAllByRole("button", { name: /콘티 생성$/u });
    expect(storyboardRestoreBtns.length).toBeGreaterThanOrEqual(5);
    fireEvent.click(storyboardRestoreBtns[0]!);

    await waitFor(() => expect(onStoryboard).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("fresh-ideas-mode-a-scroll-summary")).toBeTruthy();
  });
});
