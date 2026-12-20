// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detectSketchCuts } from "../studio-sketch-storyboard";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import { deriveBlockingToCutSpec } from "./story-atelier-presets-and-blocking";
import { normalizeContiSketchGridSauvola } from "./story-conti-lighting-normalizer";
import { exportCutSeparatedPsdBytes, separateCutIntoStudioLayers } from "./story-cut-layered-psd";
import { writeSrgbToOklab, type NormalizedPoint2D } from "./story-cut-pixel-kernels";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import { buildSpatialMindmapFromStoryDocument } from "./story-mindmap-branch-expansion";
import {
  MOVIE_AUDIO_CHANNELS,
  computeMovieWaveformBars,
  synthesizeMovieTimelineWavBytes,
} from "./story-movie-audio-wav";
import {
  buildMovieTimelineFromDocument,
  resolveMovieFrameAtTime,
} from "./story-movie-timeline";
import {
  computeDiscreteCurvatureVariationEnergy,
  mixRgbKubelkaMunk,
  srgbByteToLinear,
  linearToSrgbByte,
  solveHarmonicRegionInpaintRgba,
  stabilizeAndSubdivideLassoPoints,
} from "./story-spectral-and-spline-kernels";
import {
  projectThreeDBlockingViewfinder,
  reflectSafeReverseShotBlocking,
} from "./story-three-d-perspective-camera";
import {
  auditWebtoonMobilePreflight,
  autoSplitDenseCutDialoguesForMobile,
  computeWcagContrastRatio,
} from "./story-webtoon-mobile-preflight";
import {
  analyzeMindmapNarrativeHealth,
  compileSpatialMindmapBranchToConti,
} from "./studio-infinite-mindmap-engine";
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
  localStorage.clear();
  sessionStorage.clear();
  clearPlotrMemoryStoreForTest();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function chromaOklab(rgb: { readonly r: number; readonly g: number; readonly b: number }): number {
  const out = new Float32Array(3);
  writeSrgbToOklab(rgb.r, rgb.g, rgb.b, out, 0);
  return Math.hypot(out[1] ?? 0, out[2] ?? 0);
}

