// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SpatialBoardNode, SpatialQuickArrow } from "../studio-spatial-story-board-canvas";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  compileFacialRigMotion3Json,
  verifyFacialMotion3Integrity,
} from "./story-facial-motion3-curve-exporter";
import {
  analyzeBayesianSuspenseAndSurpriseArc,
  exportBayesianSuspenseSurpriseChartSvg,
  plantForeshadowAndAmplifyBayesianSurprise,
} from "./story-information-surprise-bayesian-arc";
import {
  computeTutteHarmonicMindmapLayout,
  exportMindmapToJsonCanvas10,
  verifyJsonCanvas10Document,
} from "./story-mindmap-tutte-barycentric-embedder";
import * as layeredExportMod from "./story-motion-and-layered-export";
import { buildMovieTimelineFromDocument, totalMovieTimelineDurationSec } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  calibrateEpisodeVerticalScrollPacing,
  exportVerticalScrollPacingStripSvg,
  simulateWebtoonThumbScrollKinematics,
} from "./story-scroll-velocity-gutter-director";
import { StoryMindmapMinimapAndSearch } from "./StoryMindmapMinimapAndSearch";
import { StoryMovieLipSyncExportButtons } from "./StoryMovieVisemeMonitorBadge";
import { StoryRetentionPaywallCard } from "./StoryRetentionPaywallCard";
import { StorySaccadeHeatmapCard } from "./StorySaccadeHeatmapCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 모바일 관성 스크롤 여백 운동학 · 베이지안 서스펜스/반전 정보량 · Tutte 조화 임베딩 & JSON Canvas · 8채널 페이셜 .motion3.json", () => {
  it("1) 세로 스크롤 엄지 운동학 엔진이 812px 뷰포트 하단 클라이맥스 조기 노출(Spoiler Peek)을 검출하고 여백 조율로 0건 격리한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-scroll", "regression-hunter");
    const setupCut = {
      ...base.cuts[0]!,
      id: "sc-setup",
      sceneTitle: "1컷",
      tensionScore: 48,
      panelHeightWeight: 0.62,
      panelType: "scroll-action" as const,
    };
    const climaxCut = {
      ...base.cuts[1]!,
      id: "sc-climax",
      sceneTitle: "2컷",
      tensionScore: 95,
      effectLine: "flash" as const,
      panelHeightWeight: 1.3,
    };
    const crampedDoc: PlotrDocumentState = {
      ...base,
      cuts: Object.freeze([setupCut, climaxCut]),
    };

    const before = simulateWebtoonThumbScrollKinematics(crampedDoc);
    expect(before.spoilerPeekViolationCount).toBe(1);
    expect(before.totalScrollDurationSec).toBeGreaterThan(1);

    const calibrated = calibrateEpisodeVerticalScrollPacing(crampedDoc);
    expect(calibrated.calibratedCutCount).toBe(1);
    expect(calibrated.afterReport.spoilerPeekViolationCount).toBe(0);
    expect(calibrated.afterReport.pacingHarmonyScore).toBe(100);

    const svg = exportVerticalScrollPacingStripSvg(
      calibrated.nextDocument.title,
      calibrated.afterReport,
    );
    expect(svg).toContain('data-generator="toonstudio-scroll-kinematics-svg"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("2) 베이지안 서스펜스 & KL-발산 반전 정보량 엔진이 무복선 후반 반전(개연성 급발진)을 적발하고 사전 복선 식재로 카타르시스를 개선한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-bayes", "rofan");
    const unseededCuts = [0, 1, 2, 3].map((idx) => {
      const src = base.cuts[idx % base.cuts.length]!;
      const isTwist = idx === 3;
      const { foreshadowTag: _droppedTag, ...cleanSrc } = src;
      void _droppedTag;
      return Object.freeze({
        ...cleanSrc,
        id: `by-${idx + 1}`,
        orderIndex: idx,
        sceneTitle: `${idx + 1}컷`,
        tensionScore: isTwist ? 94 : 42,
        effectLine: isTwist ? ("flash" as const) : ("none" as const),
        actionSummary: isTwist
          ? "충격 반전! 사실은 기사의 진짜 정체가 고대 마왕으로 각성했다."
          : "정원 산책로를 따라 조용히 차를 마신다.",
        dialogues: Object.freeze([
          {
            id: `bd-${idx + 1}`,
            speaker: "이벨린",
            text: isTwist ? "당신의 진짜 정체가 그거였군요!" : "오늘 날씨가 참 맑네요.",
            kind: "speech" as const,
          },
        ]),
      });
    });

    const abruptDoc: PlotrDocumentState = { ...base, cuts: Object.freeze(unseededCuts) };
    const before = analyzeBayesianSuspenseAndSurpriseArc(abruptDoc);

    expect(before.deusExMachinaCutNumbers).toContain(4);
    expect(before.totalSurpriseBits).toBeGreaterThan(0.1);
    for (const c of before.cuts) {
      expect(c.beliefEntropyBits).toBeGreaterThan(0);
      expect(c.beliefEntropyBits).toBeLessThanOrEqual(2.001);
      expect(c.klSurpriseBits).toBeGreaterThanOrEqual(0);
    }

    const amplified = plantForeshadowAndAmplifyBayesianSurprise(abruptDoc);
    expect(amplified.plantedSeedCount).toBeGreaterThanOrEqual(1);
    expect(amplified.afterReport.deusExMachinaCutNumbers.length).toBe(0);
    expect(amplified.afterReport.catharsisScore).toBeGreaterThan(before.catharsisScore);

    const chartSvg = exportBayesianSuspenseSurpriseChartSvg(
      amplified.nextDocument.title,
      amplified.afterReport,
    );
    expect(chartSvg).toContain('data-generator="toonstudio-bayesian-surprise-svg"');
    expect(chartSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("3) 마인드맵 Tutte 무게중심 조화 SOR 임베딩이 5중 겹침 카드를 겹침 0건으로 분리하고 개방형 JSON Canvas 1.0(.canvas)을 검증한다", () => {
    const stackedNodes: readonly SpatialBoardNode[] = [0, 1, 2, 3, 4].map((i) => ({
      id: `n-${i + 1}`,
      boardId: "board-root",
      kind: i === 1 ? "character-note" : "scene-card",
      titleKo: `장면 노드 ${i + 1}`,
      bodyKo: `핵심 서사 사건 ${i + 1}`,
      x: 120,
      y: 120,
      width: 220,
      height: 120,
      tags: ["1막"],
    }));
    const arrows: readonly SpatialQuickArrow[] = [
      { id: "a1", boardId: "board-root", fromNodeId: "n-1", toNodeId: "n-2", labelKo: "원인" },
      { id: "a2", boardId: "board-root", fromNodeId: "n-1", toNodeId: "n-3", labelKo: "복선" },
      { id: "a3", boardId: "board-root", fromNodeId: "n-2", toNodeId: "n-4", labelKo: "갈등" },
      { id: "a4", boardId: "board-root", fromNodeId: "n-3", toNodeId: "n-4", labelKo: "합류" },
      { id: "a5", boardId: "board-root", fromNodeId: "n-4", toNodeId: "n-5", labelKo: "결말" },
    ];

    const embedded = computeTutteHarmonicMindmapLayout(stackedNodes, arrows);
    expect(embedded.beforeOverlapCount).toBe(10);
    expect(embedded.afterOverlapCount).toBe(0);
    expect(embedded.meanEdgeLengthPx).toBeGreaterThan(100);

    const canvasRaw = exportMindmapToJsonCanvas10(embedded.nodes, arrows);
    expect(canvasRaw).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    const check = verifyJsonCanvas10Document(canvasRaw);
    expect(check.valid).toBe(true);
    expect(check.nodeCount).toBe(5);
    expect(check.edgeCount).toBe(5);
  });

  it("4) 2D 메쉬 리깅 .motion3.json 8채널 페이셜 컴파일러가 한국어 조음 동화·생리학적 눈깜빡임·메타데이터 합계 정합성과 마스터 ZIP 수록을 통과한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-facial-rig", "rofan");
    const timeline = buildMovieTimelineFromDocument(doc, 4);

    const motion3Raw = compileFacialRigMotion3Json(doc.title, timeline, doc, { fps: 24 });
    const check = verifyFacialMotion3Integrity(motion3Raw);

    expect(check.valid).toBe(true);
    expect(check.version).toBe(3);
    expect(check.fps).toBe(24);
    expect(check.curveCount).toBe(8);
    expect(check.blinkEventCount).toBeGreaterThanOrEqual(1);

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("rig2d/episode-facial-performance.motion3.json");
    expect(zipPaths).toContain("mindmap/story-mindmap.canvas");
    expect(zipPaths).toContain("manifest/bayesian-suspense-surprise.svg");
    expect(zipPaths).toContain("director/scroll-kinematics-pacing.svg");
  });

  it("5) 실마운트 UI E2E에서 스크롤 여백 조율·베이지안 복선 보강·Tutte 조화 정렬/.canvas·8채널 .motion3 출고가 동작하고 전 모듈 줄 수·위생 가드레일을 통과한다", () => {
    const textDownloadSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    const base = createPlotrDocumentFromTemplate("proj-r24-ui", "rofan");
    const unseededCuts = base.cuts.slice(0, 3).map((c, idx) => {
      const { foreshadowTag: _omit, ...rest } = c;
      void _omit;
      return Object.freeze({
        ...rest,
        orderIndex: idx,
        tensionScore: idx === 2 ? 95 : 44,
        panelHeightWeight: idx === 1 ? 0.6 : 1.1,
        actionSummary: idx === 2 ? "충격 반전! 진짜 정체가 각성했다." : "평온한 복도를 걷는다.",
      });
    });
    let liveDoc: PlotrDocumentState = { ...base, cuts: Object.freeze(unseededCuts) };

    // 1) StorySaccadeHeatmapCard: 스크롤 여백 조율 & 호흡도(.svg) 출고
    render(
      <StorySaccadeHeatmapCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-scroll-kinematics-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-calibrate-scroll-pacing-btn"));
    expect(simulateWebtoonThumbScrollKinematics(liveDoc).spoilerPeekViolationCount).toBe(0);
    fireEvent.click(screen.getByTestId("story-export-scroll-pacing-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-scroll-kinematics\.svg$/u),
      expect.stringContaining("toonstudio-scroll-kinematics-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 2) StoryRetentionPaywallCard: 베이지안 복선 식재 & 반전 정보량(.svg) 출고
    render(
      <StoryRetentionPaywallCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-bayesian-surprise-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-amplify-bayesian-surprise-btn"));
    expect(analyzeBayesianSuspenseAndSurpriseArc(liveDoc).deusExMachinaCutNumbers.length).toBe(0);
    fireEvent.click(screen.getByTestId("story-export-bayesian-surprise-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-bayesian-surprise\.svg$/u),
      expect.stringContaining("toonstudio-bayesian-surprise-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 3) StoryMindmapMinimapAndSearch: Tutte 조화 무겹침 정렬 & JSON Canvas(.canvas) 출고
    const mmNodes: readonly SpatialBoardNode[] = [
      { id: "m1", boardId: "b", kind: "scene-card", titleKo: "발단", bodyKo: "시작", x: 50, y: 50, width: 200, height: 100, tags: [] },
      { id: "m2", boardId: "b", kind: "scene-card", titleKo: "결말", bodyKo: "끝", x: 50, y: 50, width: 200, height: 100, tags: [] },
    ];
    let laidOutNodes = mmNodes;
    render(
      <StoryMindmapMinimapAndSearch
        boardTitleKo="로판 플롯"
        nodes={mmNodes}
        arrows={[{ id: "ma1", boardId: "b", fromNodeId: "m1", toNodeId: "m2" }]}
        selectedNodeId="m1"
        searchQuery=""
        matchedNodeIds={new Set()}
        stageWidth={1200}
        stageHeight={800}
        onSearchQueryChange={() => undefined}
        onSelectNode={() => undefined}
        onUpdateArrowLabel={() => undefined}
        onApplyHarmonicLayout={(next) => {
          laidOutNodes = next;
        }}
      />,
    );
    expect(screen.getByTestId("mindmap-harmonic-overlap-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("mindmap-tutte-harmonic-btn"));
    expect(laidOutNodes[0]!.x !== laidOutNodes[1]!.x || laidOutNodes[0]!.y !== laidOutNodes[1]!.y).toBe(true);
    fireEvent.click(screen.getByTestId("mindmap-export-jsoncanvas-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\.canvas$/u),
      expect.stringContaining('"fromSide"'),
      "application/json;charset=utf-8",
    );
    cleanup();

    // 4) StoryMovieLipSyncExportButtons: 8채널 페이셜 모션(.motion3.json) 출고
    const timeline = buildMovieTimelineFromDocument(liveDoc, 4);
    render(
      <StoryMovieLipSyncExportButtons
        projectTitle={liveDoc.title}
        timeline={timeline}
        document={liveDoc}
        totalSec={totalMovieTimelineDurationSec(timeline)}
      />,
    );
    fireEvent.click(screen.getByTestId("story-movie-export-facial-motion3-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-facial\.motion3\.json$/u),
      expect.stringContaining('"ParamMouthOpenY"'),
      "application/json;charset=utf-8",
    );

    const auditedFiles450 = [
      "story-scroll-velocity-gutter-director.ts",
      "story-information-surprise-bayesian-arc.ts",
      "story-mindmap-tutte-barycentric-embedder.ts",
      "story-facial-motion3-curve-exporter.ts",
      "StorySaccadeHeatmapCard.tsx",
      "StoryRetentionPaywallCard.tsx",
      "StoryMindmapMinimapAndSearch.tsx",
      "StoryMovieVisemeMonitorBadge.tsx",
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
      resolve(__dirname, "story-atelier-scroll-bayesian-tutte-facial.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
