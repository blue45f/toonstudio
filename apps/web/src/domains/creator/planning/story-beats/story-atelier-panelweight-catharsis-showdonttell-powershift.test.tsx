// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DualSubwayTimelineDocument } from "../studio-dual-subway-timeline";
import type { SceneSnapshotRecord, ScriptSceneCard } from "../../writer-room/studio-scrivenings-snapshot-codex";
import PlotrDualSubwayTimelineView from "./StoryBeatDualSubwayTimelineView";
import PlotrScriveningsCodexView from "./StoryBeatScriveningsCodexView";
import { StoryRetentionPaywallCard } from "./StoryRetentionPaywallCard";
import { StorySaccadeHeatmapCard } from "./StorySaccadeHeatmapCard";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  analyzePanelHeightDramaticHierarchy,
  exportPanelHeightHierarchySvg,
  orchestrateDramaticPanelHeightHierarchy,
} from "./story-panel-aspect-dramatic-weight-composer";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  auditScenesShowDontTell,
  exportScenesShowDontTellMarkdown,
  externalizeStageTellsWithSnapshots,
} from "./story-scene-show-dont-tell-externalizer";
import {
  exportCatharsisStressValveSvg,
  injectMicroCatharsisBreathingValve,
  simulateReaderCatharsisAndFatigue,
} from "./story-serial-binge-fatigue-catharsis-simulator";
import {
  analyzeSubwayTrackPowerShifts,
  balanceSubwayUnderdogCounterbeat,
  exportSubwayPowerShiftSvg,
} from "./story-subway-faction-power-shift-ledger";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function buildGrimdarkFlatGridDoc(): PlotrDocumentState {
  const base = createPlotrDocumentFromTemplate("proj-catharsis-grid", "thriller");
  const template = base.cuts[0]!;
  const cuts = Array.from({ length: 6 }, (_, idx) => ({
    ...template,
    id: `cut-grim-${idx + 1}`,
    orderIndex: idx,
    sceneTitle: `포위망 압박 ${idx + 1}`,
    tensionScore: 88,
    panelType: "normal" as const,
    panelHeightWeight: 1.0,
    emotionBeat: "절박함",
    actionSummary: "어두운 복도 끝으로 몰리고 있다",
    compositionBrief: "좁은 복도 정면 압박",
  }));
  return {
    ...base,
    cuts,
  };
}

