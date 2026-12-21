// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SketchCutCandidate } from "../studio-sketch-storyboard";
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
} from "../studio-spatial-story-board-canvas";
import { StoryContiBoundaryPreview } from "./StoryContiBoundaryPreview";
import { StoryMindmapMinimapAndSearch } from "./StoryMindmapMinimapAndSearch";
import { StoryContiPerspectivesReviewCard } from "./StorySceneVisualPromptCard";
import { StoryThreeDViewfinderSvg } from "./StoryThreeDViewfinderSvg";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState, StoryThreeDBlockingState } from "./story-beat-types";
import {
  auditContiNegativeSpaceBreathing,
  exportContiWhitespaceGuideSvg,
  rebalanceContiPageBreathingWhitespace,
} from "./story-conti-negative-space-breathing-auditor";
import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";
import {
  analyzeMindmapBranchEntropyAndDeadEnds,
  exportMindmapBranchBalanceJson,
  reconnectDroppedMindmapLeafThreads,
} from "./story-mindmap-narrative-entropy-pacing-balancer";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  auditIntraSceneKelvinContinuity,
  exportSceneKelvinContinuityTsv,
  harmonizeIntraSceneKelvinContinuity,
} from "./story-scene-lighting-continuity-kelvin-auditor";
import {
  auditThreeDHeadroomAndLeadRoom,
  autoFrameThreeDHeadroomAndLeadRoom,
  exportThreeDHeadroomLeadRoomGuideSvg,
} from "./story-three-d-headroom-leadroom-composer";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: Conti Negative-Space Breathing, 3D Headroom/Lead-Room, Intra-Scene Kelvin Continuity & Mindmap Branch Balance", () => {
  it("1) detects claustrophobic >84% conti panel coverage and relaxes gutter breathing room", () => {
    const cramped: readonly SketchCutCandidate[] = [
      { id: "p1", order: 0, rect: { x: 0.01, y: 0.01, width: 0.96, height: 0.48 }, inkRatio: 0.32, source: "auto" },
      { id: "p2", order: 1, rect: { x: 0.01, y: 0.50, width: 0.96, height: 0.48 }, inkRatio: 0.28, source: "auto" },
    ];
    const before = auditContiNegativeSpaceBreathing(cramped);
    expect(before.isClaustrophobic).toBe(true);
    expect(before.panelCoveragePct).toBeGreaterThan(84);

    const relaxed = rebalanceContiPageBreathingWhitespace(cramped);
    expect(relaxed.adjustedCount).toBe(2);
    expect(relaxed.afterReport.isClaustrophobic).toBe(false);
    expect(relaxed.afterReport.negativeSpacePct).toBeGreaterThan(22);
    expect(exportContiWhitespaceGuideSvg("1쪽", relaxed.nextCuts)).toContain(
      'data-generator="toonstudio-conti-whitespace-svg"',
    );
  });

  it("2) audits 3D viewfinder headroom & gaze lead-room and auto-frames harsh camera elevation", () => {
    const harshState: StoryThreeDBlockingState = {
      actors: [
        { id: "actor-a", labelKo: "서하", x: -0.9, z: 0.3 },
        { id: "actor-b", labelKo: "도윤", x: 0.8, z: -0.2 },
      ],
      cameraAzimuthDeg: 25,
      cameraElevationDeg: 38,
      focalLengthMm: 105,
    };
    const before = auditThreeDHeadroomAndLeadRoom(harshState);
    expect(typeof before.headroomPct).toBe("number");

    const framed = autoFrameThreeDHeadroomAndLeadRoom(harshState);
    expect(framed.nextState.focalLengthMm).toBeLessThanOrEqual(70);
    expect(exportThreeDHeadroomLeadRoomGuideSvg(framed.nextState)).toContain(
      'data-generator="toonstudio-3d-headroom-leadroom-svg"',
    );
  });

  it("3) flags >= 1800K color-temperature jumps in contiguous same-location cuts and locks Kelvin continuity preserving dialogue", () => {
    const base = createPlotrDocumentFromTemplate("proj-kelvin", "rofan");
    const drifted: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              locationName: "유리온실 응접실",
              isFlashback: false,
              lightingMood: "sunset",
              sceneEnvironment: "석양 노을 3000K",
            }
          : idx === 1
            ? {
                ...c,
                locationName: "유리온실 응접실",
                isFlashback: false,
                lightingMood: "rain",
                sceneEnvironment: "창백한 우천 형광등 6800K",
              }
            : c,
      ),
    };

    const before = auditIntraSceneKelvinContinuity(drifted);
    expect(before.isKelvinContinuous).toBe(false);
    expect(before.maxIntraSceneDeltaK).toBeGreaterThanOrEqual(1800);

    const originalDialogues = drifted.cuts.map((c) => c.dialogues);
    const harmonized = harmonizeIntraSceneKelvinContinuity(drifted);
    expect(harmonized.harmonizedCount).toBeGreaterThanOrEqual(1);
    expect(harmonized.afterReport.isKelvinContinuous).toBe(true);
    expect(harmonized.nextDocument.cuts.map((c) => c.dialogues)).toEqual(originalDialogues);
    expect(exportSceneKelvinContinuityTsv(harmonized.afterReport)).toContain("kelvin_k");
  });

  it("4) detects mid-board dropped mindmap leaf threads and reconnects them to the terminal convergence hub", () => {
    const nodes: readonly SpatialBoardNode[] = [
      { id: "n1", boardId: "b", kind: "scene-card", titleKo: "사건 발단", bodyKo: "", x: 0, y: 0, width: 180, height: 100, tags: [] },
      { id: "n2", boardId: "b", kind: "scene-card", titleKo: "비밀 단서 서브가지", bodyKo: "", x: 260, y: 140, width: 180, height: 100, tags: [] },
      { id: "n3", boardId: "b", kind: "scene-card", titleKo: "클라이맥스 대면", bodyKo: "", x: 520, y: 0, width: 180, height: 100, tags: [] },
      { id: "n4", boardId: "b", kind: "scene-card", titleKo: "최종 결말", bodyKo: "", x: 820, y: 0, width: 180, height: 100, tags: [] },
    ];
    const arrows: readonly SpatialQuickArrow[] = [
      { id: "a1", boardId: "b", fromNodeId: "n1", toNodeId: "n2" },
      { id: "a2", boardId: "b", fromNodeId: "n1", toNodeId: "n3" },
      { id: "a3", boardId: "b", fromNodeId: "n3", toNodeId: "n4" },
    ];

    const before = analyzeMindmapBranchEntropyAndDeadEnds(nodes, arrows);
    expect(before.droppedLeafNodeIds).toEqual(["n2"]);
    expect(before.needsLeafReconnection).toBe(true);

    const rejoined = reconnectDroppedMindmapLeafThreads(nodes, arrows);
    expect(rejoined.reconnectedCount).toBe(1);
    expect(rejoined.afterReport.droppedLeafNodeIds).toHaveLength(0);
    expect(rejoined.afterReport.needsLeafReconnection).toBe(false);
    expect(exportMindmapBranchBalanceJson("추리 보드", nodes, rejoined.nextArrows)).toContain(
      "ToonStudio-Mindmap-Branch-Entropy-Balance-v1",
    );
  });

  it("5) mounts all 4 UI surfaces end-to-end, packs Master Submission ZIP entries, and enforces <= 450L hygiene", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    // 1) StoryContiBoundaryPreview
    let contiCuts: readonly SketchCutCandidate[] = [
      { id: "c1", order: 0, rect: { x: 0.01, y: 0.01, width: 0.96, height: 0.48 }, inkRatio: 0.25, source: "auto" },
      { id: "c2", order: 1, rect: { x: 0.01, y: 0.50, width: 0.96, height: 0.48 }, inkRatio: 0.25, source: "auto" },
    ];
    const pageDraft: HandDrawnContiPageDraft = {
      pageId: "p-ws",
      fileName: "ws.png",
      pageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      width: 600,
      height: 850,
      grid: { width: 8, height: 8, data: new Uint8Array(64) },
      sensitivity: 50,
      cuts: contiCuts,
    };
    const { unmount: u1 } = render(
      <StoryContiBoundaryPreview
        page={pageDraft}
        selectedCutId="c1"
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
    expect(screen.getByTestId("conti-whitespace-breathing-badge").textContent).toContain("과밀 조판");
    fireEvent.click(screen.getByTestId("conti-rebalance-whitespace-btn"));
    fireEvent.click(screen.getByTestId("conti-export-whitespace-svg-btn"));
    expect(auditContiNegativeSpaceBreathing(contiCuts).isClaustrophobic).toBe(false);
    u1();

    // 2) StoryThreeDViewfinderSvg
    let stage3d: StoryThreeDBlockingState = {
      actors: [
        { id: "actor-a", labelKo: "A", x: -0.7, z: 0.4 },
        { id: "actor-b", labelKo: "B", x: 0.7, z: -0.3 },
      ],
      cameraAzimuthDeg: 28,
      cameraElevationDeg: 32,
      focalLengthMm: 95,
    };
    const { unmount: u2 } = render(
      <StoryThreeDViewfinderSvg
        state={stage3d}
        onChangeState={(updater) => {
          stage3d = updater(stage3d);
        }}
      />,
    );
    expect(screen.getByTestId("story-3d-headroom-leadroom-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-3d-autoframe-headroom-btn"));
    fireEvent.click(screen.getByTestId("story-3d-export-headroom-svg-btn"));
    expect(stage3d.focalLengthMm).toBeLessThanOrEqual(70);
    u2();

    // 3) StoryContiPerspectivesReviewCard (in StorySceneVisualPromptCard.tsx)
    const baseDoc = createPlotrDocumentFromTemplate("proj-ui-j", "rofan");
    let kelvinDoc: PlotrDocumentState = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((c, idx) =>
        idx === 0
          ? { ...c, locationName: "서재", isFlashback: false, lightingMood: "sunset", sceneEnvironment: "3000K 노을" }
          : idx === 1
            ? { ...c, locationName: "서재", isFlashback: false, lightingMood: "rain", sceneEnvironment: "6800K 냉색" }
            : c,
      ),
    };
    const { unmount: u3 } = render(
      <StoryContiPerspectivesReviewCard
        document={kelvinDoc}
        onUpdateDocument={(updater) => {
          kelvinDoc = updater(kelvinDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-scene-kelvin-badge").textContent).toContain("색온도 급변");
    fireEvent.click(screen.getByTestId("story-harmonize-kelvin-btn"));
    fireEvent.click(screen.getByTestId("story-export-kelvin-tsv-btn"));
    expect(auditIntraSceneKelvinContinuity(kelvinDoc).isKelvinContinuous).toBe(true);
    u3();

    // 4) StoryMindmapMinimapAndSearch
    const nodes: readonly SpatialBoardNode[] = [
      { id: "m1", boardId: "b", kind: "scene-card", titleKo: "발단", bodyKo: "", x: 0, y: 0, width: 180, height: 100, tags: [] },
      { id: "m2", boardId: "b", kind: "scene-card", titleKo: "방치 서브", bodyKo: "", x: 240, y: 150, width: 180, height: 100, tags: [] },
      { id: "m3", boardId: "b", kind: "scene-card", titleKo: "위기", bodyKo: "", x: 500, y: 0, width: 180, height: 100, tags: [] },
      { id: "m4", boardId: "b", kind: "scene-card", titleKo: "최종 결말", bodyKo: "", x: 780, y: 0, width: 180, height: 100, tags: [] },
    ];
    let arrows: readonly SpatialQuickArrow[] = [
      { id: "e1", boardId: "b", fromNodeId: "m1", toNodeId: "m2" },
      { id: "e2", boardId: "b", fromNodeId: "m1", toNodeId: "m3" },
      { id: "e3", boardId: "b", fromNodeId: "m3", toNodeId: "m4" },
    ];
    const { unmount: u4 } = render(
      <StoryMindmapMinimapAndSearch
        nodes={nodes}
        arrows={arrows}
        selectedNodeId={null}
        searchQuery=""
        matchedNodeIds={new Set()}
        stageWidth={1000}
        stageHeight={600}
        onSearchQueryChange={() => undefined}
        onSelectNode={() => undefined}
        onUpdateArrowLabel={() => undefined}
        onReinforceArticulationBridges={(next) => {
          arrows = next;
        }}
      />,
    );
    expect(screen.getByTestId("mindmap-branch-balance-badge").textContent).toContain("방치 분기 1곳");
    fireEvent.click(screen.getByTestId("mindmap-reconnect-dropped-leaves-btn"));
    fireEvent.click(screen.getByTestId("mindmap-export-branch-balance-json-btn"));
    expect(analyzeMindmapBranchEntropyAndDeadEnds(nodes, arrows).needsLeafReconnection).toBe(false);
    expect(textSpy).toHaveBeenCalledTimes(4);
    u4();

    const masterZip = buildEpisodeSubmissionMasterZip(kelvinDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("mindmap/story-mindmap-branch-balance.json");
    expect(zipPaths).toContain("director/three-d-headroom-leadroom-guide.svg");
    expect(zipPaths).toContain("color/scene-kelvin-continuity.tsv");

    const dir = resolve(import.meta.dirname ?? ".");
    const auditedFiles = [
      "story-conti-negative-space-breathing-auditor.ts",
      "story-three-d-headroom-leadroom-composer.ts",
      "story-scene-lighting-continuity-kelvin-auditor.ts",
      "story-mindmap-narrative-entropy-pacing-balancer.ts",
      "StoryContiBoundaryPreview.tsx",
      "StoryThreeDViewfinderSvg.tsx",
      "StorySceneVisualPromptCard.tsx",
      "StoryMindmapMinimapAndSearch.tsx",
      "story-platform-submission-zip-catalog.ts",
    ];
    for (const file of auditedFiles) {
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
    const selfSrc = readFileSync(
      resolve(dir, "story-atelier-whitespace-headroom-kelvin-branchbalance.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
