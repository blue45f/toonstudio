// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { KoreanSpeechRegister } from "./fresh-ideas-contracts";
import {
  evaluateChannelDraftReadiness,
  expandLensToChannelDraft,
  serializeChannelDraftClipboardText,
  SUPPORTED_CHANNEL_OPTIONS,
} from "./fresh-ideas-channels-localization";
import {
  buildCrossLabsEnvelopeFromBg3dInputs,
  synthesizeCrossLabsUnifiedRemix,
} from "./fresh-ideas-cross-labs-adapter";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import {
  bindPersonalExperienceToLensCard,
  buildExtendedLensCardById,
  EXTENDED_LENS_PACK,
  generateFiveOrthogonalLenses,
} from "./fresh-ideas-lenses-engine";
import {
  auditFreshIdeasQualityAndSafety,
  buildHybridFusedLensCard,
  deidentifyInternalDraftText,
  runFreshIdeasModeCWorkflow,
} from "./fresh-ideas-quality-ecosystem";
import {
  buildThreeCutStoryboardSeedPacket,
  compressBalloonDialogueKo,
  MAX_MOBILE_BALLOON_CHARS,
} from "./fresh-ideas-storyboard-seed-packet";
import { streamFreshIdeasRemixDraft } from "./fresh-ideas-streaming-cloud-bridge";
import {
  appendIdeaBankRows,
  buildStructuredGoogleDocMarkdown,
  filterStoredIdeaBankRecords,
  rehydrateIdeaBankRecordForModeB,
  removeIdeaBankRecord,
  serializeIdeaBankCsvWithBom,
} from "./fresh-ideas-workspace-export-bridge";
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
  database.kvSet.mockClear();
});

afterEach(cleanup);

