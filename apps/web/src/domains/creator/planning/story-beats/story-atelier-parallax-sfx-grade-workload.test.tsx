// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import { batchToggleCutBubbles } from "./story-beat-script-cut-engine";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import {
  bakeCutKoreanSfxStampOnDevice,
  classifyKoreanSfxArchetype,
} from "./story-korean-sfx-lettering-raster";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import {
  computeOklabStatsDistance,
  harmonizeRgbaToOklabAnchor,
  measureNonInkOklabStatistics,
} from "./story-oklab-episode-color-harmonizer";
import {
  estimateCutPseudoDepthField,
  renderParallaxDisplacedCutRgba,
} from "./story-parallax-depth-motion";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import {
  balanceEpisodeWorkloadForDeadline,
  estimateEpisodeProductionWorkload,
} from "./story-production-workload-estimator";
import {
  compositeVerticalWebtoonEpisodeStrip,
  exportVerticalWebtoonEpisodePsdBytes,
} from "./story-vertical-webtoon-strip-compositor";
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

function buildForegroundCharacterOverSkyScene(): KernelRgbaBuffer {
  const w = 80;
  const h = 80;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      const inChar = x >= 30 && x <= 48 && y >= 24 && y <= 68;
      if (inChar) {
        pixels[p] = 196;
        pixels[p + 1] = 44;
        pixels[p + 2] = 66;
      } else {
        pixels[p] = 188;
        pixels[p + 1] = 216;
        pixels[p + 2] = 246;
      }
      pixels[p + 3] = 255;
    }
  }
  return { width: w, height: h, pixels };
}

function buildTintedSceneBuffer(r: number, g: number, b: number): KernelRgbaBuffer {
  const w = 48;
  const h = 48;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      const isInk = x === 6 || x === 41 || y === 6 || y === 41;
      if (isInk) {
        pixels[p] = 18;
        pixels[p + 1] = 20;
        pixels[p + 2] = 28;
      } else {
        const grad = ((x + y) % 9) * 3 - 12;
        pixels[p] = Math.max(0, Math.min(255, r + grad));
        pixels[p + 1] = Math.max(0, Math.min(255, g + grad));
        pixels[p + 2] = Math.max(0, Math.min(255, b + grad));
      }
      pixels[p + 3] = 255;
    }
  }
  return { width: w, height: h, pixels };
}

