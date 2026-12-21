// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  SceneSnapshotRecord,
  ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";
import type { DualSubwayTimelineDocument } from "../studio-dual-subway-timeline";
import { PlotrDualSubwayTimelineView } from "./StoryBeatDualSubwayTimelineView";
import { PlotrScriveningsCodexView } from "./StoryBeatScriveningsCodexView";
import { StoryEpisodeShotVarietyToolbar } from "./StoryEpisodeShotVarietyToolbar";
import { StoryVisualFormatCards } from "./StoryVisualFormatCards";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditEpisodeShotScaleVariety,
  diversifyMonotonousShotRuns,
  exportEpisodeShotVarietyMatrixTsv,
} from "./story-episode-shot-rhythm-variety-director";
import {
  exportFormatDwellMonetizationJson,
  planFormatDwellAndBreathingSlots,
} from "./story-format-reading-dwell-slot-planner";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  auditScriveningsInMediasResOpenings,
  exportScriveningsInMediasResMarkdown,
  trimSceneThroatClearingOpeningsWithSnapshots,
} from "./story-scrivenings-in-medias-res-trimmer";
import {
  auditSubwayTrackColdAbsenceGaps,
  bridgeSubwayTrackColdGaps,
  exportSubwayTrackPresenceHeatmapSvg,
} from "./story-subway-track-absence-gap-reweaver";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: 6-Format Dwell Slot Planner, Shot-Scale Variety Director, Scrivenings In-Medias-Res Trimmer & Subway Track Gap Reweaver", () => {
  it("1) integrates 24-bin survival dwell curves across 6 formats and identifies natural breathing break slots", () => {
    const webtoon = planFormatDwellAndBreathingSlots("webtoon", 12);
    const shorts = planFormatDwellAndBreathingSlots("promo-shorts", 8);
    expect(webtoon.targetDwellSec).toBeGreaterThan(shorts.targetDwellSec);
    expect(webtoon.previewCliffSlotCutIndex).toBeGreaterThanOrEqual(7);
    expect(webtoon.estimatedCompletionPct).toBeGreaterThan(60);

    expect(exportFormatDwellMonetizationJson("webtoon", 12)).toContain(
      "toonstudio.format-dwell-monetization-plan/1.0",
    );
  });

  it("2) detects >= 3 consecutive talking-head shot monotony runs and diversifies shot scales preserving dialogues", () => {
    const base = createPlotrDocumentFromTemplate("proj-shots", "campus-romance");
    const monotonous: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        framingPreset: "bust",
        cameraShot: "바스트샷",
        tensionScore: idx === 1 ? 84 : 58,
      })),
    };

    const before = auditEpisodeShotScaleVariety(monotonous);
    expect(before.hasTalkingHeadMonotony).toBe(true);
    expect(before.monotonousRuns[0]?.runLength).toBeGreaterThanOrEqual(3);

    const origDialogues = monotonous.cuts.map((c) => c.dialogues);
    const diversified = diversifyMonotonousShotRuns(monotonous);
    expect(diversified.diversifiedCutCount).toBeGreaterThanOrEqual(1);
    expect(diversified.afterReport.hasTalkingHeadMonotony).toBe(false);
    expect(diversified.nextDocument.cuts.map((c) => c.dialogues)).toEqual(origDialogues);
    expect(exportEpisodeShotVarietyMatrixTsv(diversified.nextDocument)).toContain("framing");
  });

  it("3) flags slow throat-clearing scene openings and trims them into immediate kinetic hooks with auto-snapshots", () => {
    const scenes: readonly ScriptSceneCard[] = [
      {
        id: "sc-imr-1",
        episodeId: "ep-1",
        orderIndex: 0,
        title: "수사 본부",
        body: [
          "아침 해가 밝았다.",
          '강현: "어젯밤 CCTV 기록부터 다시 돌려 봐."',
        ].join("\n"),
        cutNotes: "",
      },
    ];

    const before = auditScriveningsInMediasResOpenings(scenes);
    expect(before.isInMediasResSharp).toBe(false);
    expect(before.slowSceneCount).toBe(1);

    const trimmed = trimSceneThroatClearingOpeningsWithSnapshots(
      scenes,
      [],
      "2026-12-22T00:00:00.000Z",
    );
    expect(trimmed.trimmedSceneCount).toBe(1);
    expect(trimmed.nextSnapshots).toHaveLength(1);
    expect(trimmed.afterReport.isInMediasResSharp).toBe(true);
    expect(trimmed.nextScenes[0]?.body).toContain('강현: "어젯밤 CCTV 기록부터 다시 돌려 봐."');
    expect(exportScriveningsInMediasResMarkdown("수사 본부", trimmed.nextScenes)).toContain(
      "In Medias Res",
    );
  });

  it("4) detects >= 3-episode dormant subway tracks and weaves mid-gap check-ins preserving chronologicalOrder", () => {
    const doc: DualSubwayTimelineDocument = {
      id: "sub-gap",
      title: "장기 연재 노선도",
      tracks: [
        { id: "t-main", label: "주인공", kind: "character", toneToken: "oklch(0.66 0.16 250)", canvasColorPreset: "5" },
        { id: "t-sub", label: "잠복 조력자", kind: "character", toneToken: "oklch(0.70 0.15 150)", canvasColorPreset: "4" },
      ],
      events: [
        { id: "g1", title: "1화 접선", chronologicalOrder: 1, eraLabel: "1부", calendarDateLabel: "1화", narrativeEpisodeOrder: 1, narrativeSceneIndex: 1, participantTrackIds: ["t-main", "t-sub"] },
        { id: "g2", title: "2화 추적", chronologicalOrder: 2, eraLabel: "1부", calendarDateLabel: "2화", narrativeEpisodeOrder: 2, narrativeSceneIndex: 1, participantTrackIds: ["t-main"] },
        { id: "g3", title: "3화 잠입", chronologicalOrder: 3, eraLabel: "1부", calendarDateLabel: "3화", narrativeEpisodeOrder: 3, narrativeSceneIndex: 1, participantTrackIds: ["t-main"] },
        { id: "g4", title: "4화 위기", chronologicalOrder: 4, eraLabel: "1부", calendarDateLabel: "4화", narrativeEpisodeOrder: 4, narrativeSceneIndex: 1, participantTrackIds: ["t-main"] },
        { id: "g5", title: "5화 재회", chronologicalOrder: 5, eraLabel: "1부", calendarDateLabel: "5화", narrativeEpisodeOrder: 5, narrativeSceneIndex: 1, participantTrackIds: ["t-main", "t-sub"] },
      ],
      mapPins: [],
    };

    const before = auditSubwayTrackColdAbsenceGaps(doc);
    expect(before.hasColdTrackGap).toBe(true);
    expect(before.findings[0]?.missingEpisodeSpan).toBe(3);

    const bridged = bridgeSubwayTrackColdGaps(doc);
    expect(bridged.bridgedCount).toBe(1);
    expect(bridged.afterReport.hasColdTrackGap).toBe(false);
    expect(bridged.nextDocument.events.map((e) => e.chronologicalOrder)).toEqual([1, 2, 3, 4, 5]);
    expect(exportSubwayTrackPresenceHeatmapSvg(bridged.nextDocument)).toContain(
      'data-generator="toonstudio-subway-track-heatmap-svg"',
    );
  });

  it("5) mounts all 4 UI surfaces end-to-end, packs Master Submission ZIP entries, and enforces line-count & color hygiene", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    // 1) StoryVisualFormatCards
    const { unmount: u1 } = render(
      <StoryVisualFormatCards
        activeFormat="webtoon"
        onSelectFormat={() => undefined}
        onSelectAudiencePreset={() => undefined}
      />,
    );
    expect(screen.getByTestId("story-format-dwell-plan-badge").textContent).toContain("목표 체류");
    fireEvent.click(screen.getByTestId("story-export-dwell-plan-json-btn"));
    u1();

    // 2) StoryEpisodeShotVarietyToolbar
    const base = createPlotrDocumentFromTemplate("proj-ui-n", "thriller");
    let shotDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c) => ({ ...c, framingPreset: "bust", cameraShot: "바스트샷" })),
    };
    const { unmount: u2 } = render(
      <StoryEpisodeShotVarietyToolbar
        document={shotDoc}
        onUpdateDocument={(updater) => {
          shotDoc = updater(shotDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-shot-variety-badge").textContent).toContain("연속 고착");
    fireEvent.click(screen.getByTestId("story-diversify-shot-runs-btn"));
    fireEvent.click(screen.getByTestId("story-export-shot-variety-tsv-btn"));
    expect(auditEpisodeShotScaleVariety(shotDoc).hasTalkingHeadMonotony).toBe(false);
    u2();

    // 3) PlotrScriveningsCodexView
    let scenes: readonly ScriptSceneCard[] = [
      {
        id: "sc-n-1",
        episodeId: "ep-1",
        orderIndex: 0,
        title: "옥상",
        body: '시간이 흘러 다음 날이 되었다.\n유진: "약속 시간 지났어."',
        cutNotes: "",
      },
    ];
    let snaps: readonly SceneSnapshotRecord[] = [];
    const { unmount: u3 } = render(
      <PlotrScriveningsCodexView
        scenes={scenes}
        snapshots={snaps}
        codexEntries={[]}
        onChange={(patch) => {
          scenes = patch.scenes;
          snaps = patch.snapshots;
        }}
      />,
    );
    expect(screen.getByTestId("scrivenings-inmediasres-badge").textContent).toContain("도입 지체");
    fireEvent.click(screen.getByTestId("scrivenings-trim-inmediasres-btn"));
    fireEvent.click(screen.getByTestId("scrivenings-export-inmediasres-md-btn"));
    expect(auditScriveningsInMediasResOpenings(scenes).isInMediasResSharp).toBe(true);
    expect(snaps.length).toBeGreaterThanOrEqual(1);
    u3();

    // 4) PlotrDualSubwayTimelineView
    let subwayDoc: DualSubwayTimelineDocument = {
      id: "sub-ui-n",
      title: "결장 노선 테스트",
      tracks: [
        { id: "t1", label: "주연", kind: "character", toneToken: "oklch(0.66 0.16 250)", canvasColorPreset: "5" },
        { id: "t2", label: "비밀선", kind: "plotline", toneToken: "oklch(0.70 0.15 150)", canvasColorPreset: "4" },
      ],
      events: [
        { id: "u1", title: "1화", chronologicalOrder: 1, eraLabel: "1부", calendarDateLabel: "1화", narrativeEpisodeOrder: 1, narrativeSceneIndex: 1, participantTrackIds: ["t1", "t2"] },
        { id: "u2", title: "2화", chronologicalOrder: 2, eraLabel: "1부", calendarDateLabel: "2화", narrativeEpisodeOrder: 2, narrativeSceneIndex: 1, participantTrackIds: ["t1"] },
        { id: "u3", title: "3화", chronologicalOrder: 3, eraLabel: "1부", calendarDateLabel: "3화", narrativeEpisodeOrder: 3, narrativeSceneIndex: 1, participantTrackIds: ["t1"] },
        { id: "u4", title: "4화", chronologicalOrder: 4, eraLabel: "1부", calendarDateLabel: "4화", narrativeEpisodeOrder: 4, narrativeSceneIndex: 1, participantTrackIds: ["t1"] },
      ],
      mapPins: [],
    };
    const { unmount: u4 } = render(
      <PlotrDualSubwayTimelineView
        document={subwayDoc}
        onChange={(next) => {
          subwayDoc = next;
        }}
      />,
    );
    expect(screen.getByTestId("subway-track-gap-badge").textContent).toContain("장기 결장");
    fireEvent.click(screen.getByTestId("subway-bridge-track-gaps-btn"));
    fireEvent.click(screen.getByTestId("subway-export-track-heatmap-svg-btn"));
    expect(auditSubwayTrackColdAbsenceGaps(subwayDoc).hasColdTrackGap).toBe(false);
    expect(textSpy).toHaveBeenCalledTimes(4);
    u4();

    const masterZip = buildEpisodeSubmissionMasterZip(shotDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("manifest/format-dwell-monetization-plan.json");
    expect(zipPaths).toContain("director/episode-shot-variety-matrix.tsv");
    expect(zipPaths).toContain("script/scrivenings-in-medias-res-audit.md");
    expect(zipPaths).toContain("world/subway-track-presence-heatmap.svg");

    const dir = resolve(import.meta.dirname ?? ".");
    const leafFiles = [
      "story-format-reading-dwell-slot-planner.ts",
      "story-episode-shot-rhythm-variety-director.ts",
      "StoryEpisodeShotVarietyToolbar.tsx",
      "story-scrivenings-in-medias-res-trimmer.ts",
      "StoryScriveningsInMediasResToolbar.tsx",
      "story-subway-track-absence-gap-reweaver.ts",
      "StorySubwayTrackGapToolbar.tsx",
      "StoryVisualFormatCards.tsx",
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

    for (const topView of [
      "StoryBeatCutStripAndAssetsPane.tsx",
      "StoryBeatScriveningsCodexView.tsx",
      "StoryBeatDualSubwayTimelineView.tsx",
    ]) {
      const src = readFileSync(resolve(dir, topView), "utf8");
      expect(src.split("\n").length, `${topView} <= 800 lines`).toBeLessThanOrEqual(800);
    }

    const selfSrc = readFileSync(
      resolve(dir, "story-atelier-dwellslot-shotvariety-inmediasres-trackgap.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
