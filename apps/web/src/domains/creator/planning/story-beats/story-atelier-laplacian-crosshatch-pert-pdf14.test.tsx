// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpatialBoardNode, SpatialQuickArrow } from "../studio-spatial-story-board-canvas";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import {
  bakeCutCrossHatchEngravingOnDevice,
  renderCrossHatchEngravingRgba,
} from "./story-crosshatch-engraving-filter";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import {
  analyzeMindmapSpectralLaplacian,
  exportMindmapToGraphMlXml,
} from "./story-mindmap-spectral-laplacian";
import * as layeredExportMod from "./story-motion-and-layered-export";
import * as pdf14Mod from "./story-pdf14-storyboard-exporter";
import {
  exportPertRiskSCurveSvg,
  simulateStudioPertDeadlineRisk,
} from "./story-pert-deadline-monte-carlo";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import { PlotrStoryAtelierWorkbench } from "./StoryBeatStoryAtelierWorkbench";

vi.mock("../../workspace/local-database-runtime", () => {
  const store = new Map<string, string>();
  return {
    resetFailedStudioLocalDatabaseOwnership: async () => false,
    acquireStudioLocalDatabase: async () => ({
      asAsyncKeyValueStore: (ns: string) => ({
        get: async (key: string) => store.get(`${ns}/${key}`) ?? null,
        set: async (key: string, value: string) => {
          store.set(`${ns}/${key}`, value);
        },
      }),
    }),
  };
});