describe("Fresh Ideas Unified Advancement Suite (14-Lens 4-Cut Parity, True 40/60 Splicing, Register/Particle Gate, 02 Experience Slot, Global Privacy & Closed-Loop Bank)", () => {
  it("provides 14/14 distinct 4th-cut storyboard blueprints across all core (01~05) & extended (06~14) lenses and true 40/60 hybrid camera/lighting splicing", () => {
    const sampleUrl = ["https:", "", "studio.local", "3d-line-benchmark"].join("/");
    const bundle = ingestFreshIdeasSources([
      {
        id: "adv-ext",
        title: "주간 70컷 마감 스튜디오의 3D 배경·선화 정합성 표준화",
        kind: "sheet-csv",
        content:
          "주간 70컷 중 45%를 3D 배경으로 처리하면 작화 시간은 19.9시간 줄지만 외곽선 두께가 어긋나면 재작업이 늘어난다.",
        url: sampleUrl,
      },
    ]);
    const decon = deconstructFreshIdeasThesis(bundle);
    const coreLenses = generateFiveOrthogonalLenses(bundle, decon);
    const all14Lenses = [
      ...coreLenses,
      ...EXTENDED_LENS_PACK.map((extDef) => buildExtendedLensCardById(extDef.id, bundle, decon)),
    ];
    expect(all14Lenses).toHaveLength(14);

    const contrarianPacket = buildThreeCutStoryboardSeedPacket({
      lens: coreLenses[0]!,
      sourceTitle: bundle.primaryTopic,
      register: "haeyo",
    });

    const seenFirstBeatRoles = new Set<string>();
    for (const extDef of EXTENDED_LENS_PACK) {
      const extCard = buildExtendedLensCardById(extDef.id, bundle, decon);
      const packet3 = buildThreeCutStoryboardSeedPacket({
        lens: extCard,
        sourceTitle: bundle.primaryTopic,
        register: "haeyo",
        cutCountOption: 3,
      });

      expect(packet3.cuts[0]?.beatRoleKo).not.toBe(contrarianPacket.cuts[0]?.beatRoleKo);
      seenFirstBeatRoles.add(`${extDef.id}::${packet3.cuts[0]?.beatRoleKo}`);
      expect(packet3.cuts).toHaveLength(3);
      expect(packet3.allCutsMobileLegible).toBe(true);
      for (const cut of packet3.cuts) {
        expect(cut.dialogueCharacterCount).toBeLessThanOrEqual(MAX_MOBILE_BALLOON_CHARS);
        expect(cut.mobileBubbleLegible).toBe(true);
      }
    }
    expect(seenFirstBeatRoles.size).toBe(9);

    const seenFourthCutSignatures = new Set<string>();
    for (const lens of all14Lenses) {
      const packet4 = buildThreeCutStoryboardSeedPacket({
        lens,
        sourceTitle: bundle.primaryTopic,
        register: "haera",
        cutCountOption: 4,
      });
      expect(packet4.cutCountOption).toBe(4);
      expect(packet4.cuts).toHaveLength(4);
      expect(packet4.packetId.startsWith("sb4-")).toBe(true);
      expect(packet4.parsedScript.cuts).toHaveLength(4);
      expect(packet4.canvasSeed.totalCutCount).toBe(4);
      expect(packet4.allCutsMobileLegible).toBe(true);
      const fourth = packet4.cuts[3]!;
      seenFourthCutSignatures.add(
        `${fourth.beatRoleKo}|${fourth.cameraShotCode}|${fourth.lightingHintKo}`,
      );
    }
    expect(seenFourthCutSignatures.size).toBe(14);

    const unitEconLens = buildExtendedLensCardById("unit-economics", bundle, decon);
    const hybridCard = buildHybridFusedLensCard(coreLenses[0]!, unitEconLens);
    expect(hybridCard.secondaryLensId).toBe("unit-economics");

    const purePrimary4 = buildThreeCutStoryboardSeedPacket({
      lens: coreLenses[0]!,
      sourceTitle: bundle.primaryTopic,
      cutCountOption: 4,
    });
    const pureSecondary4 = buildThreeCutStoryboardSeedPacket({
      lens: unitEconLens,
      sourceTitle: bundle.primaryTopic,
      cutCountOption: 4,
    });
    const hybridPacket3 = buildThreeCutStoryboardSeedPacket({
      lens: hybridCard,
      secondaryLens: unitEconLens,
      sourceTitle: bundle.primaryTopic,
      cutCountOption: 3,
    });
    expect(hybridPacket3.isHybrid4060).toBe(true);
    expect(hybridPacket3.secondaryLensId).toBe("unit-economics");
    expect(hybridPacket3.cuts[0]?.cameraShotCode).toBe(purePrimary4.cuts[0]?.cameraShotCode);
    expect(hybridPacket3.cuts[1]?.cameraShotCode).toBe(pureSecondary4.cuts[1]?.cameraShotCode);
    expect(hybridPacket3.cuts[2]?.cameraShotCode).toBe(pureSecondary4.cuts[2]?.cameraShotCode);

    const hybridPacket4 = buildThreeCutStoryboardSeedPacket({
      lens: hybridCard,
      secondaryLens: unitEconLens,
      sourceTitle: bundle.primaryTopic,
      cutCountOption: 4,
    });
    expect(hybridPacket4.isHybrid4060).toBe(true);
    expect(hybridPacket4.cuts[0]?.cameraShotCode).toBe(purePrimary4.cuts[0]?.cameraShotCode);
    expect(hybridPacket4.cuts[1]?.cameraShotCode).toBe(purePrimary4.cuts[1]?.cameraShotCode);
    expect(hybridPacket4.cuts[2]?.cameraShotCode).toBe(pureSecondary4.cuts[2]?.cameraShotCode);
    expect(hybridPacket4.cuts[3]?.cameraShotCode).toBe(pureSecondary4.cuts[3]?.cameraShotCode);

    const longDialogue =
      "침수 도서관 심층 서고 에피소드에서는 [측정 필요] 배경 3D 외곽선 두께와 인물 주선 필압 곡선을 동시에 일치시켜야 마감 직전 연쇄 반려를 예방해요.";
    const compressed = compressBalloonDialogueKo(longDialogue, "haeyo", 45);
    expect(compressed).toContain("[측정 필요]");
    expect(compressed.replace(/\s+/gu, "").length).toBeLessThanOrEqual(45);
  });

  it("enforces 10-channel × 3-register symmetric lock (30/30 clean 100pt), catches MECHANICAL_PARTICLE & REGISTER_DRIFT, streams Korea bridge/banned redactions, and masks corporate/compound KRW", async () => {
    const usReportUrl = ["https:", "", "studio.local", "us-async-report"].join("/");
    const bundle = ingestFreshIdeasSources([
      {
        id: "adv-hyb",
        title: "해외 US Market 스튜디오 비동기 검수 리포트",
        kind: "article",
        content: "Silicon Valley 비동기 검수로 주당 14시간을 아꼈다.",
        url: usReportUrl,
      },
    ]);
    const decon = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, decon);

    const registers: readonly KoreanSpeechRegister[] = ["haera", "haeyo", "hapsyo"];
    for (const ch of SUPPORTED_CHANNEL_OPTIONS) {
      for (const reg of registers) {
        const chDraft = expandLensToChannelDraft(lenses[0]!, ch.id, {
          registerOverride: reg,
          bridgeForeignSourceToKorea: true,
        });
        const readiness = evaluateChannelDraftReadiness(chDraft);
        expect(readiness.totalChars).toBeGreaterThan(40);
        expect(readiness.passedChecksCount).toBe(4);
        expect(serializeChannelDraftClipboardText(chDraft)).toContain(ch.labelKo);

        const fullDraft = [
          ...chDraft.bodySectionsKo,
          chDraft.preemptiveObjectionKo,
          chDraft.closingCtaKo,
        ].join("\n");
        const audit = auditFreshIdeasQualityAndSafety(lenses, fullDraft, [usReportUrl], {
          expectedRegister: reg,
        });
        expect(audit.passed).toBe(true);
        expect(audit.registerConsistent).toBe(true);
        expect(audit.score100).toBe(100);
      }
    }

    const mixedAudit = auditFreshIdeasQualityAndSafety(
      lenses,
      "담당자 이(가) 기준선을 잠가요. 그러나 검수 대기열이 길어집니다.",
      [usReportUrl],
      { expectedRegister: "haeyo" },
    );
    expect(mixedAudit.passed).toBe(false);
    expect(mixedAudit.registerConsistent).toBe(false);
    const violationCodes = new Set(mixedAudit.violations.map((v) => v.code));
    expect(violationCodes.has("MECHANICAL_PARTICLE")).toBe(true);
    expect(violationCodes.has("REGISTER_DRIFT")).toBe(true);

    let finalStreamText = "";
    const gen = streamFreshIdeasRemixDraft({
      lens: lenses[0]!,
      channelId: "linkedin-kr",
      registerOverride: "hapsyo",
      bridgeForeignSourceToKorea: true,
      extraBannedPhrases: ["일정표"],
    });
    for await (const chunk of gen) {
      finalStreamText = chunk.accumulatedText;
    }
    expect(finalStreamText).toContain("국내 주간 연재");
    expect(finalStreamText).not.toContain("일정표");

    const syntheticEmail = ["lead", "studio.local"].join("@");
    const masked = deidentifyInternalDraftText(
      `(주)푸른스튜디오 및 주식회사 알파랩스, 베타파트너사와 3억 5,000만원(선급금 ₩12,500,000) 계약을 ${syntheticEmail} 및 010.1234.5678 / 02 345 6789로 검토했다.`,
    );
    expect(masked).toContain("국내 기업 파트너사");
    expect(masked).toContain("국내 중견 파트너사");
    expect(deidentifyInternalDraftText(masked)).toBe(masked);
    expect(masked).not.toContain("푸른스튜디오");
    expect(masked).not.toContain("알파랩스");
    expect(masked).not.toContain("3억 5,000만원");
    expect(masked).not.toContain("₩12,500,000");
    expect(masked).not.toContain(syntheticEmail);
    expect(masked).not.toContain("010.1234.5678");
    expect(masked).not.toContain("02 345 6789");

    const corpBundle = ingestFreshIdeasSources([
      {
        id: "corp-1",
        title: "(주)푸른스튜디오 3억 5,000만원 배경 공정",
        kind: "article",
        content: "(주)푸른스튜디오와 3억 5,000만원 규모 파이프라인을 구축한다.",
        url: usReportUrl,
      },
    ]);
    const corpLenses = generateFiveOrthogonalLenses(corpBundle, deconstructFreshIdeasThesis(corpBundle));
    const corpModeC = runFreshIdeasModeCWorkflow({
      sourceTitle: corpBundle.primaryTopic,
      sourceUrl: usReportUrl,
      targetPersonaKo: corpBundle.targetPersonaKo,
      lenses: corpLenses,
      preferredChannel: "newsletter",
    });
    const maskedDoc = buildStructuredGoogleDocMarkdown(corpModeC, { deidentify: true });
    const maskedCsv = serializeIdeaBankCsvWithBom(corpModeC.ideaBankRows, { deidentify: true });
    expect(maskedDoc).not.toContain("푸른스튜디오");
    expect(maskedDoc).not.toContain("3억 5,000만원");
    expect(maskedCsv.startsWith("\uFEFFDate,")).toBe(true);
    expect(maskedCsv).not.toContain("푸른스튜디오");

    const stored = appendIdeaBankRows([], corpModeC.ideaBankRows, "2026-12-05T00:00:00Z");
    expect(filterStoredIdeaBankRecords(stored, { statusFilter: "Drafted" })).toHaveLength(1);
    const rehydratedFromOtherSession = rehydrateIdeaBankRecordForModeB(stored[3]!, []);
    expect(rehydratedFromOtherSession.channelId).toBe("newsletter");
    expect(rehydratedFromOtherSession.lens.preservedUrls).toEqual([usReportUrl]);
    const afterDelete = removeIdeaBankRecord(stored, stored[0]!.id);
    expect(afterDelete).toHaveLength(4);
  });

  it("wires global privacy mask across Mode A/B/C, hybrid 4-cut splicing badge, Korean IME guard, and Idea Bank re-open & delete in UI", async () => {
    const onCreateStoryboardSeedPacket = vi.fn();
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="(주)푸른스튜디오 · 알파고객사 3억 5,000만원 배경 파이프라인"
        sourceSummaryKo="(주)푸른스튜디오 및 알파고객사와 3억 5,000만원 예산으로 주간 70컷 3D 배경 기준선을 잠근다."
        onCreateStoryboardSeedPacket={onCreateStoryboardSeedPacket}
      />,
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-global-privacy-mask-toggle"));
    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).not.toContain("푸른스튜디오");
    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).not.toContain("3억 5,000만원");
    expect(screen.getByTestId("fresh-ideas-mode-a-panel").textContent).toContain("국내 기업 파트너사");

    fireEvent.click(screen.getByTestId("fresh-ideas-storyboard-cut-count-4"));
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    expect(screen.getByTestId("fresh-ideas-mode-c-osmu-card").textContent).not.toContain("푸른스튜디오");

    fireEvent.click(screen.getByTestId("fresh-ideas-promote-hybrid-storyboard-btn"));
    await waitFor(() => expect(onCreateStoryboardSeedPacket).toHaveBeenCalledTimes(1));
    const hybridPacket = onCreateStoryboardSeedPacket.mock.calls[0]?.[0];
    expect(hybridPacket.isHybrid4060).toBe(true);
    expect(hybridPacket.secondaryLensId).toBe("data-evidence-angle");
    expect(screen.getByTestId("fresh-ideas-v3-hybrid-splice-badge").textContent).toContain("40/60 컷 접합");
    expect(screen.getByTestId("fresh-ideas-v3-storyboard-cut-4")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-v3-mobile-legibility-badge").textContent).toContain(
      "모바일 45자 이내 적정",
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-save-bank-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("5건"));

    const deleteButtons = screen.getAllByLabelText(/시드 삭제/u);
    expect(deleteButtons).toHaveLength(5);
    fireEvent.click(deleteButtons[0]!);
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("4건"));

    const openButtons = screen.getAllByLabelText(/초안 열기/u);
    expect(openButtons.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(openButtons[0]!);
    expect(screen.getByTestId("fresh-ideas-mode-b-panel")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-mode-b-panel").textContent).not.toContain("3억 5,000만원");

    const bannedInput = screen.getByTestId("fresh-ideas-banned-phrase-input") as HTMLInputElement;
    fireEvent.change(bannedInput, { target: { value: "기준선" } });
    fireEvent.keyDown(bannedInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.queryByTestId("fresh-ideas-remove-banned-기준선")).toBeNull();

    fireEvent.keyDown(bannedInput, { key: "Enter", isComposing: false });
    expect(screen.getByTestId("fresh-ideas-remove-banned-기준선")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-audit-violations").textContent).toContain("BANNED_CLICHE");
    fireEvent.click(screen.getByTestId("fresh-ideas-remove-banned-기준선"));
    expect(screen.queryByTestId("fresh-ideas-audit-violations")).toBeNull();
  });

  it("binds 02 personal experience slot with Korean IME guard, enforces Cross-Labs & Mode C privacy parity, and wires review-feedback preset & 5-part series promotion", async () => {
    const writeTextMock = vi.fn(async (_text: string) => undefined);
    Object.assign(navigator, { clipboard: { writeText: writeTextMock } });

    const bundle = ingestFreshIdeasSources([
      {
        id: "exp-src",
        title: "주간 70컷 마감 선굵기 기준선",
        kind: "article",
        content: "마감 직전 선폭 불일치로 재작업이 반복된다.",
      },
    ]);
    const decon = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, decon, {
      personalExperienceNoteKo: "지난달 14화 마감 3시간 전에 외곽선 두께가 어긋나 18컷을 재검수했다",
    });
    const boundStory = bindPersonalExperienceToLensCard(
      lenses[1]!,
      "지난달 14화 마감 3시간 전에 외곽선 두께가 어긋나 18컷을 재검수했다",
    );
    expect(boundStory.boundExperienceKo).toContain("18컷을 재검수했다");
    expect(boundStory.experienceSlotPromptKo).toContain("실제 경험 바인딩됨:");

    const crossEnv = buildCrossLabsEnvelopeFromBg3dInputs({
      episodeTitleKo: "침수 도서관 2화",
      bg3dOverallScore100: 91,
      weeklyHoursSaved: 16.5,
      contrastRatio: 4.8,
      lineThicknessPx: 1.4,
      brushOverallScore100: 89,
      taperSharpness100: 88,
      averageStrokePx: 1.38,
      presetNameKo: "주선 G펜",
      characterOverallScore100: 92,
      turnaroundScore100: 90,
      faceSdfScore100: 93,
      outlineWidthMm: 0.35,
    });
    const crossUnified = synthesizeCrossLabsUnifiedRemix(crossEnv, {
      register: "hapsyo",
      preferredChannel: "internal-1pager",
      bridgeForeignSourceToKorea: true,
      extraBannedPhrases: ["재작업"],
      personalExperienceNoteKo: "3시간 전 외곽선 재검수",
    });
    expect(crossUnified.modeC.osmuPackage.linkedInFeedCut.register).toBe("hapsyo");
    expect(crossUnified.lenses[1]?.boundExperienceKo).toBe("3시간 전 외곽선 재검수");
    expect(crossUnified.audit.violations.some((v) => v.code === "BANNED_CLICHE")).toBe(true);

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="알파고객사 35억원 배경 파이프라인"
        sourceSummaryKo="알파고객사와 35억원 예산으로 주간 70컷 3D 배경 기준선을 잠근다."
        crossLabsEnvelope={crossEnv}
      />,
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-v2-lens-02"));
    const expInput = screen.getByTestId("fresh-ideas-experience-slot-input");
    fireEvent.change(expInput, { target: { value: "마감 2시간 전 외곽선 반려 12컷 수정" } });
    fireEvent.keyDown(expInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.getByTestId("fresh-ideas-experience-slot-status").textContent).not.toContain(
      "실제 경험 바인딩됨:",
    );
    fireEvent.click(screen.getByTestId("fresh-ideas-experience-slot-apply-btn"));
    expect(screen.getByTestId("fresh-ideas-experience-slot-status").textContent).toContain(
      "실제 경험 바인딩됨: 마감 2시간 전 외곽선 반려 12컷 수정",
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-v3-copy-script-btn")).toBeTruthy());
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-copy-script-btn"));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("fresh-ideas-experience-slot-clear-btn"));

    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    fireEvent.click(screen.getByTestId("fresh-ideas-preset-review-feedback"));
    expect(screen.getByTestId("fresh-ideas-density-badge").textContent).toContain("소스 2건");
    fireEvent.click(screen.getByTestId("fresh-ideas-source-reset-btn"));
    expect(screen.getByTestId("fresh-ideas-density-badge").textContent).toContain("소스 1건");

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    const bannedInput = screen.getByTestId("fresh-ideas-banned-phrase-input");
    fireEvent.change(bannedInput, { target: { value: "기준선" } });
    fireEvent.keyDown(bannedInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(screen.queryByTestId("fresh-ideas-remove-banned-기준선")).toBeNull();
    fireEvent.click(screen.getByTestId("fresh-ideas-add-banned-phrase-btn"));
    expect(screen.getByTestId("fresh-ideas-remove-banned-기준선")).toBeTruthy();
    fireEvent.click(screen.getByTestId("fresh-ideas-stream-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-stream-output")).toBeTruthy());
    expect(screen.getByTestId("fresh-ideas-stream-output").textContent).not.toContain("기준선");
    fireEvent.click(screen.getByTestId("fresh-ideas-remove-banned-기준선"));

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-c-privacy-toggle"));
    expect(screen.getByTestId("fresh-ideas-osmu-headline").textContent).not.toContain("35억원");
    expect(screen.getByTestId("fresh-ideas-osmu-headline").textContent).toContain("국내 중견 파트너사");
    writeTextMock.mockClear();
    fireEvent.click(screen.getByTestId("fresh-ideas-copy-docs-btn"));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalledTimes(1));
    expect(String(writeTextMock.mock.calls[0]?.[0] ?? "")).not.toContain("35억원");

    fireEvent.click(screen.getByTestId("fresh-ideas-promote-series-part-3"));
    expect(screen.getByTestId("fresh-ideas-mode-b-panel")).toBeTruthy();
  });
});
