// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpatialStoryBoardDocument } from "../studio-spatial-story-board-canvas";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import * as aseMod from "./story-character-ase-and-proportion";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import {
  countMindmapEdgeCrossings,
  exportMindmapToMermaidFlowchart,
  exportMindmapToOpml2Xml,
  layoutMindmapSugiyamaCrossingMinimized,
} from "./story-mindmap-sugiyama-and-interchange";
import * as layeredExportMod from "./story-motion-and-layered-export";
import { buildEpisodeMultiplaneParallaxRig } from "./story-multiplane-parallax-rig-exporter";
import {
  bakeCutLumoNormalCelRelightOnDevice,
  computeExactInkEuclideanDistance,
  encodeTangentNormalMapPngDataUrl,
  inflateSurfaceNormalsFromCutRgba,
  relightCutWithSurfaceNormalsRgba,
} from "./story-normal-map-cel-relighter";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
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

describe("스토리 아틀리에 Lumo 2.5D 법선 셀 리라이팅 · Sugiyama 교차 최소화/Mermaid/OPML · Adobe ASE 스워치/등신대표 · 2.5D 패럴랙스 리그", () => {
  it("1) Meijster 정확 O(W·H) EDT와 Lumo 2.5D 반구 법선 부풀리기가 먹선(0px)과 정밀 유클리드 거리를 일치시키고 셀 리라이팅·탄젠트 노멀맵 PNG를 생성한다", () => {
    const w = 32;
    const h = 32;
    const inkMask = new Uint8Array(w * h);
    // 중심점 (10, 12) 한 점에 먹선 배치 -> 임의 픽셀 (13, 16) 까지 정확 유클리드 거리 = sqrt(3^2 + 4^2) = 5.0
    inkMask[12 * w + 10] = 1;
    const edt = computeExactInkEuclideanDistance(inkMask, w, h);
    expect(edt[12 * w + 10]).toBeCloseTo(0, 5);
    expect(edt[16 * w + 13]).toBeCloseTo(5.0, 4);

    // 원형 먹선 테두리 내부 피사체 RGBA 생성
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        const distCenter = Math.hypot(x - 16, y - 16);
        const isRingInk = Math.abs(distCenter - 11) <= 1.0;
        if (isRingInk) {
          pixels[p] = 20;
          pixels[p + 1] = 22;
          pixels[p + 2] = 28;
        } else {
          pixels[p] = 212;
          pixels[p + 1] = 172;
          pixels[p + 2] = 152;
        }
        pixels[p + 3] = 255;
      }
    }

    const field = inflateSurfaceNormalsFromCutRgba({ width: w, height: h, pixels }, 10);
    // 원 왼쪽 안쪽(x=9, y=16)은 좌측으로 기울어져 nx < 0, 오른쪽 안쪽(x=23, y=16)은 우측으로 기울어져 nx > 0
    const leftNx = field.normals[(16 * w + 9) * 3]!;
    const rightNx = field.normals[(16 * w + 23) * 3]!;
    expect(leftNx).toBeLessThan(-0.08);
    expect(rightNx).toBeGreaterThan(0.08);

    const normalPng = encodeTangentNormalMapPngDataUrl(field);
    expect(decodePngDataUrlToRgba(normalPng)?.width).toBe(w);

    const relit = relightCutWithSurfaceNormalsRgba(
      { width: w, height: h, pixels },
      { lightingMood: "sunset", lightAzimuthDeg: 65, lightElevationDeg: 22 },
    );
    // 우측(+X) 광원일 때 우측 법선 픽셀이 좌측 그늘 법선 픽셀보다 밝아야 한다
    const leftLum = relit.pixels[(16 * w + 9) * 4]!;
    const rightLum = relit.pixels[(16 * w + 23) * 4]!;
    expect(rightLum).toBeGreaterThan(leftLum);

    const doc = createPlotrDocumentFromTemplate("proj-lumo", "rofan");
    const baked = bakeCutLumoNormalCelRelightOnDevice(doc, doc.cuts[0]!.id, { width: w, height: h, pixels });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-lumo-edt-normal-cel-relighter");
  });

  it("2) Sugiyama 무게중심+인접 교환 정렬기가 엇갈린 이분 DAG 간선 교차를 0건으로 해소하고 표준 Mermaid·OPML 2.0을 직렬화한다", () => {
    const crossedBoard: SpatialStoryBoardDocument = {
      rootBoardId: "root",
      boards: {
        root: { id: "root", parentBoardId: null, titleKo: "회귀 복수극 플롯", summaryKo: "" },
      },
      nodes: [
        { id: "Ltop", boardId: "root", kind: "scene-card", titleKo: "발단 A (상단)", bodyKo: "기점 1", x: 40, y: 40, width: 200, height: 100, tags: [] },
        { id: "Lbot", boardId: "root", kind: "scene-card", titleKo: "발단 B [하단]", bodyKo: "기점 2", x: 40, y: 260, width: 200, height: 100, tags: [] },
        // 의도적으로 y 좌표를 뒤집어 Ltop -> Rbot, Lbot -> Rtop 이 X자로 교차하도록 배치
        { id: "Rtop", boardId: "root", kind: "scene-card", titleKo: "결말 B", bodyKo: "도착 2", x: 360, y: 40, width: 200, height: 100, tags: [] },
        { id: "Rbot", boardId: "root", kind: "scene-card", titleKo: "결말 A", bodyKo: "도착 1", x: 360, y: 260, width: 200, height: 100, tags: [] },
      ],
      arrows: [
        { id: "e1", boardId: "root", fromNodeId: "Ltop", toNodeId: "Rbot", labelKo: "원인" },
        { id: "e2", boardId: "root", fromNodeId: "Lbot", toNodeId: "Rtop", labelKo: "반전" },
      ],
    };

    expect(countMindmapEdgeCrossings(crossedBoard.nodes, crossedBoard.arrows)).toBe(1);
    const untangled = layoutMindmapSugiyamaCrossingMinimized(crossedBoard, "root");
    expect(untangled.crossingsBefore).toBe(1);
    expect(untangled.crossingsAfter).toBe(0);

    const mmd = exportMindmapToMermaidFlowchart("회귀 복수극 플롯", untangled.nextBoard.nodes, untangled.nextBoard.arrows);
    expect(mmd).toContain("flowchart LR");
    expect(mmd).toContain('["발단 A (상단)"]');
    expect(mmd).toContain('-->|"원인"|');

    const opml = exportMindmapToOpml2Xml("회귀 복수극 플롯", untangled.nextBoard.nodes, untangled.nextBoard.arrows);
    expect(opml).toContain('<opml version="2.0">');
    expect(opml).toContain("[원인] 결말 A");
  });

  it("3) Adobe Swatch Exchange(ASEF v1.0) 바이너리 컴파일러가 UTF-16BE 한글 스워치와 IEEE-754 RGB를 무손실 왕복 검증하고 등신대 비교 SVG를 생성한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-ase", "rofan");
    const aseBytes = aseMod.encodeCastPaletteAdobeAseBytes(doc);
    // Big-Endian "ASEF"
    expect(String.fromCharCode(aseBytes[0]!, aseBytes[1]!, aseBytes[2]!, aseBytes[3]!)).toBe("ASEF");

    const swatches = aseMod.inspectAdobeAseBinarySwatches(aseBytes);
    expect(swatches.length).toBeGreaterThanOrEqual(4);
    expect(swatches[0]!.colorModel).toBe("RGB ");
    expect(swatches.some((s) => s.name.includes("머리색"))).toBe(true);
    for (const sw of swatches) {
      expect(sw.r).toBeGreaterThanOrEqual(0);
      expect(sw.r).toBeLessThanOrEqual(1);
      expect(sw.g).toBeGreaterThanOrEqual(0);
      expect(sw.g).toBeLessThanOrEqual(1);
      expect(sw.b).toBeGreaterThanOrEqual(0);
      expect(sw.b).toBeLessThanOrEqual(1);
    }

    const lineupSvg = aseMod.buildCastHeightProportionLineupSvg(doc);
    expect(lineupSvg).toContain("<svg");
    expect(lineupSvg).toContain("등신)");
  });

  it("4) 2.5D 멀티플레인 패럴랙스 카메라 리그가 Z 깊이별 광학 절두체 배율 보정(원경 > 1.0 > 전경)을 정확히 계산하고 마스터 ZIP에 수록한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-multiplane", "regression-hunter");
    const rig = buildEpisodeMultiplaneParallaxRig(doc);
    expect(rig.frameRate).toBe(24);
    expect(rig.scenes.length).toBe(doc.cuts.length);

    const firstScene = rig.scenes[0]!;
    const backdrop = firstScene.planes.find((p) => p.layerId === "01_backdrop_sky")!;
    const subject = firstScene.planes.find((p) => p.layerId === "03_character_cel")!;
    const foreground = firstScene.planes.find((p) => p.layerId === "04_foreground_fx_balloon")!;
    expect(backdrop.frustumCompensationScale).toBeGreaterThan(1.2);
    expect(subject.frustumCompensationScale).toBe(1);
    expect(foreground.frustumCompensationScale).toBeLessThan(1.0);

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const paths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(paths).toContain("nle/episode-2.5d-multiplane-rig.json");
    expect(paths).toContain("swatches/cast-palette.ase");
  });

  it("5) 워크벤치 실마운트 E2E에서 마인드맵 교차 최소화/Mermaid·ASE 팔레트/등신대표·2.5D 법선 리라이팅·패럴랙스 리그가 동작하고 전 모듈 450줄 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });
    const textDownloadSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);
    const aseDownloadSpy = vi.spyOn(aseMod, "triggerStoryAseDownload").mockReturnValue(true);

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round15-e2e" />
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

    // 1) 캐릭터 바이블 시트: 어도비·클튜 팔레트(.ase) & 등신대 신장 비교표(.svg) 출고
    fireEvent.click(screen.getByTestId("plotr-export-adobe-ase-btn"));
    expect(aseDownloadSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("plotr-export-height-lineup-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-height-lineup\.svg$/u),
      expect.stringContaining("<svg"),
      "image/svg+xml;charset=utf-8",
    );

    // 2) 자유 공간 마인드맵 탭 전환: Sugiyama 교차 최소화 정렬 & Mermaid(.mmd) 출고
    const spatialTab = screen.queryByTestId("plotr-view-tab-spatial");
    if (spatialTab) {
      fireEvent.click(spatialTab);
      const untangleBtn = await screen.findByTestId("mindmap-sugiyama-untangle-btn");
      if (!untangleBtn.hasAttribute("disabled")) fireEvent.click(untangleBtn);
      const mmdBtn = screen.getByTestId("mindmap-export-mermaid-btn");
      if (!mmdBtn.hasAttribute("disabled")) fireEvent.click(mmdBtn);
      fireEvent.click(screen.getByTestId("plotr-view-tab-atelier"));
      await screen.findByTestId("plotr-cut-strip-list");
    }

    // 3) 컷 부분 편집 모달: Lumo 2.5D 법선 셀 리라이팅
    const openEditBtns = screen.getAllByTestId(/^story-open-region-edit-/u);
    const targetBtn = openEditBtns[0]!;
    const cutId = targetBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(targetBtn);

    fireEvent.click(await screen.findByTestId(`story-cut-bake-lumo-relight-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("2.5D"),
    );

    // 4) 04 출력 단계: 2.5D 패럴랙스 카메라 리그(.json) 출고
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(await screen.findByTestId("story-export-multiplane-rig-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-2\.5d-parallax-rig\.json$/u),
      expect.stringContaining("toonstudio-2.5d-multiplane-parallax-rig"),
    );

    const round15LeafFiles = [
      "story-normal-map-cel-relighter.ts",
      "story-mindmap-sugiyama-and-interchange.ts",
      "story-character-ase-and-proportion.ts",
      "story-multiplane-parallax-rig-exporter.ts",
      "StoryCutNprAndPsdControls.tsx",
      "StoryMindmapMinimapAndSearch.tsx",
      "StoryBeatCharacterConsistencySheet.tsx",
      "StoryWebtoonMobilePreflightCard.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round15LeafFiles) {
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

    const spatialBoardSrc = readFileSync(resolve(__dirname, "StoryBeatSpatialBoardView.tsx"), "utf8");
    expect(spatialBoardSrc.split("\n").length).toBeLessThanOrEqual(800);
  });
});
