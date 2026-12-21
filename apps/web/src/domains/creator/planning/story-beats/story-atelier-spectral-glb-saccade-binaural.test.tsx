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
import {
  resolveClipBinauralSpatialCue,
  synthesizeBinauralSpatialMovieWavBytes,
} from "./story-binaural-foley-spatializer";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import {
  applyKubelkaMunkSpectralGlazeRgba,
  bakeCutCmykPrintSafeGamutOnDevice,
  bakeCutKubelkaMunkSpectralGlazeOnDevice,
  proofAndClampCmykPrintGamutRgba,
} from "./story-kubelka-munk-glaze-and-cmyk";
import {
  analyzeMobileSaccadeEyeFlow,
  reflowEpisodeForThumbSafeEyeFlow,
} from "./story-mobile-saccade-heatmap";
import * as wavMod from "./story-movie-audio-wav";
import { buildMovieTimelineFromDocument } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import { srgbByteToLinear } from "./story-spectral-and-spline-kernels";
import * as glbMod from "./story-three-d-glb-exporter";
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

function computeOklabChroma(r: number, g: number, b: number): number {
  const lr = srgbByteToLinear(r);
  const lg = srgbByteToLinear(g);
  const lb = srgbByteToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const okb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return Math.hypot(a, okb);
}

