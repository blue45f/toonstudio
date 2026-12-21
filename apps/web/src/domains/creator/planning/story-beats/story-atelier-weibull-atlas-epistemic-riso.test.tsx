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
  bakeCutRisographDuotoneOnDevice,
  exportCutRisographPressPlatesSvg,
  renderRisographDuotoneRgba,
  separateRgbaToRisographDrums,
} from "./story-duotone-risograph-separator";
import {
  auditEpistemicKnowledgeAndIrony,
  exportEpistemicKnowledgeMatrixSvg,
  repairEpistemicKnowledgeLeaks,
} from "./story-epistemic-knowledge-auditor";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import {
  buildEpisodeSpriteTextureAtlas,
  packRectanglesMaxRectsBssf,
  verifyZeroPairwiseOverlap,
} from "./story-maxrects-sprite-atlas-exporter";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  exportWeibullRetentionFunnelSvg,
  haltonRadicalInverse,
  optimizeWeibullPaywallCohortAb,
} from "./story-weibull-paywall-ab-optimizer";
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

describe("스토리 아틀리에 와이블-콕스 QMC 4코호트 유료 절단 A/B · MaxRects-BSSF 스프라이트 아틀라스 · 인식론적 알리바이/아이러니 감사 · 75°/15° 리소그래프 2도 별색 분판", () => {
  it("1) 이산 와이블-콕스 비례위험 & 2,048명 Halton QMC 시뮬레이터가 단조 생존 곡선·코호트 서열·반사실 A/B 전환 상승을 산출한다", () => {
    expect(haltonRadicalInverse(1, 2)).toBeCloseTo(0.5, 6);
    expect(haltonRadicalInverse(2, 2)).toBeCloseTo(0.25, 6);
    expect(haltonRadicalInverse(3, 2)).toBeCloseTo(0.75, 6);

    const doc = createPlotrDocumentFromTemplate("proj-weibull", "regression-hunter");
    const report = optimizeWeibullPaywallCohortAb(doc, { sampleReaders: 2048 });

    expect(report.sampleReaders).toBe(2048);
    expect(report.weightedSurvivalByCutPct.length).toBe(doc.cuts.length);
    expect(report.candidates.length).toBeGreaterThan(0);

    // 모든 코호트 및 가중 생존 확률은 컷이 진행될수록 단조 비증가(S(t+1) <= S(t))해야 한다
    for (let t = 1; t < report.weightedSurvivalByCutPct.length; t += 1) {
      expect(report.weightedSurvivalByCutPct[t]!).toBeLessThanOrEqual(
        report.weightedSurvivalByCutPct[t - 1]! + 1e-6,
      );
    }

    const lastIdx = doc.cuts.length - 1;
    const skimmerEnd = report.cutSurvivalByCohort.skimmer[lastIdx]!;
    const whaleEnd = report.cutSurvivalByCohort["whale-patron"][lastIdx]!;
    expect(whaleEnd).toBeGreaterThan(skimmerEnd);

    expect(report.optimalPaywallCutNumber).toBeGreaterThanOrEqual(1);
    expect(report.optimalPaywallCutNumber).toBeLessThanOrEqual(doc.cuts.length);
    expect(report.variantBExpectedConversionPct).toBeGreaterThanOrEqual(
      report.variantAExpectedConversionPct,
    );

    const funnelSvg = exportWeibullRetentionFunnelSvg(doc.title, report);
    expect(funnelSvg).toContain('data-generator="toonstudio-weibull-paywall-funnel"');
    expect(funnelSvg).toContain('id="cohort-whale-patron"');
    expect(funnelSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("2) MaxRects-BSSF 2D 빈 패커가 쌍별 겹침 0건·Power-of-Two 경계·1px 외삽 스프라이트 아틀라스(.png+.json)와 마스터 ZIP 번들을 검증한다", () => {
    const rects = [
      { id: "cut-01", width: 96, height: 120 },
      { id: "cut-02", width: 88, height: 80 },
      { id: "cut-03", width: 112, height: 74 },
      { id: "cut-04", width: 64, height: 92 },
      { id: "cut-05", width: 76, height: 68 },
    ];
    const packed = packRectanglesMaxRectsBssf(rects, 2);
    expect(packed.placements.length).toBe(rects.length);
    expect(packed.hasZeroOverlap).toBe(true);
    expect(verifyZeroPairwiseOverlap(packed.placements)).toBe(true);
    expect(Math.log2(packed.atlasWidth) % 1).toBe(0);
    expect(Math.log2(packed.atlasHeight) % 1).toBe(0);
    expect(packed.occupancyRatio).toBeGreaterThan(0.25);

    const doc = createPlotrDocumentFromTemplate("proj-atlas", "rofan");
    const atlas = buildEpisodeSpriteTextureAtlas(doc, { maxSpriteSidePx: 96 });
    expect(atlas.hasZeroOverlap).toBe(true);
    expect(atlas.atlasPngDataUrl.startsWith("data:image/png;base64,")).toBe(true);

    const parsed = JSON.parse(atlas.atlasJson) as {
      frames: Record<string, { uvRect: [number, number, number, number] }>;
      meta: { format: string; size: { w: number; h: number } };
    };
    expect(Object.keys(parsed.frames).length).toBe(doc.cuts.length);
    expect(parsed.meta.format).toBe("RGBA8888");
    for (const frame of Object.values(parsed.frames)) {
      expect(frame.uvRect[0]).toBeGreaterThanOrEqual(0);
      expect(frame.uvRect[2]).toBeLessThanOrEqual(1);
      expect(frame.uvRect[2]).toBeGreaterThan(frame.uvRect[0]);
    }

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("atlas/episode-sprite-atlas.png");
    expect(zipPaths).toContain("atlas/episode-sprite-atlas.json");
    expect(zipPaths).toContain("manifest/epistemic-knowledge-matrix.svg");
    expect(zipPaths).toContain("manifest/weibull-paywall-ab-report.json");
  });

  it("3) 인식론적 지식 전이 오토마타가 미목격 비밀 발화 모순과 극적 아이러니 구간을 동시에 적발하고 1클릭 목격 정합으로 해결한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-epistemic", "rofan");
    const charA = base.assets.find((a) => a.category === "character")!;
    const leakSpeaker = "첩보원 카일";

    const cutsWithLeak = base.cuts.map((c, idx) => {
      if (idx === 0) {
        return {
          ...c,
          referencedAssetIds: [charA.id],
          foreshadowTag: "황실 지하 금고 암호",
          actionSummary: `${charA.name} 혼자 금고 뒤편에서 황실 지하 금고 암호가 적힌 석판을 발견한다.`,
          dialogues: [{ id: "d-ep-1", speaker: charA.name, text: "이건 누구도 모르는 암호야.", kind: "speech" as const }],
        };
      }
      if (idx === 1) {
        return {
          ...c,
          referencedAssetIds: [],
          actionSummary: `${leakSpeaker}이 별관 복도를 홀로 걷는다.`,
          dialogues: [{ id: "d-ep-2", speaker: leakSpeaker, text: "오늘 밤 조용하군.", kind: "speech" as const }],
        };
      }
      if (idx === 2) {
        return {
          ...c,
          referencedAssetIds: [],
          actionSummary: `${leakSpeaker}이 독백하며 비밀을 누설한다.`,
          dialogues: [
            {
              id: "d-ep-3",
              speaker: leakSpeaker,
              text: "황실 지하 금고 암호는 이미 내가 확보했지.",
              kind: "speech" as const,
            },
          ],
        };
      }
      return c;
    });

    const leakyDoc = { ...base, cuts: cutsWithLeak };
    const audit = auditEpistemicKnowledgeAndIrony(leakyDoc);
    expect(audit.epistemicClean).toBe(false);
    expect(audit.leakFindings.length).toBeGreaterThanOrEqual(1);
    expect(audit.leakFindings[0]!.speaker).toBe(leakSpeaker);
    // 2컷에서 독자는 이미 암호를 알지만 카일은 아직 모르므로 극적 아이러니 구간으로 포착되어야 한다
    expect(audit.dramaticIronyWindows.some((w) => w.cutNumber === 2)).toBe(true);

    const repaired = repairEpistemicKnowledgeLeaks(leakyDoc);
    expect(repaired.afterReport.epistemicClean).toBe(true);
    expect(repaired.afterReport.leakFindings.length).toBe(0);

    const matrixSvg = exportEpistemicKnowledgeMatrixSvg(leakyDoc.title, repaired.afterReport);
    expect(matrixSvg).toContain('data-generator="toonstudio-epistemic-matrix"');
    expect(matrixSvg).toContain("직접 목격");
    expect(matrixSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("4) 75°·15°(60° 로제트) 2도 별색 리소그래프 분판기가 먹선 주판과 고채도 별색판을 분리하고 ISO 재단선·핀맞춤 인쇄 원판(.svg)을 출력한다", () => {
    const w = 36;
    const h = 36;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        if (x < 12) {
          // 짙은 먹선 영역 -> Key Drum 우세
          pixels[p] = 18;
          pixels[p + 1] = 20;
          pixels[p + 2] = 24;
        } else if (x < 24) {
          // 선명한 코랄 강조색 영역 -> Accent Drum 우세
          pixels[p] = 245;
          pixels[p + 1] = 74;
          pixels[p + 2] = 138;
        } else {
          // 밝은 지면 영역 -> 두 드럼 모두 최소 농도
          pixels[p] = 248;
          pixels[p + 1] = 246;
          pixels[p + 2] = 240;
        }
        pixels[p + 3] = 255;
      }
    }

    const sep = separateRgbaToRisographDrums({ width: w, height: h, pixels });
    const inkIdx = 18 * w + 4;
    const coralIdx = 18 * w + 18;
    const paperIdx = 18 * w + 30;
    expect(sep.keyDensity[inkIdx]!).toBeGreaterThan(0.75);
    expect(sep.accentDensity[coralIdx]!).toBeGreaterThan(sep.keyDensity[coralIdx]!);
    expect(sep.keyDensity[paperIdx]!).toBeLessThan(0.08);

    const duotone = renderRisographDuotoneRgba({ width: w, height: h, pixels }, "indigo-fluopink");
    expect(duotone.width).toBe(w);
    expect(duotone.height).toBe(h);
    expect(duotone.pixels[inkIdx * 4 + 2]!).toBeLessThan(duotone.pixels[paperIdx * 4 + 2]!);

    const doc = createPlotrDocumentFromTemplate("proj-riso", "rofan");
    const baked = bakeCutRisographDuotoneOnDevice(doc, doc.cuts[0]!.id, "indigo-fluopink", {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-risograph-indigo-fluopink");

    const platesSvg = exportCutRisographPressPlatesSvg(doc, doc.cuts[0]!, "indigo-fluopink");
    expect(platesSvg).toContain('data-generator="toonstudio-risograph-plates"');
    expect(platesSvg).toContain('id="crop-marks-drum-a"');
    expect(platesSvg).toContain('id="crop-marks-drum-b"');
    expect(platesSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("5) 워크벤치 실마운트 E2E에서 4코호트 생존 퍼널·인지 매트릭스·리소그래프 2도 분판·스프라이트 아틀라스가 동작하고 전 모듈 450줄 가드레일을 통과한다", async () => {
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
        <PlotrStoryAtelierWorkbench projectId="proj-round18-e2e" />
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

    // 1) 전문가 도구 열기 -> 와이블 4코호트 생존 퍼널(.svg) & 인물별 단서·비밀 인지 매트릭스(.svg)
    fireEvent.click(screen.getByTestId("plotr-toggle-expert-mode"));
    expect(await screen.findByTestId("story-weibull-ab-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-export-weibull-funnel-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-weibull-retention-funnel\.svg$/u),
      expect.stringContaining("toonstudio-weibull-paywall-funnel"),
      "image/svg+xml;charset=utf-8",
    );

    expect(screen.getByTestId("story-epistemic-audit-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-export-epistemic-matrix-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-epistemic-matrix\.svg$/u),
      expect.stringContaining("toonstudio-epistemic-matrix"),
      "image/svg+xml;charset=utf-8",
    );

    // 2) 컷 부분 편집 모달 -> 리소그래프 분판 원판(.svg) 내보내기 & 2도 별색 베이킹
    const openEditBtns = screen.getAllByTestId(/^story-open-region-edit-/u);
    const cutId = openEditBtns[0]!.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtns[0]!);

    fireEvent.click(await screen.findByTestId(`story-cut-export-riso-plates-btn-${cutId}`));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-riso-plates\.svg$/u),
      expect.stringContaining("toonstudio-risograph-plates"),
      "image/svg+xml;charset=utf-8",
    );

    fireEvent.click(screen.getByTestId(`story-cut-bake-risograph-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("리소그라프"),
    );

    // 3) 04 출력 단계 -> MaxRects-BSSF 스프라이트 텍스처 아틀라스(.json+.png) 출고
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(await screen.findByTestId("story-movie-export-sprite-atlas-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-sprite-atlas\.json$/u),
      expect.stringContaining("ToonStudio Story Atelier MaxRects-BSSF"),
      "application/json;charset=utf-8",
    );

    const round18SourceFiles = [
      "story-weibull-paywall-ab-optimizer.ts",
      "story-maxrects-sprite-atlas-exporter.ts",
      "story-epistemic-knowledge-auditor.ts",
      "story-duotone-risograph-separator.ts",
      "StoryRetentionPaywallCard.tsx",
      "StoryContinuityAuditCard.tsx",
      "StoryMovieVisemeMonitorBadge.tsx",
      "StoryCutNprAndPsdControls.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round18SourceFiles) {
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
      resolve(__dirname, "story-atelier-weibull-atlas-epistemic-riso.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
