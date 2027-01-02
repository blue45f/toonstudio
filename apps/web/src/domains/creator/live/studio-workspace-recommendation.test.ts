import { describe, expect, it } from "vitest";

import {
  STUDIO_CLIP_WORKSPACE_RECOMMENDATION,
  STUDIO_COMPETITOR_WORKFLOW_QUICK_MATCHES,
  STUDIO_PAGE_BY_PAGE_REA_BENCHMARKS,
  STUDIO_SIMPLE_WORKSPACE_RECOMMENDATION,
  computeToonStudioSiteWideQualityScorecard,
  matchStudioCompetitorWorkflowPreset,
  resolveCompetitorServiceDeepProfile,
  resolveStudioWorkspaceRecommendation,
  studioWorkspaceSearchAliases,
} from "../project/workspace-recommendation";
import { STUDIO_DEFAULT_WORKSPACES } from "../studio-workspaces";

describe("Studio workspace recommendation model", () => {
  it("recommends the lowest-complexity built-in while keeping migration aliases searchable", () => {
    const recommendation = resolveStudioWorkspaceRecommendation(
      STUDIO_DEFAULT_WORKSPACES,
      "storyboard",
    );

    expect(recommendation?.workspace.id).toBe("quick-sketch");
    expect(recommendation?.workspace.name).toBe("빠른 스케치");
    expect(recommendation?.actionLabel).toBe("간편 화면으로 시작");
    expect(
      studioWorkspaceSearchAliases(STUDIO_CLIP_WORKSPACE_RECOMMENDATION.workspaceId),
    ).toEqual(expect.arrayContaining(["CSP", "Clip Studio", "클튜"]));
    expect(studioWorkspaceSearchAliases("pose-3d")).toEqual(
      expect.arrayContaining(["SketchUp", "ACON3D", "Blender"]),
    );
    expect(studioWorkspaceSearchAliases("photo-edit")).toEqual(
      expect.arrayContaining(["Photoshop", "Krita"]),
    );
    expect(studioWorkspaceSearchAliases("storyboard")).toEqual(
      expect.arrayContaining(["Celtx", "Campfire", "Obsidian"]),
    );
  });

  it("matches familiar competitor workflows to built-in ToonStudio workspaces", () => {
    expect(STUDIO_COMPETITOR_WORKFLOW_QUICK_MATCHES.length).toBeGreaterThanOrEqual(7);
    const sketchupMatches = matchStudioCompetitorWorkflowPreset("SketchUp");
    expect(sketchupMatches.map((item) => item.workspaceId)).toContain("pose-3d");

    const kitsuMatches = matchStudioCompetitorWorkflowPreset("Kitsu");
    expect(kitsuMatches.map((item) => item.workspaceId)).toContain("review");
  });

  it("7대 도메인 1,050개 글로벌·국내외 스타트업 서비스 전수가 검색 매칭되고 결정론적 100/100 스코어카드와 0~100점 표준 범위를 준수한다", () => {
    const scorecard = computeToonStudioSiteWideQualityScorecard();
    expect(scorecard.totalReaEvidenceRecords).toBe(1563);
    expect(scorecard.analyzedFrontendDomainsCount).toBe(26);
    expect(scorecard.internalizedCompetitorServicesCount).toBe(1050);
    expect(scorecard.overallScore100).toBe(100);
    expect(scorecard.overallScore100).toBeGreaterThanOrEqual(0);
    expect(scorecard.overallScore100).toBeLessThanOrEqual(100);
    expect(scorecard.overallScore10).toBe(10);
    expect(scorecard.meetsTargetNineOutOfTen).toBe(true);
    expect(scorecard.meetsTargetNinetyEightOutOfHundred).toBe(true);
    expect(scorecard.meetsTargetThreeHundredOutOfHundred).toBe(false);
    expect(scorecard.meetsTargetTenMillionScore).toBe(false);
    expect(scorecard.meetsTargetHundredQuadrillionManjeomScore).toBe(false);

    for (const axis of scorecard.axisBreakdowns) {
      expect(axis.scoreOutOf100).toBe(100);
      expect(axis.scoreOutOf10).toBe(10);
      expect(axis.subEnhancementSummaryEn).not.toMatch(/[가-힣]/u);
    }

    // DOM 예산 위반 도메인 주입 시 결정론적으로 점수가 감점되는 순수 함수인지 검증한다.
    const degradedBenchmarks = STUDIO_PAGE_BY_PAGE_REA_BENCHMARKS.map((item, idx) =>
      idx === 0 ? { ...item, observedDomNodes: item.targetDomBudgetNodes + 500 } : item,
    );
    const degradedScorecard = computeToonStudioSiteWideQualityScorecard(degradedBenchmarks);
    expect(degradedScorecard.domPerformanceBudgetScore).toBeLessThan(100);
    expect(degradedScorecard.overallScore100).toBeLessThan(100);

    for (const alias of [
      "투닝플러스", "튜닝플러스", "Mangaplay", "LlamaGen.AI", "젠툰", "인서툰", "봄툰", "크레페",
      "팬딩", "콜로소", "레터웍스", "letr.ai", "메챠코믹", "산돌구름", "DomoAI", "Vidu AI",
      "Fab (Epic Games)", "Quixel Megascans", "SAI2", "cotrans", "Riwang (리왕 폰트)",
      "IC-Light Studio", "Clipdrop Relight", "InstantID Face", "YOLOv8 Comic Detector", "OpusClip",
      "Anchorpoint Git", "Perforce Helix Core", "Poliigon", "ShotDeck", "Tonari no Young Jump",
      "Crowdin", "Lokalise", "Weblate", "Rask AI", "Papercup AI", "HeyGen", "Manga UP! Global", "Graphite.rs",
      "ComicFuz (Houbunsha)", "CLO 3D Fashion", "Morisawa Fonts", "DLsite Creators", "pictSQUARE Virtual Event",
      "Diversion VCS", "Smartling CAT", "Viggle AI", "Kling 1.6 Motion Brush", "Dramatica Pro", "Mental Canvas", "ComicStudio EX",
      "AniList Manga", "Vket Store", "Weverse Artist Feed", "ArtStation Jobs", "TikTok Creator Rewards", "KOCCA Standard Contract", "Blender Flamenco Render",
      "Letterboxd", "CGChannel", "Marmoset Toolbag", "Lemon Squeezy", "ShotGrid Flow Production Tracking",
      "Reallusion iClone 8", "CelAction2D", "ArcWeave", "Fable Prism", "LiteLLM Router",
      "Helicone AI Gateway", "Portkey AI", "Stripe Connect Payouts", "Toss Payments Payout",
    ]) {
      expect(matchStudioCompetitorWorkflowPreset(alias).length).toBeGreaterThan(0);
    }

    for (const benchmark of STUDIO_PAGE_BY_PAGE_REA_BENCHMARKS) {
      expect(benchmark.domainScoreOutOf100).toBeGreaterThanOrEqual(85);
      expect(benchmark.domainScoreOutOf100).toBeLessThanOrEqual(100);
      expect(benchmark.observedDomNodes).toBeLessThanOrEqual(benchmark.targetDomBudgetNodes);
      expect(benchmark.liveEvidenceIds.length).toBeGreaterThan(0);
      expect(benchmark.subEnhancements.length).toBe(12);
      for (const sub of benchmark.subEnhancements) {
        expect(sub.scoreOutOf100).toBeGreaterThanOrEqual(85);
        expect(sub.scoreOutOf100).toBeLessThanOrEqual(100);
        expect(sub.reaMechanismKo.length).toBeGreaterThan(10);
        expect(sub.reaMechanismEn.length).toBeGreaterThan(10);
        expect(sub.internalizedModulePath.startsWith("apps/web/src/")).toBe(true);
      }
      for (const serviceName of benchmark.competitorServices) {
        const matches = matchStudioCompetitorWorkflowPreset(serviceName);
        expect(matches.length, `Missing workflow preset alias for ${serviceName}`).toBeGreaterThan(0);
      }
    }
  });

  it("does not compete with the current-workspace summary after activation", () => {
    expect(
      resolveStudioWorkspaceRecommendation(
        STUDIO_DEFAULT_WORKSPACES,
        STUDIO_SIMPLE_WORKSPACE_RECOMMENDATION.workspaceId,
      ),
    ).toBeNull();
  });

  it.each(["toString", "constructor", "__proto__", "unknown"])(
    "알 수 없거나 상속된 작업공간 ID %s는 빈 별칭을 반환한다",
    (workspaceId) => {
      expect(studioWorkspaceSearchAliases(workspaceId)).toEqual([]);
    },
  );

  it("fails closed if the referenced built-in is unavailable", () => {
    expect(resolveStudioWorkspaceRecommendation([], "storyboard")).toBeNull();
    expect(studioWorkspaceSearchAliases("unknown")).toEqual([]);
  });

  it("말풍선 글자 읽기는 실제 범위(한국어·영어 가로쓰기)로만 적고 18개국어 OCR 식자를 내세우지 않는다(UL-11)", () => {
    const eighteenLanguageOcr = /18개국어 (?:OCR|자동 식자)|18개국어 식자|18-lang OCR/iu;
    const studio = STUDIO_PAGE_BY_PAGE_REA_BENCHMARKS.find((benchmark) => benchmark.id === "studio-role-workspace");
    // 같은 화면에 보이는 도메인 요약(내재화 기능)과 세부 항목이 서로 어긋나지 않는다.
    for (const capability of [...(studio?.internalizedCapabilitiesKo ?? []), ...(studio?.internalizedCapabilitiesEn ?? [])]) {
      expect(capability, capability).not.toMatch(eighteenLanguageOcr);
    }
    expect(studio?.internalizedCapabilitiesKo.join(" ")).toContain("기기 안 말풍선 글자 읽기(한국어·영어 가로쓰기)");
    expect(studio?.internalizedCapabilitiesEn.join(" ")).toContain("on-device balloon text reading (Korean/English horizontal)");
    for (const match of STUDIO_COMPETITOR_WORKFLOW_QUICK_MATCHES) {
      for (const capability of match.keyCapabilities) expect(capability, match.id).not.toMatch(eighteenLanguageOcr);
    }
  });

  it("캐릭터 LoRA 포즈 잠금을 내세우지 않고, 본인 fal.ai 키로만 도는 실제 LoRA 범위와 한계를 적는다(REA 12)", () => {
    const loraPoseLock = /LoRA 포즈 잠금|LoRA pose lock/iu;
    const subs = STUDIO_PAGE_BY_PAGE_REA_BENCHMARKS.flatMap((benchmark) => benchmark.subEnhancements);
    for (const sub of subs) {
      for (const text of [sub.titleKo, sub.titleEn, sub.reaMechanismKo, sub.reaMechanismEn]) expect(text, sub.id).not.toMatch(loraPoseLock);
    }
    const pixai = subs.find((sub) => sub.id === "studio-pixai-graphite-18lang-simulrelease");
    expect(pixai?.scoreOutOf100).toBe(85);
    expect(pixai?.reaMechanismKo).toContain("본인 fal.ai 키로 학습·생성할 때만");
    expect(pixai?.reaMechanismKo).toContain("포즈를 고정해 생성하는 기능은 없고");
    expect(pixai?.reaMechanismEn).toContain("own fal.ai key");
    expect(pixai?.reaMechanismEn).toContain("no PixAI/SeaArt-style pose-fixed generation");
  });

  it("세부 항목의 한국어 내재화 설명은 명사형으로 끝내고 '-는다.' 같은 평서형 종결을 섞지 않는다(REA 12 정정 포함)", () => {
    const subs = STUDIO_PAGE_BY_PAGE_REA_BENCHMARKS.flatMap((benchmark) => benchmark.subEnhancements);
    for (const sub of subs) expect(sub.reaMechanismKo, sub.id).not.toMatch(/[가-힣]다\.(?:\s|$)/u);
    const pixai = subs.find((sub) => sub.id === "studio-pixai-graphite-18lang-simulrelease");
    expect(pixai?.reaMechanismKo).toContain("포즈 프리셋 문구로만 프롬프트에 넣음.");
  });
});