describe("스토리 아틀리에 8밴드 분광 글레이즈/CMYK 프루퍼 · Khronos glTF 2.0(.glb) 3D 무대 · 375px 시선 도약/엄지 회피 · Woodworth 바이노럴 공간음향", () => {
  it("1) 8밴드 Kubelka-Munk 분광 글레이즈가 먹선을 보존하면서 청색 바탕 위 황금 노을 중첩 채도를 유지하고, Fogra39 CMYK 보정이 총 잉크량(TAC)을 300% 이하로 클램핑한다", () => {
    const w = 16;
    const h = 16;
    const pixels = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      const p = i * 4;
      if (i < 16) {
        // 상단 1행: 진한 먹선(18, 20, 24) -> 보존 대상
        pixels[p] = 18;
        pixels[p + 1] = 20;
        pixels[p + 2] = 24;
      } else if (i < 128) {
        // 코발트 블루 하늘 밑색(24, 96, 232)
        pixels[p] = 24;
        pixels[p + 1] = 96;
        pixels[p + 2] = 232;
      } else {
        // 과포화 암부 리치 블랙(4, 2, 6) -> CMYK 원시 TAC > 300% 유발
        pixels[p] = 4;
        pixels[p + 1] = 2;
        pixels[p + 2] = 6;
      }
      pixels[p + 3] = 255;
    }

    const glazed = applyKubelkaMunkSpectralGlazeRgba({ width: w, height: h, pixels }, "golden-sunset", 0.42);
    // 먹선은 100% 보존
    expect(glazed.pixels[0]).toBe(18);
    expect(glazed.pixels[1]).toBe(20);
    expect(glazed.pixels[2]).toBe(24);
    // 청색 밑색 위 황금 글레이즈가 회색으로 죽지 않고 유의미한 채도(> 0.06)를 유지
    const skyOffset = 32 * 4;
    const chroma = computeOklabChroma(
      glazed.pixels[skyOffset]!,
      glazed.pixels[skyOffset + 1]!,
      glazed.pixels[skyOffset + 2]!,
    );
    expect(chroma).toBeGreaterThan(0.06);

    const cmykReport = proofAndClampCmykPrintGamutRgba({ width: w, height: h, pixels }, 300);
    expect(cmykReport.maxTacPercentBefore).toBeGreaterThan(300);
    expect(cmykReport.maxTacPercentAfter).toBeLessThanOrEqual(300);
    expect(cmykReport.outOfGamutPixelCount).toBeGreaterThan(0);

    const doc = createPlotrDocumentFromTemplate("proj-km-cmyk", "rofan");
    const cutId = doc.cuts[0]!.id;
    const glazedDoc = bakeCutKubelkaMunkSpectralGlazeOnDevice(doc, cutId, "cobalt-night", { width: w, height: h, pixels });
    expect(glazedDoc.cuts[0]!.generatedImage?.model).toBe("local-kubelka-munk-8band-glaze");
    const cmykDoc = bakeCutCmykPrintSafeGamutOnDevice(glazedDoc, cutId, { width: w, height: h, pixels });
    expect(cmykDoc.cuts[0]!.generatedImage?.model).toBe("local-fogra39-cmyk-tac300-proofer");
  });

  it("2) 3D 블로킹 무대 직렬화기가 4바이트 정렬된 표준 Khronos glTF 2.0 바이너리(.glb)와 단위 사원수 카메라·광원을 무결하게 생성하고 마스터 ZIP에 수록한다", () => {
    const glbBytes = glbMod.exportThreeDBlockingStageGlbBytes(
      {
        actors: [
          { id: "actor-a", labelKo: "세자", x: 112, z: 72 },
          { id: "actor-b", labelKo: "호위", x: 248, z: 86 },
        ],
        cameraAzimuthDeg: -36,
        cameraElevationDeg: 14,
        focalLengthMm: 50,
        roomPreset: "room-studio",
        hiddenSurfaces: ["south", "ceiling"],
      },
      { sceneName: "RoyalStudy", lightingMood: "sunset" },
    );

    const inspected = glbMod.inspectGlbBinaryHeaderAndScene(glbBytes);
    expect(inspected.version).toBe(2);
    expect(inspected.nodeCount).toBe(5); // Stage + ActorA + ActorB + Camera + KeyLight
    expect(inspected.meshCount).toBe(3);
    expect(inspected.cameraCount).toBe(1);
    expect(inspected.jsonChunkByteLength % 4).toBe(0);
    expect(inspected.binChunkByteLength % 4).toBe(0);
    // 50mm 렌즈 수직 화각: 2 * atan(24 / 100) ≈ 0.4711 rad
    expect(inspected.cameraYFovRad).toBeCloseTo(2 * Math.atan(24 / 100), 3);

    const doc = createPlotrDocumentFromTemplate("proj-glb-zip", "rofan");
    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipEntries = inspectPkzipCentralDirectory(masterZip.zipBytes);
    const paths = zipEntries.map((e) => e.path);
    expect(paths).toContain("stage3d/blocking-stage.glb");
    expect(paths).toContain("manifest/mobile-saccade-eye-flow.json");
  });

  it("3) 375px 모바일 시선 도약(Saccade) 분석기가 우하단 엄지 가림 및 좌우 급도약을 탐지하고 1클릭 리플로우로 시선 흐름 점수를 유의미하게 개선한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-saccade", "thriller");
    const strainedDoc = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        cameraSide: idx % 2 === 0 ? ("right" as const) : ("left" as const),
        sfxText: idx % 2 === 1 ? "쾅!" : "",
      })),
    };

    const before = analyzeMobileSaccadeEyeFlow(strainedDoc);
    expect(before.thumbOcclusionCount).toBeGreaterThan(0);
    expect(before.whiplashJumpCount).toBeGreaterThan(0);

    const reflowed = reflowEpisodeForThumbSafeEyeFlow(strainedDoc);
    expect(reflowed.adjustedCutCount).toBeGreaterThan(0);

    const after = analyzeMobileSaccadeEyeFlow(reflowed.nextDocument);
    expect(after.thumbOcclusionCount).toBe(0);
    expect(after.eyeFlowScore).toBeGreaterThan(before.eyeFlowScore);
  });

  it("4) Woodworth 구면 두부 바이노럴 공간음향 합성기가 좌·우 음원 방위각에 따라 반대 부호의 양이 도달 시간차(ITD)와 비대칭 두부 차폐 스테레오 WAV를 생성한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-binaural", "regression-hunter");
    const leftCue = resolveClipBinauralSpatialCue({ ...base.cuts[0]!, cameraSide: "left" });
    const rightCue = resolveClipBinauralSpatialCue({ ...base.cuts[0]!, cameraSide: "right" });
    expect(leftCue.azimuthDeg).toBeLessThan(-25);
    expect(leftCue.itdMicrosec).toBeLessThan(-200);
    expect(rightCue.azimuthDeg).toBeGreaterThan(25);
    expect(rightCue.itdMicrosec).toBeGreaterThan(200);

    const spatialDoc = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        cameraSide: idx === 0 ? ("right" as const) : ("left" as const),
      })),
    };
    const tl = buildMovieTimelineFromDocument(spatialDoc, 4);
    const result = synthesizeBinauralSpatialMovieWavBytes(tl, spatialDoc, 11_025);
    expect(result.wavBytes.byteLength).toBeGreaterThan(44);
    expect(String.fromCharCode(...result.wavBytes.subarray(0, 4))).toBe("RIFF");

    // 첫 클립(우측 음원) 구간에서 우측 채널 RMS가 두부 차폐된 좌측 채널 RMS보다 커야 한다
    const view = new DataView(result.wavBytes.buffer, result.wavBytes.byteOffset, result.wavBytes.byteLength);
    let sqL = 0;
    let sqR = 0;
    const checkFrames = Math.min(2_500, Math.floor((result.wavBytes.byteLength - 44) / 4));
    for (let i = 0; i < checkFrames; i += 1) {
      const sL = view.getInt16(44 + i * 4, true) / 32_768;
      const sR = view.getInt16(44 + i * 4 + 2, true) / 32_768;
      sqL += sL * sL;
      sqR += sR * sR;
    }
    expect(sqR).toBeGreaterThan(sqL * 1.08);
  });

  it("5) 워크벤치 실마운트 E2E에서 분광 글레이즈·CMYK 보정·3D GLB 내보내기·시선 도약 히트맵 리플로우·3D 바이노럴 WAV가 모두 동작하고 전 모듈 450줄 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });
    const glbDownloadSpy = vi.spyOn(glbMod, "triggerStoryGlbDownload").mockReturnValue(true);
    const wavDownloadSpy = vi.spyOn(wavMod, "triggerStoryWavDownload").mockReturnValue(true);

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round14-e2e" />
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

    // 1) 전문가 패널: 375px 시선 도약 히트맵 & 엄지 회피 리플로우
    fireEvent.click(screen.getByTestId("story-reflow-saccade-thumb-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("엄지"),
    );

    // 2) 3D 뷰파인더: Khronos glTF 2.0 바이너리(.glb) 무대 내보내기
    fireEvent.click(screen.getByTestId("story-3d-export-stage-glb-btn"));
    expect(glbDownloadSpy).toHaveBeenCalledTimes(1);
    const exportedGlb = glbDownloadSpy.mock.calls[0]?.[1];
    expect(exportedGlb).toBeInstanceOf(Uint8Array);
    expect(glbMod.inspectGlbBinaryHeaderAndScene(exportedGlb!).meshCount).toBe(3);

    // 3) 컷 부분 편집 모달: 8밴드 분광 수채 글레이즈 & Fogra39 CMYK 인쇄 안전 보정
    const openEditBtns = screen.getAllByTestId(/^story-open-region-edit-/u);
    const targetBtn = openEditBtns[0]!;
    const cutId = targetBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(targetBtn);

    fireEvent.click(await screen.findByTestId(`story-cut-bake-spectral-glaze-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("분광"),
    );

    fireEvent.click(screen.getByTestId(`story-cut-bake-cmyk-proof-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("CMYK"),
    );

    // 4) 04 출력 단계: Woodworth 3D 바이노럴 공간음향(.wav) 내보내기
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(await screen.findByTestId("story-movie-export-binaural-wav-btn"));
    expect(wavDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-3d-binaural\.wav$/u),
      expect.any(Uint8Array),
    );

    const round14Files = [
      "story-kubelka-munk-glaze-and-cmyk.ts",
      "story-three-d-glb-exporter.ts",
      "story-mobile-saccade-heatmap.ts",
      "StorySaccadeHeatmapCard.tsx",
      "story-binaural-foley-spatializer.ts",
      "StoryCutNprAndPsdControls.tsx",
      "StoryThreeDViewfinderSvg.tsx",
      "StoryBeatTensionAndStylePanel.tsx",
      "StoryMovieLiveStage.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round14Files) {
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
