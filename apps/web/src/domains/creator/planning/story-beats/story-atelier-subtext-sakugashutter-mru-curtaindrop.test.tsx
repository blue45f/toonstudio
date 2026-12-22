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
import { StoryMovieBpmSyncBar } from "./StoryMovieBpmSyncBar";
import { PlotrIdeaToWebtoonBar } from "./StoryPremiseToWebtoonBar";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  analyzeMovieShutterAndSakugaImpact,
  applySakugaHitStopCadenceToTimeline,
  exportShutterSakugaTimingJson,
} from "./story-movie-shutter-sakuga-impact-director";
import type { StoryMovieTimelineState } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  auditPremiseDramaticIronySubtext,
  exportDramaticIronySubtextJson,
  weaveDramaticIronySubtextIntoPremise,
} from "./story-premise-subtext-irony-hook-composer";
import {
  auditScriveningsMruCausalOrder,
  exportScriveningsMruAuditMarkdown,
  repairScriveningsMruOrderWithSnapshots,
} from "./story-scrivenings-mru-stimulus-reaction-fixer";
import {
  auditSubwayEpisodeCurtainDrops,
  exportSubwayEpisodeCurtainDropsSvg,
  optimizeSubwayEpisodeCurtainDrops,
} from "./story-subway-episode-curtain-cliffhanger-planner";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: Dramatic Irony Subtext, 24fps Shutter/Sakuga Hit-Stop, Scrivenings MRU Causality & Subway Curtain-Drop", () => {
  it("1) audits one-line premise subtext layers and weaves involuntary physical contradiction + reader irony", () => {
    const flat = "비 오는 정류장에서 옛 친구와 마주쳤다";
    const before = auditPremiseDramaticIronySubtext(flat);
    expect(before.subtextTensionScore).toBeLessThan(40);

    const woven = weaveDramaticIronySubtextIntoPremise(flat);
    expect(woven.afterReport.hasSurfaceClaim).toBe(true);
    expect(woven.afterReport.hasInvoluntaryMicroAction).toBe(true);
    expect(woven.afterReport.hasReaderExclusiveIrony).toBe(true);
    expect(woven.afterReport.subtextTensionScore).toBe(100);
    expect(exportDramaticIronySubtextJson(woven.enrichedPremise)).toContain(
      "toonstudio.dramatic-irony-subtext-seed/1.0",
    );
  });

  it("2) computes 24fps 45-deg staccato shutter & hit-stop frames on climax cuts and tunes animatic cadence", () => {
    const doc = createPlotrDocumentFromTemplate("proj-sakuga", "regression-hunter");
    const highCut = { ...doc.cuts[0]!, tensionScore: 92 };
    const docWithClimax = {
      ...doc,
      cuts: [highCut, ...doc.cuts.slice(1)],
    };
    const timeline: StoryMovieTimelineState = {
      aspectRatio: "9:16",
      globalSubtitles: [],
      clips: [
        {
          id: "sk-1",
          sourceCutId: highCut.id,
          labelKo: "각성 일격",
          durationSec: 1.2,
          speed: 1,
          reversed: false,
          fadeIn: false,
          fadeOut: false,
          cameraMotion: "static",
          sfxPresetId: "impact",
          cutSubtitleKo: "지금이다!",
        },
      ],
    };

    const before = analyzeMovieShutterAndSakugaImpact(timeline, docWithClimax);
    expect(before.specs[0]?.shutterAngleDeg).toBe(45);
    expect(before.specs[0]?.hitStopFramesAt24Fps).toBe(4);
    expect(before.isSakugaCadenceReady).toBe(false);

    const tuned = applySakugaHitStopCadenceToTimeline(timeline, docWithClimax);
    expect(tuned.updatedClipCount).toBe(1);
    expect(tuned.afterReport.isSakugaCadenceReady).toBe(true);
    expect(tuned.timeline.clips[0]?.cameraMotion).toBe("shake");
    expect(exportShutterSakugaTimingJson("각성 쇼츠", tuned.timeline, docWithClimax)).toContain(
      "toonstudio.shutter-sakuga-impact-timing/1.0",
    );
  });

  it("3) detects inverted reaction-before-stimulus stage directions (MRU) and reorders them preserving dialogue & snapshots", () => {
    const scenes: readonly ScriptSceneCard[] = [
      {
        id: "sc-mru-1",
        episodeId: "ep-1",
        orderIndex: 0,
        title: "복도 기습",
        body: [
          "뒷걸음질 치며 발밑 그림자가 갈라진 것을 보았다.",
          '서하: "거기 누구야!"',
          "비명을 삼키며 창문이 깨지는 소리를 들었다.",
        ].join("\n"),
        cutNotes: "긴박한 클로즈업",
      },
    ];

    const before = auditScriveningsMruCausalOrder(scenes);
    expect(before.isMruClean).toBe(false);
    expect(before.invertedCount).toBe(2);

    const repaired = repairScriveningsMruOrderWithSnapshots(
      scenes,
      [],
      "2026-12-22T00:00:00.000Z",
    );
    expect(repaired.repairedCount).toBe(2);
    expect(repaired.nextSnapshots).toHaveLength(1);
    expect(repaired.afterReport.isMruClean).toBe(true);
    expect(repaired.nextScenes[0]?.body).toContain('서하: "거기 누구야!"');
    expect(repaired.nextScenes[0]?.body).toContain(
      "발밑 그림자가 갈라진 것을 보았다. 반사적으로 한 걸음 뒷걸음질 쳤다.",
    );
    expect(exportScriveningsMruAuditMarkdown("복도 기습", repaired.nextScenes)).toContain(
      "자극-반응 단위(MRU)",
    );
  });

  it("4) promotes mid-episode multi-track climax collisions to episode curtain-drops while preserving chronologicalOrder", () => {
    const doc: DualSubwayTimelineDocument = {
      id: "sub-curtain",
      title: "회차 절단신공 노선도",
      tracks: [
        { id: "t1", label: "주인공", kind: "character", toneToken: "oklch(0.66 0.16 250)", canvasColorPreset: "5" },
        { id: "t2", label: "대립자", kind: "character", toneToken: "oklch(0.64 0.18 25)", canvasColorPreset: "1" },
        { id: "t3", label: "진실 단서", kind: "plotline", toneToken: "oklch(0.72 0.15 150)", canvasColorPreset: "4" },
      ],
      events: [
        {
          id: "ev-mid-boom",
          title: "비밀 진실 폭로 대면",
          chronologicalOrder: 10,
          eraLabel: "본편",
          calendarDateLabel: "1화",
          narrativeEpisodeOrder: 1,
          narrativeSceneIndex: 1,
          participantTrackIds: ["t1", "t2", "t3"],
        },
        {
          id: "ev-flat-end",
          title: "조용한 귀가 산책",
          chronologicalOrder: 12,
          eraLabel: "본편",
          calendarDateLabel: "1화",
          narrativeEpisodeOrder: 1,
          narrativeSceneIndex: 2,
          participantTrackIds: ["t1"],
        },
      ],
      mapPins: [],
    };

    const before = auditSubwayEpisodeCurtainDrops(doc);
    expect(before.needsCurtainPromotion).toBe(true);
    expect(before.weakCurtainEpisodeNumbers).toEqual([1]);

    const optimized = optimizeSubwayEpisodeCurtainDrops(doc);
    expect(optimized.promotedEpisodeCount).toBe(1);
    expect(optimized.afterReport.needsCurtainPromotion).toBe(false);
    // 작중 연대기 순서(chronologicalOrder) 10, 12 그대로 보존 확인
    expect(optimized.nextDocument.events.map((e) => e.chronologicalOrder)).toEqual([10, 12]);
    expect(exportSubwayEpisodeCurtainDropsSvg(optimized.nextDocument)).toContain(
      'data-generator="toonstudio-subway-curtain-drops-svg"',
    );
  });

  it("5) mounts all 4 UI surfaces end-to-end, packs Master Submission ZIP entries, and enforces line-count & color hygiene", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    // 1) PlotrIdeaToWebtoonBar (in StoryPremiseToWebtoonBar.tsx)
    const { unmount: u1 } = render(
      <PlotrIdeaToWebtoonBar
        initialIdea="옥상에서 옛 동료와 마주쳤다"
        cutCount={4}
        onGenerateFromIdea={() => undefined}
      />,
    );
    expect(screen.getByTestId("plotr-subtext-irony-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("plotr-weave-subtext-irony-btn"));
    fireEvent.click(screen.getByTestId("plotr-export-subtext-irony-json-btn"));
    u1();

    // 2) StoryMovieBpmSyncBar
    const baseDoc = createPlotrDocumentFromTemplate("proj-ui-l", "thriller");
    const climaxDoc = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((c, idx) => (idx === 0 ? { ...c, tensionScore: 90 } : c)),
    };
    let timeline: StoryMovieTimelineState = {
      aspectRatio: "9:16",
      globalSubtitles: [],
      clips: [
        {
          id: "cl-ui-1",
          sourceCutId: climaxDoc.cuts[0]!.id,
          labelKo: "1컷",
          durationSec: 1.0,
          speed: 1,
          reversed: false,
          fadeIn: false,
          fadeOut: false,
          cameraMotion: "static",
          sfxPresetId: "impact",
          cutSubtitleKo: "멈춰!",
        },
      ],
    };
    const { unmount: u2 } = render(
      <StoryMovieBpmSyncBar
        document={climaxDoc}
        timeline={timeline}
        safeBaseName="sakuga-test"
        onApplyTimeline={(next) => {
          timeline = next;
        }}
      />,
    );
    expect(screen.getByTestId("story-movie-sakuga-shutter-badge").textContent).toContain("히트스톱");
    fireEvent.click(screen.getByTestId("story-movie-apply-sakuga-cadence-btn"));
    fireEvent.click(screen.getByTestId("story-movie-export-sakuga-json-btn"));
    expect(timeline.clips[0]?.cameraMotion).toBe("shake");
    u2();

    // 3) PlotrScriveningsCodexView
    let scenes: readonly ScriptSceneCard[] = [
      {
        id: "sc-ui-1",
        episodeId: "ep-1",
        orderIndex: 0,
        title: "밀실",
        body: '움찔하며 문고리가 돌아가는 소리를 들었다.\n도윤: "열지 마!"',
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
    expect(screen.getByTestId("scrivenings-mru-order-badge").textContent).toContain("어순 전도 1곳");
    fireEvent.click(screen.getByTestId("scrivenings-repair-mru-order-btn"));
    fireEvent.click(screen.getByTestId("scrivenings-export-mru-md-btn"));
    expect(auditScriveningsMruCausalOrder(scenes).isMruClean).toBe(true);
    expect(snaps.length).toBeGreaterThanOrEqual(1);
    u3();

    // 4) PlotrDualSubwayTimelineView
    let subwayDoc: DualSubwayTimelineDocument = {
      id: "sub-ui",
      title: "절단신공 테스트",
      tracks: [
        { id: "t1", label: "주인공", kind: "character", toneToken: "oklch(0.66 0.16 250)", canvasColorPreset: "5" },
        { id: "t2", label: "라이벌", kind: "character", toneToken: "oklch(0.64 0.18 25)", canvasColorPreset: "1" },
        { id: "t3", label: "흑막선", kind: "plotline", toneToken: "oklch(0.72 0.15 150)", canvasColorPreset: "4" },
      ],
      events: [
        {
          id: "e-peak",
          title: "대규모 결전 충돌",
          chronologicalOrder: 5,
          eraLabel: "1부",
          calendarDateLabel: "1화",
          narrativeEpisodeOrder: 1,
          narrativeSceneIndex: 1,
          participantTrackIds: ["t1", "t2", "t3"],
        },
        {
          id: "e-tail",
          title: "일상 정리",
          chronologicalOrder: 6,
          eraLabel: "1부",
          calendarDateLabel: "1화",
          narrativeEpisodeOrder: 1,
          narrativeSceneIndex: 2,
          participantTrackIds: ["t1"],
        },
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
    expect(screen.getByTestId("subway-curtain-drop-badge").textContent).toContain("엔딩 약세");
    fireEvent.click(screen.getByTestId("subway-optimize-curtain-drops-btn"));
    fireEvent.click(screen.getByTestId("subway-export-curtain-svg-btn"));
    expect(auditSubwayEpisodeCurtainDrops(subwayDoc).needsCurtainPromotion).toBe(false);
    expect(textSpy).toHaveBeenCalledTimes(4);
    u4();

    const masterZip = buildEpisodeSubmissionMasterZip(climaxDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("pitch/dramatic-irony-subtext-seed.json");
    expect(zipPaths).toContain("nle/episode-shutter-sakuga-timing.json");
    expect(zipPaths).toContain("script/scrivenings-mru-causality-audit.md");
    expect(zipPaths).toContain("world/subway-episode-curtain-drops.svg");

    const dir = resolve(import.meta.dirname ?? ".");
    const leafFiles = [
      "story-premise-subtext-irony-hook-composer.ts",
      "story-movie-shutter-sakuga-impact-director.ts",
      "story-scrivenings-mru-stimulus-reaction-fixer.ts",
      "StoryScriveningsMruToolbar.tsx",
      "story-subway-episode-curtain-cliffhanger-planner.ts",
      "StorySubwayCurtainDropToolbar.tsx",
      "StoryPremiseToWebtoonBar.tsx",
      "StoryMovieBpmSyncBar.tsx",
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
      "StoryBeatScriveningsCodexView.tsx",
      "StoryBeatDualSubwayTimelineView.tsx",
    ]) {
      const src = readFileSync(resolve(dir, topView), "utf8");
      expect(src.split("\n").length, `${topView} <= 800 lines`).toBeLessThanOrEqual(800);
      expect(src, topView).not.toContain("@ts-nocheck");
    }

    const selfSrc = readFileSync(
      resolve(dir, "story-atelier-subtext-sakugashutter-mru-curtaindrop.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
