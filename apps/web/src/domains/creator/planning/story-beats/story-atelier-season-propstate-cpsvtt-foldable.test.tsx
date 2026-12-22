// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  compileBroadcastKaraokeWebVtt,
  relaxTimelineForBroadcastCpsCompliance,
  verifyKaraokeWebVttDocument,
} from "./story-broadcast-cps-karaoke-vtt-master";
import {
  analyzeBiomechanicalThumbAndFoldableBreakpoints,
  exportMultiFormFactorViewportMatrixSvg,
  optimizeCutFramingForMultiFormFactor,
} from "./story-fitts-thumb-ergonomics-and-svg-slices";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildMovieTimelineFromDocument,
  totalMovieTimelineDurationSec,
} from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  exportSeasonBufferRunwaySvg,
  simulateSeasonBufferAndErgonomics,
  stabilizeEpisodeForSeasonRunway,
} from "./story-season-manuscript-buffer-ergonomics";
import {
  auditSpatialPropAndChronologyState,
  exportSceneStateContinuityTableTsv,
  repairSpatialTransitionsAndPropState,
} from "./story-spatial-continuity-prop-tracker";
import { StoryContinuityAuditCard } from "./StoryContinuityAuditCard";
import { StoryMovieLipSyncExportButtons } from "./StoryMovieVisemeMonitorBadge";
import { StoryProductionScheduleCard } from "./StoryProductionScheduleCard";
import { StorySaccadeHeatmapCard } from "./StorySaccadeHeatmapCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 25화 세이브 런웨이/피로 ODE · 공간·시간대·소품 상태 기계 · 24fps CPS 카라오케 WebVTT · Fitts/폴더블 3기기 QA", () => {
  it("1) 25화 시즌 세이브 원고 소진 & Banister 누적 피로 시뮬레이터가 고부하 소진 주차를 예측하고 경량화로 런웨이를 연장한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-season", "regression-hunter");
    const heavyCuts = Array.from({ length: 10 }, (_, idx) => {
      const src = base.cuts[idx % base.cuts.length]!;
      return Object.freeze({
        ...src,
        id: `hv-${idx + 1}`,
        orderIndex: idx,
        sceneTitle: `${idx + 1}컷`,
        tensionScore: idx === 9 ? 92 : 54,
        framingPreset: "full" as const,
        cameraShot: "초고밀도 전경 풀샷",
        effectLine: "speed" as const,
        blocking3d: {
          actors: [
            { id: "actor-a" as const, labelKo: "주인공", x: 120, z: 80 },
            { id: "actor-b" as const, labelKo: "상대", x: 240, z: 80 },
          ] as const,
          cameraAzimuthDeg: -20,
          cameraElevationDeg: 10,
          focalLengthMm: 35,
          roomPreset: "room-studio" as const,
        },
      });
    });
    const heavyDoc: PlotrDocumentState = { ...base, cuts: Object.freeze(heavyCuts) };

    const before = simulateSeasonBufferAndErgonomics(heavyDoc, {
      seasonEpisodeCount: 25,
      initialReserveEpisodes: 3,
      weeklySustainableHours: 36,
    });
    expect(before.trajectory.length).toBe(25);
    expect(before.peakErgonomicFatigueScore).toBeGreaterThan(20);

    const stabilized = stabilizeEpisodeForSeasonRunway(heavyDoc, {
      seasonEpisodeCount: 25,
      initialReserveEpisodes: 3,
      weeklySustainableHours: 36,
    });
    expect(stabilized.optimizedCutCount).toBeGreaterThanOrEqual(6);
    expect(stabilized.afterReport.baseEpisodeHours).toBeLessThan(before.baseEpisodeHours);
    expect(stabilized.afterReport.minReserveEpisodes).toBeGreaterThan(before.minReserveEpisodes);

    const svg = exportSeasonBufferRunwaySvg(heavyDoc.title, stabilized.afterReport);
    expect(svg).toContain('data-generator="toonstudio-season-buffer-svg"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("2) 스크립트 슈퍼바이저 상태 기계가 공간 순간이동·시간대 역행·파손 소품 재등장을 적발하고 대사 손실 없이 자동 정합한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-supervisor", "rofan");
    const propAsset = {
      id: "prop-watch",
      category: "prop" as const,
      name: "회중시계",
      visualNote: "은빛 시계",
      swatchOklch: "oklch(0.75 0.08 240)",
      costumeOrMaterial: "은",
    };
    const brokenContinuityCuts = [
      {
        ...base.cuts[0]!,
        id: "sp-1",
        orderIndex: 0,
        sceneTitle: "1컷",
        locationName: "유리온실",
        lightingMood: "neon-night" as const,
        sceneEnvironment: "유리온실 · 심야",
        actionSummary: "이벨린이 심야 온실에서 깨진 회중시계를 내려다본다.",
        referencedAssetIds: ["prop-watch"],
        dialogues: [{ id: "d1", speaker: "이벨린", text: "시계가 부서졌어.", kind: "speech" as const }],
      },
      {
        ...base.cuts[1]!,
        id: "sp-2",
        orderIndex: 1,
        sceneTitle: "2컷",
        locationName: "북부 성채 집무실",
        panelType: "normal" as const,
        framingPreset: "closeup" as const,
        lightingMood: "sunny" as const,
        sceneEnvironment: "집무실 · 한낮",
        actionSummary: "이벨린이 회중시계를 꺼내 책상 위에 올린다.",
        referencedAssetIds: ["prop-watch"],
        dialogues: [{ id: "d2", speaker: "이벨린", text: "약속을 지킬 시간이에요.", kind: "speech" as const }],
      },
    ];
    const flawedDoc: PlotrDocumentState = {
      ...base,
      assets: [...base.assets, propAsset],
      cuts: Object.freeze(brokenContinuityCuts),
    };

    const before = auditSpatialPropAndChronologyState(flawedDoc);
    expect(before.teleportCount).toBe(1);
    expect(before.timeRegressionCount).toBe(1);
    expect(before.brokenPropLeakCount).toBe(1);
    expect(before.isSupervisorClean).toBe(false);

    const repaired = repairSpatialTransitionsAndPropState(flawedDoc);
    expect(repaired.repairedCount).toBeGreaterThanOrEqual(3);
    expect(repaired.afterReport.isSupervisorClean).toBe(true);
    // 대사 원문 100% 보존
    expect(repaired.nextDocument.cuts[1]!.dialogues[0]!.text).toBe("약속을 지킬 시간이에요.");

    const tsv = exportSceneStateContinuityTableTsv(repaired.afterReport);
    expect(tsv).toContain("Cut\tCutID\tLocation\tTimeOfDay\tPropLifecycle\tStatus");
    expect(tsv).toContain("CLEAN");
  });

  it("3) 방송 카라오케 WebVTT 마스터가 24fps 2프레임 컷 가드밴드와 모라 어절 타임태그를 생성하고 과속 CPS 클립을 자동 이완한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-cps-vtt", "rofan");
    const baseTimeline = buildMovieTimelineFromDocument(doc, 4);
    const fastTimeline = {
      ...baseTimeline,
      clips: baseTimeline.clips.slice(0, 2).map((c, idx) => ({
        ...c,
        durationSec: 1.0,
        cutSubtitleKo:
          idx === 0
            ? "이벨린: 오늘 자정이 지나기 전에 황실 문서고 깊숙이 숨겨진 비밀 계약서의 원본을 반드시 찾아내야만 해요!"
            : "카시안: 내가 정문 경비대를 맡을 테니 서둘러 움직여.",
      })),
    };

    const before = compileBroadcastKaraokeWebVtt(doc.title, fastTimeline, doc);
    expect(before.violationCueCount).toBeGreaterThanOrEqual(1);
    expect(before.wordTimestampTagCount).toBeGreaterThan(5);
    expect(verifyKaraokeWebVttDocument(before.karaokeVtt).valid).toBe(true);

    const relaxed = relaxTimelineForBroadcastCpsCompliance(fastTimeline);
    expect(relaxed.relaxedClipCount).toBeGreaterThanOrEqual(1);
    expect(relaxed.afterCompile.violationCueCount).toBe(0);
    expect(relaxed.afterCompile.maxCharsPerSecond).toBeLessThanOrEqual(16.0);

    const injectedTimeline = {
      ...baseTimeline,
      clips: [
        {
          ...baseTimeline.clips[0]!,
          durationSec: 3.0,
          cutSubtitleKo: "이벨린: 앞 --!> 중간 --> <script>뒤</script>",
        },
      ],
    };
    const sanitized = compileBroadcastKaraokeWebVtt("제목 --!> --> <tag>", injectedTimeline, doc);
    expect(sanitized.karaokeVtt).not.toContain("--!>");
    expect(sanitized.karaokeVtt).not.toContain("<script>");
    expect(sanitized.karaokeVtt).not.toContain("<tag>");
    expect(verifyKaraokeWebVttDocument(sanitized.karaokeVtt).valid).toBe(true);
  });

  it("4) Fitts 엄지 인체공학 & 폴더블(672×840) 뷰포트 감사기가 세로 잘림 컷을 안전 비율로 조율하고 마스터 ZIP 무결성을 통과한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-foldable", "rofan");
    const tallDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.slice(0, 3).map((c, idx) => ({
        ...c,
        orderIndex: idx,
        panelType: "normal",
        panelHeightWeight: idx === 1 ? 1.55 : 0.95,
      })),
    };

    const before = analyzeBiomechanicalThumbAndFoldableBreakpoints(tallDoc);
    expect(before.foldableClippedCutNumbers).toEqual([2]);
    expect(before.meanFittsDifficultyBits).toBeGreaterThan(1.5);

    const optimized = optimizeCutFramingForMultiFormFactor(tallDoc);
    expect(optimized.adjustedCutCount).toBe(1);
    expect(optimized.afterReport.foldableClippedCutNumbers.length).toBe(0);
    expect(optimized.afterReport.crossDeviceScore).toBe(100);

    const qaSvg = exportMultiFormFactorViewportMatrixSvg(tallDoc.title, optimized.afterReport);
    expect(qaSvg).toContain('data-generator="toonstudio-multiform-viewport-svg"');
    expect(qaSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const masterZip = buildEpisodeSubmissionMasterZip(optimized.nextDocument, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("nle/episode-broadcast.karaoke.vtt");
    expect(zipPaths).toContain("director/script-supervisor-continuity.tsv");
    expect(zipPaths).toContain("director/multiform-foldable-viewport-qa.svg");
    expect(zipPaths).toContain("schedule/season-save-buffer-runway.svg");
  });

  it("5) 실마운트 UI E2E에서 25화 세이브 안정화·공간/소품 보정·방송 카라오케(.karaoke.vtt)·폴더블 비율 조율과 전 모듈 450줄 위생을 통과한다", () => {
    const textSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);

    const base = createPlotrDocumentFromTemplate("proj-r28-ui", "rofan");
    let liveDoc: PlotrDocumentState = {
      ...base,
      cuts: [
        {
          ...base.cuts[0]!,
          id: "u1",
          orderIndex: 0,
          locationName: "온실",
          lightingMood: "neon-night",
          framingPreset: "full",
          effectLine: "speed",
          tensionScore: 52,
          panelHeightWeight: 1.5,
          panelType: "normal",
        },
        {
          ...base.cuts[1]!,
          id: "u2",
          orderIndex: 1,
          locationName: "성채 지하실",
          lightingMood: "sunny",
          framingPreset: "closeup",
          panelType: "normal",
          tensionScore: 88,
        },
      ],
    };

    // 1) StoryProductionScheduleCard
    render(
      <StoryProductionScheduleCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-season-buffer-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-stabilize-season-runway-btn"));
    fireEvent.click(screen.getByTestId("story-export-season-buffer-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-season-buffer-runway\.svg$/u),
      expect.stringContaining("toonstudio-season-buffer-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 2) StoryContinuityAuditCard
    render(
      <StoryContinuityAuditCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-spatial-supervisor-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-repair-spatial-prop-btn"));
    expect(auditSpatialPropAndChronologyState(liveDoc).isSupervisorClean).toBe(true);
    fireEvent.click(screen.getByTestId("story-export-supervisor-tsv-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-script-supervisor\.tsv$/u),
      expect.stringContaining("PropLifecycle"),
      "text/tab-separated-values;charset=utf-8",
    );
    cleanup();

    // 3) StoryMovieLipSyncExportButtons
    const timeline = buildMovieTimelineFromDocument(liveDoc, 4);
    render(
      <StoryMovieLipSyncExportButtons
        projectTitle={liveDoc.title}
        timeline={timeline}
        document={liveDoc}
        totalSec={totalMovieTimelineDurationSec(timeline)}
      />,
    );
    fireEvent.click(screen.getByTestId("story-movie-export-karaoke-vtt-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-broadcast\.karaoke\.vtt$/u),
      expect.stringContaining("WEBVTT"),
      "text/vtt;charset=utf-8",
    );
    cleanup();

    // 4) StorySaccadeHeatmapCard
    render(
      <StorySaccadeHeatmapCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-multiform-foldable-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-optimize-foldable-framing-btn"));
    expect(analyzeBiomechanicalThumbAndFoldableBreakpoints(liveDoc).foldableClippedCutNumbers.length).toBe(0);
    fireEvent.click(screen.getByTestId("story-export-multiform-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-multiform-viewport-qa\.svg$/u),
      expect.stringContaining("toonstudio-multiform-viewport-svg"),
      "image/svg+xml;charset=utf-8",
    );

    const auditedFiles450 = [
      "story-season-manuscript-buffer-ergonomics.ts",
      "story-spatial-continuity-prop-tracker.ts",
      "story-broadcast-cps-karaoke-vtt-master.ts",
      "story-fitts-thumb-ergonomics-and-svg-slices.ts",
      "StoryProductionScheduleCard.tsx",
      "StoryContinuityAuditCard.tsx",
      "StoryMovieVisemeMonitorBadge.tsx",
      "StorySaccadeHeatmapCard.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of auditedFiles450) {
      const src = readFileSync(resolve(__dirname, file), "utf8");
      expect(src.split("\n").length, `${file} <= 450 lines`).toBeLessThanOrEqual(450);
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
      resolve(__dirname, "story-atelier-season-propstate-cpsvtt-foldable.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
