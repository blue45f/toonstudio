import { describe, expect, it } from "vitest";

import type { KoreanSpeechRegister } from "./contracts";
import {
  SUPPORTED_CHANNEL_OPTIONS,
  expandLensToChannelDraft,
  localizeKoreanEditorialCopy,
} from "./channel-drafts/korean-localization";
import {
  countEpisodeDialogueChars,
  extractEpisodeTelemetryForFreshIdeas,
} from "./pacing/episode-cut-telemetry";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
} from "./lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "./lenses/orthogonal-lenses";
import {
  auditFreshIdeasQualityAndSafety,
  deidentifyInternalDraftText,
  detectKoreanRegisterDrift,
} from "./channel-drafts/distribution-quality";
import { auditAndNormalizeChannelDraft } from "./channel-drafts/preflight-relay";
import { buildThreeCutStoryboardSeedPacket } from "./storyboard/cut-seed-packet";
import { computeFreshIdeasWorkbenchPipeline } from "./workbench-pipeline";
import { computePaceSummary, createInitialPaceState } from "./pacing/serialization-pace-model";
import { countNonSpaceChars } from "./storyboard/preview-layout";
import {
  SURFACE_DETERMINISTIC_CREATED_AT_ISO,
  evaluatePaceBoardAdvisoryAndVoice,
  evaluateReviewHandoffAdvisoryAndVoice,
} from "./advisory/pace-review-advisor";
import {
  buildMyReviewTriageEnergyAndBrief,
  evaluateTaskBriefEnergyAndVoice,
} from "./advisory/task-triage-brief";

const REGISTERS: readonly KoreanSpeechRegister[] = ["haera", "haeyo", "hapsyo"];

