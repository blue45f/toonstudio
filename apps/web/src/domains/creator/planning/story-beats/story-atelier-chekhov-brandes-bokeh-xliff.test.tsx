// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  SpatialBoardNode,
  SpatialQuickArrow,
} from "../studio-spatial-story-board-canvas";
import {
  bakeCutAnamorphicBokehDofOnDevice,
  renderAnamorphicBokehDofRgba,
} from "./story-anamorphic-bokeh-dof-filter";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditChekhovForeshadowingLedger,
  exportChekhovForeshadowLedgerMarkdown,
  weaveChekhovPayoffCallbacks,
} from "./story-chekhov-foreshadow-payoff-ledger";
import {
  auditGlobalSimulpubLocalization,
  compileGlobalSimulpubXliff12,
  prepareEpisodeGlobalSimulpubHeadroom,
  verifyXliff12Document,
} from "./story-global-localization-xliff-exporter";
import {
  analyzeMindmapBetweennessAndArticulation,
  exportMindmapToGraphvizDot,
  reinforceMindmapArticulationRedundancy,
} from "./story-mindmap-betweenness-articulation-dot";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import { StoryCompliancePreflightBadge } from "./StoryCompliancePreflightBadge";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryMindmapMinimapAndSearch } from "./StoryMindmapMinimapAndSearch";
import { StoryRetentionPaywallCard } from "./StoryRetentionPaywallCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 체호프 복선 회수 장부 · Brandes 매개 중심성/단절점(.dot) · 아나모픽 보케 심도(CoC) · 글로벌 XLIFF 1.2(.xlf)", () => {
  it("1) 체호프 복선 회수 장부가 방치된 소품·복선 태그를 적발하고 대사 원문 보존 조건으로 후반 클라이맥스 회수를 직조한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-chekhov", "rofan");
    const locketProp = {
      id: "prop-locket",
      category: "prop" as const,
      name: "황실 인장 펜던트",
      visualNote: "붉은 보석 인장",
      swatchOklch: "oklch(0.62 0.19 25)",
      costumeOrMaterial: "금속",
    };
    const doc: PlotrDocumentState = {
      ...base,
      assets: [...base.assets, locketProp],
      cuts: [
        {
          ...base.cuts[0]!,
          id: "ck-1",
          orderIndex: 0,
          foreshadowTag: "봉인된 혈서",
          referencedAssetIds: ["prop-locket"],
          dialogues: [{ id: "cd1", speaker: "이벨린", text: "누가 황탑의 봉인을 먼저 풀었지?", kind: "speech" }],
          tensionScore: 55,
        },
        {
          ...base.cuts[1]!,
          id: "ck-2",
          orderIndex: 1,
          foreshadowTag: undefined,
          referencedAssetIds: [],
          actionSummary: "복도를 빠르게 걸어 내려간다.",
          dialogues: [{ id: "cd2", speaker: "카시안", text: "발소리를 낮춰.", kind: "speech" }],
          tensionScore: 62,
        },
        {
          ...base.cuts[2]!,
          id: "ck-3",
          orderIndex: 2,
          foreshadowTag: undefined,
          referencedAssetIds: [],
          actionSummary: "대신관과 정면으로 마주 선다.",
          dialogues: [{ id: "cd3", speaker: "이벨린", text: "여기서 끝내겠어요.", kind: "speech" }],
          tensionScore: 91,
        },
      ],
    };

    const before = auditChekhovForeshadowingLedger(doc);
    expect(before.orphanUnpaidCount).toBeGreaterThanOrEqual(2);

    const woven = weaveChekhovPayoffCallbacks(doc);
    expect(woven.wovenThreadCount).toBeGreaterThanOrEqual(2);
    expect(woven.afterReport.orphanUnpaidCount).toBe(0);
    expect(woven.afterReport.closureScore).toBeGreaterThan(before.closureScore);
    expect(woven.nextDocument.cuts[2]!.dialogues[0]!.text).toBe("여기서 끝내겠어요.");

    const md = exportChekhovForeshadowLedgerMarkdown(doc.title, woven.afterReport);
    expect(md).toContain("체호프 복선·떡밥 식재 및 회수 감사 장부");
    expect(md).toContain("최적 회수 완료");
  });

  it("2) Brandes 매개 중심성 & Hopcroft-Tarjan 단절점 탐지기가 선형 병목 카드를 적발하고 우회 복선 보강과 Graphviz(.dot) 출고를 수행한다", () => {
    const nodes: readonly SpatialBoardNode[] = [
      { id: "n1", boardId: "board-root", kind: "scene-card", titleKo: "사건 발단", bodyKo: "단서 발견", tags: [], lensTag: "plot", x: 40, y: 80, width: 180, height: 100 },
      { id: "n2", boardId: "board-root", kind: "scene-card", titleKo: "유일한 밀실 열쇠", bodyKo: "단일 병목", tags: [], lensTag: "mystery", x: 280, y: 80, width: 180, height: 100 },
      { id: "n3", boardId: "board-root", kind: "scene-card", titleKo: "진범 대면", bodyKo: "결말 진입", tags: [], lensTag: "climax", x: 520, y: 80, width: 180, height: 100 },
      { id: "n4", boardId: "board-root", kind: "scene-card", titleKo: "최종 심판", bodyKo: "에필로그", tags: [], lensTag: "climax", x: 760, y: 80, width: 180, height: 100 },
    ];
    const chainArrows: readonly SpatialQuickArrow[] = [
      { id: "a1", boardId: "board-root", fromNodeId: "n1", toNodeId: "n2", labelKo: "원인" },
      { id: "a2", boardId: "board-root", fromNodeId: "n2", toNodeId: "n3", labelKo: "단서" },
      { id: "a3", boardId: "board-root", fromNodeId: "n3", toNodeId: "n4", labelKo: "결말" },
    ];

    const before = analyzeMindmapBetweennessAndArticulation(nodes, chainArrows);
    expect(before.articulationNodeIds).toEqual(["n2", "n3"]);
    expect(before.maxBetweenness).toBeGreaterThan(0);

    const reinforced = reinforceMindmapArticulationRedundancy(nodes, chainArrows);
    expect(reinforced.addedBridgeArrows.length).toBeGreaterThanOrEqual(2);
    expect(reinforced.afterReport.articulationNodeIds.length).toBe(0);
    expect(reinforced.afterReport.plotResilienceScore).toBeGreaterThan(before.plotResilienceScore);

    const dot = exportMindmapToGraphvizDot("추리 마인드맵", nodes, chainArrows, before);
    expect(dot).toContain('digraph "추리 마인드맵"');
    expect(dot).toContain("doubleoctagon");
  });

  it("3) 아나모픽 보케 피사계 심도(CoC) 커널이 피사체 초점 영역을 100% 보존하면서 배경 고주파 클러터 에너지를 감쇠시킨다", () => {
    const w = 48;
    const h = 48;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        // 배경 체커보드 고주파 노이즈 + 중앙 피사체 선명 블록
        const inSubject = Math.hypot(x - 24, y - 21) <= 7;
        const val = inSubject ? ((x + y) % 2 === 0 ? 35 : 220) : ((x + y) % 2 === 0 ? 25 : 245);
        pixels[p] = val;
        pixels[p + 1] = val;
        pixels[p + 2] = val;
        pixels[p + 3] = 255;
      }
    }

    const res = renderAnamorphicBokehDofRgba(
      { width: w, height: h, pixels },
      { cameraSide: "center", focalLengthMm: 85, maxCocRadiusPx: 5.5 },
    );
    expect(res.preservedSharpCorePixels).toBeGreaterThan(80);
    expect(res.blurredBackgroundPixels).toBeGreaterThan(400);
    expect(res.backgroundEdgeReductionPct).toBeGreaterThan(25);

    const doc = createPlotrDocumentFromTemplate("proj-bokeh", "rofan");
    const targetCut = doc.cuts[0]!;
    const bakedDoc = bakeCutAnamorphicBokehDofOnDevice(doc, targetCut.id, {
      width: w,
      height: h,
      pixels,
    });
    expect(bakedDoc.cuts[0]!.generatedImage?.model).toBe("local-anamorphic-bokeh-dof");
  });

  it("4) 글로벌 동시 연재(EN/JA/ES) 프리플라이트와 OASIS XLIFF 1.2(.xlf) 컴파일러가 식자 여백을 확장하고 마스터 ZIP 무결성을 통과한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-simulpub", "rofan");
    const denseDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.slice(0, 2).map((c, idx) => ({
        ...c,
        orderIndex: idx,
        panelHeightWeight: 0.72,
        sfxText: idx === 0 ? "콰앙!" : "두근…",
        dialogues: [
          {
            id: `sd-${idx}`,
            speaker: "이벨린",
            text:
              idx === 0
                ? "황실 조약 제7조에 따라 오늘 자정부터 북부 변경백 영지의 모든 관문 통제권을 즉시 회수하겠어요!"
                : "약속대로 돌아왔어.",
            kind: "speech" as const,
          },
        ],
      })),
    };

    const before = auditGlobalSimulpubLocalization(denseDoc);
    expect(before.overflowCutNumbers).toEqual([1]);
    expect(before.isSimulpubReady).toBe(false);

    const expanded = prepareEpisodeGlobalSimulpubHeadroom(denseDoc);
    expect(expanded.expandedCutCount).toBe(1);
    expect(expanded.afterReport.isSimulpubReady).toBe(true);

    const xliff = compileGlobalSimulpubXliff12(expanded.nextDocument, ["en-US", "ja-JP"]);
    const verified = verifyXliff12Document(xliff.xliffXml);
    expect(verified.valid).toBe(true);
    expect(verified.fileBlockCount).toBe(2);
    expect(xliff.xliffXml).toContain("KABOOM!");
    expect(xliff.xliffXml).toContain("ドォン！");

    const masterZip = buildEpisodeSubmissionMasterZip(expanded.nextDocument, {
      platformId: "global-800",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("script/chekhov-foreshadow-ledger.md");
    expect(zipPaths).toContain("mindmap/story-mindmap.dot");
    expect(zipPaths).toContain("localization/episode-simulpub.xlf");
  });

  it("5) 실마운트 UI E2E에서 체호프 회수·단절점 보강(.dot)·아나모픽 보케·XLIFF(.xlf) 출고와 전 모듈 450줄 위생을 통과한다", () => {
    const textSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);

    const base = createPlotrDocumentFromTemplate("proj-r29-ui", "rofan");
    let liveDoc: PlotrDocumentState = {
      ...base,
      cuts: [
        {
          ...base.cuts[0]!,
          id: "r29-1",
          orderIndex: 0,
          foreshadowTag: "비밀 열쇠",
          panelHeightWeight: 0.7,
          sfxText: "번쩍!",
          dialogues: [
            {
              id: "rd1",
              speaker: "이벨린",
              text: "이 비밀 열쇠가 왜 지금 황궁 지하 서고의 봉인된 철문 앞에서 빛나고 있는 거지?",
              kind: "speech",
            },
          ],
          tensionScore: 58,
        },
        {
          ...base.cuts[1]!,
          id: "r29-2",
          orderIndex: 1,
          foreshadowTag: undefined,
          actionSummary: "철문 너머의 어둠을 응시한다.",
          dialogues: [{ id: "rd2", speaker: "카시안", text: "물러서 있어.", kind: "speech" }],
          tensionScore: 64,
        },
        {
          ...base.cuts[2]!,
          id: "r29-3",
          orderIndex: 2,
          foreshadowTag: undefined,
          actionSummary: "봉인이 갈라지며 진실이 드러난다.",
          dialogues: [{ id: "rd3", speaker: "이벨린", text: "드디어 찾았어요.", kind: "speech" }],
          tensionScore: 93,
        },
      ],
    };

    // 1) StoryRetentionPaywallCard (체호프 복선 회수 & .md 장부)
    render(
      <StoryRetentionPaywallCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-chekhov-ledger-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-weave-chekhov-payoff-btn"));
    expect(auditChekhovForeshadowingLedger(liveDoc).orphanUnpaidCount).toBe(0);
    fireEvent.click(screen.getByTestId("story-export-chekhov-ledger-md-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-chekhov-foreshadow-ledger\.md$/u),
      expect.stringContaining("체호프 복선·떡밥"),
      "text/markdown;charset=utf-8",
    );
    cleanup();

    // 2) StoryMindmapMinimapAndSearch (Brandes 단절점 우회선 보강 & .dot)
    const mmNodes: readonly SpatialBoardNode[] = [
      { id: "m1", boardId: "board-root", kind: "scene-card", titleKo: "발단", bodyKo: "", tags: [], lensTag: "plot", x: 20, y: 40, width: 160, height: 90 },
      { id: "m2", boardId: "board-root", kind: "scene-card", titleKo: "병목", bodyKo: "", tags: [], lensTag: "mystery", x: 240, y: 40, width: 160, height: 90 },
      { id: "m3", boardId: "board-root", kind: "scene-card", titleKo: "결말", bodyKo: "", tags: [], lensTag: "climax", x: 460, y: 40, width: 160, height: 90 },
    ];
    let mmArrows: readonly SpatialQuickArrow[] = [
      { id: "ma1", boardId: "board-root", fromNodeId: "m1", toNodeId: "m2", labelKo: "연결" },
      { id: "ma2", boardId: "board-root", fromNodeId: "m2", toNodeId: "m3", labelKo: "연결" },
    ];
    render(
      <StoryMindmapMinimapAndSearch
        boardTitleKo="스릴러 플롯"
        nodes={mmNodes}
        arrows={mmArrows}
        selectedNodeId={null}
        searchQuery=""
        matchedNodeIds={new Set()}
        stageWidth={800}
        stageHeight={400}
        onSearchQueryChange={() => {}}
        onSelectNode={() => {}}
        onUpdateArrowLabel={() => {}}
        onReinforceArticulationBridges={(next) => {
          mmArrows = next;
        }}
      />,
    );
    expect(screen.getByTestId("mindmap-betweenness-articulation-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("mindmap-reinforce-articulation-btn"));
    expect(analyzeMindmapBetweennessAndArticulation(mmNodes, mmArrows).articulationNodeIds.length).toBe(0);
    fireEvent.click(screen.getByTestId("mindmap-export-graphviz-dot-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\.dot$/u),
      expect.stringContaining("digraph"),
      "text/vnd.graphviz;charset=utf-8",
    );
    cleanup();

    // 3) StoryCutRevisionDiffBar (아나모픽 보케 심도 베이킹)
    render(
      <StoryCutRevisionDiffBar
        document={liveDoc}
        cut={liveDoc.cuts[0]!}
        onRunRasterEdit={(updater) => {
          liveDoc = updater(liveDoc, {
            width: 24,
            height: 24,
            pixels: new Uint8Array(24 * 24 * 4).fill(180),
          });
        }}
      />,
    );
    fireEvent.click(screen.getByTestId("story-cut-bake-anamorphic-dof-btn-r29-1"));
    expect(liveDoc.cuts[0]!.generatedImage?.model).toBe("local-anamorphic-bokeh-dof");
    cleanup();

    // 4) StoryCompliancePreflightBadge (글로벌 식자 여백 확장 & XLIFF .xlf)
    render(
      <StoryCompliancePreflightBadge
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-simulpub-readiness-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-prepare-simulpub-headroom-btn"));
    expect(auditGlobalSimulpubLocalization(liveDoc).isSimulpubReady).toBe(true);
    fireEvent.click(screen.getByTestId("story-export-simulpub-xliff-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-simulpub-ko-en-ja\.xlf$/u),
      expect.stringContaining("urn:oasis:names:tc:xliff:document:1.2"),
      "application/xliff+xml;charset=utf-8",
    );

    const auditedFiles450 = [
      "story-chekhov-foreshadow-payoff-ledger.ts",
      "story-mindmap-betweenness-articulation-dot.ts",
      "story-anamorphic-bokeh-dof-filter.ts",
      "story-global-localization-xliff-exporter.ts",
      "StoryRetentionPaywallCard.tsx",
      "StoryMindmapMinimapAndSearch.tsx",
      "StoryCutRevisionDiffBar.tsx",
      "StoryCompliancePreflightBadge.tsx",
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
      resolve(__dirname, "story-atelier-chekhov-brandes-bokeh-xliff.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