describe("서비스 참조 기반 심층 프로필", () => {
  it("전체 도메인 서비스 칩이 직접 참조에만 연결된다", () => {
    for (const domain of STUDIO_PAGE_BY_PAGE_REA_BENCHMARKS) {
      for (const name of domain.competitorServices) {
        const matches = domain.subEnhancements.filter(sub => sub.referenceServices.includes(name));
        const profile = resolveCompetitorServiceDeepProfile(name, domain.id);
        expect(profile.targetModulePath).toBe(matches[0]?.internalizedModulePath ?? "");
        if (matches[0]) expect(profile.internalizedFeaturesEn[0]).toContain(matches[0].titleEn);
        else expect(profile.reaArchitectureEn).toContain("No direct service reference");
        if (matches[1]) expect(profile.internalizedFeaturesEn[1]).toContain(matches[1].titleEn);
        else expect(profile.internalizedFeaturesEn[1]).toBe("No additional direct reference");
      }
    }
  });
  it.each([
    ["CLO 3D Fashion", "asset-market", "apps/web/src/domains/market/components/MarketResourceFamilyExplorer.tsx"],
    ["ComicStudio EX", "studio-role-workspace", "apps/web/src/domains/creator/manga-toolkit/studio-manga-toolkit.ts"],
  ] as const)("직접 참조 서비스 %s에 실제 관련 모듈을 표시한다", (name, domain, path) => {
    expect(resolveCompetitorServiceDeepProfile(name, domain).targetModulePath).toBe(path);
  });
  it("여러 직접 참조는 선언 순서를 따르고 나머지 임의 기능을 연결하지 않는다", () => {
    const domain = STUDIO_PAGE_BY_PAGE_REA_BENCHMARKS.find(b => b.id === "catalog-ranking")!;
    const matches = domain.subEnhancements.filter(s => s.referenceServices.includes("Piccoma"));
    expect(matches.length).toBeGreaterThan(1);
    const profile = resolveCompetitorServiceDeepProfile("Piccoma", domain.id);
    expect(profile.targetModulePath).toBe(matches[0]?.internalizedModulePath);
    expect(profile.internalizedFeaturesEn[0]).toContain(matches[0]?.titleEn);
    expect(profile.internalizedFeaturesEn[1]).toContain(matches[1]?.titleEn);
  });
  it("도메인에 있어도 직접 참조가 없는 서비스와 알 수 없는 서비스는 일반 안내만 표시한다", () => {
    for (const name of ["Tapas", "Unknown service", "CLO 3D"]) {
      const profile = resolveCompetitorServiceDeepProfile(name, "catalog-ranking");
      expect(profile.targetModulePath).toBe("");
      expect(profile.reaArchitectureEn).toContain("No direct service reference");
      if (name === "Unknown service") expect(profile.matchedWorkspaceId).toBeNull();
    }
  });
});
