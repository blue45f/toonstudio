// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detectSketchCuts, type SketchGrayGrid } from "../studio-sketch-storyboard";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import {
  detectContiPageKeystoneQuad,
  rectifyKeystoneContiSketchGrid,
  solveProjectiveHomographyToQuad,
  type ContiPageQuad,
} from "./story-conti-perspective-homography";
import {
  auditEpisodeForeshadowAndContinuity,
  harmonizeEpisodeForeshadowAndContinuity,
} from "./story-foreshadow-continuity-auditor";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import {
  breakKoreanBalloonLinesKnuthPlass,
  solveCutBalloonPlacements,
} from "./story-korean-balloon-typesetter";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import {
  buildGlobalLetteringLocalizationTsv,
  buildMovieTimelineWebVtt,
} from "./story-localization-vtt-exporter";
import * as layeredExportMod from "./story-motion-and-layered-export";
import { addGlobalMovieSubtitle, buildMovieTimelineFromDocument } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
import {
  applyTrappedBallLineArtFlattingRgba,
  bakeCutTrappedBallFlattingOnDevice,
} from "./story-trapped-ball-color-flatter";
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

/** 원근 투시 사다리꼴(상단 폭 좁고 하단 폭 넓은 촬영본) 2단 손그림 콘티 격자를 합성한다. */
function buildKeystoneTrapezoidTwoPanelGrid(): {
  readonly grid: SketchGrayGrid;
  readonly quad: ContiPageQuad;
} {
  const w = 160;
  const h = 200;
  const data = new Uint8ClampedArray(w * h).fill(252);
  const srcRect: ContiPageQuad = {
    tl: { x: 16, y: 16 },
    tr: { x: 144, y: 16 },
    br: { x: 144, y: 184 },
    bl: { x: 16, y: 184 },
  };
  const keystoneQuad: ContiPageQuad = {
    tl: { x: 38, y: 20 },
    tr: { x: 122, y: 22 },
    br: { x: 148, y: 182 },
    bl: { x: 12, y: 180 },
  };

  // keystoneQuad(화면) -> srcRect(정준 평면) 사영 행렬로 사다리꼴 왜곡된 2개 패널 박스를 래스터화
  const hToCanonical = new Float64Array(9);
  solveProjectiveHomographyToQuad(keystoneQuad, srcRect, hToCanonical);

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const den = hToCanonical[6]! * x + hToCanonical[7]! * y + 1;
      if (Math.abs(den) < 1e-6) continue;
      const cx = (hToCanonical[0]! * x + hToCanonical[1]! * y + hToCanonical[2]!) / den;
      const cy = (hToCanonical[3]! * x + hToCanonical[4]! * y + hToCanonical[5]!) / den;

      const onPanel1 =
        ((Math.abs(cy - 18) <= 1.8 || Math.abs(cy - 92) <= 1.8) && cx >= 18 && cx <= 142) ||
        ((Math.abs(cx - 18) <= 1.8 || Math.abs(cx - 142) <= 1.8) && cy >= 18 && cy <= 92);
      const onPanel2 =
        ((Math.abs(cy - 108) <= 1.8 || Math.abs(cy - 182) <= 1.8) && cx >= 18 && cx <= 142) ||
        ((Math.abs(cx - 18) <= 1.8 || Math.abs(cx - 142) <= 1.8) && cy >= 108 && cy <= 182);
      if (onPanel1 || onPanel2) {
        data[y * w + x] = 20;
      }
    }
  }
  return { grid: { width: w, height: h, data }, quad: keystoneQuad };
}

