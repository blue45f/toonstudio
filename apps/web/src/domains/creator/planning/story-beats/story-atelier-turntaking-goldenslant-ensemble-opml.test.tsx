// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SketchCutCandidate } from "../studio-sketch-storyboard";
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
} from "../studio-spatial-story-board-canvas";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  analyzeContiFocalThirdsAndDynamicSlant,
  exportContiSlantedActionMaskSvg,
  shiftContiPanelsToGoldenRatioHierarchy,
} from "./story-conti-diagonal-focal-thirds-solver";
import {
  analyzeScriptTurnTakingCadence,
  exportDialogueTurnCadenceChartSvg,
  interleaveCounterReactionBeatsInMonologues,
} from "./story-dialogue-stichomythia-turntaking-solver";
import {
  analyzeEnsemblePresenceAndColdStreaks,
  exportEnsemblePresenceTimelineMatrixSvg,
  rebalanceEnsemblePresenceAndConfrontations,
} from "./story-ensemble-presence-coldstreak-analyzer";
import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";
import {
  compileMindmapOpml20Xml,
  synthesizeDramaticConflictCardBody,
} from "./story-mindmap-opml-archetype-synthesizer";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import { StoryContiBoundaryPreview } from "./StoryContiBoundaryPreview";
import { StoryDialogueNetworkCard } from "./StoryDialogueNetworkCard";
import { StoryMindmapNodeInspector } from "./StoryMindmapNodeInspector";
import { StoryScriptDramaturgyCard } from "./StoryScriptDramaturgyCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 스티코미티아 대사 공방 · 콘티 황금비/사선 액션 칸틀 · 군상극 공기화 바코드 · 마인드맵 3축 갈등/OPML 2.0", () => {
  it("1) 스티코미티아 턴테이킹 분석기가 동일 화자 3연속 이상 독점 발화를 적발하고 대사 보존 조건으로 리액션 비트를 교차 삽입한다", () => {
    const rawScript = [
      "[컷 1]",
      '세레나: "계약서 제3조를 다시 읽어 보세요."',
      '세레나: "북부 영지의 광산 채굴권은 처음부터 황실 소유가 아니었어요."',
      '세레나: "서명을 미루실수록 공작가의 손실만 커질 뿐이에요."',
      '카시안: "그 증거를 어디서 손에 넣었지?"',
    ].join("\n");

    const before = analyzeScriptTurnTakingCadence(rawScript, "webtoon");
    expect(before.needsTurnPacingBreak).toBe(true);
    expect(before.monologueStreaks.length).toBe(1);
    expect(before.monologueStreaks[0]!.speaker).toBe("세레나");

    const broken = interleaveCounterReactionBeatsInMonologues(rawScript, "webtoon");
    expect(broken.insertedReactionCount).toBe(1);
    expect(broken.afterReport.needsTurnPacingBreak).toBe(false);
    expect(broken.transformedScript).toContain('세레나: "계약서 제3조를 다시 읽어 보세요."');
    expect(broken.transformedScript).toContain('세레나: "서명을 미루실수록 공작가의 손실만 커질 뿐이에요."');
    expect(broken.transformedScript).toContain("[상대 리액션 비트:");

    const svg = exportDialogueTurnCadenceChartSvg("1화", broken.afterReport);
    expect(svg).toContain('data-generator="toonstudio-stichomythia-cadence-svg"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("2) 손그림 콘티 황금비·사선 액션 솔버가 50:50 단조 이등분 칸을 1:1.618 위계로 재배치하고 사선 액션 폴리곤(.svg)을 생성한다", () => {
    const cuts: readonly SketchCutCandidate[] = [
      { id: "c1", order: 0, rect: { x: 0.05, y: 0.05, width: 0.44, height: 0.42 }, inkRatio: 0.12, source: "auto" },
      { id: "c2", order: 1, rect: { x: 0.51, y: 0.05, width: 0.44, height: 0.42 }, inkRatio: 0.14, source: "auto" },
      { id: "c3", order: 2, rect: { x: 0.05, y: 0.51, width: 0.44, height: 0.42 }, inkRatio: 0.16, source: "auto" },
      { id: "c4", order: 3, rect: { x: 0.51, y: 0.51, width: 0.44, height: 0.42 }, inkRatio: 0.18, source: "auto" },
    ];

    const before = analyzeContiFocalThirdsAndDynamicSlant(cuts);
    expect(before.needsGoldenHierarchyShift).toBe(true);
    expect(before.equalSplitRowIndices.length).toBe(2);

    const shifted = shiftContiPanelsToGoldenRatioHierarchy(cuts);
    expect(shifted.afterReport.equalSplitRowIndices.length).toBe(0);
    expect(shifted.afterReport.goldenHarmonyScore).toBeGreaterThan(before.goldenHarmonyScore);

    const svg = exportContiSlantedActionMaskSvg("콘티 1쪽", shifted.nextCuts);
    expect(svg).toContain('data-generator="toonstudio-conti-slanted-golden-svg"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("3) 군상극 등장 바코드 감사기가 4컷 이상 공기화 주연과 미조우 핵심 쌍을 적발·보강하고 마스터 ZIP에 수록한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-ens", "rofan");
    const chars = base.assets.filter((a) => a.category === "character");
    expect(chars.length).toBeGreaterThanOrEqual(2);
    const charA = chars[0]!;
    const charB = chars[1]!;

    // charB를 전 컷에서 제거해 공기화 및 미조우 상태 유도
    const coldDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        orderIndex: idx,
        referencedAssetIds: [charA.id],
        actionSummary: `${charA.name} 혼자 서류를 검토한다.`,
        compositionBrief: `${charA.name} 단독 바스트샷`,
        dialogues: c.dialogues.map((d) => ({ ...d, speaker: charA.name })),
      })),
    };

    const before = analyzeEnsemblePresenceAndColdStreaks(coldDoc);
    expect(before.needsEnsembleRebalance).toBe(true);
    expect(before.coldStreakCharacterNames).toContain(charB.name);
    expect(before.worstColdStreakCuts).toBeGreaterThanOrEqual(4);
    expect(before.missingLeadPairings.length).toBeGreaterThanOrEqual(1);

    const rebalanced = rebalanceEnsemblePresenceAndConfrontations(coldDoc);
    expect(rebalanced.patchedCutCount).toBeGreaterThanOrEqual(1);
    expect(rebalanced.afterReport.missingLeadPairings.length).toBe(0);
    expect(rebalanced.afterReport.ensembleBalanceScore).toBeGreaterThan(
      before.ensembleBalanceScore,
    );
    expect(rebalanced.nextDocument.cuts.map((c) => c.dialogues)).toEqual(
      coldDoc.cuts.map((c) => c.dialogues),
    );

    const svg = exportEnsemblePresenceTimelineMatrixSvg("1화", rebalanced.afterReport);
    expect(svg).toContain('data-generator="toonstudio-ensemble-presence-svg"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const masterZip = buildEpisodeSubmissionMasterZip(rebalanced.nextDocument, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const paths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(paths).toContain("script/dialogue-turntaking-cadence.svg");
    expect(paths).toContain("mindmap/story-mindmap-outline.opml");
    expect(paths).toContain("manifest/cast-ensemble-presence-matrix.svg");
  });

  it("4) 마인드맵 3축 갈등 합성기와 순환 안전 BFS OPML 2.0 아웃라인 컴파일러가 사이클 그래프에서도 무결한 계층 XML을 생성한다", () => {
    const nodes: readonly SpatialBoardNode[] = [
      {
        id: "n1",
        boardId: "b1",
        kind: "character-note",
        titleKo: "북부 대공 카시안",
        bodyKo: "황실 감찰관",
        x: 0,
        y: 0,
        width: 220,
        height: 120,
        tags: ["주연"],
      },
      {
        id: "n2",
        boardId: "b1",
        kind: "scene-card",
        titleKo: "연회장 대면",
        bodyKo: "첫 조우",
        x: 280,
        y: 0,
        width: 220,
        height: 120,
        tags: ["사건"],
      },
    ];
    // 양방향 순환 화살표(n1 -> n2 -> n1)에서도 무한 루프 없이 2개 노드만 정확히 직렬화해야 함
    const cyclicArrows: readonly SpatialQuickArrow[] = [
      { id: "a1", boardId: "b1", fromNodeId: "n1", toNodeId: "n2" },
      { id: "a2", boardId: "b1", fromNodeId: "n2", toNodeId: "n1" },
    ];

    const synth = synthesizeDramaticConflictCardBody(nodes[0]!);
    expect(synth.enrichedBodyKo).toContain("황실 감찰관");
    expect(synth.enrichedBodyKo).toContain("[욕망]");
    expect(synth.enrichedBodyKo).toContain("[약점]");
    expect(synth.enrichedBodyKo).toContain("[반전]");

    const opml = compileMindmapOpml20Xml({
      documentTitle: "1화 구상",
      nodes,
      arrows: cyclicArrows,
      rootNodeId: "n1",
    });
    expect(opml.exportedNodeCount).toBe(2);
    expect(opml.maxDepth).toBe(2);
    expect(opml.opmlXml).toContain('<opml version="2.0">');
    expect(opml.opmlXml).toContain('text="북부 대공 카시안"');
    expect(opml.opmlXml).toContain('text="연회장 대면"');
  });

  it("5) 실마운트 UI E2E에서 티키타카 리액션·황금비 콘티·군상극 바코드·OPML 2.0 출력과 전 모듈 450줄 위생을 통과한다", () => {
    const textSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);

    // 1) StoryScriptDramaturgyCard
    let script = [
      "[컷 1]",
      '이벨린: "첫 번째 조건은 성문 개방이에요."',
      '이벨린: "두 번째 조건은 감찰 기록 원본 인계예요."',
      '이벨린: "세 번째 조건은 오늘 밤 안으로 회신하는 거예요."',
      '카시안: "좋다, 받아들이지."',
    ].join("\n");

    render(
      <StoryScriptDramaturgyCard
        rawScript={script}
        format="webtoon"
        onApplyStructuredScript={(next) => {
          script = next;
        }}
      />,
    );
    expect(screen.getByTestId("story-turntaking-cadence-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-break-monologue-streak-btn"));
    expect(script).toContain("[상대 리액션 비트:");
    fireEvent.click(screen.getByTestId("story-export-turntaking-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "script-turntaking-cadence-webtoon.turntaking.svg",
      expect.stringContaining("toonstudio-stichomythia-cadence-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 2) StoryContiBoundaryPreview
    let contiCuts: readonly SketchCutCandidate[] = [
      { id: "k1", order: 0, rect: { x: 0.05, y: 0.06, width: 0.44, height: 0.4 }, inkRatio: 0.1, source: "auto" },
      { id: "k2", order: 1, rect: { x: 0.51, y: 0.06, width: 0.44, height: 0.4 }, inkRatio: 0.1, source: "auto" },
    ];
    const pageDraft: HandDrawnContiPageDraft = {
      pageId: "p1",
      fileName: "conti-p1.png",
      pageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      width: 600,
      height: 850,
      grid: { width: 8, height: 8, data: new Uint8Array(64) },
      sensitivity: 50,
      cuts: contiCuts,
    };
    render(
      <StoryContiBoundaryPreview
        page={pageDraft}
        selectedCutId="k1"
        manuallyEdited={false}
        disabled={false}
        onRedetect={() => {}}
        onSelectCut={() => {}}
        onNudgeBoundary={() => {}}
        onRegularizeCuts={(next) => {
          contiCuts = next;
        }}
      />,
    );
    expect(screen.getByTestId("conti-golden-thirds-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("conti-apply-golden-ratio-btn"));
    expect(contiCuts[0]!.rect.width).not.toBeCloseTo(contiCuts[1]!.rect.width, 2);
    fireEvent.click(screen.getByTestId("conti-export-slanted-action-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      "p1-slanted-golden-panels.svg",
      expect.stringContaining("toonstudio-conti-slanted-golden-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 3) StoryDialogueNetworkCard
    const baseDoc = createPlotrDocumentFromTemplate("proj-r34-ui", "rofan");
    const leadOnly = baseDoc.assets.find((a) => a.category === "character")!;
    let liveDoc: PlotrDocumentState = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((c, idx) => ({
        ...c,
        orderIndex: idx,
        referencedAssetIds: [leadOnly.id],
        actionSummary: `${leadOnly.name} 단독 이동`,
        compositionBrief: `${leadOnly.name} 단독 샷`,
        dialogues: c.dialogues.map((d) => ({ ...d, speaker: leadOnly.name })),
      })),
    };
    render(
      <StoryDialogueNetworkCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-ensemble-coldstreak-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-rebalance-ensemble-presence-btn"));
    expect(analyzeEnsemblePresenceAndColdStreaks(liveDoc).missingLeadPairings.length).toBe(0);
    fireEvent.click(screen.getByTestId("story-export-ensemble-matrix-svg-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-ensemble-presence\.ensemble\.svg$/u),
      expect.stringContaining("toonstudio-ensemble-presence-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 4) StoryMindmapNodeInspector
    let nodeBody = "";
    const testNode: SpatialBoardNode = {
      id: "node-hero",
      boardId: "board-root",
      kind: "character-note",
      titleKo: "성녀 아리아",
      bodyKo: nodeBody,
      x: 40,
      y: 40,
      width: 220,
      height: 120,
      tags: ["주인공"],
    };
    render(
      <StoryMindmapNodeInspector
        selectedNode={testNode}
        canUndo={false}
        canSyncFromStory={true}
        expandBusy={false}
        onUndo={() => {}}
        onUpdateNode={(_id, patch) => {
          if (patch.bodyKo !== undefined) nodeBody = patch.bodyKo;
        }}
        onDeleteNode={() => {}}
        onExpandBranch={() => {}}
        onRenderLocalImage={() => {}}
      />,
    );
    fireEvent.click(screen.getByTestId("mindmap-synthesize-conflict-card-btn"));
    expect(nodeBody).toContain("[욕망]");
    fireEvent.click(screen.getByTestId("mindmap-export-opml20-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^mindmap-.*-outline\.opml$/u),
      expect.stringContaining('<opml version="2.0">'),
      "text/x-opml;charset=utf-8",
    );

    const auditedFiles450 = [
      "story-dialogue-stichomythia-turntaking-solver.ts",
      "story-conti-diagonal-focal-thirds-solver.ts",
      "story-ensemble-presence-coldstreak-analyzer.ts",
      "story-mindmap-opml-archetype-synthesizer.ts",
      "StoryScriptDramaturgyCard.tsx",
      "StoryContiBoundaryPreview.tsx",
      "StoryDialogueNetworkCard.tsx",
      "StoryMindmapNodeInspector.tsx",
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
      resolve(__dirname, "story-atelier-turntaking-goldenslant-ensemble-opml.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