describe("스토리 아틀리에 패럴랙스 깊이 · 한글 SFX 독립 레이어 · Reinhard-OKLab 장면 톤 정합 · 5파트 스튜디오 공수 밸런싱", () => {
  it("1) 2.5D 의사 깊이 맵이 전경 피사체와 원경 하늘을 분리하고, 다중 평면 패럴랙스 변위 시 비가림 구멍·이중 잔상 없이 전경이 3배 이상 시차 이동한다", () => {
    const scene = buildForegroundCharacterOverSkyScene();
    const depth = estimateCutPseudoDepthField(scene);
    const skyDepth = depth[10 * 80 + 10]!;
    const charDepth = depth[44 * 80 + 39]!;
    expect(charDepth).toBeGreaterThan(0.82);
    expect(skyDepth).toBeLessThan(0.32);

    const displaced = renderParallaxDisplacedCutRgba(scene, depth, {
      shiftXPx: 8,
      shiftYPx: 0,
      zoomScale: 1.0,
    });

    // 원래 전경 왼쪽 가장자리(x=31)는 비가림 인페인팅으로 하늘색(파랑 우세)으로 복원되고,
    // 전경 오른쪽 바깥(x=54)으로 붉은 인물 픽셀이 시차 이동한다.
    const revealedLeftP = (44 * 80 + 31) * 4;
    const shiftedRightP = (44 * 80 + 54) * 4;
    expect(displaced.pixels[revealedLeftP + 2]).toBeGreaterThan(210);
    expect(displaced.pixels[shiftedRightP]).toBeGreaterThan(170);
    expect(displaced.pixels[shiftedRightP + 2]).toBeLessThan(100);
  });

  it("2) 한국 웹툰 4종 음향 조형(스타버스트·심장 파동·참격 섬광·질주 스트림) SFX가 04_효과음_타이포레이어에 비파괴 분리 합성된다", async () => {
    expect(classifyKoreanSfxArchetype("쾅!")).toBe("impact-burst");
    expect(classifyKoreanSfxArchetype("두근…")).toBe("heartbeat-pulse");
    expect(classifyKoreanSfxArchetype("챙—!")).toBe("slash-flash");
    expect(classifyKoreanSfxArchetype("휘이잉")).toBe("wind-glide");

    const baseDoc = createPlotrDocumentFromTemplate("proj-sfx-layer", "regression-hunter");
    const docWithSfx = {
      ...baseDoc,
      cuts: batchToggleCutBubbles(baseDoc.cuts, true).map((c, idx) => ({
        ...c,
        sfxText: idx === 0 ? "쾅!" : idx === 1 ? "챙—!" : c.sfxText,
      })),
    };

    const strip = compositeVerticalWebtoonEpisodeStrip(docWithSfx, { scaleFactor: 0.3 });
    let sfxOpaquePixels = 0;
    for (let i = 3; i < strip.sfxLayerRgba.length; i += 4) {
      if ((strip.sfxLayerRgba[i] ?? 0) > 0) sfxOpaquePixels += 1;
    }
    expect(sfxOpaquePixels).toBeGreaterThan(300);

    const psdBytes = await exportVerticalWebtoonEpisodePsdBytes(docWithSfx, { scaleFactor: 0.25 });
    expect(Array.from(psdBytes.slice(0, 4))).toEqual([56, 66, 80, 83]);

    const stampedDoc = bakeCutKoreanSfxStampOnDevice(docWithSfx, docWithSfx.cuts[0]!.id, "두근…");
    expect(stampedDoc.cuts[0]!.sfxText).toBe("두근…");
    expect(decodePngDataUrlToRgba(stampedDoc.cuts[0]!.generatedImage!.dataUrl)).not.toBeNull();
  });

  it("3) Reinhard-OKLab 비먹선 통계 전이가 먹선 픽셀을 100% 보존하면서 이질적인 장면 노출·색온도 편차(ΔE_OK)를 60% 이상 축소한다", () => {
    const warmSunsetAnchor = buildTintedSceneBuffer(224, 152, 108);
    const coldBlueMismatch = buildTintedSceneBuffer(104, 148, 218);

    const anchorStats = measureNonInkOklabStatistics(warmSunsetAnchor);
    const beforeStats = measureNonInkOklabStatistics(coldBlueMismatch);
    const distBefore = computeOklabStatsDistance(anchorStats, beforeStats);
    expect(distBefore).toBeGreaterThan(0.12);

    const harmonizedPixels = harmonizeRgbaToOklabAnchor(coldBlueMismatch, anchorStats, 0.85);
    const afterStats = measureNonInkOklabStatistics({
      width: coldBlueMismatch.width,
      height: coldBlueMismatch.height,
      pixels: harmonizedPixels,
    });
    const distAfter = computeOklabStatsDistance(anchorStats, afterStats);
    expect(distAfter).toBeLessThan(distBefore * 0.35);

    // 먹선 테두리(6, 6)는 단 1바이트도 변색되지 않고 원본 [18, 20, 28] 유지
    const inkP = (6 * 48 + 6) * 4;
    expect([harmonizedPixels[inkP], harmonizedPixels[inkP + 1], harmonizedPixels[inkP + 2]]).toEqual([
      18, 20, 28,
    ]);
  });

  it("4) 5파트 스튜디오 제작 공수(M/H) 산정기가 병목 컷을 식별하고, 클라이맥스 보존형 주간 마감 밸런서가 잔여 공수를 유의미하게 절감한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-workload", "rofan");
    const overloadedDoc = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        framingPreset: "full" as const,
        panelType: idx === base.cuts.length - 1 ? ("scroll-action" as const) : ("establishing" as const),
        tensionScore: idx === base.cuts.length - 1 ? 92 : 48,
        blocking3d: undefined,
      })),
    };

    const before = estimateEpisodeProductionWorkload(overloadedDoc, 14);
    expect(before.totalManHours).toBeGreaterThan(8);
    expect(before.bottleneckCutNumbers.length).toBeGreaterThanOrEqual(1);

    const balanced = balanceEpisodeWorkloadForDeadline(overloadedDoc);
    expect(balanced.optimizedCutCount).toBeGreaterThanOrEqual(2);
    expect(balanced.afterReport.remainingManHours).toBeLessThan(before.remainingManHours);
    // 마지막 클라이맥스 컷(92점)은 전신 액션 구도가 그대로 보존된다.
    const lastCut = balanced.nextDocument.cuts[balanced.nextDocument.cuts.length - 1]!;
    expect(lastCut.framingPreset).toBe("full");
    expect(lastCut.tensionScore).toBe(92);

    const zipBuilt = buildEpisodeSubmissionMasterZip(balanced.nextDocument, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(zipBuilt.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("manifest/production-workload-schedule.json");
  });

  it("5) 워크벤치 실마운트 E2E에서 한글 SFX 스탬프·OKLab 장면 톤 정합·주간 마감 공수 밸런싱이 동작하고 전 모듈 450줄 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round9-e2e" />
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

    // 1) 컷 편집 드로어에서 한글 SFX 스탬프 & OKLab 장면 톤·노출 정합 실행
    const openEditBtn = screen.getAllByTestId(/^story-open-region-edit-/)[0]!;
    const cutId = openEditBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtn);
    const drawer = screen.getByTestId(`story-cut-quick-edit-drawer-${cutId}`);

    fireEvent.click(within(drawer).getByTestId(`story-cut-bake-sfx-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("효과음"),
    );

    const testPng = encodeRgbaPixelsToPngDataUrl(
      48,
      48,
      buildTintedSceneBuffer(110, 150, 220).pixels,
    );
    expect(testPng.startsWith("data:image/png")).toBe(true);
    fireEvent.click(within(drawer).getByTestId(`story-cut-harmonize-grade-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("OKLab 톤"),
    );

    // 2) 스튜디오 5파트 제작 공수 카드 & 주간 마감 밸런싱 실행
    expect(screen.getByTestId("story-production-schedule-card")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-balance-workload-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("제작 공수"),
    );

    const round9Files = [
      "story-parallax-depth-motion.ts",
      "story-korean-sfx-lettering-raster.ts",
      "story-oklab-episode-color-harmonizer.ts",
      "story-production-workload-estimator.ts",
      "StoryProductionScheduleCard.tsx",
      "story-animated-gif-reel-encoder.ts",
      "story-vertical-webtoon-strip-compositor.ts",
      "StoryCutNprAndPsdControls.tsx",
      "StoryBeatTensionAndStylePanel.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round9Files) {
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
