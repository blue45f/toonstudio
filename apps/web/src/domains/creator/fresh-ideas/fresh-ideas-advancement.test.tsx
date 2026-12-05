// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  evaluateChannelDraftReadiness,
  expandLensToChannelDraft,
  serializeChannelDraftClipboardText,
  SUPPORTED_CHANNEL_OPTIONS,
} from "./fresh-ideas-channels-localization";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import {
  bindPersonalExperienceToLensCard,
  buildExtendedLensCardById,
  EXTENDED_LENS_PACK,
  generateFiveOrthogonalLenses,
} from "./fresh-ideas-lenses-engine";
import {
  buildCrossLabsEnvelopeFromBg3dInputs,
  synthesizeCrossLabsUnifiedRemix,
} from "./fresh-ideas-cross-labs-adapter";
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
import {
  appendIdeaBankRows,
  filterStoredIdeaBankRecords,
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

describe("Fresh Ideas 6-Pillar Advancement Suite", () => {
  it("provides dedicated non-collapsing storyboard blueprints for all 9 extended lenses (06~14), 4-cut layout, and <=45 char balloon legibility", () => {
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

    const packet4 = buildThreeCutStoryboardSeedPacket({
      lens: coreLenses[1]!,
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

    const longDialogue =
      "침수 도서관 심층 서고 에피소드에서는 [측정 필요] 배경 3D 외곽선 두께와 인물 주선 필압 곡선을 동시에 일치시켜야 마감 직전 연쇄 반려를 예방해요.";
    const compressed = compressBalloonDialogueKo(longDialogue, "haeyo", 45);
    expect(compressed).toContain("[측정 필요]");
    expect(compressed.replace(/\s+/gu, "").length).toBeLessThanOrEqual(45);
  });

  it("promotes 40/60 hybrid fused lenses, propagates speech register & Korea bridge into Mode C OSMU, and masks uncomma'd KRW & contact tokens", () => {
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

    const hybridCard = buildHybridFusedLensCard(lenses[0]!, lenses[3]!);
    expect(hybridCard.indexTag).toBe("01+04");
    expect(hybridCard.preservedUrls).toEqual([usReportUrl]);
    const hybridDraft = expandLensToChannelDraft(hybridCard, "internal-1pager", {
      registerOverride: "hapsyo",
      bridgeForeignSourceToKorea: true,
    });
    const hybridAudit = auditFreshIdeasQualityAndSafety([hybridCard], hybridDraft.bodySectionsKo.join("\n"));
    expect(hybridAudit.passed).toBe(true);
    expect(hybridAudit.score100).toBe(100);

    const modeC = runFreshIdeasModeCWorkflow({
      sourceTitle: bundle.primaryTopic,
      sourceUrl: bundle.preservedUrls[0],
      targetPersonaKo: bundle.targetPersonaKo,
      lenses,
      register: "hapsyo",
      bridgeForeignSourceToKorea: true,
    });
    expect(modeC.osmuPackage.linkedInFeedCut.register).toBe("hapsyo");
    expect(modeC.osmuPackage.longFormNewsletter.register).toBe("hapsyo");
    expect(modeC.osmuPackage.shortFormThreadsOrShorts.openingHookKo).toContain("국내 주간 연재");
    expect(modeC.ideaBankRows[0]?.dateIso).toMatch(/^\d{4}-\d{2}-\d{2}$/u);

    const syntheticEmail = ["lead", "studio.local"].join("@");
    const syntheticPhone = ["010", "1111", "2222"].join("-");
    const masked = deidentifyInternalDraftText(
      `베타파트너사와 35억원 규모 계약(선급금 1,200만원)을 ${syntheticEmail} 및 ${syntheticPhone}로 검토했다.`,
    );
    expect(masked).toContain("국내 중견 파트너사");
    expect(masked).not.toContain("35억원");
    expect(masked).not.toContain("1,200만원");
    expect(masked).not.toContain(syntheticEmail);
    expect(masked).not.toContain(syntheticPhone);

    for (const ch of SUPPORTED_CHANNEL_OPTIONS) {
      const chDraft = expandLensToChannelDraft(lenses[0]!, ch.id);
      const readiness = evaluateChannelDraftReadiness(chDraft);
      expect(readiness.totalChars).toBeGreaterThan(40);
      expect(readiness.passedChecksCount).toBe(4);
      expect(serializeChannelDraftClipboardText(chDraft)).toContain(ch.labelKo);
    }

    const bomCsv = serializeIdeaBankCsvWithBom(modeC.ideaBankRows);
    expect(bomCsv.startsWith("\uFEFFDate,")).toBe(true);
    const stored = appendIdeaBankRows([], modeC.ideaBankRows, "2026-12-05T00:00:00Z");
    expect(filterStoredIdeaBankRecords(stored, { statusFilter: "Drafted" })).toHaveLength(1);
    expect(filterStoredIdeaBankRecords(stored, { statusFilter: "Seed" })).toHaveLength(4);
    expect(filterStoredIdeaBankRecords(stored, { query: "04-practical-playbook" })).toHaveLength(1);
  });

  it("wires 4-cut toggle, 40/60 hybrid promotion to Mode B & storyboard, custom banned phrases, privacy masking, and Idea Bank filters in UI", async () => {
    const onCreateStoryboardSeedPacket = vi.fn();
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="알파고객사 35억원 배경 파이프라인"
        sourceSummaryKo="알파고객사와 35억원 예산으로 주간 70컷 3D 배경 기준선을 잠근다."
        onCreateStoryboardSeedPacket={onCreateStoryboardSeedPacket}
      />,
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-storyboard-cut-count-4"));
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    await waitFor(() => expect(onCreateStoryboardSeedPacket).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("fresh-ideas-v3-storyboard-cut-4")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-v3-mobile-legibility-badge").textContent).toContain(
      "모바일 45자 이내 적정",
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-save-bank-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("5건"));

    fireEvent.click(screen.getByTestId("fresh-ideas-bank-filter-Drafted"));
    expect(screen.getAllByLabelText(/진행 상태/u)).toHaveLength(1);
    fireEvent.click(screen.getByTestId("fresh-ideas-bank-filter-All"));
    fireEvent.change(screen.getByTestId("fresh-ideas-bank-search-input"), {
      target: { value: "04-practical-playbook" },
    });
    expect(screen.getAllByLabelText(/진행 상태/u)).toHaveLength(1);

    fireEvent.click(screen.getByTestId("fresh-ideas-promote-hybrid-mode-b-btn"));
    expect(screen.getByTestId("fresh-ideas-active-hybrid-badge").textContent).toContain("01+03");
    expect(screen.getByTestId("fresh-ideas-mode-b-readiness-bar")).toBeTruthy();

    fireEvent.click(screen.getByTestId("fresh-ideas-privacy-mask-toggle"));
    expect(screen.getByTestId("fresh-ideas-mode-b-panel").textContent).not.toContain("35억원");
    expect(screen.getByTestId("fresh-ideas-mode-b-panel").textContent).toContain("국내 중견 파트너사");

    fireEvent.change(screen.getByTestId("fresh-ideas-banned-phrase-input"), {
      target: { value: "기준선" },
    });
    fireEvent.click(screen.getByTestId("fresh-ideas-add-banned-phrase-btn"));
    expect(screen.getByTestId("fresh-ideas-audit-violations").textContent).toContain("BANNED_CLICHE");
    fireEvent.click(screen.getByTestId("fresh-ideas-remove-banned-기준선"));
    expect(screen.queryByTestId("fresh-ideas-audit-violations")).toBeNull();
  });

  it("binds 02 personal experience slot with Korean IME guard, enforces Cross-Labs & Mode C privacy parity, and wires review-feedback preset & 5-part series promotion", async () => {
    const writeTextMock = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText: writeTextMock } });

    // 1) Pure unit check: 02 experience binding + Cross-Labs options parity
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

    // 2) UI integration check: 02 experience slot + Korean IME guard + script copy + review-feedback preset + Mode C privacy & series promotion
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="알파고객사 35억원 배경 파이프라인"
        sourceSummaryKo="알파고객사와 35억원 예산으로 주간 70컷 3D 배경 기준선을 잠근다."
        crossLabsEnvelope={crossEnv}
      />,
    );

    // Select 02 lens -> test Korean IME composing Enter guard -> apply experience -> clear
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

    // Generate storyboard & 1-click copy script
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-v3-copy-script-btn")).toBeTruthy());
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-copy-script-btn"));
    await waitFor(() => expect(writeTextMock).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("fresh-ideas-experience-slot-clear-btn"));

    // Source drawer: Review/Comment feedback multi-doc preset & live reset
    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    fireEvent.click(screen.getByTestId("fresh-ideas-preset-review-feedback"));
    expect(screen.getByTestId("fresh-ideas-density-badge").textContent).toContain("소스 2건");
    fireEvent.click(screen.getByTestId("fresh-ideas-source-reset-btn"));
    expect(screen.getByTestId("fresh-ideas-density-badge").textContent).toContain("소스 1건");

    // Mode B Korean IME guard on banned phrase input & streaming banned-phrase sanitization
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

    // Mode C privacy masking end-to-end (OSMU + Docs copy) & 5-part series promotion to Mode B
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
