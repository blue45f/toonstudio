// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpatialStoryBoardDocument } from "../studio-spatial-story-board-canvas";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import { updateCharacterBibleOnAsset } from "./story-beat-character-sheet-model";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import {
  MIN_CVD_SAFE_DELTA_E,
  auditCastCvdAccessibility,
  harmonizeCastPaletteForColorBlindness,
  simulateRgbaBufferCvdProof,
} from "./story-cvd-accessibility-proofer";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import {
  analyzeMindmapCausalTopology,
  breakMindmapCausalCycles,
} from "./story-mindmap-causal-topology";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  addGlobalMovieSubtitle,
  buildMovieTimelineFromDocument,
  updateMovieClip,
} from "./story-movie-timeline";
import {
  OTIO_FRAME_RATE,
  buildMovieTimelineOpenTimelineIoJson,
} from "./story-nle-opentimelineio-exporter";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  compositeEpisodePlatformThumbnails,
  selectEpisodeHeroKeyArtCut,
} from "./story-platform-thumbnail-compositor";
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

describe("스토리 아틀리에 색각 이상(CVD) 유니버설 안전 팔레트 · Tarjan 인과 위상/스파인 · ASWF OpenTimelineIO(.otio) · 플랫폼 썸네일 3종 합성", () => {
  it("1) 적록 색각 이상(Protanopia/Deuteranopia)에서 혼동되는 적·녹 의상 충돌을 검출하고 Okabe-Ito 유니버설 축으로 전 시야 ΔE_OK >= 0.095를 달성한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-cvd-test", "rofan");
    const chars = base.assets.filter((a) => a.category === "character");
    expect(chars.length).toBeGreaterThanOrEqual(2);

    // 일반 시야에서는 적색(H=28) vs 녹색(H=142)으로 구분되지만 적록 색맹에서는 동일 황갈색으로 붕괴되는 대표 충돌 쌍 주입
    let redGreenAssets = [...base.assets];
    redGreenAssets = [
      ...updateCharacterBibleOnAsset(redGreenAssets, chars[0]!.id, {
        palette: {
          hairOklch: "oklch(0.28 0.04 30)",
          eyeOklch: "oklch(0.62 0.14 30)",
          outfitOklch: "oklch(0.56 0.15 28)",
          presetLabelKo: "진홍 코트",
        },
      }),
    ];
    redGreenAssets = [
      ...updateCharacterBibleOnAsset(redGreenAssets, chars[1]!.id, {
        palette: {
          hairOklch: "oklch(0.28 0.04 140)",
          eyeOklch: "oklch(0.62 0.14 140)",
          outfitOklch: "oklch(0.55 0.14 138)",
          presetLabelKo: "에메랄드 코트",
        },
      }),
    ];

    const collidingDoc = { ...base, assets: redGreenAssets };
    const before = auditCastCvdAccessibility(collidingDoc.assets);
    expect(before.minNormalDeltaE).toBeGreaterThan(0.14);
    expect(before.isUniversalSafe).toBe(false);
    expect(Math.min(before.minProtanDeltaE, before.minDeutanDeltaE)).toBeLessThan(
      MIN_CVD_SAFE_DELTA_E,
    );

    const solved = harmonizeCastPaletteForColorBlindness(collidingDoc);
    expect(solved.adjustedCount).toBeGreaterThanOrEqual(2);
    expect(solved.afterReport.isUniversalSafe).toBe(true);
    expect(solved.afterReport.worstOverallDeltaE).toBeGreaterThanOrEqual(MIN_CVD_SAFE_DELTA_E);

    // 컷 버퍼 이색시/무색시 프루핑 검증
    const sampleBuf = {
      width: 4,
      height: 4,
      pixels: new Uint8Array(4 * 4 * 4).fill(200),
    };
    sampleBuf.pixels[0] = 220;
    sampleBuf.pixels[1] = 40;
    sampleBuf.pixels[2] = 50;
    const mono = simulateRgbaBufferCvdProof(sampleBuf, "achromatopsia");
    expect(mono.pixels[0]).toBe(mono.pixels[1]);
    expect(mono.pixels[1]).toBe(mono.pixels[2]);
  });

  it("2) 비재귀 Tarjan SCC가 마인드맵의 순환 인과 모순(A->B->C->A)과 최장 임계 서사 스파인을 O(V+E)로 검출하고 비순환 DAG로 정칙화한다", () => {
    const cyclicBoard: SpatialStoryBoardDocument = {
      rootBoardId: "b-root",
      boards: { "b-root": { id: "b-root", titleKo: "메인 보드", parentBoardId: null, summaryKo: "" } },
      nodes: [
        { id: "n1", boardId: "b-root", kind: "scene-card", titleKo: "발단", bodyKo: "", x: 20, y: 20, width: 200, height: 100, tags: [] },
        { id: "n2", boardId: "b-root", kind: "scene-card", titleKo: "전개", bodyKo: "", x: 260, y: 20, width: 200, height: 100, tags: [] },
        { id: "n3", boardId: "b-root", kind: "scene-card", titleKo: "절정", bodyKo: "", x: 500, y: 20, width: 200, height: 100, tags: [] },
        { id: "n4", boardId: "b-root", kind: "scene-card", titleKo: "결말", bodyKo: "", x: 740, y: 20, width: 200, height: 100, tags: [] },
        { id: "n-iso", boardId: "b-root", kind: "sticky", titleKo: "고립 메모", bodyKo: "", x: 20, y: 200, width: 200, height: 100, tags: [] },
      ],
      arrows: [
        { id: "a12", boardId: "b-root", fromNodeId: "n1", toNodeId: "n2", labelKo: "원인→결과" },
        { id: "a23", boardId: "b-root", fromNodeId: "n2", toNodeId: "n3", labelKo: "심화" },
        { id: "a31-cycle", boardId: "b-root", fromNodeId: "n3", toNodeId: "n1", labelKo: "모순 역행" },
        { id: "a34", boardId: "b-root", fromNodeId: "n3", toNodeId: "n4", labelKo: "결말" },
      ],
    };

    const beforeTopo = analyzeMindmapCausalTopology(cyclicBoard.nodes, cyclicBoard.arrows);
    expect(beforeTopo.cycleCount).toBe(1);
    expect(beforeTopo.cycleNodeIds).toEqual(expect.arrayContaining(["n1", "n2", "n3"]));
    expect(beforeTopo.isolatedNodeCount).toBe(1);

    const broken = breakMindmapCausalCycles(cyclicBoard);
    expect(broken.removedArrowCount).toBe(1);
    expect(broken.afterReport.cycleCount).toBe(0);
    expect(broken.afterReport.criticalPathLength).toBe(4);
    expect(broken.afterReport.criticalPathNodeIds).toEqual(["n1", "n2", "n3", "n4"]);
  });

  it("3) ASWF OpenTimelineIO(.otio) 24fps 듀얼 트랙 직렬화와 히어로 초점 크롭 대표 썸네일 3종(1:1·16:10·3:4) 및 마스터 PKZIP 수록이 검증된다", () => {
    const base = createPlotrDocumentFromTemplate("proj-otio-thumb", "thriller");
    const doc = {
      ...base,
      cuts: base.cuts.map((c, idx) =>
        idx === 2
          ? { ...c, tensionScore: 98, framingPreset: "closeup" as const, foreshadowTag: "자정의 열쇠" }
          : { ...c, tensionScore: 45 },
      ),
    };

    // 1) 히어로 컷 자동 선정 및 3종 비율 썸네일 PNG 디코딩 검증
    const hero = selectEpisodeHeroKeyArtCut(doc);
    expect(hero?.cutNumber).toBe(3);

    const thumbPack = compositeEpisodePlatformThumbnails(doc, { episodeNumber: 7 });
    expect(thumbPack.heroCutNumber).toBe(3);
    expect(thumbPack.episodeBadgeText).toBe("EP.07");
    expect(thumbPack.thumbnails.length).toBe(3);

    const sqDec = decodePngDataUrlToRgba(thumbPack.thumbnails[0].dataUrl, 1024)!;
    const epDec = decodePngDataUrlToRgba(thumbPack.thumbnails[1].dataUrl, 1024)!;
    const poDec = decodePngDataUrlToRgba(thumbPack.thumbnails[2].dataUrl, 1024)!;
    expect([sqDec.width, sqDec.height]).toEqual([180, 180]);
    expect([epDec.width, epDec.height]).toEqual([208, 130]);
    expect([poDec.width, poDec.height]).toEqual([168, 224]);

    // 2) OpenTimelineIO 24fps 유리수 프레임 정합 검증
    let tl = buildMovieTimelineFromDocument(doc, 4);
    tl = updateMovieClip(tl, tl.clips[1]!.id, { fadeIn: true, cameraMotion: "zoom-in" });
    tl = addGlobalMovieSubtitle(tl, { startSec: 1, endSec: 3, textKo: "시계탑 정각 12시" });

    const otioRaw = buildMovieTimelineOpenTimelineIoJson(doc.title, tl, doc);
    const parsedOtio = JSON.parse(otioRaw) as {
      OTIO_SCHEMA: string;
      tracks: {
        source_range: { duration: { rate: number; value: number } };
        children: Array<{ kind: string; children: Array<{ OTIO_SCHEMA: string }> }>;
      };
    };
    expect(parsedOtio.OTIO_SCHEMA).toBe("Timeline.1");
    expect(parsedOtio.tracks.source_range.duration.rate).toBe(OTIO_FRAME_RATE);
    expect(parsedOtio.tracks.children.length).toBe(2);
    expect(parsedOtio.tracks.children[0]!.kind).toBe("Video");
    expect(parsedOtio.tracks.children[1]!.kind).toBe("Audio");
    expect(parsedOtio.tracks.children[0]!.children.some((it) => it.OTIO_SCHEMA === "Transition.1")).toBe(true);

    // 3) 마스터 PKZIP 내 .otio 및 3종 썸네일 PNG 수록 확인
    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("nle/episode-24fps.otio");
    expect(zipPaths).toContain("thumbnails/thumb-square-1x1.png");
    expect(zipPaths).toContain("thumbnails/thumb-episode-16x10.png");
    expect(zipPaths).toContain("thumbnails/thumb-poster-3x4.png");
  });

  it("4) 워크벤치 실마운트 E2E에서 색각 이상 안전 보정·마인드맵 스파인 기점 이동·썸네일 3종 합성·OTIO 내보내기가 동작하고 450줄 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });
    const textDownloadSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round10-e2e" />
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

    // 1) 캐릭터 일관성 바이블에서 색각 이상 안전 보정 실행
    expect(screen.getByTestId("plotr-cvd-safety-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("plotr-harmonize-cvd-safe-btn"));
    expect(await screen.findByTestId("plotr-consistency-sheet-notice")).toBeTruthy();

    // 2) 04 출력 단계에서 대표 썸네일 3종 합성 및 OpenTimelineIO(.otio) 내보내기
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(screen.getByTestId("story-compose-thumbnails-btn"));
    expect(await screen.findByTestId("story-platform-thumbnails-preview")).toBeTruthy();

    fireEvent.click(screen.getByTestId("story-movie-export-otio-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-24fps\.otio$/u),
      expect.stringContaining('"OTIO_SCHEMA": "Timeline.1"'),
      "application/json;charset=utf-8",
    );

    // 3) 전문가 모드 마인드맵에서 Tarjan 인과 스파인 배지 및 스파인 기점 이동 검증
    fireEvent.click(screen.getByTestId("story-stage-filter-all"));
    fireEvent.click(screen.getByTestId("plotr-toggle-expert-mode"));
    fireEvent.click(screen.getByTestId("plotr-expert-tab-spatial"));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(await screen.findByTestId("mindmap-topology-spine-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("mindmap-focus-spine-root-btn"));

    const round10Files = [
      "story-cvd-accessibility-proofer.ts",
      "story-mindmap-causal-topology.ts",
      "story-nle-opentimelineio-exporter.ts",
      "story-platform-thumbnail-compositor.ts",
      "StoryBeatCharacterConsistencySheet.tsx",
      "StoryMindmapMinimapAndSearch.tsx",
      "StoryMovieLiveStage.tsx",
      "StoryWebtoonMobilePreflightCard.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round10Files) {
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
  });
});