describe("fresh-ideas & perspectives extreme-optimization behavioral invariance", () => {
  it("matches zero-allocation dialogue char scanner against Unicode whitespace regex across edge cases", () => {
    const samples = [
      "",
      "   \t\r\n  ",
      "첫 3컷 안 시선 정지와 반전 연출!",
      "ASCII 123 + 한글 대사\u00A0비분리공백\u3000전각공백\uFEFFBOM\u2003EMSPACE",
      "이모지 🎬✨ 대사 45자 예산 점검\n두 번째 줄\r\n세 번째 줄",
    ];

    for (const sample of samples) {
      const expected = sample.replace(/\s+/gu, "").length;
      expect(countEpisodeDialogueChars(sample)).toBe(expected);
      expect(countNonSpaceChars(sample)).toBe(expected);
    }
  });

  it("preserves zero register drift across all 36 (12 channels x 3 registers) compiled DFA expansions and invalidates LRU cache on option mutations", () => {
    const bundle = ingestFreshIdeasSources([
      {
        id: "inv-src-1",
        title: "주간 웹툰 3D 배경·선화 기준선 잠금 리포트",
        kind: "article",
        content:
          "3D 배경 투시는 42% 단축되지만 외곽선 두께 편차 때문에 재검수 반려가 3.2배 증가합니다. 하지만 초기 기준선 2개만 잠그면 마감 지연을 막을 수 있습니다.",
      },
    ]);
    const deconstruction = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstruction);
    const primaryLens = lenses[0]!;

    for (const channel of SUPPORTED_CHANNEL_OPTIONS) {
      for (const register of REGISTERS) {
        const draftA = expandLensToChannelDraft(primaryLens, channel.id, {
          registerOverride: register,
        });
        const draftB = expandLensToChannelDraft(primaryLens, channel.id, {
          registerOverride: register,
        });
        expect(Object.is(draftA, draftB)).toBe(true);
        expect(draftA.register).toBe(register);

        const joinedBody = [
          ...draftA.bodySectionsKo,
          draftA.preemptiveObjectionKo,
          draftA.closingCtaKo,
        ].join("\n");
        expect(detectKoreanRegisterDrift(joinedBody, register)).toBe(false);
      }
    }

    const baseDraft = expandLensToChannelDraft(primaryLens, "linkedin-kr", {
      registerOverride: "haeyo",
      bridgeForeignSourceToKorea: false,
      extraBannedPhrases: [],
    });
    const bridgedDraft = expandLensToChannelDraft(primaryLens, "linkedin-kr", {
      registerOverride: "haeyo",
      bridgeForeignSourceToKorea: true,
      extraBannedPhrases: [],
    });
    const bannedMutatedDraft = expandLensToChannelDraft(primaryLens, "linkedin-kr", {
      registerOverride: "haeyo",
      bridgeForeignSourceToKorea: false,
      extraBannedPhrases: ["재작업"],
    });

    expect(Object.is(baseDraft, bridgedDraft)).toBe(false);
    expect(bridgedDraft.openingHookKo).toContain("국내 주간 연재·협업 환경에서는");
    expect(Object.is(baseDraft, bannedMutatedDraft)).toBe(false);
    expect(bannedMutatedDraft.bodySectionsKo.join("\n")).not.toContain("재작업");

    const sampleSentence = "기존 공정을 점검한다! 오늘 기준선을 잠근다. 팀에 공유한다.";
    expect(localizeKoreanEditorialCopy(sampleSentence, { register: "haeyo" })).toBe(
      "기존 공정을 점검해요. 오늘 기준선을 잠가요. 팀에 공유할게요.",
    );
    expect(localizeKoreanEditorialCopy(sampleSentence, { register: "hapsyo" })).toBe(
      "기존 공정을 점검합니다. 오늘 기준선을 잠급니다. 팀에 공유하겠습니다.",
    );
    expect(localizeKoreanEditorialCopy(sampleSentence, { register: "haera" })).toBe(
      "기존 공정을 점검한다. 오늘 기준선을 잠근다. 팀에 공유한다.",
    );
  });

  it("두 벌로 적힌 조사는 앞말에 맞는 하나로 고르고, 작가가 쓴 다른 글은 그대로 둔다", () => {
    expect(localizeKoreanEditorialCopy("바다이(가) 열리고 새벽을(를) 지난다. 주인공과(와) 서울(으)로 간다. 하루은(는) 웃는다."))
      .toBe("바다가 열리고 새벽을 지난다. 주인공과 서울로 간다. 하루는 웃는다.");
    // 금지어를 바꿔 넣은 자리에서는 바뀐 말에 맞춘다.
    expect(localizeKoreanEditorialCopy("레버리지이(가) 크다.", { extraBannedPhrases: ["레버리지"] })).toBe("검증된 기준이 크다.");
    const original = "작가(이)라면 사과(와인 빛)를 바다(이름)에 적는다.\n이(가)로 시작한 줄이다. 은(는)도 앞말이 없다.";
    expect(localizeKoreanEditorialCopy(original)).toBe(original);
  });

  it("읽는 소리를 모르는 이름의 두 벌 조사가 초안에 남으면 복사 단추 옆 배지와 점검이 모두 알린다", () => {
    for (const [name, mark] of [["Luke", "이(가)"], ["Mark", "를(을)"]] as const) {
      const bundle = ingestFreshIdeasSources([{
        id: `src-${name}`, kind: "article", title: `${name}${mark} 바꾼 배경 기준선 잠금 리포트`,
        content: `${name}${mark} 중심으로 외곽선 두께 편차를 3.2배 줄였습니다. 초기 기준선 2개만 잠그면 마감 지연을 막을 수 있습니다.`,
      }]);
      const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
      const marked = lenses.map((lens) => auditAndNormalizeChannelDraft(expandLensToChannelDraft(lens, "linkedin-kr")))
        .filter((draft) => draft.normalizedMarkdown.includes(`${name}${mark}`));
      expect(marked.length, name).toBeGreaterThan(0);
      for (const { report, normalizedMarkdown } of marked) {
        expect(report.cleanPassed, name).toBe(false);
        expect(report.summaryBadgeKo, name).toContain("직접 고칠 곳");
        expect(auditFreshIdeasQualityAndSafety([], normalizedMarkdown).violations.map((item) => item.code), name).toContain("MECHANICAL_PARTICLE");
      }
    }
  });

  it("eliminates stateful /gi and /gu regex lastIndex alternation across repeated thesis deconstruction and task-brief evaluations", () => {
    const abstractSources = [
      {
        id: "regex-det-1",
        title: "시너지와 혁신 기반 민첩성 확보",
        kind: "article" as const,
        content: "synergy 및 innovation, agility, alignment, ownership, scalability 전략",
      },
    ];

    const baselineTerms = deconstructFreshIdeasThesis(
      ingestFreshIdeasSources(abstractSources),
    ).concreteBehaviorTerms;
    expect(baselineTerms.length).toBeGreaterThanOrEqual(6);

    for (let i = 0; i < 8; i += 1) {
      const freshSource = [
        {
          ...abstractSources[0]!,
          id: `regex-det-iter-${i}`,
        },
      ];
      const iterTerms = deconstructFreshIdeasThesis(
        ingestFreshIdeasSources(freshSource),
      ).concreteBehaviorTerms;
      expect(iterTerms).toEqual(baselineTerms);
    }

    const koBlocks = [
      { id: "b1", kind: "heading" as const, text: "12화 선화 지시서" },
      { id: "b2", kind: "paragraph" as const, text: "외곽선을 적당히 느낌 있게 알아서 예쁘게 정리해 주세요." },
      { id: "b3", kind: "checklist" as const, text: "선화/밑색 레이어 분리", checked: false },
    ];
    const enBlocks = [
      { id: "e1", kind: "heading" as const, text: "EP.12 Line Art Brief" },
      { id: "e2", kind: "paragraph" as const, text: "Please make it pop somehow as needed before lock." },
      { id: "e3", kind: "checklist" as const, text: "Separate ink & flat layers", checked: false },
    ];

    for (let i = 0; i < 8; i += 1) {
      const koReport = evaluateTaskBriefEnergyAndVoice({ blocks: koBlocks, lang: "ko" });
      expect(koReport.ambiguousTermCount).toBe(4);
      expect(koReport.detectedAmbiguousTerms).toEqual(["적당히", "느낌 있게", "알아서", "예쁘게"]);

      const enReport = evaluateTaskBriefEnergyAndVoice({ blocks: enBlocks, lang: "en" });
      expect(enReport.ambiguousTermCount).toBe(3);
      expect(enReport.detectedAmbiguousTerms).toEqual(["make it pop", "somehow", "as needed"]);
      expect(/[가-힣]/u.test(enReport.calibratedClipboardText)).toBe(false);
    }
  });

  it("masks confidential entities via fast-trigger + single-pass sentinel restore without double-masking pre-redacted tokens", () => {
    const benign = "3컷 오프닝에서 카메라 로우앵글과 역광 림라이트로 시선을 고정해요.";
    expect(deidentifyInternalDraftText(benign)).toBe(benign);

    const confidential =
      "(주)툰스튜디오와 네이버웹툰 파트너사는 Project Aurora 계약금 ₩ 1억 2,500만 원(담당 lead@example.com / 010-1234-5678 / 02-555-7890)을 [내부 프로젝트 비식별화] 기준으로 검토합니다.";
    const masked = deidentifyInternalDraftText(confidential);

    expect(masked).not.toContain("툰스튜디오");
    expect(masked).not.toContain("네이버웹툰");
    expect(masked).not.toContain("Project Aurora");
    expect(masked).not.toContain("1억 2,500만");
    expect(masked).not.toContain("lead@example.com");
    expect(masked).not.toContain("010-1234-5678");
    expect(masked).not.toContain("02-555-7890");
    expect(masked).not.toContain("\uE000");
    expect(masked).toContain("국내 기업 파트너사");
    expect(masked).toContain("국내 중견 파트너사");
    expect(masked).toContain("[내부 프로젝트 비식별화]");
    expect(masked).toContain("[비공개 매출·비용 구간]");
    expect(masked).toContain("[담당자 연락처 비식별화]");
    expect(deidentifyInternalDraftText(masked)).toBe(masked);
  });

  it("reuses single-pass parsed script in storyboard seed packets and caches/invalidates workbench pipeline snapshots", () => {
    const telemetry = extractEpisodeTelemetryForFreshIdeas({
      episodeTitleKo: "1화 클라이맥스",
      episodeNumber: 1,
      cuts: [
        { id: "c1", dialogueTexts: ["여기서 멈출 수 없어."], hasBg3d: true },
        { id: "c2", dialogueTexts: [], hasBg3d: false, isSilentAction: true },
        { id: "c3", dialogueTexts: ["기준선을 지금 잠근다."], hasBg3d: true },
      ],
    });

    const baseInput = {
      sourceTitle: "1화 클라이맥스 연출 리믹스",
      sourceSummaryKo: "3D 배경과 인물 클로즈업 선굵기 정합으로 첫 3컷 이탈률을 28% 줄인 제작 노트",
      episodeTelemetry: telemetry,
      customDraft: {
        enabled: false,
        promptOrGoalKo: "",
        kind: "article" as const,
        titleKo: "",
        contentKo: "",
        url: "",
        secondDocTitleKo: "",
        secondDocContentKo: "",
      },
      contrarianMode: "root-cause-flip" as const,
      preferredCoreLensId: "contrarian-take" as const,
      includeExtendedLens: false,
      swapCoreWithExtended: false,
      selectedExtendedLensId: null,
      crossLabsUnified: false,
      selectedLensIndex: 0,
      promotedHybridLens: null,
      selectedChannelId: "linkedin-kr" as const,
      selectedRegister: "haeyo" as const,
      bridgeForeignToKorea: false,
      seriesPartCount: 5 as const,
      dateIso: "2026-12-15",
      extraBannedPhrases: ["패러다임"],
    };

    const run1 = computeFreshIdeasWorkbenchPipeline(baseInput);
    const run2 = computeFreshIdeasWorkbenchPipeline({
      ...baseInput,
      customDraft: { ...baseInput.customDraft },
      extraBannedPhrases: ["패러다임"],
    });
    expect(Object.is(run1, run2)).toBe(true);

    const runMutated = computeFreshIdeasWorkbenchPipeline({
      ...baseInput,
      selectedRegister: "hapsyo",
    });
    expect(Object.is(run1, runMutated)).toBe(false);
    expect(runMutated.modeBDraft.register).toBe("hapsyo");

    const pkt3A = buildThreeCutStoryboardSeedPacket({
      lens: run1.activeLens,
      telemetry,
      sourceTitle: run1.effectiveTitle,
      register: "haeyo",
      cutCountOption: 3,
    });
    const pkt3B = buildThreeCutStoryboardSeedPacket({
      lens: run1.activeLens,
      telemetry,
      sourceTitle: run1.effectiveTitle,
      register: "haeyo",
      cutCountOption: 3,
    });
    const pkt4 = buildThreeCutStoryboardSeedPacket({
      lens: run1.activeLens,
      telemetry,
      sourceTitle: run1.effectiveTitle,
      register: "haeyo",
      cutCountOption: 4,
    });

    expect(Object.is(pkt3A, pkt3B)).toBe(true);
    expect(Object.is(pkt3A.parsedScript, pkt3A.canvasSeed.parsed)).toBe(true);
    expect(pkt3A.cuts).toHaveLength(3);
    expect(pkt4.cuts).toHaveLength(4);
    expect(Object.is(pkt3A, pkt4)).toBe(false);
  });

  it("enforces 5-advisor vote invariants, deterministic ISO timestamps, and zero Hangul leak in English perspectives engines", () => {
    const paceState = createInitialPaceState("weekly-60");
    const paceSummary = computePaceSummary(paceState);

    const paceEn = evaluatePaceBoardAdvisoryAndVoice({
      state: { ...paceState, episodeLabel: "EP.14 Climax" },
      summary: paceSummary,
      lang: "en",
      specialistSwap: "editorial-pd",
      voicePresetId: "concise-lead",
      privacyMaskEnabled: true,
    });

    expect(paceEn.forCount + paceEn.conditionalCount + paceEn.againstCount).toBe(5);
    expect(paceEn.freshIdeasPaceSeed.createdAtIso).toBe(SURFACE_DETERMINISTIC_CREATED_AT_ISO);
    expect(/[가-힣]/u.test(paceEn.calibratedMemoText)).toBe(false);
    expect(/[가-힣]/u.test(paceEn.consensusVerdict)).toBe(false);

    const handoffEn = evaluateReviewHandoffAdvisoryAndVoice({
      mode: "external-share",
      episodeOrSubmissionLabel: "EP.14 Master Proof",
      reviewerLabel: "Partner Lead (partner@example.com)",
      laneOrPermissionLabel: "Watermark Comment-Only",
      dueOrExpiryDays: 3,
      allowDownload: true,
      lang: "en",
      privacyMaskEnabled: true,
    });

    expect(handoffEn.forCount + handoffEn.conditionalCount + handoffEn.againstCount).toBe(5);
    expect(handoffEn.calibratedMemoText).not.toContain("partner@example.com");
    expect(/[가-힣]/u.test(handoffEn.calibratedMemoText)).toBe(false);

    const triageEn = buildMyReviewTriageEnergyAndBrief({
      items: [],
      allCount: 4,
      myCount: 0,
      lang: "en",
      energyState: "steady",
    });
    expect(triageEn.freshIdeasPaceSeed.createdAtIso).toBe(SURFACE_DETERMINISTIC_CREATED_AT_ISO);
    expect(/[가-힣]/u.test(triageEn.clipboardText)).toBe(false);
  });

  it("sustains sub-second high-throughput execution across uncached pipeline, 36-combo register DFA, deidentify, and perspectives benchmarks", () => {
    const telemetry = extractEpisodeTelemetryForFreshIdeas(null);
    const paceState = createInitialPaceState("weekly-60");
    const paceSummary = computePaceSummary(paceState);

    const t0 = performance.now();
    for (let i = 0; i < 60; i += 1) {
      computeFreshIdeasWorkbenchPipeline({
        sourceTitle: `벤치마크 회차 #${i}`,
        sourceSummaryKo: `회차 #${i}: 3D 배경 45% 구간에서 선화 두께 기준선을 2.4px로 고정해 재작업 시간을 38% 단축했습니다.`,
        episodeTelemetry: telemetry,
        customDraft: {
          enabled: false,
          promptOrGoalKo: "",
          kind: "article",
          titleKo: "",
          contentKo: "",
          url: "",
          secondDocTitleKo: "",
          secondDocContentKo: "",
        },
        contrarianMode: "root-cause-flip",
        preferredCoreLensId: "contrarian-take",
        includeExtendedLens: true,
        swapCoreWithExtended: false,
        selectedExtendedLensId: null,
        crossLabsUnified: false,
        selectedLensIndex: i % 5,
        promotedHybridLens: null,
        selectedChannelId: SUPPORTED_CHANNEL_OPTIONS[i % SUPPORTED_CHANNEL_OPTIONS.length]!.id,
        selectedRegister: REGISTERS[i % 3]!,
        bridgeForeignToKorea: i % 2 === 0,
        seriesPartCount: 5,
        dateIso: "2026-12-15",
        extraBannedPhrases: ["혁신적인", "게임 체인저"],
      });
    }
    const uncachedPipelineMs = performance.now() - t0;

    const samplePii =
      "(주)툰스튜디오 파트너사 Project Zeta ₩ 3억 5,000만 원 연락처 ops@example.com 010-9876-5432";
    const t1 = performance.now();
    for (let i = 0; i < 1000; i += 1) {
      deidentifyInternalDraftText(`${samplePii} #${i % 64}`);
    }
    const deidentify1kMs = performance.now() - t1;

    const t2 = performance.now();
    for (let i = 0; i < 400; i += 1) {
      evaluatePaceBoardAdvisoryAndVoice({
        state: paceState,
        summary: paceSummary,
        lang: i % 2 === 0 ? "ko" : "en",
        specialistSwap: i % 3 === 0 ? "editorial-pd" : "none",
      });
    }
    const perspectives400Ms = performance.now() - t2;

    expect(uncachedPipelineMs).toBeLessThan(1500);
    expect(deidentify1kMs).toBeLessThan(500);
    expect(perspectives400Ms).toBeLessThan(800);
  });
});
