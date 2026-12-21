// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  CodexEntityEntry,
  SceneSnapshotRecord,
  ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";
import type { DualSubwayTimelineDocument } from "../studio-dual-subway-timeline";
import type { SketchCutCandidate } from "../studio-sketch-storyboard";
import { auditCharacterConsistencyAcrossCuts } from "./story-beat-character-sheet-model";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import {
  auditCharacterSilhouetteAndProportion,
  exportCharacterOrthographicSheetSvg,
  optimizeCharacterThumbnailContrastPalette,
} from "./story-character-silhouette-turnaround-svg";
import {
  analyzeContiPageVisualEquilibrium,
  exportContiShotScaleBlueprintSvg,
  rebalanceContiDramaticPanelHierarchy,
} from "./story-conti-camera-framing-classifier";
import { regularizeContiPanelGrid } from "./story-conti-panel-grid-regularizer";
import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  analyzeScriveningsCodexAffinityAndDrift,
  canonicalizeScriveningsLoreWithSnapshots,
  exportCodexWorldbuildingCompendiumMarkdown,
} from "./story-scrivenings-codex-continuity-resolver";
import {
  exportGenetteAnachronyBraidSvg,
  optimizeSubwayTrackLaneOrdering,
} from "./story-subway-crossing-minimization-optimizer";
import { PlotrDualSubwayTimelineView } from "./StoryBeatDualSubwayTimelineView";
import { PlotrScriveningsCodexView } from "./StoryBeatScriveningsCodexView";
import { StoryCharacterBibleCardItem } from "./StoryCharacterBibleCardItem";
import { StoryContiBoundaryPreview } from "./StoryContiBoundaryPreview";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 노선 교차 최소화/주네트 시간 착시 · 코덱스 PPMI/정본화 백과 · 등신대 직교 3면도 · 콘티 샷 스케일 무게중심", () => {
  it("1) 지하철 노선 Heap 순열 최적화가 얽힌 선로 교차와 합류 관통을 감소시키고 Kendall 순위 상관·주네트 브레이드(.svg)를 생성한다", () => {
    const tangledSubway: DualSubwayTimelineDocument = {
      id: "sub-tangled",
      title: "로판 연대기",
      tracks: [
        { id: "t-a", label: "이벨린", kind: "character", toneToken: "oklch(0.62 0.18 340)", canvasColorPreset: "1" },
        { id: "t-mid", label: "황실 감시망", kind: "faction", toneToken: "oklch(0.58 0.14 150)", canvasColorPreset: "4" },
        { id: "t-b", label: "카시안", kind: "character", toneToken: "oklch(0.56 0.17 250)", canvasColorPreset: "5" },
      ],
      events: [
        {
          id: "e1",
          title: "북부 비밀 합류",
          chronologicalOrder: 20,
          eraLabel: "현재",
          calendarDateLabel: "1화",
          narrativeEpisodeOrder: 1,
          narrativeSceneIndex: 1,
          participantTrackIds: ["t-a", "t-b"],
        },
        {
          id: "e2",
          title: "어린 시절 회상",
          chronologicalOrder: 5,
          eraLabel: "10년 전",
          calendarDateLabel: "1화 회상",
          narrativeEpisodeOrder: 1,
          narrativeSceneIndex: 2,
          participantTrackIds: ["t-a", "t-b"],
        },
        {
          id: "e3",
          title: "감시망 단독 보고",
          chronologicalOrder: 25,
          eraLabel: "현재",
          calendarDateLabel: "2화",
          narrativeEpisodeOrder: 2,
          narrativeSceneIndex: 1,
          participantTrackIds: ["t-mid"],
        },
      ],
      mapPins: [],
    };

    const solved = optimizeSubwayTrackLaneOrdering(tangledSubway, "narrative");
    expect(solved.beforeCrossings).toBeGreaterThan(0);
    expect(solved.afterCrossings).toBe(0);
    expect(solved.analepsisJumpCount).toBe(1);
    expect(solved.kendallTauRankCorrelation).toBeLessThan(1);

    const braidSvg = exportGenetteAnachronyBraidSvg(solved.nextDocument);
    expect(braidSvg).toContain('data-generator="toonstudio-subway-anachrony-svg"');
    expect(braidSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("2) 코덱스 PPMI 친화도 감사기가 폐기 설정과 별칭 혼용을 검출하고 한국어 조사 호응·스냅샷 보존 정본화 및 JSON-LD 백과(.md)를 출고한다", () => {
    const codex: readonly CodexEntityEntry[] = [
      {
        id: "c-lead",
        kind: "character",
        canonical: "이벨린",
        aliases: ["벨린"],
        status: "confirmed",
        summary: "회귀한 공녀",
      },
      {
        id: "c-prop-new",
        kind: "item",
        canonical: "회중시계",
        aliases: ["은시계"],
        status: "confirmed",
        summary: "시간 마력이 깃든 정본 유물",
      },
      {
        id: "c-prop-old",
        kind: "item",
        canonical: "붉은보석검",
        aliases: [],
        status: "deprecated",
        summary: "초고에서 폐기된 구버전 무기",
      },
    ];
    const scenes: readonly ScriptSceneCard[] = [
      {
        id: "sc-1",
        episodeId: "ep-1",
        title: "온실 대면",
        body: [
          "벨린은 붉은보석검을 꺼내 들었다.",
          '카시안: "벨린, 그건 위험해!"',
        ].join("\n"),
        cutNotes: "은시계가 반짝인다.",
        orderIndex: 0,
      },
    ];

    const before = analyzeScriveningsCodexAffinityAndDrift(scenes, codex);
    expect(before.retiredLeakCount).toBe(1);
    expect(before.nonCanonicalAliasDriftCount).toBe(2);
    expect(before.topAffinityEdges.length).toBeGreaterThanOrEqual(1);

    const migrated = canonicalizeScriveningsLoreWithSnapshots(
      scenes,
      [],
      codex,
      "2026-06-01T00:00:00.000Z",
    );
    expect(migrated.migratedMentionCount).toBe(3);
    expect(migrated.nextSnapshots.length).toBe(1);
    expect(migrated.afterAudit.retiredLeakCount).toBe(0);
    expect(migrated.afterAudit.nonCanonicalAliasDriftCount).toBe(0);

    // 지문 속 '벨린은' -> '이벨린은'(받침 있음), '붉은보석검을'(받침 있음) -> '회중시계를'(받침 없음 조사 호응!)
    expect(migrated.nextScenes[0]!.body).toContain("이벨린은 회중시계를 꺼내 들었다.");
    // 대사 줄 안의 애칭 '벨린'은 건드리지 않고 100% 보존!
    expect(migrated.nextScenes[0]!.body).toContain('카시안: "벨린, 그건 위험해!"');
    expect(migrated.nextScenes[0]!.cutNotes).toContain("회중시계가 반짝인다.");

    const compendiumMd = exportCodexWorldbuildingCompendiumMarkdown("로판 제국", migrated.nextScenes, codex);
    expect(compendiumMd).toContain('"@type": "CreativeWork"');
    expect(compendiumMd).toContain("PPMI 결속도(bit)");
  });

  it("3) 캐릭터 바이블 등신대·썸네일 명도비 감사기가 저대비 팔레트를 보정하고 직교 3면도+흑색 실루엣 벡터 설정화(.svg) 및 마스터 ZIP 수록을 통과한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-char-ortho", "rofan");
    const baseProfile = auditCharacterConsistencyAcrossCuts(
      doc.assets,
      doc.cuts,
      doc.codexEntries,
    ).profiles[0]!;

    const lowContrastProfile = {
      ...baseProfile,
      silhouetteRule: "8등신 장신 제복 망토",
      palette: {
        presetLabelKo: "저대비 테스트",
        hairOklch: "oklch(0.54 0.06 250)",
        eyeOklch: "oklch(0.68 0.18 160)",
        outfitOklch: "oklch(0.50 0.07 245)",
      },
    };

    const beforeSpec = auditCharacterSilhouetteAndProportion(lowContrastProfile);
    expect(beforeSpec.headRatio).toBe(8);
    expect(beforeSpec.thumbnailSilhouetteReadable).toBe(false);

    const fixedPalette = optimizeCharacterThumbnailContrastPalette(lowContrastProfile.palette);
    const afterSpec = auditCharacterSilhouetteAndProportion({
      ...lowContrastProfile,
      palette: fixedPalette,
    });
    expect(afterSpec.thumbnailSilhouetteReadable).toBe(true);
    expect(afterSpec.hairOutfitLightnessDelta).toBeGreaterThanOrEqual(0.18);

    const sheetSvg = exportCharacterOrthographicSheetSvg({
      ...lowContrastProfile,
      palette: fixedPalette,
    });
    expect(sheetSvg).toContain('data-generator="toonstudio-character-orthographic-svg"');
    expect(sheetSvg).toContain('data-view="silhouette"');
    expect(sheetSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("world/subway-anachrony-braid.svg");
    expect(zipPaths).toContain("bible/worldbuilding-codex-compendium.md");
    expect(zipPaths).toContain("bible/lead-orthographic-sheet.svg");
  });

  it("4) 손그림 콘티 샷 스케일·무게중심 감사기가 와플 격자 단조증을 검출하고 겹침 0.0000 보장 클라이맥스 대컷 계층 리밸런싱을 수행한다", () => {
    const uniformWaffleCuts: readonly SketchCutCandidate[] = [
      { id: "c1", order: 0, rect: { x: 0.05, y: 0.05, width: 0.42, height: 0.42 }, inkRatio: 0.2, source: "auto" },
      { id: "c2", order: 1, rect: { x: 0.53, y: 0.05, width: 0.42, height: 0.42 }, inkRatio: 0.2, source: "auto" },
      { id: "c3", order: 2, rect: { x: 0.05, y: 0.53, width: 0.42, height: 0.42 }, inkRatio: 0.2, source: "auto" },
      { id: "c4", order: 3, rect: { x: 0.53, y: 0.53, width: 0.42, height: 0.42 }, inkRatio: 0.2, source: "auto" },
    ];

    const before = analyzeContiPageVisualEquilibrium(uniformWaffleCuts);
    expect(before.isMonotonousWaffleGrid).toBe(true);
    expect(before.areaGiniContrast).toBeLessThan(0.02);

    const rebalanced = rebalanceContiDramaticPanelHierarchy(uniformWaffleCuts);
    expect(rebalanced.afterReport.isMonotonousWaffleGrid).toBe(false);
    expect(rebalanced.afterReport.areaGiniContrast).toBeGreaterThan(0.12);
    expect(rebalanced.afterReport.hierarchyScore).toBeGreaterThan(before.hierarchyScore);
    expect(regularizeContiPanelGrid(rebalanced.nextCuts).beforeOverlapRatio).toBe(0);

    const blueprintSvg = exportContiShotScaleBlueprintSvg("1화 러프 콘티", rebalanced.nextCuts);
    expect(blueprintSvg).toContain('data-generator="toonstudio-conti-equilibrium-svg"');
    expect(blueprintSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("5) 실마운트 UI E2E에서 선로 교차 최적화·코덱스 정본화/백과·캐릭터 명도비/3면도(.svg)·콘티 대컷 리밸런싱이 동작하고 줄 수·위생을 통과한다", () => {
    const textSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);

    // 1) PlotrDualSubwayTimelineView
    let subwayDoc: DualSubwayTimelineDocument = {
      id: "sub-ui",
      title: "타임라인 UI",
      tracks: [
        { id: "t1", label: "주인공", kind: "character", toneToken: "oklch(0.62 0.18 340)", canvasColorPreset: "1" },
        { id: "t2", label: "제3세력", kind: "faction", toneToken: "oklch(0.58 0.14 150)", canvasColorPreset: "4" },
        { id: "t3", label: "상대역", kind: "character", toneToken: "oklch(0.56 0.17 250)", canvasColorPreset: "5" },
      ],
      events: [
        { id: "ev1", title: "합류", chronologicalOrder: 10, eraLabel: "현재", calendarDateLabel: "1화", narrativeEpisodeOrder: 1, narrativeSceneIndex: 1, participantTrackIds: ["t1", "t3"] },
        { id: "ev2", title: "감시", chronologicalOrder: 15, eraLabel: "현재", calendarDateLabel: "2화", narrativeEpisodeOrder: 2, narrativeSceneIndex: 1, participantTrackIds: ["t2"] },
      ],
      mapPins: [],
    };
    render(
      <PlotrDualSubwayTimelineView
        document={subwayDoc}
        onChange={(next) => {
          subwayDoc = next;
        }}
      />,
    );
    expect(screen.getByTestId("subway-crossing-kendall-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("subway-optimize-lane-crossings-btn"));
    expect(optimizeSubwayTrackLaneOrdering(subwayDoc, "narrative").beforeCrossings).toBe(0);
    fireEvent.click(screen.getByTestId("subway-export-anachrony-braid-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-anachrony-braid\.svg$/u),
      expect.stringContaining("toonstudio-subway-anachrony-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 2) PlotrScriveningsCodexView
    let liveScenes: readonly ScriptSceneCard[] = [
      { id: "s1", episodeId: "ep1", title: "장면 1", body: "구버전검을 들었다.", cutNotes: "", orderIndex: 0 },
    ];
    let liveSnaps: readonly SceneSnapshotRecord[] = [];
    const codexList: readonly CodexEntityEntry[] = [
      { id: "cx-old", kind: "item", canonical: "구버전검", aliases: [], status: "deprecated", summary: "폐기 무기" },
      { id: "cx-new", kind: "item", canonical: "성검아스트라", aliases: [], status: "confirmed", summary: "확정 무기" },
    ];
    render(
      <PlotrScriveningsCodexView
        scenes={liveScenes}
        snapshots={liveSnaps}
        codexEntries={codexList}
        onChange={(patch) => {
          liveScenes = patch.scenes;
          liveSnaps = patch.snapshots;
        }}
      />,
    );
    expect(screen.getByTestId("scrivenings-codex-ppmi-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("scrivenings-canonicalize-codex-btn"));
    expect(liveScenes[0]!.body).toContain("성검아스트라를 들었다.");
    expect(liveSnaps.length).toBe(1);
    fireEvent.click(screen.getByTestId("scrivenings-export-codex-compendium-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "worldbuilding-codex-compendium.md",
      expect.stringContaining('"@type": "CreativeWork"'),
      "text/markdown;charset=utf-8",
    );
    cleanup();

    // 3) StoryCharacterBibleCardItem
    const tplDoc = createPlotrDocumentFromTemplate("proj-r27-char", "rofan");
    const prof0 = {
      ...auditCharacterConsistencyAcrossCuts(tplDoc.assets, tplDoc.cuts, tplDoc.codexEntries).profiles[0]!,
      palette: {
        presetLabelKo: "동일명도",
        hairOklch: "oklch(0.50 0.05 240)",
        eyeOklch: "oklch(0.66 0.16 150)",
        outfitOklch: "oklch(0.51 0.05 240)",
      },
    };
    let updatedPalette = prof0.palette;
    render(
      <StoryCharacterBibleCardItem
        profile={prof0}
        index={0}
        onSelectPalette={(_id, pal) => {
          updatedPalette = pal;
        }}
        onSelectExpression={() => undefined}
        onChangeProp={() => undefined}
        onChangeSilhouette={() => undefined}
        onLockTurnaroundSheet={() => null}
      />,
    );
    fireEvent.click(screen.getByTestId(`plotr-char-contrast-fix-btn-${prof0.assetId}`));
    expect(updatedPalette.hairOklch).not.toBe(prof0.palette.hairOklch);
    fireEvent.click(screen.getByTestId(`plotr-char-orthographic-svg-btn-${prof0.assetId}`));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-orthographic-sheet\.svg$/u),
      expect.stringContaining("toonstudio-character-orthographic-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 4) StoryContiBoundaryPreview
    let contiCuts: readonly SketchCutCandidate[] = [
      { id: "p1", order: 0, rect: { x: 0.06, y: 0.06, width: 0.4, height: 0.4 }, inkRatio: 0.2, source: "auto" },
      { id: "p2", order: 1, rect: { x: 0.54, y: 0.06, width: 0.4, height: 0.4 }, inkRatio: 0.2, source: "auto" },
      { id: "p3", order: 2, rect: { x: 0.06, y: 0.54, width: 0.88, height: 0.4 }, inkRatio: 0.2, source: "auto" },
    ];
    const pageDraft: HandDrawnContiPageDraft = {
      pageId: "conti-p1",
      fileName: "conti-01.png",
      pageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      width: 600,
      height: 850,
      grid: { width: 8, height: 8, data: new Uint8Array(64).fill(255) },
      sensitivity: 50,
      cuts: contiCuts,
    };
    render(
      <StoryContiBoundaryPreview
        page={pageDraft}
        selectedCutId="p1"
        manuallyEdited={false}
        disabled={false}
        onRedetect={() => undefined}
        onSelectCut={() => undefined}
        onNudgeBoundary={() => undefined}
        onRegularizeCuts={(next) => {
          contiCuts = next;
        }}
      />,
    );
    expect(screen.getByTestId("conti-equilibrium-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("conti-rebalance-hierarchy-btn"));
    expect(contiCuts.length).toBe(3);
    fireEvent.click(screen.getByTestId("conti-export-shot-blueprint-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "conti-p1-shot-equilibrium.svg",
      expect.stringContaining("toonstudio-conti-equilibrium-svg"),
      "image/svg+xml;charset=utf-8",
    );

    const audited450 = [
      "story-subway-crossing-minimization-optimizer.ts",
      "story-scrivenings-codex-continuity-resolver.ts",
      "story-character-silhouette-turnaround-svg.ts",
      "story-conti-camera-framing-classifier.ts",
      "StoryCharacterBibleCardItem.tsx",
      "StoryContiBoundaryPreview.tsx",
      "story-platform-submission-zip.ts",
    ];
    const audited800Containers = [
      "StoryBeatDualSubwayTimelineView.tsx",
      "StoryBeatScriveningsCodexView.tsx",
    ];
    for (const file of [...audited450, ...audited800Containers]) {
      const src = readFileSync(resolve(__dirname, file), "utf8");
      const limit = audited800Containers.includes(file) ? 800 : 450;
      expect(src.split("\n").length, `${file} <= ${limit} lines`).toBeLessThanOrEqual(limit);
      expect(src, file).not.toContain("@ts-nocheck");
      expect(src, file).not.toContain("@ts-ignore");
      expect(src, file).not.toContain("eslint-disable");
      expect(src, file).not.toContain("transition-all");
      expect(src, file).not.toContain("animate-spin");
      expect(src, file).not.toContain("bg-white");
      expect(src, file).not.toContain("font-black");
      expect(src, file).not.toContain("localStorage");
      expect(src, file).not.toMatch(/:\s*any\b/u);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, file).not.toMatch(/\brgb\s*\(/u);
    }

    const selfTestSrc = readFileSync(
      resolve(__dirname, "story-atelier-subway-codex-silhouette-equilibrium.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