describe("Story Atelier: Panel Height Hierarchy, Catharsis Stress Valve, Show-Don't-Tell Externalizer & Subway Power Shift", () => {
  it("1) detects uniform 1.0x height weights on climax cuts and assigns dramatic splash hierarchy preserving dialogue", () => {
    const doc = buildGrimdarkFlatGridDoc();
    const before = analyzePanelHeightDramaticHierarchy(doc);
    expect(before.needsSplashHierarchy).toBe(true);
    expect(before.flatClimaxCutIds.length).toBe(6);

    const originalDialogues = doc.cuts.map((c) => c.dialogues);
    const orchestrated = orchestrateDramaticPanelHeightHierarchy(doc);
    expect(orchestrated.adjustedCutCount).toBe(6);
    expect(orchestrated.afterReport.flatClimaxCutIds).toHaveLength(0);
    expect(orchestrated.nextDocument.cuts[0]?.panelHeightWeight).toBeGreaterThan(1.3);
    expect(orchestrated.nextDocument.cuts.map((c) => c.dialogues)).toEqual(originalDialogues);
    expect(exportPanelHeightHierarchySvg(doc.title, orchestrated.nextDocument)).toContain(
      'data-generator="toonstudio-panel-height-hierarchy-svg"',
    );
  });

  it("2) models leaky-integrator reader stress overload across unrelieved high-tension cuts and injects micro-catharsis valves", () => {
    const doc = buildGrimdarkFlatGridDoc();
    const before = simulateReaderCatharsisAndFatigue(doc);
    expect(before.needsCatharsisValve).toBe(true);
    expect(before.overloadCutIds.length).toBeGreaterThanOrEqual(1);

    const originalDialogues = doc.cuts.map((c) => c.dialogues);
    const injected = injectMicroCatharsisBreathingValve(doc);
    expect(injected.injectedCount).toBeGreaterThanOrEqual(1);
    expect(injected.afterReport.needsCatharsisValve).toBe(false);
    expect(injected.afterReport.peakSympatheticStress).toBeLessThan(before.peakSympatheticStress);
    expect(injected.nextDocument.cuts.map((c) => c.dialogues)).toEqual(originalDialogues);
    expect(exportCatharsisStressValveSvg(doc.title, injected.nextDocument)).toContain(
      'data-generator="toonstudio-catharsis-valve-svg"',
    );
  });

  it("3) externalizes abstract stage-direction emotion tells into physical blocking with auto-snapshots while leaving dialogue untouched", () => {
    const scenes: readonly ScriptSceneCard[] = [
      {
        id: "sc-1",
        episodeId: "ep-1",
        orderIndex: 0,
        title: "심문 전야",
        body: [
          "서하는 문 앞에 서서 매우 불안했다.",
          "서하: 정말 불안했다… 하지만 물러설 수 없어.",
          "도윤은 서류를 내려다보며 화가 났다.",
        ].join("\n"),
        cutNotes: "정적 강조",
      },
    ];

    const before = auditScenesShowDontTell(scenes);
    expect(before.abstractTellCount).toBe(2);
    expect(before.actionableSceneIds).toEqual(["sc-1"]);

    const res = externalizeStageTellsWithSnapshots(scenes, [], "2026-12-21T15:00:00.000Z");
    expect(res.convertedCount).toBe(2);
    expect(res.nextSnapshots.length).toBe(1);
    expect(res.afterAudit.abstractTellCount).toBe(0);
    // 대사 줄 속 '불안했다'는 100% 원문 그대로 보존되었는지 검증
    expect(res.nextScenes[0]?.body).toContain("서하: 정말 불안했다… 하지만 물러설 수 없어.");
    expect(res.nextScenes[0]?.body).toContain("시계 초침에서 눈을 떼지 못했다");
    expect(res.nextScenes[0]?.body).toContain("주먹을 쥐었다");
    expect(exportScenesShowDontTellMarkdown("연속 대본", res.nextScenes)).toContain(
      "Show, Don't Tell",
    );
  });

  it("4) detects one-sided subway faction dominance and balances underdog counterbeat reversals", () => {
    const subway: DualSubwayTimelineDocument = {
      id: "sub-power",
      title: "제국 세력전",
      tracks: [
        { id: "trk-a", label: "황실 주류파", kind: "plotline", toneToken: "oklch(0.64 0.18 250)", canvasColorPreset: "5" },
        { id: "trk-b", label: "북부 반란군", kind: "plotline", toneToken: "oklch(0.66 0.18 35)", canvasColorPreset: "1" },
      ],
      events: [
        { id: "e1", title: "칙령 선포", chronologicalOrder: 1, eraLabel: "1막", calendarDateLabel: "1화", narrativeEpisodeOrder: 1, narrativeSceneIndex: 1, participantTrackIds: ["trk-a"] },
        { id: "e2", title: "관문 봉쇄", chronologicalOrder: 2, eraLabel: "1막", calendarDateLabel: "2화", narrativeEpisodeOrder: 2, narrativeSceneIndex: 2, participantTrackIds: ["trk-a"] },
        { id: "e3", title: "보급 차단", chronologicalOrder: 3, eraLabel: "2막", calendarDateLabel: "3화", narrativeEpisodeOrder: 3, narrativeSceneIndex: 3, participantTrackIds: ["trk-a"] },
        { id: "e4", title: "최종 담판", chronologicalOrder: 4, eraLabel: "3막", calendarDateLabel: "4화", narrativeEpisodeOrder: 4, narrativeSceneIndex: 4, participantTrackIds: ["trk-a"] },
      ],
      mapPins: [],
    };

    const before = analyzeSubwayTrackPowerShifts(subway);
    expect(before.leadReversalCount).toBe(0);
    expect(before.underrepresentedTrackIds).toEqual(["trk-b"]);
    expect(before.needsUnderdogCounterbeat).toBe(true);

    const balanced = balanceSubwayUnderdogCounterbeat(subway);
    expect(balanced.updatedEventCount).toBeGreaterThanOrEqual(1);
    expect(balanced.afterReport.leadReversalCount).toBeGreaterThanOrEqual(1);
    expect(exportSubwayPowerShiftSvg(balanced.nextDocument)).toContain(
      'data-generator="toonstudio-subway-powershift-svg"',
    );
  });

  it("5) mounts all 4 UI surfaces end-to-end, packs Master Submission ZIP entries, and enforces line-count & color hygiene", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    let currentDoc = buildGrimdarkFlatGridDoc();

    // 1) StorySaccadeHeatmapCard
    const { unmount: u1 } = render(
      <StorySaccadeHeatmapCard
        document={currentDoc}
        onUpdateDocument={(updater) => {
          currentDoc = updater(currentDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-panel-height-hierarchy-badge").textContent).toContain("균일 세로비");
    fireEvent.click(screen.getByTestId("story-orchestrate-panel-weights-btn"));
    fireEvent.click(screen.getByTestId("story-export-panel-weights-svg-btn"));
    expect(analyzePanelHeightDramaticHierarchy(currentDoc).flatClimaxCutIds).toHaveLength(0);
    u1();

    // 2) StoryRetentionPaywallCard
    const { unmount: u2 } = render(
      <StoryRetentionPaywallCard
        document={currentDoc}
        onUpdateDocument={(updater) => {
          currentDoc = updater(currentDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-catharsis-valve-badge").textContent).toContain("압박 과부하");
    fireEvent.click(screen.getByTestId("story-inject-catharsis-valve-btn"));
    fireEvent.click(screen.getByTestId("story-export-catharsis-svg-btn"));
    expect(simulateReaderCatharsisAndFatigue(currentDoc).needsCatharsisValve).toBe(false);
    u2();

    // 3) PlotrScriveningsCodexView
    let scenesState: readonly ScriptSceneCard[] = [
      {
        id: "sc-ui-1",
        episodeId: "ep-1",
        orderIndex: 0,
        title: "접견실",
        body: "서하는 창가에 서서 매우 불안했다.\n서하: 기다릴 시간이 없어.",
        cutNotes: "",
      },
    ];
    let snapsState: readonly SceneSnapshotRecord[] = [];
    const { unmount: u3 } = render(
      <PlotrScriveningsCodexView
        scenes={scenesState}
        snapshots={snapsState}
        codexEntries={currentDoc.codexEntries}
        onChange={(patch) => {
          scenesState = patch.scenes;
          snapsState = patch.snapshots;
        }}
      />,
    );
    expect(screen.getByTestId("scrivenings-show-dont-tell-badge").textContent).toContain("추상 감정 지문");
    fireEvent.click(screen.getByTestId("scrivenings-externalize-tells-btn"));
    fireEvent.click(screen.getByTestId("scrivenings-export-showdonttell-md-btn"));
    expect(auditScenesShowDontTell(scenesState).abstractTellCount).toBe(0);
    expect(snapsState.length).toBe(1);
    u3();

    // 4) PlotrDualSubwayTimelineView
    let subwayDoc: DualSubwayTimelineDocument = {
      ...currentDoc.subwayTimeline,
      tracks: [
        { id: "t1", label: "주동 세력", kind: "plotline", toneToken: "oklch(0.64 0.18 250)", canvasColorPreset: "5" },
        { id: "t2", label: "반격 세력", kind: "plotline", toneToken: "oklch(0.66 0.18 35)", canvasColorPreset: "1" },
      ],
      events: [
        { id: "ev1", title: "개전", chronologicalOrder: 1, eraLabel: "1막", calendarDateLabel: "1화", narrativeEpisodeOrder: 1, narrativeSceneIndex: 1, participantTrackIds: ["t1"] },
        { id: "ev2", title: "진격", chronologicalOrder: 2, eraLabel: "1막", calendarDateLabel: "2화", narrativeEpisodeOrder: 2, narrativeSceneIndex: 2, participantTrackIds: ["t1"] },
        { id: "ev3", title: "포위", chronologicalOrder: 3, eraLabel: "2막", calendarDateLabel: "3화", narrativeEpisodeOrder: 3, narrativeSceneIndex: 3, participantTrackIds: ["t1"] },
      ],
    };
    const { unmount: u4 } = render(
      <PlotrDualSubwayTimelineView
        document={subwayDoc}
        onChange={(next) => {
          subwayDoc = next;
        }}
      />,
    );
    expect(screen.getByTestId("subway-power-shift-badge").textContent).toContain("소외 노선 1개");
    fireEvent.click(screen.getByTestId("subway-balance-power-shift-btn"));
    fireEvent.click(screen.getByTestId("subway-export-power-shift-svg-btn"));
    expect(analyzeSubwayTrackPowerShifts(subwayDoc).leadReversalCount).toBeGreaterThanOrEqual(1);
    expect(textSpy).toHaveBeenCalledTimes(4);
    u4();

    const masterZip = buildEpisodeSubmissionMasterZip(currentDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("director/panel-height-hierarchy.svg");
    expect(zipPaths).toContain("engagement/catharsis-stress-valve.svg");
    expect(zipPaths).toContain("script/scenes-show-dont-tell.md");
    expect(zipPaths).toContain("world/subway-track-power-shift.svg");

    const dir = resolve(import.meta.dirname ?? ".");
    const leafFiles = [
      "story-panel-aspect-dramatic-weight-composer.ts",
      "story-serial-binge-fatigue-catharsis-simulator.ts",
      "story-scene-show-dont-tell-externalizer.ts",
      "story-subway-faction-power-shift-ledger.ts",
      "StorySaccadeHeatmapCard.tsx",
      "StoryRetentionPaywallCard.tsx",
      "story-platform-submission-zip-catalog.ts",
    ];
    for (const file of leafFiles) {
      const src = readFileSync(resolve(dir, file), "utf8");
      expect(src.split("\n").length, `${file} <= 450 lines`).toBeLessThanOrEqual(450);
      expect(src, file).not.toContain("@ts-nocheck");
      expect(src, file).not.toContain("@ts-ignore");
      expect(src, file).not.toContain("eslint-disable");
      expect(src, file).not.toContain("transition-all");
      expect(src, file).not.toContain("localStorage");
      expect(src, file).not.toMatch(/:\s*any\b/u);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, file).not.toMatch(/\brgb\s*\(/u);
    }
    for (const containerView of [
      "StoryBeatScriveningsCodexView.tsx",
      "StoryBeatDualSubwayTimelineView.tsx",
    ]) {
      const src = readFileSync(resolve(dir, containerView), "utf8");
      expect(src.split("\n").length, `${containerView} <= 800 lines`).toBeLessThanOrEqual(800);
      expect(src, containerView).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, containerView).not.toMatch(/\brgb\s*\(/u);
    }
    const selfSrc = readFileSync(
      resolve(dir, "story-atelier-panelweight-catharsis-showdonttell-powershift.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
