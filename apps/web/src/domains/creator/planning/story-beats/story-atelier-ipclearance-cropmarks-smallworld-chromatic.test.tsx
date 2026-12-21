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
  auditContiBleedAndSafeTrimZone,
  exportContiTrimCropMarksSvg,
  insetContiPanelsToSafeTrimZone,
} from "./story-conti-bleed-safezone-cropmark-auditor";
import {
  auditEpisodeIpChainOfTitle,
  exportEpisodeIpClearanceLedgerJson,
  stampFirstPartyIpChainOfTitle,
} from "./story-copyright-ip-bible-clearance-ledger";
import {
  bakeCutChromaticLensOnDevice,
  renderRadialChromaticLensRgba,
} from "./story-cut-chromatic-aberration-lens-filter";
import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";
import {
  analyzeMindmapSmallWorldTopology,
  exportMindmapSmallWorldJson,
  weaveSmallWorldCallbackShortcuts,
} from "./story-mindmap-smallworld-watts-strogatz";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import { StoryCompliancePreflightBadge } from "./StoryCompliancePreflightBadge";
import { StoryContiBoundaryPreview } from "./StoryContiBoundaryPreview";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryMindmapMinimapAndSearch } from "./StoryMindmapMinimapAndSearch";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Story Atelier: OSMU IP Chain-of-Title, Conti Safe-Trim Crop Marks, Watts-Strogatz Small-World & Radial Chromatic Lens", () => {
  it("1) audits 5-pillar OSMU secondary IP clearance and stamps missing first-party provenance descriptors", () => {
    const base = createPlotrDocumentFromTemplate("proj-osmu", "rofan");
    const incompleteDoc: PlotrDocumentState = {
      ...base,
      assets: base.assets.map((a, idx) =>
        idx === 0 ? { ...a, visualNote: "", costumeOrMaterial: "", sourceProjectLabel: "" } : a,
      ),
    };

    const before = auditEpisodeIpChainOfTitle(incompleteDoc);
    expect(before.isAllOsMuCleared).toBe(false);
    expect(before.pendingItemIds.length).toBeGreaterThanOrEqual(1);

    const stamped = stampFirstPartyIpChainOfTitle(incompleteDoc);
    expect(stamped.stampedCount).toBeGreaterThanOrEqual(1);
    expect(stamped.afterReport.isAllOsMuCleared).toBe(true);
    expect(stamped.afterReport.clearanceScore).toBe(100);

    const parsed = JSON.parse(
      exportEpisodeIpClearanceLedgerJson(stamped.nextDocument),
    ) as { standard: string; isAllOsMuCleared: boolean };
    expect(parsed.standard).toBe("ToonStudio-OSMU-IP-ChainOfTitle-v1");
    expect(parsed.isAllOsMuCleared).toBe(true);
  });

  it("2) detects non-bleed panels intruding into the B5 trim danger margin, insets them cleanly, and preserves intentional full-bleed panels", () => {
    const cuts: readonly SketchCutCandidate[] = [
      { id: "danger-1", order: 0, rect: { x: 0.01, y: 0.02, width: 0.52, height: 0.38 }, inkRatio: 0.14, source: "auto" },
      { id: "bleed-hero", order: 1, rect: { x: 0, y: 0.44, width: 0.98, height: 0.52 }, inkRatio: 0.22, source: "auto" },
    ];

    const before = auditContiBleedAndSafeTrimZone(cuts);
    expect(before.isSafeTrimClean).toBe(false);
    expect(before.trimDangerCutIds).toEqual(["danger-1"]);
    expect(before.intentionalFullBleedCutIds).toEqual(["bleed-hero"]);

    const inset = insetContiPanelsToSafeTrimZone(cuts);
    expect(inset.adjustedCount).toBe(1);
    expect(inset.afterReport.isSafeTrimClean).toBe(true);
    expect(inset.nextCuts[0]!.rect.x).toBeGreaterThanOrEqual(0.048);
    expect(inset.nextCuts[1]!.rect.width).toBe(0.98);

    const svg = exportContiTrimCropMarksSvg("콘티 1쪽", inset.nextCuts);
    expect(svg).toContain('data-generator="toonstudio-conti-cropmarks-svg"');
  });

  it("3) computes Floyd-Warshall Watts-Strogatz small-world metrics & weaves triangle shortcuts, and protects central focal pixels in chromatic lens baker", () => {
    const nodes: readonly SpatialBoardNode[] = [
      { id: "n1", boardId: "b", kind: "scene-card", titleKo: "발단", bodyKo: "", x: 0, y: 0, width: 200, height: 110, tags: [] },
      { id: "n2", boardId: "b", kind: "scene-card", titleKo: "전개", bodyKo: "", x: 240, y: 0, width: 200, height: 110, tags: [] },
      { id: "n3", boardId: "b", kind: "scene-card", titleKo: "위기", bodyKo: "", x: 480, y: 0, width: 200, height: 110, tags: [] },
      { id: "n4", boardId: "b", kind: "scene-card", titleKo: "결말", bodyKo: "", x: 720, y: 0, width: 200, height: 110, tags: [] },
    ];
    const chainArrows: readonly SpatialQuickArrow[] = [
      { id: "e1", boardId: "b", fromNodeId: "n1", toNodeId: "n2" },
      { id: "e2", boardId: "b", fromNodeId: "n2", toNodeId: "n3" },
      { id: "e3", boardId: "b", fromNodeId: "n3", toNodeId: "n4" },
    ];

    const beforeSw = analyzeMindmapSmallWorldTopology(nodes, chainArrows);
    expect(beforeSw.triangleCount).toBe(0);
    expect(beforeSw.characteristicPathLengthL).toBeCloseTo(1.667, 2);
    expect(beforeSw.needsCallbackShortcut).toBe(true);

    const woven = weaveSmallWorldCallbackShortcuts(nodes, chainArrows);
    expect(woven.addedCount).toBeGreaterThanOrEqual(1);
    expect(woven.afterReport.triangleCount).toBeGreaterThan(0);
    expect(woven.afterReport.characteristicPathLengthL).toBeLessThan(
      beforeSw.characteristicPathLengthL,
    );
    expect(exportMindmapSmallWorldJson("보드", nodes, woven.nextArrows)).toContain(
      "ToonStudio-Watts-Strogatz-SmallWorld-v1",
    );

    // 광학 색수차 렌즈: 중앙 화소는 100% 무변위 보호, 외곽 경계는 R/B 분산 발생 검증
    const w = 40;
    const h = 40;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        const v = x < 6 || x > 33 ? 240 : 128;
        pixels[p] = v;
        pixels[p + 1] = v;
        pixels[p + 2] = v;
        pixels[p + 3] = 255;
      }
    }
    const lens = renderRadialChromaticLensRgba({ width: w, height: h, pixels });
    expect(lens.centerProtectedPixels).toBeGreaterThan(40);
    const centerIdx = (20 * w + 20) * 4;
    expect(lens.buffer.pixels[centerIdx]).toBe(128);
    expect(lens.buffer.pixels[centerIdx + 2]).toBe(128);

    const doc = createPlotrDocumentFromTemplate("proj-lens", "rofan");
    const baked = bakeCutChromaticLensOnDevice(doc, doc.cuts[0]!.id, {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-radial-chromatic-lens");
  });

  it("4) mounts all 4 UI controls end-to-end and verifies Master Submission ZIP entries", () => {
    const textSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    const baseDoc = createPlotrDocumentFromTemplate("proj-ui-d", "rofan");
    let ipDoc: PlotrDocumentState = {
      ...baseDoc,
      assets: baseDoc.assets.map((a, idx) =>
        idx === 0 ? { ...a, visualNote: "", costumeOrMaterial: "" } : a,
      ),
    };

    // 1) StoryCompliancePreflightBadge
    render(
      <StoryCompliancePreflightBadge
        document={ipDoc}
        onUpdateDocument={(updater) => {
          ipDoc = updater(ipDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-ip-clearance-badge").textContent).toContain("보완");
    fireEvent.click(screen.getByTestId("story-stamp-ip-clearance-btn"));
    expect(auditEpisodeIpChainOfTitle(ipDoc).isAllOsMuCleared).toBe(true);
    fireEvent.click(screen.getByTestId("story-export-ip-clearance-json-btn"));
    expect(textSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\.ip-clearance\.json$/u),
      expect.stringContaining("ToonStudio-OSMU-IP-ChainOfTitle-v1"),
      "application/json;charset=utf-8",
    );
    cleanup();

    // 2) StoryContiBoundaryPreview
    let contiCuts: readonly SketchCutCandidate[] = [
      { id: "c1", order: 0, rect: { x: 0.01, y: 0.01, width: 0.45, height: 0.42 }, inkRatio: 0.1, source: "auto" },
    ];
    const pageDraft: HandDrawnContiPageDraft = {
      pageId: "p-trim",
      fileName: "trim.png",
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
    expect(screen.getByTestId("conti-safe-trim-badge").textContent).toContain("침범");
    fireEvent.click(screen.getByTestId("conti-inset-safe-trim-btn"));
    expect(auditContiBleedAndSafeTrimZone(contiCuts).isSafeTrimClean).toBe(true);
    fireEvent.click(screen.getByTestId("conti-export-cropmarks-svg-btn"));
    cleanup();

    // 3) StoryMindmapMinimapAndSearch
    const nodes: readonly SpatialBoardNode[] = [
      { id: "m1", boardId: "b", kind: "scene-card", titleKo: "A", bodyKo: "", x: 0, y: 0, width: 180, height: 100, tags: [] },
      { id: "m2", boardId: "b", kind: "scene-card", titleKo: "B", bodyKo: "", x: 220, y: 0, width: 180, height: 100, tags: [] },
      { id: "m3", boardId: "b", kind: "scene-card", titleKo: "C", bodyKo: "", x: 440, y: 0, width: 180, height: 100, tags: [] },
      { id: "m4", boardId: "b", kind: "scene-card", titleKo: "D", bodyKo: "", x: 660, y: 0, width: 180, height: 100, tags: [] },
    ];
    let arrows: readonly SpatialQuickArrow[] = [
      { id: "a1", boardId: "b", fromNodeId: "m1", toNodeId: "m2" },
      { id: "a2", boardId: "b", fromNodeId: "m2", toNodeId: "m3" },
      { id: "a3", boardId: "b", fromNodeId: "m3", toNodeId: "m4" },
    ];
    render(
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
    expect(screen.getByTestId("mindmap-smallworld-sigma-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("mindmap-weave-smallworld-shortcut-btn"));
    expect(arrows.length).toBeGreaterThan(3);
    fireEvent.click(screen.getByTestId("mindmap-export-smallworld-json-btn"));
    cleanup();

    // 4) StoryCutRevisionDiffBar
    let lensRan = false;
    render(
      <StoryCutRevisionDiffBar
        document={baseDoc}
        cut={baseDoc.cuts[0]!}
        onRunRasterEdit={() => {
          lensRan = true;
        }}
      />,
    );
    fireEvent.click(
      screen.getByTestId(`story-cut-bake-chromatic-lens-btn-${baseDoc.cuts[0]!.id}`),
    );
    expect(lensRan).toBe(true);

    const masterZip = buildEpisodeSubmissionMasterZip(ipDoc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("manifest/ip-chain-of-title-clearance.json");
    expect(zipPaths).toContain("mindmap/story-mindmap-smallworld.json");
  });

  it("5) enforces <= 450 line budget and zero raw hex / legacy color function / type-escape hygiene", () => {
    const dir = resolve(import.meta.dirname ?? ".");
    const auditedFiles = [
      "story-copyright-ip-bible-clearance-ledger.ts",
      "story-conti-bleed-safezone-cropmark-auditor.ts",
      "story-mindmap-smallworld-watts-strogatz.ts",
      "story-cut-chromatic-aberration-lens-filter.ts",
      "story-platform-submission-zip-catalog.ts",
      "story-platform-submission-zip.ts",
      "StoryCompliancePreflightBadge.tsx",
      "StoryContiBoundaryPreview.tsx",
      "StoryMindmapMinimapAndSearch.tsx",
      "StoryCutRevisionDiffBar.tsx",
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
      resolve(dir, "story-atelier-ipclearance-cropmarks-smallworld-chromatic.test.tsx"),
      "utf8",
    );
    expect(selfSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
