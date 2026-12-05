// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import {
  FRESH_IDEAS_LENS_AFFINITY_STORAGE_KEY,
  FRESH_IDEAS_USER_CONFIG_STORAGE_KEY,
  type KoreanSpeechRegister,
} from "./fresh-ideas-contracts";
import {
  evaluateChannelDraftReadiness,
  expandLensToChannelDraft,
  SUPPORTED_CHANNEL_OPTIONS,
} from "./fresh-ideas-channels-localization";
import {
  extractStandaloneChannelCards,
  serializeChannelDraftWithHeadline,
} from "./fresh-ideas-channel-export-pack";
import {
  extractEpisodeTelemetryForFreshIdeas,
  formatMeasurementNeededPlaceholder,
} from "./fresh-ideas-episode-telemetry-adapter";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import {
  EXTENDED_LENS_PACK,
  generateFiveOrthogonalLenses,
  recommendHighestRoiLens,
} from "./fresh-ideas-lenses-engine";
import { auditFreshIdeasQualityAndSafety } from "./fresh-ideas-quality-ecosystem";
import { streamFreshIdeasRemixDraft } from "./fresh-ideas-streaming-cloud-bridge";
import {
  createFreshIdeasUserPrefsRepository,
  FRESH_IDEAS_PREFS_KEY,
  FRESH_IDEAS_PREFS_NAMESPACE,
} from "./fresh-ideas-user-prefs-repository";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

const { database } = vi.hoisted(() => {
  const store = new Map<string, string>();
  return {
    database: {
      kvGet: vi.fn(async (namespace: string, key: string) => store.get(`${namespace}/${key}`) ?? null),
      kvSet: vi.fn(async (namespace: string, key: string, raw: string) => {
        store.set(`${namespace}/${key}`, raw);
      }),
      seed: (namespace: string, key: string, raw: string) => {
        store.set(`${namespace}/${key}`, raw);
      },
      readRaw: (namespace: string, key: string) => store.get(`${namespace}/${key}`) ?? null,
      reset: () => {
        store.clear();
      },
    },
  };
});

vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  window.localStorage.clear();
  window.sessionStorage.clear();
  database.reset();
  database.kvGet.mockClear();
  database.kvSet.mockClear();
});

afterEach(cleanup);