describe("스토리 아틀리에 극한 엔진 검증 (Kubelka-Munk 분광 · 구심 스플라인 · 푸아송 인페인팅 · 4레이어 PSD · 3D 핀홀 · 스테레오 WAV · 모바일 프리플라이트)", () => {
  it("1) 8밴드 Kubelka-Munk 청+황 안료 채도 이득, 1-Euro+구심 Catmull-Rom G^2 곡률 노이즈 >= 25x 억제, 푸아송 무봉합 인페인팅이 수치 기준을 통과한다", () => {
    const cobaltBlue = { r: 0, g: 72, b: 235 };
    const cadmiumYellow = { r: 250, g: 220, b: 0 };

    const kmGreen = mixRgbKubelkaMunk(cobaltBlue, cadmiumYellow, 0.5);
    const naiveLinGreen = {
      r: linearToSrgbByte(0.5 * (srgbByteToLinear(cobaltBlue.r) + srgbByteToLinear(cadmiumYellow.r))),
      g: linearToSrgbByte(0.5 * (srgbByteToLinear(cobaltBlue.g) + srgbByteToLinear(cadmiumYellow.g))),
      b: linearToSrgbByte(0.5 * (srgbByteToLinear(cobaltBlue.b) + srgbByteToLinear(cadmiumYellow.b))),
    };

    // Kubelka-Munk 물리 감산 혼합은 녹색 채널이 우세하고 선형 RGB 평균보다 현저히 높은 OKLab 채도를 달성한다.
    expect(kmGreen.g).toBeGreaterThan(kmGreen.r);
    expect(kmGreen.g).toBeGreaterThan(kmGreen.b);
    expect(chromaOklab(kmGreen)).toBeGreaterThan(chromaOklab(naiveLinGreen) * 1.45);

    // 손떨림이 섞인 원형 올가미 스트림 -> 1-Euro + Barry-Goldman 구심 Catmull-Rom 정제 시 G^2 CVE >= 25배 감소
    const jitteredCircle: NormalizedPoint2D[] = [];
    for (let i = 0; i < 48; i += 1) {
      const theta = (2 * Math.PI * i) / 48;
      const jitter = (i % 2 === 0 ? 1 : -1) * 0.018;
      jitteredCircle.push({
        x: Math.max(0.05, Math.min(0.95, 0.5 + Math.cos(theta) * (0.28 + jitter))),
        y: Math.max(0.05, Math.min(0.95, 0.5 + Math.sin(theta) * (0.28 - jitter))),
      });
    }
    const rawCve = computeDiscreteCurvatureVariationEnergy(jitteredCircle);
    const smoothed = stabilizeAndSubdivideLassoPoints(jitteredCircle);
    const smoothCve = computeDiscreteCurvatureVariationEnergy(smoothed);
    expect(smoothed.length).toBeGreaterThan(24);
    expect(rawCve / Math.max(1e-6, smoothCve)).toBeGreaterThanOrEqual(25);

    // Screened Poisson-Jacobi 인페인팅: 마스크 바깥은 100% 무변형, 경계 단차는 조화롭게 수렴
    const w = 32;
    const h = 32;
    const pixels = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      pixels[i * 4] = 80;
      pixels[i * 4 + 1] = 95;
      pixels[i * 4 + 2] = 120;
      pixels[i * 4 + 3] = 255;
    }
    const mask = new Uint8Array(w * h);
    for (let y = 10; y < 22; y += 1) {
      for (let x = 10; x < 22; x += 1) mask[y * w + x] = 255;
    }
    const solved = solveHarmonicRegionInpaintRgba({
      source: { width: w, height: h, pixels },
      mask,
      accent: { r: 220, g: 170, b: 90 },
      rim: { r: 245, g: 220, b: 150 },
      warmBoost: 18,
      coolBoost: 0,
    });
    for (let i = 0; i < w * h; i += 1) {
      if (mask[i] === 0) {
        expect(solved[i * 4]).toBe(80);
        expect(solved[i * 4 + 1]).toBe(95);
        expect(solved[i * 4 + 2]).toBe(120);
      }
    }
    const centerIdx = (16 * w + 16) * 4;
    expect(solved[centerIdx]).toBeGreaterThan(110);
  });

  it("2) 4레이어 비파괴 분리 및 표준 Adobe Photoshop PSD(8BPS 헤더) 바이너리 직렬화가 동작한다", async () => {
    const doc = createPlotrDocumentFromTemplate("proj-psd-layers", "rofan");
    const cut = doc.cuts[0]!;
    const pack = separateCutIntoStudioLayers(doc, cut, 96);
    expect(pack.layers).toHaveLength(4);
    expect(pack.layers.map((l) => l.id)).toEqual([
      "background",
      "character-flat",
      "spectral-glaze",
      "live-ink",
    ]);
    expect(pack.layers[3]?.blendMode).toBe("multiply");

    const psdBytes = await exportCutSeparatedPsdBytes(doc, cut, 96);
    // '8BPS' 매직 헤더 (0x38, 0x42, 0x50, 0x53) 및 유효 크기 확인
    expect(String.fromCharCode(psdBytes[0]!, psdBytes[1]!, psdBytes[2]!, psdBytes[3]!)).toBe("8BPS");
    expect(psdBytes.byteLength).toBeGreaterThan(256);
  });

  it("3) 3D 풀프레임 핀홀 원근 뷰파인더 투영(광각 vs 망원 · 깊이 정렬)과 180° 안전 반구 리버스 샷 반사가 무결하다", () => {
    const baseBlocking = {
      actors: [
        { id: "actor-a" as const, labelKo: "세레나", x: 110, z: 76 },
        { id: "actor-b" as const, labelKo: "카시안", x: 250, z: 76 },
      ] as [
        { readonly id: "actor-a"; readonly labelKo: string; readonly x: number; readonly z: number },
        { readonly id: "actor-b"; readonly labelKo: string; readonly x: number; readonly z: number },
      ],
      cameraAzimuthDeg: -52,
      cameraElevationDeg: 10,
      focalLengthMm: 24,
      roomPreset: "room-studio" as const,
      hiddenSurfaces: ["south" as const, "ceiling" as const],
    };

    const wideScene = projectThreeDBlockingViewfinder(baseBlocking);
    const teleScene = projectThreeDBlockingViewfinder({ ...baseBlocking, focalLengthMm: 85 });

    expect(wideScene.fovHorizontalDeg).toBeGreaterThan(teleScene.fovHorizontalDeg);
    expect(wideScene.actorsBackToFront).toHaveLength(2);
    // 망원(85mm)에서 마네킹 두상 투영 반지름이 광각(24mm)보다 크게 확대된다.
    expect(teleScene.actorsBackToFront[1]!.headRadiusPx).toBeGreaterThan(
      wideScene.actorsBackToFront[1]!.headRadiusPx * 2.5,
    );
    // 컷어웨이된 벽/천장 고스트 점선이 투영 선 목록에 포함된다.
    expect(wideScene.lines.some((l) => l.ghosted)).toBe(true);

    // 리버스 샷 대칭 전환: 카메라 좌우 위치는 반전되지만 180° 대화 축 교차 경고는 절대 발생하지 않는다.
    const reversed = reflectSafeReverseShotBlocking(baseBlocking);
    expect(Math.sign(reversed.cameraAzimuthDeg)).toBe(-Math.sign(baseBlocking.cameraAzimuthDeg));
    const check = deriveBlockingToCutSpec(reversed, baseBlocking);
    expect(check.axisComparison).toBe("safe");
    expect(check.axisCrossedWarning).toBe(false);
  });

  it("4) Sauvola 적분 영상 조명 얼룩 보정, 2채널 스테레오 WAV + 파형 엔벨로프 + 크로스 디졸브, 375px 모바일 여백 분할(관통 0건)이 동작한다", () => {
    // 심한 대각선 그림자(우하단 밝기 95)가 드리운 노트에 그려진 2개 사각 컷 테두리
    const gw = 80;
    const gh = 120;
    const shadowed = new Uint8ClampedArray(gw * gh);
    for (let y = 0; y < gh; y += 1) {
      for (let x = 0; x < gw; x += 1) {
        const bgShade = Math.round(235 - ((x / gw) * 75 + (y / gh) * 70));
        const inBox1 = (y === 10 || y === 50) && x >= 8 && x <= 72 || (x === 8 || x === 72) && y >= 10 && y <= 50;
        const inBox2 = (y === 64 || y === 108) && x >= 8 && x <= 72 || (x === 8 || x === 72) && y >= 64 && y <= 108;
        shadowed[y * gw + x] = inBox1 || inBox2 ? 24 : bgShade;
      }
    }
    const normalized = normalizeContiSketchGridSauvola({ width: gw, height: gh, data: shadowed });
    // 우하단 어두운 종이 배경(78, 118)이 250 이상 백지로 평탄화되고 테두리 획(8, 64)은 어둡게 유지된다.
    expect(normalized.data[118 * gw + 78]).toBeGreaterThanOrEqual(250);
    expect(normalized.data[64 * gw + 20]).toBeLessThan(95);
    const detectedAfter = detectSketchCuts(normalized, { sensitivity: 50 });
    expect(detectedAfter.cuts.length).toBeGreaterThanOrEqual(2);

    // 2채널 스테레오 WAV 헤더(channels = 2) + 48바 RMS 파형 + 인접 클립 크로스 디졸브 검증
    const doc = createPlotrDocumentFromTemplate("proj-stereo-preflight", "thriller");
    const tl = buildMovieTimelineFromDocument(doc, 4);
    const wav = synthesizeMovieTimelineWavBytes(tl, 11_025);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getUint16(22, true)).toBe(MOVIE_AUDIO_CHANNELS);
    const bars = computeMovieWaveformBars(wav, 48);
    expect(bars).toHaveLength(48);
    expect(Math.max(...bars)).toBeCloseTo(1, 2);

    // 두 번째 클립 시작 직후(4.1초) 크로스 디졸브 잔상(outgoingClip) 활성화 확인
    const transitionFrame = resolveMovieFrameAtTime(tl, 4.1);
    expect(transitionFrame.activeClipIndex).toBe(1);
    expect(transitionFrame.outgoingClip?.id).toBe(tl.clips[0]?.id);
    expect(transitionFrame.dissolveOutgoingOpacity).toBeGreaterThan(0);

    // 375px 모바일 프리플라이트: WCAG AAA >= 7.0, 컷 관통 0건, 긴 대사 자동 분할
    expect(computeWcagContrastRatio({ r: 19, g: 22, b: 32 }, { r: 252, g: 252, b: 254 })).toBeGreaterThanOrEqual(15);
    const longDialogueDoc = {
      ...doc,
      cuts: doc.cuts.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              dialogues: [
                {
                  id: "dlg-long",
                  speaker: "강현",
                  text: "이 골목 끝에서 발견된 회중시계는 십 년 전 사건의 유일한 단서다. 지금 당장 창고 내부의 흔적부터 전부 확보해야 한다.",
                  kind: "speech" as const,
                },
              ],
            }
          : c,
      ),
    };
    const preflightBefore = auditWebtoonMobilePreflight(longDialogueDoc);
    expect(preflightBefore.wcagAaaPassed).toBe(true);
    expect(preflightBefore.midPanelViolationCount).toBe(0);
    expect(preflightBefore.denseBubbles.length).toBeGreaterThanOrEqual(1);

    const splitRes = autoSplitDenseCutDialoguesForMobile(longDialogueDoc);
    expect(splitRes.splitCount).toBeGreaterThanOrEqual(1);
    const preflightAfter = auditWebtoonMobilePreflight(splitRes.nextDocument);
    expect(preflightAfter.denseBubbles).toHaveLength(0);
  });

  it("5) 워크벤치 실마운트에서 3D 원근 뷰파인더·리버스 샷 전환·마인드맵 검색/미니맵/인과라벨·모바일 프리플라이트·파형 탐색이 모두 동작하고 가드레일을 준수한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });

    const synced = buildSpatialMindmapFromStoryDocument(createPlotrDocumentFromTemplate("proj-mm-health", "rofan"));
    const health = analyzeMindmapNarrativeHealth(synced.nodes, synced.arrows);
    expect(health.spineDepth).toBeGreaterThanOrEqual(2);
    const sceneIds = new Set(synced.nodes.filter((n) => n.kind === "scene-card").map((n) => n.id));
    let tagged = false;
    const causalArrows = synced.arrows.map((a) => {
      if (!tagged && sceneIds.has(a.toNodeId)) {
        tagged = true;
        return { ...a, labelKo: "복선 → 회수" };
      }
      return a;
    });
    const compiledWithRelation = compileSpatialMindmapBranchToConti({
      nodes: synced.nodes,
      arrows: causalArrows,
      selectedNodeId: null,
    });
    expect(compiledWithRelation.compiledScript).toContain("(복선 → 회수)");

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-extreme-e2e" />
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

    // 3D 핀홀 원근 뷰파인더 및 180° 안전 리버스 샷 대칭 전환 버튼 동작 확인
    expect(screen.getByTestId("story-3d-camera-viewfinder")).toBeTruthy();
    const azSlider = screen.getByTestId("story-3d-azimuth-slider") as HTMLInputElement;
    const beforeAz = Number(azSlider.value);
    fireEvent.click(screen.getByTestId("story-3d-reverse-shot-btn"));
    expect(Number(azSlider.value)).not.toBe(beforeAz);

    // 04 채색 · 무비 · 출력 단계에서 375px 모바일 프리플라이트 카드 및 48바 스테레오 파형 탐색 확인
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    expect(screen.getByTestId("story-webtoon-mobile-preflight-card")).toBeTruthy();
    expect(screen.getByTestId("story-preflight-contrast-badge").textContent).toContain("WCAG AAA");
    const waveBar = screen.getByTestId("movie-waveform-bar-24");
    fireEvent.click(waveBar);
    expect(screen.getByTestId("story-movie-timecode").textContent).not.toContain("0.0s /");

    // 마인드맵 실시간 검색 · 서사 건강도 배지 · 미니맵 레이더 클릭 선택 확인
    fireEvent.click(screen.getByRole("button", { name: "장면 지도 열기" }));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    const spatial = await screen.findByTestId("plotr-spatial-board-view");
    fireEvent.click(within(spatial).getByTestId("mindmap-sync-from-story-btn"));
    expect(within(spatial).getByTestId("mindmap-minimap-svg")).toBeTruthy();
    expect(within(spatial).getByTestId("mindmap-narrative-health-badge").textContent).toContain("서사 깊이");

    const searchInput = within(spatial).getByTestId("mindmap-search-input");
    fireEvent.change(searchInput, { target: { value: "컷" } });
    expect(within(spatial).getByTestId("mindmap-search-count").textContent).toContain("건 일치");
    fireEvent.keyDown(searchInput, { key: "Enter" });

    // 신규·고도화 모듈 전수 줄 수(<= 450줄) 및 금지 패턴 0건 가드레일 검증
    const guardedFiles = [
      "story-spectral-and-spline-kernels.ts",
      "story-cut-layered-psd.ts",
      "story-three-d-perspective-camera.ts",
      "StoryThreeDViewfinderSvg.tsx",
      "StoryThreeDBlockingStrip.tsx",
      "StoryMindmapMinimapAndSearch.tsx",
      "studio-infinite-mindmap-engine.ts",
      "story-webtoon-mobile-preflight.ts",
      "StoryWebtoonMobilePreflightCard.tsx",
      "story-conti-lighting-normalizer.ts",
      "story-movie-audio-wav.ts",
      "story-movie-timeline.ts",
      "StoryMovieLiveStage.tsx",
      "StoryCutQuickEditModal.tsx",
      "StoryHandDrawnContiDrawer.tsx",
    ];
    for (const file of guardedFiles) {
      const src = readFileSync(resolve(__dirname, file), "utf8");
      expect(src.split("\n").length, file).toBeLessThanOrEqual(450);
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
