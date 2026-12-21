// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SpatialBoardNode, SpatialQuickArrow } from "../studio-spatial-story-board-canvas";
import { StoryContinuityAuditCard } from "./StoryContinuityAuditCard";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryDialogueNetworkCard } from "./StoryDialogueNetworkCard";
import { StoryMindmapNodeInspector } from "./StoryMindmapNodeInspector";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import {
  bakeCutSilverHalideGrainOnDevice,
  renderSilverHalideFilmGrainRgba,
} from "./story-cut-film-grain-halide-filter";
import {
  analyzePanelTransitionTaxonomy,
  diversifyMonotonousPanelTransitions,
  exportPanelTransitionTaxonomySvg,
} from "./story-cut-transition-taxonomy-balancer";
import {
  analyzeDialogueInterruptionAndOverlap,
  exportDialogueCadenceOverlapSvg,
  orchestrateHighTensionOverlapCues,
} from "./story-dialogue-interruption-overlap-orchestrator";
import {
  auditMindmapMysteryFairPlay,
  exportMindmapMysteryFairPlayMarkdown,
  synthesizeFairPlayClueAndFoilBody,
} from "./story-mindmap-mystery-clue-fairplay-auditor";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function buildTalkingHeadHighTensionDoc(): PlotrDocumentState {
  const base = createPlotrDocumentFromTemplate("proj-halide-fairplay", "rofan");
  const template = base.cuts[0]!;
  const speakers = ["서하", "도윤", "서하", "도윤", "서하"];
  const cuts: PlotrCutCard[] = speakers.map((sp, idx) => ({
    ...template,
    id: `cut-th-${idx + 1}`,
    orderIndex: idx,
    sceneTitle: `심문실 대치 ${idx + 1}`,
    locationName: "심문실",
    panelType: "normal",
    framingPreset: "bust",
    tensionScore: 84,
    emotionBeat: "경계",
    actionSummary: "책상을 사이에 두고 마주 앉아 있다",
    compositionBrief: "인물 상반신 투샷",
    dialogues: [
      {
        id: `dlg-th-${idx + 1}`,
        speaker: sp,
        text: "그날 밤 금고 열쇠는 네 주머니에 있었다.",
        kind: "speech",
      },
    ],
  }));
  return {
    ...base,
    title: "심문실의 그림자",
    cuts,
  };
}