describe("Track 1 Deliverables — Technical Mode B Specs, ROI Pre-Flight Gate #4, Anti-Fabrication, Mode C Chaining & SQLite Prefs", () => {
  it("1) expands frontend-product-spec and web3d-blender-choreography across all 3 Korean registers with 100pt Unslop audit", () => {
    expect(SUPPORTED_CHANNEL_OPTIONS.some((ch) => ch.id === "frontend-product-spec")).toBe(true);
    expect(SUPPORTED_CHANNEL_OPTIONS.some((ch) => ch.id === "web3d-blender-choreography")).toBe(true);

    const sampleUrl = "https://studio.local/spec-verification";
    const bundle = ingestFreshIdeasSources([
      {
        id: "spec-src",
        title: "스튜디오 3D 뷰포트 및 반응형 툴바 개편",
        kind: "article",
        content: "가시 컨트롤을 5~9개로 줄이고 3D 씬의 바닥 접지(Y=0)와 NPR 외곽선 정합성을 자동 검증한다.",
        url: sampleUrl,
      },
    ]);
    const decon = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, decon);
    const registers: readonly KoreanSpeechRegister[] = ["haera", "haeyo", "hapsyo"];

    for (const reg of registers) {
      const feDraft = expandLensToChannelDraft(lenses[0]!, "frontend-product-spec", {
        registerOverride: reg,
        bridgeForeignSourceToKorea: true,
      });
      const feText = [...feDraft.bodySectionsKo, feDraft.preemptiveObjectionKo, feDraft.closingCtaKo].join("\n");
      expect(feText).toContain("5~9");
      expect(feText).toContain("4.5:1");
      expect(feText).toContain("44x44px");
      expect(feText).toContain("prefers-reduced-motion");
      expect(feText).toContain("[word-break:keep-all]");
      expect(feText).toContain("overscroll-contain");
      expect(feText).toContain("동심원 반경");
      expect(feText).toContain("Vitest");
      expect(feText).toContain("Playwright");
      expect(evaluateChannelDraftReadiness(feDraft).passedChecksCount).toBe(4);
      expect(extractStandaloneChannelCards(feDraft).length).toBeGreaterThanOrEqual(4);

      const feAudit = auditFreshIdeasQualityAndSafety(lenses, feText, [sampleUrl], { expectedRegister: reg });
      expect(feAudit.passed).toBe(true);
      expect(feAudit.registerConsistent).toBe(true);
      expect(feAudit.score100).toBe(100);

      const web3dDraft = expandLensToChannelDraft(lenses[4]!, "web3d-blender-choreography", {
        registerOverride: reg,
        bridgeForeignSourceToKorea: true,
      });
      const web3dText = [
        ...web3dDraft.bodySectionsKo,
        web3dDraft.preemptiveObjectionKo,
        web3dDraft.closingCtaKo,
      ].join("\n");
      expect(web3dText).toMatch(/(?:18|35|85)mm/);
      expect(web3dText).toContain("deg");
      expect(web3dText).toContain("키-필");
      expect(web3dText).toContain("NPR");
      expect(web3dText).toContain("0 non-manifold");
      expect(web3dText).toContain("Principled BSDF 3~6");
      expect(web3dText).toContain("glbforge desktop-hero@1");
      expect(web3dText).toContain("mobile-hero@1");
      expect(web3dText).toContain("Z=0");
      expect(web3dText).toContain("Y=0");
      expect(web3dText).toContain("UV 커버리지");
      expect(web3dText).toContain("모바일 GPU");
      expect(evaluateChannelDraftReadiness(web3dDraft).passedChecksCount).toBe(4);
      expect(extractStandaloneChannelCards(web3dDraft).length).toBeGreaterThanOrEqual(4);

      const web3dAudit = auditFreshIdeasQualityAndSafety(lenses, web3dText, [sampleUrl], {
        expectedRegister: reg,
      });
      expect(web3dAudit.passed).toBe(true);
      expect(web3dAudit.registerConsistent).toBe(true);
      expect(web3dAudit.score100).toBe(100);
    }

    const mdExport = serializeChannelDraftWithHeadline(
      expandLensToChannelDraft(lenses[0]!, "web3d-blender-choreography"),
      "metricOrSceneKo",
    );
    expect(mdExport).toContain("[Web3D·Blender 3D 연출 스펙]");
  });

  it("2) deterministically scores highest ROI lens across all 5 context signal families (Lenses 01~05)", () => {
    // Lens 03: tabular CSV numeric anchors
    const csvBundle = ingestFreshIdeasSources([
      {
        id: "roi-csv",
        title: "회차별 공정 리드타임 시트",
        kind: "sheet-csv",
        content: "공정,소요시간,반려율\n콘티,110,12\n선화보정,285,44",
      },
    ]);
    const csvDecon = deconstructFreshIdeasThesis(csvBundle);
    const csvLenses = generateFiveOrthogonalLenses(csvBundle, csvDecon);
    const csvRoi = recommendHighestRoiLens(csvLenses, csvDecon, csvBundle.structuralAnchors);
    expect(csvRoi.lensId).toBe("data-evidence-angle");
    expect(csvRoi.lensIndex).toBe(2);
    expect(csvRoi.reasonOneLineEn).not.toMatch(/[가-힣]/u);

    // Lens 01: speaker clash + reader objections
    const clashBundle = ingestFreshIdeasSources([
      {
        id: "roi-clash",
        title: "검수 기준 회의록",
        kind: "meeting-transcript",
        content:
          "김PD: 외곽선이 얇아 감정선이 깨진다.\n박작가: 하지만 전면 재작화는 일정상 불가능하다. 왜 항상 마감 전날 지적하나요?",
      },
    ]);
    const clashDecon = deconstructFreshIdeasThesis(clashBundle);
    const clashLenses = generateFiveOrthogonalLenses(clashBundle, clashDecon);
    const clashRoi = recommendHighestRoiLens(clashLenses, clashDecon, clashBundle.structuralAnchors);
    expect(clashRoi.lensId).toBe("contrarian-take");
    expect(clashRoi.lensIndex).toBe(0);

    // Lens 02: user-bound lived experience
    const storyBundle = ingestFreshIdeasSources([
      {
        id: "roi-story",
        title: "야간 마감 리터칭 노트",
        kind: "article",
        content: "마감 직전 수정 루프를 끊기 위해 규칙을 바꾼 현장 기록.",
      },
    ]);
    const storyDecon = deconstructFreshIdeasThesis(storyBundle);
    const storyLenses = generateFiveOrthogonalLenses(storyBundle, storyDecon, {
      personalExperienceNoteKo: "지난주 12화 마감 2시간 전에 외곽선 누락 15컷을 직접 고쳤다",
    });
    const storyRoi = recommendHighestRoiLens(storyLenses, storyDecon, storyBundle.structuralAnchors);
    expect(storyRoi.lensId).toBe("personal-story-hook");
    expect(storyRoi.lensIndex).toBe(1);

    // Lens 04: process diagram flow
    const flowBundle = ingestFreshIdeasSources([
      {
        id: "roi-flow",
        title: "콘티에서 식자까지 공정 흐름",
        kind: "visual-diagram",
        content: "콘티 확정 -> 3D 카메라 배치 -> 선화 보정 -> 최종 식자",
      },
    ]);
    const flowDecon = deconstructFreshIdeasThesis(flowBundle);
    const flowLenses = generateFiveOrthogonalLenses(flowBundle, flowDecon);
    const flowRoi = recommendHighestRoiLens(flowLenses, flowDecon, flowBundle.structuralAnchors);
    expect(flowRoi.lensId).toBe("practical-playbook");
    expect(flowRoi.lensIndex).toBe(3);

    // Lens 05: regulated / IP legal risk blind spot
    const legalBundle = ingestFreshIdeasSources([
      {
        id: "roi-legal",
        title: "2차 저작물 라이선스 계약 조항 검토",
        kind: "article",
        content: "외부 배경 에셋의 저작권 계약과 라이선스 계약 범위를 출고 전 점검한다.",
      },
    ]);
    const legalDecon = deconstructFreshIdeasThesis(legalBundle);
    const legalLenses = generateFiveOrthogonalLenses(legalBundle, legalDecon);
    const legalRoi = recommendHighestRoiLens(legalLenses, legalDecon, legalBundle.structuralAnchors);
    expect(legalRoi.lensId).toBe("what-they-missed");
    expect(legalRoi.lensIndex).toBe(4);
  });

  it("3) enforces strict [측정 필요: ...] anti-fabrication brackets in lenses, extended pack, and empty episode telemetry", () => {
    const bundle = ingestFreshIdeasSources([
      { id: "no-num", title: "선화 검수 규칙", kind: "article", content: "반복 수정 구간을 먼저 고정한다." },
    ]);
    const decon = deconstructFreshIdeasThesis(bundle);
    const lenses = generateFiveOrthogonalLenses(bundle, decon);

    expect(lenses[2]!.angleKo).toContain("[측정 필요: 최근 4주간");
    for (const ph of lenses[2]!.retrievalPlaceholdersKo ?? []) {
      expect(ph).toMatch(/^\[측정 필요:\s*.+\]$/u);
    }

    const unitEconDef = EXTENDED_LENS_PACK.find((d) => d.id === "unit-economics")!;
    const unitEconCard = unitEconDef.buildCard(bundle, decon);
    for (const ph of unitEconCard.retrievalPlaceholdersKo ?? []) {
      expect(ph).toMatch(/^\[측정 필요:\s*.+\]$/u);
    }

    const emptyTelemetry = extractEpisodeTelemetryForFreshIdeas({ episodeTitleKo: "빈 1화", pages: [] });
    expect(emptyTelemetry.measurementPlaceholdersKo).toHaveLength(3);
    for (const ph of emptyTelemetry.measurementPlaceholdersKo) {
      expect(ph).toMatch(/^\[측정 필요:\s*.+\]$/u);
    }
    expect(emptyTelemetry.diagnosticNoteKo).toContain("[측정 필요: ");
    expect(formatMeasurementNeededPlaceholder("GLB 바이트")).toBe("[측정 필요: GLB 바이트]");
  });

  it("4) persists user preferences & lens affinity in SQLite/OPFS with one-shot legacy localStorage migration and forwards streaming options", async () => {
    const kvMap = new Map<string, string>();
    const db = {
      kvGet: vi.fn(async (ns: string, k: string) => kvMap.get(`${ns}/${k}`) ?? null),
      kvSet: vi.fn(async (ns: string, k: string, v: string) => {
        kvMap.set(`${ns}/${k}`, v);
      }),
    };
    const legacyConfigRaw = JSON.stringify({
      schemaVersion: "2.0.0",
      preferredChannels: ["frontend-product-spec", "linkedin-kr"],
      defaultKoreanRegister: "hapsyo",
      extraBannedPhrases: ["마법솔루션"],
      enableUnslopRedlines: true,
      personalExperienceNoteKo: "지난주 배포 직전 오버플로 3건을 막았다",
    });
    const legacyAffinityRaw = JSON.stringify({ "practical-playbook": 4, "contrarian-take": 1 });
    const readLegacyConfig = vi.fn(() => legacyConfigRaw);
    const readLegacyAffinity = vi.fn(() => legacyAffinityRaw);

    const repo = createFreshIdeasUserPrefsRepository({
      acquireDatabase: async () => db,
      readLegacyConfig,
      readLegacyAffinity,
    });

    const firstLoad = await repo.load();
    expect(firstLoad.hydratedFromStore).toBe(true);
    expect(firstLoad.migratedFromLegacy).toBe(true);
    expect(firstLoad.record.config.defaultKoreanRegister).toBe("hapsyo");
    expect(firstLoad.record.config.preferredChannels[0]).toBe("frontend-product-spec");
    expect(firstLoad.record.config.extraBannedPhrases).toContain("마법솔루션");
    expect(firstLoad.record.config.personalExperienceNoteKo).toContain("오버플로 3건");
    expect(firstLoad.preferredLensId).toBe("practical-playbook");
    expect(db.kvSet).toHaveBeenCalledWith(FRESH_IDEAS_PREFS_NAMESPACE, FRESH_IDEAS_PREFS_KEY, expect.any(String));

    // Second load reads from SQLite/OPFS without re-reading legacy localStorage (one-shot migration)
    const secondLoad = await repo.load();
    expect(secondLoad.migratedFromLegacy).toBe(false);
    expect(readLegacyConfig).toHaveBeenCalledTimes(1);

    await repo.recordLensAffinity("data-evidence-angle");
    await repo.saveConfig({ ...secondLoad.record.config, defaultKoreanRegister: "haera" });
    const thirdLoad = await repo.load();
    expect(thirdLoad.record.config.defaultKoreanRegister).toBe("haera");
    expect(thirdLoad.record.lensAffinity["data-evidence-angle"]).toBe(1);

    // Streaming parity: extraBannedPhrases & selectedHeadlineKey forwarded
    const bundle = ingestFreshIdeasSources([
      { id: "st-1", title: "스튜디오 기준선", kind: "article", content: "기준선 점검으로 재작업을 줄인다." },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    let streamed = "";
    const gen = streamFreshIdeasRemixDraft({
      lens: lenses[0]!,
      channelId: "frontend-product-spec",
      registerOverride: "haeyo",
      extraBannedPhrases: ["재작업"],
      selectedHeadlineKey: "tensionQuestionKo",
      chunkDelayMs: 0,
    });
    for await (const chunk of gen) {
      streamed = chunk.accumulatedText;
    }
    expect(streamed).toContain("왜 통념 뒤집기 관점을 놓치면");
    expect(streamed).not.toContain("재작업");
  });

  it("5) integrates ROI CTA, English 0% Hangul ROI strip, Mode C state persistence, drawer trigger jump, 6-card grid, progressive disclosure, synced experience input & SQLite hydration in UI", async () => {
    window.localStorage.setItem(
      FRESH_IDEAS_USER_CONFIG_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: "2.0.0",
        preferredChannels: ["web3d-blender-choreography"],
        defaultKoreanRegister: "hapsyo",
        extraBannedPhrases: ["테스트금칙어"],
        enableUnslopRedlines: true,
        personalExperienceNoteKo: "OPFS 이관된 실경험 회고 메모",
      }),
    );
    window.localStorage.setItem(
      FRESH_IDEAS_LENS_AFFINITY_STORAGE_KEY,
      JSON.stringify({ "data-evidence-angle": 3 }),
    );

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="침수 도서관 3D 뷰포트 기획"
        sourceSummaryKo="주간 70컷에서 3D 배경 45%를 처리할 때 선굵기 기준선과 테스트금칙어 표현을 정리한다."
      />,
    );

    // SQLite/OPFS one-shot legacy migration + synced experience input on Lens 02
    await waitFor(() => {
      expect(database.readRaw(FRESH_IDEAS_PREFS_NAMESPACE, FRESH_IDEAS_PREFS_KEY)).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("fresh-ideas-v2-lens-02"));
    expect((screen.getByTestId("fresh-ideas-experience-slot-input") as HTMLInputElement).value).toBe(
      "OPFS 이관된 실경험 회고 메모",
    );

    // Progressive disclosure <details> for Cross-Labs & Extended Lens Pack with active count badge
    const disclosure = screen.getByTestId("fresh-ideas-advanced-lenses-disclosure");
    expect(disclosure.tagName).toBe("DETAILS");
    expect(screen.getByTestId("fresh-ideas-advanced-lenses-count-badge").textContent).toContain("0개 활성");

    // 5-card grid -> toggle extended lens -> 6-card responsive grid (sm:grid-cols-3 lg:grid-cols-6)
    const lensGrid = screen.getByTestId("fresh-ideas-lens-grid");
    expect(lensGrid.className).toContain("sm:grid-cols-5");
    fireEvent.click(screen.getByTestId("fresh-ideas-toggle-extended-lens"));
    expect(lensGrid.className).toContain("sm:grid-cols-3 lg:grid-cols-6");
    expect(screen.getByTestId("fresh-ideas-advanced-lenses-count-badge").textContent).toContain("1개 활성");

    // Mode A Pre-Flight Gate #4 ROI strip + English 0% Hangul check + 1-click jump to Mode B
    const roiStrip = screen.getByTestId("fresh-ideas-roi-recommendation");
    expect(roiStrip.textContent).toContain("추천 우선순위");
    expect(screen.getByTestId("fresh-ideas-roi-expand-btn").className).toContain("min-h-11");

    useI18n.setState({ lang: "en" });
    await waitFor(() => {
      expect(screen.getByTestId("fresh-ideas-roi-recommendation").textContent).not.toMatch(/[가-힣]/u);
      expect(screen.getByTestId("fresh-ideas-roi-expand-btn").textContent).toContain("Expand This Lens");
    });
    useI18n.setState({ lang: "ko" });

    fireEvent.click(screen.getByTestId("fresh-ideas-roi-expand-btn"));
    expect(screen.getByTestId("fresh-ideas-mode-b-panel")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-channel-frontend-product-spec")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-channel-web3d-blender-choreography")).toBeTruthy();

    // Select frontend-product-spec channel & stream with selected tensionQuestionKo headline
    fireEvent.click(screen.getByTestId("fresh-ideas-channel-frontend-product-spec"));
    expect(screen.getByTestId("fresh-ideas-mode-b-panel").textContent).toContain("prefers-reduced-motion");
    fireEvent.click(screen.getByTestId("fresh-ideas-headline-variant-tensionQuestionKo"));
    fireEvent.click(screen.getByTestId("fresh-ideas-stream-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("fresh-ideas-stream-output").textContent).toContain("100%");
    });

    // Source Drawer trigger router -> 1-click jump straight to Mode C Voice Card tab
    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    fireEvent.change(screen.getByTestId("fresh-ideas-trigger-input"), {
      target: { value: "내 문체로만 말투 바꿔줘" },
    });
    const jumpBtn = screen.getByTestId("fresh-ideas-jump-to-skill-chain-btn");
    expect(jumpBtn.className).toContain("min-h-11");
    fireEvent.click(jumpBtn);

    const chainWorkbench = screen.getByTestId("fresh-ideas-skill-chaining-workbench");
    expect(within(chainWorkbench).getByTestId("fresh-ideas-voice-panel")).toBeTruthy();
    // extraBannedPhrases wired into Voice Card output
    expect(within(chainWorkbench).getByTestId("fresh-ideas-voice-draft-output").textContent).not.toContain(
      "테스트금칙어",
    );

    // Enter custom Voice Card sample, switch to Mode A & Mode B, then return to Mode C -> state MUST persist!
    const voiceInput = within(chainWorkbench).getByTestId("fresh-ideas-voice-sample-input");
    fireEvent.change(voiceInput, {
      target: { value: "핵심 수치부터 공유합니다. 이번 주 기준선을 확정합니다." },
    });
    fireEvent.click(within(chainWorkbench).getByTestId("fresh-ideas-voice-sample-apply-btn"));
    expect(within(chainWorkbench).getByTestId("fresh-ideas-voice-card-snapshot").textContent).toContain(
      "직접 입력한 본인 문체 샘플",
    );

    // Also switch Energy chronotype & specialist swap, then bounce across Mode A -> Mode B -> Mode C
    fireEvent.click(within(chainWorkbench).getByTestId("fresh-ideas-chain-tab-energy"));
    fireEvent.click(within(chainWorkbench).getByTestId("fresh-ideas-energy-chronotype-night"));
    fireEvent.click(within(chainWorkbench).getByTestId("fresh-ideas-energy-state-fried"));

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-a-5-lens"));
    expect(screen.getByTestId("fresh-ideas-mode-a-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    expect(screen.getByTestId("fresh-ideas-mode-b-panel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));

    // Energy tab & chronotype & Voice sample all persisted intact across tab switches!
    expect(within(chainWorkbench).getByTestId("fresh-ideas-energy-panel")).toBeTruthy();
    expect(within(chainWorkbench).getByTestId("fresh-ideas-energy-panel").textContent).toContain("21:00~23:30");
    fireEvent.click(within(chainWorkbench).getByTestId("fresh-ideas-chain-tab-voice"));
    expect(within(chainWorkbench).getByTestId("fresh-ideas-voice-card-snapshot").textContent).toContain(
      "직접 입력한 본인 문체 샘플",
    );
  });
});
