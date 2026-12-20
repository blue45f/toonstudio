// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detectSketchCuts, type SketchGrayGrid } from "../studio-sketch-storyboard";
import * as gifReelMod from "./story-animated-gif-reel-encoder";
import { encodeMovieTimelineAnimatedGifBytes } from "./story-animated-gif-reel-encoder";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import { deriveBlockingToCutSpec } from "./story-atelier-presets-and-blocking";
import { masterMovieTimelineWavBroadcastLufs } from "./story-audio-loudness-mastering";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import type { StoryThreeDBlockingState } from "./story-beat-types";
import {
  estimateContiPageSkewAngleDeg,
  rectifyTiltedContiSketchGrid,
} from "./story-conti-deskew-rectifier";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import { bakeCutMangaToneOrRimOnDevice } from "./story-manga-screentone-and-rimlight";
import * as wavMod from "./story-movie-audio-wav";
import {
  buildMovieTimelineFromDocument,
  updateMovieClip,
} from "./story-movie-timeline";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
import {
  analyzeEpisodeScrollTempo,
  equalizeEpisodeScrollTempo,
} from "./story-scroll-tempo-equalizer";
import {
  THREE_D_CANONICAL_SHOT_PRESETS,
  auditThreeDViewfinderOptics,
  composeCanonicalThreeDShot,
  computeThinLensBokehRadiusPx,
} from "./story-three-d-shot-composer";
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

function buildTiltedTwoPanelSketchGrid(skewDeg: number): SketchGrayGrid {
  const w = 140;
  const h = 180;
  const data = new Uint8ClampedArray(w * h).fill(252);
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const rad = (skewDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const ux = cx + dx * cosA + dy * sinA;
      const uy = cy - dx * sinA + dy * cosA;

      const onBox1 =
        ((Math.abs(uy - 24) <= 1.3 || Math.abs(uy - 80) <= 1.3) && ux >= 24 && ux <= 116) ||
        ((Math.abs(ux - 24) <= 1.3 || Math.abs(ux - 116) <= 1.3) && uy >= 24 && uy <= 80);
      const onBox2 =
        ((Math.abs(uy - 98) <= 1.3 || Math.abs(uy - 156) <= 1.3) && ux >= 24 && ux <= 116) ||
        ((Math.abs(ux - 24) <= 1.3 || Math.abs(ux - 116) <= 1.3) && uy >= 98 && uy <= 156);
      if (onBox1 || onBox2) {
        data[y * w + x] = 22;
      }
    }
  }
  return { width: w, height: h, data };
}

function buildMidtoneCharacterTestPng(): string {
  const w = 64;
  const h = 64;
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      const isInkBorder = x === 6 || x === 57 || y === 6 || y === 57;
      const distFace = Math.hypot(x - 32, y - 24);
      const isSilhouetteStep = x >= 18 && x <= 46 && y >= 18 && y <= 54;
      if (isInkBorder) {
        rgba[p] = 18;
        rgba[p + 1] = 20;
        rgba[p + 2] = 26;
      } else if (distFace < 9) {
        rgba[p] = 242;
        rgba[p + 1] = 228;
        rgba[p + 2] = 216;
      } else if (isSilhouetteStep) {
        rgba[p] = 126;
        rgba[p + 1] = 132;
        rgba[p + 2] = 148;
      } else {
        rgba[p] = 218;
        rgba[p + 1] = 222;
        rgba[p + 2] = 230;
      }
      rgba[p + 3] = 255;
    }
  }
  return encodeRgbaPixelsToPngDataUrl(w, h, rgba);
}

