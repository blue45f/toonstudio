// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import type { StoryThreeDBlockingState } from "./story-beat-types";
import {
  buildEpisodeDigitalComicCbz,
  embedInvisibleProvenanceWatermarkRgba,
  verifyInvisibleProvenanceWatermarkRgba,
} from "./story-cbz-and-provenance-watermark";
import {
  bakeCutCoherentLineArtOnDevice,
  extractCoherentLineArtRgba,
} from "./story-coherent-fdog-lineart";
import { vectorizeCoherentInkToSvg } from "./story-coherent-lineart-vectorizer";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import {
  buildMovieRhubarbLipSyncDocument,
  resolveMovieVisemeAtTime,
  synthesizeKoreanFormantGuideWavBytes,
} from "./story-korean-formant-lipsync";
import * as layeredExportMod from "./story-motion-and-layered-export";
import * as wavMod from "./story-movie-audio-wav";
import { buildMovieTimelineFromDocument } from "./story-movie-timeline";
import * as zipMod from "./story-platform-submission-zip";
import {
  exportThreeDPerspectiveRulerSvg,
  solveThreeDVanishingPerspective,
} from "./story-three-d-vanishing-perspective";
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

describe("스토리 아틀리에 FDoG 결맞음 펜선/구심 베지어 SVG · 1/2/3점 건축 소실점 투시 자 · 24fps 조음 동화 립싱크/포먼트 · 비가시 워터마크 CBZ", () => {
  it("1) 구조 텐서 ETF + FDoG 결맞음 펜선 추출과 구심 Catmull-Rom 3차 베지어 SVG 벡터라이저가 끊김 없는 선화와 OKLCH 벡터 경로를 생성한다", () => {
    const w = 72;
    const h = 72;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        const distCircle = Math.abs(Math.hypot(x - 36, y - 36) - 21);
        const distDiag = Math.abs(x - y);
        const isInk = distCircle <= 1.3 || (x >= 16 && x <= 56 && distDiag <= 1.1);
        pixels[p] = isInk ? 24 : 238;
        pixels[p + 1] = isInk ? 28 : 236;
        pixels[p + 2] = isInk ? 36 : 230;
        pixels[p + 3] = 255;
      }
    }

    const lineArt = extractCoherentLineArtRgba({ width: w, height: h, pixels });
    expect(lineArt.width).toBe(w);
    expect(lineArt.height).toBe(h);
    // 여백(4, 36)은 밝은 지면(> 235), 원호 선화(15, 36)는 진한 먹선(< 90)
    const paperIdx = (36 * w + 4) * 4;
    const inkIdx = (36 * w + 15) * 4;
    expect(lineArt.pixels[paperIdx]!).toBeGreaterThan(235);
    expect(lineArt.pixels[inkIdx]!).toBeLessThan(90);

    const vec = vectorizeCoherentInkToSvg({ width: w, height: h, pixels });
    expect(vec.pathCount).toBeGreaterThan(0);
    expect(vec.controlPointCount).toBeGreaterThan(4);
    expect(vec.svgMarkup).toContain('id="LiveInk_CoherentLineArt"');
    expect(vec.svgMarkup).toMatch(/<path d="M[\d.]+ [\d.]+ [CL]/u);
    expect(vec.svgMarkup).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const baseDoc = createPlotrDocumentFromTemplate("proj-fdog-test", "rofan");
    const cutId = baseDoc.cuts[0]!.id;
    const bakedDoc = bakeCutCoherentLineArtOnDevice(baseDoc, cutId, { width: w, height: h, pixels });
    expect(bakedDoc.cuts[0]!.generatedImage?.model).toBe("local-fdog-coherent-lineart");
  });

  it("2) 3D 핀홀 카메라 방위각·고도각에 따라 1점·2점·3점 건축 소실점(VP-X/Z/Y)을 정확히 분류하고 Liang-Barsky 클리핑 투시 자 SVG를 출력한다", () => {
    const baseActors: StoryThreeDBlockingState["actors"] = [
      { id: "actor-a", labelKo: "이벨린", x: 120, z: 74 },
      { id: "actor-b", labelKo: "카시안", x: 240, z: 74 },
    ];

    const onePt = solveThreeDVanishingPerspective({
      actors: baseActors,
      cameraAzimuthDeg: 0,
      cameraElevationDeg: 2,
      focalLengthMm: 50,
    });
    expect(onePt.mode).toBe("one-point");
    expect(onePt.vanishingPoints[0].isInfinite).toBe(true);
    expect(onePt.vanishingPoints[1].isInfinite).toBe(false);

    const twoPt = solveThreeDVanishingPerspective({
      actors: baseActors,
      cameraAzimuthDeg: 40,
      cameraElevationDeg: 3,
      focalLengthMm: 35,
    });
    expect(twoPt.mode).toBe("two-point");
    expect(twoPt.vanishingPoints[0].isInfinite).toBe(false);
    expect(twoPt.vanishingPoints[1].isInfinite).toBe(false);

    const threePtState: StoryThreeDBlockingState = {
      actors: baseActors,
      cameraAzimuthDeg: 38,
      cameraElevationDeg: 36,
      focalLengthMm: 28,
    };
    const threePt = solveThreeDVanishingPerspective(threePtState);
    expect(threePt.mode).toBe("three-point");
    expect(threePt.vanishingPoints[2].isInfinite).toBe(false);
    expect(threePt.rulerRays.length).toBeGreaterThanOrEqual(12);

    const rulerSvg = exportThreeDPerspectiveRulerSvg(threePtState, 960, 640);
    expect(rulerSvg).toContain('id="PerspectiveRulerRays"');
    expect(rulerSvg).toContain("3점 투시");
    expect(rulerSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("3) 한국어 조음 동화 24fps 립싱크 보간기·Rhubarb JSON·2-포먼트 모음 가이드 WAV가 빈틈없는 타임라인 정합과 비영(non-zero) 포먼트 에너지를 보장한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-lipsync-test", "campus-romance");
    const tl = buildMovieTimelineFromDocument(doc, 4);

    const rhubarb = buildMovieRhubarbLipSyncDocument(doc.title, tl, doc);
    expect(rhubarb.metadata.fps).toBe(24);
    expect(rhubarb.mouthCues.length).toBeGreaterThanOrEqual(tl.clips.length);
    expect(rhubarb.mouthCues[0]!.start).toBe(0);
    expect(rhubarb.mouthCues[rhubarb.mouthCues.length - 1]!.end).toBeCloseTo(
      rhubarb.metadata.duration,
      2,
    );
    expect(rhubarb.mouthCues.some((c) => c.koreanViseme !== "M")).toBe(true);

    const speakingCue = rhubarb.mouthCues.find((c) => c.koreanViseme === "A" || c.koreanViseme === "O")!;
    const liveViseme = resolveMovieVisemeAtTime(
      tl,
      (speakingCue.start + speakingCue.end) * 0.5,
      doc,
    );
    expect(liveViseme.isSpeaking).toBe(true);
    expect(liveViseme.jawOpenRatio).toBeGreaterThan(0.2);

    const wavBytes = synthesizeKoreanFormantGuideWavBytes(tl, 8_000, doc);
    expect(String.fromCharCode(wavBytes[0]!, wavBytes[1]!, wavBytes[2]!, wavBytes[3]!)).toBe("RIFF");
    let peakPcm = 0;
    const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
    for (let offset = 44; offset + 2 <= wavBytes.byteLength; offset += 2) {
      const s = Math.abs(view.getInt16(offset, true));
      if (s > peakPcm) peakPcm = s;
    }
    expect(peakPcm).toBeGreaterThan(1200);
  });

  it("4) 비가시 월시 대역확산 저작권 워터마크(PSNR >= 42dB) 검출·위변조 거부와 표준 ComicInfo.xml 디지털 만화(.cbz) 패키징이 동작한다", () => {
    const w = 128;
    const h = 128;
    const pixels = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      pixels[i * 4] = 120 + (i % 67);
      pixels[i * 4 + 1] = 110 + ((i * 3) % 71);
      pixels[i * 4 + 2] = 130 + ((i * 5) % 59);
      pixels[i * 4 + 3] = 255;
    }
    const trueClaim = {
      projectId: "proj-wm-001",
      episodeTitle: "1화 황궁의 시계탑",
      creatorHandle: "atelier-author",
    };
    const embedded = embedInvisibleProvenanceWatermarkRgba({ width: w, height: h, pixels }, trueClaim, 2);
    expect(embedded.psnrDb).toBeGreaterThanOrEqual(42);

    const verifiedTrue = verifyInvisibleProvenanceWatermarkRgba(embedded.buffer, trueClaim);
    expect(verifiedTrue.verified).toBe(true);
    expect(verifiedTrue.normalizedCorrelation).toBeGreaterThanOrEqual(0.45);

    const verifiedWrong = verifyInvisibleProvenanceWatermarkRgba(embedded.buffer, {
      projectId: "forged-other-project",
      episodeTitle: "위조 클레임",
      creatorHandle: "pirate",
    });
    expect(verifiedWrong.verified).toBe(false);

    const doc = createPlotrDocumentFromTemplate("proj-cbz-001", "thriller");
    const cbzRtl = buildEpisodeDigitalComicCbz(doc, { readingDirection: "rtl", cutsPerPage: 4 });
    expect(cbzRtl.coverWatermarkVerified).toBe(true);
    expect(cbzRtl.coverPsnrDb).toBeGreaterThanOrEqual(40);
    expect(cbzRtl.comicInfoXml).toContain("<Manga>YesAndRightToLeft</Manga>");
    expect(cbzRtl.comicInfoXml).toContain('Type="FrontCover"');
    const entryPaths = cbzRtl.entries.map((e) => e.path);
    expect(entryPaths).toContain("ComicInfo.xml");
    expect(entryPaths).toContain("000-cover.png");
    expect(entryPaths).toContain("001-page.png");

    const masterZip = zipMod.buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const masterPaths = zipMod.inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(masterPaths).toContain("nle/episode-lipsync-cues.json");
    expect(masterPaths).toContain("ebook/ComicInfo.xml");
  });

  it("5) 워크벤치 실마운트 E2E에서 FDoG 선화·벡터 SVG·3D 소실점 투시 자·실시간 비젬/립싱크·CBZ 출고가 동작하고 전 모듈 450줄 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });
    const textDownloadSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);
    const wavDownloadSpy = vi.spyOn(wavMod, "triggerStoryWavDownload").mockReturnValue(true);
    const zipDownloadSpy = vi.spyOn(zipMod, "triggerStoryZipDownload").mockReturnValue(true);

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round11-e2e" />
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

    // 1) 03 컷·연출 단계: 3D 뷰파인더 소실점 투시 자 배지·오버레이 및 투시 자(.svg) 내보내기
    fireEvent.click(screen.getByTestId("story-stage-filter-cuts"));
    expect(await screen.findByTestId("story-3d-perspective-mode-badge")).toBeTruthy();
    expect(screen.getByTestId("story-3d-perspective-ruler-overlay")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-3d-export-perspective-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^perspective-ruler-.*\.svg$/u),
      expect.stringContaining('id="PerspectiveRulerRays"'),
      "image/svg+xml;charset=utf-8",
    );

    // 2) 첫 번째 컷 부분 편집 드로어를 열어 FDoG 결맞음 펜선화 베이킹 & 구심 베지어 벡터 펜선(.svg) 내보내기
    const openEditBtn = screen.getAllByTestId(/^story-open-region-edit-/u)[0]!;
    const cutId = openEditBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtn);
    const exportVectorBtn = await screen.findByTestId(`story-cut-export-vector-ink-btn-${cutId}`);
    fireEvent.click(exportVectorBtn);
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-vector-ink\.svg$/u),
      expect.stringContaining('id="LiveInk_CoherentLineArt"'),
      "image/svg+xml;charset=utf-8",
    );
    fireEvent.click(screen.getByTestId(`story-cut-bake-fdog-ink-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("펜선화"),
    );

    // 3) 04 출력 단계: 실시간 24fps 비젬 입모양 모니터, 립싱크(.json), 포먼트 보이스(.wav), 디지털 만화(.cbz) 출고
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    expect(await screen.findByTestId("story-movie-live-viseme-badge")).toBeTruthy();

    fireEvent.click(screen.getByTestId("story-movie-export-lipsync-json-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-lipsync-cues\.json$/u),
      expect.stringContaining('"toonstudio-korean-coarticulatory-lipsync"'),
      "application/json;charset=utf-8",
    );

    fireEvent.click(screen.getByTestId("story-movie-export-formant-wav-btn"));
    expect(wavDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-korean-formant-guide\.wav$/u),
      expect.any(Uint8Array),
    );

    fireEvent.click(screen.getByTestId("story-export-cbz-archive-btn"));
    expect(zipDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\.cbz$/u),
      expect.any(Uint8Array),
    );

    const round11Files = [
      "story-coherent-fdog-lineart.ts",
      "story-coherent-lineart-vectorizer.ts",
      "story-three-d-vanishing-perspective.ts",
      "story-korean-formant-lipsync.ts",
      "story-anansi-comicinfo-xml.ts",
      "story-cbz-and-provenance-watermark.ts",
      "StoryCutNprAndPsdControls.tsx",
      "StoryThreeDViewfinderSvg.tsx",
      "StoryMovieVisemeMonitorBadge.tsx",
      "StoryMovieLiveStage.tsx",
      "StoryWebtoonMobilePreflightCard.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round11Files) {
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