/** 우측 외곽선에 4px 끊김(틈새)이 뚫린 열린 캐릭터 실루엣 선화 버퍼를 생성한다. */
function buildGappedLineArtBuffer(gapPx: number) {
  const w = 72;
  const h = 80;
  const pixels = new Uint8Array(w * h * 4).fill(255);
  for (let y = 14; y <= 66; y += 1) {
    for (let x = 18; x <= 54; x += 1) {
      const isBorder = x === 18 || x === 54 || y === 14 || y === 66;
      const isRightGap = x === 54 && y >= 38 && y < 38 + gapPx;
      if (isBorder && !isRightGap) {
        const p = (y * w + x) * 4;
        pixels[p] = 16;
        pixels[p + 1] = 18;
        pixels[p + 2] = 24;
        pixels[p + 3] = 255;
      }
    }
  }
  return { width: w, height: h, pixels };
}

describe("스토리 아틀리에 극한 고도화 (사다리꼴 호모그래피 · Trapped-Ball 선화 틈새 봉합 플래팅 · Knuth-Plass 식자/충돌 0건 말풍선 · 복선 회수 감사 · WebVTT/글로벌 번역표)", () => {
  it("1) 8×8 부분 피벗 가우스 소거 3×3 사영 호모그래피가 원근 사다리꼴 왜곡 콘티를 직사각형으로 복원해 다중 컷 분할을 회복한다", () => {
    const { grid, quad } = buildKeystoneTrapezoidTwoPanelGrid();
    const detected = detectContiPageKeystoneQuad(grid);
    expect(detected.hasSignificantKeystone).toBe(true);
    expect(detected.keystoneAsymmetryRatio).toBeGreaterThan(0.2);

    const rectified = rectifyKeystoneContiSketchGrid(grid, quad);
    expect(rectified.applied).toBe(true);

    const postKeystone = detectContiPageKeystoneQuad(rectified.grid);
    expect(postKeystone.keystoneAsymmetryRatio).toBeLessThan(detected.keystoneAsymmetryRatio * 0.35);

    const cuts = detectSketchCuts(rectified.grid, { sensitivity: 55 });
    expect(cuts.cuts.length).toBeGreaterThanOrEqual(2);
  });

  it("2) Trapped-Ball 형태학적 닫힘이 4px 열린 선화 틈새의 배경 누수를 100% 차단하고 머리·얼굴·의상 시맨틱 밑색과 먹선을 보존한다", () => {
    const gapped = buildGappedLineArtBuffer(4);
    const palette = {
      skyTopRgb: { r: 196, g: 222, b: 250 },
      skyBottomRgb: { r: 215, g: 232, b: 252 },
      groundRgb: { r: 168, g: 178, b: 196 },
      hairRgb: { r: 44, g: 52, b: 118 },
      skinRgb: { r: 244, g: 222, b: 206 },
      outfitRgb: { r: 178, g: 44, b: 68 },
      accentGlazeRgb: { r: 250, g: 214, b: 150 },
    };

    const res = applyTrappedBallLineArtFlattingRgba(gapped, palette, { gapRadiusPx: 2.8 });
    expect(res.enclosedRegionCount).toBeGreaterThanOrEqual(1);
    expect(res.interiorPixelCount).toBeGreaterThan(1_200);
    expect(res.exteriorPixelCount).toBeGreaterThan(2_400);

    // 외부 좌상단(4, 4)은 하늘 배경색, 4px 틈새 안쪽 내부(36, 56)는 의상 계열 색으로 분리되고 먹선(18, 14)은 어둡게 보존된다.
    const extIdx = (4 * 72 + 4) * 4;
    const outfitIdx = (56 * 72 + 36) * 4;
    const inkIdx = (14 * 72 + 18) * 4;
    expect(res.pixels[extIdx + 2]).toBeGreaterThan(220);
    expect(res.pixels[outfitIdx]).toBeGreaterThan(res.pixels[outfitIdx + 2]! + 50);
    expect(res.pixels[inkIdx]).toBeLessThan(35);

    const baseDoc = createPlotrDocumentFromTemplate("proj-flatter-bake", "rofan");
    const pngUrl = encodeRgbaPixelsToPngDataUrl(gapped.width, gapped.height, gapped.pixels);
    const firstCut = {
      ...baseDoc.cuts[0]!,
      generatedImage: {
        origin: "rendered" as const,
        dataUrl: pngUrl,
        width: gapped.width,
        height: gapped.height,
        model: "fixture",
        prompt: "fixture",
        createdAtIso: "2026-01-01T00:00:00Z",
        inputFingerprint: "fp-gap",
      },
    };
    const bakedDoc = bakeCutTrappedBallFlattingOnDevice(
      { ...baseDoc, cuts: [firstCut, ...baseDoc.cuts.slice(1)] },
      firstCut.id,
      2.8,
    );
    expect(bakedDoc.cuts[0]!.sourceImages?.length).toBe(1);
    expect(decodePngDataUrlToRgba(bakedDoc.cuts[0]!.generatedImage!.dataUrl)).not.toBeNull();
  });

  it("3) Knuth-Plass 한국어 어절 광학 줄바꿈이 1어절 외톨이를 방지하고, 3화자 다중 말풍선이 겹침 면적 0px 및 안면 회피로 배치된다", () => {
    const typeset = breakKoreanBalloonLinesKnuthPlass(
      "오늘 밤 시계탑 꼭대기에서 마지막 봉인의 진실을 반드시 확인하겠어.",
      { targetCharsPerLine: 12, maxCharsPerLine: 16 },
    );
    expect(typeset.lines.length).toBeGreaterThanOrEqual(2);
    expect(typeset.hasWidow).toBe(false);
    for (const line of typeset.lines) {
      expect(line.trim().length).toBeGreaterThanOrEqual(3);
    }

    const layout = solveCutBalloonPlacements({
      panelLeftX: 16,
      panelTopY: 20,
      panelWidth: 260,
      panelHeight: 380,
      cameraSide: "left",
      dialogues: [
        { id: "d1", speaker: "아리아", text: "이 계약서의 세 번째 조항을 다시 읽어 보세요.", kind: "speech" },
        { id: "d2", speaker: "칼리안", text: "이미 인장은 찍혔습니다. 되돌릴 방법은 없어요.", kind: "speech" },
        { id: "d3", speaker: "해설", text: "유리 온실 너머로 서늘한 새벽 안개가 밀려들었다.", kind: "narration" },
      ],
    });
    expect(layout.placements.length).toBe(3);
    expect(layout.balloonOverlapAreaPx).toBe(0);
    expect(layout.maxFaceOcclusionRatio).toBeLessThanOrEqual(0.25);
  });

  it("4) 체호프의 총 미회수 복선·발화 에셋 누락·동일 장소 조명 급변을 탐지해 1클릭 정합하고, WebVTT 및 글로벌 식자·SFX 번역표(.tsv)를 생성한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-continuity-vtt", "thriller");
    const charAsset = base.assets.find((a) => a.category === "character")!;

    const brokenDoc = {
      ...base,
      cuts: base.cuts.slice(0, 3).map((c, idx) => ({
        ...c,
        locationName: "구시가지 시계탑",
        isFlashback: false,
        lightingMood: idx === 1 ? ("sunny" as const) : ("neon-night" as const),
        foreshadowTag: idx === 0 ? "멈춘 은빛 회중시계" : undefined,
        referencedAssetIds: idx === 1 ? [] : c.referencedAssetIds,
        sfxText: idx === 0 ? "쾅!" : idx === 1 ? "두근…" : "",
        dialogues:
          idx === 1
            ? [{ id: "sp-gap", speaker: charAsset.name, text: "누군가 먼저 다녀갔어 & 흔적이 선명해.", kind: "speech" as const }]
            : c.dialogues,
      })),
    };

    const beforeAudit = auditEpisodeForeshadowAndContinuity(brokenDoc);
    expect(beforeAudit.isClean).toBe(false);
    expect(beforeAudit.unresolvedForeshadows.length).toBe(1);
    expect(beforeAudit.missingSpeakerRefs.length).toBeGreaterThanOrEqual(1);
    expect(beforeAudit.environmentJumps.length).toBeGreaterThanOrEqual(1);

    const fixed = harmonizeEpisodeForeshadowAndContinuity(brokenDoc);
    expect(fixed.fixedCount).toBeGreaterThanOrEqual(2);
    expect(fixed.afterReport.isClean).toBe(true);
    expect(fixed.afterReport.unresolvedForeshadows.length).toBe(0);
    expect(fixed.afterReport.missingSpeakerRefs.length).toBe(0);
    expect(fixed.afterReport.environmentJumps.length).toBe(0);

    let tl = buildMovieTimelineFromDocument(fixed.nextDocument, 4);
    tl = addGlobalMovieSubtitle(tl, { startSec: 0.5, endSec: 2.5, textKo: "EP.01 자정의 시계탑" });
    const vtt = buildMovieTimelineWebVtt(fixed.nextDocument.title, tl, fixed.nextDocument);
    expect(vtt.startsWith("WEBVTT\n")).toBe(true);
    expect(vtt).toContain("-->");
    expect(vtt).toContain(`<v ${charAsset.name}>`);
    expect(vtt).toContain("&amp;");

    const tsv = buildGlobalLetteringLocalizationTsv(fixed.nextDocument);
    expect(tsv).toContain("ko_optical_lines");
    expect(tsv).toContain("BOOM! / THUD!");
    expect(tsv).toContain("ドンッ！");
    expect(tsv).toContain("ドキッ…");

    const masterZip = buildEpisodeSubmissionMasterZip(fixed.nextDocument, {
      platformId: "global-800",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("nle/episode.vtt");
    expect(zipPaths).toContain("localization/lettering-translation-sheet.tsv");
  });

  it("5) 워크벤치 실마운트 E2E에서 선화 틈새 봉합 플래팅·복선 연속성 정합·WebVTT·글로벌 번역표 출고가 동작하고 450줄 가드레일을 통과한다", async () => {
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
        <PlotrStoryAtelierWorkbench projectId="proj-round8-e2e" />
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

    // 1) 컷 편집 드로어에서 선화 틈새 봉합 · 밑색 자동 플래팅 실행
    const openEditBtn = screen.getAllByTestId(/^story-open-region-edit-/)[0]!;
    const cutId = openEditBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtn);
    const drawer = screen.getByTestId(`story-cut-quick-edit-drawer-${cutId}`);
    fireEvent.click(within(drawer).getByTestId(`story-cut-bake-flatting-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("선화 틈새를 봉합"),
    );

    // 2) 복선 회수·연속성 감사 카드 렌더링 확인
    expect(screen.getByTestId("story-continuity-audit-card")).toBeTruthy();

    // 3) 04 출력 단계에서 WebVTT(.vtt) 및 글로벌 식자 번역표(.tsv) 내보내기
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(screen.getByTestId("story-movie-export-vtt-btn"));
    fireEvent.click(screen.getByTestId("story-export-localization-tsv-btn"));

    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-subtitles\.vtt$/u),
      expect.stringContaining("WEBVTT"),
      "text/vtt;charset=utf-8",
    );
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-global-lettering-sheet\.tsv$/u),
      expect.stringContaining("ko_optical_lines"),
      "text/tab-separated-values;charset=utf-8",
    );

    const round8Files = [
      "story-conti-perspective-homography.ts",
      "story-trapped-ball-color-flatter.ts",
      "story-korean-balloon-typesetter.ts",
      "story-foreshadow-continuity-auditor.ts",
      "story-localization-vtt-exporter.ts",
      "StoryContinuityAuditCard.tsx",
      "story-sdf-speech-balloon-raster.ts",
      "story-vertical-webtoon-strip-compositor.ts",
      "story-platform-submission-zip.ts",
      "StoryBeatTensionAndStylePanel.tsx",
      "StoryCutNprAndPsdControls.tsx",
      "StoryHandDrawnContiDrawer.tsx",
      "StoryMovieLiveStage.tsx",
      "StoryWebtoonMobilePreflightCard.tsx",
    ];
    for (const file of round8Files) {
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
