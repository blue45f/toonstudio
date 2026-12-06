// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  EMPTY_CREATOR_GROWTH_IP_STATE,
  createWebtoonAdaptationPlan,
  type CreatorGrowthIpState,
} from "../growth-ip/creator-growth-ip-model";
import { SocialShareSection } from "../growth-ip/sections/GrowthExpansionSections";
import { consumePendingStudioScriptSeedForWork } from "../lettering/studio-pending-script-seed";
import { StudioFreshIdeasPlanningHandoffBar } from "../planning/StudioFreshIdeasPlanningHandoffBar";
import {
  ensureStudioProjectPlanning,
  readStudioProjectPlanning,
} from "../planning/studio-planning-store";
import {
  ensureStudioProjectFeatureSuite,
  readStudioProjectFeatureSuite,
} from "../studio-project-feature-suite-store";
import {
  loadFreshIdeasUserConfig,
  saveFreshIdeasUserConfig,
} from "./fresh-ideas-contracts";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
} from "./fresh-ideas-ingest-deconstruct";
import { generateFiveOrthogonalLenses } from "./fresh-ideas-lenses-engine";
import { runFreshIdeasModeCWorkflow } from "./fresh-ideas-quality-ecosystem";
import { buildSerializedArcBiblePack } from "./fresh-ideas-series-arc-and-sharpen";
import { createFreshIdeasUserPrefsRepository } from "./fresh-ideas-user-prefs-repository";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