describe("Silver-halide grain, 6-kind panel transition balancer, dialogue overlap & fair-play mystery", () => {
  it("1) protects dark ink lines and pure white speech balloons while graining midtones", () => {
    const w = 12;
    const h = 8;
    const pixels = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      const p = i * 4;
      if (i % 3 === 0) {
        // 진한 먹선 (L <= 0.18)
        pixels[p] = 15;
        pixels[p + 1] = 15;
        pixels[p + 2] = 18;
        pixels[p + 3] = 255;
      } else if (i % 3 === 1) {
        // 말풍선 순백 (L >= 0.94)
        pixels[p] = 250;
        pixels[p + 1] = 250;
        pixels[p + 2] = 252;
        pixels[p + 3] = 255;
      } else {
        // 중간 채색 면
        pixels[p] = 132;
        pixels[p + 1] = 126;
        pixels[p + 2] = 118;
        pixels[p + 3] = 255;
      }
    }

    const res = renderSilverHalideFilmGrainRgba({ width: w, height: h, pixels }, { grainAmplitude: 18 });
    expect(res.protectedInkOrPaperPixels).toBe((w * h * 2) / 3);
    expect(res.grainedMidtonePixels).toBe((w * h) / 3);
    expect(res.buffer.pixels[0]).toBe(15);
    expect(res.buffer.pixels[1]).toBe(15);
    expect(res.buffer.pixels[2]).toBe(18);
    expect(res.buffer.pixels[4]).toBe(250);
    expect(res.buffer.pixels[5]).toBe(250);
    expect(res.buffer.pixels[6]).toBe(252);

    const doc = buildTalkingHeadHighTensionDoc();
    const baked = bakeCutSilverHalideGrainOnDevice(doc, doc.cuts[0]!.id, {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]?.generatedImage?.model).toBe("local-silver-halide-film-grain");
    expect(baked.cuts[0]?.generatedImage?.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("2) detects monotonous talking-head streaks and diversifies transitions without touching dialogue text", () => {
    const doc = buildTalkingHeadHighTensionDoc();
    const before = analyzePanelTransitionTaxonomy(doc);
    expect(before.needsAspectBreathing).toBe(true);
    expect(before.talkingHeadStreakCutIds.length).toBeGreaterThan(0);

    const originalLines = doc.cuts.map((c) => c.dialogues[0]?.text);
    const diversified = diversifyMonotonousPanelTransitions(doc);
    expect(diversified.diversifiedCount).toBeGreaterThan(0);
    expect(diversified.afterReport.needsAspectBreathing).toBe(false);
    expect(diversified.afterReport.diversityScore).toBeGreaterThan(before.diversityScore);
    expect(diversified.nextDocument.cuts.map((c) => c.dialogues[0]?.text)).toEqual(originalLines);

    const svg = exportPanelTransitionTaxonomySvg(doc.title, diversified.afterReport);
    expect(svg).toContain('data-generator="toonstudio-transition-taxonomy-svg"');
    expect(svg).toContain("oklch(");
  });

  it("3) flags flat high-tension declarative lines and injects overlap acting cues cleanly", () => {
    const doc = buildTalkingHeadHighTensionDoc();
    const before = analyzeDialogueInterruptionAndOverlap(doc);
    expect(before.needsOverlapActingCues).toBe(true);
    expect(before.flatHighTensionCutIds.length).toBe(5);

    const originalTexts = doc.cuts.map((c) => c.dialogues[0]?.text);
    const orchestrated = orchestrateHighTensionOverlapCues(doc);
    expect(orchestrated.updatedCutCount).toBe(5);
    expect(orchestrated.afterReport.needsOverlapActingCues).toBe(false);
    expect(orchestrated.afterReport.cadenceTensionFitScore).toBe(100);
    expect(orchestrated.nextDocument.cuts.map((c) => c.dialogues[0]?.text)).toEqual(originalTexts);

    const svg = exportDialogueCadenceOverlapSvg(doc.title, orchestrated.nextDocument);
    expect(svg).toContain('data-generator="toonstudio-dialogue-overlap-svg"');
  });

  it("4) audits fair-play mystery reachability from clues to reveals and synthesizes clue/red-herring tags", () => {
    const mkNode = (id: string, titleKo: string, bodyKo: string): SpatialBoardNode => ({
      id,
      boardId: "b",
      kind: "scene-card",
      titleKo,
      bodyKo,
      x: 40,
      y: 60,
      width: 220,
      height: 120,
      tags: [],
    });
    const nodes: SpatialBoardNode[] = [
      mkNode("n-clue", "깨진 회중시계 단서", "범행 시각 11시 10분에 멈춘 물리 증거"),
      mkNode("n-reveal", "흑막 정체 폭로", "진범이 서재 비밀 통로로 빠져나간 진상 공개"),
    ];
    const unearned = auditMindmapMysteryFairPlay(nodes, []);
    expect(unearned.unearnedRevealNodeIds).toEqual(["n-reveal"]);
    expect(unearned.isFairPlayBalanced).toBe(false);

    const withFoil: SpatialBoardNode[] = [
      ...nodes,
      mkNode("n-foil", "함정 용의자 연막", "비서가 열쇠를 훔친 것처럼 위장한 거짓 단서"),
    ];
    const arrows: SpatialQuickArrow[] = [
      { id: "arr-1", boardId: "b", fromNodeId: "n-clue", toNodeId: "n-reveal", labelKo: "시간 증명에 연결" },
    ];
    const balanced = auditMindmapMysteryFairPlay(withFoil, arrows);
    expect(balanced.unearnedRevealNodeIds).toHaveLength(0);
    expect(balanced.fairPlayScore).toBe(100);
    expect(balanced.isFairPlayBalanced).toBe(true);

    const enrichedBody = synthesizeFairPlayClueAndFoilBody(nodes[0]!);
    expect(enrichedBody).toContain("[공정 단서]");
    expect(enrichedBody).toContain("[연막 오도]");
    expect(exportMindmapMysteryFairPlayMarkdown("추리 보드", withFoil, arrows)).toContain(
      "공정 추리(Fair-Play Mystery) 검증 리포트",
    );
  });

  it("5) mounts all 4 UI surfaces end-to-end, packs Master Submission ZIP entries, and enforces <= 450L hygiene", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    let currentDoc = buildTalkingHeadHighTensionDoc();
    const targetCut = currentDoc.cuts[0]!;
    let rasterBaked = false;

    const { unmount: u1 } = render(
      <StoryCutRevisionDiffBar
        document={currentDoc}
        cut={targetCut}
        onRunRasterEdit={(updater) => {
          currentDoc = updater(currentDoc, {
            width: 8,
            height: 8,
            pixels: new Uint8Array(8 * 8 * 4).fill(128),
          });
          rasterBaked = true;
        }}
      />,
    );
    fireEvent.click(screen.getByTestId(`story-cut-bake-halide-grain-btn-${targetCut.id}`));
    expect(rasterBaked).toBe(true);
    expect(currentDoc.cuts[0]?.generatedImage?.model).toBe("local-silver-halide-film-grain");
    u1();

    const { unmount: u2 } = render(
      <StoryContinuityAuditCard
        document={currentDoc}
        onUpdateDocument={(updater) => {
          currentDoc = updater(currentDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-transition-taxonomy-badge").textContent).toContain("대화 두상 연속");
    fireEvent.click(screen.getByTestId("story-diversify-transitions-btn"));
    fireEvent.click(screen.getByTestId("story-export-transitions-svg-btn"));
    expect(analyzePanelTransitionTaxonomy(currentDoc).needsAspectBreathing).toBe(false);
    u2();

    const { unmount: u3 } = render(
      <StoryDialogueNetworkCard
        document={currentDoc}
        onUpdateDocument={(updater) => {
          currentDoc = updater(currentDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-dialogue-overlap-badge").textContent).toContain("고긴장 평면 호흡");
    fireEvent.click(screen.getByTestId("story-orchestrate-overlap-cues-btn"));
    fireEvent.click(screen.getByTestId("story-export-overlap-svg-btn"));
    expect(analyzeDialogueInterruptionAndOverlap(currentDoc).needsOverlapActingCues).toBe(false);
    u3();

    let patchedBody = "";
    const node: SpatialBoardNode = {
      id: "node-reveal-1",
      boardId: "b",
      kind: "scene-card",
      titleKo: "진범 정체 폭로",
      bodyKo: "마지막 회의실 대면",
      x: 20,
      y: 20,
      width: 220,
      height: 120,
      tags: [],
    };
    const { unmount: u4 } = render(
      <StoryMindmapNodeInspector
        selectedNode={node}
        allNodes={[node]}
        allArrows={[]}
        canUndo={false}
        canSyncFromStory={true}
        expandBusy={false}
        onUndo={() => undefined}
        onUpdateNode={(_id, patch) => {
          if (patch.bodyKo) patchedBody = patch.bodyKo;
        }}
        onDeleteNode={() => undefined}
        onExpandBranch={() => undefined}
        onRenderLocalImage={() => undefined}
      />,
    );
    expect(screen.getByTestId("mindmap-fairplay-badge").textContent).toContain("무단서 반전 1곳");
    fireEvent.click(screen.getByTestId("mindmap-synthesize-fairplay-btn"));
    fireEvent.click(screen.getByTestId("mindmap-export-fairplay-md-btn"));
    expect(patchedBody).toContain("[공정 단서]");
    expect(textSpy).toHaveBeenCalledTimes(3);
    u4();

    const masterZip = buildEpisodeSubmissionMasterZip(currentDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("director/panel-transition-taxonomy.svg");
    expect(zipPaths).toContain("script/dialogue-cadence-tension.svg");
    expect(zipPaths).toContain("mindmap/mystery-fairplay-audit.md");

    const dir = resolve(import.meta.dirname ?? ".");
    const checkedFiles = [
      "story-cut-film-grain-halide-filter.ts",
      "story-cut-transition-taxonomy-balancer.ts",
      "story-dialogue-interruption-overlap-orchestrator.ts",
      "story-mindmap-mystery-clue-fairplay-auditor.ts",
      "StoryCutRevisionDiffBar.tsx",
      "StoryContinuityAuditCard.tsx",
      "StoryDialogueNetworkCard.tsx",
      "StoryMindmapNodeInspector.tsx",
      "story-platform-submission-zip-catalog.ts",
    ];
    for (const file of checkedFiles) {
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
      resolve(dir, "story-atelier-halidegrain-transitions-overlap-fairplay.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