describe("스토리 아틀리에 디렉터 마스터리 고도화 (라돈 수평 보정 · 45° 망점/2.5D 림라이트 · 3D 촬영 문법/보케 · -16 LUFS 덕킹/GIF89a · 스크롤 여백 조율)", () => {
  it("1) +7.5° 기울어진 손그림 콘티 페이지를 라돈 투영 분산 최대화로 ±0.7° 오차 이내 추정·역회전 수평 복원해 다중 컷 감지를 회복한다", () => {
    const tilted = buildTiltedTwoPanelSketchGrid(7.5);
    const est = estimateContiPageSkewAngleDeg(tilted);
    expect(est.angleDeg).toBeGreaterThanOrEqual(6.8);
    expect(est.angleDeg).toBeLessThanOrEqual(8.2);
    expect(est.confidenceRatio).toBeGreaterThan(1.1);

    const rectified = rectifyTiltedContiSketchGrid(tilted);
    expect(rectified.applied).toBe(true);
    const postSkew = estimateContiPageSkewAngleDeg(rectified.grid);
    expect(Math.abs(postSkew.angleDeg)).toBeLessThanOrEqual(0.8);

    const detected = detectSketchCuts(rectified.grid, { sensitivity: 55 });
    expect(detected.cuts.length).toBeGreaterThanOrEqual(2);
  });

  it("2) 45° 회전 AM 망점 스크린톤(60선)과 2.5D Sobel 법선 역광 림라이트가 먹선·얼굴 하이라이트를 100% 보존하며 실픽셀 합성된다", () => {
    const baseDoc = createPlotrDocumentFromTemplate("proj-tone-rim", "thriller");
    const testPng = buildMidtoneCharacterTestPng();
    const firstCut = {
      ...baseDoc.cuts[0]!,
      cameraSide: "center" as const,
      generatedImage: {
        origin: "rendered" as const,
        dataUrl: testPng,
        width: 64,
        height: 64,
        model: "fixture",
        prompt: "fixture",
        createdAtIso: "2026-01-01T00:00:00Z",
        inputFingerprint: "fp-tone",
      },
    };
    const doc = { ...baseDoc, cuts: [firstCut, ...baseDoc.cuts.slice(1)] };

    const dotBaked = bakeCutMangaToneOrRimOnDevice(doc, firstCut.id, "dot-60lpi");
    const dotDec = decodePngDataUrlToRgba(dotBaked.cuts[0]!.generatedImage!.dataUrl)!;
    const inkIdx = (6 * 64 + 6) * 4;
    const faceIdx = (24 * 64 + 32) * 4;
    expect([dotDec.pixels[inkIdx], dotDec.pixels[inkIdx + 1], dotDec.pixels[inkIdx + 2]]).toEqual([18, 20, 26]);
    expect([dotDec.pixels[faceIdx], dotDec.pixels[faceIdx + 1], dotDec.pixels[faceIdx + 2]]).toEqual([242, 228, 216]);

    let modulatedCoatPixels = 0;
    for (let y = 36; y <= 50; y += 1) {
      for (let x = 22; x <= 42; x += 1) {
        if ((dotDec.pixels[(y * 64 + x) * 4] ?? 126) < 105) modulatedCoatPixels += 1;
      }
    }
    expect(modulatedCoatPixels).toBeGreaterThan(20);
    expect(dotBaked.cuts[0]!.sourceImages?.length).toBe(1);

    const rimBaked = bakeCutMangaToneOrRimOnDevice(doc, firstCut.id, "rim-backlight");
    const rimDec = decodePngDataUrlToRgba(rimBaked.cuts[0]!.generatedImage!.dataUrl)!;
    expect(rimDec.pixels[inkIdx]).toBe(18);
    let brightenedEdgeCount = 0;
    for (let y = 22; y <= 50; y += 1) {
      for (let x = 17; x <= 20; x += 1) {
        if ((rimDec.pixels[(y * 64 + x) * 4] ?? 0) > 140) brightenedEdgeCount += 1;
      }
    }
    expect(brightenedEdgeCount).toBeGreaterThan(8);
  });

  it("3) 얇은 렌즈 피사계 심도(CoC) 단조성, 인물 가림 탐지 및 5종 시네마틱 샷 프리셋의 180° 안전 반구·가림 0건 보장을 검증한다", () => {
    const wideF8 = computeThinLensBokehRadiusPx({
      focalLengthMm: 24,
      apertureFStop: 8,
      focusDepthStageUnits: 90,
      targetDepthStageUnits: 145,
    });
    const normalF28 = computeThinLensBokehRadiusPx({
      focalLengthMm: 50,
      apertureFStop: 2.8,
      focusDepthStageUnits: 90,
      targetDepthStageUnits: 145,
    });
    const teleF18 = computeThinLensBokehRadiusPx({
      focalLengthMm: 85,
      apertureFStop: 1.8,
      focusDepthStageUnits: 90,
      targetDepthStageUnits: 145,
    });
    expect(teleF18).toBeGreaterThan(normalF28);
    expect(normalF28).toBeGreaterThan(wideF8);

    const occludedState: StoryThreeDBlockingState = {
      actors: [
        { id: "actor-a", labelKo: "세레나", x: 180, z: 104 },
        { id: "actor-b", labelKo: "카시안", x: 180, z: 68 },
      ],
      cameraAzimuthDeg: 0,
      cameraElevationDeg: 4,
      focalLengthMm: 50,
      roomPreset: "room-studio",
      hiddenSurfaces: [],
    };
    expect(auditThreeDViewfinderOptics(occludedState).isOccludedWarning).toBe(true);

    const anchorShot = composeCanonicalThreeDShot(occludedState, "ots-a-to-b", null);
    for (const preset of THREE_D_CANONICAL_SHOT_PRESETS) {
      const composed = composeCanonicalThreeDShot(occludedState, preset.id, anchorShot);
      const optics = auditThreeDViewfinderOptics(composed);
      const axisCheck = deriveBlockingToCutSpec(composed, anchorShot);
      expect(optics.isOccludedWarning, preset.id).toBe(false);
      expect(axisCheck.axisCrossedWarning, preset.id).toBe(false);
    }
  });

  it("4) -16.0 LUFS 대사 자동 덕킹 마스터링과 순수 TypedArray GIF89a 루프 애니매틱 릴, 모바일 스크롤 피로도 자동 조율이 정확히 동작한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-lufs-gif-tempo", "thriller");
    let tl = buildMovieTimelineFromDocument(doc, 4);
    tl = {
      ...tl,
      aspectRatio: "16:9",
      clips: tl.clips.slice(0, 2).map((c, idx) => ({
        ...c,
        sfxPresetId: "rain" as const,
        cameraMotion: idx === 0 ? ("zoom-in" as const) : ("static" as const),
        cutSubtitleKo: idx === 0 ? "이 빗소리 너머에 범인의 발자국이 남아 있어." : "",
      })),
    };

    const mastered = masterMovieTimelineWavBroadcastLufs(tl, { sampleRate: 11_025, targetLufs: -16 });
    expect(mastered.duckedWindowCount).toBe(1);
    expect(mastered.afterReport.integratedLufs).toBeGreaterThanOrEqual(-17.8);
    expect(mastered.afterReport.integratedLufs).toBeLessThanOrEqual(-14.5);
    expect(mastered.afterReport.peakDbFs).toBeLessThanOrEqual(-0.7);

    tl = updateMovieClip(tl, tl.clips[0]!.id, { durationSec: 2 });
    const gifRes = encodeMovieTimelineAnimatedGifBytes(doc, tl);
    expect(gifRes.width).toBe(160);
    expect(gifRes.height).toBe(90);
    expect(gifRes.frameCount).toBe(3);
    expect(String.fromCharCode(...gifRes.gifBytes.slice(0, 6))).toBe("GIF89a");
    expect(gifRes.gifBytes[gifRes.gifBytes.length - 1]).toBe(0x3b);
    expect(new TextDecoder("latin1").decode(gifRes.gifBytes)).toContain("NETSCAPE2.0");

    const heavyDoc = {
      ...doc,
      cuts: doc.cuts.slice(0, 4).map((cut, idx) => ({
        ...cut,
        panelType: "normal" as const,
        tensionScore: idx === 3 ? 68 : 44,
        dialogues: [
          {
            id: `hd-${idx}-1`,
            speaker: "강현",
            text: "사건 현장에 남겨진 시계 태엽의 마모 흔적을 보면 최소 삼 년 전부터 누군가 주기적으로 감아 왔다는 뜻이야.",
            kind: "speech" as const,
          },
          {
            id: `hd-${idx}-2`,
            speaker: "윤서",
            text: "그렇다면 관리인 일지에 적힌 폐쇄 날짜 자체가 처음부터 조작되었다고 볼 수밖에 없겠네요.",
            kind: "speech" as const,
          },
        ],
      })),
    };
    const beforeTempo = analyzeEpisodeScrollTempo(heavyDoc);
    expect(beforeTempo.fatigueHotspots.length).toBeGreaterThanOrEqual(1);

    const equalized = equalizeEpisodeScrollTempo(heavyDoc);
    expect(equalized.adjustedCutCount).toBeGreaterThanOrEqual(2);
    expect(equalized.afterReport.fatigueHotspots.length).toBe(0);
    expect(equalized.afterReport.tempoHealthScore).toBeGreaterThan(beforeTempo.tempoHealthScore);
    expect(equalized.afterReport.cliffhangerPayoffScore).toBeGreaterThan(
      beforeTempo.cliffhangerPayoffScore,
    );
  });

  it("5) 워크벤치 실마운트 E2E에서 3D 시네마틱 샷·스크린톤/림라이트·스크롤 여백 조율·-16 LUFS 마스터링·GIF89a 내보내기가 동작하고 450줄 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });
    const wavSpy = vi.spyOn(wavMod, "triggerStoryWavDownload").mockReturnValue(true);
    const gifSpy = vi.spyOn(gifReelMod, "triggerStoryGifDownload").mockReturnValue(true);

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round7-e2e" />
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

    fireEvent.click(screen.getByTestId("story-3d-shot-preset-telephoto-duel"));
    expect(screen.getByTestId("story-3d-viewfinder-optics-badge").textContent).toContain("보케");

    const openEditBtn = screen.getAllByTestId(/^story-open-region-edit-/)[0]!;
    const cutId = openEditBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtn);
    const drawer = screen.getByTestId(`story-cut-quick-edit-drawer-${cutId}`);
    fireEvent.change(within(drawer).getByTestId(`story-cut-manga-tone-select-${cutId}`), {
      target: { value: "rim-backlight" },
    });
    fireEvent.click(within(drawer).getByTestId(`story-cut-bake-tone-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("림라이트"),
    );

    fireEvent.click(screen.getByTestId("story-equalize-scroll-tempo-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("스크롤 호흡"),
    );

    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(screen.getByTestId("story-movie-lufs-master-toggle"));
    expect(screen.getByTestId("story-movie-loudness-badge").textContent).toContain("-16.0 LUFS");
    fireEvent.click(screen.getByTestId("story-movie-export-wav-btn"));
    fireEvent.click(screen.getByTestId("story-movie-export-gif-btn"));

    expect(wavSpy).toHaveBeenCalledWith(
      expect.stringMatching(/mastered-16lufs\.wav$/u),
      expect.any(Uint8Array),
    );
    expect(gifSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-animatic\.gif$/u),
      expect.any(Uint8Array),
    );

    const round7Files = [
      "story-conti-deskew-rectifier.ts",
      "story-manga-screentone-and-rimlight.ts",
      "story-three-d-shot-composer.ts",
      "story-audio-loudness-mastering.ts",
      "story-animated-gif-reel-encoder.ts",
      "story-scroll-tempo-equalizer.ts",
      "StoryHandDrawnContiDrawer.tsx",
      "StoryCutNprAndPsdControls.tsx",
      "StoryCutQuickEditModal.tsx",
      "StoryThreeDViewfinderSvg.tsx",
      "StoryThreeDBlockingStrip.tsx",
      "StoryMovieLiveStage.tsx",
      "StoryMovieTimelinePanel.tsx",
      "StoryBeatTensionAndStylePanel.tsx",
    ];
    for (const file of round7Files) {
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