describe("@generate-fresh-ideas v2.6 — SQLite/OPFS 설정 영속성 및 다회차 연재 아크 작업대 양방향 반영 검증", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("1) SQLite/OPFS freshIdeasUserPrefs 및 워크벤치가 맞춤 용어집과 개인 보이스 샘플을 영속 복원하고 4대 스킬 내보내기를 제공한다", async () => {
    const kvMap = new Map<string, string>();
    const repo = createFreshIdeasUserPrefsRepository({
      acquireDatabase: async () => ({
        kvGet: async (ns, key) => kvMap.get(`${ns}:${key}`) ?? null,
        kvSet: async (ns, key, val) => {
          kvMap.set(`${ns}:${key}`, val);
        },
      }),
      readLegacyConfig: () => null,
      readLegacyAffinity: () => null,
    });

    await repo.saveConfig({
      schemaVersion: "2.0.0",
      preferredChannels: ["podcast-sheet", "linkedin-kr"],
      defaultKoreanRegister: "haeyo",
      extraBannedPhrases: ["혁신적인"],
      enableUnslopRedlines: true,
      personalExperienceNoteKo: "지난 회차 콘티 재작업 2회",
      customGlossarySpec: "레퍼->레퍼런스, 가독률->가독성",
      voicePresetId: "custom-sample",
      customVoiceSampleKo: "결론부터 짧게 공유해요. 핵심 지표만 먼저 맞춥시다.",
    });

    const loaded = await repo.load();
    expect(loaded.hydratedFromStore).toBe(true);
    expect(loaded.record.config.customGlossarySpec).toBe("레퍼->레퍼런스, 가독률->가독성");
    expect(loaded.record.config.voicePresetId).toBe("custom-sample");
    expect(loaded.record.config.customVoiceSampleKo).toContain("결론부터 짧게 공유해요");

    // 브라우저 즉시 부트스트랩 스냅샷 저장 후 워크벤치 마운트 시 Mode B/C 동시 복원 확인
    saveFreshIdeasUserConfig(loaded.record.config);
    expect(loadFreshIdeasUserConfig().customGlossarySpec).toBe("레퍼->레퍼런스, 가독률->가독성");

    const clipboardWrite = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: clipboardWrite },
    });

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="주간 연재 콘티 자동화 회고"
        sourceSummaryKo="배경 3D 비중이 45%를 넘을 때 선화 굵기 불일치로 수정 시간이 2.1배 증가한 원인을 점검한다."
      />,
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-b-channel-draft"));
    const glossaryInput = screen.getByTestId("fresh-ideas-mode-b-glossary-input") as HTMLInputElement;
    expect(glossaryInput.value).toBe("레퍼->레퍼런스, 가독률->가독성");

    // Mode C 4대 스킬 탭 내보내기 패리티 및 보이스 샘플 영속 복원 확인
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    expect(screen.getByTestId("fresh-ideas-download-perspectives-md-btn")).toBeTruthy();
    fireEvent.click(screen.getByTestId("fresh-ideas-download-perspectives-md-btn"));

    fireEvent.click(screen.getByTestId("fresh-ideas-chain-tab-energy"));
    fireEvent.click(screen.getByTestId("fresh-ideas-copy-energy-plan-btn"));
    expect(screen.getByTestId("fresh-ideas-download-energy-md-btn")).toBeTruthy();

    fireEvent.click(screen.getByTestId("fresh-ideas-chain-tab-voice"));
    expect(screen.getByTestId("fresh-ideas-voice-sample-clear-btn")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-voice-card-snapshot").textContent).toContain(
      "직접 입력한 본인 문체 샘플",
    );
    expect(screen.getByTestId("fresh-ideas-download-voice-md-btn")).toBeTruthy();

    // 샘플 해제 클릭 시 기본 프리셋으로 복귀하고 영속 설정도 즉시 갱신됨
    fireEvent.click(screen.getByTestId("fresh-ideas-voice-sample-clear-btn"));
    expect(loadFreshIdeasUserConfig().customVoiceSampleKo).toBe("");
    expect(loadFreshIdeasUserConfig().voicePresetId).toBe("concise-lead");
  });

  it("2) Growth & IP SocialShareSection에서 4부작 연재 아크를 각색 회차·보이스 대사에 비파괴 반영하고 1클릭 원자 복원(Undo)한다", () => {
    const initialChapters = [
      {
        id: "orig-ch-1",
        title: "1장 · 프롤로그",
        summary: "주인공이 첫 사건 현장에 도착한다.",
        wordCount: 1200,
        status: "published" as const,
      },
    ];
    const initialGrowthState: CreatorGrowthIpState = {
      ...structuredClone(EMPTY_CREATOR_GROWTH_IP_STATE),
      synopsis: {
        ...EMPTY_CREATOR_GROWTH_IP_STATE.synopsis,
        title: "별빛 아틀리에 연대기",
        logline: "마감 직전 스튜디오의 반전 서사",
        premise: "원본 기획 전제",
      },
      novelChapters: initialChapters,
      adaptationEpisodes: createWebtoonAdaptationPlan(initialChapters, 2),
      voiceDialogues: [],
    };

    let latestState = initialGrowthState;
    function Harness() {
      const [state, setState] = useState<CreatorGrowthIpState>(initialGrowthState);
      return (
        <MemoryRouter>
          <SocialShareSection
            state={state}
            update={(updater) => {
              setState((prev) => {
                const next = updater(prev);
                latestState = next;
                return next;
              });
            }}
            notify={() => undefined}
            notice=""
          />
        </MemoryRouter>
      );
    }

    render(<Harness />);

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-series-count-4"));
    fireEvent.click(screen.getByTestId("fresh-ideas-export-series-arc-btn"));

    const applyArcBtn = screen.getByTestId("growth-share-apply-arc-btn");
    fireEvent.click(applyArcBtn);

    // 원본 1장 보존 + 4부작 회차 추가 = 총 5장, 보이스 리허설 대사 4화 * 3컷 = 12컷 반영
    expect(latestState.novelChapters).toHaveLength(5);
    expect(latestState.novelChapters[0]?.id).toBe("orig-ch-1");
    expect(latestState.novelChapters[1]?.title).toContain("[연재 아크 1화]");
    expect(latestState.novelChapters[4]?.title).toContain("[연재 아크 4화]");
    expect(latestState.voiceDialogues).toHaveLength(12);
    expect(latestState.synopsis.premise).toContain("원본 기획 전제");
    expect(latestState.synopsis.premise).toContain("[4부작 연재 아크]");

    // 1클릭 되돌리기 시 원본 1장 및 보이스 대사 0건으로 100% 복원
    fireEvent.click(screen.getByTestId("growth-share-undo-remix-btn"));
    expect(latestState.novelChapters).toHaveLength(1);
    expect(latestState.voiceDialogues).toHaveLength(0);
    expect(latestState.synopsis.premise).toBe("원본 기획 전제");
  });

  it("3) Story Planning 핸드오프 바에서 3부작(회차당 4컷) 연재 아크를 시즌 전 회차·기획 컷에 반영하고 편집기 핸드오프 및 전체 시즌 복원을 수행한다", () => {
    const projectId = "proj-arc-planning-test";
    const initialPlanning = ensureStudioProjectPlanning(window.localStorage, projectId);
    expect(initialPlanning.plans).toHaveLength(1);
    const initialSuite = ensureStudioProjectFeatureSuite(window.localStorage, projectId);
    const baselineBeatCount = initialSuite.storyBeats.length;

    const bundle = ingestFreshIdeasSources([
      {
        id: "src-arc",
        kind: "article",
        title: "옥상 추격전 3부작 기획",
        content:
          "1화 옥상 대치에서 단서를 발견하고, 2화 지하 서버실에서 함정이 발동하며, 3화 새벽 결단으로 판을 뒤집는다.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const modeC = runFreshIdeasModeCWorkflow({
      sourceTitle: "옥상 추격전 3부작 기획",
      targetPersonaKo: "웹툰 PD·연출 담당자",
      lenses,
      seriesPartCount: 3,
      register: "haeyo",
    });
    const arcPack = buildSerializedArcBiblePack({
      modeC,
      lenses,
      sourceTitle: "옥상 추격전",
      register: "haeyo",
      cutCountOption: 4,
    });
    expect(arcPack.partCount).toBe(3);
    expect(arcPack.totalArcCuts).toBe(12);

    let replacedState = initialPlanning;
    let bannerMsg = "";

    render(
      <StudioFreshIdeasPlanningHandoffBar
        projectId={projectId}
        targetPlan={initialPlanning.plans[0]}
        bibleCharacters={[{ id: "char-1", name: "서윤" }]}
        bibleLocations={[{ id: "loc-1", name: "옥상 전망대" }]}
        storySeedNotice={null}
        storyboardPacketNotice={null}
        seriesArcNotice={arcPack}
        seedAppliedBannerKo={null}
        activeBindingSource="empty"
        activeCutCount={0}
        onSavePlan={() => true}
        onReplacePlanningState={(next) => {
          replacedState = next;
        }}
        onSetBannerMessage={(msg) => {
          bannerMsg = msg;
        }}
        onEnqueueLivingSpecBatch={() => undefined}
        onPlotrAtelierSynced={() => undefined}
      />,
    );

    expect(screen.getByTestId("story-planning-series-arc-banner")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-planning-apply-series-arc-btn"));

    const savedAfterApply = readStudioProjectPlanning(window.localStorage, projectId);
    expect(savedAfterApply?.plans).toHaveLength(3);
    expect(replacedState.plans).toHaveLength(3);
    expect(savedAfterApply?.season.episodeOrder).toHaveLength(3);
    expect(savedAfterApply?.season.targetEpisodeCount).toBe(3);
    expect(savedAfterApply?.plans[0]?.hookDesign?.nextOpening.length).toBeGreaterThan(0);
    expect(savedAfterApply?.plans[2]?.targetCutCount).toBe(4);
    expect(readStudioProjectFeatureSuite(window.localStorage, projectId)?.storyBeats).toHaveLength(
      baselineBeatCount + 12,
    );
    expect(bannerMsg).toContain("3부작 연재 아크(12컷)");

    // 통합 대본 편집기 콘티 링크 클릭 시 대기 스크립트 시드 스테이징 확인
    const editorLink = screen.getByTestId("story-planning-open-arc-editor-link");
    editorLink.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(editorLink);
    const stagedSeed = consumePendingStudioScriptSeedForWork(projectId, window.sessionStorage);
    expect(stagedSeed).not.toBeNull();
    expect(stagedSeed?.cutCount).toBe(12);

    // 1클릭 되돌리기 시 추가된 2·3화가 제거되고 초기 1화 상태 및 기준 비트 수로 원자 복원됨
    fireEvent.click(screen.getByTestId("story-planning-undo-fresh-seed-btn"));
    const restoredPlanning = readStudioProjectPlanning(window.localStorage, projectId);
    expect(restoredPlanning?.plans).toHaveLength(1);
    expect(restoredPlanning?.plans[0]?.title).toBe("1화");
    expect(restoredPlanning?.season.episodeOrder).toHaveLength(1);
    expect(readStudioProjectFeatureSuite(window.localStorage, projectId)?.storyBeats).toHaveLength(
      baselineBeatCount,
    );
  });
});