beforeEach(() => {
  sessionStorage.clear();
  clearPlotrMemoryStoreForTest();
  clearAssetSnapshotVaultForTest();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeNode(id: string, titleKo: string, x: number): SpatialBoardNode {
  return {
    id,
    boardId: "root",
    kind: "scene-card",
    titleKo,
    bodyKo: "",
    x,
    y: 80,
    width: 180,
    height: 96,
    tags: [],
  };
}

describe("스토리 아틀리에 스펙트럼 라플라시안 피들러(λ₂) 군집/GraphML · 구조 텐서 3단 크로스해칭 · PERT 마감 몬테카를로 · ISO 32000-1 PDF 1.4 연출 북", () => {
  it("1) 스펙트럼 그래프 라플라시안(L = D - A)이 단절 그래프(λ₂=0)·아령형 병목·완전 연결 그래프의 대수적 연결도 서열과 4막 피들러 군집을 정확히 산출한다", () => {
    const nodes = [
      makeNode("n1", "1막 발단 A", 40),
      makeNode("n2", "1막 발단 B", 160),
      makeNode("n3", "2막 전개 C", 280),
      makeNode("n4", "3막 전환 D", 520),
      makeNode("n5", "4막 절정 E", 640),
      makeNode("n6", "4막 결말 F", 760),
    ];

    // 1) 단절된 두 개의 삼각형 -> connectedComponents = 2, λ₂ = 0
    const disconnectedArrows: SpatialQuickArrow[] = [
      { id: "a1", boardId: "root", fromNodeId: "n1", toNodeId: "n2", labelKo: "연결" },
      { id: "a2", boardId: "root", fromNodeId: "n2", toNodeId: "n3", labelKo: "연결" },
      { id: "a3", boardId: "root", fromNodeId: "n3", toNodeId: "n1", labelKo: "연결" },
      { id: "a4", boardId: "root", fromNodeId: "n4", toNodeId: "n5", labelKo: "연결" },
      { id: "a5", boardId: "root", fromNodeId: "n5", toNodeId: "n6", labelKo: "연결" },
      { id: "a6", boardId: "root", fromNodeId: "n6", toNodeId: "n4", labelKo: "연결" },
    ];
    const disc = analyzeMindmapSpectralLaplacian(nodes, disconnectedArrows);
    expect(disc.connectedComponents).toBe(2);
    expect(disc.algebraicConnectivityLambda2).toBe(0);

    // 2) 단일 브리지 간선(n3 -> n4)으로 두 삼각형을 연결한 아령(Barbell) 그래프 -> λ₂ > 0 이며 피들러 부호가 두 군집을 정확히 양분
    const barbellArrows: SpatialQuickArrow[] = [
      ...disconnectedArrows,
      { id: "bridge", boardId: "root", fromNodeId: "n3", toNodeId: "n4", labelKo: "전환" },
    ];
    const barbell = analyzeMindmapSpectralLaplacian(nodes, barbellArrows);
    expect(barbell.connectedComponents).toBe(1);
    expect(barbell.algebraicConnectivityLambda2).toBeGreaterThan(0.25);
    expect(barbell.algebraicConnectivityLambda2).toBeLessThan(0.75);
    expect(barbell.nodeClusters[0]!.fiedlerCoord).toBeLessThan(0);
    expect(barbell.nodeClusters[5]!.fiedlerCoord).toBeGreaterThan(0);
    expect(barbell.actBridgeArrowIds).toContain("bridge");

    // 3) 교차 간선들을 추가해 결속력을 높이면 대수적 연결도 λ₂가 엄격히 증가해야 한다
    const denseArrows: SpatialQuickArrow[] = [
      ...barbellArrows,
      { id: "x1", boardId: "root", fromNodeId: "n1", toNodeId: "n5", labelKo: "복선" },
      { id: "x2", boardId: "root", fromNodeId: "n2", toNodeId: "n6", labelKo: "회수" },
    ];
    const dense = analyzeMindmapSpectralLaplacian(nodes, denseArrows);
    expect(dense.algebraicConnectivityLambda2).toBeGreaterThan(barbell.algebraicConnectivityLambda2);

    const gml = exportMindmapToGraphMlXml("로판 플롯", nodes, barbellArrows);
    expect(gml).toContain("http://graphml.graphdrawing.org/xmlns");
    expect(gml).toContain('attr.name="fiedlerCoord"');
  });

  it("2) 구조 텐서 주곡률 3단 크로스해칭 동판 에칭기가 명도 단계별 단조 잉크 밀도(암부 > 중간톤 > 하이라이트)와 먹선 윤곽을 보존한다", () => {
    const w = 48;
    const h = 36;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        // 좌측 1/3 극암부(32) · 중앙 1/3 중간 음영(130) · 우측 1/3 밝은 하이라이트(242)
        const v = x < 16 ? 32 : x < 32 ? 130 : 242;
        pixels[p] = v;
        pixels[p + 1] = v;
        pixels[p + 2] = v;
        pixels[p + 3] = 255;
      }
    }

    const etched = renderCrossHatchEngravingRgba({ width: w, height: h, pixels });
    let sumDark = 0;
    let sumMid = 0;
    let sumLight = 0;
    for (let y = 4; y < h - 4; y += 1) {
      for (let x = 2; x < 14; x += 1) sumDark += etched.pixels[(y * w + x) * 4]!;
      for (let x = 18; x < 30; x += 1) sumMid += etched.pixels[(y * w + x) * 4]!;
      for (let x = 34; x < 46; x += 1) sumLight += etched.pixels[(y * w + x) * 4]!;
    }
    expect(sumDark).toBeLessThan(sumMid);
    expect(sumMid).toBeLessThan(sumLight);

    const doc = createPlotrDocumentFromTemplate("proj-etch", "rofan");
    const baked = bakeCutCrossHatchEngravingOnDevice(doc, doc.cuts[0]!.id, {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-structure-tensor-crosshatch");
  });

  it("3) 준-몬테카를로 PERT(1,024회) 마감 시뮬레이터가 P50 <= P85 <= P95 단조 백분위수·단조 S-Curve·공정 임계도를 보장한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-pert", "regression-hunter");
    const pert = simulateStudioPertDeadlineRisk(doc, {
      trials: 1024,
      parallelDeadlineHours: 28,
    });

    expect(pert.trials).toBe(1024);
    expect(pert.p50MakespanH).toBeGreaterThan(0);
    expect(pert.p85MakespanH).toBeGreaterThanOrEqual(pert.p50MakespanH);
    expect(pert.p95MakespanH).toBeGreaterThanOrEqual(pert.p85MakespanH);
    expect(pert.onTimeProbabilityPct).toBeGreaterThanOrEqual(0);
    expect(pert.onTimeProbabilityPct).toBeLessThanOrEqual(100);
    expect(pert.taskCriticalities.some((t) => t.criticalityIndexPct > 50)).toBe(true);

    for (let i = 1; i < pert.sCurvePoints.length; i += 1) {
      expect(pert.sCurvePoints[i]![1]).toBeGreaterThanOrEqual(pert.sCurvePoints[i - 1]![1]);
    }

    const svg = exportPertRiskSCurveSvg(doc.title, pert);
    expect(svg).toContain('data-generator="toonstudio-pert-risk-scurve"');
    expect(svg).toContain('id="pert-scurve-path"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("4) 순수 바이트 직렬화 ISO 32000-1 PDF 1.4 컴파일러가 정확한 xref 바이트 오프셋·다중 페이지·DeviceRGB XObject·마스터 ZIP 연동을 검증한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-pdf14", "rofan");
    // 6컷으로 확장하여 2페이지(4컷 + 2컷) PDF 페이지 분할 검증
    const sixCuts = [...base.cuts, ...base.cuts.slice(0, 2)].map((c, idx) => ({
      ...c,
      id: `pdf-cut-${idx + 1}`,
    }));
    const doc = { ...base, cuts: sixCuts };

    const pdfBytes = pdf14Mod.buildEpisodeStoryboardPdf14Bytes(doc);
    const inspected = pdf14Mod.inspectPdf14Structure(pdfBytes);
    expect(inspected.headerVersion).toBe("%PDF-1.4");
    expect(inspected.hasEofMarker).toBe(true);
    expect(inspected.xrefOffsetValid).toBe(true);
    expect(inspected.pageCount).toBe(2);
    expect(inspected.imageXObjectCount).toBe(6);

    const masterZip = buildEpisodeSubmissionMasterZip(base, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("pitch/episode-storyboard-book.pdf");
    expect(zipPaths).toContain("schedule/studio-pert-risk-scurve.svg");
    expect(zipPaths).toContain("mindmap/story-mindmap.graphml");
  });

  it("5) 워크벤치 실마운트 E2E에서 마인드맵 GraphML·3단 크로스해칭·PERT S-Curve·PDF 1.4 스토리보드 북이 동작하고 전 모듈 450줄 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });
    const textDownloadSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);
    const pdfDownloadSpy = vi
      .spyOn(pdf14Mod, "triggerStoryPdfDownload")
      .mockReturnValue(true);

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round20-e2e" />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"),
    );

    fireEvent.click(screen.getByTestId("plotr-template-rofan"));
    await screen.findByTestId("plotr-cut-strip-list");
    await waitFor(() =>
      expect(screen.getByTestId("plotr-template-rofan").closest("fieldset")?.disabled).toBe(false),
    );

    // 1) 자유 공간 마인드맵 탭 -> 스펙트럼 라플라시안 λ₂ 배지 및 GraphML(.graphml) 내보내기
    const spatialTab = screen.queryByTestId("plotr-view-tab-spatial");
    if (spatialTab) {
      fireEvent.click(spatialTab);
      expect(await screen.findByTestId("mindmap-spectral-lambda2-badge")).toBeTruthy();
      const gmlBtn = screen.getByTestId("mindmap-export-graphml-btn");
      if (!gmlBtn.hasAttribute("disabled")) {
        fireEvent.click(gmlBtn);
        expect(textDownloadSpy).toHaveBeenCalledWith(
          expect.stringMatching(/\.graphml$/u),
          expect.stringContaining("http://graphml.graphdrawing.org/xmlns"),
          "application/graphml+xml;charset=utf-8",
        );
      }
      fireEvent.click(screen.getByTestId("plotr-view-tab-atelier"));
      await screen.findByTestId("plotr-cut-strip-list");
    }

    // 2) 전문가 도구 -> PERT 몬테카를로 마감 확률 배지 및 S-Curve(.svg) 내보내기
    fireEvent.click(screen.getByTestId("plotr-toggle-expert-mode"));
    expect(await screen.findByTestId("story-pert-p95-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-export-pert-scurve-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-pert-risk-scurve\.svg$/u),
      expect.stringContaining("toonstudio-pert-risk-scurve"),
      "image/svg+xml;charset=utf-8",
    );

    // 3) 컷 부분 편집 모달 -> 구조 텐서 3단 크로스해칭 동판화 베이킹
    const openEditBtns = screen.getAllByTestId(/^story-open-region-edit-/u);
    const cutId = openEditBtns[0]!.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtns[0]!);
    fireEvent.click(await screen.findByTestId(`story-cut-bake-crosshatch-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("크로스해칭"),
    );

    // 4) 04 출력 단계 -> ISO 32000-1 PDF 1.4 다중 페이지 스토리보드 연출 북(.pdf) 출고
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(await screen.findByTestId("story-export-storyboard-pdf14-btn"));
    expect(pdfDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-storyboard-pitch\.pdf$/u),
      expect.any(Uint8Array),
    );

    const round20SourceFiles = [
      "story-mindmap-spectral-laplacian.ts",
      "story-crosshatch-engraving-filter.ts",
      "story-pert-deadline-monte-carlo.ts",
      "story-pdf14-storyboard-exporter.ts",
      "StoryMindmapMinimapAndSearch.tsx",
      "StoryCutRevisionDiffBar.tsx",
      "StoryProductionScheduleCard.tsx",
      "StoryCompliancePreflightBadge.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round20SourceFiles) {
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
      resolve(__dirname, "story-atelier-laplacian-crosshatch-pert-pdf14.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
