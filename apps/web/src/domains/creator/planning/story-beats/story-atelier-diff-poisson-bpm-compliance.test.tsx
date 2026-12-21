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
  buildBpmBeatMarkerCsv,
  computeEuclideanRhythmMask,
  syncMovieTimelineToBpmGrid,
} from "./story-bpm-beat-sync-director";
import { compareRgbaRevisionBuffers } from "./story-cut-revision-diff-inspector";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import * as layeredExportMod from "./story-motion-and-layered-export";
import { buildMovieTimelineFromDocument } from "./story-movie-timeline";
import {
  auditEpisodePlatformCompliance,
  sanitizeEpisodeBroadcastCompliance,
} from "./story-platform-compliance-auditor";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
import {
  bakeCutPoissonSeamBlendOnDevice,
  harmonizeRegionSeamPoissonRgba,
} from "./story-poisson-seamless-cloner";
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

describe("스토리 아틀리에 ΔE 리비전 히트맵/어니언스킨 · 푸아송 경계 정합 · BPM 유클리드 정박 컷팅 · 연령 등급/광과민성 심의 프리플라이트", () => {
  it("1) OKLab ΔE_OK 리비전 히트맵과 청·적연필 어니언스킨이 무변경(0%)과 부분 변경 픽셀 비율을 정밀 측정하고 유효 PNG를 합성한다", () => {
    const w = 40;
    const h = 40;
    const before = new Uint8Array(w * h * 4).fill(236);
    for (let i = 0; i < w * h; i += 1) before[i * 4 + 3] = 255;

    const sameReport = compareRgbaRevisionBuffers(
      { width: w, height: h, pixels: before },
      { width: w, height: h, pixels: before },
      "deltae-heatmap",
    );
    expect(sameReport.changedPixelPct).toBe(0);
    expect(sameReport.maxDeltaE).toBe(0);

    const after = new Uint8Array(before);
    for (let y = 10; y < 20; y += 1) {
      for (let x = 10; x < 30; x += 1) {
        const p = (y * w + x) * 4;
        after[p] = 210;
        after[p + 1] = 44;
        after[p + 2] = 62;
      }
    }
    // 200 / 1600 = 12.5% 픽셀 수정
    const diffHeatmap = compareRgbaRevisionBuffers(
      { width: w, height: h, pixels: before },
      { width: w, height: h, pixels: after },
      "deltae-heatmap",
    );
    expect(diffHeatmap.changedPixelPct).toBeCloseTo(12.5, 1);
    expect(diffHeatmap.maxDeltaE).toBeGreaterThan(0.2);
    expect(decodePngDataUrlToRgba(diffHeatmap.compositePngDataUrl)?.width).toBe(w);

    const onion = compareRgbaRevisionBuffers(
      { width: w, height: h, pixels: before },
      { width: w, height: h, pixels: after },
      "onion-skin",
    );
    expect(onion.mode).toBe("onion-skin");
    expect(decodePngDataUrlToRgba(onion.compositePngDataUrl)?.height).toBe(h);
  });

  it("2) 이산 푸아송 Gauss-Seidel SOR 조화 막 솔버가 내부 먹선 디테일을 보존하면서 사각 패치 경계 단차를 65% 이상 소거한다", () => {
    const w = 48;
    const h = 48;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        const inPatch = x >= 12 && x <= 36 && y >= 12 && y <= 36;
        const isCenterInk = x === 24 && y >= 16 && y <= 32;
        if (isCenterInk) {
          pixels[p] = 18;
          pixels[p + 1] = 20;
          pixels[p + 2] = 26;
        } else if (inPatch) {
          // 바깥 배경(196)보다 인위적으로 64단계 어두운 사각 패치(132) → 강한 사각 이음새 단차
          pixels[p] = 132;
          pixels[p + 1] = 136;
          pixels[p + 2] = 144;
        } else {
          pixels[p] = 196;
          pixels[p + 1] = 200;
          pixels[p + 2] = 208;
        }
        pixels[p + 3] = 255;
      }
    }

    const region = { x: 12 / 48, y: 12 / 48, width: 24 / 48, height: 24 / 48 };
    const beforeSeamJump = Math.abs(pixels[(24 * w + 11) * 4]! - pixels[(24 * w + 12) * 4]!);
    expect(beforeSeamJump).toBe(64);

    const blended = harmonizeRegionSeamPoissonRgba({ width: w, height: h, pixels }, { region, iterations: 48 });
    const afterSeamJump = Math.abs(
      blended.pixels[(24 * w + 11) * 4]! - blended.pixels[(24 * w + 12) * 4]!,
    );
    expect(afterSeamJump).toBeLessThan(beforeSeamJump * 0.3);

    // 패치 정중앙 먹선(24, 24)은 어두운 먹선 농도(< 45) 그대로 유지
    expect(blended.pixels[(24 * w + 24) * 4]!).toBeLessThan(45);

    const doc = createPlotrDocumentFromTemplate("proj-poisson", "rofan");
    const baked = bakeCutPoissonSeamBlendOnDevice(doc, doc.cuts[0]!.id, region, {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-poisson-sor-seam-harmonizer");
  });

  it("3) 유클리드 리듬 E(k, n)과 BPM 정박 동기화가 모든 클립 길이를 박자 배수로 양자화하고 24fps 타임코드 마커 CSV를 생성한다", () => {
    const mask = computeEuclideanRhythmMask(3, 8);
    expect(mask.reduce((a, b) => a + b, 0)).toBe(3);

    const doc = createPlotrDocumentFromTemplate("proj-bpm-sync", "regression-hunter");
    const tl = buildMovieTimelineFromDocument(doc, 4);
    const synced = syncMovieTimelineToBpmGrid(tl, "cinematic-120", doc);
    expect(synced.bpm).toBe(120);
    // 120 BPM -> 1박 = 0.5초, 2박 스냅 = 1.0초의 정수배
    for (const clip of synced.timeline.clips) {
      const beats = clip.durationSec / synced.beatPeriodSec;
      expect(Math.abs(beats - Math.round(beats))).toBeLessThan(1e-5);
      expect(Math.round(beats) % 2).toBe(0);
    }

    const csv = buildBpmBeatMarkerCsv(synced.timeline, synced.bpm);
    expect(csv).toContain("Marker Name,Description,In,Out,Duration,Marker Type");
    expect(csv).toContain("Cut #1 (Bar 1.1)");
  });

  it("4) 연령 등급·광과민성 심의 프리플라이트가 연속 Flash 점멸(ITU-R BT.1702)과 실존 상표를 검출하고 1클릭 안전 완화한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-compliance", "thriller");
    const unsafeDoc = {
      ...base,
      cuts: base.cuts.map((c, idx) => ({
        ...c,
        effectLine: idx < 3 ? ("flash" as const) : c.effectLine,
        actionSummary: idx === 0 ? "주인공이 스타벅스 창가에서 단검을 숨긴다." : c.actionSummary,
      })),
    };

    const before = auditEpisodePlatformCompliance(unsafeDoc);
    expect(before.photosensitiveSafe).toBe(false);
    expect(before.consecutiveFlashSpanCount).toBe(2);
    expect(before.findings.some((f) => f.category === "trademark-quote")).toBe(true);

    const sanitized = sanitizeEpisodeBroadcastCompliance(unsafeDoc);
    expect(sanitized.sanitizedCutCount).toBeGreaterThanOrEqual(2);
    expect(sanitized.afterReport.photosensitiveSafe).toBe(true);
    expect(sanitized.nextDocument.cuts[0]!.actionSummary).toContain("별다방");

    const masterZip = buildEpisodeSubmissionMasterZip(sanitized.nextDocument, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("nle/episode-bpm-beat-markers.csv");
    expect(zipPaths).toContain("manifest/age-rating-compliance-audit.json");
  });

  it("5) 워크벤치 실마운트 E2E에서 ΔE 히트맵·어니언스킨·푸아송 정합·BPM 정박 쇼츠·연령 심의 배지가 동작하고 전 모듈 450줄 가드레일을 통과한다", async () => {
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
        <PlotrStoryAtelierWorkbench projectId="proj-round13-e2e" />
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

    // 1) 두 번째 컷 부분 편집 드로어를 열어 푸아송 경계 정합, ΔE 변경점 히트맵, 이전 컷 청·적 어니언스킨 검증
    const openEditBtns = screen.getAllByTestId(/^story-open-region-edit-/u);
    const targetBtn = openEditBtns[1] ?? openEditBtns[0]!;
    const cutId = targetBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(targetBtn);

    fireEvent.click(await screen.findByTestId(`story-cut-bake-poisson-seam-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("푸아송"),
    );

    fireEvent.click(screen.getByTestId(`story-cut-diff-heatmap-btn-${cutId}`));
    expect(await screen.findByTestId(`story-cut-diff-preview-${cutId}`)).toBeTruthy();

    fireEvent.click(screen.getByTestId(`story-cut-onion-prevcut-btn-${cutId}`));
    expect(screen.getByTestId(`story-cut-diff-preview-${cutId}`).textContent).toContain("어니언스킨");

    // 2) 04 출력 단계: 연령 등급·광과민성 심의 배지 및 140 BPM 정박 쇼츠 자동 컷팅 + 박자 마커(.csv) 출고
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    expect(await screen.findByTestId("story-compliance-rating-badge")).toBeTruthy();

    fireEvent.click(screen.getByTestId("story-movie-bpm-preset-action-140"));
    fireEvent.click(screen.getByTestId("story-movie-export-beat-csv-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-140bpm-markers\.csv$/u),
      expect.stringContaining("Marker Name,Description,In,Out,Duration,Marker Type"),
      "text/csv;charset=utf-8",
    );

    const round13Files = [
      "story-cut-revision-diff-inspector.ts",
      "story-poisson-seamless-cloner.ts",
      "story-bpm-beat-sync-director.ts",
      "story-platform-compliance-auditor.ts",
      "StoryCutRevisionDiffBar.tsx",
      "StoryMovieBpmSyncBar.tsx",
      "StoryCompliancePreflightBadge.tsx",
      "StoryCutQuickEditModal.tsx",
      "StoryCutNprAndPsdControls.tsx",
      "StoryMovieTimelinePanel.tsx",
      "StoryWebtoonMobilePreflightCard.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round13Files) {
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
