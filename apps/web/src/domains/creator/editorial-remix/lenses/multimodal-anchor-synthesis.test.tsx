// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
} from "./source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "./orthogonal-lenses";
import {
  deidentifyInternalDraftText,
  runFreshIdeasModeCWorkflow,
} from "../channel-drafts/distribution-quality";
import {
  buildStructuredGoogleDocMarkdown,
  rehydrateIdeaBankRecordForModeB,
  removeIdeaBankRecord,
  serializeIdeaBankCsv,
  serializeIdeaBankCsvWithBom,
  type StoredIdeaBankRecord,
} from "../channel-drafts/archive-export-bridge";
import { streamFreshIdeasRemixDraft } from "../channel-drafts/draft-streaming-bridge";
import { StudioFreshIdeasV2WorkbenchCard } from "../EditorialRemixWorkbenchCard";
import {
  buildChallengeSparkPlan,
  buildFreshIdeasSourceFromChallengeSpark,
} from "../pacing/challenge-spark-remix";

describe("Fresh Ideas v2.3 Multimodal Structural Ingestion & End-to-End Ecosystem", () => {
  it("extracts timestamped chapters, CSV table headers/rows, speaker turns, PR notes, and reader questions (AC-R2-01)", () => {
    const sampleUrl = ["https:", "", "studio.local", "report-2026"].join("/");
    const bundle = ingestFreshIdeasSources([
      {
        id: "yt-1",
        title: "주간 웹툰 공정 회고",
        kind: "youtube-transcript",
        url: sampleUrl,
        content: [
          "[00:45] 배경 스케치업 핸드오프 병목 진단",
          "[04:12] 말풍선 식자 검수 루프 단축 실험",
          "김피디: 마감 직전 재검수가 왜 반복되나요?",
          "이작가: 선화 레이어 명명 규칙이 제각각이라 아쉽습니다.",
          "feat(bg3d): 3D 배경 앵글 프리셋 잠금 추가",
        ].join("\n"),
      },
      {
        id: "csv-2",
        title: "공정별 소요표",
        kind: "sheet-csv",
        content: ["공정,리드타임,반려율", "배경렌더,4.5시간,18%", "식자검수,1.2시간,6%"].join("\n"),
      },
      {
        id: "comment-3",
        title: "독자 반응",
        kind: "community-comments",
        content: "하지만 승인된 원고가 바뀔 때 다음 작업자가 알기 어려워요.",
      },
    ]);

    expect(bundle.structuralAnchors.chapters).toHaveLength(2);
    expect(bundle.structuralAnchors.chapters[0]?.timestamp).toBe("00:45");
    expect(bundle.structuralAnchors.tabular).toMatchObject({
      headers: ["공정", "리드타임", "반려율"],
      dataRowCount: 2,
    });
    expect(bundle.extractedSpeakers).toEqual(expect.arrayContaining(["김피디", "이작가"]));
    expect(bundle.structuralAnchors.releaseItems[0]).toContain("feat(bg3d)");
    expect(bundle.structuralAnchors.readerObjections.length).toBeGreaterThanOrEqual(1);
    expect(bundle.preservedUrls).toContain(sampleUrl);
  });

  it("masks corporate prefixes, compound KRW amounts, emails, and phones across Docs, CSV, and BOM (AC-R2-02)", () => {
    const email = ["lead.editor", "studio.local"].join("@");
    const phone = ["010", "2345", "6789"].join("-");
    const rawSample = `(주)네오툰 고객사 및 ㈜스카이 파트너사 계약액 3억 5,000만 원, 월 비용 12,500,000원, 담당 ${email} / ${phone}`;
    const masked = deidentifyInternalDraftText(rawSample);

    expect(masked).not.toContain("네오툰");
    expect(masked).not.toContain("스카이");
    expect(masked).not.toContain("3억 5,000만 원");
    expect(masked).not.toContain("12,500,000원");
    expect(masked).not.toContain(email);
    expect(masked).not.toContain(phone);
    expect(masked).toContain("국내 중견 파트너사");
    expect(masked).toContain("[비공개 매출·비용 구간]");
    expect(masked).toContain("[담당자 연락처 비식별화]");

    const bundle = ingestFreshIdeasSources([{ id: "s1", title: rawSample, kind: "article", content: rawSample }]);
    const deconstruction = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstruction);
    const modeC = runFreshIdeasModeCWorkflow({
      sourceTitle: rawSample,
      targetPersonaKo: "웹툰 스튜디오 제작 PD",
      lenses,
      seriesPartCount: 3,
    });

    expect(modeC.serializedSeries).toHaveLength(3);

    const docsMd = buildStructuredGoogleDocMarkdown(modeC, { deidentify: true });
    const csv = serializeIdeaBankCsv(modeC.ideaBankRows, { deidentify: true });
    const bomCsv = serializeIdeaBankCsvWithBom(modeC.ideaBankRows, { deidentify: true });

    for (const out of [docsMd, csv, bomCsv]) {
      expect(out).not.toContain(email);
      expect(out).not.toContain(phone);
      expect(out).not.toContain("네오툰");
    }
    expect(bomCsv.startsWith("\uFEFF")).toBe(true);
  });

  it("aligns streaming output with Korea market bridge and custom banned phrases (AC-R2-02)", async () => {
    const bundle = ingestFreshIdeasSources([
      {
        id: "en-1",
        title: "Silicon Valley Creator Pipeline",
        kind: "article",
        content: "US market teams cut review loops by 40% with custom checklists.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const readDraft = async (bridgeForeignSourceToKorea: boolean) => {
      const chunks: string[] = [];
      for await (const chunk of streamFreshIdeasRemixDraft({
        lens: lenses[0]!,
        channelId: "linkedin-kr",
        bridgeForeignSourceToKorea,
        extraBannedPhrases: ["초격차비법"],
      })) chunks.push(chunk.deltaText);
      return chunks.join("\n");
    };
    const domesticGuidance = "국내 주간 연재·협업 환경에서는";
    const combined = await readDraft(true);
    expect(combined).toContain(domesticGuidance);
    expect(await readDraft(false)).not.toContain(domesticGuidance);
    expect(combined).not.toContain("초격차비법");
  });

  it("supports Idea Bank single-record deletion and lossless title/URL extraction for recall (AC-R2-03)", () => {
    const url = ["https:", "", "studio.local", "post-(99)?tab=cuts"].join("/");

    const extraUrl = "https://studio.local/context";
    const records: readonly StoredIdeaBankRecord[] = [
      {
        id: "rec-1",
        savedAtIso: "2026-12-04T00:00:00.000Z",
        dateIso: "2026-12-04",
        sourceTitleAndUrl: `배경 공정 개선기 ${extraUrl} (${url})`,
        lensId: "01-contrarian-take",
        headlineKo: "검수 대기열 병목 해체",
        targetPersonaAndChannel: "PD · linkedin-kr",
        effortTagKo: "30분",
        draftStatus: "Seed",
      },
      {
        id: "rec-2",
        savedAtIso: "2026-12-04T00:00:00.000Z",
        dateIso: "2026-12-04",
        sourceTitleAndUrl: "식자 가이드",
        lensId: "04-practical-playbook",
        headlineKo: "30분 식자 체크리스트",
        targetPersonaAndChannel: "작가 · newsletter",
        effortTagKo: "20분",
        draftStatus: "Drafted",
      },
    ];

    const restored = rehydrateIdeaBankRecordForModeB(records[0]!, []);
    expect(restored.lens.preservedUrls).toEqual([url, extraUrl]);
    const activeOtherSource = { ...restored.lens, preservedUrls: ["https://studio.local/different"] };
    const restoredFromOtherSource = rehydrateIdeaBankRecordForModeB(records[0]!, [activeOtherSource]);
    expect(restoredFromOtherSource.matchedLensIndex).toBeNull();
    expect(restoredFromOtherSource.lens.preservedUrls).toEqual([url, extraUrl]);
    expect(restored.lens.angleKo).toContain("배경 공정 개선기");

    const remaining = removeIdeaBankRecord(records, "rec-1");
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.id).toBe("rec-2");
  });

  it("exposes structural anchors and switches the real series panel between 3, 4, and 5 parts", async () => {
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="주간 공정 점검"
        sourceSummaryKo="[01:15] 3D 배경 컷 리드타임 점검"
      />,
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    expect(await screen.findByTestId("fresh-ideas-structural-anchors-bar")).toBeTruthy();
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    const series = within(screen.getByTestId("studio-fresh-ideas-series-card"));
    expect(series.getAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(series.getByTestId("fresh-ideas-series-count-3"));
    expect(series.getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(series.getByTestId("fresh-ideas-series-count-4"));
    expect(series.getAllByRole("listitem")).toHaveLength(4);
    const clipboardProperty = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      fireEvent.click(series.getAllByTestId(/^fresh-ideas-handoff-/u)[0]!);
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/@[^\s]+/u)));
    } finally {
      if (clipboardProperty) Object.defineProperty(navigator, "clipboard", clipboardProperty);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("generates Hangul-free English copy in ChallengeSpark 4-cut twists and bridges cleanly to Fresh Ideas source (AC-R2-06)", () => {
    const spark4 = buildChallengeSparkPlan({
      challenge: { id: "ch-9", title: "Midnight Roof", theme: "Secret Signal" },
      moodId: "tension",
      cameraId: "closeup-twist",
      seed: 2,
      cutCount: 4,
      lensTwist: "contrarian",
    });
    expect(spark4.cuts).toHaveLength(4);
    expect(spark4.clipboardTextEn).toContain("[Challenge 4-Cut Spark]");
    expect(spark4.clipboardTextEn).toContain("01 Contrarian Flip");
    expect(spark4.clipboardTextEn).not.toMatch(/[가-힣]/);

    const bridged = buildFreshIdeasSourceFromChallengeSpark(spark4);
    expect(bridged.kind).toBe("article");
    expect(bridged.content).toContain("4컷 결(클리프행어)");
  });
});
